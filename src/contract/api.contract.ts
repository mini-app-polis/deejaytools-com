/**
 * Live contract suite: the web app's endpoint catalog, checked against a
 * running API.
 *
 * The unit tests prove the app handles the responses its fixtures describe.
 * This suite proves the API actually sends them. It walks the catalog in
 * `src/api/endpoints.ts` against a development deployment, validating every
 * response with the same `call()` the app uses, in strict mode — so a field
 * the API renames, drops, retypes or makes nullable fails here, before the
 * app ever sees it. That is the guarantee a rewrite of the API has to meet.
 *
 * It also pins the parts of the contract a schema cannot see: the response
 * envelope, and which endpoints demand a signed-in user.
 *
 * Writes are real. Everything the suite creates hangs off one event named
 * with RUN_PREFIX and owned by the test user, and is deleted at the end —
 * and any leftovers from a run that died are swept at the start. See
 * `harness.ts` for the guards that keep it off production.
 *
 * The event, its session and a partner are made first; the tests then run in
 * groups side by side, each group in order (see `group`).
 *
 * Run: pnpm test:contract  (needs CONTRACT_API_URL, CONTRACT_CLERK_SECRET_KEY,
 * CONTRACT_USER_ID; the test user must be an admin in that environment).
 *
 * Two plain users sign in beside the admin, so the views only other people
 * get are seen live: CONTRACT_DANCER_USER_ID, the linked partner of a row in
 * the admin's address book (made once by hand: see "Linked partner for the
 * test suites" in docs/DEPLOYMENT.md), and CONTRACT_STAFF_USER_ID, who is
 * granted per-event staff roles here and loses them again. Their calls go
 * through the same validating `call()`, but not through the ledger: it
 * counts what the admin exercises.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bareJsonTransport } from "@/api/bareTransport";
import { allEndpoints, call, checkEndpoint, endpoints } from "@/api/endpoints";
import { createLogger } from "@/lib/logger";
import { ApiAudioCheckSchema, type ApiSong, SessionStatusSchema, SlotTakenDetailsSchema, TEXT_MAX } from "@/schemas";
import { ClerkTestSession } from "./clerk";
import {
  ApiStatusError,
  type Client,
  Ledger,
  loadConfig,
  makeClient,
  paceApiRequests,
  type SignedIn,
  signInAs,
  sleep,
  strictContracts,
} from "./harness";
import { READY_DEADLINE_MS, waitUntilReady } from "./ready";

const RUN_PREFIX = "Contract Suite";
const DIVISION = "Classic";
/** Where the dancer's entry is moved by the admin. */
const MOVED_DIVISION = "Showcase";
const TIMEZONE = "America/Chicago";
const logger = createLogger("deejaytools-contract-suite");
/** The API's scheduler ticks every 30 s; allow three ticks. */
const QUEUE_FILL_TIMEOUT_MS = 95_000;
const QUEUE_POLL_MS = 5_000;
/** The API answers the last chunk at once and uploads to Drive afterwards. */
const DRIVE_UPLOAD_TIMEOUT_MS = 60_000;
/** Event copies and trashing run from the drive_jobs queue, one batch per
 * scheduler tick; allow three ticks. */
const DRIVE_JOB_TIMEOUT_MS = 95_000;

/**
 * Endpoints this suite deliberately does not call, and why. Each is still
 * covered by the unit fixtures, which are validated against the same schema.
 */
const NOT_EXERCISED: Record<string, string> = {
  "feedback.submit": "sends a real email",
  "admin.declineDeveloperAccess":
    "needs a second request in the run, so a second Discord message to the owner; it answers as approve does",
};

/**
 * Whether the API this suite runs against builds songs. api-deejaytools
 * hands every song build and FX store to deejaytools-worker-cog, and
 * development has no worker until infra's development function
 * (deejaytools-worker-dev) is in place; until then a test that needs a
 * built song is skipped where it would wait for one, and the endpoints only
 * those tests reach are skipped with this reason. Set it true once
 * development builds songs.
 */
const SONG_BUILDS = true;
const NO_SONG_BUILDS = "the development API has no worker to build songs yet (SONG_BUILDS)";

/** The endpoints only the tests that need a built song reach. */
const NEEDS_SONG_BUILDS = [
  "songs.get",
  "audioChecks.recheck",
  "fx.updateSong",
  "events.fx",
  "events.addFx",
  "events.fxCategories",
  "events.createFxCategory",
  "events.renameFxCategory",
  "events.removeFxCategory",
  "events.uploadFxChunk",
  "events.removeFx",
  "eventSongSubmissions.create",
  "eventSongSubmissions.remove",
  "admin.moveEventSongSubmission",
  "checkins.create",
  "checkins.withdraw",
];

/** Skips the running test, with why. */
type Skip = (note?: string) => never;

/** Endpoints the unauthenticated probe cannot judge by status alone. */
const PROBE_EXEMPT = new Set([
  // Validates the body before it checks the token, so an empty body is a 400.
  "auth.sync",
  // Multipart; exercised by the song upload test instead.
  "songs.uploadChunk",
  // Public and has a side effect; see NOT_EXERCISED.
  "feedback.submit",
]);

const cfg = loadConfig();
let session: ClerkTestSession;
let api: Client;
let ledger: Ledger;
/** The admin test user's id. */
let adminId: string;
/** The plain user linked to `state.linkedPartnerId`. */
let dancer: SignedIn | undefined;
/** The plain user granted staff roles, and their id. */
let staff: SignedIn | undefined;
let staffId: string;

const state: {
  eventId?: string;
  sessionId?: string;
  partnerId?: string;
  teamId?: string;
  managedPartnershipId?: string;
  songId?: string;
  submissionId?: string;
  checkinId?: string;
  /** The persistent partner row linked to the dancer user: never deleted. */
  linkedPartnerId?: string;
  sharedSongId?: string;
  sharedSubmissionId?: string;
  /** The song that replaces the shared song's submission in its slot. */
  replacementSongId?: string;
  sharedCheckinId?: string;
  otherEventId?: string;
  fxCategoryId?: string;
  fxSongId?: string;
} = {};

/**
 * A job on the API's Drive queue, as the operator endpoint lists it. No page
 * calls that endpoint, so it is not in the catalog and is read through the
 * raw client: here it is only a window onto work the API does in the
 * background, which no response the app sees ever reports.
 */
interface DriveJob {
  id: string;
  kind: string;
  status: string;
  attempts: number;
  last_error: string | null;
  submission_id: string | null;
}

async function listDriveJobs(): Promise<DriveJob[]> {
  return api.get<DriveJob[]>("/v1/admin/drive-jobs?limit=200");
}

/**
 * Wait until `pick` finds at least `count` Drive jobs and all of them are
 * done. A job that has failed even once fails the wait at once, with
 * Drive's reason: its retry is minutes away, and the first error is the
 * one worth reading.
 */
async function waitForDriveJobs(what: string, pick: (jobs: DriveJob[]) => DriveJob[], count: number): Promise<void> {
  const deadline = Date.now() + DRIVE_JOB_TIMEOUT_MS;
  for (;;) {
    const jobs = pick(await listDriveJobs());
    const broken = jobs.find((j) => j.status === "failed" || j.last_error);
    if (broken) {
      throw new Error(
        `The ${what} Drive job failed (attempt ${broken.attempts}): ${broken.last_error}. See drive_job_retrying in the dev API logs.`
      );
    }
    if (jobs.length >= count && jobs.every((j) => j.status === "done")) return;
    if (Date.now() > deadline) {
      throw new Error(
        `The ${what} Drive jobs were not done after ${DRIVE_JOB_TIMEOUT_MS / 1000}s ` +
          `(${jobs.map((j) => j.status).join(", ") || "none queued"}) — is the API's scheduler running?`
      );
    }
    await sleep(QUEUE_POLL_MS);
  }
}

/**
 * A calendar date (YYYY-MM-DD) in `timezone`, `offsetDays` from today. The
 * API checks session times against the event's dates in the event's own
 * timezone, so dates built in UTC go wrong every evening in Chicago, when
 * UTC has already reached tomorrow.
 */
function dateIn(timezone: string, offsetDays: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(Date.now() + offsetDays * 86_400_000));
}

/**
 * Wait for an active entry other than `done`. The API caches queue reads for
 * a few seconds in each worker process, and a mutation clears only the
 * cache of the worker that served it, so an entry just completed can still
 * be listed as active for a moment.
 */
async function waitForActive(sessionId: string, done: string[] = []): Promise<string> {
  const deadline = Date.now() + QUEUE_FILL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const active = await ledger.hit(endpoints.queue.active, { params: { sessionId } });
    const next = active.find((e) => !done.includes(e.queueEntryId));
    if (next) return next.queueEntryId;
    await sleep(QUEUE_POLL_MS);
  }
  throw new Error(
    `No queue entry became active within ${QUEUE_FILL_TIMEOUT_MS / 1000}s — is the API's scheduler running?`
  );
}

/**
 * Upload a small MP3 as the admin with the app's own upload code, attached
 * to `partnerId` as the upload form attaches it, and wait until the API has
 * put it on Google Drive. `onListed` gets the song's id as soon as it is
 * listed, so cleanup can find it even if the wait fails. Without
 * SONG_BUILDS the test is skipped once the song is listed.
 *
 * The API commits the song row before it answers the last chunk, so the song
 * is listed from the first poll on. It deletes the song again if the Drive
 * upload fails — often before that first poll — so a song missing at any
 * point means Drive refused it.
 */
async function uploadSong(
  routineName: string,
  partnerId: string,
  onListed: (id: string) => void,
  skip: Skip
): Promise<ApiSong> {
  const { uploadSongInChunks } = await import("@/lib/chunkedSongUpload");
  // An empty ID3v2 header passes the API's MP3 check; the rest stands in
  // for audio frames.
  const bytes = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0, ...new Uint8Array(4096).fill(0x55)]);
  await uploadSongInChunks({
    file: new File([bytes], "contract-suite.mp3", { type: "audio/mpeg" }),
    getToken: () => session.token(),
    buildFormFields: () => ({ division: DIVISION, routine_name: routineName, partner_id: partnerId }),
    retryDelayMs: 0,
  });
  ledger.mark(endpoints.songs.uploadChunk);

  const deadline = Date.now() + DRIVE_UPLOAD_TIMEOUT_MS;
  for (;;) {
    const song = (await ledger.hit(endpoints.songs.list)).find((s) => s.routine_name === routineName);
    if (!song) {
      throw new Error(
        "The API removed the uploaded song: its Google Drive upload failed. See song_background_upload_failed in the dev API logs."
      );
    }
    onListed(song.id);
    if (!SONG_BUILDS) skip(NO_SONG_BUILDS);
    if (song.drive_file_id) return song;
    if (Date.now() > deadline) {
      throw new Error(`The song had no Google Drive file after ${DRIVE_UPLOAD_TIMEOUT_MS / 1000}s.`);
    }
    await sleep(2_000);
  }
}

/**
 * Expect a call to be refused with 403. The transport has already checked
 * the body is the {error:{code,message}} envelope: a bare body throws a
 * plain Error instead of an ApiStatusError.
 */
async function expectForbidden(request: Promise<unknown>): Promise<void> {
  const err = await request.then(
    () => null,
    (e: unknown) => e
  );
  expect(err).toBeInstanceOf(ApiStatusError);
  expect((err as ApiStatusError).status).toBe(403);
  expect((err as ApiStatusError).code).toBeTruthy();
}

beforeAll(async () => {
  strictContracts();
  // The app's upload code reads it when it is first imported. Set once, not
  // by each test: the groups run at the same time in one environment.
  vi.stubEnv("VITE_API_URL", cfg.apiUrl);
  // The development API and its database sleep when idle: wait them awake
  // before the first call, so a wake is not taken for a failure.
  await waitUntilReady(cfg.apiUrl);
  paceApiRequests(cfg.apiUrl);
  session = await ClerkTestSession.start(cfg.clerkSecretKey, cfg.userId);
  api = makeClient(cfg.apiUrl, session);
  ledger = new Ledger(api, bareJsonTransport(cfg.apiUrl));
  for (const [id, reason] of Object.entries(NOT_EXERCISED)) ledger.skip({ id }, reason);
  if (!SONG_BUILDS) for (const id of NEEDS_SONG_BUILDS) ledger.skip({ id }, NO_SONG_BUILDS);

  // auth.sync goes through fetch in the app (it runs before the client is
  // usable), so it is validated with checkEndpoint, as the app does.
  const res = await api.raw("POST", endpoints.auth.sync.path(), {
    email: session.user.email,
    firstName: session.user.firstName ?? undefined,
    lastName: session.user.lastName ?? undefined,
  });
  if (res.status === 401) {
    throw new Error(
      "The API rejected the development Clerk token at /auth/sync — is CONTRACT_API_URL a development deployment?"
    );
  }
  expect(res.status).toBe(200);
  const json = (await res.json()) as { data: unknown };
  checkEndpoint(endpoints.auth.sync, json.data);
  ledger.mark(endpoints.auth.sync);

  const me = await ledger.hit(endpoints.auth.me);
  if (me.role !== "admin") {
    throw new Error(
      `Contract user ${me.email} is not an admin in this environment. Promote it once from the Admin page.`
    );
  }
  adminId = me.id;

  // Sweep what a crashed run left behind. Deleting the event removes its
  // sessions, check-ins, queue entries and song submissions with it (and
  // trashes the submissions' Drive copies), which leaves its songs free to
  // delete.
  const events = await api.get<{ id: string; name: string; created_by: string | null }[]>(endpoints.events.list.path());
  for (const e of events) {
    if (e.name.startsWith(RUN_PREFIX) && e.created_by === me.id) {
      await api.del(endpoints.events.remove.path({ id: e.id })).catch(() => undefined);
    }
  }
  const songs = await api.get<{ id: string; routine_name: string | null }[]>(endpoints.songs.list.path());
  for (const s of songs) {
    if (s.routine_name?.startsWith(RUN_PREFIX)) {
      await api.del(endpoints.songs.remove.path({ id: s.id })).catch(() => undefined);
    }
  }
  // The partner "partners and pairs" creates, under either of the names it
  // has in that test. Last: deleting a partner whose pair still has
  // check-ins keeps the pair, and the events' deletion above removed those.
  const partners = await api.get<{ id: string; first_name: string; last_name: string }[]>(endpoints.partners.list.path());
  for (const p of partners) {
    if (p.last_name === "Partner" && /^Contract(ed)?$/.test(p.first_name)) {
      await api.del(endpoints.partners.remove.path({ id: p.id })).catch(() => undefined);
    }
  }

  // The two plain users. Signing in syncs each, so their users rows exist
  // before a grant or a link names them.
  dancer = await signInAs(cfg, cfg.dancerUserId);
  staff = await signInAs(cfg, cfg.staffUserId);
  const dancerMe = await call(dancer.client, endpoints.auth.me);
  const staffMe = await call(staff.client, endpoints.auth.me);
  for (const u of [dancerMe, staffMe]) {
    if (u.role !== "user") throw new Error(`Test user ${u.email} must be a plain user, not ${u.role}.`);
  }
  staffId = staffMe.id;

  // No endpoint sets a partner's link, so the link is a row made once by
  // hand, and kept: found here, never created or deleted.
  const linked = (await api.get<{ id: string; linked_user_id: string | null }[]>(endpoints.partners.list.path())).find(
    (p) => p.linked_user_id === dancerMe.id
  );
  if (!linked) {
    throw new Error(
      `No partner in ${me.email}'s address book is linked to ${dancerMe.email} (${dancerMe.id}). ` +
        'Create it once in the dev database: see "Linked partner for the test suites" in docs/DEPLOYMENT.md.'
    );
  }
  state.linkedPartnerId = linked.id;
}, READY_DEADLINE_MS + 60_000);

afterAll(async () => {
  // In dependency order. A song with a live check-in cannot be deleted, so
  // the check-in goes first. The partner goes after the session: a pair
  // that still has check-ins is kept, partner cleared, when its partner is
  // deleted, and deleting the session is what removes those check-ins.
  // Removing the submission and the song queues their Drive files for
  // trashing, as the dancer test does on success.
  const cleanup: [string, () => Promise<unknown>][] = [
    ["checkins.withdraw", async () => state.checkinId && ledger.hit(endpoints.checkins.withdraw, { params: { id: state.checkinId } })],
    [
      "eventSongSubmissions.remove",
      async () => state.submissionId && ledger.hit(endpoints.eventSongSubmissions.remove, { params: { id: state.submissionId } }),
    ],
    ["songs.remove", async () => state.songId && ledger.hit(endpoints.songs.remove, { params: { id: state.songId } })],
    [
      "checkins.withdraw (shared)",
      async () => state.sharedCheckinId && ledger.hit(endpoints.checkins.withdraw, { params: { id: state.sharedCheckinId } }),
    ],
    [
      "eventSongSubmissions.remove (shared)",
      async () =>
        state.sharedSubmissionId &&
        ledger.hit(endpoints.eventSongSubmissions.remove, { params: { id: state.sharedSubmissionId } }),
    ],
    [
      "songs.remove (shared)",
      async () => state.sharedSongId && ledger.hit(endpoints.songs.remove, { params: { id: state.sharedSongId } }),
    ],
    [
      "songs.remove (replacement)",
      async () =>
        state.replacementSongId && ledger.hit(endpoints.songs.remove, { params: { id: state.replacementSongId } }),
    ],
    // Only this run's session: the end-to-end suite runs beside this one and
    // injects check-ins of its own.
    [
      "admin.clearTestCheckins",
      async () =>
        state.sessionId && ledger.hit(endpoints.admin.clearTestCheckins, { params: { session_id: state.sessionId } }),
    ],
    ["sessions.remove", async () => state.sessionId && ledger.hit(endpoints.sessions.remove, { params: { id: state.sessionId } })],
    ["fx.removeSong", async () => state.fxSongId && ledger.hit(endpoints.fx.removeSong, { params: { id: state.fxSongId } })],
    [
      "fx.removeCategory",
      async () => state.fxCategoryId && ledger.hit(endpoints.fx.removeCategory, { params: { id: state.fxCategoryId } }),
    ],
    ["events.remove", async () => state.eventId && ledger.hit(endpoints.events.remove, { params: { id: state.eventId } })],
    [
      "events.remove (other)",
      async () => state.otherEventId && ledger.hit(endpoints.events.remove, { params: { id: state.otherEventId } }),
    ],
    ["partners.remove", async () => state.partnerId && ledger.hit(endpoints.partners.remove, { params: { id: state.partnerId } })],
    ["teams.remove", async () => state.teamId && ledger.hit(endpoints.teams.remove, { params: { id: state.teamId } })],
    [
      "managedPartnerships.remove",
      async () =>
        state.managedPartnershipId &&
        ledger.hit(endpoints.managedPartnerships.remove, { params: { id: state.managedPartnershipId } }),
    ],
  ];
  const failures: string[] = [];
  if (ledger) {
    for (const [name, step] of cleanup) {
      try {
        await step();
      } catch (err) {
        failures.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  await session?.end();
  await dancer?.session.end();
  await staff?.session.end();

  if (ledger) {
    const { exercised, skipped, unaccounted } = ledger.report();
    logger.info({
      event: "contract_coverage",
      category: "api",
      context: {
        exercised: exercised.length,
        skipped: skipped.map(([id, why]) => ({ id, why })),
      },
    });
    if (unaccounted.length) {
      failures.push(
        `Endpoints neither exercised nor skipped with a reason: ${unaccounted.join(", ")}. ` +
          "Exercise them here or add them to NOT_EXERCISED."
      );
    }
  }
  if (failures.length) throw new Error(failures.join("\n"));
}, 120_000);

/**
 * Tests that run in order, while the other groups run beside them. All of
 * them use the event, session and partner made first, so a test that counts
 * something (the entries in the session, the event's staff, the admin's
 * songs) goes in the group of the tests that change it.
 */
const group = (name: string, tests: () => void) =>
  describe.concurrent(name, () => {
    describe("in order", { concurrent: false }, tests);
  });

// Runs before the groups.
describe("the event the suite works in", () => {
  it("meta", async () => {
    // Outside the envelope: a {data} wrapper would fail the schema here.
    const { version } = await ledger.hit(endpoints.meta.version);
    expect(version).not.toBe("");
  });

  it("divisions", async () => {
    const list = await ledger.hit(endpoints.divisions.list);
    expect(list.divisions.length).toBeGreaterThan(0);
    // The flat list is the groups flattened, in the same order.
    expect(list.divisions).toEqual(list.groups.flat());
  });

  it("events", async () => {
    // Yesterday through tomorrow: the session opens an hour ago and runs two
    // hours on, which can cross midnight either way.
    const created = await ledger.hit(endpoints.events.create, {
      body: {
        name: `${RUN_PREFIX} ${new Date().toISOString()}`,
        start_date: dateIn(TIMEZONE, -1),
        end_date: dateIn(TIMEZONE, 1),
        timezone: TIMEZONE,
      },
    });
    state.eventId = created.id;
    await ledger.hit(endpoints.events.update, { params: { id: created.id }, body: { name: `${created.name} (updated)` } });
    const got = await ledger.hit(endpoints.events.get, { params: { id: created.id } });
    expect(got.id).toBe(created.id);
    const list = await ledger.hit(endpoints.events.list);
    expect(list.some((e) => e.id === created.id)).toBe(true);
    await ledger.hit(endpoints.events.entities, { params: { id: created.id } });

    // The event's own divisions (ADR-0018): it runs the whole shared list
    // until it chooses. It keeps the divisions the later tests enter and
    // move songs under, and adds one of its own.
    const before = await ledger.hit(endpoints.events.divisions, { params: { id: created.id } });
    expect(before.chosen).toBe(false);
    expect(before.divisions.at(-1)).toBe("Other");
    const chosen = await ledger.hit(endpoints.events.setDivisions, {
      params: { id: created.id },
      body: { shared: [MOVED_DIVISION, DIVISION], own: ["Contract Own"] },
    });
    expect(chosen).toMatchObject({
      chosen: true,
      divisions: [DIVISION, MOVED_DIVISION, "Contract Own", "Other"],
      own: ["Contract Own"],
    });
  });

  it("sessions", async () => {
    const now = Date.now();
    // Floor trial already under way, so the scheduler runs this session.
    // Active slots start at zero: nothing leaves the waiting queue until the
    // queue test opens a slot, which keeps its ordering deterministic.
    const created = await ledger.hit(endpoints.sessions.create, {
      body: {
        event_id: state.eventId,
        name: `${RUN_PREFIX} session`,
        checkin_opens_at: now - 3_600_000,
        floor_trial_starts_at: now - 60_000,
        floor_trial_ends_at: now + 7_200_000,
        active_priority_max: 0,
        active_non_priority_max: 0,
        divisions: [{ division_name: DIVISION, state: "standard" }],
      },
    });
    state.sessionId = created.id;
    await ledger.hit(endpoints.sessions.update, {
      params: { id: created.id },
      body: { name: `${RUN_PREFIX} session (updated)` },
    });
    await ledger.hit(endpoints.sessions.setDivisions, {
      params: { id: created.id },
      body: { divisions: [{ division_name: DIVISION, state: "standard", sort_order: 0 }] },
    });
    // Each division's state: priority (with its run limit), standard or not eligible.
    const states = await ledger.hit(endpoints.sessions.setDivisions, {
      params: { id: created.id },
      body: {
        divisions: [
          { division_name: DIVISION, state: "standard", sort_order: 0 },
          { division_name: MOVED_DIVISION, state: "not_eligible", sort_order: 1 },
          { division_name: "Contract Own", state: "priority", sort_order: 2, priority_run_limit: 2 },
        ],
      },
    });
    expect((states.divisions ?? []).map((d) => [d.division_name, d.state, d.priority_run_limit])).toEqual([
      [DIVISION, "standard", 0],
      [MOVED_DIVISION, "not_eligible", 0],
      ["Contract Own", "priority", 2],
    ]);
    await ledger.hit(endpoints.sessions.setDivisions, {
      params: { id: created.id },
      body: { divisions: [{ division_name: DIVISION, state: "standard", sort_order: 0 }] },
    });
    // The PUT upserts the divisions it names and removes none ("not
    // eligible" is a state, not a removal): those it left out keep theirs.
    const got = await ledger.hit(endpoints.sessions.get, { params: { id: created.id } });
    expect((got.divisions ?? []).map((d) => [d.division_name, d.state, d.priority_run_limit])).toEqual([
      [DIVISION, "standard", 0],
      [MOVED_DIVISION, "not_eligible", 0],
      ["Contract Own", "priority", 2],
    ]);
    const forEvent = await ledger.hit(endpoints.sessions.list, { params: { eventId: state.eventId! } });
    expect(forEvent.map((s) => s.id)).toContain(created.id);
    await ledger.hit(endpoints.sessions.list);
    // Re-asserting the status the session already has changes nothing the
    // later tests depend on.
    await ledger.hit(endpoints.sessions.setStatus, { params: { id: created.id }, body: { status: SessionStatusSchema.parse(got.status) } });
  });

  it("partners and pairs", async () => {
    const partner = await ledger.hit(endpoints.partners.create, {
      body: { first_name: "Contract", last_name: "Partner", partner_role: "follower" },
    });
    state.partnerId = partner.id;
    await ledger.hit(endpoints.partners.update, { params: { id: partner.id }, body: { first_name: "Contracted" } });
    // Free text is capped (TEXT_MAX): one character over is refused.
    await expect(
      api.patch(endpoints.partners.update.path({ id: partner.id }), { first_name: "x".repeat(TEXT_MAX.name + 1) })
    ).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" });
    const list = await ledger.hit(endpoints.partners.list);
    expect(list.some((p) => p.id === partner.id)).toBe(true);
    const pair = await ledger.hit(endpoints.pairs.findOrCreate, { body: { partner_id: partner.id } });
    const again = await ledger.hit(endpoints.pairs.findOrCreate, { body: { partner_id: partner.id } });
    expect(again.id).toBe(pair.id);
    const leading = await ledger.hit(endpoints.partners.leadingPairs);
    expect(leading.some((p) => p.id === pair.id)).toBe(true);
    await ledger.hit(endpoints.partners.associations, { params: { id: partner.id } });
  });
});

// The admin's songs, and the only check-ins in the session: a test here
// counts both.
group("songs, check-ins and the queue", () => {
  // The real round trip to Google Drive: the app's own upload code sends a
  // small MP3, and the API tags it and uploads it to the dev Drive folder in
  // the background. The song is attached to the partner from "partners and
  // pairs", as the upload form attaches it, so the dancer test below can
  // check in with it; that test deletes it. Deleting a song (or a
  // submission) moves its Drive files into that folder's _deprecated
  // subfolder, so each run leaves two tiny files there: the song and its
  // event copy.
  it("song upload reaches Google Drive", async ({ skip }) => {
    const partnerId = state.partnerId!;
    const song = await uploadSong(
      `${RUN_PREFIX} ${Date.now()}`,
      partnerId,
      (id) => {
        state.songId = id;
      },
      skip
    );
    expect(song.processed_filename).toMatch(/\.mp3$/);
    expect(song.partner_id).toBe(partnerId);
  });

  // Every song needs a partner: one still on a song is not deleted.
  it("a partner on a song is not deleted", async () => {
    const id = state.partnerId!;
    await expect(api.del(endpoints.partners.remove.path({ id }))).rejects.toMatchObject({
      status: 409,
      code: "PARTNER_HAS_SONGS",
    });
    const associations = await ledger.hit(endpoints.partners.associations, { params: { id } });
    expect(associations.song_count).toBeGreaterThan(0);
  });

  // Every song is for a partner or a managed partnership: an upload naming
  // neither is refused on its final chunk, and no song is made.
  it("song upload without a partner is refused", async () => {
    const { uploadSongInChunks, UploadRefused } = await import("@/lib/chunkedSongUpload");
    const routineName = `${RUN_PREFIX} no partner ${Date.now()}`;
    const bytes = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0, ...new Uint8Array(4096).fill(0x55)]);
    const refused = await uploadSongInChunks({
      file: new File([bytes], "contract-suite.mp3", { type: "audio/mpeg" }),
      getToken: () => session.token(),
      buildFormFields: () => ({ division: DIVISION, routine_name: routineName }),
      retryDelayMs: 0,
    }).then(
      () => null,
      (err: unknown) => err
    );
    expect(refused).toBeInstanceOf(UploadRefused);
    expect((refused as InstanceType<typeof UploadRefused>).message).toBe(
      "A song needs a partner or a managed partnership"
    );
    const songs = await ledger.hit(endpoints.songs.list);
    expect(songs.some((s) => s.routine_name === routineName)).toBe(false);
  });

  // The uploaded song checked again by its owner (api-deejaytools
  // ADR-0019), opted out of AI detection so SH Labs is never called from a
  // contract run. The scheduler may have checked it first: then the wait
  // applies, and the refusal says so. Either way a second re-check at once
  // is refused, and the song's reads say when it can be checked again.
  it("audio check of an uploaded song, again", async ({ skip }) => {
    if (!SONG_BUILDS) skip(NO_SONG_BUILDS);
    const songId = state.songId!;
    const { recheck_wait_hours } = await ledger.hit(endpoints.audioChecks.limits);
    const again = () => ledger.hit(endpoints.audioChecks.recheck, { params: { id: songId }, body: { ai_detection_opt_out: true } });
    let recheckAfter: number;
    try {
      const check = await again();
      expect(check.ai?.status).toBe("opted_out");
      expect(check.checked_at).not.toBeNull();
      expect(check.recheck_after).toBe(check.checked_at! + recheck_wait_hours * 3_600_000);
      recheckAfter = check.recheck_after!;
    } catch (err) {
      expect(err).toBeInstanceOf(ApiStatusError);
      expect((err as ApiStatusError).status).toBe(409);
      expect((err as ApiStatusError).code).toBe("RECHECK_TOO_SOON");
      ledger.mark(endpoints.audioChecks.recheck);
      const listed = (await ledger.hit(endpoints.songs.list)).find((s) => s.id === songId);
      recheckAfter = listed!.audio_check!.recheck_after!;
    }
    expect(recheckAfter).toBeGreaterThan(Date.now());

    const refused = await again().catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(ApiStatusError);
    expect((refused as ApiStatusError).status).toBe(409);
    expect((refused as ApiStatusError).code).toMatch(/^(RECHECK_TOO_SOON|CHECK_IN_PROGRESS)$/);
    const listed = (await ledger.hit(endpoints.songs.list)).find((s) => s.id === songId);
    expect(listed?.audio_check?.recheck_after).toBe(recheckAfter);
  });

  // A file checked against the music standard without being saved
  // (api-deejaytools ADR-0019), with the app's own upload code: a second of
  // silence as an 8-bit 8 kHz WAV, which the standard flags for its sample
  // rate and bit depth. Opted out of AI detection, so SH Labs is never
  // called from a contract run. Nothing is added to the user's songs.
  it("audio check of a file, saving nothing", async () => {
    const before = (await ledger.hit(endpoints.songs.list)).length;
    const samples = 8000;
    const wav = new Uint8Array(44 + samples).fill(0x80);
    const view = new DataView(wav.buffer);
    const ascii = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
    ascii(0, "RIFF");
    view.setUint32(4, 36 + samples, true);
    ascii(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, 8000, true); // sample rate
    view.setUint32(28, 8000, true); // byte rate
    view.setUint16(32, 1, true); // block align
    view.setUint16(34, 8, true); // bits per sample
    ascii(36, "data");
    view.setUint32(40, samples, true);

    const { uploadSongInChunks } = await import("@/lib/chunkedSongUpload");
    const answer = await uploadSongInChunks({
      file: new File([wav], "contract-suite.wav", { type: "audio/wav" }),
      getToken: () => session.token(),
      buildFormFields: () => ({ ai_detection_opt_out: "true" }),
      endpoint: endpoints.audioChecks.check,
      retryDelayMs: 0,
    });
    ledger.mark(endpoints.audioChecks.check);
    const check = ApiAudioCheckSchema.parse(answer);
    expect(check).toMatchObject({ status: "checked", format_id: "wav" });
    const flagged = check.rules.filter((r) => r.status === "flag").map((r) => r.rule_id);
    expect(flagged).toEqual(expect.arrayContaining(["sample_rate_lossless", "bit_depth"]));
    expect(check.ai?.status).toBe("opted_out");
    // A file checked without being saved has no waveform.
    expect(check.waveform_peaks).toBeNull();
    expect(check.waveform_rms ?? null).toBeNull();
    expect((await ledger.hit(endpoints.songs.list)).length).toBe(before);
  });

  // The dancer's side of floor trial day, end to end: enter the uploaded
  // song in the event, check in with it, find it in the queue, withdraw,
  // then take the song back out. Check-in requires, in the order the API
  // checks: the window open (checkin_opens_at ≤ now ≤ floor_trial_ends_at);
  // a live song of the caller's; an entity the caller owns — here the pair
  // they lead with the song's partner; no live entry for that entity in the
  // session; the song submitted to the session's event; and a division the
  // session runs. The session admits no one to Active (active slots 0), so
  // the entry stays in the standard queue, first in line.
  //
  // Submitting queues the song's per-event Drive copy, made on a later
  // scheduler tick; the test waits for it, since that copy is what the DJ
  // plays from and nothing else exercises it. The upload test waited for the
  // song's own Drive file, so the copy has a source: submitting before that
  // also works (the finished build re-queues the copy), but would make this
  // wait depend on the build. Removing the submission and the song then
  // queue both files for trashing, which the test also waits for.
  it("a dancer submits the song, checks in, and withdraws", async ({ skip }) => {
    if (!SONG_BUILDS) skip(NO_SONG_BUILDS);
    const sessionId = state.sessionId!;
    const songId = state.songId!;
    const song = (await ledger.hit(endpoints.songs.list)).find((s) => s.id === songId);
    expect(song?.drive_file_id).toBeTruthy();
    // The single read the upload dialog polls for its audio check: the same song.
    const single = await ledger.hit(endpoints.songs.get, { params: { id: songId } });
    expect(single).toMatchObject({ id: songId, drive_file_id: song?.drive_file_id });
    expect(["pending", "checked", "error"]).toContain(single.audio_check?.status);
    // The owner's own song carries its audio check (api-deejaytools
    // ADR-0019): measured from the scheduler, so pending until then.
    expect(["pending", "checked", "error"]).toContain(song?.audio_check?.status);
    // Its waveform, for My Content: peaks from 0 to 1, or null until measured.
    const peaks = song?.audio_check?.waveform_peaks;
    expect(peaks === null || (Array.isArray(peaks) && peaks.every((p) => p >= 0 && p <= 1))).toBe(true);
    // Its RMS: as many levels as the peaks, each 0 to 1 and no louder than its peak; or null.
    const rms = song?.audio_check?.waveform_rms;
    if (rms != null) {
      expect(rms).toHaveLength(peaks?.length ?? -1);
      rms.forEach((r, i) => {
        expect(r).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThanOrEqual(peaks![i] + 1e-9);
      });
    }

    const submission = await ledger.hit(endpoints.eventSongSubmissions.create, {
      body: { event_id: state.eventId!, song_id: songId },
    });
    state.submissionId = submission.id;
    // No override sent, so the division is the song's own.
    expect(submission).toMatchObject({ event_id: state.eventId, song_id: songId, division: DIVISION, round: "prelims_and_finals" });
    // The refusals the upload dialog shows by their codes (lib/eventSubmission):
    // the same song again, and a division the event does not run.
    const createPath = endpoints.eventSongSubmissions.create.path();
    await expect(
      api.post(createPath, { event_id: state.eventId!, song_id: songId, division: DIVISION })
    ).rejects.toMatchObject({ status: 409, code: "conflict" });
    await expect(
      api.post(createPath, { event_id: state.eventId!, song_id: songId, division: "Masters" })
    ).rejects.toMatchObject({ status: 400, code: "BAD_REQUEST" });
    const forEvent = await ledger.hit(endpoints.eventSongSubmissions.list, { params: { eventId: state.eventId! } });
    expect(forEvent.map((s) => s.id)).toContain(submission.id);
    // Every event, as My Content lists each song's: the event named, by song.
    const everywhere = await ledger.hit(endpoints.eventSongSubmissions.list);
    expect(everywhere.find((s) => s.id === submission.id)).toMatchObject({
      song_id: songId,
      event_id: state.eventId,
      event_name: expect.any(String),
    });

    // The pair "partners and pairs" made: the user leading the song's partner.
    const pair = await ledger.hit(endpoints.pairs.findOrCreate, { body: { partner_id: state.partnerId! } });
    const body = { sessionId, divisionName: DIVISION, entityPairId: pair.id, songId };
    const checkin = await ledger.hit(endpoints.checkins.create, { body });
    state.checkinId = checkin.id;
    expect(checkin).toMatchObject({ sessionId, divisionName: DIVISION, initialQueue: "non_priority" });
    // One live entry per entity per session.
    await expect(api.post(endpoints.checkins.create.path(), body)).rejects.toMatchObject({ status: 409 });
    // An entry checked in under its division is not moved out of it.
    const movePath = endpoints.admin.moveEventSongSubmission.path({ id: submission.id });
    await expect(api.patch(movePath, { division: MOVED_DIVISION })).rejects.toMatchObject({
      status: 409,
      code: "SUBMISSION_CHECKED_IN",
    });

    const mine = (await ledger.hit(endpoints.checkins.mine)).find((c) => c.id === checkin.id);
    expect(mine).toMatchObject({
      sessionId,
      entityPairId: pair.id,
      songDisplayName: song!.display_name,
      queueType: "non_priority",
      queuePosition: 1,
      overallPosition: 1,
    });
    const waiting = await ledger.hit(endpoints.queue.waiting, { params: { sessionId } });
    expect(waiting.find((w) => w.checkinId === checkin.id)).toMatchObject({
      queueEntryId: mine!.queueEntryId,
      songId,
      subQueue: "non_priority",
    });

    await ledger.hit(endpoints.checkins.withdraw, { params: { id: checkin.id } });
    state.checkinId = undefined;
    expect((await ledger.hit(endpoints.checkins.mine)).some((c) => c.id === checkin.id)).toBe(false);
    expect((await ledger.hit(endpoints.queue.waiting, { params: { sessionId } })).some((w) => w.checkinId === checkin.id)).toBe(
      false
    );

    await waitForDriveJobs(
      "event copy",
      (jobs) => jobs.filter((j) => j.kind === "copy" && j.submission_id === submission.id),
      1
    );

    // The admin moves the entry to another division of the event: the same
    // submission, its copy moved into the new division's folder and renamed
    // by one move job.
    const moved = await ledger.hit(endpoints.admin.moveEventSongSubmission, {
      params: { id: submission.id },
      body: { division: MOVED_DIVISION },
    });
    expect(moved).toMatchObject({ id: submission.id, song_id: songId, division: MOVED_DIVISION });
    await waitForDriveJobs(
      "event copy move",
      (jobs) => jobs.filter((j) => j.kind === "move" && j.submission_id === submission.id),
      1
    );

    // Trash jobs carry only a file id, which the API never shows, so they
    // are told apart as the ones that were not there before.
    const before = new Set((await listDriveJobs()).map((j) => j.id));
    await ledger.hit(endpoints.eventSongSubmissions.remove, { params: { id: submission.id } });
    state.submissionId = undefined;
    const left = await ledger.hit(endpoints.eventSongSubmissions.list, { params: { eventId: state.eventId! } });
    expect(left.some((s) => s.id === submission.id)).toBe(false);
    await ledger.hit(endpoints.songs.remove, { params: { id: songId } });
    state.songId = undefined;
    expect((await ledger.hit(endpoints.songs.list)).some((s) => s.id === songId)).toBe(false);
    await waitForDriveJobs(
      "trash (event copy and song file)",
      (jobs) => jobs.filter((j) => j.kind === "trash" && !before.has(j.id)),
      2
    );
  }, 240_000);

  // The other side of a song: the admin owns a song whose partner row is
  // linked to the dancer user, enters it and checks in with it. The dancer
  // sees all three as shared — and may not withdraw any of them, which the
  // API refuses as well as the pages hiding it. The check-in is withdrawn
  // before the queue test, which counts the session's entries; the
  // submission and song go in the cleanup, after their Drive copy has had
  // time to be made.
  it("a linked partner sees the shared song, submission and check-in, and cannot withdraw them", async ({ skip }) => {
    const sessionId = state.sessionId!;
    const eventId = state.eventId!;
    const partnerId = state.linkedPartnerId!;
    const song = await uploadSong(
      `${RUN_PREFIX} shared ${Date.now()}`,
      partnerId,
      (id) => {
        state.sharedSongId = id;
      },
      skip
    );
    expect(song).toMatchObject({ partner_id: partnerId, shared_with_me: false });
    const submission = await ledger.hit(endpoints.eventSongSubmissions.create, {
      body: { event_id: eventId, song_id: song.id },
    });
    state.sharedSubmissionId = submission.id;
    const pair = await ledger.hit(endpoints.pairs.findOrCreate, { body: { partner_id: partnerId } });
    const checkin = await ledger.hit(endpoints.checkins.create, {
      body: { sessionId, divisionName: DIVISION, entityPairId: pair.id, songId: song.id },
    });
    state.sharedCheckinId = checkin.id;

    // The owner may withdraw both.
    const ownSubmissions = await ledger.hit(endpoints.eventSongSubmissions.list, { params: { eventId } });
    expect(ownSubmissions.find((s) => s.id === submission.id)?.can_withdraw).toBe(true);
    expect((await ledger.hit(endpoints.checkins.mine)).find((c) => c.id === checkin.id)?.canWithdraw).toBe(true);

    // The linked partner sees them, read-only.
    const as = dancer!.client;
    const shared = (await call(as, endpoints.songs.list)).find((s) => s.id === song.id);
    expect(shared).toMatchObject({ user_id: adminId, partner_id: partnerId, shared_with_me: true });
    // A song's audio check is its owner's and admins' only.
    expect(shared?.audio_check).toBeNull();
    const submissions = await call(as, endpoints.eventSongSubmissions.list, { params: { eventId } });
    expect(submissions.find((s) => s.id === submission.id)).toMatchObject({ song_id: song.id, can_withdraw: false });
    const everywhere = await call(as, endpoints.eventSongSubmissions.list);
    expect(everywhere.find((s) => s.id === submission.id)?.can_withdraw).toBe(false);
    const mine = await call(as, endpoints.checkins.mine);
    expect(mine.find((c) => c.id === checkin.id)).toMatchObject({ sessionId, entityPairId: pair.id, canWithdraw: false });
    await expectForbidden(call(as, endpoints.checkins.withdraw, { params: { id: checkin.id } }));

    await ledger.hit(endpoints.checkins.withdraw, { params: { id: checkin.id } });
    state.sharedCheckinId = undefined;
    expect((await call(as, endpoints.checkins.mine)).some((c) => c.id === checkin.id)).toBe(false);
  });

  // A taken slot (ENTITY_SLOT_TAKEN) names the submission holding it in
  // error.details, and whether the caller may replace it: only the one who
  // submitted it. Its submitter replaces it with replace, in one request;
  // the linked partner, who did not submit it, is refused with or without.
  it("a taken slot names its song, and only its submitter replaces it", async ({ skip }) => {
    const eventId = state.eventId!;
    const partnerId = state.linkedPartnerId!;
    const held = state.sharedSubmissionId!;
    const replacement = await uploadSong(
      `${RUN_PREFIX} replacement ${Date.now()}`,
      partnerId,
      (id) => {
        state.replacementSongId = id;
      },
      skip
    );
    const createPath = endpoints.eventSongSubmissions.create.path();
    const body = { event_id: eventId, song_id: replacement.id };
    const slotTaken = async (request: Promise<unknown>) => {
      const err = await request.then(
        () => null,
        (e: unknown) => e
      );
      expect(err).toBeInstanceOf(ApiStatusError);
      expect((err as ApiStatusError).status).toBe(409);
      expect((err as ApiStatusError).code).toBe("ENTITY_SLOT_TAKEN");
      const details = ((err as ApiStatusError).body as { error?: { details?: unknown } }).error?.details;
      return SlotTakenDetailsSchema.parse(details).submission;
    };

    // The owner, who submitted the shared song: can replace it.
    const own = await slotTaken(api.post(createPath, body));
    expect(own).toMatchObject({ id: held, song_id: state.sharedSongId, can_replace: true });
    expect(own.song_label).not.toBe("");

    // The linked partner did not submit it: cannot, and replace changes nothing.
    const as = dancer!.client;
    expect(await slotTaken(as.post(createPath, body))).toMatchObject({ id: held, can_replace: false });
    expect(await slotTaken(as.post(createPath, { ...body, replace: true }))).toMatchObject({ id: held, can_replace: false });

    // The owner replaces it: the old submission is withdrawn, the new one entered.
    const replaced = await ledger.hit(endpoints.eventSongSubmissions.create, { body: { ...body, replace: true } });
    expect(replaced).toMatchObject({ event_id: eventId, song_id: replacement.id });
    state.sharedSubmissionId = replaced.id;
    const listed = await ledger.hit(endpoints.eventSongSubmissions.list, { params: { eventId } });
    expect(listed.some((x) => x.id === held)).toBe(false);
    expect(listed.find((x) => x.id === replaced.id)?.song_id).toBe(replacement.id);
  });

  it("queue", async () => {
    const sessionId = state.sessionId!;
    for (const n of [1, 2, 3]) {
      await ledger.hit(endpoints.admin.injectCheckin, {
        body: {
          sessionId,
          divisionName: DIVISION,
          leaderFirstName: "Contract",
          leaderLastName: `Leader${n}`,
          followerFirstName: "Contract",
          followerLastName: `Follower${n}`,
          notes: RUN_PREFIX,
        },
      });
    }
    const injected = await ledger.hit(endpoints.admin.testCheckins);
    expect(injected.filter((t) => t.session_id === sessionId)).toHaveLength(3);

    await ledger.hit(endpoints.queue.priority, { params: { sessionId } });
    await ledger.hit(endpoints.queue.nonPriority, { params: { sessionId } });
    const waiting = await ledger.hit(endpoints.queue.waiting, { params: { sessionId } });
    expect(waiting).toHaveLength(3);

    const sameQueue = waiting.filter((w) => w.subQueue === waiting[0].subQueue);
    expect(sameQueue.length).toBeGreaterThanOrEqual(2);
    await ledger.hit(endpoints.queue.moveDown, { body: { queueEntryId: sameQueue[0].queueEntryId } });
    await ledger.hit(endpoints.queue.withdraw, { body: { queueEntryId: sameQueue[sameQueue.length - 1].queueEntryId } });

    // Open one slot in each queue; the scheduler fills them.
    await ledger.hit(endpoints.sessions.update, {
      params: { id: sessionId },
      body: { active_priority_max: 1, active_non_priority_max: 1 },
    });
    const first = await waitForActive(sessionId);
    // Check-in notes are for the event's staff: the staff route has them,
    // the public one leaves them out.
    const staffActive = await ledger.hit(endpoints.queue.activeStaff, { params: { sessionId } });
    expect(staffActive.find((e) => e.queueEntryId === first)?.notes).toBe(RUN_PREFIX);
    const publicActive = await ledger.hit(endpoints.queue.active, { params: { sessionId } });
    expect(publicActive.every((e) => e.notes === null)).toBe(true);
    await ledger.hit(endpoints.queue.complete, { body: { queueEntryId: first } });
    const second = await waitForActive(sessionId, [first]);
    await ledger.hit(endpoints.queue.incomplete, { body: { queueEntryId: second } });

    const runs = await ledger.hit(endpoints.runs.list, { params: { query: `session_id=${encodeURIComponent(sessionId)}` } });
    expect(runs.length).toBeGreaterThan(0);
    await ledger.hit(endpoints.runs.list);
  }, 240_000);
});

// The event's staff roles and its registration list: a test here counts
// both.
group("event staff and registrations", () => {
  it("a plain user is refused admin and event-staff routes", async () => {
    const as = dancer!.client;
    await expectForbidden(call(as, endpoints.admin.users));
    await expectForbidden(call(as, endpoints.admin.songs));
    await expectForbidden(call(as, endpoints.admin.developerAccess));
    await expectForbidden(call(as, endpoints.events.songSubmissions, { params: { id: state.eventId! } }));
    await expectForbidden(call(as, endpoints.events.registrations, { params: { id: state.eventId! } }));
    await expectForbidden(call(as, endpoints.events.staff, { params: { id: state.eventId! } }));
  });

  // An event's registration list: imported, marked, re-imported with the
  // marks kept, then cleared. The suite's event is deleted at the end, which
  // would remove the list too; clearing it here keeps the test self-contained.
  it("event registrations", async () => {
    const eventId = state.eventId!;
    const entries = [
      { division: "Classic (NASDE)", dancer_1: "Contract Leader", dancer_2: "Contract Follower" },
      { division: "Teams", dancer_1: "Contract Team" },
    ];
    const imported = await ledger.hit(endpoints.admin.importEventRegistrations, { params: { eventId }, body: { entries } });
    expect(imported.map((r) => [r.position, r.dancer_1, r.dancer_2])).toEqual([
      [0, "Contract Leader", "Contract Follower"],
      [1, "Contract Team", null],
    ]);
    const marked = await ledger.hit(endpoints.admin.updateEventRegistration, {
      params: { id: imported[0].id },
      body: { handled: true, note: "contract suite" },
    });
    expect(marked).toMatchObject({ id: imported[0].id, handled: true, note: "contract suite", linked_label: null });
    const again = await ledger.hit(endpoints.admin.importEventRegistrations, {
      params: { eventId },
      body: { entries: [entries[0]] },
    });
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ id: imported[0].id, handled: true, note: "contract suite" });
    const scratched = await ledger.hit(endpoints.admin.updateEventRegistration, {
      params: { id: imported[0].id },
      body: { scratched: true, hide_submission_ids: [] },
    });
    expect(scratched).toMatchObject({ scratched: true, hidden_submission_ids: [] });
    await ledger.hit(endpoints.admin.updateEventRegistration, { params: { id: imported[0].id }, body: { scratched: false } });
    expect(await ledger.hit(endpoints.admin.eventRegistrations, { params: { eventId } })).toHaveLength(1);
    // Songs on file for entries with no music in: read only, whatever it finds.
    const onFile = await ledger.hit(endpoints.admin.registrationSongsOnFile, { params: { eventId } });
    expect(onFile.every((r) => r.candidates.length > 0)).toBe(true);
    // Reminder emails about an entry marked handled: never due, so nobody is
    // written to. The one real send is the end-to-end suite's.
    expect(
      await ledger.hit(endpoints.admin.sendReminderEmails, {
        params: { eventId },
        body: { registration_ids: [imported[0].id] },
      })
    ).toEqual({ emailed: 0, entries: 0 });
    // The admin's own reminders, whatever they find, then "Not me" on an
    // entry (it goes with the entry when the suite's event is deleted).
    const reminders = await ledger.hit(endpoints.registrationReminders.list);
    expect(reminders.every((r) => r.event_status !== "completed")).toBe(true);
    await ledger.hit(endpoints.registrationReminders.dismiss, { params: { id: imported[0].id } });
    expect(
      (await ledger.hit(endpoints.registrationReminders.list)).some((r) => r.registration_id === imported[0].id)
    ).toBe(false);
    // "That's me" only takes one of the caller's possible matches: a dismissed
    // entry is not one, so the live API answers 404 (the success path is the
    // API's own integration tests).
    const notPossible = await ledger
      .hit(endpoints.registrationReminders.confirm, { params: { id: imported[0].id } })
      .catch((e: unknown) => e);
    expect(notPossible).toBeInstanceOf(ApiStatusError);
    expect((notPossible as ApiStatusError).status).toBe(404);
    ledger.mark(endpoints.registrationReminders.confirm);
    // The staff route answers the same list; an admin still sees the note.
    const forStaff = await ledger.hit(endpoints.events.registrations, { params: { id: eventId } });
    expect(forStaff).toHaveLength(1);
    expect(forStaff[0]).toMatchObject({ id: imported[0].id, note: "contract suite" });
    // The event's submissions by day, counted against the list just imported.
    const timeline = await ledger.hit(endpoints.events.submissionTimeline, { params: { id: eventId } });
    expect(timeline.events[0]).toMatchObject({ id: eventId, registrations: 1 });
    // The event-scoped writes, as an admin: import keeps the marks, then one
    // entry is added, marked and removed.
    // What a re-import would do, before it is done: nothing changes.
    const plan = await ledger.hit(endpoints.events.previewRegistrations, {
      params: { id: eventId },
      body: { entries: [entries[0], { division: "Masters", dancer_1: "Contract Planned" }] },
    });
    expect(plan.counts).toEqual({ kept: 1, renamed: 0, added: 1, removed: 0 });
    expect(await ledger.hit(endpoints.events.registrations, { params: { id: eventId } })).toHaveLength(1);
    const reimported = await ledger.hit(endpoints.events.importRegistrations, {
      params: { id: eventId },
      body: { entries: [entries[0]] },
    });
    expect(reimported[0]).toMatchObject({ id: imported[0].id, note: "contract suite" });
    const added = await ledger.hit(endpoints.events.addRegistration, {
      params: { id: eventId },
      body: { division: "Masters", dancer_1: "Contract Late", dancer_2: "Contract Signup" },
    });
    expect(added).toMatchObject({ position: 1, dancer_1: "Contract Late", handled: false });
    const handled = await ledger.hit(endpoints.events.updateRegistration, {
      params: { id: eventId, entryId: added.id },
      body: { handled: true },
    });
    expect(handled.handled).toBe(true);
    await ledger.hit(endpoints.events.removeRegistration, { params: { id: eventId, entryId: added.id } });
    // The add-only import: an entry already on the list is skipped, a new one
    // goes at the end, and the existing entry keeps its marks.
    const appended = await ledger.hit(endpoints.events.appendRegistrations, {
      params: { id: eventId },
      body: { entries: [entries[0], { division: "Masters", dancer_1: "Contract Appended" }] },
    });
    expect(appended).toEqual({ added: 1, skipped: 1 });
    const afterAppend = await ledger.hit(endpoints.events.registrations, { params: { id: eventId } });
    expect(afterAppend.map((r) => r.dancer_1)).toEqual([imported[0].dancer_1, "Contract Appended"]);
    expect(afterAppend[0]).toMatchObject({ id: imported[0].id, note: "contract suite" });
    await ledger.hit(endpoints.admin.importEventRegistrations, { params: { eventId }, body: { entries: [] } });
    expect(await ledger.hit(endpoints.admin.eventRegistrations, { params: { eventId } })).toEqual([]);
  });

  // The per-event staff routes, as an admin (who holds their scopes on every
  // event) calls them. Coordinator is granted to the test user itself: it
  // carries no Drive folder share, so nothing is queued.
  it("event staff", async () => {
    const me = await ledger.hit(endpoints.auth.me);
    const eventId = state.eventId!;
    await ledger.hit(endpoints.events.songSubmissions, { params: { id: eventId } });
    // Who matches depends on the event's data, so only the shape and the cap are pinned.
    const people = await ledger.hit(endpoints.events.people, { params: { id: eventId, q: "co" } });
    expect(people.length).toBeLessThanOrEqual(20);
    // Null until a share has recorded the folder; a URL to it after.
    const folder = await ledger.hit(endpoints.events.driveFolder, { params: { id: eventId } });
    expect(folder.url === null || folder.url === `https://drive.google.com/drive/folders/${folder.folder_id}`).toBe(true);
    // Empty until a share has recorded the folder; its division folders after.
    const divisions = await ledger.hit(endpoints.events.driveDivisions, { params: { id: eventId } });
    expect(divisions.every((d) => d.url === `https://drive.google.com/drive/folders/${d.folder_id}`)).toBe(true);
    // Null until the folder is shared and an FX song is copied in; a URL to it after.
    const fxFolder = await ledger.hit(endpoints.events.fxFolder, { params: { id: eventId } });
    expect(fxFolder.url === null || fxFolder.url === `https://drive.google.com/drive/folders/${fxFolder.folder_id}`).toBe(true);
    // Anyone with an account, by their whole email, for whoever grants staff.
    const byEmail = await ledger.hit(endpoints.events.personByEmail, { params: { id: eventId, email: me.email ?? "" } });
    expect(byEmail.user_id).toBe(me.id);
    const granted = await ledger.hit(endpoints.events.grantStaff, { params: { id: eventId, userId: me.id, role: "coordinator" } });
    expect(granted).toMatchObject({ event_id: eventId, user_id: me.id, role: "coordinator" });
    const staff = await ledger.hit(endpoints.events.staff, { params: { id: eventId } });
    expect(staff.some((s) => s.user_id === me.id && s.role === "coordinator")).toBe(true);
    // A staff grant connects the test user to the event, so its partners can
    // be read for an upload on its behalf. Only the shape is pinned.
    const partners = await ledger.hit(endpoints.events.personPartners, { params: { id: eventId, userId: me.id } });
    expect(partners.every((p) => typeof p.id === "string")).toBe(true);
    const withRole = await ledger.hit(endpoints.auth.me);
    expect(withRole.event_roles).toContainEqual({ event_id: eventId, role: "coordinator" });
    await ledger.hit(endpoints.events.revokeStaff, { params: { id: eventId, userId: me.id, role: "coordinator" } });
    expect((await ledger.hit(endpoints.events.staff, { params: { id: eventId } })).some((s) => s.user_id === me.id)).toBe(false);
  });

  // The same routes as a staff member, not an admin: each role's scopes hold
  // on the event it was granted for and nowhere else. A coordinator reads
  // the event's entries and people but not its staff list, which takes an
  // event manager. Event manager is revoked as soon as it has been checked:
  // its grant queues a Drive folder share, which finds the role gone and
  // does nothing.
  it("a staff member reaches an event's staff routes on that event only", async () => {
    const eventId = state.eventId!;
    const other = await ledger.hit(endpoints.events.create, {
      body: {
        name: `${RUN_PREFIX} other ${new Date().toISOString()}`,
        start_date: dateIn(TIMEZONE, 30),
        end_date: dateIn(TIMEZONE, 31),
        timezone: TIMEZONE,
      },
    });
    state.otherEventId = other.id;
    const as = staff!.client;
    const role = (r: "coordinator" | "event-manager") => ({ params: { id: eventId, userId: staffId, role: r } });

    await expectForbidden(call(as, endpoints.events.people, { params: { id: eventId, q: "co" } }));
    await ledger.hit(endpoints.events.grantStaff, role("coordinator"));
    expect((await call(as, endpoints.auth.me)).event_roles).toContainEqual({ event_id: eventId, role: "coordinator" });
    await call(as, endpoints.events.people, { params: { id: eventId, q: "co" } });
    await call(as, endpoints.events.songSubmissions, { params: { id: eventId } });
    // A coordinator keeps the registration list, without the admin's notes.
    expect((await call(as, endpoints.events.registrations, { params: { id: eventId } })).every((r) => r.note === null)).toBe(true);
    const added = await call(as, endpoints.events.addRegistration, {
      params: { id: eventId },
      body: { division: "Classic", dancer_1: "Contract Coordinator Entry" },
    });
    expect(added.note).toBeNull();
    await call(as, endpoints.events.updateRegistration, { params: { id: eventId, entryId: added.id }, body: { handled: true } });
    await call(as, endpoints.events.removeRegistration, { params: { id: eventId, entryId: added.id } });
    await expectForbidden(
      call(as, endpoints.events.addRegistration, { params: { id: other.id }, body: { division: "Classic", dancer_1: "X" } })
    );
    await expectForbidden(call(as, endpoints.events.staff, { params: { id: eventId } }));
    await expectForbidden(call(as, endpoints.events.personByEmail, { params: { id: eventId, email: "x@example.com" } }));
    await expectForbidden(call(as, endpoints.events.driveDivisions, { params: { id: eventId } }));
    await expectForbidden(call(as, endpoints.events.fxFolder, { params: { id: eventId } }));
    await expectForbidden(call(as, endpoints.events.people, { params: { id: other.id, q: "co" } }));
    await expectForbidden(call(as, endpoints.events.songSubmissions, { params: { id: other.id } }));
    await expectForbidden(call(as, endpoints.events.registrations, { params: { id: other.id } }));
    await expectForbidden(call(as, endpoints.admin.users));

    await ledger.hit(endpoints.events.grantStaff, role("event-manager"));
    try {
      const list = await call(as, endpoints.events.staff, { params: { id: eventId } });
      expect(list.filter((s) => s.user_id === staffId).map((s) => s.role).sort()).toEqual(["coordinator", "event-manager"]);
      await expectForbidden(call(as, endpoints.events.staff, { params: { id: other.id } }));
      // An event manager moves the dates (yesterday to tomorrow) only so far; a refusal changes nothing.
      // They add another event manager, and only an admin removes one. The
      // admin is the other one: the dancer has to stay a plain user for the
      // tests running beside this one.
      const second = { params: { id: eventId, userId: adminId, role: "event-manager" as const } };
      await call(as, endpoints.events.grantStaff, second);
      await expectForbidden(call(as, endpoints.events.revokeStaff, second));
      await call(api, endpoints.events.revokeStaff, second);
      const moveTo = (days: number) => ({ params: { id: eventId }, body: { end_date: dateIn(TIMEZONE, days) } });
      expect((await call(as, endpoints.events.update, moveTo(20))).end_date).toBe(dateIn(TIMEZONE, 20));
      await expectForbidden(call(as, endpoints.events.update, moveTo(60)));
      expect((await call(as, endpoints.events.get, { params: { id: eventId } })).end_date).toBe(dateIn(TIMEZONE, 20));
      await call(as, endpoints.events.update, moveTo(1));
    } finally {
      await ledger.hit(endpoints.events.revokeStaff, role("event-manager"));
    }
    await ledger.hit(endpoints.events.revokeStaff, role("coordinator"));
    expect((await call(as, endpoints.auth.me)).event_roles.some((r) => r.event_id === eventId)).toBe(false);
    await expectForbidden(call(as, endpoints.events.people, { params: { id: eventId, q: "co" } }));

    await ledger.hit(endpoints.events.remove, { params: { id: other.id } });
    state.otherEventId = undefined;
  });

  // DJ song lists, as an admin (who holds the DJ scopes on every event) and
  // as a plain user granted the dj role: each sees the other's matching song
  // as text only.
  it("DJ song lists", async () => {
    const eventId = state.eventId!;
    const ev = { params: { id: eventId } };
    const vdj = [
      "#EXTVDJ:<filesize>6770499</filesize><artist>Contract Artist</artist><title>Contract Opener</title><songlength>196.368</songlength>",
      "/Users/demo/Music/Contract Opener.mp3",
      "#EXTVDJ:<filesize>964176</filesize><artist>---</artist><title>---SILENCE---</title><remix>---</remix><songlength>30.093</songlength>",
      "/Users/demo/Music/Silence 30s.mp3",
      "#EXTVDJ:<filesize>1444971</filesize><artist>Contract Band</artist><title>Contract Anthem</title><remix>Radio Edit</remix><songlength>90.175</songlength>",
      "/Users/demo/Music/Contract Anthem.mp3",
      "",
    ].join("\n");
    const parsed = await ledger.hit(endpoints.events.parseDjSongs, { ...ev, body: { text: vdj, filename: "set.m3u" } });
    expect(parsed).toMatchObject({ format: "vdj_m3u", skipped: 1, unreadable: [] });
    const entries = parsed.entries.map((e) => ({ title: e.title, artist: e.artist, remix: e.remix, raw: e.raw, path: e.path }));
    expect(entries.map((e) => e.title)).toEqual(["Contract Opener", "Contract Anthem"]);
    // A djay Pro set names each file by URL: read as the local path.
    const djay = await ledger.hit(endpoints.events.parseDjSongs, {
      ...ev,
      body: {
        text: [
          '"Title","Artist","Album","Time","BPM","Key","URL","Start Time","Deck"',
          '"Contract Opener","Contract Artist","Contract Album","03:16","108.0","Db","file:///Users/demo/Music/Contract%20Opener.mp3","2026-11-22T18:38:30Z","1"',
          "",
        ].join("\n"),
        filename: "DJ_Set.csv",
      },
    });
    expect(djay).toMatchObject({ format: "csv", skipped: 0, unreadable: [] });
    expect(djay.entries.map((e) => [e.title, e.artist, e.path])).toEqual([
      ["Contract Opener", "Contract Artist", "/Users/demo/Music/Contract Opener.mp3"],
    ]);
    // Plain lines label nothing: title, then artist.
    const plain = await ledger.hit(endpoints.events.parseDjSongs, { ...ev, body: { text: "Contract Opener - Contract Artist" } });
    expect(plain.entries.map((e) => [e.title, e.artist])).toEqual([["Contract Opener", "Contract Artist"]]);
    // Each song names its own contest, round and heat: the second also in another contest.
    const inDivision = { division: "Contract Division", level: "Novice", contest_type: "Jack & Jill" };
    const inOther = { division: "Contract Strictly", level: "Advanced", contest_type: "Strictly" };
    const body = {
      entries: [
        { ...entries[0], ...inDivision, round: "prelims" as const, heat: 1 },
        { ...entries[1], ...inDivision, round: "prelims" as const, heat: 2 },
        { ...entries[0], ...inOther, heat: null },
      ],
    };
    const plan = await ledger.hit(endpoints.events.previewDjSongsImport, { ...ev, body });
    expect(plan.counts).toEqual({ kept: 0, moved: 0, renamed: 0, added: 3, removed: 0 });
    const imported = await ledger.hit(endpoints.events.importDjSongs, {
      ...ev,
      body: { ...body, fingerprint: plan.fingerprint },
    });
    expect(imported.map((r) => [r.division, r.round, r.heat, r.title, r.position, r.level])).toEqual([
      ["Contract Division", "prelims", 1, "Contract Opener", 0, "Novice"],
      ["Contract Division", "prelims", 2, "Contract Anthem", 1, "Novice"],
      ["Contract Strictly", null, null, "Contract Opener", 0, "Advanced"],
    ]);
    // The song in both contests is flagged on each, as the caller's own.
    expect(imported.map((r) => r.own_matches.map((m) => [m.level, m.division, m.round, m.heat]))).toEqual([
      [["exact", "Contract Strictly", null, null]],
      [],
      [["exact", "Contract Division", "prelims", 1]],
    ]);
    // One song to the first heat of another round.
    const moved = await ledger.hit(endpoints.events.previewDjSongsImport, {
      ...ev,
      body: { entries: body.entries.map((e) => (e.heat === 2 ? { ...e, round: "semifinals" as const, heat: 1 } : e)) },
    });
    expect(moved.counts).toEqual({ kept: 2, moved: 1, renamed: 0, added: 0, removed: 0 });
    expect(moved.moved).toMatchObject([{ title: "Contract Anthem", from_round: "prelims", from_heat: 2, round: "semifinals", heat: 1 }]);
    // Another round on its own: the one already there is left alone, and importing it again changes nothing.
    const finals = { entries: [{ ...entries[1], ...inDivision, round: "finals" as const, heat: null }] };
    const finalsPlan = await ledger.hit(endpoints.events.previewDjSongsImport, { ...ev, body: finals });
    expect(finalsPlan.counts).toEqual({ kept: 0, moved: 0, renamed: 0, added: 1, removed: 0 });
    const withFinals = await ledger.hit(endpoints.events.importDjSongs, { ...ev, body: { ...finals, fingerprint: finalsPlan.fingerprint } });
    const rounds = withFinals.filter((r) => r.division === "Contract Division");
    expect(rounds.map((r) => [r.round, r.heat, r.title, r.position])).toEqual([
      ["prelims", 1, "Contract Opener", 0],
      ["prelims", 2, "Contract Anthem", 1],
      ["finals", null, "Contract Anthem", 2],
    ]);
    const finalsAgain = await ledger.hit(endpoints.events.previewDjSongsImport, { ...ev, body: finals });
    expect(finalsAgain.counts).toEqual({ kept: 1, moved: 0, renamed: 0, added: 0, removed: 0 });
    await ledger.hit(endpoints.events.removeDjSong, { params: { id: eventId, entryId: rounds[2].id } });
    await ledger.hit(endpoints.events.importDjSongs, { ...ev, body: { division: "Contract Strictly", entries: [] } });
    // A song by hand: added, edited, removed.
    const added = await ledger.hit(endpoints.events.addDjSong, {
      ...ev,
      body: { division: "Contract Division", title: "Contract Extra", artist: "Contract Artist" },
    });
    const edited = await ledger.hit(endpoints.events.updateDjSong, {
      params: { id: eventId, entryId: added.id },
      body: { remix: "Contract Edit", round: "finals", heat: 3 },
    });
    expect(edited).toMatchObject({ id: added.id, remix: "Contract Edit", round: "finals", heat: 3 });
    await ledger.hit(endpoints.events.removeDjSong, { params: { id: eventId, entryId: added.id } });

    // A plain user is refused until granted the dj role, then shares one song.
    const as = staff!.client;
    const dj = { params: { id: eventId, userId: staffId, role: "dj" as const } };
    await expectForbidden(call(as, endpoints.events.myDjSongs, ev));
    await ledger.hit(endpoints.events.grantStaff, dj);
    try {
      await call(as, endpoints.events.importDjSongs, {
        ...ev,
        body: {
          division: "Contract Other Division",
          // Blank, as the page sends a level and contest type left empty.
          level: "",
          contest_type: "",
          entries: [{ title: "contract anthem", artist: "CONTRACT BAND", remix: "Radio Edit" }],
        },
      });
      const theirs = await call(as, endpoints.events.myDjSongs, ev);
      expect(theirs).toHaveLength(1);
      expect(theirs[0].matches).toEqual([{ level: "exact", text: "Contract Anthem (Radio Edit) - Contract Band" }]);
      // A song is checked before it is on a list: someone else's as text only, one's own with where it is.
      const opener = { id: eventId, title: "contract opener", artist: "Contract Artist" };
      expect(await call(as, endpoints.events.checkDjSong, { params: opener })).toEqual({
        matches: [{ level: "exact", text: "Contract Opener - Contract Artist" }],
        own_matches: [],
      });
      const ownCheck = await ledger.hit(endpoints.events.checkDjSong, { params: opener });
      expect(ownCheck).toMatchObject({ matches: [], own_matches: [{ level: "exact", division: "Contract Division", round: "prelims", heat: 1 }] });
      expect(await call(as, endpoints.events.checkDjSong, { params: { ...opener, title: "Contract Nothing Like It", artist: "Nobody" } })).toEqual({
        matches: [],
        own_matches: [],
      });
      // The DJ is told of a round the admin has songs for, before and after importing there; heats aside.
      const asDj = { id: eventId, division: "contract division" };
      expect(await ledger.hit(endpoints.events.djSongsRoundShared, { params: { ...asDj, round: "prelims" } })).toEqual({ shared: false });
      expect(await call(as, endpoints.events.djSongsRoundShared, { params: { ...asDj, round: "prelims" } })).toEqual({ shared: true });
      expect(await call(as, endpoints.events.djSongsRoundShared, { params: { ...asDj, round: "finals" } })).toEqual({ shared: false });
      const there = { entries: [{ ...inDivision, title: "Contract Guest", round: "prelims" as const, heat: 3 }] };
      const sharedPlan = await call(as, endpoints.events.previewDjSongsImport, { ...ev, body: there });
      expect(sharedPlan.shared_rounds).toEqual([{ division: "Contract Division", round: "prelims" }]);
      const guests = await call(as, endpoints.events.importDjSongs, { ...ev, body: there });
      expect(guests.map((r) => [r.title, r.round_shared])).toEqual([["Contract Guest", true], ["contract anthem", false]]);
      await call(as, endpoints.events.removeDjSong, { params: { id: eventId, entryId: guests[0].id } });
      const mine = await ledger.hit(endpoints.events.myDjSongs, ev);
      const anthem = mine.find((r) => r.title === "Contract Anthem")!;
      expect(anthem.matches).toEqual([{ level: "exact", text: "contract anthem (Radio Edit) - CONTRACT BAND" }]);
      // An admin keeps a DJ's list for them; a DJ keeps only their own.
      const theirList = { id: eventId, onBehalfOf: staffId };
      const forThem = await ledger.hit(endpoints.events.addDjSong, {
        params: theirList,
        body: { division: "Contract Other Division", title: "Contract Favour" },
      });
      expect((await call(as, endpoints.events.myDjSongs, ev)).map((r) => r.id)).toContain(forThem.id);
      await expectForbidden(call(as, endpoints.events.myDjSongs, { params: { id: eventId, onBehalfOf: adminId } }));
      await ledger.hit(endpoints.events.removeDjSong, { params: { ...theirList, entryId: forThem.id } });
      // A DJ does not see every list; the admin does, with the match.
      await expectForbidden(call(as, endpoints.events.allDjSongs, ev));
      const all = await ledger.hit(endpoints.events.allDjSongs, ev);
      expect(all.entries).toHaveLength(3);
      expect(all.matches.map((m) => m.level)).toEqual(["exact"]);
      expect(all.own_matches).toEqual([]);
      await call(as, endpoints.events.importDjSongs, {
        ...ev,
        body: { division: "Contract Other Division", entries: [] },
      });
    } finally {
      await ledger.hit(endpoints.events.revokeStaff, dj);
    }
    await ledger.hit(endpoints.events.importDjSongs, { ...ev, body: { division: "Contract Division", entries: [] } });
    expect(await ledger.hit(endpoints.events.myDjSongs, ev)).toEqual([]);
  });

  // The DJ plays the music and Routines runs the floor trials: each role
  // reaches its own routes on the event and not the other's, and one person
  // may hold both. The site gates its menus on the same split.
  it("the DJ and Routines roles split the music from the floor trials", async () => {
    const eventId = state.eventId!;
    const sessionId = state.sessionId!;
    const as = staff!.client;
    const grant = (r: "dj" | "routines") => ({ params: { id: eventId, userId: staffId, role: r } });
    const ev = { params: { id: eventId } };
    const runsOfEvent = { params: { query: `event_id=${encodeURIComponent(eventId)}` } };

    await ledger.hit(endpoints.events.grantStaff, grant("dj"));
    try {
      // The DJ: the music, its FX, the lists to read and their own songs.
      await call(as, endpoints.events.driveFolder, ev);
      await call(as, endpoints.events.fx, ev);
      await call(as, endpoints.events.songSubmissions, ev);
      await call(as, endpoints.events.myDjSongs, ev);
      // No floor trials.
      await expectForbidden(call(as, endpoints.queue.priority, { params: { sessionId } }));
      await expectForbidden(call(as, endpoints.runs.list, runsOfEvent));

      const granted = await ledger.hit(endpoints.events.grantStaff, grant("routines"));
      expect(granted).toMatchObject({ event_id: eventId, user_id: staffId, role: "routines" });
      try {
        const roles = (await call(as, endpoints.auth.me)).event_roles.filter((r) => r.event_id === eventId);
        expect(roles.map((r) => r.role).sort()).toEqual(["dj", "routines"]);
        const list = await ledger.hit(endpoints.events.staff, ev);
        expect(list.filter((x) => x.user_id === staffId).map((x) => x.role).sort()).toEqual(["dj", "routines"]);
        // Both roles' routes, while both are held.
        await call(as, endpoints.queue.priority, { params: { sessionId } });
        await call(as, endpoints.runs.list, runsOfEvent);
        await call(as, endpoints.events.myDjSongs, ev);
      } finally {
        await ledger.hit(endpoints.events.revokeStaff, grant("routines"));
      }
    } finally {
      await ledger.hit(endpoints.events.revokeStaff, grant("dj"));
    }

    // Routines alone: the floor trials and the music to read, not the DJ's songs.
    await ledger.hit(endpoints.events.grantStaff, grant("routines"));
    try {
      await call(as, endpoints.queue.priority, { params: { sessionId } });
      await call(as, endpoints.runs.list, runsOfEvent);
      await call(as, endpoints.events.driveFolder, ev);
      await call(as, endpoints.events.fx, ev);
      await expectForbidden(call(as, endpoints.events.myDjSongs, ev));
    } finally {
      await ledger.hit(endpoints.events.revokeStaff, grant("routines"));
    }
    expect((await call(as, endpoints.auth.me)).event_roles.some((r) => r.event_id === eventId)).toBe(false);
  });
});

// Tests that count nothing another group changes.
group("everything else", () => {
  it("rejects every non-public endpoint without a token, with the error envelope", async () => {
    const anon = makeClient(cfg.apiUrl, null);
    const params = {
      id: "contract-probe",
      sessionId: "contract-probe",
      eventId: "contract-probe",
      userId: "contract-probe",
      role: "coordinator",
    };
    const wrong: string[] = [];
    for (const ep of allEndpoints()) {
      if (PROBE_EXEMPT.has(ep.id)) continue;
      const res = await anon.raw(ep.method, ep.path(params), ep.method === "GET" ? undefined : {});
      if (ep.access === "public") {
        if (res.status === 401 || res.status === 403) wrong.push(`${ep.id}: public but ${res.status}`);
        continue;
      }
      if (res.status !== 401) {
        wrong.push(`${ep.id}: expected 401, got ${res.status}`);
        continue;
      }
      const body = (await res.json().catch(() => null)) as { error?: { code?: unknown; message?: unknown } } | null;
      if (typeof body?.error?.code !== "string" || typeof body?.error?.message !== "string") {
        wrong.push(`${ep.id}: 401 without the {error:{code,message}} envelope`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("profile", async () => {
    const me = await ledger.hit(endpoints.auth.me);
    await ledger.hit(endpoints.auth.updateMe, {
      body: { firstName: me.first_name || "Contract", lastName: me.last_name || "User" },
    });
  });

  // One request, so one Discord message on development. The admin asks for
  // itself and is approved, makes and removes a key, and loses access again.
  it("developer access", async () => {
    const userId = adminId;
    const before = await ledger.hit(endpoints.developerAccess.get);
    // What a run that died left behind.
    if (before?.status === "requested") await call(api, endpoints.admin.declineDeveloperAccess, { params: { userId } });
    if (before?.status === "approved") await call(api, endpoints.admin.withdrawDeveloperAccess, { params: { userId } });

    const body = { platform_name: `${RUN_PREFIX} Platform`, platform_url: "https://example.com", purpose: "Contract suite" };
    const asked = await ledger.hit(endpoints.developerAccess.request, { body });
    expect(asked).toMatchObject({ ...body, status: "requested", decided_at: null });
    await expectForbidden(call(api, endpoints.developerAccess.keys));
    expect((await ledger.hit(endpoints.admin.developerAccess)).find((a) => a.user_id === userId)?.status).toBe("requested");

    expect((await ledger.hit(endpoints.admin.approveDeveloperAccess, { params: { userId } })).status).toBe("approved");
    try {
      const { key, ...made } = await ledger.hit(endpoints.developerAccess.createKey, { body: { label: "Contract" } });
      expect(key.startsWith("djt_")).toBe(true);
      expect(await ledger.hit(endpoints.developerAccess.keys)).toEqual([made]);
      await ledger.hit(endpoints.developerAccess.removeKey, { params: { id: made.id } });
      expect(await ledger.hit(endpoints.developerAccess.keys)).toEqual([]);
    } finally {
      const ended = await ledger.hit(endpoints.admin.withdrawDeveloperAccess, { params: { userId } });
      expect(ended).toMatchObject({ status: "withdrawn", key_count: 0 });
    }
  });

  it("teams", async () => {
    const team = await ledger.hit(endpoints.teams.create, { body: { identifier: `Contract Team ${Date.now()}` } });
    state.teamId = team.id;
    await ledger.hit(endpoints.teams.update, { params: { id: team.id }, body: { identifier: `Contract Team ${Date.now()} B` } });
    await ledger.hit(endpoints.teams.list);
    await ledger.hit(endpoints.teams.remove, { params: { id: team.id } });
    state.teamId = undefined;
  });

  it("managed partnerships", async () => {
    const body = {
      leader_first_name: "Contract",
      leader_last_name: "Leader",
      follower_first_name: "Contract",
      follower_last_name: "Follower",
    };
    const mp = await ledger.hit(endpoints.managedPartnerships.create, { body });
    state.managedPartnershipId = mp.id;
    await ledger.hit(endpoints.managedPartnerships.update, {
      params: { id: mp.id },
      body: { ...body, follower_last_name: "Follows" },
    });
    await ledger.hit(endpoints.managedPartnerships.list);
    await ledger.hit(endpoints.managedPartnerships.remove, { params: { id: mp.id } });
    state.managedPartnershipId = undefined;
  });

  // The audio check limits are public and as the API is configured
  // (api-deejaytools ADR-0019): the web app shows them, never a number of
  // its own.
  it("audio check limits, public", async () => {
    const limits = await ledger.hit(endpoints.audioChecks.limits);
    expect(Number.isInteger(limits.checks_per_day) && limits.checks_per_day > 0).toBe(true);
    expect(Number.isInteger(limits.recheck_wait_hours) && limits.recheck_wait_hours > 0).toBe(true);
  });

  // The music standard is public (api-deejaytools ADR-0019): the web app's
  // Music standard page is built from it.
  it("the music standard, public", async () => {
    const standard = await ledger.hit(endpoints.audioChecks.standard);
    expect(standard.version).not.toBe("");
    expect(standard.formats.map((f) => f.id)).toContain("wav");
    const loudness = standard.rules.find((r) => r.id === "integrated_loudness");
    expect(loudness).toMatchObject({ check: "within", unit: "LUFS" });
  });

  // A song given as a link (api-deejaytools ADR-0019): sent to SH Labs as
  // an ISRC, never fetched by the API, and answered with every standard rule
  // unmeasured. Whatever SH Labs answers, the AI result has a status.
  it("audio check of a link, by SH Labs only", async () => {
    const check = await ledger.hit(endpoints.audioChecks.checkLink, { body: { link: "USRC17607839" } });
    expect(check.status).toBe("checked");
    expect(check.rules.length).toBeGreaterThan(0);
    expect(new Set(check.rules.map((r) => r.status))).toEqual(new Set(["unmeasured"]));
    expect(check.ai?.status).toMatch(/^(checked|error|not_configured)$/);
  });

  // FX music (api-deejaytools ADR-0015), as an admin: a category, a pool
  // song uploaded in chunks with the app's own upload code and stored in
  // Drive in the background, added to the run's event and taken off again,
  // then the song and category removed (afterAll removes them if this fails).
  it("FX music: the pool, its categories, and an event's FX", async ({ skip }) => {
    const eventId = state.eventId!;
    const category = await ledger.hit(endpoints.fx.createCategory, { body: { name: `${RUN_PREFIX} FX ${Date.now()}` } });
    state.fxCategoryId = category.id;
    await ledger.hit(endpoints.fx.renameCategory, { params: { id: category.id }, body: { name: `${category.name} B` } });
    expect((await ledger.hit(endpoints.fx.categories)).some((c) => c.id === category.id)).toBe(true);

    const { uploadSongInChunks } = await import("@/lib/chunkedSongUpload");
    const bytes = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0, ...new Uint8Array(4096).fill(0x55)]);
    await uploadSongInChunks({
      file: new File([bytes], "contract-fx.mp3", { type: "audio/mpeg" }),
      getToken: () => session.token(),
      endpoint: endpoints.fx.uploadChunk,
      buildFormFields: () => ({ title: `${RUN_PREFIX} horn`, category_id: category.id }),
      retryDelayMs: 0,
    });
    ledger.mark(endpoints.fx.uploadChunk);
    const deadline = Date.now() + DRIVE_JOB_TIMEOUT_MS;
    let song = (await ledger.hit(endpoints.fx.songs)).find((s) => s.category_id === category.id);
    expect(song).toBeDefined();
    state.fxSongId = song!.id;
    if (!SONG_BUILDS) skip(NO_SONG_BUILDS);
    while (!song!.ready) {
      if (Date.now() > deadline) throw new Error("The FX song was not stored in Google Drive in time.");
      await sleep(5_000);
      song = (await ledger.hit(endpoints.fx.songs)).find((s) => s.id === state.fxSongId);
    }
    await ledger.hit(endpoints.fx.updateSong, { params: { id: song!.id }, body: { title: `${RUN_PREFIX} big horn` } });

    const added = await ledger.hit(endpoints.events.addFx, { params: { id: eventId }, body: { fx_song_id: song!.id } });
    expect(added).toMatchObject({ event_id: eventId, fx_song_id: song!.id, in_pool: true });
    expect((await ledger.hit(endpoints.events.fx, { params: { id: eventId } })).some((f) => f.id === added.id)).toBe(true);
    await ledger.hit(endpoints.events.removeFx, { params: { id: eventId, eventFxId: added.id } });

    // A song uploaded for the event only: on the event at once, never in the
    // pool, and removed with its place on the event.
    const eventBytes = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0, ...new Uint8Array(4096).fill(0x66)]);
    await uploadSongInChunks({
      file: new File([eventBytes], "contract-event-fx.mp3", { type: "audio/mpeg" }),
      getToken: () => session.token(),
      endpoint: endpoints.events.uploadFxChunk,
      params: { id: eventId },
      buildFormFields: () => ({ title: `${RUN_PREFIX} walk-on`, category_id: category.id }),
      retryDelayMs: 0,
    });
    ledger.mark(endpoints.events.uploadFxChunk);
    const own = (await ledger.hit(endpoints.events.fx, { params: { id: eventId } })).find(
      (f) => f.title === `${RUN_PREFIX} walk-on`
    );
    expect(own).toMatchObject({ event_only: true, in_pool: false });
    expect((await ledger.hit(endpoints.fx.songs)).some((s) => s.id === own!.fx_song_id)).toBe(false);
    await ledger.hit(endpoints.events.removeFx, { params: { id: eventId, eventFxId: own!.id } });

    // A shared sub-category, and the event's own category with one of its own.
    const sub = await ledger.hit(endpoints.fx.createCategory, {
      body: { name: `${RUN_PREFIX} judge`, parent_id: category.id },
    });
    expect(sub).toMatchObject({ parent_id: category.id, event_id: null });
    await ledger.hit(endpoints.fx.removeCategory, { params: { id: sub.id } });
    const jingle = await ledger.hit(endpoints.events.createFxCategory, {
      params: { id: eventId },
      body: { name: `${RUN_PREFIX} jingle` },
    });
    const option = await ledger.hit(endpoints.events.createFxCategory, {
      params: { id: eventId },
      body: { name: "Short", parent_id: jingle.id },
    });
    await ledger.hit(endpoints.events.renameFxCategory, {
      params: { id: eventId, categoryId: option.id },
      body: { name: "Shorter" },
    });
    const ownCategories = await ledger.hit(endpoints.events.fxCategories, { params: { id: eventId } });
    expect(ownCategories.map((c) => c.id)).toEqual(expect.arrayContaining([jingle.id, option.id]));
    await ledger.hit(endpoints.events.removeFxCategory, { params: { id: eventId, categoryId: option.id } });
    await ledger.hit(endpoints.events.removeFxCategory, { params: { id: eventId, categoryId: jingle.id } });

    await ledger.hit(endpoints.fx.removeSong, { params: { id: song!.id } });
    state.fxSongId = undefined;
    await ledger.hit(endpoints.fx.removeCategory, { params: { id: category.id } });
    state.fxCategoryId = undefined;
  }, 240_000);

  // Up to Stripe's page, and never past it: no payment, so no event. Without
  // Stripe's test keys on the dev API buying is off, which it must say itself.
  it("event purchases", async () => {
    const offer = await ledger.hit(endpoints.eventPurchases.offer);
    // The same details on every run: an unpaid purchase is picked up again
    // rather than piling up.
    const body = {
      name: `${RUN_PREFIX} purchase`,
      start_date: "2035-06-01",
      end_date: "2035-06-03",
      timezone: "America/Chicago",
    };
    const as = dancer!.client;
    if (!offer.available) {
      expect(offer).toEqual({ available: false, amount: null, currency: null });
      await expect(call(as, endpoints.eventPurchases.start, { body })).rejects.toMatchObject({ status: 409 });
      ledger.skip(endpoints.eventPurchases.start, "Stripe is not set up on the dev API");
      ledger.skip(endpoints.eventPurchases.get, "Stripe is not set up on the dev API");
    } else {
      const started = await call(as, endpoints.eventPurchases.start, { body });
      expect(started).toMatchObject({ ...body, status: "pending", amount: offer.amount, event_id: null });
      expect(new URL(started.checkout_url!).hostname).toBe("checkout.stripe.com");
      expect((await call(as, endpoints.eventPurchases.start, { body })).id).toBe(started.id);
      expect(await call(as, endpoints.eventPurchases.get, { params: { id: started.id } })).toEqual(started);
      // Nobody else's, an admin's included.
      await expect(call(api, endpoints.eventPurchases.get, { params: { id: started.id } })).rejects.toMatchObject({
        status: 404,
      });
      ledger.mark(endpoints.eventPurchases.start);
      ledger.mark(endpoints.eventPurchases.get);
    }
    expect(await ledger.hit(endpoints.eventPurchases.list)).toEqual([]);
  });

  it("the user's own lists", async () => {
    await ledger.hit(endpoints.songs.list);
    await ledger.hit(endpoints.checkins.mine);
    await ledger.hit(endpoints.eventSongSubmissions.list);
    await ledger.hit(endpoints.eventSongSubmissions.list, { params: { eventId: state.eventId! } });
  });

  it("admin reads", async () => {
    const me = await ledger.hit(endpoints.auth.me);
    const users = await ledger.hit(endpoints.admin.users, { params: { q: me.email ?? undefined } });
    expect(users.some((u) => u.id === me.id)).toBe(true);
    await ledger.hit(endpoints.admin.users);
    // Re-asserting the caller's own admin role is the one role change that
    // cannot lock anyone out.
    await ledger.hit(endpoints.admin.setUserRole, { params: { id: me.id }, body: { role: "admin" } });
    await ledger.hit(endpoints.admin.userPartners, { params: { id: me.id } });
    await ledger.hit(endpoints.admin.userEventSongSubmissions, { params: { id: me.id, eventId: state.eventId! } });
    await ledger.hit(endpoints.admin.songs);
    await ledger.hit(endpoints.admin.eventSongSubmissions, { params: { eventId: state.eventId! } });
  });

  it("rejects what the contract says it must", async () => {
    // A 404 must come back as the error envelope, not a bare body.
    await expect(api.get(endpoints.events.get.path({ id: "contract-missing" }))).rejects.toBeInstanceOf(ApiStatusError);
  });
});

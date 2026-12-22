import type { Page } from "@playwright/test";
import { songLabel } from "../src/lib/songLabel";
import { e2eConfig } from "./env";
import {
  Api,
  dateIn,
  expect,
  NO_SONG_BUILDS,
  RUN_ID,
  signIn,
  silentWav,
  SONG_BUILDS,
  test,
  waitForSongBuild,
  type Song,
} from "./fixtures";

/**
 * A dancer's floor trial day, through the screens they use, in tests that
 * each set up their own events:
 *
 * - upload a song on Add Song (the event's page asking for one until then),
 *   wait for its audio check, enter it in the event with one click from the
 *   dialog the upload ends in, see it on the event's page under its division,
 *   and see its waveform on My Content;
 * - from the same dialog, enter a new song in The Open's Classic, where the
 *   pair's earlier song holds the slot: the replace is cancelled once
 *   (nothing changes) and then confirmed; then, with the earlier song put
 *   back, reach The Open from My Content and replace it again on the event's
 *   submission page, choosing a round, which only The Open allows;
 * - be told why a session where the division is not eligible will not check
 *   them in, check in on the session page and withdraw there, check in
 *   again, see their place in line there and on the public queue, then
 *   withdraw from My Content and see the entry gone;
 * - check the song's audio again from My Content, reach the event's
 *   submission page from there, and take the song back out;
 * - as the admin the test user also is, email the dancer to submit a song
 *   likely on file: the run's one real send of a reminder.
 *
 * Only what an organizer would have done beforehand is set up through the
 * API as the test user (an admin): the events, their sessions, and a partner
 * to dance with — the upload form needs one to attach the song to, and
 * checking in needs the pair the song's partner makes with the dancer. One
 * song of that pair is uploaded through the API and built once for the
 * file, and serves every test that does not upload its own. Each test
 * removes its events and uploads after it; the file removes the rest.
 */
const DIVISION = "Classic";
const TIMEZONE = "America/Chicago";
/** Everything this file creates is named from here, so a run that died can
 * be swept by the next. */
const PREFIX = "E2E Dancer";
/** The API and site treat an event as The Open by a name that starts with it. */
const OPEN_PREFIX = `The Open ${PREFIX}`;
/** The pair's song built once for the file, entered by the API where a test needs it. */
const BUILT_ROUTINE = `${PREFIX} Earlier ${RUN_ID}`;
const PARTNER_FIRST = "E2E";
const PARTNER_LAST = `Dancer${RUN_ID}`;

let api: Api;
let partnerId: string | undefined;
let built: Song | undefined;
let builtLabel = "";
/** What the running test created, removed after it: events first, then songs. */
let testEvents: string[] = [];
let testSongs: string[] = [];

/** Remove what an earlier run of this file left behind: events first (they
 * take their sessions, check-ins and song submissions), then the songs those
 * held, then the partner whose pair they used. */
async function sweep(): Promise<void> {
  const me = await api.call<{ id: string }>("GET", "/v1/auth/me");
  const events = await api.call<{ id: string; name: string; created_by: string }[]>("GET", "/v1/events");
  for (const e of events) {
    const ours = e.name.startsWith(`${PREFIX} `) || e.name.startsWith(`${OPEN_PREFIX} `);
    if (ours && e.created_by === me.id) {
      await api.call("DELETE", `/v1/events/${e.id}`).catch(() => undefined);
    }
  }
  for (const s of await api.call<Song[]>("GET", "/v1/songs")) {
    if (s.routine_name?.startsWith(`${PREFIX} `)) await api.call("DELETE", `/v1/songs/${s.id}`).catch(() => undefined);
  }
  // Never the partner linked to the dancer test user (roles.e2e.ts): that
  // row is made once by hand and kept.
  const partners = await api.call<{ id: string; first_name: string; last_name: string; linked_user_id: string | null }[]>(
    "GET",
    "/v1/partners"
  );
  for (const p of partners) {
    if (p.first_name === PARTNER_FIRST && p.last_name.startsWith("Dancer") && !p.linked_user_id) {
      await api.call("DELETE", `/v1/partners/${p.id}`).catch(() => undefined);
    }
  }
}

/**
 * An event from yesterday through tomorrow with one session: check-in open
 * and the floor trial under way, but no Active slots, so the scheduler never
 * moves a dancer on and they stay first in the standard queue for as long as
 * the test looks. The session opens an hour ago and runs two hours on, which
 * can cross midnight either way.
 */
async function createEvent(name: string): Promise<{ eventId: string; sessionId: string; now: number }> {
  const event = await api.call<{ id: string }>("POST", "/v1/events", {
    name,
    start_date: dateIn(TIMEZONE, -1),
    end_date: dateIn(TIMEZONE, 1),
    timezone: TIMEZONE,
  });
  testEvents.push(event.id);
  const now = Date.now();
  const session = await api.call<{ id: string }>("POST", "/v1/sessions", {
    event_id: event.id,
    name,
    checkin_opens_at: now - 3_600_000,
    floor_trial_starts_at: now - 60_000,
    floor_trial_ends_at: now + 7_200_000,
    active_priority_max: 0,
    active_non_priority_max: 0,
    divisions: [{ division_name: DIVISION, state: "standard" }],
  });
  return { eventId: event.id, sessionId: session.id, now };
}

/** The Open, a month out, so it is upcoming and accepting songs; it needs no session. */
async function createOpenEvent(name: string): Promise<string> {
  const openEvent = await api.call<{ id: string }>("POST", "/v1/events", {
    name,
    start_date: dateIn(TIMEZONE, 30),
    end_date: dateIn(TIMEZONE, 32),
    timezone: TIMEZONE,
  });
  testEvents.push(openEvent.id);
  return openEvent.id;
}

/** Enter the file's built song in `eventId`, as the dancer would have before. */
async function submitBuiltSong(eventId: string): Promise<void> {
  await api.call("POST", "/v1/event-song-submissions", { event_id: eventId, song_id: built!.id });
}

const submissionsOf = (eventId: string) => `/v1/event-song-submissions?event_id=${encodeURIComponent(eventId)}`;

// Every test here starts from a built song (beforeAll).
test.skip(!SONG_BUILDS, NO_SONG_BUILDS);

test.beforeAll(async ({ browser }) => {
  api = await Api.start();
  await sweep();
  const partner = await api.call<{ id: string }>("POST", "/v1/partners", {
    first_name: PARTNER_FIRST,
    last_name: PARTNER_LAST,
    partner_role: "follower",
  });
  partnerId = partner.id;
  // The pages name a song by its pieces, and the version only arrives with
  // the build: waiting for it makes the name stable, and gives an event copy
  // a file to copy.
  await api.uploadSong(
    { name: "e2e-dancer-earlier.wav", mimeType: "audio/wav", buffer: silentWav() },
    { division: DIVISION, routine_name: BUILT_ROUTINE, partner_id: partnerId }
  );
  const page = await browser.newPage();
  try {
    built = await waitForSongBuild(api, page, BUILT_ROUTINE);
  } finally {
    await page.close();
  }
  builtLabel = songLabel(built);
});

test.afterEach(async () => {
  if (!api) return;
  // Deleting an event takes its sessions with their check-ins and queue
  // entries, and its song submissions, whose Drive copies the API then
  // trashes; a song with no live check-in can then go (its own Drive file is
  // trashed too).
  for (const id of testEvents) await api.call("DELETE", `/v1/events/${id}`).catch(() => undefined);
  for (const id of testSongs) await api.call("DELETE", `/v1/songs/${id}`).catch(() => undefined);
  testEvents = [];
  testSongs = [];
});

test.afterAll(async () => {
  if (!api) return;
  // The built song, then the partner, whose pair no longer has check-ins
  // and so is deleted with it rather than kept.
  if (built) await api.call("DELETE", `/v1/songs/${built.id}`).catch(() => undefined);
  if (partnerId) await api.call("DELETE", `/v1/partners/${partnerId}`).catch(() => undefined);
  await api.end();
});

/** Pick the pair's partner, the division and a routine on Add Song, attach a
 * silent WAV, and upload it; returns once the page says so. */
async function uploadOnAddSong(page: Page, routine: string, filename: string): Promise<void> {
  await page.goto("/songs/add");
  await expect(page.getByRole("heading", { level: 1, name: "Add Song" })).toBeVisible();
  // "Upload for myself" is the page's default mode.
  await page
    .getByRole("radiogroup", { name: "Partner" })
    .getByRole("radio", { name: `${PARTNER_FIRST} ${PARTNER_LAST}`, exact: true })
    .click();
  await page.getByRole("radiogroup", { name: "Division" }).getByRole("radio", { name: DIVISION, exact: true }).click();
  await page.getByLabel("Routine / Song name").fill(routine);
  await page.getByLabel("Audio file").setInputFiles({ name: filename, mimeType: "audio/wav", buffer: silentWav() });
  // Not sent to SH Labs: the run's one real SH Labs check is on Check a song.
  await page.getByLabel("Don't send this file to SH Labs").check();
  // Uploading enters the song in no event: the form says so, and a dialog
  // after the upload offers submitting it to each event.
  await expect(page.getByText(/Uploading doesn't enter the song in any event/)).toBeVisible();
  await page.getByRole("button", { name: "Upload song" }).click();
  await expect(page.getByText("Song uploaded successfully.")).toBeVisible({ timeout: 30_000 });
}

test("a dancer uploads a song, enters it in the event from the upload dialog, and sees it on the event page and its waveform on My Content", async ({ page }) => {
  // Up to two minutes and a quarter of it waiting for the upload's audio check.
  test.setTimeout(300_000);
  const EVENT_NAME = `${PREFIX} ${RUN_ID} Upload`;
  const ROUTINE = `${PREFIX} Upload ${RUN_ID}`;
  const { eventId } = await createEvent(EVENT_NAME);
  await signIn(page, api.session.user.email);

  // Signed in with nothing in the event, its page says so in red and links
  // to submitting a song to it.
  const noSongNotice = () => page.getByText("You haven't submitted a song to this event yet", { exact: false });
  await test.step("the event page says the dancer has no song in the event", async () => {
    await page.goto(`/events/${eventId}`);
    await expect(page.getByRole("heading", { level: 1, name: EVENT_NAME })).toBeVisible();
    await expect(noSongNotice()).toBeVisible();
    await expect(page.getByRole("link", { name: "Submit a song", exact: true })).toHaveAttribute(
      "href",
      `/event-submissions/${eventId}`
    );
  });

  await test.step("upload a song on Add Song, and submit it from the dialog", async () => {
    await uploadOnAddSong(page, ROUTINE, "e2e-dancer.wav");
    // Then the second stage: the dialog opens as a modal at once. The API
    // checks the audio once the song is built, and the dialog holds focus on
    // its checking stage (up to two minutes) before showing the results.
    // A check that finishes at once can skip straight to the results.
    const uploaded = page.getByRole("dialog", { name: "Song uploaded" });
    const checking = uploaded.getByRole("status", { name: "Checking the audio" });
    await expect(uploaded).toBeVisible();
    if (await checking.isVisible()) {
      await expect(checking).toContainText("Checking the audio…");
      // The form behind it can't be used: focus stays in the dialog.
      await page.keyboard.press("Tab");
      await expect(uploaded.locator(":focus")).toHaveCount(1);
      await expect(page.getByRole("button", { name: "Upload song" })).toBeHidden();
    }
    await expect(checking).toBeHidden({ timeout: 135_000 });
    // The check's results at the top, or, if it outran the wait, that it is
    // still running.
    await expect(
      uploaded
        .getByRole("region", { name: "Audio check results" })
        .or(uploaded.getByText("The audio check is still running."))
    ).toBeVisible();
    await expect(uploaded).toContainText("It isn't submitted to any event yet.");
    // The upload entered the song nowhere by itself.
    expect(await api.call<unknown[]>("GET", submissionsOf(eventId))).toEqual([]);

    // Every open event is listed, each with its own Submit (dev may have
    // others; this one is this test's). One click, with the song's own
    // division, confirmed in place.
    const event = uploaded.getByRole("group", { name: EVENT_NAME, exact: true });
    await event.getByRole("button", { name: `Submit to ${EVENT_NAME}`, exact: true }).click();
    await expect(event.getByRole("status")).toHaveText(`Submitted to ${EVENT_NAME} in ${DIVISION}.`);
    await expect(page).toHaveURL(/\/songs\/add$/);
    await expect(uploaded).toBeVisible();

    // Back to the upload page, the form emptied for the next song.
    await uploaded.getByRole("button", { name: "Upload another song", exact: true }).click();
    await expect(uploaded).toBeHidden();
    await expect(page.getByLabel("Routine / Song name")).toHaveValue("");
  });

  // The pages name a song by its pieces, and the version only arrives with
  // the build. Waiting for the build makes the name the test looks for
  // stable. The API removes the song again if the build fails, so a song
  // that appears and then vanishes means Drive refused it.
  let label = "";
  let songId = "";
  await test.step("the API builds the song and uploads it to Google Drive", async () => {
    const song = await waitForSongBuild(api, page, ROUTINE);
    songId = song.id;
    testSongs.push(song.id);
    expect(song.processed_filename).toMatch(/\.wav$/);
    label = songLabel(song);
    expect(label).toContain(ROUTINE);
    expect(label).not.toMatch(/\b20\d\d\b/);
  });

  await test.step("the dialog entered the uploaded song in the event", async () => {
    const entered = await api.call<{ song_id: string; division: string | null }[]>("GET", submissionsOf(eventId));
    expect(entered).toEqual([expect.objectContaining({ song_id: songId, division: DIVISION })]);
  });

  await test.step("with the song in, the event page lists it under its division instead", async () => {
    await page.goto(`/events/${eventId}`);
    await expect(page.getByRole("heading", { level: 1, name: EVENT_NAME })).toBeVisible();
    const yourSongs = page.getByRole("region", { name: "Your songs" });
    // Named by the API's submission label, so matched on the routine.
    const entries = yourSongs.getByRole("list", { name: DIVISION, exact: true }).getByRole("listitem");
    await expect(entries).toHaveCount(1);
    await expect(entries).toContainText(ROUTINE);
    await expect(yourSongs.getByRole("link", { name: "Add another song", exact: true })).toHaveAttribute(
      "href",
      `/event-submissions/${eventId}`
    );
    // The same read decides both, so with the list shown the notice is gone.
    await expect(noSongNotice()).toHaveCount(0);
  });

  await test.step("My Content's song card names the event it is in, and draws its waveform once there is one", async () => {
    await page.goto("/my-content");
    const card = page
      .locator("div")
      .filter({ hasText: label })
      .filter({ has: page.getByRole("button", { name: "Delete", exact: true }) })
      .last();
    await expect(card).toContainText(`Submitted to ${EVENT_NAME}`);
    // The waveform comes with the check: drawn when the API has one, nothing otherwise.
    type Checked = Song & { audio_check?: { waveform_peaks?: number[] | null; waveform_rms?: number[] | null } | null };
    const song = (await api.call<Checked[]>("GET", "/v1/songs")).find((s) => s.id === songId);
    const peaks = song?.audio_check?.waveform_peaks;
    const rms = song?.audio_check?.waveform_rms;
    const waveform = card.getByRole("img", { name: `Waveform of ${label}, against full scale` });
    await expect(waveform).toHaveCount(peaks?.length ? 1 : 0);
    if (!peaks?.length) return;

    // At a desktop width and a phone's: about one bar per 2.5 px of the box,
    // never more than the stored points, the RMS layer inside the peaks when
    // the song has one.
    const original = page.viewportSize();
    try {
      for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(viewport);
        await expect(async () => {
          const box = await waveform.boundingBox();
          const viewBox = await waveform.getAttribute("viewBox");
          const drawn = Number(viewBox?.split(" ")[2]);
          expect(drawn).toBe(Math.min(peaks.length, Math.max(1, Math.floor(box!.width / 2.5))));
        }).toPass({ timeout: 5_000 });
        await expect(waveform.locator('path[data-layer="peak"]')).toHaveCount(1);
        await expect(waveform.locator('path[data-layer="rms"]')).toHaveCount(rms?.length === peaks.length ? 1 : 0);
      }
    } finally {
      if (original) await page.setViewportSize(original);
    }
  });
});

test("a dancer replaces the pair's song in The Open's Classic, from the upload dialog and from the event's submission page", async ({ page }) => {
  // Up to a minute of it waiting for the upload's build.
  test.setTimeout(240_000);
  const OPEN_EVENT_NAME = `${OPEN_PREFIX} ${RUN_ID} Replace`;
  const ROUTINE = `${PREFIX} Replace ${RUN_ID}`;
  const EARLIER_ROUTINE = BUILT_ROUTINE;
  const openEventId = await createOpenEvent(OPEN_EVENT_NAME);
  await signIn(page, api.session.user.email);

  await test.step("the pair already has a song in The Open's Classic", async () => {
    await submitBuiltSong(openEventId);
  });

  let songId = "";
  let label = "";
  await test.step("upload a song on Add Song, and replace the earlier song in The Open from the dialog", async () => {
    await uploadOnAddSong(page, ROUTINE, "e2e-dancer-replace.wav");
    // The audio check is the upload test's: Skip moves the dialog on to its
    // choices at once.
    const uploaded = page.getByRole("dialog", { name: "Song uploaded" });
    const checking = uploaded.getByRole("status", { name: "Checking the audio" });
    await expect(uploaded).toBeVisible();
    if (await checking.isVisible()) {
      await checking.getByRole("button", { name: "Skip", exact: true }).click({ timeout: 5_000 }).catch(() => undefined);
    }
    await expect(checking).toBeHidden();
    // Submitting copies the built file into the event, so wait for the build.
    const song = await waitForSongBuild(api, page, ROUTINE);
    songId = song.id;
    testSongs.push(song.id);
    label = songLabel(song);

    const open = uploaded.getByRole("group", { name: OPEN_EVENT_NAME, exact: true });
    // Classic at The Open asks for the rounds first, in place. The pair's
    // earlier song holds the slot, and the dancer submitted it, so the
    // dialog asks to replace it, naming both songs, the division and the event.
    const submitToOpen = async () => {
      await open.getByRole("button", { name: `Submit to ${OPEN_EVENT_NAME}`, exact: true }).click();
      const rounds = open.getByRole("radiogroup", { name: "Submission round" });
      await expect(rounds.getByRole("radio", { name: "Prelims & Finals" })).toHaveAttribute("aria-checked", "true");
      await rounds.getByRole("radio", { name: "Prelims Only" }).click();
      await open.getByRole("button", { name: "Submit", exact: true }).click();
      const confirm = page.getByRole("dialog", { name: `Replace the song in ${DIVISION}?` });
      await expect(confirm).toContainText(EARLIER_ROUTINE);
      await expect(confirm).toContainText(ROUTINE);
      await expect(confirm).toContainText(` in ${DIVISION} at ${OPEN_EVENT_NAME}.`);
      return confirm;
    };
    // Cancelled: nothing changes, and The Open is offered again.
    let confirm = await submitToOpen();
    await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(confirm).toBeHidden();
    await expect(open.getByRole("status")).toHaveCount(0);
    await expect(open.getByRole("alert")).toHaveCount(0);
    expect((await api.call<{ song_id: string }[]>("GET", submissionsOf(openEventId))).map((s) => s.song_id)).toEqual([
      built!.id,
    ]);
    // Confirmed: the new song takes the slot, said in place.
    confirm = await submitToOpen();
    await confirm.getByRole("button", { name: "Replace", exact: true }).click();
    await expect(open.getByRole("status")).toContainText(`Submitted to ${OPEN_EVENT_NAME} in ${DIVISION}, prelims only, in place of`);
    await expect(open.getByRole("status")).toContainText(EARLIER_ROUTINE);
  });

  await test.step("the dialog entered the uploaded song in The Open in place of the earlier one", async () => {
    const inOpen = await api.call<{ song_id: string }[]>("GET", submissionsOf(openEventId));
    expect(inOpen.map((s) => s.song_id)).toEqual([songId]);
  });

  await test.step("My Content offers a shortcut to The Open", async () => {
    // The earlier song goes back into The Open's slot, for the page to replace below.
    const inOpen = await api.call<{ id: string; song_id: string }[]>("GET", submissionsOf(openEventId));
    for (const s of inOpen) await api.call("DELETE", `/v1/event-song-submissions/${s.id}`);
    await submitBuiltSong(openEventId);
    await page.goto("/my-content");
    // Taken back out, the song is in no event.
    await expect(
      page
        .locator("div")
        .filter({ hasText: label })
        .filter({ has: page.getByRole("button", { name: "Delete", exact: true }) })
        .last()
    ).toContainText("Not submitted to any event");
    // Another Open event on dev sends the shortcut to the picker instead.
    await expect(page.getByRole("link", { name: "Submit to The Open", exact: true })).toHaveAttribute(
      "href",
      new RegExp(`^/(event-submissions/${openEventId}|open-submissions)$`)
    );
  });

  await test.step("enter the song in The Open for prelims only, replacing the pair's earlier song", async () => {
    // The submission row naming the song and holding its own Remove button.
    // Submissions show the API's structured label, so match on the routine.
    const submissionRow = () =>
      page
        .locator("div")
        .filter({ hasText: ROUTINE })
        .filter({ has: page.getByRole("button", { name: "Remove", exact: true }) })
        .last();
    await page.goto(`/event-submissions/${openEventId}`);
    await expect(page.getByRole("heading", { name: OPEN_EVENT_NAME })).toBeVisible();
    await page.getByRole("combobox", { name: "Song", exact: true }).click();
    await page.getByRole("option", { name: label, exact: true }).click();
    // Classic at The Open may split its rounds; the choice starts at both.
    await expect(page.getByRole("radio", { name: "Prelims & Finals" })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("radio", { name: "Prelims Only" }).click();
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    // The earlier song holds the slot: replace it, as the page asks.
    const confirm = page.getByRole("dialog", { name: `Replace the song in ${DIVISION}?` });
    await expect(confirm).toContainText(EARLIER_ROUTINE);
    await expect(confirm).toContainText(` in ${DIVISION} at ${OPEN_EVENT_NAME}.`);
    await confirm.getByRole("button", { name: "Replace", exact: true }).click();
    await expect(page.getByText(`Song replaced in ${DIVISION} at ${OPEN_EVENT_NAME}.`)).toBeVisible();
    // The page shows the new submission.
    await expect(submissionRow()).toContainText(`Division ${DIVISION} · Prelims only`);
    const entered = await api.call<{ song_id: string; division: string | null; round: string }[]>(
      "GET",
      submissionsOf(openEventId)
    );
    expect(entered).toEqual([expect.objectContaining({ song_id: songId, division: DIVISION, round: "prelims_only" })]);
  });
});

test("a dancer is refused where their division is not eligible, checks in and withdraws on the session page, checks in again, sees their place, and withdraws from My Content", { tag: "@phone" }, async ({ page, browser }) => {
  test.setTimeout(180_000);
  const EVENT_NAME = `${PREFIX} ${RUN_ID} Floor`;
  const NOT_ELIGIBLE_SESSION = `${EVENT_NAME} not eligible`;
  const ROUTINE = BUILT_ROUTINE;
  const label = builtLabel;
  const songId = built!.id;
  const { eventId, sessionId, now } = await createEvent(EVENT_NAME);
  // The division set not eligible: its dancers cannot check in there, and
  // the page says why. Check-in is open as in the first, but the floor trial
  // follows the first's: two floor trials of one event may not overlap.
  const notEligible = await api.call<{ id: string }>("POST", "/v1/sessions", {
    event_id: eventId,
    name: NOT_ELIGIBLE_SESSION,
    checkin_opens_at: now - 3_600_000,
    floor_trial_starts_at: now + 7_200_000,
    floor_trial_ends_at: now + 10_800_000,
    active_priority_max: 0,
    active_non_priority_max: 0,
    divisions: [{ division_name: DIVISION, state: "not_eligible" }],
  });
  const notEligibleSessionId = notEligible.id;
  await submitBuiltSong(eventId);
  await signIn(page, api.session.user.email);

  await test.step("a session where the division is not eligible says why, and does not check in", async () => {
    await page.goto(`/sessions/${notEligibleSessionId}`);
    const button = page.getByRole("button", { name: "Check in", exact: true }).first();
    await expect(button).toBeEnabled();
    await button.click();
    const form = page.locator("form").filter({ has: page.getByRole("radiogroup", { name: "Song" }) });
    await form.getByRole("radiogroup", { name: "Song" }).getByRole("radio", { name: label, exact: true }).click();
    // Still listed, marked, and picked from the song: the dancer is told why.
    await expect(
      form.getByRole("radiogroup", { name: "Division" }).getByRole("radio", { name: `${DIVISION} (not eligible)`, exact: true })
    ).toHaveAttribute("aria-checked", "true");
    await expect(form.getByRole("alert")).toContainText(
      `${DIVISION} is not eligible for ${NOT_ELIGIBLE_SESSION}: its dancers cannot check in to this session.`
    );
    await expect(form.getByRole("button", { name: "Check in", exact: true })).toBeDisabled();
    // The API refuses it in the same words.
    const pair = await api.call<{ id: string }>("POST", "/v1/pairs/find-or-create", { partner_id: partnerId });
    await expect(
      api.call("POST", "/v1/checkins", { sessionId: notEligibleSessionId, divisionName: DIVISION, entityPairId: pair.id, songId })
    ).rejects.toThrow(`${DIVISION} is not eligible for ${NOT_ELIGIBLE_SESSION}: its dancers cannot check in to this session`);
    const mine = await api.call<{ sessionId: string }[]>("GET", "/v1/checkins/mine");
    expect(mine.filter((c) => c.sessionId === notEligibleSessionId)).toEqual([]);
  });

  // Checking in on the session page, as a dancer does at the floor trial.
  const checkIn = async () => {
    await page.goto(`/sessions/${sessionId}`);
    // Rendered above and below the queues; enabled once the page knows the
    // check-in window is open and a song is entered in the event.
    const button = page.getByRole("button", { name: "Check in", exact: true }).first();
    await expect(button).toBeEnabled();
    await button.click();

    const form = page.locator("form").filter({ has: page.getByRole("radiogroup", { name: "Song" }) });
    await form.getByRole("radiogroup", { name: "Song" }).getByRole("radio", { name: label, exact: true }).click();
    // The division comes from the song when the session runs it.
    await expect(
      form.getByRole("radiogroup", { name: "Division" }).getByRole("radio", { name: DIVISION, exact: true })
    ).toHaveAttribute("aria-checked", "true");
    await form.getByRole("button", { name: "Check in", exact: true }).click();
    await expect(page.getByText("Checked in", { exact: true })).toBeVisible();
    // First in line, in the standard queue (the division is not a priority one).
    await expect(page.getByText("#1 in queue").first()).toBeVisible();
    await expect(page.getByText(`(standard, ${DIVISION})`).first()).toBeVisible();
  };

  await test.step("check in on the session page", checkIn);

  await test.step("withdraw on the session page", async () => {
    // Beside the dancer's place at the top, and on their row in the queue,
    // each named for the entry and the division queue it withdraws from.
    const withdraw = page.getByRole("button", { name: new RegExp(`^Withdraw .+ from the ${DIVISION} queue$`) });
    await withdraw.first().click();
    const confirm = page.getByRole("dialog", { name: "Withdraw from queue?" });
    await expect(confirm).toContainText(`You will be removed from the ${DIVISION} queue.`);
    await confirm.getByRole("button", { name: "Withdraw", exact: true }).click();
    await expect(page.getByText("Withdrawn from queue.")).toBeVisible();
    // The page updates in place: their place and Withdraw are gone.
    await expect(page.getByText("#1 in queue")).toHaveCount(0);
    await expect(withdraw).toHaveCount(0);
    const mine = await api.call<{ sessionId: string }[]>("GET", "/v1/checkins/mine");
    expect(mine.filter((c) => c.sessionId === sessionId)).toEqual([]);
  });

  await test.step("check in again, to withdraw from My Content", checkIn);

  // Anyone can watch a session's queue, signed in or not.
  const visitor = await browser.newPage({ baseURL: e2eConfig().baseUrl });
  try {
    await test.step("the public session page shows the dancer in the queue", async () => {
      // The API caches queue reads for a few seconds per worker process, so a
      // load can come back from before the check-in; the page itself only
      // polls once a minute, so load it again until the entry shows.
      await visitor.goto(`/sessions/${sessionId}`);
      await expect(async () => {
        await visitor.reload();
        await expect(visitor.getByText(PARTNER_LAST).first()).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 20_000 });
    });

    await test.step("withdraw from My Content", async () => {
      await page.goto("/my-content");
      await expect(page.getByRole("heading", { name: "Check-ins" })).toBeVisible();
      // The check-in naming the song, as an item of the Check-ins list: a
      // looser match also finds the page's containers whenever another
      // check-in's Withdraw button is on the page.
      const entry = page
        .getByRole("list", { name: "Check-ins" })
        .getByRole("listitem")
        .filter({ hasText: ROUTINE });
      await expect(entry).toContainText("This entry is #1 in line");
      await expect(entry).toContainText("Standard queue");
      await entry.getByRole("button", { name: "Withdraw from queue" }).click();
      await page
        .getByRole("dialog", { name: "Withdraw from queue?" })
        .getByRole("button", { name: "Withdraw", exact: true })
        .click();
      await expect(page.getByText("Withdrawn from queue.")).toBeVisible();
      await expect(entry).toHaveCount(0);
    });

    await test.step("the entry is gone from the public queue", async () => {
      // The public reads are cached for a few seconds, each on its own, so
      // the page is read again until all of it has caught up.
      await expect(async () => {
        await visitor.reload();
        await expect(visitor.getByText("Standard queue is empty.")).toBeVisible({ timeout: 2_000 });
        await expect(visitor.getByText(PARTNER_LAST)).toHaveCount(0, { timeout: 2_000 });
      }).toPass({ timeout: 20_000 });
    });
  } finally {
    await visitor.close();
  }

  const mine = await api.call<{ sessionId: string }[]>("GET", "/v1/checkins/mine");
  expect(mine.filter((c) => c.sessionId === sessionId)).toEqual([]);
});

test("a dancer checks a song's audio again on My Content, opens the event's submission page from there, and takes the song back out", async ({ page }) => {
  // Up to a minute of it waiting for the audio check again.
  test.setTimeout(180_000);
  const EVENT_NAME = `${PREFIX} ${RUN_ID} Manage`;
  const ROUTINE = BUILT_ROUTINE;
  const label = builtLabel;
  const { eventId } = await createEvent(EVENT_NAME);
  await submitBuiltSong(eventId);
  await signIn(page, api.session.user.email);

  // The submission row naming the song and holding its own Remove button.
  // Submissions show the API's structured label, so match on the routine.
  const submissionRow = () =>
    page
      .locator("div")
      .filter({ hasText: ROUTINE })
      .filter({ has: page.getByRole("button", { name: "Remove", exact: true }) })
      .last();

  await test.step("My Content shows the song's audio check, and checks it again", async () => {
    await page.goto("/my-content");
    // The song card naming the song and holding its own Delete button. The
    // check may not have run yet; the badge is there either way.
    const card = page
      .locator("div")
      .filter({ hasText: label })
      .filter({ has: page.getByRole("button", { name: "Delete", exact: true }) })
      .last();
    await card.getByRole("button", { name: /^Audio: .+$/ }).click();
    const dialog = page.getByRole("dialog", { name: "Audio check" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("region", { name: "Audio check" })).toBeVisible();

    // Check it again, without SH Labs. The scheduler may have checked it
    // first: then the dialog, or the API's refusal, says when it can be
    // checked again instead. Either way it ends saying so.
    const checkAgain = dialog.getByRole("button", { name: "Check again" });
    if (await checkAgain.isVisible()) {
      await dialog.getByLabel("Don't send this file to SH Labs").check();
      await checkAgain.click();
    }
    await expect(dialog.getByText(/can be checked again after/)).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  await test.step("My Content's Edit songs opens the event's submission page", async () => {
    await page.goto("/my-content");
    // The event card naming the event and holding its own Edit songs link.
    const card = page
      .locator("div")
      .filter({ hasText: EVENT_NAME, hasNotText: OPEN_PREFIX })
      .filter({ has: page.getByRole("link", { name: "Edit songs", exact: true }) })
      .last();
    await card.getByRole("link", { name: "Edit songs", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/event-submissions/${eventId}$`));
    await expect(page.getByRole("heading", { name: EVENT_NAME })).toBeVisible();
  });

  await test.step("take the song back out of the event", async () => {
    await submissionRow().getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByText(`Song removed from ${EVENT_NAME}.`)).toBeVisible();
    await expect(submissionRow()).toHaveCount(0);
    // Back in the picker, ready to enter again.
    await page.getByRole("combobox", { name: "Song", exact: true }).click();
    await expect(page.getByRole("option", { name: label, exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    const left = await api.call<unknown[]>("GET", submissionsOf(eventId));
    expect(left).toEqual([]);
  });
});

test("an admin emails a dancer whose song is likely on file to submit it", async ({ page }) => {
  // The dancer is the test user, so the one email goes to the suite's own address.
  const { email, firstName, lastName } = api.session.user;
  const name = `${OPEN_PREFIX} Reminders ${RUN_ID}`;
  const eventId = await createOpenEvent(name);
  await api.call("PUT", `/v1/admin/events/${eventId}/registrations`, {
    entries: [
      { division: DIVISION, dancer_1: `${firstName} ${lastName}`, dancer_2: `${PARTNER_FIRST} ${PARTNER_LAST}` },
      { division: DIVISION, dancer_1: "Nothing Onfile", dancer_2: "Nobody Either" },
    ],
  });
  await signIn(page, email);
  await page.goto("/admin/registrations");
  await page.getByRole("combobox", { name: "Event", exact: true }).click();
  await page.getByRole("option", { name }).click();
  await expect(page.getByText("Likely has music on file")).toHaveCount(1);

  await page.getByRole("button", { name: "Send reminders (1)", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /^Send reminders/ });
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await expect(dialog.getByRole("listitem")).toContainText(email);
  await dialog.getByRole("button", { name: "Send 1 email", exact: true }).click();

  await expect(page.getByText("Emailed 1 dancer", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Reminder emailed /)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "No reminders to send", exact: true })).toBeDisabled();
});

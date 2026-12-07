import { readFileSync } from "node:fs";
import { e2eConfig } from "./env";
import { Api, dateIn, expect, RUN_ID, signIn, test } from "./fixtures";

/**
 * Music Reporting with real DJ-software exports (e2e/files: VirtualDJ and
 * djay Pro files kept in their real structure, with invented names and paths).
 *
 * The admin test user's list for the event is the CSV export, put in through
 * the API. The staff test user, granted the dj role, imports the .m3u export
 * on My DJ songs: chooses the file, reads it, reviews the changes and applies
 * them, then sees the routines another DJ has too, as song text only. They
 * import an edited export again and see it reconciled, then a djay Pro set
 * for a second contest. The admin then sees
 * both lists and the matches on All DJ songs.
 */
const TIMEZONE = "America/Chicago";
const PREFIX = "E2E DJ songs";
const NAME = `${PREFIX} ${RUN_ID}`;
const DIVISION = "ProAm Routines";
const OTHER_DIVISION = "Pairs Showcase";

const file = (name: string) => readFileSync(new URL(`./files/${name}`, import.meta.url), "utf-8");
const ROUTINES = file("vdj_routines.m3u");
const FOLLOWERAM = file("vdj_followeram.csv");
const DJAY_SET = file("djay_set.csv");

/** The routines file with Beast Mode taken out of the set. */
function withoutBeastMode(text: string): string {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.includes("<title>Beast Mode</title>"));
  lines.splice(at, 2);
  return lines.join("\n");
}

interface ParsedEntry {
  title: string;
  artist: string;
  remix: string;
  raw: string;
  path: string;
}

let api: Api;
let staff: Api;
let staffUserId: string;
let eventId: string | undefined;

const grant = () => `/v1/events/${eventId}/staff/${staffUserId}/dj`;

test.beforeAll(async () => {
  api = await Api.start();
  staff = await Api.start(e2eConfig().staffUserId);
  await staff.sync();
  staffUserId = (await staff.call<{ id: string }>("GET", "/v1/auth/me")).id;
  const me = await api.call<{ id: string }>("GET", "/v1/auth/me");
  for (const e of await api.call<{ id: string; name: string; created_by: string }[]>("GET", "/v1/events")) {
    if (e.name.startsWith(`${PREFIX} `) && e.created_by === me.id) {
      await api.call("DELETE", `/v1/events/${e.id}`).catch(() => undefined);
    }
  }
  const event = await api.call<{ id: string }>("POST", "/v1/events", {
    name: NAME,
    start_date: dateIn(TIMEZONE, 14),
    end_date: dateIn(TIMEZONE, 16),
    timezone: TIMEZONE,
  });
  eventId = event.id;
  // The other DJ's list: the CSV export, read and imported as the page would.
  const parsed = await api.call<{ entries: ParsedEntry[] }>("POST", `/v1/events/${eventId}/dj-songs/parse`, {
    text: FOLLOWERAM,
    filename: "ProAm_FollowerAm.csv",
  });
  await api.call("PUT", `/v1/events/${eventId}/dj-songs/import`, {
    division: OTHER_DIVISION,
    entries: parsed.entries.map(({ title, artist, remix, raw, path }) => ({ title, artist, remix, raw, path })),
  });
  await api.call("PUT", grant());
});

test.afterAll(async () => {
  if (eventId) {
    await api?.call("DELETE", grant()).catch(() => undefined);
    // The event's song lists go with it.
    await api?.call("DELETE", `/v1/events/${eventId}`).catch(() => undefined);
  }
  await staff?.end();
  await api?.end();
});

test("a DJ imports a VirtualDJ export, sees the shared routines, and re-imports an edited export", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, staff.session.user.email);
  await page.goto(`/staff/dj-songs?event=${encodeURIComponent(eventId!)}`);
  await expect(page.getByText("Import from your DJ software")).toBeVisible();

  // The import's contest picker: the first of two (the other adds one song by hand).
  const contestType = page.getByLabel("Contest type", { exact: true }).first();
  const division = page.getByLabel("Division", { exact: true }).first();
  const pickRoutines = async () => {
    await contestType.selectOption({ label: "Other" });
    await page.getByLabel("Contest type name").first().fill(DIVISION);
  };
  const pickNoviceJnJ = async () => {
    await contestType.selectOption("JnJ");
    await division.selectOption("Novice");
  };
  const importFile = async (name: string, text: string, pick = pickRoutines) => {
    await pick();
    await page.getByLabel("Playlist file").setInputFiles({
      name,
      mimeType: name.endsWith(".csv") ? "text/csv" : "audio/x-mpegurl",
      buffer: Buffer.from(text, "utf-8"),
    });
    await expect(page.getByLabel("Or paste the songs")).not.toHaveValue("");
    await page.getByRole("button", { name: "Read songs" }).click();
  };

  // First import: twelve songs, the two silence markers left out.
  await importFile("ProAm_Routines.m3u", ROUTINES);
  await expect(page.getByText("Read 12 songs · 2 placeholders left out")).toBeVisible();
  await expect(page.getByLabel("Keep Theo Corbin & Beatriz Varga")).toBeChecked();
  // Without a contest type the page says what is missing.
  await contestType.selectOption("");
  await expect(page.getByText("Pick the contest type")).toBeVisible();
  await expect(page.getByRole("button", { name: "Review changes" })).toBeDisabled();
  await pickRoutines();
  await page.getByRole("button", { name: "Review changes" }).click();
  // The plan is a labelled <div>, which getByLabel does not match.
  const plan = page.locator('[aria-label="Changes this import will make"]');
  await expect(plan).toContainText("0 songs unchanged · 0 renamed · 12 added · 0 removed");
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText(`Imported 12 songs for ${DIVISION}`)).toBeVisible();

  const list = page.getByRole("region", { name: DIVISION });
  await expect(list.getByRole("heading")).toContainText("12 songs");
  // The three routines on the other DJ's list, as their song text only.
  const matches = list.getByRole("list", { name: "Matches from other DJs" });
  await expect(matches).toHaveCount(3);
  await expect(list).toContainText("ProAm FollowerAm - 2026 - Be A Man - Neil Marsh & Lena Tsang");
  await expect(page.getByText(OTHER_DIVISION)).toHaveCount(0);

  // The set changes in VirtualDJ; the export is imported again.
  await importFile("ProAm_Routines.m3u", withoutBeastMode(ROUTINES));
  await expect(page.getByText("Read 11 songs · 2 placeholders left out")).toBeVisible();
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(plan).toContainText("11 songs unchanged · 0 renamed · 0 added · 1 removed");
  await expect(plan).toContainText("Beast Mode");
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText(`Imported 11 songs for ${DIVISION}`)).toBeVisible();
  await expect(list.getByRole("heading")).toContainText("11 songs");
  await expect(list).not.toContainText("Beast Mode");

  // A djay Pro set for a second contest: every play, both decks' repeats too.
  await importFile("DJ_Set.csv", DJAY_SET, pickNoviceJnJ);
  await expect(page.getByText("Read 16 songs.")).toBeVisible();
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(plan).toContainText("0 songs unchanged · 0 renamed · 16 added · 0 removed");
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText("Imported 16 songs for Novice JnJ")).toBeVisible();
  const djay = page.getByRole("region", { name: "Novice JnJ", exact: true });
  await expect(djay.getByRole("heading")).toContainText("16 songs");
  await expect(djay.getByText("JustMightChoreo")).toHaveCount(2);
});

test("the admin sees every DJ's list and the matches across them", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, api.session.user.email);
  await page.goto(`/staff/all-dj-songs?event=${encodeURIComponent(eventId!)}`);
  await expect(page.getByText("Songs more than one DJ has (3)")).toBeVisible();
  await expect(page.getByRole("list", { name: "Matches across DJs" }).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText("Every song (49)")).toBeVisible();
});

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
 * across two contests and rounds, then one more round on its own, which
 * leaves the others as they are. They are told when another DJ has songs for
 * the round they are adding to. The admin then sees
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

// The admin's view needs the lists the DJ's test imports, and a retry starts
// over with a new event: serial mode retries the tests together, from the first.
test.describe.configure({ mode: "serial" });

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

  // The songs under review come before the form that adds one by hand, so the
  // nth contest type, division, round and heat on the page are the nth song's.
  const contestType = (row: number) => page.getByLabel("Contest type", { exact: true }).nth(row);
  const division = (row: number) => page.getByLabel("Division", { exact: true }).nth(row);
  const round = (row: number) => page.getByLabel("Round", { exact: true }).nth(row);
  const heat = (row: number) => page.getByLabel("Heat", { exact: true }).nth(row);
  const fillDown = (row: number) => page.getByRole("button", { name: /^Fill down from / }).nth(row).click();
  const reviewChanges = page.getByRole("button", { name: "Review changes" });

  const importFile = async (name: string, text: string) => {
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
  // Every song needs a contest: set on the first, filled down to the rest.
  await expect(page.getByText("12 songs still need a contest type or division.")).toBeVisible();
  await expect(reviewChanges).toBeDisabled();
  await contestType(0).selectOption({ label: "Other" });
  await page.getByLabel("Contest type name").first().fill(DIVISION);
  await expect(page.getByText("11 songs still need")).toBeVisible();
  await fillDown(0);
  await expect(page.getByText(`This becomes the whole list for ${DIVISION} (new).`)).toBeVisible();
  await page.getByRole("button", { name: "Review changes" }).click();
  // The plan is a labelled <div>, which getByLabel does not match.
  const plan = page.locator('[aria-label="Changes this import will make"]');
  await expect(plan).toContainText("0 songs unchanged · 0 renamed · 12 added · 0 removed");
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText("Imported 12 songs")).toBeVisible();

  const list = page.getByRole("region", { name: DIVISION });
  await expect(list.getByRole("heading")).toContainText("12 songs");
  // The three routines on the other DJ's list, as their song text only.
  const matches = list.getByRole("list", { name: "Matches from other DJs" });
  await expect(matches).toHaveCount(3);
  await expect(list).toContainText("Neil Marsh & Lena Tsang - ProAm FollowerAm - 2026 - Be A Man");
  await expect(page.getByText(OTHER_DIVISION)).toHaveCount(0);

  // The set changes in VirtualDJ; the export is imported again.
  await importFile("ProAm_Routines.m3u", withoutBeastMode(ROUTINES));
  await expect(page.getByText("Read 11 songs · 2 placeholders left out")).toBeVisible();
  // Songs already on the list come back with their contest.
  await expect(page.getByLabel("Contest type name").first()).toHaveValue(DIVISION);
  await fillDown(0);
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(plan).toContainText("11 songs unchanged · 0 renamed · 0 added · 1 removed");
  await expect(plan).toContainText("Beast Mode");
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText("Imported 11 songs")).toBeVisible();
  await expect(list.getByRole("heading")).toContainText("11 songs");
  await expect(list).not.toContainText("Beast Mode");

  // A djay Pro set across two contests and two rounds in one import: every
  // play, both decks' repeats too.
  await importFile("DJ_Set.csv", DJAY_SET);
  await expect(page.getByText("Read 16 songs.")).toBeVisible();
  // The top row sets every song; Fill down then sets the ones from there on.
  await page.getByLabel("Contest type for every ticked song").selectOption("JnJ");
  await page.getByLabel("Division for every ticked song").selectOption("Novice");
  await page.getByLabel("Round for every ticked song").selectOption("prelims");
  await page.getByLabel("Heat for every ticked song").fill("1");
  // Heat 1 again, of the next round.
  await round(4).selectOption("semifinals");
  await fillDown(4);
  await contestType(8).selectOption("Strictly");
  await division(8).selectOption("Advanced");
  await round(8).selectOption("");
  await heat(8).fill("");
  await fillDown(8);
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(plan).toContainText("0 songs unchanged · 0 renamed · 16 added · 0 removed");
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText("Imported 16 songs")).toBeVisible();
  const jnj = page.getByRole("region", { name: "Novice JnJ", exact: true });
  await expect(jnj.getByRole("heading")).toContainText("8 songs");
  await expect(jnj.getByText("Prelims, heat 1", { exact: true })).toBeVisible();
  await expect(jnj.getByText("Semifinals, heat 1", { exact: true })).toBeVisible();
  const strictly = page.getByRole("region", { name: "Advanced Strictly", exact: true });
  await expect(strictly.getByRole("heading")).toContainText("8 songs");
  await expect(page.getByText("JustMightChoreo")).toHaveCount(2);
  // Played on both decks, so on the list twice: flagged as the DJ's own.
  const repeated = strictly.getByRole("listitem").filter({ hasText: "JustMightChoreo" });
  await expect(repeated.getByText("Planned twice", { exact: true })).toHaveCount(2);
  await expect(repeated.getByText("Also in Advanced Strictly").first()).toBeVisible();
  // Certain, so the row is bordered in red.
  await expect(repeated.first()).toHaveClass(/border-destructive/);

  // The finals on their own, planned later: the contest's other rounds stay.
  await page
    .getByLabel("Or paste the songs")
    .fill("Novice JnJ Finals\nTinsel Town - Otis Reed\nPaper Lanterns - The Vale\n");
  await page.getByRole("button", { name: "Read songs" }).click();
  await expect(
    page.getByText("This becomes the whole list for Novice JnJ finals (new). Your other songs for Novice JnJ stay.")
  ).toBeVisible();
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(plan).toContainText("0 songs unchanged · 0 renamed · 2 added · 0 removed");
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText("Imported 2 songs")).toBeVisible();
  await expect(jnj.getByRole("heading")).toContainText("10 songs");
  await expect(jnj.getByText("Prelims, heat 1", { exact: true })).toBeVisible();
  await expect(jnj.getByText("Finals", { exact: true })).toBeVisible();
  await expect(jnj).toContainText("Tinsel Town - Otis Reed");

  // A song checked before it is added: one no one has, one of the DJ's own, and one the other DJ has.
  const check = async (title: string, artist = "") => {
    await page.getByLabel("Title to check").fill(title);
    await page.getByLabel("Artist to check (optional)").fill(artist);
    await page.getByRole("button", { name: "Check", exact: true }).click();
  };
  const planned = page.getByRole("list", { name: "Already planned" });
  await check("Slow Copper", "Mira Lund");
  await expect(page.getByText("No one has Slow Copper - Mira Lund on their list yet.")).toBeVisible();
  await check("tinsel town", "otis reed");
  await expect(planned).toContainText("You: same song");
  await expect(planned).toContainText("Novice JnJ, finals");
  await check("Neil Marsh & Lena Tsang", "ProAm FollowerAm - 2026 - Be A Man");
  await expect(planned).toContainText("Another DJ: same song");
  await expect(planned).not.toContainText(OTHER_DIVISION);

  // The other DJ's contest, picked to add a song by hand: flagged before it is saved, and still allowed.
  // The form starts on the DJ's first contest, whose division this one does not have.
  await page.getByLabel("Contest type", { exact: true }).selectOption({ label: "Other" });
  await page.getByLabel("Division", { exact: true }).selectOption("");
  await page.getByLabel("Contest type name").fill(OTHER_DIVISION);
  await expect(page.getByText(`Another DJ also has songs for ${OTHER_DIVISION}.`)).toBeVisible();
  await page.getByLabel("Song title").fill("Slow Copper");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const showcase = page.getByRole("region", { name: OTHER_DIVISION, exact: true });
  await expect(showcase).toContainText("Slow Copper");
  await expect(showcase).toContainText(`Another DJ also has songs for ${OTHER_DIVISION}.`);

  // A column of an event's song log, title first, for a division of its own. Read, not applied.
  await page
    .getByLabel("Or paste the songs")
    .fill("JJ Finals - Masters \nRobin\nHeat 1\nNeon Harbor - Juno Park\nSlow Copper  - Mira Lund\n");
  await page.getByRole("button", { name: "Read songs" }).click();
  await expect(page.getByText("This becomes the whole list for Masters JnJ finals (new).")).toBeVisible();
  await expect(page.getByLabel("Keep Neon Harbor")).toBeChecked();
  await expect(page.getByLabel("Keep Slow Copper")).toBeChecked();
  await expect(round(1)).toHaveValue("finals");
  await expect(heat(1)).toHaveValue("1");
});

test("the admin sees every DJ's list and the matches across them", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, api.session.user.email);
  await page.goto(`/staff/all-dj-songs?event=${encodeURIComponent(eventId!)}`);
  await expect(page.getByText("Songs more than one DJ has (3)")).toBeVisible();
  await expect(page.getByRole("list", { name: "Matches across DJs" }).getByRole("listitem")).toHaveCount(3);
  // The song the djay Pro set has on both decks.
  await expect(page.getByText(/^Songs one DJ has planned twice \([1-9]\d*\)$/)).toBeVisible();
  await expect(page.getByRole("list", { name: "Repeats on one DJ's lists" })).toContainText("JustMightChoreo");
  await expect(page.getByRole("list", { name: "Shared rounds" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("list", { name: "Shared rounds" })).toContainText(OTHER_DIVISION);
  await expect(page.getByText("Every song (52)")).toBeVisible();

  // The event, by its readable slug, and the contest picked are in the address, so
  // it opens the same view again.
  await expect(page).toHaveURL(/[?]event=e2e-dj-songs-/);
  await page.getByRole("combobox", { name: "Contest" }).click();
  await page.getByRole("option", { name: OTHER_DIVISION, exact: true }).click();
  await expect(page).toHaveURL(/&contest=/);
  const shown = await page.getByText(/^Every song \(\d+\)$/).innerText();
  expect(shown).not.toBe("Every song (52)");
  await page.reload();
  await expect(page.getByText(shown, { exact: true })).toBeVisible();
});

test("the admin adds a song to a DJ's list for them, and takes it off", async ({ page }) => {
  test.setTimeout(120_000);
  const title = `For The DJ ${RUN_ID}`;
  await signIn(page, api.session.user.email);
  await page.goto(`/staff/dj-songs?event=${encodeURIComponent(eventId!)}`);
  await page.getByLabel("Whose songs").selectOption(staffUserId);
  await expect(page.getByText(/^Everything below is .*'s list\.$/)).toBeVisible();
  // The form that adds one song: the only contest picker before a list is read.
  await page.getByLabel("Contest type", { exact: true }).selectOption("JnJ");
  await page.getByLabel("Division", { exact: true }).selectOption("Champion");
  await page.getByLabel("Song title").fill(title);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const list = page.getByRole("region", { name: "Champion JnJ", exact: true });
  await expect(list).toContainText(title);
  const theirs = async () =>
    (await staff.call<{ title: string }[]>("GET", `/v1/events/${eventId}/dj-songs/mine`)).map((s) => s.title);
  expect(await theirs()).toContain(title);
  await list.getByRole("button", { name: "Remove" }).click();
  await expect(list).toHaveCount(0);
  expect(await theirs()).not.toContain(title);
});

import { formatSessionTitle } from "../src/lib/sessionFormat";
import { Api, dateIn, expect, RUN_ID, signIn, test } from "./fixtures";

/**
 * An organizer sets up a floor trial day on the Admin screens: creates the
 * event, is asked to choose its divisions, chooses them, adds its session
 * with a division in each state, sees them as dancers will, renames the event, and
 * then removes the session and the event. Everything is done in the UI; the
 * API is only read to check what was saved, and to sweep up after a run
 * that died part-way.
 */
const TIMEZONE = "America/Chicago";
/** Everything this file creates is named from here, so a run that died can
 * be swept by the next. */
const PREFIX = "E2E Organizer";
const EVENT_NAME = `${PREFIX} ${RUN_ID}`;
const RENAMED = `${EVENT_NAME} renamed`;
const DIVISION = "Classic";
/** One of the event's own divisions (ADR-0018 in api-deejaytools). */
const OWN_DIVISION = "E2E Own Division";

interface Event {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  timezone: string;
  created_by: string;
}
interface Session {
  id: string;
  event_id: string | null;
  checkin_opens_at: number;
  floor_trial_starts_at: number;
  floor_trial_ends_at: number;
  event_timezone?: string | null;
  divisions?: { division_name: string; state: "priority" | "standard" | "not_eligible" }[];
}

let api: Api;
let me: { id: string };

const ourEvents = async () =>
  (await api.call<Event[]>("GET", "/v1/events")).filter(
    (e) => e.name.startsWith(`${PREFIX} `) && e.created_by === me.id
  );

test.beforeAll(async () => {
  api = await Api.start();
  me = await api.call<{ id: string }>("GET", "/v1/auth/me");
  for (const e of await ourEvents()) await api.call("DELETE", `/v1/events/${e.id}`).catch(() => undefined);
});

test.afterAll(async () => {
  if (!api) return;
  // Normally the test has removed both already; this covers a failed run.
  for (const e of await ourEvents().catch(() => [])) {
    await api.call("DELETE", `/v1/events/${e.id}`).catch(() => undefined);
  }
  await api.end();
});

test("an organizer creates an event and its session, renames the event, then removes both", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, api.session.user.email);
  const start = dateIn(TIMEZONE, 7);
  const end = dateIn(TIMEZONE, 8);
  let event!: Event;
  let session!: Session;

  // A row in one of the Admin tables, by the text it shows.
  const row = (text: string) => page.getByRole("row").filter({ hasText: text });

  await test.step("create the event on Admin → Events", async () => {
    await page.goto("/admin/events");
    await page.getByRole("button", { name: "New Event", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New event" });
    await dialog.getByLabel("Name", { exact: true }).fill(EVENT_NAME);
    await dialog.getByLabel("Start date", { exact: true }).fill(start);
    await dialog.getByLabel("End date", { exact: true }).fill(end);
    await dialog.getByLabel("Timezone", { exact: true }).selectOption(TIMEZONE);
    await dialog.getByRole("button", { name: "Create event", exact: true }).click();
    await expect(page.getByText("Event created")).toBeVisible();
    await expect(row(EVENT_NAME)).toBeVisible();

    [event] = await ourEvents();
    expect(event).toMatchObject({ name: EVENT_NAME, start_date: start, end_date: end, timezone: TIMEZONE });
  });

  await test.step("the new event's page prompts to choose its divisions", async () => {
    await page.goto(`/events/${event.id}/manage`);
    const steps = page.getByRole("region", { name: "Set up your event" });
    await steps.getByRole("link", { name: "Choose the divisions your event runs", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/events/${event.id}/manage/event$`));
  });

  await test.step("a pasted registration list reads NovInt, novice, intermediate and NextGen as NextGen, and not Superstar", async () => {
    // The event runs the whole shared list until it chooses: NextGen is on it, Superstar is not.
    await page.goto(`/events/${event.id}/manage/registrations`);
    await page.getByRole("button", { name: "Import list", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: /^Import registrations/ });
    await dialog.getByLabel("Registration rows", { exact: true }).fill(
      [
        "Division\tLeader\tFollower",
        "NovInt Routines\tAl Avery\tBea Bell",
        "Novice Routines\tCal Cole\tDee Dunn",
        "Intermediate Routines\tEd Eames\tFay Ford",
        "NextGen\tGus Gray\tHal Hart",
        "Superstar\tIan Ives\tJo Jones",
      ].join("\n")
    );
    await dialog.getByRole("button", { name: "Import 5", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const group = (division: string) =>
      page.locator("section").filter({ has: page.getByRole("heading", { name: new RegExp(`^${division}`) }) });
    for (const division of ["NovInt Routines", "Novice Routines", "Intermediate Routines", "NextGen"]) {
      await expect(group(division)).toBeVisible();
      await expect(group(division).getByText("Division not recognised", { exact: false })).toHaveCount(0);
    }
    await expect(group("Superstar").getByText(/Division not recognised/)).toBeVisible();
  });

  await test.step("until it chooses, a new session says every division is included, and links to its Divisions", async () => {
    await page.goto("/admin/sessions");
    await page.getByRole("button", { name: "New Session", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New session" });
    await dialog.getByLabel("Event", { exact: true }).selectOption({ label: EVENT_NAME });
    const note = dialog.getByRole("note");
    await expect(note).toContainText("This event hasn't chosen its divisions, so every division is included.");
    await expect(note.getByRole("link", { name: "Choose the event's divisions", exact: true })).toHaveAttribute(
      "href",
      `/events/${event.id}/manage/event`
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  await test.step("choose the event's divisions and add one of its own", async () => {
    await page.goto(`/events/${event.id}/manage/event`);
    const card = page.getByRole("region", { name: "Divisions" });
    await expect(card.getByText(/runs every division until you choose/i)).toBeVisible();
    await card.getByRole("button", { name: DIVISION, exact: true }).click();
    await card.getByRole("button", { name: "Showcase", exact: true }).click();
    await card.getByLabel("New division").fill(OWN_DIVISION);
    await card.getByRole("button", { name: "Add", exact: true }).click();
    await card.getByRole("button", { name: "Save divisions", exact: true }).click();
    await expect(page.getByText("Divisions saved")).toBeVisible();

    const saved = await api.call<{ divisions: string[]; chosen: boolean }>(
      "GET",
      `/v1/events/${event.id}/divisions`
    );
    expect(saved).toMatchObject({ chosen: true, divisions: [DIVISION, "Showcase", OWN_DIVISION, "Other"] });
  });

  await test.step("add its session on Admin → Sessions", async () => {
    await page.goto("/admin/sessions");
    await page.getByRole("button", { name: "New Session", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New session" });
    await dialog.getByLabel("Event", { exact: true }).selectOption({ label: EVENT_NAME });
    // Choosing the event fills the date with its first day.
    await expect(dialog.getByLabel("Date", { exact: true })).toHaveValue(start);
    await dialog.getByLabel(/^Start time/).fill("19:00");
    await dialog.getByLabel("Check-in opens", { exact: true }).selectOption("60");
    await dialog.getByLabel("Floor trial duration", { exact: true }).selectOption("120");
    // The event has chosen: no notice, and each of its divisions offers three states.
    await expect(dialog.getByRole("note")).toHaveCount(0);
    await expect(dialog.getByRole("combobox", { name: OWN_DIVISION, exact: true })).toHaveValue("standard");
    await dialog.getByRole("combobox", { name: DIVISION, exact: true }).selectOption("priority");
    await dialog.getByRole("combobox", { name: "Showcase", exact: true }).selectOption("not_eligible");
    await dialog.getByRole("button", { name: "Create session", exact: true }).click();
    await expect(page.getByText("Session created")).toBeVisible();

    const sessions = await api.call<Session[]>("GET", `/v1/sessions?event_id=${encodeURIComponent(event.id)}`);
    expect(sessions).toHaveLength(1);
    session = sessions[0]!;
    // Opens an hour before a two-hour floor trial, every division included,
    // each in the state it was set to (standard when left alone).
    expect(session.floor_trial_starts_at - session.checkin_opens_at).toBe(3_600_000);
    expect(session.floor_trial_ends_at - session.floor_trial_starts_at).toBe(7_200_000);
    const divisions = session.divisions ?? [];
    expect(divisions.map((d) => [d.division_name, d.state])).toEqual([
      [DIVISION, "priority"],
      ["Showcase", "not_eligible"],
      [OWN_DIVISION, "standard"],
      ["Other", "standard"],
    ]);
    // The event's divisions, and only those.
    expect(divisions.map((d) => d.division_name)).toEqual([DIVISION, "Showcase", OWN_DIVISION, "Other"]);
    expect(formatSessionTitle(session, TIMEZONE)).toContain("7:00 PM");
    await expect(row(formatSessionTitle(session, TIMEZONE))).toBeVisible();
  });

  await test.step("dancers see the event and its session", async () => {
    await page.goto(`/events/${event.id}`);
    await expect(page.getByRole("heading", { name: EVENT_NAME })).toBeVisible();
    await page.getByRole("link", { name: new RegExp(formatSessionTitle(session, TIMEZONE)) }).click();
    await expect(page).toHaveURL(new RegExp(`/sessions/${session.id}$`));
    await expect(page.getByRole("heading", { level: 1, name: formatSessionTitle(session, TIMEZONE) })).toBeVisible();
  });

  await test.step("rename the event", async () => {
    await page.goto("/admin/events");
    await row(EVENT_NAME).getByRole("button", { name: "Edit", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Edit event" });
    await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue(EVENT_NAME);
    await dialog.getByLabel("Name", { exact: true }).fill(RENAMED);
    await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByText("Event updated")).toBeVisible();
    await expect(row(RENAMED)).toBeVisible();
    expect((await ourEvents()).map((e) => e.name)).toEqual([RENAMED]);
  });

  await test.step("delete the session", async () => {
    await page.goto("/admin/sessions");
    await row(formatSessionTitle(session, TIMEZONE))
      .filter({ hasText: RENAMED })
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await page.getByRole("dialog", { name: "Delete this session?" }).getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("Session deleted")).toBeVisible();
    // Session reads are cached for a few seconds per API worker process, so
    // another worker can still list the session for a moment.
    await expect
      .poll(() => api.call<Session[]>("GET", `/v1/sessions?event_id=${encodeURIComponent(event.id)}`), { timeout: 15_000 })
      .toEqual([]);
  });

  await test.step("delete the event", async () => {
    await page.goto("/admin/events");
    await row(RENAMED).getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("dialog", { name: "Delete this event?" }).getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("Event deleted")).toBeVisible();
    await expect(row(RENAMED)).toHaveCount(0);
    expect(await ourEvents()).toEqual([]);
  });
});

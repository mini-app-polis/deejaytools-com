import { e2eConfig } from "./env";
import { Api, expect, RUN_ID, signIn, test } from "./fixtures";

/**
 * Someone who runs a platform asks for developer access on My Profile, is
 * approved by an admin, makes a key, reads an event with it from
 * a server (this process: the API takes no key from another site's page),
 * and removes it, after which it no longer works.
 *
 * One request is one Discord message on development, so this file asks once.
 * The key is never put in an assertion or a step's name, which the report
 * keeps.
 */
const PLATFORM = `E2E Platform ${RUN_ID}`;
const TIMEZONE = "America/Chicago";
const EVENT_PREFIX = "E2E Developer";

interface Access {
  status: "requested" | "approved" | "declined" | "withdrawn";
}

let admin: Api;
let dancer: Api;
let dancerId: string;
let eventId: string | undefined;

const decide = (what: "approve" | "decline" | "withdraw") =>
  admin.call("POST", `/v1/admin/developer-access/${encodeURIComponent(dancerId)}/${what}`);

/** Back to where the dancer can ask, whatever an earlier run left. */
async function reset(): Promise<void> {
  const access = await dancer.call<Access | null>("GET", "/v1/developer-access");
  if (access?.status === "requested") await decide("decline");
  if (access?.status === "approved") await decide("withdraw");
}

/** A platform route's answer, asked for with a developer key. */
async function read(path: string, key: string): Promise<{ status: number; data: unknown }> {
  const res = await fetch(`${e2eConfig().apiUrl}/v1/platform${path}`, { headers: { Authorization: `Bearer ${key}` } });
  const body = (await res.json()) as { data?: unknown };
  return { status: res.status, data: body.data };
}

test.beforeAll(async () => {
  admin = await Api.start();
  dancer = await Api.start(e2eConfig().dancerUserId);
  await dancer.sync();
  dancerId = (await dancer.call<{ id: string }>("GET", "/v1/auth/me")).id;
  await reset();
  const me = await admin.call<{ id: string }>("GET", "/v1/auth/me");
  for (const e of await admin.call<{ id: string; name: string; created_by: string }[]>("GET", "/v1/events")) {
    if (e.name.startsWith(`${EVENT_PREFIX} `) && e.created_by === me.id) {
      await admin.call("DELETE", `/v1/events/${e.id}`).catch(() => undefined);
    }
  }
  const event = await admin.call<{ id: string }>("POST", "/v1/events", {
    name: `${EVENT_PREFIX} ${RUN_ID}`,
    start_date: "2030-06-01",
    end_date: "2030-06-02",
    timezone: TIMEZONE,
  });
  eventId = event.id;
});

test.afterAll(async () => {
  if (dancerId) await reset().catch(() => undefined);
  if (eventId) await admin.call("DELETE", `/v1/events/${eventId}`).catch(() => undefined);
  await dancer?.end();
  await admin?.end();
});

test("a developer asks for access, makes a key, reads an event with it and removes it", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, dancer.session.user.email);
  await page.goto("/my-profile");

  await test.step("ask for access", async () => {
    await page.getByRole("button", { name: /^Ask (for access|again)$/ }).click();
    const dialog = page.getByRole("dialog", { name: "Ask for developer access" });
    await dialog.getByLabel("Platform name").fill(PLATFORM);
    await dialog.getByLabel("Web address").fill("https://example.com");
    await dialog.getByLabel("What it is for").fill("The end-to-end suite.");
    await dialog.getByRole("button", { name: "Send request", exact: true }).click();
    await expect(page.getByText("Waiting for approval", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Make a key", exact: true })).toHaveCount(0);
  });

  await decide("approve");
  await page.reload();

  const newKey = page.getByRole("group", { name: "Your new key" });
  const key = await test.step("make a key, shown once", async () => {
    await page.getByRole("button", { name: "Make a key", exact: true }).click();
    await page.getByLabel("Key name").fill("E2E server");
    await page.getByRole("dialog").getByRole("button", { name: "Make key", exact: true }).click();
    const text = ((await newKey.textContent()) ?? "").trim();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(newKey).toHaveCount(0);
    return text;
  });

  await test.step("read the event with it", async () => {
    const event = await read(`/events/${eventId}`, key);
    expect(event.status).toBe(200);
    expect(event.data).toMatchObject({ id: eventId, start_date: "2030-06-01", timezone: TIMEZONE });
  });

  await test.step("remove it, and it stops working", async () => {
    const row = page.getByRole("list", { name: "Keys" }).getByRole("listitem").filter({ hasText: "E2E server" });
    await row.getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove key", exact: true }).click();
    await expect(page.getByText("No keys yet.")).toBeVisible();
    expect((await read(`/events/${eventId}`, key)).status).toBe(401);
  });
});

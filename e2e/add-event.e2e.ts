import type { Page } from "@playwright/test";
import { e2eConfig } from "./env";
import { Api, expect, signIn, test } from "./fixtures";

/**
 * An organizer adds their event, up to Stripe's page and back from it. Nothing
 * is paid, so no event is made.
 *
 * What the API answers about buying is stood in for in the journey, so it runs
 * the same whether or not the dev API has Stripe's test keys. With them, the
 * last test goes through the real API to Stripe's real page.
 */
const DETAILS = {
  name: "E2E Add Event",
  start_date: "2035-06-01",
  end_date: "2035-06-03",
  timezone: "America/New_York",
};
const PURCHASE = {
  id: "e2e-purchase",
  status: "pending",
  ...DETAILS,
  amount: 9900,
  currency: "usd",
  amount_paid: null as number | null,
  checkout_url: "https://checkout.stripe.com/c/pay/e2e" as string | null,
  event_id: null as string | null,
  created_at: 1,
  updated_at: 1,
};
const ON_SALE = { available: true, amount: 9900, currency: "usd" };

let staff: Api;

test.beforeAll(async () => {
  staff = await Api.start(e2eConfig().staffUserId);
});

test.afterAll(async () => {
  await staff?.end();
});

/** Answer GETs of `path` on the API with what `data` returns at the time. */
async function answer(page: Page, path: string, data: () => unknown, method = "GET"): Promise<void> {
  await page.route(`${e2eConfig().apiUrl}${path}`, (route) =>
    route.request().method() === method
      ? route.fulfill({
          status: method === "POST" ? 201 : 200,
          headers: { "Access-Control-Allow-Origin": "*" },
          json: { data: data(), meta: { version: "e2e", count: 1, total: 1 } },
        })
      : route.fallback()
  );
}

async function fillIn(page: Page): Promise<void> {
  await page.getByLabel("Event name").fill(DETAILS.name);
  await page.getByLabel("First day").fill(DETAILS.start_date);
  await page.getByLabel("Last day").fill(DETAILS.end_date);
  await page.getByLabel("Timezone").selectOption(DETAILS.timezone);
}

test("nothing offers an event while none can be bought", async ({ page }) => {
  await answer(page, "/v1/event-purchases/offer", () => ({ available: false, amount: null, currency: null }));
  await page.goto("/add-event");
  await expect(page.getByText("can't be added here right now")).toBeVisible();
  await expect(page.getByLabel("Event name")).toHaveCount(0);
  for (const path of ["/", "/events"]) {
    const answered = page.waitForResponse((r) => r.url().endsWith("/v1/event-purchases/offer"));
    await page.goto(path);
    await answered;
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: /Add your event/ })).toHaveCount(0);
  }
});

test("an organizer adds their event, turns back from paying, then pays", async ({ page }) => {
  let purchase = { ...PURCHASE };
  let started = false;
  await answer(page, "/v1/event-purchases/offer", () => ON_SALE);
  await answer(page, "/v1/event-purchases", () => (started ? [purchase] : []));
  await answer(page, `/v1/event-purchases/${PURCHASE.id}`, () => purchase);
  await answer(
    page,
    "/v1/event-purchases",
    () => {
      started = true;
      return purchase;
    },
    "POST"
  );
  await page.route("https://checkout.stripe.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Pay here</h1>" })
  );

  await test.step("the page is open to anyone, with the price", async () => {
    await page.goto("/events");
    await page.getByRole("link", { name: /Add your event/ }).click();
    await expect(page.getByText("$99", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in to add your event" })).toBeVisible();
  });

  await test.step("signed in, a problem shows at its field", async () => {
    await signIn(page, staff.session.user.email);
    await page.goto("/add-event");
    await page.getByRole("button", { name: "Continue to pay $99" }).click();
    await expect(page.getByText("Enter your event's name")).toBeVisible();
  });

  await test.step("the details lead to the payment page", async () => {
    await fillIn(page);
    await page.getByRole("button", { name: "Continue to pay $99" }).click();
    await page.waitForURL("https://checkout.stripe.com/**");
  });

  await test.step("turning back keeps what was entered", async () => {
    await page.goto(`/add-event?purchase=${PURCHASE.id}&cancelled=1`);
    await expect(page.getByLabel("Event name")).toHaveValue(DETAILS.name);
    await expect(page.getByLabel("Timezone")).toHaveValue(DETAILS.timezone);
  });

  await test.step("after paying, it waits for the API and links to the event", async () => {
    await page.goto(`/add-event?purchase=${PURCHASE.id}`);
    await expect(page.getByRole("heading", { name: "Confirming your payment…" })).toBeVisible();
    purchase = { ...purchase, status: "paid", amount_paid: 9900, checkout_url: null, event_id: "e2e-event" };
    await expect(page.getByRole("heading", { name: `${DETAILS.name} is ready` })).toBeVisible();
    await expect(page.getByRole("link", { name: "Set up your event" })).toHaveAttribute(
      "href",
      "/events/e2e-event/manage"
    );
  });
});

test("the real API leads to Stripe's real page", async ({ page }) => {
  const offer = await staff.call<{ available: boolean }>("GET", "/v1/event-purchases/offer");
  test.skip(!offer.available, "Stripe's test keys are not set on the dev API");
  await signIn(page, staff.session.user.email);
  await page.goto("/add-event");
  await page.getByRole("button", { name: /^Continue to pay/ }).waitFor();
  await fillIn(page);
  await page.getByRole("button", { name: /^Continue to pay/ }).click();
  await page.waitForURL("https://checkout.stripe.com/**", { waitUntil: "commit" });
  const purchases = await staff.call<{ status: string; name: string }[]>("GET", "/v1/event-purchases");
  expect(purchases.filter((p) => p.status === "pending")).toMatchObject([{ name: DETAILS.name }]);
});

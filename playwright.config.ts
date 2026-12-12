import { defineConfig, devices } from "@playwright/test";

/**
 * The end-to-end suite (e2e/*.e2e.ts): a real browser against the deployed
 * dev site, signed in through Clerk's development instance, with the dev API
 * behind it. It writes to that API, so it runs one test at a time and only
 * with a development Clerk key — see e2e/env.ts for the guards.
 *
 * Configuration comes from the environment, as in CI (see live-suites.yml):
 *   E2E_BASE_URL               the deployed site to test
 *   CLERK_PUBLISHABLE_KEY      that site's Clerk key (pk_test_…)
 *   CLERK_SECRET_KEY           the development instance's secret key
 *   CONTRACT_API_URL           the dev API the site calls
 *   CONTRACT_USER_ID           the contract suite's admin, used once to make
 *                              this suite's admin an admin
 * Its three test users are its own, not the contract suite's, so the two
 * suites can run at the same time; the global setup finds or makes them
 * (e2e/provision.ts). E2E_USER_SET picks which set: CI runs the desktop and
 * phone projects as separate jobs side by side, each as its own set.
 */
export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  // "github" turns failures into annotations on the run, readable without
  // downloading the report.
  reporter: process.env.CI ? [["github"], ["list"]] : [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL,
    locale: "en-US",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // The flows people use from a phone run again on a phone-sized screen:
    // a dancer checking in, and signing in. Those tests are tagged @phone.
    // Pixel 7 is Chromium, so no other browser to install.
    {
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      grep: /@phone/,
    },
  ],
});

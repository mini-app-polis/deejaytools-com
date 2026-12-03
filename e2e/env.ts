/**
 * Configuration for the end-to-end suite, with the same guards as the live
 * contract suite (src/contract/harness.ts): it creates and deletes data, so
 * it only runs with a development Clerk key, and never against a production
 * host. The names are listed in .env.example.
 *
 * Its test users are its own, never the contract suite's, so the two suites
 * can run at the same time against the same API. They are not configured:
 * the global setup finds or creates them (e2e/provision.ts) and hands their
 * ids to the tests as E2E_USER_ID, E2E_DANCER_USER_ID and E2E_STAFF_USER_ID.
 */
const PRODUCTION_DOMAIN = "deejaytools.com";
const ALLOWED_DEV_HOSTS = ["api-dev.deejaytools.com"];

function required(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`End-to-end suite not configured: set ${name}.`);
  return v;
}

function onProduction(url: string): boolean {
  const host = new URL(url).hostname;
  const under = host === PRODUCTION_DOMAIN || host.endsWith(`.${PRODUCTION_DOMAIN}`);
  return under && !ALLOWED_DEV_HOSTS.includes(host);
}

/** Where the suite runs, and with what key: everything but its users. */
export interface E2eTarget {
  baseUrl: string;
  apiUrl: string;
  secretKey: string;
}

export interface E2eConfig extends E2eTarget {
  /** The admin test user. */
  userId: string;
  /** A plain user: the linked partner of a row in the admin's address book. */
  dancerUserId: string;
  /** A plain user the suite grants per-event staff roles to. */
  staffUserId: string;
}

/** The site, API and Clerk key, refused unless all are development ones. */
export function e2eTarget(): E2eTarget {
  const baseUrl = required("E2E_BASE_URL");
  const apiUrl = required("CONTRACT_API_URL").replace(/\/$/, "");
  const secretKey = required("CLERK_SECRET_KEY");
  if (!secretKey.startsWith("sk_test_")) {
    throw new Error("Refusing to run: CLERK_SECRET_KEY is not a development-instance key (sk_test_…).");
  }
  if (!required("CLERK_PUBLISHABLE_KEY").startsWith("pk_test_")) {
    throw new Error("Refusing to run: CLERK_PUBLISHABLE_KEY is not a development-instance key (pk_test_…).");
  }
  for (const url of [baseUrl, apiUrl]) {
    if (onProduction(url)) throw new Error(`Refusing to run against ${new URL(url).hostname}: the suite writes data.`);
  }
  return { baseUrl, apiUrl, secretKey };
}

/** The target and the suite's three users, as the global setup left them. */
export function e2eConfig(): E2eConfig {
  const target = e2eTarget();
  const userId = required("E2E_USER_ID");
  const dancerUserId = required("E2E_DANCER_USER_ID");
  const staffUserId = required("E2E_STAFF_USER_ID");
  if (new Set([userId, dancerUserId, staffUserId]).size !== 3) {
    throw new Error(
      "Refusing to run: E2E_USER_ID, E2E_DANCER_USER_ID and E2E_STAFF_USER_ID must be three different users."
    );
  }
  // Shared with the contract suite, the two would write as the same users
  // at once when they run side by side.
  const contractUsers = ["CONTRACT_USER_ID", "CONTRACT_DANCER_USER_ID", "CONTRACT_STAFF_USER_ID"]
    .map((name) => process.env[name]?.trim())
    .filter((id): id is string => !!id);
  if ([userId, dancerUserId, staffUserId].some((id) => contractUsers.includes(id))) {
    throw new Error("Refusing to run: the end-to-end suite's users must not be the contract suite's CONTRACT_* users.");
  }
  return { ...target, userId, dancerUserId, staffUserId };
}

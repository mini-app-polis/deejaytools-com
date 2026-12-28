import { ClerkTestSession } from "../src/contract/clerk";
import { waitUntilReady } from "../src/contract/ready";
import type { E2eTarget } from "./env";

/**
 * The end-to-end suite's own three test users, found or made at the start of
 * every run, so nothing about them is configured by hand:
 *
 *   - each is a Clerk user of the development instance, found by its email
 *     or created with it (a `+clerk_test` address, which Clerk's development
 *     instance treats as a test address);
 *   - each is synced with the API, as the app does on sign-in, so it has a
 *     users row;
 *   - the admin is an admin of the development API. Granting that once takes
 *     an admin already there: the contract suite's admin (CONTRACT_USER_ID),
 *     whose session makes only that one call;
 *   - the admin's address book holds a partner with the dancer's email,
 *     which the API links to the dancer's account. The suite never renames
 *     or deletes it: its sweeps match partners only by names they give their
 *     own, and skip linked ones.
 *
 * Every step finds what is already there first, so a run after the first
 * changes nothing.
 */
const CLERK_API = "https://api.clerk.com/v1";

/**
 * The sets of test users. CI runs the suite as several jobs at the same time,
 * each as its own set (E2E_USER_SET), so no two write as the same users; every
 * sweep is limited to what its own users made. `pages`, `dancers` and `events`
 * are the desktop groups (playwright.config.ts) and `phone` the phone project;
 * `desktop`, the default, is for the whole suite in one go.
 */
const USER_SETS: Record<string, UserSet> = {
  desktop: {
    admin: { email: "e2e-suite-admin+clerk_test@deejaytools.com", firstName: "E2E", lastName: "Suite Admin" },
    dancer: { email: "e2e-suite-dancer+clerk_test@deejaytools.com", firstName: "E2E", lastName: "Suite Dancer" },
    staff: { email: "e2e-suite-staff+clerk_test@deejaytools.com", firstName: "E2E", lastName: "Suite Staff" },
  },
  phone: users("phone", "Phone"),
  pages: users("pages", "Pages"),
  dancers: users("dancers", "Dancers"),
  events: users("events", "Events"),
};

interface TestUser {
  email: string;
  firstName: string;
  lastName: string;
}
type UserSet = Record<"admin" | "dancer" | "staff", TestUser>;

/** A set's three users, named after it. */
function users(set: string, label: string): UserSet {
  const user = (role: string, title: string): TestUser => ({
    email: `e2e-suite-${set}-${role}+clerk_test@deejaytools.com`,
    firstName: "E2E",
    lastName: `${label} ${title}`,
  });
  return { admin: user("admin", "Admin"), dancer: user("dancer", "Dancer"), staff: user("staff", "Staff") };
}

/** The set E2E_USER_SET names; unset means desktop, anything else is refused. */
export function userSet(name = process.env.E2E_USER_SET?.trim() || "desktop"): UserSet {
  if (!(name in USER_SETS)) {
    throw new Error(`E2E_USER_SET must be one of ${Object.keys(USER_SETS).join(", ")}; got ${name}.`);
  }
  return USER_SETS[name];
}

/** The linked partner row in the admin's address book. */
const LINKED_PARTNER = { first_name: "E2E", last_name: "Linked Dancer", partner_role: "follower" } as const;

export interface E2eUsers {
  userId: string;
  dancerUserId: string;
  staffUserId: string;
}

async function clerk<T>(secretKey: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${CLERK_API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Clerk ${method} ${path} failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

/** The Clerk user with `email`, created when there is none. */
async function clerkUser(secretKey: string, user: TestUser): Promise<string> {
  const found = await clerk<{ id: string }[]>(
    secretKey,
    "GET",
    `/users?email_address=${encodeURIComponent(user.email)}`
  );
  if (found[0]) return found[0].id;
  const made = await clerk<{ id: string }>(secretKey, "POST", "/users", {
    email_address: [user.email],
    first_name: user.firstName,
    last_name: user.lastName,
    skip_password_requirement: true,
  });
  return made.id;
}

/** Calls the API as one user, for as long as `work` runs. */
async function asUser<T>(
  target: E2eTarget,
  userId: string,
  work: (call: <R>(method: string, path: string, body?: unknown) => Promise<R>) => Promise<T>
): Promise<T> {
  const session = await ClerkTestSession.start(target.secretKey, userId);
  const call = async <R>(method: string, path: string, body?: unknown): Promise<R> => {
    const res = await fetch(`${target.apiUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await session.token()}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
    return (text ? (JSON.parse(text) as { data: R }).data : undefined) as R;
  };
  try {
    return await work(call);
  } finally {
    await session.end();
  }
}

/** Sync a user with the API, as the app does on sign-in: their users row. */
async function sync(target: E2eTarget, userId: string, user: TestUser): Promise<void> {
  await asUser(target, userId, (call) =>
    call("POST", "/v1/auth/sync", { email: user.email, firstName: user.firstName, lastName: user.lastName })
  );
}

/**
 * Find or make the suite's three test users (see above) and return their ids.
 * Waits first for the development API and its database to wake from sleep,
 * which Playwright's retries do not cover here in the global setup.
 */
export async function provisionE2eUsers(target: E2eTarget): Promise<E2eUsers> {
  const set = userSet();
  await waitUntilReady(target.apiUrl);
  const [userId, dancerUserId, staffUserId] = await Promise.all([
    clerkUser(target.secretKey, set.admin),
    clerkUser(target.secretKey, set.dancer),
    clerkUser(target.secretKey, set.staff),
  ]);
  await Promise.all([
    sync(target, userId, set.admin),
    sync(target, dancerUserId, set.dancer),
    sync(target, staffUserId, set.staff),
  ]);

  const role = await asUser(target, userId, (call) => call<{ role: string }>("GET", "/v1/auth/me"));
  if (role.role !== "admin") {
    const grantor = process.env.CONTRACT_USER_ID?.trim();
    if (!grantor) {
      throw new Error(
        "The end-to-end admin is not an admin yet, and granting it takes an existing admin: set CONTRACT_USER_ID."
      );
    }
    await asUser(target, grantor, (call) => call("PATCH", `/v1/admin/users/${encodeURIComponent(userId)}/role`, { role: "admin" }));
  }

  await asUser(target, userId, async (call) => {
    const partners = await call<{ linked_user_id: string | null }[]>("GET", "/v1/partners");
    if (partners.some((p) => p.linked_user_id === dancerUserId)) return;
    const made = await call<{ linked_user_id: string | null }>("POST", "/v1/partners", {
      ...LINKED_PARTNER,
      email: set.dancer.email,
    });
    if (made.linked_user_id !== dancerUserId) {
      throw new Error(`The partner made for ${set.dancer.email} was not linked to that account.`);
    }
  });

  return { userId, dancerUserId, staffUserId };
}

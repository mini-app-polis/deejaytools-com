import { clerkSetup } from "@clerk/testing/playwright";
import { e2eConfig, e2eTarget } from "./env";
import { provisionE2eUsers } from "./provision";

/** Validate the configuration, wait for the API to wake (provisionE2eUsers
 * does that first), find or make the suite's own test users and hand their
 * ids to the tests (the workers inherit this process's environment), then
 * fetch the Clerk testing token that lets the browser past Clerk's bot
 * protection. */
export default async function globalSetup(): Promise<void> {
  const users = await provisionE2eUsers(e2eTarget());
  process.env.E2E_USER_ID = users.userId;
  process.env.E2E_DANCER_USER_ID = users.dancerUserId;
  process.env.E2E_STAFF_USER_ID = users.staffUserId;
  e2eConfig();
  await clerkSetup();
}

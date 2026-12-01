import { useAuth, useUser } from "@clerk/clerk-react";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { checkEndpoint, endpoints } from "@/api/endpoints";
import {
  markAuthSyncPending,
  markAuthSyncSettled,
  resetAuthSyncStatus,
} from "@/lib/authSyncStatus";
import { createLogger } from "@/lib/logger";

// Keyed by Clerk user id. A bare key would survive a sign-out/sign-in in the
// same tab and suppress the sync for whoever signed in second, leaving them
// with a session Clerk considers valid and an API that 401s every call.
const sessionKey = (userId: string) => `deejaytools_auth_sync_v1:${userId}`;

// The sync creates the row requireAuth looks up. A user without one gets
// USER_NOT_SYNCED (401) on every authenticated endpoint, so a failure here is
// not cosmetic -- it is a broken session. A failure that sending again can fix
// (no answer at all, or a 5xx) is retried here after a short wait; after
// MAX_ATTEMPTS the sync stops rather than hammer the API.
const MAX_ATTEMPTS = 3;

/** Wait before each retry: before the 2nd attempt, then before the 3rd. */
const RETRY_DELAYS_MS = [1_000, 3_000];

/** What one attempt came to: synced, worth sending again, or not. */
type Outcome = "synced" | "retry" | "stop";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const logger = createLogger("deejaytools-app");

// The API refuses a sign-in whose email already belongs to another account
// (for example a Clerk account deleted and created again). Retrying cannot
// fix that; only an organizer moving the account can, so tell the person.
const EMAIL_CONFLICT = "EMAIL_BELONGS_TO_ANOTHER_ACCOUNT";

export default function AuthSync() {
  const { isLoaded: authLoaded, isSignedIn, getToken } = useAuth();
  const { user, isLoaded: userLoaded } = useUser();

  // In-flight guard. StrictMode invokes effects twice in development, and a
  // re-render can re-enter before the request resolves; sessionStorage cannot
  // dedupe that because it is only written once the sync has succeeded.
  const inFlight = useRef(false);
  const attempts = useRef(0);
  // Unmounting is a sign-out (see below): a retry waiting then is dropped.
  const mounted = useRef(false);

  // Mounted only while signed in: unmounting is a sign-out, and whoever signs
  // in next has their own sync to wait for.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      resetAuthSyncStatus();
    };
  }, []);

  useEffect(() => {
    if (!authLoaded || !userLoaded || !isSignedIn || !user) {
      return;
    }

    const key = sessionKey(user.id);
    if (sessionStorage.getItem(key)) {
      markAuthSyncSettled();
      return;
    }
    if (inFlight.current) {
      return;
    }
    if (attempts.current >= MAX_ATTEMPTS) {
      markAuthSyncSettled();
      return;
    }

    const email = user.primaryEmailAddress?.emailAddress;
    if (!email) {
      logger.warn({
        event: "auth_sync_skipped",
        category: "api",
        context: { reason: "missing_primary_email" },
      });
      markAuthSyncSettled();
      return;
    }

    const base = import.meta.env.VITE_API_URL ?? "";
    const body = {
      email,
      firstName: user.firstName ?? undefined,
      lastName: user.lastName ?? undefined,
      displayName: user.fullName ?? undefined,
    };

    /**
     * A failure worth retrying is logged as a warning until the last attempt.
     * On the last one it is an error, unless the device is offline: that is
     * its network, not the API, and the next page load syncs again.
     */
    const logRetryable = (event: string, attempt: number, context: Record<string, unknown>, error?: unknown) => {
      const final = attempt >= MAX_ATTEMPTS;
      const entry = { event, category: "api" as const, error, context: { ...context, attempt } };
      if (final && navigator.onLine) logger.error(entry);
      else logger.warn(entry);
    };

    const attemptSync = async (attempt: number): Promise<Outcome> => {
      let res: Response;
      try {
        const token = await getToken();
        if (!token) {
          logger.warn({
            event: "auth_sync_skipped",
            category: "api",
            context: { reason: "no_session_token", attempt },
          });
          return "stop";
        }
        res = await fetch(`${base}${endpoints.auth.sync.path()}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        });
      } catch (err) {
        // No answer at all: the connection dropped, or the page was leaving.
        logRetryable("auth_sync_error", attempt, {}, err);
        return "retry";
      }

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        const failure = (() => {
          try {
            return (JSON.parse(text) as { error?: { code?: string; message?: string } }).error;
          } catch {
            return undefined;
          }
        })();
        if (res.status === 409 && failure?.code === EMAIL_CONFLICT) {
          attempts.current = MAX_ATTEMPTS;
          logger.warn({ event: "auth_sync_email_conflict", category: "api" });
          toast.error(failure.message ?? "This email address is linked to a different sign-in.", {
            id: EMAIL_CONFLICT,
            duration: Infinity,
          });
          return "stop";
        }
        const context = { status: res.status, body: text };
        if (res.status >= 500) {
          logRetryable("auth_sync_failed", attempt, context);
          return "retry";
        }
        logger.error({ event: "auth_sync_failed", category: "api", context: { ...context, attempt } });
        return "stop";
      }

      // Only now is the row guaranteed to exist. Marking success earlier is
      // what turned a single transient failure into a session that 401s
      // every request and never retries.
      sessionStorage.setItem(key, "1");
      // Recorded as synced first: a contract mismatch is a bug to report,
      // not a reason to re-sync a row that now exists.
      try {
        const json = (await res.json().catch(() => null)) as { data?: unknown } | null;
        checkEndpoint(endpoints.auth.sync, json?.data);
      } catch (err) {
        logger.error({ event: "auth_sync_contract_error", category: "api", error: err });
      }
      return "synced";
    };

    inFlight.current = true;
    markAuthSyncPending();

    void (async () => {
      try {
        while (mounted.current && attempts.current < MAX_ATTEMPTS) {
          attempts.current += 1;
          const outcome = await attemptSync(attempts.current);
          if (outcome !== "retry" || attempts.current >= MAX_ATTEMPTS) break;
          await sleep(RETRY_DELAYS_MS[attempts.current - 1] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
        }
      } finally {
        inFlight.current = false;
        // Unmounted meanwhile: a sign-out, which reset the status already.
        if (mounted.current) markAuthSyncSettled();
      }
    })();
  }, [authLoaded, userLoaded, isSignedIn, user, getToken]);

  return null;
}

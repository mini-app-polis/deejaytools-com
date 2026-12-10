/**
 * Waiting for a development API that is waking from sleep, shared by the
 * live contract suite and the end-to-end global setup. Imports nothing
 * through the `@/` alias, so Playwright can load it too.
 */

/** Where readiness is read: public, and answered from the database (the
 * events table), so an answer below 500 means both the API and its database
 * are up. */
export const READY_PATH = "/v1/events";
/** How long to wait for a development API that is waking from sleep. Covers
 * the API's boot, its database's boot, and a restart if the API's boot gave
 * up on the database first. */
export const READY_DEADLINE_MS = 180_000;
/** The wait after the first unready answer; it doubles up to the maximum. */
export const READY_FIRST_DELAY_MS = 1_000;
export const READY_MAX_DELAY_MS = 15_000;
/** One probe's own limit. */
export const READY_PROBE_TIMEOUT_MS = 30_000;

/** A request that failed in transit: fetch's TypeError for a connection that
 * never opened or broke, or the probe's own timeout. Anything else is a bug,
 * and is not retried. */
function isNetworkFailure(err: unknown): err is Error {
  return err instanceof TypeError || (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError"));
}

/** The failure, with the cause fetch wraps it around (the socket error). */
function describe(err: Error): string {
  const cause = (err as { cause?: unknown }).cause;
  const detail = cause instanceof Error ? ` (${cause.message})` : "";
  return `${err.name}: ${err.message}${detail}`;
}

export interface WaitUntilReadyOptions {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  sleep?: (ms: number) => Promise<void>;
  /** Milliseconds from any fixed origin. */
  clock?: () => number;
  deadlineMs?: number;
}

/**
 * Wait until the API at `apiUrl` answers READY_PATH below 500; return the
 * attempts it took.
 *
 * A development API and its database sleep when idle, and the first requests
 * after a wake can fail while they boot: a 5xx (a 502 from the platform's
 * proxy among them) or a request that fails outright. Those are retried with
 * a doubling wait. Any other answer means the API is up, and the suite goes
 * on to judge it. Throws once `deadlineMs` pass without one, naming the host,
 * the attempts and the last failure.
 */
export async function waitUntilReady(apiUrl: string, options: WaitUntilReadyOptions = {}): Promise<number> {
  const doFetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const sleep = options.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const clock = options.clock ?? (() => performance.now());
  const deadlineMs = options.deadlineMs ?? READY_DEADLINE_MS;
  const base = apiUrl.replace(/\/$/, "");
  const host = new URL(base).host;

  const giveUpAt = clock() + deadlineMs;
  let delay = READY_FIRST_DELAY_MS;
  for (let attempt = 1; ; attempt++) {
    let last: string;
    try {
      const res = await doFetch(`${base}${READY_PATH}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(READY_PROBE_TIMEOUT_MS),
      });
      if (res.status < 500) return attempt;
      last = `HTTP ${res.status}`;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      last = describe(err);
    }
    const remaining = giveUpAt - clock();
    if (remaining <= 0) {
      throw new Error(
        `${host} was not ready after ${Math.round(deadlineMs / 1000)}s (${attempt} attempts; last: ${last}) at ${READY_PATH}.`
      );
    }
    await sleep(Math.min(delay, remaining));
    delay = Math.min(delay * 2, READY_MAX_DELAY_MS);
  }
}

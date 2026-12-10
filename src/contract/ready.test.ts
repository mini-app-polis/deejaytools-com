import { describe, expect, it } from "vitest";
import { READY_PATH, READY_PROBE_TIMEOUT_MS, waitUntilReady, type WaitUntilReadyOptions } from "./ready";

const DEV_URL = "https://api-dev.deejaytools.com";

/** A scripted API: each probe takes the next answer — a status, or an error
 * to throw. Sleeping moves the clock, so no test waits for real. */
class Probe {
  readonly urls: string[] = [];
  readonly signals: (AbortSignal | null | undefined)[] = [];
  readonly sleeps: number[] = [];
  private now = 0;

  constructor(private readonly answers: (number | Error)[]) {}

  options(extra: Partial<WaitUntilReadyOptions> = {}): WaitUntilReadyOptions {
    return {
      fetch: async (url, init) => {
        this.urls.push(url);
        this.signals.push(init?.signal);
        const next = this.answers.shift() ?? 200;
        if (next instanceof Error) throw next;
        return new Response(null, { status: next });
      },
      sleep: async (ms) => {
        this.sleeps.push(ms);
        this.now += ms;
      },
      clock: () => this.now,
      ...extra,
    };
  }
}

function connectError(): TypeError {
  return new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED") });
}

function timeoutError(): Error {
  const err = new Error("The operation was aborted due to timeout");
  err.name = "TimeoutError";
  return err;
}

describe("waitUntilReady", () => {
  it("finds an awake API ready on the first probe", async () => {
    const probe = new Probe([200]);
    expect(await waitUntilReady(`${DEV_URL}/`, probe.options())).toBe(1);
    expect(probe.sleeps).toEqual([]);
    // The probe reads from the database, so an answer means it is up too.
    expect(probe.urls).toEqual([`${DEV_URL}${READY_PATH}`]);
    expect(probe.signals[0]).toBeInstanceOf(AbortSignal);
  });

  it("polls the public events list, which reads the database", () => {
    expect(READY_PATH).toBe("/v1/events");
    expect(READY_PROBE_TIMEOUT_MS).toBe(30_000);
  });

  it("probes a waking API until it answers, doubling the wait up to 15s", async () => {
    const probe = new Probe([connectError(), 502, timeoutError(), 500, 503, 200]);
    expect(await waitUntilReady(DEV_URL, probe.options())).toBe(6);
    expect(probe.sleeps).toEqual([1_000, 2_000, 4_000, 8_000, 15_000]);
  });

  it.each([401, 404, 422])("takes an answer of %i as the API being up", async (status) => {
    // The suite, not the wait, judges an API that answers wrongly.
    const probe = new Probe([502, status]);
    expect(await waitUntilReady(DEV_URL, probe.options())).toBe(2);
  });

  it("gives up at the deadline with one line naming the host, the attempts and the last failure", async () => {
    const probe = new Probe(Array<number>(100).fill(502));
    const err = await waitUntilReady(DEV_URL, probe.options({ deadlineMs: 10_000 })).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    const message = (err as Error).message;
    expect(message).not.toContain("\n");
    expect(message).toContain("api-dev.deejaytools.com was not ready after 10s");
    expect(message).toContain("5 attempts; last: HTTP 502");
    // The last sleep is cut to what is left of the deadline.
    expect(probe.sleeps).toEqual([1_000, 2_000, 4_000, 3_000]);
  });

  it("waits up to 180s by default", async () => {
    const probe = new Probe(Array<number>(100).fill(503));
    const err = await waitUntilReady(DEV_URL, probe.options()).catch((e: Error) => e);
    expect((err as Error).message).toContain("not ready after 180s");
    expect(probe.sleeps.reduce((a, b) => a + b, 0)).toBe(180_000);
  });

  it("names the last failure when the connection never opens", async () => {
    const probe = new Probe(Array.from({ length: 100 }, connectError));
    await expect(waitUntilReady(DEV_URL, probe.options({ deadlineMs: 1_000 }))).rejects.toThrow(
      "last: TypeError: fetch failed (connect ECONNREFUSED)"
    );
  });

  it("does not swallow an error that is not the network", async () => {
    const probe = new Probe([new RangeError("a bug")]);
    await expect(waitUntilReady(DEV_URL, probe.options())).rejects.toThrow("a bug");
    expect(probe.urls).toHaveLength(1);
  });
});

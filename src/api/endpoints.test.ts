import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractViolation, setContractMode } from "./contract";
import { allEndpoints, call, checkEndpoint, endpoints, type Transport } from "./endpoints";

function fakeTransport(response: unknown): Transport & {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  patch: ReturnType<typeof vi.fn>;
  put: ReturnType<typeof vi.fn>;
  del: ReturnType<typeof vi.fn>;
} {
  return {
    get: vi.fn().mockResolvedValue(response),
    post: vi.fn().mockResolvedValue(response),
    patch: vi.fn().mockResolvedValue(response),
    put: vi.fn().mockResolvedValue(response),
    del: vi.fn().mockResolvedValue(response),
  };
}

const session = {
  id: "s1",
  event_id: "e1",
  name: "Saturday",
  date: "2026-05-23",
  checkin_opens_at: 1,
  floor_trial_starts_at: 2,
  floor_trial_ends_at: 3,
  active_priority_max: 6,
  active_non_priority_max: 4,
  status: "scheduled",
  created_by: "u1",
  created_at: 0,
  divisions: [],
  queue_depth: { priority: 0, non_priority: 0, active: 0 },
  // The list adds the timezone; the detail adds the name too.
  event_timezone: "UTC",
};

beforeEach(() => {
  setContractMode("strict");
});

afterEach(() => {
  setContractMode(null);
});

describe("endpoint paths", () => {
  it("percent-encodes ids so a slash or space cannot escape the path segment", () => {
    expect(endpoints.events.get.path({ id: "a/b c" })).toBe("/v1/events/a%2Fb%20c");
    expect(endpoints.queue.active.path({ sessionId: "s/1" })).toBe("/v1/queue/s%2F1/active");
    expect(endpoints.queue.activeStaff.path({ sessionId: "s/1" })).toBe("/v1/queue/s%2F1/active/staff");
    expect(endpoints.admin.setUserRole.path({ id: "u?1" })).toBe("/v1/admin/users/u%3F1/role");
  });

  it("adds the event filter to list paths only when one is given", () => {
    expect(endpoints.sessions.list.path()).toBe("/v1/sessions");
    expect(endpoints.sessions.list.path({})).toBe("/v1/sessions");
    expect(endpoints.sessions.list.path({ eventId: "e 1" })).toBe("/v1/sessions?event_id=e%201");
    expect(endpoints.eventSongSubmissions.list.path()).toBe("/v1/event-song-submissions");
    expect(endpoints.eventSongSubmissions.list.path({ eventId: "e1" })).toBe(
      "/v1/event-song-submissions?event_id=e1"
    );
  });

  it("reads one song by its id", () => {
    expect(endpoints.songs.get.path({ id: "song 1" })).toBe("/v1/songs/song%201");
  });

  it("appends a pre-built query string only when it is non-empty", () => {
    expect(endpoints.runs.list.path()).toBe("/v1/runs");
    expect(endpoints.runs.list.path({ query: "" })).toBe("/v1/runs");
    expect(endpoints.runs.list.path({ query: "limit=500" })).toBe("/v1/runs?limit=500");
    expect(endpoints.admin.songs.path({ query: "q=x&include_deleted=true" })).toBe(
      "/v1/admin/songs?q=x&include_deleted=true"
    );
  });

  it("builds the admin user search and per-user submission paths", () => {
    expect(endpoints.admin.users.path()).toBe("/v1/admin/users");
    expect(endpoints.admin.users.path({ q: "a&b" })).toBe("/v1/admin/users?q=a%26b");
    expect(endpoints.admin.userEventSongSubmissions.path({ id: "u1", eventId: "e 1" })).toBe(
      "/v1/admin/users/u1/event-song-submissions?event_id=e%201"
    );
    expect(endpoints.admin.eventSongSubmissions.path({ eventId: "e1" })).toBe(
      "/v1/admin/event-song-submissions?event_id=e1"
    );
    expect(endpoints.admin.moveEventSongSubmission.path({ id: "s/1" })).toBe(
      "/v1/admin/event-song-submissions/s%2F1"
    );
    expect(endpoints.admin.moveEventSongSubmission.method).toBe("PATCH");
    expect(endpoints.admin.moveEventSongSubmission.access).toBe("admin");
  });

  it("builds the event-scoped staff paths, encoding each segment", () => {
    expect(endpoints.events.songSubmissions.path({ id: "e 1" })).toBe("/v1/events/e%201/song-submissions");
    expect(endpoints.events.staff.path({ id: "e1" })).toBe("/v1/events/e1/staff");
    expect(endpoints.events.grantStaff.path({ id: "e1", userId: "user/1", role: "event-manager" })).toBe(
      "/v1/events/e1/staff/user%2F1/event-manager"
    );
    expect(endpoints.events.revokeStaff.path({ id: "e1", userId: "u1", role: "dj" })).toBe(
      "/v1/events/e1/staff/u1/dj"
    );
    expect(endpoints.events.people.path({ id: "e 1", q: "ada l&b" })).toBe("/v1/events/e%201/people?q=ada%20l%26b");
    expect(endpoints.events.driveFolder.path({ id: "e 1" })).toBe("/v1/events/e%201/drive-folder");
    expect(endpoints.events.personPartners.path({ id: "e 1", userId: "user/1" })).toBe(
      "/v1/events/e%201/people/user%2F1/partners"
    );
    expect(endpoints.sessions.setStatus.path({ id: "s1" })).toBe("/v1/sessions/s1/status");
  });

  it("keeps the staff portals' calls out of /v1/admin", () => {
    const staffCalls = allEndpoints().filter((e) => e.access === "event-staff");
    expect(staffCalls.length).toBeGreaterThan(0);
    for (const ep of staffCalls) {
      expect(ep.path({ id: "x", sessionId: "x", eventId: "x", userId: "x", role: "dj" }).startsWith("/v1/admin")).toBe(
        false
      );
    }
  });

  it("gives every endpoint a unique id, and every enveloped one a path under /v1/", () => {
    const all = allEndpoints();
    const ids = all.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const ep of all) {
      const sample = ep.path({ id: "x", sessionId: "x", eventId: "x" });
      expect(sample.startsWith("/v1/")).toBe(ep.envelope !== false);
    }
  });

  it("declares only the unversioned meta routes outside the envelope", () => {
    const bare = allEndpoints().filter((e) => e.envelope === false);
    expect(bare.map((e) => [e.id, e.method, e.access, e.path(undefined)])).toEqual([
      ["meta.version", "GET", "public", "/version"],
    ]);
  });

  it("declares only reads public among the calls that go through the client", () => {
    // The client drops the token only on GET; a public write would go out signed.
    const publicWrites = allEndpoints().filter(
      (e) => e.access === "public" && e.method !== "GET" && e.transport !== "fetch"
    );
    expect(publicWrites).toEqual([]);
  });

  it("marks only the deliberately out-of-client calls as fetch transport", () => {
    const fetchIds = allEndpoints()
      .filter((e) => e.transport === "fetch")
      .map((e) => e.id)
      .sort();
    expect(fetchIds).toEqual([
      "audioChecks.check",
      "auth.sync",
      "events.uploadFxChunk",
      "feedback.submit",
      "fx.uploadChunk",
      "songs.uploadChunk",
    ]);
  });
});

describe("call", () => {
  it("dispatches GET to the transport and returns the validated data", async () => {
    const api = fakeTransport([session]);
    const out = await call(api, endpoints.sessions.list, { params: { eventId: "e1" } });
    expect(api.get).toHaveBeenCalledWith("/v1/sessions?event_id=e1", { anonymous: true });
    expect(out).toEqual([session]);
  });

  it("sends a public read without the token, unless the caller asks for it", async () => {
    const api = fakeTransport([session]);
    await call(api, endpoints.sessions.list, { withToken: true });
    expect(api.get).toHaveBeenLastCalledWith("/v1/sessions");
    await call(api, endpoints.sessions.get, { params: { id: "s1" } }).catch(() => undefined);
    expect(api.get).toHaveBeenLastCalledWith("/v1/sessions/s1", { anonymous: true });
  });

  it("always sends the token on a non-public read", async () => {
    const api = fakeTransport([]);
    await call(api, endpoints.checkins.mine, { withToken: false });
    expect(api.get).toHaveBeenCalledWith("/v1/checkins/mine");
  });

  it("works without any options for a parameterless GET", async () => {
    const api = fakeTransport([]);
    await call(api, endpoints.events.list);
    expect(api.get).toHaveBeenCalledWith("/v1/events", { anonymous: true });
  });

  it("dispatches POST, PATCH and PUT with the body", async () => {
    const api = fakeTransport(session);
    await call(api, endpoints.sessions.create, { body: { name: "x" } });
    expect(api.post).toHaveBeenCalledWith("/v1/sessions", { name: "x" });

    await call(api, endpoints.sessions.update, { params: { id: "s1" }, body: { name: "y" } });
    expect(api.patch).toHaveBeenCalledWith("/v1/sessions/s1", { name: "y" });

    await call(api, endpoints.sessions.setDivisions, {
      params: { id: "s1" },
      body: { divisions: [] },
    });
    expect(api.put).toHaveBeenCalledWith("/v1/sessions/s1/divisions", { divisions: [] });
  });

  it("dispatches DELETE and returns undefined for a 204 endpoint", async () => {
    const api = fakeTransport(undefined);
    const out = await call(api, endpoints.songs.remove, { params: { id: "song1" } });
    expect(api.del).toHaveBeenCalledWith("/v1/songs/song1");
    expect(out).toBeUndefined();
  });

  it("validates acknowledgement bodies on DELETE", async () => {
    const api = fakeTransport({ deleted: true });
    await expect(call(api, endpoints.events.remove, { params: { id: "e1" } })).resolves.toEqual({
      deleted: true,
    });

    const bad = fakeTransport({ deleted: false });
    await expect(
      call(bad, endpoints.events.remove, { params: { id: "e1" } })
    ).rejects.toBeInstanceOf(ContractViolation);
  });

  it("throws a ContractViolation naming the endpoint when the response is the wrong shape", async () => {
    const api = fakeTransport([{ id: "s1" }]);
    await expect(call(api, endpoints.sessions.list)).rejects.toThrow(
      /API contract violation on sessions\.list/
    );
  });

  it("refuses an event status the API never sends, and accepts a null creator", async () => {
    const event = {
      id: "e1", name: "E", start_date: "2026-06-01", end_date: "2026-06-02",
      timezone: "America/Chicago", season_year: "2026", series: null, status: "active",
      created_by: null, created_at: 1, updated_at: 1,
    };
    await expect(call(fakeTransport(event), endpoints.events.get, { params: { id: "e1" } }))
      .resolves.toMatchObject({ status: "active", created_by: null });
    await expect(
      call(fakeTransport({ ...event, status: "cancelled" }), endpoints.events.get, { params: { id: "e1" } })
    ).rejects.toBeInstanceOf(ContractViolation);
  });

  it("refuses a response missing a field the API always sends", async () => {
    const checkin = {
      id: "c1",
      sessionId: "s1",
      eventName: null,
      sessionName: "S",
      sessionFloorTrialStartsAt: 1,
      sessionStatus: "scheduled",
      eventTimezone: null,
      divisionName: "Classic",
      entityLabel: "A & B",
      songDisplayName: null,
      songProcessedFilename: null,
      notes: null,
      checkedInAt: 1,
      queueEntryId: "q1",
      queueType: "priority",
      queuePosition: 1,
      overallPosition: 1,
    };
    // runCount and canWithdraw are missing: a renamed field must not pass.
    const api = fakeTransport([checkin]);
    await expect(call(api, endpoints.checkins.mine)).rejects.toThrow(/0\.runCount/);
    const complete = fakeTransport([{ ...checkin, runCount: 2, canWithdraw: true }]);
    const [out] = await call(complete, endpoints.checkins.mine);
    expect(out.runCount).toBe(2);
  });
});

describe("checkEndpoint", () => {
  it("returns undefined for endpoints with no response body", () => {
    expect(checkEndpoint(endpoints.partners.remove, { anything: true })).toBeUndefined();
  });

  it("validates fetch-transport responses against their schema", () => {
    expect(checkEndpoint(endpoints.feedback.submit, null)).toBeNull();
    expect(() => checkEndpoint(endpoints.feedback.submit, { ok: true })).toThrow(
      ContractViolation
    );
  });
});

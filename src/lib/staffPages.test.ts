import { describe, expect, it } from "vitest";
import { eventsForStaffPage, rolesHeld, staffBarRole, staffPagePath, staffPagesFor, staffPagesForRole } from "./staffPages";

describe("staffPages", () => {
  const roles = [
    { event_id: "open", role: "coordinator" as const },
    { event_id: "dcsx", role: "dj" as const },
    { event_id: "open", role: "dj" as const },
    { event_id: "fling", role: "coordinator" as const },
  ];

  it("names the roles held, in the site's order", () => {
    expect(rolesHeld(roles)).toEqual(["coordinator", "dj"]);
    expect(rolesHeld([...roles, { event_id: "open", role: "routines" }])).toEqual(["coordinator", "dj", "routines"]);
  });

  it("lists the pages any held role opens, in the event manager portal's order", () => {
    expect(staffPagesFor(roles).map((p) => p.slug)).toEqual(["registrations", "submissions", "music", "dj-songs"]);
    expect(staffPagesFor([{ event_id: "open", role: "routines" }]).map((p) => p.slug)).toEqual([
      "queue",
      "sessions",
      "runs",
      "checkin-for",
      "upload-for",
      "registrations",
      "submissions",
      "music",
    ]);
    expect(staffPagesFor([])).toEqual([]);
  });

  it("lists one role's pages in its portal's order", () => {
    expect(staffPagesForRole("coordinator").map((p) => p.slug)).toEqual(["registrations", "submissions"]);
    // The DJ plays the music: no floor-trial pages.
    expect(staffPagesForRole("dj").map((p) => p.slug)).toEqual(["music", "dj-songs", "registrations", "submissions"]);
    // Routines runs the floor trials: no Music Reporting.
    expect(staffPagesForRole("routines").map((p) => p.slug)).toEqual([
      "queue",
      "sessions",
      "runs",
      "checkin-for",
      "upload-for",
      "registrations",
      "submissions",
      "music",
    ]);
    // The event manager keeps every page.
    expect(staffPagesForRole("event-manager").map((p) => p.slug)).toEqual([
      "queue",
      "sessions",
      "runs",
      "checkin-for",
      "upload-for",
      "registrations",
      "submissions",
      "music",
      "dj-songs",
      "all-dj-songs",
      "event",
      "staff",
    ]);
  });

  it("picks the bar's role: the chosen one when held, else the fallback when held, else the User view", () => {
    expect(staffBarRole(roles, "coordinator")).toBe("coordinator");
    expect(staffBarRole(roles, null)).toBeNull();
    expect(staffBarRole(roles, "event-manager")).toBeNull();
    expect(staffBarRole(roles, "user", "dj")).toBeNull();
    expect(staffBarRole(roles, null, "dj")).toBe("dj");
    expect(staffBarRole(roles, "event-manager", "dj")).toBe("dj");
    expect(staffBarRole(roles, null, "event-manager")).toBeNull();
    expect(staffBarRole([], "dj")).toBeNull();
  });

  it("offers a page on each event where a role held has it", () => {
    expect(eventsForStaffPage(roles, "registrations")).toEqual(["open", "dcsx", "fling"]);
    expect(eventsForStaffPage(roles, "dj-songs")).toEqual(["open", "dcsx"]);
    // The queue is Routines': a DJ does not get it.
    expect(eventsForStaffPage(roles, "queue")).toEqual([]);
    const both = [...roles, { event_id: "dcsx", role: "routines" as const }];
    expect(eventsForStaffPage(both, "queue")).toEqual(["dcsx"]);
    expect(eventsForStaffPage(both, "dj-songs")).toEqual(["open", "dcsx"]);
    expect(eventsForStaffPage(roles, "staff")).toEqual([]);
  });

  it("builds a page's path, with or without an event", () => {
    expect(staffPagePath("queue")).toBe("/staff/queue");
    expect(staffPagePath("queue", "the open")).toBe("/staff/queue?event=the%20open");
  });
});

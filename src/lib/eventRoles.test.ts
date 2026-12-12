import { describe, expect, it } from "vitest";
import { eventPortalPath, holdsEventRole, isStaffOn, portalRolesOn, staffEventsOf } from "./eventRoles";

describe("event roles", () => {
  const roles = [
    { event_id: "ev-1", role: "coordinator" as const },
    { event_id: "ev-1", role: "dj" as const },
    { event_id: "ev-2", role: "coordinator" as const },
    { event_id: "ev-3", role: "event-manager" as const },
    { event_id: "ev-3", role: "dj" as const },
    { event_id: "ev-4", role: "dj" as const },
    { event_id: "ev-4", role: "routines" as const },
    { event_id: "ev-5", role: "routines" as const },
  ];

  it("opens the portals no other role held there covers: DJ and Routines side by side, the event manager alone", () => {
    expect(portalRolesOn(roles, "ev-1")).toEqual(["dj"]);
    expect(portalRolesOn(roles, "ev-2")).toEqual(["coordinator"]);
    expect(portalRolesOn(roles, "ev-3")).toEqual(["event-manager"]);
    expect(portalRolesOn(roles, "ev-4")).toEqual(["dj", "routines"]);
    expect(portalRolesOn(roles, "ev-5")).toEqual(["routines"]);
    expect(portalRolesOn(roles, "ev-9")).toEqual([]);
  });

  it("admits the needed role or one that covers it, on that event only", () => {
    expect(holdsEventRole(roles, "ev-1", "coordinator")).toBe(true);
    expect(holdsEventRole(roles, "ev-1", "dj")).toBe(true);
    expect(holdsEventRole(roles, "ev-1", "event-manager")).toBe(false);
    expect(holdsEventRole(roles, "ev-2", "dj")).toBe(false);
    expect(holdsEventRole(roles, "ev-3", "coordinator")).toBe(true);
    expect(holdsEventRole(roles, "ev-3", "routines")).toBe(true);
    expect(holdsEventRole(roles, "ev-9", "coordinator")).toBe(false);
    expect(holdsEventRole([], "ev-1", "coordinator")).toBe(false);
  });

  it("keeps the DJ and Routines apart: neither stands in for the other", () => {
    expect(holdsEventRole(roles, "ev-1", "routines")).toBe(false);
    expect(holdsEventRole(roles, "ev-5", "dj")).toBe(false);
    expect(holdsEventRole(roles, "ev-5", "coordinator")).toBe(true);
    expect(holdsEventRole(roles, "ev-4", "dj")).toBe(true);
    expect(holdsEventRole(roles, "ev-4", "routines")).toBe(true);
  });

  it("lists each event with each portal it opens", () => {
    expect(staffEventsOf(roles)).toEqual([
      { event_id: "ev-1", role: "dj" },
      { event_id: "ev-2", role: "coordinator" },
      { event_id: "ev-3", role: "event-manager" },
      { event_id: "ev-4", role: "dj" },
      { event_id: "ev-4", role: "routines" },
      { event_id: "ev-5", role: "routines" },
    ]);
  });

  it("says whether any role is held on an event", () => {
    expect(isStaffOn(roles, "ev-5")).toBe(true);
    expect(isStaffOn(roles, "ev-9")).toBe(false);
  });

  it("maps each role to its portal", () => {
    expect(eventPortalPath("ev 1", "coordinator")).toBe("/events/ev%201/coordinator");
    expect(eventPortalPath("ev-1", "dj")).toBe("/events/ev-1/dj");
    expect(eventPortalPath("ev-1", "routines")).toBe("/events/ev-1/routines");
    expect(eventPortalPath("ev-1", "event-manager")).toBe("/events/ev-1/manage");
  });
});

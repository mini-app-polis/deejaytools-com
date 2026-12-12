import type { ApiEventRole, EventStaffRole } from "@/schemas";

/**
 * Per-event staff roles. They are not a ladder: the DJ plays the music and
 * Routines runs the floor trials, and neither can do the other's job. A role
 * covers another when its portal has everything the other's has: every role
 * covers the coordinator (whose sections the DJ and Routines both have), the
 * event manager covers every role, and each role covers itself. One person
 * may hold several roles on one event, the DJ and Routines among them.
 */
function covers(held: EventStaffRole, needed: EventStaffRole): boolean {
  return held === needed || held === "event-manager" || needed === "coordinator";
}

/** Every staff role, in the order the site lists them. */
export const EVENT_STAFF_ROLES: readonly EventStaffRole[] = ["coordinator", "dj", "routines", "event-manager"];

export const EVENT_ROLE_LABELS: Record<EventStaffRole, string> = {
  coordinator: "Coordinator",
  dj: "DJ",
  routines: "Routines",
  "event-manager": "Event manager",
};

/** True when `roles` holds anything at all on `eventId`. */
export function isStaffOn(roles: readonly ApiEventRole[], eventId: string): boolean {
  return roles.some((r) => r.event_id === eventId);
}

/**
 * The roles held on `eventId` whose portals the person opens there, in the
 * site's order: each one held that no other role held there covers. A DJ who
 * also works the floor trials opens both the DJ and the Routines portal; an
 * event manager opens only theirs, which has everything.
 */
export function portalRolesOn(roles: readonly ApiEventRole[], eventId: string): EventStaffRole[] {
  const held = new Set(roles.filter((r) => r.event_id === eventId).map((r) => r.role));
  return EVENT_STAFF_ROLES.filter(
    (role) => held.has(role) && ![...held].some((other) => other !== role && covers(other, role))
  );
}

/** True when `roles` holds `needed`, or a role that covers it, on `eventId`. */
export function holdsEventRole(
  roles: readonly ApiEventRole[],
  eventId: string,
  needed: EventStaffRole
): boolean {
  return roles.some((r) => r.event_id === eventId && covers(r.role, needed));
}

/** Each event `roles` covers, with each portal role on it (portalRolesOn), events in first-seen order. */
export function staffEventsOf(roles: readonly ApiEventRole[]): ApiEventRole[] {
  const ids = [...new Set(roles.map((r) => r.event_id))];
  return ids.flatMap((id) => portalRolesOn(roles, id).map((role) => ({ event_id: id, role })));
}

/** The portal a role opens on an event. */
export function eventPortalPath(eventId: string, role: EventStaffRole): string {
  const base = `/events/${encodeURIComponent(eventId)}`;
  switch (role) {
    case "coordinator":
      return `${base}/coordinator`;
    case "dj":
      return `${base}/dj`;
    case "routines":
      return `${base}/routines`;
    case "event-manager":
      return `${base}/manage`;
  }
}

/**
 * The staff roles that change an event's sessions (create, edit, status,
 * divisions, delete) on it. Not Routines, who runs the floor trials but
 * reads the sessions, nor the DJ. An admin changes them on every event.
 */
export const SESSION_EDITOR_ROLES: readonly EventStaffRole[] = ["event-manager"];

/** The staff roles that change an event's registration list on it. Not the DJ or Routines, who read it. */
export const REGISTRATION_EDITOR_ROLES: readonly EventStaffRole[] = ["coordinator", "event-manager"];

/**
 * The staff roles that add FX songs to an event, and add to the shared FX
 * pool (an event manager of any event). An admin does both everywhere.
 */
export const FX_EDITOR_ROLES: readonly EventStaffRole[] = ["event-manager"];

/**
 * The staff roles the event's Drive folder is shared with, who open its
 * links (deejaytools.drive-folder.read): not the coordinator. An admin
 * opens them on every event.
 */
export const DRIVE_FOLDER_ROLES: readonly EventStaffRole[] = ["dj", "routines", "event-manager"];

/**
 * True when `roles` holds one of `wanted` on `eventId`. Unlike
 * holdsEventRole, a covering role does not stand in for another: a DJ
 * covers a coordinator but does not change the registration list.
 */
export function holdsAnyRoleOn(
  roles: readonly ApiEventRole[],
  eventId: string,
  wanted: readonly EventStaffRole[]
): boolean {
  return roles.some((r) => r.event_id === eventId && wanted.includes(r.role));
}

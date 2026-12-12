import type { EventStaffRole } from "@/schemas";

/**
 * Each staff portal's sections, in tab order: the URL slug
 * (`/events/:eventId/<portal>/<slug>`) and the tab's name.
 *
 * Kept apart from the portals, which load lazily, so the navbar can link to
 * every section without loading them. It imports only types, for the same
 * reason. The portals render these lists (components/staff/portalSections).
 */
export type PortalSectionLink = { slug: string; label: string };

const COORDINATOR: PortalSectionLink[] = [
  { slug: "registrations", label: "Registrations" },
  { slug: "submissions", label: "Submissions" },
];

// Running the floor trials: the queue, the sessions to read, run history,
// and checking in and uploading for a dancer.
const ROUTINES: PortalSectionLink[] = [
  { slug: "queue", label: "Live queue" },
  { slug: "sessions", label: "Sessions" },
  { slug: "runs", label: "Run history" },
  { slug: "checkin-for", label: "Check in for" },
  { slug: "upload-for", label: "Upload for" },
  ...COORDINATOR,
  // The event's Drive folder and its FX music, in one section.
  { slug: "music", label: "Music" },
];

// Playing the music: the event's music first, no floor-trial sections, and
// the coordinator's lists to read.
const DJ: PortalSectionLink[] = [
  { slug: "music", label: "Music" },
  // Music Reporting: the songs this person plans to play (api ADR-0016).
  { slug: "dj-songs", label: "My DJ songs" },
  ...COORDINATOR,
];

const EVENT_MANAGER: PortalSectionLink[] = [
  ...ROUTINES,
  { slug: "dj-songs", label: "My DJ songs" },
  // Music Reporting: every DJ's planned songs and the matches across them.
  { slug: "all-dj-songs", label: "All DJ songs" },
  { slug: "event", label: "Event" },
  { slug: "staff", label: "Staff" },
];

/**
 * Sections since folded into another, by their old slug: a link or bookmark
 * to one lands on the section it is part of now.
 */
export const MOVED_SECTIONS: Readonly<Record<string, string>> = {
  drive: "music",
  fx: "music",
};

/**
 * The roles whose Event staff bar has the Floor Trials topic. Not the DJ,
 * who plays the music: the lists a DJ reads (registrations, submissions)
 * stay in the DJ portal.
 */
export const FLOOR_TRIALS_TOPIC_ROLES: readonly EventStaffRole[] = ["coordinator", "routines", "event-manager"];

/** The Music Reporting sections: under their own topic in the navbar, not Floor Trials. */
export const MUSIC_REPORTING_SLUGS: readonly string[] = ["dj-songs", "all-dj-songs"];

export const PORTAL_SECTION_LINKS: Record<EventStaffRole, readonly PortalSectionLink[]> = {
  coordinator: COORDINATOR,
  dj: DJ,
  routines: ROUTINES,
  "event-manager": EVENT_MANAGER,
};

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

const DJ: PortalSectionLink[] = [
  { slug: "queue", label: "Live queue" },
  { slug: "sessions", label: "Sessions" },
  { slug: "runs", label: "Run history" },
  { slug: "checkin-for", label: "Check in for" },
  { slug: "upload-for", label: "Upload for" },
  ...COORDINATOR,
  // The event's Drive folder and its FX music, in one section.
  { slug: "music", label: "Music" },
  // Music Reporting: the songs this person plans to play (api ADR-0016).
  { slug: "dj-songs", label: "My DJ songs" },
];

const EVENT_MANAGER: PortalSectionLink[] = [
  ...DJ,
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

/** The Music Reporting sections: under their own topic in the navbar, not Floor Trials. */
export const MUSIC_REPORTING_SLUGS: readonly string[] = ["dj-songs", "all-dj-songs"];

export const PORTAL_SECTION_LINKS: Record<EventStaffRole, readonly PortalSectionLink[]> = {
  coordinator: COORDINATOR,
  dj: DJ,
  "event-manager": EVENT_MANAGER,
};

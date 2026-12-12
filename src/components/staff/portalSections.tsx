import AllDjSongsSection from "@/components/djSongs/AllDjSongsSection";
import DjSongsSection from "@/components/djSongs/DjSongsSection";
import CheckinForSection from "@/components/staff/CheckinForSection";
import DriveFolderSection from "@/components/staff/DriveFolderSection";
import EventDetailsSection from "@/components/staff/EventDetailsSection";
import EventDivisionsSection from "@/components/staff/EventDivisionsSection";
import EventFxSection from "@/components/staff/EventFxSection";
import EventSessionsSection from "@/components/staff/EventSessionsSection";
import EventStaffSection from "@/components/staff/EventStaffSection";
import EventSubmissionsSection from "@/components/staff/EventSubmissionsSection";
import RegistrationsPanel from "@/components/registrations/RegistrationsPanel";
import LiveQueueSection from "@/components/staff/LiveQueueSection";
import RunHistorySection from "@/components/staff/RunHistorySection";
import UploadForSection from "@/components/staff/UploadForSection";
import type { PortalSection } from "@/components/staff/StaffPortal";

import { PORTAL_SECTION_LINKS } from "@/lib/portalSectionLinks";
import type { ApiEvent } from "@/schemas";

/** What each portal section renders, by slug. */
const RENDER: Record<string, PortalSection["render"]> = {
  // The registration list: its coordinator and event manager keep it, its
  // DJ and Routines read it; the admin's notes on it stay with the admin.
  registrations: (event) => <RegistrationsPanel event={event} showNotes={false} />,
  submissions: (event) => <EventSubmissionsSection event={event} />,
  queue: (event) => <LiveQueueSection event={event} />,
  sessions: (event) => <EventSessionsSection event={event} />,
  runs: (event) => <RunHistorySection event={event} />,
  "checkin-for": (event) => <CheckinForSection event={event} />,
  "upload-for": (event) => <UploadForSection event={event} />,
  // Where the event's music is in Drive, then its FX from the shared pool:
  // its DJs and Routines read the FX, its event managers change them.
  music: (event) => (
    <div className="space-y-4">
      <DriveFolderSection event={event} />
      <EventFxSection event={event} />
    </div>
  ),
  // The event itself and the divisions it runs (ADR-0018 in api-deejaytools).
  event: (event: ApiEvent, setEvent) => (
    <div className="space-y-4">
      <EventDetailsSection event={event} onUpdated={setEvent} />
      <EventDivisionsSection event={event} />
    </div>
  ),
  staff: (event) => <EventStaffSection event={event} />,
  // Music Reporting: each person's own planned songs, and every DJ's for the
  // event's managers.
  "dj-songs": (event) => <DjSongsSection event={event} />,
  "all-dj-songs": (event) => <AllDjSongsSection event={event} />,
};

function sections(role: keyof typeof PORTAL_SECTION_LINKS): PortalSection[] {
  return PORTAL_SECTION_LINKS[role].map(({ slug, label }) => ({ slug, label, render: RENDER[slug] }));
}

/** The coordinator portal: the event's registration list, and its entries, read-only. */
export const COORDINATOR_SECTIONS: PortalSection[] = sections("coordinator");

/** The DJ portal: the event's music and the DJ's own planned songs, plus the coordinator's sections. */
export const DJ_SECTIONS: PortalSection[] = sections("dj");

/** The Routines portal: running the event's floor trials, its music to read, plus the coordinator's sections. */
export const ROUTINES_SECTIONS: PortalSection[] = sections("routines");

/**
 * The event-manager portal: everything the DJ and Routines have, plus every
 * DJ's songs, the event itself and its staff. Every section there is, so the
 * staff pages render from it too.
 */
export const EVENT_MANAGER_SECTIONS: PortalSection[] = sections("event-manager");

import StaffPortal from "@/components/staff/StaffPortal";
import { ROUTINES_SECTIONS } from "@/components/staff/portalSections";

/** An event's Routines portal, at /events/:eventId/routines/:section: running its floor trials. */
export default function RoutinesPortalPage() {
  return <StaffPortal roleLabel="Routines" portalSegment="routines" sections={ROUTINES_SECTIONS} />;
}

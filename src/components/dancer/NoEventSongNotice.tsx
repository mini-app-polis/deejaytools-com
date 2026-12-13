import { Link } from "react-router-dom";
import type { ApiListedEventSongSubmission } from "@/schemas";
import { Button } from "@/components/ui/button";

/**
 * Tells a signed-in dancer they have nothing submitted to an event (theirs
 * or a linked partner's shared song), so they could not check in at its
 * sessions, with a link to submit one. The event page shows it while the
 * event takes submissions; its session pages show it always.
 *
 * `submissions` is the caller's list for the event
 * (`eventSongSubmissions.list` with its id), or null when it is not known:
 * signed out, loading or failed. Unknown shows nothing.
 */
export default function NoEventSongNotice({
  eventId,
  submissions,
}: {
  eventId: string;
  submissions: readonly ApiListedEventSongSubmission[] | null;
}) {
  if (submissions === null || submissions.length > 0) return null;
  return (
    <div
      data-testid="no-event-submission"
      className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-red-600 px-3 py-2 text-sm font-medium text-white"
    >
      <p>You haven&apos;t submitted a song to this event yet — you&apos;ll need one to check in.</p>
      <Button asChild variant="secondary" size="sm">
        <Link to={`/event-submissions/${eventId}`}>Submit a song</Link>
      </Button>
    </div>
  );
}

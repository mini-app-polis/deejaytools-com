import { Link } from "react-router-dom";
import { useEventDivisions } from "@/hooks/useEventDivisions";
import { submissionsByDivision } from "@/lib/eventSubmission";
import { roundDisplayLabel } from "@/lib/submissionRounds";
import { OTHER_DIVISION, type ApiListedEventSongSubmission } from "@/schemas";

/** The line under a submission's label: its typed division, its round, who submitted it. */
function submissionDetails(s: ApiListedEventSongSubmission): string[] {
  const details: string[] = [];
  const typed = s.other_division?.trim();
  if (s.division?.trim() === OTHER_DIVISION && typed) details.push(typed);
  if (s.round !== "prelims_and_finals") details.push(roundDisplayLabel(s.round));
  // A linked partner's submission of a shared song: listed, not theirs to withdraw.
  if (!s.can_withdraw) details.push("Submitted by your partner");
  return details;
}

/**
 * A signed-in dancer's songs submitted to an event (theirs, and a linked
 * partner's shared songs), under each division in the event's order, with a
 * link to add another. Read only: withdrawing is on the submission page.
 *
 * `submissions` is the caller's list for the event
 * (`eventSongSubmissions.list` with its id), or null when it is not known.
 * Nothing shows without at least one submission: the no-song notice covers
 * that.
 */
export default function YourEventSongs({
  eventId,
  submissions,
}: {
  eventId: string;
  submissions: readonly ApiListedEventSongSubmission[] | null;
}) {
  const { divisions } = useEventDivisions(eventId);
  if (submissions === null || submissions.length === 0) return null;
  const groups = submissionsByDivision(submissions, divisions);
  return (
    <section aria-labelledby="your-songs-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="your-songs-heading" className="text-base font-semibold">
          Your songs
        </h2>
        <Link to={`/event-submissions/${eventId}`} className="text-sm text-primary hover:underline">
          Add another song →
        </Link>
      </div>
      <div className="space-y-4">
        {groups.map(({ division, submissions: rows }) => {
          const name = division ?? "No division";
          return (
            <div key={division ?? ""} className="space-y-2">
              <h3 className="text-sm font-semibold tracking-wide uppercase text-muted-foreground" translate="no">
                {name}
              </h3>
              <ul aria-label={name} className="space-y-2">
                {rows.map((s) => {
                  const details = submissionDetails(s);
                  return (
                    <li key={s.id} className="rounded-lg bg-white/[0.06] px-4 py-3 text-sm">
                      <p className="font-medium break-all" translate="no">
                        {s.song_label}
                      </p>
                      {details.length > 0 && (
                        <p className="text-xs text-muted-foreground">{details.join(" · ")}</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

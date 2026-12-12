import { Link } from "react-router-dom";
import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import { useEventDivisions } from "@/hooks/useEventDivisions";
import { FIRST_STEPS_PATH } from "@/lib/guideLinks";
import { cn } from "@/lib/utils";
import type { ApiEvent } from "@/schemas";

/**
 * What a new event still needs, for its manager: the divisions it runs, its
 * sessions, the people who help run it, and, if it has one, its registration
 * list. Shown on every tab of the manage portal until it has chosen its
 * divisions, has a session and someone besides its managers, and not once the
 * event is over. The registration list never keeps it there: an event can do
 * without one.
 */
export default function EventNextSteps({ event }: { event: ApiEvent }) {
  const params = { id: event.id };
  const over = event.status === "completed";
  const enabled = !over;
  // As the Sessions section asks, so the two share one answer.
  const sessions = useEndpointQuery(endpoints.sessions.list, {
    params: { eventId: event.id },
    withToken: true,
    enabled,
  }).data;
  const staff = useEndpointQuery(endpoints.events.staff, { params, enabled }).data;
  const registrations = useEndpointQuery(endpoints.events.registrations, { params, enabled }).data;
  // Until the event chooses, it runs every division (ADR-0018 in api-deejaytools).
  const divisions = useEventDivisions(over ? null : event.id);
  const divisionsKnown = !divisions.loading && !divisions.error;
  // Until all four are known, nothing is said to be missing.
  if (over || !sessions || !staff || !registrations || !divisionsKnown) return null;

  const base = `/events/${encodeURIComponent(event.id)}/manage`;
  const steps = [
    {
      done: divisions.chosen,
      to: `${base}/event`,
      label: "Choose the divisions your event runs",
    },
    { done: sessions.length > 0, to: `${base}/sessions`, label: "Add your floor trial sessions" },
    {
      done: staff.some((s) => s.role !== "event-manager"),
      to: `${base}/staff`,
      label: "Add your DJs and coordinators",
    },
    {
      done: registrations.length > 0,
      to: `${base}/registrations`,
      label: "Import your registration list, if you have one",
    },
  ];
  if (steps.slice(0, 3).every((s) => s.done)) return null;

  return (
    <section aria-labelledby="next-steps" className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
      <h2 id="next-steps" className="font-medium">
        Set up your event
      </h2>
      <ol className="mt-2 space-y-1">
        {steps.map((s) => (
          <li key={s.to} className="flex gap-2">
            <span aria-hidden className={cn("w-4 shrink-0", s.done ? "text-primary" : "text-muted-foreground")}>
              {s.done ? "✓" : "○"}
            </span>
            {s.done ? (
              <span className="text-muted-foreground">
                {s.label}
                <span className="sr-only"> (done)</span>
              </span>
            ) : (
              <Link to={s.to} className="text-primary underline underline-offset-2">
                {s.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-muted-foreground">
        <Link to={FIRST_STEPS_PATH} className="underline underline-offset-2 hover:text-foreground">
          How to set up an event, step by step
        </Link>
      </p>
    </section>
  );
}

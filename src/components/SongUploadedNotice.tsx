import { useMemo } from "react";
import { Link } from "react-router-dom";
import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import { Button } from "@/components/ui/button";
import type { ApiRegistrationReminder } from "@/schemas";

const NO_REMINDERS: readonly ApiRegistrationReminder[] = [];

/**
 * After a dancer uploads a song: it is in My Content, not in any event yet,
 * with the way to submit it. Upcoming events whose registration list names
 * them (exact matches only) with no music in yet are named, each with its own
 * submit link; a possible match is left to My Content to confirm.
 */
export default function SongUploadedNotice() {
  const query = useEndpointQuery(endpoints.registrationReminders.list);
  const reminders = query.data ?? NO_REMINDERS;
  const events = useMemo(() => {
    const byId = new Map<string, ApiRegistrationReminder>();
    for (const r of reminders) {
      if (r.match === "exact" && r.event_status === "upcoming" && !byId.has(r.event_id)) byId.set(r.event_id, r);
    }
    return [...byId.values()].sort((a, b) => a.event_start_date.localeCompare(b.event_start_date));
  }, [reminders]);

  return (
    <section role="status" aria-label="Song uploaded" className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm">
      <p>Song uploaded. It isn&apos;t submitted to any event yet.</p>
      {events.length > 0 && (
        <>
          <p>You&apos;re registered at {events.length === 1 ? "this event" : "these events"} with no song in yet:</p>
          <ul className="flex flex-wrap gap-2">
            {events.map((r) => (
              <li key={r.event_id}>
                <Button asChild size="sm">
                  <Link to={`/event-submissions/${r.event_id}`}>Submit to {r.event_name}</Link>
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      <Button asChild size="sm" variant={events.length > 0 ? "outline" : "default"}>
        <Link to="/event-submissions">Submit to an event</Link>
      </Button>
    </section>
  );
}

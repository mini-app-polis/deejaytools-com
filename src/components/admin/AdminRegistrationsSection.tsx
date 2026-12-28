import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import QueryError from "@/components/QueryError";
import RegistrationsPanel from "@/components/registrations/RegistrationsPanel";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { useUrlSelections } from "@/hooks/useUrlSelections";
import { defaultEventId, formatEventDateRange } from "@/lib/eventDates";
import { eventNamed, eventSlugs } from "@/lib/eventSlug";
import type { ApiEvent } from "@/schemas";

const NO_EVENTS: readonly ApiEvent[] = [];
const CHOICES = ["event"] as const;

/**
 * The admin Registrations section: pick an event, then its registration list
 * against the songs submitted to it (RegistrationsPanel, which the event's
 * staff portals show too), with the admin's notes and the songs on file of
 * entries with no music in. Optional per event. The event is in the URL. It
 * renders its own TabsContent so it stays mounted while another admin
 * section is shown; `open` holds its queries back until it is.
 */
export default function AdminRegistrationsSection({ open }: { open: boolean }) {
  const eventsQuery = useEndpointQuery(endpoints.events.list, { enabled: open });
  const events = eventsQuery.data ?? NO_EVENTS;
  const [, setSearch] = useSearchParams();
  const [{ event: asked }, setChoice] = useUrlSelections(CHOICES, { active: open });
  useEffect(() => {
    if (asked || events.length === 0) return;
    const id = defaultEventId(events);
    setChoice({ event: eventSlugs(events).get(id) ?? id });
  }, [asked, events, setChoice]);
  const event = eventNamed(events, asked) ?? null;
  // On its own: the panel's filter does not carry over to another event.
  const pick = (id: string) => setSearch({ event: eventSlugs(events).get(id) ?? id }, { replace: true });

  return (
    <TabsContent value="registrations" className="mt-4 space-y-4">
      <div className="w-full sm:w-80 space-y-1">
        <Label htmlFor="admin-registrations-event">Event</Label>
        <Select value={event?.id ?? ""} onValueChange={pick}>
          <SelectTrigger id="admin-registrations-event">
            <SelectValue placeholder={eventsQuery.isLoading ? "Loading events…" : "Select an event"} />
          </SelectTrigger>
          <SelectContent>
            {[...events]
              .sort((a, b) => b.start_date.localeCompare(a.start_date))
              .map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.name} · {formatEventDateRange(e.start_date, e.end_date)}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>

      {eventsQuery.error && events.length === 0 ? (
        <QueryError what="the events" error={eventsQuery.error} onRetry={() => void eventsQuery.refetch()} />
      ) : !event ? (
        eventsQuery.isLoading ? <Skeleton className="h-32 w-full" /> : (
          <p className="text-sm text-muted-foreground">
            {events.length > 0 ? "The event in this link was not found. Pick one above." : "No events yet."}
          </p>
        )
      ) : open ? (
        // Keyed by event, so a filter or open dialog never carries over to another event.
        <RegistrationsPanel key={event.id} event={event} showNotes showSongsOnFile />
      ) : null}
    </TabsContent>
  );
}

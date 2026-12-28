import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Navigate, useParams, useSearchParams } from "react-router-dom";
import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import { queryKey } from "@/api/queryKeys";
import AuthMeError from "@/components/AuthMeError";
import QueryError from "@/components/QueryError";
import { EVENT_MANAGER_SECTIONS } from "@/components/staff/portalSections";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthMe } from "@/hooks/useAuthMe";
import { defaultEventId, formatEventDateRange } from "@/lib/eventDates";
import { EVENT_ROLE_LABELS, portalRolesOn } from "@/lib/eventRoles";
import { eventNamed, eventSlugs } from "@/lib/eventSlug";
import { MUSIC_REPORTING_SLUGS } from "@/lib/portalSectionLinks";
import { eventsForStaffPage, roleHasSection } from "@/lib/staffPages";
import type { ApiEvent } from "@/schemas";

const NO_EVENTS: readonly ApiEvent[] = [];

/**
 * A staff page, at /staff/:section?event=<slug or id>: pick one of the events the
 * caller may open this page for, then the page on that event, as an admin
 * picks an event on an admin page. The events are those where the caller's
 * role has this page (an admin: every event). The event shown is always in
 * the URL, by its readable slug, the one it opens on included, so the page
 * can be linked and reloaded. A link to an event the caller may not open here
 * says so, over the event it opens on instead.
 *
 * This only decides what the app shows. The API authorizes every call the
 * page makes on its own, against the picked event.
 */
export default function StaffSectionPage() {
  const { section = "" } = useParams<{ section: string }>();
  const [search, setSearch] = useSearchParams();
  const queryClient = useQueryClient();
  const { me, loading, isAdmin, eventRoles, error, reload } = useAuthMe();
  const eventsQuery = useEndpointQuery(endpoints.events.list);
  const allEvents = eventsQuery.data ?? NO_EVENTS;

  // Found by slug among the known sections, never looked up by a name from the URL.
  const page = EVENT_MANAGER_SECTIONS.find((p) => p.slug === section);
  const allowed = isAdmin ? allEvents.map((e) => e.id) : eventsForStaffPage(eventRoles, section);
  const asked = search.get("event") ?? "";
  // Renaming the event changes its slug: the URL's old one still means the
  // event it opened, until the effect below writes the new one.
  const [opened, setOpened] = useState({ asked: "", id: "" });
  const named =
    eventNamed(allEvents, asked) ?? (opened.asked === asked ? allEvents.find((e) => e.id === opened.id) : undefined);
  if (named && (opened.asked !== asked || opened.id !== named.id)) setOpened({ asked, id: named.id });
  const linked = named && allowed.includes(named.id) ? named : null;
  // Music Reporting is for planning: past events are left out unless asked for,
  // here or by a link to one.
  const [pastTicked, setPastTicked] = useState(false);
  const showPast = pastTicked || linked?.status === "completed";
  const currentOnly = MUSIC_REPORTING_SLUGS.includes(section) && !showPast;
  const events = allEvents.filter((e) => allowed.includes(e.id) && !(currentOnly && e.status === "completed"));
  const eventId = linked?.id ?? defaultEventId(events);
  const event = events.find((e) => e.id === eventId) ?? null;
  const unavailable = asked !== "" && allEvents.length > 0 && !linked;

  // The event shown, in the URL by its slug, beside any filter already there.
  // A link that could not be followed stays as it is, with the notice.
  const slug = event && !unavailable ? (eventSlugs(allEvents).get(event.id) ?? event.id) : asked;
  useEffect(() => {
    if (slug === asked) return;
    setSearch(
      (current) => {
        const next = new URLSearchParams(current);
        next.set("event", slug);
        return next;
      },
      { replace: true }
    );
  }, [slug, asked, setSearch]);

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }
  if (!me && error) return <AuthMeError message={error} onRetry={() => void reload()} />;
  // An unknown page, or one none of the caller's roles has: nothing to show.
  if (!me || !page || (!isAdmin && eventsForStaffPage(eventRoles, section).length === 0)) {
    return <Navigate to="/" replace />;
  }

  // On its own: another event's filters do not carry over.
  const pick = (id: string) => setSearch({ event: eventSlugs(allEvents).get(id) ?? id }, { replace: true });
  const tickPast = (ticked: boolean) => {
    setPastTicked(ticked);
    if (!ticked && event?.status === "completed") setSearch({}, { replace: true });
  };
  // A section that saves the event hands back what the API stored.
  const setEvent = (next: ApiEvent) => {
    queryClient.setQueryData<ApiEvent[]>(queryKey(endpoints.events.list), (list) =>
      list?.map((e) => (e.id === next.id ? next : e))
    );
    queryClient.setQueryData(queryKey(endpoints.events.get, { id: next.id }), next);
  };
  // The roles held on the picked event that have this page.
  const roles = event ? portalRolesOn(eventRoles, event.id).filter((r) => roleHasSection(r, section)) : [];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 flex-wrap">
        <h1 className="page-title text-2xl">{page.label}</h1>
        {roles.map((role) => (
          <Badge key={role} variant="secondary">
            {EVENT_ROLE_LABELS[role]}
          </Badge>
        ))}
      </div>

      <div className="w-full sm:w-80 space-y-1">
        <Label htmlFor="staff-page-event">Event</Label>
        <Select value={eventId || undefined} onValueChange={pick}>
          <SelectTrigger id="staff-page-event">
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
        {MUSIC_REPORTING_SLUGS.includes(section) && (
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" checked={showPast} onChange={(e) => tickPast(e.target.checked)} />
            Show past events
          </label>
        )}
      </div>

      {unavailable && (
        <p role="status" className="rounded-md border border-yellow-500 p-2 text-sm">
          The event in this link isn&apos;t one you can open on this page. Pick one of your events above.
        </p>
      )}

      {eventsQuery.error && allEvents.length === 0 ? (
        <QueryError what="the events" error={eventsQuery.error} onRetry={() => void eventsQuery.refetch()} />
      ) : !event ? (
        eventsQuery.isLoading ? <Skeleton className="h-40 w-full" /> : <p className="text-sm text-muted-foreground">No events yet.</p>
      ) : (
        // Keyed by event, so a filter or open dialog never carries over to another event.
        <div key={`${section}:${event.id}`}>{page.render(event, setEvent)}</div>
      )}
    </div>
  );
}

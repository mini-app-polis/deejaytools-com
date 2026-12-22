import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import QueryError from "@/components/QueryError";
import { Button } from "@/components/ui/button";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useEventDivisions } from "@/hooks/useEventDivisions";
import { useReplaceConfirm } from "@/hooks/useReplaceConfirm";
import { formatEventDateRange } from "@/lib/eventDates";
import { ownSongLabel, songLabel } from "@/lib/songLabel";
import {
  SUBMISSION_ROUND_OPTIONS,
  choiceDivisionLabel,
  isCompleteChoice,
  isOpenForSubmissions,
  isRefusedAsAsked,
  needsNoQuestions,
  offersRoundChoice,
  sendOrReplace,
  songSubmissionDefaults,
  submissionBody,
  submissionQuestions,
  submissionRefusalMessage,
  type SubmissionChoice,
} from "@/lib/eventSubmission";
import { roundDisplayLabel } from "@/lib/submissionRounds";
import { DIVISION_NAME_MAX, OTHER_DIVISION, type ApiEvent, type ApiRegistrationReminder, type ApiSong } from "@/schemas";

// A stable empty list while a query has no data, so memos over it hold.
const NO_ROWS: readonly never[] = [];

/** The reads a new submission changes, as the event submission page refreshes them. */
const NO_SONGS: readonly ApiSong[] = [];
const SUBMISSION_READS = [endpoints.eventSongSubmissions.list, endpoints.events.songSubmissions];

/**
 * Every event open for submissions, each with its own Submit, for a song
 * just uploaded. Events the dancer is registered at (an exact match on a
 * registration list) come first, then the rest, soonest first in each.
 *
 * A submit sends the song as it is (its own division when it exactly
 * matches one the event runs; Other never matches) through the same endpoint
 * and rules as the event's submission page. Only what cannot be filled in
 * from the song is asked first, in place: a division the event runs, the
 * division typed in for Other, and the rounds for Classic at The Open. A submitted event says so in place; a refused one
 * says why.
 */
export default function SubmitToEvents({
  songId,
  variant,
  reminders,
}: {
  songId: string;
  variant: "self" | "managed";
  /** The caller's registration reminders, read by the dialog; null while loading. */
  reminders: readonly ApiRegistrationReminder[] | null;
}) {
  const eventsQuery = useEndpointQuery(endpoints.events.list);
  // The song's division fills in its entries. Read once: an upload's own
  // audio check reads it too, and its division does not change here.
  const songQuery = useEndpointQuery(endpoints.songs.get, { params: { id: songId }, staleTime: Infinity });

  const { registered, others } = useMemo(() => {
    const registeredIds = new Set((reminders ?? NO_ROWS).filter((r) => r.match === "exact").map((r) => r.event_id));
    const open = (eventsQuery.data ?? NO_ROWS)
      .filter(isOpenForSubmissions)
      .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.name.localeCompare(b.name));
    return {
      registered: open.filter((e) => registeredIds.has(e.id)),
      others: open.filter((e) => !registeredIds.has(e.id)),
    };
  }, [eventsQuery.data, reminders]);

  if (eventsQuery.error && !eventsQuery.data) {
    return <QueryError what="the events" error={eventsQuery.error} onRetry={() => void eventsQuery.refetch()} />;
  }
  if (songQuery.error && !songQuery.data) {
    return <QueryError what="the song" error={songQuery.error} onRetry={() => void songQuery.refetch()} />;
  }
  if (!eventsQuery.data || !songQuery.data || !reminders) {
    return <Skeleton className="h-20 w-full" aria-label="Loading the events" />;
  }
  if (registered.length + others.length === 0) {
    return <p className="text-sm text-muted-foreground">No events are open for submissions right now.</p>;
  }

  const song = songQuery.data;
  const list = (events: ApiEvent[]) => (
    <ul className="flex flex-col gap-2">
      {events.map((e) => (
        <li key={e.id}>
          <EventSubmitRow event={e} songId={songId} song={song} />
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-3 text-sm">
      {registered.length > 0 && (
        <section aria-label="Registered events" className="space-y-2">
          <p>{variant === "self" ? "You're" : "They're"} registered at:</p>
          {list(registered)}
        </section>
      )}
      {others.length > 0 && (
        <section aria-label="Other events" className="space-y-2">
          <p>{registered.length > 0 ? "Other events open for submissions:" : "Events open for submissions:"}</p>
          {list(others)}
        </section>
      )}
    </div>
  );
}

/** How a submitted entry reads: its division, and its rounds where they split. */
function enteredAs(event: ApiEvent, choice: SubmissionChoice): string {
  const division = choiceDivisionLabel(choice);
  return offersRoundChoice(event.name, choice.division)
    ? `${division}, ${roundDisplayLabel(choice.round).toLowerCase()}`
    : division;
}

/** One event: its Submit, the questions it needs first, and how it went. */
function EventSubmitRow({ event, songId, song }: { event: ApiEvent; songId: string; song: ApiSong }) {
  const ids = useId();
  const { groups, divisions, loading, error, retry } = useEventDivisions(event.id);
  const create = useEndpointMutation(endpoints.eventSongSubmissions.create, { invalidates: SUBMISSION_READS });
  // The dancer's songs, to name a song being replaced as they know it.
  const library = useEndpointQuery(endpoints.songs.list).data ?? NO_SONGS;
  // Set once something has to be asked: what will be sent, as the dancer
  // changes it.
  const [asking, setAsking] = useState<SubmissionChoice | null>(null);
  // A division the event refused is asked again, even when it came from the song.
  const [askDivision, setAskDivision] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<SubmissionChoice | null>(null);
  // The song it took the place of, when the dancer chose to replace one.
  const [replaced, setReplaced] = useState<string | null>(null);
  const [askReplace, replaceDialog] = useReplaceConfirm();
  // After a replace, focus moves to the confirmation: the Submit it came
  // from is gone, and focus would otherwise drop to the page.
  const statusRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (submitted && replaced) statusRef.current?.focus();
  }, [submitted, replaced]);

  const defaults = useMemo(() => songSubmissionDefaults(song, divisions), [song, divisions]);
  const divisionGroups = useMemo(
    () => groups.map((g) => g.map((d) => ({ value: d, label: d }))),
    [groups]
  );

  const send = async (choice: SubmissionChoice) => {
    setRefusal(null);
    const body = submissionBody(event, songId, choice);
    try {
      // A slot the dancer already holds in the division is offered for replacing.
      const sent = await sendOrReplace(
        (replace) => create.mutateAsync({ body: replace ? { ...body, replace: true } : body }),
        (holder) =>
          askReplace({
            currentSong: ownSongLabel(holder, library),
            newSong: songLabel(song),
            division: choiceDivisionLabel(choice),
            eventName: event.name,
          })
      );
      // Cancelled: nothing changed, and the event's Submit is offered again,
      // the questions put away.
      if (!sent) {
        setAsking(null);
        return;
      }
      setReplaced(sent.replaced ? ownSongLabel(sent.replaced, library) : null);
      setSubmitted(choice);
      setAsking(null);
    } catch (err) {
      setRefusal(submissionRefusalMessage(err, event.name, choiceDivisionLabel(choice)));
      if (isRefusedAsAsked(err)) {
        // The event does not take the entry as sent: ask for the division.
        setAskDivision(true);
        setAsking({ ...choice, division: "", otherDivision: "", round: "prelims_and_finals" });
      }
    }
  };

  const start = () => {
    if (needsNoQuestions(submissionQuestions(defaults, event.name))) void send(defaults);
    else setAsking(defaults);
  };

  if (submitted) {
    return (
      <div role="group" aria-label={event.name} className="rounded-md border border-primary/40 px-3 py-2">
        <p ref={statusRef} role="status" tabIndex={-1} className="text-sm outline-none">
          Submitted to <span className="font-medium">{event.name}</span> in{" "}
          <span translate="no">{enteredAs(event, submitted)}</span>
          {replaced && (
            <>
              , in place of <span translate="no">{replaced}</span>
            </>
          )}
          .
        </p>
      </div>
    );
  }

  const busy = create.isPending;
  const questions = asking ? submissionQuestions(asking, event.name) : null;
  const showDivision = !!asking && (askDivision || submissionQuestions(defaults, event.name).division);

  return (
    <div role="group" aria-label={event.name} className="space-y-3 rounded-md border px-3 py-2">
      {replaceDialog}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-medium">{event.name}</span>{" "}
          <span className="text-muted-foreground">· {formatEventDateRange(event.start_date, event.end_date)}</span>
        </span>
        {!asking && (
          <Button type="button" size="sm" disabled={loading || !!error || busy} onClick={start}>
            {busy ? "Submitting…" : `Submit to ${event.name}`}
          </Button>
        )}
      </div>
      {error && <QueryError what={`${event.name}'s divisions`} error={new Error(error)} onRetry={retry} />}

      {asking && questions && (
        <div className="space-y-3">
          {showDivision && (
            <div className="space-y-2">
              <Label>Division</Label>
              <p className="text-xs text-muted-foreground">
                Choose one of {event.name}&apos;s divisions.
              </p>
              <ChoiceGroup
                ariaLabel="Division"
                translate="no"
                groups={divisionGroups}
                value={asking.division}
                disabled={busy}
                onChange={(division) =>
                  // A round belongs to the division it was chosen under.
                  setAsking({ ...asking, division, round: "prelims_and_finals" })
                }
              />
            </div>
          )}
          {asking.division === OTHER_DIVISION && (
            <div className="space-y-2">
              <Label htmlFor={`${ids}-other`}>Your division</Label>
              <Input
                id={`${ids}-other`}
                value={asking.otherDivision}
                maxLength={DIVISION_NAME_MAX}
                placeholder="e.g. Pro Showcase"
                disabled={busy}
                onChange={(e) => setAsking({ ...asking, otherDivision: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                Not on the list? Type the division. It names the file for the DJs.
              </p>
            </div>
          )}
          {questions.round && (
            <div className="space-y-2">
              <Label>Round</Label>
              <ChoiceGroup
                ariaLabel="Submission round"
                options={SUBMISSION_ROUND_OPTIONS}
                value={asking.round}
                disabled={busy}
                onChange={(round) => setAsking({ ...asking, round })}
              />
              <p className="text-xs text-muted-foreground">
                Prelims Only or Finals Only for a different song in each round. Most entrants submit one song for both.
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy || !isCompleteChoice(asking)} onClick={() => void send(asking)}>
              {busy ? "Submitting…" : "Submit"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setAsking(null);
                setAskDivision(false);
                setRefusal(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {refusal && (
        <div role="alert" className="space-y-1 text-sm text-destructive">
          <p>{refusal}</p>
          <Link to={`/event-submissions/${event.id}`} className="underline">
            See your songs at {event.name}
          </Link>
        </div>
      )}
    </div>
  );
}

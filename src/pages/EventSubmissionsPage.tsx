import type { ApiListedEventSongSubmission } from "@/schemas";
import {
  DIVISION_NAME_MAX,
  OTHER_DIVISION,
  SUBMISSION_ROUNDS,
  isOpenEvent,
  type SubmissionRound,
} from "@/schemas";
import { zodResolver } from "@hookform/resolvers/zod";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { useEventDivisions } from "@/hooks/useEventDivisions";
import { useReplaceConfirm } from "@/hooks/useReplaceConfirm";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import EventPicker from "@/components/dancer/EventPicker";
import EventSubmissionsList from "@/components/dancer/EventSubmissionsList";
import {
  LoadError,
  LoadingSkeleton,
  PageHeader,
  errorMessage,
} from "@/components/dancer/eventSubmissionsShared";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatEventDateRange } from "@/lib/eventDates";
import {
  SUBMISSION_ROUND_OPTIONS,
  choiceDivisionLabel,
  isOpenForSubmissions,
  offersRoundChoice,
  sendOrReplace,
  songSubmissionDefaults,
  submissionBody,
  submissionRefusalMessage,
} from "@/lib/eventSubmission";
import { partitionSubmittableSongs } from "@/lib/submittableSongs";
import { ownSongLabel, songLabel } from "@/lib/songLabel";

// A stable empty list while a query has no data, so memos over it hold.
const NO_ROWS: readonly never[] = [];

/**
 * Song submissions, keyed off the URL:
 * - `/event-submissions` — pick an event; choosing one navigates to its page.
 * - `/event-submissions/:eventId` — submit songs to that one event and remove
 *   existing submissions. Every event uses the same form: pick a song,
 *   optionally override its division, and — for Classic at The Open only —
 *   choose which round(s) the entry occupies.
 * Either takes `?song=<id>` (as after an upload): that song starts picked
 * when it is one of the user's songs that can still go in; otherwise the
 * param is ignored.
 */
export default function EventSubmissionsPage() {
  const { eventId } = useParams<{ eventId: string }>();
  // Keyed so switching events starts from a clean form.
  return eventId ? <EventSubmissionForm key={eventId} eventId={eventId} /> : <EventPicker />;
}

// Submit stays disabled until a song and a division are picked, so a refused
// submit has nothing to say.
const submissionSchema = z
  .object({
    songId: z.string().min(1),
    division: z.string().refine((d) => d.trim() !== ""),
    // Other needs the division typed in (ADR-0018 in api-deejaytools).
    otherDivision: z.string().max(DIVISION_NAME_MAX),
    round: z.enum(SUBMISSION_ROUNDS),
  })
  .refine((v) => v.division !== OTHER_DIVISION || v.otherDivision.trim() !== "", {
    path: ["otherDivision"],
    message: "Type your division.",
  });
type SubmissionForm = z.infer<typeof submissionSchema>;
const EMPTY_SUBMISSION: SubmissionForm = {
  songId: "",
  division: "",
  otherDivision: "",
  round: "prelims_and_finals",
};

function EventSubmissionForm({ eventId }: { eventId: string }) {
  // The event's own list: the divisions it runs, Other last.
  const {
    divisions,
    loading: divisionsLoading,
    error: divisionsError,
    retry: retryDivisions,
  } = useEventDivisions(eventId);
  const eventsQuery = useEndpointQuery(endpoints.events.list);
  const songsQuery = useEndpointQuery(endpoints.songs.list);
  const event = useMemo(
    () => eventsQuery.data?.find((e) => e.id === eventId && isOpenForSubmissions(e)) ?? null,
    [eventsQuery.data, eventId]
  );
  const songs = songsQuery.data ?? NO_ROWS;
  const loading = eventsQuery.isLoading || songsQuery.isLoading;
  const loadFailure = eventsQuery.error ?? songsQuery.error;
  const loadError = loadFailure && !(eventsQuery.data && songsQuery.data) ? errorMessage(loadFailure) : null;

  const submissionsQuery = useEndpointQuery(endpoints.eventSongSubmissions.list, { params: { eventId } });
  const submissions = submissionsQuery.data ?? NO_ROWS;
  const submissionsLoading = submissionsQuery.isFetching;
  // While set, the list on screen is not the real one: submitting is blocked
  // so a song already entered is not entered twice.
  const submissionsError = submissionsQuery.error ? errorMessage(submissionsQuery.error) : null;
  const retrySubmissions = () => void submissionsQuery.refetch();
  const [busySongId, setBusySongId] = useState<string | null>(null);

  const {
    handleSubmit: validate,
    reset,
    setValue,
    watch,
    formState: { isSubmitting: submitting },
  } = useForm<SubmissionForm>({ resolver: zodResolver(submissionSchema), defaultValues: EMPTY_SUBMISSION });
  const selectedSongId = watch("songId");
  const division = watch("division");
  const otherDivision = watch("otherDivision");
  const round = watch("round");
  const setRound = useCallback((r: SubmissionRound) => setValue("round", r), [setValue]);

  const [askReplace, replaceDialog] = useReplaceConfirm();
  const submissionReads = [endpoints.eventSongSubmissions.list, endpoints.events.songSubmissions];
  const createSubmission = useEndpointMutation(endpoints.eventSongSubmissions.create, {
    invalidates: submissionReads,
  });
  const removeSubmission = useEndpointMutation(endpoints.eventSongSubmissions.remove, {
    invalidates: submissionReads,
  });

  const submissionBySongId = useMemo(() => {
    const map = new Map<string, ApiListedEventSongSubmission>();
    for (const s of submissions) map.set(s.song_id, s);
    return map;
  }, [submissions]);

  const { submittable: eligibleSongs, hiddenLegacyCount } = useMemo(
    () => partitionSubmittableSongs(songs, (id) => submissionBySongId.has(id)),
    [songs, submissionBySongId]
  );

  const songsForSelect = useMemo(
    () => eligibleSongs.filter((s) => !submissionBySongId.has(s.id)),
    [eligibleSongs, submissionBySongId]
  );

  // Rounds are a Classic-at-The-Open affordance; the API refuses them elsewhere.
  const roundsAllowed = !!event && isOpenEvent(event.name);
  const showRoundField = !!event && offersRoundChoice(event.name, division);

  const handleSongChange = useCallback((songId: string) => {
    setValue("songId", songId);
    // A new song is a fresh entry: re-derive the division from it and drop any
    // override, rather than silently carrying the previous song's division.
    // A division this event does not run is left for the dancer to pick.
    // Round belongs to the division that was showing when it was chosen. Left
    // alone, a Finals Only pick survives a hop through a non-Classic song and
    // is posted for the next Classic song without ever being displayed.
    const defaults = songSubmissionDefaults(songs.find((s) => s.id === songId), divisions);
    setValue("division", defaults.division);
    setValue("otherDivision", defaults.otherDivision);
    setRound(defaults.round);
  }, [songs, divisions, setValue, setRound]);

  // The song named by `?song=`, picked once everything it depends on has
  // loaded: the songs, this event's submissions (a song already in is not
  // offered) and the divisions (the song's own fills the Division field).
  const [searchParams] = useSearchParams();
  const requestedSongId = searchParams.get("song");
  const preselected = useRef(false);
  const preselectReady = !!songsQuery.data && !!submissionsQuery.data && !divisionsLoading;
  useEffect(() => {
    if (preselected.current || !requestedSongId || !preselectReady) return;
    preselected.current = true;
    if (songsForSelect.some((s) => s.id === requestedSongId)) handleSongChange(requestedSongId);
  }, [requestedSongId, preselectReady, songsForSelect, handleSongChange]);

  const handleDivisionChange = (value: string) => {
    setValue("division", value);
    setRound("prelims_and_finals");
  };

  const submit = async ({ songId, division, otherDivision, round }: SubmissionForm) => {
    if (!event) return;
    const choice = { division, otherDivision, round };
    const divisionLabel = choiceDivisionLabel(choice);
    const body = submissionBody(event, songId, choice);
    const picked = songs.find((s) => s.id === songId);
    try {
      // A slot the dancer already holds in the division is offered for replacing.
      const sent = await sendOrReplace(
        (replace) => createSubmission.mutateAsync({ body: replace ? { ...body, replace: true } : body }),
        (holder) =>
          askReplace({
            currentSong: ownSongLabel(holder, songs),
            newSong: picked ? songLabel(picked) : "this song",
            division: divisionLabel,
            eventName: event.name,
          })
      );
      // Cancelled: nothing changed, the form stays as it was.
      if (!sent) return;
      reset(EMPTY_SUBMISSION);
      toast.success(
        sent.replaced ? `Song replaced in ${divisionLabel} at ${event.name}.` : `Song added to ${event.name}.`
      );
    } catch (err) {
      toast.error(submissionRefusalMessage(err, event.name, divisionLabel));
    }
  };

  const handleRemove = async (submission: ApiListedEventSongSubmission) => {
    setBusySongId(submission.song_id);
    try {
      await removeSubmission.mutateAsync({ params: { id: submission.id } });
      toast.success(event ? `Song removed from ${event.name}.` : "Song removed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove song.");
    } finally {
      setBusySongId(null);
    }
  };

  if (loading) return <LoadingSkeleton />;

  if (loadError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Event submissions" />
        <LoadError
          what="this event and your songs"
          message={loadError}
          onRetry={() => {
            if (eventsQuery.error) void eventsQuery.refetch();
            if (songsQuery.error) void songsQuery.refetch();
          }}
        />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="space-y-6">
        <PageHeader title="Event submissions" />
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Event not open for submissions</CardTitle>
            <CardDescription>This event doesn&apos;t exist or has already finished.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button size="sm" asChild>
              <Link to="/event-submissions">Choose another event</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const canSubmit =
    !!selectedSongId &&
    !!division.trim() &&
    (division !== OTHER_DIVISION || !!otherDivision.trim()) &&
    !submitting &&
    !submissionsLoading &&
    !submissionsError;

  return (
    <div className="space-y-6">
      {replaceDialog}
      <PageHeader title={event.name} subtitle={formatEventDateRange(event.start_date, event.end_date)} />

      <Card>
        <CardHeader>
          <CardTitle>Submit a song</CardTitle>
          <CardDescription>
            {roundsAllowed
              ? "Choose a song, division, and round below."
              : "Choose a song and division below."}
          </CardDescription>
          <div className="pt-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/how-it-works/submitting-music#event-submission-required">About event submissions</Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {songs.length === 0 && (
            <p className="text-sm text-muted-foreground">
              You have no songs yet.{" "}
              <Link to="/songs/add" className="underline">
                Add a song
              </Link>{" "}
              first.
            </p>
          )}

          {songs.length > 0 && eligibleSongs.length === 0 && (
            <p className="text-sm text-muted-foreground">
              All your songs came over from the old catalog without an audio file, so they
              can&apos;t be submitted to an event.{" "}
              <Link to="/songs/add" className="underline">
                Upload the routine as a new song
              </Link>{" "}
              first.
            </p>
          )}

          {eligibleSongs.length > 0 && songsForSelect.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Every song in your library is already submitted to this event.
            </p>
          )}

          {songsForSelect.length > 0 && (
            <div
              className={`space-y-4 rounded-lg border px-4 py-4${submissionsLoading ? " opacity-60" : ""}`}
            >
              <div className="space-y-2">
                <Label htmlFor="event-submissions-song">Song</Label>
                <Select value={selectedSongId || undefined} onValueChange={handleSongChange}>
                  <SelectTrigger id="event-submissions-song">
                    <SelectValue placeholder="Select a song" />
                  </SelectTrigger>
                  <SelectContent>
                    {songsForSelect.map((song) => (
                      <SelectItem key={song.id} value={song.id}>
                        <span translate="no">{songLabel(song)}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="event-submissions-division">Division</Label>
                {divisionsError && (
                  <LoadError what="the divisions" message={divisionsError} onRetry={retryDivisions} />
                )}
                <Select
                  value={division || undefined}
                  onValueChange={handleDivisionChange}
                  disabled={!selectedSongId}
                >
                  <SelectTrigger id="event-submissions-division">
                    <SelectValue placeholder="Select a division" />
                  </SelectTrigger>
                  <SelectContent>
                    {divisions.map((d) => (
                      <SelectItem key={d} value={d}>
                        <span translate="no">{d}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {division === OTHER_DIVISION && (
                <div className="space-y-2">
                  <Label htmlFor="event-submissions-other-division">Your division</Label>
                  <Input
                    id="event-submissions-other-division"
                    value={otherDivision}
                    maxLength={DIVISION_NAME_MAX}
                    placeholder="e.g. Pro Showcase"
                    onChange={(e) => setValue("otherDivision", e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Not on the list? Type the division you&apos;re entering. It names your file for the DJs.
                  </p>
                </div>
              )}

              {showRoundField && (
                <div className="space-y-2">
                  <Label>Round</Label>
                  <ChoiceGroup
                    options={SUBMISSION_ROUND_OPTIONS}
                    value={round}
                    onChange={setRound}
                    ariaLabel="Submission round"
                    disabled={submitting}
                  />
                  <p className="text-xs text-muted-foreground">
                    Choose Prelims Only or Finals Only if you want a different song for each round.
                    Most entrants submit one song for both.
                  </p>
                </div>
              )}

              <Button type="button" disabled={!canSubmit} onClick={() => void validate(submit)()}>
                {submitting ? "Submitting…" : "Submit"}
              </Button>
            </div>
          )}

          {submissionsError && (
            <LoadError
              what="your submissions to this event"
              message={submissionsError}
              onRetry={retrySubmissions}
            />
          )}

          {!submissionsError && submissions.length > 0 && (
            <EventSubmissionsList
              submissions={submissions}
              songs={songs}
              loading={submissionsLoading}
              busySongId={busySongId}
              showRounds={roundsAllowed}
              onRemove={(submission) => void handleRemove(submission)}
            />
          )}

          {hiddenLegacyCount > 0 && (
            <p className="text-xs text-muted-foreground">
              {hiddenLegacyCount} legacy {hiddenLegacyCount === 1 ? "song is" : "songs are"} hidden.
              Songs from the old catalog have no audio file and can&apos;t be submitted to an
              event.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * `/open-submissions` predates per-event pages. It now forwards to The Open's
 * event page when exactly one is open, and to the event picker otherwise.
 */
export function OpenSubmissionsRedirect() {
  const eventsQuery = useEndpointQuery(endpoints.events.list);
  // A failed load forwards to the picker, which says what failed.
  let target: string | null = null;
  if (eventsQuery.data) {
    const open = eventsQuery.data.filter((e) => isOpenForSubmissions(e) && isOpenEvent(e.name));
    target = open.length === 1 ? `/event-submissions/${open[0].id}` : "/event-submissions";
  } else if (eventsQuery.error) {
    target = "/event-submissions";
  }

  return target ? <Navigate to={target} replace /> : <LoadingSkeleton />;
}

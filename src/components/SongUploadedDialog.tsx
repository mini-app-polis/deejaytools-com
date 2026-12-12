import { useMemo } from "react";
import { Link } from "react-router-dom";
import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import AudioCheckResults from "@/components/AudioCheckResults";
import SongWaveform from "@/components/SongWaveform";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AudioCheckProgress } from "@/components/UploadProgress";
import { songLabel } from "@/lib/songLabel";
import type { ApiRegistrationReminder, ApiSong } from "@/schemas";

const NO_REMINDERS: readonly ApiRegistrationReminder[] = [];

/** An event's submission page, or the event picker, with the song to preselect. */
function submissionHref(eventId: string | null, songId: string | null): string {
  const path = eventId ? `/event-submissions/${eventId}` : "/event-submissions";
  return songId ? `${path}?song=${encodeURIComponent(songId)}` : path;
}

export type SongUploadedDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The uploaded song, preselected on the submission page it links to. */
  songId: string | null;
  /** "managed" = the song is a managed partnership's, so the wording says "they". */
  variant: "self" | "managed";
  /**
   * The uploaded song once its audio check has finished (checked or error),
   * to show the results; null while the check is still running.
   */
  song: ApiSong | null;
  /**
   * The audio check is still running: the dialog shows the checking stage
   * with Skip in place of the results and choices, and cannot be dismissed.
   */
  checking?: boolean;
  /** Skip waiting for the check; required while `checking`. */
  onSkip?: () => void;
};

/** The uploaded song's audio check and waveform, or that the check is still running. */
function UploadedAudioCheck({ song }: { song: ApiSong | null }) {
  const check = song?.audio_check ?? null;
  if (!song || !check || check.status === "pending") {
    return (
      <p className="text-sm text-muted-foreground">
        The audio check is still running. Its results will appear on{" "}
        <Link to="/my-content" className="underline">
          My Content
        </Link>
        .
      </p>
    );
  }
  return (
    <section aria-label="Audio check results" className="space-y-3">
      <SongWaveform peaks={check.waveform_peaks} title={songLabel(song)} />
      <AudioCheckResults check={check} />
    </section>
  );
}

/**
 * After a dancer uploads a song: its audio check (or that it is still
 * running) and waveform, then that it is in My Content, not in any event yet.
 * Offers adding it to an event, with the song already picked there, or going
 * back to upload another. Upcoming events whose registration list names the
 * dancer (exact matches only) with no music in yet each get their own button;
 * a possible match is left to My Content to confirm.
 */
export default function SongUploadedDialog({
  open,
  onOpenChange,
  songId,
  variant,
  song,
  checking = false,
  onSkip,
}: SongUploadedDialogProps) {
  const query = useEndpointQuery(endpoints.registrationReminders.list, { enabled: open && !checking });
  const reminders = query.data ?? NO_REMINDERS;
  const events = useMemo(() => {
    const byId = new Map<string, ApiRegistrationReminder>();
    for (const r of reminders) {
      if (r.match === "exact" && r.event_status === "upcoming" && !byId.has(r.event_id)) byId.set(r.event_id, r);
    }
    return [...byId.values()].sort((a, b) => a.event_start_date.localeCompare(b.event_start_date));
  }, [reminders]);

  return (
    <Dialog open={open} onOpenChange={(next) => (next || !checking) && onOpenChange(next)}>
      <DialogContent className="max-h-[85vh] overflow-y-auto" hideClose={checking}>
        <DialogHeader>
          <DialogTitle>Song uploaded</DialogTitle>
          <DialogDescription>
            It isn&apos;t submitted to any event yet. Add it to each event{" "}
            {variant === "self" ? "you're" : "they're"} competing at.
          </DialogDescription>
        </DialogHeader>
        {checking ? (
          <AudioCheckProgress onSkip={() => onSkip?.()} />
        ) : (
          <>
            <UploadedAudioCheck song={song} />
            {events.length > 0 && (
              <div className="space-y-2 text-sm">
                <p>You&apos;re registered at {events.length === 1 ? "this event" : "these events"} with no song in yet:</p>
                <ul className="flex flex-col gap-2">
                  {events.map((r) => (
                    <li key={r.event_id}>
                      <Button asChild className="w-full">
                        <Link to={submissionHref(r.event_id, songId)}>Add to {r.event_name}</Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="ghost">Upload another song</Button>
              </DialogClose>
              <Button asChild variant={events.length > 0 ? "outline" : "default"} className="w-full sm:w-auto">
                <Link to={submissionHref(null, songId)}>
                  {events.length > 0 ? "Add to another event" : "Choose an event"}
                </Link>
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

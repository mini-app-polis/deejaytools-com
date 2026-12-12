import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import { queryKey } from "@/api/queryKeys";
import AudioCheckResults from "@/components/AudioCheckResults";
import SongWaveform from "@/components/SongWaveform";
import SubmitToEvents from "@/components/SubmitToEvents";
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
import { isOpenForSubmissions } from "@/lib/eventSubmission";
import { songLabel } from "@/lib/songLabel";
import type { ApiRegistrationReminder, ApiSong } from "@/schemas";

const NO_REMINDERS: readonly ApiRegistrationReminder[] = [];

/** The event picker, with the song to preselect. */
function pickerHref(songId: string | null): string {
  return songId ? `/event-submissions?song=${encodeURIComponent(songId)}` : "/event-submissions";
}

export type SongUploadedDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The uploaded song, the one its Submit buttons send. */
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
      <SongWaveform peaks={check.waveform_peaks} rms={check.waveform_rms} title={songLabel(song)} />
      <AudioCheckResults check={check} />
    </section>
  );
}

/**
 * After a dancer uploads a song: its audio check (or that it is still
 * running) and waveform, then that it is in My Content, not in any event yet.
 * Every event open for submissions follows, those the dancer is registered at
 * (exact matches only) first, each with its own Submit that enters the song
 * there from the dialog (SubmitToEvents). Uploading itself enters it nowhere.
 * Without a song to send, or an event to send it to, it links to the event
 * picker instead.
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
  const queryClient = useQueryClient();
  const ready = open && !checking;
  const remindersQuery = useEndpointQuery(endpoints.registrationReminders.list, { enabled: ready });
  const eventsQuery = useEndpointQuery(endpoints.events.list, { enabled: ready && songId !== null });
  // Null while loading, so the events are not reordered under the dancer;
  // a failed read just leaves them unordered by registration.
  const reminders = remindersQuery.data ?? (remindersQuery.error ? NO_REMINDERS : null);
  const offersEvents = songId !== null && !!eventsQuery.data?.some(isOpenForSubmissions);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && checking) return;
        // A submit here can answer a registration with no music in yet; the
        // list is read again once the dialog is done, so it holds still while open.
        if (!next) void queryClient.invalidateQueries({ queryKey: queryKey(endpoints.registrationReminders.list) });
        onOpenChange(next);
      }}
    >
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
            {songId !== null && <SubmitToEvents key={songId} songId={songId} variant={variant} reminders={reminders} />}
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="ghost">Upload another song</Button>
              </DialogClose>
              {!offersEvents && (
                <Button asChild className="w-full sm:w-auto">
                  <Link to={pickerHref(songId)}>Choose an event</Link>
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

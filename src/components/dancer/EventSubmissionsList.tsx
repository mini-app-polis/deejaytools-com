import { Button } from "@/components/ui/button";
import { ownSongLabel } from "@/lib/songLabel";
import { roundDisplayLabel } from "@/lib/submissionRounds";
import {
  ROUND_SPLIT_DIVISION,
  type ApiListedEventSongSubmission,
  type ApiSong,
} from "@/schemas";

/**
 * The dancer's submissions to an event, each named as the song is in their
 * library with the division it is entered in, with Remove where they may
 * withdraw it, and a word on any whose song has left their library.
 */
export default function EventSubmissionsList({
  submissions,
  songs,
  loading,
  busySongId,
  showRounds,
  onRemove,
}: {
  submissions: readonly ApiListedEventSongSubmission[];
  songs: readonly ApiSong[];
  /** The list is refreshing: shown dimmed, and Remove waits. */
  loading: boolean;
  /** The song whose submission is being removed. */
  busySongId: string | null;
  /** Show each Classic entry's round: The Open only. */
  showRounds: boolean;
  onRemove: (submission: ApiListedEventSongSubmission) => void;
}) {
  return (
    <div className={`space-y-3 pt-2${loading ? " opacity-60" : ""}`}>
      <p className="text-sm font-medium">Your submissions</p>
      {submissions.map((submission) => {
        const song = songs.find((s) => s.id === submission.song_id);
        const busy = busySongId === submission.song_id;
        return (
          <div
            key={submission.id}
            className="flex items-start justify-between gap-3 rounded-lg border px-4 py-3"
          >
            <div className="min-w-0 space-y-0.5">
              <p className="font-medium text-sm break-all" translate="no">
                {ownSongLabel(submission, songs) || submission.song_id}
              </p>
              {submission.division && (
                <p className="text-xs text-muted-foreground">
                  Division <span translate="no">{submission.division}</span>
                  {showRounds &&
                    submission.division === ROUND_SPLIT_DIVISION &&
                    ` · ${roundDisplayLabel(submission.round)}`}
                </p>
              )}
              {!song && (
                <p className="text-xs text-muted-foreground">
                  No longer in your library. It still counts against this event, so remove
                  it if it should not be entered.
                </p>
              )}
            </div>
            {submission.can_withdraw && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="shrink-0 border-destructive/50 text-destructive hover:bg-destructive-strong hover:text-destructive-foreground"
                disabled={busy || loading}
                onClick={() => onRemove(submission)}
              >
                {busy ? "Removing…" : "Remove"}
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

import AudioCheckBadge from "@/components/AudioCheckBadge";
import SongWaveform from "@/components/SongWaveform";
import { songLabel } from "@/lib/songLabel";
import type { ApiListedEventSongSubmission, ApiSong } from "@/schemas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type SongCardProps = {
  song: ApiSong;
  onDelete: (id: string) => void;
  /** Also show the uploaded file name and the Drive / legacy action. */
  showFile?: boolean;
  /** The song's event submissions, to list the events it is in; leave out to say nothing. */
  submissions?: readonly ApiListedEventSongSubmission[];
};

/** The events a song is submitted to, each once, soonest first. */
function submittedEvents(submissions: readonly ApiListedEventSongSubmission[]) {
  const byEvent = new Map<string, ApiListedEventSongSubmission>();
  for (const sub of submissions) if (!byEvent.has(sub.event_id)) byEvent.set(sub.event_id, sub);
  return [...byEvent.values()].sort((a, b) => a.event_start_date.localeCompare(b.event_start_date));
}

export default function SongCard({ song: s, onDelete, showFile = false, submissions }: SongCardProps) {
  const partnerName = s.partnership_label?.trim() || null;
  const driveUrl = s.drive_file_id ? `https://drive.google.com/file/d/${s.drive_file_id}/view` : null;
  const sharedBadge = <Badge variant="outline">Shared with you</Badge>;

  return (
    <div className="rounded-lg border-2 border-primary/40 bg-card p-4 space-y-2 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="font-medium text-sm leading-snug break-words flex-1" translate="no">
          {songLabel(s)}
        </p>
        <p className="text-xs text-muted-foreground whitespace-nowrap shrink-0">
          {new Date(s.created_at).toLocaleDateString()}
        </p>
      </div>
      {showFile && s.shared_with_me && sharedBadge}
      <AudioCheckBadge
        check={s.audio_check}
        title={songLabel(s)}
        songId={s.drive_file_id && !s.shared_with_me ? s.id : undefined}
      />
      <SongWaveform peaks={s.audio_check?.waveform_peaks} rms={s.audio_check?.waveform_rms} title={songLabel(s)} />
      {submissions &&
        (submissions.length === 0 ? (
          <p className="text-xs text-muted-foreground">Not submitted to any event</p>
        ) : (
          <p className="text-sm">
            <span className="text-muted-foreground text-xs">Submitted to </span>
            {submittedEvents(submissions)
              .map((sub) => sub.event_name)
              .join(", ")}
          </p>
        ))}
      {showFile && s.original_filename?.trim() && (
        <p className="font-mono text-xs text-muted-foreground leading-snug break-all">
          <span className="text-muted-foreground text-xs not-italic">Uploaded: </span>
          {s.original_filename}
        </p>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {s.division && (
          <span>
            <span className="text-muted-foreground text-xs">Division </span>
            <span translate="no">{s.division}</span>
          </span>
        )}
        {partnerName && (
          <span>
            <span className="text-muted-foreground text-xs">Entered as </span>
            <span translate="no">{partnerName}</span>
          </span>
        )}
        {s.routine_name && (
          <span>
            <span className="text-muted-foreground text-xs">Routine </span>
            <span translate="no">{s.routine_name}</span>
          </span>
        )}
        {s.personal_descriptor && (
          <span>
            <span className="text-muted-foreground text-xs">Descriptor </span>
            {s.personal_descriptor}
          </span>
        )}
      </div>
      {showFile ? (
        <div className="flex gap-2 mt-1">
          {/* Legacy rows have no Drive file (and never will): show a disabled
              placeholder so it reads as metadata-only, not a broken link. */}
          {s.is_legacy ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="flex-1"
              disabled
              title="This song was imported from the legacy catalog and has no uploaded audio file."
            >
              Legacy Song
            </Button>
          ) : driveUrl ? (
            <Button type="button" size="sm" variant="outline" className="flex-1" asChild>
              <a
                href={driveUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open in Google Drive to check playback"
              >
                Open in Google Drive
              </a>
            </Button>
          ) : null}
          {/* Only the owner may delete; a shared song is the partner's. */}
          {!s.shared_with_me && (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="flex-1"
              onClick={() => onDelete(s.id)}
            >
              Delete
            </Button>
          )}
        </div>
      ) : s.shared_with_me ? (
        sharedBadge
      ) : (
        <Button
          type="button"
          size="sm"
          variant="destructive"
          className="w-full mt-1"
          onClick={() => onDelete(s.id)}
        >
          Delete
        </Button>
      )}
    </div>
  );
}

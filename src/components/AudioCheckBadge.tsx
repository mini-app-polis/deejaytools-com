import { useState } from "react";
import { ApiError } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation } from "@/api/queries";
import AiDetectionChoice from "@/components/AiDetectionChoice";
import AudioCheckResults from "@/components/AudioCheckResults";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDateTimeShort } from "@/lib/sessionFormat";
import type { ApiAudioCheck } from "@/schemas";

/** What a check comes to, in a word or two, for the badge. */
export function audioCheckSummary(check: ApiAudioCheck): string {
  if (check.status === "pending") return "Not checked yet";
  if (check.status === "error") return "Couldn't check";
  if (check.flagged === 0) return "Meets standard";
  return `${check.flagged} to check`;
}

/** What to say when a re-check could not be made: the API's own words. */
export function recheckErrorMessage(err: unknown): string {
  if (err instanceof ApiError && err.message) return err.message;
  return "The check didn't finish. Please try again.";
}

/**
 * Check an uploaded song again, from its check's dialog: the stored file is
 * measured again and the AI question asked again. Before the song's wait is
 * over it says when the song can be checked again, from the API.
 */
function CheckAgain({
  songId,
  check,
  onChecked,
}: {
  songId: string;
  check: ApiAudioCheck;
  onChecked: (check: ApiAudioCheck) => void;
}) {
  const [optOut, setOptOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recheck = useEndpointMutation(endpoints.audioChecks.recheck, {
    invalidates: [endpoints.songs.list, endpoints.admin.songs],
  });
  const run = async () => {
    setError(null);
    try {
      onChecked(await recheck.mutateAsync({ params: { id: songId }, body: { ai_detection_opt_out: optOut } }));
    } catch (err) {
      setError(recheckErrorMessage(err));
    }
  };
  const after = check.recheck_after ?? null;
  if (after !== null && Date.now() < after) {
    return (
      <p className="text-sm text-muted-foreground">
        This song can be checked again after {formatDateTimeShort(after)}.
      </p>
    );
  }
  return (
    <section aria-labelledby={`check-again-${songId}`} className="space-y-3 border-t pt-4">
      <h3 id={`check-again-${songId}`} className="text-sm font-medium">
        Check again
      </h3>
      <AiDetectionChoice id={`check-again-ai-${songId}`} optOut={optOut} onChange={setOptOut} />
      <Button
        type="button"
        size="sm"
        disabled={recheck.isPending}
        onClick={() => void run()}
      >
        {recheck.isPending ? "Checking…" : "Check again"}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

/**
 * A song's audio check as a badge that opens the full results. Renders
 * nothing without a check: the API sends one only to the song's owner and to
 * admins, so a shared song and every event staff view show none. With
 * `songId`, for a song with a stored file, the dialog can check it again.
 */
export default function AudioCheckBadge({
  check: listed,
  title,
  songId,
}: {
  check: ApiAudioCheck | null | undefined;
  title: string;
  songId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [rechecked, setRechecked] = useState<ApiAudioCheck | null>(null);
  const check =
    rechecked && listed && (listed.checked_at ?? 0) <= (rechecked.checked_at ?? 0) ? rechecked : listed;
  if (!check) return null;
  const summary = audioCheckSummary(check);
  const flagged = check.status === "checked" && check.flagged > 0;
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={flagged ? "destructive" : "outline"}
        className="h-7 px-2 text-xs"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Audio: {summary}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Audio check</DialogTitle>
            <DialogDescription translate="no">{title}</DialogDescription>
          </DialogHeader>
          <AudioCheckResults check={check} />
          {songId && <CheckAgain songId={songId} check={check} onChecked={setRechecked} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

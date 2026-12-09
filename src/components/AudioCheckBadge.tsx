import { useState } from "react";
import AudioCheckResults from "@/components/AudioCheckResults";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ApiAudioCheck } from "@/schemas";

/** What a check comes to, in a word or two, for the badge. */
export function audioCheckSummary(check: ApiAudioCheck): string {
  if (check.status === "pending") return "Not checked yet";
  if (check.status === "error") return "Couldn't check";
  if (check.flagged === 0) return "Meets standard";
  return `${check.flagged} to check`;
}

/**
 * A song's audio check as a badge that opens the full results. Renders
 * nothing without a check: the API sends one only to the song's owner and to
 * admins, so a shared song and every event staff view show none.
 */
export default function AudioCheckBadge({
  check,
  title,
}: {
  check: ApiAudioCheck | null | undefined;
  title: string;
}) {
  const [open, setOpen] = useState(false);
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
        aria-label={`Audio check: ${summary}. Show details`}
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
        </DialogContent>
      </Dialog>
    </>
  );
}

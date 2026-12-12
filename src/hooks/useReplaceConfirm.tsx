import { useCallback, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ReplaceQuestion } from "@/lib/eventSubmission";

/**
 * Ask whether to replace the song in a taken division slot the dancer holds,
 * naming both songs, the division and the event. Every place a dancer submits
 * to an event uses it the same way (staff uploading for a dancer are refused
 * instead): on ENTITY_SLOT_TAKEN that the caller can
 * replace (replaceableHolder), `ask` opens the dialog and resolves true on
 * Replace, false on Cancel or close; the caller then resends with replace,
 * or leaves everything as it was.
 *
 * Returns `ask` and the dialog to render.
 */
export function useReplaceConfirm(): [(question: ReplaceQuestion) => Promise<boolean>, ReactNode] {
  const [question, setQuestion] = useState<ReplaceQuestion | null>(null);
  const resolver = useRef<((answer: boolean) => void) | null>(null);

  const ask = useCallback((q: ReplaceQuestion) => {
    // A question still open is answered no.
    resolver.current?.(false);
    setQuestion(q);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const answer = (replace: boolean) => {
    resolver.current?.(replace);
    resolver.current = null;
    setQuestion(null);
  };

  const dialog = (
    <Dialog open={question !== null} onOpenChange={(open: boolean) => { if (!open) answer(false); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Replace the song in {question?.division}?</DialogTitle>
          <DialogDescription>
            {question && (
              <>
                You already have <span className="font-medium text-foreground" translate="no">{question.currentSong}</span>{" "}
                in <span translate="no">{question.division}</span> at {question.eventName}. Replace it with{" "}
                <span className="font-medium text-foreground" translate="no">{question.newSong}</span>? The current song
                is taken out of the event.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => answer(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={() => answer(true)}>
            Replace
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return [ask, dialog];
}

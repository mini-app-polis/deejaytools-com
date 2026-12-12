import { useState } from "react";
import { toast } from "sonner";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation } from "@/api/queries";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ApiMyCheckin } from "@/schemas";

/**
 * Confirm, then withdraw one of the caller's own check-ins
 * (`checkins.withdraw`), for My Content and the session page. Entries behind
 * it move up, so the queues, the session and the caller's check-ins refetch:
 * the same reads a check-in refreshes. Cancelling changes nothing.
 */
export default function WithdrawCheckinDialog({
  checkinId,
  checkin,
  onClose,
}: {
  /** The check-in to withdraw; null keeps the dialog closed. */
  checkinId: string | null;
  /** That check-in, when the caller still has it, to name its division. */
  checkin: ApiMyCheckin | undefined;
  /** Called when the dialog closes: cancelled, withdrawn, or refused. */
  onClose: () => void;
}) {
  const [withdrawing, setWithdrawing] = useState(false);
  const withdrawCheckin = useEndpointMutation(endpoints.checkins.withdraw, {
    invalidates: [endpoints.queue.active, endpoints.queue.waiting, endpoints.sessions.get, endpoints.checkins.mine],
  });

  const handleWithdraw = async (id: string) => {
    setWithdrawing(true);
    try {
      await withdrawCheckin.mutateAsync({ params: { id } });
      toast.success("Withdrawn from queue.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to withdraw.");
    } finally {
      setWithdrawing(false);
      onClose();
    }
  };

  return (
    <Dialog
      open={!!checkinId}
      onOpenChange={(open: boolean) => { if (!open) onClose(); }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Withdraw from queue?</DialogTitle>
          <DialogDescription>
            {checkin
              ? <>You will be removed from the <span className="font-medium" translate="no">{checkin.divisionName}</span> queue. This cannot be undone.</>
              : "You will be removed from the queue. This cannot be undone."
            }
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={withdrawing} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={withdrawing}
            onClick={() => { if (checkinId) void handleWithdraw(checkinId); }}
          >
            {withdrawing ? "Withdrawing…" : "Withdraw"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

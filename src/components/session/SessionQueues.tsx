import { queueDivisionText } from "@/lib/songLabel";
import { cn } from "@/lib/utils";
import WithdrawButton from "@/components/session/WithdrawButton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ApiMyCheckin, ApiQueueEntry } from "@/schemas";

const NO_CHECKINS: ReadonlyMap<string, ApiMyCheckin> = new Map();

/** How the caller's own rows stand out. */
const MINE_ROW = "ring-2 ring-primary/70";

/**
 * Under the caller's own row: that it is theirs, and Withdraw, or that their
 * partner checked them in (only the partner may withdraw it).
 */
function MineLine({
  checkin,
  onWithdraw,
}: {
  checkin: ApiMyCheckin | undefined;
  onWithdraw: ((checkinId: string) => void) | undefined;
}) {
  if (!checkin) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <span className="text-xs font-medium text-primary">You</span>
      {checkin.canWithdraw ? (
        onWithdraw && <WithdrawButton checkin={checkin} onClick={() => onWithdraw(checkin.id)} />
      ) : (
        <span className="text-xs text-muted-foreground">Your partner checked you in.</span>
      )}
    </div>
  );
}

/**
 * The session's queues: Active (slot 1 first, highlighted as on deck), then
 * Priority and Standard side by side when there's room, numbered as one line.
 * The caller's own rows are highlighted, with Withdraw where they may.
 */
export default function SessionQueues({
  activeSorted,
  priorityWaiting,
  standardWaiting,
  renderEntityLabel,
  mine = NO_CHECKINS,
  onWithdraw,
}: {
  activeSorted: readonly ApiQueueEntry[];
  priorityWaiting: readonly ApiQueueEntry[];
  standardWaiting: readonly ApiQueueEntry[];
  renderEntityLabel: (row: ApiQueueEntry) => string;
  /** The caller's own check-ins in this session, by queue entry id: their rows are highlighted. */
  mine?: ReadonlyMap<string, ApiMyCheckin>;
  /** Asks to withdraw the check-in with this id. */
  onWithdraw?: (checkinId: string) => void;
}) {
  return (
    <>
      {/* ── Active queue ── */}
      <Card className="border-primary/30">
        <CardHeader className="pb-3">
          <CardTitle className="text-primary">Active</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {activeSorted.length === 0 ? (
            <p className="text-sm text-muted-foreground">No one on deck.</p>
          ) : (
            activeSorted.map((r) => {
              const isSlotOne = r.position === 1;
              return (
                <div key={r.queueEntryId} className="flex items-start gap-3">
                  <span className="text-sm font-medium tabular-nums shrink-0 pt-2 w-12 text-right">
                    {isSlotOne && <span className="text-primary mr-0.5">▶</span>}
                    #{r.position}
                  </span>
                  <div
                    className={cn(
                      isSlotOne
                        ? "border border-primary/50 bg-primary/10 rounded-md px-3 py-2.5 text-sm flex-1 min-w-0 space-y-0.5"
                        : "border rounded-md px-3 py-2.5 text-sm flex-1 min-w-0 space-y-0.5",
                      mine.has(r.queueEntryId) && MINE_ROW
                    )}
                  >
                    <p className="font-medium" translate="no">{renderEntityLabel(r)}</p>
                    <p className="text-muted-foreground truncate" translate="no">
                      {queueDivisionText(r)}
                    </p>
                    <MineLine checkin={mine.get(r.queueEntryId)} onWithdraw={onWithdraw} />
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* ── Priority + Standard queues — side by side when there's room ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card className="border-amber-500/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-amber-500 dark:text-amber-400">Priority</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {priorityWaiting.length === 0 ? (
              <p className="text-sm text-muted-foreground">Priority queue is empty.</p>
            ) : (
              priorityWaiting.map((r, i) => (
                <div key={r.queueEntryId} className="flex items-start gap-3">
                  <span className="text-sm font-medium tabular-nums shrink-0 pt-2 w-12 text-right">
                    #{activeSorted.length + i + 1}
                  </span>
                  <div
                    className={cn(
                      "border rounded-md px-3 py-2.5 text-sm flex-1 min-w-0 space-y-0.5",
                      mine.has(r.queueEntryId) && MINE_ROW
                    )}
                  >
                    <p className="font-medium" translate="no">{renderEntityLabel(r)}</p>
                    <p className="text-muted-foreground truncate" translate="no">
                      {queueDivisionText(r)}
                    </p>
                    <MineLine checkin={mine.get(r.queueEntryId)} onWithdraw={onWithdraw} />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="border-sky-500/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-sky-500 dark:text-sky-400">Standard</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {standardWaiting.length === 0 ? (
              <p className="text-sm text-muted-foreground">Standard queue is empty.</p>
            ) : (
              standardWaiting.map((r, i) => (
                <div key={r.queueEntryId} className="flex items-start gap-3">
                  <span className="text-sm font-medium tabular-nums shrink-0 pt-2 w-12 text-right">
                    #{activeSorted.length + priorityWaiting.length + i + 1}
                  </span>
                  <div
                    className={cn(
                      "border rounded-md px-3 py-2.5 text-sm flex-1 min-w-0 space-y-0.5",
                      mine.has(r.queueEntryId) && MINE_ROW
                    )}
                  >
                    <p className="font-medium" translate="no">{renderEntityLabel(r)}</p>
                    <p className="text-muted-foreground truncate" translate="no">
                      {queueDivisionText(r)}
                    </p>
                    <MineLine checkin={mine.get(r.queueEntryId)} onWithdraw={onWithdraw} />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ApiMyCheckin } from "@/schemas";

/** What the button withdraws, for a screen reader: the entry and its division's queue. */
function withdrawLabel({ entityLabel, divisionName }: Pick<ApiMyCheckin, "entityLabel" | "divisionName">): string {
  const entry = entityLabel.trim() && entityLabel !== "—" ? ` ${entityLabel.trim()}` : "";
  const division = divisionName.trim();
  return division ? `Withdraw${entry} from the ${division} queue` : `Withdraw${entry} from the queue`;
}

/** Withdraw on the session page: opens the withdraw confirm for one of the caller's entries. */
export default function WithdrawButton({
  checkin,
  onClick,
  className,
}: {
  /** The entry it withdraws, named in the button's label. */
  checkin: Pick<ApiMyCheckin, "entityLabel" | "divisionName">;
  onClick: () => void;
  className?: string;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      aria-label={withdrawLabel(checkin)}
      className={cn(
        "h-7 border-destructive/50 text-destructive hover:bg-destructive-strong hover:text-destructive-foreground",
        className
      )}
      onClick={onClick}
    >
      Withdraw
    </Button>
  );
}

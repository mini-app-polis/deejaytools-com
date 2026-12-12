import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Withdraw on the session page: opens the withdraw confirm for one of the caller's entries. */
export default function WithdrawButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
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

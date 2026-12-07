import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * What re-importing a list will do, before it is applied: the API's
 * reconcile plan (api-deejaytools' shared reconcile engine) as the person
 * importing reads it. Shared by every import that reconciles a whole list
 * against the one stored: the registration list now, a DJ's song list later.
 *
 * A rename keeps the stored item, with everything attached to it, under its
 * new name. The person can turn any proposed rename into a remove and an add
 * ("Not the same"), and back; the caller re-plans with the new split.
 */

/** One item as the plan shows it: a line of text, and an optional detail. */
export interface PlanLine {
  text: string;
  detail?: string;
}

export interface PlanRename {
  /** The stored item's id: what a split names. */
  id: string;
  from: PlanLine;
  to: PlanLine;
  /** Another item was as close a match: worth a look. */
  ambiguous: boolean;
}

export interface PlanRemove extends PlanLine {
  id: string;
}

export interface ReconcilePlanViewProps {
  counts: { kept: number; moved?: number; renamed: number; added: number; removed: number };
  /** Kept, but somewhere else in the list: for a list with such places. */
  moved?: readonly PlanRename[];
  renamed: readonly PlanRename[];
  added: readonly PlanLine[];
  removed: readonly PlanRemove[];
  /** Stored ids whose rename the person turned into a remove and an add. */
  split: ReadonlySet<string>;
  /** Turn a rename into a remove and an add, or back. */
  onToggleSplit: (id: string) => void;
  /** What the list holds, for headings: "entries", "songs". */
  noun?: string;
  disabled?: boolean;
}

export function ReconcilePlanView({
  counts,
  moved = [],
  renamed,
  added,
  removed,
  split,
  onToggleSplit,
  noun = "entries",
  disabled = false,
}: ReconcilePlanViewProps) {
  // Splits the person made stay listed, so they can be undone.
  const splitRenames = removed.filter((r) => split.has(r.id));
  const plainRemoved = removed.filter((r) => !split.has(r.id));
  const nothing = (counts.moved ?? 0) + counts.renamed + counts.added + counts.removed === 0;

  return (
    <div className="space-y-4" aria-label="Changes this import will make">
      <p className="text-sm">
        <strong>{counts.kept}</strong> {noun} unchanged ·{" "}
        {counts.moved ? (
          <>
            <strong>{counts.moved}</strong> moved ·{" "}
          </>
        ) : null}
        <strong>{counts.renamed}</strong> renamed ·{" "}
        <strong>{counts.added}</strong> added · <strong>{counts.removed}</strong> removed
      </p>
      {nothing && <p className="text-sm text-muted-foreground">Nothing changes: the list already matches.</p>}

      {moved.length > 0 && (
        <section className="space-y-1">
          <h3 className="text-sm font-semibold">Moved</h3>
          <ul className="list-disc pl-5 text-sm">
            {moved.map((m) => (
              <li key={m.id}>
                {m.to.text}
                <span className="text-muted-foreground"> — was {m.from.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {renamed.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Renamed — kept, with their marks, under the new name</h3>
          <ul className="space-y-2">
            {renamed.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
                <span>
                  <span className="text-muted-foreground line-through">{r.from.text}</span>
                  {" → "}
                  <span>{r.to.text}</span>
                  {r.ambiguous && (
                    <Badge variant="outline" className="ml-2">
                      check this one
                    </Badge>
                  )}
                </span>
                <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onToggleSplit(r.id)}>
                  Not the same
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {splitRenames.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Not renames — removed and added instead</h3>
          <ul className="space-y-2">
            {splitRenames.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
                <span>{r.text}</span>
                <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onToggleSplit(r.id)}>
                  Same after all
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {added.length > 0 && (
        <section className="space-y-1">
          <h3 className="text-sm font-semibold">Added</h3>
          <ul className="list-disc pl-5 text-sm">
            {added.map((a, i) => (
              <li key={`${a.text}-${i}`}>{a.text}</li>
            ))}
          </ul>
        </section>
      )}

      {plainRemoved.length > 0 && (
        <section className="space-y-1">
          <h3 className="text-sm font-semibold text-destructive">Removed</h3>
          <ul className="list-disc pl-5 text-sm">
            {plainRemoved.map((r) => (
              <li key={r.id}>
                {r.text}
                {r.detail && <span className="text-muted-foreground"> — {r.detail}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

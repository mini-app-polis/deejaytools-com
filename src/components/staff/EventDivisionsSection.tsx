import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation } from "@/api/queries";
import QueryError from "@/components/QueryError";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useDivisions } from "@/hooks/useDivisions";
import { useEventDivisions } from "@/hooks/useEventDivisions";
import { FIELD_INPUT_CLASS, FIELD_LABEL_CLASS } from "@/lib/formFields";
import { cn } from "@/lib/utils";
import { DIVISION_NAME_MAX, OTHER_DIVISION, type ApiEvent } from "@/schemas";

/**
 * The divisions an event runs (api-deejaytools ADR-0018), for its event
 * managers and admins: tick the shared divisions it accepts submissions for,
 * add its own, and save. The list is what dancers see when they submit to the
 * event and check in, and what its sessions pick from. Other is always
 * offered, last, and is not chosen here. Nothing ticked and nothing added: the
 * event runs the whole shared list.
 *
 * The API refuses to take away a division the event's entries, sessions,
 * check-ins or runs still use, and says which; that message is shown as is.
 */
export default function EventDivisionsSection({ event }: { event: ApiEvent }) {
  const sharedList = useDivisions();
  const current = useEventDivisions(event.id);
  const save = useEndpointMutation(endpoints.events.setDivisions, {
    invalidates: [endpoints.events.divisions],
  });

  const [shared, setShared] = useState<string[]>([]);
  const [own, setOwn] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  // Start from what is saved, and again after each save.
  const savedKey = `${current.chosen}|${current.shared.join("\u0000")}|${current.own.join("\u0000")}`;
  useEffect(() => {
    if (current.loading || current.error) return;
    setShared(current.chosen ? [...current.shared] : []);
    setOwn([...current.own]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- savedKey stands for the saved list
  }, [savedKey, current.loading, current.error]);

  const choosable = useMemo(
    () =>
      sharedList.groups
        .map((group) => group.filter((d) => d !== OTHER_DIVISION))
        .filter((group) => group.length > 0),
    [sharedList.groups]
  );
  const taken = useMemo(
    () => new Set([...sharedList.divisions, ...own].map((d) => d.toLowerCase())),
    [sharedList.divisions, own]
  );

  if (current.loading || sharedList.loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Divisions</CardTitle>
        </CardHeader>
        <CardContent>
          <Skeleton className="h-24 w-full" />
        </CardContent>
      </Card>
    );
  }
  const loadError = current.error ?? sharedList.error;
  if (loadError) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Divisions</CardTitle>
        </CardHeader>
        <CardContent>
          <QueryError
            what="the divisions"
            error={new Error(loadError)}
            onRetry={() => {
              current.retry();
              sharedList.retry();
            }}
          />
        </CardContent>
      </Card>
    );
  }

  const toggle = (division: string) =>
    setShared((prev) => (prev.includes(division) ? prev.filter((d) => d !== division) : [...prev, division]));

  const trimmedDraft = draft.trim();
  const draftProblem = !trimmedDraft
    ? null
    : trimmedDraft.length > DIVISION_NAME_MAX
      ? `At most ${DIVISION_NAME_MAX} characters.`
      : taken.has(trimmedDraft.toLowerCase())
        ? "That division is already on the list."
        : null;

  const addOwn = () => {
    if (!trimmedDraft || draftProblem) return;
    setOwn((prev) => [...prev, trimmedDraft]);
    setDraft("");
  };

  const persist = async (body: { shared: string[]; own: string[] }) => {
    setSaving(true);
    try {
      await save.mutateAsync({ params: { id: event.id }, body });
      toast.success("Divisions saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save divisions");
    } finally {
      setSaving(false);
    }
  };

  const nothingChosen = shared.length === 0 && own.length === 0;

  return (
    <Card role="region" aria-label="Divisions">
      <CardHeader>
        <CardTitle>Divisions</CardTitle>
        <CardDescription>
          The divisions dancers can submit to and check in for at this event, and that its sessions
          run. Tick the ones you&apos;re running and add any of your own.{" "}
          <strong className="text-foreground">{OTHER_DIVISION}</strong> is always offered last: dancers
          who choose it type their division.
          {!current.chosen && " This event runs every division until you choose."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <fieldset className="space-y-2" disabled={saving}>
          <legend className={FIELD_LABEL_CLASS}>Divisions from the shared list</legend>
          {choosable.map((group) => (
            <div key={group.join("|")} className="flex flex-wrap gap-2" translate="no">
              {group.map((division) => {
                const on = shared.includes(division);
                return (
                  <button
                    key={division}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(division)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                      on
                        ? "border-primary bg-primary/10 text-primary font-medium"
                        : "border-input text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {division}
                  </button>
                );
              })}
            </div>
          ))}
        </fieldset>

        <fieldset className="space-y-2" disabled={saving}>
          <legend className={FIELD_LABEL_CLASS}>This event&apos;s own divisions</legend>
          {own.length === 0 ? (
            <p className="text-sm text-muted-foreground">None yet.</p>
          ) : (
            <ul className="flex flex-wrap gap-2" translate="no">
              {own.map((division) => (
                <li
                  key={division}
                  className="flex items-center gap-1 rounded-full border border-primary bg-primary/10 pl-3 pr-1 py-1 text-sm text-primary"
                >
                  {division}
                  <button
                    type="button"
                    aria-label={`Remove ${division}`}
                    onClick={() => setOwn((prev) => prev.filter((d) => d !== division))}
                    className="rounded-full px-1.5 text-muted-foreground hover:text-foreground"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex max-w-lg items-start gap-2">
            <div className="flex-1">
              <label htmlFor="own-division" className="sr-only">
                New division
              </label>
              <input
                id="own-division"
                className={FIELD_INPUT_CLASS}
                value={draft}
                placeholder="e.g. Pro Showcase"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addOwn();
                  }
                }}
                aria-invalid={draftProblem ? true : undefined}
                aria-describedby={draftProblem ? "own-division-problem" : undefined}
              />
              {draftProblem && (
                <p id="own-division-problem" className="mt-1 text-sm text-destructive">
                  {draftProblem}
                </p>
              )}
            </div>
            <Button type="button" variant="outline" onClick={addOwn} disabled={!trimmedDraft || !!draftProblem}>
              Add
            </Button>
          </div>
        </fieldset>

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => void persist({ shared, own })} disabled={saving || nothingChosen}>
            {saving ? "Saving…" : "Save divisions"}
          </Button>
          {current.chosen && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void persist({ shared: [], own: [] })}
              disabled={saving}
            >
              Use every division
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

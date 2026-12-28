import { useMemo, useState } from "react";
import { toast } from "sonner";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import { ReconcilePlanView } from "@/components/import/ReconcilePlanView";
import QueryError from "@/components/QueryError";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChoiceGroup } from "@/components/ui/choice-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useCanChangeOnEvent } from "@/hooks/useCanChangeOnEvent";
import { useEventDivisions } from "@/hooks/useEventDivisions";
import {
  likelyOnFile,
  PROAM_EITHER,
  NEEDS_ATTENTION,
  parseRegistrationPaste,
  reconcileRegistrations,
  registrationLines,
  registrationName,
  reminderRecipients,
  sameLabel,
  type ReconciledRegistration,
  type RegistrationStatus,
  type ReminderRecipient,
} from "@/lib/eventRegistrations";
import { REGISTRATION_EDITOR_ROLES } from "@/lib/eventRoles";
import { FIELD_INPUT_CLASS, FIELD_LABEL_CLASS } from "@/lib/formFields";
import { classicRoundLabel } from "@/lib/submissionRounds";
import { useUrlSelections } from "@/hooks/useUrlSelections";
import { cn } from "@/lib/utils";
import {
  isOpenEvent,
  type ApiAdminEventSongSubmission,
  type ApiEvent,
  type ApiRegistrationPlan,
  type ApiSongOnFile,
} from "@/schemas";

const NO_LINK = "__none__";

/** "on-file": entries with no music in that likely have a song on file (admin page only). */
type Filter = "attention" | "all" | "on-file" | RegistrationStatus;
const FILTERS = ["show"] as const;
/** Whether an import adds to the list or replaces it. */
type ImportMode = "add" | "replace";

const STATUS_LABELS: Record<RegistrationStatus, string> = {
  missing: "Missing",
  possible: "Possible match",
  "missing-round": "Missing a round",
  submitted: "Submitted",
  handled: "Handled",
  scratched: "Scratched",
};

const STATUS_ORDER: readonly RegistrationStatus[] = ["missing", "possible", "missing-round", "submitted", "handled", "scratched"];

function statusBadge(r: ReconciledRegistration) {
  const label =
    r.status === "missing-round" && r.missingRound
      ? `Missing ${r.missingRound}`
      : STATUS_LABELS[r.status];
  switch (r.status) {
    case "missing":
      return <Badge variant="destructive">{label}</Badge>;
    case "possible":
    case "missing-round":
      return <Badge variant="outline" className="border-amber-400 text-amber-300">{label}</Badge>;
    case "submitted":
      return <Badge variant="default">{label}</Badge>;
    default:
      return <Badge variant="secondary">{label}</Badge>;
  }
}

/** A song on file as one line: its label, how it matched, and where it already went this season. */
function songOnFileLine(s: ApiSongOnFile): string {
  const where = s.submitted_this_season.length > 0 ? `, sent to ${s.submitted_this_season.join(", ")}` : "";
  return `${s.song_label} (${s.match === "strong" ? "same names" : "close names"}${where})`;
}

function submissionLine(s: ApiAdminEventSongSubmission, roundsSplit: boolean): string {
  const round = classicRoundLabel(s, roundsSplit);
  return [s.song_label, round ? `(${round})` : null].filter(Boolean).join(" ");
}

/**
 * One event's registration list against the songs submitted to it, so whoever
 * keeps the list sees who is still missing music: the admin Registrations
 * page, and the Registrations tab of the event's staff portals. Matching is
 * by name; an entry the match misses can be linked to a submission by hand,
 * marked handled elsewhere, or scratched (withdrawn from competing: their
 * songs stay submitted, hidden from the event page), and those marks survive
 * a re-import. Entries can be added from a paste, without touching the
 * rest of the list, and removed one at a time.
 *
 * Reads and writes the event-scoped /v1/events/:id/registrations routes,
 * which an admin may call on any event and the event's coordinator and
 * event manager on theirs; its DJ and Routines read the list but do not change it. An
 * entry's note is the admin's: `showNotes` shows and edits it.
 *
 * `showSongsOnFile` (the admin page only, never a staff portal or an admin
 * viewing as a staff role) marks entries with no music in that look like
 * they have a song in deejaytools already, with the candidate songs: a song
 * someone has not submitted is theirs, not the event's. There the admin can
 * also email those dancers to submit it, once they have seen who gets one.
 */
export default function RegistrationsPanel({
  event,
  showNotes,
  showSongsOnFile = false,
}: {
  event: ApiEvent;
  showNotes: boolean;
  showSongsOnFile?: boolean;
}) {
  const roundsSplit = isOpenEvent(event.name);
  const registrationsQuery = useEndpointQuery(endpoints.events.registrations, { params: { id: event.id } });
  const submissionsQuery = useEndpointQuery(endpoints.events.songSubmissions, { params: { id: event.id } });
  const songsOnFileQuery = useEndpointQuery(endpoints.admin.registrationSongsOnFile, {
    params: { eventId: event.id },
    enabled: showSongsOnFile,
  });
  // In the event's own order (ADR-0018 in api-deejaytools).
  const { divisions } = useEventDivisions(event.id);
  const canChange = useCanChangeOnEvent(event.id, REGISTRATION_EDITOR_ROLES);

  const registrations = registrationsQuery.data ?? null;
  const submissions = submissionsQuery.data ?? null;
  const reconciled = useMemo(
    () =>
      registrations && submissions
        ? reconcileRegistrations(registrations, submissions, divisions, roundsSplit)
        : null,
    [registrations, submissions, divisions, roundsSplit]
  );

  const songsOnFile = useMemo(
    () => likelyOnFile(reconciled?.rows ?? [], showSongsOnFile ? (songsOnFileQuery.data ?? []) : []),
    [reconciled, showSongsOnFile, songsOnFileQuery.data]
  );
  const reminders = useMemo(
    () => reminderRecipients(reconciled?.rows ?? [], showSongsOnFile ? (songsOnFileQuery.data ?? []) : []),
    [reconciled, showSongsOnFile, songsOnFileQuery.data]
  );
  const remindedAt = useMemo(
    () => new Map((songsOnFileQuery.data ?? []).map((r) => [r.registration_id, r.reminded_at])),
    [songsOnFileQuery.data]
  );

  const [{ show }, setShow] = useUrlSelections(FILTERS);
  const filters: readonly Filter[] = ["all", ...STATUS_ORDER, ...(showSongsOnFile ? (["on-file"] as const) : [])];
  const filter: Filter = filters.find((f) => f === show) ?? "attention";
  const [importing, setImporting] = useState(false);
  const [reminding, setReminding] = useState(false);
  const [editing, setEditing] = useState<ReconciledRegistration | null>(null);

  const counts = useMemo(() => {
    const c: Record<RegistrationStatus, number> = {
      missing: 0,
      possible: 0,
      "missing-round": 0,
      submitted: 0,
      handled: 0,
      scratched: 0,
    };
    for (const r of reconciled?.rows ?? []) c[r.status]++;
    return c;
  }, [reconciled]);
  const attention = NEEDS_ATTENTION.reduce((n, s) => n + counts[s], 0);

  const visible = useMemo(() => {
    const rows = reconciled?.rows ?? [];
    if (filter === "all") return rows;
    if (filter === "attention") return rows.filter((r) => NEEDS_ATTENTION.includes(r.status));
    if (filter === "on-file") return rows.filter((r) => songsOnFile.has(r.entry.id));
    return rows.filter((r) => r.status === filter);
  }, [reconciled, filter, songsOnFile]);

  // Grouped under the registration's own division names, in list order.
  const groups = useMemo(() => {
    const all = new Map<string, ReconciledRegistration[]>();
    for (const r of reconciled?.rows ?? []) {
      const list = all.get(r.entry.division) ?? [];
      list.push(r);
      all.set(r.entry.division, list);
    }
    const shown = new Set(visible.map((r) => r.entry.id));
    return [...all.entries()]
      .map(([division, rows]) => ({
        division,
        total: rows.length,
        attention: rows.filter((r) => NEEDS_ATTENTION.includes(r.status)).length,
        rows: rows.filter((r) => shown.has(r.entry.id)),
      }))
      .filter((g) => g.rows.length > 0);
  }, [reconciled, visible]);

  const copyVisible = async () => {
    try {
      await navigator.clipboard.writeText(registrationLines(visible));
      toast.success(`Copied ${visible.length} entr${visible.length === 1 ? "y" : "ies"}`);
    } catch {
      toast.error("Could not copy to the clipboard");
    }
  };

  const loadError = registrationsQuery.error ?? submissionsQuery.error;
  const fetching = registrationsQuery.isFetching || submissionsQuery.isFetching;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {canChange && (
          <Button variant="outline" size="sm" onClick={() => setImporting(true)}>
            {registrations && registrations.length > 0 ? "Import entries" : "Import list"}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={fetching}
          onClick={() => {
            void registrationsQuery.refetch();
            void submissionsQuery.refetch();
            if (showSongsOnFile) void songsOnFileQuery.refetch();
          }}
        >
          {fetching ? "Refreshing…" : "Refresh"}
        </Button>
      </div>

      {loadError && !reconciled ? (
        <QueryError
          what="the registrations"
          error={loadError}
          onRetry={() => {
            void registrationsQuery.refetch();
            void submissionsQuery.refetch();
          }}
        />
      ) : !reconciled ? (
        <Skeleton className="h-32 w-full" />
      ) : reconciled.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No registration list for {event.name}.{" "}
          {canChange
            ? "Import one to see who is missing music; events without one need nothing here."
            : "The coordinator or event manager imports it."}
        </p>
      ) : (
        <>
          <p className="text-sm">
            <span className="font-semibold">{attention}</span> of {reconciled.rows.length} entries need attention ·{" "}
            {songsOnFile.size > 0 && (
              <>
                <span className="text-sky-300">{songsOnFile.size} likely on file</span> ·{" "}
              </>
            )}
            {submissions?.length ?? 0} songs submitted
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <ChoiceGroup<Filter>
              ariaLabel="Show"
              options={[
                { value: "attention", label: `Needs attention (${attention})` },
                ...(showSongsOnFile
                  ? [{ value: "on-file" as const, label: `Likely on file (${songsOnFile.size})` }]
                  : []),
                ...STATUS_ORDER.map((s) => ({ value: s, label: `${STATUS_LABELS[s]} (${counts[s]})` })),
                { value: "all", label: `All (${reconciled.rows.length})` },
              ]}
              value={filter}
              onChange={(f) => setShow({ show: f === "attention" ? "" : f })}
            />
            <Button variant="outline" size="sm" disabled={visible.length === 0} onClick={() => void copyVisible()}>
              Copy shown
            </Button>
            {songsOnFile.size > 0 && event.status !== "completed" && (
              <Button variant="outline" size="sm" disabled={reminders.length === 0} onClick={() => setReminding(true)}>
                {reminders.length > 0 ? `Send reminders (${reminders.length})` : "No reminders to send"}
              </Button>
            )}
          </div>

          {(filter === "attention" || filter === "all") && reconciled.unregistered.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold tracking-wide uppercase text-muted-foreground">
                Submitted but not on the list{" "}
                <span className="text-xs font-normal normal-case">{reconciled.unregistered.length}</span>
              </h3>
              {reconciled.unregistered.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 sm:gap-4 rounded-lg bg-white/[0.06] px-4 py-3 text-sm"
                >
                  <span className="font-medium min-w-0 truncate">{s.partnership_label}</span>
                  <span className="text-muted-foreground sm:text-right break-all">
                    {s.division ?? "No division"} · {submissionLine(s, roundsSplit)}
                  </span>
                </div>
              ))}
            </section>
          )}

          {groups.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to show for this filter.</p>
          ) : (
            groups.map((g) => (
              <section key={g.division} className="space-y-2">
                <h3 className="text-sm font-semibold tracking-wide uppercase text-muted-foreground">
                  {g.division}{" "}
                  <span className="text-xs font-normal normal-case">
                    {g.attention} of {g.total} need attention
                  </span>
                </h3>
                {g.rows.map((r) => {
                  const onFile = songsOnFile.get(r.entry.id) ?? [];
                  const reminded = onFile.length > 0 ? remindedAt.get(r.entry.id) : null;
                  return (
                  <div
                    key={r.entry.id}
                    className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 rounded-lg bg-white/[0.06] px-4 py-3 text-sm"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn("font-medium", r.status === "scratched" && "line-through text-muted-foreground")}>
                          {registrationName(r.entry)}
                        </span>
                        {statusBadge(r)}
                        {r.entry.linked_label && <Badge variant="outline">Linked</Badge>}
                        {onFile.length > 0 && (
                          <Badge variant="outline" className="border-sky-400 text-sky-300">
                            Likely has music on file
                          </Badge>
                        )}
                      </div>
                      {onFile.length > 0 && (
                        <ul className="text-xs text-muted-foreground break-all" aria-label="Songs on file">
                          {onFile.map((s) => (
                            <li key={s.song_id}>{songOnFileLine(s)}</li>
                          ))}
                        </ul>
                      )}
                      {reminded && (
                        <p className="text-xs text-muted-foreground">
                          Reminder emailed {new Date(reminded).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                        </p>
                      )}
                      {r.matches.map((s) => (
                        <p key={s.id} className="text-muted-foreground break-all">
                          {submissionLine(s, roundsSplit)}
                          {r.entry.hidden_submission_ids.includes(s.id) && (
                            <span className="block text-xs">Hidden from the event page</span>
                          )}
                        </p>
                      ))}
                      {r.status === "scratched" &&
                        r.matches.some((s) => !r.entry.hidden_submission_ids.includes(s.id)) && (
                          <p className="text-xs text-amber-300">
                            A song is still listed on the event page: open Edit and save to hide it.
                          </p>
                        )}
                      {r.candidates.length > 0 && (
                        <p className="text-muted-foreground break-all">
                          Looks like: {r.candidates.map((s) => `${s.partnership_label} (${s.division ?? "no division"})`).join("; ")}
                        </p>
                      )}
                      {showNotes && r.entry.note && (
                        <p className="text-xs italic text-muted-foreground">{r.entry.note}</p>
                      )}
                      {!r.division && (
                        <p className="text-xs text-muted-foreground">Division not recognised: matched in any division.</p>
                      )}
                      {r.division === PROAM_EITHER && (
                        <p className="text-xs text-muted-foreground">
                          Lead or follow not given: matched in either ProAm division.
                        </p>
                      )}
                    </div>
                    {canChange && (
                      <Button variant="outline" size="sm" className="shrink-0" onClick={() => setEditing(r)}>
                        Edit
                      </Button>
                    )}
                  </div>
                  );
                })}
              </section>
            ))
          )}
        </>
      )}

      {importing && (
        <ImportDialog
          event={event}
          hasList={(registrations?.length ?? 0) > 0}
          showNotes={showNotes}
          onClose={() => setImporting(false)}
        />
      )}
      {reminding && <RemindersDialog event={event} recipients={reminders} onClose={() => setReminding(false)} />}
      {editing && submissions && (
        <EditDialog
          eventId={event.id}
          row={editing}
          submissions={submissions}
          showNotes={showNotes}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** Who the reminder emails go to, for the admin to confirm before any is sent. */
function RemindersDialog({
  event,
  recipients,
  onClose,
}: {
  event: ApiEvent;
  recipients: readonly ReminderRecipient[];
  onClose: () => void;
}) {
  const send = useEndpointMutation(endpoints.admin.sendReminderEmails, {
    invalidates: [endpoints.admin.registrationSongsOnFile],
  });
  const n = recipients.length;

  const submit = async () => {
    try {
      const { emailed } = await send.mutateAsync({
        params: { eventId: event.id },
        body: { registration_ids: recipients.flatMap((p) => p.entries.map((r) => r.entry.id)) },
      });
      toast.success(emailed === 0 ? "Nobody was due a reminder" : `Emailed ${emailed} dancer${emailed === 1 ? "" : "s"}`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send the reminders");
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Send reminders · {event.name}</DialogTitle>
          <DialogDescription>
            Each person below gets one email saying no song has been submitted for their entries, with a link to submit
            one. Anyone reminded in the last 24 hours is left out.
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-[50vh] space-y-2 overflow-y-auto text-sm" aria-label="Recipients">
          {recipients.map((p) => (
            <li key={p.email} className="rounded-lg bg-white/[0.06] px-4 py-3">
              <span className="font-medium">{p.name || p.email}</span>{" "}
              {p.name && <span className="text-muted-foreground break-all">{p.email}</span>}
              {p.entries.map((r) => (
                <span key={r.entry.id} className="block text-xs text-muted-foreground">
                  {registrationText(r.entry)}
                </span>
              ))}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={n === 0 || send.isPending} onClick={() => void submit()}>
            {send.isPending ? "Sending…" : `Send ${n} email${n === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ImportDialog({
  event,
  hasList,
  showNotes,
  onClose,
}: {
  event: ApiEvent;
  hasList: boolean;
  showNotes: boolean;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  // With a list in place, adding is the default: replacing deletes the
  // entries the paste leaves out, and their marks with them.
  const [mode, setMode] = useState<ImportMode>(hasList ? "add" : "replace");
  // Replacing a list is reviewed first: the plan the API would carry out.
  const [plan, setPlan] = useState<ApiRegistrationPlan | null>(null);
  const [split, setSplit] = useState<ReadonlySet<string>>(new Set());
  const parsed = useMemo(() => parseRegistrationPaste(text), [text]);
  const divisionCount = useMemo(() => new Set(parsed.entries.map((e) => e.division)).size, [parsed]);
  const importList = useEndpointMutation(endpoints.events.importRegistrations, {
    invalidates: [endpoints.events.registrations],
  });
  const appendList = useEndpointMutation(endpoints.events.appendRegistrations, {
    invalidates: [endpoints.events.registrations],
  });
  const previewList = useEndpointMutation(endpoints.events.previewRegistrations);
  const pending = importList.isPending || appendList.isPending || previewList.isPending;
  const n = parsed.entries.length;
  const reviews = mode === "replace" && hasList;

  const review = async (nextSplit: ReadonlySet<string>) => {
    try {
      const next = await previewList.mutateAsync({
        params: { id: event.id },
        body: { entries: parsed.entries, split: [...nextSplit] },
      });
      setSplit(nextSplit);
      setPlan(next);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not check the changes");
    }
  };

  const toggleSplit = (id: string) => {
    const next = new Set(split);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    void review(next);
  };

  const submit = async () => {
    try {
      if (mode === "add") {
        const { added, skipped } = await appendList.mutateAsync({
          params: { id: event.id },
          body: { entries: parsed.entries },
        });
        toast.success(
          `Added ${added} entr${added === 1 ? "y" : "ies"} to ${event.name}` +
            (skipped > 0 ? ` · ${skipped} already on the list` : "")
        );
      } else {
        const body = plan
          ? { entries: parsed.entries, fingerprint: plan.fingerprint, split: [...split] }
          : { entries: parsed.entries };
        const rows = await importList.mutateAsync({ params: { id: event.id }, body });
        toast.success(`Imported ${rows.length} entries for ${event.name}`);
      }
      onClose();
    } catch (err) {
      if ((err as { status?: number } | null)?.status === 409) {
        // Someone changed the list since the review: show the plan again.
        toast.error("The list changed since you reviewed it. Here are the changes as they are now.");
        await review(split);
        return;
      }
      toast.error(err instanceof Error ? err.message : "Import failed");
    }
  };

  const changeText = (value: string) => {
    setText(value);
    setPlan(null);
    setSplit(new Set());
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import registrations · {event.name}</DialogTitle>
          <DialogDescription>
            Copy your registration sheet&apos;s rows and paste them here, with a header row that names the columns
            Division, Leader and Follower (or Dancer 1 and Dancer 2), in any order. Other columns are ignored. Without
            a header row, the first three columns are read as division, leader and follower.
          </DialogDescription>
        </DialogHeader>
        {plan ? (
          <div className="max-h-[60vh] overflow-y-auto">
            <ReconcilePlanView
              counts={plan.counts}
              renamed={plan.renamed.map((r) => ({
                id: r.id,
                from: { text: registrationText(r.from) },
                to: { text: registrationText(r.to) },
                ambiguous: r.ambiguous,
              }))}
              added={plan.added.map((a) => ({ text: registrationText(a) }))}
              removed={plan.removed.map((r) => ({
                id: r.id,
                text: registrationText(r),
                detail: removedMarks(r),
              }))}
              split={split}
              onToggleSplit={toggleSplit}
              disabled={pending}
            />
          </div>
        ) : (
          <>
            {hasList && (
              <div className="space-y-2">
                <ChoiceGroup<ImportMode>
                  ariaLabel="Import as"
                  options={[
                    { value: "add", label: "Add to list" },
                    { value: "replace", label: "Replace list" },
                  ]}
                  value={mode}
                  onChange={setMode}
                />
                <p className="text-sm text-muted-foreground">
                  {mode === "add"
                    ? "Adds the entries not already on the list at its end, in the paste's order. Nothing on the list is removed or changed."
                    : `Replaces the current list with the paste. You'll see what changes before anything is saved: entries left out are removed, corrected names are renamed and keep their links, handled and scratched marks${showNotes ? " and notes" : ""}.`}
                </p>
              </div>
            )}
            <div className="space-y-2">
              <label htmlFor="registrations-paste" className={FIELD_LABEL_CLASS}>
                Registration rows
              </label>
              <textarea
                id="registrations-paste"
                className={cn(FIELD_INPUT_CLASS, "h-64 font-mono text-xs")}
                value={text}
                onChange={(e) => changeText(e.target.value)}
                spellCheck={false}
              />
              <p className="text-sm text-muted-foreground">
                {parsed.entries.length} entr{parsed.entries.length === 1 ? "y" : "ies"} in {divisionCount} division
                {divisionCount === 1 ? "" : "s"}
                {parsed.skipped > 0 && ` · ${parsed.skipped} other line${parsed.skipped === 1 ? "" : "s"} skipped`}
              </p>
              {parsed.entries.length > 0 && (
                <p className="text-sm text-muted-foreground">
                  The first one reads: {registrationText({ dancer_2: null, ...parsed.entries[0] })}
                </p>
              )}
            </div>
          </>
        )}
        <DialogFooter>
          {plan ? (
            <Button variant="outline" disabled={pending} onClick={() => setPlan(null)}>
              Back
            </Button>
          ) : (
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
          )}
          {reviews && !plan ? (
            <Button disabled={n === 0 || pending} onClick={() => void review(split)}>
              {previewList.isPending ? "Checking…" : "Review changes"}
            </Button>
          ) : (
            <Button disabled={n === 0 || pending} onClick={() => void submit()}>
              {pending
                ? "Importing…"
                : mode === "add"
                  ? `Add ${n}`
                  : plan
                    ? "Apply changes"
                    : `Import ${n}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** An entry as one line: "Ada Lovelace & Bob Jones (Classic)". */
export function registrationText(e: { division: string; dancer_1: string; dancer_2: string | null }): string {
  return `${e.dancer_1}${e.dancer_2 ? ` & ${e.dancer_2}` : ""} (${e.division})`;
}

/** What goes with a removed entry: its link, marks and hidden songs. */
export function removedMarks(e: ApiRegistrationPlan["removed"][number]): string | undefined {
  const parts: string[] = [];
  if (e.linked_label) parts.push(`linked to ${e.linked_label}`);
  if (e.handled) parts.push("handled");
  if (e.scratched) parts.push("scratched");
  if (e.hidden_submission_count > 0) {
    parts.push(`${e.hidden_submission_count} hidden song${e.hidden_submission_count === 1 ? "" : "s"} shown again`);
  }
  return parts.length > 0 ? parts.join(", ") : undefined;
}

function EditDialog({
  eventId,
  row,
  submissions,
  showNotes,
  onClose,
}: {
  eventId: string;
  row: ReconciledRegistration;
  submissions: readonly ApiAdminEventSongSubmission[];
  /** Admins only: the entry's note, which the API keeps from everyone else. */
  showNotes: boolean;
  onClose: () => void;
}) {
  const [linked, setLinked] = useState(row.entry.linked_label ?? NO_LINK);
  const [handled, setHandled] = useState(row.entry.handled);
  const [scratched, setScratched] = useState(row.entry.scratched);
  const [note, setNote] = useState(row.entry.note ?? "");
  const update = useEndpointMutation(endpoints.events.updateRegistration, {
    invalidates: [endpoints.events.registrations],
  });
  const remove = useEndpointMutation(endpoints.events.removeRegistration, {
    invalidates: [endpoints.events.registrations],
  });
  const [confirmRemove, setConfirmRemove] = useState(false);

  // Each partnership once, the entry's look-alikes first.
  const labels = useMemo(() => {
    const byLabel = new Map<string, Set<string>>();
    for (const s of submissions) {
      const set = byLabel.get(s.partnership_label) ?? new Set<string>();
      set.add(s.division ?? "no division");
      byLabel.set(s.partnership_label, set);
    }
    const first = new Set(row.candidates.map((s) => s.partnership_label));
    if (row.entry.linked_label) first.add(row.entry.linked_label);
    return [...byLabel.entries()]
      .map(([label, divs]) => ({ label, divisions: [...divs].join(", "), first: first.has(label) }))
      .sort((a, b) => Number(b.first) - Number(a.first) || a.label.localeCompare(b.label));
  }, [submissions, row]);
  // A link to a label no submission carries any more still shows, so it can be cleared.
  const staleLink = row.entry.linked_label && !labels.some((l) => l.label === row.entry.linked_label);

  // The songs a scratch hides: the chosen link's, else what the name match found.
  const hideIds = () => {
    if (linked !== NO_LINK) return submissions.filter((s) => sameLabel(s.partnership_label, linked)).map((s) => s.id);
    return row.entry.linked_label ? [] : row.matches.map((s) => s.id);
  };

  const save = async () => {
    try {
      await update.mutateAsync({
        params: { id: eventId, entryId: row.entry.id },
        body: {
          linked_label: linked === NO_LINK ? null : linked,
          handled,
          ...(showNotes ? { note: note.trim() || null } : {}),
          scratched,
          ...(scratched ? { hide_submission_ids: hideIds() } : {}),
        },
      });
      toast.success("Saved");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    }
  };

  const removeEntry = async () => {
    try {
      await remove.mutateAsync({ params: { id: eventId, entryId: row.entry.id } });
      toast.success(`Removed ${registrationName(row.entry)}`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Remove failed");
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{registrationName(row.entry)}</DialogTitle>
          <DialogDescription>{row.entry.division}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="registration-link">Linked submission</Label>
            <Select value={linked} onValueChange={setLinked}>
              <SelectTrigger id="registration-link">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_LINK}>None: match by name</SelectItem>
                {staleLink && row.entry.linked_label && (
                  <SelectItem value={row.entry.linked_label}>{row.entry.linked_label} (not submitted)</SelectItem>
                )}
                {labels.map((l) => (
                  <SelectItem key={l.label} value={l.label}>
                    {l.label} · {l.divisions}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              For names the automatic match misses. Every song with this partnership counts, in any division.
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
            <input type="checkbox" className="h-4 w-4" checked={handled} onChange={(e) => setHandled(e.target.checked)} />
            Handled elsewhere: needs no submission here
          </label>
          <div className="space-y-1">
            <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={scratched}
                onChange={(e) => setScratched(e.target.checked)}
              />
              Scratched: signed up, then withdrew from competing
            </label>
            <p className="text-xs text-muted-foreground">
              Their songs stay submitted to the event, but are hidden from its public event page.
            </p>
          </div>
          {showNotes && (
            <div className="space-y-1">
              <label htmlFor="registration-note" className={FIELD_LABEL_CLASS}>
                Note
              </label>
              <input
                id="registration-note"
                className={FIELD_INPUT_CLASS}
                value={note}
                maxLength={1000}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          )}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {confirmRemove ? (
            <Button variant="destructive" disabled={remove.isPending} onClick={() => void removeEntry()}>
              {remove.isPending ? "Removing…" : "Remove from the list"}
            </Button>
          ) : (
            <Button variant="ghost" className="text-destructive" onClick={() => setConfirmRemove(true)}>
              Remove…
            </Button>
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={update.isPending} onClick={() => void save()}>
              {update.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

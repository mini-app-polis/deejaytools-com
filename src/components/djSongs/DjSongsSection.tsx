import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import { ReconcilePlanView } from "@/components/import/ReconcilePlanView";
import QueryError from "@/components/QueryError";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MATCH_LEVEL_LABELS,
  groupByDivision,
  importEntries,
  planViewProps,
  rowsFromParsed,
  songText,
  strongestLevel,
  swapTitleAndArtist,
  type ImportRow,
} from "@/lib/djSongs";
import { FIELD_INPUT_CLASS } from "@/lib/formFields";
import { cn } from "@/lib/utils";
import type { ApiDjSongImportPlan, ApiEvent, ApiMyDjSong, ApiParsedDjSongs } from "@/schemas";

/**
 * My DJ songs (Music Reporting): the songs the caller plans to play at the
 * event, by division. A list comes in from their DJ software (an export or a
 * paste), is reviewed and fixed, then imported as that division's whole
 * list: importing again after changing the plan reconciles with what is
 * there. Each song shows whether another DJ at the event has it too, as that
 * song's text only: never who or for which division.
 */
export default function DjSongsSection({ event }: { event: ApiEvent }) {
  const mine = useEndpointQuery(endpoints.events.myDjSongs, { params: { id: event.id } });
  const songs = useMemo(() => mine.data ?? [], [mine.data]);
  const groups = useMemo(() => groupByDivision(songs), [songs]);
  const divisions = groups.map((g) => g.division);

  return (
    <div className="space-y-4">
      <ImportCard event={event} divisions={divisions} groups={groups} />
      <Card>
        <CardHeader>
          <CardTitle>My songs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {mine.error && !mine.data ? (
            <QueryError what="your songs" error={mine.error} onRetry={() => void mine.refetch()} />
          ) : mine.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : groups.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No songs yet. Import a list from your DJ software above, or add songs one at a time.
            </p>
          ) : (
            groups.map((g) => (
              <section key={g.division} className="space-y-2" aria-label={g.division}>
                <h3 className="font-semibold">
                  {g.division}
                  {g.level && <span className="text-muted-foreground"> · {g.level}</span>}
                  {g.contestType && <span className="text-muted-foreground"> · {g.contestType}</span>}
                  <span className="text-sm font-normal text-muted-foreground"> · {g.songs.length} songs</span>
                </h3>
                <ul className="divide-y rounded-md border">
                  {g.songs.map((s) => (
                    <SongRow key={s.id} event={event} song={s} />
                  ))}
                </ul>
              </section>
            ))
          )}
          <AddSongForm event={event} divisions={divisions} />
        </CardContent>
      </Card>
    </div>
  );
}

function SongRow({ event, song }: { event: ApiEvent; song: ApiMyDjSong }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(song.title);
  const [artist, setArtist] = useState(song.artist);
  const [remix, setRemix] = useState(song.remix);
  const update = useEndpointMutation(endpoints.events.updateDjSong, { invalidates: [endpoints.events.myDjSongs] });
  const remove = useEndpointMutation(endpoints.events.removeDjSong, { invalidates: [endpoints.events.myDjSongs] });
  const strongest = strongestLevel(song.matches.map((m) => m.level));

  const save = async () => {
    try {
      await update.mutateAsync({ params: { id: event.id, entryId: song.id }, body: { title, artist, remix } });
      setEditing(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    }
  };
  const drop = async () => {
    try {
      await remove.mutateAsync({ params: { id: event.id, entryId: song.id } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Remove failed");
    }
  };

  if (editing) {
    return (
      <li className="flex flex-wrap items-end gap-2 p-2">
        <Field label="Title" value={title} onChange={setTitle} />
        <Field label="Artist" value={artist} onChange={setArtist} />
        <Field label="Remix" value={remix} onChange={setRemix} />
        <Button size="sm" disabled={!title.trim() || update.isPending} onClick={() => void save()}>
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </li>
    );
  }
  return (
    <li className="space-y-1 p-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          {songText(song)}
          {strongest && (
            <Badge variant={strongest === "exact" ? "destructive" : "outline"} className="ml-2">
              Another DJ: {MATCH_LEVEL_LABELS[strongest].toLowerCase()}
            </Badge>
          )}
        </span>
        <span className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => void drop()}>
            Remove
          </Button>
        </span>
      </div>
      {song.matches.length > 0 && (
        <ul className="pl-4 text-xs text-muted-foreground" aria-label="Matches from other DJs">
          {song.matches.map((m, i) => (
            <li key={`${m.text}-${i}`}>
              {MATCH_LEVEL_LABELS[m.level]}: {m.text}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Field({
  label,
  value,
  onChange,
  list,
  hint,
  required,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  list?: string;
  /** What the field means, under it. */
  hint?: string;
  required?: boolean;
  className?: string;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className={cn("space-y-1", className)}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        list={list}
        required={required}
        aria-describedby={hint ? hintId : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

function AddSongForm({ event, divisions }: { event: ApiEvent; divisions: readonly string[] }) {
  // The first division on the list until the person names one.
  const [chosen, setDivision] = useState<string | null>(null);
  const division = chosen ?? divisions[0] ?? "";
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const add = useEndpointMutation(endpoints.events.addDjSong, { invalidates: [endpoints.events.myDjSongs] });
  const submit = async () => {
    try {
      await add.mutateAsync({ params: { id: event.id }, body: { division, title, artist } });
      setTitle("");
      setArtist("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Add failed");
    }
  };
  return (
    <div className="space-y-2 border-t pt-4">
      <h3 className="text-sm font-semibold">Add a song by hand</h3>
      <p className="text-xs text-muted-foreground">Division and song title are required.</p>
      <datalist id="dj-songs-divisions">
        {divisions.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Division" value={division} onChange={setDivision} list="dj-songs-divisions" />
        <Field label="Song title" value={title} onChange={setTitle} />
        <Field label="Song artist" value={artist} onChange={setArtist} />
        <Button disabled={!division.trim() || !title.trim() || add.isPending} onClick={() => void submit()}>
          Add
        </Button>
      </div>
    </div>
  );
}

type Step = "paste" | "review" | "plan";

function ImportCard({
  event,
  divisions,
  groups,
}: {
  event: ApiEvent;
  divisions: readonly string[];
  groups: ReturnType<typeof groupByDivision>;
}) {
  const [step, setStep] = useState<Step>("paste");
  const [text, setText] = useState("");
  const [filename, setFilename] = useState<string | null>(null);
  const [division, setDivision] = useState("");
  const [level, setLevel] = useState("");
  const [contestType, setContestType] = useState("");
  const [parsed, setParsed] = useState<ApiParsedDjSongs | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [plan, setPlan] = useState<ApiDjSongImportPlan | null>(null);
  const [split, setSplit] = useState<ReadonlySet<string>>(new Set());
  const parse = useEndpointMutation(endpoints.events.parseDjSongs);
  const preview = useEndpointMutation(endpoints.events.previewDjSongsImport);
  const apply = useEndpointMutation(endpoints.events.importDjSongs, { invalidates: [endpoints.events.myDjSongs] });
  const busy = parse.isPending || preview.isPending || apply.isPending;
  const entries = importEntries(rows);

  // Picking a division the caller already has fills in its level and contest type.
  const chooseDivision = (value: string) => {
    setDivision(value);
    const known = groups.find((g) => g.division.toLocaleLowerCase() === value.trim().toLocaleLowerCase());
    if (known) {
      setLevel(known.level ?? "");
      setContestType(known.contestType ?? "");
    }
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setText(await file.text());
    setFilename(file.name);
  };

  const read = async () => {
    try {
      const result = await parse.mutateAsync({
        params: { id: event.id },
        body: { text, ...(filename ? { filename } : {}) },
      });
      setParsed(result);
      setRows(rowsFromParsed(result));
      setStep("review");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read the list");
    }
  };

  const body = (nextSplit: ReadonlySet<string>) => ({
    division: division.trim(),
    // Blank, not null: the API takes an empty level or contest type as none.
    level: level.trim(),
    contest_type: contestType.trim(),
    entries,
    split: [...nextSplit],
  });

  const review = async (nextSplit: ReadonlySet<string>) => {
    try {
      const next = await preview.mutateAsync({ params: { id: event.id }, body: body(nextSplit) });
      setSplit(nextSplit);
      setPlan(next);
      setStep("plan");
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

  const confirm = async () => {
    if (!plan) return;
    try {
      await apply.mutateAsync({ params: { id: event.id }, body: { ...body(split), fingerprint: plan.fingerprint } });
      toast.success(`Imported ${entries.length} songs for ${division.trim()}`);
      reset();
    } catch (err) {
      if ((err as { status?: number } | null)?.status === 409) {
        toast.error("Your list changed since you reviewed it. Here are the changes as they are now.");
        await review(split);
        return;
      }
      toast.error(err instanceof Error ? err.message : "Import failed");
    }
  };

  const reset = () => {
    setStep("paste");
    setText("");
    setFilename(null);
    setParsed(null);
    setRows([]);
    setPlan(null);
    setSplit(new Set());
  };

  const setRow = (key: string, change: Partial<ImportRow>) =>
    setRows((current) => current.map((r) => (r.key === key ? { ...r, ...change } : r)));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import from your DJ software</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <datalist id="dj-songs-import-divisions">
          {divisions.map((d) => (
            <option key={d} value={d} />
          ))}
        </datalist>
        <div className="flex flex-wrap gap-4">
          <Field
            className="w-full sm:w-64"
            label="Division"
            value={division}
            onChange={chooseDivision}
            list="dj-songs-import-divisions"
            required
            hint="Required. What you're playing these songs for, such as Novice Jack & Jill. Each division has its own list."
          />
          <Field
            className="w-full sm:w-52"
            label="Level"
            value={level}
            onChange={setLevel}
            hint="Optional. The dancers' level, such as Novice or All-Star."
          />
          <Field
            className="w-full sm:w-52"
            label="Contest type"
            value={contestType}
            onChange={setContestType}
            hint="Optional. Such as Jack & Jill or Strictly."
          />
        </div>

        {step === "paste" && (
          <div className="space-y-2">
            <p className="text-muted-foreground">
              Export the playlist from your DJ software (VirtualDJ .m3u or .csv, any .m3u, a CSV with title and artist
              columns) or copy its rows and paste them. Importing a division again replaces its list: you&apos;ll see
              what changes first.
            </p>
            <Label htmlFor="dj-songs-file">Playlist file</Label>
            <Input
              id="dj-songs-file"
              type="file"
              accept=".m3u,.m3u8,.csv,.tsv,.txt"
              onChange={(e) => void readFile(e.target.files?.[0])}
            />
            <Label htmlFor="dj-songs-paste">Or paste the songs</Label>
            <textarea
              id="dj-songs-paste"
              className={cn(FIELD_INPUT_CLASS, "h-40 font-mono text-xs")}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setFilename(null);
              }}
              spellCheck={false}
            />
            <Button disabled={!text.trim() || busy} onClick={() => void read()}>
              {parse.isPending ? "Reading…" : "Read songs"}
            </Button>
          </div>
        )}

        {step === "review" && parsed && (
          <div className="space-y-3">
            <p>
              Read <strong>{entries.length}</strong> songs
              {parsed.skipped > 0 && ` · ${parsed.skipped} placeholders left out`}
              {parsed.unreadable.length > 0 && ` · ${parsed.unreadable.length} lines not read`}.
            </p>
            {parsed.notes.map((n) => (
              <p key={n} className="text-muted-foreground">
                {n}
              </p>
            ))}
            <p className="text-muted-foreground">
              Check the songs and fix any that were read wrong. Every song needs a title; artist and remix are optional.
              Untick Keep to leave a song out. If titles are under Artist and artists under Title, swap them.
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setRows((r) => swapTitleAndArtist(r))}>
                Swap title and artist
              </Button>
            </div>
            <div className="max-h-96 overflow-y-auto rounded-md border">
              <table className="w-full text-left text-xs">
                {/* Stays in view as the songs scroll: which column is which is what Swap is judged by. */}
                <thead className="sticky top-0 z-10 bg-card">
                  <tr className="border-b">
                    <th className="p-1">Title</th>
                    <th className="p-1">Artist</th>
                    <th className="p-1">Remix</th>
                    <th className="p-1">Keep</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key} className={cn("border-b", r.dropped && "opacity-50")}>
                      <td className="p-1">
                        <Input aria-label="Title" value={r.title} onChange={(e) => setRow(r.key, { title: e.target.value })} />
                      </td>
                      <td className="p-1">
                        <Input aria-label="Artist" value={r.artist} onChange={(e) => setRow(r.key, { artist: e.target.value })} />
                      </td>
                      <td className="p-1">
                        <Input aria-label="Remix" value={r.remix} onChange={(e) => setRow(r.key, { remix: e.target.value })} />
                      </td>
                      <td className="p-1 text-center">
                        <input
                          type="checkbox"
                          aria-label={`Keep ${r.title}`}
                          checked={!r.dropped}
                          onChange={(e) => setRow(r.key, { dropped: !e.target.checked })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {parsed.unreadable.length > 0 && (
              <div>
                <h3 className="font-semibold">Lines not read</h3>
                <p className="text-xs text-muted-foreground">
                  These are left out of the import. Headings such as &quot;Heat 1&quot; can be ignored; if one is a song,
                  add it by hand under My songs after importing.
                </p>
                <ul className="list-disc pl-5 text-xs text-muted-foreground">
                  {parsed.unreadable.map((u) => (
                    <li key={u.line}>
                      Line {u.line}: {u.text} — {u.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-muted-foreground">
              Next you&apos;ll see what changes in this division&apos;s list. Nothing is saved until you apply it.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={reset}>
                Start over
              </Button>
              <Button disabled={!division.trim() || busy} onClick={() => void review(split)}>
                {preview.isPending ? "Checking…" : "Review changes"}
              </Button>
              {!division.trim() && (
                <p className="font-medium text-destructive">Fill in Division, above the songs, to continue.</p>
              )}
            </div>
          </div>
        )}

        {step === "plan" && plan && (
          <div className="space-y-3">
            <ReconcilePlanView {...planViewProps(plan)} split={split} onToggleSplit={toggleSplit} noun="songs" disabled={busy} />
            <div className="flex gap-2">
              <Button variant="outline" disabled={busy} onClick={() => setStep("review")}>
                Back
              </Button>
              <Button disabled={busy} onClick={() => void confirm()}>
                {apply.isPending ? "Importing…" : "Apply changes"}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

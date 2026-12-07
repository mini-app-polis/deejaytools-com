import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import { ReconcilePlanView } from "@/components/import/ReconcilePlanView";
import { ContestPicker } from "@/components/djSongs/ContestPicker";
import QueryError from "@/components/QueryError";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MATCH_LEVEL_LABELS,
  NO_CONTEST,
  choiceOfList,
  contestList,
  groupByDivision,
  importEntries,
  listText,
  planViewProps,
  rowsFromParsed,
  songText,
  strongestLevel,
  swapTitleAndArtist,
  type ContestChoice,
  type ImportRow,
} from "@/lib/djSongs";
import { FIELD_INPUT_CLASS } from "@/lib/formFields";
import { cn } from "@/lib/utils";
import type { ApiDjSongImportPlan, ApiEvent, ApiMyDjSong, ApiParsedDjSongs } from "@/schemas";

/**
 * My DJ songs (Music Reporting): the songs the caller plans to play at the
 * event, a list per contest. A list comes in from their DJ software (an export
 * or a paste), is reviewed and fixed, then imported as that contest's whole
 * list: importing again after changing the plan reconciles with what is
 * there. Each song shows whether another DJ at the event has it too, as that
 * song's text only: never who or for which division.
 */
export default function DjSongsSection({ event }: { event: ApiEvent }) {
  const mine = useEndpointQuery(endpoints.events.myDjSongs, { params: { id: event.id } });
  const songs = useMemo(() => mine.data ?? [], [mine.data]);
  const groups = useMemo(() => groupByDivision(songs), [songs]);

  return (
    <div className="space-y-4">
      <ImportCard event={event} groups={groups} />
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
                  {listText(g)}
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
          <AddSongForm event={event} groups={groups} />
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
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

type Groups = ReturnType<typeof groupByDivision>;

function AddSongForm({ event, groups }: { event: ApiEvent; groups: Groups }) {
  // The first list until the person picks one.
  const [chosen, setChosen] = useState<ContestChoice | null>(null);
  const choice = chosen ?? (groups[0] ? choiceOfList(groups[0]) : NO_CONTEST);
  const list = contestList(choice);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const add = useEndpointMutation(endpoints.events.addDjSong, { invalidates: [endpoints.events.myDjSongs] });
  const submit = async () => {
    if (!list) return;
    try {
      await add.mutateAsync({ params: { id: event.id }, body: { ...list, title, artist } });
      setTitle("");
      setArtist("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Add failed");
    }
  };
  return (
    <div className="space-y-2 border-t pt-4">
      <h3 className="text-sm font-semibold">Add a song by hand</h3>
      <ContestPicker value={choice} onChange={setChosen} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Song title" value={title} onChange={setTitle} />
        <Field label="Song artist" value={artist} onChange={setArtist} />
        <Button disabled={!list || !title.trim() || add.isPending} onClick={() => void submit()}>
          Add
        </Button>
      </div>
    </div>
  );
}

type Step = "paste" | "review" | "plan";

function ImportCard({ event, groups }: { event: ApiEvent; groups: Groups }) {
  const [step, setStep] = useState<Step>("paste");
  const [text, setText] = useState("");
  const [filename, setFilename] = useState<string | null>(null);
  const [choice, setChoice] = useState(NO_CONTEST);
  const [parsed, setParsed] = useState<ApiParsedDjSongs | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [plan, setPlan] = useState<ApiDjSongImportPlan | null>(null);
  const [split, setSplit] = useState<ReadonlySet<string>>(new Set());
  const parse = useEndpointMutation(endpoints.events.parseDjSongs);
  const preview = useEndpointMutation(endpoints.events.previewDjSongsImport);
  const apply = useEndpointMutation(endpoints.events.importDjSongs, { invalidates: [endpoints.events.myDjSongs] });
  const busy = parse.isPending || preview.isPending || apply.isPending;
  const entries = importEntries(rows);

  const list = contestList(choice);
  const existing = list && groups.find((g) => g.division.toLocaleLowerCase() === list.division.toLocaleLowerCase());

  // The plan is for the list it was made for: another pick goes back to the songs.
  const choose = (next: ContestChoice) => {
    setChoice(next);
    setSplit(new Set());
    if (step === "plan") {
      setPlan(null);
      setStep("review");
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

  const body = (to: NonNullable<typeof list>, nextSplit: ReadonlySet<string>) => ({
    ...to,
    entries,
    split: [...nextSplit],
  });

  const review = async (nextSplit: ReadonlySet<string>) => {
    if (!list) return;
    try {
      const next = await preview.mutateAsync({ params: { id: event.id }, body: body(list, nextSplit) });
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
    if (!plan || !list) return;
    try {
      await apply.mutateAsync({ params: { id: event.id }, body: { ...body(list, split), fingerprint: plan.fingerprint } });
      toast.success(`Imported ${entries.length} songs for ${list.division}`);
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
        <ContestPicker value={choice} onChange={choose} />
        {list && (
          <p className="text-muted-foreground">
            {existing
              ? `Updates your ${existing.division} list (now ${existing.songs.length} ${existing.songs.length === 1 ? "song" : "songs"}).`
              : `Starts a new list: ${list.division}.`}
          </p>
        )}

        {step === "paste" && (
          <div className="space-y-2">
            <p className="text-muted-foreground">
              Export the playlist from your DJ software (VirtualDJ .m3u or .csv, any .m3u, a CSV with title and artist
              columns) or copy its rows and paste them. Importing for the same contest again replaces that list: you&apos;ll
              see what changes first.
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
              Next you&apos;ll see what changes in this list. Nothing is saved until you apply it.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={reset}>
                Start over
              </Button>
              <Button disabled={!list || busy} onClick={() => void review(split)}>
                {preview.isPending ? "Checking…" : "Review changes"}
              </Button>
              {!list && (
                <p className="font-medium text-destructive">
                  {choice.contestType ? "Pick the division" : "Pick the contest type"}, above the songs, to continue.
                </p>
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

import { zodResolver } from "@hookform/resolvers/zod";
import { Fragment, useId, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { endpoints, type DjListParams } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import { ReconcilePlanView } from "@/components/import/ReconcilePlanView";
import { ContestPicker } from "@/components/djSongs/ContestPicker";
import { ImportRowsTable } from "@/components/djSongs/ImportRowsTable";
import QueryError from "@/components/QueryError";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MATCH_LEVEL_LABELS,
  MATCH_STYLES,
  NO_CONTEST,
  choiceOfList,
  contestList,
  contestText,
  groupByDivision,
  heatNumber,
  importEntries,
  listKeepers,
  listText,
  ownMatchText,
  planViewProps,
  replacedLists,
  roundName,
  roundText,
  roundsOf,
  rowsFromParsed,
  rowsToImport,
  songText,
  strongestLevel,
  swapTitleAndArtist,
  unreadLines,
  type ContestChoice,
  type ImportRow,
} from "@/lib/djSongs";
import { useAuthMe } from "@/hooks/useAuthMe";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useUrlSelections } from "@/hooks/useUrlSelections";
import { FIELD_INPUT_CLASS } from "@/lib/formFields";
import { cn } from "@/lib/utils";
import type { ApiDjSongImportPlan, ApiEvent, ApiMyDjSong, ApiParsedDjSongs, DjSongRound } from "@/schemas";

const WHOSE = ["dj"] as const;

/**
 * My DJ songs (Music Reporting): the songs the caller plans to play at the
 * event, a list per contest, by heat. A song can be checked against every list
 * at the event before it is on one. Songs come in from their DJ software (an
 * export or a paste), each with the contest and heat it is for, are reviewed
 * and fixed, then imported as the whole list of every contest's round among
 * them, leaving its other rounds alone: importing again after changing the plan reconciles with what is there. Each song shows whether another DJ at the event has it too, as that
 * song's text only, never who or for which division, and whether they have
 * planned it twice themselves; either way its row has a border, red or yellow
 * by how sure the strongest match is. A round someone else has songs for too is
 * pointed out, on the list and before songs are imported or added to it; it
 * never stops either.
 *
 * An admin may also do all of it on the list of one of the event's DJs or
 * event managers, picked in a row of its own above the page and kept in the
 * URL (`?dj=`).
 */
export default function DjSongsSection({ event }: { event: ApiEvent }) {
  const { isAdmin, me } = useAuthMe();
  const [{ dj: picked }, setPicked] = useUrlSelections(WHOSE);
  const staff = useEndpointQuery(endpoints.events.staff, { params: { id: event.id }, enabled: isAdmin });
  const keepers = listKeepers(staff.data ?? []).filter((k) => k.id !== me?.id);
  const keeper = isAdmin ? (keepers.find((k) => k.id === picked) ?? null) : null;
  // Until a linked DJ is known to be one of the event's, no list: not the
  // admin's own, which they could change taking it for that DJ's.
  const finding = isAdmin && picked !== "" && staff.isLoading;
  return (
    <div className="space-y-4">
      {isAdmin && (
        <KeeperPicker
          keepers={keepers}
          loaded={!!staff.data}
          failed={!!staff.error}
          value={keeper}
          onChange={(id) => setPicked({ dj: id })}
        />
      )}
      {finding ? (
        <Skeleton className="h-40 w-full" />
      ) : isAdmin && picked !== "" && staff.error && !staff.data ? null : (
        // Another person's list starts afresh: nothing read or typed for one is kept for the next.
        <SongList key={keeper?.id ?? ""} list={{ id: event.id, onBehalfOf: keeper?.id }} name={keeper?.name} />
      )}
    </div>
  );
}

/** Admins only: whose list the page is about. */
function KeeperPicker({
  keepers,
  loaded,
  failed,
  value,
  onChange,
}: {
  keepers: readonly { id: string; name: string }[];
  loaded: boolean;
  failed: boolean;
  value: { id: string; name: string } | null;
  onChange: (id: string) => void;
}) {
  const id = useId();
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm",
        value && "border-amber-500/50 bg-amber-500/10"
      )}
    >
      <Label htmlFor={id}>Whose songs</Label>
      <select
        id={id}
        className={cn(FIELD_INPUT_CLASS, "w-full sm:w-64")}
        value={value?.id ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Mine</option>
        {keepers.map((k) => (
          <option key={k.id} value={k.id}>
            {k.name}
          </option>
        ))}
      </select>
      <span className="text-muted-foreground">
        {value
          ? `Everything below is ${value.name}'s list.`
          : failed
            ? "Could not load the event's DJs."
            : loaded && keepers.length === 0
              ? "This event has no other DJs or event managers yet."
              : "Admin: pick a DJ to add songs for them."}
      </span>
    </div>
  );
}

function SongList({ list, name }: { list: DjListParams; name?: string }) {
  const mine = useEndpointQuery(endpoints.events.myDjSongs, { params: list });
  const songs = useMemo(() => mine.data ?? [], [mine.data]);
  const groups = useMemo(() => groupByDivision(songs), [songs]);

  return (
    <div className="space-y-4">
      <CheckCard of={list} name={name} />
      <ImportCard list={list} songs={songs} groups={groups} />
      <Card>
        <CardHeader>
          <CardTitle>{name ? `${name}'s songs` : "My songs"}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {mine.error && !mine.data ? (
            <QueryError what={name ? `${name}'s songs` : "your songs"} error={mine.error} onRetry={() => void mine.refetch()} />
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
                <SharedRoundNotice rounds={roundsOf(g.songs.filter((s) => s.round_shared)).map(([s]) => s)} />
                <ul className="divide-y rounded-md border">
                  {g.songs.map((s, i) => (
                    <Fragment key={s.id}>
                      {roundText(s) !== (i > 0 ? roundText(g.songs[i - 1]) : "") && (
                        <li className="bg-muted/40 px-2 py-1 text-xs font-semibold text-muted-foreground">
                          {roundText(s) || "No round or heat"}
                        </li>
                      )}
                      <SongRow of={list} song={s} />
                    </Fragment>
                  ))}
                </ul>
              </section>
            ))
          )}
          <AddSongForm of={list} groups={groups} />
        </CardContent>
      </Card>
    </div>
  );
}

const checkSchema = z.object({ title: z.string().trim().min(1), artist: z.string().trim() });
type CheckValues = z.infer<typeof checkSchema>;

/** Whether a song is already planned at the event, asked before it is on a list. Saves nothing. */
function CheckCard({ of, name }: { of: DjListParams; name?: string }) {
  const form = useForm<CheckValues>({ resolver: zodResolver(checkSchema), defaultValues: { title: "", artist: "" } });
  const [title, artist] = form.watch(["title", "artist"]);
  const check = useEndpointMutation(endpoints.events.checkDjSong);
  // An answer is about the song it was asked for: typing another takes it away.
  const type = (field: keyof CheckValues) => (v: string) => {
    form.setValue(field, v);
    check.reset();
  };
  const asked = check.variables?.params;
  const found = check.data;
  const strongest = found && strongestLevel([...found.matches, ...found.own_matches].map((m) => m.level));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Check a song</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          See whether a song is already planned at this event before you add it. Nothing is saved.
        </p>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => void form.handleSubmit((v) => check.mutate({ params: { ...of, ...v } }))(e)}
        >
          <Field label="Title to check" value={title} onChange={type("title")} />
          <Field label="Artist to check (optional)" value={artist} onChange={type("artist")} />
          <Button type="submit" disabled={!title.trim() || check.isPending}>
            {check.isPending ? "Checking…" : "Check"}
          </Button>
        </form>
        <div role="status">
          {check.error && <p className="text-destructive">Could not check the song: {check.error.message}</p>}
          {found && asked && !strongest && <p>No one has {songText(asked)} on their list yet.</p>}
          {found && asked && strongest && (
            <ul className={cn("space-y-1 p-2", MATCH_STYLES[strongest].row)} aria-label="Already planned">
              {found.matches.map((m, i) => (
                <li key={`${m.text}-${i}`}>
                  <Badge {...MATCH_STYLES[m.level].badge}>Another DJ: {MATCH_LEVEL_LABELS[m.level].toLowerCase()}</Badge> {m.text}
                </li>
              ))}
              {found.own_matches.map((m) => (
                <li key={m.id}>
                  <Badge {...MATCH_STYLES[m.level].badge}>
                    {name ?? "You"}: {MATCH_LEVEL_LABELS[m.level].toLowerCase()}
                  </Badge>{" "}
                  {m.text} · {contestText(m)}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** The rounds someone else has songs for too, or nothing. */
function SharedRoundNotice({ rounds }: { rounds: readonly { division: string; round: DjSongRound | null }[] }) {
  if (rounds.length === 0) return null;
  return (
    <p role="status" className="rounded-md border border-yellow-500 p-2 text-sm">
      Another DJ also has songs for {rounds.map(roundName).join(", ")}.
    </p>
  );
}

function SongRow({ of, song }: { of: DjListParams; song: ApiMyDjSong }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(song.title);
  const [artist, setArtist] = useState(song.artist);
  const [remix, setRemix] = useState(song.remix);
  const [round, setRound] = useState<DjSongRound | "">(song.round ?? "");
  const [heat, setHeat] = useState(song.heat ? String(song.heat) : "");
  // Until another contest is picked, the song stays on the list it is on.
  const [chosen, setChosen] = useState<ContestChoice | null>(null);
  const choice =
    chosen ?? choiceOfList({ division: song.division, level: song.level, contestType: song.contest_type });
  const list = contestList(choice);
  const update = useEndpointMutation(endpoints.events.updateDjSong, { invalidates: [endpoints.events.myDjSongs] });
  const remove = useEndpointMutation(endpoints.events.removeDjSong, { invalidates: [endpoints.events.myDjSongs] });
  const strongest = strongestLevel(song.matches.map((m) => m.level));
  const repeated = strongestLevel(song.own_matches.map((m) => m.level));
  const marked = strongestLevel([...song.matches, ...song.own_matches].map((m) => m.level));

  // From the song as it is now: an import may have changed it since.
  const edit = () => {
    setTitle(song.title);
    setArtist(song.artist);
    setRemix(song.remix);
    setRound(song.round ?? "");
    setHeat(song.heat ? String(song.heat) : "");
    setChosen(null);
    setEditing(true);
  };
  const save = async () => {
    try {
      await update.mutateAsync({
        params: { ...of, entryId: song.id },
        body: { title, artist, remix, round: round || null, heat: heatNumber(heat), ...(chosen && list) },
      });
      setEditing(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    }
  };
  const drop = async () => {
    try {
      await remove.mutateAsync({ params: { ...of, entryId: song.id } });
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
        <ContestPicker value={choice} onChange={setChosen} round={round} onRound={setRound} heat={heat} onHeat={setHeat} />
        <Button size="sm" disabled={!list || !title.trim() || update.isPending} onClick={() => void save()}>
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </li>
    );
  }
  return (
    <li className={cn("space-y-1 p-2 text-sm", marked && MATCH_STYLES[marked].row)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          {songText(song)}
          {strongest && (
            <Badge variant={MATCH_STYLES[strongest].badge.variant} className={cn("ml-2", MATCH_STYLES[strongest].badge.className)}>
              Another DJ: {MATCH_LEVEL_LABELS[strongest].toLowerCase()}
            </Badge>
          )}
          {repeated && (
            <Badge variant={MATCH_STYLES[repeated].badge.variant} className={cn("ml-2", MATCH_STYLES[repeated].badge.className)}>
              {repeated === "exact" ? "Planned twice" : "Planned twice?"}
            </Badge>
          )}
        </span>
        <span className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={edit}>
            Edit
          </Button>
          <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => void drop()}>
            Remove
          </Button>
        </span>
      </div>
      {song.own_matches.length > 0 && (
        <ul className="pl-4 text-xs text-muted-foreground" aria-label="Also on your own lists">
          {song.own_matches.map((m) => (
            <li key={m.id}>{ownMatchText(song, m)}</li>
          ))}
        </ul>
      )}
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

function AddSongForm({ of, groups }: { of: DjListParams; groups: Groups }) {
  // The first list until the person picks one.
  const [chosen, setChosen] = useState<ContestChoice | null>(null);
  const choice = chosen ?? (groups[0] ? choiceOfList(groups[0]) : NO_CONTEST);
  const list = contestList(choice);
  const [round, setRound] = useState<DjSongRound | "">("");
  const [heat, setHeat] = useState("");
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  // A contest named under Other is typed: ask once it settles, and only about what is picked now.
  const division = list?.division ?? "";
  const asked = useDebouncedValue(division, 300);
  const taken = useEndpointQuery(endpoints.events.djSongsRoundShared, {
    params: { ...of, division: asked, round: round || null },
    enabled: asked !== "" && asked === division,
  });
  const add = useEndpointMutation(endpoints.events.addDjSong, { invalidates: [endpoints.events.myDjSongs] });
  const submit = async () => {
    if (!list) return;
    try {
      await add.mutateAsync({ params: of, body: { ...list, round: round || null, heat: heatNumber(heat), title, artist } });
      setTitle("");
      setArtist("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Add failed");
    }
  };
  return (
    <div className="space-y-2 border-t pt-4">
      <h3 className="text-sm font-semibold">Add a song by hand</h3>
      <ContestPicker value={choice} onChange={setChosen} round={round} onRound={setRound} heat={heat} onHeat={setHeat} />
      {asked === division && taken.data?.shared && <SharedRoundNotice rounds={[{ division, round: round || null }]} />}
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

function ImportCard({ list, songs, groups }: { list: DjListParams; songs: readonly ApiMyDjSong[]; groups: Groups }) {
  const [step, setStep] = useState<Step>("paste");
  const [text, setText] = useState("");
  const [filename, setFilename] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ApiParsedDjSongs | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [plan, setPlan] = useState<ApiDjSongImportPlan | null>(null);
  const [split, setSplit] = useState<ReadonlySet<string>>(new Set());
  const parse = useEndpointMutation(endpoints.events.parseDjSongs);
  const preview = useEndpointMutation(endpoints.events.previewDjSongsImport);
  const apply = useEndpointMutation(endpoints.events.importDjSongs, { invalidates: [endpoints.events.myDjSongs] });
  const busy = parse.isPending || preview.isPending || apply.isPending;
  const kept = rowsToImport(rows);
  const entries = importEntries(rows);
  const ready = entries !== null && entries.length > 0;
  const unplaced = kept.filter((r) => !contestList(r.contest)).length;
  const unread = parsed ? unreadLines(parsed) : [];
  const { replaced, partly } = replacedLists(
    kept.flatMap((r) => {
      const contest = contestList(r.contest);
      return contest ? [{ division: contest.division, round: r.round || null }] : [];
    }),
    groups
  );

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setText(await file.text());
    setFilename(file.name);
  };

  const read = async () => {
    try {
      const result = await parse.mutateAsync({
        params: { id: list.id },
        body: { text, ...(filename ? { filename } : {}) },
      });
      setParsed(result);
      setRows(rowsFromParsed(result, songs));
      setStep("review");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read the list");
    }
  };

  const review = async (nextSplit: ReadonlySet<string>) => {
    if (!entries) return;
    try {
      const next = await preview.mutateAsync({ params: list, body: { entries, split: [...nextSplit] } });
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
    if (!plan || !entries) return;
    try {
      await apply.mutateAsync({
        params: list,
        body: { entries, split: [...split], fingerprint: plan.fingerprint },
      });
      toast.success(`Imported ${entries.length} songs`);
      reset();
    } catch (err) {
      if ((err as { status?: number } | null)?.status === 409) {
        toast.error("The list changed since you reviewed it. Here are the changes as they are now.");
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

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import from your DJ software</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {step === "paste" && (
          <div className="space-y-2">
            <p className="text-muted-foreground">
              Export the playlist from your DJ software (VirtualDJ .m3u or .csv, any .m3u, a CSV with title and artist
              columns) or copy its rows and paste them. Plain lines are read as &quot;Title - Artist&quot;. One list can hold several contests, rounds and heats: a line on
              its own such as &quot;Novice JnJ Prelims&quot; or &quot;Heat 2&quot; is taken for the songs under it, and you can set them
              song by song next. From a spreadsheet with a contest in each column, copy one column at a time.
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
              Read <strong>{kept.length}</strong> songs
              {parsed.skipped > 0 && ` · ${parsed.skipped} placeholders left out`}
              {unread.length > 0 && ` · ${unread.length} lines not read`}.
            </p>
            {parsed.notes.map((n) => (
              <p key={n} className="text-muted-foreground">
                {n}
              </p>
            ))}
            <p className="text-muted-foreground">
              Check the songs and fix any that were read wrong. Every song needs a title, a contest type and a division;
              the rest is optional. Set them for every ticked song at once in the top row, or on one song and Fill down
              to the songs below it. A song left unticked is not imported.
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setRows((r) => swapTitleAndArtist(r))}>
                Swap title and artist
              </Button>
            </div>
            <ImportRowsTable rows={rows} onChange={setRows} />
            {unread.length > 0 && (
              <div>
                <h3 className="font-semibold">Lines not read</h3>
                <p className="text-xs text-muted-foreground">
                  These are left out of the import. If one is a song, add it by hand below after importing.
                </p>
                <ul className="list-disc pl-5 text-xs text-muted-foreground">
                  {unread.map((u) => (
                    <li key={u.line}>
                      Line {u.line}: {u.text} — {u.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-muted-foreground">
              {replaced.length > 0 && <>This becomes the whole list for {replaced.join(", ")}. </>}
              {partly.length > 0 && <>Your other songs for {partly.join(", ")} stay. </>}
              Next you&apos;ll see what changes. Nothing is saved until you apply it.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={reset}>
                Start over
              </Button>
              <Button disabled={!ready || busy} onClick={() => void review(split)}>
                {preview.isPending ? "Checking…" : "Review changes"}
              </Button>
              {unplaced > 0 && (
                <p className="font-medium text-destructive">
                  {unplaced === 1 ? "1 song still needs" : `${unplaced} songs still need`} a contest type or division.
                </p>
              )}
            </div>
          </div>
        )}

        {step === "plan" && plan && (
          <div className="space-y-3">
            <ReconcilePlanView {...planViewProps(plan)} split={split} onToggleSplit={toggleSplit} noun="songs" disabled={busy} />
            <SharedRoundNotice rounds={plan.shared_rounds} />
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

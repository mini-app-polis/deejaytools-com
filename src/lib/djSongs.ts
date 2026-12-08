import { DjSongRoundSchema } from "@/schemas";
import type { ApiDjSongImportPlan, ApiEventDjSongs, ApiEventStaff, ApiMyDjSong, ApiParsedDjSongs, DjSongImportEntry, DjSongMatchLevel, DjSongRound } from "@/schemas";

/**
 * DJ song lists (api-deejaytools ADR-0016): what the Music Reporting pages
 * share. Plain functions, no React, so they are tested on their own.
 */

/** The contest types offered; anything else goes under Other. */
export const CONTEST_TYPES = ["JnJ", "Strictly"] as const;

/** The divisions offered; anything else goes under Other. */
export const DIVISIONS = [
  "Newcomer",
  "Novice",
  "Intermediate",
  "Advanced",
  "All Star",
  "Champion",
  "Invitational",
] as const;

/** The rounds, in order. */
export const ROUNDS = DjSongRoundSchema.options;

export const ROUND_LABELS: Record<DjSongRound, string> = {
  prelims: "Prelims",
  quarterfinals: "Quarterfinals",
  semifinals: "Semifinals",
  finals: "Finals",
};

/** The Other option's value. */
export const OTHER = "__other__";

/** What is picked on the contest picker: an option, OTHER with its text, or "" for nothing yet. */
export interface ContestChoice {
  contestType: string;
  otherContestType: string;
  division: string;
  otherDivision: string;
}

export const NO_CONTEST: ContestChoice = { contestType: "", otherContestType: "", division: "", otherDivision: "" };

/** A contest named under Other (a showcase, say) may have no division. */
export function divisionOptional(choice: ContestChoice): boolean {
  return choice.contestType === OTHER;
}

/**
 * The list a choice names, as the API stores it, or null while something is
 * still to be picked. The API keeps one list per `division`, so that is the
 * two together ("Novice JnJ"): Novice Strictly is a list of its own. Its
 * `level` and `contest_type` keep the two apart.
 */
export function contestList(choice: ContestChoice): { division: string; level: string; contest_type: string } | null {
  const type = (choice.contestType === OTHER ? choice.otherContestType : choice.contestType).trim();
  const level = (choice.division === OTHER ? choice.otherDivision : choice.division).trim();
  if (!type) return null;
  if (!level && (choice.division === OTHER || !divisionOptional(choice))) return null;
  return { division: level ? `${level} ${type}` : type, level, contest_type: type };
}

/** The choice that names a stored list. One named before there was a picker goes whole under Other. */
export function choiceOfList(list: { division: string; level: string | null; contestType: string | null }): ContestChoice {
  const pick = (value: string, options: readonly string[]) =>
    !value || options.includes(value) ? { picked: value, other: "" } : { picked: OTHER, other: value };
  const type = pick(list.contestType ?? "", CONTEST_TYPES);
  const level = pick(list.level ?? "", DIVISIONS);
  const choice = {
    contestType: type.picked,
    otherContestType: type.other,
    division: level.picked,
    otherDivision: level.other,
  };
  return contestList(choice)?.division.toLocaleLowerCase() === list.division.toLocaleLowerCase()
    ? choice
    : { ...NO_CONTEST, contestType: OTHER, otherContestType: list.division };
}

/** A list's name, with any level or contest type its name leaves out. */
export function listText(list: { division: string; level: string | null; contestType: string | null }): string {
  const name = list.division.toLocaleLowerCase();
  const rest = [list.level, list.contestType].filter((t) => t && !name.includes(t.toLocaleLowerCase()));
  return [list.division, ...rest].join(" · ");
}

/** A heat as typed: digits only. */
export function heatDigits(typed: string): string {
  return typed.replace(/\D/g, "").slice(0, 3);
}

/** A typed heat's number, or null for none. */
export function heatNumber(typed: string): number | null {
  return Number(typed) || null;
}

/** A round and heat as picked, as one line: "Prelims, heat 2"; "" for neither. */
export function roundText(s: { round: DjSongRound | null; heat: number | null }): string {
  if (!s.round) return s.heat ? `Heat ${s.heat}` : "";
  return s.heat ? `${ROUND_LABELS[s.round]}, heat ${s.heat}` : ROUND_LABELS[s.round];
}

/** What a song is for, as one line: "Novice JnJ, prelims, heat 2". */
export function contestText(s: { division: string; round: DjSongRound | null; heat: number | null }): string {
  return [s.division, roundText(s).toLowerCase()].filter(Boolean).join(", ");
}

/** Another of the caller's own songs that may be this one, as one line. Its text only when it differs. */
export function ownMatchText(song: ApiMyDjSong, match: ApiMyDjSong["own_matches"][number]): string {
  const where = `Also in ${contestText(match)}`;
  const how = match.level === "exact" ? "" : ` (${MATCH_LEVEL_LABELS[match.level].toLowerCase()})`;
  return `${where}${match.text === songText(song) ? "" : `: ${match.text}`}${how}`;
}

/** The event's staff who keep a song list (its DJs and event managers), one each, by name. */
export function listKeepers(staff: readonly ApiEventStaff[]): { id: string; name: string }[] {
  const byId = new Map(
    staff
      .filter((s) => s.role === "dj" || s.role === "event-manager")
      .map((s) => [s.user_id, [s.first_name, s.last_name].filter(Boolean).join(" ") || s.email])
  );
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** What a heading in a pasted list says about the songs under it. */
interface Heading {
  contestType?: string;
  division?: string;
  round?: DjSongRound;
  heat?: string;
}

const HEADING_CONTEST_TYPES: [RegExp, (typeof CONTEST_TYPES)[number]][] = [
  [/\b(?:j ?[&n]? ?j|jack ?(?:&|and|n) ?jill)s?\b/i, "JnJ"],
  [/\bstrictly\b/i, "Strictly"],
];
const HEADING_DIVISIONS: [RegExp, (typeof DIVISIONS)[number]][] = [
  [/\bnewcomers?\b/i, "Newcomer"],
  [/\bnov(?:ices?)?\b/i, "Novice"],
  [/\bint(?:er|ermediates?)?\b/i, "Intermediate"],
  [/\badv(?:anced)?\b/i, "Advanced"],
  [/\ball[ -]?stars?\b/i, "All Star"],
  [/\bchamp(?:ion)?s?\b/i, "Champion"],
  [/\binvitational\b/i, "Invitational"],
];

/** Finals last: "Semi Finals" has the word too. */
const HEADING_ROUNDS: [RegExp, DjSongRound][] = [
  [/\bprelim(?:inarie)?s?\b/i, "prelims"],
  [/\bquarter(?:s|[ -]?finals?)\b/i, "quarterfinals"],
  [/\bsemi(?:s|[ -]?finals?)\b/i, "semifinals"],
  [/\bfinals?\b/i, "finals"],
];

/**
 * A line that only says what the songs under it are for ("Heat 1", "Int - JJ
 * Prelims", "Novice JnJ - Heat 2"), or null for anything else: a line with any other word in it
 * may be a song, and is left for the person to see. The exception is a line with both a contest
 * type and a round, which no song has: its other words are a division of the event's own
 * ("JJ Finals - Masters"). Not across a spreadsheet's cells, where they may be a song.
 */
export function readHeading(line: string): Heading | null {
  const heading: Heading = {};
  let rest = line;
  const heat = /\bheat ?#? ?(\d{1,3})\b/i.exec(rest);
  if (heat) {
    heading.heat = String(Number(heat[1]));
    rest = rest.replace(heat[0], " ");
  }
  for (const [pattern, name] of HEADING_CONTEST_TYPES) {
    if (!heading.contestType && pattern.test(rest)) {
      heading.contestType = name;
      rest = rest.replace(pattern, " ");
    }
  }
  for (const [pattern, name] of HEADING_DIVISIONS) {
    if (!heading.division && pattern.test(rest)) {
      heading.division = name;
      rest = rest.replace(pattern, " ");
    }
  }
  for (const [pattern, name] of HEADING_ROUNDS) {
    if (!heading.round && pattern.test(rest)) {
      heading.round = name;
      rest = rest.replace(pattern, " ");
    }
  }
  if (heading.contestType && !heading.division && heading.round && !line.trim().includes("\t")) {
    const name = rest.replace(/\s+/g, " ").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    return name ? { ...heading, division: name } : heading;
  }
  return Object.keys(heading).length > 0 && !/[\p{L}\p{N}]/u.test(rest) ? heading : null;
}

/** The choice a heading names: a division of the event's own goes under Other. */
function choiceOfHeading({ contestType = "", division = "" }: Heading): ContestChoice {
  const usual = !division || (DIVISIONS as readonly string[]).includes(division);
  return { ...NO_CONTEST, contestType, division: usual ? division : OTHER, otherDivision: usual ? "" : division };
}

/** A row of an import being reviewed: what the parser read, as the person fixed it. */
export interface ImportRow {
  /** Stable key for React and edits: the parsed line, or a counter. */
  key: string;
  title: string;
  artist: string;
  remix: string;
  raw: string;
  path: string;
  /** What it is for. */
  contest: ContestChoice;
  /** The round; blank for none. */
  round: DjSongRound | "";
  /** The round came from a heading in the list: filling down leaves it. */
  roundFromHeading: boolean;
  /** The heat as typed; blank for none. */
  heat: string;
  /** The heat came from a heading in the list: filling down leaves it. */
  heatFromHeading: boolean;
  /** Left out of the import by the person. */
  dropped: boolean;
}

const songKey = (s: { title: string; artist: string }) => `${s.title}\n${s.artist}`.trim().toLocaleLowerCase();

/**
 * The parser's songs as rows to review, each with what it is for as far as
 * that is known: from the headings above it in the list, else from where the
 * caller already has that song (`mine`), so importing a list again does not
 * ask for it all again. Under a heading that names only its contest, a song
 * already in that contest keeps its round and heat. A song they have in two
 * places is left to them.
 */
export function rowsFromParsed(parsed: ApiParsedDjSongs, mine: readonly ApiMyDjSong[] = []): ImportRow[] {
  const known = new Map<string, ApiMyDjSong | null>();
  for (const song of mine) known.set(songKey(song), known.has(songKey(song)) ? null : song);

  const lines = [
    ...parsed.entries.map((entry, i) => ({ line: entry.line, text: entry.raw, entry, i })),
    ...parsed.unreadable.map((u) => ({ line: u.line, text: u.text, entry: null, i: 0 })),
  ].sort((a, b) => a.line - b.line);

  const rows: ImportRow[] = [];
  let above: Heading = {};
  for (const { text, line, entry: e, i } of lines) {
    const heading = readHeading(text);
    if (heading) {
      // A new contest starts with no round or heat, and a new round with no heat.
      if (heading.contestType || heading.division) above = { ...above, round: undefined, heat: undefined };
      if (heading.round) above = { ...above, heat: undefined };
      above = { ...above, ...heading };
      continue;
    }
    if (!e) continue;
    const was = known.get(songKey(e));
    const wasFor = was && choiceOfList({ division: was.division, level: was.level, contestType: was.contest_type });
    const named = above.contestType || above.division;
    const contest = named ? choiceOfHeading(above) : (wasFor ?? NO_CONTEST);
    const stays = !named || contestList(contest)?.division.toLocaleLowerCase() === was?.division.toLocaleLowerCase();
    rows.push({
      key: `${line}-${i}`,
      title: e.title,
      artist: e.artist,
      remix: e.remix,
      raw: e.raw,
      path: e.path,
      contest,
      round: above.round ?? ((stays && was?.round) || ""),
      roundFromHeading: above.round !== undefined,
      heat: above.heat ?? (stays && !above.round && was?.heat ? String(was.heat) : ""),
      heatFromHeading: above.heat !== undefined,
      dropped: false,
    });
  }
  return rows;
}

/** The lines that gave no song, without the headings. */
export function unreadLines(parsed: ApiParsedDjSongs): ApiParsedDjSongs["unreadable"] {
  return parsed.unreadable.filter((u) => !readHeading(u.text));
}

/**
 * Every row below `key` given what that one is for. A round or heat the list's
 * own headings gave stays: a list headed by heat alone needs only its contest.
 */
export function fillDown(rows: readonly ImportRow[], key: string): ImportRow[] {
  const at = rows.findIndex((r) => r.key === key);
  const from = rows[at];
  if (!from) return [...rows];
  return rows.map((r, i) =>
    i > at
      ? {
          ...r,
          contest: from.contest,
          round: r.roundFromHeading ? r.round : from.round,
          heat: r.heatFromHeading ? r.heat : from.heat,
        }
      : r
  );
}

/** Every row that is kept, given `change`; one that is left out stays as it is. */
export function setKept(rows: readonly ImportRow[], change: (row: ImportRow) => Partial<ImportRow>): ImportRow[] {
  return rows.map((r) => (r.dropped ? r : { ...r, ...change(r) }));
}

/** Every row with title and artist swapped: for a list whose tool wrote them the other way round. */
export function swapTitleAndArtist(rows: readonly ImportRow[]): ImportRow[] {
  return rows.map((r) => ({ ...r, title: r.artist, artist: r.title }));
}

/** The rows to import: not dropped, with a title. */
export function rowsToImport(rows: readonly ImportRow[]): ImportRow[] {
  return rows.filter((r) => !r.dropped && r.title.trim());
}

/** The songs the import sends, or null while one of them has no contest yet. */
export function importEntries(rows: readonly ImportRow[]): DjSongImportEntry[] | null {
  const entries: DjSongImportEntry[] = [];
  for (const r of rowsToImport(rows)) {
    const list = contestList(r.contest);
    if (!list) return null;
    entries.push({
      ...list,
      round: r.round || null,
      heat: heatNumber(r.heat),
      title: r.title.trim(),
      artist: r.artist.trim(),
      remix: r.remix.trim(),
      raw: r.raw,
      path: r.path,
    });
  }
  return entries;
}

/** A song as one line: "Title (Remix) - Artist", as the API shows other people's songs. */
export function songText(s: { title: string; artist: string; remix?: string }): string {
  const base = s.remix ? `${s.title} (${s.remix})` : s.title;
  return s.artist ? `${base} - ${s.artist}` : base;
}

/** One division of the caller's list, in order. */
export interface DivisionGroup {
  division: string;
  level: string | null;
  contestType: string | null;
  songs: ApiMyDjSong[];
}

/** Rounds in order, then heats in number order, songs with none last; a heat's songs in list order. */
function byRoundAndHeat(a: ApiMyDjSong, b: ApiMyDjSong): number {
  const round = (s: ApiMyDjSong) => (s.round ? ROUNDS.indexOf(s.round) : ROUNDS.length);
  const heat = (s: ApiMyDjSong) => s.heat ?? 1000;
  return round(a) - round(b) || heat(a) - heat(b) || a.position - b.position;
}

/** The caller's songs by division (compared ignoring case), divisions in name order. */
export function groupByDivision(songs: readonly ApiMyDjSong[]): DivisionGroup[] {
  const groups = new Map<string, DivisionGroup>();
  for (const song of songs) {
    const key = song.division.toLocaleLowerCase();
    const group = groups.get(key) ?? { division: song.division, level: song.level, contestType: song.contest_type, songs: [] };
    group.songs.push(song);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, songs: [...g.songs].sort(byRoundAndHeat) }))
    .sort((a, b) => a.division.localeCompare(b.division));
}

/**
 * What an import of `entries` replaces, for the person to check before it: the
 * rounds its songs name, each with how many songs the caller has there now, and
 * the contests with other songs, which stay. A contest with no rounds at all is
 * named on its own.
 */
export function replacedLists(
  entries: readonly { division: string; round?: DjSongRound | null }[],
  groups: readonly DivisionGroup[]
): { replaced: string[]; partly: string[] } {
  const replaced: string[] = [];
  const partly: string[] = [];
  for (const name of divisionsOf(entries)) {
    const same = (d: { division: string }) => d.division.toLocaleLowerCase() === name.toLocaleLowerCase();
    const now = groups.find(same)?.songs ?? [];
    const named = new Set(entries.filter(same).map((e) => e.round ?? null));
    const inRounds = [...named, ...now.map((s) => s.round)].some((r) => r !== null);
    for (const round of [...ROUNDS, null].filter((r) => named.has(r))) {
      const count = now.filter((s) => s.round === round).length;
      const where = round ? ` ${ROUND_LABELS[round].toLowerCase()}` : inRounds ? " with no round" : "";
      replaced.push(`${name}${where} (${count ? `${count} now` : "new"})`);
    }
    if (now.some((s) => !named.has(s.round))) partly.push(name);
  }
  return { replaced, partly };
}

/** A contest's round as it reads in a sentence: "Novice JnJ prelims"; the contest alone for no round. */
export function roundName(r: { division: string; round: DjSongRound | null }): string {
  return r.round ? `${r.division} ${ROUND_LABELS[r.round].toLowerCase()}` : r.division;
}

/** The rounds among `songs`, each once (contests compared ignoring case), in the order they come. */
export function roundsOf<T extends { division: string; round: DjSongRound | null }>(songs: readonly T[]): T[][] {
  const rounds = new Map<string, T[]>();
  for (const s of songs) {
    const key = `${s.division.toLocaleLowerCase()}\n${s.round ?? ""}`;
    rounds.set(key, [...(rounds.get(key) ?? []), s]);
  }
  return [...rounds.values()];
}

/** How a match level reads. */
export const MATCH_LEVEL_LABELS: Record<DjSongMatchLevel, string> = {
  exact: "Same song",
  likely: "Likely the same",
  possible: "Possibly the same",
};

/** How a match stands out: the border of its row, and its badge. Red when likely or certain, yellow when only possible. */
interface MatchStyle {
  row: string;
  badge: { variant: "destructive" | "outline"; className: string };
}
const RED: MatchStyle = { row: "rounded-md border-2 border-destructive", badge: { variant: "destructive", className: "" } };
const YELLOW: MatchStyle = {
  row: "rounded-md border-2 border-yellow-500",
  badge: { variant: "outline", className: "border-yellow-500 text-yellow-500" },
};
export const MATCH_STYLES: Record<DjSongMatchLevel, MatchStyle> = { exact: RED, likely: RED, possible: YELLOW };

const LEVEL_ORDER: DjSongMatchLevel[] = ["exact", "likely", "possible"];

/** The strongest level among `levels`, or null when there is none. */
export function strongestLevel(levels: readonly DjSongMatchLevel[]): DjSongMatchLevel | null {
  return LEVEL_ORDER.find((l) => levels.includes(l)) ?? null;
}

/** An import plan as the shared plan view reads it: each song with what it is for. */
export function planViewProps(plan: ApiDjSongImportPlan) {
  const text = (s: ApiDjSongImportPlan["renamed"][number]["from"]) => `${songText(s)} · ${contestText(s)}`;
  return {
    counts: plan.counts,
    moved: plan.moved.map((m) => ({
      id: m.id,
      from: { text: roundText({ round: m.from_round, heat: m.from_heat }).toLowerCase() || "in no round or heat" },
      to: { text: text(m) },
      ambiguous: false,
    })),
    renamed: plan.renamed.map((r) => ({
      id: r.id,
      from: { text: text(r.from) },
      to: { text: text(r.to) },
      ambiguous: r.ambiguous,
    })),
    added: plan.added.map((a) => ({ text: text(a) })),
    removed: plan.removed.map((r) => ({ id: r.id, text: text(r) })),
  };
}

type EventEntry = ApiEventDjSongs["entries"][number];

/** A match as the managers' page shows it: both entries, strongest first. */
export interface MatchRow {
  level: DjSongMatchLevel;
  a: EventEntry;
  b: EventEntry;
}

/** The matches of one kind with their entries: between DJs, or on one DJ's own lists. Only those with an entry that passes `keep`. */
export function matchRows(
  data: ApiEventDjSongs,
  kind: "matches" | "own_matches",
  keep: (e: EventEntry) => boolean = () => true
): MatchRow[] {
  const byId = new Map(data.entries.map((e) => [e.id, e]));
  const rows: MatchRow[] = [];
  for (const m of data[kind]) {
    const a = byId.get(m.a);
    const b = byId.get(m.b);
    if (a && b && (keep(a) || keep(b))) rows.push({ level: m.level, a, b });
  }
  return rows;
}

/** A round more than one DJ has songs for, and who. */
export interface SharedRound {
  name: string;
  djs: string[];
}

/** The rounds more than one DJ has songs for, by contest then round. Only those with an entry that passes `keep`. */
export function sharedRounds(data: ApiEventDjSongs, keep: (e: EventEntry) => boolean = () => true): SharedRound[] {
  const order = (r: DjSongRound | null) => (r ? ROUNDS.indexOf(r) : ROUNDS.length);
  return roundsOf(data.entries)
    .filter((songs) => new Set(songs.map((e) => e.dj.id)).size > 1 && songs.some(keep))
    .sort(([a], [b]) => a.division.localeCompare(b.division) || order(a.round) - order(b.round))
    .map((songs) => ({ name: roundName(songs[0]), djs: djsOf({ entries: songs }).map((d) => d.name) }));
}

/** The DJs with a list at the event, by name. */
export function djsOf(data: Pick<ApiEventDjSongs, "entries">): { id: string; name: string }[] {
  const byId = new Map(data.entries.map((e) => [e.dj.id, e.dj]));
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The divisions at the event, by name, compared ignoring case. */
export function divisionsOf(entries: readonly { division: string }[]): string[] {
  const byKey = new Map<string, string>();
  for (const e of entries) {
    const key = e.division.toLocaleLowerCase();
    if (!byKey.has(key)) byKey.set(key, e.division);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

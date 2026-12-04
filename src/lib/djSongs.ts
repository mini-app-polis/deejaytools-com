import type { ApiDjSongImportPlan, ApiEventDjSongs, ApiMyDjSong, ApiParsedDjSongs, DjSongImportEntry, DjSongMatchLevel } from "@/schemas";

/**
 * DJ song lists (api-deejaytools ADR-0016): what the Music Reporting pages
 * share. Plain functions, no React, so they are tested on their own.
 */

/** A row of an import being reviewed: what the parser read, as the person fixed it. */
export interface ImportRow {
  /** Stable key for React and edits: the parsed line, or a counter. */
  key: string;
  title: string;
  artist: string;
  remix: string;
  raw: string;
  path: string;
  /** Left out of the import by the person. */
  dropped: boolean;
}

/** The parser's songs as rows to review. */
export function rowsFromParsed(parsed: ApiParsedDjSongs): ImportRow[] {
  return parsed.entries.map((e, i) => ({
    key: `${e.line}-${i}`,
    title: e.title,
    artist: e.artist,
    remix: e.remix,
    raw: e.raw,
    path: e.path,
    dropped: false,
  }));
}

/** Every row with title and artist swapped: for a list whose tool wrote them the other way round. */
export function swapTitleAndArtist(rows: readonly ImportRow[]): ImportRow[] {
  return rows.map((r) => ({ ...r, title: r.artist, artist: r.title }));
}

/** The rows the import sends: not dropped, with a title. */
export function importEntries(rows: readonly ImportRow[]): DjSongImportEntry[] {
  return rows
    .filter((r) => !r.dropped && r.title.trim())
    .map((r) => ({ title: r.title.trim(), artist: r.artist.trim(), remix: r.remix.trim(), raw: r.raw, path: r.path }));
}

/** A song as one line: "Artist - Title (Remix)", as the API shows other people's songs. */
export function songText(s: { title: string; artist: string; remix?: string }): string {
  const base = s.artist ? `${s.artist} - ${s.title}` : s.title;
  return s.remix ? `${base} (${s.remix})` : base;
}

/** One division of the caller's list, in order. */
export interface DivisionGroup {
  division: string;
  level: string | null;
  contestType: string | null;
  songs: ApiMyDjSong[];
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
    .map((g) => ({ ...g, songs: [...g.songs].sort((a, b) => a.position - b.position) }))
    .sort((a, b) => a.division.localeCompare(b.division));
}

/** How a match level reads. */
export const MATCH_LEVEL_LABELS: Record<DjSongMatchLevel, string> = {
  exact: "Same song",
  likely: "Likely the same",
  possible: "Possibly the same",
};

const LEVEL_ORDER: DjSongMatchLevel[] = ["exact", "likely", "possible"];

/** The strongest level among `levels`, or null when there is none. */
export function strongestLevel(levels: readonly DjSongMatchLevel[]): DjSongMatchLevel | null {
  return LEVEL_ORDER.find((l) => levels.includes(l)) ?? null;
}

/** An import plan as the shared plan view reads it. */
export function planViewProps(plan: ApiDjSongImportPlan) {
  return {
    counts: plan.counts,
    renamed: plan.renamed.map((r) => ({
      id: r.id,
      from: { text: songText(r.from) },
      to: { text: songText(r.to) },
      ambiguous: r.ambiguous,
    })),
    added: plan.added.map((a) => ({ text: songText(a) })),
    removed: plan.removed.map((r) => ({ id: r.id, text: songText(r) })),
  };
}

type EventEntry = ApiEventDjSongs["entries"][number];

/** A match across DJs as the managers' page shows it: both entries, strongest first. */
export interface MatchRow {
  level: DjSongMatchLevel;
  a: EventEntry;
  b: EventEntry;
}

/** The matches with their entries, keeping only those whose entries both pass `keep`. */
export function matchRows(data: ApiEventDjSongs, keep: (e: EventEntry) => boolean = () => true): MatchRow[] {
  const byId = new Map(data.entries.map((e) => [e.id, e]));
  const rows: MatchRow[] = [];
  for (const m of data.matches) {
    const a = byId.get(m.a);
    const b = byId.get(m.b);
    if (a && b && (keep(a) || keep(b))) rows.push({ level: m.level, a, b });
  }
  return rows;
}

/** The DJs with a list at the event, by name. */
export function djsOf(data: ApiEventDjSongs): { id: string; name: string }[] {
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

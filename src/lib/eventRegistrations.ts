import {
  ROUND_SPLIT_DIVISION,
  type ApiAdminEventSongSubmission,
  type ApiEventRegistration,
  type ApiRegistrationSongsOnFile,
  type ApiSongOnFile,
} from "@/schemas";

/**
 * An event's registration list against its song submissions, for the admin
 * Registrations page: who is registered and has not submitted music yet.
 *
 * The list comes from the event's own registration export, pasted in, so its
 * division names and spellings are the registration's, not deejaytools'.
 * An entry is covered when a submission in its division names all its
 * dancers exactly (ignoring only case, accents, punctuation and spacing).
 * Names that are almost the same (a typo, a shortened first name), or an
 * exact match in another division, are shown as a possible match for the
 * admin to link by hand. One shared name is not a match at all.
 */

// ---------------------------------------------------------------------------
// Parsing a pasted registration export
// ---------------------------------------------------------------------------

export type ParsedRegistration = { division: string; dancer_1: string; dancer_2?: string };

export type ParseResult = {
  entries: ParsedRegistration[];
  /** Non-blank lines that were not entries: section headings, totals and the like. */
  skipped: number;
};

type Columns = { division: number; dancer1: number; dancer2: number };

/** Where the columns are in The Open's own export, which is wide. */
const OPEN_COLUMNS: Columns = { division: 1, dancer1: 2, dancer2: 5 };
/** And in anything narrower: division, then the dancers. */
const SIMPLE_COLUMNS: Columns = { division: 0, dancer1: 1, dancer2: 2 };

/** One line's cells: by tab, as spreadsheets copy, or by comma, with quotes as CSV files have them. */
function splitLine(line: string, commas: boolean): string[] {
  if (!commas) return line.split("\t");
  const cells: string[] = [];
  for (const [, quoted, bare] of line.matchAll(/(?:^|,)(?:\s*"((?:[^"]|"")*)"\s*|([^,]*))/g)) {
    cells.push(quoted !== undefined ? quoted.replace(/""/g, '"') : (bare ?? ""));
  }
  return cells;
}

function cellKey(cell: string): string {
  return cell.trim().toLowerCase().replace(/\s+/g, " ");
}

/** The column layout a header row names (Division, Dancer 1, Dancer 2), if this is one. */
function headerColumns(cells: string[]): Columns | null {
  const keys = cells.map(cellKey);
  const division = keys.indexOf("division");
  const dancer1 = keys.findIndex((k) => k === "dancer 1" || k === "dancer1" || k === "leader");
  if (division === -1 || dancer1 === -1) return null;
  const dancer2 = keys.findIndex((k) => k === "dancer 2" || k === "dancer2" || k === "follower");
  return { division, dancer1, dancer2 };
}

/**
 * Entries from rows copied out of a spreadsheet, or from a CSV file's text. A
 * header row naming "Division", "Dancer 1" and "Dancer 2" (or "Leader" and
 * "Follower") sets the columns. Without one they are division, then the
 * dancers; or, in a paste six columns wide or more, the layout of The Open's
 * export: #, Division, Dancer 1, …, Dancer 2 at index 5.
 * A line with a first dancer but a blank division is in the division of the
 * entry above it in the same section: late additions are inserted that way.
 * A section heading starts a new section; a line without a first dancer is
 * skipped, so section headings and "Countries" rows drop out. Other columns
 * are ignored. A paste with no tabs and no commas is a plain-text list of
 * division headings and pairs (`parseHeadingList`).
 */
export function parseRegistrationPaste(text: string): ParseResult {
  if (!text.includes("\t") && !text.includes(",")) return parseHeadingList(text);
  const commas = !text.includes("\t");
  const lines = text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => splitLine(line, commas));
  let columns = lines.some((cells) => cells.length > OPEN_COLUMNS.dancer2) ? OPEN_COLUMNS : SIMPLE_COLUMNS;
  const entries: ParsedRegistration[] = [];
  let skipped = 0;
  // The division a blank division cell carries on: the entry above's, or a
  // section heading's until the section has an entry.
  let carried = "";
  const clean = (cell: string | undefined) => (cell ?? "").trim().replace(/\s+/g, " ");
  for (const cells of lines) {
    const header = headerColumns(cells);
    if (header) {
      columns = header;
      carried = "";
      skipped++;
      continue;
    }
    const dancer1 = clean(cells[columns.dancer1]);
    const ownDivision = clean(cells[columns.division]);
    if (!dancer1) {
      // A section heading: text only in a column that is neither the
      // division nor a dancer. "Countries" rows are in the division column.
      const heading = cells
        .map((c, i) => (i === columns.division || i === columns.dancer2 ? "" : clean(c)))
        .find((c) => /\p{L}/u.test(c));
      if (!ownDivision && heading) carried = heading;
      skipped++;
      continue;
    }
    const division = ownDivision || carried;
    if (!division) {
      skipped++;
      continue;
    }
    if (ownDivision) carried = ownDivision;
    const dancer2 = columns.dancer2 >= 0 ? clean(cells[columns.dancer2]) : "";
    entries.push(dancer2 ? { division, dancer_1: dancer1, dancer_2: dancer2 } : { division, dancer_1: dancer1 });
  }
  return { entries, skipped };
}

/** Where a pair line splits into its two dancers: " and ", " with " or " & ". */
const PAIR_SEPARATOR = /\s+(?:and|with|&)\s+/i;

/**
 * Entries from a plain-text list, as organizers send them: a division
 * heading line, then one line per pair, the dancers joined by "and", "with"
 * or "&" ("Alex Example and Sam Sample"). A line that splits into two
 * non-empty sides is a pair, the first named being dancer_1; any other line
 * is a heading, and the latest heading is the division of the pairs below
 * it. A heading with no pairs under it ("ROUTINE DIVISIONS") and a pair
 * before the first heading are skipped.
 */
function parseHeadingList(text: string): ParseResult {
  const entries: ParsedRegistration[] = [];
  let skipped = 0;
  let division = "";
  let headingPairs = 0;
  const clean = (part: string) => part.trim().replace(/\s+/g, " ");
  for (const line of text.split(/\r?\n/).map(clean).filter(Boolean)) {
    const sides = line.split(PAIR_SEPARATOR);
    const pair = sides.length === 2 && sides.every(Boolean) ? sides : null;
    if (!pair) {
      if (division && headingPairs === 0) skipped++;
      division = line;
      headingPairs = 0;
      continue;
    }
    if (!division) {
      skipped++;
      continue;
    }
    entries.push({ division, dancer_1: pair[0], dancer_2: pair[1] });
    headingPairs++;
  }
  if (division && headingPairs === 0) skipped++;
  return { entries, skipped };
}

// ---------------------------------------------------------------------------
// Divisions
// ---------------------------------------------------------------------------

function plain(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Keyword rules, most specific first: the first that matches names the division. */
const DIVISION_RULES: readonly [RegExp, string][] = [
  [/\bpro ?am\b.*\bleader\b/, "ProAm LeaderAm"],
  [/\bpro ?am\b.*\bfollow/, "ProAm FollowerAm"],
  [/\b(rising star|rst)\b.*\bshowcase\b/, "Rising Star Showcase"],
  [/\b(rising star|rst)\b/, "Rising Star Classic"],
  [/\b(novint|novice|intermediate|next ?gen)\b/, "NextGen"],
  [/\bsophisticated\b/, "Sophisticated"],
  [/\bmasters?\b/, "Masters"],
  [/\byoung adults?\b/, "Young Adult"],
  [/\bjuniors?\b/, "Juniors"],
  [/\bshag\b/, "Carolina Shag Divisions"],
  [/\bteams?\b/, "Teams"],
  [/\bcabaret\b/, "Cabaret"],
  [/\bexhibition\b/, "Exhibition"],
  [/\bshowcase\b/, "Showcase"],
  [/\bclassic\b/, "Classic"],
];

/**
 * The deejaytools division a registration's division name stands for, or
 * null when none is recognised (then a submission in any division may match).
 * Only names in `divisions` (GET /v1/divisions) are returned.
 */
export function divisionForRegistration(name: string, divisions: readonly string[]): string | null {
  const key = plain(name);
  const exact = divisions.find((d) => plain(d) === key);
  if (exact) return exact;
  for (const [pattern, division] of DIVISION_RULES) {
    if (pattern.test(key)) return divisions.includes(division) ? division : null;
  }
  return null;
}

/**
 * Where a ProAm entry goes when its registration does not say whether the
 * amateur leads or follows ("ProAm Spotlight - Int/Adv") and it has no music
 * in yet to tell: either ProAm division could be its.
 */
export const PROAM_EITHER = "ProAm (lead or follow not given)";

/** The ProAm divisions a registration naming ProAm without a role could be. */
function proAmDivisions(name: string, divisions: readonly string[]): string[] {
  if (!/\bpro ?am\b/.test(plain(name))) return [];
  return divisions.filter((d) => /\bpro ?am\b/.test(plain(d)));
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/** Optimal string alignment distance: edits, counting a swap of neighbours as one. */
function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

/** Close enough to be the same word: a typo allowed in longer words. */
function similar(a: string, b: string): boolean {
  if (a === b) return true;
  const longest = Math.max(a.length, b.length);
  if (longest < 4) return false;
  return editDistance(a, b) <= (longest >= 7 ? 2 : 1);
}

/** How two written names compare: "exact", "close", or "none". */
export type NameCloseness = "exact" | "close" | "none";

/**
 * How two written names compare: "exact" when they are the same apart from
 * case, accents, punctuation and spacing; "close" when they differ by a typo
 * or a shortened first name; "none" otherwise.
 */
export function nameCloseness(a: string, b: string): NameCloseness {
  const pa = plain(a);
  const pb = plain(b);
  if (!pa || !pb) return "none";
  if (pa === pb || pa.replace(/ /g, "") === pb.replace(/ /g, "")) return "exact";
  return almostSameName(pa, pb) ? "close" : "none";
}

/** Two plain names that differ by a typo or a shortened first name. */
function almostSameName(pa: string, pb: string): boolean {
  const ta = pa.split(" ");
  const tb = pb.split(" ");
  if (ta.length >= 2 && tb.length >= 2) {
    const lastA = ta.slice(1).join("");
    const lastB = tb.slice(1).join("");
    const firstA = ta[0];
    const firstB = tb[0];
    const firstOk =
      similar(firstA, firstB) ||
      (Math.min(firstA.length, firstB.length) >= 3 && (firstA.startsWith(firstB) || firstB.startsWith(firstA)));
    return firstOk && similar(lastA, lastB);
  }
  return similar(pa.replace(/ /g, ""), pb.replace(/ /g, ""));
}

/** The people a partnership label names: "A & B", or one name. */
export function labelNames(label: string): string[] {
  return label
    .split(/\s+&\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function entryNames(entry: Pick<ApiEventRegistration, "dancer_1" | "dancer_2">): string[] {
  return [entry.dancer_1, entry.dancer_2].filter((n): n is string => !!n && !!n.trim());
}

/**
 * Whether every one of `names` finds a distinct part: "exact" when each does
 * exactly, "close" when some only almost do, "none" when any finds nothing.
 */
function matchAll(names: readonly string[], parts: readonly string[]): NameCloseness {
  const free = [...parts];
  let close = false;
  for (const name of names) {
    let at = free.findIndex((p) => nameCloseness(name, p) === "exact");
    if (at === -1) {
      at = free.findIndex((p) => nameCloseness(name, p) === "close");
      close = true;
    }
    if (at === -1) return "none";
    free.splice(at, 1);
  }
  return close ? "close" : "exact";
}

/**
 * How an entry's names meet a submission's partnership label. A team
 * entry matches on any one name (its team name or its contact), or when the
 * label contains its team name.
 */
function nameMatch(
  entry: Pick<ApiEventRegistration, "dancer_1" | "dancer_2">,
  label: string,
  isTeam: boolean
): NameCloseness {
  const names = entryNames(entry);
  const parts = labelNames(label);
  if (isTeam) {
    const whole = plain(label);
    const each = names.flatMap((n) => parts.map((p) => nameCloseness(n, p)));
    if (each.includes("exact") || names.some((n) => plain(n).length >= 4 && whole.includes(plain(n)))) return "exact";
    return each.includes("close") ? "close" : "none";
  }
  return matchAll(names, parts);
}

// ---------------------------------------------------------------------------
// Reconciling
// ---------------------------------------------------------------------------

export type RegistrationStatus =
  /** A submission covers it. */
  | "submitted"
  /** Classic at The Open with a song for only one of prelims and finals. */
  | "missing-round"
  /** Not covered, but a submission almost names its dancers, or names them in another division. */
  | "possible"
  /** Nothing submitted. */
  | "missing"
  /** The admin marked it as needing no submission here. */
  | "handled"
  /** Signed up, then withdrew from competing; any songs stay submitted, off the event page. */
  | "scratched";

export type ReconciledRegistration = {
  entry: ApiEventRegistration;
  /** The deejaytools division its registration division stands for, if recognised. */
  division: string | null;
  status: RegistrationStatus;
  /** The submissions that cover it (linked by hand, or matched by name). */
  matches: ApiAdminEventSongSubmission[];
  /** Submissions that look like it, for a "possible" entry. */
  candidates: ApiAdminEventSongSubmission[];
  /** For "missing-round": the round no song covers yet. */
  missingRound?: "prelims" | "finals";
};

export type Reconciliation = {
  rows: ReconciledRegistration[];
  /** Submissions no entry accounts for: not linked or matched by any entry. */
  unregistered: ApiAdminEventSongSubmission[];
};

/** Whether two partnership labels are the same, case, accents and punctuation aside. */
export function sameLabel(a: string, b: string): boolean {
  return plain(a) === plain(b);
}

function roundGap(subs: readonly ApiAdminEventSongSubmission[]): "prelims" | "finals" | undefined {
  let prelims = false;
  let finals = false;
  for (const s of subs) {
    if (s.round === "prelims_and_finals" || s.round === "prelims_only") prelims = true;
    if (s.round === "prelims_and_finals" || s.round === "finals_only") finals = true;
  }
  if (prelims && !finals) return "finals";
  if (finals && !prelims) return "prelims";
  return undefined;
}

/**
 * Each registration entry's status against the event's submissions, in list
 * order, and the submissions no entry accounts for.
 *
 * An entry linked by hand (`linked_label`) is covered by every submission
 * with that partnership label, in any division. Otherwise it is covered by
 * submissions in its division (any, when its division is not recognised;
 * either ProAm division, when it names ProAm without saying who leads)
 * whose label names all its dancers exactly. Such a ProAm entry takes its
 * matched song's division, else `PROAM_EITHER`. It looks like a submission whose
 * label almost names them (any division) or names them in another division. `roundsSplit` (The Open) checks a
 * Classic entry's songs cover both prelims and finals.
 */
export function reconcileRegistrations(
  entries: readonly ApiEventRegistration[],
  submissions: readonly ApiAdminEventSongSubmission[],
  divisions: readonly string[],
  roundsSplit: boolean
): Reconciliation {
  const accounted = new Set<string>();
  const rows = entries.map((entry): ReconciledRegistration => {
    let division = divisionForRegistration(entry.division, divisions);
    const isTeam = division === "Teams" || division === "Cabaret";
    // ProAm without a role: either ProAm division, decided by the song.
    const proAm = division === null ? proAmDivisions(entry.division, divisions) : [];
    const inDivision = (s: ApiAdminEventSongSubmission) =>
      proAm.length > 0
        ? proAm.includes(s.division?.trim() ?? "")
        : division === null || s.division?.trim() === division;

    let matches: ApiAdminEventSongSubmission[];
    let candidates: ApiAdminEventSongSubmission[] = [];
    if (entry.linked_label) {
      const linked = entry.linked_label;
      matches = submissions.filter((s) => sameLabel(s.partnership_label, linked));
    } else {
      matches = [];
      for (const s of submissions) {
        const how = nameMatch(entry, s.partnership_label, isTeam);
        if (how === "exact" && inDivision(s)) matches.push(s);
        else if (how !== "none") candidates.push(s);
      }
    }
    for (const s of matches) accounted.add(s.id);
    if (matches.length > 0) candidates = [];
    if (proAm.length > 0) {
      const songDivision = matches.map((s) => s.division?.trim() ?? "").find((d) => proAm.includes(d));
      division = songDivision ?? PROAM_EITHER;
    }

    let status: RegistrationStatus;
    let missingRound: "prelims" | "finals" | undefined;
    if (entry.scratched) status = "scratched";
    else if (entry.handled) status = "handled";
    else if (matches.length > 0) {
      missingRound = roundsSplit && division === ROUND_SPLIT_DIVISION ? roundGap(matches) : undefined;
      status = missingRound ? "missing-round" : "submitted";
    } else status = candidates.length > 0 ? "possible" : "missing";

    return { entry, division, status, matches, candidates, ...(missingRound ? { missingRound } : {}) };
  });
  const unregistered = submissions.filter((s) => !accounted.has(s.id));
  return { rows, unregistered };
}

/** Statuses that still need the admin's attention. */
export const NEEDS_ATTENTION: readonly RegistrationStatus[] = ["missing", "possible", "missing-round"];

/** One line per entry, "Division: Dancer 1 & Dancer 2", for pasting into a message. */
export function registrationLines(rows: readonly ReconciledRegistration[]): string {
  return rows
    .map(({ entry }) => `${entry.division}: ${entryNames(entry).join(" & ")}`)
    .join("\n");
}

/** An entry's dancers as one name: "Dancer 1 & Dancer 2". */
export function registrationName(entry: Pick<ApiEventRegistration, "dancer_1" | "dancer_2">): string {
  return entryNames(entry).join(" & ");
}

/** Statuses with no music in at all, where a song on file is worth showing. */
export const NO_MUSIC_IN: readonly RegistrationStatus[] = ["missing", "possible"];

/**
 * The songs on file (GET /v1/admin/events/:id/registrations/songs-on-file)
 * of each entry with no music in, by entry id: "likely on file". An entry
 * the web app counts as submitted, handled or scratched is left out, even
 * when the API's answer still names it.
 */
export function likelyOnFile(
  rows: readonly ReconciledRegistration[],
  songsOnFile: readonly ApiRegistrationSongsOnFile[]
): Map<string, ApiSongOnFile[]> {
  const byEntry = new Map(songsOnFile.map((r) => [r.registration_id, r.candidates]));
  const out = new Map<string, ApiSongOnFile[]>();
  for (const r of rows) {
    const candidates = byEntry.get(r.entry.id);
    if (candidates && candidates.length > 0 && NO_MUSIC_IN.includes(r.status)) out.set(r.entry.id, candidates);
  }
  return out;
}

/** One person a reminder email would go to, with the entries it is about. */
export type ReminderRecipient = { name: string; email: string; entries: ReconciledRegistration[] };

/**
 * Who a send of reminder emails writes to: the owners of the songs on file
 * of the entries likely on file (`likelyOnFile`), one each however many
 * entries they have, in list order. An entry not due (emailed about in the
 * last 24 hours, or nobody to email) is left out, as the API leaves it out.
 */
export function reminderRecipients(
  rows: readonly ReconciledRegistration[],
  songsOnFile: readonly ApiRegistrationSongsOnFile[]
): ReminderRecipient[] {
  const likely = likelyOnFile(rows, songsOnFile);
  const byEntry = new Map(songsOnFile.map((r) => [r.registration_id, r]));
  const people = new Map<string, ReminderRecipient>();
  for (const row of rows) {
    const found = likely.has(row.entry.id) ? byEntry.get(row.entry.id) : undefined;
    if (!found?.recipient || !found.reminder_due) continue;
    const { name, email } = found.recipient;
    const person = people.get(email) ?? { name, email, entries: [] };
    person.entries.push(row);
    people.set(email, person);
  }
  return [...people.values()];
}

/** How many of a division's registered entries still have music to come. */
export type MissingCount = {
  /**
   * Nothing submitted, or (Classic at The Open) a round still to come; not
   * counting those likely on file, which `onFile` has instead.
   */
  missing: number;
  /** Not matched, but a submission looks like it: may be in already. */
  possible: number;
  /**
   * Missing or possible entries likely to have a song on file (admins only;
   * else 0). A possible one stays in `possible` too; a missing one does not.
   */
  onFile: number;
};

/**
 * Missing and possible counts per deejaytools division, for the event page
 * staff view, with how many of them are likely on file (the ids in `onFile`,
 * from `likelyOnFile`). A missing entry likely on file counts as on file
 * only, so the counts read "1 missing · 2 likely on file" rather than
 * counting it twice. Entries whose registration division is not recognised
 * are counted under `null`. Divisions with nothing outstanding are left out.
 */
export function missingByDivision(
  rows: readonly ReconciledRegistration[],
  onFile: ReadonlySet<string> | ReadonlyMap<string, unknown> = new Set()
): Map<string | null, MissingCount> {
  const counts = new Map<string | null, MissingCount>();
  for (const r of rows) {
    const key = r.status === "possible" ? "possible" : r.status === "missing" || r.status === "missing-round" ? "missing" : null;
    if (!key) continue;
    const c = counts.get(r.division) ?? { missing: 0, possible: 0, onFile: 0 };
    const likely = onFile.has(r.entry.id);
    if (likely) c.onFile++;
    if (!(likely && key === "missing")) c[key]++;
    counts.set(r.division, c);
  }
  return counts;
}

/** How far a division's registered entries are from all having music in. */
export type Progress = {
  /** Entries submitted, or marked as needing no submission here. */
  complete: number;
  /** Entries still competing: the list less those scratched. */
  total: number;
};

/**
 * Complete and competing counts per deejaytools division, for the event
 * page staff view: complete is submitted or handled; missing, possible and
 * a Classic round still to come are not; scratched entries are left out.
 * Entries whose registration division is not recognised are counted under
 * `null`. A division whose entries are all scratched is left out.
 *
 * Music in from entries not on the list (`unregistered`, from
 * reconcileRegistrations) adds to both counts, one per partnership per
 * division, so the total is everyone competing as far as anyone knows. A
 * submission that is a possible match for an entry is left out, since it may
 * be that entry's; one with no division has nowhere to count.
 */
export function progressByDivision(
  rows: readonly ReconciledRegistration[],
  unregistered: readonly ApiAdminEventSongSubmission[] = []
): Map<string | null, Progress> {
  const counts = new Map<string | null, Progress>();
  for (const r of rows) {
    if (r.status === "scratched") continue;
    const c = counts.get(r.division) ?? { complete: 0, total: 0 };
    c.total++;
    if (r.status === "submitted" || r.status === "handled") c.complete++;
    counts.set(r.division, c);
  }
  const possibly = new Set(rows.flatMap((r) => r.candidates.map((s) => s.id)));
  const seen = new Set<string>();
  for (const s of unregistered) {
    const division = s.division?.trim();
    if (!division || possibly.has(s.id)) continue;
    const key = `${division}\u0000${plain(s.partnership_label)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const c = counts.get(division) ?? { complete: 0, total: 0 };
    c.total++;
    c.complete++;
    counts.set(division, c);
  }
  return counts;
}

/**
 * Entries with music in that are not on the registration list, as
 * progressByDivision counts them into its totals (one per couple and
 * division, leaving out those that may be a listed entry's).
 */
export function unregisteredEntryCount(
  rows: readonly ReconciledRegistration[],
  unregistered: readonly ApiAdminEventSongSubmission[]
): number {
  let total = 0;
  for (const progress of progressByDivision(rows, unregistered).values()) total += progress.total;
  return total - rows.filter((r) => r.status !== "scratched").length;
}

/** The share complete as a whole percent, or null with nothing to count. */
export function percentComplete(progress: Progress | undefined): number | null {
  if (!progress || progress.total === 0) return null;
  return Math.round((progress.complete / progress.total) * 100);
}

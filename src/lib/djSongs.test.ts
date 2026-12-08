import { describe, expect, it } from "vitest";
import {
  MATCH_STYLES,
  NO_CONTEST,
  OTHER,
  choiceOfList,
  contestList,
  divisionsOf,
  djsOf,
  fillDown,
  groupByDivision,
  importEntries,
  listText,
  matchRows,
  ownMatchText,
  planViewProps,
  readHeading,
  replacedLists,
  roundName,
  roundsOf,
  rowsFromParsed,
  sharedRounds,
  songText,
  strongestLevel,
  swapTitleAndArtist,
  unreadLines,
} from "./djSongs";
import type { ApiEventDjSongs, ApiMyDjSong } from "@/schemas";

function mine(over: Partial<ApiMyDjSong>): ApiMyDjSong {
  return {
    id: "s",
    event_id: "ev",
    division: "Novice",
    level: null,
    contest_type: null,
    round: null,
    heat: null,
    position: 0,
    title: "Neon Harbor",
    artist: "Juno Park",
    remix: "",
    matches: [],
    own_matches: [],
    round_shared: false,
    created_at: 0,
    updated_at: 0,
    ...over,
  };
}

describe("djSongs", () => {
  it("turns parsed songs into rows, swaps title and artist, and keeps only rows to import", () => {
    const rows = rowsFromParsed({
      format: "vdj_m3u",
      entries: [
        { line: 1, raw: "#EXTVDJ:a", title: "Neon Harbor", artist: "Juno Park", remix: "", path: "/m/a.mp3" },
        { line: 3, raw: "#EXTVDJ:b", title: "Danger", artist: "Blake Hart", remix: "Edit", path: "" },
      ],
      unreadable: [],
      skipped: 0,
      notes: [],
    });
    expect(rows.map((r) => r.key)).toEqual(["1-0", "3-1"]);
    expect(swapTitleAndArtist(rows)[0]).toMatchObject({ title: "Juno Park", artist: "Neon Harbor" });
    const kept = importEntries([{ ...rows[0], title: "  Neon Harbour " }, { ...rows[1], dropped: true }, { ...rows[1], key: "x", title: " " }]);
    expect(kept).toBeNull(); // no contest yet
    const placed = { ...rows[0], title: "  Neon Harbour ", contest: { ...NO_CONTEST, contestType: "JnJ", division: "Novice" }, heat: "2" };
    expect(importEntries([placed, { ...rows[1], dropped: true }, { ...rows[1], key: "x", title: " " }])).toEqual([
      { division: "Novice JnJ", level: "Novice", contest_type: "JnJ", round: null, heat: 2, title: "Neon Harbour", artist: "Juno Park", remix: "", raw: "#EXTVDJ:a", path: "/m/a.mp3" },
    ]);
  });

  it("reads a line that only says what the songs under it are for", () => {
    expect(readHeading("Heat 1")).toEqual({ heat: "1" });
    expect(readHeading("  HEAT #02: ")).toEqual({ heat: "2" });
    expect(readHeading("Novice JnJ - Heat 2")).toEqual({ division: "Novice", contestType: "JnJ", heat: "2" });
    expect(readHeading("All-Stars Jack & Jill")).toEqual({ division: "All Star", contestType: "JnJ" });
    expect(readHeading("Strictly (Champions)")).toEqual({ division: "Champion", contestType: "Strictly" });
    // As DJs shorten them, with the round.
    expect(readHeading("Int - JJ Prelims")).toEqual({ division: "Intermediate", contestType: "JnJ", round: "prelims" });
    expect(readHeading("Adv J&J Semi-Finals")).toEqual({ division: "Advanced", contestType: "JnJ", round: "semifinals" });
    expect(readHeading("Nov Strictly finals")).toEqual({ division: "Novice", contestType: "Strictly", round: "finals" });
    expect(readHeading("Quarter Finals heat 2")).toEqual({ round: "quarterfinals", heat: "2" });
    expect(readHeading("Semis")).toEqual({ round: "semifinals" });
    expect(readHeading("Finals")).toEqual({ round: "finals" });
    // A contest type and a round: the rest is a division of the event's own.
    expect(readHeading("JJ Semi Finals - Masters ")).toEqual({ division: "Masters", contestType: "JnJ", round: "semifinals" });
    expect(readHeading("Ugly Sweater JJ Prelims")).toEqual({ division: "Ugly Sweater", contestType: "JnJ", round: "prelims" });
    expect(readHeading("Strictly Finals - Allstar")).toEqual({ division: "All Star", contestType: "Strictly", round: "finals" });
    expect(readHeading("JJ Finals")).toEqual({ contestType: "JnJ", round: "finals" });
    // Anything more may be a song.
    for (const line of ["", "---", "We Are The Champions", "Queen - Champion", "Heat Wave", "The Final Countdown", "Nov 22", "Strictly Business - EPMD", "JJ - Masters", "Neon Harbor - Juno Park\tUgly Sweater JJ Finals"]) {
      expect(readHeading(line)).toBeNull();
    }
  });

  it("reads a column of an event's song log: a contest under another, with the DJ and the plan between", () => {
    // As the API's parser answers for the column: "x - y" is an entry, any other line unreadable.
    const column = [
      "JJ Finals - Adv", "Robin", "Spotlight", "Neon Harbor - Juno Park", "",
      "JJ Prelims - Masters ", "Sam", "Projected: 1 heats / 4 songs", "Heat 1", "Paper Lanterns - The Vale",
      "JJ Finals - Masters ", "Robin", "Allskate", "Slow Copper  - Mira Lund",
      "Ugly Sweater JJ Prelims", "Heat 2", "Tinsel Town - Otis Reed",
    ].map((text, i) => ({ text, line: i + 1 })).filter((l) => l.text);
    const parsed = {
      format: "text",
      entries: column.filter((l) => l.text.includes(" - ")).map(({ text, line }) => {
        const [artist, title] = text.split(" - ").map((t) => t.trim());
        return { line, raw: text, title, artist, remix: "", path: "" };
      }),
      unreadable: column.filter((l) => !l.text.includes(" - ")).map((l) => ({ ...l, reason: "" })),
      skipped: 0,
      notes: [],
    };
    const rows = swapTitleAndArtist(rowsFromParsed(parsed));
    expect(rows.map((r) => [r.title, r.artist, contestList(r.contest)?.division, r.round, r.heat])).toEqual([
      ["Neon Harbor", "Juno Park", "Advanced JnJ", "finals", ""],
      ["Paper Lanterns", "The Vale", "Masters JnJ", "prelims", "1"],
      ["Slow Copper", "Mira Lund", "Masters JnJ", "finals", ""],
      ["Tinsel Town", "Otis Reed", "Ugly Sweater JnJ", "prelims", "2"],
    ]);
    // Shown on the picker under Other, with the name filled in.
    expect(rows[1].contest).toMatchObject({ contestType: "JnJ", division: OTHER, otherDivision: "Masters" });
    expect(unreadLines(parsed).map((u) => u.text)).toEqual([
      "Robin", "Spotlight", "Sam", "Projected: 1 heats / 4 songs", "Robin", "Allskate",
    ]);
  });

  it("gives each row what the headings above it say, else where the caller has the song", () => {
    const entry = (line: number, title: string, raw = `A - ${title}`) => ({ line, raw, title, artist: "A", remix: "", path: "" });
    const heading = (line: number, text: string) => ({ line, text, reason: "" });
    const parsed = (entries: ReturnType<typeof entry>[], unreadable: ReturnType<typeof heading>[]) => ({
      format: "text",
      entries,
      unreadable,
      skipped: 0,
      notes: [],
    });
    const at = (rows: ReturnType<typeof rowsFromParsed>) =>
      rows.map((r) => [r.title, contestList(r.contest)?.division ?? "", r.heat]);

    const list = parsed(
      [
        entry(2, "One"),
        // "Title - Artist" to the parser, a heading to a person.
        entry(4, "Heat 1", "Advanced Strictly - Heat 1"),
        entry(5, "Two"),
        entry(7, "Three"),
      ],
      [heading(1, "Novice JnJ heat 3"), heading(3, "not a song"), heading(6, "Intermediate")]
    );
    expect(at(rowsFromParsed(list))).toEqual([
      ["One", "Novice JnJ", "3"],
      ["Two", "Advanced Strictly", "1"],
      ["Three", "Intermediate Strictly", ""],
    ]);
    expect(unreadLines(list).map((u) => u.text)).toEqual(["not a song"]);

    const was = { artist: "A", level: "Novice", contest_type: "JnJ", division: "Novice JnJ" };
    const mineNow = [
      mine({ ...was, id: "1", title: "one", heat: 2 }),
      mine({ ...was, id: "2", title: "Two", heat: 1 }),
      mine({ ...was, id: "3", title: "Two", heat: 2 }),
    ];
    const songs = [entry(2, "One"), entry(3, "Two"), entry(4, "Three")];
    expect(at(rowsFromParsed(parsed(songs, []), mineNow))).toEqual([
      ["One", "Novice JnJ", "2"],
      ["Two", "", ""],
      ["Three", "", ""],
    ]);
    // A heat above it wins; the contest is still the one the song is on.
    expect(at(rowsFromParsed(parsed(songs, [heading(1, "Heat 4")]), mineNow))[0]).toEqual(["One", "Novice JnJ", "4"]);
  });

  it("places a whole list from the heading a DJ wrote above its heats", () => {
    const song = (line: number, raw: string) => {
      const [title, artist] = raw.split(" - ");
      return { line, raw, title, artist, remix: "", path: "" };
    };
    const other = (line: number, text: string) => ({ line, text, reason: "" });
    const parsed = {
      format: "text",
      entries: [song(1, "Int - JJ Prelims"), song(5, "Neon - Juno"), song(7, "Fade - Kit")],
      unreadable: [other(2, "Ruby"), other(3, "Projected: heats / songs"), other(4, "Heat 1"), other(6, "Heat 2")],
      skipped: 0,
      notes: [],
    };
    const rows = rowsFromParsed(parsed);
    expect(rows.map((r) => [r.title, contestList(r.contest)?.division, r.heat])).toEqual([
      ["Neon", "Intermediate JnJ", "1"],
      ["Fade", "Intermediate JnJ", "2"],
    ]);
    expect(unreadLines(parsed).map((u) => u.text)).toEqual(["Ruby", "Projected: heats / songs"]);
  });

  it("starts each round's heats again, and keeps the songs of each apart", () => {
    const lines = ["JJ Prelims - Int", "Heat 1", "A - One", "Heat 2", "A - Two", "Semi Finals", "A - Three", "Heat 1", "A - Four", "JJ - Adv", "A - Five"];
    const at = lines.map((text, i) => ({ text, line: i + 1 }));
    const rows = rowsFromParsed({
      format: "text",
      entries: at.filter((l) => l.text.startsWith("A - ")).map(({ text, line }) => ({ line, raw: text, title: text.slice(4), artist: "A", remix: "", path: "" })),
      unreadable: at.filter((l) => !l.text.startsWith("A - ")).map((l) => ({ ...l, reason: "" })),
      skipped: 0,
      notes: [],
    });
    expect(rows.map((r) => [r.title, contestList(r.contest)?.division, r.round, r.heat])).toEqual([
      ["One", "Intermediate JnJ", "prelims", "1"],
      ["Two", "Intermediate JnJ", "prelims", "2"],
      ["Three", "Intermediate JnJ", "semifinals", ""],
      ["Four", "Intermediate JnJ", "semifinals", "1"],
      ["Five", "Advanced JnJ", "", ""],
    ]);
    const [group] = groupByDivision([
      mine({ id: "none", position: 0 }),
      mine({ id: "final", round: "finals", position: 1 }),
      mine({ id: "semi", round: "semifinals", heat: 1, position: 2 }),
      mine({ id: "prelim-2", round: "prelims", heat: 2, position: 3 }),
      mine({ id: "prelim-1", round: "prelims", heat: 1, position: 4 }),
    ]);
    expect(group.songs.map((s) => s.id)).toEqual(["prelim-1", "prelim-2", "semi", "final", "none"]);
    // Importing the songs again without headings: each back where it was.
    const plain = { format: "text", entries: [{ line: 1, raw: "x", title: "One", artist: "A", remix: "", path: "" }], unreadable: [], skipped: 0, notes: [] };
    expect(rowsFromParsed(plain, [mine({ title: "One", artist: "A", round: "semifinals", heat: 2 })])[0]).toMatchObject({ round: "semifinals", heat: "2" });
  });

  it("keeps a song's round under a heading that names only the contest it is in", () => {
    const under = (heading: string) =>
      rowsFromParsed(
        {
          format: "text",
          entries: [{ line: 2, raw: "A - One", title: "One", artist: "A", remix: "", path: "" }],
          unreadable: [{ line: 1, text: heading, reason: "" }],
          skipped: 0,
          notes: [],
        },
        [mine({ title: "One", artist: "A", division: "Novice JnJ", level: "Novice", contest_type: "JnJ", round: "semifinals", heat: 2 })]
      )[0];
    expect(under("Novice JnJ")).toMatchObject({ round: "semifinals", heat: "2" });
    expect(under("Novice JnJ heat 3")).toMatchObject({ round: "semifinals", heat: "3" });
    expect(under("Novice JnJ finals")).toMatchObject({ round: "finals", heat: "" });
    expect(under("Advanced JnJ")).toMatchObject({ round: "", heat: "" });
  });

  it("names the rounds an import replaces, and the contests with songs that stay", () => {
    const now = groupByDivision([
      mine({ id: "1", division: "Novice JnJ", round: "prelims" }),
      mine({ id: "2", division: "Novice JnJ", round: "prelims" }),
      mine({ id: "3", division: "Novice JnJ", round: null }),
      mine({ id: "4", division: "Showcase", round: null }),
    ]);
    const of = (...songs: [string, "prelims" | "finals" | null][]) =>
      replacedLists(songs.map(([division, round]) => ({ division, round })), now);
    expect(of(["novice jnj", "finals"])).toEqual({ replaced: ["novice jnj finals (new)"], partly: ["novice jnj"] });
    expect(of(["Novice JnJ", "finals"], ["Novice JnJ", "prelims"], ["Novice JnJ", null])).toEqual({
      replaced: ["Novice JnJ prelims (2 now)", "Novice JnJ finals (new)", "Novice JnJ with no round (1 now)"],
      partly: [],
    });
    // No rounds on either side: just the contest.
    expect(of(["Showcase", null], ["Strictly", null])).toEqual({ replaced: ["Showcase (1 now)", "Strictly (new)"], partly: [] });
    expect(of()).toEqual({ replaced: [], partly: [] });
  });

  it("fills a row's contest and heat down to every row below it", () => {
    const rows = rowsFromParsed({
      format: "text",
      entries: [1, 2, 3].map((line) => ({ line, raw: "", title: `S${line}`, artist: "", remix: "", path: "" })),
      unreadable: [],
      skipped: 0,
      notes: [],
    });
    const contest = { ...NO_CONTEST, contestType: "JnJ", division: "Novice" };
    rows[1] = { ...rows[1], contest, heat: "2" };
    expect(fillDown(rows, rows[1].key).map((r) => [r.contest.division, r.heat])).toEqual([
      ["", ""],
      ["Novice", "2"],
      ["Novice", "2"],
    ]);
    // A heat from a heading in the list stays.
    rows[2] = { ...rows[2], heat: "3", heatFromHeading: true };
    expect(fillDown(rows, rows[1].key)[2]).toMatchObject({ contest, heat: "3" });
    // So does a round.
    rows[1] = { ...rows[1], round: "prelims" };
    expect(fillDown(rows, rows[1].key)[2].round).toBe("prelims");
    rows[2] = { ...rows[2], round: "finals", roundFromHeading: true };
    expect(fillDown(rows, rows[1].key)[2].round).toBe("finals");
  });

  it("says where else the caller has a song, and what differs", () => {
    const song = mine({ title: "Neon", artist: "Juno" });
    const match = { level: "exact" as const, id: "x", text: "Neon - Juno", division: "Novice JnJ", round: null, heat: 2 };
    expect(ownMatchText(song, match)).toBe("Also in Novice JnJ, heat 2");
    expect(ownMatchText(song, { ...match, round: "semifinals" })).toBe("Also in Novice JnJ, semifinals, heat 2");
    expect(ownMatchText(song, { ...match, level: "likely", heat: null, text: "Neon (Club) - Juno" })).toBe(
      "Also in Novice JnJ: Neon (Club) - Juno (likely the same)"
    );
  });

  it("writes a song as one line", () => {
    expect(songText({ title: "Neon", artist: "Juno" })).toBe("Neon - Juno");
    expect(songText({ title: "Neon", artist: "Juno", remix: "Club" })).toBe("Neon (Club) - Juno");
    expect(songText({ title: "Neon", artist: "", remix: "Club" })).toBe("Neon (Club)");
  });

  it("names a list by its division and contest type together", () => {
    expect(contestList({ ...NO_CONTEST, contestType: "JnJ", division: "All Star" })).toEqual({
      division: "All Star JnJ",
      level: "All Star",
      contest_type: "JnJ",
    });
    expect(
      contestList({ contestType: "Strictly", otherContestType: "left over", division: OTHER, otherDivision: " Masters " })
    ).toEqual({ division: "Masters Strictly", level: "Masters", contest_type: "Strictly" });
    expect(contestList({ ...NO_CONTEST, contestType: OTHER, otherContestType: "Pairs Showcase" })).toEqual({
      division: "Pairs Showcase",
      level: "",
      contest_type: "Pairs Showcase",
    });
  });

  it("names no list until both are picked and named", () => {
    expect(contestList(NO_CONTEST)).toBeNull();
    expect(contestList({ ...NO_CONTEST, division: "Novice" })).toBeNull();
    expect(contestList({ ...NO_CONTEST, contestType: "JnJ" })).toBeNull();
    expect(contestList({ ...NO_CONTEST, contestType: "JnJ", division: OTHER })).toBeNull();
    expect(contestList({ ...NO_CONTEST, contestType: OTHER, otherContestType: " " })).toBeNull();
    expect(contestList({ ...NO_CONTEST, contestType: OTHER, otherContestType: "Showcase", division: OTHER })).toBeNull();
  });

  it("finds the choice that names a stored list, one named by hand included", () => {
    for (const choice of [
      { ...NO_CONTEST, contestType: "JnJ", division: "Novice" },
      { ...NO_CONTEST, contestType: "Strictly", division: OTHER, otherDivision: "Masters" },
      { ...NO_CONTEST, contestType: OTHER, otherContestType: "Pairs Showcase" },
    ]) {
      const list = contestList(choice)!;
      expect(choiceOfList({ division: list.division, level: list.level || null, contestType: list.contest_type })).toEqual(choice);
    }
    const byHand = choiceOfList({ division: "Prelims", level: "Novice", contestType: "Jack & Jill" });
    expect(contestList(byHand)?.division).toBe("Prelims");
  });

  it("shows a list's name, and only what the name leaves out", () => {
    expect(listText({ division: "Novice JnJ", level: "Novice", contestType: "JnJ" })).toBe("Novice JnJ");
    expect(listText({ division: "Prelims", level: "Novice", contestType: null })).toBe("Prelims · Novice");
  });

  it("groups the caller's songs by division, ignoring case, in order", () => {
    const groups = groupByDivision([
      mine({ id: "b", division: "novice", position: 1 }),
      mine({ id: "a", division: "Novice", position: 0, level: "Novice" }),
      mine({ id: "c", division: "Advanced" }),
    ]);
    expect(groups.map((g) => [g.division, g.songs.map((s) => s.id)])).toEqual([
      ["Advanced", ["c"]],
      ["novice", ["a", "b"]],
    ]);
  });

  it("picks the strongest match level", () => {
    expect(strongestLevel(["possible", "likely"])).toBe("likely");
    expect(strongestLevel([])).toBeNull();
  });

  it("marks a likely or certain match red and a possible one yellow", () => {
    expect(MATCH_STYLES.exact.row).toContain("border-destructive");
    expect(MATCH_STYLES.likely).toEqual(MATCH_STYLES.exact);
    expect(MATCH_STYLES.possible.row).toContain("border-yellow-500");
    expect(MATCH_STYLES.possible.badge.className).toContain("border-yellow-500");
  });

  it("maps an import plan for the plan view", () => {
    const where = { division: "Novice JnJ", round: null, heat: 1 };
    const props = planViewProps({
      fingerprint: "f",
      counts: { kept: 1, moved: 1, renamed: 1, added: 1, removed: 1 },
      moved: [{ id: "m", title: "M", artist: "Z", remix: "", division: "Novice JnJ", from_round: null, from_heat: null, round: "finals", heat: 2 }],
      renamed: [{ id: "r", position: 0, from: { title: "A", artist: "X", remix: "", ...where }, to: { title: "B", artist: "X", remix: "", ...where }, ambiguous: true }],
      added: [{ position: 1, title: "C", artist: "", remix: "", ...where }],
      removed: [{ id: "d", title: "D", artist: "Y", remix: "Mix", division: "Masters", round: null, heat: null }],
      shared_rounds: [],
    });
    expect(props.renamed[0]).toEqual({ id: "r", from: { text: "A - X · Novice JnJ, heat 1" }, to: { text: "B - X · Novice JnJ, heat 1" }, ambiguous: true });
    expect(props.added).toEqual([{ text: "C · Novice JnJ, heat 1" }]);
    expect(props.removed).toEqual([{ id: "d", text: "D (Mix) - Y · Masters" }]);
    expect(props.moved).toEqual([
      { id: "m", from: { text: "in no round or heat" }, to: { text: "M - Z · Novice JnJ, finals, heat 2" }, ambiguous: false },
    ]);
  });

  it("finds the rounds more than one DJ has songs for, heats and case aside", () => {
    const entry = (dj: string, division: string, round: "prelims" | "finals" | null, heat: number | null = null) => ({
      ...{ id: `${dj}-${division}-${round}-${heat}`, dj: { id: dj, name: dj.toUpperCase() }, division, round, heat },
      ...{ level: null, contest_type: null, position: 0, title: "T", artist: "A", remix: "", updated_at: 0 },
    });
    const data: ApiEventDjSongs = {
      entries: [
        entry("cy", "Novice JnJ", null),
        entry("bo", "Novice JnJ", null),
        entry("bo", "Novice JnJ", "prelims", 1),
        entry("al", "novice jnj", "prelims", 2),
        // One DJ twice, a round against no round, and another contest are not shared.
        entry("al", "Novice JnJ", "finals", 1),
        entry("al", "Novice JnJ", "finals", 2),
        entry("cy", "Novice Strictly", "finals"),
      ],
      matches: [],
      own_matches: [],
    };
    expect(sharedRounds(data)).toEqual([
      { name: "Novice JnJ prelims", djs: ["AL", "BO"] },
      { name: "Novice JnJ", djs: ["BO", "CY"] },
    ]);
    expect(sharedRounds(data, (e) => e.dj.id === "cy").map((r) => r.name)).toEqual(["Novice JnJ"]);
    expect(roundsOf(data.entries)).toHaveLength(4);
    expect(roundName({ division: "Showcase", round: null })).toBe("Showcase");
  });

  it("lists the managers' view: DJs, divisions and matches kept by a filter", () => {
    const entry = (id: string, dj: string, division: string) => ({
      id,
      dj: { id: dj, name: dj.toUpperCase() },
      division,
      level: null,
      contest_type: null,
      round: null,
      heat: null,
      position: 0,
      title: "Neon",
      artist: "Juno",
      remix: "",
      updated_at: 0,
    });
    const data: ApiEventDjSongs = {
      entries: [entry("1", "bo", "Novice"), entry("2", "al", "novice"), entry("3", "cy", "Masters")],
      own_matches: [],
      matches: [
        { level: "exact", a: "1", b: "2" },
        { level: "likely", a: "2", b: "3" },
        { level: "possible", a: "1", b: "gone" },
      ],
    };
    expect(djsOf(data).map((d) => d.name)).toEqual(["AL", "BO", "CY"]);
    expect(divisionsOf(data.entries)).toEqual(["Masters", "Novice"]);
    expect(matchRows(data, "matches").map((m) => m.level)).toEqual(["exact", "likely"]);
    expect(matchRows(data, "matches", (e) => e.dj.id === "cy").map((m) => m.level)).toEqual(["likely"]);
  });
});

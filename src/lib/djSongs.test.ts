import { describe, expect, it } from "vitest";
import {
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
  rowsFromParsed,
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
    heat: null,
    position: 0,
    title: "Neon Harbor",
    artist: "Juno Park",
    remix: "",
    matches: [],
    own_matches: [],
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
      { division: "Novice JnJ", level: "Novice", contest_type: "JnJ", heat: 2, title: "Neon Harbour", artist: "Juno Park", remix: "", raw: "#EXTVDJ:a", path: "/m/a.mp3" },
    ]);
  });

  it("reads a line that only says what the songs under it are for", () => {
    expect(readHeading("Heat 1")).toEqual({ heat: "1" });
    expect(readHeading("  HEAT #02: ")).toEqual({ heat: "2" });
    expect(readHeading("Novice JnJ - Heat 2")).toEqual({ division: "Novice", contestType: "JnJ", heat: "2" });
    expect(readHeading("All-Stars Jack & Jill")).toEqual({ division: "All Star", contestType: "JnJ" });
    expect(readHeading("Strictly (Champions)")).toEqual({ division: "Champion", contestType: "Strictly" });
    // As DJs shorten them, with the round.
    expect(readHeading("Int - JJ Prelims")).toEqual({ division: "Intermediate", contestType: "JnJ" });
    expect(readHeading("Adv J&J Semi-Finals")).toEqual({ division: "Advanced", contestType: "JnJ" });
    expect(readHeading("Nov Strictly finals")).toEqual({ division: "Novice", contestType: "Strictly" });
    // Anything more may be a song.
    for (const line of ["", "---", "We Are The Champions", "Queen - Champion", "Heat Wave", "Finals", "The Final Countdown", "Nov 22"]) {
      expect(readHeading(line)).toBeNull();
    }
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
        // "Artist - Title" to the parser, a heading to a person.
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
  });

  it("says where else the caller has a song, and what differs", () => {
    const song = mine({ title: "Neon", artist: "Juno" });
    const match = { level: "exact" as const, id: "x", text: "Juno - Neon", division: "Novice JnJ", heat: 2 };
    expect(ownMatchText(song, match)).toBe("Also in Novice JnJ, heat 2");
    expect(ownMatchText(song, { ...match, level: "likely", heat: null, text: "Juno - Neon (Club)" })).toBe(
      "Also in Novice JnJ: Juno - Neon (Club) (likely the same)"
    );
  });

  it("writes a song as one line", () => {
    expect(songText({ title: "Neon", artist: "Juno" })).toBe("Juno - Neon");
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

  it("maps an import plan for the plan view", () => {
    const where = { division: "Novice JnJ", heat: 1 };
    const props = planViewProps({
      fingerprint: "f",
      counts: { kept: 1, moved: 1, renamed: 1, added: 1, removed: 1 },
      moved: [{ id: "m", title: "M", artist: "Z", remix: "", division: "Novice JnJ", from_heat: null, heat: 2 }],
      renamed: [{ id: "r", position: 0, from: { title: "A", artist: "X", remix: "", ...where }, to: { title: "B", artist: "X", remix: "", ...where }, ambiguous: true }],
      added: [{ position: 1, title: "C", artist: "", remix: "", ...where }],
      removed: [{ id: "d", title: "D", artist: "Y", remix: "Mix", division: "Masters", heat: null }],
    });
    expect(props.renamed[0]).toEqual({ id: "r", from: { text: "X - A · Novice JnJ, heat 1" }, to: { text: "X - B · Novice JnJ, heat 1" }, ambiguous: true });
    expect(props.added).toEqual([{ text: "C · Novice JnJ, heat 1" }]);
    expect(props.removed).toEqual([{ id: "d", text: "Y - D (Mix) · Masters" }]);
    expect(props.moved).toEqual([
      { id: "m", from: { text: "in no heat" }, to: { text: "Z - M · Novice JnJ, heat 2" }, ambiguous: false },
    ]);
  });

  it("lists the managers' view: DJs, divisions and matches kept by a filter", () => {
    const entry = (id: string, dj: string, division: string) => ({
      id,
      dj: { id: dj, name: dj.toUpperCase() },
      division,
      level: null,
      contest_type: null,
      heat: null,
      position: 0,
      title: "Neon",
      artist: "Juno",
      remix: "",
      updated_at: 0,
    });
    const data: ApiEventDjSongs = {
      entries: [entry("1", "bo", "Novice"), entry("2", "al", "novice"), entry("3", "cy", "Masters")],
      matches: [
        { level: "exact", a: "1", b: "2" },
        { level: "likely", a: "2", b: "3" },
        { level: "possible", a: "1", b: "gone" },
      ],
    };
    expect(djsOf(data).map((d) => d.name)).toEqual(["AL", "BO", "CY"]);
    expect(divisionsOf(data.entries)).toEqual(["Masters", "Novice"]);
    expect(matchRows(data).map((m) => m.level)).toEqual(["exact", "likely"]);
    expect(matchRows(data, (e) => e.dj.id === "cy").map((m) => m.level)).toEqual(["likely"]);
  });
});

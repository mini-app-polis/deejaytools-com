import { describe, expect, it } from "vitest";
import {
  NO_CONTEST,
  OTHER,
  choiceOfList,
  contestList,
  divisionsOf,
  djsOf,
  groupByDivision,
  importEntries,
  listText,
  matchRows,
  planViewProps,
  rowsFromParsed,
  songText,
  strongestLevel,
  swapTitleAndArtist,
} from "./djSongs";
import type { ApiEventDjSongs, ApiMyDjSong } from "@/schemas";

function mine(over: Partial<ApiMyDjSong>): ApiMyDjSong {
  return {
    id: "s",
    event_id: "ev",
    division: "Novice",
    level: null,
    contest_type: null,
    position: 0,
    title: "Neon Harbor",
    artist: "Juno Park",
    remix: "",
    matches: [],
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
    expect(kept).toEqual([{ title: "Neon Harbour", artist: "Juno Park", remix: "", raw: "#EXTVDJ:a", path: "/m/a.mp3" }]);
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
    const props = planViewProps({
      fingerprint: "f",
      counts: { kept: 1, renamed: 1, added: 1, removed: 1 },
      renamed: [{ id: "r", position: 0, from: { title: "A", artist: "X", remix: "" }, to: { title: "B", artist: "X", remix: "" }, ambiguous: true }],
      added: [{ position: 1, title: "C", artist: "", remix: "" }],
      removed: [{ id: "d", title: "D", artist: "Y", remix: "Mix" }],
    });
    expect(props.renamed[0]).toEqual({ id: "r", from: { text: "X - A" }, to: { text: "X - B" }, ambiguous: true });
    expect(props.added).toEqual([{ text: "C" }]);
    expect(props.removed).toEqual([{ id: "d", text: "Y - D (Mix)" }]);
  });

  it("lists the managers' view: DJs, divisions and matches kept by a filter", () => {
    const entry = (id: string, dj: string, division: string) => ({
      id,
      dj: { id: dj, name: dj.toUpperCase() },
      division,
      level: null,
      contest_type: null,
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

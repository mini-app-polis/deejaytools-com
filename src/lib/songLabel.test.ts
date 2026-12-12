import { describe, expect, it } from "vitest";
import { divisionLabel, ownSongLabel, queueDivisionText, songLabel, songPieces, songVersion } from "./songLabel";

const SONG = {
  partnership_label: "Ann Lee & Bo Kim",
  division: "Classic",
  routine_name: "Fever",
  processed_filename: "AnnLee_BoKim_Classic_2027_Fever_v03.mp3",
};

describe("songLabel", () => {
  it("names a song by its pieces, without the season year", () => {
    expect(songLabel(SONG)).toBe("Ann Lee & Bo Kim - Classic - Fever - v03");
  });

  it("drops missing pieces", () => {
    expect(
      songLabel({ ...SONG, partnership_label: null, routine_name: "  ", processed_filename: null })
    ).toBe("Classic");
  });

  it("falls back to Untitled song when there are no pieces", () => {
    const bare = { partnership_label: null, division: null, routine_name: null, processed_filename: "x.mp3" };
    expect(songPieces(bare)).toBe("");
    expect(songLabel(bare)).toBe("Untitled song");
  });
});

describe("ownSongLabel", () => {
  const entry = { song_id: "s1", song_label: "Ann Lee & Bo Kim - Showcase - Fever - v01" };

  it("names an entered song as the owner's library has it", () => {
    expect(ownSongLabel(entry, [{ ...SONG, id: "s1" }])).toBe("Ann Lee & Bo Kim - Classic - Fever - v03");
  });

  it("keeps the event's label for a song not in the library", () => {
    expect(ownSongLabel(entry, [{ ...SONG, id: "other" }])).toBe(entry.song_label);
  });
});

describe("songVersion", () => {
  it("reads the version at the end of a processed filename", () => {
    expect(songVersion("A_Classic_2027_v12.wav")).toBe("v12");
    expect(songVersion("A_Classic_2027_v12")).toBe("v12");
  });

  it("is null without one", () => {
    expect(songVersion("A_v1_Classic.mp3")).toBeNull();
    expect(songVersion(null)).toBeNull();
  });
});

describe("Other and its typed division (ADR-0018 in api-deejaytools)", () => {
  it("reads an Other song by its typed division", () => {
    expect(divisionLabel("Other", " Solo Jazz ")).toBe("Solo Jazz");
    expect(divisionLabel("Other", null)).toBe("Other");
    expect(divisionLabel(" Classic ", "ignored")).toBe("Classic");
    expect(songLabel({ ...SONG, division: "Other", other_division: "Solo Jazz" })).toContain("Solo Jazz");
  });

  it("shows an Other queue entry with its typed division beside Other", () => {
    expect(queueDivisionText({ divisionName: "Other", otherDivision: "Solo Jazz" })).toBe("Other · Solo Jazz");
    expect(queueDivisionText({ divisionName: "Other", otherDivision: null })).toBe("Other");
    expect(queueDivisionText({ divisionName: "Classic" })).toBe("Classic");
  });
});

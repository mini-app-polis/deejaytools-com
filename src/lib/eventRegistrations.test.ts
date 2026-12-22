import { describe, expect, it } from "vitest";
import type {
  ApiAdminEventSongSubmission,
  ApiEventRegistration,
  ApiRegistrationSongsOnFile,
  ApiSongOnFile,
} from "@/schemas";
import { TEST_DIVISIONS } from "@/test/divisions";
import {
  divisionForRegistration,
  likelyOnFile,
  missingByDivision,
  parseRegistrationPaste,
  percentComplete,
  progressByDivision,
  reconcileRegistrations,
  PROAM_EITHER,
  registrationLines,
  reminderRecipients,
  nameCloseness,
  unregisteredEntryCount,
} from "./eventRegistrations";

const row = (...cells: string[]) => cells.join("\t");

const onFileSong = (over: Partial<ApiSongOnFile>): ApiSongOnFile => ({
  song_id: "song-1",
  match: "strong",
  song_label: "Cara Smith & Dan Brown Classic 2026",
  partnership_label: "Cara Smith & Dan Brown",
  division: "Classic",
  season_year: "2026",
  added_at: 1,
  same_division: true,
  submitted_this_season: [],
  ...over,
});

/** An entry's songs on file, its best one's owner due a reminder. */
const songsFor = (
  registration_id: string,
  candidates: ApiSongOnFile[],
  over: Partial<ApiRegistrationSongsOnFile> = {}
): ApiRegistrationSongsOnFile => ({
  registration_id,
  candidates,
  recipient: { name: "Cara Smith", email: "cara@example.com" },
  reminded_at: null,
  reminder_due: true,
  ...over,
});

// The Open's export, abridged: section headings, a header row, "Countries"
// rows, a missing location, a row with no number, a team.
const OPEN_EXPORT = [
  row("", "Division", "Dancer 1", "", "", "Dancer 2", "", "Location", "Picture in SD", "Picture in Google Drive"),
  row("CLASSIC", "", "", "", "", "", "", "", "", ""),
  row("1", "Classic (NASDE)", "Aidan Keith-Hynes", "P", "Spring Valley, California", "Jade Bryan", "P", "San Diego, California", "TRUE", "FALSE"),
  row("19", "Classic (NASDE)", "Thomas Carter", "SD", "Huntington Beach, CA", "Lisa Picard", "", "", "FALSE", "FALSE"),
  row("", "Countries", "", "", "", "", "", "", "", ""),
  row("TEAMS", "", "", "", "", "", "", "", "", ""),
  row("2", "Teams", "Future. WOW.", "", "", "Gregory & Lemery Rollinscott", "", "", "TRUE", "FALSE"),
  row("", "SWING - Pro Am Routine - Open Follow AM (ages 6+)", "Jubilee Rasmussen", "", "", "Douglas Rousar", "", "", "FALSE", "FALSE"),
  row("3", "Masters  (age 50+)", "Starr Hodel", "", "", "Kerry Hodel", "SD", "Wilmington, NC", "FALSE", "FALSE"),
  "",
].join("\n");

describe("parseRegistrationPaste", () => {
  it("reads the entries and skips headings, header and totals rows", () => {
    const { entries, skipped } = parseRegistrationPaste(OPEN_EXPORT);
    expect(entries).toEqual([
      { division: "Classic (NASDE)", dancer_1: "Aidan Keith-Hynes", dancer_2: "Jade Bryan" },
      { division: "Classic (NASDE)", dancer_1: "Thomas Carter", dancer_2: "Lisa Picard" },
      { division: "Teams", dancer_1: "Future. WOW.", dancer_2: "Gregory & Lemery Rollinscott" },
      {
        division: "SWING - Pro Am Routine - Open Follow AM (ages 6+)",
        dancer_1: "Jubilee Rasmussen",
        dancer_2: "Douglas Rousar",
      },
      { division: "Masters (age 50+)", dancer_1: "Starr Hodel", dancer_2: "Kerry Hodel" },
    ]);
    expect(skipped).toBe(4);
  });

  it("puts an entry with a blank division in the division of the entry above it", () => {
    const text = [
      row("", "Division", "Dancer 1", "", "", "Dancer 2"),
      row("CLASSIC", "", "", "", "", ""),
      row("14", "Classic (NASDE)", "Kyle FitzGerald", "P", "Toronto", "Mélodie Paletta"),
      row("", "", "Leo Lorenzo", "", "", "Fernanda Dubiel"),
      row("", "Countries", "", "", "", ""),
      row("TEAMS", "", "", "", "", ""),
      row("", "", "Jukin Juniors", "", "", "Autumn Jones"),
      row("1", "Teams", "Boogie in Motion", "", "", "Garrett Humphries"),
      row("", "", "TNT", "", "", "Jason & Jessica Taylor"),
      row("16", "", "", "", "", ""),
    ].join("\n");
    const { entries, skipped } = parseRegistrationPaste(text);
    expect(entries).toEqual([
      { division: "Classic (NASDE)", dancer_1: "Kyle FitzGerald", dancer_2: "Mélodie Paletta" },
      { division: "Classic (NASDE)", dancer_1: "Leo Lorenzo", dancer_2: "Fernanda Dubiel" },
      // First in its section: the section heading's division.
      { division: "TEAMS", dancer_1: "Jukin Juniors", dancer_2: "Autumn Jones" },
      { division: "Teams", dancer_1: "Boogie in Motion", dancer_2: "Garrett Humphries" },
      { division: "Teams", dancer_1: "TNT", dancer_2: "Jason & Jessica Taylor" },
    ]);
    expect(skipped).toBe(5);
  });

  const ALEX = { division: "Classic", dancer_1: "Alex Example", dancer_2: "Sam Sample" };

  it.each([
    ["rows with no header", row("Classic", "Alex Example", "Sam Sample")],
    ["a leader and follower header", `${row("Leader", "Follower", "Division")}\n${row("Alex Example", "Sam Sample", "Classic")}`],
    ["a CSV file", "Division,Leader,Follower\nClassic,Alex Example,Sam Sample"],
    ["a CSV file with no header", "Classic,Alex Example,Sam Sample"],
    ["quoted CSV", '"Division","Leader","Follower"\r\n"Classic","Alex Example","Sam Sample"\r\n'],
  ])("reads %s", (_, text) => {
    expect(parseRegistrationPaste(text).entries).toEqual([ALEX]);
  });

  it("keeps a comma or a quote inside quotes", () => {
    const text = 'Division,Leader,Follower\n"Pro Am, Leader","Alex ""Al"" Example",Sam Sample';
    expect(parseRegistrationPaste(text).entries).toEqual([
      { division: "Pro Am, Leader", dancer_1: 'Alex "Al" Example', dancer_2: "Sam Sample" },
    ]);
  });

  it("still reads The Open's wide export without its header", () => {
    const text = row("14", "Classic (NASDE)", "Alex Example", "P", "Toronto", "Sam Sample");
    expect(parseRegistrationPaste(text).entries).toEqual([{ ...ALEX, division: "Classic (NASDE)" }]);
  });

  // An organizer's plain-text list: division headings, then one pair a line.
  const HEADING_LIST = [
    "ROUTINE DIVISIONS",
    "Rising Star",
    "Rohit Venugopal and Rae Tardif",
    "ProAm Routine",
    "Jacob Guerin with Alli Reese",
    "Leigh Yu with Lemery Rollinscott",
    "Novice/Intermediate Routines",
    "Craig Van Alsten and Jenny Samuelson",
    "Thomas Crockett and Tina Lin",
  ].join("\n");

  it("reads a plain-text list of division headings and pairs", () => {
    const { entries, skipped } = parseRegistrationPaste(HEADING_LIST);
    expect(entries).toEqual([
      { division: "Rising Star", dancer_1: "Rohit Venugopal", dancer_2: "Rae Tardif" },
      { division: "ProAm Routine", dancer_1: "Jacob Guerin", dancer_2: "Alli Reese" },
      { division: "ProAm Routine", dancer_1: "Leigh Yu", dancer_2: "Lemery Rollinscott" },
      { division: "Novice/Intermediate Routines", dancer_1: "Craig Van Alsten", dancer_2: "Jenny Samuelson" },
      { division: "Novice/Intermediate Routines", dancer_1: "Thomas Crockett", dancer_2: "Tina Lin" },
    ]);
    // "ROUTINE DIVISIONS" has no pairs under it.
    expect(skipped).toBe(1);
  });

  it.each([
    ["and", "Alex Example and Sam Sample"],
    ["with", "Alex Example with Sam Sample"],
    ["&", "Alex Example & Sam Sample"],
    ["any case", "Alex Example AND Sam Sample"],
  ])("splits a pair on %s", (_, pair) => {
    expect(parseRegistrationPaste(`Classic\r\n${pair}\r\n`).entries).toEqual([ALEX]);
  });

  it("skips a heading with no pairs and a pair before the first heading", () => {
    const text = ["Alex Example and Sam Sample", "Showcase", "Classic", "Alex Example and Sam Sample", "Teams"].join("\n");
    expect(parseRegistrationPaste(text)).toEqual({ entries: [ALEX], skipped: 3 });
  });

  it("reads tab-separated rows as before, even with 'and' in a name", () => {
    const text = [row("Division", "Leader", "Follower"), row("Classic", "Alex Example", "Sam and Sample")].join("\n");
    expect(parseRegistrationPaste(text)).toEqual({
      entries: [{ division: "Classic", dancer_1: "Alex Example", dancer_2: "Sam and Sample" }],
      skipped: 1,
    });
  });

  it("follows a header row's columns and leaves dancer_2 out when blank", () => {
    const text = [row("Dancer 1", "Dancer 2", "Division"), row("Solo Person", "", "Showcase")].join("\n");
    expect(parseRegistrationPaste(text).entries).toEqual([{ division: "Showcase", dancer_1: "Solo Person" }]);
  });
});

describe("divisionForRegistration", () => {
  it.each([
    ["Classic (NASDE)", "Classic"],
    ["Showcase (NASDE)", "Showcase"],
    ["Rising Star (RST) - Classic", "Rising Star Classic"],
    ["Rising Star (RST) - Showcase", "Rising Star Showcase"],
    ["Sophisticated Swing (age 35+)", "Sophisticated"],
    ["Masters  (age 50+)", "Masters"],
    ["Young Adult (ages 14-17)", "Young Adult"],
    ["Teams", "Teams"],
    ["SWING - Pro Am Routine - Open Leader AM (ages 6+)", "ProAm LeaderAm"],
    ["SWING - Pro Am Routine - Sophisticated Follow AM (ages 35+)", "ProAm FollowerAm"],
    ["Rising Star Classic", "Rising Star Classic"],
    // NovInt, novice, intermediate and NextGen are all NextGen.
    ["NovInt Routines", "NextGen"],
    ["Novice Routine", "NextGen"],
    ["Intermediate Routines (NASDE)", "NextGen"],
    ["NextGen", "NextGen"],
    ["Next Gen Routines", "NextGen"],
    // Superstar is not a shared division: nothing maps to it.
    ["Superstar", null],
    ["Lindy Hop Jam", null],
  ])("%s → %s", (name, division) => {
    expect(divisionForRegistration(name, TEST_DIVISIONS)).toBe(division);
  });

  it("names an event's own Superstar only by its exact name", () => {
    expect(divisionForRegistration("Superstar", [...TEST_DIVISIONS, "Superstar"])).toBe("Superstar");
    expect(divisionForRegistration("Superstar Jack & Jill", [...TEST_DIVISIONS, "Superstar"])).toBeNull();
  });
});

describe("nameCloseness", () => {
  it.each([
    ["MURIEL HOUIS", "Muriel Houis", "exact"],
    ["Maïna Vila Cobarsi", "Maina Vila Cobarsi", "exact"],
    ["Gordon Mac Donald", "Gordon MacDonald", "exact"],
    ["Hugo Miquez", "Hugo Miguez", "close"],
    ["Jaden Pfieffer", "Jaden Pfeiffer", "close"],
    ["Chris Low", "Christopher Low", "close"],
    ["Douglas Rousar", "Doug Rousar", "close"],
    ["Jennifer Sogluizzo", "Joey Sogluizzo", "none"],
    ["Ben McHenry", "Cameo McHenry", "none"],
    ["Kevin Kane", "Nataliya Kane", "none"],
  ])("%s / %s → %s", (a, b, closeness) => {
    expect(nameCloseness(a, b)).toBe(closeness);
  });
});

function entry(over: Partial<ApiEventRegistration> & Pick<ApiEventRegistration, "division" | "dancer_1">): ApiEventRegistration {
  return {
    id: over.id ?? `${over.division}:${over.dancer_1}`,
    event_id: "e1",
    position: 0,
    dancer_2: null,
    linked_label: null,
    handled: false,
    note: null,
    scratched: false,
    hidden_submission_ids: [],
    created_at: 0,
    updated_at: 0,
    ...over,
  };
}

let nextSub = 0;
function sub(partnership_label: string, division: string | null, round: ApiAdminEventSongSubmission["round"] = "prelims_and_finals"): ApiAdminEventSongSubmission {
  nextSub++;
  return {
    id: `s${nextSub}`,
    event_id: "e1",
    event_name: "The Open 2026",
    division,
    round,
    song_id: `song${nextSub}`,
    owner_user_id: "u1",
    song_label: `${partnership_label} ${division ?? ""}`,
    partnership_label,
    submitter_email: "a@example.com",
    created_at: nextSub,
  };
}

describe("reconcileRegistrations", () => {
  it("covers an entry by name in its division, in either order", () => {
    const entries = [entry({ division: "Classic (NASDE)", dancer_1: "Ben McHenry", dancer_2: "Cameo McHenry" })];
    const subs = [sub("Cameo Mchenry & Ben Mchenry", "Classic")];
    const { rows, unregistered } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    expect(rows[0].status).toBe("submitted");
    expect(rows[0].matches.map((s) => s.id)).toEqual([subs[0].id]);
    expect(unregistered).toEqual([]);
  });

  it("tells pro-am entries sharing a pro apart: one shared name is not a match", () => {
    const entries = [
      entry({ division: "SWING - Pro Am Routine - Open Leader AM (ages 6+)", dancer_1: "Idris Bah", dancer_2: "Jennifer Sogluizzo" }),
      entry({ division: "SWING - Pro Am Routine - Open Leader AM (ages 6+)", dancer_1: "Samuel Williams", dancer_2: "Jennifer Sogluizzo" }),
    ];
    const subs = [sub("Idris Bah & Jennifer Sogluizzo", "ProAm LeaderAm"), sub("Someone Else", "Showcase")];
    const { rows, unregistered } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    expect(rows.map((r) => r.status)).toEqual(["submitted", "missing"]);
    expect(rows[1].candidates).toEqual([]);
    expect(unregistered.map((s) => s.id)).toEqual([subs[1].id]);
  });

  it("files a ProAm entry that names no role under its song's ProAm division", () => {
    const division = "ProAm Spotlight - Int/Adv";
    const entries = [
      entry({ division, dancer_1: "Ava Berinstein", dancer_2: "Markus Smith" }),
      entry({ division, dancer_1: "Brandon Li", dancer_2: "Laureen Baldovi" }),
      entry({ division: "ProAm Spotlight - Newcomer/Nov", dancer_1: "Karin Riechenberg", dancer_2: "Markus Smith" }),
    ];
    const subs = [
      sub("Ava Berinstein & Markus Smith", "ProAm FollowerAm"),
      sub("Brandon Li & Laureen Baldovi", "Showcase"),
    ];
    const { rows, unregistered } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    expect(rows.map((r) => [r.status, r.division])).toEqual([
      ["submitted", "ProAm FollowerAm"],
      // Only a ProAm song covers it: one in Showcase is a possible match.
      ["possible", PROAM_EITHER],
      ["missing", PROAM_EITHER],
    ]);
    expect(unregistered.map((s) => s.id)).toEqual([subs[1].id]);
  });

  it("calls a match in another division only possible", () => {
    const entries = [entry({ division: "Sophisticated Swing (age 35+)", dancer_1: "Derek Leyva", dancer_2: "Jennifer Norris" })];
    const subs = [sub("Derek Leyva & Jennifer Norris", "Masters")];
    const { rows, unregistered } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    expect(rows[0].status).toBe("possible");
    expect(unregistered).toHaveLength(1);
  });

  it("flags names that are almost the same as a possible match, not as submitted", () => {
    const entries = [entry({ division: "Masters  (age 50+)", dancer_1: "Douglas Rousar", dancer_2: "Jeanne DeGeyter" })];
    const subs = [sub("Doug Rousar & Jeanne DeGeyter", "Masters")];
    const { rows, unregistered } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    expect(rows[0].status).toBe("possible");
    expect(rows[0].candidates.map((s) => s.id)).toEqual([subs[0].id]);
    expect(unregistered).toHaveLength(1);
  });

  it("ignores one shared name in another division (a pro with another amateur)", () => {
    const entries = [entry({ division: "Showcase (NASDE)", dancer_1: "Kevin Kane", dancer_2: "Nataliya Kane" })];
    const subs = [sub("Melissa Liao & Kevin Kane", "ProAm FollowerAm")];
    const { rows, unregistered } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    expect(rows[0].status).toBe("missing");
    expect(rows[0].candidates).toEqual([]);
    expect(unregistered).toHaveLength(1);
  });

  it("flags a Classic entry at The Open with only one round covered", () => {
    const entries = [entry({ division: "Classic (NASDE)", dancer_1: "Zac Skinner", dancer_2: "Maddy Skinner" })];
    const subs = [sub("Zac Skinner & Maddy Skinner", "Classic", "prelims_only")];
    const open = reconcileRegistrations(entries, subs, TEST_DIVISIONS, true).rows[0];
    expect(open.status).toBe("missing-round");
    expect(open.missingRound).toBe("finals");
    expect(reconcileRegistrations(entries, subs, TEST_DIVISIONS, false).rows[0].status).toBe("submitted");
  });

  it("uses a hand link in any division, and a handled mark over everything", () => {
    const entries = [
      entry({ division: "Teams", dancer_1: "Boogie in Motion", dancer_2: "Garrett Humphries", linked_label: "BIM Crew" }),
      entry({ division: "Young Adult (ages 14-17)", dancer_1: "William Benoit", dancer_2: "Abrielle Benoit", handled: true }),
    ];
    const subs = [sub("BIM Crew", "Cabaret")];
    const { rows, unregistered } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    expect(rows.map((r) => r.status)).toEqual(["submitted", "handled"]);
    expect(unregistered).toEqual([]);
  });

  it("shows a scratched entry as scratched, its songs still accounted for", () => {
    const entries = [entry({ division: "Classic (NASDE)", dancer_1: "Ada Lovelace", dancer_2: "Bob Jones", scratched: true, handled: true })];
    const subs = [sub("Ada Lovelace & Bob Jones", "Classic")];
    const { rows, unregistered } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    expect(rows[0].status).toBe("scratched");
    expect(rows[0].matches).toHaveLength(1);
    expect(unregistered).toEqual([]);
  });

  it("matches a team on its name or its contact, and says missing when nothing fits", () => {
    const entries = [
      entry({ division: "Teams", dancer_1: "Future. WOW.", dancer_2: "Gregory & Lemery Rollinscott" }),
      entry({ division: "Classic (NASDE)", dancer_1: "KP Rutland", dancer_2: "Bryn Anderson" }),
    ];
    const subs = [sub("Future Wow", "Teams")];
    const { rows } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    expect(rows.map((r) => r.status)).toEqual(["submitted", "missing"]);
  });
});

describe("registrationLines", () => {
  it("writes one line per entry", () => {
    const rows = reconcileRegistrations(
      [entry({ division: "Teams", dancer_1: "Future. WOW." }), entry({ division: "Classic", dancer_1: "A B", dancer_2: "C D" })],
      [],
      TEST_DIVISIONS,
      false
    ).rows;
    expect(registrationLines(rows)).toBe("Teams: Future. WOW.\nClassic: A B & C D");
  });
});

describe("missingByDivision", () => {
  it("counts missing and possible entries per division, leaving the rest out", () => {
    const entries = [
      entry({ division: "Classic", dancer_1: "Ada Lovelace", dancer_2: "Bob Jones" }),
      entry({ division: "Classic", dancer_1: "Cara Smith", dancer_2: "Dan Brown" }),
      entry({ division: "Classic", dancer_1: "Eve Adams", dancer_2: "Fred Black" }),
      entry({ division: "Masters", dancer_1: "Gina White", dancer_2: "Hank Green" }),
      entry({ division: "Masters", dancer_1: "Ivy Gray", dancer_2: "Jon Blue", handled: true }),
      entry({ division: "Mystery Division", dancer_1: "Kim Red", dancer_2: "Lou Pink" }),
    ];
    const subs = [sub("Ada Lovelace & Bob Jones", "Classic"), sub("Kara Smith & Dan Brown", "Classic")];
    const { rows } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    const counts = missingByDivision(rows);
    expect(counts.get("Classic")).toEqual({ missing: 1, possible: 1, onFile: 0 });
    expect(counts.get("Masters")).toEqual({ missing: 1, possible: 0, onFile: 0 });
    expect(counts.get(null)).toEqual({ missing: 1, possible: 0, onFile: 0 });
    expect(counts.size).toBe(3);
  });

  it("counts the entries likely on file among them", () => {
    const entries = [
      entry({ id: "a", division: "Classic", dancer_1: "Ada Lovelace", dancer_2: "Bob Jones" }),
      entry({ id: "c", division: "Classic", dancer_1: "Cara Smith", dancer_2: "Dan Brown" }),
      entry({ id: "g", division: "Masters", dancer_1: "Gina White", dancer_2: "Hank Green" }),
    ];
    const { rows } = reconcileRegistrations(entries, [sub("Ada Lovelace & Bob Jones", "Classic")], TEST_DIVISIONS, false);
    const song = onFileSong({});
    // "a" has music in: the API's stale answer for it is dropped.
    const onFile = likelyOnFile(rows, [
      songsFor("a", [song]),
      songsFor("c", [song]),
      songsFor("g", []),
    ]);
    expect([...onFile.keys()]).toEqual(["c"]);
    const counts = missingByDivision(rows, onFile);
    // Missing but likely on file: counted as on file only.
    expect(counts.get("Classic")).toEqual({ missing: 0, possible: 0, onFile: 1 });
    expect(counts.get("Masters")).toEqual({ missing: 1, possible: 0, onFile: 0 });
  });

  it("keeps a possible match likely on file as possible too", () => {
    const entries = [
      entry({ id: "c", division: "Classic", dancer_1: "Cara Smith", dancer_2: "Dan Brown" }),
      entry({ id: "e", division: "Classic", dancer_1: "Eve Adams", dancer_2: "Fred Black" }),
      entry({ id: "g", division: "Classic", dancer_1: "Gina White", dancer_2: "Hank Green" }),
    ];
    const { rows } = reconcileRegistrations(entries, [sub("Kara Smith & Dan Brown", "Classic")], TEST_DIVISIONS, false);
    const song = onFileSong({});
    const onFile = likelyOnFile(rows, [
      songsFor("c", [song]),
      songsFor("e", [song]),
    ]);
    // Cara is a possible match, Eve and Gina missing; Cara and Eve likely on file.
    expect(missingByDivision(rows, onFile).get("Classic")).toEqual({ missing: 1, possible: 1, onFile: 2 });
  });
});

describe("reminderRecipients", () => {
  const entries = [
    entry({ id: "a", division: "Classic", dancer_1: "Ada Lovelace", dancer_2: "Bob Jones" }),
    entry({ id: "c", division: "Classic", dancer_1: "Cara Smith", dancer_2: "Dan Brown" }),
    entry({ id: "e", division: "Classic", dancer_1: "Eve Adams", dancer_2: "Fred Black" }),
    entry({ id: "m", division: "Masters", dancer_1: "Cara Smith", dancer_2: "Dan Brown" }),
  ];
  const { rows } = reconcileRegistrations(entries, [sub("Ada Lovelace & Bob Jones", "Classic")], TEST_DIVISIONS, false);
  const song = onFileSong({});

  it("writes to each person once, about all their entries, and to nobody with music in", () => {
    const people = reminderRecipients(rows, [
      songsFor("a", [song], { recipient: { name: "Ada Lovelace", email: "ada@example.com" } }),
      songsFor("c", [song]),
      songsFor("e", [song], { recipient: { name: "", email: "eve@example.com" } }),
      songsFor("m", [song]),
    ]);
    expect(people.map((p) => [p.email, p.entries.map((r) => r.entry.id)])).toEqual([
      ["cara@example.com", ["c", "m"]],
      ["eve@example.com", ["e"]],
    ]);
  });

  it("leaves out an entry not due, or with nobody to email", () => {
    expect(
      reminderRecipients(rows, [
        songsFor("c", [song], { reminded_at: 1, reminder_due: false }),
        songsFor("e", [song], { recipient: null, reminder_due: false }),
      ])
    ).toEqual([]);
  });
});

describe("progressByDivision", () => {
  it("counts submitted and handled as complete, and leaves scratched entries out", () => {
    const entries = [
      entry({ division: "Classic", dancer_1: "Ada Lovelace", dancer_2: "Bob Jones" }),
      entry({ division: "Classic", dancer_1: "Cara Smith", dancer_2: "Dan Brown" }),
      entry({ division: "Classic", dancer_1: "Eve Adams", dancer_2: "Fred Black", handled: true }),
      entry({ division: "Classic", dancer_1: "Gil Hay", dancer_2: "Ida Joy", scratched: true }),
      entry({ division: "Masters", dancer_1: "Gina White", dancer_2: "Hank Green", scratched: true }),
      entry({ division: "Mystery Division", dancer_1: "Kim Red", dancer_2: "Lou Pink" }),
    ];
    // Cara's "Kara" makes hers a possible match: not complete.
    const subs = [sub("Ada Lovelace & Bob Jones", "Classic"), sub("Kara Smith & Dan Brown", "Classic")];
    const { rows } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    const progress = progressByDivision(rows);
    expect(progress.get("Classic")).toEqual({ complete: 2, total: 3 });
    expect(progress.get(null)).toEqual({ complete: 0, total: 1 });
    // All scratched: nothing to count.
    expect(progress.has("Masters")).toBe(false);
  });

  it("adds music in from entries not on the list, once per partnership", () => {
    const entries = [
      entry({ division: "Classic", dancer_1: "Ada Lovelace", dancer_2: "Bob Jones" }),
      entry({ division: "Classic", dancer_1: "Cara Smith", dancer_2: "Dan Brown" }),
      entry({ division: "Masters", dancer_1: "Gina White", dancer_2: "Hank Green" }),
    ];
    const subs = [
      sub("Ada Lovelace & Bob Jones", "Classic"),
      // Not on the list: two songs, one partnership.
      sub("Ivy Stone & Jack Frost", "Classic", "prelims_only"),
      sub("Ivy Stone & Jack Frost", "Classic", "finals_only"),
      // A possible match for Cara: may be hers, so not added.
      sub("Kara Smith & Dan Brown", "Classic"),
      // A division with no one on the list.
      sub("Lena Hill & Max Wood", "Showcase"),
      // No division: nowhere to count.
      sub("Nia Bell & Oscar Lee", null),
    ];
    const { rows, unregistered } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    const progress = progressByDivision(rows, unregistered);
    expect(progress.get("Classic")).toEqual({ complete: 2, total: 3 });
    expect(progress.get("Masters")).toEqual({ complete: 0, total: 1 });
    expect(progress.get("Showcase")).toEqual({ complete: 1, total: 1 });
    expect(progress.has(null)).toBe(false);
  });
});

describe("unregisteredEntryCount", () => {
  it("counts the entries with music in that are not on the list, as the totals do", () => {
    const entries = [
      entry({ division: "Classic", dancer_1: "Ada Lovelace", dancer_2: "Bob Jones" }),
      entry({ division: "Classic", dancer_1: "Cara Smith", dancer_2: "Dan Brown" }),
      entry({ division: "Masters", dancer_1: "Gina White", dancer_2: "Hank Green", scratched: true }),
    ];
    const subs = [
      sub("Ada Lovelace & Bob Jones", "Classic"),
      // One entry, two rounds.
      sub("Ivy Stone & Jack Frost", "Classic", "prelims_only"),
      sub("Ivy Stone & Jack Frost", "Classic", "finals_only"),
      // May be Cara's: not counted.
      sub("Kara Smith & Dan Brown", "Classic"),
      sub("Lena Hill & Max Wood", "Showcase"),
    ];
    const { rows, unregistered } = reconcileRegistrations(entries, subs, TEST_DIVISIONS, false);
    expect(unregisteredEntryCount(rows, unregistered)).toBe(2);
    expect(unregisteredEntryCount(rows, [])).toBe(0);
  });
});

describe("percentComplete", () => {
  it("rounds to a whole percent, and has none with nothing to count", () => {
    expect(percentComplete({ complete: 2, total: 3 })).toBe(67);
    expect(percentComplete({ complete: 1, total: 3 })).toBe(33);
    expect(percentComplete({ complete: 3, total: 3 })).toBe(100);
    expect(percentComplete({ complete: 0, total: 0 })).toBeNull();
    expect(percentComplete(undefined)).toBeNull();
  });
});

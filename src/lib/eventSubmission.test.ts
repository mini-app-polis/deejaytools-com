import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/client";
import { UploadRefused } from "@/lib/chunkedSongUpload";
import {
  choiceDivisionLabel,
  isCompleteChoice,
  isOpenForSubmissions,
  isRefusedAsAsked,
  needsNoQuestions,
  offersRoundChoice,
  replaceableHolder,
  sendOrReplace,
  slotHolder,
  songSubmissionDefaults,
  submissionBody,
  submissionQuestions,
  submissionRefusalMessage,
  submissionsByDivision,
} from "./eventSubmission";

const RUNS = ["Classic", "Showcase", "Pro Showcase", "Other"];
const BOTH = "prelims_and_finals" as const;

describe("isOpenForSubmissions", () => {
  it("takes songs until the event has finished", () => {
    expect(isOpenForSubmissions({ status: "upcoming" })).toBe(true);
    expect(isOpenForSubmissions({ status: "active" })).toBe(true);
    expect(isOpenForSubmissions({ status: "completed" })).toBe(false);
  });
});

describe("songSubmissionDefaults", () => {
  it("takes the song's own division when the event runs it", () => {
    expect(songSubmissionDefaults({ division: " Classic ", other_division: null }, RUNS)).toEqual({
      division: "Classic",
      otherDivision: "",
      round: BOTH,
    });
  });

  it("leaves the division to pick when the event doesn't run the song's, or the song has none", () => {
    expect(songSubmissionDefaults({ division: "Masters", other_division: null }, RUNS).division).toBe("");
    expect(songSubmissionDefaults({ division: null, other_division: null }, RUNS).division).toBe("");
    expect(songSubmissionDefaults(undefined, RUNS).division).toBe("");
  });

  it("never matches Other, so an Other song is asked for its division", () => {
    expect(songSubmissionDefaults({ division: "Other", other_division: "Couples" }, RUNS)).toEqual({
      division: "",
      otherDivision: "",
      round: BOTH,
    });
    expect(songSubmissionDefaults({ division: "Other", other_division: null }, RUNS).division).toBe("");
  });

  it("matches the event's division exactly, not by letter case", () => {
    expect(songSubmissionDefaults({ division: "classic", other_division: null }, RUNS).division).toBe("");
  });
});

describe("offersRoundChoice", () => {
  it("is Classic at The Open only", () => {
    expect(offersRoundChoice("The Open 2026", "Classic")).toBe(true);
    expect(offersRoundChoice("The Open 2026", "Showcase")).toBe(false);
    expect(offersRoundChoice("Spring Classic", "Classic")).toBe(false);
    expect(offersRoundChoice(null, "Classic")).toBe(false);
  });
});

describe("submissionQuestions", () => {
  it("asks nothing for a division the song fills in, outside The Open's Classic", () => {
    const q = submissionQuestions({ division: "Classic", otherDivision: "", round: BOTH }, "Spring Classic");
    expect(q).toEqual({ division: false, otherDivision: false, round: false });
    expect(needsNoQuestions(q)).toBe(true);
  });

  it("asks for a missing division", () => {
    const q = submissionQuestions({ division: "", otherDivision: "", round: BOTH }, "Spring Classic");
    expect(q.division).toBe(true);
    expect(needsNoQuestions(q)).toBe(false);
  });

  it("asks for Other's division when it isn't typed in", () => {
    expect(submissionQuestions({ division: "Other", otherDivision: " ", round: BOTH }, "Spring").otherDivision).toBe(true);
    expect(submissionQuestions({ division: "Other", otherDivision: "Couples", round: BOTH }, "Spring").otherDivision).toBe(
      false
    );
  });

  it("asks for the rounds of Classic at The Open", () => {
    const q = submissionQuestions({ division: "Classic", otherDivision: "", round: BOTH }, "The Open 2026");
    expect(q).toEqual({ division: false, otherDivision: false, round: true });
    expect(needsNoQuestions(q)).toBe(false);
  });
});

describe("isCompleteChoice", () => {
  it("needs a division, typed in for Other", () => {
    expect(isCompleteChoice({ division: "Classic", otherDivision: "", round: BOTH })).toBe(true);
    expect(isCompleteChoice({ division: "", otherDivision: "", round: BOTH })).toBe(false);
    expect(isCompleteChoice({ division: "Other", otherDivision: "", round: BOTH })).toBe(false);
    expect(isCompleteChoice({ division: "Other", otherDivision: "Couples", round: BOTH })).toBe(true);
  });
});

describe("submissionBody", () => {
  const spring = { id: "ev-1", name: "Spring Classic" };
  const open = { id: "ev-open", name: "The Open 2026" };

  it("sends the division, and no round, for a regular event", () => {
    expect(submissionBody(spring, "s1", { division: "Classic", otherDivision: "x", round: "finals_only" })).toEqual({
      event_id: "ev-1",
      song_id: "s1",
      division: "Classic",
    });
  });

  it("sends Other's division trimmed", () => {
    expect(submissionBody(spring, "s1", { division: "Other", otherDivision: " Couples ", round: BOTH })).toEqual({
      event_id: "ev-1",
      song_id: "s1",
      division: "Other",
      other_division: "Couples",
    });
  });

  it("sends the round for Classic at The Open only", () => {
    expect(submissionBody(open, "s1", { division: "Classic", otherDivision: "", round: "prelims_only" })).toEqual({
      event_id: "ev-open",
      song_id: "s1",
      division: "Classic",
      round: "prelims_only",
    });
    expect(submissionBody(open, "s1", { division: "Showcase", otherDivision: "", round: "prelims_only" })).toEqual({
      event_id: "ev-open",
      song_id: "s1",
      division: "Showcase",
    });
  });
});

describe("choiceDivisionLabel", () => {
  it("names Other by its typed division", () => {
    expect(choiceDivisionLabel({ division: "Other", otherDivision: " Couples ", round: BOTH })).toBe("Couples");
    expect(choiceDivisionLabel({ division: "Classic", otherDivision: "", round: BOTH })).toBe("Classic");
  });
});

describe("submission refusals", () => {
  it("says a taken slot in the dancer's terms", () => {
    const err = new ApiError("This entity already has a song submitted for Classic.", 409, "ENTITY_SLOT_TAKEN");
    expect(submissionRefusalMessage(err, "Spring Classic", "Classic")).toBe(
      "There's already a song in Classic at Spring Classic for this partnership. Remove it from the event before adding this one."
    );
    expect(isRefusedAsAsked(err)).toBe(false);
  });

  it("says a song already in the event", () => {
    const err = new ApiError("That song is already submitted to this event.", 409, "conflict");
    expect(submissionRefusalMessage(err, "Spring Classic", "Classic")).toBe(
      "This song is already submitted to Spring Classic."
    );
  });

  it("passes on the API's own words otherwise, and marks a refused division as asked wrongly", () => {
    const err = new ApiError("This event doesn't run Masters. Choose one of its divisions.", 400, "BAD_REQUEST");
    expect(submissionRefusalMessage(err, "Spring Classic", "Masters")).toBe(
      "This event doesn't run Masters. Choose one of its divisions."
    );
    expect(isRefusedAsAsked(err)).toBe(true);
  });

  it("has words of its own for a failure with none", () => {
    expect(submissionRefusalMessage(new Error(""), "Spring Classic", "Classic")).toBe(
      "Couldn't submit the song to Spring Classic."
    );
    expect(submissionRefusalMessage("boom", "Spring Classic", "Classic")).toBe(
      "Couldn't submit the song to Spring Classic."
    );
  });
});

describe("submissionsByDivision", () => {
  const sub = (id: string, division: string | null) => ({ id, division });
  const ids = (groups: ReturnType<typeof submissionsByDivision<{ id: string; division: string | null }>>) =>
    groups.map((g) => [g.division, g.submissions.map((s) => s.id)]);

  it("groups by division in the event's division order, keeping each group's own order", () => {
    const groups = submissionsByDivision(
      [sub("a", "Showcase"), sub("b", "Classic"), sub("c", "Showcase"), sub("d", "Other")],
      RUNS
    );
    expect(ids(groups)).toEqual([
      ["Classic", ["b"]],
      ["Showcase", ["a", "c"]],
      ["Other", ["d"]],
    ]);
  });

  it("puts divisions the event does not run after its own, in the order first met, then none", () => {
    const groups = submissionsByDivision(
      [sub("a", null), sub("b", "Masters"), sub("c", "Other"), sub("d", "Juniors"), sub("e", " Classic ")],
      RUNS
    );
    expect(ids(groups)).toEqual([
      ["Classic", ["e"]],
      ["Other", ["c"]],
      ["Masters", ["b"]],
      ["Juniors", ["d"]],
      [null, ["a"]],
    ]);
  });

  it("is empty for no submissions", () => {
    expect(submissionsByDivision([], RUNS)).toEqual([]);
  });
});

describe("a taken slot", () => {
  const held = (canReplace: boolean) => ({
    submission: { id: "sub-1", song_id: "song-1", song_label: "Ann & Bo - Classic - Waltz", can_replace: canReplace },
  });
  const taken = (canReplace: boolean) =>
    new ApiError("This entity already has a song submitted for Classic.", 409, "ENTITY_SLOT_TAKEN", undefined, held(canReplace));

  it("reads the submission holding it from the refusal's details, a submission's or an upload's", () => {
    expect(slotHolder(taken(true))).toEqual(held(true).submission);
    expect(slotHolder(new UploadRefused("taken", 409, "ENTITY_SLOT_TAKEN", held(false)))).toEqual(held(false).submission);
    // Not named, or not this refusal: nothing.
    expect(slotHolder(new ApiError("taken", 409, "ENTITY_SLOT_TAKEN"))).toBeNull();
    expect(slotHolder(new ApiError("taken", 409, "ENTITY_SLOT_TAKEN", undefined, { submission: { id: "x" } }))).toBeNull();
    expect(slotHolder(new ApiError("nope", 409, "conflict", undefined, held(true)))).toBeNull();
    expect(slotHolder(null)).toBeNull();
  });

  it("is replaceable only when the caller submitted the song holding it", () => {
    expect(replaceableHolder(taken(true))?.id).toBe("sub-1");
    expect(replaceableHolder(taken(false))).toBeNull();
  });

  it("says the partner submitted a slot the partner holds, naming the song", () => {
    expect(submissionRefusalMessage(taken(false), "Spring Classic", "Classic")).toBe(
      'Your partner already submitted "Ann & Bo - Classic - Waltz" in Classic at Spring Classic. Only they can remove or replace it.'
    );
    // Staff submitting for a dancer name the dancer.
    expect(submissionRefusalMessage(taken(false), "Spring Classic", "Classic", "Ann Lee")).toBe(
      'Ann Lee\'s partner already submitted "Ann & Bo - Classic - Waltz" in Classic at Spring Classic. Only they can remove or replace it.'
    );
  });

  it("tells staff submitting for a dancer that the dancer already has the slot", () => {
    expect(submissionRefusalMessage(taken(true), "Spring Classic", "Classic", "Ann Lee")).toBe(
      'Ann Lee already has "Ann & Bo - Classic - Waltz" in Classic at Spring Classic.'
    );
  });
});

describe("sendOrReplace", () => {
  const holder = { id: "sub-1", song_id: "song-1", song_label: "Old", can_replace: true };
  const taken = (canReplace: boolean) =>
    new ApiError("taken", 409, "ENTITY_SLOT_TAKEN", undefined, { submission: { ...holder, can_replace: canReplace } });

  it("sends once when the slot is free, asking nothing", async () => {
    const send = vi.fn().mockResolvedValue("ok");
    const confirm = vi.fn();
    expect(await sendOrReplace(send, confirm)).toEqual({ result: "ok", replaced: null });
    expect(send.mock.calls).toEqual([[false]]);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks about a slot the caller holds and, on yes, sends again with replace", async () => {
    const send = vi.fn().mockRejectedValueOnce(taken(true)).mockResolvedValueOnce("replaced");
    const confirm = vi.fn().mockResolvedValue(true);
    expect(await sendOrReplace(send, confirm)).toEqual({ result: "replaced", replaced: holder });
    expect(confirm).toHaveBeenCalledWith(holder);
    expect(send.mock.calls).toEqual([[false], [true]]);
  });

  it("changes nothing on no", async () => {
    const send = vi.fn().mockRejectedValueOnce(taken(true));
    expect(await sendOrReplace(send, vi.fn().mockResolvedValue(false))).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("throws a slot the partner holds, and any other refusal, without asking", async () => {
    const confirm = vi.fn();
    await expect(sendOrReplace(vi.fn().mockRejectedValue(taken(false)), confirm)).rejects.toMatchObject({ code: "ENTITY_SLOT_TAKEN" });
    await expect(sendOrReplace(vi.fn().mockRejectedValue(new Error("down")), confirm)).rejects.toThrow("down");
    expect(confirm).not.toHaveBeenCalled();
  });
});

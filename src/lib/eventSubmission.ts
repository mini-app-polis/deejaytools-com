import {
  OTHER_DIVISION,
  ROUND_SPLIT_DIVISION,
  isOpenEvent,
  type ApiEvent,
  type ApiSong,
  type SubmissionRound,
  type createEventSongSubmissionBodySchema,
} from "@/schemas";
import type { z } from "zod";

// The rules for submitting a song to an event (POST /v1/event-song-submissions),
// shared by the event's submission page and the dialog after an upload.

/** An event takes song submissions until it has finished. */
export function isOpenForSubmissions(event: Pick<ApiEvent, "status">): boolean {
  return event.status !== "completed";
}

/** The round choices for Classic at The Open, as the submission forms label them. */
export const SUBMISSION_ROUND_OPTIONS: { value: SubmissionRound; label: string }[] = [
  { value: "prelims_and_finals", label: "Prelims & Finals" },
  { value: "prelims_only", label: "Prelims Only" },
  { value: "finals_only", label: "Finals Only" },
];

/** What a submission enters a song as at one event. */
export type SubmissionChoice = {
  division: string;
  /** The division typed in when `division` is Other. */
  otherDivision: string;
  round: SubmissionRound;
};

/**
 * A song's entry at an event before anyone changes it: the song's own
 * division when the event runs it (left to pick otherwise), its typed
 * division when that is Other, and both rounds.
 */
export function songSubmissionDefaults(
  song: Pick<ApiSong, "division" | "other_division"> | null | undefined,
  eventDivisions: readonly string[]
): SubmissionChoice {
  const own = song?.division?.trim() ?? "";
  return {
    division: eventDivisions.includes(own) ? own : "",
    otherDivision: own === OTHER_DIVISION ? (song?.other_division ?? "") : "",
    round: "prelims_and_finals",
  };
}

/** Rounds split only for Classic at The Open; the API refuses a round anywhere else. */
export function offersRoundChoice(eventName: string | null | undefined, division: string): boolean {
  return isOpenEvent(eventName) && division === ROUND_SPLIT_DIVISION;
}

/** What has to be asked before a choice can be submitted to the event. */
export type SubmissionQuestions = {
  /** No division: the event does not run the song's own. */
  division: boolean;
  /** Other, with the division not typed in. */
  otherDivision: boolean;
  /** Classic at The Open: which rounds the song is for. */
  round: boolean;
};

export function submissionQuestions(choice: SubmissionChoice, eventName: string): SubmissionQuestions {
  const division = choice.division.trim();
  return {
    division: division === "",
    otherDivision: division === OTHER_DIVISION && choice.otherDivision.trim() === "",
    round: offersRoundChoice(eventName, division),
  };
}

/** Whether nothing needs asking. */
export function needsNoQuestions(q: SubmissionQuestions): boolean {
  return !q.division && !q.otherDivision && !q.round;
}

/** Whether the choice can be sent: a division, typed in when it is Other. */
export function isCompleteChoice(choice: SubmissionChoice): boolean {
  const division = choice.division.trim();
  return division !== "" && (division !== OTHER_DIVISION || choice.otherDivision.trim() !== "");
}

/** The request body for submitting `songId` to `event` as `choice`. */
export function submissionBody(
  event: Pick<ApiEvent, "id" | "name">,
  songId: string,
  choice: SubmissionChoice
): z.input<typeof createEventSongSubmissionBodySchema> {
  const { division, otherDivision, round } = choice;
  return {
    event_id: event.id,
    song_id: songId,
    division,
    ...(division === OTHER_DIVISION ? { other_division: otherDivision.trim() } : {}),
    ...(offersRoundChoice(event.name, division) ? { round } : {}),
  };
}

/** The division an entry is in, as a dancer reads it: the typed one for Other. */
export function choiceDivisionLabel(choice: SubmissionChoice): string {
  return choice.division === OTHER_DIVISION ? choice.otherDivision.trim() : choice.division;
}

/** The API refused the submission because the event does not take it as asked (BAD_REQUEST). */
export function isRefusedAsAsked(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === "BAD_REQUEST";
}

/**
 * What to tell a dancer when the API refuses a submission. A taken slot
 * (ENTITY_SLOT_TAKEN) and a song already in the event (conflict) are said in
 * the dancer's terms; anything else in the API's own words.
 */
export function submissionRefusalMessage(err: unknown, eventName: string, divisionLabel: string): string {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "ENTITY_SLOT_TAKEN") {
    return `There's already a song in ${divisionLabel} at ${eventName} for this partnership. Remove it from the event before adding this one.`;
  }
  if (code === "conflict") return `This song is already submitted to ${eventName}.`;
  return err instanceof Error && err.message ? err.message : `Couldn't submit the song to ${eventName}.`;
}

/** One division's submissions, for listing a dancer's entries at an event. */
export type DivisionSubmissions<T> = {
  /** The submissions' effective division; null for those with none. */
  division: string | null;
  submissions: T[];
};

/**
 * Submissions grouped by their effective division, in the event's division
 * order (useEventDivisions). Divisions the event no longer runs follow, in
 * the order first met, then those with no division. Each group keeps the
 * submissions' own order.
 */
export function submissionsByDivision<T extends { division: string | null }>(
  submissions: readonly T[],
  divisionOrder: readonly string[]
): DivisionSubmissions<T>[] {
  const groups = new Map<string | null, T[]>();
  for (const s of submissions) {
    const division = s.division?.trim() || null;
    const list = groups.get(division) ?? [];
    list.push(s);
    groups.set(division, list);
  }
  const rank = (division: string | null) => {
    if (division === null) return Number.MAX_SAFE_INTEGER;
    const i = divisionOrder.indexOf(division);
    return i === -1 ? divisionOrder.length : i;
  };
  // Array.prototype.sort is stable, so unlisted divisions keep the order first met.
  return [...groups.entries()]
    .map(([division, list]) => ({ division, submissions: list }))
    .sort((a, b) => rank(a.division) - rank(b.division));
}

import {
  OTHER_DIVISION,
  ROUND_SPLIT_DIVISION,
  SlotTakenDetailsSchema,
  isOpenEvent,
  type SlotHolder,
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
 * division only when it exactly matches one the event runs, and both rounds.
 * Other is never a match, so an Other song is always asked for its division.
 */
export function songSubmissionDefaults(
  song: Pick<ApiSong, "division" | "other_division"> | null | undefined,
  eventDivisions: readonly string[]
): SubmissionChoice {
  const own = song?.division?.trim() ?? "";
  return {
    division: own !== OTHER_DIVISION && eventDivisions.includes(own) ? own : "",
    otherDivision: "",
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

/** Which questions a choice still needs answered before it can go to the event. */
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
 * The submission holding the slot, when the API refused one because the
 * entity's slot in the division is taken (409 ENTITY_SLOT_TAKEN with its
 * details); null for any other error, or a refusal that does not name it.
 * Works for a submission (ApiError) and an upload with submit_to_event
 * (UploadRefused) alike.
 */
export function slotHolder(err: unknown): SlotHolder | null {
  const e = err as { code?: unknown; details?: unknown } | null;
  if (e?.code !== "ENTITY_SLOT_TAKEN") return null;
  const parsed = SlotTakenDetailsSchema.safeParse(e.details);
  return parsed.success ? parsed.data.submission : null;
}

/**
 * A taken slot the caller can replace: they submitted the song holding it.
 * Every place that submits then asks (hooks/useReplaceConfirm) and, on
 * confirm, sends the same request again with replace.
 */
export function replaceableHolder(err: unknown): SlotHolder | null {
  const holder = slotHolder(err);
  return holder?.can_replace ? holder : null;
}

/**
 * Send a submission; when the API refuses it for a slot the caller can
 * replace, ask `confirm` about the song holding it and, on yes, send it again
 * with replace. Null when the caller says no, and nothing is sent. Any other
 * refusal, and a refused replacement, is thrown as it came.
 */
export async function sendOrReplace<T>(
  send: (replace: boolean) => Promise<T>,
  confirm: (holder: SlotHolder) => Promise<boolean>
): Promise<{ result: T; replaced: SlotHolder | null } | null> {
  try {
    return { result: await send(false), replaced: null };
  } catch (err) {
    const holder = replaceableHolder(err);
    if (!holder) throw err;
    if (!(await confirm(holder))) return null;
    return { result: await send(true), replaced: holder };
  }
}

/** What the replace confirmation asks: both songs, the division and the event. */
export type ReplaceQuestion = {
  /** The song holding the slot, as the API labels it. */
  currentSong: string;
  /** The song being submitted in its place. */
  newSong: string;
  division: string;
  eventName: string;
};

/**
 * What to tell a dancer when the API refuses a submission. A taken slot
 * (ENTITY_SLOT_TAKEN) and a song already in the event (conflict) are said in
 * the dancer's terms: a slot their partner's submission holds says their
 * partner submitted it, since only the partner can take it out; one the
 * dancer holds is offered for replacing before it gets here, except to staff
 * submitting for them, who are told the dancer already has it. Anything else
 * in the API's own words.
 */
export function submissionRefusalMessage(
  err: unknown,
  eventName: string,
  divisionLabel: string,
  /** Staff submitting for a dancer: the dancer's name, said in place of "you". */
  dancer?: string
): string {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "ENTITY_SLOT_TAKEN") {
    const holder = slotHolder(err);
    if (holder && !holder.can_replace) {
      const partner = dancer ? `${dancer}'s partner` : "Your partner";
      return `${partner} already submitted "${holder.song_label}" in ${divisionLabel} at ${eventName}. Only they can remove or replace it.`;
    }
    if (holder && dancer) return `${dancer} already has "${holder.song_label}" in ${divisionLabel} at ${eventName}.`;
    return `There's already a song in ${divisionLabel} at ${eventName} for ${dancer ? `${dancer}'s` : "this"} partnership. Remove it from the event before adding this one.`;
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
 * order (useEventDivisions). Divisions the event does not run follow, in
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

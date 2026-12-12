import type { ApiSessionDivision, SessionDivisionState } from "@/schemas";

/**
 * A session's divisions by state (api-deejaytools ADR-0018): each division
 * the event runs is in every session as priority, standard or not eligible.
 */

/** How each state reads in the session form and on a session. */
export const DIVISION_STATE_LABELS: Record<SessionDivisionState, string> = {
  priority: "Priority",
  standard: "Standard",
  not_eligible: "Not eligible",
};

/** The state of `division` in a session's `divisions`, or null when the session does not list it. */
export function divisionState(
  divisions: readonly Pick<ApiSessionDivision, "division_name" | "state">[] | null | undefined,
  division: string
): SessionDivisionState | null {
  return divisions?.find((d) => d.division_name === division)?.state ?? null;
}

/** The names of a session's divisions in `state`, in the session's order. */
export function divisionsInState(
  divisions: readonly Pick<ApiSessionDivision, "division_name" | "state">[] | null | undefined,
  state: SessionDivisionState
): string[] {
  return (divisions ?? []).filter((d) => d.state === state).map((d) => d.division_name);
}

/**
 * Why a not-eligible division's dancers cannot check in to the session, in
 * the API's words for the same refusal.
 */
export function notEligibleMessage(division: string, sessionName: string): string {
  return `${division} is not eligible for ${sessionName}: its dancers cannot check in to this session`;
}

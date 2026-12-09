import type { DivisionList } from "@/hooks/useDivisions";
import type { EventDivisionList } from "@/hooks/useEventDivisions";

/** The division list as GET /v1/divisions serves it, for unit tests. */
export const TEST_DIVISION_GROUPS: readonly (readonly string[])[] = [
  ["Classic", "Showcase", "Rising Star Classic", "Rising Star Showcase"],
  ["ProAm LeaderAm", "ProAm FollowerAm", "NovInt Routines"],
  ["Sophisticated", "Masters", "Juniors", "Young Adult"],
  ["Exhibition", "Superstar"],
  ["Carolina Shag Divisions"],
  ["Teams", "Cabaret"],
  ["Other"],
];

export const TEST_DIVISIONS: readonly string[] = TEST_DIVISION_GROUPS.flat();

/** What useDivisions returns once the list has loaded. */
export const LOADED_DIVISIONS: DivisionList = {
  groups: TEST_DIVISION_GROUPS,
  divisions: TEST_DIVISIONS,
  loading: false,
  error: null,
  retry: () => {},
};

/**
 * What useEventDivisions returns for an event that chose none: the shared
 * list, Other last. A test of an event with its own list overrides it.
 */
export const LOADED_EVENT_DIVISIONS: EventDivisionList = {
  ...LOADED_DIVISIONS,
  shared: TEST_DIVISIONS.filter((d) => d !== "Other"),
  own: [],
  chosen: false,
};

/** An event that chose Classic and Showcase and added Pro Showcase. */
export const CHOSEN_EVENT_DIVISIONS: EventDivisionList = {
  groups: [["Classic", "Showcase"], ["Pro Showcase"], ["Other"]],
  divisions: ["Classic", "Showcase", "Pro Showcase", "Other"],
  shared: ["Classic", "Showcase"],
  own: ["Pro Showcase"],
  chosen: true,
  loading: false,
  error: null,
  retry: () => {},
};

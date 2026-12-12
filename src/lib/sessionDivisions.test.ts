import { describe, expect, it } from "vitest";
import { DIVISION_STATE_LABELS, divisionState, divisionsInState, notEligibleMessage } from "./sessionDivisions";

const divisions = [
  { division_name: "Classic", state: "priority" as const },
  { division_name: "Showcase", state: "standard" as const },
  { division_name: "Masters", state: "not_eligible" as const },
  { division_name: "NextGen", state: "standard" as const },
];

describe("session division states", () => {
  it("reads a division's state, null when the session does not list it", () => {
    expect(divisionState(divisions, "Classic")).toBe("priority");
    expect(divisionState(divisions, "Masters")).toBe("not_eligible");
    expect(divisionState(divisions, "Juniors")).toBeNull();
    expect(divisionState(undefined, "Classic")).toBeNull();
  });

  it("lists the divisions in each state, in the session's order", () => {
    expect(divisionsInState(divisions, "priority")).toEqual(["Classic"]);
    expect(divisionsInState(divisions, "standard")).toEqual(["Showcase", "NextGen"]);
    expect(divisionsInState(divisions, "not_eligible")).toEqual(["Masters"]);
    expect(divisionsInState(null, "standard")).toEqual([]);
  });

  it("labels the three states", () => {
    expect(Object.values(DIVISION_STATE_LABELS)).toEqual(["Priority", "Standard", "Not eligible"]);
  });

  it("says why a not-eligible division cannot check in, as the API does", () => {
    expect(notEligibleMessage("Masters", "Session")).toBe(
      "Masters is not eligible for Session: its dancers cannot check in to this session"
    );
  });
});

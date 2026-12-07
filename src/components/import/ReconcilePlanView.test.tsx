// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { removedMarks, registrationText } from "@/components/registrations/RegistrationsPanel";
import { ReconcilePlanView, type ReconcilePlanViewProps } from "./ReconcilePlanView";

function props(over: Partial<ReconcilePlanViewProps> = {}): ReconcilePlanViewProps {
  return {
    counts: { kept: 40, renamed: 1, added: 1, removed: 1 },
    renamed: [
      {
        id: "r1",
        from: { text: "Ada Lovelace & Bob Jones (Classic)" },
        to: { text: "Ada Lovelace & Bob Jonnes (Classic)" },
        ambiguous: false,
      },
    ],
    added: [{ text: "Cy Dee (Showcase)" }],
    removed: [{ id: "x1", text: "Future WOW (Teams)", detail: "handled" }],
    split: new Set(),
    onToggleSplit: vi.fn(),
    ...over,
  };
}

describe("ReconcilePlanView", () => {
  it("shows each kind of change and the counts", () => {
    render(<ReconcilePlanView {...props()} />);
    expect(screen.getByText(/entries unchanged/)).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace & Bob Jones (Classic)")).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace & Bob Jonnes (Classic)")).toBeInTheDocument();
    expect(screen.getByText("Cy Dee (Showcase)")).toBeInTheDocument();
    expect(screen.getByText("Future WOW (Teams)")).toBeInTheDocument();
    expect(screen.getByText(/— handled/)).toBeInTheDocument();
    expect(screen.queryByText("check this one")).toBeNull();
  });

  it("lists what moved, and counts it only for a list that has places", () => {
    const { rerender } = render(
      <ReconcilePlanView
        counts={{ kept: 1, moved: 1, renamed: 0, added: 0, removed: 0 }}
        moved={[{ id: "m", from: { text: "heat 1" }, to: { text: "Fade, heat 2" }, ambiguous: false }]}
        renamed={[]}
        added={[]}
        removed={[]}
        split={new Set()}
        onToggleSplit={() => undefined}
      />
    );
    expect(screen.getByLabelText("Changes this import will make").textContent).toContain(
      "1 entries unchanged · 1 moved · 0 renamed"
    );
    expect(screen.getByText(/Fade, heat 2/).textContent).toBe("Fade, heat 2 — was heat 1");
    expect(screen.queryByText(/Nothing changes/)).not.toBeInTheDocument();
    rerender(
      <ReconcilePlanView
        counts={{ kept: 1, renamed: 0, added: 0, removed: 0 }}
        renamed={[]}
        added={[]}
        removed={[]}
        split={new Set()}
        onToggleSplit={() => undefined}
      />
    );
    expect(screen.getByLabelText("Changes this import will make").textContent).toContain("1 entries unchanged · 0 renamed");
  });

  it("turns a rename into a remove and an add", () => {
    const onToggleSplit = vi.fn();
    render(<ReconcilePlanView {...props({ onToggleSplit })} />);
    fireEvent.click(screen.getByRole("button", { name: "Not the same" }));
    expect(onToggleSplit).toHaveBeenCalledWith("r1");
  });

  it("lists split renames apart, so they can be undone", () => {
    const onToggleSplit = vi.fn();
    render(
      <ReconcilePlanView
        {...props({
          counts: { kept: 40, renamed: 0, added: 2, removed: 2 },
          renamed: [],
          removed: [
            { id: "r1", text: "Ada Lovelace & Bob Jones (Classic)" },
            { id: "x1", text: "Future WOW (Teams)" },
          ],
          split: new Set(["r1"]),
          onToggleSplit,
        })}
      />
    );
    expect(screen.getByText(/Not renames/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Same after all" }));
    expect(onToggleSplit).toHaveBeenCalledWith("r1");
  });

  it("flags an ambiguous rename and says when nothing changes", () => {
    const { unmount } = render(
      <ReconcilePlanView {...props({ renamed: [{ ...props().renamed[0], ambiguous: true }] })} />
    );
    expect(screen.getByText("check this one")).toBeInTheDocument();
    unmount();
    render(
      <ReconcilePlanView
        {...props({ counts: { kept: 3, renamed: 0, added: 0, removed: 0 }, renamed: [], added: [], removed: [] })}
        noun="songs"
      />
    );
    expect(screen.getByText(/already matches/)).toBeInTheDocument();
    expect(screen.getByText(/songs unchanged/)).toBeInTheDocument();
  });
});

describe("registration plan lines", () => {
  it("names an entry and the marks that go with a removed one", () => {
    expect(registrationText({ division: "Classic", dancer_1: "Ada", dancer_2: "Bob" })).toBe("Ada & Bob (Classic)");
    expect(registrationText({ division: "Teams", dancer_1: "WOW", dancer_2: null })).toBe("WOW (Teams)");
    const base = {
      id: "x",
      division: "Teams",
      dancer_1: "WOW",
      dancer_2: null,
      linked_label: null,
      handled: false,
      scratched: false,
      hidden_submission_count: 0,
    };
    expect(removedMarks(base)).toBeUndefined();
    expect(
      removedMarks({ ...base, linked_label: "A & B", handled: true, scratched: true, hidden_submission_count: 2 })
    ).toBe("linked to A & B, handled, scratched, 2 hidden songs shown again");
    expect(removedMarks({ ...base, hidden_submission_count: 1 })).toBe("1 hidden song shown again");
  });
});

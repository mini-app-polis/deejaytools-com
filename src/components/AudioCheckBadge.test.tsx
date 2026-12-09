// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { makeCheck } from "@/test/audioChecks";
import AudioCheckBadge, { audioCheckSummary } from "./AudioCheckBadge";


describe("audioCheckSummary", () => {
  it.each([
    [{ status: "pending" as const }, "Not checked yet"],
    [{ status: "error" as const }, "Couldn't check"],
    [{ flagged: 0 }, "Meets standard"],
    [{ flagged: 3 }, "3 to check"],
  ])("%o reads %s", (over, text) => {
    expect(audioCheckSummary(makeCheck(over))).toBe(text);
  });
});

describe("AudioCheckBadge", () => {
  it("renders nothing without a check", () => {
    const { container } = render(<AudioCheckBadge check={null} title="Song" />);
    expect(container.innerHTML).toBe("");
    render(<AudioCheckBadge check={undefined} title="Song" />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("opens the full results for the song", async () => {
    render(<AudioCheckBadge check={makeCheck()} title="Ada & Bob Novice 2027" />);

    // The name is the visible text, so speech input and screen readers agree.
    const badge = screen.getByRole("button", { name: "Audio: 1 to check" });
    expect(badge.getAttribute("aria-haspopup")).toBe("dialog");
    await userEvent.click(badge);

    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Ada & Bob Novice 2027");
    expect(screen.getByRole("region", { name: "Audio check" })).toBeTruthy();
    expect(screen.getByText("True peak")).toBeTruthy();
  });

  it("shows a song that meets the standard plainly", () => {
    render(<AudioCheckBadge check={makeCheck({ flagged: 0 })} title="Song" />);

    expect(screen.getByRole("button").textContent).toBe("Audio: Meets standard");
  });
});

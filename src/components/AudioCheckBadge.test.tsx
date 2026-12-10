// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/client";
import { makeCheck } from "@/test/audioChecks";
import { renderWithQueryClient } from "@/test/render";

const post = vi.hoisted(() => vi.fn());
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  useApiClient: () => ({ get: vi.fn(), post, patch: vi.fn(), put: vi.fn(), del: vi.fn(), postForm: vi.fn() }),
}));

import AudioCheckBadge, { audioCheckSummary, recheckErrorMessage } from "./AudioCheckBadge";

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

describe("Check again", () => {
  beforeEach(() => {
    post.mockReset();
  });

  async function openDialog(check = makeCheck(), songId: string | null = "song-1") {
    renderWithQueryClient(<AudioCheckBadge check={check} title="Song" songId={songId ?? undefined} />);
    await userEvent.click(screen.getByRole("button", { name: /^Audio:/ }));
  }

  it("is offered only for a song with a stored file", async () => {
    await openDialog(makeCheck(), null);
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
  });

  it("checks the song again with the AI choice and shows the new result", async () => {
    post.mockResolvedValue(makeCheck({ flagged: 0, checked_at: 2_000, recheck_after: Date.now() + 3_600_000 }));
    await openDialog(makeCheck({ checked_at: 1_000, recheck_after: null }));

    await userEvent.click(screen.getByLabelText("Don't send this file to SH Labs"));
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));

    expect(post).toHaveBeenCalledWith("/v1/audio-checks/songs/song-1", { ai_detection_opt_out: true });
    expect(await screen.findByText(/This song can be checked again after/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Audio: Meets standard", hidden: true })).toBeTruthy();
  });

  it("asks SH Labs again unless the box is ticked", async () => {
    post.mockResolvedValue(makeCheck());
    await openDialog(makeCheck({ status: "pending", checked_at: null, recheck_after: null }));

    await userEvent.click(screen.getByRole("button", { name: "Check again" }));

    expect(post).toHaveBeenCalledWith("/v1/audio-checks/songs/song-1", { ai_detection_opt_out: false });
  });

  it("says when the song can be checked again, from the API, before the wait is over", async () => {
    const after = Date.now() + 5 * 3_600_000;
    await openDialog(makeCheck({ recheck_after: after }));

    expect(screen.getByText(/This song can be checked again after/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
  });

  it("offers the check once the wait is over", async () => {
    await openDialog(makeCheck({ recheck_after: Date.now() - 1 }));

    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
  });

  it("shows the API's reason when a re-check is refused", async () => {
    post.mockRejectedValue(
      new ApiError("You can check 3 songs a day. Please try again tomorrow.", 429, "RATE_LIMITED")
    );
    await openDialog(makeCheck({ recheck_after: null }));

    await userEvent.click(screen.getByRole("button", { name: "Check again" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "You can check 3 songs a day. Please try again tomorrow."
    );
  });
});

describe("recheckErrorMessage", () => {
  it.each([
    [new ApiError("This song is already being checked.", 409, "CHECK_IN_PROGRESS"), "This song is already being checked."],
    [new ApiError("", 500), "The check didn't finish. Please try again."],
    ["?", "The check didn't finish. Please try again."],
  ])("%s", (err, message) => {
    expect(recheckErrorMessage(err)).toBe(message);
  });
});

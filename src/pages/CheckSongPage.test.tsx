// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { endpoints } from "@/api/endpoints";
import { UploadInterrupted, UploadRefused } from "@/lib/chunkedSongUpload";
import { makeCheck } from "@/test/audioChecks";

const uploadSongInChunks = vi.hoisted(() => vi.fn());
vi.mock("@/lib/chunkedSongUpload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/chunkedSongUpload")>()),
  uploadSongInChunks,
}));
vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken: vi.fn().mockResolvedValue("token") }),
}));

import CheckSongPage, { checkErrorMessage } from "./CheckSongPage";

function chooseFile(name = "routine.wav", size = 2048) {
  const file = new File([new Uint8Array(size)], name, { type: "audio/wav" });
  fireEvent.change(screen.getByLabelText("Audio file"), { target: { files: [file] } });
  return file;
}

describe("CheckSongPage", () => {
  beforeEach(() => {
    uploadSongInChunks.mockReset();
  });

  it("checks a file without saving it and shows the results", async () => {
    uploadSongInChunks.mockResolvedValue(makeCheck({ flagged: 1 }));
    render(<CheckSongPage />);
    expect(screen.getByRole("button", { name: "Check song" })).toBeDisabled();

    const file = chooseFile();
    await userEvent.click(screen.getByRole("button", { name: "Check song" }));

    expect(await screen.findByRole("heading", { name: "routine.wav" })).toBeTruthy();
    expect(screen.getByText("1 thing to check against the music standard.")).toBeTruthy();
    const [options] = uploadSongInChunks.mock.calls[0]!;
    expect(options.file).toBe(file);
    expect(options.endpoint).toBe(endpoints.audioChecks.check);
    expect(options.buildFormFields()).toEqual({ ai_detection_opt_out: "false" });
  });

  it("sends the opt-out when the box is ticked", async () => {
    uploadSongInChunks.mockResolvedValue(makeCheck({ flagged: 0, rules: [] }));
    render(<CheckSongPage />);
    chooseFile();

    await userEvent.click(screen.getByRole("checkbox", { name: "Don't send this file to SH Labs" }));
    await userEvent.click(screen.getByRole("button", { name: "Check song" }));

    await screen.findByText("Meets the music standard.");
    expect(uploadSongInChunks.mock.calls[0]![0].buildFormFields()).toEqual({ ai_detection_opt_out: "true" });
  });

  it("says why a check could not be made", async () => {
    uploadSongInChunks.mockRejectedValue(
      new UploadRefused("This file could not be read as audio. Check that it is an MP3, AAC, WAV, AIFF or FLAC file.", 400, "BAD_REQUEST")
    );
    render(<CheckSongPage />);
    chooseFile("notes.txt");

    await userEvent.click(screen.getByRole("button", { name: "Check song" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/could not be read as audio/);
    expect(screen.queryByRole("region", { name: "Audio check" })).toBeNull();
  });

  it("refuses a file over 100 MB before sending it", async () => {
    render(<CheckSongPage />);
    chooseFile("huge.wav", 100 * 1024 * 1024 + 1);

    await userEvent.click(screen.getByRole("button", { name: "Check song" }));

    expect(screen.getByRole("alert").textContent).toBe("The file is over the 100 MB limit.");
    expect(uploadSongInChunks).not.toHaveBeenCalled();
  });

  it("leaves an interrupted check to the progress area's Retry", async () => {
    uploadSongInChunks.mockRejectedValue(
      new UploadInterrupted("The upload stopped.", { file: new File([], "x"), uploadId: "u", chunkSize: 1, nextChunk: 0 }, 0)
    );
    render(<CheckSongPage />);
    chooseFile();

    await userEvent.click(screen.getByRole("button", { name: "Check song" }));

    // The progress area says it stopped and offers to continue; the page
    // adds no error of its own.
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("The upload stopped.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    uploadSongInChunks.mockResolvedValue(makeCheck({ flagged: 0, rules: [] }));
    await userEvent.click(screen.getByRole("button", { name: "Retry upload" }));
    await screen.findByText("Meets the music standard.");
    expect(uploadSongInChunks).toHaveBeenCalledTimes(2);
  });
});

describe("checkErrorMessage", () => {
  it.each([
    [new UploadRefused("x", 429, "RATE_LIMITED"), "You've checked 10 files in the last hour. Please try again later."],
    [
      new UploadRefused("x", 429, "TOO_MANY_CHECKS"),
      "You already have checks in progress. Wait for them to finish, then try again.",
    ],
    [new UploadRefused("File exceeds 100 MB limit", 400, "BAD_REQUEST"), "File exceeds 100 MB limit"],
    [new Error("Your session expired."), "Your session expired."],
    ["?", "The check didn't finish. Please try again."],
  ])("%s", (err, message) => {
    expect(checkErrorMessage(err)).toBe(message);
  });
});

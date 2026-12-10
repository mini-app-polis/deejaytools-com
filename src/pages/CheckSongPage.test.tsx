// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { endpoints } from "@/api/endpoints";
import { UploadInterrupted, UploadRefused } from "@/lib/chunkedSongUpload";
import { ApiError } from "@/api/client";
import { makeCheck } from "@/test/audioChecks";
import { renderWithQueryClient } from "@/test/render";

const uploadSongInChunks = vi.hoisted(() => vi.fn());
vi.mock("@/lib/chunkedSongUpload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/chunkedSongUpload")>()),
  uploadSongInChunks,
}));
const post = vi.hoisted(() => vi.fn());
const get = vi.hoisted(() => vi.fn());
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  useApiClient: () => ({ get, post, patch: vi.fn(), put: vi.fn(), del: vi.fn(), postForm: vi.fn() }),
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
    post.mockReset();
    get.mockReset();
    get.mockImplementation((path: string) =>
      path === "/v1/audio-checks/limits"
        ? Promise.resolve({ checks_per_day: 4, recheck_wait_hours: 24 })
        : Promise.reject(new Error(`unexpected GET ${path}`))
    );
  });

  it("says how many songs can be checked a day, as the API is configured", async () => {
    renderWithQueryClient(<CheckSongPage />);

    expect(await screen.findByText(/You can check 4 songs a day\./)).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/audio-checks/limits", expect.anything());
  });

  it("leaves the number out until the API has said it", async () => {
    get.mockReturnValue(new Promise(() => undefined));
    renderWithQueryClient(<CheckSongPage />);

    expect(screen.getByText(/Songs you check are sent to SH Labs/).textContent).not.toMatch(/a day/);
  });

  it("checks a file without saving it and shows the results", async () => {
    uploadSongInChunks.mockResolvedValue(makeCheck({ flagged: 1 }));
    renderWithQueryClient(<CheckSongPage />);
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

  it("always sends a file to SH Labs, and says so instead of offering an opt-out", async () => {
    uploadSongInChunks.mockResolvedValue(makeCheck({ flagged: 0, rules: [] }));
    renderWithQueryClient(<CheckSongPage />);
    chooseFile();

    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText(/Songs you check are sent to SH Labs for an AI check/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Check song" }));

    await screen.findByText("Meets the music standard.");
    expect(uploadSongInChunks.mock.calls[0]![0].buildFormFields()).toEqual({ ai_detection_opt_out: "false" });
  });

  it("checks a song by link with SH Labs only", async () => {
    post.mockResolvedValue(
      makeCheck({
        flagged: 0,
        rules: [],
        ai: { status: "checked", response: { result: { prediction: "Human Made" } }, error: null },
      })
    );
    renderWithQueryClient(<CheckSongPage />);

    await userEvent.click(screen.getByRole("radio", { name: "Link" }));
    expect(screen.queryByLabelText("Audio file")).toBeNull();
    const link = "https://open.spotify.com/track/2JUDGXTQYGQZrVVUgq40Ke";
    await userEvent.type(screen.getByLabelText("Song link"), `  ${link} `);
    await userEvent.click(screen.getByRole("button", { name: "Check song" }));

    expect(await screen.findByRole("heading", { name: link })).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/v1/audio-checks/link", { link });
    expect(screen.getByText(/The music standard checks need the file itself/)).toBeTruthy();
    expect(screen.getByLabelText("AI detection").textContent).toContain("Human Made");
    expect(screen.queryByText(/to check against the music standard/)).toBeNull();
    expect(uploadSongInChunks).not.toHaveBeenCalled();
  });

  it("refuses something that is not a link before sending it", async () => {
    renderWithQueryClient(<CheckSongPage />);
    await userEvent.click(screen.getByRole("radio", { name: "Link" }));

    await userEvent.type(screen.getByLabelText("Song link"), "my favourite song");
    await userEvent.click(screen.getByRole("button", { name: "Check song" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Give a Spotify track link, an ISRC or a direct link to an audio file."
    );
    expect(post).not.toHaveBeenCalled();
  });

  it("says when the day's checks are used up", async () => {
    post.mockRejectedValue(
      new ApiError("You can check 4 songs a day. Please try again tomorrow.", 429, "RATE_LIMITED")
    );
    renderWithQueryClient(<CheckSongPage />);
    await userEvent.click(screen.getByRole("radio", { name: "Link" }));

    await userEvent.type(screen.getByLabelText("Song link"), "USRC17607839");
    await userEvent.click(screen.getByRole("button", { name: "Check song" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "You can check 4 songs a day. Please try again tomorrow."
    );
  });

  it("says why a check could not be made", async () => {
    uploadSongInChunks.mockRejectedValue(
      new UploadRefused("This file could not be read as audio. Check that it is an MP3, AAC, WAV, AIFF or FLAC file.", 400, "BAD_REQUEST")
    );
    renderWithQueryClient(<CheckSongPage />);
    chooseFile("notes.txt");

    await userEvent.click(screen.getByRole("button", { name: "Check song" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/could not be read as audio/);
    expect(screen.queryByRole("region", { name: "Audio check" })).toBeNull();
  });

  it("refuses a file over 100 MB before sending it", async () => {
    renderWithQueryClient(<CheckSongPage />);
    chooseFile("huge.wav", 100 * 1024 * 1024 + 1);

    await userEvent.click(screen.getByRole("button", { name: "Check song" }));

    expect(screen.getByRole("alert").textContent).toBe("The file is over the 100 MB limit.");
    expect(uploadSongInChunks).not.toHaveBeenCalled();
  });

  it("leaves an interrupted check to the progress area's Retry", async () => {
    uploadSongInChunks.mockRejectedValue(
      new UploadInterrupted("The upload stopped.", { file: new File([], "x"), uploadId: "u", chunkSize: 1, nextChunk: 0 }, 0)
    );
    renderWithQueryClient(<CheckSongPage />);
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
    [new UploadRefused("You can check 3 songs a day.", 429, "RATE_LIMITED"), "You can check 3 songs a day."],
    [new ApiError("You can check 3 songs a day.", 429, "RATE_LIMITED"), "You can check 3 songs a day."],
    [new ApiError("", 429, "RATE_LIMITED"), "You've made all your checks for today. Please try again tomorrow."],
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

// @vitest-environment jsdom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiGet = vi.fn();
const apiClient = {
  get: apiGet,
  post: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
  postForm: vi.fn(),
};
vi.mock("@/api/client", () => ({
  useApiClient: () => apiClient,
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

const getToken = vi.fn();
vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken }),
}));

// The chunked transport has its own tests; here we only care what the form
// hands it and how the form reacts to its progress and outcome.
const { uploadSongInChunks } = vi.hoisted(() => ({ uploadSongInChunks: vi.fn() }));
vi.mock("@/lib/chunkedSongUpload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/chunkedSongUpload")>()),
  uploadSongInChunks,
}));

import SpecialUploadForm from "./SpecialUploadForm";
import { makeCheck } from "@/test/audioChecks";
import { fx } from "@/test/fixtures";
import { toast } from "sonner";
import { expectFieldError } from "@/test/fieldErrors";
import { renderWithQueryClient } from "@/test/render";

const TEAM_A = fx.team({ id: "team-a", identifier: "Swing Kids" });
const TEAM_B = fx.team({ id: "team-b", identifier: "Rockets" });

type UploadArgs = {
  file: File;
  getToken: unknown;
  buildFormFields: () => Record<string, string>;
  onProgress: (p: { stage: string; progress: number; bytesSent: number }) => void;
};

function lastUpload(): UploadArgs {
  return uploadSongInChunks.mock.calls.at(-1)![0] as UploadArgs;
}

function audioFile(name = "mix.mp3", bytes = 2 * 1024 * 1024) {
  const f = new File(["x"], name, { type: "audio/mpeg" });
  Object.defineProperty(f, "size", { value: bytes });
  return f;
}

/** GET /v1/songs/{id}: the uploaded song, its audio check finished. */
function uploadedSong(path: string) {
  return fx.song({ id: path.slice("/v1/songs/".length), audio_check: makeCheck() });
}

function renderForm(
  teams: unknown[] | (() => Promise<unknown>) = [TEAM_A, TEAM_B],
  song: (path: string) => unknown = uploadedSong
) {
  apiGet.mockImplementation((path: string) => {
    if (path === "/v1/teams") {
      return typeof teams === "function" ? teams() : Promise.resolve(teams);
    }
    if (path.startsWith("/v1/songs/")) return Promise.resolve(song(path));
    return Promise.resolve([]);
  });
  return renderWithQueryClient(
    <MemoryRouter>
      <SpecialUploadForm />
    </MemoryRouter>
  );
}

function fileInput() {
  return screen.getByLabelText("Audio file") as HTMLInputElement;
}

describe("SpecialUploadForm", () => {
  beforeEach(() => {
    apiGet.mockReset();
    uploadSongInChunks.mockReset();
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
  });

  it("offers only the special divisions and keeps Upload disabled until one is chosen", async () => {
    renderForm();
    const group = await screen.findByRole("radiogroup", { name: "Division" });
    expect([...group.querySelectorAll('[role="radio"]')].map((r) => r.textContent)).toEqual([
      "Teams",
      "Cabaret",
      "Exhibition",
      "Other",
    ]);
    expect(screen.getByRole("button", { name: "Upload song" })).toBeDisabled();
  });

  it("asks for a team when Teams is chosen and pre-selects the first one", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(await screen.findByRole("radio", { name: "Teams" }));
    const teams = screen.getByRole("radiogroup", { name: "Team" });
    expect(teams).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Swing Kids" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByLabelText("Group Name")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload song" })).toBeEnabled();
  });

  it("points to My Profile and blocks upload when the user has no team", async () => {
    const user = userEvent.setup();
    renderForm([]);

    await user.click(await screen.findByRole("radio", { name: "Teams" }));
    expect(screen.getByText(/you need a team to upload/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "My Profile" })).toHaveAttribute("href", "/my-profile");
    expect(screen.getByRole("button", { name: "Upload song" })).toBeDisabled();
  });

  it("asks for a group name for the other divisions", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(await screen.findByRole("radio", { name: "Cabaret" }));
    expect(screen.queryByRole("radiogroup", { name: "Team" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload song" })).toBeDisabled();
    await user.type(screen.getByLabelText("Group Name"), "   ");
    expect(screen.getByRole("button", { name: "Upload song" })).toBeDisabled();
    await user.type(screen.getByLabelText("Group Name"), "The Troupe");
    expect(screen.getByRole("button", { name: "Upload song" })).toBeEnabled();
  });

  it("requires an audio file", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(await screen.findByRole("radio", { name: "Teams" }));
    await user.click(screen.getByRole("button", { name: "Upload song" }));
    expect(toast.error).toHaveBeenCalledWith("Please select an audio file.");
    await expectFieldError(fileInput(), "Please select an audio file.");
    expect(uploadSongInChunks).not.toHaveBeenCalled();
  });

  it("rejects files over 100 MB before uploading", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(await screen.findByRole("radio", { name: "Teams" }));
    await user.upload(fileInput(), audioFile("huge.wav", 100 * 1024 * 1024 + 1));
    await user.click(screen.getByRole("button", { name: "Upload song" }));
    expect(toast.error).toHaveBeenCalledWith(
      "That file is too large. Please choose an audio file under 100 MB."
    );
    expect(uploadSongInChunks).not.toHaveBeenCalled();
  });

  it("uploads a team song with the team id, showing progress, then resets the form", async () => {
    let finish!: () => void;
    uploadSongInChunks.mockImplementation(
      () => new Promise<void>((resolve) => (finish = resolve))
    );
    const user = userEvent.setup();
    renderForm();

    await user.click(await screen.findByRole("radio", { name: "Teams" }));
    await user.click(screen.getByRole("radio", { name: "Rockets" }));
    await user.type(screen.getByLabelText("Routine / Song name"), " Fever ");
    await user.type(screen.getByLabelText("Personal descriptor"), "v3");
    const file = audioFile();
    await user.upload(fileInput(), file);
    await user.click(screen.getByRole("button", { name: "Upload song" }));

    await waitFor(() => expect(uploadSongInChunks).toHaveBeenCalledTimes(1));
    const args = lastUpload();
    expect(args.file).toBe(file);
    expect(args.getToken).toBe(getToken);
    expect(args.buildFormFields()).toEqual({
      ai_detection_opt_out: "false",
      division: "Teams",
      entity_type: "team",
      team_id: "team-b",
      routine_name: "Fever",
      personal_descriptor: "v3",
    });
    expect(screen.getByRole("button", { name: "Uploading…" })).toBeDisabled();

    act(() => args.onProgress({ stage: "uploading", progress: 50, bytesSent: 1024 * 1024 }));
    expect(screen.getByText("Uploading… 1.0 of 2.0 MB")).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    act(() => args.onProgress({ stage: "processing", progress: 90, bytesSent: 2 * 1024 * 1024 }));
    expect(screen.getByText(/processing your file/i)).toBeInTheDocument();
    act(() => args.onProgress({ stage: "finishing", progress: 99, bytesSent: 2 * 1024 * 1024 }));
    expect(screen.getByText("Saving…")).toBeInTheDocument();

    await act(async () => finish());
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Song uploaded successfully."));
    expect(screen.queryByText("Saving…")).not.toBeInTheDocument();
    // Back from the dialog to the upload page.
    await user.click(await screen.findByRole("button", { name: "Upload another song" }));
    expect(screen.getByRole("radio", { name: "Teams" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByLabelText("Routine / Song name")).toHaveValue("");
    expect(screen.getByLabelText("Personal descriptor")).toHaveValue("");
    expect(fileInput().files).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Upload song" })).toBeDisabled();
  });

  it("uploads a group song with the trimmed group name and blank optional fields", async () => {
    uploadSongInChunks.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderForm();

    await user.click(await screen.findByRole("radio", { name: "Exhibition" }));
    await user.type(screen.getByLabelText("Group Name"), "  The Troupe ");
    await user.upload(fileInput(), audioFile());
    await user.click(screen.getByRole("button", { name: "Upload song" }));

    await waitFor(() => expect(uploadSongInChunks).toHaveBeenCalled());
    expect(lastUpload().buildFormFields()).toEqual({
      ai_detection_opt_out: "false",
      division: "Exhibition",
      entity_type: "other",
      entity_name: "The Troupe",
      routine_name: "",
      personal_descriptor: "",
    });
  });

  it("asks for the division typed in for Other, and sends it", async () => {
    uploadSongInChunks.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderForm();

    await user.click(await screen.findByRole("radio", { name: "Other" }));
    await user.type(screen.getByLabelText("Group Name"), "The Troupe");
    await user.upload(fileInput(), audioFile());
    expect(screen.getByRole("button", { name: "Upload song" })).toBeDisabled();
    await user.type(screen.getByLabelText("Your division"), "Lindy Team");
    await user.click(screen.getByRole("button", { name: "Upload song" }));

    await waitFor(() => expect(uploadSongInChunks).toHaveBeenCalled());
    expect(lastUpload().buildFormFields()).toMatchObject({
      division: "Other",
      other_division: "Lindy Team",
      entity_type: "other",
      entity_name: "The Troupe",
    });
  });

  it("says before upload that uploading enters no event", async () => {
    renderForm();

    expect(
      await screen.findByText(
        "Uploading doesn't enter the song in any event. Submit it to each event you're competing at."
      )
    ).toBeInTheDocument();
  });

  it("after an upload, opens a dialog offering to add the song to an event, with it picked", async () => {
    uploadSongInChunks.mockResolvedValue({ received: true, complete: true, song: fx.song({ id: "song-c" }) });
    const user = userEvent.setup();
    renderForm();

    await user.click(await screen.findByRole("radio", { name: "Cabaret" }));
    await user.type(screen.getByLabelText("Group Name"), "The Troupe");
    await user.upload(fileInput(), audioFile());
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Upload song" }));

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(dialog).toHaveAccessibleDescription(
      "It isn't submitted to any event yet. Add it to each event you're competing at."
    );
    expect(within(dialog).getByRole("link", { name: "Choose an event" })).toHaveAttribute(
      "href",
      "/event-submissions?song=song-c"
    );

    await user.click(within(dialog).getByRole("button", { name: "Upload another song" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("radio", { name: "Cabaret" })).toHaveAttribute("aria-checked", "false");
  });

  it("checks the audio after the upload, then shows the results above the event choices", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let reads = 0;
      uploadSongInChunks.mockResolvedValue({ received: true, complete: true, song: fx.song({ id: "song-c" }) });
      renderForm([TEAM_A, TEAM_B], (path) =>
        fx.song({
          id: path.slice("/v1/songs/".length),
          audio_check: ++reads < 2 ? makeCheck({ status: "pending", flagged: 0, rules: [] }) : makeCheck(),
        })
      );
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

      await user.click(await screen.findByRole("radio", { name: "Cabaret" }));
      await user.type(screen.getByLabelText("Group Name"), "The Troupe");
      await user.upload(fileInput(), audioFile());
      await user.click(screen.getByRole("button", { name: "Upload song" }));

      // The dialog opens at once on its checking stage and holds the form.
      const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
      expect(within(dialog).getByRole("status", { name: "Checking the audio" })).toHaveTextContent(
        "Checking the audio…"
      );
      await waitFor(() => expect(reads).toBe(1));
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(screen.queryByRole("button", { name: "Upload song" })).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(3_000));

      // The same dialog moves on to the results.
      await within(dialog).findByRole("region", { name: "Audio check results" });
      expect(screen.getByRole("dialog", { name: "Song uploaded" })).toBe(dialog);
      expect(apiGet).toHaveBeenCalledWith("/v1/songs/song-c");
      expect(within(dialog).getByRole("region", { name: "Audio check results" })).toHaveTextContent("True peak");
      expect(within(dialog).getByRole("link", { name: "Choose an event" })).toHaveAttribute(
        "href",
        "/event-submissions?song=song-c"
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the upload error and keeps what the user entered", async () => {
    uploadSongInChunks.mockRejectedValue(new Error("Drive is full"));
    const user = userEvent.setup();
    renderForm();

    await user.click(await screen.findByRole("radio", { name: "Cabaret" }));
    await user.type(screen.getByLabelText("Group Name"), "The Troupe");
    await user.upload(fileInput(), audioFile());
    await user.click(screen.getByRole("button", { name: "Upload song" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Drive is full"));
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("Group Name")).toHaveValue("The Troupe");
    expect(screen.getByRole("button", { name: "Upload song" })).toBeEnabled();
  });

  it("still renders the form when teams fail to load, and says so where teams are picked", async () => {
    const user = userEvent.setup();
    renderForm(() => Promise.reject(new Error("teams down")));
    const divisions = await screen.findByRole("radiogroup", { name: "Division" });
    await user.click(within(divisions).getByRole("radio", { name: "Teams" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load your teams: teams down");
  });
});

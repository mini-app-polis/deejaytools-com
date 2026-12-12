// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiGet = vi.fn();
const apiPost = vi.fn();
const apiClient = {
  get: apiGet,
  post: apiPost,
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

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken: vi.fn(), isLoaded: true, isSignedIn: true, userId: "u1" }),
}));

// The chunk loop has its own tests (chunkedSongUpload.test, AddSongPage.test);
// here it is a stand-in that records what the form asks it to send.
const uploadSongInChunks = vi.hoisted(() => vi.fn());
vi.mock("@/lib/chunkedSongUpload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/chunkedSongUpload")>()),
  uploadSongInChunks,
}));

import SongUploadForm from "./SongUploadForm";
import { MAX_FILE_BYTES } from "@/lib/chunkedSongUpload";
import { toast } from "sonner";
import { makeCheck } from "@/test/audioChecks";
import { fx } from "@/test/fixtures";
import { expectFieldError } from "@/test/fieldErrors";
import { renderWithQueryClient } from "@/test/render";
import { useEventDivisions } from "@/hooks/useEventDivisions";
import { CHOSEN_EVENT_DIVISIONS, LOADED_EVENT_DIVISIONS } from "@/test/divisions";

const EXPECTED_UPLOAD_DIVISIONS = [
  "Classic",
  "Showcase",
  "Rising Star Classic",
  "Rising Star Showcase",
  "ProAm LeaderAm",
  "ProAm FollowerAm",
  "NextGen",
  "Sophisticated",
  "Masters",
  "Juniors",
  "Young Adult",
  "Exhibition",
  "Carolina Shag Divisions",
  "Other",
];

/** GET /v1/songs/{id}: the uploaded song, its audio check finished unless told otherwise. */
function uploadedSong(path: string, check = makeCheck({ waveform_peaks: [0.2, 0.5] })) {
  return fx.song({
    id: path.slice("/v1/songs/".length),
    partnership_label: "Alex Lee & Pat Partner",
    division: "Classic",
    audio_check: check,
  });
}

const PENDING_CHECK = makeCheck({ status: "pending", checked_at: null, flagged: 0, rules: [] });

function mockLoadedSelfForm(song: (path: string) => unknown = uploadedSong) {
  apiGet.mockImplementation((path: string) => {
    if (path.startsWith("/v1/songs/")) return Promise.resolve(song(path));
    if (path === "/v1/partners") {
      return Promise.resolve([fx.partner({ id: "p1", first_name: "Alex", last_name: "Lee", partner_role: "leader" })]);
    }
    if (path === "/v1/auth/me") {
      return Promise.resolve(fx.authMe({ id: "u1", first_name: "Alex", last_name: "Lee" }));
    }
    return Promise.resolve([]);
  });
}

function renderForm() {
  return renderWithQueryClient(
    <MemoryRouter>
      <SongUploadForm variant="self" />
    </MemoryRouter>
  );
}

/** The dancer event staff upload for, with one partner, Sam Hart (p9). */
function mockDancerWithPartner() {
  apiGet.mockReset();
  apiGet.mockImplementation((path: string) =>
    Promise.resolve(
      path === "/v1/events/ev-1/people/u9/partners"
        ? [fx.partner({ id: "p9", first_name: "Sam", last_name: "Hart", partner_role: "follower" })]
        : []
    )
  );
}

describe("SongUploadForm division pills", () => {
  beforeEach(() => {
    apiGet.mockReset();
    mockLoadedSelfForm();
  });

  it("hides portal-only divisions from the division pills", async () => {
    renderForm();

    await waitFor(() => {
      expect(screen.getByRole("radiogroup", { name: "Division" })).toBeInTheDocument();
    });

    for (const hidden of ["Teams", "Cabaret"]) {
      expect(screen.queryByRole("radio", { name: hidden })).not.toBeInTheDocument();
    }
  });

  it("shows the remaining divisions in the new display order", async () => {
    renderForm();

    const group = await screen.findByRole("radiogroup", { name: "Division" });
    const labels = [...group.querySelectorAll('[role="radio"]')].map((el) => el.textContent);
    expect(labels).toEqual(EXPECTED_UPLOAD_DIVISIONS);
  });

  it("renders one row per non-empty division group with no blank rows", async () => {
    renderForm();

    const group = await screen.findByRole("radiogroup", { name: "Division" });
    const rows = group.querySelectorAll(".flex.flex-wrap.gap-2");
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.querySelectorAll('[role="radio"]').length).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------
// Submitting
// ---------------------------------------------------------------------------

function audioFile(size?: number): File {
  const file = new File([new Uint8Array(1024 * 1024)], "routine.mp3", { type: "audio/mpeg" });
  if (size !== undefined) Object.defineProperty(file, "size", { value: size });
  return file;
}

function chooseFile(file: File) {
  fireEvent.change(screen.getByLabelText(/audio file/i), { target: { files: [file] } });
}

function chooseDivision(name: string) {
  fireEvent.click(screen.getByRole("radio", { name }));
}

function submit() {
  fireEvent.submit(screen.getByLabelText(/audio file/i).closest("form")!);
}

/** The final chunk's answer for a saved song, as the chunk loop resolves to. */
function savedSong(id: string) {
  return { received: true, complete: true, song: fx.song({ id }) };
}

describe("SongUploadForm — checks before uploading", () => {
  beforeEach(() => {
    uploadSongInChunks.mockReset();
    vi.mocked(toast.error).mockClear();
    mockLoadedSelfForm();
  });

  it("asks for a file first", async () => {
    renderForm();
    await screen.findByLabelText(/audio file/i);
    submit();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Please select an audio file."));
    await expectFieldError(screen.getByLabelText(/audio file/i), "Please select an audio file.");
    expect(uploadSongInChunks).not.toHaveBeenCalled();
  });

  it("refuses a file over the size limit", async () => {
    renderForm();
    await screen.findByLabelText(/audio file/i);
    chooseFile(audioFile(MAX_FILE_BYTES + 1));
    chooseDivision("Classic");
    submit();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("That file is too large. Please choose an audio file under 100 MB.")
    );
    expect(uploadSongInChunks).not.toHaveBeenCalled();
  });

  it("asks for a division", async () => {
    renderForm();
    await screen.findByLabelText(/audio file/i);
    chooseFile(audioFile());
    submit();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Please select a division."));
    await expectFieldError(screen.getByRole("radiogroup", { name: "Division" }), "Please select a division.");
    expect(uploadSongInChunks).not.toHaveBeenCalled();
  });
});

describe("SongUploadForm — uploading", () => {
  beforeEach(() => {
    uploadSongInChunks.mockReset();
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
  });

  it("uploads on a dancer's behalf with their partner, then resets the form", async () => {
    apiGet.mockImplementation((path: string) =>
      Promise.resolve(
        path === "/v1/admin/users/u9/partners"
          ? [fx.partner({ id: "p9", first_name: "Sam", last_name: "Hart", partner_role: "follower" })]
          : []
      )
    );
    uploadSongInChunks.mockResolvedValue(savedSong("song-b"));
    const onUploaded = vi.fn();
    renderWithQueryClient(
      <MemoryRouter>
        <SongUploadForm
          variant="self"
          onBehalf={{ userId: "u9", label: "Dana Fox (dana@example.com)" }}
          onUploaded={onUploaded}
        />
      </MemoryRouter>
    );

    expect(await screen.findByText(/Uploading as:/)).toHaveTextContent("Dana Fox (dana@example.com)");
    expect(apiGet).toHaveBeenCalledWith("/v1/admin/users/u9/partners");
    expect(apiGet).not.toHaveBeenCalledWith("/v1/auth/me");

    chooseFile(audioFile());
    chooseDivision("Showcase");
    fireEvent.change(screen.getByLabelText(/routine \/ song name/i), { target: { value: "  Night Moves " } });
    submit();

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Song uploaded successfully."));
    const [{ buildFormFields }] = uploadSongInChunks.mock.calls[0]!;
    expect(buildFormFields()).toEqual({
      ai_detection_opt_out: "false",
      division: "Showcase",
      routine_name: "Night Moves",
      personal_descriptor: "",
      partner_id: "p9",
      on_behalf_of_user_id: "u9",
    });
    expect(onUploaded).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(/routine \/ song name/i)).toHaveValue("");
    // The admin's own registrations say nothing about the dancer's, and the
    // form does not wait for the dancer's audio check.
    expect(screen.queryByRole("dialog", { name: "Song uploaded" })).toBeNull();
    expect(screen.queryByRole("status", { name: "Checking the audio" })).toBeNull();
    expect(apiGet.mock.calls.some(([path]) => String(path).startsWith("/v1/songs/"))).toBe(false);
    expect(screen.queryByText(/Uploading doesn't enter the song in any event/)).toBeNull();
  });

  it("uploads for a dancer at an event as event staff: picks their partner and submits to the event", async () => {
    apiGet.mockReset();
    apiGet.mockImplementation((path: string) =>
      Promise.resolve(
        path === "/v1/events/ev-1/people/u9/partners"
          ? [
              fx.partner({ id: "p9", first_name: "Sam", last_name: "Hart", partner_role: "follower" }),
              fx.partner({ id: "p8", first_name: "Kim", last_name: "Ode", partner_role: "follower" }),
            ]
          : []
      )
    );
    uploadSongInChunks.mockResolvedValue(savedSong("song-s"));
    renderWithQueryClient(
      <MemoryRouter>
        <SongUploadForm variant="self" onBehalf={{ userId: "u9", label: "Dana Fox", eventId: "ev-1" }} />
      </MemoryRouter>
    );

    const partner = await screen.findByRole("radiogroup", { name: "Partner" });
    expect(partner).toHaveTextContent("Sam Hart");
    expect(partner).toHaveTextContent("Kim Ode");
    expect(within(partner).getAllByRole("radio")).toHaveLength(2);
    fireEvent.click(screen.getByRole("radio", { name: "Kim Ode" }));
    chooseFile(audioFile());
    chooseDivision("Classic");
    submit();

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Song uploaded and submitted to the event, ready for check-in.")
    );
    const [{ buildFormFields }] = uploadSongInChunks.mock.calls[0]!;
    expect(buildFormFields()).toEqual({
      ai_detection_opt_out: "false",
      division: "Classic",
      routine_name: "",
      personal_descriptor: "",
      partner_id: "p8",
      on_behalf_of_user_id: "u9",
      event_id: "ev-1",
      submit_to_event: "true",
    });
    // Through the event's own route; the admin-wide lookup is never called.
    expect(apiGet.mock.calls.some(([path]) => String(path).startsWith("/v1/admin"))).toBe(false);
    // Already submitted to the event: no dialog offering to add it to one,
    // and no wait for its audio check.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("status", { name: "Checking the audio" })).toBeNull();
    expect(apiGet.mock.calls.some(([path]) => String(path).startsWith("/v1/songs/"))).toBe(false);
  });

  it("event staff pick from the event's own divisions, and send the one picked", async () => {
    vi.mocked(useEventDivisions).mockReturnValue(CHOSEN_EVENT_DIVISIONS);
    mockDancerWithPartner();
    uploadSongInChunks.mockResolvedValue(undefined);
    renderWithQueryClient(
      <MemoryRouter>
        <SongUploadForm variant="self" onBehalf={{ userId: "u9", label: "Dana Fox", eventId: "ev-1" }} />
      </MemoryRouter>
    );

    const group = await screen.findByRole("radiogroup", { name: "Division" });
    const labels = [...group.querySelectorAll('[role="radio"]')].map((el) => el.textContent);
    expect(labels).toEqual(["Classic", "Showcase", "Pro Showcase", "Other"]);
    expect(useEventDivisions).toHaveBeenCalledWith("ev-1");
    chooseFile(audioFile());
    chooseDivision("Pro Showcase");
    submit();

    await waitFor(() => expect(uploadSongInChunks).toHaveBeenCalled());
    const [{ buildFormFields }] = uploadSongInChunks.mock.calls[0]!;
    expect(buildFormFields()).toMatchObject({ division: "Pro Showcase", submit_to_event: "true" });
    vi.mocked(useEventDivisions).mockReturnValue(LOADED_EVENT_DIVISIONS);
  });

  it("asks for the division typed in when Other is chosen, and sends it", async () => {
    mockLoadedSelfForm();
    uploadSongInChunks.mockResolvedValue(undefined);
    renderForm();

    await screen.findByRole("radiogroup", { name: "Division" });
    chooseFile(audioFile());
    chooseDivision("Other");
    submit();
    expect(await screen.findByText("Please type your division.")).toBeInTheDocument();
    expect(uploadSongInChunks).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Your division"), { target: { value: " Solo Jazz " } });
    submit();
    await waitFor(() => expect(uploadSongInChunks).toHaveBeenCalled());
    const [{ buildFormFields }] = uploadSongInChunks.mock.calls[0]!;
    expect(buildFormFields()).toMatchObject({ division: "Other", other_division: "Solo Jazz" });
  });

  it("lets event staff at The Open choose a Classic round, and only for Classic", async () => {
    mockDancerWithPartner();
    uploadSongInChunks.mockResolvedValue(undefined);
    renderWithQueryClient(
      <MemoryRouter>
        <SongUploadForm
          variant="self"
          onBehalf={{ userId: "u9", label: "Dana Fox", eventId: "ev-1", roundsAllowed: true }}
        />
      </MemoryRouter>
    );
    await screen.findByRole("radio", { name: "Sam Hart" });
    chooseDivision("Showcase");
    expect(screen.queryByRole("radiogroup", { name: "Submission round" })).not.toBeInTheDocument();
    chooseDivision("Classic");
    expect(screen.getByRole("radio", { name: "Prelims & finals" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Finals only" }));
    chooseFile(audioFile());
    submit();
    await waitFor(() => expect(uploadSongInChunks).toHaveBeenCalled());
    const [{ buildFormFields }] = uploadSongInChunks.mock.calls[0]!;
    expect(buildFormFields()).toMatchObject({ division: "Classic", submit_to_event: "true", round: "finals_only" });
  });

  it("event staff upload only for one of the dancer's partners: a dancer with none cannot be uploaded for", async () => {
    apiGet.mockReset();
    apiGet.mockResolvedValue([]);
    uploadSongInChunks.mockResolvedValue(undefined);
    renderWithQueryClient(
      <MemoryRouter>
        <SongUploadForm variant="self" onBehalf={{ userId: "u9", label: "Dana Fox", eventId: "ev-1" }} />
      </MemoryRouter>
    );
    expect(
      await screen.findByText("This dancer has no partners. They add one on their My Profile page.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Partner" })).toBeNull();
    chooseFile(audioFile());
    chooseDivision("Classic");
    expect(screen.getByRole("button", { name: "Upload song" })).toBeDisabled();
    expect(uploadSongInChunks).not.toHaveBeenCalled();
  });

  it("sends the dancer's partner picked by event staff", async () => {
    mockDancerWithPartner();
    uploadSongInChunks.mockResolvedValue(undefined);
    renderWithQueryClient(
      <MemoryRouter>
        <SongUploadForm variant="self" onBehalf={{ userId: "u9", label: "Dana Fox", eventId: "ev-1" }} />
      </MemoryRouter>
    );
    expect(await screen.findByRole("radio", { name: "Sam Hart" })).toBeChecked();
    chooseFile(audioFile());
    chooseDivision("Classic");
    submit();
    await waitFor(() => expect(uploadSongInChunks).toHaveBeenCalled());
    const [{ buildFormFields }] = uploadSongInChunks.mock.calls[0]!;
    expect(buildFormFields()).toMatchObject({ partner_id: "p9", submit_to_event: "true" });
  });

  it("says plainly when the dancer already has a song in that division", async () => {
    mockDancerWithPartner();
    const { UploadRefused } = await import("@/lib/chunkedSongUpload");
    uploadSongInChunks.mockRejectedValue(
      new UploadRefused("This entity already has a song submitted for Classic", 409, "ENTITY_SLOT_TAKEN")
    );
    const onUploaded = vi.fn();
    renderWithQueryClient(
      <MemoryRouter>
        <SongUploadForm
          variant="self"
          onBehalf={{ userId: "u9", label: "Dana Fox", eventId: "ev-1", eventName: "Fall Fling" }}
          onUploaded={onUploaded}
        />
      </MemoryRouter>
    );
    await screen.findByRole("radiogroup", { name: "Partner" });
    chooseFile(audioFile());
    chooseDivision("Classic");
    submit();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "There's already a song in Classic at Fall Fling for Dana Fox's partnership. Remove it from the event before adding this one. Nothing was uploaded."
      )
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(onUploaded).not.toHaveBeenCalled();
  });

  describe("a slot the dancer already holds", () => {
    async function refuseThenRender(canReplace: boolean) {
      mockDancerWithPartner();
      const { UploadRefused } = await import("@/lib/chunkedSongUpload");
      uploadSongInChunks.mockReset();
      uploadSongInChunks.mockRejectedValueOnce(
        new UploadRefused("This entity already has a song submitted for Classic", 409, "ENTITY_SLOT_TAKEN", {
          submission: { id: "sub-old", song_id: "song-old", song_label: "Dana Fox & Bo - Classic - Old Waltz", can_replace: canReplace },
        })
      );
      uploadSongInChunks.mockResolvedValue(undefined);
      const onUploaded = vi.fn();
      renderWithQueryClient(
        <MemoryRouter>
          <SongUploadForm
            variant="self"
            onBehalf={{ userId: "u9", label: "Dana Fox", eventId: "ev-1", eventName: "Fall Fling" }}
            onUploaded={onUploaded}
          />
        </MemoryRouter>
      );
      await screen.findByRole("radiogroup", { name: "Partner" });
      chooseFile(audioFile());
      chooseDivision("Classic");
      fireEvent.change(screen.getByLabelText("Routine / Song name"), { target: { value: "New Waltz" } });
      submit();
      return onUploaded;
    }

    it("refuses it, naming the dancer, with no replace offered and nothing sent again", async () => {
      const onUploaded = await refuseThenRender(true);
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          'Dana Fox already has "Dana Fox & Bo - Classic - Old Waltz" in Classic at Fall Fling. Nothing was uploaded.'
        )
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(uploadSongInChunks).toHaveBeenCalledTimes(1);
      const [first] = uploadSongInChunks.mock.calls[0]!;
      expect(first.buildFormFields()).not.toHaveProperty("replace");
      // Nothing is kept for resuming.
      expect(screen.queryByRole("button", { name: "Retry upload" })).toBeNull();
      expect(onUploaded).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
    });

    it("refuses a slot the partner holds, saying the partner submitted it, with no replace offered", async () => {
      const onUploaded = await refuseThenRender(false);
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          'Dana Fox\'s partner already submitted "Dana Fox & Bo - Classic - Old Waltz" in Classic at Fall Fling. Only they can remove or replace it. Nothing was uploaded.'
        )
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(uploadSongInChunks).toHaveBeenCalledTimes(1);
      expect(onUploaded).not.toHaveBeenCalled();
    });
  });

  it("shows progress while uploading", async () => {
    mockLoadedSelfForm();
    let finish!: () => void;
    uploadSongInChunks.mockImplementation(({ onProgress }) => {
      onProgress({ stage: "uploading", progress: 50, bytesSent: 512 * 1024 });
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    renderForm();
    await screen.findByLabelText(/audio file/i);
    chooseFile(audioFile());
    chooseDivision("Classic");
    submit();

    expect(await screen.findByText("Uploading… 0.5 of 1.0 MB")).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Uploading…" })).toBeDisabled();
    finish();
    await waitFor(() => expect(screen.queryByText("50%")).not.toBeInTheDocument());
  });

  it("reports a failed upload and lets the dancer try again", async () => {
    mockLoadedSelfForm();
    uploadSongInChunks.mockRejectedValue(new Error("Upload session expired"));
    renderForm();
    await screen.findByLabelText(/audio file/i);
    chooseFile(audioFile());
    chooseDivision("Classic");
    submit();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Upload session expired"));
    expect(screen.getByRole("button", { name: "Upload song" })).toBeEnabled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows a notice while a chunk is retried", async () => {
    mockLoadedSelfForm();
    let finish!: () => void;
    uploadSongInChunks.mockImplementation(({ onProgress }) => {
      onProgress({
        stage: "uploading",
        progress: 40,
        bytesSent: 256 * 1024,
        retry: { attempt: 2, maxAttempts: 4, delayMs: 2000, reason: "The connection dropped." },
      });
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    renderForm();
    await screen.findByLabelText(/audio file/i);
    chooseFile(audioFile());
    chooseDivision("Classic");
    submit();

    expect(
      await screen.findByText("The connection dropped. Trying again in 2 s (attempt 2 of 4)…")
    ).toBeInTheDocument();
    finish();
    await waitFor(() => expect(screen.queryByText(/Trying again/)).not.toBeInTheDocument());
  });

  it("offers to resume an interrupted upload from where it stopped", async () => {
    mockLoadedSelfForm();
    const { UploadInterrupted } = await import("@/lib/chunkedSongUpload");
    const file = audioFile();
    const stopped = new UploadInterrupted(
      "The upload stopped at 0.5 of 1.0 MB after 4 tries.",
      { file, uploadId: "11111111-1111-4111-8111-111111111111", chunkSize: 1024 * 1024, nextChunk: 1 },
      512 * 1024
    );
    uploadSongInChunks.mockRejectedValueOnce(stopped).mockResolvedValueOnce(undefined);
    renderForm();
    await screen.findByLabelText(/audio file/i);
    chooseFile(file);
    chooseDivision("Classic");
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent("The upload stopped at 0.5 of 1.0 MB");
    fireEvent.click(screen.getByRole("button", { name: "Retry upload" }));

    await waitFor(() => expect(uploadSongInChunks).toHaveBeenCalledTimes(2));
    expect(uploadSongInChunks.mock.calls[0]![0].resume).toBeNull();
    expect(uploadSongInChunks.mock.calls[1]![0].resume).toBe(stopped.resume);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Retry upload" })).not.toBeInTheDocument();
  });
});

describe("SongUploadForm — events", () => {
  beforeEach(() => {
    uploadSongInChunks.mockReset();
    vi.mocked(toast.success).mockClear();
  });

  it("says before uploading that the song is not entered in any event", async () => {
    mockLoadedSelfForm();
    renderForm();
    await screen.findByLabelText(/audio file/i);

    expect(
      screen.getByText("Uploading doesn't enter the song in any event. Submit it to each event you're competing at.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Song uploaded" })).toBeNull();
  });

  it("after uploading, opens a dialog listing the event the dancer is registered at first, and submits the song there in one click", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/partners") {
        return Promise.resolve([fx.partner({ id: "p1", first_name: "Alex", last_name: "Lee", partner_role: "leader" })]);
      }
      if (path === "/v1/auth/me") return Promise.resolve(fx.authMe({ id: "u1", first_name: "Alex", last_name: "Lee" }));
      if (path.startsWith("/v1/songs/")) return Promise.resolve(uploadedSong(path));
      if (path === "/v1/events") {
        return Promise.resolve([
          fx.event({ id: "ev-8", name: "Maybe Me", start_date: "2026-03-01" }),
          fx.event({ id: "ev-7", name: "Spring Classic", start_date: "2026-04-01" }),
        ]);
      }
      if (path === "/v1/registration-reminders") {
        return Promise.resolve([
          fx.registrationReminder({ event_id: "ev-7", event_name: "Spring Classic" }),
          fx.registrationReminder({ registration_id: "reg-2", event_id: "ev-8", event_name: "Maybe Me", match: "possible" }),
        ]);
      }
      return Promise.resolve([]);
    });
    apiPost.mockResolvedValue(fx.eventSongSubmission({ event_id: "ev-7", song_id: "song-9", division: "Classic" }));
    uploadSongInChunks.mockResolvedValue(savedSong("song-9"));
    const user = userEvent.setup();
    renderForm();
    await screen.findByLabelText(/audio file/i);
    chooseFile(audioFile());
    chooseDivision("Classic");
    submit();

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(dialog).toHaveAccessibleDescription(
      "It isn't submitted to any event yet. Add it to each event you're competing at."
    );
    // The upload itself entered the song nowhere.
    expect(apiPost).not.toHaveBeenCalled();
    const registered = await within(dialog).findByRole("region", { name: "Registered events" });
    const spring = within(registered).getByRole("group", { name: "Spring Classic" });
    // A possible match is not listed as registered.
    expect(within(registered).queryByText(/Maybe Me/)).toBeNull();
    expect(within(dialog).getByRole("region", { name: "Other events" })).toHaveTextContent("Maybe Me");

    await user.click(within(spring).getByRole("button", { name: "Submit to Spring Classic" }));
    expect(await within(spring).findByRole("status")).toHaveTextContent("Submitted to Spring Classic in Classic.");
    expect(apiPost).toHaveBeenCalledWith("/v1/event-song-submissions", {
      event_id: "ev-7",
      song_id: "song-9",
      division: "Classic",
    });
    expect(screen.getByRole("dialog", { name: "Song uploaded" })).toBe(dialog);
  });

  it("Upload another song closes the dialog and leaves the form reset", async () => {
    mockLoadedSelfForm();
    uploadSongInChunks.mockResolvedValue(savedSong("song-9"));
    const user = userEvent.setup();
    renderForm();
    await screen.findByLabelText(/audio file/i);
    chooseFile(audioFile());
    chooseDivision("Classic");
    fireEvent.change(screen.getByLabelText(/routine \/ song name/i), { target: { value: "Night Moves" } });
    submit();

    await user.click(await screen.findByRole("button", { name: "Upload another song" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByLabelText(/routine \/ song name/i)).toHaveValue("");
    expect(screen.getByRole("button", { name: "Upload song" })).toBeEnabled();
  });

  it("after a managed partnership's upload, the dialog says they and links with the song", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/managed-partnerships") return Promise.resolve([fx.managedPartnership()]);
      if (path.startsWith("/v1/songs/")) return Promise.resolve(uploadedSong(path));
      if (path === "/v1/auth/me") return Promise.resolve(fx.authMe({ id: "u1", first_name: "Alex", last_name: "Lee" }));
      return Promise.resolve([]);
    });
    uploadSongInChunks.mockResolvedValue(savedSong("song-m"));
    renderWithQueryClient(
      <MemoryRouter>
        <SongUploadForm variant="managed" />
      </MemoryRouter>
    );
    await screen.findByRole("radiogroup", { name: "Partnership" });
    expect(
      screen.getByText("Uploading doesn't enter the song in any event. Submit it to each event they're competing at.")
    ).toBeInTheDocument();
    chooseFile(audioFile());
    chooseDivision("Classic");
    submit();

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(dialog).toHaveAccessibleDescription(
      "It isn't submitted to any event yet. Add it to each event they're competing at."
    );
    expect(await within(dialog).findByRole("link", { name: "Choose an event" })).toHaveAttribute(
      "href",
      "/event-submissions?song=song-m"
    );
  });
});

// ---------------------------------------------------------------------------
// The audio check after an upload
// ---------------------------------------------------------------------------

describe("SongUploadForm — audio check after uploading", () => {
  const SONG_PATH = "/v1/songs/song-9";
  const songReads = () => apiGet.mock.calls.filter(([path]) => path === SONG_PATH).length;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    uploadSongInChunks.mockReset();
    uploadSongInChunks.mockResolvedValue(savedSong("song-9"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function uploadOwnSong() {
    const view = renderForm();
    await screen.findByLabelText(/audio file/i);
    chooseFile(audioFile());
    chooseDivision("Classic");
    submit();
    return view;
  }

  it("shows a checking stage after the upload, reads the song every 3 s until checked, then the results and choices", async () => {
    let reads = 0;
    mockLoadedSelfForm((path) => uploadedSong(path, ++reads < 3 ? PENDING_CHECK : undefined));
    await uploadOwnSong();

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    const stage = within(dialog).getByRole("status", { name: "Checking the audio" });
    expect(stage).toHaveTextContent("File uploaded. Checking the audio…");
    await waitFor(() => expect(songReads()).toBe(1));
    expect(within(dialog).queryByRole("region", { name: "Audio check results" })).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(3_000));
    await waitFor(() => expect(songReads()).toBe(2));
    expect(within(dialog).getByRole("status", { name: "Checking the audio" })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(3_000));

    // The same dialog moves on to the results in place.
    await within(dialog).findByRole("region", { name: "Audio check results" });
    expect(screen.getByRole("dialog", { name: "Song uploaded" })).toBe(dialog);
    expect(songReads()).toBe(3);
    const results = within(dialog).getByRole("region", { name: "Audio check results" });
    expect(within(results).getByRole("img", { name: /^Waveform of Alex Lee & Pat Partner - Classic/ })).toBeInTheDocument();
    expect(within(results).getByText("True peak")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Choose an event" })).toHaveAttribute(
      "href",
      "/event-submissions?song=song-9"
    );
    expect(screen.queryByRole("status", { name: "Checking the audio" })).toBeNull();

    // Checked: no more reads.
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(songReads()).toBe(3);
  });

  it("after two minutes still pending, opens the dialog saying the check is still running, and stops reading", async () => {
    mockLoadedSelfForm((path) => uploadedSong(path, PENDING_CHECK));
    await uploadOwnSong();
    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    await within(dialog).findByRole("status", { name: "Checking the audio" });

    await act(() => vi.advanceTimersByTimeAsync(119_000));
    expect(within(dialog).getByRole("status", { name: "Checking the audio" })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1_000));

    await waitFor(() => expect(screen.queryByRole("status", { name: "Checking the audio" })).toBeNull());
    expect(dialog).toHaveTextContent("The audio check is still running. Its results will appear on My Content.");
    expect(within(dialog).getByRole("link", { name: "Choose an event" })).toBeInTheDocument();
    const after = songReads();
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(songReads()).toBe(after);
  });

  it("holds the form behind the dialog while the check runs: Upload song can't be clicked and focus stays in the dialog", async () => {
    mockLoadedSelfForm((path) => uploadedSong(path, PENDING_CHECK));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await uploadOwnSong();
    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    await within(dialog).findByRole("status", { name: "Checking the audio" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    // The form is inert behind the modal: it is not reachable by role, and
    // the button takes no click, so no second upload starts.
    expect(screen.queryByRole("button", { name: "Upload song" })).toBeNull();
    const uploads = uploadSongInChunks.mock.calls.length;
    await expect(user.click(screen.getByText("Upload song", { selector: "button" }))).rejects.toThrow(
      /pointer-events/
    );
    expect(uploadSongInChunks.mock.calls.length).toBe(uploads);

    // Tabbing, and Escape, leave focus in the dialog, still on its checking stage.
    for (let i = 0; i < 4; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: "Song uploaded" })).toBeInTheDocument();
    expect(within(dialog).getByRole("status", { name: "Checking the audio" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("shows a check that ended in an error as the results do", async () => {
    mockLoadedSelfForm((path) =>
      uploadedSong(path, makeCheck({ status: "error", error: "unreadable", flagged: 0, rules: [] }))
    );
    await uploadOwnSong();

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(within(dialog).getByText("This file could not be checked.")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Choose an event" })).toBeInTheDocument();
  });

  it("Skip opens the dialog at once with the still-running line, and stops reading", async () => {
    mockLoadedSelfForm((path) => uploadedSong(path, PENDING_CHECK));
    await uploadOwnSong();
    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    const stage = within(dialog).getByRole("status", { name: "Checking the audio" });
    await waitFor(() => expect(songReads()).toBe(1));

    fireEvent.click(within(stage).getByRole("button", { name: "Skip" }));

    await waitFor(() => expect(dialog).toHaveTextContent("The audio check is still running."));
    expect(screen.queryByRole("status", { name: "Checking the audio" })).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(songReads()).toBe(1);
  });

  it("stops reading when the page is left", async () => {
    mockLoadedSelfForm((path) => uploadedSong(path, PENDING_CHECK));
    const { unmount } = await uploadOwnSong();
    await screen.findByRole("status", { name: "Checking the audio" });
    expect(screen.getByRole("dialog", { name: "Song uploaded" })).toBeInTheDocument();
    await waitFor(() => expect(songReads()).toBe(1));

    unmount();
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(songReads()).toBe(1);
  });

  it("opens the dialog without waiting when the upload named no song", async () => {
    mockLoadedSelfForm();
    uploadSongInChunks.mockResolvedValue(undefined);
    await uploadOwnSong();

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(dialog).toHaveTextContent("The audio check is still running.");
    expect(apiGet.mock.calls.some(([path]) => String(path).startsWith("/v1/songs/"))).toBe(false);
  });
});

describe("SongUploadForm text limits", () => {
  it("caps the routine name and descriptor at the API's limit", async () => {
    mockLoadedSelfForm();
    renderForm();
    await screen.findByRole("radiogroup", { name: "Division" });
    expect(screen.getByLabelText(/routine/i)).toHaveAttribute("maxLength", "200");
    expect(screen.getByLabelText(/descriptor/i)).toHaveAttribute("maxLength", "200");
  });
});

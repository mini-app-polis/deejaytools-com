// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiGet = vi.fn();
vi.mock("@/api/client", async (importActual) => ({
  ...(await importActual<typeof import("@/api/client")>()),
  useApiClient: () => ({ get: apiGet, post: vi.fn(), patch: vi.fn(), del: vi.fn(), postForm: vi.fn() }),
}));

import SongUploadedDialog, { type SongUploadedDialogProps } from "./SongUploadedDialog";
import { makeCheck } from "@/test/audioChecks";
import { fx } from "@/test/fixtures";
import { renderWithQueryClient } from "@/test/render";

function renderDialog(props: Partial<SongUploadedDialogProps> = {}) {
  const onOpenChange = vi.fn();
  renderWithQueryClient(
    <MemoryRouter>
      <SongUploadedDialog open songId="song-9" variant="self" song={null} onOpenChange={onOpenChange} {...props} />
    </MemoryRouter>
  );
  return { onOpenChange };
}

describe("SongUploadedDialog", () => {
  beforeEach(() => apiGet.mockReset());

  it("says the song is in no event yet, and offers choosing an event with the song picked", async () => {
    apiGet.mockResolvedValue([]);
    renderDialog();

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(dialog).toHaveAccessibleDescription(
      "It isn't submitted to any event yet. Add it to each event you're competing at."
    );
    expect(within(dialog).getByRole("link", { name: "Choose an event" })).toHaveAttribute(
      "href",
      "/event-submissions?song=song-9"
    );
    expect(within(dialog).getByRole("button", { name: "Upload another song" })).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledWith("/v1/registration-reminders");
  });

  it("says \"they\" for a managed partnership's song", async () => {
    apiGet.mockResolvedValue([]);
    renderDialog({ variant: "managed" });

    expect(await screen.findByRole("dialog", { name: "Song uploaded" })).toHaveAccessibleDescription(
      "It isn't submitted to any event yet. Add it to each event they're competing at."
    );
  });

  it("names each upcoming event the dancer is registered at with no song in, once, with the song picked", async () => {
    apiGet.mockResolvedValue([
      fx.registrationReminder({ registration_id: "r1", event_id: "ev-2", event_name: "Fall Fling", event_start_date: "2026-09-01" }),
      fx.registrationReminder({ registration_id: "r2", event_id: "ev-1", event_name: "Spring Classic" }),
      fx.registrationReminder({ registration_id: "r3", event_id: "ev-1", event_name: "Spring Classic", division: "Showcase" }),
    ]);
    renderDialog();

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    const spring = await within(dialog).findByRole("link", { name: "Add to Spring Classic" });
    expect(spring).toHaveAttribute("href", "/event-submissions/ev-1?song=song-9");
    expect(within(dialog).getAllByRole("link", { name: "Add to Spring Classic" })).toHaveLength(1);
    expect(within(dialog).getByRole("link", { name: "Add to Fall Fling" })).toHaveAttribute(
      "href",
      "/event-submissions/ev-2?song=song-9"
    );
    // Soonest first.
    const names = within(dialog).getAllByRole("link").map((l) => l.textContent);
    // After the still-running check's link to My Content.
    expect(names).toEqual(["My Content", "Add to Spring Classic", "Add to Fall Fling", "Add to another event"]);
    expect(within(dialog).getByText(/You're registered at these events with no song in yet/)).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Add to another event" })).toHaveAttribute(
      "href",
      "/event-submissions?song=song-9"
    );
  });

  it("leaves out possible matches and events already under way", async () => {
    apiGet.mockResolvedValue([
      fx.registrationReminder({ registration_id: "r1", event_id: "ev-1", event_name: "Near Name Open", match: "possible" }),
      fx.registrationReminder({ registration_id: "r2", event_id: "ev-2", event_name: "Happening Now", event_status: "active" }),
    ]);
    renderDialog();

    await vi.waitFor(() => expect(apiGet).toHaveBeenCalled());
    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(within(dialog).queryByText(/Near Name Open/)).toBeNull();
    expect(within(dialog).queryByText(/Happening Now/)).toBeNull();
    expect(within(dialog).queryByText(/You're registered/)).toBeNull();
    expect(within(dialog).getByRole("link", { name: "Choose an event" })).toBeInTheDocument();
  });

  it("links without a song when the upload named none", async () => {
    apiGet.mockResolvedValue([fx.registrationReminder({ event_id: "ev-1", event_name: "Spring Classic" })]);
    renderDialog({ songId: null });

    expect(await screen.findByRole("link", { name: "Add to Spring Classic" })).toHaveAttribute(
      "href",
      "/event-submissions/ev-1"
    );
    expect(screen.getByRole("link", { name: "Add to another event" })).toHaveAttribute("href", "/event-submissions");
  });

  it("Upload another song closes it", async () => {
    apiGet.mockResolvedValue([]);
    const user = userEvent.setup();
    const { onOpenChange } = renderDialog();

    await user.click(await screen.findByRole("button", { name: "Upload another song" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows the finished audio check and waveform above the event choices", async () => {
    apiGet.mockResolvedValue([]);
    const song = fx.song({
      id: "song-9",
      partnership_label: "Ann Lee & Bo Kim",
      division: "Classic",
      audio_check: makeCheck({ waveform_peaks: [0.2, 0.6, 0.3] }),
    });
    renderDialog({ song });

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    const results = within(dialog).getByRole("region", { name: "Audio check results" });
    expect(within(results).getByRole("img", { name: "Waveform of Ann Lee & Bo Kim - Classic, against full scale" })).toBeInTheDocument();
    expect(within(results).getByText("True peak")).toBeInTheDocument();
    expect(within(results).getByText("1 thing to check against the music standard.")).toBeInTheDocument();
    expect(within(dialog).queryByText(/still running/)).toBeNull();
    // The results come first, the choices after them.
    const choose = within(dialog).getByRole("link", { name: "Choose an event" });
    expect(results.compareDocumentPosition(choose) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows a check that could not be completed as the results do elsewhere", async () => {
    apiGet.mockResolvedValue([]);
    const song = fx.song({
      id: "song-9",
      audio_check: makeCheck({ status: "error", error: "ffprobe failed", flagged: 0, rules: [] }),
    });
    renderDialog({ song });

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(within(dialog).getByText("This file could not be checked.")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Choose an event" })).toBeInTheDocument();
  });

  it("says the check is still running, with results to come on My Content", async () => {
    apiGet.mockResolvedValue([]);
    renderDialog({ song: null });

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(dialog).toHaveTextContent("The audio check is still running. Its results will appear on My Content.");
    expect(within(dialog).getByRole("link", { name: "My Content" })).toHaveAttribute("href", "/my-content");
    expect(within(dialog).queryByRole("region", { name: "Audio check results" })).toBeNull();
  });

  it("treats a song whose check is still pending as still running", async () => {
    apiGet.mockResolvedValue([]);
    renderDialog({ song: fx.song({ id: "song-9", audio_check: makeCheck({ status: "pending" }) }) });

    expect(await screen.findByRole("dialog", { name: "Song uploaded" })).toHaveTextContent(
      "The audio check is still running."
    );
  });

  it("shows nothing and asks for nothing while closed", () => {
    renderDialog({ open: false });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiGet).not.toHaveBeenCalled();
  });
});

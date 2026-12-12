// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ApiSong } from "@/schemas";
import { makeCheck } from "@/test/audioChecks";
import { fx } from "@/test/fixtures";
import { renderWithQueryClient } from "@/test/render";

vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  useApiClient: () => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), del: vi.fn(), postForm: vi.fn() }),
}));

import SongCard from "./SongCard";

function makeSong(over: Partial<ApiSong> = {}): ApiSong {
  return {
    id: "s1",
    user_id: "u1",
    partner_id: null,
    display_name: "My Song",
    original_filename: "my-song.mp3",
    drive_file_id: "drive123",
    drive_folder_id: null,
    processed_filename: null,
    division: "Novice",
    routine_name: "Routine A",
    personal_descriptor: null,
    season_year: null,
    is_legacy: false,
    created_at: 0,
    updated_at: 0,
    ...over,
  } as ApiSong;
}

describe("SongCard", () => {
  it("shows the song fields and calls onDelete with the id", async () => {
    const onDelete = vi.fn();
    render(<SongCard song={makeSong()} onDelete={onDelete} />);
    expect(screen.getByText("Novice")).toBeTruthy();
    expect(screen.getByText("Routine A")).toBeTruthy();
    expect(screen.queryByText("my-song.mp3")).toBeNull();
    expect(screen.queryByText("Open in Google Drive")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledWith("s1");
  });

  it("shows a badge instead of Delete for a shared song", () => {
    render(<SongCard song={makeSong({ shared_with_me: true })} onDelete={vi.fn()} />);
    expect(screen.getByText("Shared with you")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("with showFile shows the file name and Drive link", () => {
    render(<SongCard song={makeSong()} showFile onDelete={vi.fn()} />);
    expect(screen.getByText("my-song.mp3")).toBeTruthy();
    const link = screen.getByRole("link", { name: /Google Drive/ });
    expect(link.getAttribute("href")).toBe("https://drive.google.com/file/d/drive123/view");
  });

  it("with showFile shows a disabled placeholder for a legacy song", () => {
    render(<SongCard song={makeSong({ is_legacy: true })} showFile onDelete={vi.fn()} />);
    expect((screen.getByRole("button", { name: "Legacy Song" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the owner's song its audio check, which opens the results and can check it again", async () => {
    renderWithQueryClient(
      <SongCard
        song={makeSong({ drive_file_id: "f1", audio_check: makeCheck({ flagged: 0, recheck_after: null }) })}
        onDelete={vi.fn()}
        showFile
      />
    );

    await userEvent.click(screen.getByRole("button", { name: "Audio: Meets standard" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
  });

  it("offers no re-check for a song with no stored file yet", async () => {
    render(
      <SongCard
        song={makeSong({ drive_file_id: null, audio_check: makeCheck({ recheck_after: null }) })}
        onDelete={vi.fn()}
      />
    );

    await userEvent.click(screen.getByRole("button", { name: /^Audio:/ }));
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
  });

  it("shows no audio check on a shared song, which the API sends none for", () => {
    render(
      <SongCard
        song={makeSong({ shared_with_me: true, audio_check: null })}
        onDelete={vi.fn()}
        showFile
      />
    );

    expect(screen.queryByRole("button", { name: /^Audio:/ })).toBeNull();
  });

  it("draws the song's waveform from its audio check", () => {
    renderWithQueryClient(
      <SongCard
        song={makeSong({ audio_check: makeCheck({ waveform_peaks: [0.1, 0.5, 0.25] }) })}
        onDelete={vi.fn()}
        showFile
      />
    );

    expect(screen.getByRole("img", { name: /^Waveform of / })).toBeTruthy();
  });

  it("draws the RMS layer inside the peaks when the check has it", () => {
    renderWithQueryClient(
      <SongCard
        song={makeSong({ audio_check: makeCheck({ waveform_peaks: [0.1, 0.5, 0.25], waveform_rms: [0.05, 0.3, 0.1] }) })}
        onDelete={vi.fn()}
        showFile
      />
    );

    const img = screen.getByRole("img", { name: /^Waveform of / });
    expect(img.querySelector('path[data-layer="rms"]')).not.toBeNull();
    expect(img.querySelector('path[data-layer="peak"]')).not.toBeNull();
  });

  it("draws no waveform when the check has none", () => {
    renderWithQueryClient(
      <SongCard
        song={makeSong({ audio_check: makeCheck({ waveform_peaks: null }) })}
        onDelete={vi.fn()}
        showFile
      />
    );

    expect(screen.queryByRole("img", { name: /^Waveform of / })).toBeNull();
  });

  it("lists the events the song is submitted to, each once and soonest first", () => {
    render(
      <SongCard
        song={makeSong()}
        onDelete={vi.fn()}
        showFile
        submissions={[
          fx.listedEventSongSubmission({ id: "a", event_id: "e2", event_name: "Summer Swing", event_start_date: "2026-07-01" }),
          fx.listedEventSongSubmission({ id: "b", event_id: "e1", event_name: "Spring Classic", event_start_date: "2026-04-01" }),
          fx.listedEventSongSubmission({ id: "c", event_id: "e1", event_name: "Spring Classic", event_start_date: "2026-04-01", round: "finals_only" }),
        ]}
      />
    );

    expect(screen.getByText("Spring Classic, Summer Swing")).toBeTruthy();
  });

  it("says when the song is in no event, and says nothing without the submissions", () => {
    const { rerender } = render(<SongCard song={makeSong()} onDelete={vi.fn()} showFile submissions={[]} />);
    expect(screen.getByText("Not submitted to any event")).toBeTruthy();

    rerender(<SongCard song={makeSong()} onDelete={vi.fn()} showFile />);
    expect(screen.queryByText("Not submitted to any event")).toBeNull();
    expect(screen.queryByText(/Submitted to/)).toBeNull();
  });
});

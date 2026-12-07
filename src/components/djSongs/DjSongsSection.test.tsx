// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fx } from "@/test/fixtures";

const { apiGet, apiPost, apiPut, apiPatch, apiDel, apiClient } = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  const put = vi.fn();
  const patch = vi.fn();
  const del = vi.fn();
  return {
    apiGet: get,
    apiPost: post,
    apiPut: put,
    apiPatch: patch,
    apiDel: del,
    apiClient: { get, post, patch, put, del, postForm: vi.fn() },
  };
});
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import DjSongsSection from "./DjSongsSection";
import { OTHER } from "@/lib/djSongs";
import { renderWithQueryClient } from "@/test/render";

const EVENT = fx.event({ id: "ev-1", name: "Spring Swing" });

function song(over: Record<string, unknown>) {
  return {
    id: "s1",
    event_id: "ev-1",
    division: "Novice JnJ",
    level: "Novice",
    contest_type: "JnJ",
    position: 0,
    title: "Neon Harbor",
    artist: "Juno Park",
    remix: "",
    matches: [],
    created_at: 0,
    updated_at: 0,
    ...over,
  };
}

const PARSED = {
  format: "vdj_m3u",
  entries: [
    { line: 1, raw: "#EXTVDJ:1", title: "Danger", artist: "Blake Hart", remix: "", path: "/m/d.mp3" },
    { line: 3, raw: "#EXTVDJ:2", title: "Fade", artist: "Kit Marlowe", remix: "", path: "/m/f.mp3" },
  ],
  unreadable: [{ line: 5, text: "???", reason: "no title tag" }],
  skipped: 1,
  notes: [],
};

const PLAN = {
  fingerprint: "fp-1",
  counts: { kept: 0, renamed: 0, added: 2, removed: 1 },
  renamed: [],
  added: [
    { position: 0, title: "Danger", artist: "Blake Hart", remix: "" },
    { position: 1, title: "Fade", artist: "Kit Marlowe", remix: "" },
  ],
  removed: [{ id: "s1", title: "Neon Harbor", artist: "Juno Park", remix: "" }],
};

/** Picks on the import's contest picker: the first of two (the other adds one song by hand). */
function pick(contestType: string, division = "") {
  fireEvent.change(screen.getAllByLabelText("Contest type")[0], { target: { value: contestType } });
  fireEvent.change(screen.getAllByLabelText("Division")[0], { target: { value: division } });
}

beforeEach(() => {
  for (const f of [apiGet, apiPost, apiPut, apiPatch, apiDel]) f.mockReset();
  apiGet.mockImplementation((path: string) => {
    if (path === "/v1/events/ev-1/dj-songs/mine") {
      return Promise.resolve([
        song({ matches: [{ level: "exact", text: "JUNO PARK - neon harbor" }] }),
        song({ id: "s2", position: 1, title: "Stand By Me", artist: "Ben King" }),
      ]);
    }
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });
});

describe("DjSongsSection", () => {
  it("lists the caller's songs by division with other DJs' matches as text only", async () => {
    renderWithQueryClient(<DjSongsSection event={EVENT} />);
    expect(await screen.findByText("Juno Park - Neon Harbor")).toBeInTheDocument();
    expect(screen.getByText(/Another DJ: same song/)).toBeInTheDocument();
    expect(screen.getByText("Same song: JUNO PARK - neon harbor")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Novice JnJ" })).toBeInTheDocument();
  });

  it("reads a list, lets the person fix it, reviews the changes and imports", async () => {
    apiPost.mockImplementation((path: string) => {
      if (path === "/v1/events/ev-1/dj-songs/parse") return Promise.resolve(PARSED);
      if (path === "/v1/events/ev-1/dj-songs/import/preview") return Promise.resolve(PLAN);
      return Promise.reject(new Error(path));
    });
    apiPut.mockResolvedValue([]);
    renderWithQueryClient(<DjSongsSection event={EVENT} />);
    await screen.findByText("Juno Park - Neon Harbor");

    // The two picks name the list, and the page says what an import does to it.
    pick("Strictly", "Novice");
    expect(screen.getByText("Starts a new list: Novice Strictly.")).toBeInTheDocument();
    pick("JnJ", "Novice");
    expect(screen.getByText("Updates your Novice JnJ list (now 2 songs).")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Or paste the songs"), { target: { value: "anything" } });
    fireEvent.click(screen.getByRole("button", { name: "Read songs" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/parse", { text: "anything" })
    );
    expect(await screen.findByText(/Line 5: \?\?\? — no title tag/)).toBeInTheDocument();

    // Fix one title, leave the other song out.
    fireEvent.change(screen.getAllByLabelText("Title")[0], { target: { value: "Danger!" } });
    fireEvent.click(screen.getByLabelText("Keep Fade"));
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/import/preview", {
        division: "Novice JnJ",
        level: "Novice",
        contest_type: "JnJ",
        entries: [{ title: "Danger!", artist: "Blake Hart", remix: "", raw: "#EXTVDJ:1", path: "/m/d.mp3" }],
        split: [],
      })
    );
    expect(await screen.findByText("Blake Hart - Danger")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    await waitFor(() =>
      expect(apiPut).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/import", {
        division: "Novice JnJ",
        level: "Novice",
        contest_type: "JnJ",
        entries: [{ title: "Danger!", artist: "Blake Hart", remix: "", raw: "#EXTVDJ:1", path: "/m/d.mp3" }],
        split: [],
        fingerprint: "fp-1",
      })
    );
    // Back to the start for the next list.
    expect(await screen.findByRole("button", { name: "Read songs" })).toBeInTheDocument();
  });

  it("takes a contest named under Other, with no division", async () => {
    apiPost.mockImplementation((path: string) => {
      if (path === "/v1/events/ev-1/dj-songs/parse") return Promise.resolve(PARSED);
      if (path === "/v1/events/ev-1/dj-songs/import/preview") return Promise.resolve(PLAN);
      return Promise.reject(new Error(path));
    });
    renderWithQueryClient(<DjSongsSection event={EVENT} />);
    await screen.findByText("Juno Park - Neon Harbor");
    pick(OTHER);
    fireEvent.change(screen.getByLabelText("Contest type name"), { target: { value: "ProAm Routines" } });
    fireEvent.change(screen.getByLabelText("Or paste the songs"), { target: { value: "anything" } });
    fireEvent.click(screen.getByRole("button", { name: "Read songs" }));
    fireEvent.click(await screen.findByRole("button", { name: "Review changes" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith(
        "/v1/events/ev-1/dj-songs/import/preview",
        // Blank, not null: the API takes an empty level as none.
        expect.objectContaining({ division: "ProAm Routines", level: "", contest_type: "ProAm Routines" })
      )
    );
    expect(await screen.findByRole("button", { name: "Apply changes" })).toBeInTheDocument();
  });

  it("says what is still to be picked while Review changes is off", async () => {
    apiPost.mockResolvedValue(PARSED);
    renderWithQueryClient(<DjSongsSection event={EVENT} />);
    await screen.findByText("Juno Park - Neon Harbor");
    fireEvent.change(screen.getByLabelText("Or paste the songs"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Read songs" }));
    const button = await screen.findByRole("button", { name: "Review changes" });
    expect(button).toBeDisabled();
    expect(screen.getByText(/Pick the contest type/)).toBeInTheDocument();
    pick("JnJ");
    expect(button).toBeDisabled();
    expect(screen.getByText(/Pick the division/)).toBeInTheDocument();
    pick("JnJ", "Novice");
    expect(button).toBeEnabled();
    expect(screen.queryByText(/to continue/)).not.toBeInTheDocument();
  });

  it("goes back to the songs when another contest is picked after the review", async () => {
    apiPost.mockImplementation((path: string) => Promise.resolve(path.endsWith("/parse") ? PARSED : PLAN));
    renderWithQueryClient(<DjSongsSection event={EVENT} />);
    await screen.findByText("Juno Park - Neon Harbor");
    pick("JnJ", "Novice");
    fireEvent.change(screen.getByLabelText("Or paste the songs"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Read songs" }));
    fireEvent.click(await screen.findByRole("button", { name: "Review changes" }));
    await screen.findByRole("button", { name: "Apply changes" });
    pick("JnJ", "Advanced");
    expect(screen.queryByRole("button", { name: "Apply changes" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review changes" })).toBeEnabled();
  });

  it("swaps title and artist for the whole list", async () => {
    apiPost.mockResolvedValue(PARSED);
    renderWithQueryClient(<DjSongsSection event={EVENT} />);
    await screen.findByText("Juno Park - Neon Harbor");
    fireEvent.change(screen.getByLabelText("Or paste the songs"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Read songs" }));
    fireEvent.click(await screen.findByRole("button", { name: "Swap title and artist" }));
    expect(screen.getAllByLabelText("Title")[0]).toHaveValue("Blake Hart");
    expect(screen.getAllByLabelText("Artist")[0]).toHaveValue("Danger");
  });

  it("re-plans when the list changed since the review", async () => {
    apiPost.mockImplementation((path: string) =>
      Promise.resolve(path.endsWith("/parse") ? PARSED : PLAN)
    );
    apiPut.mockRejectedValueOnce(Object.assign(new Error("changed"), { status: 409 }));
    renderWithQueryClient(<DjSongsSection event={EVENT} />);
    await screen.findByText("Juno Park - Neon Harbor");
    pick("JnJ", "Novice");
    fireEvent.change(screen.getByLabelText("Or paste the songs"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Read songs" }));
    fireEvent.click(await screen.findByRole("button", { name: "Review changes" }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply changes" }));
    await waitFor(() =>
      expect(apiPost.mock.calls.filter(([p]) => String(p).endsWith("/import/preview"))).toHaveLength(2)
    );
  });

  it("edits, removes and adds songs by hand", async () => {
    apiPatch.mockResolvedValue(song({ title: "Neon Harbour" }));
    apiDel.mockResolvedValue({ deleted: true });
    apiPost.mockResolvedValue(song({ id: "s3", title: "Fade" }));
    renderWithQueryClient(<DjSongsSection event={EVENT} />);
    await screen.findByText("Juno Park - Neon Harbor");

    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    fireEvent.change(screen.getByDisplayValue("Neon Harbor"), { target: { value: "Neon Harbour" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/s1", {
        title: "Neon Harbour",
        artist: "Juno Park",
        remix: "",
      })
    );

    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    await waitFor(() => expect(apiDel).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/s2"));

    fireEvent.change(screen.getByLabelText("Song title"), { target: { value: "Fade" } });
    fireEvent.change(screen.getByLabelText("Song artist"), { target: { value: "Kit Marlowe" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs", {
        division: "Novice JnJ",
        level: "Novice",
        contest_type: "JnJ",
        title: "Fade",
        artist: "Kit Marlowe",
      })
    );
  });
});

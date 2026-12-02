// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fx } from "@/test/fixtures";

const { apiGet, apiPost, apiPatch, apiDel, apiClient, toastError, toastSuccess, upload } = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  const patch = vi.fn();
  const del = vi.fn();
  return {
    apiGet: get,
    apiPost: post,
    apiPatch: patch,
    apiDel: del,
    apiClient: { get, post, patch, put: vi.fn(), del, postForm: vi.fn() },
    toastError: vi.fn(),
    toastSuccess: vi.fn(),
    upload: vi.fn(),
  };
});
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));
vi.mock("sonner", () => ({ toast: { error: toastError, success: toastSuccess } }));
vi.mock("@clerk/clerk-react", () => ({ useAuth: () => ({ getToken: vi.fn() }) }));
vi.mock("@/hooks/useChunkedUpload", () => ({
  useChunkedUpload: () => ({
    progress: { stage: "idle", progress: 0, bytesSent: 0, retry: null },
    interrupted: null,
    upload,
    clearInterrupted: vi.fn(),
  }),
}));
const me = vi.hoisted(() => ({
  isAdmin: false,
  eventRoles: [] as { event_id: string; role: string }[],
}));
vi.mock("@/hooks/useAuthMe", () => ({
  useAuthMe: () => ({ isAdmin: me.isAdmin, eventRoles: me.eventRoles }),
}));

import EventFxSection from "./EventFxSection";
import { renderWithQueryClient } from "@/test/render";

const event = fx.event({ id: "ev-1", name: "Fall Fling" });
const onEvent = [
  fx.eventFx({ id: "efx-1", fx_song_id: "fx-1", title: "Air Horn", category_name: "Stingers" }),
  fx.eventFx({
    id: "efx-2", fx_song_id: "fx-2", title: "Rewind", category_name: "Stingers",
    copied: false, folder_url: null, in_pool: false, added_by_name: "",
  }),
  fx.eventFx({
    id: "efx-3", fx_song_id: "fx-3", title: "Walk On", category_name: null,
    folder_url: "https://drive.google.com/drive/folders/f-none", in_pool: false, event_only: true,
  }),
];
const categories = [fx.fxCategory({ id: "cat-1", name: "Stingers" })];
const pool = [
  fx.fxSong({ id: "fx-1", title: "Air Horn" }),
  fx.fxSong({ id: "fx-4", title: "Siren", category_id: "cat-2", category_name: "Bumpers" }),
];

function render() {
  return renderWithQueryClient(
    <MemoryRouter>
      <EventFxSection event={event} />
    </MemoryRouter>
  );
}

function routes(
  eventFx: unknown = onEvent,
  songs: unknown = pool,
  cats: unknown = categories,
  ownCats: unknown = []
) {
  const answer = (v: unknown) => (v instanceof Error ? Promise.reject(v) : Promise.resolve(v));
  apiGet.mockImplementation((p: string) => {
    if (p === "/v1/events/ev-1/fx") return answer(eventFx);
    if (p === "/v1/fx/songs") return answer(songs);
    if (p === "/v1/fx/categories") return answer(cats);
    if (p === "/v1/events/ev-1/fx/categories") return answer(ownCats);
    if (p === "/v1/events/ev-1/drive-folder/fx") {
      return answer({ folder_id: "f-fx", url: "https://drive.google.com/drive/folders/f-fx" });
    }
    return Promise.resolve([]);
  });
}

beforeEach(() => {
  for (const fn of [apiGet, apiPost, apiPatch, apiDel, toastError, toastSuccess, upload]) fn.mockReset();
  me.isAdmin = false;
  me.eventRoles = [{ event_id: "ev-1", role: "dj" }];
  routes();
});

describe("EventFxSection", () => {
  it("shows a DJ the event's FX by category, with folder links and nothing to change", async () => {
    render();
    expect(await screen.findByText("Air Horn")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Stingers" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Uncategorized" })).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: /Open in Drive/ });
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "https://drive.google.com/drive/folders/f-stingers",
      "https://drive.google.com/drive/folders/f-none",
    ]);
    expect(screen.getByText("Adding to Drive")).toBeInTheDocument();
    // Where each came from, and who added it, are for those who change the list.
    expect(screen.queryByText("Removed from pool")).toBeNull();
    expect(screen.queryByText("This event only")).toBeNull();
    expect(screen.queryByText(/Added by/)).toBeNull();
    // The whole FX folder, once a copy is in it.
    expect(await screen.findByRole("link", { name: /Open all FX in Drive/ })).toHaveAttribute(
      "href",
      "https://drive.google.com/drive/folders/f-fx"
    );
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.queryByText("Add from the FX pool")).toBeNull();
    expect(screen.queryByText("Upload for this event only")).toBeNull();
    expect(apiGet).not.toHaveBeenCalledWith("/v1/fx/songs", expect.anything());
  });

  it("shows a coordinator no Drive links, and asks Drive for none", async () => {
    me.eventRoles = [{ event_id: "ev-1", role: "coordinator" }];
    render();
    expect(await screen.findByText("Air Horn")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Open all FX in Drive/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /Open in Drive/ })).toBeNull();
    expect(apiGet).not.toHaveBeenCalledWith("/v1/events/ev-1/drive-folder/fx", expect.anything());
  });

  it("says when the event has no FX", async () => {
    routes([]);
    render();
    expect(await screen.findByText("No FX on this event yet.")).toBeInTheDocument();
  });

  it("shows a load failure with a retry", async () => {
    routes(new Error("boom"));
    render();
    expect(await screen.findByText(/Couldn't load the event's FX: boom/)).toBeInTheDocument();
    routes([]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No FX on this event yet.")).toBeInTheDocument();
  });

  describe("for its event manager", () => {
    beforeEach(() => {
      me.eventRoles = [{ event_id: "ev-1", role: "event-manager" }];
    });

    it("sees where each song came from and who added it", async () => {
      render();
      expect(await screen.findByText("Removed from pool")).toBeInTheDocument();
      expect(screen.getByText("This event only")).toBeInTheDocument();
      expect(screen.getByText("Added by someone")).toBeInTheDocument();
    });

    it("adds a pool song not yet on the event", async () => {
      apiPost.mockResolvedValue(fx.eventFx({ id: "efx-9", fx_song_id: "fx-4", title: "Siren" }));
      render();
      const siren = await screen.findByText("Siren");
      // Air Horn is on the event already: listed there, not offered again.
      expect(screen.getAllByText("Air Horn")).toHaveLength(1);
      fireEvent.click(within(siren.closest("li")!).getByRole("button", { name: "Add" }));
      await waitFor(() => expect(apiPost).toHaveBeenCalledWith("/v1/events/ev-1/fx", { fx_song_id: "fx-4" }));
      expect(toastSuccess).toHaveBeenCalledWith('Added "Siren" to Fall Fling');
    });

    it("reports a failed add", async () => {
      apiPost.mockRejectedValue(new Error("nope"));
      render();
      const siren = await screen.findByText("Siren");
      fireEvent.click(within(siren.closest("li")!).getByRole("button", { name: "Add" }));
      await waitFor(() => expect(toastError).toHaveBeenCalledWith("nope"));
    });

    it("removes a song from the event, and reports a failure", async () => {
      apiDel.mockResolvedValueOnce({ deleted: true });
      render();
      const [first] = await screen.findAllByRole("button", { name: "Remove" });
      fireEvent.click(first);
      await waitFor(() => expect(apiDel).toHaveBeenCalledWith("/v1/events/ev-1/fx/efx-1"));
      expect(toastSuccess).toHaveBeenCalledWith('Removed "Air Horn" from Fall Fling');

      apiDel.mockRejectedValueOnce("no");
      fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
      await waitFor(() => expect(toastError).toHaveBeenCalledWith("Remove failed"));
    });

    it("says when everything in the pool is on the event", async () => {
      routes(onEvent, [pool[0]]);
      render();
      expect(await screen.findByText("Everything in the pool is on this event.")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "FX pool" })).toHaveAttribute("href", "/fx");
    });

    it("uploads a song for this event only, then refreshes the event's FX", async () => {
      upload.mockResolvedValue(undefined);
      render();
      const file = new File([new Uint8Array(10)], "Team Intro.mp3", { type: "audio/mpeg" });
      fireEvent.change(await screen.findByLabelText("Audio file"), { target: { files: [file] } });
      fireEvent.change(screen.getByLabelText("Category"), { target: { value: "cat-1" } });
      fireEvent.click(screen.getByRole("button", { name: "Upload" }));
      await waitFor(() => expect(upload).toHaveBeenCalled());
      const [options] = upload.mock.calls[0];
      expect(options.endpoint.path(options.params)).toBe("/v1/events/ev-1/fx/upload/chunk");
      expect(options.buildFormFields()).toEqual({ title: "Team Intro", category_id: "cat-1" });
      await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Added "Team Intro" to Fall Fling'));
    });

    it("shows a categories load failure with a retry", async () => {
      routes(onEvent, pool, new Error("cats down"));
      render();
      expect(await screen.findByText(/Couldn't load the FX categories: cats down/)).toBeInTheDocument();
      routes();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByLabelText("Audio file")).toBeInTheDocument();
    });

    it("keeps the event's own categories, and offers them for its uploads", async () => {
      const spotlight = fx.fxCategory({ id: "own-1", name: "Post spotlight jingle", event_id: "ev-1" });
      const short = fx.fxCategory({ id: "own-2", name: "Short", parent_id: "own-1", event_id: "ev-1" });
      routes(onEvent, pool, categories, [spotlight, short]);
      apiPost.mockResolvedValue(fx.fxCategory({ id: "own-3", name: "Long", parent_id: "own-1", event_id: "ev-1" }));
      apiPatch.mockResolvedValue(spotlight);
      apiDel.mockResolvedValue({ deleted: true });
      render();
      expect(await screen.findByText("This event's categories")).toBeInTheDocument();
      const category = screen.getByLabelText("Category");
      expect(within(category).getByRole("group", { name: "This event only" })).toBeInTheDocument();
      expect(within(category).getByRole("option", { name: "Post spotlight jingle › Short" })).toBeInTheDocument();

      fireEvent.change(screen.getByLabelText("New category"), { target: { value: "Long" } });
      fireEvent.change(screen.getByLabelText("Under"), { target: { value: "own-1" } });
      const addCategory = () =>
        fireEvent.click(within(screen.getByLabelText("New category").closest("form")!).getByRole("button", { name: "Add" }));
      addCategory();
      await waitFor(() =>
        expect(apiPost).toHaveBeenCalledWith("/v1/events/ev-1/fx/categories", { name: "Long", parent_id: "own-1" })
      );
      fireEvent.change(screen.getByLabelText("New category"), { target: { value: "Bow" } });
      fireEvent.change(screen.getByLabelText("Under"), { target: { value: "" } });
      addCategory();
      await waitFor(() => expect(apiPost).toHaveBeenLastCalledWith("/v1/events/ev-1/fx/categories", { name: "Bow" }));

      fireEvent.click(screen.getAllByRole("button", { name: "Rename" })[0]);
      fireEvent.change(screen.getByLabelText("New name for Post spotlight jingle"), { target: { value: "Jingle" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() =>
        expect(apiPatch).toHaveBeenCalledWith("/v1/events/ev-1/fx/categories/own-1", { name: "Jingle" })
      );
      const deletes = screen.getAllByRole("button", { name: "Delete" });
      fireEvent.click(deletes[deletes.length - 1]);
      await waitFor(() => expect(apiDel).toHaveBeenCalledWith("/v1/events/ev-1/fx/categories/own-2"));
    });

    it("shows a pool load failure with a retry", async () => {
      routes(onEvent, new Error("pool down"));
      render();
      expect(await screen.findByText(/Couldn't load the FX pool: pool down/)).toBeInTheDocument();
      routes(onEvent, pool);
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText("Siren")).toBeInTheDocument();
    });
  });

  it("lets an admin change any event's FX", async () => {
    me.isAdmin = true;
    me.eventRoles = [];
    render();
    expect(await screen.findByText("Add from the FX pool")).toBeInTheDocument();
    expect(await screen.findAllByRole("button", { name: "Remove" })).toHaveLength(3);
  });
});

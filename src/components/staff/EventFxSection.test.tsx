// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fx } from "@/test/fixtures";

const { apiGet, apiPost, apiDel, apiClient, toastError, toastSuccess } = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  const del = vi.fn();
  return {
    apiGet: get,
    apiPost: post,
    apiDel: del,
    apiClient: { get, post, patch: vi.fn(), put: vi.fn(), del, postForm: vi.fn() },
    toastError: vi.fn(),
    toastSuccess: vi.fn(),
  };
});
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));
vi.mock("sonner", () => ({ toast: { error: toastError, success: toastSuccess } }));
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
    folder_url: "https://drive.google.com/drive/folders/f-none",
  }),
];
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

function routes(eventFx: unknown = onEvent, songs: unknown = pool) {
  apiGet.mockImplementation((p: string) => {
    if (p === "/v1/events/ev-1/fx") return eventFx instanceof Error ? Promise.reject(eventFx) : Promise.resolve(eventFx);
    if (p === "/v1/fx/songs") return songs instanceof Error ? Promise.reject(songs) : Promise.resolve(songs);
    return Promise.resolve([]);
  });
}

beforeEach(() => {
  for (const fn of [apiGet, apiPost, apiDel, toastError, toastSuccess]) fn.mockReset();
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
    expect(screen.getByText("Removed from pool")).toBeInTheDocument();
    expect(screen.getByText("Added by someone")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.queryByText("Add from the FX pool")).toBeNull();
    expect(apiGet).not.toHaveBeenCalledWith("/v1/fx/songs", expect.anything());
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

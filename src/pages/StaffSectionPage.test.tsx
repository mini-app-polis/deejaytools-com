// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { endpoints } from "@/api/endpoints";
import { queryKey } from "@/api/queryKeys";
import type { ApiEvent } from "@/schemas";
import { fx } from "@/test/fixtures";

const { apiGet, apiClient, auth } = vi.hoisted(() => {
  const get = vi.fn();
  return {
    apiGet: get,
    apiClient: { get, post: vi.fn(), patch: vi.fn(), put: vi.fn(), del: vi.fn(), postForm: vi.fn() },
    auth: {
      isAdmin: false,
      eventRoles: [] as { event_id: string; role: "coordinator" | "dj" | "event-manager" }[],
    },
  };
});
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/useAuthMe", () => ({
  useAuthMe: () => ({
    me: { id: "u1" },
    loading: false,
    error: null,
    reload: vi.fn(),
    isAdmin: auth.isAdmin,
    eventRoles: auth.eventRoles,
  }),
}));

import StaffSectionPage from "./StaffSectionPage";
import { renderWithQueryClient } from "@/test/render";

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + search}</output>;
}

const where = () => screen.getByTestId("where").textContent;

function renderPage(path: string) {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<p>Home</p>} />
        <Route path="/staff/:section" element={<StaffSectionPage />} />
      </Routes>
      <Where />
    </MemoryRouter>
  );
}

beforeEach(() => {
  auth.isAdmin = false;
  auth.eventRoles = [
    { event_id: "ev-1", role: "coordinator" },
    { event_id: "ev-2", role: "dj" },
  ];
  apiGet.mockReset();
  apiGet.mockImplementation((path: string) => {
    if (path === "/v1/events") {
      return Promise.resolve([
        fx.event({ id: "ev-1", name: "Spring Swing", start_date: "2026-12-01", end_date: "2026-12-03" }),
        fx.event({ id: "ev-2", name: "Fall Fling", start_date: "2026-11-19", end_date: "2026-11-21" }),
        fx.event({ id: "ev-old", name: "Old Swing", status: "completed", start_date: "2025-03-01", end_date: "2025-03-02" }),
        fx.event({ id: "ev-3", name: "Winter Ball", start_date: "2026-11-01", end_date: "2026-11-02" }),
      ]);
    }
    const m = /^\/v1\/events\/([^/]+)\/song-submissions$/.exec(path);
    if (m) {
      return Promise.resolve([
        fx.adminEventSongSubmission({ id: `sub-${m[1]}`, partnership_label: `Pair at ${m[1]}`, song_label: "x.mp3" }),
      ]);
    }
    if (path.includes("/dj-songs/")) return Promise.resolve([]);
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });
});

describe("StaffSectionPage", () => {
  it("opens on the soonest of the caller's events, never one they have no role on", async () => {
    renderPage("/staff/submissions");
    expect(await screen.findByRole("heading", { name: "Submissions" })).toBeInTheDocument();
    expect(await screen.findByText("Pair at ev-2")).toBeInTheDocument();
    expect(screen.getByText("DJ")).toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalledWith("/v1/events/ev-3/song-submissions");
  });

  it("opens the event in the URL when the caller may open this page on it", async () => {
    renderPage("/staff/submissions?event=ev-1");
    expect(await screen.findByText("Pair at ev-1")).toBeInTheDocument();
    expect(screen.getByText("Coordinator")).toBeInTheDocument();
  });

  it("puts the event it opens on in the URL, by its readable slug", async () => {
    renderPage("/staff/submissions");
    expect(await screen.findByText("Pair at ev-2")).toBeInTheDocument();
    await waitFor(() => expect(where()).toBe("/staff/submissions?event=fall-fling-2026"));
    expect(screen.queryByText(/The event in this link/)).toBeNull();
  });

  it("opens the event a slug names, with the filter beside it", async () => {
    renderPage("/staff/submissions?event=spring-swing-2026&division=Classic");
    expect(await screen.findByText("Pair at ev-1")).toBeInTheDocument();
    expect(where()).toBe("/staff/submissions?event=spring-swing-2026&division=Classic");
  });

  it("stays on the event when it is renamed, and moves the URL to its new slug", async () => {
    const { queryClient } = renderPage("/staff/submissions?event=spring-swing-2026");
    expect(await screen.findByText("Pair at ev-1")).toBeInTheDocument();
    act(() => {
      queryClient.setQueryData<ApiEvent[]>(queryKey(endpoints.events.list), (list) =>
        list?.map((e) => (e.id === "ev-1" ? { ...e, name: "April Swing" } : e))
      );
    });
    await waitFor(() => expect(where()).toBe("/staff/submissions?event=april-swing-2026"));
    expect(screen.getByText("Pair at ev-1")).toBeInTheDocument();
    expect(screen.queryByText(/The event in this link/)).toBeNull();
    expect(apiGet).not.toHaveBeenCalledWith("/v1/events/ev-2/song-submissions");
  });

  it("opens a past event a Music Reporting link names, and leaves it when past events are hidden", async () => {
    auth.eventRoles = [
      { event_id: "ev-1", role: "dj" },
      { event_id: "ev-old", role: "dj" },
    ];
    renderPage("/staff/dj-songs?event=old-swing-2025");
    const past = await screen.findByRole("checkbox", { name: "Show past events" });
    await waitFor(() => expect(past).toBeChecked());
    expect(screen.getByRole("combobox", { name: "Event" })).toHaveTextContent("Old Swing");
    fireEvent.click(past);
    await waitFor(() => expect(where()).toBe("/staff/dj-songs?event=spring-swing-2026"));
    expect(past).not.toBeChecked();
  });

  it("says so when the caller has no role on the event in the URL, and shows one of theirs", async () => {
    renderPage("/staff/submissions?event=ev-3");
    expect(await screen.findByText("Pair at ev-2")).toBeInTheDocument();
    expect(screen.getByText(/The event in this link isn.t one you can open/)).toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalledWith("/v1/events/ev-3/song-submissions");
  });

  it("offers a page only on events whose role has it", async () => {
    auth.eventRoles = [{ event_id: "ev-1", role: "coordinator" }];
    renderPage("/staff/queue");
    expect(await screen.findByText("Home")).toBeInTheDocument();
  });

  it("sends an unknown page home", async () => {
    renderPage("/staff/nope");
    expect(await screen.findByText("Home")).toBeInTheDocument();
  });

  it("lets an admin open the page on any event", async () => {
    auth.isAdmin = true;
    auth.eventRoles = [];
    renderPage("/staff/submissions?event=ev-3");
    expect(await screen.findByText("Pair at ev-3")).toBeInTheDocument();
  });
});

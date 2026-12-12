// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fx } from "@/test/fixtures";

const { apiGet, apiPost, apiPatch, apiPut, apiDel, apiClient } = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  const patch = vi.fn();
  const put = vi.fn();
  const del = vi.fn();
  return {
    apiGet: get,
    apiPost: post,
    apiPatch: patch,
    apiPut: put,
    apiDel: del,
    apiClient: { get, post, patch, put, del, postForm: vi.fn() },
  };
});
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@clerk/clerk-react", () => ({ useAuth: () => ({ getToken: vi.fn() }) }));

import DjPortalPage from "./DjPortalPage";
import { renderWithQueryClient } from "@/test/render";

const NOW = Date.now();
const liveSession = fx.session({
  id: "s-1", event_id: "ev-1", status: "in_progress", event_timezone: "America/Chicago",
  checkin_opens_at: NOW - 3_600_000, floor_trial_starts_at: NOW - 60_000, floor_trial_ends_at: NOW + 3_600_000,
  divisions: [{ id: "d-1", division_name: "Classic", is_priority: true, sort_order: 0, priority_run_limit: 2 }],
});

function routeGet(path: string): Promise<unknown> {
  if (path === "/v1/events/ev-1") return Promise.resolve(fx.event({ id: "ev-1", name: "Fall Fling" }));
  if (path === "/v1/sessions?event_id=ev-1") return Promise.resolve([liveSession]);
  if (path === "/v1/queue/s-1/active/staff") return Promise.resolve([fx.queueEntry({ queueEntryId: "qe-1", entityLabel: "Ada & Bob" })]);
  if (path === "/v1/queue/s-1/priority") return Promise.resolve([]);
  if (path === "/v1/queue/s-1/non-priority") return Promise.resolve([]);
  if (path.startsWith("/v1/runs?")) {
    return Promise.resolve([fx.run({ id: "r-1", entity_label: "Cy & Di", division_name: "Classic" })]);
  }
  if (path.startsWith("/v1/events/ev-1/people?q=")) {
    return Promise.resolve([fx.eventPerson({ user_id: "user_42", display_name: "Ada Lovelace", email_masked: "a•••@example.com" })]);
  }
  if (path === "/v1/events/ev-1/people/user_42/partners") {
    return Promise.resolve([fx.partner({ id: "p-1", first_name: "Bob", last_name: "Byron" })]);
  }
  if (path === "/v1/events/ev-1/registrations") return Promise.resolve([]);
  if (path === "/v1/events/ev-1/song-submissions") {
    return Promise.resolve([
      fx.adminEventSongSubmission({ id: "sub-1", song_id: "song-9", owner_user_id: "user_42", division: "Classic", partnership_label: "Ada & Bob" }),
    ]);
  }
  return Promise.reject(new Error(`unexpected GET ${path}`));
}

function renderAt(section: string) {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[`/events/ev-1/dj/${section}`]}>
      <Routes>
        <Route path="/events/:eventId/dj" element={<DjPortalPage />} />
        <Route path="/events/:eventId/dj/:section" element={<DjPortalPage />} />
      </Routes>
    </MemoryRouter>
  );
}

/** Every path the portal called, on any method. */
function allPaths(): string[] {
  return [apiGet, apiPost, apiPatch, apiPut, apiDel].flatMap((fn) => fn.mock.calls.map(([p]) => String(p)));
}

beforeEach(() => {
  for (const fn of [apiGet, apiPost, apiPatch, apiPut, apiDel]) fn.mockReset();
  apiGet.mockImplementation(routeGet);
});

describe("DjPortalPage", () => {
  it("lands on Music from the bare portal URL and shows the DJ sections, none of the floor trials", async () => {
    apiGet.mockImplementation((path: string) =>
      path === "/v1/events/ev-1/fx" ? Promise.resolve([]) : routeGet(path)
    );
    renderWithQueryClient(
      <MemoryRouter initialEntries={["/events/ev-1/dj"]}>
        <Routes>
          <Route path="/events/:eventId/dj" element={<DjPortalPage />} />
          <Route path="/events/:eventId/dj/:section" element={<DjPortalPage />} />
        </Routes>
      </MemoryRouter>
    );
    const nav = await screen.findByRole("navigation", { name: "DJ sections" });
    for (const label of ["Music", "My DJ songs", "Registrations", "Submissions"]) {
      expect(within(nav).getByRole("link", { name: label })).toBeInTheDocument();
    }
    expect(within(nav).getByRole("link", { name: "Music" })).toHaveAttribute("aria-current", "page");
    // The floor trials are Routines': no queue, sessions, runs or acting for a dancer.
    for (const label of ["Live queue", "Sessions", "Run history", "Check in for", "Upload for", "Staff", "Event", "All DJ songs"]) {
      expect(within(nav).queryByRole("link", { name: label })).toBeNull();
    }
    expect(await screen.findByText("Event music in Google Drive")).toBeInTheDocument();
    // A DJ holds no queue or runs scope: the portal never asks for either.
    expect(allPaths().some((p) => p.startsWith("/v1/queue") || p.startsWith("/v1/runs"))).toBe(false);
  });

  it("sends a floor-trial section's old URL to the DJ's first section, without calling the queue", async () => {
    apiGet.mockImplementation((path: string) =>
      path === "/v1/events/ev-1/fx" ? Promise.resolve([]) : routeGet(path)
    );
    renderAt("queue");
    const nav = await screen.findByRole("navigation", { name: "DJ sections" });
    await waitFor(() => expect(within(nav).getByRole("link", { name: "Music" })).toHaveAttribute("aria-current", "page"));
    expect(allPaths().some((p) => p.startsWith("/v1/queue") || p.startsWith("/v1/runs"))).toBe(false);
  });

  it("shows the registration list without letting the DJ change it", async () => {
    renderAt("registrations");
    expect(await screen.findByText(/coordinator or event manager imports it/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Import/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it.each(["drive", "fx"])("sends the old %s section to Music, with the Drive folder and the FX", async (old) => {
    apiGet.mockImplementation((path: string) =>
      path === "/v1/events/ev-1/fx" ? Promise.resolve([]) : routeGet(path)
    );
    renderAt(old);
    expect(await screen.findByText("Event music in Google Drive")).toBeInTheDocument();
    expect(await screen.findByText("No FX on this event yet.")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "DJ sections" });
    expect(within(nav).getByRole("link", { name: "Music" })).toHaveAttribute("aria-current", "page");
  });

  it("links straight to the event's Drive folder once it is shared", async () => {
    const url = "https://drive.google.com/drive/folders/folder_1";
    apiGet.mockImplementation((path: string) =>
      path === "/v1/events/ev-1/drive-folder" ? Promise.resolve({ folder_id: "folder_1", url }) : routeGet(path)
    );
    renderAt("music");
    expect(await screen.findByRole("link", { name: /Open the event's folder/ })).toHaveAttribute("href", url);
    expect(screen.queryByRole("link", { name: /Open Shared with me/ })).toBeNull();
    expect(apiGet).toHaveBeenCalledWith("/v1/events/ev-1/drive-folder");
    // The season year is not shown to event staff.
    expect(screen.queryByText(/season/i)).toBeNull();
  });

  it("lists each division's folder, to open and download in Drive", async () => {
    const url = "https://drive.google.com/drive/folders/folder_1";
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events/ev-1/drive-folder") return Promise.resolve({ folder_id: "folder_1", url });
      if (path === "/v1/events/ev-1/drive-folder/divisions") {
        return Promise.resolve([
          { name: "Classic", folder_id: "f_c", url: "https://drive.google.com/drive/folders/f_c" },
          { name: "Masters", folder_id: "f_m", url: "https://drive.google.com/drive/folders/f_m" },
        ]);
      }
      return routeGet(path);
    });
    renderAt("music");
    expect(await screen.findByRole("link", { name: /Classic/ })).toHaveAttribute(
      "href",
      "https://drive.google.com/drive/folders/f_c"
    );
    expect(screen.getByRole("link", { name: /Masters/ })).toHaveAttribute("href", "https://drive.google.com/drive/folders/f_m");
    expect(screen.getByText(/choose Download from the folder.s menu/)).toBeInTheDocument();
  });

  it("keeps the event folder link when the division folders cannot be listed", async () => {
    const url = "https://drive.google.com/drive/folders/folder_1";
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events/ev-1/drive-folder") return Promise.resolve({ folder_id: "folder_1", url });
      if (path === "/v1/events/ev-1/drive-folder/divisions") return Promise.reject(new Error("Google Drive did not answer"));
      return routeGet(path);
    });
    renderAt("music");
    expect(await screen.findByText(/Couldn.t list the division folders just now/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open the event's folder/ })).toHaveAttribute("href", url);
  });

  it("points to Shared with me while the folder is not shared yet", async () => {
    apiGet.mockImplementation((path: string) =>
      path === "/v1/events/ev-1/drive-folder" ? Promise.resolve({ folder_id: null, url: null }) : routeGet(path)
    );
    renderAt("music");
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith("/v1/events/ev-1/drive-folder"));
    expect(await screen.findByRole("link", { name: /Open Shared with me/ })).toHaveAttribute(
      "href",
      "https://drive.google.com/drive/shared-with-me"
    );
    expect(screen.getByText(/can take a few minutes to appear/)).toBeInTheDocument();
    expect(screen.queryByText(/season/i)).toBeNull();
  });

  it("points to Shared with me when the folder cannot be read", async () => {
    renderAt("music");
    // routeGet refuses the drive-folder path, as a denied or failed call would.
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith("/v1/events/ev-1/drive-folder"));
    expect(await screen.findByRole("link", { name: /Open Shared with me/ })).toHaveAttribute(
      "href",
      "https://drive.google.com/drive/shared-with-me"
    );
    expect(screen.queryByRole("link", { name: /Open the event's folder/ })).toBeNull();
  });
});

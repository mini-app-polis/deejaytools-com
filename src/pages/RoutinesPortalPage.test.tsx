// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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

import RoutinesPortalPage from "./RoutinesPortalPage";
import { renderWithQueryClient } from "@/test/render";

const NOW = Date.now();
const liveSession = fx.session({
  id: "s-1", event_id: "ev-1", status: "in_progress", event_timezone: "America/Chicago",
  checkin_opens_at: NOW - 3_600_000, floor_trial_starts_at: NOW - 60_000, floor_trial_ends_at: NOW + 3_600_000,
  divisions: [{ id: "d-1", division_name: "Classic", state: "priority", sort_order: 0, priority_run_limit: 2 }],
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
    <MemoryRouter initialEntries={[`/events/ev-1/routines/${section}`]}>
      <Routes>
        <Route path="/events/:eventId/routines" element={<RoutinesPortalPage />} />
        <Route path="/events/:eventId/routines/:section" element={<RoutinesPortalPage />} />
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

describe("RoutinesPortalPage", () => {
  it("lands on the live queue from the bare portal URL and shows the Routines sections", async () => {
    renderWithQueryClient(
      <MemoryRouter initialEntries={["/events/ev-1/routines"]}>
        <Routes>
          <Route path="/events/:eventId/routines" element={<RoutinesPortalPage />} />
          <Route path="/events/:eventId/routines/:section" element={<RoutinesPortalPage />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByText("Fall Fling")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Routines sections" });
    for (const label of ["Live queue", "Sessions", "Run history", "Check in for", "Upload for", "Registrations", "Submissions", "Music"]) {
      expect(within(nav).getByRole("link", { name: label })).toBeInTheDocument();
    }
    // Routines runs the floor trials: no Music Reporting, event editing or staff list.
    expect(within(nav).queryByRole("link", { name: "My DJ songs" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Staff" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Event" })).toBeNull();
    expect(await screen.findByText("Ada & Bob")).toBeInTheDocument();
  });

  it("runs the live queue's actions through the queue routes", async () => {
    apiPost.mockResolvedValue({ completed: true });
    renderAt("queue");
    expect(await screen.findByText("Ada & Bob")).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledWith("/v1/queue/s-1/priority");
    fireEvent.click(screen.getByRole("button", { name: "Run complete" }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith("/v1/queue/complete", { queueEntryId: "qe-1" }));
    apiPost.mockResolvedValue({ withdrawn: true });
    await waitFor(() => expect(screen.getByRole("button", { name: "Withdraw" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith("/v1/queue/withdraw", { queueEntryId: "qe-1" }));
    expect(allPaths().some((p) => p.startsWith("/v1/admin"))).toBe(false);
  });

  it("shows the event's sessions without letting Routines change them", async () => {
    renderAt("sessions");
    expect(await screen.findByText(/event manager sets up and changes/i)).toBeInTheDocument();
    for (const name of ["New session", "Edit", "Delete"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(screen.queryByRole("combobox", { name: /^Status of/ })).toBeNull();
    expect(apiPost).not.toHaveBeenCalled();
    expect(apiPatch).not.toHaveBeenCalled();
    expect(apiDel).not.toHaveBeenCalled();
  });

  it("shows the registration list without letting Routines change it", async () => {
    renderAt("registrations");
    expect(await screen.findByText(/coordinator or event manager imports it/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Import/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("reads run history filtered to this event, never unfiltered", async () => {
    renderAt("runs");
    expect(await screen.findByText("Cy & Di")).toBeInTheDocument();
    const runCalls = apiGet.mock.calls.map(([p]) => String(p)).filter((p) => p.startsWith("/v1/runs"));
    expect(runCalls.length).toBeGreaterThan(0);
    for (const p of runCalls) expect(p).toMatch(/[?&](event_id=ev-1|session_id=)/);
  });

  it("checks a dancer in on their behalf", async () => {
    apiPost.mockResolvedValue(fx.checkinCreated({ sessionId: "s-1" }));
    renderAt("checkin-for");
    // The dancer is the picked song's owner: there is nobody to pick or type.
    expect(screen.queryByRole("combobox", { name: "Dancer" })).toBeNull();
    fireEvent.click(await screen.findByRole("radio", { name: /^Ada & Bob/ }));
    // Pick the one open session (its title is a date and time).
    const session = within(screen.getByRole("radiogroup", { name: "Session" })).getAllByRole("radio")[0]!;
    fireEvent.click(session);
    fireEvent.click(screen.getByRole("radio", { name: "Classic" }));
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/checkins", {
        sessionId: "s-1",
        songId: "song-9",
        divisionName: "Classic",
        on_behalf_of_user_id: "user_42",
      })
    );
    expect(allPaths().some((p) => p.startsWith("/v1/admin"))).toBe(false);
  });

  it("says why a not-eligible division's dancer cannot be checked in to the session", async () => {
    const closed = fx.session({
      ...liveSession,
      divisions: [{ id: "d-1", division_name: "Classic", state: "not_eligible", sort_order: 0, priority_run_limit: 0 }],
    });
    apiGet.mockImplementation((path: string) =>
      path === "/v1/sessions?event_id=ev-1" ? Promise.resolve([closed]) : routeGet(path)
    );
    renderAt("checkin-for");
    fireEvent.click(await screen.findByRole("radio", { name: /^Ada & Bob/ }));
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Session" })).getAllByRole("radio")[0]!);
    fireEvent.click(screen.getByRole("radio", { name: "Classic" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Classic is not eligible for .*: its dancers cannot check in to this session\.$/);
    expect(screen.getByRole("button", { name: "Check in" })).toBeDisabled();
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("picks the dancer before showing the upload form", async () => {
    renderAt("upload-for");
    fireEvent.change(await screen.findByRole("combobox", { name: "Dancer" }), { target: { value: "ada" } });
    fireEvent.click(await screen.findByRole("option", { name: /^Ada Lovelace/ }));
    expect(apiGet).toHaveBeenCalledWith("/v1/events/ev-1/people?q=ada");
    expect(await screen.findByText("Upload for: Ada Lovelace")).toBeInTheDocument();
    expect(await screen.findByRole("radio", { name: "Bob Byron" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "No partner" })).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledWith("/v1/events/ev-1/people/user_42/partners");
    expect(allPaths().some((p) => p.startsWith("/v1/admin"))).toBe(false);
  });

  it.each(["drive", "fx"])("sends the old %s section to Music, with the Drive folder and the FX", async (old) => {
    apiGet.mockImplementation((path: string) =>
      path === "/v1/events/ev-1/fx" ? Promise.resolve([]) : routeGet(path)
    );
    renderAt(old);
    expect(await screen.findByText("Event music in Google Drive")).toBeInTheDocument();
    expect(await screen.findByText("No FX on this event yet.")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Routines sections" });
    expect(within(nav).getByRole("link", { name: "Music" })).toHaveAttribute("aria-current", "page");
  });
});

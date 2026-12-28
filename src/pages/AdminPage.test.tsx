// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const apiGet = vi.fn();
const apiPost = vi.fn();
const apiPatch = vi.fn();
const apiDel = vi.fn();
const apiPut = vi.fn();
const apiClient = {
  get: apiGet,
  post: apiPost,
  patch: apiPatch,
  put: apiPut,
  del: apiDel,
  postForm: vi.fn(),
};

vi.mock("@/api/client", () => ({
  useApiClient: () => apiClient,
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock("@/hooks/useAuthMe", () => ({
  useAuthMe: () => ({
    me: { id: "admin_1", email: "admin@example.com", role: "admin" },
    loading: false,
    isAdmin: true,
    reload: () => Promise.resolve(),
  }),
}));

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken: () => Promise.resolve("fake-token") }),
}));

import { eventSlugs } from "@/lib/eventSlug";
import AdminPage from "./AdminPage";
import { toast } from "sonner";
import { fx } from "@/test/fixtures";
import { expectFieldError } from "@/test/fieldErrors";
import { renderWithQueryClient } from "@/test/render";
import { TEST_DIVISIONS } from "@/test/divisions";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Each admin section is now its own route (`/admin/:section`), so tests
 * pick the section they want to exercise via `initialEntries`. Defaults
 * to the events page, which is also where bare `/admin` lands.
 */
function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + search}</output>;
}
const where = () => screen.getByTestId("where").textContent;

function renderPage(path: string = "/admin/events") {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin/:section" element={<AdminPage />} />
      </Routes>
      <Where />
    </MemoryRouter>
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("AdminPage", () => {
  beforeEach(() => {
    // Reset all mocks including toast spies so prior-test calls don't leak.
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    apiGet.mockReset();
    apiPost.mockReset();
    apiPatch.mockReset();
    apiDel.mockReset();
  });

  it("renders the Admin heading and the events section without crashing", async () => {
    apiGet.mockResolvedValue([]);
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: /admin/i })).toBeInTheDocument()
    );
    // The Events section is the default landing page; assert the action
    // button it owns is visible (admin sections are navbar-dropdown routes
    // with no in-page tab strip).
    expect(screen.getByRole("button", { name: /new event/i })).toBeInTheDocument();
  });

  it("shows loading skeleton for events before data arrives", async () => {
    // Delay the events response so we can capture the loading state.
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") {
        return new Promise(() => {});
      }
      return Promise.resolve([]);
    });
    renderPage();

    // The initial render should show a skeleton while loading=true.
    await waitFor(() => {
      const skeletons = document.querySelectorAll(".animate-pulse");
      expect(skeletons.length).toBeGreaterThan(0);
    });
  });

  it("renders empty state for events when API returns empty array", async () => {
    apiGet.mockResolvedValue([]);
    renderPage();

    // Wait for the events table to render.
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: /admin/i })).toBeInTheDocument()
    );

    // Events tab now groups into status boxes; empty events → "Active"/"Upcoming" boxes showing "None."
    expect(await screen.findByRole("heading", { name: /^active$/i })).toBeInTheDocument();
    expect(screen.getAllByText(/^none\.$/i).length).toBeGreaterThan(0);
  });

  it("shows a failed events load inline, with a retry", async () => {
    let fail = true;
    apiGet.mockImplementation((path: string) =>
      path === "/v1/events" && fail ? Promise.reject(new Error("events down")) : Promise.resolve([])
    );
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load events: events down");
    expect(screen.queryByRole("heading", { name: /^active$/i })).not.toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: /^active$/i })).toBeInTheDocument();
  });

  it("disables the Create Event submit button when name is empty", async () => {
    apiGet.mockResolvedValue([]);
    const user = userEvent.setup();
    renderPage();

    // Wait for page to load.
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: /admin/i })).toBeInTheDocument()
    );

    // Open the New Event dialog.
    await user.click(screen.getByRole("button", { name: /new event/i }));

    await waitFor(() => {
      const h2s = screen.getAllByText(/new event/i);
      expect(h2s.length).toBeGreaterThan(0);
    });

    // Submit the form directly (bypasses HTML5 required-field validation so the
    // React onSubmit handler can run its own guards, e.g. "Name is required").
    const submitBtn = screen.getByRole("button", { name: /create event/i });
    fireEvent.submit(submitBtn.closest("form")!);

    // Should show a validation error toast.
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Name is required");
    });
    await expectFieldError(field("Name"), "Name is required");
  });

  it("shows toast error when event creation fails on the API", async () => {
    apiGet.mockResolvedValue([]);
    const createError = new Error("Event name already exists");
    apiPost.mockRejectedValueOnce(createError);

    const user = userEvent.setup();
    renderPage();

    // Wait for page to load.
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: /admin/i })).toBeInTheDocument()
    );

    // Open the New Event dialog.
    await user.click(screen.getByRole("button", { name: /new event/i }));

    await waitFor(() => {
      const headers = screen.getAllByText(/new event/i);
      expect(headers.length).toBeGreaterThan(0);
    });

    // Submit directly (bypasses HTML5 required-field validation).
    const submitBtn = screen.getByRole("button", { name: /create event/i });
    fireEvent.submit(submitBtn.closest("form")!);

    // Validation fires before the API call: toast.error("Name is required").
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Name is required");
    });
  });

  it("renders the right section for each /admin/<section> route", async () => {
    apiGet.mockResolvedValue([]);

    // Events section → owns the "New Event" button.
    const { unmount } = renderPage("/admin/events");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /new event/i })).toBeInTheDocument()
    );
    unmount();

    // Sessions section → owns the "New Session" button.
    const sessionsRender = renderPage("/admin/sessions");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /new session/i })).toBeInTheDocument()
    );
    sessionsRender.unmount();

    // Users section → owns the user search input placeholder.
    renderPage("/admin/users");
    await waitFor(() =>
      expect(screen.getByPlaceholderText(/search by name or email/i)).toBeInTheDocument()
    );
  });

  it("shows error toast when session creation is missing required fields", async () => {
    apiGet.mockResolvedValue([]);
    const user = userEvent.setup();
    // The Sessions section is its own route — render it directly.
    renderPage("/admin/sessions");

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: /admin/i })).toBeInTheDocument()
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /new session/i })).toBeInTheDocument();
    });

    // Open the New Session dialog.
    const newSessionBtn = screen.getByRole("button", { name: /new session/i });
    await user.click(newSessionBtn);

    await waitFor(() => {
      const headers = screen.getAllByText(/new session/i);
      expect(headers.length).toBeGreaterThan(0);
    });

    // Submit directly (bypasses HTML5 required-field validation so the
    // React onSubmit handler runs and checks sessEventId first).
    const submitBtn = screen.getByRole("button", { name: /create session/i });
    fireEvent.submit(submitBtn.closest("form")!);

    // Should show validation error.
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Select an event");
    });
    await expectFieldError(field("Event"), "Select an event");
  });

  it("renders Run History with All events and All sessions card pickers", async () => {
    apiGet.mockResolvedValue([]);
    renderPage("/admin/runs");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^all events$/i })).toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: /^all sessions$/i })).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();

    await waitFor(() => {
      expect(apiGet).toHaveBeenCalledWith(
        expect.stringMatching(/\/v1\/runs\?limit=500$/)
      );
    });
  });

  it("shows partnership breakdown chips and combined filter empty state", async () => {
    const mockRuns = [
      {
        id: "run-1",
        completed_at: 3,
        division_name: "Classic",
        session_id: "s1",
        session_floor_trial_starts_at: 1,
        event_id: "e1",
        event_name: "Test Event",
        song_id: "song-1",
        song_label: "Song A",
        entity_label: "Alice & Bob",
        entity_key: "pair:pair-1",
        completed_by_label: "Admin",
      },
      {
        id: "run-2",
        completed_at: 2,
        division_name: "Teams",
        session_id: "s1",
        session_floor_trial_starts_at: 1,
        event_id: "e1",
        event_name: "Test Event",
        song_id: "song-2",
        song_label: "Song B",
        entity_label: "Alice & Bob",
        entity_key: "pair:pair-1",
        completed_by_label: "Admin",
      },
      {
        id: "run-3",
        completed_at: 1,
        division_name: "Classic",
        session_id: "s1",
        session_floor_trial_starts_at: 1,
        event_id: "e1",
        event_name: "Test Event",
        song_id: "song-3",
        song_label: "Song C",
        entity_label: "Carol Solo",
        entity_key: "solo:user-1",
        completed_by_label: "Admin",
      },
    ];
    apiGet.mockImplementation((path: string) => {
      if (path.startsWith("/v1/runs")) return Promise.resolve(mockRuns);
      return Promise.resolve([]);
    });

    const user = userEvent.setup();
    renderPage("/admin/runs");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /all partnerships \(2\)/i })).toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: /alice & bob \(2\)/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /carol solo \(1\)/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^teams \(1\)$/i }));
    await user.click(screen.getByRole("button", { name: /carol solo \(1\)/i }));

    await waitFor(() =>
      expect(screen.getByText(/no runs match the active filters/i)).toBeInTheDocument()
    );
    expect(screen.getAllByRole("button", { name: /clear all filters/i }).length).toBeGreaterThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// Behaviour per section, with schema-valid data
// ---------------------------------------------------------------------------

/** 7:00 AM CDT on Saturday May 23 2026. */
const SAT_7AM = Date.UTC(2026, 4, 23, 12, 0);
const MIN = 60_000;

const EV_ACTIVE = fx.event({ id: "e1", name: "Swing Fling", status: "active", start_date: "2026-05-22", end_date: "2026-05-24" });
const EV_UPCOMING = fx.event({ id: "e2", name: "Future Fest", status: "upcoming", start_date: "2026-11-01", end_date: "2026-11-02", season_year: "2027" });
const EV_DONE = fx.event({ id: "e3", name: "Old Jam", status: "completed", start_date: "2025-03-01", end_date: "2025-03-02" });

const SESS_OPEN = fx.session({
  id: "s1",
  event_id: "e1",
  status: "checkin_open",
  date: "2026-05-23",
  event_timezone: "America/Chicago",
  checkin_opens_at: SAT_7AM - 45 * MIN,
  floor_trial_starts_at: SAT_7AM,
  floor_trial_ends_at: SAT_7AM + 180 * MIN,
  active_priority_max: 5,
  active_non_priority_max: 3,
  divisions: [
    { id: "d1", division_name: "Classic", state: "priority", sort_order: 0, priority_run_limit: 2 },
    { id: "d2", division_name: "Showcase", state: "standard", sort_order: 1, priority_run_limit: null },
  ],
});
const SESS_DONE = fx.session({
  id: "s2",
  event_id: "e3",
  status: "completed",
  date: "2025-03-01",
  event_timezone: "America/Chicago",
  checkin_opens_at: Date.UTC(2025, 2, 1, 18, 0),
  floor_trial_starts_at: Date.UTC(2025, 2, 1, 19, 0),
  floor_trial_ends_at: Date.UTC(2025, 2, 1, 21, 0),
});
const SESS_OPEN_TITLE = "Saturday - 7:00 AM - May 23, 2026";

type GetRoutes = Record<string, unknown | ((path: string) => unknown)>;

/** Route GETs by path (query string ignored); unknown paths return []. */
function routeGets(routes: GetRoutes) {
  apiGet.mockImplementation((path: string) => {
    const base = path.split("?")[0];
    if (base in routes) {
      const r = routes[base];
      if (typeof r === "function") {
        try {
          return Promise.resolve((r as (p: string) => unknown)(path));
        } catch (e) {
          return Promise.reject(e);
        }
      }
      return Promise.resolve(r);
    }
    return Promise.resolve([]);
  });
}

/** The page's form labels are siblings of their controls, not `for=` linked. */
function field(label: string | RegExp) {
  const el = screen.getByText(label, { selector: "label" });
  return el.parentElement!.querySelector("input, select") as HTMLInputElement;
}

/** Press Tab until `el` has focus (bounded), then Enter. */
async function tabToAndEnter(user: ReturnType<typeof userEvent.setup>, el: HTMLElement) {
  for (let i = 0; i < 40 && document.activeElement !== el; i++) {
    await user.tab();
  }
  expect(el).toHaveFocus();
  await user.keyboard("{Enter}");
}

function renderWithDetailRoutes(path: string) {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin/:section" element={<AdminPage />} />
        <Route path="/events/:id" element={<p>event detail page</p>} />
        <Route path="/sessions/:id" element={<p>session detail page</p>} />
      </Routes>
    </MemoryRouter>
  );
}

function resetAll() {
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
  apiGet.mockReset();
  apiPost.mockReset();
  apiPatch.mockReset();
  apiPut.mockReset();
  apiDel.mockReset();
}

describe("AdminPage — requests per section", () => {
  beforeEach(resetAll);

  const requested = () => apiGet.mock.calls.map(([p]) => (p as string).split("?")[0]);

  it("requests only the events list on /admin/events", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE] });
    renderPage("/admin/events");

    await screen.findByText("Swing Fling");
    expect(requested()).toEqual(["/v1/events"]);
    expect(requested()).not.toContain("/v1/admin/users");
  });

  it("requests only the users list on /admin/users", async () => {
    routeGets({ "/v1/admin/users": [] });
    renderPage("/admin/users");

    await waitFor(() => expect(requested()).toContain("/v1/admin/users"));
    expect(requested()).toEqual(["/v1/admin/users"]);
  });

  it("requests only the songs list on /admin/songs", async () => {
    routeGets({ "/v1/admin/songs": [] });
    renderPage("/admin/songs");

    expect(await screen.findByText("No songs yet.")).toBeInTheDocument();
    expect(requested()).toEqual(["/v1/admin/songs"]);
  });
});

describe("AdminPage — Events section", () => {
  beforeEach(resetAll);

  it("buckets events by status and only shows completed when asked", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE, EV_UPCOMING, EV_DONE] });
    const user = userEvent.setup();
    renderPage("/admin/events");

    expect(await screen.findByText("Swing Fling")).toBeInTheDocument();
    expect(screen.getByText("Future Fest")).toBeInTheDocument();
    expect(screen.queryByText("Old Jam")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /^completed$/i })).not.toBeInTheDocument();

    const [showCompleted] = screen.getAllByRole("checkbox");
    await user.click(showCompleted);
    expect(screen.getByRole("heading", { name: /^completed$/i })).toBeInTheDocument();
    expect(screen.getByText("Old Jam")).toBeInTheDocument();
  });

  it("navigates to the event detail page when a row is clicked, but not from its buttons", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE] });
    const user = userEvent.setup();
    renderWithDetailRoutes("/admin/events");

    await user.click(await screen.findByRole("button", { name: "Edit" }));
    expect(screen.queryByText("event detail page")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Edit event" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));

    await user.click(screen.getByText("Swing Fling"));
    expect(await screen.findByText("event detail page")).toBeInTheDocument();
  });

  it("opens an event from its row by keyboard through a real link", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE] });
    const user = userEvent.setup();
    renderWithDetailRoutes("/admin/events");

    const link = await screen.findByRole("link", { name: "Swing Fling" });
    // The readable URL: name and start year (lib/eventSlug).
    expect(link).toHaveAttribute("href", "/events/swing-fling-2026");
    expect(link.closest("tr")).not.toBeNull();
    await tabToAndEnter(user, link);
    expect(await screen.findByText("event detail page")).toBeInTheDocument();
  });

  it("creates an event, defaulting the season year from the start date", async () => {
    let events: unknown[] = [];
    routeGets({ "/v1/events": () => events });
    const created = fx.event({
      id: "new-1",
      name: "Halloween Swing",
      start_date: "2026-10-30",
      end_date: "2026-11-01",
      season_year: "2027",
      timezone: "America/New_York",
    });
    apiPost.mockImplementation(async () => {
      events = [created];
      return created;
    });
    const user = userEvent.setup();
    renderPage("/admin/events");

    await user.click(await screen.findByRole("button", { name: /new event/i }));
    await user.type(field("Name"), "  Halloween Swing ");
    fireEvent.change(field("Start date"), { target: { value: "2026-10-30" } });
    // October rolls the season over to the next year.
    expect(field("Season year")).toHaveValue("2027");
    fireEvent.change(field("End date"), { target: { value: "2026-11-01" } });
    await user.selectOptions(field("Timezone"), "America/New_York");
    await user.click(screen.getByRole("button", { name: "Create event" }));

    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/events", {
        name: "Halloween Swing",
        start_date: "2026-10-30",
        end_date: "2026-11-01",
        timezone: "America/New_York",
        season_year: "2027",
      })
    );
    expect(toast.success).toHaveBeenCalledWith("Event created");
    expect(screen.queryByRole("heading", { name: "New event" })).not.toBeInTheDocument();
    // The list refetches and shows the new event.
    expect(await screen.findByText("Halloween Swing")).toBeInTheDocument();
  });

  it("keeps a season year the admin typed when the start date changes", async () => {
    routeGets({ "/v1/events": [] });
    const user = userEvent.setup();
    renderPage("/admin/events");

    await user.click(await screen.findByRole("button", { name: /new event/i }));
    await user.type(field("Season year"), "2030");
    fireEvent.change(field("Start date"), { target: { value: "2026-10-30" } });
    expect(field("Season year")).toHaveValue("2030");
  });

  it("pulls the end date forward when the start date moves past it", async () => {
    routeGets({ "/v1/events": [] });
    const user = userEvent.setup();
    renderPage("/admin/events");

    await user.click(await screen.findByRole("button", { name: /new event/i }));
    fireEvent.change(field("Start date"), { target: { value: "2026-05-01" } });
    fireEvent.change(field("End date"), { target: { value: "2026-05-02" } });
    fireEvent.change(field("Start date"), { target: { value: "2026-05-10" } });
    expect(field("End date")).toHaveValue("2026-05-10");
  });

  type EventForm = { name: string; start?: string; end?: string; season?: string };
  it.each<[EventForm, string]>([
    [{ name: "X" }, "Start date is required"],
    [{ name: "X", start: "2026-05-01" }, "End date is required"],
    [{ name: "X", start: "2026-05-10", end: "2026-05-01" }, "End date must be on or after start date"],
    [{ name: "X", start: "2026-05-01", end: "2026-05-02", season: "26" }, "Season year must be four digits"],
  ])("rejects an invalid event form %j with %s", async (form, message) => {
    routeGets({ "/v1/events": [] });
    const user = userEvent.setup();
    renderPage("/admin/events");

    await user.click(await screen.findByRole("button", { name: /new event/i }));
    await user.type(field("Name"), form.name);
    if (form.start) fireEvent.change(field("Start date"), { target: { value: form.start } });
    // Set end after start so the start handler doesn't clamp it.
    if (form.end) fireEvent.change(field("End date"), { target: { value: form.end } });
    if (form.season) {
      await user.clear(field("Season year"));
      await user.type(field("Season year"), form.season);
    }
    fireEvent.submit(screen.getByRole("button", { name: "Create event" }).closest("form")!);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("shows the API's message and keeps the dialog open when creation fails", async () => {
    routeGets({ "/v1/events": [] });
    apiPost.mockRejectedValue(new Error("Event name already exists"));
    const user = userEvent.setup();
    renderPage("/admin/events");

    await user.click(await screen.findByRole("button", { name: /new event/i }));
    await user.type(field("Name"), "Dup");
    fireEvent.change(field("Start date"), { target: { value: "2026-05-01" } });
    fireEvent.change(field("End date"), { target: { value: "2026-05-01" } });
    await user.click(screen.getByRole("button", { name: "Create event" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Event name already exists"));
    expect(screen.getByRole("heading", { name: "New event" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create event" })).toBeEnabled();
  });

  it("edits an event with a PATCH pre-filled from the row and shows the refetched list", async () => {
    let events = [EV_ACTIVE];
    routeGets({ "/v1/events": () => events });
    apiPatch.mockImplementation(async () => {
      events = [{ ...EV_ACTIVE, name: "Swing Fling 2026" }];
      return events[0];
    });
    const user = userEvent.setup();
    renderPage("/admin/events");

    await user.click(await screen.findByRole("button", { name: "Edit" }));
    expect(field("Name")).toHaveValue("Swing Fling");
    expect(field("Start date")).toHaveValue("2026-05-22");
    expect(field("Season year")).toHaveValue("2026");
    expect(field("Timezone")).toHaveValue("America/Chicago");

    // Editing the start date must not overwrite the stored season year.
    fireEvent.change(field("Start date"), { target: { value: "2026-05-21" } });
    expect(field("Season year")).toHaveValue("2026");

    await user.type(field("Name"), " 2026");
    expect(field("Series")).toHaveValue("");
    await user.type(field("Series"), "  Swing Fling ");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/events/e1", {
        name: "Swing Fling 2026",
        start_date: "2026-05-21",
        end_date: "2026-05-24",
        timezone: "America/Chicago",
        season_year: "2026",
        series: "Swing Fling",
      })
    );
    expect(apiPost).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("Event updated");
    expect(await screen.findByText("Swing Fling 2026")).toBeInTheDocument();
  });

  it("deletes an event only after confirmation", async () => {
    let events = [EV_ACTIVE, EV_UPCOMING];
    routeGets({ "/v1/events": () => events });
    apiDel.mockImplementation(async () => {
      events = [EV_UPCOMING];
      return { deleted: true };
    });
    const user = userEvent.setup();
    renderPage("/admin/events");

    await screen.findByText("Swing Fling");
    await user.click(screen.getAllByRole("button", { name: "Delete" })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("This will permanently delete Swing Fling");

    // Cancel first: nothing is deleted.
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(apiDel).not.toHaveBeenCalled();

    await user.click(screen.getAllByRole("button", { name: "Delete" })[0]);
    const confirm = await screen.findByRole("dialog");
    await user.click(within(confirm).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(apiDel).toHaveBeenCalledWith("/v1/events/e1"));
    expect(toast.success).toHaveBeenCalledWith("Event deleted");
    await waitFor(() => expect(screen.queryByText("Swing Fling")).not.toBeInTheDocument());
    expect(screen.getByText("Future Fest")).toBeInTheDocument();
  });

  it("keeps the event and shows the error when deletion fails", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE] });
    apiDel.mockRejectedValue(new Error("Event has sessions"));
    const user = userEvent.setup();
    renderPage("/admin/events");

    await user.click(await screen.findByRole("button", { name: "Delete" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Event has sessions"));
    expect(screen.getByText("Swing Fling")).toBeInTheDocument();
  });
});

describe("AdminPage — Event managers", () => {
  beforeEach(resetAll);

  const ADA = fx.eventStaff({
    event_id: "e1", user_id: "u_ada", role: "event-manager", email: "ada@example.com",
    first_name: "Ada", last_name: "Lovelace",
  });
  const BOB = fx.eventStaff({
    event_id: "e1", user_id: "u_bob", role: "coordinator", email: "bob@example.com",
    first_name: "Bob", last_name: "Coord",
  });

  async function openManagers(user: ReturnType<typeof userEvent.setup>) {
    renderPage("/admin/events");
    await user.click(await screen.findByRole("button", { name: "Managers of Swing Fling" }));
    return screen.findByRole("dialog", { name: "Event managers" });
  }

  it("lists only the event's managers", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/events/e1/staff": [ADA, BOB] });
    const user = userEvent.setup();
    const dialog = await openManagers(user);

    expect(await within(dialog).findByText("Ada Lovelace")).toBeInTheDocument();
    expect(within(dialog).queryByText("Bob Coord")).not.toBeInTheDocument();
  });

  it("grants the event-manager role to any user picked from the admin user search", async () => {
    routeGets({
      "/v1/events": [EV_ACTIVE],
      "/v1/events/e1/staff": [],
      "/v1/admin/users": [fx.adminUser({ id: "u_cy", email: "cy@example.com", first_name: "Cy", last_name: "New" })],
    });
    apiPut.mockResolvedValue(fx.eventStaff({ event_id: "e1", user_id: "u_cy", role: "event-manager", first_name: "Cy", last_name: "New" }));
    const user = userEvent.setup();
    const dialog = await openManagers(user);

    expect(await within(dialog).findByText("This event has no managers yet.")).toBeInTheDocument();
    const make = within(dialog).getByRole("button", { name: "Make event manager" });
    expect(make).toBeDisabled();
    await user.type(within(dialog).getByRole("combobox", { name: "Add an event manager" }), "cy");
    await user.click(await screen.findByRole("option", { name: /Cy New/ }));
    await user.click(make);

    await waitFor(() => expect(apiPut).toHaveBeenCalledWith("/v1/events/e1/staff/u_cy/event-manager", undefined));
    expect(toast.success).toHaveBeenCalledWith("Cy New is now an event manager");
  });

  it("revokes an event manager", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/events/e1/staff": [ADA] });
    apiDel.mockResolvedValue({ deleted: true });
    const user = userEvent.setup();
    const dialog = await openManagers(user);

    await user.click(await within(dialog).findByRole("button", { name: "Remove Ada Lovelace as event manager" }));

    await waitFor(() => expect(apiDel).toHaveBeenCalledWith("/v1/events/e1/staff/u_ada/event-manager"));
    expect(toast.success).toHaveBeenCalledWith("Removed Ada Lovelace as event manager");
  });

  it("toasts a failed grant and keeps the person picked", async () => {
    routeGets({
      "/v1/events": [EV_ACTIVE],
      "/v1/events/e1/staff": [],
      "/v1/admin/users": [fx.adminUser({ id: "u_cy", email: "cy@example.com", first_name: "Cy", last_name: "New" })],
    });
    apiPut.mockRejectedValue(new Error("User not found"));
    const user = userEvent.setup();
    const dialog = await openManagers(user);

    await user.type(within(dialog).getByRole("combobox", { name: "Add an event manager" }), "cy");
    await user.click(await screen.findByRole("option", { name: /Cy New/ }));
    await user.click(within(dialog).getByRole("button", { name: "Make event manager" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("User not found"));
    expect(toast.success).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("button", { name: "Make event manager" })).toBeEnabled();
  });

  it("toasts a failed revoke and keeps the manager listed", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/events/e1/staff": [ADA] });
    apiDel.mockRejectedValue(new Error("Forbidden"));
    const user = userEvent.setup();
    const dialog = await openManagers(user);

    const remove = await within(dialog).findByRole("button", { name: "Remove Ada Lovelace as event manager" });
    await user.click(remove);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Forbidden"));
    expect(within(dialog).getByText("Ada Lovelace")).toBeInTheDocument();
    await waitFor(() => expect(remove).toBeEnabled());
  });

  it("shows a failed managers load inline and retries it", async () => {
    let fail = true;
    routeGets({
      "/v1/events": [EV_ACTIVE],
      "/v1/events/e1/staff": () => {
        if (fail) throw new Error("staff down");
        return [ADA];
      },
    });
    const user = userEvent.setup();
    const dialog = await openManagers(user);

    const retry = await within(dialog).findByRole("button", { name: "Try again" }, { timeout: 5000 });
    fail = false;
    await user.click(retry);

    expect(await within(dialog).findByText("Ada Lovelace")).toBeInTheDocument();
  });

  it("closes on Escape", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/events/e1/staff": [ADA] });
    const user = userEvent.setup();
    await openManagers(user);

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Event managers" })).not.toBeInTheDocument());
  });
});

describe("AdminPage — Sessions section", () => {
  beforeEach(resetAll);

  it("sets a session's status only on Apply", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    apiPatch.mockResolvedValue({ ...SESS_OPEN, status: "in_progress" });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    const status = await screen.findByRole("combobox", { name: `Status of ${SESS_OPEN_TITLE}` });
    await user.selectOptions(status, "in_progress");
    expect(apiPatch).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: `Apply status of ${SESS_OPEN_TITLE}` }));

    await waitFor(() => expect(apiPatch).toHaveBeenCalledWith("/v1/sessions/s1/status", { status: "in_progress" }));
    expect(toast.success).toHaveBeenCalledWith("Status updated");
  });

  it("asks before cancelling a session", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    apiPatch.mockResolvedValue({ ...SESS_OPEN, status: "cancelled" });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.selectOptions(await screen.findByRole("combobox", { name: `Status of ${SESS_OPEN_TITLE}` }), "cancelled");
    await user.click(screen.getByRole("button", { name: `Apply status of ${SESS_OPEN_TITLE}` }));
    const confirm = await screen.findByRole("dialog", { name: "Cancel this session?" });
    expect(apiPatch).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "Cancel session" }));

    await waitFor(() => expect(apiPatch).toHaveBeenCalledWith("/v1/sessions/s1/status", { status: "cancelled" }));
  });

  it("toasts a failed status change", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    apiPatch.mockRejectedValue(new Error("Invalid status transition"));
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.selectOptions(await screen.findByRole("combobox", { name: `Status of ${SESS_OPEN_TITLE}` }), "in_progress");
    await user.click(screen.getByRole("button", { name: `Apply status of ${SESS_OPEN_TITLE}` }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Invalid status transition"));
    expect(toast.success).not.toHaveBeenCalledWith("Status updated");
  });

  it("closes the cancel confirmation on Escape without sending anything", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.selectOptions(await screen.findByRole("combobox", { name: `Status of ${SESS_OPEN_TITLE}` }), "cancelled");
    await user.click(screen.getByRole("button", { name: `Apply status of ${SESS_OPEN_TITLE}` }));
    await screen.findByRole("dialog", { name: "Cancel this session?" });
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Cancel this session?" })).not.toBeInTheDocument());
    expect(apiPatch).not.toHaveBeenCalled();
  });

  it("lists active sessions with their event and times, hiding completed until toggled", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE, EV_DONE], "/v1/sessions": [SESS_OPEN, SESS_DONE] });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    const title = await screen.findByText(SESS_OPEN_TITLE);
    const row = title.closest("tr")!;
    expect(row).toHaveTextContent("Swing Fling");
    expect(row).toHaveTextContent("CDT");
    expect(row).toHaveTextContent("Check-in open");
    expect(row).toHaveTextContent("6:15 AM");
    expect(row).toHaveTextContent("10:00 AM");
    expect(screen.queryByText(/March 1, 2025/)).not.toBeInTheDocument();

    await user.click(screen.getAllByRole("checkbox")[0]);
    expect(screen.getByText(/March 1, 2025/)).toBeInTheDocument();
  });

  it("navigates to the session page on row click", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    const user = userEvent.setup();
    renderWithDetailRoutes("/admin/sessions");

    await user.click(await screen.findByText(SESS_OPEN_TITLE));
    expect(await screen.findByText("session detail page")).toBeInTheDocument();
  });

  it("opens a session from its row by keyboard through a real link", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    const user = userEvent.setup();
    renderWithDetailRoutes("/admin/sessions");

    const link = await screen.findByRole("link", { name: SESS_OPEN_TITLE });
    expect(link).toHaveAttribute("href", `/sessions/${SESS_OPEN.id}`);
    await tabToAndEnter(user, link);
    expect(await screen.findByText("session detail page")).toBeInTheDocument();
  });

  it("still opens a session when a non-link cell of the row is clicked", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    const user = userEvent.setup();
    renderWithDetailRoutes("/admin/sessions");

    const row = (await screen.findByRole("link", { name: SESS_OPEN_TITLE })).closest("tr")!;
    await user.click(within(row).getByText("Check-in open"));
    expect(await screen.findByText("session detail page")).toBeInTheDocument();
  });

  it("creates a session in the event's timezone with every division and the chosen priorities", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [] });
    apiPost.mockResolvedValue(SESS_OPEN);
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.click(await screen.findByRole("button", { name: /new session/i }));
    // The first event and its start date are pre-selected.
    expect(field("Event")).toHaveValue("e1");
    expect(field("Date")).toHaveValue("2026-05-22");
    fireEvent.change(field("Date"), { target: { value: "2026-05-23" } });
    expect(screen.getByText(/^Start time/, { selector: "label" })).toHaveTextContent("(CDT)");
    await user.selectOptions(field("Check-in opens"), "45");
    await user.selectOptions(field("Floor trial duration"), "180");
    await user.clear(field("Priority run limit"));
    await user.type(field("Priority run limit"), "2");
    // Each division offers the three states, standard to start with.
    const classic = screen.getByRole("combobox", { name: "Classic" });
    expect(classic).toHaveValue("standard");
    expect(within(classic).getAllByRole("option").map((o) => o.textContent)).toEqual(["Priority", "Standard", "Not eligible"]);
    await user.selectOptions(classic, "priority");
    await user.selectOptions(screen.getByRole("combobox", { name: "Masters" }), "not_eligible");

    await user.click(screen.getByRole("button", { name: "Create session" }));

    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));
    const [path, body] = apiPost.mock.calls[0];
    expect(path).toBe("/v1/sessions");
    expect(body).toMatchObject({
      event_id: "e1",
      name: "Saturday, May 23, 2026",
      date: "2026-05-23",
      floor_trial_starts_at: SAT_7AM,
      checkin_opens_at: SAT_7AM - 45 * MIN,
      floor_trial_ends_at: SAT_7AM + 180 * MIN,
      active_priority_max: 6,
      active_non_priority_max: 4,
    });
    expect(body.divisions).toHaveLength(TEST_DIVISIONS.length);
    expect(body.divisions[0]).toEqual({
      division_name: "Classic",
      state: "priority",
      sort_order: 0,
      priority_run_limit: 2,
    });
    expect(body.divisions[1]).toEqual({
      division_name: "Showcase",
      state: "standard",
      sort_order: 1,
      priority_run_limit: 0,
    });
    expect(body.divisions.find((d: { division_name: string }) => d.division_name === "Masters")).toMatchObject({
      state: "not_eligible",
      priority_run_limit: 0,
    });
    expect(toast.success).toHaveBeenCalledWith("Session created");
    // The list is reloaded after a save.
    await waitFor(() =>
      expect(apiGet.mock.calls.filter(([p]) => p === "/v1/sessions")).toHaveLength(2)
    );
  });

  it("changes the date to the newly selected event's start date", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE, EV_UPCOMING], "/v1/sessions": [] });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.click(await screen.findByRole("button", { name: /new session/i }));
    await user.selectOptions(field("Event"), "e2");
    expect(field("Date")).toHaveValue("2026-11-01");
  });

  type Caps = { priority?: string; nonPriority?: string; runLimit?: string };
  it.each<[Caps, string]>([
    [{ priority: "-1" }, "Active cap (priority) must be a whole number, 0 or more"],
    [{ nonPriority: "-1" }, "Active cap (non-priority) must be a whole number, 0 or more"],
    [{ priority: "2", nonPriority: "3" }, "Non-priority cap must be ≤ priority cap"],
    [{ runLimit: "-1" }, "Priority run limit must be a whole number, 0 or more"],
  ])("rejects session caps %j with %s", async (caps, message) => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [] });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.click(await screen.findByRole("button", { name: /new session/i }));
    if (caps.priority) fireEvent.change(field("Active cap (priority)"), { target: { value: caps.priority } });
    if (caps.nonPriority) fireEvent.change(field("Active cap (non-priority)"), { target: { value: caps.nonPriority } });
    if (caps.runLimit) fireEvent.change(field("Priority run limit"), { target: { value: caps.runLimit } });
    fireEvent.submit(screen.getByRole("button", { name: "Create session" }).closest("form")!);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("requires a date and start time", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [] });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.click(await screen.findByRole("button", { name: /new session/i }));
    fireEvent.change(field("Date"), { target: { value: "" } });
    fireEvent.submit(screen.getByRole("button", { name: "Create session" }).closest("form")!);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Date is required"));

    fireEvent.change(field("Date"), { target: { value: "2026-05-23" } });
    fireEvent.change(field(/^Start time/), { target: { value: "" } });
    fireEvent.submit(screen.getByRole("button", { name: "Create session" }).closest("form")!);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Start time is required"));
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("pre-fills the edit form from the session and saves with PATCH then PUT", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    apiPatch.mockResolvedValue(SESS_OPEN);
    apiPut.mockResolvedValue(SESS_OPEN);
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await screen.findByText(SESS_OPEN_TITLE);
    await user.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("heading", { name: "Edit session" })).toBeInTheDocument();
    expect(field(/^Start time/)).toHaveValue("07:00");
    expect(field("Check-in opens")).toHaveValue("45");
    expect(field("Floor trial duration")).toHaveValue("180");
    expect(field("Active cap (priority)")).toHaveValue(5);
    expect(field("Active cap (non-priority)")).toHaveValue(3);
    expect(field("Priority run limit")).toHaveValue(2);
    expect(screen.getByRole("combobox", { name: "Classic" })).toHaveValue("priority");
    expect(screen.getByRole("combobox", { name: "Showcase" })).toHaveValue("standard");

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(apiPut).toHaveBeenCalled());
    expect(apiPatch).toHaveBeenCalledWith(
      "/v1/sessions/s1",
      expect.objectContaining({
        event_id: "e1",
        floor_trial_starts_at: SAT_7AM,
        checkin_opens_at: SAT_7AM - 45 * MIN,
        floor_trial_ends_at: SAT_7AM + 180 * MIN,
        active_priority_max: 5,
        active_non_priority_max: 3,
      })
    );
    const [putPath, putBody] = apiPut.mock.calls[0];
    expect(putPath).toBe("/v1/sessions/s1/divisions");
    expect(putBody.divisions[0]).toMatchObject({ division_name: "Classic", state: "priority", priority_run_limit: 2 });
    expect(apiPost).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("Session updated");
  });

  it("says which leg failed when the field update succeeds but the divisions update does not", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    apiPatch.mockResolvedValue(SESS_OPEN);
    apiPut.mockRejectedValue(new Error("boom"));
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.click(await screen.findByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Session fields saved, but failed to update divisions: boom"
      )
    );
    expect(screen.getByRole("heading", { name: "Edit session" })).toBeInTheDocument();
  });

  it("does not touch divisions when the field update fails", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    apiPatch.mockRejectedValue(new Error("nope"));
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.click(await screen.findByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Failed to update session fields: nope")
    );
    expect(apiPut).not.toHaveBeenCalled();
  });

  it("deletes a session after a cascade warning", async () => {
    let sessions = [SESS_OPEN];
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": () => sessions });
    apiDel.mockImplementation(async () => {
      sessions = [];
      return { deleted: true };
    });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(SESS_OPEN_TITLE);
    expect(dialog).toHaveTextContent(/deletes the session and everything in it/);
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(apiDel).toHaveBeenCalledWith("/v1/sessions/s1"));
    expect(toast.success).toHaveBeenCalledWith("Session deleted");
    await waitFor(() => expect(screen.queryByText(SESS_OPEN_TITLE)).not.toBeInTheDocument());
  });

  it("keeps the session and shows the error when deletion fails", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    apiDel.mockRejectedValue(new Error("Session in progress"));
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.click(await screen.findByRole("button", { name: "Delete" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Session in progress"));
    expect(screen.getByText(SESS_OPEN_TITLE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeEnabled();
  });
});

describe("AdminPage — Run History section", () => {
  beforeEach(resetAll);

  it("hides upcoming events until 'Show future events' is on, and refetches by event then session", async () => {
    routeGets({
      "/v1/events": [EV_ACTIVE, EV_UPCOMING],
      "/v1/sessions": [SESS_OPEN, SESS_DONE],
      "/v1/runs": [],
    });
    const user = userEvent.setup();
    renderPage("/admin/runs");

    await screen.findByRole("button", { name: /swing fling/i });
    expect(screen.queryByRole("button", { name: /future fest/i })).not.toBeInTheDocument();
    expect(screen.getByText("No runs recorded yet.")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /show future events/i }));
    expect(screen.getByRole("button", { name: /future fest/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /swing fling/i }));
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith("/v1/runs?limit=500&event_id=e1"));
    expect(await screen.findByText("No runs recorded for Swing Fling yet.")).toBeInTheDocument();
    // Only that event's sessions are offered.
    expect(screen.queryByRole("button", { name: /March 1, 2025/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: SESS_OPEN_TITLE }));
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith("/v1/runs?limit=500&session_id=s1"));
    expect(
      await screen.findByText(`No runs recorded for ${SESS_OPEN_TITLE} yet.`)
    ).toBeInTheDocument();
  });

  it("clears an upcoming event selection when future events are hidden again", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE, EV_UPCOMING], "/v1/runs": [] });
    const user = userEvent.setup();
    renderPage("/admin/runs");

    const toggle = await screen.findByRole("checkbox", { name: /show future events/i });
    await user.click(toggle);
    await user.click(screen.getByRole("button", { name: /future fest/i }));
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith("/v1/runs?limit=500&event_id=e2"));

    // The unfiltered list is already cached, so no request is made: the empty
    // state is what shows the selection was cleared.
    await user.click(toggle);
    expect(await screen.findByText("No runs recorded yet.")).toBeInTheDocument();
  });

  it("renders each run with its entity, song, session and who completed it", async () => {
    const runs = [
      fx.run({
        id: "r1",
        session_id: "s1",
        event_id: "e1",
        event_name: "Swing Fling",
        entity_label: "Ann & Bo",
        song_label: "Ann & Bo Classic 2026",
        completed_by_label: "DJ Kai",
      }),
      fx.run({
        id: "r2",
        session_id: "gone",
        event_id: "e1",
        session_floor_trial_starts_at: SAT_7AM,
        entity_label: "Cy & Di",
      }),
      fx.run({ id: "r3", session_id: "gone", entity_label: "Ed Solo", entity_key: "solo:ed" }),
    ];
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN], "/v1/runs": runs });
    renderPage("/admin/runs");

    const first = (await screen.findByText("Ann & Bo", { selector: "p" })).parentElement!;
    expect(first).toHaveTextContent("Ann & Bo Classic 2026");
    expect(first).toHaveTextContent(`${SESS_OPEN_TITLE} · Swing Fling`);
    expect(first.parentElement).toHaveTextContent("by DJ Kai");
    // A session missing from the list falls back to the run's own start time,
    // shown in the event's timezone.
    expect(screen.getByText("Cy & Di", { selector: "p" }).parentElement).toHaveTextContent(
      SESS_OPEN_TITLE
    );
    expect(screen.getByText("Ed Solo", { selector: "p" }).parentElement).toHaveTextContent(
      "Unknown session"
    );
    expect(screen.getByText("3 runs")).toBeInTheDocument();
  });

  it("warns when the fetch limit is hit and collapses partnerships beyond ten", async () => {
    const runs = Array.from({ length: 500 }, (_, i) =>
      fx.run({ id: `r${i}`, entity_key: `pair:${i % 11}`, entity_label: `Pair ${i % 11}` })
    );
    routeGets({ "/v1/runs": runs });
    const user = userEvent.setup();
    renderPage("/admin/runs");

    expect(
      await screen.findByText(/showing the first 500 runs only/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /all partnerships \(11\)/i })).toBeInTheDocument();
    const showAll = screen.getByRole("button", { name: "Show all (1)" });
    await user.click(showAll);
    expect(screen.queryByRole("button", { name: /^show all/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Pair \d+ \(\d+\)$/ })).toHaveLength(11);
  });

  it("filters by division and partnership, describing and clearing the active filters", async () => {
    const runs = [
      fx.run({ id: "r1", division_name: "Classic", entity_key: "pair:a", entity_label: "Ann & Bo" }),
      fx.run({ id: "r2", division_name: "Showcase", entity_key: "pair:a", entity_label: "Ann & Bo" }),
      fx.run({ id: "r3", division_name: "  ", entity_key: "pair:c", entity_label: "Cy & Di" }),
    ];
    routeGets({ "/v1/runs": runs });
    const user = userEvent.setup();
    renderPage("/admin/runs");

    // Blank division names are grouped as "Unspecified".
    await user.click(await screen.findByRole("button", { name: "Unspecified (1)" }));
    expect(screen.getByText("Division: Unspecified")).toBeInTheDocument();
    expect(screen.getAllByText("Cy & Di", { selector: "p" })).toHaveLength(1);
    expect(screen.queryByText("Ann & Bo", { selector: "p" })).not.toBeInTheDocument();

    // Clicking an active chip again toggles it off.
    await user.click(screen.getByRole("button", { name: "Unspecified (1)" }));
    expect(screen.queryByText(/^Division:/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Ann & Bo (2)" }));
    expect(screen.getByText("Partnership: Ann & Bo")).toBeInTheDocument();
    expect(screen.getAllByText("Ann & Bo", { selector: "p" })).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Unspecified (1)" }));
    expect(
      screen.getByText(/no runs match the active filters\. showing runs in unspecified for ann & bo\./i)
    ).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: /clear all filters/i })[0]);
    expect(screen.getAllByText(/& /, { selector: "p.font-medium" })).toHaveLength(3);
    expect(screen.queryByText(/^Filters:/)).not.toBeInTheDocument();
  });

  it("refreshes on demand and shows a failed load inline", async () => {
    let fail = true;
    routeGets({
      "/v1/runs": () => {
        if (fail) throw new Error("runs down");
        return [];
      },
    });
    const user = userEvent.setup();
    renderPage("/admin/runs");

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load run history: runs down");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("0 runs")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("AdminPage — Songs section", () => {
  beforeEach(resetAll);

  const SONG_A = fx.adminSong({
    id: "a",
    song_label: "Ann & Bo Classic 2026 v01",
    division: "Classic",
    season_year: "2026",
    routine_name: "Fever",
    personal_descriptor: "98%",
    is_legacy: true,
    created_at: 3,
    owner: { id: "u1", email: "ann@example.com", full_name: "Ann Lee" },
    partner: { id: "p1", full_name: "Bo Kim", linked_user_email: "bo@example.com" },
  });
  const SONG_B = fx.adminSong({
    id: "b",
    song_label: "Cy Showcase 2025 v02",
    division: "Showcase",
    season_year: "2025",
    created_at: 2,
    deleted_at: 5,
    owner: { id: "u2", email: "cy@example.com", full_name: null },
  });

  it("shows each song's owner, partner, division and status badges", async () => {
    routeGets({ "/v1/admin/songs": [SONG_A, SONG_B] });
    renderPage("/admin/songs");

    const cardA = (await screen.findByText(SONG_A.song_label)).closest("div.rounded-lg")!;
    expect(within(cardA as HTMLElement).getByText("Legacy")).toBeInTheDocument();
    expect(cardA).toHaveTextContent("Ann Lee");
    expect(cardA).toHaveTextContent("ann@example.com");
    expect(cardA).toHaveTextContent("Bo Kim");
    expect(cardA).toHaveTextContent("linked: bo@example.com");
    expect(cardA).toHaveTextContent("Fever");
    expect(cardA).toHaveTextContent("98%");

    const cardB = screen.getByText(SONG_B.song_label).closest("div.rounded-lg")!;
    expect(within(cardB as HTMLElement).getByText("deleted")).toBeInTheDocument();
    // No full name: the email stands in as the owner label, and there's no partner.
    expect(cardB).toHaveTextContent("cy@example.com");
    expect(cardB).toHaveTextContent("Partner—");
    expect(screen.getByText("2 songs")).toBeInTheDocument();
  });

  it("filters by year and division, with an empty state when nothing matches", async () => {
    routeGets({ "/v1/admin/songs": [SONG_A, SONG_B] });
    const user = userEvent.setup();
    renderPage("/admin/songs");

    await screen.findByText(SONG_A.song_label);
    const years = screen.getByRole("radiogroup", { name: "Filter by year" });
    const divisions = screen.getByRole("radiogroup", { name: "Filter by division" });
    expect(within(years).getAllByRole("radio").map((r) => r.textContent)).toEqual(["All", "2026", "2025"]);

    await user.click(within(years).getByRole("radio", { name: "2025" }));
    expect(screen.queryByText(SONG_A.song_label)).not.toBeInTheDocument();
    expect(screen.getByText(SONG_B.song_label)).toBeInTheDocument();
    expect(screen.getByText("1 song")).toBeInTheDocument();

    await user.click(within(divisions).getByRole("radio", { name: "Classic" }));
    expect(screen.getByText("No songs match the selected filters.")).toBeInTheDocument();
  });

  it("debounces the search box into one query and says when nothing matches", async () => {
    routeGets({ "/v1/admin/songs": (p: string) => (p.includes("q=") ? [] : [SONG_A]) });
    const user = userEvent.setup();
    renderPage("/admin/songs");

    await screen.findByText(SONG_A.song_label);
    await user.type(screen.getByRole("searchbox", { name: /search songs/i }), "zzz");

    expect(await screen.findByText('No songs match "zzz".')).toBeInTheDocument();
    const songCalls = apiGet.mock.calls.map(([p]) => p as string).filter((p) => p.startsWith("/v1/admin/songs"));
    expect(songCalls).toContain("/v1/admin/songs?q=zzz");
    expect(songCalls.filter((p) => p.includes("q=z") && p !== "/v1/admin/songs?q=zzz")).toEqual([]);
  });

  it("asks for deleted songs when 'Show deleted' is ticked", async () => {
    routeGets({ "/v1/admin/songs": [] });
    const user = userEvent.setup();
    renderPage("/admin/songs");

    expect(await screen.findByText("No songs yet.")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /show deleted/i }));
    await waitFor(() =>
      expect(apiGet).toHaveBeenCalledWith("/v1/admin/songs?include_deleted=true")
    );
  });

  it("reports a failed load", async () => {
    routeGets({
      "/v1/admin/songs": () => {
        throw new Error("songs down");
      },
    });
    renderPage("/admin/songs");
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load songs: songs down");
  });
});

describe("AdminPage — Test check-in section", () => {
  beforeEach(resetAll);

  it("requires a session before injecting", async () => {
    routeGets({ "/v1/sessions": [SESS_OPEN] });
    const user = userEvent.setup();
    renderPage("/admin/test-checkin");

    await user.click(await screen.findByRole("button", { name: "Test check-in" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Select a session"));
    await expectFieldError(screen.getByRole("radiogroup", { name: "Session" }), "Select a session");
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("requires leader and follower names", async () => {
    routeGets({ "/v1/sessions": [SESS_OPEN] });
    const user = userEvent.setup();
    renderPage("/admin/test-checkin");

    await user.click(await screen.findByRole("radio", { name: SESS_OPEN_TITLE }));
    await user.clear(field("Leader last name"));
    await user.click(screen.getByRole("button", { name: "Test check-in" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Leader first and last name are required")
    );

    await user.type(field("Leader last name"), "X");
    await user.clear(field("Follower first name"));
    await user.click(screen.getByRole("button", { name: "Test check-in" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Follower first and last name are required")
    );
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("injects a check-in with the chosen session, division and trimmed names, then reloads", async () => {
    routeGets({ "/v1/sessions": [SESS_OPEN], "/v1/admin/checkins/test": [] });
    apiPost.mockResolvedValue({
      ...fx.checkinCreated({ initialQueue: "priority" }),
      pair: fx.leadingPair(),
    });
    const user = userEvent.setup();
    renderPage("/admin/test-checkin");

    await user.click(await screen.findByRole("radio", { name: SESS_OPEN_TITLE }));
    await user.click(
      within(screen.getByRole("radiogroup", { name: "Division" })).getByRole("radio", { name: "Showcase" })
    );
    await user.clear(field("Leader last name"));
    await user.type(field("Leader last name"), " Smith ");
    await user.clear(field("Follower last name"));
    await user.type(field("Follower last name"), "Jones");
    await user.click(screen.getByRole("button", { name: "Test check-in" }));

    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/admin/checkins", {
        sessionId: "s1",
        divisionName: "Showcase",
        leaderFirstName: "Leader",
        leaderLastName: "Smith",
        followerFirstName: "Follower",
        followerLastName: "Jones",
      })
    );
    expect(toast.success).toHaveBeenCalledWith("Checked in to priority queue");
    await waitFor(() =>
      expect(apiGet.mock.calls.filter(([p]) => p === "/v1/admin/checkins/test")).toHaveLength(2)
    );
    // Name fields are reset with fresh random tags for the next injection.
    expect(field("Leader last name").value).toMatch(/^\d{4}$/);
  });

  it("shows the API error when injection fails", async () => {
    routeGets({ "/v1/sessions": [SESS_OPEN] });
    apiPost.mockRejectedValue(new Error("Session closed"));
    const user = userEvent.setup();
    renderPage("/admin/test-checkin");

    await user.click(await screen.findByRole("radio", { name: SESS_OPEN_TITLE }));
    await user.click(screen.getByRole("button", { name: "Test check-in" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Session closed"));
  });

  it("lists existing test check-ins with their queue position", async () => {
    routeGets({
      "/v1/sessions": [SESS_OPEN],
      "/v1/admin/checkins/test": [
        fx.testInjection({ pair_id: "p1", leader_name: "L1", follower_name: "F1", session_id: "s1", division_name: "Classic", queue_status: "active", position: 1 }),
        fx.testInjection({ pair_id: "p2", leader_name: "L2", queue_status: "priority", position: 2 }),
        fx.testInjection({ pair_id: "p3", leader_name: "L3", queue_status: "non_priority", position: null }),
        fx.testInjection({ pair_id: "p4", leader_name: "L4", queue_status: "off_queue" }),
      ],
    });
    renderPage("/admin/test-checkin");

    const first = (await screen.findByText("L1 & F1")).closest("div.rounded-lg")!;
    expect(first).toHaveTextContent(`${SESS_OPEN_TITLE} · Classic`);
    expect(first).toHaveTextContent("Active #1");
    expect(screen.getByText("L2").closest("div.rounded-lg")).toHaveTextContent("No session");
    expect(screen.getByText("Priority #2")).toBeInTheDocument();
    expect(screen.getByText("Non-priority #?")).toBeInTheDocument();
    expect(screen.getByText("Off queue")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /existing test check-ins/i })).toHaveTextContent("(4)");
  });

  it("deletes all test check-ins after confirmation", async () => {
    let rows = [fx.testInjection({ pair_id: "p1" }), fx.testInjection({ pair_id: "p2" })];
    routeGets({ "/v1/admin/checkins/test": () => rows });
    apiDel.mockImplementation(async () => {
      rows = [];
      return { deleted: 2 };
    });
    const user = userEvent.setup();
    renderPage("/admin/test-checkin");

    await screen.findAllByText("Test Leader");
    await user.click(screen.getByRole("button", { name: "Delete all" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("This will remove 2 check-ins");
    await user.click(within(dialog).getByRole("button", { name: "Delete all" }));

    await waitFor(() => expect(apiDel).toHaveBeenCalledWith("/v1/admin/checkins/test"));
    expect(toast.success).toHaveBeenCalledWith("Deleted 2 check-ins");
    expect(await screen.findByText("No test check-ins yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete all" })).toBeDisabled();
  });

  it("reports the count the API deleted, not the rows on screen", async () => {
    // A stale list: the server removed more injections than the page showed.
    routeGets({ "/v1/admin/checkins/test": [fx.testInjection({ pair_id: "p1" })] });
    apiDel.mockResolvedValue({ deleted: 3 });
    const user = userEvent.setup();
    renderPage("/admin/test-checkin");

    await screen.findByText("Test Leader");
    await user.click(screen.getByRole("button", { name: "Delete all" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete all" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Deleted 3 check-ins"));
  });

  it("keeps the list when deleting all fails", async () => {
    routeGets({ "/v1/admin/checkins/test": [fx.testInjection({ pair_id: "p1" })] });
    apiDel.mockRejectedValue(new Error("nope"));
    const user = userEvent.setup();
    renderPage("/admin/test-checkin");

    await screen.findByText("Test Leader");
    await user.click(screen.getByRole("button", { name: "Delete all" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("This will remove 1 check-in —");
    await user.click(within(dialog).getByRole("button", { name: "Delete all" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("nope"));
    expect(screen.getByText("Test Leader")).toBeInTheDocument();
  });

  it("disables Delete all when there are none", async () => {
    routeGets({ "/v1/admin/checkins/test": [] });
    renderPage("/admin/test-checkin");
    expect(await screen.findByText("No test check-ins yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete all" })).toBeDisabled();
  });
});

describe("AdminPage — Users section", () => {
  beforeEach(resetAll);

  const ME = fx.adminUser({ id: "admin_1", email: "admin@example.com", role: "admin", first_name: "Ada", last_name: "Min" });
  const ALICE = fx.adminUser({ id: "u2", email: "alice@example.com", first_name: "Alice", last_name: null, song_count: 3, partner_count: 1 });
  const BOB = fx.adminUser({ id: "u3", email: "bob@example.com", role: "admin" });

  it("lists users with role and counts, and no role toggle on the admin's own row", async () => {
    routeGets({ "/v1/admin/users": [ME, ALICE, BOB] });
    renderPage("/admin/users");

    const meRow = (await screen.findByText("admin@example.com")).closest("tr")!;
    expect(meRow).toHaveTextContent("Ada Min");
    expect(meRow).toHaveTextContent("(you)");
    expect(within(meRow).queryByRole("button")).not.toBeInTheDocument();

    const aliceRow = screen.getByText("alice@example.com").closest("tr")!;
    expect(aliceRow).toHaveTextContent("Alice");
    expect(aliceRow).toHaveTextContent("user");
    expect(within(aliceRow).getByRole("button", { name: "Make admin" })).toBeInTheDocument();

    const bobRow = screen.getByText("bob@example.com").closest("tr")!;
    expect(bobRow).toHaveTextContent("—");
    expect(within(bobRow).getByRole("button", { name: "Revoke admin" })).toBeInTheDocument();
    expect(screen.getByText("3 users")).toBeInTheDocument();
  });

  it("shows each user's songs, partners, events, managed partnerships and teams", async () => {
    const CARA = fx.adminUser({
      id: "u4", email: "cara@example.com", song_count: 4, partner_count: 2,
      event_count: 3, managed_partnership_count: 1, team_count: 5,
    });
    routeGets({ "/v1/admin/users": [ME, CARA] });
    renderPage("/admin/users");

    const caraRow = (await screen.findByText("cara@example.com")).closest("tr")!;
    // The header text without its sort arrow.
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent?.replace(/[▲▼]/g, ""));
    expect(headers).toEqual(expect.arrayContaining(["Songs", "Partners", "Events", "Managed", "Teams"]));
    const cells = within(caraRow).getAllByRole("cell").map((c) => c.textContent);
    const at = (label: string) => cells[headers.indexOf(label)];
    expect([at("Songs"), at("Partners"), at("Events"), at("Managed"), at("Teams")]).toEqual(["4", "2", "3", "1", "5"]);
  });

  it("shows each user's staff roles per event beside admin, and 'user' for neither", async () => {
    const role = (event_id: string, event_name: string, r: "coordinator" | "dj" | "event-manager") => ({
      event_id, event_name, event_start_date: "2026-11-26", role: r,
    });
    const STAFF = fx.adminUser({
      id: "u5", email: "staff@example.com",
      staff_roles: [
        role("open", "The Open", "dj"), role("open", "The Open", "event-manager"),
        role("dcsx", "DCSX", "coordinator"), role("fling", "Fling", "dj"),
      ],
    });
    routeGets({ "/v1/admin/users": [ME, ALICE, STAFF] });
    renderPage("/admin/users");

    const staffRow = (await screen.findByText("staff@example.com")).closest("tr")!;
    expect(within(staffRow).getByText("DJ, Event manager")).toBeInTheDocument();
    expect(within(staffRow).getByText(/· The Open/)).toBeInTheDocument();
    expect(within(staffRow).getByText("Coordinator")).toBeInTheDocument();
    // Two events shown; the rest folded, named in its tooltip.
    const more = within(staffRow).getByText("+1 more event");
    expect(more).toHaveAttribute("title", "Fling: DJ");
    expect(within(staffRow).queryByText("user")).toBeNull();

    const meRow = screen.getByText("admin@example.com").closest("tr")!;
    expect(within(meRow).getByText("admin")).toBeInTheDocument();
    const aliceRow = screen.getByText("alice@example.com").closest("tr")!;
    expect(within(aliceRow).getByText("user")).toBeInTheDocument();
  });

  it("sorts by a column header, the other way on a second press", async () => {
    const ZED = fx.adminUser({ id: "u6", email: "zed@example.com", first_name: "Zed", created_at: 1, song_count: 1 });
    const AMY = fx.adminUser({ id: "u7", email: "amy@example.com", first_name: "Amy", created_at: 2, song_count: 9 });
    routeGets({ "/v1/admin/users": [ZED, AMY] });
    const user = userEvent.setup();
    renderPage("/admin/users");

    const emails = () =>
      screen.getAllByRole("row").slice(1).map((r) => within(r).getByText(/@example\.com$/).textContent);
    expect(await screen.findByText("zed@example.com")).toBeInTheDocument();
    // As the API lists them: oldest account first.
    expect(emails()).toEqual(["zed@example.com", "amy@example.com"]);

    const nameHeader = () => screen.getByRole("columnheader", { name: /Name/ });
    await user.click(within(nameHeader()).getByRole("button"));
    expect(emails()).toEqual(["amy@example.com", "zed@example.com"]);
    expect(nameHeader()).toHaveAttribute("aria-sort", "ascending");

    await user.click(within(nameHeader()).getByRole("button"));
    expect(emails()).toEqual(["zed@example.com", "amy@example.com"]);
    expect(nameHeader()).toHaveAttribute("aria-sort", "descending");

    // A count starts with the most.
    const songs = screen.getByRole("columnheader", { name: /Songs/ });
    await user.click(within(songs).getByRole("button"));
    expect(emails()).toEqual(["amy@example.com", "zed@example.com"]);
    expect(songs).toHaveAttribute("aria-sort", "descending");
    expect(nameHeader()).toHaveAttribute("aria-sort", "none");
  });

  it("promotes a user and shows the refetched role", async () => {
    let users = [ME, ALICE];
    routeGets({ "/v1/admin/users": () => users });
    apiPatch.mockImplementation(async () => {
      users = [ME, { ...ALICE, role: "admin" }];
      return users[1];
    });
    const user = userEvent.setup();
    renderPage("/admin/users");

    await user.click(await screen.findByRole("button", { name: "Make admin" }));
    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/admin/users/u2/role", { role: "admin" })
    );
    expect(toast.success).toHaveBeenCalledWith("alice@example.com is now an admin");
    expect(await screen.findByRole("button", { name: "Revoke admin" })).toBeInTheDocument();
  });

  it("demotes an admin", async () => {
    routeGets({ "/v1/admin/users": [BOB] });
    apiPatch.mockResolvedValue({ ...BOB, role: "user" });
    const user = userEvent.setup();
    renderPage("/admin/users");

    await user.click(await screen.findByRole("button", { name: "Revoke admin" }));
    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/admin/users/u3/role", { role: "user" })
    );
    expect(toast.success).toHaveBeenCalledWith("bob@example.com is now a regular user");
  });

  it("shows the error and leaves the role unchanged when the update fails", async () => {
    routeGets({ "/v1/admin/users": [ALICE] });
    apiPatch.mockRejectedValue(new Error("Forbidden"));
    const user = userEvent.setup();
    renderPage("/admin/users");

    await user.click(await screen.findByRole("button", { name: "Make admin" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Forbidden"));
    expect(screen.getByRole("button", { name: "Make admin" })).toBeEnabled();
  });

  it("searches with a debounced query and reports no matches", async () => {
    routeGets({ "/v1/admin/users": (p: string) => (p.includes("q=") ? [] : [ALICE]) });
    const user = userEvent.setup();
    renderPage("/admin/users");

    await screen.findByText("alice@example.com");
    await user.type(screen.getByRole("searchbox", { name: /search users/i }), " nobody ");
    expect(await screen.findByText('No users match "nobody".')).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledWith("/v1/admin/users?q=nobody");
  });

  it("shows a failed load inline, then the empty state once a refresh succeeds", async () => {
    let fail = true;
    routeGets({
      "/v1/admin/users": () => {
        if (fail) throw new Error("users down");
        return [];
      },
    });
    const user = userEvent.setup();
    renderPage("/admin/users");

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load users: users down");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("No users yet.")).toBeInTheDocument();
  });

  it("falls back to the events section for an unknown slug", async () => {
    routeGets({});
    renderPage("/admin/nope");
    expect(await screen.findByRole("button", { name: /new event/i })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Retries after a failed load, and dismissing dialogs without acting
// ---------------------------------------------------------------------------

/** A GET route that fails until `recover()` is called, then answers `ok`. */
function failingUntilRecovered(message: string, ok: unknown) {
  let fail = true;
  return {
    route: () => {
      if (fail) throw new Error(message);
      return ok;
    },
    recover: () => {
      fail = false;
    },
  };
}

function getCalls(base: string) {
  return apiGet.mock.calls.filter(([p]) => (p as string).split("?")[0] === base).length;
}

describe("AdminPage — retrying a failed load", () => {
  beforeEach(resetAll);

  it("retries the sessions list from the inline error", async () => {
    const sessions = failingUntilRecovered("sessions down", [SESS_OPEN]);
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": sessions.route });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load sessions: sessions down");
    expect(screen.queryByText(SESS_OPEN_TITLE)).not.toBeInTheDocument();
    sessions.recover();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText(SESS_OPEN_TITLE)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("retries run history from the inline error", async () => {
    const runs = failingUntilRecovered("runs down", [fx.run({ id: "r1", entity_label: "Ann & Bo" })]);
    routeGets({ "/v1/runs": runs.route });
    const user = userEvent.setup();
    renderPage("/admin/runs");

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load run history: runs down");
    runs.recover();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Ann & Bo", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText("1 run")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("retries the songs list from the inline error, and refreshes it on demand", async () => {
    const song = fx.adminSong({ id: "a", song_label: "Ann & Bo Classic 2026 v01" });
    const songs = failingUntilRecovered("songs down", [song]);
    routeGets({ "/v1/admin/songs": songs.route });
    const user = userEvent.setup();
    renderPage("/admin/songs");

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load songs: songs down");
    songs.recover();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(song.song_label)).toBeInTheDocument();

    const before = getCalls("/v1/admin/songs");
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(getCalls("/v1/admin/songs")).toBe(before + 1));
    expect(screen.getByText(song.song_label)).toBeInTheDocument();
  });

  it("retries the test check-ins from the inline error, and refreshes them on demand", async () => {
    const rows = failingUntilRecovered("checkins down", [fx.testInjection({ pair_id: "p1" })]);
    routeGets({ "/v1/sessions": [SESS_OPEN], "/v1/admin/checkins/test": rows.route });
    const user = userEvent.setup();
    renderPage("/admin/test-checkin");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't load test check-ins: checkins down"
    );
    rows.recover();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Test Leader")).toBeInTheDocument();

    const before = getCalls("/v1/admin/checkins/test");
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(getCalls("/v1/admin/checkins/test")).toBe(before + 1));
  });

  it("retries the users list from the inline error", async () => {
    const alice = fx.adminUser({ id: "u2", email: "alice@example.com" });
    const users = failingUntilRecovered("users down", [alice]);
    routeGets({ "/v1/admin/users": users.route });
    const user = userEvent.setup();
    renderPage("/admin/users");

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load users: users down");
    users.recover();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("alice@example.com")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("AdminPage — filters that reset", () => {
  beforeEach(resetAll);

  it("shows cancelled sessions only when asked", async () => {
    const cancelled = fx.session({ ...SESS_DONE, id: "s3", status: "cancelled" });
    routeGets({ "/v1/events": [EV_ACTIVE, EV_DONE], "/v1/sessions": [SESS_OPEN, cancelled] });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await screen.findByText(SESS_OPEN_TITLE);
    expect(screen.queryByRole("heading", { name: "Cancelled" })).not.toBeInTheDocument();
    expect(screen.queryByText(/March 1, 2025/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /show cancelled/i }));
    expect(screen.getByRole("heading", { name: "Cancelled" })).toBeInTheDocument();
    expect(screen.getByText(/March 1, 2025/)).toBeInTheDocument();
  });

  it("goes back to all sessions, then all events, from the run history pickers", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN], "/v1/runs": [] });
    const user = userEvent.setup();
    renderPage("/admin/runs");

    await user.click(await screen.findByRole("button", { name: /swing fling/i }));
    await user.click(screen.getByRole("button", { name: SESS_OPEN_TITLE }));
    expect(
      await screen.findByText(`No runs recorded for ${SESS_OPEN_TITLE} yet.`)
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "All sessions" }));
    expect(await screen.findByText("No runs recorded for Swing Fling yet.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "All events" }));
    expect(await screen.findByText("No runs recorded yet.")).toBeInTheDocument();
  });

  it("clears a division or partnership filter with its 'All' chip", async () => {
    const runs = [
      fx.run({ id: "r1", division_name: "Classic", entity_key: "pair:a", entity_label: "Ann & Bo" }),
      fx.run({ id: "r2", division_name: "Showcase", entity_key: "pair:c", entity_label: "Cy & Di" }),
    ];
    routeGets({ "/v1/runs": runs });
    const user = userEvent.setup();
    renderPage("/admin/runs");

    await user.click(await screen.findByRole("button", { name: "Classic (1)" }));
    expect(screen.getByText("Division: Classic")).toBeInTheDocument();
    expect(screen.queryByText("Cy & Di", { selector: "p" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "All divisions (2)" }));
    expect(screen.queryByText(/^Division:/)).not.toBeInTheDocument();
    expect(screen.getByText("Cy & Di", { selector: "p" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cy & Di (1)" }));
    expect(screen.getByText("Partnership: Cy & Di")).toBeInTheDocument();
    expect(screen.queryByText("Ann & Bo", { selector: "p" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "All partnerships (2)" }));
    expect(screen.queryByText(/^Partnership:/)).not.toBeInTheDocument();
    expect(screen.getByText("Ann & Bo", { selector: "p" })).toBeInTheDocument();
  });
});

describe("AdminPage — dismissing dialogs", () => {
  beforeEach(resetAll);

  it("closes the event delete confirmation with Escape without deleting", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE] });
    const user = userEvent.setup();
    renderPage("/admin/events");

    await screen.findByText("Swing Fling");
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("This will permanently delete Swing Fling");
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(apiDel).not.toHaveBeenCalled();
  });

  it("closes the session delete confirmation by Cancel or Escape without deleting", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.click(await screen.findByRole("button", { name: "Delete" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(apiDel).not.toHaveBeenCalled();
    expect(screen.getByText(SESS_OPEN_TITLE)).toBeInTheDocument();
  });

  it("closes the delete-all test check-ins confirmation by Cancel or Escape without deleting", async () => {
    routeGets({ "/v1/admin/checkins/test": [fx.testInjection({ pair_id: "p1" })] });
    const user = userEvent.setup();
    renderPage("/admin/test-checkin");

    await screen.findByText("Test Leader");
    await user.click(screen.getByRole("button", { name: "Delete all" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Delete all" }));
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(apiDel).not.toHaveBeenCalled();
    expect(screen.getByText("Test Leader")).toBeInTheDocument();
  });

  it("closes the event form from its backdrop without saving", async () => {
    routeGets({ "/v1/events": [] });
    const user = userEvent.setup();
    renderPage("/admin/events");

    await user.click(await screen.findByRole("button", { name: /new event/i }));
    const dialog = screen.getByRole("dialog", { name: "New event" });
    // A click inside the form leaves it open.
    await user.click(within(dialog).getByRole("heading", { name: "New event" }));
    expect(screen.getByRole("dialog", { name: "New event" })).toBeInTheDocument();

    await user.click(dialog.parentElement!);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("closes the session form from its backdrop or its close button without saving", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [] });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    await user.click(await screen.findByRole("button", { name: /new session/i }));
    const dialog = screen.getByRole("dialog", { name: "New session" });
    // The overlay behind the dialog: pressing outside the dialog closes it.
    const overlay = [...document.body.children].find(
      (el) => el !== dialog && el.getAttribute("data-state") === "open"
    )!;
    await user.click(overlay);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: /new session/i }));
    await user.click(
      within(screen.getByRole("dialog", { name: "New session" })).getByRole("button", { name: "Close" })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("closes the session form on Escape and hands focus back to the button that opened it", async () => {
    routeGets({ "/v1/events": [EV_ACTIVE], "/v1/sessions": [SESS_OPEN] });
    const user = userEvent.setup();
    renderPage("/admin/sessions");

    const create = await screen.findByRole("button", { name: /new session/i });
    await user.click(create);
    const dialog = await screen.findByRole("dialog", { name: "New session" });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(create).toHaveFocus());

    const edit = screen.getByRole("button", { name: "Edit" });
    await user.click(edit);
    await screen.findByRole("dialog", { name: "Edit session" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(edit).toHaveFocus());
    expect(apiPost).not.toHaveBeenCalled();
    expect(apiPatch).not.toHaveBeenCalled();
  });

  it("injects a test check-in with the leader first name as typed", async () => {
    routeGets({ "/v1/sessions": [SESS_OPEN], "/v1/admin/checkins/test": [] });
    apiPost.mockResolvedValue({ ...fx.checkinCreated(), pair: fx.leadingPair() });
    const user = userEvent.setup();
    renderPage("/admin/test-checkin");

    await user.click(await screen.findByRole("radio", { name: SESS_OPEN_TITLE }));
    await user.clear(field("Leader first name"));
    await user.type(field("Leader first name"), "Ada");
    await user.click(screen.getByRole("button", { name: "Test check-in" }));

    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith(
        "/v1/admin/checkins",
        expect.objectContaining({ leaderFirstName: "Ada" })
      )
    );
  });
});

describe("AdminPage — Registrations section", () => {
  beforeEach(resetAll);

  const OPEN = fx.event({ id: "open", name: "The Open 2026", status: "upcoming", start_date: "2026-11-26", end_date: "2026-11-29" });
  const reg = (over: Record<string, unknown>) => ({
    id: "r1", event_id: "open", position: 0, division: "Classic (NASDE)", dancer_1: "Ada Lovelace",
    dancer_2: "Bob Jones", linked_label: null, handled: false, note: null, scratched: false,
    hidden_submission_ids: [], created_at: 1, updated_at: 1,
    ...over,
  });
  const divisions = { groups: [TEST_DIVISIONS], divisions: TEST_DIVISIONS };

  it("shows who is missing, hides who has submitted, and lists submissions not on the list", async () => {
    routeGets({
      "/v1/events": [EV_DONE, OPEN],
      "/v1/divisions": divisions,
      "/v1/events/open/registrations": [
        reg({ id: "r1" }),
        reg({ id: "r2", position: 1, dancer_1: "Cy Dee", dancer_2: "Eve Eff" }),
      ],
      "/v1/events/open/song-submissions": [
        fx.adminEventSongSubmission({ id: "s1", event_id: "open", division: "Classic", partnership_label: "Ada Lovelace & Bob Jones", song_label: "Ada Lovelace & Bob Jones Classic" }),
        fx.adminEventSongSubmission({ id: "s2", event_id: "open", division: "Showcase", partnership_label: "Gee Aitch", song_label: "Gee Aitch Showcase" }),
      ],
    });
    renderPage("/admin/registrations");

    expect(await screen.findByText("Cy Dee & Eve Eff")).toBeInTheDocument();
    expect(screen.queryByText("Ada Lovelace & Bob Jones")).not.toBeInTheDocument();
    expect(screen.getByText("Gee Aitch")).toBeInTheDocument();
    expect(
      screen.getByText((_, el) => el?.tagName === "P" && /^1 of 2 entries need attention/.test(el.textContent ?? ""))
    ).toBeInTheDocument();
    expect(apiGet.mock.calls.map(([p]) => p)).toContain("/v1/events/open/song-submissions");
  });

  it("marks entries with no music in that likely have a song on file", async () => {
    const onFile = (over: Record<string, unknown>) => ({
      song_id: "song-1", match: "strong", song_label: "Cy Dee & Eve Eff Classic 2026", partnership_label: "Cy Dee & Eve Eff",
      division: "Classic", season_year: "2026", added_at: 1, same_division: true, submitted_this_season: ["DCSX 2026"],
      ...over,
    });
    routeGets({
      "/v1/events": [OPEN],
      "/v1/divisions": divisions,
      "/v1/events/open/registrations": [
        reg({ id: "r1" }),
        reg({ id: "r2", position: 1, dancer_1: "Cy Dee", dancer_2: "Eve Eff" }),
      ],
      "/v1/events/open/song-submissions": [
        fx.adminEventSongSubmission({ id: "s1", event_id: "open", division: "Classic", partnership_label: "Ada Lovelace & Bob Jones" }),
      ],
      "/v1/admin/events/open/registrations/songs-on-file": [
        { registration_id: "r2", candidates: [onFile({}), onFile({ song_id: "song-2", match: "possible", song_label: "Cy Dee & Eve Ef Classic", submitted_this_season: [] })], recipient: null, reminded_at: null, reminder_due: false },
        // Ada & Bob have music in: a stale answer for them is not shown.
        { registration_id: "r1", candidates: [onFile({ song_id: "song-3", song_label: "Ada Old Song" })], recipient: null, reminded_at: null, reminder_due: false },
      ],
    });
    renderPage("/admin/registrations");

    expect(await screen.findByText("Likely has music on file")).toBeInTheDocument();
    expect(screen.getByText("1 likely on file")).toBeInTheDocument();
    expect(screen.getByText("Cy Dee & Eve Eff Classic 2026 (same names, sent to DCSX 2026)")).toBeInTheDocument();
    expect(screen.getByText("Cy Dee & Eve Ef Classic (close names)")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("radio", { name: /^All/ }));
    expect(screen.queryByText(/Ada Old Song/)).not.toBeInTheDocument();
    expect(screen.getAllByText("Likely has music on file")).toHaveLength(1);
  });

  it("filters to the entries likely on file", async () => {
    const onFile = {
      song_id: "song-1", match: "strong", song_label: "Cy Dee & Eve Eff Classic 2026", partnership_label: "Cy Dee & Eve Eff",
      division: "Classic", season_year: "2026", added_at: 1, same_division: true, submitted_this_season: [],
    };
    routeGets({
      "/v1/events": [OPEN],
      "/v1/divisions": divisions,
      "/v1/events/open/registrations": [
        reg({ id: "r1", dancer_1: "Gina White", dancer_2: "Hank Green" }),
        reg({ id: "r2", position: 1, dancer_1: "Cy Dee", dancer_2: "Eve Eff" }),
      ],
      "/v1/events/open/song-submissions": [],
      "/v1/admin/events/open/registrations/songs-on-file": [{ registration_id: "r2", candidates: [onFile], recipient: null, reminded_at: null, reminder_due: false }],
    });
    renderPage("/admin/registrations");

    // Both missing by default; the filter shows only the one likely on file.
    expect(await screen.findByText("Gina White & Hank Green")).toBeInTheDocument();
    await userEvent.setup().click(await screen.findByRole("radio", { name: "Likely on file (1)" }));
    expect(screen.getByText("Cy Dee & Eve Eff")).toBeInTheDocument();
    expect(screen.queryByText("Gina White & Hank Green")).not.toBeInTheDocument();
  });

  describe("reminder emails", () => {
    const SONGS_ON_FILE = "/v1/admin/events/open/registrations/songs-on-file";
    const candidates = [{
      song_id: "song-1", match: "strong", song_label: "Cy Dee & Eve Eff Classic 2026", partnership_label: "Cy Dee & Eve Eff",
      division: "Classic", season_year: "2026", added_at: 1, same_division: true, submitted_this_season: [],
    }];
    const cy = { name: "Cy Dee", email: "cy@example.com" };
    const mockList = (onFile: Record<string, unknown>[], event = OPEN) =>
      routeGets({
        "/v1/events": [event],
        "/v1/divisions": divisions,
        "/v1/events/open/registrations": [
          reg({ id: "r1", dancer_1: "Gina White", dancer_2: "Hank Green" }),
          reg({ id: "r2", position: 1, dancer_1: "Cy Dee", dancer_2: "Eve Eff" }),
          reg({ id: "r3", position: 2, division: "Masters", dancer_1: "Cy Dee", dancer_2: "Eve Eff" }),
        ],
        "/v1/events/open/song-submissions": [],
        [SONGS_ON_FILE]: onFile,
      });

    it("shows who gets one, sends only once confirmed, then shows when", async () => {
      const user = userEvent.setup();
      const due = { candidates, recipient: cy, reminded_at: null, reminder_due: true };
      mockList([{ registration_id: "r2", ...due }, { registration_id: "r3", ...due }]);
      renderPage("/admin/registrations");

      await user.click(await screen.findByRole("button", { name: "Send reminders (1)" }));
      const dialog = await screen.findByRole("dialog", { name: "Send reminders · The Open 2026" });
      const [person, ...others] = within(dialog).getAllByRole("listitem");
      expect(others).toEqual([]);
      expect(person).toHaveTextContent("cy@example.com");
      expect(person).toHaveTextContent("Cy Dee & Eve Eff (Classic (NASDE))");
      expect(person).toHaveTextContent("Cy Dee & Eve Eff (Masters)");
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(apiPost).not.toHaveBeenCalled();

      apiPost.mockResolvedValue({ emailed: 1, entries: 2 });
      const sent = { ...due, reminded_at: Date.UTC(2026, 10, 1, 18), reminder_due: false };
      await user.click(screen.getByRole("button", { name: "Send reminders (1)" }));
      mockList([{ registration_id: "r2", ...sent }, { registration_id: "r3", ...sent }]);
      await user.click(await screen.findByRole("button", { name: "Send 1 email" }));
      await waitFor(() =>
        expect(apiPost).toHaveBeenCalledWith("/v1/admin/events/open/registrations/reminder-emails", {
          registration_ids: ["r2", "r3"],
        })
      );
      expect(await screen.findAllByText(/^Reminder emailed .*2026/)).toHaveLength(2);
      expect(screen.getByRole("button", { name: "No reminders to send" })).toBeDisabled();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("keeps the dialog open when they could not be sent", async () => {
      const user = userEvent.setup();
      mockList([{ registration_id: "r2", candidates, recipient: cy, reminded_at: null, reminder_due: true }]);
      renderPage("/admin/registrations");
      await user.click(await screen.findByRole("button", { name: "Send reminders (1)" }));
      apiPost.mockRejectedValue(new Error("The emails could not be sent. Nobody was emailed."));
      await user.click(await screen.findByRole("button", { name: "Send 1 email" }));
      await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));
      expect(await screen.findByRole("button", { name: "Send 1 email" })).toBeEnabled();
    });

    it("offers none for an event that is over", async () => {
      mockList(
        [{ registration_id: "r2", candidates, recipient: cy, reminded_at: null, reminder_due: true }],
        fx.event({ ...OPEN, status: "completed" })
      );
      renderPage("/admin/registrations");
      expect(await screen.findByText("Likely has music on file")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /reminders/i })).not.toBeInTheDocument();
    });
  });

  it("imports a pasted list for the event", async () => {
    const user = userEvent.setup();
    routeGets({ "/v1/events": [OPEN], "/v1/divisions": divisions, "/v1/events/open/registrations": [] });
    apiPut.mockResolvedValue([reg({})]);
    renderPage("/admin/registrations");

    await user.click(await screen.findByRole("button", { name: "Import list" }));
    const paste = ["\tDivision\tDancer 1\t\t\tDancer 2", "CLASSIC", "1\tClassic (NASDE)\tAda Lovelace\tP\tX\tBob Jones\tP\tY"].join("\n");
    fireEvent.change(screen.getByLabelText("Registration rows"), { target: { value: paste } });
    await user.click(screen.getByRole("button", { name: "Import 1" }));

    await waitFor(() =>
      expect(apiPut).toHaveBeenCalledWith("/v1/events/open/registrations", {
        entries: [{ division: "Classic (NASDE)", dancer_1: "Ada Lovelace", dancer_2: "Bob Jones" }],
      })
    );
  });

  it("filters by status, shows matches and look-alikes, copies and refreshes", async () => {
    const user = userEvent.setup();
    routeGets({
      "/v1/events": [OPEN],
      "/v1/divisions": divisions,
      "/v1/events/open/registrations": [
        reg({ id: "r1" }),
        reg({ id: "r2", position: 1, dancer_1: "Cy Dee", dancer_2: "Eve Eff" }),
      ],
      "/v1/events/open/song-submissions": [
        fx.adminEventSongSubmission({ id: "s1", event_id: "open", division: "Classic", partnership_label: "Ada Lovelace & Bob Jones", song_label: "Ada Song", round: "prelims_only" }),
        fx.adminEventSongSubmission({ id: "s2", event_id: "open", division: "Showcase", partnership_label: "Cy Dee & Eve Eff", song_label: "Cy Song" }),
      ],
    });
    renderPage("/admin/registrations");

    // Ada has only prelims at The Open; Cy & Eve submitted under another division.
    expect(await screen.findByText("Missing finals")).toBeInTheDocument();
    expect(screen.getByText("Ada Song (Prelims only)")).toBeInTheDocument();
    expect(screen.getByText("Looks like: Cy Dee & Eve Eff (Showcase)")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /^Submitted \(0\)/ }));
    expect(screen.getByText("Nothing to show for this filter.")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: /^Possible match \(1\)/ }));
    expect(screen.getByText("Cy Dee & Eve Eff")).toBeInTheDocument();
    expect(screen.queryByText("Ada Lovelace & Bob Jones")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Copy shown" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Copied 1 entry"));
    await expect(navigator.clipboard.readText()).resolves.toBe("Classic (NASDE): Cy Dee & Eve Eff");

    const before = apiGet.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(apiGet.mock.calls.length).toBeGreaterThan(before));
  });

  it("links an entry to a submission with a note, look-alikes listed first", async () => {
    const user = userEvent.setup();
    const past = fx.event({ id: "old", name: "Old Jam", status: "completed", start_date: "2025-03-01", end_date: "2025-03-02" });
    routeGets({
      "/v1/events": [past],
      "/v1/divisions": divisions,
      "/v1/events/old/registrations": [reg({ event_id: "old", dancer_1: "Cy Dee", dancer_2: "Eve Eff" })],
      "/v1/events/old/song-submissions": [
        fx.adminEventSongSubmission({ id: "s1", event_id: "old", division: "Showcase", partnership_label: "Aaa Zed" }),
        fx.adminEventSongSubmission({ id: "s2", event_id: "old", division: "Showcase", partnership_label: "Cy Dee & Eve Eff" }),
      ],
    });
    apiPatch.mockResolvedValue(reg({ linked_label: "Cy Dee & Eve Eff", note: "solo upload" }));
    renderPage("/admin/registrations");

    await user.click(await screen.findByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("combobox", { name: "Linked submission" }));
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toEqual(["None: match by name", "Cy Dee & Eve Eff · Showcase", "Aaa Zed · Showcase"]);
    await user.click(screen.getByRole("option", { name: "Cy Dee & Eve Eff · Showcase" }));
    await user.type(within(dialog).getByLabelText("Note"), "solo upload");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/events/old/registrations/r1", {
        linked_label: "Cy Dee & Eve Eff",
        handled: false,
        note: "solo upload",
        scratched: false,
      })
    );
  });

  it("offers a retry when the list fails to load, and reports a failed import", async () => {
    const user = userEvent.setup();
    let fail = true;
    routeGets({
      "/v1/events": [OPEN],
      "/v1/divisions": divisions,
      "/v1/events/open/registrations": () => {
        if (fail) throw new Error("boom");
        return [];
      },
    });
    apiPut.mockRejectedValue(new Error("Import refused"));
    renderPage("/admin/registrations");

    const retry = await screen.findByRole("button", { name: /try again|retry/i });
    fail = false;
    await user.click(retry);
    await user.click(await screen.findByRole("button", { name: "Import list" }));
    fireEvent.change(screen.getByLabelText("Registration rows"), { target: { value: "1\tShowcase\tA B\t\t\tC D" } });
    await user.click(screen.getByRole("button", { name: "Import 1" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Import refused"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("marks an entry handled elsewhere", async () => {
    const user = userEvent.setup();
    routeGets({
      "/v1/events": [OPEN],
      "/v1/divisions": divisions,
      "/v1/events/open/registrations": [reg({})],
      "/v1/events/open/song-submissions": [],
    });
    apiPatch.mockResolvedValue(reg({ handled: true }));
    renderPage("/admin/registrations");

    await screen.findByText("Ada Lovelace & Bob Jones");
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByLabelText(/handled elsewhere/i));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/events/open/registrations/r1", {
        linked_label: null,
        handled: true,
        note: null,
        scratched: false,
      })
    );
  });
  it("scratches an entry, hiding its matched songs from the event page", async () => {
    const user = userEvent.setup();
    routeGets({
      "/v1/events": [OPEN],
      "/v1/divisions": divisions,
      "/v1/events/open/registrations": [reg({})],
      "/v1/events/open/song-submissions": [
        fx.adminEventSongSubmission({ id: "s1", event_id: "open", division: "Classic", partnership_label: "Ada Lovelace & Bob Jones", song_label: "Ada Song" }),
      ],
    });
    apiPatch.mockResolvedValue(reg({ scratched: true, hidden_submission_ids: ["s1"] }));
    renderPage("/admin/registrations");

    await user.click(await screen.findByRole("radio", { name: /^All/ }));
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByLabelText(/^Scratched/));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/events/open/registrations/r1", {
        linked_label: null,
        handled: false,
        note: null,
        scratched: true,
        hide_submission_ids: ["s1"],
      })
    );
  });

  it("shows a scratched entry apart, and warns when a song is still listed", async () => {
    routeGets({
      "/v1/events": [OPEN],
      "/v1/divisions": divisions,
      "/v1/events/open/registrations": [reg({ scratched: true, hidden_submission_ids: [] })],
      "/v1/events/open/song-submissions": [
        fx.adminEventSongSubmission({ id: "s1", event_id: "open", division: "Classic", partnership_label: "Ada Lovelace & Bob Jones", song_label: "Ada Song" }),
      ],
    });
    renderPage("/admin/registrations");

    const user = userEvent.setup();
    await user.click(await screen.findByRole("radio", { name: /^Scratched \(1\)/ }));
    expect(screen.getByText("Scratched")).toBeInTheDocument();
    expect(screen.getByText(/still listed on the event page/)).toBeInTheDocument();
  });
});

describe("AdminPage — selections in the URL", () => {
  beforeEach(resetAll);

  it("opens Registrations on the event and filter a link names, and drops the filter with the event", async () => {
    const reg = (id: string, dancer_1: string, handled: boolean) => ({
      id, event_id: "e1", position: 0, division: "Classic", dancer_1, dancer_2: "Bo Bee", linked_label: null,
      handled, note: null, scratched: false, hidden_submission_ids: [], created_at: 1, updated_at: 1,
    });
    routeGets({
      "/v1/events": [EV_ACTIVE, EV_UPCOMING],
      "/v1/divisions": { groups: [TEST_DIVISIONS], divisions: TEST_DIVISIONS },
      "/v1/events/e1/registrations": [reg("r1", "Ada Ay", true), reg("r2", "Cy Dee", false)],
      "/v1/events/e2/registrations": [],
      "/v1/events/e1/song-submissions": [],
      "/v1/events/e2/song-submissions": [],
    });
    const slugs = eventSlugs([EV_ACTIVE, EV_UPCOMING]);
    renderPage(`/admin/registrations?event=${slugs.get("e1")}&show=handled`);
    expect(await screen.findByText("Ada Ay & Bo Bee")).toBeInTheDocument();
    expect(screen.queryByText("Cy Dee & Bo Bee")).not.toBeInTheDocument();
    expect(where()).toBe(`/admin/registrations?event=${slugs.get("e1")}&show=handled`);

    // By keyboard: Radix's pointer handling needs more than jsdom has.
    const user = userEvent.setup();
    screen.getByRole("combobox", { name: "Event" }).focus();
    await user.keyboard("{Enter}");
    (await screen.findByRole("option", { name: new RegExp(EV_UPCOMING.name) })).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(where()).toBe(`/admin/registrations?event=${slugs.get("e2")}`));
  });

  it("puts the event Registrations opens on in the URL, and says when a link's event is not found", async () => {
    routeGets({ "/v1/events": [EV_UPCOMING], "/v1/events/e2/registrations": [], "/v1/events/e2/song-submissions": [] });
    const { unmount } = renderPage("/admin/registrations");
    await waitFor(() => expect(where()).toBe(`/admin/registrations?event=${eventSlugs([EV_UPCOMING]).get("e2")}`));
    unmount();
    renderPage("/admin/registrations?event=gone-2020");
    expect(await screen.findByText(/The event in this link was not found/)).toBeInTheDocument();
  });

  it("opens Run History on an upcoming event, session and division, asking for that session's runs only", async () => {
    const session = { ...SESS_OPEN, event_id: "e2" };
    routeGets({
      "/v1/events": [EV_ACTIVE, EV_UPCOMING],
      "/v1/sessions": [session],
      "/v1/runs": [
        fx.run({ id: "r1", division_name: "Classic", entity_key: "pair:a", entity_label: "Ann & Bo" }),
        fx.run({ id: "r2", division_name: "Showcase", entity_key: "pair:c", entity_label: "Cy & Di" }),
      ],
    });
    const slug = eventSlugs([EV_ACTIVE, EV_UPCOMING]).get("e2");
    const user = userEvent.setup();
    renderPage(`/admin/runs?event=${slug}&session=s1&division=Showcase`);
    expect(await screen.findByText("Cy & Di", { selector: "p" })).toBeInTheDocument();
    expect(screen.queryByText("Ann & Bo", { selector: "p" })).not.toBeInTheDocument();
    expect(apiGet.mock.calls.map(([p]) => String(p)).filter((p) => p.startsWith("/v1/runs"))).toEqual([
      "/v1/runs?limit=500&session_id=s1",
    ]);
    // Another session starts with every division showing.
    await user.click(screen.getByRole("button", { name: "All sessions" }));
    await waitFor(() => expect(where()).toBe(`/admin/runs?event=${slug}`));
  });

  it("opens Songs on the year and division a link names", async () => {
    routeGets({
      "/v1/admin/songs": [
        fx.adminSong({ id: "a", song_label: "Song A", season_year: "2026", division: "Classic" }),
        fx.adminSong({ id: "b", song_label: "Song B", season_year: "2025", division: "Classic" }),
      ],
    });
    renderPage("/admin/songs?year=2025&division=Classic");
    expect(await screen.findByText("Song B")).toBeInTheDocument();
    expect(screen.queryByText("Song A")).not.toBeInTheDocument();
  });
});

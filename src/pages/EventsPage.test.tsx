// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const apiGet = vi.fn();
// Stable client reference — see SongsPage.test for why this matters.
const apiClient = {
  get: apiGet,
  post: vi.fn(),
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

import EventsPage from "./EventsPage";
import { toast } from "sonner";
import type { EventStatus, SessionStatus } from "@/schemas";
import { fx } from "@/test/fixtures";
import { renderWithQueryClient } from "@/test/render";

// ---------------------------------------------------------------------------
// Setup + teardown
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Fixtures + helpers
// ---------------------------------------------------------------------------

function makeEvent(opts: {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: EventStatus;
  seasonYear?: string;
  timezone?: string;
}) {
  return fx.event({
    id: opts.id,
    name: opts.name,
    start_date: opts.startDate,
    end_date: opts.endDate,
    status: opts.status,
    season_year: opts.seasonYear ?? "2026",
    timezone: opts.timezone ?? "America/Chicago",
  });
}

function makeSession(opts: { id: string; eventId: string | null; status?: SessionStatus }) {
  return fx.session({
    id: opts.id,
    event_id: opts.eventId,
    name: "session",
    date: "2026-06-01",
    status: opts.status ?? "scheduled",
    checkin_opens_at: 1,
    floor_trial_starts_at: 2,
    floor_trial_ends_at: 3,
  });
}

function renderPage() {
  return renderWithQueryClient(
    <MemoryRouter>
      <EventsPage />
    </MemoryRouter>
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("EventsPage", () => {
  it("shows loading state while fetching events", async () => {
    // apiGet never resolves — frozen promise keeps loading state active.
    apiGet.mockImplementation(() => new Promise(() => {}));

    const { container } = renderPage();

    // Wait a tick to allow render to complete
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Skeleton elements render with the "animate-pulse" Tailwind class.
    const skeletons = container.querySelectorAll(".animate-pulse");
    expect(skeletons.length).toBeGreaterThan(0);
  });

  it("renders event names when events are returned", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") {
        return Promise.resolve([
          makeEvent({
            id: "ev1",
            name: "Summer Nationals",
            startDate: "2026-06-01",
            endDate: "2026-06-05",
            status: "upcoming",
          }),
          makeEvent({
            id: "ev2",
            name: "Winter Championship",
            startDate: "2026-12-01",
            endDate: "2026-12-05",
            status: "upcoming",
          }),
        ]);
      }
      return Promise.resolve([]);
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText("Summer Nationals").length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText("Winter Championship").length).toBeGreaterThan(0);
  });

  it.each([
    [true, { available: true, amount: 9900, currency: "usd" }],
    [false, { available: false, amount: null, currency: null }],
  ])("links to adding an event: %s", async (shown, offer) => {
    apiGet.mockImplementation((path: string) =>
      Promise.resolve(path === "/v1/event-purchases/offer" ? offer : [])
    );
    renderPage();
    await screen.findByText(/No current or upcoming events/);
    await waitFor(() => expect(screen.queryAllByRole("link", { name: /Add your event/ })).toHaveLength(shown ? 1 : 0));
  });

  it("shows 'no events' empty state when API returns empty array", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") return Promise.resolve([]);
      return Promise.resolve([]);
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText(/no current or upcoming events/i).length).toBeGreaterThan(0);
    });
  });

  it("lists only active and upcoming events, hiding completed and cancelled", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") {
        return Promise.resolve([
          makeEvent({
            id: "ev1",
            name: "Active Event",
            startDate: "2026-04-29",
            endDate: "2026-05-02",
            status: "active",
          }),
          makeEvent({
            id: "ev2",
            name: "Upcoming Event",
            startDate: "2026-06-01",
            endDate: "2026-06-05",
            status: "upcoming",
          }),
          makeEvent({
            id: "ev3",
            name: "Completed Event",
            startDate: "2026-03-01",
            endDate: "2026-03-05",
            status: "completed",
          }),
        ]);
      }
      return Promise.resolve([]);
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText("Active Event").length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText("Upcoming Event").length).toBeGreaterThan(0);

    // Past events stay off the listing entirely.
    expect(screen.queryByText("Completed Event")).toBeNull();
    expect(screen.queryByText("completed")).toBeNull();
  });

  it("shows a failed events load inline, not as an empty listing", async () => {
    const errorMsg = "Failed to load events";
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") {
        return Promise.reject(new Error(errorMsg));
      }
      return Promise.resolve([]);
    });

    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(`Couldn't load events: ${errorMsg}`);
    expect(screen.queryByText(/no current or upcoming events/i)).not.toBeInTheDocument();
  });

  it("still lists the events and reports the sessions error when only sessions fail", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") {
        return Promise.resolve([
          makeEvent({
            id: "ev1",
            name: "Summer Nationals",
            startDate: "2026-06-01",
            endDate: "2026-06-05",
            status: "upcoming",
          }),
        ]);
      }
      return Promise.reject(new Error("Sessions unavailable"));
    });

    renderPage();

    expect(await screen.findByRole("link", { name: /summer nationals/i })).toHaveAttribute(
      "href",
      "/events/summer-nationals-2026"
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/sessions unavailable/i);
    expect(screen.queryByText(/floor trials:/i)).not.toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("renders each event as a card link to its readable /events/<name-year> URL, with no table", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") {
        return Promise.resolve([
          makeEvent({
            id: "ev1",
            name: "Summer Nationals",
            startDate: "2026-06-01",
            endDate: "2026-06-05",
            status: "upcoming",
          }),
        ]);
      }
      return Promise.resolve([]);
    });

    const { container } = renderPage();

    await waitFor(() => {
      const link = screen.getByRole("link", { name: /summer nationals/i });
      expect(link.getAttribute("href")).toBe("/events/summer-nationals-2026");
    });
    // Card view: the old desktop table markup is gone entirely, so there is
    // one card per event rather than a duplicated mobile + desktop pair.
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getAllByText("Summer Nationals")).toHaveLength(1);
  });

  it("renders dates in single-date or range format", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") {
        return Promise.resolve([
          makeEvent({
            id: "ev1",
            name: "Single Day Event",
            startDate: "2026-06-15",
            endDate: "2026-06-15",
            status: "upcoming",
          }),
          makeEvent({
            id: "ev2",
            name: "Multi Day Event",
            startDate: "2026-07-01",
            endDate: "2026-07-05",
            status: "upcoming",
          }),
        ]);
      }
      return Promise.resolve([]);
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText("Single Day Event").length).toBeGreaterThan(0);
    });

    // Human dates, not the raw YYYY-MM-DD the API returns.
    expect(screen.getByText("June 15, 2026")).toBeInTheDocument();
    // Inside one month the month is stated once.
    expect(screen.getByText("July 1 – 5, 2026")).toBeInTheDocument();
  });

  it("breaks each event's floor trials into active, upcoming and completed", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") {
        return Promise.resolve([
          makeEvent({
            id: "ev1",
            name: "Summer Nationals",
            startDate: "2026-06-01",
            endDate: "2026-06-05",
            status: "upcoming",
          }),
          makeEvent({
            id: "ev2",
            name: "Winter Championship",
            startDate: "2026-12-01",
            endDate: "2026-12-05",
            status: "upcoming",
          }),
        ]);
      }
      if (path === "/v1/sessions") {
        return Promise.resolve([
          makeSession({ id: "s1", eventId: "ev1", status: "in_progress" }),
          makeSession({ id: "s2", eventId: "ev1", status: "scheduled" }),
          makeSession({ id: "s3", eventId: "ev1", status: "scheduled" }),
          makeSession({ id: "s4", eventId: "ev1", status: "completed" }),
          // Cancelled: nobody can turn up to it, so it is never surfaced.
          makeSession({ id: "s5", eventId: "ev1", status: "cancelled" }),
          makeSession({ id: "s6", eventId: "ev2", status: "scheduled" }),
          // Orphan session with no event — must not land on any card.
          makeSession({ id: "s7", eventId: null }),
        ]);
      }
      return Promise.resolve([]);
    });

    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText("Floor trials: 1 active · 2 upcoming · 1 completed")
      ).toBeInTheDocument()
    );
    // Empty buckets are omitted rather than padded with zeroes.
    expect(screen.getByText("Floor trials: 1 upcoming")).toBeInTheDocument();
  });

  it("says so in words for an event with no sessions", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") {
        return Promise.resolve([
          makeEvent({
            id: "ev1",
            name: "Summer Nationals",
            startDate: "2026-06-01",
            endDate: "2026-06-05",
            status: "upcoming",
          }),
        ]);
      }
      return Promise.resolve([]);
    });

    renderPage();

    await waitFor(() =>
      expect(screen.getByText("Floor trials: none scheduled yet")).toBeInTheDocument()
    );
  });

  it("shows the timezone badge on each card", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") {
        return Promise.resolve([
          makeEvent({
            id: "ev1",
            name: "Summer Nationals",
            startDate: "2026-06-01",
            endDate: "2026-06-05",
            status: "upcoming",
            seasonYear: "2026",
            timezone: "America/Chicago",
          }),
        ]);
      }
      return Promise.resolve([]);
    });

    renderPage();

    // CDT in June; the assertion stays DST-agnostic.
    await waitFor(() => expect(screen.getByText(/^C[DS]T$/)).toBeInTheDocument());
    // The season badge was dropped — the card leads with status alone.
    expect(screen.queryByText(/season/i)).toBeNull();
  });
});

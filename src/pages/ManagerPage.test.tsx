// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiGet = vi.fn();
const apiPost = vi.fn();
const apiPatch = vi.fn();
const apiDel = vi.fn();
const apiClient = {
  get: apiGet,
  post: apiPost,
  patch: apiPatch,
  del: apiDel,
  postForm: vi.fn(),
};

vi.mock("@/api/client", () => ({
  useApiClient: () => apiClient,
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock("@/hooks/useAuthMe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useAuthMe")>()),
  useAuthMe: () => ({
    me: { id: "admin_1", email: "admin@example.com", role: "admin" },
    loading: false,
    isAdmin: true,
  }),
}));

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken: () => Promise.resolve("fake-token") }),
}));

import ManagerPage from "./ManagerPage";
import { fx } from "@/test/fixtures";
import { toast } from "sonner";
import { expectFieldError } from "@/test/fieldErrors";
import { renderWithQueryClient } from "@/test/render";
import { useEventDivisions } from "@/hooks/useEventDivisions";
import { CHOSEN_EVENT_DIVISIONS, LOADED_EVENT_DIVISIONS } from "@/test/divisions";

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + search}</output>;
}
const where = () => screen.getByTestId("where").textContent;

function renderPage(path: string = "/manager/active-sessions") {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/manager/:section" element={<ManagerPage />} />
      </Routes>
      <Where />
    </MemoryRouter>
  );
}

describe("ManagerPage — Event Songs section", () => {
  const EVENT = fx.event({
    id: "ev1",
    name: "Spring Classic",
    start_date: "2026-04-01",
    end_date: "2026-04-03",
    timezone: "America/Los_Angeles",
    status: "upcoming",
    created_by: "u1",
    created_at: 1,
    updated_at: 1,
  });

  function mockManagerGets(opts?: {
    events?: unknown[];
    submissions?: unknown[] | (() => Promise<unknown>);
  }) {
    const events = opts?.events ?? [EVENT];
    const submissions = opts?.submissions ?? [];
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") return Promise.resolve(events);
      if (path.startsWith("/v1/admin/event-song-submissions")) {
        return typeof submissions === "function"
          ? submissions()
          : Promise.resolve(submissions);
      }
      return Promise.resolve([]);
    });
  }

  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
    apiPatch.mockReset();
    apiDel.mockReset();
  });

  it("renders the event picker on /manager/event-songs", async () => {
    mockManagerGets();
    renderPage("/manager/event-songs");

    await waitFor(() => {
      expect(screen.getByText(/spring classic/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/select an event to view submitted songs/i)).toBeInTheDocument();
  });

  it("loads submissions when an event is selected and groups by division", async () => {
    mockManagerGets({
      submissions: [
        {
          id: "sub1",
          event_id: "ev1",
          event_name: "Spring Classic",
          division: "Classic",
          round: "prelims_and_finals",
          song_id: "s1",
          owner_user_id: "u-s1",
          song_label: "Sky High",
          partnership_label: "Alice & Bob",
          submitter_email: "alice@example.com",
          created_at: 1,
        },
        {
          id: "sub2",
          event_id: "ev1",
          event_name: "Spring Classic",
          division: "Strictly",
          round: "prelims_and_finals",
          song_id: "s2",
          owner_user_id: "u-s2",
          song_label: "Midnight",
          partnership_label: "Carol & Dan",
          submitter_email: "carol@example.com",
          created_at: 2,
        },
        {
          id: "sub3",
          event_id: "ev1",
          event_name: "Spring Classic",
          division: null,
          round: "prelims_and_finals",
          song_id: "s3",
          owner_user_id: "u-s3",
          song_label: "Untitled",
          partnership_label: "Eve Solo",
          submitter_email: "eve@example.com",
          created_at: 3,
        },
      ],
    });

    const user = userEvent.setup();
    renderPage("/manager/event-songs");

    await waitFor(() => {
      expect(screen.getByText(/spring classic/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /spring classic/i }));

    await waitFor(() => {
      expect(apiGet).toHaveBeenCalledWith(
        expect.stringMatching(/\/v1\/admin\/event-song-submissions\?event_id=ev1/)
      );
    });

    expect(await screen.findByRole("button", { name: /classic\s+1/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /strictly\s+1/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /unspecified\s+1/i })).toBeInTheDocument();
    // Divisions start collapsed: open each to see its songs.
    for (const name of [/classic\s+1/i, /strictly\s+1/i, /unspecified\s+1/i]) {
      await user.click(screen.getByRole("button", { name }));
    }
    expect(screen.getByText(/alice & bob/i)).toBeInTheDocument();
    expect(screen.getByText(/sky high/i)).toBeInTheDocument();
    expect(screen.getByText(/carol & dan/i)).toBeInTheDocument();
    expect(screen.getByText(/eve solo/i)).toBeInTheDocument();
  });

  it("shows a failed submissions load inline, not as an empty list", async () => {
    mockManagerGets({
      submissions: () => Promise.reject(new Error("not found")),
    });

    const user = userEvent.setup();
    renderPage("/manager/event-songs");

    await waitFor(() => {
      expect(screen.getByText(/spring classic/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /spring classic/i }));

    // A failed load is shown as one, never as an empty list.
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't load submitted songs: not found"
    );
    expect(screen.queryByText(/no songs submitted to this event yet/i)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^manager$/i })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Shared helpers for the remaining sections
// ---------------------------------------------------------------------------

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

/**
 * Routes /v1/admin/users so the search for `slowQuery` hangs until released,
 * and every other search answers at once with `fast`.
 */
function slowUserSearch(slowQuery: string, fast: unknown[]) {
  let release!: (rows: unknown[]) => void;
  routeGets({
    "/v1/admin/users": (path: string) =>
      path.endsWith(`?q=${slowQuery}`) ? new Promise((r) => { release = r; }) : fast,
  });
  return (rows: unknown[]) => release(rows);
}

function resetAll() {
  apiGet.mockReset();
  apiPost.mockReset();
  apiPatch.mockReset();
  apiDel.mockReset();
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
}

function queueCalls(kind: "active/staff" | "priority" | "non-priority") {
  return apiGet.mock.calls.filter(([p]) => (p as string).endsWith(`/${kind}`)).length;
}

// ---------------------------------------------------------------------------
// Active Sessions (live queue)
// ---------------------------------------------------------------------------

describe("ManagerPage — Active Sessions", () => {
  /** Noon UTC is the same calendar day in every US timezone the tests might run in. */
  const NOW = Date.UTC(2026, 4, 23, 17, 0);
  const TZ = "America/Chicago";
  const LIVE = fx.session({
    id: "live",
    event_id: "e1",
    status: "checkin_open",
    event_timezone: TZ,
    checkin_opens_at: NOW - 30 * 60_000,
    floor_trial_starts_at: NOW,
    floor_trial_ends_at: NOW + 120 * 60_000,
  });
  const LIVE_TITLE = "Saturday - 12:00 PM - May 23, 2026";

  beforeEach(() => {
    resetAll();
    // Fake only the polling clock; React Testing Library's waitFor keeps real timeouts.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("explains when nothing is scheduled for today", async () => {
    routeGets({
      "/v1/sessions": [fx.session({ id: "old", floor_trial_starts_at: NOW - 3 * 86_400_000 })],
    });
    renderPage();
    expect(
      await screen.findByText(/no floor-trial sessions scheduled for today/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open guide/i })).toHaveAttribute("href", "/guide");
  });

  it("picks today's sessions by the event's date, including one that runs past midnight", async () => {
    // 00:30 on May 24 in Chicago.
    vi.setSystemTime(Date.UTC(2026, 4, 24, 5, 30));
    const overnight = fx.session({
      id: "overnight",
      status: "in_progress",
      event_timezone: TZ,
      checkin_opens_at: Date.UTC(2026, 4, 24, 1, 0),
      floor_trial_starts_at: Date.UTC(2026, 4, 24, 2, 0),
      floor_trial_ends_at: Date.UTC(2026, 4, 24, 7, 0),
    });
    // May 23 in Chicago all day, though it ends on May 24 in UTC.
    const yesterday = fx.session({
      id: "yesterday",
      status: "completed",
      event_timezone: TZ,
      checkin_opens_at: Date.UTC(2026, 4, 23, 22, 0),
      floor_trial_starts_at: Date.UTC(2026, 4, 23, 23, 0),
      floor_trial_ends_at: Date.UTC(2026, 4, 24, 1, 0),
    });
    routeGets({ "/v1/sessions": [yesterday, overnight] });
    renderPage();

    const group = await screen.findByRole("radiogroup", { name: "Session" });
    expect(within(group).getAllByRole("radio").map((r) => r.textContent)).toEqual([
      "Saturday - 9:00 PM - May 23, 2026",
    ]);
  });

  it("lists today's sessions live-first and waits for a choice when more than one is live", async () => {
    const live2 = fx.session({ id: "live2", status: "in_progress", event_timezone: TZ, floor_trial_starts_at: NOW + 60 * 60_000 });
    const done = fx.session({ id: "done", status: "completed", event_timezone: TZ, floor_trial_starts_at: NOW - 60 * 60_000 });
    routeGets({ "/v1/sessions": [done, live2, LIVE] });
    renderPage();

    const group = await screen.findByRole("radiogroup", { name: "Session" });
    expect(within(group).getAllByRole("radio").map((r) => r.textContent)).toEqual([
      LIVE_TITLE,
      "Saturday - 1:00 PM - May 23, 2026",
      "Saturday - 11:00 AM - May 23, 2026 (completed)",
    ]);
    expect(screen.getByText(/choose a session above/i)).toBeInTheDocument();
    expect(queueCalls("active/staff")).toBe(0);
  });

  it("auto-selects the only live session and renders all three queues", async () => {
    routeGets({
      "/v1/sessions": [LIVE],
      "/v1/partners/leading-pairs": [fx.leadingPair({ id: "pair-9", display_name: "Pair From Map" })],
      "/v1/songs": [
        fx.song({
          id: "song-9",
          partnership_label: "Pair",
          division: "Classic",
          routine_name: "Opener",
          processed_filename: "Pair_Classic_2026_Opener_v03.mp3",
        }),
      ],
      "/v1/queue/live/active/staff": [
        fx.queueEntry({ queueEntryId: "a2", position: 2, entityLabel: "Second Pair", songDisplayName: "Song Two" }),
        fx.queueEntry({
          queueEntryId: "a1",
          position: 1,
          entityLabel: "—",
          entityPairId: "pair-9",
          songId: "song-9",
          songProcessedFilename: "Pair_Classic.mp3",
          notes: "Starts on the 5",
        }),
      ],
      "/v1/queue/live/priority": [fx.queueEntry({ queueEntryId: "p1", entityLabel: "Prio Pair", songId: null })],
      "/v1/queue/live/non-priority": [],
    });
    renderPage();

    expect(await screen.findByText("Pair From Map")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: LIVE_TITLE })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("2 slots")).toBeInTheDocument();
    // Song label falls back to the song catalog's label (no season year) when
    // the entry has no display name.
    expect(screen.getByText("Classic · Pair - Classic - Opener - v03")).toBeInTheDocument();
    expect(screen.getByText("Pair_Classic.mp3")).toBeInTheDocument();
    expect(screen.getByText("Note: Starts on the 5")).toBeInTheDocument();
    expect(screen.getByText("Classic · Song Two")).toBeInTheDocument();
    expect(screen.getByText("Classic · —")).toBeInTheDocument();
    expect(screen.getByText("1 waiting")).toBeInTheDocument();
    expect(screen.getByText("Standard queue is empty.")).toBeInTheDocument();

    // "Move down" is offered on every active slot except the last.
    const slotOne = screen.getByText("Pair From Map").parentElement!;
    const slotTwo = screen.getByText("Second Pair").parentElement!;
    expect(within(slotOne).getByRole("button", { name: "Move down" })).toBeInTheDocument();
    expect(within(slotTwo).queryByRole("button", { name: "Move down" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /updated just now/i })).toBeInTheDocument();
  });

  it("keeps a chosen session across a switch to another tab and back", async () => {
    const live2 = fx.session({ id: "live2", status: "in_progress", event_timezone: TZ, floor_trial_starts_at: NOW + 60 * 60_000 });
    routeGets({ "/v1/sessions": [LIVE, live2] });
    const user = userEvent.setup();
    renderWithQueryClient(
      <MemoryRouter initialEntries={["/manager/active-sessions"]}>
        <Link to="/manager/event-songs">Go to event songs</Link>
        <Link to="/manager/active-sessions">Go to active sessions</Link>
        <Routes>
          <Route path="/manager/:section" element={<ManagerPage />} />
        </Routes>
      </MemoryRouter>
    );

    const later = "Saturday - 1:00 PM - May 23, 2026";
    await user.click(await screen.findByRole("radio", { name: later }));
    expect(screen.getByRole("radio", { name: later })).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByRole("link", { name: "Go to event songs" }));
    expect(screen.queryByRole("radiogroup", { name: "Session" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Go to active sessions" }));

    expect(await screen.findByRole("radio", { name: later })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: LIVE_TITLE })).toHaveAttribute("aria-checked", "false");
  });

  it("shows empty queues", async () => {
    routeGets({ "/v1/sessions": [LIVE] });
    renderPage();
    expect(await screen.findByText("No one on deck.")).toBeInTheDocument();
    expect(screen.getByText("Priority queue is empty.")).toBeInTheDocument();
    expect(screen.getByText("0 slots")).toBeInTheDocument();
  });

  it.each([
    ["Run complete", "/v1/queue/complete", { completed: true }],
    ["Run incomplete", "/v1/queue/incomplete", { rotated: true }],
  ])("'%s' posts the entry to %s and reloads the queues", async (label, path, ack) => {
    routeGets({
      "/v1/sessions": [LIVE],
      "/v1/queue/live/active/staff": [fx.queueEntry({ queueEntryId: "a1", position: 1 })],
    });
    apiPost.mockResolvedValue(ack);
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("Leader & Follower");
    const before = queueCalls("active/staff");
    await user.click(screen.getByRole("button", { name: label }));

    await waitFor(() => expect(apiPost).toHaveBeenCalledWith(path, { queueEntryId: "a1" }));
    await waitFor(() => expect(queueCalls("active/staff")).toBe(before + 1));
  });

  it("asks before withdrawing, and withdraws only once confirmed", async () => {
    routeGets({
      "/v1/sessions": [LIVE],
      "/v1/queue/live/active/staff": [fx.queueEntry({ queueEntryId: "a1", position: 1, entityLabel: "Pair One" })],
    });
    apiPost.mockResolvedValue({ withdrawn: true });
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("Pair One");
    await user.click(screen.getByRole("button", { name: "Withdraw" }));
    const dialog = await screen.findByRole("dialog", { name: /withdraw from the queue/i });
    expect(dialog).toHaveTextContent("Pair One (Classic) will be removed from the queue");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(apiPost).not.toHaveBeenCalled();

    const before = queueCalls("active/staff");
    await user.click(screen.getByRole("button", { name: "Withdraw" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith("/v1/queue/withdraw", { queueEntryId: "a1" }));
    await waitFor(() => expect(queueCalls("active/staff")).toBe(before + 1));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("locks the queue actions while one is in flight, so a double click moves one place", async () => {
    routeGets({
      "/v1/sessions": [LIVE],
      "/v1/queue/live/non-priority": [
        fx.queueEntry({ queueEntryId: "n1", position: 1, entityLabel: "First" }),
        fx.queueEntry({ queueEntryId: "n2", position: 2, entityLabel: "Second" }),
      ],
    });
    let release!: (v: unknown) => void;
    apiPost.mockImplementation(() => new Promise((r) => { release = r; }));
    const user = userEvent.setup();
    renderPage();

    const first = (await screen.findByText("First")).parentElement!;
    await user.dblClick(within(first).getByRole("button", { name: "Move down" }));
    expect(apiPost).toHaveBeenCalledTimes(1);
    for (const b of screen.getAllByRole("button", { name: /move down|withdraw/i })) expect(b).toBeDisabled();

    await act(async () => release({ moved: true }));
    await waitFor(() => expect(within(first).getByRole("button", { name: "Move down" })).toBeEnabled());
    expect(apiPost).toHaveBeenCalledTimes(1);
  });

  it("moves a waiting entry down", async () => {
    routeGets({
      "/v1/sessions": [LIVE],
      "/v1/queue/live/non-priority": [
        fx.queueEntry({ queueEntryId: "n1", position: 1, entityLabel: "First" }),
        fx.queueEntry({ queueEntryId: "n2", position: 2, entityLabel: "Second" }),
      ],
    });
    apiPost.mockResolvedValue({ moved: true });
    const user = userEvent.setup();
    renderPage();

    const first = (await screen.findByText("First")).parentElement!;
    await user.click(within(first).getByRole("button", { name: "Move down" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/queue/move-down", { queueEntryId: "n1" })
    );
  });

  it("shows the API error when a queue action fails", async () => {
    routeGets({
      "/v1/sessions": [LIVE],
      "/v1/queue/live/priority": [fx.queueEntry({ queueEntryId: "p1", position: 1 })],
    });
    apiPost.mockRejectedValue(new Error("Entry already withdrawn"));
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("Leader & Follower");
    await user.click(screen.getByRole("button", { name: "Withdraw" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Entry already withdrawn"));
  });

  it("polls quietly every 8 seconds, ages the 'Updated' label, and offers a retry after a failed poll", async () => {
    let failQueues = false;
    const active = () => {
      if (failQueues) throw new Error("offline");
      return [];
    };
    routeGets({ "/v1/sessions": [LIVE], "/v1/queue/live/active/staff": active });
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("button", { name: "Updated just now" })).toBeInTheDocument();
    const initial = queueCalls("active/staff");

    act(() => {
      vi.advanceTimersByTime(6_000);
    });
    expect(screen.getByRole("button", { name: "Updated 6s ago" })).toBeInTheDocument();
    expect(queueCalls("active/staff")).toBe(initial);

    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });
    await waitFor(() => expect(queueCalls("active/staff")).toBe(initial + 1));
    expect(await screen.findByRole("button", { name: "Updated just now" })).toBeInTheDocument();

    // A failed background poll is silent but changes the label to a retry.
    failQueues = true;
    await act(async () => {
      vi.advanceTimersByTime(8_000);
    });
    expect(
      await screen.findByRole("button", { name: /couldn't refresh — tap to retry/i })
    ).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();

    // A manual retry is loud.
    await user.click(screen.getByRole("button", { name: /tap to retry/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("offline"));

    failQueues = false;
    await user.click(screen.getByRole("button", { name: /tap to retry/i }));
    expect(await screen.findByRole("button", { name: "Updated just now" })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Event Songs — filters and collapsing
// ---------------------------------------------------------------------------

describe("ManagerPage — Event Songs filters", () => {
  beforeEach(resetAll);

  const CURRENT = fx.event({ id: "cur", name: "Current Fest", status: "active", start_date: "2026-05-01" });
  const PAST = fx.event({ id: "past", name: "Past Fest", status: "completed", start_date: "2025-05-01" });

  it("hides past events until asked, and drops a past selection when they are hidden again", async () => {
    routeGets({ "/v1/events": [CURRENT, PAST] });
    const user = userEvent.setup();
    renderPage("/manager/event-songs");

    await screen.findByRole("button", { name: /current fest/i });
    expect(screen.queryByRole("button", { name: /past fest/i })).not.toBeInTheDocument();

    const toggle = screen.getByRole("checkbox", { name: /show past events/i });
    await user.click(toggle);
    await user.click(screen.getByRole("button", { name: /past fest/i }));
    expect(await screen.findByText("No songs submitted to this event yet.")).toBeInTheDocument();

    await user.click(toggle);
    expect(screen.getByText(/select an event to view submitted songs/i)).toBeInTheDocument();
  });

  it("shows a message when there are no events", async () => {
    routeGets({ "/v1/events": [PAST] });
    renderPage("/manager/event-songs");
    expect(await screen.findByText("No events to show.")).toBeInTheDocument();
  });

  it("starts a division collapsed, opens and closes it, and deselects the event on a second click", async () => {
    routeGets({
      "/v1/events": [CURRENT],
      "/v1/admin/event-song-submissions": [
        fx.adminEventSongSubmission({ id: "x", event_id: "cur", division: "Classic", partnership_label: "Ann & Bo" }),
      ],
    });
    const user = userEvent.setup();
    renderPage("/manager/event-songs");

    await user.click(await screen.findByRole("button", { name: /current fest/i }));
    const header = await screen.findByRole("button", { name: /classic\s+1/i });
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Ann & Bo")).not.toBeInTheDocument();

    await user.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Ann & Bo")).toBeInTheDocument();

    await user.click(header);
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Ann & Bo")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /current fest/i }));
    expect(screen.getByText(/select an event to view submitted songs/i)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Event Songs — moving an entry to another division
// ---------------------------------------------------------------------------

describe("ManagerPage — Event Songs move", () => {
  beforeEach(resetAll);

  const FEST = fx.event({ id: "cur", name: "Current Fest", status: "active", start_date: "2026-05-01" });
  const OPEN = fx.event({ id: "open", name: "The Open 2026", status: "active", start_date: "2026-08-20" });
  const JOE = fx.adminEventSongSubmission({
    id: "sub_joe",
    event_id: "cur",
    division: "Sophisticated",
    partnership_label: "Joe Carey & Stephanie Meyer",
    song_label: "Joe Carey & Stephanie Meyer Sophisticated",
  });

  async function openMove(user: ReturnType<typeof userEvent.setup>, eventName: RegExp, division: RegExp) {
    renderPage("/manager/event-songs");
    await user.click(await screen.findByRole("button", { name: eventName }));
    await user.click(await screen.findByRole("button", { name: division }));
    await user.click(screen.getByRole("button", { name: /move joe carey & stephanie meyer/i }));
    return screen.findByRole("dialog");
  }

  it("moves an entry to the division picked, and lists it there", async () => {
    let rows = [JOE];
    routeGets({ "/v1/events": [FEST], "/v1/admin/event-song-submissions": () => rows });
    const moved = { ...JOE, division: "Masters" };
    apiPatch.mockImplementation(() => {
      rows = [moved];
      return Promise.resolve(moved);
    });
    const user = userEvent.setup();
    const dialog = await openMove(user, /current fest/i, /sophisticated\s+1/i);

    expect(within(dialog).getByRole("button", { name: "Move" })).toBeDisabled();
    await user.click(within(dialog).getByRole("combobox", { name: "New division" }));
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    // Its own division is not offered.
    expect(options).not.toContain("Sophisticated");
    expect(options).toContain("Masters");
    await user.click(screen.getByRole("option", { name: "Masters" }));
    expect(within(dialog).queryByRole("combobox", { name: "Rounds" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Move" }));

    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/admin/event-song-submissions/sub_joe", { division: "Masters" })
    );
    expect(toast.success).toHaveBeenCalledWith("Moved Joe Carey & Stephanie Meyer to Masters");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // The list is read again: the entry is under its new division.
    expect(await screen.findByRole("button", { name: /masters\s+1/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /sophisticated\s+1/i })).not.toBeInTheDocument();
  });

  it("moves an entry into Other with the division typed in", async () => {
    routeGets({ "/v1/events": [FEST], "/v1/admin/event-song-submissions": [JOE] });
    apiPatch.mockResolvedValue({ ...JOE, division: "Other", other_division: "Solo Jazz" });
    const user = userEvent.setup();
    const dialog = await openMove(user, /current fest/i, /sophisticated\s+1/i);

    await user.click(within(dialog).getByRole("combobox", { name: "New division" }));
    await user.click(await screen.findByRole("option", { name: "Other" }));
    expect(within(dialog).getByRole("button", { name: "Move" })).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Division, typed in"), "Solo Jazz");
    await user.click(within(dialog).getByRole("button", { name: "Move" }));

    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/admin/event-song-submissions/sub_joe", {
        division: "Other",
        other_division: "Solo Jazz",
      })
    );
    expect(toast.success).toHaveBeenCalledWith("Moved Joe Carey & Stephanie Meyer to Solo Jazz");
  });

  it("offers only the event's own divisions to move into", async () => {
    vi.mocked(useEventDivisions).mockReturnValue(CHOSEN_EVENT_DIVISIONS);
    routeGets({ "/v1/events": [FEST], "/v1/admin/event-song-submissions": [JOE] });
    const user = userEvent.setup();
    const dialog = await openMove(user, /current fest/i, /sophisticated\s+1/i);

    await user.click(within(dialog).getByRole("combobox", { name: "New division" }));
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toEqual(["Classic", "Showcase", "Pro Showcase", "Other"]);
    vi.mocked(useEventDivisions).mockReturnValue(LOADED_EVENT_DIVISIONS);
  });

  it("asks for the rounds when moving into Classic at The Open", async () => {
    const atOpen = { ...JOE, event_id: "open", event_name: "The Open 2026" };
    routeGets({ "/v1/events": [OPEN], "/v1/admin/event-song-submissions": [atOpen] });
    apiPatch.mockResolvedValue({ ...atOpen, division: "Classic", round: "finals_only" });
    const user = userEvent.setup();
    const dialog = await openMove(user, /the open 2026/i, /sophisticated\s+1/i);

    await user.click(within(dialog).getByRole("combobox", { name: "New division" }));
    await user.click(await screen.findByRole("option", { name: "Classic" }));
    await user.click(within(dialog).getByRole("combobox", { name: "Rounds" }));
    await user.click(await screen.findByRole("option", { name: "Finals only" }));
    await user.click(within(dialog).getByRole("button", { name: "Move" }));

    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/admin/event-song-submissions/sub_joe", {
        division: "Classic",
        round: "finals_only",
      })
    );
  });

  it.each([
    "This entry is checked in to a session in Sophisticated. Complete or withdraw the check-in before moving it.",
    "This entity already has a song submitted for Masters. Remove it before adding another.",
    "Admin access required",
  ])("shows the API's refusal and keeps the dialog open: %s", async (message) => {
    routeGets({ "/v1/events": [FEST], "/v1/admin/event-song-submissions": [JOE] });
    apiPatch.mockRejectedValue(new Error(message));
    const user = userEvent.setup();
    const dialog = await openMove(user, /current fest/i, /sophisticated\s+1/i);

    await user.click(within(dialog).getByRole("combobox", { name: "New division" }));
    await user.click(await screen.findByRole("option", { name: "Masters" }));
    await user.click(within(dialog).getByRole("button", { name: "Move" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Move" })).toBeEnabled();
  });

  it("closes without moving on Cancel", async () => {
    routeGets({ "/v1/events": [FEST], "/v1/admin/event-song-submissions": [JOE] });
    const user = userEvent.setup();
    const dialog = await openMove(user, /current fest/i, /sophisticated\s+1/i);

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(apiPatch).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Upload For
// ---------------------------------------------------------------------------

describe("ManagerPage — Upload For", () => {
  beforeEach(resetAll);

  const ALICE = fx.adminUser({ id: "u-alice", email: "alice@example.com", first_name: "Alice", last_name: "Smith" });
  const NONAME = fx.adminUser({ id: "u-x", email: "x@example.com" });

  it("prompts for a search, then shows matches", async () => {
    routeGets({ "/v1/admin/users": [ALICE, NONAME] });
    const user = userEvent.setup();
    renderPage("/manager/upload-for");

    expect(await screen.findByText("Any user can be found by name or email.")).toBeInTheDocument();
    await user.type(screen.getByRole("combobox", { name: /user to upload for/i }), "ali");

    expect(await screen.findByRole("option", { name: /alice smith/i })).toBeInTheDocument();
    // A user with no name is listed by their email alone.
    expect(screen.getByRole("option", { name: "x@example.com" })).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledWith("/v1/admin/users?q=ali");
  });

  it("says when nothing matches and reports a failed search", async () => {
    let fail = false;
    routeGets({
      "/v1/admin/users": () => {
        if (fail) throw new Error("search down");
        return [];
      },
    });
    const user = userEvent.setup();
    renderPage("/manager/upload-for");

    const box = await screen.findByPlaceholderText(/search by name or email/i);
    await user.type(box, "zz");
    expect(await screen.findByText("No user matches that.")).toBeInTheDocument();

    fail = true;
    await user.type(box, "z");
    expect(await screen.findByText("Couldn't search: search down")).toBeInTheDocument();
    expect(screen.queryByText("No user matches that.")).not.toBeInTheDocument();
  });

  it("ignores a late result for an earlier query", async () => {
    const releaseSlow = slowUserSearch("al", [ALICE]);
    const user = userEvent.setup();
    renderPage("/manager/upload-for");

    const box = await screen.findByPlaceholderText(/search by name or email/i);
    await user.type(box, "al");
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith("/v1/admin/users?q=al"));
    await user.type(box, "ice");
    expect(await screen.findByRole("option", { name: /alice smith/i })).toBeInTheDocument();

    await act(async () => releaseSlow([fx.adminUser({ id: "u-bob", email: "bob@example.com", first_name: "Bob", last_name: "Stale" })]));
    expect(screen.queryByRole("option", { name: /bob stale/i })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /alice smith/i })).toBeInTheDocument();
  });

  it("opens the upload form on behalf of the chosen user, and can switch back", async () => {
    routeGets({ "/v1/admin/users": [ALICE] });
    const user = userEvent.setup();
    renderPage("/manager/upload-for");

    await user.type(await screen.findByPlaceholderText(/search by name or email/i), "alice");
    await user.click(await screen.findByRole("option", { name: /alice smith/i }));

    expect(screen.getByText("Upload For: Alice Smith")).toBeInTheDocument();
    expect(screen.getByText("Alice Smith (alice@example.com)")).toBeInTheDocument();
    // The form loads the user's partners, not the manager's own.
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith("/v1/admin/users/u-alice/partners"));

    await user.click(screen.getByRole("button", { name: "Change user" }));
    expect(screen.getByPlaceholderText(/search by name or email/i)).toHaveValue("");
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// CheckIn For
// ---------------------------------------------------------------------------

describe("ManagerPage — CheckIn For", () => {
  beforeEach(resetAll);

  const ALICE = fx.adminUser({ id: "u-alice", email: "alice@example.com", first_name: "Alice", last_name: "Smith" });
  const START = Date.UTC(2026, 4, 23, 17, 0);
  const OPEN = fx.session({
    id: "open",
    event_id: "e1",
    status: "checkin_open",
    event_timezone: "America/Chicago",
    floor_trial_starts_at: START,
    divisions: [
      { id: "d1", division_name: "Classic", state: "priority", sort_order: 0, priority_run_limit: 1 },
      { id: "d2", division_name: "Showcase", state: "standard", sort_order: 1, priority_run_limit: null },
    ],
  });
  const OPEN_TITLE = "Saturday - 12:00 PM - May 23, 2026";
  const NO_EVENT = fx.session({
    id: "noev",
    event_id: null,
    status: "in_progress",
    event_timezone: "America/Chicago",
    floor_trial_starts_at: START + 3_600_000,
  });
  const SCHEDULED = fx.session({ id: "later", status: "scheduled", event_timezone: "America/Chicago" });
  const SUB_CLASSIC = fx.eventSongSubmission({ id: "sub1", song_id: "song-c", song_label: "Our Classic", division: "Classic" });
  const SUB_OTHER = fx.eventSongSubmission({ id: "sub2", song_id: "song-x", song_label: "Our Cabaret", division: "Cabaret" });

  async function pickAlice(user: ReturnType<typeof userEvent.setup>) {
    await user.type(await screen.findByPlaceholderText(/search by name or email/i), "alice");
    await user.click(await screen.findByRole("option", { name: /alice smith/i }));
  }

  it("ignores a late user-search result for an earlier query", async () => {
    const releaseSlow = slowUserSearch("al", [ALICE]);
    const user = userEvent.setup();
    renderPage("/manager/checkin-for");

    const box = await screen.findByPlaceholderText(/search by name or email/i);
    await user.type(box, "al");
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith("/v1/admin/users?q=al"));
    await user.type(box, "ice");
    expect(await screen.findByRole("option", { name: /alice smith/i })).toBeInTheDocument();

    await act(async () => releaseSlow([fx.adminUser({ id: "u-bob", email: "bob@example.com", first_name: "Bob", last_name: "Stale" })]));
    expect(screen.queryByRole("option", { name: /bob stale/i })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /alice smith/i })).toBeInTheDocument();
  });

  it("checks a user in to a live session with their submitted song and its division", async () => {
    routeGets({
      "/v1/sessions": [OPEN, NO_EVENT, SCHEDULED],
      "/v1/admin/users": [ALICE],
      "/v1/admin/users/u-alice/event-song-submissions": [SUB_CLASSIC, SUB_OTHER],
    });
    apiPost.mockResolvedValue(fx.checkinCreated());
    const user = userEvent.setup();
    renderPage("/manager/checkin-for");

    await pickAlice(user);
    expect(screen.getByText("CheckIn For: Alice Smith")).toBeInTheDocument();
    const sessions = screen.getByRole("radiogroup", { name: "Session" });
    // Only sessions that are open or in progress are offered.
    expect(within(sessions).getAllByRole("radio")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Check in" })).toBeDisabled();

    await user.click(within(sessions).getByRole("radio", { name: OPEN_TITLE }));
    await waitFor(() =>
      expect(apiGet).toHaveBeenCalledWith(
        "/v1/admin/users/u-alice/event-song-submissions?event_id=e1"
      )
    );
    const division = screen.getByRole("radiogroup", { name: "Division" });

    // A song whose division the session doesn't run leaves the division unset.
    await user.click(await screen.findByRole("radio", { name: "Our Cabaret" }));
    expect(within(division).getByRole("radio", { name: "Classic" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("button", { name: "Check in" })).toBeDisabled();

    // A song in one of the session's divisions pre-selects it.
    await user.click(screen.getByRole("radio", { name: "Our Classic" }));
    expect(within(division).getByRole("radio", { name: "Classic" })).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByRole("button", { name: "Check in" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/checkins", {
        sessionId: "open",
        songId: "song-c",
        divisionName: "Classic",
        on_behalf_of_user_id: "u-alice",
      })
    );
    expect(toast.success).toHaveBeenCalledWith("Checked in Alice Smith");
    expect(screen.getByRole("radio", { name: "Our Classic" })).toHaveAttribute("aria-checked", "false");
  });

  it("says at the session picker when no session is picked", async () => {
    routeGets({ "/v1/sessions": [OPEN], "/v1/admin/users": [ALICE] });
    const user = userEvent.setup();
    renderPage("/manager/checkin-for");

    await pickAlice(user);
    // Check in stays disabled until the form is complete: submit the form itself.
    fireEvent.submit(screen.getByRole("button", { name: "Check in" }).closest("form")!);

    await expectFieldError(screen.getByRole("radiogroup", { name: "Session" }), "Select a session");
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("explains when the session has no event or the user has no songs for it", async () => {
    routeGets({
      "/v1/sessions": [OPEN, NO_EVENT],
      "/v1/admin/users": [ALICE],
      "/v1/admin/users/u-alice/event-song-submissions": [],
    });
    const user = userEvent.setup();
    renderPage("/manager/checkin-for");

    await pickAlice(user);
    await user.click(screen.getByRole("radio", { name: "Saturday - 1:00 PM - May 23, 2026" }));
    expect(screen.getByText("This session has no event")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: OPEN_TITLE }));
    expect(
      await screen.findByText("No songs submitted to this event for this user")
    ).toBeInTheDocument();
  });

  it("shows the API error when the check-in is rejected", async () => {
    routeGets({
      "/v1/sessions": [OPEN],
      "/v1/admin/users": [ALICE],
      "/v1/admin/users/u-alice/event-song-submissions": [SUB_CLASSIC],
    });
    apiPost.mockRejectedValue(new Error("Already checked in"));
    const user = userEvent.setup();
    renderPage("/manager/checkin-for");

    await pickAlice(user);
    await user.click(screen.getByRole("radio", { name: OPEN_TITLE }));
    await user.click(await screen.findByRole("radio", { name: "Our Classic" }));
    await user.click(screen.getByRole("button", { name: "Check in" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Already checked in"));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("returns to the search when changing user, and reports a failed search", async () => {
    let fail = false;
    routeGets({
      "/v1/sessions": [OPEN],
      "/v1/admin/users": () => {
        if (fail) throw new Error("search down");
        return [ALICE];
      },
    });
    const user = userEvent.setup();
    renderPage("/manager/checkin-for");

    await pickAlice(user);
    await user.click(screen.getByRole("button", { name: "Change user" }));
    const box = screen.getByRole("combobox", { name: /user to check in/i });
    expect(box).toHaveValue("");

    fail = true;
    await user.type(box, "bob");
    expect(await screen.findByText("Couldn't search: search down")).toBeInTheDocument();
    expect(screen.queryByText("No user matches that.")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Unknown sections
// ---------------------------------------------------------------------------

describe("ManagerPage — unknown section", () => {
  beforeEach(resetAll);

  it("falls back to Active Sessions for an unknown slug, and the guide is no longer a section", async () => {
    routeGets({});
    renderPage("/manager/nope");
    expect(await screen.findByRole("link", { name: /open guide/i })).toBeInTheDocument();
    expect(screen.queryByText("Floor trial operations guide")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Retrying a failed load, and the queue actions on every queue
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

describe("ManagerPage — Active Sessions retries and queue actions", () => {
  const NOW = Date.UTC(2026, 4, 23, 17, 0);
  const LIVE = fx.session({
    id: "live",
    event_id: "e1",
    status: "checkin_open",
    event_timezone: "America/Chicago",
    checkin_opens_at: NOW - 30 * 60_000,
    floor_trial_starts_at: NOW,
    floor_trial_ends_at: NOW + 120 * 60_000,
  });
  const LIVE_TITLE = "Saturday - 12:00 PM - May 23, 2026";

  beforeEach(() => {
    resetAll();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("retries the sessions list from the inline error", async () => {
    const sessions = failingUntilRecovered("sessions down", [LIVE]);
    routeGets({ "/v1/sessions": sessions.route });
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load sessions: sessions down");
    sessions.recover();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("radio", { name: LIVE_TITLE })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows queues that never loaded as an error, and loads them on retry", async () => {
    const active = failingUntilRecovered("queues down", []);
    routeGets({ "/v1/sessions": [LIVE], "/v1/queue/live/active/staff": active.route });
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the queues: queues down");
    expect(screen.queryByText("No one on deck.")).not.toBeInTheDocument();
    active.recover();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("No one on deck.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("moves an active slot down", async () => {
    routeGets({
      "/v1/sessions": [LIVE],
      "/v1/queue/live/active/staff": [
        fx.queueEntry({ queueEntryId: "a1", position: 1, entityLabel: "Slot One" }),
        fx.queueEntry({ queueEntryId: "a2", position: 2, entityLabel: "Slot Two" }),
      ],
    });
    apiPost.mockResolvedValue({ moved: true });
    const user = userEvent.setup();
    renderPage();

    const first = (await screen.findByText("Slot One")).parentElement!;
    await user.click(within(first).getByRole("button", { name: "Move down" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/queue/move-down", { queueEntryId: "a1" })
    );
  });

  it("lists the priority queue in position order and moves an entry down", async () => {
    routeGets({
      "/v1/sessions": [LIVE],
      "/v1/queue/live/priority": [
        fx.queueEntry({ queueEntryId: "p2", position: 2, entityLabel: "Prio Two" }),
        fx.queueEntry({ queueEntryId: "p1", position: 1, entityLabel: "Prio One" }),
      ],
    });
    apiPost.mockResolvedValue({ moved: true });
    const user = userEvent.setup();
    renderPage();

    const one = await screen.findByText("Prio One");
    const two = screen.getByText("Prio Two");
    expect(one.compareDocumentPosition(two) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The last entry cannot move further down.
    expect(within(two.parentElement!).queryByRole("button", { name: "Move down" })).not.toBeInTheDocument();

    await user.click(within(one.parentElement!).getByRole("button", { name: "Move down" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/queue/move-down", { queueEntryId: "p1" })
    );
  });

  it("withdraws a standard-queue entry once confirmed", async () => {
    routeGets({
      "/v1/sessions": [LIVE],
      "/v1/queue/live/non-priority": [fx.queueEntry({ queueEntryId: "n1", position: 1, entityLabel: "Std Pair" })],
    });
    apiPost.mockResolvedValue({ withdrawn: true });
    const user = userEvent.setup();
    renderPage();

    const row = (await screen.findByText("Std Pair")).parentElement!;
    await user.click(within(row).getByRole("button", { name: "Withdraw" }));
    const dialog = await screen.findByRole("dialog", { name: /withdraw from the queue/i });
    expect(dialog).toHaveTextContent("Std Pair");
    await user.click(within(dialog).getByRole("button", { name: "Withdraw" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/queue/withdraw", { queueEntryId: "n1" })
    );
  });
});

describe("ManagerPage — retrying failed loads in the other sections", () => {
  beforeEach(resetAll);

  const EVENT = fx.event({ id: "cur", name: "Current Fest", status: "active", start_date: "2026-05-01" });
  const ALICE = fx.adminUser({ id: "u-alice", email: "alice@example.com", first_name: "Alice", last_name: "Smith" });

  it("retries the events list from the inline error", async () => {
    const events = failingUntilRecovered("events down", [EVENT]);
    routeGets({ "/v1/events": events.route });
    const user = userEvent.setup();
    renderPage("/manager/event-songs");

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load events: events down");
    events.recover();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /current fest/i })).toBeInTheDocument();
  });

  it("retries an event's submitted songs from the inline error", async () => {
    const subs = failingUntilRecovered("subs down", [
      fx.adminEventSongSubmission({ id: "x", event_id: "cur", division: "Classic", partnership_label: "Ann & Bo" }),
    ]);
    routeGets({ "/v1/events": [EVENT], "/v1/admin/event-song-submissions": subs.route });
    const user = userEvent.setup();
    renderPage("/manager/event-songs");

    await user.click(await screen.findByRole("button", { name: /current fest/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load submitted songs: subs down");
    subs.recover();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await user.click(await screen.findByRole("button", { name: /classic\s+1/i }));
    expect(screen.getByText("Ann & Bo")).toBeInTheDocument();
  });

  it.each([
    ["/manager/upload-for", /user to upload for/i],
    ["/manager/checkin-for", /user to check in/i],
  ])("retries a failed user search on %s", async (path, label) => {
    const users = failingUntilRecovered("search down", [ALICE]);
    routeGets({ "/v1/admin/users": users.route });
    const user = userEvent.setup();
    renderPage(path);

    const box = await screen.findByRole("combobox", { name: label });
    await user.type(box, "alice");
    expect(await screen.findByText("Couldn't search: search down")).toBeInTheDocument();
    users.recover();
    // Searching again retries.
    await user.clear(box);
    await user.type(box, "alice");
    expect(await screen.findByRole("option", { name: /alice smith/i })).toBeInTheDocument();
  });

  it("retries a user's submitted songs for the chosen session from the inline error", async () => {
    const OPEN = fx.session({
      id: "open",
      event_id: "e1",
      status: "checkin_open",
      event_timezone: "America/Chicago",
      floor_trial_starts_at: Date.UTC(2026, 4, 23, 17, 0),
    });
    const subs = failingUntilRecovered("songs down", [
      fx.eventSongSubmission({ id: "sub1", song_id: "song-c", song_label: "Our Classic", division: "Classic" }),
    ]);
    routeGets({
      "/v1/sessions": [OPEN],
      "/v1/admin/users": [ALICE],
      "/v1/admin/users/u-alice/event-song-submissions": subs.route,
    });
    const user = userEvent.setup();
    renderPage("/manager/checkin-for");

    await user.type(await screen.findByPlaceholderText(/search by name or email/i), "alice");
    await user.click(await screen.findByRole("option", { name: /alice smith/i }));
    await user.click(screen.getByRole("radio", { name: "Saturday - 12:00 PM - May 23, 2026" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load this user's songs: songs down");
    subs.recover();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("radio", { name: "Our Classic" })).toBeInTheDocument();
  });
});

describe("ManagerPage — selections in the URL", () => {
  const PAST = fx.event({ id: "old", name: "Old Swing", status: "completed", start_date: "2025-03-01", end_date: "2025-03-02" });

  it("opens Event Songs on a past event a link names, and keeps a pick in the URL", async () => {
    apiGet.mockReset();
    apiGet.mockImplementation((path: string) => Promise.resolve(path === "/v1/events" ? [PAST] : []));
    const user = userEvent.setup();
    renderPage("/manager/event-songs?event=old-swing-2025");
    const card = await screen.findByRole("button", { name: /old swing/i });
    await waitFor(() => expect(apiGet.mock.calls.some(([p]) => String(p).includes("event_id=old"))).toBe(true));
    await user.click(card);
    await waitFor(() => expect(where()).toBe("/manager/event-songs"));
  });
});

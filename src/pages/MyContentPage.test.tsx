// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const apiGet = vi.fn();
const apiDel = vi.fn();
const apiPost = vi.fn();
const apiClient = {
  get: apiGet,
  post: apiPost,
  patch: vi.fn(),
  del: apiDel,
  postForm: vi.fn(),
};
vi.mock("@/api/client", async (importActual) => ({
  ...(await importActual<typeof import("@/api/client")>()),
  useApiClient: () => apiClient,
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import MyContentPage from "./MyContentPage";
import { fx } from "@/test/fixtures";
import { toast } from "sonner";
import { renderWithQueryClient } from "@/test/render";
import { ApiError } from "@/api/client";
import { createQueryClient } from "@/api/queryClient";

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

const ACTIVE_SESSION = fx.session({
  id: "sess-active-1",
  event_id: "ev1",
  event_timezone: "America/Los_Angeles",
  date: "2026-04-01",
  floor_trial_starts_at: 1700000000000,
  floor_trial_ends_at: 1700007200000,
  checkin_opens_at: 1699998200000,
  status: "checkin_open" as const,
  active_priority_max: 6,
  active_non_priority_max: 4,
  created_at: 1,
  divisions: [],
});

function defaultApiGet(path: string) {
  if (path === "/v1/checkins/mine") return Promise.resolve([]);
  if (path === "/v1/songs") return Promise.resolve([]);
  if (path === "/v1/sessions") return Promise.resolve([]);
  if (path === "/v1/events") return Promise.resolve([EVENT]);
  if (path === "/v1/event-song-submissions") return Promise.resolve([]);
  return Promise.resolve([]);
}

function renderPage() {
  return renderWithQueryClient(
    <MemoryRouter>
      <MyContentPage />
    </MemoryRouter>
  );
}

describe("MyContentPage — hash deep links", () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockImplementation(defaultApiGet);
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("scrolls to the Songs section for /my-content#songs", async () => {
    renderWithQueryClient(
      <MemoryRouter initialEntries={["/my-content#songs"]}>
        <MyContentPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(document.getElementById("songs")).toBeTruthy();
    });
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("does not scroll when there is no hash", async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /^songs$/i })).toBeInTheDocument();
    });
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });
});

describe("MyContentPage — brand-new account", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows its content, not the account-setup error, once the first sync lands", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let synced = false;
    apiGet.mockReset();
    apiGet.mockImplementation((path: string) => {
      if (!synced) {
        return Promise.reject(new ApiError("Call POST /v1/auth/sync first", 401, "USER_NOT_SYNCED"));
      }
      return defaultApiGet(path);
    });

    renderWithQueryClient(
      <MemoryRouter>
        <MyContentPage />
      </MemoryRouter>,
      { queryClient: createQueryClient() }
    );

    await vi.advanceTimersByTimeAsync(100);
    synced = true;
    await vi.advanceTimersByTimeAsync(1_500);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /^songs$/i })).toBeInTheDocument();
    });
    expect(screen.queryByText(/still setting up/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry/i })).not.toBeInTheDocument();
  });
});

describe("MyContentPage — Events section", () => {
  beforeEach(() => {
    apiGet.mockReset();
  });

  it("renders the Events section with upcoming events", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/event-song-submissions") {
        return Promise.resolve([
          fx.listedEventSongSubmission({
            id: "sub1",
            event_id: "ev1",
            event_name: "Spring Classic",
            event_start_date: "2026-04-01",
            event_status: "upcoming",
            song_id: "song1",
            song_label: "2026_Classic_MyRoutine.mp3",
            division: "Classic",
            created_at: 1,
          }),
        ]);
      }
      return defaultApiGet(path);
    });

    renderPage();

    expect(await screen.findByRole("heading", { name: /^events$/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /submit songs/i })).toHaveAttribute(
      "href",
      "/event-submissions"
    );
    expect(await screen.findByText("Spring Classic")).toBeInTheDocument();
    expect(screen.getByText(/2026_Classic_MyRoutine\.mp3/)).toBeInTheDocument();
  });

  it("links straight to The Open's page while it is accepting songs", async () => {
    const open = fx.event({ id: "open1", name: "The Open 2026", status: "upcoming" });
    apiGet.mockImplementation((path: string) =>
      path === "/v1/events" ? Promise.resolve([EVENT, open]) : defaultApiGet(path)
    );
    renderPage();

    expect(await screen.findByRole("link", { name: "Submit to The Open" })).toHaveAttribute(
      "href",
      "/event-submissions/open1"
    );
  });

  it("hides the Open shortcut when The Open is not accepting songs", async () => {
    const open = fx.event({ id: "open1", name: "The Open 2026", status: "completed" });
    apiGet.mockImplementation((path: string) =>
      path === "/v1/events" ? Promise.resolve([EVENT, open]) : defaultApiGet(path)
    );
    renderPage();

    // The events section has finished loading once its empty state shows.
    expect(await screen.findByText(/haven't added songs to any events yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Submit to The Open" })).not.toBeInTheDocument();
  });

  it("still renders Check-ins and Songs when event-song-submissions rejects, and says the events failed", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/event-song-submissions") {
        return Promise.reject(new Error("not found"));
      }
      return defaultApiGet(path);
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /^songs$/i })).toBeInTheDocument();
    });
    expect(screen.queryByRole("heading", { name: /^check-ins$/i })).toBeNull();
    expect(screen.getByRole("heading", { name: /^events$/i })).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load your event songs: not found");
    expect(screen.queryByText(/you haven't added songs to any events yet/i)).toBeNull();
    expect(screen.queryByText("Spring Classic")).toBeNull();
  });

  it("hides events with no song submissions", async () => {
    apiGet.mockImplementation(defaultApiGet);

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /^events$/i })).toBeInTheDocument();
    });
    expect(
      await screen.findByText(/you haven't added songs to any events yet/i)
    ).toBeInTheDocument();
    expect(screen.queryByText("Spring Classic")).toBeNull();
  });
});

describe("MyContentPage — Active Floor Trials section", () => {
  beforeEach(() => {
    apiGet.mockReset();
  });

  it("shows Active Floor Trials with a Go To Session link when a session is active", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/sessions") {
        return Promise.resolve([
          ACTIVE_SESSION,
          {
            ...ACTIVE_SESSION,
            id: "sess-scheduled",
            status: "scheduled",
          },
        ]);
      }
      return defaultApiGet(path);
    });

    renderPage();

    expect(
      await screen.findByRole("heading", { name: /^active floor trials$/i })
    ).toBeInTheDocument();
    expect(screen.getAllByText("Spring Classic").length).toBeGreaterThan(0);
    expect(screen.getByText(/check-in open/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^go to session$/i })).toHaveAttribute(
      "href",
      "/sessions/sess-active-1"
    );
  });

  it("hides Active Floor Trials when no sessions are checkin_open or in_progress", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/sessions") {
        return Promise.resolve([
          fx.session({ ...ACTIVE_SESSION, id: "sess-done", status: "completed" }),
          { ...ACTIVE_SESSION, id: "sess-later", status: "scheduled" },
        ]);
      }
      return defaultApiGet(path);
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /^songs$/i })).toBeInTheDocument();
    });
    expect(screen.queryByRole("heading", { name: /^check-ins$/i })).toBeNull();
    expect(screen.queryByRole("heading", { name: /^active floor trials$/i })).toBeNull();
  });
});

function withGets(overrides: Record<string, unknown | (() => Promise<unknown>)>) {
  apiGet.mockImplementation((path: string) => {
    if (path in overrides) {
      const v = overrides[path];
      return typeof v === "function" ? (v as () => Promise<unknown>)() : Promise.resolve(v);
    }
    return defaultApiGet(path);
  });
}

function resetMocks() {
  apiGet.mockReset();
  apiGet.mockImplementation(defaultApiGet);
  apiDel.mockReset();
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
}

describe("MyContentPage — Check-ins section", () => {
  beforeEach(resetMocks);

  // 7:00 PM CDT, Saturday May 23 2026.
  const START = Date.UTC(2026, 4, 24, 0, 0);
  const CHECKIN = fx.myCheckin({
    id: "ci-1",
    eventName: "Spring Classic",
    sessionFloorTrialStartsAt: START,
    eventTimezone: "America/Chicago",
    divisionName: "Showcase",
    entityLabel: "Ann & Bo",
    songDisplayName: "Fever",
    songProcessedFilename: "Ann_Bo_Showcase_2026.mp3",
    notes: "Lift at the end",
    queueType: "priority",
    overallPosition: 3,
    runCount: 2,
  });

  it("describes each check-in: position, runs, queue, session, division, dancer and song", async () => {
    withGets({ "/v1/checkins/mine": [CHECKIN] });
    renderPage();

    expect(await screen.findByRole("heading", { name: /^check-ins$/i })).toBeInTheDocument();
    expect(screen.getByText("This entry is", { exact: false })).toHaveTextContent(
      "This entry is #3 in line"
    );
    expect(screen.getByText("2 runs this session")).toBeInTheDocument();
    expect(screen.getByText("Priority queue")).toBeInTheDocument();
    expect(screen.getByText("Saturday - 7:00 PM - May 23, 2026")).toBeInTheDocument();
    expect(screen.getByText("Showcase")).toBeInTheDocument();
    expect(screen.getByText("Ann & Bo")).toBeInTheDocument();
    expect(screen.getByText("Fever")).toBeInTheDocument();
    // The filename carries the season year, which dancers are not shown.
    expect(screen.queryByText("Ann_Bo_Showcase_2026.mp3")).not.toBeInTheDocument();
    expect(screen.getByText("Note: Lift at the end")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /learn more/i })).toHaveAttribute(
      "href",
      "/how-it-works/the-queue"
    );
  });

  it.each([
    ["active", 0, "Active queue", "No runs yet this session"],
    ["non_priority", 1, "Standard queue", "1 run this session"],
    ["something_else", 0, "In queue", "No runs yet this session"],
  ])("labels queue type %s and %i runs", async (queueType, runCount, badge, runs) => {
    withGets({ "/v1/checkins/mine": [{ ...CHECKIN, queueType, runCount }] });
    renderPage();
    expect(await screen.findByText(badge)).toBeInTheDocument();
    expect(screen.getByText(runs)).toBeInTheDocument();
  });

  it("withdraws a check-in after confirming and removes it from the page", async () => {
    let mine = [CHECKIN];
    withGets({ "/v1/checkins/mine": () => Promise.resolve(mine) });
    apiDel.mockImplementation(() => {
      mine = [];
      return Promise.resolve({ withdrawn: true });
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /withdraw from queue/i }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("You will be removed from the Showcase queue");
    await user.click(within(dialog).getByRole("button", { name: "Withdraw" }));

    await waitFor(() => expect(apiDel).toHaveBeenCalledWith("/v1/checkins/ci-1"));
    expect(toast.success).toHaveBeenCalledWith("Withdrawn from queue.");
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: /^check-ins$/i })).not.toBeInTheDocument()
    );
  });

  it("reloads the remaining check-ins' positions after a withdrawal", async () => {
    const ahead = fx.myCheckin({ ...CHECKIN, id: "ci-1", overallPosition: 2, divisionName: "Showcase" });
    const behind = fx.myCheckin({ ...CHECKIN, id: "ci-2", overallPosition: 5, divisionName: "Classic", canWithdraw: true });
    let mine = [ahead, behind];
    withGets({ "/v1/checkins/mine": () => Promise.resolve(mine) });
    apiDel.mockImplementation(() => {
      mine = [{ ...behind, overallPosition: 4 }];
      return Promise.resolve({ withdrawn: true });
    });
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getAllByText("This entry is", { exact: false }).map((p) => p.textContent)).toEqual([
        "This entry is #2 in line",
        "This entry is #5 in line",
      ])
    );
    await user.click(screen.getAllByRole("button", { name: /withdraw from queue/i })[0]!);
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Withdraw" }));

    await waitFor(() =>
      expect(screen.getAllByText("This entry is", { exact: false }).map((p) => p.textContent)).toEqual([
        "This entry is #4 in line",
      ])
    );
  });

  it("keeps the check-in when cancelled or when withdrawing fails", async () => {
    withGets({ "/v1/checkins/mine": [CHECKIN] });
    apiDel.mockRejectedValue(new Error("Already running"));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /withdraw from queue/i }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(apiDel).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /withdraw from queue/i }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Already running"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Ann & Bo")).toBeInTheDocument();
  });

  it("offers no Withdraw on a check-in the partner made and says so", async () => {
    const partners = fx.myCheckin({ ...CHECKIN, id: "ci-partner", canWithdraw: false });
    withGets({ "/v1/checkins/mine": [partners] });
    renderPage();

    expect(await screen.findByText("Ann & Bo")).toBeInTheDocument();
    expect(
      screen.getByText("Your partner checked this partnership in. Only they can withdraw it.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /withdraw from queue/i })).not.toBeInTheDocument();
  });

  it("offers Withdraw when the API sends canWithdraw true", async () => {
    withGets({
      "/v1/checkins/mine": [fx.myCheckin({ ...CHECKIN, id: "ci-2", canWithdraw: true })],
    });
    renderPage();

    expect(await screen.findAllByRole("button", { name: /withdraw from queue/i })).toHaveLength(1);
    expect(screen.queryByText(/your partner checked this partnership in/i)).not.toBeInTheDocument();
  });

  it("reports a failure to load check-ins", async () => {
    withGets({ "/v1/checkins/mine": () => Promise.reject(new Error("checkins down")) });
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load your check-ins: checkins down");
    expect(screen.queryByRole("heading", { name: /^check-ins$/i })).not.toBeInTheDocument();
  });
});

describe("MyContentPage — Songs section", () => {
  beforeEach(resetMocks);

  const UPLOADED = fx.song({
    id: "song-up",
    processed_filename: "AnnLee_BoKim_Classic_2027_Fever_V3_v02.mp3",
    original_filename: "my mix final.mp3",
    drive_file_id: "drive123",
    division: "Classic",
    routine_name: "Fever",
    personal_descriptor: "v3",
    partner_id: "p1",
    partner_first_name: "Bo",
    partner_last_name: "Kim",
    partner_kind: "partner",
    partnership_label: "Ann Lee & Bo Kim",
  });
  const LEGACY = fx.song({
    id: "song-legacy",
    processed_filename: "  ",
    is_legacy: true,
    partner_id: "p2",
    partner_first_name: "Team Rocket",
    partner_kind: "team",
    partnership_label: "Team Rocket",
  });

  it("shows an empty state with a link to add a song", async () => {
    renderPage();
    expect(await screen.findByText(/no songs yet/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add a song" })).toHaveAttribute("href", "/songs/add");
  });

  it("shows each song's file, metadata, partner and playback link", async () => {
    withGets({ "/v1/songs": [UPLOADED, LEGACY] });
    renderPage();

    const card = (await screen.findByText("Ann Lee & Bo Kim - Classic - Fever - v02")).closest(
      "div.rounded-lg"
    )!;
    expect(card).not.toHaveTextContent("2027");
    expect(card).toHaveTextContent("Uploaded: my mix final.mp3");
    expect(card).toHaveTextContent("Division Classic");
    expect(card).toHaveTextContent("Entered as Ann Lee & Bo Kim");
    expect(card).toHaveTextContent("Routine Fever");
    expect(card).toHaveTextContent("Descriptor v3");
    expect(
      within(card as HTMLElement).getByRole("link", { name: /open in google drive/i })
    ).toHaveAttribute("href", "https://drive.google.com/file/d/drive123/view");

    // Legacy songs have no audio and a placeholder entity is labelled as such.
    const legacyBtn = screen.getByRole("button", { name: "Legacy Song" });
    expect(legacyBtn).toBeDisabled();
    const legacyCard = legacyBtn.closest("div.rounded-lg")!;
    expect(legacyCard).toHaveTextContent("Entered as Team Rocket");
    expect(within(legacyCard as HTMLElement).getByText("Team Rocket", { selector: "p" })).toBeInTheDocument();
  });

  it("shows no partnership line for a song the API sent no label for", async () => {
    const alone = fx.song({ id: "song-alone", processed_filename: "alone.mp3" });
    withGets({ "/v1/songs": [alone] });
    renderPage();

    const card = (await screen.findByText("Untitled song")).closest("div.rounded-lg")!;
    expect(card).not.toHaveTextContent("Entered as");
  });

  it("deletes a song after confirming", async () => {
    let songs = [UPLOADED];
    withGets({ "/v1/songs": () => Promise.resolve(songs) });
    apiDel.mockImplementation(async () => {
      songs = [];
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("This will permanently remove Ann Lee & Bo Kim - Classic - Fever - v02.");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(apiDel).toHaveBeenCalledWith("/v1/songs/song-up"));
    expect(toast.success).toHaveBeenCalledWith("Song removed.");
    expect(await screen.findByText(/no songs yet/i)).toBeInTheDocument();
  });

  it("keeps the song when deletion fails, with a generic prompt for an unnamed song", async () => {
    withGets({ "/v1/songs": [{ ...LEGACY, partnership_label: null }] });
    apiDel.mockRejectedValue(new Error("Song is checked in"));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("This will permanently remove the song.");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Song is checked in"));
    expect(screen.getByRole("button", { name: "Legacy Song" })).toBeInTheDocument();
  });

  it("lists a song shared with the user with its Drive link but no Delete", async () => {
    const shared = fx.song({
      id: "song-shared",
      user_id: "user_partner",
      routine_name: "Their Routine",
      drive_file_id: "drive-shared",
      shared_with_me: true,
    });
    withGets({ "/v1/songs": [shared, UPLOADED] });
    renderPage();

    const card = (await screen.findByText("Their Routine", { selector: "p" })).closest(
      "div.rounded-lg"
    )! as HTMLElement;
    expect(card).toHaveTextContent("Shared with you");
    expect(
      within(card).getByRole("link", { name: /open in google drive/i })
    ).toHaveAttribute("href", "https://drive.google.com/file/d/drive-shared/view");
    expect(within(card).queryByRole("button", { name: "Delete" })).toBeNull();

    const own = screen
      .getByText("Ann Lee & Bo Kim - Classic - Fever - v02")
      .closest("div.rounded-lg")! as HTMLElement;
    expect(own).not.toHaveTextContent("Shared with you");
    expect(within(own).getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("shows on each song card the events it is submitted to, or that there are none", async () => {
    const other = fx.song({ id: "song-other", routine_name: "Other Routine", partnership_label: "Cy Doe & Di Roe" });
    withGets({
      "/v1/songs": [UPLOADED, other],
      "/v1/event-song-submissions": [
        fx.listedEventSongSubmission({ id: "sub-a", event_id: "ev-b", event_name: "Summer Swing", event_start_date: "2026-07-01", song_id: "song-up" }),
        fx.listedEventSongSubmission({ id: "sub-b", event_id: "ev-a", event_name: "Spring Classic", event_start_date: "2026-04-01", song_id: "song-up" }),
      ],
    });
    renderPage();

    const card = (await screen.findByText("Ann Lee & Bo Kim - Classic - Fever - v02")).closest("div.rounded-lg")!;
    await waitFor(() => expect(card).toHaveTextContent("Submitted to Spring Classic, Summer Swing"));
    const otherCard = screen.getByText("Other Routine").closest("div.rounded-lg")!;
    expect(otherCard).toHaveTextContent("Not submitted to any event");
  });

  it("reports a failure to load songs", async () => {
    withGets({ "/v1/songs": () => Promise.reject(new Error("songs down")) });
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load your songs: songs down");
    expect(screen.queryByText(/no songs yet/i)).not.toBeInTheDocument();
  });
});

describe("MyContentPage — events and sessions details", () => {
  beforeEach(resetMocks);

  it("links active events to their page and hides completed ones", async () => {
    const active = fx.event({ id: "act", name: "Live Fest", status: "active", start_date: "2026-05-01" });
    const done = fx.event({ id: "done", name: "Old Fest", status: "completed" });
    withGets({
      "/v1/events": [active, done, EVENT],
      "/v1/event-song-submissions": [
        fx.listedEventSongSubmission({ id: "a", event_id: "act", song_label: "Live Song", division: null }),
        fx.listedEventSongSubmission({ id: "b", event_id: "done", song_label: "Old Song" }),
        fx.listedEventSongSubmission({ id: "c", event_id: "ev1", song_label: "Spring Song", division: "Classic" }),
      ],
    });
    renderPage();

    expect(await screen.findByText("Live Fest")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to event" })).toHaveAttribute("href", "/events/act");
    expect(screen.getAllByRole("link", { name: "Go to event" })).toHaveLength(1);
    const editHrefs = screen
      .getAllByRole("link", { name: "Edit songs" })
      .map((l) => l.getAttribute("href"));
    expect(editHrefs.sort()).toEqual(["/event-submissions/act", "/event-submissions/ev1"]);
    expect(screen.getByText("Spring Song").parentElement).toHaveTextContent("Spring Song · Classic");
    expect(screen.getByText("Live Song").parentElement).toHaveTextContent(/^Live Song$/);
    expect(screen.queryByText("Old Fest")).not.toBeInTheDocument();
  });

  it("lists in-progress sessions in start order", async () => {
    const later = fx.session({
      ...ACTIVE_SESSION,
      id: "later",
      status: "in_progress",
      event_id: null,
      floor_trial_starts_at: ACTIVE_SESSION.floor_trial_starts_at + 86_400_000,
      floor_trial_ends_at: ACTIVE_SESSION.floor_trial_ends_at + 86_400_000,
    });
    withGets({ "/v1/sessions": [later, ACTIVE_SESSION] });
    renderPage();

    await screen.findByRole("heading", { name: /^active floor trials$/i });
    const links = screen.getAllByRole("link", { name: /^go to session$/i });
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/sessions/sess-active-1",
      "/sessions/later",
    ]);
    expect(screen.getByText("In progress")).toBeInTheDocument();
  });

  it("hides the active floor trials section when sessions fail to load", async () => {
    withGets({ "/v1/sessions": () => Promise.reject(new Error("down")) });
    renderPage();
    await screen.findByRole("heading", { name: /^songs$/i });
    expect(screen.queryByRole("heading", { name: /^active floor trials$/i })).toBeNull();
  });
});

describe("MyContentPage — retrying a failed load", () => {
  beforeEach(() => {
    apiGet.mockReset();
  });

  /** Fails the given paths until `recover()`, answering the rest as usual. */
  function failPaths(paths: string[]) {
    let fail = true;
    apiGet.mockImplementation((path: string) =>
      fail && paths.includes(path) ? Promise.reject(new Error("down")) : defaultApiGet(path)
    );
    return () => {
      fail = false;
    };
  }

  const calls = (path: string) => apiGet.mock.calls.filter(([p]) => p === path).length;

  it.each([
    ["active floor trials", ["/v1/sessions"]],
    ["your check-ins", ["/v1/checkins/mine"]],
    ["your event songs", ["/v1/events", "/v1/event-song-submissions"]],
    ["your songs", ["/v1/songs"]],
  ])("retries %s from the inline error", async (what, paths) => {
    const recover = failPaths(paths);
    const user = userEvent.setup();
    renderPage();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(`Couldn't load ${what}: down`);
    const before = paths.map(calls);
    recover();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    // Every query that failed is fetched again.
    expect(paths.map(calls)).toEqual(before.map((n) => n + 1));
  });
});

describe("MyContentPage — Music needed notice", () => {
  const ON_FILE = {
    song_id: "song-1",
    match: "strong" as const,
    song_label: "Pat Dancer & Pat Partner Classic 2027 Routine v01",
    partnership_label: "Pat Dancer & Pat Partner",
    division: "Classic",
    season_year: "2027",
    added_at: 1,
    same_division: true,
    submitted_this_season: ["DCSX 2026"],
  };
  const MY_SONG = fx.song({
    id: "song-1",
    partnership_label: "Pat Dancer & Pat Partner",
    division: "Classic",
    routine_name: "Midnight",
    season_year: "2027",
  });

  beforeEach(() => {
    resetMocks();
    apiPost.mockReset();
  });

  it("shows nothing when there are no reminders", async () => {
    renderPage();
    await screen.findByRole("heading", { name: /^songs$/i });
    expect(screen.queryByRole("heading", { name: /music needed/i })).toBeNull();
  });

  it("offers the song on file, without its season year, and submits it", async () => {
    const reminder = fx.registrationReminder({ event_id: "ev1", event_name: "The Open 2026", song: ON_FILE });
    withGets({ "/v1/registration-reminders": [reminder], "/v1/songs": [MY_SONG] });
    apiPost.mockResolvedValue(
      fx.eventSongSubmission({ event_id: "ev1", song_id: "song-1", event_name: "The Open 2026" })
    );
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("heading", { name: "Music needed for 1 of your registrations" });
    const card = screen.getByRole("article", { name: "The Open 2026, Classic" });
    expect(within(card).getByText("Pat Dancer & Pat Partner")).toBeInTheDocument();
    expect(within(card).getByText("Pat Dancer & Pat Partner - Classic - Midnight")).toBeInTheDocument();
    expect(within(card).getByText(/also submitted to dcsx 2026 this season/i)).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Choose a different song" })).toHaveAttribute(
      "href",
      "/event-submissions/ev1"
    );

    await user.click(within(card).getByRole("button", { name: "Submit this song" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/event-song-submissions", { event_id: "ev1", song_id: "song-1" })
    );
    expect(toast.success).toHaveBeenCalledWith("Submitted to The Open 2026.");
  });

  it("asks to replace the song the dancer already has in the slot, and replaces it on confirm", async () => {
    const reminder = fx.registrationReminder({ event_id: "ev1", event_name: "The Open 2026", song: ON_FILE });
    withGets({ "/v1/registration-reminders": [reminder], "/v1/songs": [MY_SONG] });
    apiPost
      .mockRejectedValueOnce(
        new ApiError("This entity already has a song submitted for Classic.", 409, "ENTITY_SLOT_TAKEN", undefined, {
          submission: { id: "sub-old", song_id: "song-old", song_label: "Pat Dancer & Pat Partner - Classic - Dawn", can_replace: true },
        })
      )
      .mockResolvedValueOnce(fx.eventSongSubmission({ event_id: "ev1", song_id: "song-1", event_name: "The Open 2026" }));
    const user = userEvent.setup();
    renderPage();

    const card = await screen.findByRole("article", { name: "The Open 2026, Classic" });
    await user.click(within(card).getByRole("button", { name: "Submit this song" }));
    const confirm = await screen.findByRole("dialog", { name: "Replace the song in Classic?" });
    expect(confirm).toHaveTextContent(
      "You already have Pat Dancer & Pat Partner - Classic - Dawn in Classic at The Open 2026. Replace it with Pat Dancer & Pat Partner - Classic - Midnight?"
    );
    await user.click(within(confirm).getByRole("button", { name: "Replace" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenLastCalledWith("/v1/event-song-submissions", { event_id: "ev1", song_id: "song-1", replace: true })
    );
    expect(toast.success).toHaveBeenCalledWith("Song replaced in Classic at The Open 2026.");
  });

  it("names an Other song's typed division when asking to replace and when it is replaced", async () => {
    const reminder = fx.registrationReminder({
      event_id: "ev1",
      event_name: "The Open 2026",
      song: { ...ON_FILE, division: "Other" },
    });
    withGets({
      "/v1/registration-reminders": [reminder],
      "/v1/songs": [{ ...MY_SONG, division: "Other", other_division: "Pro Showcase" }],
    });
    apiPost
      .mockRejectedValueOnce(
        new ApiError("This entity already has a song submitted for Other.", 409, "ENTITY_SLOT_TAKEN", undefined, {
          submission: { id: "sub-old", song_id: "song-old", song_label: "Pat Dancer & Pat Partner - Pro Showcase - Dawn", can_replace: true },
        })
      )
      .mockResolvedValueOnce(fx.eventSongSubmission({ event_id: "ev1", song_id: "song-1", event_name: "The Open 2026" }));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Submit this song" }));
    const confirm = await screen.findByRole("dialog", { name: "Replace the song in Pro Showcase?" });
    expect(confirm).toHaveTextContent(" in Pro Showcase at The Open 2026.");
    await user.click(within(confirm).getByRole("button", { name: "Replace" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Song replaced in Pro Showcase at The Open 2026."));
  });

  it("sends a song in another division to the event's page rather than submitting it", async () => {
    const reminder = fx.registrationReminder({ song: { ...ON_FILE, same_division: false } });
    withGets({ "/v1/registration-reminders": [reminder] });
    renderPage();

    const card = await screen.findByRole("article", { name: "Test Event, Classic" });
    expect(within(card).queryByRole("button", { name: "Submit this song" })).toBeNull();
    expect(within(card).getByRole("link", { name: "Submit a song" })).toHaveAttribute(
      "href",
      "/event-submissions/ev-1"
    );
  });

  it("points to upload when nothing is on file", async () => {
    withGets({ "/v1/registration-reminders": [fx.registrationReminder()] });
    renderPage();

    const card = await screen.findByRole("article", { name: "Test Event, Classic" });
    expect(within(card).getByText(/don't have a song on file/i)).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Upload a song" })).toHaveAttribute("href", "/songs/add");
  });

  it("hides an entry with Not me", async () => {
    let reminders = [fx.registrationReminder(), fx.registrationReminder({ registration_id: "reg-2", division: "Novice" })];
    withGets({ "/v1/registration-reminders": () => Promise.resolve(reminders) });
    apiPost.mockImplementation(() => {
      reminders = reminders.filter((r) => r.registration_id !== "reg-1");
      return Promise.resolve(undefined);
    });
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("heading", { name: "Music needed for 2 of your registrations" });
    const card = screen.getByRole("article", { name: "Test Event, Classic" });
    await user.click(within(card).getByRole("button", { name: "Not me" }));

    expect(apiPost).toHaveBeenCalledWith("/v1/registration-reminders/reg-1/dismiss", undefined);
    await screen.findByRole("heading", { name: "Music needed for 1 of your registrations" });
    expect(screen.queryByRole("article", { name: "Test Event, Classic" })).toBeNull();
  });

  it("asks about a near-name entry, and confirms it", async () => {
    let reminders = [
      fx.registrationReminder({
        dancer_2: "Pat Partnr",
        match: "possible",
        partnership_label: "Pat Dancer & Pat Partner",
      }),
    ];
    withGets({ "/v1/registration-reminders": () => Promise.resolve(reminders) });
    apiPost.mockImplementation(() => {
      reminders = [{ ...reminders[0], match: "exact" }];
      return Promise.resolve(undefined);
    });
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("heading", { name: "Is this you? 1 registration to confirm" });
    const card = screen.getByRole("article", { name: "Test Event, Classic" });
    expect(within(card).getByText("Possible match")).toBeInTheDocument();
    expect(within(card).getByText("Pat Dancer & Pat Partnr")).toBeInTheDocument();
    expect(within(card).queryByRole("link", { name: "Upload a song" })).toBeNull();

    await user.click(within(card).getByRole("button", { name: "Yes, that's me" }));
    expect(apiPost).toHaveBeenCalledWith("/v1/registration-reminders/reg-1/confirm", undefined);
    expect(toast.success).toHaveBeenCalledWith("Thanks. That entry at Test Event is yours.");
    // Confirmed with no music in: it now asks for a song.
    await screen.findByRole("heading", { name: "Music needed for 1 of your registrations" });
    expect(screen.getByRole("link", { name: "Upload a song" })).toBeInTheDocument();
  });

  it("says when a near-name entry's music is already in", async () => {
    withGets({
      "/v1/registration-reminders": [
        fx.registrationReminder({ match: "possible", has_music: true }),
        fx.registrationReminder({ registration_id: "reg-2", division: "Novice" }),
      ],
    });
    renderPage();

    await screen.findByRole("heading", { name: "Music needed for 1 of your registrations" });
    const card = screen.getByRole("article", { name: "Test Event, Classic" });
    expect(card).toHaveTextContent(/already in as pat dancer & pat partner/i);
    expect(screen.getByText(/spelled a little differently/i)).toBeInTheDocument();
  });

  it("stays out of the way when the reminders fail to load", async () => {
    withGets({ "/v1/registration-reminders": () => Promise.reject(new Error("down")) });
    renderPage();
    await screen.findByRole("heading", { name: /^songs$/i });
    expect(screen.queryByRole("heading", { name: /music needed/i })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

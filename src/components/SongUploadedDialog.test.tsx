// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiGet = vi.fn();
const apiPost = vi.fn();
vi.mock("@/api/client", async (importActual) => ({
  ...(await importActual<typeof import("@/api/client")>()),
  useApiClient: () => ({ get: apiGet, post: apiPost, patch: vi.fn(), del: vi.fn(), postForm: vi.fn() }),
}));

// The divisions each event runs: "ev-chosen" chose its own, the rest the shared list.
const useEventDivisionsMock = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useEventDivisions", () => ({ useEventDivisions: useEventDivisionsMock }));

import SongUploadedDialog, { type SongUploadedDialogProps } from "./SongUploadedDialog";
import { ApiError } from "@/api/client";
import { makeCheck } from "@/test/audioChecks";
import { CHOSEN_EVENT_DIVISIONS, LOADED_EVENT_DIVISIONS } from "@/test/divisions";
import { fx } from "@/test/fixtures";
import { renderWithQueryClient } from "@/test/render";
import type { ApiEvent, ApiRegistrationReminder, ApiSong } from "@/schemas";

const SPRING = fx.event({ id: "ev-1", name: "Spring Classic", start_date: "2026-04-01" });
const FALL = fx.event({ id: "ev-2", name: "Fall Fling", start_date: "2026-09-01" });
const SUMMER = fx.event({ id: "ev-3", name: "Summer Swing", start_date: "2026-06-01", status: "active" });
const OPEN = fx.event({ id: "ev-open", name: "The Open 2026", start_date: "2026-11-26" });
const CHOSEN = fx.event({ id: "ev-chosen", name: "Pro Weekend", start_date: "2026-07-01" });
const DONE = fx.event({ id: "ev-done", name: "Old Fest", start_date: "2025-01-01", status: "completed" });

const CLASSIC_SONG = fx.song({ id: "song-9", division: "Classic", partnership_label: "Ann Lee & Bo Kim" });

function mockApi({
  events = [SPRING, FALL],
  reminders = [],
  song = CLASSIC_SONG,
}: { events?: ApiEvent[]; reminders?: ApiRegistrationReminder[]; song?: ApiSong } = {}) {
  apiGet.mockImplementation((path: string) => {
    if (path === "/v1/events") return Promise.resolve(events);
    if (path === "/v1/registration-reminders") return Promise.resolve(reminders);
    if (path === `/v1/songs/${song.id}`) return Promise.resolve(song);
    return Promise.resolve([]);
  });
}

/** The submission the API answers a POST with. */
function accepted(body: { event_id: string; song_id: string; division?: string; round?: string }) {
  return fx.eventSongSubmission({
    id: `sub-${body.event_id}`,
    event_id: body.event_id,
    song_id: body.song_id,
    division: body.division ?? null,
    round: (body.round as "prelims_and_finals" | undefined) ?? "prelims_and_finals",
  });
}

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}

function renderDialog(props: Partial<SongUploadedDialogProps> = {}) {
  const onOpenChange = vi.fn();
  const view = renderWithQueryClient(
    <MemoryRouter initialEntries={["/songs/add"]}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <Where />
              <SongUploadedDialog open songId="song-9" variant="self" song={null} onOpenChange={onOpenChange} {...props} />
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  );
  return { onOpenChange, ...view };
}

/** One event's row in the dialog. */
async function row(name: string) {
  const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
  return within(dialog).findByRole("group", { name });
}

describe("SongUploadedDialog", () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
    apiPost.mockImplementation((_path: string, body: Parameters<typeof accepted>[0]) => Promise.resolve(accepted(body)));
    useEventDivisionsMock.mockReset();
    useEventDivisionsMock.mockImplementation((id: string) =>
      id === "ev-chosen" ? CHOSEN_EVENT_DIVISIONS : LOADED_EVENT_DIVISIONS
    );
  });

  it("says the song is in no event yet", async () => {
    mockApi();
    renderDialog();

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(dialog).toHaveAccessibleDescription(
      "It isn't submitted to any event yet. Add it to each event you're competing at."
    );
    expect(within(dialog).getByRole("button", { name: "Upload another song" })).toBeInTheDocument();
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith("/v1/registration-reminders"));
  });

  it("says \"they\" for a managed partnership's song", async () => {
    mockApi({ reminders: [fx.registrationReminder({ event_id: "ev-2", event_name: "Fall Fling" })] });
    renderDialog({ variant: "managed" });

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(dialog).toHaveAccessibleDescription(
      "It isn't submitted to any event yet. Add it to each event they're competing at."
    );
    expect(await within(dialog).findByText("They're registered at:")).toBeInTheDocument();
  });

  it("lists every event open for submissions, registered ones first, soonest first, with no search", async () => {
    mockApi({
      events: [FALL, DONE, SPRING, SUMMER, OPEN],
      reminders: [
        fx.registrationReminder({ registration_id: "r1", event_id: "ev-2", event_name: "Fall Fling" }),
        fx.registrationReminder({ registration_id: "r2", event_id: "ev-2", event_name: "Fall Fling", division: "Showcase" }),
        // A possible match is left to My Content to confirm.
        fx.registrationReminder({ registration_id: "r3", event_id: "ev-open", event_name: "The Open 2026", match: "possible" }),
      ],
    });
    renderDialog();

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    const registered = await within(dialog).findByRole("region", { name: "Registered events" });
    expect(within(registered).getByText("You're registered at:")).toBeInTheDocument();
    expect(within(registered).getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual(["Fall Fling"]);
    const others = within(dialog).getByRole("region", { name: "Other events" });
    // An event under way still takes songs; a finished one is left out.
    expect(within(others).getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual([
      "Spring Classic",
      "Summer Swing",
      "The Open 2026",
    ]);
    expect(within(dialog).queryByText(/Old Fest/)).toBeNull();
    expect(within(dialog).queryByRole("searchbox")).toBeNull();
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    // Each event has its own Submit; nothing links away to choose one.
    expect(within(dialog).getByRole("button", { name: "Submit to Fall Fling" })).toBeEnabled();
    expect(within(dialog).queryByRole("link", { name: "Choose an event" })).toBeNull();
  });

  it("without registrations, lists the open events as one list", async () => {
    mockApi();
    renderDialog();

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    const others = await within(dialog).findByRole("region", { name: "Other events" });
    expect(within(others).getByText("Events open for submissions:")).toBeInTheDocument();
    expect(within(dialog).queryByRole("region", { name: "Registered events" })).toBeNull();
  });

  it("one click submits the song with its own division, stays put, and confirms it in place", async () => {
    mockApi();
    const user = userEvent.setup();
    renderDialog();

    await user.click(within(await row("Spring Classic")).getByRole("button", { name: "Submit to Spring Classic" }));

    const spring = await row("Spring Classic");
    expect(await within(spring).findByRole("status")).toHaveTextContent("Submitted to Spring Classic in Classic.");
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(apiPost).toHaveBeenCalledWith("/v1/event-song-submissions", {
      event_id: "ev-1",
      song_id: "song-9",
      division: "Classic",
    });
    // No page change, and the dialog stays open for another event or closing.
    expect(screen.getByTestId("where")).toHaveTextContent("/songs/add");
    const dialog = screen.getByRole("dialog", { name: "Song uploaded" });
    expect(within(dialog).queryByRole("button", { name: "Submit to Spring Classic" })).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Submit to Fall Fling" }));
    expect(await within(await row("Fall Fling")).findByRole("status")).toHaveTextContent("Submitted to Fall Fling in Classic.");
    expect(apiPost).toHaveBeenCalledTimes(2);
  });

  it("fills in an Other song's typed division and sends it without asking", async () => {
    mockApi({ song: fx.song({ id: "song-9", division: "Other", other_division: "Pro Showcase" }) });
    const user = userEvent.setup();
    renderDialog();

    await user.click(within(await row("Spring Classic")).getByRole("button", { name: "Submit to Spring Classic" }));

    expect(await within(await row("Spring Classic")).findByRole("status")).toHaveTextContent(
      "Submitted to Spring Classic in Pro Showcase."
    );
    expect(apiPost).toHaveBeenCalledWith("/v1/event-song-submissions", {
      event_id: "ev-1",
      song_id: "song-9",
      division: "Other",
      other_division: "Pro Showcase",
    });
  });

  it("asks for a division the event runs when it doesn't run the song's, then submits once", async () => {
    mockApi({ events: [CHOSEN], song: fx.song({ id: "song-9", division: "Masters" }) });
    const user = userEvent.setup();
    renderDialog();

    const pro = await row("Pro Weekend");
    await user.click(within(pro).getByRole("button", { name: "Submit to Pro Weekend" }));
    expect(apiPost).not.toHaveBeenCalled();

    const divisions = within(pro).getByRole("radiogroup", { name: "Division" });
    // Only the event's own list.
    expect(within(divisions).getAllByRole("radio").map((r) => r.textContent)).toEqual([
      "Classic",
      "Showcase",
      "Pro Showcase",
      "Other",
    ]);
    const submit = within(pro).getByRole("button", { name: "Submit" });
    expect(submit).toBeDisabled();
    await user.click(within(divisions).getByRole("radio", { name: "Pro Showcase" }));
    await user.click(submit);

    expect(await within(pro).findByRole("status")).toHaveTextContent("Submitted to Pro Weekend in Pro Showcase.");
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(apiPost).toHaveBeenCalledWith("/v1/event-song-submissions", {
      event_id: "ev-chosen",
      song_id: "song-9",
      division: "Pro Showcase",
    });
  });

  it("asks for the division typed in when Other is chosen", async () => {
    mockApi({ events: [CHOSEN], song: fx.song({ id: "song-9", division: null }) });
    const user = userEvent.setup();
    renderDialog();

    const pro = await row("Pro Weekend");
    await user.click(within(pro).getByRole("button", { name: "Submit to Pro Weekend" }));
    await user.click(within(pro).getByRole("radio", { name: "Other" }));
    const submit = within(pro).getByRole("button", { name: "Submit" });
    expect(submit).toBeDisabled();
    await user.type(within(pro).getByLabelText("Your division"), "Couples Cabaret");
    await user.click(submit);

    expect(await within(pro).findByRole("status")).toHaveTextContent("Submitted to Pro Weekend in Couples Cabaret.");
    expect(apiPost).toHaveBeenCalledWith("/v1/event-song-submissions", {
      event_id: "ev-chosen",
      song_id: "song-9",
      division: "Other",
      other_division: "Couples Cabaret",
    });
  });

  it("asks for the rounds of Classic at The Open, starting at both, and sends the one chosen", async () => {
    mockApi({ events: [OPEN] });
    const user = userEvent.setup();
    renderDialog();

    const open = await row("The Open 2026");
    await user.click(within(open).getByRole("button", { name: "Submit to The Open 2026" }));
    expect(apiPost).not.toHaveBeenCalled();
    // The division came from the song, so it is not asked.
    expect(within(open).queryByRole("radiogroup", { name: "Division" })).toBeNull();
    const rounds = within(open).getByRole("radiogroup", { name: "Submission round" });
    expect(within(rounds).getByRole("radio", { name: "Prelims & Finals" })).toHaveAttribute("aria-checked", "true");
    await user.click(within(rounds).getByRole("radio", { name: "Finals Only" }));
    await user.click(within(open).getByRole("button", { name: "Submit" }));

    expect(await within(open).findByRole("status")).toHaveTextContent(
      "Submitted to The Open 2026 in Classic, finals only."
    );
    expect(apiPost).toHaveBeenCalledWith("/v1/event-song-submissions", {
      event_id: "ev-open",
      song_id: "song-9",
      division: "Classic",
      round: "finals_only",
    });
  });

  it("submits another division at The Open in one click, with no round", async () => {
    mockApi({ events: [OPEN], song: fx.song({ id: "song-9", division: "Showcase" }) });
    const user = userEvent.setup();
    renderDialog();

    await user.click(within(await row("The Open 2026")).getByRole("button", { name: "Submit to The Open 2026" }));

    expect(await within(await row("The Open 2026")).findByRole("status")).toHaveTextContent(
      "Submitted to The Open 2026 in Showcase."
    );
    expect(apiPost).toHaveBeenCalledWith("/v1/event-song-submissions", {
      event_id: "ev-open",
      song_id: "song-9",
      division: "Showcase",
    });
  });

  it("Cancel puts the questions away without submitting", async () => {
    mockApi({ events: [OPEN] });
    const user = userEvent.setup();
    renderDialog();

    const open = await row("The Open 2026");
    await user.click(within(open).getByRole("button", { name: "Submit to The Open 2026" }));
    await user.click(within(open).getByRole("button", { name: "Cancel" }));

    expect(within(open).queryByRole("radiogroup", { name: "Submission round" })).toBeNull();
    expect(within(open).getByRole("button", { name: "Submit to The Open 2026" })).toBeEnabled();
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("shows a taken slot in the dialog, keeps the event to try again, and links to its songs", async () => {
    mockApi();
    apiPost.mockRejectedValueOnce(
      new ApiError(
        "This entity already has a song submitted for Classic. Remove it before adding another.",
        409,
        "ENTITY_SLOT_TAKEN"
      )
    );
    const user = userEvent.setup();
    renderDialog();

    const spring = await row("Spring Classic");
    await user.click(within(spring).getByRole("button", { name: "Submit to Spring Classic" }));

    const alert = await within(spring).findByRole("alert");
    expect(alert).toHaveTextContent(
      "There's already a song in Classic at Spring Classic for this partnership. Remove it from the event before adding this one."
    );
    expect(within(alert).getByRole("link", { name: "See your songs at Spring Classic" })).toHaveAttribute(
      "href",
      "/event-submissions/ev-1"
    );
    expect(within(spring).queryByRole("status")).toBeNull();
    expect(within(spring).getByRole("button", { name: "Submit to Spring Classic" })).toBeEnabled();
    expect(screen.getByRole("dialog", { name: "Song uploaded" })).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("/songs/add");
    // Another event still submits.
    await user.click(within(await row("Fall Fling")).getByRole("button", { name: "Submit to Fall Fling" }));
    expect(await within(await row("Fall Fling")).findByRole("status")).toHaveTextContent("Submitted to Fall Fling");
  });

  describe("a slot the dancer already holds", () => {
    const taken = (canReplace: boolean) =>
      new ApiError("This entity already has a song submitted for Classic.", 409, "ENTITY_SLOT_TAKEN", undefined, {
        submission: { id: "sub-old", song_id: "song-old", song_label: "Ann Lee & Bo Kim - Classic - Old Waltz", can_replace: canReplace },
      });

    it("asks to replace it, naming both songs, the division and the event, and submits with replace on confirm", async () => {
      mockApi();
      apiPost.mockRejectedValueOnce(taken(true));
      const user = userEvent.setup();
      renderDialog();

      await user.click(within(await row("Spring Classic")).getByRole("button", { name: "Submit to Spring Classic" }));
      const confirm = await screen.findByRole("dialog", { name: "Replace the song in Classic?" });
      expect(confirm).toHaveTextContent(
        /You already have Ann Lee & Bo Kim - Classic - Old Waltz in Classic at Spring Classic\. Replace it with Ann Lee & Bo Kim.*\?/
      );
      await user.click(within(confirm).getByRole("button", { name: "Replace" }));

      const spring = await row("Spring Classic");
      expect(await within(spring).findByRole("status")).toHaveTextContent(
        "Submitted to Spring Classic in Classic, in place of Ann Lee & Bo Kim - Classic - Old Waltz."
      );
      expect(apiPost).toHaveBeenCalledTimes(2);
      expect(apiPost.mock.calls[1]![1]).toEqual({ event_id: "ev-1", song_id: "song-9", division: "Classic", replace: true });
      // Focus moves to the confirmation, not to the page.
      await waitFor(() => expect(within(spring).getByRole("status")).toHaveFocus());
    });

    it("changes nothing when the replace is cancelled, and offers the event again", async () => {
      mockApi();
      apiPost.mockRejectedValueOnce(taken(true));
      const user = userEvent.setup();
      renderDialog();

      await user.click(within(await row("Spring Classic")).getByRole("button", { name: "Submit to Spring Classic" }));
      const confirm = await screen.findByRole("dialog", { name: "Replace the song in Classic?" });
      await user.click(within(confirm).getByRole("button", { name: "Cancel" }));

      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Replace the song in Classic?" })).toBeNull());
      const spring = await row("Spring Classic");
      expect(within(spring).queryByRole("status")).toBeNull();
      expect(within(spring).queryByRole("alert")).toBeNull();
      expect(within(spring).getByRole("button", { name: "Submit to Spring Classic" })).toBeEnabled();
      expect(apiPost).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("dialog", { name: "Song uploaded" })).toBeInTheDocument();
    });

    it("offers The Open again when a replace asked after its rounds is cancelled", async () => {
      mockApi({ events: [OPEN] });
      apiPost.mockRejectedValueOnce(taken(true));
      const user = userEvent.setup();
      renderDialog();

      const open = await row("The Open 2026");
      await user.click(within(open).getByRole("button", { name: "Submit to The Open 2026" }));
      const rounds = within(open).getByRole("radiogroup", { name: "Submission round" });
      await user.click(within(rounds).getByRole("radio", { name: "Prelims Only" }));
      await user.click(within(open).getByRole("button", { name: "Submit" }));
      const confirm = await screen.findByRole("dialog", { name: "Replace the song in Classic?" });
      await user.click(within(confirm).getByRole("button", { name: "Cancel" }));

      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Replace the song in Classic?" })).toBeNull());
      // The rounds are put away and the event's Submit is back, as before.
      expect(within(open).queryByRole("radiogroup", { name: "Submission round" })).toBeNull();
      expect(within(open).getByRole("button", { name: "Submit to The Open 2026" })).toBeEnabled();
      expect(apiPost).toHaveBeenCalledTimes(1);
    });

    it("says the partner submitted a slot the partner holds, with no replace offered", async () => {
      mockApi();
      apiPost.mockRejectedValueOnce(taken(false));
      const user = userEvent.setup();
      renderDialog();

      const spring = await row("Spring Classic");
      await user.click(within(spring).getByRole("button", { name: "Submit to Spring Classic" }));
      expect(await within(spring).findByRole("alert")).toHaveTextContent(
        'Your partner already submitted "Ann Lee & Bo Kim - Classic - Old Waltz" in Classic at Spring Classic. Only they can remove or replace it.'
      );
      expect(screen.queryByRole("dialog", { name: /^Replace/ })).toBeNull();
      expect(apiPost).toHaveBeenCalledTimes(1);
    });
  });

  it("shows a division the event no longer runs in the dialog and asks for one it does", async () => {
    mockApi();
    apiPost.mockRejectedValueOnce(
      new ApiError("This event doesn't run Classic. Choose one of its divisions.", 400, "BAD_REQUEST")
    );
    const user = userEvent.setup();
    renderDialog();

    const spring = await row("Spring Classic");
    await user.click(within(spring).getByRole("button", { name: "Submit to Spring Classic" }));

    expect(await within(spring).findByRole("alert")).toHaveTextContent(
      "This event doesn't run Classic. Choose one of its divisions."
    );
    const divisions = within(spring).getByRole("radiogroup", { name: "Division" });
    await user.click(within(divisions).getByRole("radio", { name: "Showcase" }));
    await user.click(within(spring).getByRole("button", { name: "Submit" }));

    expect(await within(spring).findByRole("status")).toHaveTextContent("Submitted to Spring Classic in Showcase.");
    expect(within(spring).queryByRole("alert")).toBeNull();
    expect(apiPost).toHaveBeenLastCalledWith("/v1/event-song-submissions", {
      event_id: "ev-1",
      song_id: "song-9",
      division: "Showcase",
    });
  });

  it("says a song already in the event in the dialog", async () => {
    mockApi();
    apiPost.mockRejectedValueOnce(new ApiError("That song is already submitted to this event.", 409, "conflict"));
    const user = userEvent.setup();
    renderDialog();

    const spring = await row("Spring Classic");
    await user.click(within(spring).getByRole("button", { name: "Submit to Spring Classic" }));
    expect(await within(spring).findByRole("alert")).toHaveTextContent("This song is already submitted to Spring Classic.");
  });

  it("says when no event is open, and offers the event picker with the song", async () => {
    mockApi({ events: [DONE] });
    renderDialog();

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(await within(dialog).findByText("No events are open for submissions right now.")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Choose an event" })).toHaveAttribute(
      "href",
      "/event-submissions?song=song-9"
    );
  });

  it("links to the event picker without a song when the upload named none, and submits nothing", async () => {
    mockApi();
    renderDialog({ songId: null });

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(within(dialog).getByRole("link", { name: "Choose an event" })).toHaveAttribute("href", "/event-submissions");
    expect(within(dialog).queryByRole("button", { name: /^Submit to / })).toBeNull();
  });

  it("says the events couldn't load, with a retry and the picker link", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events") return Promise.reject(new Error("Network down"));
      if (path === "/v1/songs/song-9") return Promise.resolve(CLASSIC_SONG);
      return Promise.resolve([]);
    });
    renderDialog();

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Couldn't load the events: Network down");
    expect(within(dialog).getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Choose an event" })).toBeInTheDocument();
  });

  it("Upload another song closes it", async () => {
    mockApi();
    const user = userEvent.setup();
    const { onOpenChange } = renderDialog();

    await user.click(await screen.findByRole("button", { name: "Upload another song" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("reads the registrations again once closed, not while it is open", async () => {
    mockApi({ reminders: [fx.registrationReminder({ event_id: "ev-2", event_name: "Fall Fling" })] });
    const user = userEvent.setup();
    const { queryClient } = renderDialog();
    const reminderReads = () => apiGet.mock.calls.filter(([p]) => p === "/v1/registration-reminders").length;

    await user.click(within(await row("Fall Fling")).getByRole("button", { name: "Submit to Fall Fling" }));
    await within(await row("Fall Fling")).findByRole("status");
    // Still first, under registered, after its submit.
    expect(within(screen.getByRole("region", { name: "Registered events" })).getByRole("group", { name: "Fall Fling" })).toBeInTheDocument();
    expect(reminderReads()).toBe(1);

    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    await user.click(screen.getByRole("button", { name: "Upload another song" }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: expect.arrayContaining(["registrationReminders.list"]) });
  });

  it("shows the finished audio check and waveform above the event choices", async () => {
    mockApi();
    const song = fx.song({
      id: "song-9",
      partnership_label: "Ann Lee & Bo Kim",
      division: "Classic",
      audio_check: makeCheck({ waveform_peaks: [0.2, 0.6, 0.3] }),
    });
    renderDialog({ song });

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    const results = within(dialog).getByRole("region", { name: "Audio check results" });
    expect(within(results).getByRole("img", { name: "Waveform of Ann Lee & Bo Kim - Classic, against full scale" })).toBeInTheDocument();
    expect(within(results).getByText("True peak")).toBeInTheDocument();
    expect(within(results).getByText("1 thing to check against the music standard.")).toBeInTheDocument();
    expect(within(dialog).queryByText(/still running/)).toBeNull();
    // The results come first, the choices after them.
    const submit = await within(dialog).findByRole("button", { name: "Submit to Spring Classic" });
    expect(results.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows a check that could not be completed as the results do elsewhere", async () => {
    mockApi();
    const song = fx.song({
      id: "song-9",
      audio_check: makeCheck({ status: "error", error: "ffprobe failed", flagged: 0, rules: [] }),
    });
    renderDialog({ song });

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(within(dialog).getByText("This file could not be checked.")).toBeInTheDocument();
    expect(await within(dialog).findByRole("button", { name: "Submit to Spring Classic" })).toBeInTheDocument();
  });

  it("says the check is still running, with results to come on My Content", async () => {
    mockApi();
    renderDialog({ song: null });

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(dialog).toHaveTextContent("The audio check is still running. Its results will appear on My Content.");
    expect(within(dialog).getByRole("link", { name: "My Content" })).toHaveAttribute("href", "/my-content");
    expect(within(dialog).queryByRole("region", { name: "Audio check results" })).toBeNull();
  });

  it("treats a song whose check is still pending as still running", async () => {
    mockApi();
    renderDialog({ song: fx.song({ id: "song-9", audio_check: makeCheck({ status: "pending" }) }) });

    expect(await screen.findByRole("dialog", { name: "Song uploaded" })).toHaveTextContent(
      "The audio check is still running."
    );
  });

  it("offers no events while the check is still running", async () => {
    mockApi();
    renderDialog({ checking: true, onSkip: vi.fn() });

    const dialog = await screen.findByRole("dialog", { name: "Song uploaded" });
    expect(within(dialog).getByRole("status", { name: "Checking the audio" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /^Submit to / })).toBeNull();
    expect(apiGet).not.toHaveBeenCalledWith("/v1/events", expect.anything());
  });

  it("shows nothing and asks for nothing while closed", () => {
    renderDialog({ open: false });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiGet).not.toHaveBeenCalled();
  });
});

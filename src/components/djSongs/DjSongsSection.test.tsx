// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fx } from "@/test/fixtures";

const { apiGet, apiPost, apiPut, apiPatch, apiDel, apiClient } = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  const put = vi.fn();
  const patch = vi.fn();
  const del = vi.fn();
  return {
    apiGet: get,
    apiPost: post,
    apiPut: put,
    apiPatch: patch,
    apiDel: del,
    apiClient: { get, post, patch, put, del, postForm: vi.fn() },
  };
});
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));
const authMe = vi.hoisted(() => ({ current: { isAdmin: false, me: { id: "me" } } }));
vi.mock("@/hooks/useAuthMe", () => ({ useAuthMe: () => authMe.current }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import DjSongsSection from "./DjSongsSection";
import { OTHER } from "@/lib/djSongs";
import { renderWithQueryClient } from "@/test/render";

const EVENT = fx.event({ id: "ev-1", name: "Spring Swing" });

function renderSection(query = "") {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[`/here${query}`]}>
      <DjSongsSection event={EVENT} />
    </MemoryRouter>
  );
}

function song(over: Record<string, unknown>) {
  return {
    id: "s1",
    event_id: "ev-1",
    division: "Novice JnJ",
    level: "Novice",
    contest_type: "JnJ",
    round: null,
    heat: null,
    position: 0,
    title: "Neon Harbor",
    artist: "Juno Park",
    remix: "",
    matches: [],
    own_matches: [],
    round_shared: false,
    created_at: 0,
    updated_at: 0,
    ...over,
  };
}

const PARSED = {
  format: "vdj_m3u",
  entries: [
    { line: 1, raw: "#EXTVDJ:1", title: "Danger", artist: "Blake Hart", remix: "", path: "/m/d.mp3" },
    { line: 3, raw: "#EXTVDJ:2", title: "Fade", artist: "Kit Marlowe", remix: "", path: "/m/f.mp3" },
  ],
  unreadable: [{ line: 5, text: "???", reason: "no title tag" }],
  skipped: 1,
  notes: [],
};

const PLAN = {
  fingerprint: "fp-1",
  counts: { kept: 0, moved: 1, renamed: 0, added: 2, removed: 1 },
  moved: [{ id: "s2", title: "Stand By Me", artist: "Ben King", remix: "", division: "Novice JnJ", from_round: "prelims", from_heat: 1, round: "semifinals", heat: 1 }],
  renamed: [],
  added: [
    { position: 0, title: "Danger", artist: "Blake Hart", remix: "", division: "Novice JnJ", round: null, heat: 1 },
    { position: 1, title: "Fade", artist: "Kit Marlowe", remix: "", division: "Advanced Strictly", round: null, heat: null },
  ],
  removed: [{ id: "s1", title: "Neon Harbor", artist: "Juno Park", remix: "", division: "Novice JnJ", round: null, heat: null }],
  shared_rounds: [{ division: "Novice JnJ", round: "prelims" }],
};

/** Picks a row's contest while reviewing: the rows come before the form that adds one song. */
function pick(row: number, contestType: string, division = "", heat = "") {
  fireEvent.change(screen.getAllByRole("combobox", { name: "Contest type" })[row], { target: { value: contestType } });
  fireEvent.change(screen.getAllByRole("combobox", { name: "Division" })[row], { target: { value: division } });
  fireEvent.change(screen.getAllByRole("textbox", { name: "Heat" })[row], { target: { value: heat } });
}

/** Reads a list, up to its songs being shown for review. */
async function readList(parsed: unknown = PARSED) {
  apiPost.mockImplementation((path: string) => {
    if (path === "/v1/events/ev-1/dj-songs/parse") return Promise.resolve(parsed);
    if (path === "/v1/events/ev-1/dj-songs/import/preview") return Promise.resolve(PLAN);
    return Promise.reject(new Error(path));
  });
  renderSection();
  await screen.findByText("Neon Harbor - Juno Park");
  fireEvent.change(screen.getByLabelText("Or paste the songs"), { target: { value: "anything" } });
  fireEvent.click(screen.getByRole("button", { name: "Read songs" }));
  return screen.findByRole("button", { name: "Review changes" });
}

beforeEach(() => {
  authMe.current = { isAdmin: false, me: { id: "me" } };
  for (const f of [apiGet, apiPost, apiPut, apiPatch, apiDel]) f.mockReset();
  apiGet.mockImplementation((path: string) => {
    if (path === "/v1/events/ev-1/dj-songs/mine") {
      return Promise.resolve([
        song({ matches: [{ level: "exact", text: "neon harbor - JUNO PARK" }] }),
        song({ id: "s2", position: 1, title: "Stand By Me", artist: "Ben King" }),
      ]);
    }
    if (path.startsWith("/v1/events/ev-1/dj-songs/round-shared?")) return Promise.resolve({ shared: false });
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });
});

describe("DjSongsSection", () => {
  it("lists the caller's songs by division with other DJs' matches as text only", async () => {
    renderSection();
    expect(await screen.findByText("Neon Harbor - Juno Park")).toBeInTheDocument();
    expect(screen.getByText(/Another DJ: same song/)).toBeInTheDocument();
    expect(screen.getByText("Same song: neon harbor - JUNO PARK")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Novice JnJ" })).toBeInTheDocument();
  });

  it("flags a song the caller has planned twice themselves, and where", async () => {
    const twin = (over: Record<string, unknown>) => ({ level: "exact", text: "Neon Harbor - Juno Park", round: null, heat: null, ...over });
    apiGet.mockResolvedValue([
      song({ id: "a", own_matches: [twin({ id: "b", division: "Advanced JnJ", heat: 2 })] }),
      song({ id: "b", division: "Advanced JnJ", level: "Advanced", heat: 2, own_matches: [twin({ id: "a", division: "Novice JnJ" })] }),
      song({ id: "c", title: "Fade", own_matches: [] }),
    ]);
    renderSection();
    expect(await screen.findByText("Also in Advanced JnJ, heat 2")).toBeInTheDocument();
    expect(screen.getByText("Also in Novice JnJ")).toBeInTheDocument();
    expect(screen.getAllByText("Planned twice")).toHaveLength(2);
    expect(screen.queryByText(/Another DJ/)).not.toBeInTheDocument();
  });

  it("borders a duplicate by its strongest match, whoever has the other copy", async () => {
    const other = (level: string) => ({ level, text: "Someone - Something" });
    const own = (level: string) => ({ ...other(level), id: "x", division: "Advanced JnJ", round: null, heat: null });
    apiGet.mockResolvedValue([
      song({ id: "a", title: "Exact", matches: [other("exact")] }),
      song({ id: "b", title: "Likely", matches: [other("likely")] }),
      song({ id: "c", title: "Possible", matches: [other("possible")] }),
      song({ id: "d", title: "Repeated", own_matches: [own("possible")] }),
      song({ id: "e", title: "Both", matches: [other("possible")], own_matches: [own("exact")] }),
      song({ id: "f", title: "Alone" }),
    ]);
    renderSection();
    const row = (title: string) => screen.getByText(`${title} - Juno Park`).closest("li");
    await screen.findByText("Exact - Juno Park");
    for (const title of ["Exact", "Likely", "Both"]) expect(row(title)).toHaveClass("border-destructive");
    for (const title of ["Possible", "Repeated"]) expect(row(title)).toHaveClass("border-yellow-500");
    expect(row("Alone")).not.toHaveClass("border-2");
    expect(screen.getByText("Planned twice?")).toHaveClass("border-yellow-500");
    expect(screen.getByText("Planned twice")).toHaveClass("bg-destructive-strong");
  });

  it("imports songs for several contests and heats at once", async () => {
    apiPut.mockResolvedValue([]);
    const button = await readList();
    expect(apiPost).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/parse", { text: "anything" });
    expect(screen.getByText(/Line 5: \?\?\? — no title tag/)).toBeInTheDocument();

    expect(button).toBeDisabled();
    expect(screen.getByText(/2 songs still need a contest type or division/)).toBeInTheDocument();
    pick(0, "JnJ", "Novice", "1");
    pick(1, "Strictly", "Advanced");
    expect(screen.queryByText(/still need/)).not.toBeInTheDocument();
    expect(screen.getByText(/the whole list for Advanced Strictly \(new\), Novice JnJ \(2 now\)/)).toBeInTheDocument();
    fireEvent.change(screen.getAllByLabelText("Title")[0], { target: { value: "Danger!" } });
    fireEvent.click(button);

    const entries = [
      {
        division: "Novice JnJ",
        level: "Novice",
        contest_type: "JnJ",
        round: null,
        heat: 1,
        title: "Danger!",
        artist: "Blake Hart",
        remix: "",
        raw: "#EXTVDJ:1",
        path: "/m/d.mp3",
      },
      {
        division: "Advanced Strictly",
        level: "Advanced",
        contest_type: "Strictly",
        round: null,
        heat: null,
        title: "Fade",
        artist: "Kit Marlowe",
        remix: "",
        raw: "#EXTVDJ:2",
        path: "/m/f.mp3",
      },
    ];
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/import/preview", { entries, split: [] })
    );
    expect(await screen.findByText("Danger - Blake Hart · Novice JnJ, heat 1")).toBeInTheDocument();
    expect(screen.getByText("Fade - Kit Marlowe · Advanced Strictly")).toBeInTheDocument();
    expect(screen.getByText(/was prelims, heat 1/)).toBeInTheDocument();
    // Pointed out, and not in the way.
    expect(screen.getByText("Another DJ also has songs for Novice JnJ prelims.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    await waitFor(() =>
      expect(apiPut).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/import", { entries, split: [], fingerprint: "fp-1" })
    );
    // Back to the start for the next list.
    expect(await screen.findByRole("button", { name: "Read songs" })).toBeInTheDocument();
  });

  it("says which rounds an import replaces, and that the contest's other songs stay", async () => {
    apiGet.mockResolvedValue([
      song({ id: "a", round: "prelims", heat: 1 }),
      song({ id: "b", round: "prelims", heat: 2, title: "Stand By Me" }),
      song({ id: "c", round: "finals", title: "Slow Copper" }),
    ]);
    const button = await readList();
    pick(0, "JnJ", "Novice");
    pick(1, "JnJ", "Novice");
    fireEvent.change(screen.getByLabelText("Round for every ticked song"), { target: { value: "finals" } });
    expect(
      screen.getByText(/This becomes the whole list for Novice JnJ finals \(1 now\)\. Your other songs for Novice JnJ stay\./)
    ).toBeInTheDocument();
    fireEvent.change(screen.getAllByRole("combobox", { name: "Round" })[0], { target: { value: "prelims" } });
    expect(screen.getByText(/for Novice JnJ prelims \(2 now\), Novice JnJ finals \(1 now\)\./)).toBeInTheDocument();
    expect(screen.queryByText(/Your other songs/)).not.toBeInTheDocument();
    fireEvent.click(button);
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/import/preview", {
        split: [],
        entries: [expect.objectContaining({ round: "prelims" }), expect.objectContaining({ round: "finals" })],
      })
    );
  });

  it("fills a contest and heat down, and needs none for a song left out", async () => {
    const button = await readList();
    pick(0, OTHER, "", "3x");
    fireEvent.change(screen.getByLabelText("Contest type name"), { target: { value: "ProAm Routines" } });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Keep Fade"));
    expect(button).toBeEnabled();
    fireEvent.click(screen.getByLabelText("Keep Fade"));
    fireEvent.click(screen.getByRole("button", { name: "Fill down from Danger" }));
    fireEvent.click(button);
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/import/preview", {
        split: [],
        entries: ["Danger", "Fade"].map((title) =>
          // Blank, not null: the API takes an empty level as none.
          expect.objectContaining({ title, division: "ProAm Routines", level: "", contest_type: "ProAm Routines", heat: 3 })
        ),
      })
    );
  });

  it("sets a contest type, division, round or heat for every ticked song at once", async () => {
    const button = await readList();
    const all = (label: string) => screen.getByLabelText(`${label} for every ticked song`);
    const rowValues = (role: "combobox" | "textbox", name: string) =>
      screen.getAllByRole(role, { name }).slice(0, 2).map((e) => (e as HTMLInputElement).value);
    expect(screen.getByText("Set for every ticked song (2):")).toBeInTheDocument();

    // Each on its own: the division leaves the contest type that is there.
    pick(0, "Strictly");
    fireEvent.change(all("Division"), { target: { value: "Novice" } });
    expect(rowValues("combobox", "Division")).toEqual(["Novice", "Novice"]);
    expect(rowValues("combobox", "Contest type")).toEqual(["Strictly", ""]);
    // Ready for the next pick, the same one included.
    expect(all("Division")).toHaveValue("");
    fireEvent.change(all("Contest type"), { target: { value: "JnJ" } });
    fireEvent.change(all("Heat"), { target: { value: "4" } });
    expect(rowValues("combobox", "Contest type")).toEqual(["JnJ", "JnJ"]);
    expect(rowValues("textbox", "Heat")).toEqual(["4", "4"]);
    fireEvent.change(all("Round"), { target: { value: "semifinals" } });
    expect(rowValues("combobox", "Round")).toEqual(["semifinals", "semifinals"]);
    expect(all("Round")).toHaveValue("");
    expect(button).toBeEnabled();

    // Only the ticked ones.
    fireEvent.click(screen.getByLabelText("Keep Danger"));
    fireEvent.change(all("Division"), { target: { value: OTHER } });
    fireEvent.change(all("Division name"), { target: { value: "Masters" } });
    expect(rowValues("combobox", "Division")).toEqual(["Novice", OTHER]);
    expect(screen.getByLabelText("Division name")).toHaveValue("Masters");
    fireEvent.click(screen.getByLabelText("Keep every song"));
    expect(screen.getByLabelText("Keep Danger")).toBeChecked();
    fireEvent.click(screen.getByLabelText("Keep every song"));
    expect(button).toBeDisabled();
  });

  it("takes headings in the list for the songs under them", async () => {
    const entry = (line: number, title: string) => ({ line, raw: `A - ${title}`, title, artist: "A", remix: "", path: "" });
    const heading = (line: number, text: string) => ({ line, text, reason: 'expected "Title - Artist"' });
    const button = await readList({
      format: "text",
      entries: [entry(3, "One"), entry(5, "Two")],
      unreadable: [heading(1, "Novice JnJ"), heading(2, "Heat 1"), heading(4, "Heat 2")],
      skipped: 0,
      notes: [],
    });
    expect(button).toBeEnabled();
    expect(screen.queryByText("Lines not read")).not.toBeInTheDocument();
    expect(screen.getAllByRole("textbox", { name: "Heat" }).slice(0, 2).map((e) => (e as HTMLInputElement).value)).toEqual(["1", "2"]);
    expect(screen.getAllByRole("combobox", { name: "Division" })[1]).toHaveValue("Novice");
  });

  it("sets a list headed by heat alone with one contest and one fill down", async () => {
    const entry = (line: number, title: string) => ({ line, raw: `A - ${title}`, title, artist: "A", remix: "", path: "" });
    const button = await readList({
      format: "text",
      entries: [entry(2, "One"), entry(4, "Two")],
      unreadable: [
        { line: 1, text: "Heat 1", reason: "" },
        { line: 3, text: "Heat 2", reason: "" },
      ],
      skipped: 0,
      notes: [],
    });
    pick(0, "JnJ", "Novice", "1");
    fireEvent.click(screen.getByRole("button", { name: "Fill down from One" }));
    fireEvent.click(button);
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/import/preview", {
        split: [],
        entries: [
          expect.objectContaining({ title: "One", division: "Novice JnJ", round: null, heat: 1 }),
          expect.objectContaining({ title: "Two", division: "Novice JnJ", heat: 2 }),
        ],
      })
    );
  });

  it("swaps title and artist for the whole list", async () => {
    await readList();
    fireEvent.click(screen.getByRole("button", { name: "Swap title and artist" }));
    expect(screen.getAllByLabelText("Title")[0]).toHaveValue("Blake Hart");
    expect(screen.getAllByLabelText("Artist")[0]).toHaveValue("Danger");
  });

  it("re-plans when the list changed since the review", async () => {
    apiPut.mockRejectedValueOnce(Object.assign(new Error("changed"), { status: 409 }));
    const button = await readList();
    pick(0, "JnJ", "Novice");
    pick(1, "JnJ", "Novice");
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole("button", { name: "Apply changes" }));
    await waitFor(() =>
      expect(apiPost.mock.calls.filter(([p]) => String(p).endsWith("/import/preview"))).toHaveLength(2)
    );
  });

  it("shows a contest's songs by round and heat, and moves one to another contest", async () => {
    apiGet.mockResolvedValue([
      song({ id: "a", title: "Later", round: "semifinals", heat: 1, position: 0 }),
      song({ id: "b", title: "First", round: "prelims", heat: 1, position: 1 }),
    ]);
    apiPatch.mockResolvedValue(song({ id: "b" }));
    renderSection();
    const list = await screen.findByRole("region", { name: "Novice JnJ" });
    expect(list.textContent).toMatch(/Prelims, heat 1.*First.*Semifinals, heat 1.*Later/);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    pick(0, "Strictly", "Advanced", "");
    expect(screen.getAllByRole("combobox", { name: "Round" })[0]).toHaveValue("prelims");
    fireEvent.change(screen.getAllByRole("combobox", { name: "Round" })[0], { target: { value: "finals" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/b", {
        title: "First",
        artist: "Juno Park",
        remix: "",
        round: "finals",
        heat: null,
        division: "Advanced Strictly",
        level: "Advanced",
        contest_type: "Strictly",
      })
    );
  });

  it("lets an admin keep the list of one of the event's DJs", async () => {
    authMe.current = { isAdmin: true, me: { id: "me" } };
    const staff = (user_id: string, role: string, first_name: string) => ({
      event_id: "ev-1",
      user_id,
      role,
      email: `${user_id}@example.com`,
      first_name,
      last_name: null,
      granted_by: "me",
      granted_at: 0,
    });
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events/ev-1/staff") {
        return Promise.resolve([
          staff("u-bo", "dj", "Bo"),
          staff("u-bo", "event-manager", "Bo"),
          staff("u-cy", "coordinator", "Cy"),
          staff("me", "dj", "Me"),
        ]);
      }
      if (path === "/v1/events/ev-1/dj-songs/mine") return Promise.resolve([song({})]);
      if (path === "/v1/events/ev-1/dj-songs/mine?on_behalf_of_user_id=u-bo") {
        return Promise.resolve([song({ id: "bo-1", title: "Bo Song" })]);
      }
      return Promise.reject(new Error(`unexpected GET ${path}`));
    });
    apiPost.mockResolvedValue(song({ id: "bo-2" }));
    apiDel.mockResolvedValue({ deleted: true });
    renderSection();
    await screen.findByText("Neon Harbor - Juno Park");
    const whose = screen.getByRole("combobox", { name: "Whose songs" });
    await screen.findByRole("option", { name: "Bo" });
    expect([...whose.querySelectorAll("option")].map((o) => o.textContent)).toEqual(["Mine", "Bo"]);
    // Typed for their own list, so absent from Bo's.
    fireEvent.change(screen.getByLabelText("Or paste the songs"), { target: { value: "mine" } });

    fireEvent.change(whose, { target: { value: "u-bo" } });
    expect(await screen.findByText("Bo Song - Juno Park")).toBeInTheDocument();
    expect(screen.getByText("Bo's songs")).toBeInTheDocument();
    expect(screen.queryByText("Neon Harbor - Juno Park")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Or paste the songs")).toHaveValue("");

    fireEvent.change(screen.getByLabelText("Song title"), { target: { value: "Fade" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith(
        "/v1/events/ev-1/dj-songs?on_behalf_of_user_id=u-bo",
        expect.objectContaining({ title: "Fade" })
      )
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(apiDel).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/bo-1?on_behalf_of_user_id=u-bo")
    );
  });

  it("points out the rounds another DJ has songs for too, once each", async () => {
    apiGet.mockImplementation((path: string) =>
      Promise.resolve(
        path.endsWith("/mine")
          ? [
              song({ id: "a", round: "prelims", heat: 1, round_shared: true }),
              song({ id: "b", round: "prelims", heat: 2, title: "Fade", round_shared: true }),
              song({ id: "c", round: "finals", title: "Danger" }),
            ]
          : { shared: false }
      )
    );
    renderSection();
    expect(await screen.findByText("Another DJ also has songs for Novice JnJ prelims.")).toBeInTheDocument();
    expect(screen.getAllByText(/Another DJ also has/)).toHaveLength(1);
  });

  it("says before a song is added that another DJ has songs for that round", async () => {
    const asked: string[] = [];
    apiGet.mockImplementation((path: string) => {
      if (path.endsWith("/mine")) return Promise.resolve([song({})]);
      asked.push(path);
      return Promise.resolve({ shared: path.endsWith("division=Novice+JnJ&round=finals") });
    });
    renderSection();
    await screen.findByText("Neon Harbor - Juno Park");
    await waitFor(() => expect(asked).toEqual(["/v1/events/ev-1/dj-songs/round-shared?division=Novice+JnJ"]));
    expect(screen.queryByText(/Another DJ also has/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Round" }), { target: { value: "finals" } });
    expect(await screen.findByText("Another DJ also has songs for Novice JnJ finals.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Song title"), { target: { value: "Fade" } });
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
    // Another contest is asked about before anything is said of it.
    fireEvent.change(screen.getByRole("combobox", { name: "Contest type" }), { target: { value: "Strictly" } });
    expect(screen.queryByText(/Another DJ also has/)).not.toBeInTheDocument();
    await waitFor(() => expect(asked).toContain("/v1/events/ev-1/dj-songs/round-shared?division=Novice+Strictly&round=finals"));
  });

  it("checks a song against every list before it is added", async () => {
    const asked: string[] = [];
    let answer: unknown = { matches: [], own_matches: [] };
    apiGet.mockImplementation((path: string) => {
      if (path.endsWith("/mine")) return Promise.resolve([]);
      if (!path.includes("/check?")) return Promise.resolve({ shared: false });
      asked.push(path);
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    });
    renderSection();
    const button = screen.getByRole("button", { name: "Check" });
    const title = screen.getByLabelText("Title to check");
    expect(button).toBeDisabled();
    fireEvent.change(title, { target: { value: " Fade " } });
    fireEvent.click(button);
    expect(await screen.findByText("No one has Fade on their list yet.")).toBeInTheDocument();
    expect(asked).toEqual(["/v1/events/ev-1/dj-songs/check?title=Fade"]);

    // Another song: the answer goes until it is asked about.
    answer = {
      matches: [{ level: "possible", text: "Fade Away - Kit Marlowe" }],
      own_matches: [{ level: "exact", id: "x", text: "Fade - Kit Marlowe", division: "Novice JnJ", round: "finals", heat: null }],
    };
    fireEvent.change(screen.getByLabelText("Artist to check (optional)"), { target: { value: "Kit Marlowe" } });
    await waitFor(() => expect(screen.queryByText(/No one has/)).not.toBeInTheDocument());
    fireEvent.click(button);
    const list = await screen.findByRole("list", { name: "Already planned" });
    expect(asked[1]).toBe("/v1/events/ev-1/dj-songs/check?title=Fade&artist=Kit+Marlowe");
    expect(list).toHaveClass("border-destructive");
    expect(list).toHaveTextContent("Another DJ: possibly the same Fade Away - Kit Marlowe");
    expect(list).toHaveTextContent("You: same song Fade - Kit Marlowe · Novice JnJ, finals");

    // The same song again is asked again: lists change.
    answer = new Error("offline");
    fireEvent.click(button);
    expect(await screen.findByText("Could not check the song: offline")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Already planned" })).not.toBeInTheDocument();
    for (const write of [apiPost, apiPut, apiPatch, apiDel]) expect(write).not.toHaveBeenCalled();
  });

  it("offers no one else's list to anyone but an admin", async () => {
    renderSection();
    await screen.findByText("Neon Harbor - Juno Park");
    expect(screen.queryByLabelText("Whose songs")).not.toBeInTheDocument();
  });

  it("edits, removes and adds songs by hand", async () => {
    apiPatch.mockResolvedValue(song({ title: "Neon Harbour" }));
    apiDel.mockResolvedValue({ deleted: true });
    apiPost.mockResolvedValue(song({ id: "s3", title: "Fade" }));
    renderSection();
    await screen.findByText("Neon Harbor - Juno Park");

    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    fireEvent.change(screen.getByDisplayValue("Neon Harbor"), { target: { value: "Neon Harbour" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/s1", {
        title: "Neon Harbour",
        artist: "Juno Park",
        remix: "",
        round: null,
        heat: null,
      })
    );

    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    await waitFor(() => expect(apiDel).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/s2"));

    fireEvent.change(screen.getByLabelText("Song title"), { target: { value: "Fade" } });
    fireEvent.change(screen.getByLabelText("Song artist"), { target: { value: "Kit Marlowe" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs", {
        division: "Novice JnJ",
        level: "Novice",
        contest_type: "JnJ",
        round: null,
        heat: null,
        title: "Fade",
        artist: "Kit Marlowe",
      })
    );
  });
});

describe("DjSongsSection from a link to a DJ's list", () => {
  it("never shows an admin their own list while the DJ is being looked up", async () => {
    authMe.current = { isAdmin: true, me: { id: "me" } };
    let answer: (staff: unknown) => void = () => undefined;
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/events/ev-1/staff") return new Promise((resolve) => (answer = resolve));
      if (path === "/v1/events/ev-1/dj-songs/mine?on_behalf_of_user_id=u-bo") {
        return Promise.resolve([song({ id: "bo-1", title: "Bo Song" })]);
      }
      return Promise.reject(new Error(`unexpected GET ${path}`));
    });
    renderSection("?dj=u-bo");
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith("/v1/events/ev-1/staff"));
    expect(screen.queryByText("My songs")).not.toBeInTheDocument();
    answer([
      { event_id: "ev-1", user_id: "u-bo", role: "dj", email: "bo@example.com", first_name: "Bo", last_name: null, granted_by: "me", granted_at: 0 },
    ]);
    expect(await screen.findByText("Bo Song - Juno Park")).toBeInTheDocument();
    expect(screen.getByText("Everything below is Bo's list.")).toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalledWith("/v1/events/ev-1/dj-songs/mine");
  });

  it("shows anyone but an admin their own list", async () => {
    renderSection("?dj=u-bo");
    expect(await screen.findByText("Neon Harbor - Juno Park")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Whose songs" })).toBeNull();
  });
});

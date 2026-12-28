// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fx } from "@/test/fixtures";

const { apiGet, apiClient } = vi.hoisted(() => {
  const get = vi.fn();
  return { apiGet: get, apiClient: { get, post: vi.fn(), patch: vi.fn(), put: vi.fn(), del: vi.fn(), postForm: vi.fn() } };
});
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));

import AllDjSongsSection from "./AllDjSongsSection";
import { renderWithQueryClient } from "@/test/render";

const EVENT = fx.event({ id: "ev-1", name: "Spring Swing" });

function renderSection(query = "") {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[`/here${query}`]}>
      <AllDjSongsSection event={EVENT} />
    </MemoryRouter>
  );
}

function entry(id: string, dj: string, division: string, title: string) {
  return {
    id,
    dj: { id: dj, name: `DJ ${dj}` },
    division,
    level: "Novice",
    contest_type: "Jack & Jill",
    round: division === "Masters" ? "prelims" : null,
    heat: division === "Masters" ? 2 : null,
    position: 0,
    title,
    artist: "Juno Park",
    remix: "",
    updated_at: 0,
  };
}

beforeEach(() => {
  apiGet.mockReset();
});

describe("AllDjSongsSection", () => {
  it("shows every DJ's songs and the songs more than one DJ has, with who and which division", async () => {
    apiGet.mockResolvedValue({
      entries: [
        entry("1", "ann", "Novice JnJ", "Neon Harbor"),
        entry("2", "bob", "Masters", "Neon Harbor (Club Mix)"),
        entry("3", "bob", "Masters", "Fade"),
      ],
      matches: [
        { level: "likely", a: "1", b: "2" },
        { level: "possible", a: "1", b: "3" },
      ],
      own_matches: [],
    });
    renderSection();
    expect(await screen.findByText("Songs more than one DJ has (2)")).toBeInTheDocument();
    expect(screen.getByText("Likely the same").closest("li")).toHaveClass("border-destructive");
    expect(screen.getByText("Possibly the same").closest("li")).toHaveClass("border-yellow-500");
    expect(screen.getAllByText("— DJ ann · Novice JnJ")).toHaveLength(2);
    expect(screen.getAllByText("— DJ bob · Masters, prelims, heat 2")).toHaveLength(2);
    expect(screen.getAllByText("Prelims")).toHaveLength(2);
    expect(screen.getByText("Every song (3)")).toBeInTheDocument();
    expect(screen.getByText("Rounds more than one DJ has songs for (0)")).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledWith("/v1/events/ev-1/dj-songs");
  });

  it("shows the songs one DJ has planned twice, possible ones too, apart from those across DJs", async () => {
    apiGet.mockResolvedValue({
      entries: [
        entry("1", "ann", "Novice JnJ", "Neon Harbor"),
        entry("2", "ann", "Masters", "Neon Harbor"),
        entry("3", "ann", "Novice JnJ", "Neon Harbour Lights"),
      ],
      matches: [],
      own_matches: [
        { level: "exact", a: "1", b: "2" },
        { level: "possible", a: "1", b: "3" },
      ],
    });
    renderSection();
    expect(await screen.findByText("Songs one DJ has planned twice (2)")).toBeInTheDocument();
    expect(screen.getByText("Songs more than one DJ has (0)")).toBeInTheDocument();
    const [certain, possible] = within(screen.getByRole("list", { name: "Repeats on one DJ's lists" })).getAllByRole("listitem");
    expect(certain).toHaveClass("border-destructive");
    expect(certain).toHaveTextContent("Neon Harbor - Juno Park — DJ ann · Novice JnJ");
    expect(certain).toHaveTextContent("Neon Harbor - Juno Park — DJ ann · Masters, prelims, heat 2");
    expect(possible).toHaveClass("border-yellow-500");
    expect(possible).toHaveTextContent("Possibly the same");
  });

  it("shows the rounds more than one DJ has songs for, with who", async () => {
    apiGet.mockResolvedValue({
      entries: [entry("1", "bob", "Masters", "Fade"), entry("2", "ann", "Masters", "Danger"), entry("3", "ann", "Novice JnJ", "Neon")],
      matches: [],
      own_matches: [],
    });
    renderSection();
    expect(await screen.findByText("Rounds more than one DJ has songs for (1)")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Shared rounds" })).toHaveTextContent("Masters prelims — DJ ann, DJ bob");
  });

  it("says when there is nothing yet", async () => {
    apiGet.mockResolvedValue({ entries: [], matches: [], own_matches: [] });
    renderSection();
    expect(await screen.findByText("No songs in common.")).toBeInTheDocument();
    expect(screen.getByText("No DJ has the same song twice.")).toBeInTheDocument();
    expect(screen.getByText("No DJ has added songs for this event yet.")).toBeInTheDocument();
  });
});

describe("AllDjSongsSection from a link", () => {
  const data = {
    entries: [entry("1", "ann", "Novice JnJ", "Neon Harbor"), entry("2", "bob", "Masters", "Fade")],
    matches: [],
    own_matches: [],
  };

  it("opens on the DJ and contest it names", async () => {
    apiGet.mockResolvedValue(data);
    renderSection("?dj=bob&contest=Masters");
    expect(await screen.findByText("Every song (1)")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "DJ" })).toHaveTextContent("DJ bob");
    expect(screen.getByRole("combobox", { name: "Contest" })).toHaveTextContent("Masters");
  });

  it("shows everything when it names a DJ or contest with no songs here", async () => {
    apiGet.mockResolvedValue(data);
    renderSection("?dj=gone&contest=Gone");
    expect(await screen.findByText("Every song (2)")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "DJ" })).toHaveTextContent("Every DJ");
  });
});

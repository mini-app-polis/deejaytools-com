// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Tabs } from "@/components/ui/tabs";
import type { ApiAdminSong } from "@/schemas";
import { makeCheck } from "@/test/audioChecks";
import AdminSongsSection from "./AdminSongsSection";

const result = { data: [] as ApiAdminSong[], isFetching: false, error: null, refetch: vi.fn() };
vi.mock("@/api/queries", () => ({
  useEndpointQuery: () => result,
  useEndpointMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

function song(over: Partial<ApiAdminSong> & { id: string; song_label: string }): ApiAdminSong {
  return {
    display_name: null,
    division: "Novice",
    routine_name: null,
    personal_descriptor: null,
    season_year: "2027",
    is_legacy: false,
    created_at: 1700000000000,
    deleted_at: null,
    owner: { id: "u1", email: "ada@example.test", full_name: "Ada" },
    partner: null,
    ...over,
  } as ApiAdminSong;
}

function renderSection() {
  render(
    <MemoryRouter>
      <Tabs value="songs">
        <AdminSongsSection open />
      </Tabs>
    </MemoryRouter>
  );
}

describe("AdminSongsSection audio checks", () => {
  beforeEach(() => {
    result.data = [];
  });

  it("shows each song's audio check, which opens its results", async () => {
    result.data = [
      song({ id: "s1", song_label: "Ada Novice 2027", audio_check: makeCheck({ flagged: 2 }) }),
      song({
        id: "s2",
        song_label: "Bob Masters 2027",
        audio_check: makeCheck({ status: "pending", rules: [], flagged: 0 }),
      }),
    ];
    renderSection();

    expect(screen.getByRole("button", { name: "Audio: 2 to check" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Audio: Not checked yet" }));
    expect(screen.getByRole("dialog").textContent).toContain("Bob Masters 2027");
    // An admin can check any live uploaded song again.
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
  });

  it.each([
    ["a legacy song", { is_legacy: true }],
    ["a deleted song", { deleted_at: 1700000000001 }],
  ])("offers no re-check for %s", async (_name, over) => {
    result.data = [song({ id: "s1", song_label: "Ada Novice 2027", audio_check: makeCheck(), ...over })];
    renderSection();

    await userEvent.click(screen.getByRole("button", { name: /^Audio:/ }));
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
  });

  it("shows none for a song the API sent no check for", () => {
    result.data = [song({ id: "s1", song_label: "Ada Novice 2027", audio_check: null })];
    renderSection();

    expect(screen.getByText("Ada Novice 2027")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Audio:/ })).toBeNull();
  });
});

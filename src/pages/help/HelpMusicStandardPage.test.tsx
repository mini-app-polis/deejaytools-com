// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeStandard } from "@/test/audioStandard";
import { renderWithQueryClient } from "@/test/render";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  useApiClient: () => ({ get, post: vi.fn(), patch: vi.fn(), put: vi.fn(), del: vi.fn(), postForm: vi.fn() }),
}));

import HelpMusicStandardPage from "./HelpMusicStandardPage";

function renderPage() {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={["/how-it-works/music-standard"]}>
      <HelpMusicStandardPage />
    </MemoryRouter>
  );
}

function rule(label: string, nth = 0): HTMLElement {
  const heading = screen.getAllByRole("heading", { level: 3, name: label })[nth];
  const item = heading?.closest("li");
  if (!item) throw new Error(`no rule ${label}`);
  return item;
}

describe("HelpMusicStandardPage", () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
    get.mockReset();
  });

  it("publishes the standard the API serves, rule by rule", async () => {
    get.mockResolvedValue(makeStandard());
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "The music standard" })).toBeTruthy();
    expect(await screen.findByText("2027.1")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/audio-checks/standard", expect.anything());
    const loudness = within(rule("Integrated loudness"));
    expect(loudness.getByText("-16 LUFS ± 1")).toBeTruthy();
    expect(loudness.getByText("Every file")).toBeTruthy();
    expect(loudness.getByText(/same overall loudness/)).toBeTruthy();
    expect(loudness.getByText(/ITU-R BS\.1770/)).toBeTruthy();
    expect(loudness.getByText("Turn the whole song up or down until it measures -16 LUFS.")).toBeTruthy();
    expect(within(rule("Bit depth")).getByText("Lossless files (WAV, AIFF, FLAC)")).toBeTruthy();
    expect(within(rule("Bitrate")).getByText("At least 256 kbps")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 3, name: "Sample rate" })).toHaveLength(2);
  });

  it("says what to export, from the standard's own values", async () => {
    get.mockResolvedValue(makeStandard());
    renderPage();

    const section = await screen.findByText(/exported from your original project/);
    expect(section.textContent).toMatch(/WAV file at 24-bit and 48 kHz/);
    expect(screen.getByText(/MP3 and AAC files are accepted/).textContent).toMatch(/256 kbps or higher/);
  });

  it("follows a new version of the standard without a change here", async () => {
    const standard = makeStandard({ version: "2028.1" });
    get.mockResolvedValue({
      ...standard,
      rules: standard.rules.map((r) => (r.id === "integrated_loudness" ? { ...r, value: -14 } : r)),
    });
    renderPage();

    expect(await screen.findByText("2028.1")).toBeTruthy();
    expect(within(rule("Integrated loudness")).getByText("-14 LUFS ± 1")).toBeTruthy();
  });

  it("says when the standard could not be loaded", async () => {
    get.mockRejectedValue(new Error("down"));
    renderPage();

    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't be loaded/);
  });
});

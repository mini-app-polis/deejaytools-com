// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiGet = vi.fn();
vi.mock("@/api/client", async (importActual) => ({
  ...(await importActual<typeof import("@/api/client")>()),
  useApiClient: () => ({ get: apiGet, post: vi.fn(), patch: vi.fn(), del: vi.fn(), postForm: vi.fn() }),
}));

import SongUploadedNotice from "./SongUploadedNotice";
import { fx } from "@/test/fixtures";
import { renderWithQueryClient } from "@/test/render";

function renderNotice() {
  return renderWithQueryClient(
    <MemoryRouter>
      <SongUploadedNotice />
    </MemoryRouter>
  );
}

describe("SongUploadedNotice", () => {
  beforeEach(() => apiGet.mockReset());

  it("says the song is in no event yet and links to submitting it", async () => {
    apiGet.mockResolvedValue([]);
    renderNotice();

    const notice = screen.getByRole("status", { name: "Song uploaded" });
    expect(notice).toHaveTextContent("Song uploaded. It isn't submitted to any event yet.");
    expect(within(notice).getByRole("link", { name: "Submit to an event" })).toHaveAttribute(
      "href",
      "/event-submissions"
    );
    expect(apiGet).toHaveBeenCalledWith("/v1/registration-reminders");
  });

  it("names an upcoming event the dancer is registered at with no song in, each once, with its own link", async () => {
    apiGet.mockResolvedValue([
      fx.registrationReminder({ registration_id: "r1", event_id: "ev-1", event_name: "Spring Classic" }),
      fx.registrationReminder({ registration_id: "r2", event_id: "ev-1", event_name: "Spring Classic", division: "Showcase" }),
    ]);
    renderNotice();

    const link = await screen.findByRole("link", { name: "Submit to Spring Classic" });
    expect(link).toHaveAttribute("href", "/event-submissions/ev-1");
    expect(screen.getAllByRole("link", { name: "Submit to Spring Classic" })).toHaveLength(1);
    expect(screen.getByText(/You're registered at this event with no song in yet/)).toBeInTheDocument();
  });

  it("leaves out possible matches and events already under way", async () => {
    apiGet.mockResolvedValue([
      fx.registrationReminder({ registration_id: "r1", event_id: "ev-1", event_name: "Near Name Open", match: "possible" }),
      fx.registrationReminder({ registration_id: "r2", event_id: "ev-2", event_name: "Happening Now", event_status: "active" }),
    ]);
    renderNotice();

    await vi.waitFor(() => expect(apiGet).toHaveBeenCalled());
    expect(screen.queryByText(/Near Name Open/)).toBeNull();
    expect(screen.queryByText(/Happening Now/)).toBeNull();
    expect(screen.queryByText(/You're registered/)).toBeNull();
  });
});

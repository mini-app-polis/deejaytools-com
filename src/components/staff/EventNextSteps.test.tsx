// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fx } from "@/test/fixtures";
import { renderWithQueryClient } from "@/test/render";

const { apiGet, apiClient } = vi.hoisted(() => {
  const get = vi.fn();
  return { apiGet: get, apiClient: { get, post: vi.fn(), patch: vi.fn(), put: vi.fn(), del: vi.fn(), postForm: vi.fn() } };
});
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));

import { useEventDivisions } from "@/hooks/useEventDivisions";
import { CHOSEN_EVENT_DIVISIONS, LOADED_EVENT_DIVISIONS } from "@/test/divisions";
import EventNextSteps from "./EventNextSteps";

const MANAGER = fx.eventStaff({ user_id: "m", role: "event-manager", email: "m@example.com" });
const DJ = fx.eventStaff({ user_id: "d", role: "dj", email: "d@example.com" });
const SESSION = fx.session({ id: "s-1", event_id: "ev-1" });

let has: { sessions: unknown[]; staff: unknown[]; failing?: string };

beforeEach(() => {
  // Chosen unless a test says otherwise.
  vi.mocked(useEventDivisions).mockReturnValue(CHOSEN_EVENT_DIVISIONS);
  apiGet.mockReset();
  apiGet.mockImplementation((path: string) => {
    if (has.failing && path.endsWith(has.failing)) return Promise.reject(new Error("down"));
    if (path.startsWith("/v1/sessions")) return Promise.resolve(has.sessions);
    if (path.endsWith("/staff")) return Promise.resolve(has.staff);
    return Promise.resolve([]);
  });
});

const show = (event = fx.event({ id: "ev-1", status: "upcoming" })) =>
  renderWithQueryClient(
    <MemoryRouter>
      <EventNextSteps event={event} />
    </MemoryRouter>
  );
const settled = () => waitFor(() => expect(apiGet).toHaveBeenCalledTimes(3));

describe("EventNextSteps", () => {
  it("points a new event's manager to the first things to do, and to the guide", async () => {
    has = { sessions: [], staff: [MANAGER] };
    show();
    expect(await screen.findByRole("heading", { name: "Set up your event" })).toBeInTheDocument();
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/events/ev-1/manage/sessions",
      "/events/ev-1/manage/staff",
      "/events/ev-1/manage/registrations",
      "/guide#first-steps",
    ]);
  });

  it("ticks off what is done", async () => {
    has = { sessions: [SESSION], staff: [MANAGER] };
    show();
    expect(await screen.findByText("Add your floor trial sessions")).toHaveTextContent("(done)");
    expect(screen.queryByRole("link", { name: "Add your floor trial sessions" })).toBeNull();
    expect(screen.getByRole("link", { name: "Add your DJs and coordinators" })).toBeInTheDocument();
  });

  it("asks a new event to choose its divisions, linking to its Divisions", async () => {
    vi.mocked(useEventDivisions).mockReturnValue(LOADED_EVENT_DIVISIONS);
    has = { sessions: [], staff: [MANAGER] };
    show();
    expect(await screen.findByRole("link", { name: "Choose the divisions your event runs" })).toHaveAttribute(
      "href",
      "/events/ev-1/manage/event"
    );
  });

  it("stays until the divisions are chosen, even with sessions and staff", async () => {
    vi.mocked(useEventDivisions).mockReturnValue(LOADED_EVENT_DIVISIONS);
    has = { sessions: [SESSION], staff: [MANAGER, DJ] };
    show();
    expect(await screen.findByRole("link", { name: "Choose the divisions your event runs" })).toBeInTheDocument();
    expect(screen.getByText("Add your floor trial sessions")).toHaveTextContent("(done)");
  });

  it("ticks the divisions off once chosen", async () => {
    has = { sessions: [], staff: [MANAGER] };
    show();
    expect(await screen.findByText("Choose the divisions your event runs")).toHaveTextContent("(done)");
  });

  it("is gone once there are sessions and staff, with or without a registration list", async () => {
    has = { sessions: [SESSION], staff: [MANAGER, DJ] };
    const { container } = show();
    await settled();
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("says nothing while it does not know", async () => {
    has = { sessions: [], staff: [MANAGER], failing: "/staff" };
    const { container } = show();
    await settled();
    expect(container).toBeEmptyDOMElement();
  });

  it("asks nothing about an event that is over", () => {
    has = { sessions: [], staff: [MANAGER] };
    const { container } = show(fx.event({ id: "ev-1", status: "completed" }));
    expect(container).toBeEmptyDOMElement();
    expect(apiGet).not.toHaveBeenCalled();
  });
});

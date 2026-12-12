// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

type Role = "coordinator" | "dj" | "routines" | "event-manager";

// Drive useAuthMe via mutable values per test.
let mockState = {
  me: null as { id: string; role: string } | null,
  loading: false,
  isAdmin: false,
  eventRoles: [] as { event_id: string; role: Role }[],
};
let mockError: string | null = null;
const reload = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAuthMe", () => ({
  useAuthMe: () => ({ ...mockState, error: mockError, reload }),
}));

import EventRoleGuard from "./EventRoleGuard";

function signedIn(eventRoles: { event_id: string; role: Role }[], role = "user") {
  mockState = { me: { id: "u1", role }, loading: false, isAdmin: role === "admin", eventRoles };
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/events/:eventId/coordinator"
          element={
            <EventRoleGuard role="coordinator">
              <p>coordinator portal</p>
            </EventRoleGuard>
          }
        />
        <Route
          path="/events/:eventId/dj/:section"
          element={
            <EventRoleGuard role="dj">
              <p>dj portal</p>
            </EventRoleGuard>
          }
        />
        <Route
          path="/events/:eventId/routines/:section"
          element={
            <EventRoleGuard role="routines">
              <p>routines portal</p>
            </EventRoleGuard>
          }
        />
        <Route
          path="/events/:eventId/manage/:section"
          element={
            <EventRoleGuard role="event-manager">
              <p>manager portal</p>
            </EventRoleGuard>
          }
        />
        <Route path="/" element={<p>landing page</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("EventRoleGuard", () => {
  it("shows a failed account load with a retry instead of redirecting", async () => {
    mockState = { me: null, loading: false, isAdmin: false, eventRoles: [] };
    mockError = "server down";
    reload.mockClear();
    renderAt("/events/ev-1/coordinator");
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load your account: server down");
    expect(screen.queryByText("coordinator portal")).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: /try again/i }));
    expect(reload).toHaveBeenCalledOnce();
    mockError = null;
  });

  it("shows a skeleton while useAuthMe is loading", () => {
    mockState = { me: null, loading: true, isAdmin: false, eventRoles: [] };
    const { container } = renderAt("/events/ev-1/coordinator");
    expect(screen.queryByText("coordinator portal")).toBeNull();
    expect(screen.queryByText("landing page")).toBeNull();
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThanOrEqual(2);
  });

  it("redirects a signed-out visitor", () => {
    mockState = { me: null, loading: false, isAdmin: false, eventRoles: [] };
    renderAt("/events/ev-1/coordinator");
    expect(screen.getByText("landing page")).toBeInTheDocument();
  });

  describe("coordinator portal", () => {
    it("allows the event's coordinator", () => {
      signedIn([{ event_id: "ev-1", role: "coordinator" }]);
      renderAt("/events/ev-1/coordinator");
      expect(screen.getByText("coordinator portal")).toBeInTheDocument();
    });

    it("allows a role that covers it on the event (DJ)", () => {
      signedIn([{ event_id: "ev-1", role: "dj" }]);
      renderAt("/events/ev-1/coordinator");
      expect(screen.getByText("coordinator portal")).toBeInTheDocument();
    });

    it("redirects a plain user", () => {
      signedIn([]);
      renderAt("/events/ev-1/coordinator");
      expect(screen.queryByText("coordinator portal")).toBeNull();
      expect(screen.getByText("landing page")).toBeInTheDocument();
    });

    it("redirects a coordinator of another event", () => {
      signedIn([{ event_id: "ev-2", role: "coordinator" }]);
      renderAt("/events/ev-1/coordinator");
      expect(screen.getByText("landing page")).toBeInTheDocument();
    });

    it("lets an admin with no role on the event in, to view it as the role", () => {
      signedIn([], "admin");
      renderAt("/events/ev-1/coordinator");
      expect(screen.getByText("coordinator portal")).toBeInTheDocument();
    });
  });

  describe("DJ portal", () => {
    it("allows the event's DJ", () => {
      signedIn([{ event_id: "ev-1", role: "dj" }]);
      renderAt("/events/ev-1/dj/queue");
      expect(screen.getByText("dj portal")).toBeInTheDocument();
    });

    it("allows the event's event manager", () => {
      signedIn([{ event_id: "ev-1", role: "event-manager" }]);
      renderAt("/events/ev-1/dj/queue");
      expect(screen.getByText("dj portal")).toBeInTheDocument();
    });

    it("redirects a plain user", () => {
      signedIn([]);
      renderAt("/events/ev-1/dj/queue");
      expect(screen.getByText("landing page")).toBeInTheDocument();
    });

    it("redirects the event's coordinator, a lesser role", () => {
      signedIn([{ event_id: "ev-1", role: "coordinator" }]);
      renderAt("/events/ev-1/dj/queue");
      expect(screen.queryByText("dj portal")).toBeNull();
      expect(screen.getByText("landing page")).toBeInTheDocument();
    });

    it("redirects a DJ of another event", () => {
      signedIn([{ event_id: "ev-2", role: "dj" }]);
      renderAt("/events/ev-1/dj/queue");
      expect(screen.getByText("landing page")).toBeInTheDocument();
    });
  });

  describe("DJ and Routines portals, each for its own role", () => {
    it("lets Routines into the Routines portal and the coordinator's, never the DJ's", () => {
      signedIn([{ event_id: "ev-1", role: "routines" }]);
      const { unmount } = renderAt("/events/ev-1/routines/queue");
      expect(screen.getByText("routines portal")).toBeInTheDocument();
      unmount();
      const second = renderAt("/events/ev-1/coordinator");
      expect(screen.getByText("coordinator portal")).toBeInTheDocument();
      second.unmount();
      renderAt("/events/ev-1/dj/music");
      expect(screen.getByText("landing page")).toBeInTheDocument();
    });

    it("keeps a DJ out of the Routines portal", () => {
      signedIn([{ event_id: "ev-1", role: "dj" }]);
      renderAt("/events/ev-1/routines/queue");
      expect(screen.queryByText("routines portal")).toBeNull();
      expect(screen.getByText("landing page")).toBeInTheDocument();
    });

    it("lets someone who is both into both", () => {
      signedIn([
        { event_id: "ev-1", role: "dj" },
        { event_id: "ev-1", role: "routines" },
      ]);
      const { unmount } = renderAt("/events/ev-1/routines/queue");
      expect(screen.getByText("routines portal")).toBeInTheDocument();
      unmount();
      renderAt("/events/ev-1/dj/music");
      expect(screen.getByText("dj portal")).toBeInTheDocument();
    });

    it("lets the event manager into the Routines portal", () => {
      signedIn([{ event_id: "ev-1", role: "event-manager" }]);
      renderAt("/events/ev-1/routines/queue");
      expect(screen.getByText("routines portal")).toBeInTheDocument();
    });
  });

  describe("event-manager portal", () => {
    it("allows the event's event manager", () => {
      signedIn([{ event_id: "ev-1", role: "event-manager" }]);
      renderAt("/events/ev-1/manage/event");
      expect(screen.getByText("manager portal")).toBeInTheDocument();
    });

    it("allows a person holding both DJ and event manager on the event", () => {
      signedIn([
        { event_id: "ev-1", role: "dj" },
        { event_id: "ev-1", role: "event-manager" },
      ]);
      renderAt("/events/ev-1/manage/event");
      expect(screen.getByText("manager portal")).toBeInTheDocument();
    });

    it("redirects a plain user", () => {
      signedIn([]);
      renderAt("/events/ev-1/manage/event");
      expect(screen.getByText("landing page")).toBeInTheDocument();
    });

    it("redirects the event's DJ, a lesser role", () => {
      signedIn([{ event_id: "ev-1", role: "dj" }]);
      renderAt("/events/ev-1/manage/event");
      expect(screen.getByText("landing page")).toBeInTheDocument();
    });

    it("redirects an event manager of another event", () => {
      signedIn([{ event_id: "ev-2", role: "event-manager" }]);
      renderAt("/events/ev-1/manage/event");
      expect(screen.getByText("landing page")).toBeInTheDocument();
    });
  });
});

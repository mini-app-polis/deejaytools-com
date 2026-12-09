// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { FIRST_STEPS_PATH } from "@/lib/guideLinks";
import GuidePage from "./GuidePage";

describe("GuidePage", () => {
  it("starts with setting up a new event, and opens there from a link to it", () => {
    const scrolledTo: string[] = [];
    const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      scrolledTo.push(this.id);
    });
    render(
      <MemoryRouter initialEntries={[FIRST_STEPS_PATH]}>
        <GuidePage />
      </MemoryRouter>
    );
    const [first] = screen.getAllByRole("heading", { level: 2 });
    expect(first).toHaveTextContent("Setting up a new event");
    const steps = within(first.closest("section")!);
    expect(steps.getAllByRole("listitem").map((li) => li.querySelector("strong")?.textContent)).toEqual([
      "Event", "Sessions", "Staff", "Registrations", "Ask dancers for their music", "Music", "All DJ songs", "On the day",
    ]);
    expect(steps.getByRole("link", { name: "My events" })).toHaveAttribute("href", "/my-events");
    expect(scrolledTo).toEqual(["first-steps"]);
    spy.mockRestore();
  });

  it("renders the operations guide for event staff, with links into the tools", () => {
    render(
      <MemoryRouter>
        <GuidePage />
      </MemoryRouter>
    );
    expect(screen.getByRole("heading", { level: 1, name: "Guide" })).toBeInTheDocument();
    expect(screen.getByText("Floor trial operations guide")).toBeInTheDocument();
    expect(screen.getByText(/^\s*For event staff/)).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 })).not.toHaveLength(0);
    expect(screen.getAllByRole("link", { name: "Run History" })[0]).toHaveAttribute("href", "/admin/runs");
    expect(screen.getAllByRole("link", { name: "Active Sessions" })[0]).toHaveAttribute(
      "href",
      "/manager/active-sessions"
    );
  });
});

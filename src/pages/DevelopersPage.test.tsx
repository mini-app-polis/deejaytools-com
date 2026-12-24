// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import snapshot from "@/contract/api-deejaytools.openapi.json?raw";
import DevelopersPage from "./DevelopersPage";

const show = () =>
  render(
    <MemoryRouter>
      <DevelopersPage />
    </MemoryRouter>
  );

describe("DevelopersPage", () => {
  it("lists every platform route the API documents, and no other", () => {
    show();
    const shown = screen.getAllByRole("term").map((t) => t.textContent);
    const { paths } = JSON.parse(snapshot) as { paths: Record<string, unknown> };
    const documented = Object.keys(paths).filter((p) => p.startsWith("/v1/platform/"));
    expect(shown.sort()).toEqual(documented.map((p) => `GET ${p}`).sort());
  });

  it("says how to ask, how to send a key, the limit, and to keep the key on a server", () => {
    show();
    expect(screen.getByRole("link", { name: "My Profile" })).toHaveAttribute("href", "/my-profile");
    expect(screen.getByRole("region", { name: "Example request" })).toHaveTextContent(
      /curl .*\/v1\/platform\/events .*Authorization: Bearer \$DEEJAYTOOLS_KEY/
    );
    expect(screen.getByText("30 requests a minute")).toBeInTheDocument();
    expect(screen.getByText("Retry-After")).toBeInTheDocument();
    expect(screen.getByText("Keep the key on your server.")).toBeInTheDocument();
  });
});

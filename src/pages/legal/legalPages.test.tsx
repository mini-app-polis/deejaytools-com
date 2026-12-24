// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import SiteFooter from "@/components/SiteFooter";
import PrivacyPage from "./PrivacyPage";
import RefundsPage from "./RefundsPage";
import TermsPage from "./TermsPage";

const show = (page: React.ReactElement) => render(<MemoryRouter>{page}</MemoryRouter>);
const links = () => screen.getAllByRole("link").map((a) => a.getAttribute("href"));

describe("the pages the site stands by", () => {
  it.each([
    ["Terms of sale", TermsPage, ["/refunds", "/feedback"]],
    ["Refund policy", RefundsPage, ["/terms", "/feedback"]],
    ["Privacy", PrivacyPage, ["/feedback"]],
  ])("%s says when it changed and links on", (title, Page, to) => {
    show(<Page />);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByText(/^Last changed \w+ \d+, \d{4}$/)).toBeInTheDocument();
    expect(links()).toEqual(expect.arrayContaining(to));
  });

  it("promises a refund no further than the owner does", () => {
    show(<RefundsPage />);
    expect(screen.getByText(/only when the event does not run, whatever the reason/)).toBeInTheDocument();
  });

  it("are all in the footer, with a way to get in touch", () => {
    show(<SiteFooter />);
    const nav = within(screen.getByRole("navigation", { name: "About this site" }));
    expect(nav.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Terms of sale", "/terms"],
      ["Refunds", "/refunds"],
      ["Privacy", "/privacy"],
      ["Developers", "/developers"],
      ["Contact", "/feedback"],
    ]);
  });
});

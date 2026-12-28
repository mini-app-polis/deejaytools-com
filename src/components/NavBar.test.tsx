// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

// Clerk's <SignedIn> / <SignedOut> wrappers render their children based on
// real Clerk state. For tests we wire each one to a global flag the test sets
// before rendering — this lets us toggle "signed in" vs. "signed out" without
// pulling in real Clerk state.
let signedIn = false;

vi.mock("@clerk/clerk-react", () => ({
  SignedIn: ({ children }: { children: React.ReactNode }) =>
    signedIn ? <>{children}</> : null,
  SignedOut: ({ children }: { children: React.ReactNode }) =>
    signedIn ? null : <>{children}</>,
  // Render children directly — wrapping in a real <button> would create the
  // invalid <button><button> nesting that React warns about, since the
  // SignInButton's child in real code is a shadcn Button (also a <button>).
  SignInButton: ({ children, forceRedirectUrl }: { children: React.ReactNode; forceRedirectUrl: string }) => (
    <span data-testid="sign-in-button" data-after={forceRedirectUrl}>
      {children}
    </span>
  ),
  UserButton: () => <div data-testid="user-button" />,
}));

// Drive useAuthMe via mutable flags. `viewing` is an admin's view-as: then
// isAdmin is false and eventRoles are the viewed role's, as useAuthMe makes them.
let isAdmin = false;
let viewing: { role: "coordinator" | "dj" | "routines" | "event-manager" | "dancer" } | null = null;
let eventRoles: { event_id: string; role: "coordinator" | "dj" | "routines" | "event-manager" }[] = [];
vi.mock("@/hooks/useAuthMe", () => ({
  useAuthMe: () => ({
    me: signedIn
      ? { id: "u1", role: isAdmin ? "admin" : "user" }
      : null,
    loading: false,
    reload: vi.fn(),
    isAdmin: isAdmin && !viewing,
    eventRoles: signedIn ? eventRoles : [],
    realIsAdmin: isAdmin,
    viewAs: isAdmin ? viewing : null,
  }),
}));

afterEach(() => {
  eventRoles = [];
  viewing = null;
  try {
    sessionStorage.clear();
    localStorage.clear();
  } catch {
    // jsdom always has it.
  }
});

// The API version label; each test sets what GET /version reports.
let apiVersion: { version: string; commit: string | null } | null = null;
vi.mock("@/hooks/useApiVersion", () => ({
  useApiVersion: () => apiVersion,
}));

import NavBar from "./NavBar";

// Prints where the router is, so a test can see where a view-as landed.
function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

function renderNav(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <NavBar />
      <Where />
    </MemoryRouter>
  );
}

// Opens a topic's menu in the Event staff bar (Floor Trials, FX, ...).
async function openTopic(user: ReturnType<typeof userEvent.setup>, name: string, scope?: HTMLElement) {
  const where = scope ?? screen.getByRole("navigation", { name: "Event staff" });
  await user.click(within(where).getByRole("button", { name }));
}

describe("NavBar — signed out", () => {
  it("shows public nav links and the Sign in button", () => {
    signedIn = false;
    isAdmin = false;
    renderNav();

    expect(screen.queryByRole("link", { name: /floor trials/i })).toBeNull();
    expect(screen.getAllByRole("link", { name: /^help$/i }).length).toBeGreaterThan(0);
    // Events is public — signed-out visitors get the listing from the nav.
    const eventsLinks = screen.getAllByRole("link", { name: /^events$/i });
    expect(eventsLinks.some((link) => link.getAttribute("href") === "/events")).toBe(true);
    // Sign in CTA renders.
    expect(screen.getByTestId("sign-in-button")).toHaveAttribute("data-after", "/my-content");
    // Authenticated-only items must not appear.
    expect(screen.queryByRole("link", { name: /^my partners$/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /^my songs$/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /^check a song$/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /^admin$/i })).toBeNull();
    expect(screen.queryByTestId("user-button")).toBeNull();
  });
});

describe("NavBar — signed in (regular user)", () => {
  it("shows Help, My Content, My Profile and the UserButton; no Floor Trials link and no admin bars", () => {
    signedIn = true;
    isAdmin = false;
    renderNav();

    expect(screen.queryByRole("link", { name: /floor trials/i })).toBeNull();
    expect(screen.getAllByRole("link", { name: /^help$/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /^my content$/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /^check a song$/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /^my profile$/i }).length).toBeGreaterThan(0);
    expect(screen.getByTestId("user-button")).toBeInTheDocument();

    expect(screen.queryByRole("navigation", { name: "Admin" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Event staff" })).toBeNull();
    expect(screen.queryByTestId("sign-in-button")).toBeNull();
  });
});

describe("NavBar — signed in (admin)", () => {
  it("shows one Admin bar: the staff bar's topics, with every admin and manager page", async () => {
    signedIn = true;
    isAdmin = true;
    const user = userEvent.setup();
    renderNav();

    expect(screen.queryByRole("link", { name: /floor trials/i })).toBeNull();
    expect(screen.getAllByRole("link", { name: /^my content$/i }).length).toBeGreaterThan(0);
    expect(screen.getByTestId("user-button")).toBeInTheDocument();
    const bar = screen.getByRole("navigation", { name: "Admin" });
    // The closed mobile menu repeats the heading, out of the accessibility tree.
    expect(within(bar).getAllByText("Admin").length).toBeGreaterThan(0);
    // Nothing open on arrival at a page in no topic.
    expect(within(bar).queryByRole("link", { name: "Events" })).toBeNull();

    await openTopic(user, "Floor Trials", bar);
    expect(within(bar).getByRole("link", { name: "Events" })).toHaveAttribute("href", "/admin/events");
    for (const name of ["Sessions", "Registrations", "Run History", "Active Sessions", "Event Songs", "Upload For", "CheckIn For", "Test Checkin"]) {
      expect(within(bar).getByRole("link", { name })).toBeInTheDocument();
    }
    expect(within(bar).queryByRole("link", { name: "Users" })).toBeNull();

    await openTopic(user, "Admin", bar);
    expect(within(bar).getByRole("link", { name: "Users" })).toHaveAttribute("href", "/admin/users");
    expect(within(bar).getByRole("link", { name: "Songs" })).toHaveAttribute("href", "/admin/songs");
    expect(within(bar).queryByRole("link", { name: "Events" })).toBeNull();

    await openTopic(user, "FX", bar);
    expect(within(bar).getByRole("link", { name: "FX pool" })).toHaveAttribute("href", "/fx");
    expect(within(bar).getByRole("link", { name: "Music" })).toHaveAttribute("href", "/staff/music");
    await openTopic(user, "Music Reporting", bar);
    expect(within(bar).getByRole("link", { name: "My DJ songs" })).toHaveAttribute("href", "/staff/dj-songs");
    expect(within(bar).getByRole("link", { name: "All DJ songs" })).toHaveAttribute("href", "/staff/all-dj-songs");
    expect(within(bar).getByRole("link", { name: "Guide" })).toHaveAttribute("href", "/guide");
    expect(screen.queryByRole("navigation", { name: "Manager" })).toBeNull();
    expect(screen.queryByText("Superuser")).toBeNull();
    // The public Events listing stays in the main bar.
    expect(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: "Events" })).toHaveAttribute(
      "href",
      "/events"
    );
  });
});

describe("NavBar — landmarks and order", () => {
  it("puts the main bar first, then the Admin bar for an admin, or the Event staff bar for staff", () => {
    signedIn = true;
    isAdmin = true;
    eventRoles = [{ event_id: "ev-2", role: "dj" }];
    const { unmount } = renderNav();
    let bars = screen.getAllByRole("navigation").map((n) => n.getAttribute("aria-label"));
    expect(bars.filter((b) => ["Main", "Event staff", "Admin"].includes(b ?? ""))).toEqual(["Main", "Admin"]);
    unmount();

    isAdmin = false;
    renderNav();
    bars = screen.getAllByRole("navigation").map((n) => n.getAttribute("aria-label"));
    expect(bars.filter((b) => ["Main", "Event staff", "Admin"].includes(b ?? ""))).toEqual(["Main", "Event staff"]);
  });
});

describe("NavBar — signed in (not an admin)", () => {
  it("shows no Admin bar or admin links", () => {
    signedIn = true;
    isAdmin = false;
    renderNav();

    expect(screen.queryByRole("navigation", { name: "Admin" })).toBeNull();
    expect(screen.queryByRole("link", { name: /^active sessions$/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /^upload for$/i })).toBeNull();
  });
});

describe("NavBar — admin view as", () => {
  const stored = () => JSON.parse(sessionStorage.getItem("deejaytools.viewAs") ?? "null") as unknown;
  const row = () => screen.getByRole("navigation", { name: "View as" });

  it("offers the admin's own view, every role and a plain user, with no event to pick", () => {
    signedIn = true;
    isAdmin = true;
    renderNav("/my-content");
    expect(within(row()).queryByRole("combobox")).toBeNull();
    expect(within(row()).getByRole("button", { name: "Admin" })).toHaveAttribute("aria-pressed", "true");
    expect(within(row()).queryByText(/normal/i)).toBeNull();
    for (const name of ["Coordinator", "DJ", "Routines", "Event manager", "User"]) {
      expect(within(row()).getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("starts a view from an admin page on that page's staff page", async () => {
    signedIn = true;
    isAdmin = true;
    const user = userEvent.setup();
    renderNav("/admin/registrations");
    await user.click(within(row()).getByRole("button", { name: "DJ" }));
    expect(stored()).toEqual({ role: "dj" });
    expect(screen.getByTestId("where")).toHaveTextContent("/staff/registrations");
  });

  it("while viewing, stays in the same row with the role's menus instead of the Admin bar, switches role, and goes back", async () => {
    signedIn = true;
    isAdmin = true;
    viewing = { role: "routines" };
    eventRoles = [
      { event_id: "open", role: "routines" },
      { event_id: "dcsx", role: "routines" },
    ];
    const user = userEvent.setup();
    renderNav("/staff/queue");

    expect(within(row()).getByText("Viewing as")).toBeInTheDocument();
    expect(within(row()).getByRole("button", { name: "Routines" })).toHaveAttribute("aria-pressed", "true");
    // The menus are Routines': their staff bar, and no Admin bar.
    expect(screen.queryByRole("navigation", { name: "Admin" })).toBeNull();
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    expect(within(bar).getByText("Routines")).toBeInTheDocument();
    // Viewing as a role, My events is the role's: a link, not greyed out.
    expect(within(bar).getByRole("link", { name: "My events" })).toHaveAttribute("href", "/my-events");
    // The queue's topic is open on arrival there.
    expect(within(bar).getByRole("link", { name: "Live queue" })).toHaveAttribute("href", "/staff/queue");
    // The row is the first bar, where it is when not viewing.
    const bars = screen.getAllByRole("navigation").map((n) => n.getAttribute("aria-label"));
    expect(bars.filter((b) => ["Main", "Event staff", "View as"].includes(b ?? ""))).toEqual(["View as", "Main", "Event staff"]);

    // The queue is not a coordinator page: that role opens its first.
    await user.click(within(row()).getByRole("button", { name: "Coordinator" }));
    expect(stored()).toEqual({ role: "coordinator" });
    expect(screen.getByTestId("where")).toHaveTextContent("/staff/registrations");

    await user.click(within(row()).getByRole("button", { name: "Admin" }));
    expect(stored()).toBeNull();
  });

  it("puts the row first, above the main bar, on phones too", () => {
    signedIn = true;
    isAdmin = true;
    renderNav("/");
    const bars = screen.getAllByRole("navigation").map((n) => n.getAttribute("aria-label"));
    expect(bars[0]).toBe("View as");
    expect(row().className).not.toContain("hidden");
  });

  it("shows no view-as row to anyone but an admin", () => {
    signedIn = true;
    isAdmin = false;
    renderNav("/events/open");
    expect(screen.queryByRole("navigation", { name: "View as" })).toBeNull();
  });
});

describe("NavBar — mobile menu", () => {
  it("shows Help in the mobile nav for signed-out users", async () => {
    signedIn = false;
    isAdmin = false;
    const user = userEvent.setup();
    renderNav();

    await user.click(screen.getByRole("button", { name: /toggle menu/i }));

    const helpLinks = screen.getAllByRole("link", { name: /^help$/i });
    expect(helpLinks.length).toBeGreaterThan(0);
    expect(helpLinks.some((link) => link.getAttribute("href") === "/how-it-works")).toBe(true);
  });

  it("lists the Admin bar's topics for an admin, and closes when a page is followed", async () => {
    signedIn = true;
    isAdmin = true;
    const user = userEvent.setup();
    renderNav();

    await user.click(screen.getByRole("button", { name: /toggle menu/i }));
    const menu = screen.getByRole("navigation", { name: "Menu" });
    expect(within(menu).getByText("My events")).toHaveAttribute("aria-disabled", "true");
    await openTopic(user, "Admin", menu);
    expect(within(menu).getByRole("link", { name: "Users" })).toHaveAttribute("href", "/admin/users");
    await openTopic(user, "Floor Trials", menu);
    expect(within(menu).getByRole("link", { name: "Active Sessions" })).toHaveAttribute("href", "/manager/active-sessions");

    await user.click(within(menu).getByRole("link", { name: "Test Checkin" }));
    expect(screen.getByRole("button", { name: /toggle menu/i })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("where")).toHaveTextContent("/admin/test-checkin");
  });
  it("says whether the menu is open and points at the labelled menu it controls", async () => {
    signedIn = false;
    isAdmin = false;
    const user = userEvent.setup();
    renderNav();
    const toggle = screen.getByRole("button", { name: /toggle menu/i });
    const menuId = toggle.getAttribute("aria-controls")!;
    const menu = document.getElementById(menuId)!;

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(menu.tagName).toBe("NAV");
    expect(menu).toHaveAttribute("aria-label", "Menu");
    expect(screen.queryByRole("navigation", { name: "Menu" })).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("navigation", { name: "Menu" })).toBe(menu);
  });

  it("closes the menu on Escape and puts focus back on the toggle", async () => {
    signedIn = false;
    isAdmin = false;
    const user = userEvent.setup();
    renderNav();
    const toggle = screen.getByRole("button", { name: /toggle menu/i });

    await user.click(toggle);
    const menu = screen.getByRole("navigation", { name: "Menu" });
    menu.querySelector("a")!.focus();
    await user.keyboard("{Escape}");

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("navigation", { name: "Menu" })).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
  });

  it("closes the menu when the toggle is pressed again", async () => {
    signedIn = false;
    isAdmin = false;
    const user = userEvent.setup();
    renderNav();
    const toggle = screen.getByRole("button", { name: /toggle menu/i });

    await user.click(toggle);
    expect(screen.getAllByRole("link", { name: /^contact$/i })).toHaveLength(2);
    await user.click(toggle);
    expect(screen.getAllByRole("link", { name: /^contact$/i })).toHaveLength(1);
  });

  it.each([
    ["Events", "/events"],
    ["My Content", "/my-content"],
    ["Help", "/how-it-works"],
    ["Contact", "/feedback"],
    ["Guide", "/guide"],
  ])("closes after following the mobile %s link", async (name, href) => {
    signedIn = true;
    isAdmin = true;
    eventRoles = [{ event_id: "ev-2", role: "dj" }];
    const user = userEvent.setup();
    renderNav();
    const before = screen.getAllByRole("link", { name }).length;

    await user.click(screen.getByRole("button", { name: /toggle menu/i }));
    const links = screen.getAllByRole("link", { name });
    expect(links).toHaveLength(before + 1);
    const mobile = links[links.length - 1];
    expect(mobile).toHaveAttribute("href", href);
    await user.click(mobile);

    expect(screen.getAllByRole("link", { name })).toHaveLength(before);
  });

  it("shows Help in the mobile nav for signed-in users", async () => {
    signedIn = true;
    isAdmin = false;
    const user = userEvent.setup();
    renderNav();

    await user.click(screen.getByRole("button", { name: /toggle menu/i }));

    const helpLinks = screen.getAllByRole("link", { name: /^help$/i });
    expect(helpLinks.length).toBeGreaterThan(0);
    expect(helpLinks.some((link) => link.getAttribute("href") === "/how-it-works")).toBe(true);
  });
});

describe("NavBar — wordmark", () => {
  it("renders the DJT icon, DeejayTools.com wordmark and version label", () => {
    signedIn = false;
    isAdmin = false;
    renderNav();
    // The new layout uses a square DJT icon (alt="DeejayTools") next to a
    // visible "DeejayTools.com" text wordmark, with a small version label.
    expect(screen.getByAltText("DeejayTools")).toBeInTheDocument();
    expect(screen.getByText("DeejayTools.com")).toBeInTheDocument();
    expect(screen.getByText(/^v\d/)).toBeInTheDocument();
  });
});

describe("NavBar — API version", () => {
  const originalLocation = window.location;

  afterEach(() => {
    apiVersion = null;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  function setHostname(hostname: string) {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, hostname },
    });
  }

  it("is left out until the API reports one", () => {
    signedIn = false;
    apiVersion = null;
    renderNav();
    expect(screen.queryByText(/api /)).not.toBeInTheDocument();
  });

  it("shows the API release version in production", () => {
    signedIn = false;
    setHostname("deejaytools.com");
    apiVersion = { version: "1.2.3", commit: "0dc51f0b88b12830c0faacb1f5dfa7ca9a7c35e6" };
    renderNav();
    expect(screen.getByText("· api v1.2.3")).toBeInTheDocument();
  });

  it("shows the API commit on dev hosts", () => {
    signedIn = false;
    setHostname("dev.deejaytools.com");
    apiVersion = { version: "1.0.0", commit: "0dc51f0b88b12830c0faacb1f5dfa7ca9a7c35e6" };
    renderNav();
    expect(screen.getByText("· api #0dc51f0")).toBeInTheDocument();
  });

  it("falls back to the version on dev when the API has no commit", () => {
    signedIn = false;
    setHostname("localhost");
    apiVersion = { version: "1.0.0", commit: null };
    renderNav();
    expect(screen.getByText("· api v1.0.0")).toBeInTheDocument();
  });
});

describe("NavBar — environment badge", () => {
  const originalLocation = window.location;

  afterEach(() => {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  function setHostname(hostname: string) {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, hostname },
    });
  }

  it("shows a DEV badge on non-production hosts (e.g. localhost)", () => {
    signedIn = false;
    isAdmin = false;
    renderNav();
    expect(screen.getByText("DEV")).toBeInTheDocument();
  });

  it("hides the DEV badge on the production host", () => {
    signedIn = false;
    isAdmin = false;
    setHostname("deejaytools.com");
    renderNav();
    expect(screen.queryByText("DEV")).toBeNull();
  });
});

describe("NavBar — event staff", () => {
  function signInAsStaff(roles: typeof eventRoles) {
    signedIn = true;
    isAdmin = false;
    eventRoles = roles;
  }

  it("shows no My events entry or Event staff bar to a user with no event roles", () => {
    signInAsStaff([]);
    renderNav();
    expect(screen.queryByRole("link", { name: /^my events$/i })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Event staff" })).toBeNull();
  });

  it("starts staff on the User view: their roles to pick, and no staff pages yet", () => {
    signInAsStaff([{ event_id: "ev-1", role: "coordinator" }]);
    renderNav();
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    const picker = within(bar).getByRole("group", { name: "Staff role" });
    expect(within(picker).getByRole("button", { name: "User" })).toHaveAttribute("aria-pressed", "true");
    expect(within(picker).getByRole("button", { name: "Coordinator" })).toHaveAttribute("aria-pressed", "false");
    expect(within(bar).queryByRole("link")).toBeNull();
  });

  it("shows a coordinator their role and staff pages, and no admin links", async () => {
    signInAsStaff([{ event_id: "ev-1", role: "coordinator" }]);
    const user = userEvent.setup();
    renderNav();
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    await user.click(within(bar).getByRole("button", { name: "Coordinator" }));
    expect(within(bar).getByRole("link", { name: "My events" })).toHaveAttribute("href", "/my-events");
    expect(within(bar).getByRole("link", { name: "Guide" })).toHaveAttribute("href", "/guide");
    await openTopic(user, "Floor Trials");
    expect(within(bar).getByRole("link", { name: "Registrations" })).toHaveAttribute("href", "/staff/registrations");
    expect(within(bar).getByRole("link", { name: "Submissions" })).toHaveAttribute("href", "/staff/submissions");
    expect(within(bar).queryByRole("link", { name: "Live queue" })).toBeNull();
    // My events lives in the staff bar, not the main one.
    expect(within(screen.getByRole("navigation", { name: "Main" })).queryByRole("link", { name: "My events" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Admin" })).toBeNull();
    const hrefs = screen.getAllByRole("link").map((l) => l.getAttribute("href") ?? "");
    expect(hrefs.some((h) => h.startsWith("/admin") || h.startsWith("/manager"))).toBe(false);
  });

  it("shows a DJ the FX and Music Reporting menus, and no Floor Trials", async () => {
    localStorage.setItem("deejaytools.staffBarRole", "dj");
    signInAsStaff([{ event_id: "ev-2", role: "dj" }]);
    const user = userEvent.setup();
    renderNav();
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    expect(within(bar).getByRole("button", { name: "DJ" })).toHaveAttribute("aria-pressed", "true");
    expect(within(bar).queryByRole("button", { name: "Floor Trials" })).toBeNull();
    expect(within(bar).queryByText("Floor Trials")).toBeNull();
    await openTopic(user, "FX");
    expect(within(bar).getByRole("link", { name: "FX pool" })).toHaveAttribute("href", "/fx");
    expect(within(bar).getByRole("link", { name: "Music" })).toHaveAttribute("href", "/staff/music");
    await openTopic(user, "Music Reporting");
    expect(within(bar).getByRole("link", { name: "My DJ songs" })).toHaveAttribute("href", "/staff/dj-songs");
    expect(within(bar).getByRole("link", { name: "Guide" })).toHaveAttribute("href", "/guide");
    for (const name of ["Live queue", "Sessions", "Run history", "Check in for", "Upload for", "Staff"]) {
      expect(within(bar).queryByRole("link", { name })).toBeNull();
    }
  });

  it("shows Routines the Floor Trials and FX menus, and no Music Reporting", async () => {
    localStorage.setItem("deejaytools.staffBarRole", "routines");
    signInAsStaff([{ event_id: "ev-2", role: "routines" }]);
    const user = userEvent.setup();
    renderNav();
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    expect(within(bar).getByRole("button", { name: "Routines" })).toHaveAttribute("aria-pressed", "true");
    expect(within(bar).queryByRole("button", { name: "Music Reporting" })).toBeNull();
    expect(within(bar).queryByText("Music Reporting")).toBeNull();
    await openTopic(user, "Floor Trials");
    for (const [name, href] of [
      ["Live queue", "/staff/queue"],
      ["Sessions", "/staff/sessions"],
      ["Run history", "/staff/runs"],
      ["Check in for", "/staff/checkin-for"],
      ["Upload for", "/staff/upload-for"],
      ["Registrations", "/staff/registrations"],
      ["Submissions", "/staff/submissions"],
    ]) {
      expect(within(bar).getByRole("link", { name })).toHaveAttribute("href", href);
    }
    expect(within(bar).queryByRole("link", { name: "Staff" })).toBeNull();
    await openTopic(user, "FX");
    expect(within(bar).getByRole("link", { name: "FX pool" })).toHaveAttribute("href", "/fx");
    expect(within(bar).getByRole("link", { name: "Music" })).toHaveAttribute("href", "/staff/music");
    expect(within(bar).queryByRole("link", { name: "My DJ songs" })).toBeNull();
  });

  it("gives someone who is both DJ and Routines on one event each role's menus", async () => {
    signInAsStaff([
      { event_id: "ev-2", role: "dj" },
      { event_id: "ev-2", role: "routines" },
    ]);
    const user = userEvent.setup();
    renderNav();
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    const picker = within(bar).getByRole("group", { name: "Staff role" });
    await user.click(within(picker).getByRole("button", { name: "DJ" }));
    expect(within(bar).queryByRole("button", { name: "Floor Trials" })).toBeNull();
    expect(within(bar).getByRole("button", { name: "Music Reporting" })).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "FX" })).toBeInTheDocument();
    await user.click(within(picker).getByRole("button", { name: "Routines" }));
    expect(within(bar).getByRole("button", { name: "Floor Trials" })).toBeInTheDocument();
    expect(within(bar).queryByRole("button", { name: "Music Reporting" })).toBeNull();
    expect(within(bar).getByRole("button", { name: "FX" })).toBeInTheDocument();
  });

  it("shows an event manager the manager's pages", async () => {
    localStorage.setItem("deejaytools.staffBarRole", "event-manager");
    signInAsStaff([{ event_id: "ev-3", role: "event-manager" }]);
    const user = userEvent.setup();
    renderNav();
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    expect(within(bar).getByRole("button", { name: "Event manager" })).toHaveAttribute("aria-pressed", "true");
    await openTopic(user, "Floor Trials");
    expect(within(bar).getByRole("link", { name: "Staff" })).toHaveAttribute("href", "/staff/staff");
    expect(within(bar).getByRole("link", { name: "Live queue" })).toHaveAttribute("href", "/staff/queue");
    expect(within(bar).getByRole("link", { name: "Guide" })).toHaveAttribute("href", "/guide");
    // Every menu: the floor trials, the FX, and every DJ's songs.
    await openTopic(user, "FX");
    expect(within(bar).getByRole("link", { name: "Music" })).toHaveAttribute("href", "/staff/music");
    await openTopic(user, "Music Reporting");
    expect(within(bar).getByRole("link", { name: "My DJ songs" })).toHaveAttribute("href", "/staff/dj-songs");
    expect(within(bar).getByRole("link", { name: "All DJ songs" })).toHaveAttribute("href", "/staff/all-dj-songs");
  });

  it("offers User and each role held, opens on User, and shows only the selected role's pages", async () => {
    signInAsStaff([
      { event_id: "ev-1", role: "coordinator" },
      { event_id: "ev-2", role: "routines" },
    ]);
    const user = userEvent.setup();
    renderNav();
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    const picker = within(bar).getByRole("group", { name: "Staff role" });
    expect(within(picker).getByRole("button", { name: "User" })).toHaveAttribute("aria-pressed", "true");
    expect(within(bar).queryByRole("link")).toBeNull();

    await user.click(within(picker).getByRole("button", { name: "Routines" }));
    expect(within(picker).getByRole("button", { name: "Routines" })).toHaveAttribute("aria-pressed", "true");
    expect(within(picker).getByRole("button", { name: "Coordinator" })).toHaveAttribute("aria-pressed", "false");
    await openTopic(user, "Floor Trials");
    expect(within(bar).getAllByRole("link", { name: "Registrations" })).toHaveLength(1);
    expect(within(bar).getByRole("link", { name: "Live queue" })).toHaveAttribute("href", "/staff/queue");

    await user.click(within(picker).getByRole("button", { name: "Coordinator" }));
    expect(within(picker).getByRole("button", { name: "Coordinator" })).toHaveAttribute("aria-pressed", "true");
    // Floor Trials stays open, now with the coordinator's pages.
    expect(within(bar).queryByRole("link", { name: "Live queue" })).toBeNull();
    expect(within(bar).getByRole("link", { name: "Registrations" })).toHaveAttribute("href", "/staff/registrations");
    expect(within(bar).getByRole("link", { name: "My events" })).toHaveAttribute("href", "/my-events");
    expect(localStorage.getItem("deejaytools.staffBarRole")).toBe("coordinator");

    await user.click(within(picker).getByRole("button", { name: "User" }));
    expect(within(bar).queryByRole("link")).toBeNull();
    expect(localStorage.getItem("deejaytools.staffBarRole")).toBe("user");
  });

  it("keeps the selected role across visits, and ignores one no longer held", async () => {
    localStorage.setItem("deejaytools.staffBarRole", "coordinator");
    signInAsStaff([
      { event_id: "ev-1", role: "coordinator" },
      { event_id: "ev-2", role: "event-manager" },
    ]);
    const user = userEvent.setup();
    const { unmount } = renderNav();
    let bar = screen.getByRole("navigation", { name: "Event staff" });
    expect(within(bar).getByRole("button", { name: "Coordinator" })).toHaveAttribute("aria-pressed", "true");
    await openTopic(user, "Floor Trials");
    expect(within(bar).queryByRole("link", { name: "Staff" })).toBeNull();
    unmount();

    // Coordinator is not held: the User view.
    signInAsStaff([{ event_id: "ev-2", role: "event-manager" }]);
    renderNav();
    bar = screen.getByRole("navigation", { name: "Event staff" });
    expect(within(bar).getByRole("button", { name: "User" })).toHaveAttribute("aria-pressed", "true");
    expect(within(bar).queryByRole("link", { name: "Staff" })).toBeNull();
  });

  it("gives an admin the Admin bar, not the Event staff bar, even holding a staff role", () => {
    signedIn = true;
    isAdmin = true;
    eventRoles = [{ event_id: "ev-2", role: "dj" }];
    renderNav();
    expect(screen.queryByRole("navigation", { name: "Event staff" })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Admin" })).toBeInTheDocument();
  });
  it("greys out My events for an admin: shown, but not a link", () => {
    signedIn = true;
    isAdmin = true;
    renderNav();
    const bar = screen.getByRole("navigation", { name: "Admin" });
    expect(within(bar).queryByRole("link", { name: "My events" })).toBeNull();
    expect(within(bar).getByText("My events")).toHaveAttribute("aria-disabled", "true");
  });
  it("groups the pages by topic: Floor Trials, FX, and Music Reporting", async () => {
    localStorage.setItem("deejaytools.staffBarRole", "routines");
    signInAsStaff([{ event_id: "ev-2", role: "routines" }]);
    const user = userEvent.setup();
    renderNav();
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    // Closed, a topic shows none of its pages.
    expect(within(bar).getByRole("button", { name: "Floor Trials" })).toHaveAttribute("aria-expanded", "false");
    expect(within(bar).queryByRole("link", { name: "Live queue" })).toBeNull();
    expect(within(bar).queryByRole("link", { name: "FX pool" })).toBeNull();

    await openTopic(user, "FX");
    expect(within(bar).getByRole("button", { name: "FX" })).toHaveAttribute("aria-expanded", "true");
    expect(within(bar).getByRole("link", { name: "FX pool" })).toHaveAttribute("href", "/fx");
    // The event's Music is under FX, not with the portal's other sections.
    expect(within(bar).getByRole("link", { name: "Music" })).toHaveAttribute("href", "/staff/music");
    await openTopic(user, "Floor Trials");
    expect(within(bar).getByRole("link", { name: "Live queue" })).toBeInTheDocument();
    expect(within(bar).queryByRole("link", { name: "Music" })).toBeNull();
    // Opening one closes the other.
    expect(within(bar).queryByRole("link", { name: "FX pool" })).toBeNull();
  });

  it("puts a DJ's own planned songs under Music Reporting, never every DJ's", async () => {
    localStorage.setItem("deejaytools.staffBarRole", "dj");
    signInAsStaff([{ event_id: "ev-2", role: "dj" }]);
    const user = userEvent.setup();
    renderNav();
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    expect(within(bar).queryByRole("link", { name: "My DJ songs" })).toBeNull();
    await openTopic(user, "Music Reporting");
    expect(within(bar).getByRole("link", { name: "My DJ songs" })).toHaveAttribute("href", "/staff/dj-songs");
    expect(within(bar).queryByRole("link", { name: "All DJ songs" })).toBeNull();
  });

  it("opens a topic's pages in a second bar, and closes it when pressed again", async () => {
    localStorage.setItem("deejaytools.staffBarRole", "routines");
    signInAsStaff([{ event_id: "ev-2", role: "routines" }]);
    const user = userEvent.setup();
    renderNav();
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    const topic = within(bar).getByRole("button", { name: "Floor Trials" });
    const row = document.getElementById(topic.getAttribute("aria-controls") ?? "");
    expect(row).not.toBeNull();
    expect(row).toHaveAttribute("hidden");

    await user.click(topic);
    expect(topic).toHaveAttribute("aria-expanded", "true");
    expect(row).not.toHaveAttribute("hidden");
    expect(within(row!).getByRole("link", { name: "Live queue" })).toHaveAttribute("href", "/staff/queue");

    await user.click(topic);
    expect(topic).toHaveAttribute("aria-expanded", "false");
    expect(row).toHaveAttribute("hidden");
  });
  it("opens the current page's topic on arrival, and keeps it open when a page is followed", async () => {
    localStorage.setItem("deejaytools.staffBarRole", "routines");
    signInAsStaff([{ event_id: "ev-2", role: "routines" }]);
    const user = userEvent.setup();
    renderNav("/staff/queue");
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    const topic = within(bar).getByRole("button", { name: "Floor Trials" });
    expect(topic).toHaveAttribute("aria-expanded", "true");
    expect(within(bar).getByRole("button", { name: "FX" })).toHaveAttribute("aria-expanded", "false");
    expect(within(bar).getByRole("link", { name: "Live queue" })).toHaveAttribute("aria-current", "page");

    await user.click(within(bar).getByRole("link", { name: "Sessions" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/staff/sessions");
    expect(topic).toHaveAttribute("aria-expanded", "true");
  });
  it("closes the open topic on a page in no topic, as My events and Guide are", async () => {
    localStorage.setItem("deejaytools.staffBarRole", "routines");
    signInAsStaff([{ event_id: "ev-2", role: "routines" }]);
    const user = userEvent.setup();
    renderNav("/staff/queue");
    const bar = screen.getByRole("navigation", { name: "Event staff" });
    const topic = within(bar).getByRole("button", { name: "Floor Trials" });
    expect(topic).toHaveAttribute("aria-expanded", "true");

    await user.click(within(bar).getByRole("link", { name: "My events" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/my-events");
    expect(topic).toHaveAttribute("aria-expanded", "false");
    expect(within(bar).queryByRole("link", { name: "Live queue" })).toBeNull();
  });

  it("styles the admin's bar as a staff role's: the same bar, the role as the same outlined badge", () => {
    signedIn = true;
    isAdmin = true;
    const { unmount } = renderNav();
    const adminBar = screen.getByRole("navigation", { name: "Admin" });
    const adminBarClasses = adminBar.className;
    const adminBadgeClasses = within(adminBar).getAllByText("Admin")[0].className;
    unmount();

    isAdmin = false;
    signInAsStaff([{ event_id: "ev-2", role: "dj" }]);
    renderNav();
    expect(screen.getByRole("navigation", { name: "Event staff" }).className).toBe(adminBarClasses);
    expect(adminBadgeClasses).toContain("border-primary/40");
    expect(adminBadgeClasses).toContain("text-primary");
  });

  it("lists My events and the same topics in the mobile menu, and closes when a page is followed", async () => {
    localStorage.setItem("deejaytools.staffBarRole", "routines");
    signInAsStaff([{ event_id: "ev-2", role: "routines" }]);
    const user = userEvent.setup();
    renderNav();
    await user.click(screen.getByRole("button", { name: /toggle menu/i }));
    const menu = screen.getByRole("navigation", { name: "Menu" });
    expect(screen.getAllByRole("link", { name: /^my events$/i })).toHaveLength(2);
    for (const name of ["Floor Trials", "FX"]) {
      expect(within(menu).getByRole("button", { name })).toHaveAttribute("aria-expanded", "false");
    }
    // Routines has no Music Reporting pages: the topic is left out, not greyed out.
    expect(within(menu).queryByText("Music Reporting")).toBeNull();

    await openTopic(user, "Floor Trials", menu);
    const queue = within(menu).getByRole("link", { name: "Live queue" });
    expect(queue).toHaveAttribute("href", "/staff/queue");
    await user.click(queue);
    expect(screen.getByRole("button", { name: /toggle menu/i })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("where")).toHaveTextContent("/staff/queue");
  });
});

describe("NavBar — active route", () => {
  it("marks the current page's link in the main nav, the sub-bars and the mobile menu", async () => {
    signedIn = true;
    isAdmin = true;
    const user = userEvent.setup();
    renderNav("/admin/users");

    const users = screen.getByRole("link", { name: "Users" });
    expect(users).toHaveAttribute("aria-current", "page");
    expect(users.className).toContain("text-primary");
    expect(screen.getByRole("link", { name: "Songs" })).not.toHaveAttribute("aria-current");

    await user.click(screen.getByRole("button", { name: /toggle menu/i }));
    const mobileUsers = screen.getAllByRole("link", { name: "Users" })[1];
    expect(mobileUsers).toHaveAttribute("aria-current", "page");
    expect(mobileUsers.className).toContain("bg-primary/10");
  });

  it("marks a public page in the desktop nav", () => {
    signedIn = false;
    isAdmin = false;
    renderNav("/events");

    const link = screen.getByRole("link", { name: /^events$/i });
    expect(link).toHaveAttribute("aria-current", "page");
    expect(link.className).toContain("text-primary");
  });
});

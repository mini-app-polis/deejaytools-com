import { SignedIn, SignedOut, SignInButton, UserButton } from "@clerk/clerk-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import NavTopicMenu, { NavTopicBar, type NavTopic } from "@/components/NavTopicMenu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ADMIN_SECTION_LABELS, ADMIN_SECTIONS } from "@/lib/adminSections";
import { MANAGER_SECTION_LABELS, MANAGER_SECTIONS } from "@/lib/managerSections";
import { cn } from "@/lib/utils";
import { isProdHost } from "@/lib/env";
import { useApiVersion } from "@/hooks/useApiVersion";
import { useAuthMe } from "@/hooks/useAuthMe";
import { EVENT_ROLE_LABELS } from "@/lib/eventRoles";
import { FLOOR_TRIALS_TOPIC_ROLES, MUSIC_REPORTING_SLUGS } from "@/lib/portalSectionLinks";
import { viewAsDestination } from "@/lib/adminViewAs";
import { signInReturnPath } from "@/lib/signInReturn";
import { setViewAs, VIEW_AS_ROLES, type ViewAs, type ViewAsRole } from "@/lib/viewAs";
import {
  rolesHeld,
  staffBarRole,
  staffPagePath,
  staffPagesForRole,
  type StaffBarChoice,
} from "@/lib/staffPages";
import type { EventStaffRole } from "@/schemas";
import pkg from "../../package.json";

type NavItem = { to: string; label: string };

const PUBLIC_ITEMS: NavItem[] = [{ to: "/events", label: "Events" }];

const SIGNED_IN_ITEMS: NavItem[] = [
  { to: "/my-content", label: "My Content" },
  { to: "/check-song", label: "Check a song" },
  { to: "/my-profile", label: "My Profile" },
];

// The shared FX pool: under FX in the Event staff bar for every staff role,
// and in the Admin bar, where admins keep its categories.
const FX_POOL_ITEM: NavItem = { to: "/fx", label: "FX pool" };

// The event's music (its Drive folder and its FX), a staff page under FX.
const MUSIC_SLUG = "music";
const MUSIC_ITEM: NavItem = { to: staffPagePath(MUSIC_SLUG), label: "Music" };

// Music Reporting's staff pages: one's own planned songs, and every DJ's.
const MUSIC_REPORTING_ITEMS: NavItem[] = [
  { to: staffPagePath("dj-songs"), label: "My DJ songs" },
  { to: staffPagePath("all-dj-songs"), label: "All DJ songs" },
];

const adminPage = (s: (typeof ADMIN_SECTIONS)[number]): NavItem => ({
  to: `/admin/${s}`,
  label: ADMIN_SECTION_LABELS[s],
});
const managerPage = (s: (typeof MANAGER_SECTIONS)[number]): NavItem => ({
  to: `/manager/${s}`,
  label: MANAGER_SECTION_LABELS[s],
});

// The Admin bar's topics, the Event staff bar's with an admin's pages: every
// admin and manager page in Floor Trials, but the site-wide ones (Users,
// Songs, Developers) in a topic of their own.
const SITE_ADMIN_SECTIONS = ["users", "songs", "developers"] as const;
const ADMIN_TOPICS: NavTopic[] = [
  {
    key: "floor-trials",
    label: "Floor Trials",
    items: [
      ...ADMIN_SECTIONS.filter((s) => !(SITE_ADMIN_SECTIONS as readonly string[]).includes(s) && s !== "test-checkin").map(
        adminPage
      ),
      ...MANAGER_SECTIONS.map(managerPage),
      adminPage("test-checkin"),
    ],
  },
  { key: "fx", label: "FX", items: [FX_POOL_ITEM, MUSIC_ITEM] },
  { key: "music-reporting", label: "Music Reporting", items: MUSIC_REPORTING_ITEMS },
  { key: "admin", label: "Admin", items: SITE_ADMIN_SECTIONS.map(adminPage) },
];

// First in the Event staff bar: every event the caller is on the staff of.
// Greyed out in the Admin bar: an admin reaches every event from its pages.
const MY_EVENTS_ITEM: NavItem = { to: "/my-events", label: "My events" };

// Last in the Event staff bar, for every staff role: the operations guide.
const GUIDE_ITEM: NavItem = { to: "/guide", label: "Guide" };

/**
 * The Event staff bar's topics for `role`, each opening a bar of its pages,
 * so the bar keeps one entry per topic however many pages a topic gains.
 * Floor Trials holds the role's portal sections but Music, which is under
 * FX with the FX pool, and the Music Reporting pages, under their own topic.
 * A role's bar has only the topics it has pages in, and Floor Trials only
 * for the roles that work them (FLOOR_TRIALS_TOPIC_ROLES): the DJ has FX
 * and Music Reporting, Routines Floor Trials and FX.
 */
function staffTopics(role: EventStaffRole): NavTopic[] {
  const pages = staffPagesForRole(role);
  const topics: NavTopic[] = [
    {
      key: "floor-trials",
      label: "Floor Trials",
      items: FLOOR_TRIALS_TOPIC_ROLES.includes(role)
        ? pages
            .filter((p) => p.slug !== MUSIC_SLUG && !MUSIC_REPORTING_SLUGS.includes(p.slug))
            .map((p) => ({ to: staffPagePath(p.slug), label: p.label }))
        : [],
    },
    {
      key: "fx",
      label: "FX",
      items: [FX_POOL_ITEM, ...(pages.some((p) => p.slug === MUSIC_SLUG) ? [MUSIC_ITEM] : [])],
    },
    {
      key: "music-reporting",
      label: "Music Reporting",
      items: pages
        .filter((p) => MUSIC_REPORTING_SLUGS.includes(p.slug))
        .map((p) => ({ to: staffPagePath(p.slug), label: p.label })),
    },
  ];
  return topics.filter((t) => t.items.length > 0);
}

// Stamped at build time by vite.config.ts. Empty when the sha could not be
// resolved (no git), in which case we show the version.
const buildSha = import.meta.env.VITE_COMMIT_SHA ?? "";

export default function NavBar() {
  const { isAdmin, eventRoles, realIsAdmin, viewAs } = useAuthMe();
  const afterSignIn = signInReturnPath(useLocation());
  // The Event staff bar, for anyone holding a staff role on any event: a
  // User choice and the roles held, one of them selected, and the topics
  // of the staff pages the selected role opens (none for User). Each page
  // picks one of the caller's events, as admin pages do. Staff start on
  // User; an admin starts on the last role they hold in the site's order
  // (the event manager's, when held), and an admin viewing as a role is on it.
  const heldRoles = rolesHeld(eventRoles);
  const [chosenRole, chooseRole] = useStaffBarChoice();
  const staffRole = viewAs
    ? staffBarRole(eventRoles, null, heldRoles.at(-1) ?? null)
    : staffBarRole(eventRoles, chosenRole, realIsAdmin ? (heldRoles.at(-1) ?? null) : null);
  const topics: NavTopic[] = staffRole ? staffTopics(staffRole) : [];
  // An admin has the Admin bar, the same topics with every page; the
  // Event staff bar is for staff, and for an admin viewing as one.
  const showStaffBar = heldRoles.length > 0 && !isAdmin;
  // While viewing as a role, the bar shows only that role: the view-as row
  // is where it is switched.
  const offerUser = !viewAs;
  // Dev and preview hosts show the commit instead of the semver version: the
  // version only moves on release, so it cannot identify a dev build.
  const showSha = !isProdHost() && buildSha !== "";
  // The API's version beside the site's, by the same rule: the commit on dev
  // and preview hosts, the release version in production. Left out until it
  // loads, and whenever the API cannot say.
  const api = useApiVersion();
  const apiShortSha = api?.commit ? api.commit.slice(0, 7) : "";
  const apiLabel = api
    ? !isProdHost() && apiShortSha
      ? `api #${apiShortSha}`
      : `api v${api.version}`
    : null;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  // The header's height as --app-header-height on the page, kept current as
  // its bars come and go, so a page's own sticky bar (the event page's
  // title) can sit just under it.
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const root = document.documentElement;
    const update = () => root.style.setProperty("--app-header-height", `${el.offsetHeight}px`);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Escape closes the open mobile menu and puts focus back on its toggle.
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      menuToggleRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const desktopLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "rounded-full px-3 py-1.5 text-sm transition-colors",
      isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
    );

  const mobileLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "px-4 py-3 rounded-xl text-sm transition-colors",
      isActive
        ? "bg-primary/10 text-primary"
        : "text-muted-foreground hover:text-foreground hover:bg-white/5"
    );

  const subBarLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "rounded-full px-3 py-1 text-sm whitespace-nowrap transition-colors",
      isActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"
    );

  return (
    <header ref={headerRef} className="border-b border-white/[0.07] bg-black/50 backdrop-blur-md sticky top-0 z-40">
      <SignedIn>{realIsAdmin && <ViewAsRow view={viewAs} />}</SignedIn>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <a href="/" className="flex items-center gap-2 shrink-0 group">
          <picture>
            <source srcSet="/assets/icons/icon-192x192.webp" type="image/webp" />
            <img
              src="/assets/icons/icon-192x192.png"
              alt="DeejayTools"
              className="h-9 w-9 object-contain transition-opacity group-hover:opacity-80"
            />
          </picture>
          <div className="flex flex-col leading-tight">
            <span
              className="font-medium text-sm tracking-wide text-foreground transition-colors group-hover:text-primary"
              style={{ fontFamily: "'DM Mono', monospace" }}
            >
              DeejayTools.com
            </span>
            <div className="flex items-center gap-1.5">
              <span
                className="text-[10px] text-muted-foreground"
                style={{ fontFamily: "'DM Mono', monospace" }}
                title={buildSha ? `v${pkg.version} · ${buildSha}` : `v${pkg.version}`}
              >
                {showSha ? `#${buildSha}` : `v${pkg.version}`}
              </span>
              {apiLabel && (
                <span
                  className="text-[10px] text-muted-foreground"
                  style={{ fontFamily: "'DM Mono', monospace" }}
                  title={
                    apiShortSha
                      ? `api v${api?.version} · ${apiShortSha}`
                      : `api v${api?.version}`
                  }
                >
                  · {apiLabel}
                </span>
              )}
              {!isProdHost() && (
                <span className="rounded bg-amber-500/20 text-amber-500 text-[10px] px-1.5 py-0.5 font-medium">
                  DEV
                </span>
              )}
            </div>
          </div>
        </a>

        {/* Desktop nav */}
        <nav aria-label="Main" className="hidden sm:flex items-center gap-1 flex-1 ml-6">
          {PUBLIC_ITEMS.map((item) => (
            <NavLink key={item.to} to={item.to} className={desktopLinkClass}>
              {item.label}
            </NavLink>
          ))}
          <SignedIn>
            {SIGNED_IN_ITEMS.map((item) => (
              <NavLink key={item.to} to={item.to} className={desktopLinkClass}>
                {item.label}
              </NavLink>
            ))}
          </SignedIn>
        </nav>

        <div className="flex items-center gap-3">
          <nav aria-label="Help and contact" className="hidden sm:flex items-center gap-1">
            <NavLink to="/how-it-works" className={desktopLinkClass}>
              Help
            </NavLink>
            <NavLink to="/feedback" className={desktopLinkClass}>
              Contact
            </NavLink>
          </nav>
          <SignedIn>
            <UserButton />
          </SignedIn>
          <SignedOut>
            <SignInButton forceRedirectUrl={afterSignIn} signUpForceRedirectUrl={afterSignIn}>
              <Button variant="outline" size="sm">
                Sign in
              </Button>
            </SignInButton>
          </SignedOut>
          <button
            ref={menuToggleRef}
            type="button"
            className="sm:hidden flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-muted-foreground transition-colors hover:border-white/20 hover:text-foreground"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
          >
            {menuOpen ? (
              <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5" aria-hidden="true">
                <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Event staff bar — desktop: the roles the caller holds, then the
          topics of the selected role's pages, each opening a bar of them */}
      <SignedIn>
        {showStaffBar && (
          <NavTopicBar
            label="Event staff"
            topics={topics}
            leading={
              <>
                <StaffRolePicker
                  held={heldRoles}
                  selected={staffRole}
                  offerUser={offerUser}
                  onSelect={chooseRole}
                  className="mr-2"
                />
                {staffRole && (
                  <MyEventsEntry disabled={false} className={subBarLinkClass} disabledClassName="rounded-full px-3 py-1" />
                )}
              </>
            }
            trailing={
              staffRole && (
                <NavLink to={GUIDE_ITEM.to} className={subBarLinkClass}>
                  {GUIDE_ITEM.label}
                </NavLink>
              )
            }
          />
        )}
      </SignedIn>

      {/* Admin bar — desktop, admins only: the staff bar's topics, with every admin page */}
      <SignedIn>
        {isAdmin && (
          <NavTopicBar
            label="Admin"
            topics={ADMIN_TOPICS}
            leading={
              <>
                {/* Styled as the staff bar's role, so the bars look the same. */}
                <div className="mr-2">
                  <Badge variant="outline" className="shrink-0 border-primary/40 text-primary">
                    Admin
                  </Badge>
                </div>
                <MyEventsEntry disabled className={subBarLinkClass} disabledClassName="rounded-full px-3 py-1" />
              </>
            }
            trailing={
              <NavLink to={GUIDE_ITEM.to} className={subBarLinkClass}>
                {GUIDE_ITEM.label}
              </NavLink>
            }
          />
        )}
      </SignedIn>

      {/* Mobile menu — in the DOM while closed too, so the toggle's aria-controls always points at it */}
      <nav id="mobile-menu" aria-label="Menu" hidden={!menuOpen} className="sm:hidden border-t border-white/[0.07] bg-background">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-col gap-1">
          {PUBLIC_ITEMS.map((item) => (
            <NavLink key={item.to} to={item.to} onClick={() => setMenuOpen(false)} className={mobileLinkClass}>
              {item.label}
            </NavLink>
          ))}
          <SignedIn>
            {SIGNED_IN_ITEMS.map((item) => (
              <NavLink key={item.to} to={item.to} onClick={() => setMenuOpen(false)} className={mobileLinkClass}>
                {item.label}
              </NavLink>
            ))}
          </SignedIn>
          <NavLink to="/how-it-works" onClick={() => setMenuOpen(false)} className={mobileLinkClass}>
            Help
          </NavLink>
          <NavLink to="/feedback" onClick={() => setMenuOpen(false)} className={mobileLinkClass}>
            Contact
          </NavLink>
          <SignedIn>
            {showStaffBar && (
              <>
                <div className="px-4 pt-3 pb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  Event staff
                </div>
                <StaffRolePicker
                  held={heldRoles}
                  selected={staffRole}
                  offerUser={offerUser}
                  onSelect={chooseRole}
                  className="px-4 pb-1"
                />
                {staffRole && (
                  <MyEventsEntry
                    disabled={false}
                    className={mobileLinkClass}
                    disabledClassName="px-4 py-3"
                    onClick={() => setMenuOpen(false)}
                  />
                )}
                {topics.map((topic) => (
                  <NavTopicMenu
                    key={topic.key}
                    topic={topic}
                    onNavigate={() => setMenuOpen(false)}
                  />
                ))}
                {staffRole && (
                  <NavLink to={GUIDE_ITEM.to} onClick={() => setMenuOpen(false)} className={mobileLinkClass}>
                    {GUIDE_ITEM.label}
                  </NavLink>
                )}
              </>
            )}
            {isAdmin && (
              <>
                <div className="px-4 pt-3 pb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  Admin
                </div>
                <MyEventsEntry disabled className={mobileLinkClass} disabledClassName="px-4 py-3" />
                {ADMIN_TOPICS.map((topic) => (
                  <NavTopicMenu
                    key={topic.key}
                    topic={topic}
                    onNavigate={() => setMenuOpen(false)}
                  />
                ))}
                <NavLink to={GUIDE_ITEM.to} onClick={() => setMenuOpen(false)} className={mobileLinkClass}>
                  {GUIDE_ITEM.label}
                </NavLink>
              </>
            )}
          </SignedIn>
        </div>
      </nav>
    </header>
  );
}

/**
 * My events: a link for staff; for an admin, shown greyed out and not
 * followed, since the Admin bar reaches every event.
 */
function MyEventsEntry({
  disabled,
  className,
  disabledClassName,
  onClick,
}: {
  disabled: boolean;
  className: (state: { isActive: boolean }) => string;
  disabledClassName: string;
  onClick?: () => void;
}) {
  if (disabled) {
    return (
      <span
        aria-disabled="true"
        title="Admins reach every event from the Admin bar"
        className={cn("text-sm whitespace-nowrap text-muted-foreground/50 cursor-not-allowed", disabledClassName)}
      >
        {MY_EVENTS_ITEM.label}
      </span>
    );
  }
  return (
    <NavLink to={MY_EVENTS_ITEM.to} end onClick={onClick} className={className}>
      {MY_EVENTS_ITEM.label}
    </NavLink>
  );
}

const VIEW_AS_LABELS: Record<ViewAsRole, string> = { ...EVENT_ROLE_LABELS, dancer: "User" };

const STAFF_ROLE_KEY = "deejaytools.staffBarRole";

/**
 * The choice made in the Event staff bar (a staff role, or User), kept in
 * this browser (localStorage) so it lasts across pages and visits. Storage
 * that fails leaves it in memory only. A role the caller does not hold is
 * ignored (staffBarRole). Nothing chosen yet is the User view for staff.
 */
function useStaffBarChoice(): [StaffBarChoice | null, (choice: StaffBarChoice) => void] {
  const [role, setRole] = useState<StaffBarChoice | null>(() => {
    try {
      const raw = localStorage.getItem(STAFF_ROLE_KEY);
      if (raw === "user") return "user";
      return raw && raw in EVENT_ROLE_LABELS ? (raw as EventStaffRole) : null;
    } catch {
      return null;
    }
  });
  const choose = (next: StaffBarChoice) => {
    setRole(next);
    try {
      localStorage.setItem(STAFF_ROLE_KEY, next);
    } catch {
      // Kept in memory for this page load only.
    }
  };
  return [role, choose];
}

/**
 * At the start of the Event staff bar: User and the staff roles the caller
 * holds, as buttons, the selected one pressed; the bar shows the selected
 * role's pages, and none for User. Without the User choice (an admin
 * viewing as a role) a single role is a plain badge.
 */
function StaffRolePicker({
  held,
  selected,
  offerUser,
  onSelect,
  className,
}: {
  held: readonly EventStaffRole[];
  selected: EventStaffRole | null;
  offerUser: boolean;
  onSelect: (choice: StaffBarChoice) => void;
  className?: string;
}) {
  if (!offerUser && held.length <= 1) {
    return (
      <div className={className}>
        <Badge variant="outline" className="shrink-0 border-primary/40 text-primary">
          {selected ? EVENT_ROLE_LABELS[selected] : ""}
        </Badge>
      </div>
    );
  }
  const choices: { key: StaffBarChoice; label: string; active: boolean }[] = [
    ...(offerUser ? [{ key: "user" as const, label: VIEW_AS_LABELS.dancer, active: selected === null }] : []),
    ...held.map((role) => ({ key: role, label: EVENT_ROLE_LABELS[role], active: role === selected })),
  ];
  return (
    <div role="group" aria-label="Staff role" className={cn("flex flex-wrap items-center gap-1", className)}>
      {choices.map(({ key, label, active }) => {
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors",
              active
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-white/10 text-muted-foreground hover:text-foreground"
            )}
            onClick={() => onSelect(key)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** Start, switch or end a view-as, landing on the page that role would see in place of this one. */
function useStartViewAs() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (view: ViewAs | null) => {
    setViewAs(view);
    if (!view) return;
    const to = viewAsDestination(pathname, view);
    if (to !== pathname) navigate(to);
  };
}

/**
 * Admins only, always at the top of the header, on every page and on phones
 * too, in the same place whether or not a view is on: view the whole site
 * (menus, bars, pages) as one of the staff roles, held on every event, or as
 * a dancer, or go back to the admin's own view. No event is picked here: each
 * staff page picks its event, as the admin pages do. Shown in amber while a
 * view is on, so it is never mistaken for the admin's own.
 */
function ViewAsRow({ view }: { view: ViewAs | null }) {
  const start = useStartViewAs();
  const current = view?.role ?? null;
  const choices: { key: string; label: string; view: ViewAs | null }[] = [
    { key: "admin", label: "Admin", view: null },
    ...VIEW_AS_ROLES.map((role) => ({ key: role, label: VIEW_AS_LABELS[role], view: { role } })),
  ];
  return (
    <nav
      aria-label="View as"
      className={cn(
        "border-b",
        view ? "border-amber-500/30 bg-amber-500/15" : "border-white/[0.07] bg-black/10"
      )}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-10 py-1 flex flex-wrap items-center gap-1 text-sm">
        <span className={cn("mr-1 whitespace-nowrap", view ? "font-medium text-amber-200" : "text-muted-foreground")}>
          {view ? "Viewing as" : "View the site as"}
        </span>
        {choices.map((c) => {
          const active = (c.view?.role ?? null) === current;
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={active}
              className={cn(
                "rounded-full px-3 py-1 whitespace-nowrap transition-colors",
                active
                  ? view
                    ? "bg-amber-400/20 text-amber-50"
                    : "bg-primary/10 text-primary"
                  : view
                    ? "text-amber-100/80 hover:text-amber-50"
                    : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => {
                if (!active) start(c.view);
              }}
            >
              {c.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

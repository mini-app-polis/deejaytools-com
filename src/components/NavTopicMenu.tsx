import { useEffect, useId, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";

export type NavTopicItem = { to: string; label: string };

/**
 * A topic in the Event staff and Admin bars and the pages under it. A topic
 * with no pages yet is shown, disabled, as one still to come.
 */
export type NavTopic = { key: string; label: string; items: readonly NavTopicItem[] };

function onPage(pathname: string, item: NavTopicItem): boolean {
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

/** The topic whose pages include the current one, if any. */
function topicOf(topics: readonly NavTopic[], pathname: string): string | null {
  return topics.find((t) => t.items.some((item) => onPage(pathname, item)))?.key ?? null;
}

function SoonTopic({ label, className }: { label: string; className: string }) {
  return (
    <span
      aria-disabled="true"
      title="Coming soon"
      className={cn(
        "inline-flex items-center gap-1.5 text-sm whitespace-nowrap text-muted-foreground/50 cursor-not-allowed",
        className
      )}
    >
      {label}
      <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] uppercase tracking-wide">Soon</span>
    </span>
  );
}

const pageLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    "rounded-full px-3 py-1 text-sm whitespace-nowrap transition-colors",
    isActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"
  );

/**
 * The desktop form: a bar of topics, and under it a second bar with the
 * pages of the one open. The topic of the current page is open on arrival,
 * and none on a page in no topic; pressing another opens that one in its
 * place, and pressing the open one closes it. Following a page keeps its
 * topic open.
 *
 * `leading` and `trailing` sit in the topic bar before and after the topics
 * (the role, My events, Guide).
 */
export function NavTopicBar({
  label,
  topics,
  leading,
  trailing,
}: {
  /** The bar's landmark name: "Event staff" or "Admin". */
  label: string;
  topics: readonly NavTopic[];
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState<string | null>(() => topicOf(topics, pathname));
  const rowId = useId();
  const current = topicOf(topics, pathname);
  // Arriving on another page opens its topic, as on first arrival, and a
  // page in no topic (My events, Guide) closes the one open.
  useEffect(() => {
    setOpen(current);
  }, [pathname, current]);
  const openTopic = topics.find((t) => t.key === open && t.items.length > 0) ?? null;

  return (
    <nav aria-label={label} className="hidden sm:block border-t border-white/[0.07] bg-black/30">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-11 py-1.5 flex flex-wrap items-center gap-1">
        {leading}
        {topics.map((topic) =>
          topic.items.length === 0 ? (
            <SoonTopic key={topic.key} label={topic.label} className="rounded-full px-3 py-1" />
          ) : (
            <button
              key={topic.key}
              type="button"
              aria-expanded={open === topic.key}
              aria-controls={rowId}
              onClick={() => setOpen((o) => (o === topic.key ? null : topic.key))}
              className={cn(
                "rounded-full px-3 py-1 text-sm whitespace-nowrap transition-colors",
                open === topic.key
                  ? "bg-white/10 text-foreground"
                  : current === topic.key
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
              )}
            >
              {topic.label}
            </button>
          )
        )}
        {trailing}
      </div>
      <div
        id={rowId}
        hidden={!openTopic}
        className="border-t border-white/[0.05] bg-black/20"
      >
        {/* Wraps rather than scrolls, so no page is hidden off the edge. */}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-10 py-1 flex flex-wrap items-center gap-1">
          {openTopic?.items.map((item) => (
            <NavLink key={item.to} to={item.to} className={pageLinkClass}>
              {item.label}
            </NavLink>
          ))}
        </div>
      </div>
    </nav>
  );
}

/**
 * The phone menu's form of one topic: a button that opens its pages in
 * place, under it. Following a page closes the menu (`onNavigate`).
 */
export default function NavTopicMenu({ topic, onNavigate }: { topic: NavTopic; onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const current = topic.items.some((item) => onPage(pathname, item));
  const [open, setOpen] = useState(current);
  const panelId = useId();

  if (topic.items.length === 0) return <SoonTopic label={topic.label} className="px-4 py-3" />;

  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "inline-flex w-full items-center justify-between gap-1 rounded-xl px-4 py-3 text-left text-sm transition-colors",
          current ? "text-primary" : "text-muted-foreground hover:text-foreground"
        )}
      >
        {topic.label}
        <svg
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")}
        >
          <path d="M5 8l5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <ul id={panelId} hidden={!open} className="flex flex-col gap-0.5 pl-4 pb-1">
        {topic.items.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  "block rounded-lg px-3 py-2 text-sm whitespace-nowrap transition-colors",
                  isActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                )
              }
            >
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

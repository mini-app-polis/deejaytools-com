import { useEffect, useId, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";

export type NavTopicItem = { to: string; label: string };

/**
 * A topic in the Event staff bar and the items under it. A topic with no
 * items yet is shown, disabled, as one still to come.
 */
export type NavTopic = { key: string; label: string; items: readonly NavTopicItem[] };

/**
 * One topic as a disclosure: a button that shows its items. The same topic
 * renders both ways, so the desktop bar and the phone menu offer the same
 * things in the same order:
 *
 * - `dropdown` (desktop bar): the items open in a panel under the button,
 *   closed again by Escape (focus back on the button), a click outside, or
 *   following an item.
 * - `inline` (phone menu): the items open in place, under the button.
 *
 * The button is marked while the current page is one of the topic's items.
 */
export default function NavTopicMenu({
  topic,
  variant,
  onNavigate,
}: {
  topic: NavTopic;
  variant: "dropdown" | "inline";
  /** Called when an item is followed: the phone menu closes itself. */
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();
  const current = topic.items.some((item) => pathname === item.to || pathname.startsWith(`${item.to}/`));
  const dropdown = variant === "dropdown";

  // A dropdown closes on Escape and on a click outside it.
  useEffect(() => {
    if (!open || !dropdown) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open, dropdown]);

  if (topic.items.length === 0) {
    return (
      <span
        aria-disabled="true"
        title="Coming soon"
        className={cn(
          "inline-flex items-center gap-1.5 text-sm whitespace-nowrap text-muted-foreground/50 cursor-not-allowed",
          dropdown ? "rounded-full px-3 py-1" : "px-4 py-3"
        )}
      >
        {topic.label}
        <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] uppercase tracking-wide">Soon</span>
      </span>
    );
  }

  const follow = () => {
    setOpen(false);
    onNavigate?.();
  };

  return (
    <div ref={rootRef} className={cn(dropdown ? "relative" : "flex flex-col")}>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "inline-flex items-center gap-1 text-sm whitespace-nowrap transition-colors",
          dropdown ? "rounded-full px-3 py-1" : "w-full justify-between rounded-xl px-4 py-3 text-left",
          current ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"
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
      <ul
        id={panelId}
        hidden={!open}
        className={cn(
          "flex flex-col gap-0.5",
          dropdown
            ? "absolute left-0 top-full z-50 mt-1 min-w-48 rounded-xl border border-white/10 bg-background p-1 shadow-lg"
            : "pl-4 pb-1"
        )}
      >
        {topic.items.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              onClick={follow}
              className={({ isActive }) =>
                cn(
                  "block rounded-lg px-3 py-2 text-sm whitespace-nowrap transition-colors",
                  isActive
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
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

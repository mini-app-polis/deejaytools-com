import { Link } from "react-router-dom";

const LINKS = [
  { to: "/terms", label: "Terms of sale" },
  { to: "/refunds", label: "Refunds" },
  { to: "/privacy", label: "Privacy" },
  { to: "/developers", label: "Developers" },
  { to: "/feedback", label: "Contact" },
] as const;

/** At the bottom of every page. Contact is the feedback form: it reaches the owner by email. */
export default function SiteFooter() {
  return (
    <footer className="border-t border-white/[0.07]">
      <nav aria-label="About this site" className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-3 px-4 py-6 sm:px-6">
        {LINKS.map(({ to, label }) => (
          <Link key={to} to={to} className="text-sm text-muted-foreground hover:text-foreground">
            {label}
          </Link>
        ))}
      </nav>
    </footer>
  );
}

import type { ReactNode } from "react";
import { Link } from "react-router-dom";

/** A page of plain text the site stands by: terms, refunds, privacy. */
export default function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  /** When its wording last changed, as it is read: "December 8, 2026". */
  updated: string;
  children: ReactNode;
}) {
  return (
    <article className="max-w-2xl space-y-8 text-sm leading-relaxed text-foreground/80">
      <header>
        <h1 className="page-title text-2xl text-foreground">{title}</h1>
        <p className="mt-1 text-muted-foreground">Last changed {updated}</p>
      </header>
      {children}
    </article>
  );
}

/** One heading and what is under it. */
export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium text-foreground">{title}</h2>
      {children}
    </section>
  );
}

/** A bulleted list. */
export function LegalList({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5">{children}</ul>;
}

/** A link inside the text. */
export function LegalLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="text-primary underline underline-offset-2">
      {children}
    </Link>
  );
}

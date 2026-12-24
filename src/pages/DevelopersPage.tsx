import type { ReactNode } from "react";
import { LegalLink, LegalList, LegalSection } from "@/components/LegalPage";
import { MAX_DEVELOPER_KEYS, PLATFORM_REQUESTS_PER_MINUTE } from "@/lib/developerAccess";

/** The API this build of the site talks to. Empty is the dev server's own origin. */
const API = import.meta.env.VITE_API_URL || window.location.origin;

/** The routes a developer key reads, and what each gives (api-deejaytools ADR-0021). */
const ROUTES: readonly { path: string; gives: string }[] = [
  {
    path: "/v1/platform/events",
    gives: "Every event: its id, name, first and last day, time zone, season year, series and status.",
  },
  { path: "/v1/platform/events/{id}", gives: "The same, for one event." },
  { path: "/v1/platform/events/{id}/divisions", gives: "The names of the divisions the event runs, in groups." },
  {
    path: "/v1/platform/events/{id}/sessions",
    gives:
      "Each floor trial session: its id, name, date, when check-in opens, when it starts and ends, its status and its divisions.",
  },
];

function Code({ children }: { children: ReactNode }) {
  return (
    <code translate="no" className="break-words rounded bg-muted px-1.5 py-0.5 font-mono text-[0.9em] text-foreground">
      {children}
    </code>
  );
}

/**
 * For people who run a platform of their own: how to ask for access, send a
 * key, and what it reads. Public, and it describes the API's contract with
 * them, so it changes with api-deejaytools' platform routes.
 */
export default function DevelopersPage() {
  return (
    <article className="max-w-2xl space-y-8 text-sm leading-relaxed text-foreground/80">
      <header>
        <h1 className="page-title text-2xl text-foreground">For developers</h1>
        <p className="mt-1 text-muted-foreground">Read event information from DeejayTools on your own platform.</p>
      </header>

      <LegalSection title="Getting a key">
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            Sign in, open <LegalLink to="/my-profile">My Profile</LegalLink> and choose <strong>Ask for access</strong>{" "}
            under Developer access. Say what your platform is called, where it is, and what it is for.
          </li>
          <li>We look at each request ourselves. My Profile shows where yours stands.</li>
          <li>
            Once you are approved, make a key there. It is shown once, so copy it straight to your server.
          </li>
        </ol>
        <p>
          You can have {MAX_DEVELOPER_KEYS} keys at once. To replace one, make the second, move your platform to it, then
          remove the first. A key doesn&apos;t expire: it works until you remove it or your access ends.
        </p>
      </LegalSection>

      <LegalSection title="Sending it">
        <p>
          Send the key with every request, in the <Code>Authorization</Code> header:
        </p>
        <pre
          translate="no"
          tabIndex={0}
          role="region"
          aria-label="Example request"
          className="overflow-x-auto rounded-md border bg-muted p-3 font-mono text-xs text-foreground"
        >
          {`curl ${API}/v1/platform/events \\\n  -H "Authorization: Bearer $DEEJAYTOOLS_KEY"`}
        </pre>
        <p>
          <strong>Keep the key on your server.</strong> Never put it in a web page, an app or a public repository, where
          anyone could read it. The API doesn&apos;t answer keys sent from other sites&apos; web pages. If a key gets
          out, remove it on My Profile and make another.
        </p>
      </LegalSection>

      <LegalSection title="What it reads">
        <dl className="space-y-4">
          {ROUTES.map((r) => (
            <div key={r.path}>
              <dt>
                <Code>GET {r.path}</Code>
              </dt>
              <dd className="mt-1">{r.gives}</dd>
            </div>
          ))}
        </dl>
        <p>
          The answer is JSON, with what you asked for in <Code>data</Code>. Days are <Code>YYYY-MM-DD</Code> in the
          event&apos;s time zone; session times are milliseconds since 1970. Nothing about a person is in any of it. We may
          add fields, so ignore any you don&apos;t know.
        </p>
      </LegalSection>

      <LegalSection title="How often">
        <p>
          Each platform has <strong>{PLATFORM_REQUESTS_PER_MINUTE} requests a minute</strong>, across its keys. Event
          information changes a few times a day at most, so keep a copy and refresh it on a schedule rather than asking
          each time someone opens your page.
        </p>
      </LegalSection>

      <LegalSection title="When it says no">
        <LegalList>
          <li>
            <Code>401</Code>: the key is missing, wrong or has been removed.
          </li>
          <li>
            <Code>403</Code>: your platform&apos;s access is off.
          </li>
          <li>
            <Code>404</Code>: there is no such event.
          </li>
          <li>
            <Code>429</Code>: over the limit. Wait as many seconds as the <Code>Retry-After</Code> header says.
          </li>
        </LegalList>
        <p>
          Something else, or something missing? <LegalLink to="/feedback">Write to us</LegalLink>.
        </p>
      </LegalSection>
    </article>
  );
}

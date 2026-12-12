import { Link } from "react-router-dom";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <div className="space-y-3 text-sm leading-relaxed text-muted-foreground [&_strong]:text-foreground [&_a]:text-primary [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1">
        {children}
      </div>
    </section>
  );
}

export default function ManagerGuideSection() {
  return (
    <div className="space-y-8 max-w-3xl">
      <div className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
        <p className="text-foreground font-medium">Floor trial operations guide</p>
        <p className="text-muted-foreground mt-1">
          For event staff — coordinators, DJs, Routines and event managers — and whoever runs the booth.
          Staff open their tools from the Event staff bar, picking the event on each page; the
          links below into Admin screens open for admins only.
        </p>
      </div>

      <Section title="Before the event">
        <div>
          <p className="font-medium text-foreground">Event-day runbook</p>
          <p className="mt-1">
            The{" "}
            <a
              href="https://github.com/mini-app-polis/api-deejaytools/blob/main/docs/EVENT-RUNBOOK.md"
              target="_blank"
              rel="noreferrer"
            >
              event-day runbook
            </a>{" "}
            covers what to check the week and the day before, what to watch during the event, and
            how to keep the floor running on paper if the app goes down.{" "}
            <strong>Print its fallback page</strong> for the desk and the event managers before the
            event: if the app is down, so is this guide.
          </p>
        </div>

        <div>
          <p className="font-medium text-foreground">Create an event</p>
          <p className="mt-1">
            Admins: Admin → <Link to="/admin/events">Events</Link> → New event. Set name, start date,
            end date, and timezone. Anyone else: <Link to="/add-event">Add your event</Link>.
          </p>
          <p className="mt-2">
            <strong>Timezone matters.</strong> Session start times, check-in windows, and floor-trial
            end times on competitor and manager session pages are displayed in the{" "}
            <strong>event&apos;s</strong> timezone, not the viewer&apos;s browser timezone. Pick the
            venue&apos;s zone before creating sessions. Times in the Admin lists (Run History run
            times, song upload dates) use your browser&apos;s local timezone instead.
          </p>
        </div>

        <div>
          <p className="font-medium text-foreground">Create a session</p>
          <p className="mt-1">
            Event managers: your event&apos;s Sessions tab → New session. Admins: Admin →{" "}
            <Link to="/admin/sessions">Sessions</Link> → New session. Fields in the dialog:
          </p>
          <ul className="mt-2">
            <li>
              <strong>Event</strong> — which event this trial belongs to.
            </li>
            <li>
              <strong>Date</strong> — calendar date of the floor trial.
            </li>
            <li>
              <strong>Start time</strong> — interpreted in the event&apos;s timezone (label shows
              the zone abbreviation).
            </li>
            <li>
              <strong>Check-in opens</strong> — how long before start check-in unlocks. Options from
              15 minutes through 2 hours before; default is 30 minutes. Check-in always opens
              before the start.
            </li>
            <li>
              <strong>Floor trial duration</strong> — 1 to 5 hours in half-hour steps; default 2
              hours. Check-in stays open until the trial ends.
            </li>
            <li>
              <strong>Active cap (priority)</strong> — default 6. Max dancers on deck when filling
              from the Priority queue.
            </li>
            <li>
              <strong>Active cap (non-priority)</strong> — default 4. Max dancers on deck when
              filling from Standard. Must be ≤ priority cap.
            </li>
            <li>
              <strong>Priority run limit</strong> — default 1. How many completed runs in a priority
              division still qualify for Priority queue admission this session.
            </li>
            <li>
              <strong>Divisions</strong> — every division the event runs, each set to Priority,
              Standard or Not eligible. Until the event chooses its divisions (under Event), every
              division is listed, and the form says so.
            </li>
          </ul>
        </div>

        <div>
          <p className="font-medium text-foreground">Two settings people get wrong</p>
          <p className="mt-2">
            <strong>Divisions.</strong> Every division the event runs is always in every session.
            Setting one does <em>not</em> add or remove it: <strong>Priority</strong> divisions go
            first (up to the priority run limit), <strong>Standard</strong> ones join the Standard
            queue, and a <strong>Not eligible</strong> division&apos;s dancers can&apos;t check in to
            that session — they are told why when they try.
          </p>
          <p className="mt-3">
            <strong>Active caps.</strong> Non-priority cap must be ≤ priority cap. Caps limit how
            many dancers can be on deck at once:
          </p>
          <ul className="mt-2">
            <li>
              Priority entries promote while total Active count is below the priority cap.
            </li>
            <li>
              Standard entries promote only when the Priority waiting queue is{" "}
              <strong>empty</strong>, and only while Active count is below the non-priority cap.
            </li>
          </ul>
          <p className="mt-2">
            Example: caps 6 / 4 means up to six on deck while Priority has waiters; once Priority
            clears, Standard can fill up to four on deck.
          </p>
        </div>

        <div>
          <p className="font-medium text-foreground">Deleting a session</p>
          <p className="mt-1">
            The delete confirmation warns:{" "}
            <em>
              This deletes the session and everything in it — its check-ins, queue, and run
              history. This cannot be undone.
            </em>
          </p>
          <p className="mt-2">Use only to remove a session created in error — not mid-trial.</p>
        </div>
      </Section>

      <Section title="Running the trial — Active Sessions">
        <p>
          Open <Link to="/manager/active-sessions">Active Sessions</Link> when the floor trial is
          underway.
        </p>

        <div>
          <p className="font-medium text-foreground">Session picker</p>
          <p className="mt-1">
            Lists only sessions whose floor trial <strong>starts today</strong> (today&apos;s
            calendar date in your browser). If nothing appears, either no session is scheduled for
            today or you need to create one under Admin → Sessions.
          </p>
        </div>

        <div>
          <p className="font-medium text-foreground">Refresh</p>
          <p className="mt-1">
            The page polls every 8 seconds. The status line shows{" "}
            <strong>Updated 12s ago</strong>, <strong>Refreshing…</strong>, or the amber{" "}
            <strong>Couldn&apos;t refresh — tap to retry</strong>. Tap it to force a refresh.
          </p>
        </div>

        <div>
          <p className="font-medium text-foreground">Three cards</p>
          <ul className="mt-2">
            <li>
              <strong>Active</strong> — dancers on deck right now. #1 has a ▶ marker (up next).
              Slot count in the header. Fills automatically — you never promote by hand.
            </li>
            <li>
              <strong>Priority</strong> — waiting for a priority slot. Count = how many are queued.
            </li>
            <li>
              <strong>Standard</strong> — waiting for a standard slot. Promotes only when Priority
              waiting is empty.
            </li>
          </ul>
        </div>

        <div>
          <p className="font-medium text-foreground">Actions — get these right</p>
          <p className="mt-1">Available on Active entries (and Move down / Withdraw on waiting queues):</p>
          <ul className="mt-2">
            <li>
              <strong>Run complete</strong> — Takes the entry off Active,
              <strong> records a run</strong>, and moves the next waiting dancer up.
              Recording the run consumes the dancer&apos;s priority allowance for that division.
              This is the <strong>only</strong> action that counts as a run.
            </li>
            <li>
              <strong>Run incomplete</strong> — Rotates the entry to the <strong>bottom of Active</strong>.
              No run recorded. No priority consumed. Auto-refills if a slot opened.
            </li>
            <li>
              <strong>Move down</strong> — Swaps with the next position <strong>within the same
              queue only</strong> (Active, Priority, or Standard). Not shown on the last entry.
            </li>
            <li>
              <strong>Withdraw</strong> — Removes the entry from whichever queue it is in. Does{" "}
              <strong>not</strong> record a run. Asks you to confirm first, since it can&apos;t be undone.
            </li>
          </ul>
        </div>

        <div>
          <p className="font-medium text-foreground">Which button?</p>
          <ol className="mt-2">
            <li>
              <strong>They danced the routine.</strong> Run complete.
            </li>
            <li>
              <strong>False start / need to go again later this session.</strong> Run incomplete
              (sends them to the back of Active).
            </li>
            <li>
              <strong>Not here yet but still coming.</strong> Move down within Active, or leave them
              in place.
            </li>
            <li>
              <strong>Left for the day / don&apos;t want the slot.</strong> Withdraw.
            </li>
          </ol>
        </div>
      </Section>

      <Section title="Helping a dancer">
        <ul>
          <li>
            <Link to="/manager/upload-for">Upload For</Link> — Search a user, upload on their
            behalf. The song is created exactly as if they uploaded it themselves.
          </li>
          <li>
            <Link to="/manager/checkin-for">CheckIn For</Link> — Search a user, pick
            session/song/division. Recorded exactly as if they checked in themselves. The song list
            comes from that user&apos;s event submissions — if it is empty, they have not submitted
            songs to that event yet. Use Event Songs or send them to My Content → event submissions.
          </li>
          <li>
            <Link to="/manager/event-songs">Event Songs</Link> — Every submission for an event,
            grouped by division. Use to verify who submitted what before check-in.{" "}
            <strong>Move</strong> on a song puts that entry in another division of the same event,
            when it was submitted under the wrong one: the song keeps its own division, its Drive
            copy moves to the new division&apos;s folder, and the dancer is not notified. It is
            refused while the entry is checked in under its division, or when the partnership already
            has a song in the new one.
          </li>
        </ul>
      </Section>

      <Section title="Admin screens">
        <ul>
          <li>
            <Link to="/admin/events">Events</Link> — <strong>Managers</strong> on an event&apos;s
            row grants or revokes its event managers. Pick anyone by name or email; they get the
            event&apos;s manager portal under My events. An event can have 3. Its event managers add
            each other, coordinators, DJs and Routines themselves; only an admin removes an event manager.
          </li>
          <li>
            <Link to="/admin/sessions">Sessions</Link> — set any session&apos;s status: pick it in
            the Status select, then press <strong>Apply</strong>. Nothing changes until you apply;
            choosing <strong>cancelled</strong> asks you to confirm first.
          </li>
          <li>
            <Link to="/admin/runs">Run History</Link> — Completed runs filterable by event and
            session (card pickers), with division summary chips. <strong>by &lt;name&gt;</strong> is
            whoever pressed Run complete, not necessarily the dancer.
          </li>
          <li>
            <Link to="/admin/songs">Songs</Link> — Search plus year/division filters.{" "}
            <strong>Legacy</strong> badge = imported from the old catalog, no audio file (cannot
            check in with it). <strong>deleted</strong> badge = a song the dancer deleted; it is
            hidden unless you turn on Show deleted.
          </li>
          <li>
            <Link to="/admin/registrations">Registrations</Link> — Paste an event&apos;s registration
            list to see who has not submitted music. <strong>Possible match</strong> means a name
            looks close but not certain: use <strong>Edit</strong> to link it to the right
            submission, or mark it handled elsewhere. <strong>Scratched</strong> is for people who
            signed up, then withdrew from competing: their songs stay submitted but leave the event
            page. Re-importing keeps those marks.
          </li>
          <li>
            <Link to="/admin/users">Users</Link> — Grant or revoke admin. You cannot change your own
            role (your row shows “you”).
          </li>
          <li>
            <Link to="/admin/test-checkin">Test Checkin</Link> —{" "}
            <span className="text-amber-600 dark:text-amber-400">
              Adds made-up test dancers with a placeholder song, ignoring the check-in window. Each
              submission adds one entry to the selected session&apos;s queue.
            </span>{" "}
            Do <strong>not</strong> use on a live production session during a real event. Use{" "}
            <strong>Delete all</strong> to remove the test entries when you&apos;re done.
          </li>
        </ul>
      </Section>

      <Section title="Known limitations">
        <ul>
          <li>
            <strong>Event-wide priority run limits</strong> apply but can&apos;t be set or viewed in
            the app yet. If a dancer is unexpectedly in Standard and the session&apos;s priority run
            limit doesn&apos;t explain it, an event-wide limit may be why — ask the site
            administrator to check.
          </li>
          <li>
            <strong>No rollback for Run complete.</strong> Once the deejay records a completed run, it
            is permanent — it counts toward priority limits and cannot be undone.
          </li>
        </ul>
        <p className="mt-2">
          Dancer-facing explanations:{" "}
          <Link to="/how-it-works/troubleshooting">Help → Troubleshooting</Link>.
        </p>
      </Section>
    </div>
  );
}

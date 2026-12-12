import { Link } from "react-router-dom";
import { FIRST_STEPS_ID } from "@/lib/guideLinks";

/**
 * Setting up a new event, in the order an event manager does it. Reading only:
 * it links to pages that need no event picked in the address.
 */
export default function FirstStepsGuide() {
  return (
    <section id={FIRST_STEPS_ID} className="max-w-3xl scroll-mt-24 space-y-3">
      <h2 className="text-lg font-semibold tracking-tight">Setting up a new event</h2>
      <div className="space-y-3 text-sm leading-relaxed text-muted-foreground [&_a]:text-primary [&_a]:underline [&_strong]:text-foreground">
        <p>
          For an event&apos;s manager. Open your event from <Link to="/my-events">My events</Link>; each step below is a
          tab there. You can do all of it yourself, in any order, and come back to it.
        </p>
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            <strong>Event</strong>: check the name, dates and timezone. Every time you enter is in the event&apos;s
            timezone. You can move the dates by up to 30 days; an admin can move them further.
          </li>
          <li>
            <strong>Sessions</strong>: add each floor trial, with its date, start time and how long before it check-in
            opens. Every division your event runs is in every session: set each to Priority (goes first), Standard, or
            Not eligible (its dancers can&apos;t check in to that session). Choose your divisions first, below.
          </li>
          <li>
            <strong>Staff</strong>: add your Routines staff, who run the floor trials (the queue, and checking in and
            uploading for dancers), your DJs, who play the music and plan their songs, and your coordinators, who look
            after registrations. One person can be both DJ and Routines; both get the event&apos;s music in Drive. They need to have signed in here once; then find them by their whole email address.
            You can also add event managers, up to 3 in all. Only an admin can remove an event manager.
          </li>
          <li>
            <strong>Registrations</strong>: if you have a registration list, paste its rows to see who has not sent music
            yet. Copy them from your spreadsheet with a header row naming Division, Leader and Follower.
          </li>
          <li>
            <strong>Ask dancers for their music</strong>: they sign in, add their song and submit it to your event from{" "}
            <Link to="/event-submissions">Submit songs</Link>. It shows up under <strong>Submissions</strong>, and in the
            event&apos;s Google Drive folder, linked under <strong>Music</strong>, by division.
          </li>
          <li>
            <strong>Music</strong>: add sound effects from the shared pool, or upload ones only your event uses.
          </li>
          <li>
            <strong>All DJ songs</strong>: once your DJs have added the songs they plan to play under{" "}
            <strong>My DJ songs</strong>, see which ones more than one of them picked.
          </li>
          <li>
            <strong>On the day</strong>: run each session from <strong>Live queue</strong>. The guide below says what each
            button does. Finished runs are under <strong>Run history</strong>, during the event and after it.
          </li>
        </ol>
        <p>
          <strong>Divisions</strong>: under <strong>Event</strong>, tick the divisions you&apos;re running and add any of
          your own. Dancers submit and check in only to those. Until you choose, your event runs every division.
          Dancers whose division still isn&apos;t there choose &ldquo;Other&rdquo; and type it in.
        </p>
      </div>
    </section>
  );
}

import LegalPage, { LegalLink, LegalList, LegalSection } from "@/components/LegalPage";

/**
 * What the site keeps about people, who sees it and which services it goes
 * through. It describes what the app and its API do: a change there that
 * stores, shows or sends something new belongs here too.
 */
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy" updated="December 23, 2026">
      <p>
        DeejayTools.com is run by Kaiano Levine. This page says what it keeps about you, who can see it, and how to have
        it removed. We don&apos;t sell your information, and there is no advertising.
      </p>

      <LegalSection title="What we keep">
        <LegalList>
          <li>
            <strong>Your account:</strong> your name, your email address and when you joined.
          </li>
          <li>
            <strong>What you enter:</strong> your dance partners and teams, with any email address you give for a
            partner, the songs you upload and the events you submit them to.
          </li>
          <li>
            <strong>Floor trials:</strong> your check-ins, your place in the queue and your runs.
          </li>
          <li>
            <strong>Registration lists:</strong> an event&apos;s organizers can bring in their list of entries, with
            dancers&apos; names and divisions. You can be on one without having an account.
          </li>
          <li>
            <strong>If you work an event:</strong> your role there, and the songs you plan to play.
          </li>
          <li>
            <strong>If you buy an event:</strong> its details, what you paid and Stripe&apos;s reference for the payment.
            Never your card number.
          </li>
          <li>
            <strong>If you ask for developer access:</strong> your platform&apos;s name, address and purpose, and each
            key&apos;s name and when it was last used. Never the key itself.
          </li>
          <li>
            <strong>Messages you send us:</strong> what you wrote, the name and email address you gave and, if you were
            signed in, your account.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Who can see it">
        <LegalList>
          <li>
            <strong>Anyone:</strong> events, their floor trial sessions, and the names in a session&apos;s queue.
          </li>
          <li>
            <strong>Anyone signed in:</strong> who has entered an event, by division.
          </li>
          <li>
            <strong>An event&apos;s team:</strong> the music sent to that event, its registrations, check-ins and runs.
            Its DJs and event managers can also open its music folder on Google Drive.
          </li>
          <li>
            <strong>Your partner:</strong> if you gave their email address, they can open the song files you dance to
            with them on Google Drive.
          </li>
          <li>
            <strong>Every event&apos;s team:</strong> sound effects that were added to the shared pool, with the name of
            the person who added them.
          </li>
          <li>
            <strong>The people who run the site:</strong> all of it, to keep it working and to help when you ask.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Services it goes through">
        <p>Each of these gets only what its job needs:</p>
        <LegalList>
          <li>Clerk: your account and signing in</li>
          <li>Google Drive: song files</li>
          <li>
            SH Labs: an AI check of each song file you upload, unless you choose not to send it, and of each song you
            check on Check a song, by file or by link; the result is shown to you for information
          </li>
          <li>Stripe: payments for events</li>
          <li>Brevo: the emails we send</li>
          <li>Railway and Cloudflare: running the site and its database</li>
          <li>Sentry: reports when something breaks</li>
          <li>Discord: private notices to us about what changed on the site, with the name of who changed it</li>
          <li>Google Fonts: the site&apos;s lettering, which your browser loads from Google</li>
        </LegalList>
      </LegalSection>

      <LegalSection title="In your browser">
        <p>
          Signing in uses cookies from Clerk. The site also remembers small things, such as which staff view you had
          open. There are no advertising or tracking cookies.
        </p>
      </LegalSection>

      <LegalSection title="Having it removed">
        <p>
          You can delete your songs, partners and teams yourself, except where a floor trial still needs them. To have the
          rest removed, your account included, or to be taken off a registration list,{" "}
          <LegalLink to="/feedback">write to us</LegalLink> and leave your email address. We keep records of payments for
          as long as we need them for our accounts.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

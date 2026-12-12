import { Link } from "react-router-dom";
import HelpLayout from "@/components/help/HelpLayout";
import { HelpSection, HelpSubheading } from "@/components/help/HelpSection";

const PARTNER = {
  id: "partners-roster",
  eyebrow: "06a",
  title: "Partner",
};

const TEAM = {
  id: "teams",
  eyebrow: "06b",
  title: "Team",
};

const MANAGED = {
  id: "managed-partnerships",
  eyebrow: "06c",
  title: "Managed partnership",
};

export default function HelpPartnersPage() {
  return (
    <HelpLayout topicId="partners">
      <div className="space-y-12">
        <p className="text-sm text-foreground/75 leading-relaxed">
          DeejayTools uses three different ways to describe who is dancing. They all live on{" "}
          <Link to="/my-profile" className="text-primary underline underline-offset-2">My Profile</Link>.
        </p>

        <HelpSection section={PARTNER}>
          <p>
            A <strong className="text-foreground">partner</strong> is a person on your roster — first
            name, last name, their role as <strong className="text-foreground">leader</strong> or{" "}
            <strong className="text-foreground">follower</strong>, and an optional email. When you upload
            a song, you link it to one partner. On My Profile, the add-partner form says{" "}
            <strong className="text-foreground">Your role will be the opposite</strong> of the role you
            set for them: if they are a follower, you are treated as the leader for that song, and vice
            versa.
          </p>
          <p>
            Partners do not need their own DeejayTools account for you to upload on their behalf.
            If you give your partner the email they use on DeejayTools, your songs with them show up
            in their <strong className="text-foreground">My Content</strong> too — they can submit
            them to events and check in with them, so only one of you needs to upload. If they make
            an account later with that email, the songs appear for them then. Only you can edit or
            delete a song you uploaded.
          </p>
          <HelpSubheading>Removing a partner</HelpSubheading>
          <p>On My Profile, deleting a partner may show:</p>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              &ldquo;This partner has an active check-in and cannot be deleted. Complete or withdraw the
              check-in first.&rdquo;
            </li>
            <li>
              &ldquo;This partner has check-in history. Their historical data will be preserved after
              deletion.&rdquo;
            </li>
            <li>
              &ldquo;This partner is linked to N song(s). Deleting will remove the partner from those
              songs.&rdquo;
            </li>
          </ul>
        </HelpSection>

        <HelpSection section={TEAM}>
          <p>
            A <strong className="text-foreground">team</strong> is a named group you create on My
            Profile. Teams are used when you upload through{" "}
            <Link to="/songs/add" className="text-primary underline underline-offset-2">Add a song → Teams, Cabaret, Other</Link>{" "}
            for the <strong className="text-foreground">Teams</strong> division only. Cabaret and Other
            use a free-text group name instead of a team picker.
          </p>
        </HelpSection>

        <HelpSection section={MANAGED}>
          <p>
            A <strong className="text-foreground">managed partnership</strong> is a leader and follower
            pair you upload on behalf of, where <strong className="text-foreground">you are neither
            dancer</strong>. Only you can see and manage these entries on My Profile. Use{" "}
            <strong className="text-foreground">Upload for a managed partnership</strong> on Add a song.
          </p>
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm">
            <strong className="text-foreground">Check-in:</strong> you can check in managed-partnership
            songs through the normal floor-trial form. The check-in is recorded against the managed
            partnership (leader &amp; follower names on the confirmation card and in the queue), not
            as your personal couple entry. Withdraw on the session page or My Content if you need to leave
            the queue.
          </p>
        </HelpSection>
      </div>
    </HelpLayout>
  );
}

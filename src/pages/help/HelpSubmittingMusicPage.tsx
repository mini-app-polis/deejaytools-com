import { Link } from "react-router-dom";
import HelpLayout from "@/components/help/HelpLayout";
import { HelpActionLink, HelpSection, HelpSubheading } from "@/components/help/HelpSection";

const SUBMITTING = {
  id: "submitting-music",
  eyebrow: "02a",
  title: "Submitting your music",
};

const CONFIRMING = {
  id: "confirming-music-on-file",
  eyebrow: "02b",
  title: "Confirming your music is on file",
};

export default function HelpSubmittingMusicPage() {
  return (
    <HelpLayout topicId="submitting-music">
      <div className="space-y-12">
        <HelpSection section={SUBMITTING}>
          <HelpSubheading>Accepted file types and size</HelpSubheading>
          <p>
            Upload <strong className="text-foreground">MP3, WAV, FLAC, or M4A</strong> — maximum{" "}
            <strong className="text-foreground">100 MB</strong>. The upload form shows this under the
            file picker: &ldquo;MP3, WAV, FLAC, or M4A — max 100 MB&rdquo;.
          </p>
          <p>
            DeejayTools checks what is <strong className="text-foreground">actually inside</strong>{" "}
            your file, not its name. Renaming a non-audio file to{" "}
            <code className="px-1 rounded bg-muted/30 text-foreground">.mp3</code> will not work — you
            will see: &ldquo;That file doesn&apos;t look like a supported audio format. Please upload an
            MP3, WAV, FLAC, or M4A.&rdquo;
          </p>

          <p>
            Every song is checked against the{" "}
            <Link to="/how-it-works/music-standard" className="text-primary underline underline-offset-2">
              music standard
            </Link>
            : format, loudness and peaks. A song that misses a rule is still accepted, and the check tells you what to
            change.
          </p>

          <HelpSubheading>Before you can upload</HelpSubheading>
          <p>
            Your name is required — it is captured when you sign up and you can change it on{" "}
            <Link to="/my-profile" className="text-primary underline underline-offset-2">My Profile</Link>.
            If it is missing, the upload still goes through, but your file won&apos;t be named after
            you.
          </p>
          <p>
            For <strong className="text-foreground">Upload for myself</strong>, the Upload button is
            disabled until you pick a partner. If your partner list is empty: &ldquo;You need a
            partner to upload. Add one on the My Profile page.&rdquo;
          </p>

          <HelpSubheading>Three upload modes</HelpSubheading>
          <p>
            On <Link to="/songs/add" className="text-primary underline underline-offset-2">Add a song</Link> you pick
            one of three cards at the top:
          </p>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong className="text-foreground">Upload for myself</strong> — you are one of the
              dancers. Pick a partner from your roster and a standard division.
            </li>
            <li>
              <strong className="text-foreground">Upload for a managed partnership</strong> — you upload
              on behalf of a leader/follower pair you manage, where you are neither dancer.
            </li>
            <li>
              <strong className="text-foreground">Teams, Cabaret, Other</strong> — for Teams, Cabaret,
              Exhibition, and other special divisions. <strong className="text-foreground">Teams</strong> and{" "}
              <strong className="text-foreground">Cabaret</strong> are absent from the standard division
              picker on &ldquo;Upload for myself&rdquo; (they live on this tab only).{" "}
              <strong className="text-foreground">Exhibition</strong> and{" "}
              <strong className="text-foreground">Other</strong> appear on both pickers. Choosing Other
              asks you to type your division, which names your file.
            </li>
          </ul>

          <HelpSubheading>Personal descriptor</HelpSubheading>
          <p>
            Optional, but useful when you upload several versions of the same routine. The form
            placeholder shows examples:{" "}
            <code className="px-1 rounded bg-muted/30 text-foreground">98%, -2%, v3, 2026-02-01</code>.
            Use whatever helps <em>you</em> tell versions apart — tempo tweak, mix date, practice take
            number. It becomes part of your song&apos;s file name (see below), which keeps only
            letters and numbers —{" "}
            <code className="px-1 rounded bg-muted/30 text-foreground">98%</code> becomes{" "}
            <code className="px-1 rounded bg-muted/30 text-foreground">98</code>,{" "}
            <code className="px-1 rounded bg-muted/30 text-foreground">-2%</code> becomes{" "}
            <code className="px-1 rounded bg-muted/30 text-foreground">2</code>, and{" "}
            <code className="px-1 rounded bg-muted/30 text-foreground">2026-02-01</code> becomes{" "}
            <code className="px-1 rounded bg-muted/30 text-foreground">20260201</code>.
          </p>

          <p>
            Before the event, upload the audio file for your routine. The file should contain{" "}
            <strong className="text-foreground">only</strong> your routine — no introduction music, no
            bow music, no buffer at the front. The deejay starts playback at{" "}
            <code className="px-1 rounded bg-muted/30 text-foreground">0:00</code>. If your existing file
            has bow music attached, please re-submit a clean version.
          </p>
          <HelpActionLink to="/songs/add">Submit a song →</HelpActionLink>

          <HelpSubheading>What happens after you upload</HelpSubheading>
          <p>
            DeejayTools then finishes your file in the background — you see the success message
            before it is done. It:
          </p>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong className="text-foreground">Renames the file</strong> to a standard pattern:
              leader and follower names, then division, season year, routine name, descriptor, and
              version — for example{" "}
              <code className="px-1 rounded bg-muted/30 text-foreground break-all">
                KaianoLevine_LibbyWooton_Classic_2026_MyRoutine_98_v01.mp3
              </code>
              . The <strong className="text-foreground">leader&apos;s name comes first</strong> in
              every division except <strong className="text-foreground">ProAm FollowerAm</strong>,
              where the amateur follower is listed first, based on the roles on your partner
              record.
            </li>
            <li>
              <strong className="text-foreground">Uses the season year, not the calendar year.</strong>{" "}
              Seasons run from October 1 to September 30, so a song uploaded from October onward
              carries the next year: one uploaded in October 2026 is labelled 2027. The year only
              appears in the Drive filename and folders; DeejayTools doesn&apos;t show it on your songs.
            </li>
            <li>
              <strong className="text-foreground">Labels the audio</strong> with your names,
              division, routine name, and season, so the deejay&apos;s player shows who is up.
            </li>
            <li>
              <strong className="text-foreground">Saves it to the deejay&apos;s Google Drive</strong>,
              and gives the event a copy once you submit the song to it. The file is shared with
              your email and, for partner uploads, your partner&apos;s email if you entered one on
              their partner record. Managed-partnership uploads are shared with you only.
            </li>
          </ul>
          <p>
            On <Link to="/my-content#songs" className="text-primary underline underline-offset-2">My Content → Songs</Link>{" "}
            you see the <strong className="text-foreground">processed filename</strong> (what the deejay
            works from) and, below it,{" "}
            <strong className="text-foreground">Uploaded: &lt;your original filename&gt;</strong> so you
            can match the song to the file you picked on your phone or laptop. The{" "}
            <strong className="text-foreground">Open in Google Drive</strong> button lets you preview
            playback in your own Drive — useful to confirm levels and that the right cut uploaded.
          </p>

          <HelpSubheading>Upload progress and retries</HelpSubheading>
          <p>While uploading, the bar moves through three stages:</p>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong className="text-foreground">Uploading…</strong> — sending your file, with how
              much has been sent so far.
            </li>
            <li>
              <strong className="text-foreground">Processing your file… this may take a moment</strong> —
              your file is being checked.
            </li>
            <li>
              <strong className="text-foreground">Saving…</strong> — finishing up before success.
            </li>
          </ul>
          <p>
            If your connection drops briefly, the upload retries on its own. If your sign-in expires
            partway through, you will see: &ldquo;Your session expired. Please sign in again and retry
            the upload.&rdquo; Sign in and start the upload again from the beginning.
          </p>
        </HelpSection>

        <HelpSection section={CONFIRMING}>
          <p>
            After you&apos;ve submitted, confirm the deejay actually has your file by checking{" "}
            <Link to="/my-content#songs" className="text-primary underline underline-offset-2">
              My Content → Songs
            </Link>{" "}
            — it lists every song you&apos;ve uploaded through this site under your account. If your
            routine doesn&apos;t appear there with a playable file, the deejay does not have it and you
            should re-upload before the floor trial starts.
          </p>
          <p>
            Some older routines brought over from our previous catalog appear in My Content without
            an audio file. They show a
            disabled <strong className="text-foreground">Legacy Song</strong> button with the tooltip
            &ldquo;This song was imported from the legacy catalog and has no uploaded audio file.&rdquo;
            These entries have no audio and cannot be used to check in.
          </p>
          <p>
            If a routine you submitted in a previous season isn&apos;t in My Content with a playable file,
            upload it again at{" "}
            <Link to="/songs/add" className="text-primary underline underline-offset-2">
              Add a song
            </Link>
            .
          </p>

          <HelpSubheading id="event-submission-required">
            Uploading is not the same as submitting to the event
          </HelpSubheading>
          <p>
            This is the step most people miss:{" "}
            <strong className="text-foreground">
              uploading a song does not enter it into the competition event
            </strong>
            . Before you can check in with a song at a floor trial, you must also add it to that event on{" "}
            <Link to="/event-submissions" className="text-primary underline underline-offset-2">
              Event submissions
            </Link>
            .
          </p>
          <p>
            Right after an upload, the <strong className="text-foreground">Song uploaded</strong> dialog
            lists every event open for submissions, the ones you&apos;re registered at first. Press{" "}
            <strong className="text-foreground">Submit to</strong> an event to add the song there in its
            own division when the event runs exactly that division. Otherwise, and always for a song in
            Other, the dialog asks you to choose the event&apos;s division first (and the rounds for Classic
            at The Open), then says in place whether it went in. Submit it to each event you&apos;re competing at, then close the dialog.
          </p>
          <p>
            If you skip this, check-in fails with: &ldquo;This song hasn&apos;t been submitted to this
            event. Add it to the event on My Content before checking in.&rdquo; That message is the
            single most common support question — if you see it, go submit the song to the event first,
            then return to the session page.
          </p>
          <p>
            Signed in, the event&apos;s page and each of its session pages tell you in red when you
            have nothing submitted to that event yet, with a{" "}
            <strong className="text-foreground">Submit a song</strong> link to its submission page. A
            song your partner submitted for the two of you counts. Once you have one in, the event&apos;s
            page lists <strong className="text-foreground">Your songs</strong> there by division, your
            partner&apos;s marked as theirs, with a link to add another; remove a song on its submission
            page.
          </p>
          <p>
            A partnership has one song per division at an event. Submit another song to a division where
            you already have one and you&apos;re asked whether to{" "}
            <strong className="text-foreground">Replace</strong> it, with both songs named: replacing takes
            the old one out and puts the new one in; <strong className="text-foreground">Cancel</strong>{" "}
            changes nothing. If your partner submitted the song that&apos;s there, only they can remove or
            replace it, and you&apos;re told so.
          </p>
        </HelpSection>
      </div>
    </HelpLayout>
  );
}

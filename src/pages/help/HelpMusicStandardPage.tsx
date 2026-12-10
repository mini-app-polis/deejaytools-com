import { Link } from "react-router-dom";
import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import HelpLayout from "@/components/help/HelpLayout";
import { HelpSection, HelpSubheading } from "@/components/help/HelpSection";
import { Skeleton } from "@/components/ui/skeleton";
import { EXPORT_TIP, fixLine, formatValue, targetText } from "@/lib/audioChecks";
import { appliesToText, asCheckRule, RULE_NOTES, ruleValue, type StandardRule } from "@/lib/musicStandard";
import type { ApiAudioStandard } from "@/schemas";

const STANDARD = { id: "the-standard", eyebrow: "03a", title: "The standard" };
const RULES = { id: "rules", eyebrow: "03b", title: "Each rule" };
const CHECKING = { id: "how-songs-are-checked", eyebrow: "03c", title: "How songs are checked" };

const LINK = "text-primary underline underline-offset-2";

function strong(text: string) {
  return <strong className="text-foreground">{text}</strong>;
}

/** The export the standard asks for: the best lossless settings, and what lossy files need. */
function BestExport({ standard }: { standard: ApiAudioStandard }) {
  const rate = ruleValue(standard, "sample_rate_lossless");
  const depth = ruleValue(standard, "bit_depth");
  const bitrate = ruleValue(standard, "bitrate");
  const lossless = standard.formats.filter((f) => f.kind === "lossless").map((f) => f.id.toUpperCase());
  const lossy = standard.formats.filter((f) => f.kind === "lossy").map((f) => f.id.toUpperCase());
  return (
    <>
      <p>
        Best: a {strong(lossless[0] ?? "lossless")} file
        {depth?.value != null && rate?.value != null && (
          <>
            {" "}
            at {strong(formatValue(depth.value, depth.unit))} and {strong(formatValue(rate.value, rate.unit))}
          </>
        )}
        , exported from your original project. {EXPORT_TIP}
      </p>
      {lossless.length > 1 && <p>Other lossless formats are accepted too: {lossless.slice(1).join(", ")}.</p>}
      {lossy.length > 0 && (
        <p>
          {lossy.join(" and ")} files are accepted
          {bitrate?.value != null && <> at {strong(formatValue(bitrate.value, bitrate.unit))} or higher</>}, but a
          lossless file is better.
        </p>
      )}
    </>
  );
}

function RuleEntry({ rule, standard }: { rule: StandardRule; standard: ApiAudioStandard }) {
  const notes = RULE_NOTES[rule.id];
  const checkRule = asCheckRule(rule);
  const meet = fixLine(checkRule);
  return (
    <li className="rounded-lg border p-4">
      <h3 className="text-base font-medium text-foreground">{rule.label}</h3>
      <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[8rem_1fr]">
        <dt className="text-muted-foreground">Target</dt>
        <dd className="text-foreground tabular-nums">{targetText(checkRule)}</dd>
        <dt className="text-muted-foreground">Checked on</dt>
        <dd>{appliesToText(rule, standard)}</dd>
        {notes && (
          <>
            <dt className="text-muted-foreground">Why it matters</dt>
            <dd>{notes.why}</dd>
            <dt className="text-muted-foreground">How it is measured</dt>
            <dd>{notes.measured}</dd>
          </>
        )}
        {meet && (
          <>
            <dt className="text-muted-foreground">How to meet it</dt>
            <dd>{meet}</dd>
          </>
        )}
      </dl>
    </li>
  );
}

/**
 * The competition music standard, published as soon as it is defined. Built
 * from the standard the API serves, so a new version of the standard file
 * changes this page; RULE_NOTES says why each rule matters.
 */
export default function HelpMusicStandardPage() {
  const query = useEndpointQuery(endpoints.audioChecks.standard);
  const standard = query.data;

  return (
    <HelpLayout topicId="music-standard">
      <div className="space-y-12">
        {query.isLoading && (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-32 w-full" />
          </div>
        )}
        {query.isError && !standard && (
          <p role="alert" className="text-sm text-destructive">
            The music standard couldn&apos;t be loaded. Please try again.
          </p>
        )}
        {standard && (
          <>
            <HelpSection section={STANDARD}>
              <p>
                This is the {strong(standard.name)}, version {strong(standard.version)}. Every song uploaded to
                DeejayTools is checked against it, and you can check a song yourself on{" "}
                <Link to="/check-song" className={LINK}>
                  Check a song
                </Link>{" "}
                before you upload it.
              </p>
              <p>
                A song that misses a rule is still accepted: the check flags it and tells you what to change, so the
                DJ can play every routine the way it was meant to sound.
              </p>
              <HelpSubheading>What to export</HelpSubheading>
              <BestExport standard={standard} />
            </HelpSection>

            <HelpSection section={RULES}>
              <ul className="space-y-4">
                {standard.rules.map((rule) => (
                  <RuleEntry key={rule.id} rule={rule} standard={standard} />
                ))}
              </ul>
            </HelpSection>

            <HelpSection section={CHECKING}>
              <p>
                Songs you upload are checked shortly after they arrive. The result is on each song in{" "}
                <Link to="/my-content" className={LINK}>
                  My Content
                </Link>
                , with what to change for each flag.
              </p>
              <p>
                On{" "}
                <Link to="/check-song" className={LINK}>
                  Check a song
                </Link>{" "}
                you can check a file before uploading it, or check a song by a Spotify link, an ISRC or a direct link to
                an audio file. A link gets the AI check only: the rules above need the file itself.
              </p>
              <p>
                Songs are also sent to SH Labs for an AI music check. Its result is shown to you for information only and
                never affects your song.
              </p>
            </HelpSection>
          </>
        )}
      </div>
    </HelpLayout>
  );
}

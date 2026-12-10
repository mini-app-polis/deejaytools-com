import { CircleAlert, CircleCheck, CircleHelp } from "lucide-react";
import {
  aiClassLabel,
  aiVerdict,
  classLikelihoods,
  EXPORT_TIP,
  fixLine,
  MUSIC_GUIDE_URL,
  measuredText,
  percent,
  targetText,
} from "@/lib/audioChecks";
import { cn } from "@/lib/utils";
import type { ApiAudioCheck, ApiAudioCheckAi, ApiAudioCheckRule } from "@/schemas";

/** A rule's status in words, for screen readers; the icon shows it. */
const STATUS: Record<"pass" | "flag", string> = {
  pass: "Meets",
  flag: "Check",
};

const MEETS = "text-emerald-700 dark:text-emerald-400";
const CHECK = "text-amber-700 dark:text-amber-400";

function StatusIcon({ status }: { status: ApiAudioCheckRule["status"] }) {
  const props = { className: "size-5 shrink-0", "aria-hidden": true } as const;
  if (status === "pass") return <CircleCheck {...props} className={cn(props.className, MEETS)} />;
  if (status === "flag") return <CircleAlert {...props} className={cn(props.className, CHECK)} />;
  return <CircleHelp {...props} className={cn(props.className, "text-muted-foreground")} />;
}

/** SH Labs' verdict, each part only when it gave one. */
function AiVerdict({ response }: { response: ApiAudioCheckAi["response"] }) {
  // SH Labs puts its verdict under `result`; aiVerdict reads the top level too, should it not.
  const r = aiVerdict(response);
  const prediction = typeof r.prediction === "string" && r.prediction.trim() ? r.prediction : null;
  const probability = percent(r.probability_ai_generated);
  const confidence = percent(r.confidence_score);
  const scores = [
    probability ? `AI probability ${probability}` : null,
    confidence ? `confidence ${confidence}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const spectral = classLikelihoods(r.spectral_probabilities);
  const temporal = classLikelihoods(r.temporal_probabilities);
  const aiType =
    typeof r.most_likely_ai_type === "string" && r.most_likely_ai_type.trim() ? r.most_likely_ai_type : null;
  const label = prediction ? aiClassLabel(prediction) : null;
  return (
    <div className="space-y-1 text-muted-foreground">
      <p>
        {label ? (
          <>
            <span className="font-medium text-foreground">{label}</span>
            {label !== prediction && ` (SH Labs: ${prediction})`}
          </>
        ) : (
          "No prediction"
        )}
      </p>
      {scores && <p>{scores}</p>}
      {spectral && <p>Spectral (how it sounds): {spectral}</p>}
      {temporal && (
        <p>
          Temporal (how it moves over time): {temporal}. Counts for less of the final score: about 30%,
          SubmitHub says.
        </p>
      )}
      {aiType && <p>Most likely AI type: {aiType}</p>}
    </div>
  );
}

function AiDetection({ ai }: { ai: ApiAudioCheckAi }) {
  let text: string | null = null;
  if (ai.status === "opted_out") {
    text = "Not checked: you chose not to send this file.";
  } else if (ai.status === "not_asked") {
    text = "Not checked.";
  } else if (ai.status === "not_configured") {
    text = "Not checked yet.";
  } else if (ai.status === "error") {
    text = "The AI check could not be completed.";
  }
  return (
    <section aria-label="AI detection" className="mt-4 border-t pt-4 text-sm">
      <h4 className="font-medium">AI detection (SH Labs)</h4>
      {ai.status === "checked" ? (
        <AiVerdict response={ai.response} />
      ) : (
        <p className="text-muted-foreground">{text}</p>
      )}
      <p className="text-xs text-muted-foreground">
        Shown for information, as SH Labs reports it. It never affects your song.
      </p>
    </section>
  );
}

function RuleRow({ rule, rules }: { rule: ApiAudioCheckRule; rules: readonly ApiAudioCheckRule[] }) {
  const flagged = rule.status === "flag";
  const fix = flagged ? fixLine(rule, rules) : null;
  return (
    <li className="py-2.5">
      <div className="flex items-center gap-3">
        <StatusIcon status={rule.status} />
        <span className="font-medium">{rule.label}</span>
        {/* An unmeasured rule's value already says so. */}
        {rule.status !== "unmeasured" && (
          <span className="sr-only">{STATUS[rule.status]}</span>
        )}
        <span
          className={cn(
            "ml-auto text-right font-medium tabular-nums",
            flagged ? CHECK : rule.status === "unmeasured" && "text-muted-foreground"
          )}
        >
          {measuredText(rule)}
        </span>
      </div>
      <div className="ml-8 text-xs text-muted-foreground">
        Target: {targetText(rule)}
      </div>
      {fix && <div className="ml-8 mt-1 text-sm">{fix}</div>}
    </li>
  );
}

/**
 * One file's audio check against the music standard: each rule with what was
 * measured and whether it meets it, then a summary and what to change. Flags
 * are advice. Presentational only; the caller fetches the check.
 */
export default function AudioCheckResults({
  check,
  guideUrl = MUSIC_GUIDE_URL,
  fromLink = false,
}: {
  check: ApiAudioCheck;
  guideUrl?: string | null;
  /** A song given as a link: only SH Labs checked it, so there are no rules to show. */
  fromLink?: boolean;
}) {
  if (fromLink) {
    return (
      <div role="region" aria-label="Audio check" className="text-sm">
        <p className="text-muted-foreground">
          The music standard checks need the file itself: check the file to see its format, sample rate,
          loudness and the rest.
        </p>
        {check.ai && <AiDetection ai={check.ai} />}
      </div>
    );
  }
  if (check.status === "pending") {
    return (
      <div role="region" aria-label="Audio check">
        <p className="text-sm text-muted-foreground">
          Not checked yet. Songs are checked shortly after they are uploaded.
        </p>
      </div>
    );
  }
  if (check.status === "error") {
    return (
      <div role="region" aria-label="Audio check">
        <p className="text-sm">This file could not be checked.</p>
        {check.ai && <AiDetection ai={check.ai} />}
      </div>
    );
  }
  const flagged = check.rules.filter((r) => r.status === "flag");
  return (
    <div role="region" aria-label="Audio check" className="text-sm">
      <ul className="divide-y">
        {check.rules.map((rule) => (
          <RuleRow key={rule.rule_id} rule={rule} rules={check.rules} />
        ))}
      </ul>

      <div className="mt-2 border-t pt-4">
        <p
          className={cn(
            "flex items-center gap-2 text-base font-semibold",
            flagged.length === 0 ? MEETS : CHECK
          )}
        >
          {flagged.length === 0 ? (
            <CircleCheck className="size-5 shrink-0" aria-hidden />
          ) : (
            <CircleAlert className="size-5 shrink-0" aria-hidden />
          )}
          {flagged.length === 0
            ? "Meets the music standard."
            : `${flagged.length} ${flagged.length === 1 ? "thing" : "things"} to check against the music standard.`}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Flags are advice: your song is accepted either way. Standard {check.standard_version}.
        </p>
      </div>

      {flagged.length > 0 && (
        <p className="mt-4">
          {EXPORT_TIP}
          {guideUrl && (
            <>
              {" "}
              <a href={guideUrl} className="underline">
                Read the music standard
              </a>
              .
            </>
          )}
        </p>
      )}
      {check.ai && <AiDetection ai={check.ai} />}
    </div>
  );
}

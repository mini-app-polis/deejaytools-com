import { CircleAlert, CircleCheck, CircleHelp } from "lucide-react";
import {
  EXPORT_TIP,
  fixLine,
  formatGain,
  formatValue,
  loudnessAdjustment,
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

function AiDetection({ ai }: { ai: ApiAudioCheckAi }) {
  let text: string;
  if (ai.status === "checked") {
    // SH Labs puts its verdict under `result`; read the top level too, should it not.
    const top = ai.response ?? {};
    const nested = top.result;
    const r: Record<string, unknown> =
      nested !== null && typeof nested === "object" && !Array.isArray(nested)
        ? (nested as Record<string, unknown>)
        : top;
    const prediction = typeof r.prediction === "string" ? r.prediction : null;
    const probability = percent(r.probability_ai_generated);
    const confidence = percent(r.confidence_score);
    text = [
      prediction ?? "No prediction",
      probability ? `AI probability ${probability}` : null,
      confidence ? `confidence ${confidence}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  } else if (ai.status === "opted_out") {
    text = "Not checked: you chose not to send this file.";
  } else if (ai.status === "not_asked") {
    text = "Not checked.";
  } else if (ai.status === "not_configured") {
    text = "Not checked yet.";
  } else {
    text = "The AI check could not be completed.";
  }
  return (
    <section aria-label="AI detection" className="mt-4 border-t pt-4 text-sm">
      <h4 className="font-medium">AI detection (SH Labs)</h4>
      <p className="text-muted-foreground">{text}</p>
      <p className="text-xs text-muted-foreground">
        Shown for information, as SH Labs reports it. It never affects your song.
      </p>
    </section>
  );
}

function RuleRow({ rule }: { rule: ApiAudioCheckRule }) {
  const flagged = rule.status === "flag";
  const fix = flagged ? fixLine(rule) : null;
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
 * measured and whether it meets it, then a summary, the whole-song gain change
 * when loudness is off and what it would give, and what to change. Flags are
 * advice. Presentational only; the caller fetches the check.
 */
export default function AudioCheckResults({
  check,
  guideUrl = MUSIC_GUIDE_URL,
}: {
  check: ApiAudioCheck;
  guideUrl?: string | null;
}) {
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
  const adjustment = loudnessAdjustment(check.rules);
  return (
    <div role="region" aria-label="Audio check" className="text-sm">
      <ul className="divide-y">
        {check.rules.map((rule) => (
          <RuleRow key={rule.rule_id} rule={rule} />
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

      {adjustment && (
        <section aria-label="Loudness adjustment" className="mt-4">
          <p className="font-medium">
            Suggested gain change: <span className="tabular-nums">{formatGain(adjustment.gainDb)}</span>
          </p>
          <div className="mt-2 rounded-lg border bg-muted/40 p-3">
            <p className="text-xs text-muted-foreground">After that change</p>
            <dl className="mt-1 grid grid-cols-3 gap-2">
              {adjustment.projected.map((p) => (
                <div key={p.label} className="flex flex-col-reverse">
                  <dt className="text-xs text-muted-foreground">{p.label}</dt>
                  <dd className={cn("text-xl font-semibold tabular-nums", p.meets ? MEETS : CHECK)}>
                    {formatValue(p.value, null)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      )}

      {flagged.length > 0 && (
        <p className="mt-4">
          {EXPORT_TIP}
          {guideUrl && (
            <>
              {" "}
              <a href={guideUrl} className="underline">
                Read the music guide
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

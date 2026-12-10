import { Badge } from "@/components/ui/badge";
import {
  EXPORT_TIP,
  fixLine,
  MUSIC_GUIDE_URL,
  measuredText,
  percent,
  targetText,
} from "@/lib/audioChecks";
import type { ApiAudioCheck, ApiAudioCheckAi } from "@/schemas";

const STATUS: Record<"pass" | "flag" | "unmeasured", string> = {
  pass: "Meets",
  flag: "Check",
  unmeasured: "Not measured",
};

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
    <section aria-label="AI detection" className="mt-4 text-sm">
      <h4 className="font-medium">AI detection (SH Labs)</h4>
      <p className="text-muted-foreground">{text}</p>
      <p className="text-xs text-muted-foreground">
        Shown for information, as SH Labs reports it. It never affects your song.
      </p>
    </section>
  );
}

/**
 * One file's audio check against the music standard: each rule with its
 * target, what was measured, whether it meets it, and what to change.
 * Presentational only; the caller fetches the check.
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
  return (
    <div role="region" aria-label="Audio check">
      <p className="text-sm font-medium">
        {flagged.length === 0
          ? "Meets the music standard."
          : `${flagged.length} ${flagged.length === 1 ? "thing" : "things"} to check against the music standard.`}
      </p>
      <p className="text-xs text-muted-foreground">
        Flags are advice: your song is accepted either way. Standard{" "}
        {check.standard_version}.
      </p>
      <ul className="mt-3 space-y-2">
        {check.rules.map((rule) => (
          <li key={rule.rule_id} className="text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{rule.label}</span>
              <Badge
                variant={
                  rule.status === "flag"
                    ? "destructive"
                    : rule.status === "pass"
                      ? "secondary"
                      : "outline"
                }
              >
                {STATUS[rule.status]}
              </Badge>
            </div>
            <div className="text-muted-foreground">
              Target: {targetText(rule)} · Yours: {measuredText(rule)}
            </div>
            {rule.status === "flag" && fixLine(rule) && (
              <div>{fixLine(rule)}</div>
            )}
          </li>
        ))}
      </ul>
      {flagged.length > 0 && (
        <p className="mt-3 text-sm">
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

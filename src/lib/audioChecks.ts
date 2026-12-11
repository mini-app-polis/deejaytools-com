/**
 * Wording and formatting for audio check results (api-deejaytools ADR-0019).
 *
 * fixLine says, for one flagged rule, what a dancer changes in their export.
 * The rule ids are the API's (its standard file), so a rule without a line
 * here shows none. Numbers come from the rules themselves, never from here,
 * so a new season's standard changes the wording with it.
 */
import type { ApiAudioCheckRule } from "@/schemas";

/** Where the music standard is published (its help page); null hides the link. */
export const MUSIC_GUIDE_URL: string | null = "/how-it-works/music-standard";

/** The one export tip every fix line leans on. */
export const EXPORT_TIP =
  "Export again from your original project with these settings rather than converting the file you have: converting can't bring back quality that is already gone.";

/** The rule's target value in its unit, or a fallback when it has none. */
function target(rule: ApiAudioCheckRule, fallback: string): string {
  return rule.value === null ? fallback : formatValue(rule.value, rule.unit);
}

/** A rule's measured number, or null when it has none. */
function measuredNumber(rule: ApiAudioCheckRule | undefined): number | null {
  return typeof rule?.measured === "number" ? rule.measured : null;
}

/** The rules that move with the whole song's level, as the API names them. */
const LEVEL_RULES = ["true_peak", "max_short_term_loudness"];

/**
 * For a song too loud overall: the integrated loudness to turn it down to. The
 * integrated target, lowered as far as true peak and the loudest section
 * need to meet their limits once moved by the same amount, then rounded
 * down to 0.1 so the stated level really clears. Null when the song is not
 * too loud, a number is missing, or the level would fall below the target
 * window (then each flag keeps its own advice).
 */
function levelToTurnTo(rules: readonly ApiAudioCheckRule[]): number | null {
  const loudness = rules.find((r) => r.rule_id === "integrated_loudness");
  const integrated = measuredNumber(loudness);
  if (loudness?.status !== "flag" || integrated === null || loudness.value === null) return null;
  if (integrated <= loudness.value) return null;
  let level = loudness.value;
  for (const r of rules) {
    if (!LEVEL_RULES.includes(r.rule_id)) continue;
    const measured = measuredNumber(r);
    if (r.check !== "at_most" || measured === null || r.value === null) return null;
    // The API's comparison: measured + (level - integrated) <= limit.
    level = Math.min(level, r.value - (measured - integrated));
  }
  // Down to 0.1, with a hair of slack for floating point on an exact tenth.
  level = Math.floor(level * 10 + 1e-9) / 10;
  return level >= loudness.value - (loudness.tolerance ?? 0) ? level : null;
}

/** levelToTurnTo, in the integrated loudness rule's unit, or null. */
function levelText(rules: readonly ApiAudioCheckRule[]): string | null {
  const level = levelToTurnTo(rules);
  const unit = rules.find((r) => r.rule_id === "integrated_loudness")?.unit ?? null;
  return level === null ? null : formatValue(level, unit);
}

/**
 * Whether the loudest section stands out: its gap above the integrated
 * loudness is wider than the standard allows (the short-term limit less the
 * quietest on-target loudness). True when the numbers to tell are missing.
 */
function loudestSectionStandsOut(rule: ApiAudioCheckRule, rules: readonly ApiAudioCheckRule[]): boolean {
  const loudness = rules.find((r) => r.rule_id === "integrated_loudness");
  const integrated = measuredNumber(loudness);
  const measured = measuredNumber(rule);
  if (!loudness || loudness.value === null || integrated === null || measured === null || rule.value === null) {
    return true;
  }
  return measured - integrated > rule.value - (loudness.value - (loudness.tolerance ?? 0));
}

/**
 * What to change for a flagged rule, or null when there is no advice.
 * `rules` is the whole check: true peak and the loudest section read the
 * integrated loudness from it.
 */
export function fixLine(rule: ApiAudioCheckRule, rules: readonly ApiAudioCheckRule[] = []): string | null {
  switch (rule.rule_id) {
    case "format":
      return "Export as a WAV file. AIFF and FLAC work too, as do MP3 and AAC (.m4a) at a high bitrate.";
    case "extension":
      return "The file's name says one format but it holds another. Export it again in the format you meant, rather than renaming it.";
    case "sample_rate_lossless":
    case "sample_rate_lossy":
      return `Set the sample rate to ${target(rule, "the target")} in your project and export settings.`;
    case "bit_depth":
      return `Set the bit depth to ${target(rule, "the target")} in your export settings.`;
    case "bitrate":
      return `Export at ${target(rule, "the target bitrate")} or higher, or as a WAV. Without the original project, get a better copy of the song instead: a WAV, or a download at ${target(rule, "the target bitrate")} or higher, from where you bought it. Re-encoding a low-bitrate file at a higher bitrate doesn't help.`;
    case "integrated_loudness": {
      const level = levelText(rules) ?? target(rule, "the target");
      if (typeof rule.measured === "number" && rule.value !== null) {
        const gap = `${trim(Math.abs(rule.measured - rule.value), 1)} dB`;
        return rule.measured > rule.value
          ? `Too loud overall, by about ${gap}: turn the whole song down until it measures ${level}.`
          : `Too quiet overall, by about ${gap}: turn the whole song up until it measures ${level}, with a limiter at the end so the peaks stay within the true peak target.`;
      }
      return `Turn the whole song up or down until it measures ${level}.`;
    }
    case "true_peak": {
      const turnTo = levelText(rules);
      if (turnTo !== null) {
        return `This clears once the whole song measures ${turnTo}: turning it down brings the peaks down with it.`;
      }
      return `Put a true-peak limiter last on your master, with its ceiling at ${target(rule, "the target")}.`;
    }
    case "max_short_term_loudness": {
      const turnTo = levelText(rules);
      if (turnTo !== null) {
        return `This clears once the whole song measures ${turnTo}: no section stands out, so turning it down brings this down too.`;
      }
      if (!loudestSectionStandsOut(rule, rules)) {
        return `No section stands out from the rest: the song is loud overall. Turning it down within the target loudness brings this under ${target(rule, "the target")}.`;
      }
      return `Your loudest section stands out from the rest. Bring it down so no part measures over ${target(rule, "the target")}, keeping the whole song at the target loudness.`;
    }
    default:
      return null;
  }
}

function trim(n: number, digits: number): string {
  return Number(n.toFixed(digits)).toString();
}

/** A value in its unit, in the units people read: kHz, kbps. */
export function formatValue(value: number, unit: string | null): string {
  switch (unit) {
    case "Hz":
      return `${trim(value / 1000, 1)} kHz`;
    case "bps":
      return `${trim(value / 1000, 0)} kbps`;
    case "bit":
      return `${trim(value, 0)}-bit`;
    case null:
      return trim(value, 1);
    default:
      return `${trim(value, 1)} ${unit}`;
  }
}

/** What the standard asks of a rule, ready to show. */
export function targetText(rule: ApiAudioCheckRule): string {
  if (rule.check === "known_format") return "A supported format";
  if (rule.check === "extension_matches") return "Matches the file's format";
  if (rule.value === null) return "";
  const value = formatValue(rule.value, rule.unit);
  switch (rule.check) {
    case "at_least":
      return `At least ${value}`;
    case "at_most":
      return `At most ${value}`;
    case "within":
      return rule.tolerance === null
        ? value
        : `${value} ± ${trim(rule.tolerance, 1)}`;
    default:
      return value;
  }
}

/** What the file measured for a rule, ready to show. */
export function measuredText(rule: ApiAudioCheckRule): string {
  if (rule.measured === null) return "Not measured";
  if (typeof rule.measured === "string") {
    return rule.check === "extension_matches"
      ? `.${rule.measured}`
      : rule.measured.toUpperCase();
  }
  return formatValue(rule.measured, rule.unit);
}

/** A percentage SH Labs gave, as a whole number, or null. */
export function percent(value: unknown): string | null {
  return typeof value === "number" && Number.isFinite(value)
    ? `${Math.round(value)}%`
    : null;
}

/**
 * SH Labs' verdict: its answer's `result`, or the answer itself should the
 * verdict not be nested.
 */
export function aiVerdict(response: Record<string, unknown> | null): Record<string, unknown> {
  const top = response ?? {};
  const nested = top.result;
  return nested !== null && typeof nested === "object" && !Array.isArray(nested)
    ? (nested as Record<string, unknown>)
    : top;
}

/**
 * SH Labs' prediction in plain words, along SubmitHub's three classes
 * (human, hybrid, AI). A prediction it doesn't recognise is shown as given.
 */
export function aiClassLabel(prediction: string): string {
  if (/human/i.test(prediction)) return "Human-made";
  if (/process|hybrid|modif/i.test(prediction)) return "Hybrid: AI-generated, then processed";
  if (/\bai\b/i.test(prediction)) return "AI-generated";
  return prediction;
}

/** SH Labs' classes, in the order shown. */
const AI_CLASSES = [
  ["human", "human"],
  ["processed_ai", "processed AI"],
  ["pure_ai", "pure AI"],
] as const;

/** A class's chance in plain words. */
export function likelihood(pct: number): "likely" | "could be" | "unlikely" {
  if (pct >= 50) return "likely";
  if (pct >= 20) return "could be";
  return "unlikely";
}

/**
 * One of SH Labs' per-class results (spectral or temporal) in plain words,
 * such as "likely human (92%) · unlikely processed AI (5%) · unlikely pure
 * AI (3%)", or null when it gave none. Read as percentages, or as fractions
 * when every value is at most 1.
 */
export function classLikelihoods(value: unknown): string | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const known = AI_CLASSES.flatMap(([key, label]) => {
    const n = v[key];
    return typeof n === "number" && Number.isFinite(n) ? [{ label, n }] : [];
  });
  if (known.length === 0) return null;
  const scale = known.every(({ n }) => n <= 1) ? 100 : 1;
  return known
    .map(({ label, n }) => `${likelihood(n * scale)} ${label} (${Math.round(n * scale)}%)`)
    .join(" · ");
}

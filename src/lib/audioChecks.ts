/**
 * Wording and formatting for audio check results (api-deejaytools ADR-0019).
 *
 * fixLine says, for one flagged rule, what a dancer changes in their export.
 * The rule ids are the API's (its standard file), so a rule without a line
 * here shows none. Numbers come from the rule itself, never from here, so a
 * new season's standard changes the wording with it.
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

/** What to change for a flagged rule, or null when there is no advice. */
export function fixLine(rule: ApiAudioCheckRule): string | null {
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
      return `Export at ${target(rule, "the target bitrate")} or higher, or as a WAV. Re-encoding a low-bitrate file at a higher bitrate doesn't help.`;
    case "integrated_loudness": {
      const level = target(rule, "the target");
      if (typeof rule.measured === "number" && rule.value !== null) {
        const gap = `${trim(Math.abs(rule.measured - rule.value), 1)} dB`;
        return rule.measured > rule.value
          ? `Too loud overall, by about ${gap}: turn the whole song down until it measures ${level}.`
          : `Too quiet overall, by about ${gap}: turn the whole song up until it measures ${level}, with a limiter at the end so the peaks stay within the true peak target.`;
      }
      return `Turn the whole song up or down until it measures ${level}.`;
    }
    case "true_peak":
      return `Put a true-peak limiter last on your master, with its ceiling at ${target(rule, "the target")}.`;
    case "max_short_term_loudness":
      return `Your loudest section stands out from the rest. Bring it down so no part measures over ${target(rule, "the target")}, keeping the whole song at the target loudness.`;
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

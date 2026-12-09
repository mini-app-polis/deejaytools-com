/**
 * Wording and formatting for audio check results (api-deejaytools ADR-0019).
 *
 * FIX_LINES are placeholders until the music director's dancer-facing
 * wording arrives; each says what to change for one rule. The rule ids are
 * the API's (its standard file), so a rule without a line here shows none.
 */
import type { ApiAudioCheckRule } from "@/schemas";

/** Where the music guide lives, once published; null hides the link. */
export const MUSIC_GUIDE_URL: string | null = null;

/** The one export tip every fix line leans on. */
export const EXPORT_TIP =
  "Export again from your original project rather than converting the file you have.";

export const FIX_LINES: Record<string, string> = {
  format: "Use an MP3, AAC (.m4a), WAV, AIFF or FLAC file.",
  extension: "Save the file with the extension of its real format.",
  sample_rate_lossless: "Export at 48 kHz.",
  sample_rate_lossy: "Export at 48 kHz.",
  bit_depth: "Export at 24-bit.",
  bitrate: "Export at 256 kbps or higher.",
  integrated_loudness: "Adjust the overall level to the target loudness.",
  true_peak: "Lower the peaks, for example with a limiter set to -1 dBTP.",
  max_short_term_loudness: "Bring down the loudest section.",
};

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

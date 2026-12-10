/**
 * Wording and formatting for audio check results (api-deejaytools ADR-0019).
 *
 * fixLine says, for one flagged rule, what a dancer changes in their export.
 * The rule ids are the API's (its standard file), so a rule without a line
 * here shows none. Numbers come from the rule itself, never from here, so a
 * new season's standard changes the wording with it.
 */
import type { ApiAudioCheckRule } from "@/schemas";

/** Where the music guide lives, once published; null hides the link. */
export const MUSIC_GUIDE_URL: string | null = null;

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
        return rule.measured > rule.value
          ? `Too loud overall: turn the whole song down until it measures ${level}.`
          : `Too quiet overall: turn the whole song up until it measures ${level}, with a limiter at the end so the peaks stay within the true peak target.`;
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

/** One loudness measure after a suggested gain change, and whether it then meets its rule. */
export interface ProjectedLoudness {
  label: string;
  value: number;
  meets: boolean;
}

/** The whole-song gain change that brings integrated loudness to its target, and what follows from it. */
export interface LoudnessAdjustment {
  gainDb: number;
  projected: ProjectedLoudness[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function meets(rule: ApiAudioCheckRule, value: number): boolean {
  if (rule.value === null) return true;
  switch (rule.check) {
    case "at_most":
      return value <= rule.value;
    case "at_least":
      return value >= rule.value;
    case "within":
      return Math.abs(value - rule.value) <= (rule.tolerance ?? 0);
    default:
      return value === rule.value;
  }
}

/**
 * When integrated loudness is flagged, the gain change that brings it to its
 * target, and where integrated loudness, true peak and maximum short-term
 * loudness would then measure: a plain gain moves all three by the same
 * amount. Null when loudness meets the standard or was not measured. The
 * targets are the rules' own, so a new season's standard changes it with it.
 */
export function loudnessAdjustment(rules: readonly ApiAudioCheckRule[]): LoudnessAdjustment | null {
  const byId = new Map(rules.map((r) => [r.rule_id, r]));
  const loudness = byId.get("integrated_loudness");
  if (!loudness || loudness.status !== "flag") return null;
  if (typeof loudness.measured !== "number" || loudness.value === null) return null;
  const gainDb = round1(loudness.value - loudness.measured);
  const projected: ProjectedLoudness[] = [
    { label: "LUFS-I", value: loudness.value, meets: true },
  ];
  for (const [id, label] of [
    ["true_peak", "dBTP"],
    ["max_short_term_loudness", "LUFS-S max"],
  ] as const) {
    const rule = byId.get(id);
    if (!rule || typeof rule.measured !== "number") continue;
    const value = round1(rule.measured + gainDb);
    projected.push({ label, value, meets: meets(rule, value) });
  }
  return { gainDb, projected };
}

/** A gain change in dB with its sign: "+2.5 dB", "-3.6 dB". */
export function formatGain(db: number): string {
  const text = trim(db, 1);
  return `${db > 0 ? "+" : ""}${text} dB`;
}

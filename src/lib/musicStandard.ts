/**
 * What each rule of the music standard means for a dancer, for the Music
 * standard page. The rules and their targets come from the API
 * (GET /v1/audio-checks/standard), so a new version of the standard changes
 * the page; this says why each rule matters and how it is measured, keyed
 * by rule id. A rule without an entry here is still listed, with its target.
 */
import type { ApiAudioCheckRule, ApiAudioStandard } from "@/schemas";

export type StandardRule = ApiAudioStandard["rules"][number];

export interface RuleNotes {
  /** Why the rule matters on the floor. */
  why: string;
  /** How the check measures it. */
  measured: string;
}

export const RULE_NOTES: Record<string, RuleNotes> = {
  format: {
    why: "DJ software plays these formats reliably at every event. Other formats may not open, or may play differently from how you heard them.",
    measured: "Read from what is inside the file, not from its name.",
  },
  extension: {
    why: "DJ software decides how to read a file from its extension. A file named .mp3 that holds other audio can fail to play or lose its title and artist.",
    measured: "The format found inside the file is compared with the file's extension.",
  },
  sample_rate_lossless: {
    why: "One sample rate for every song keeps playback consistent. A file at another rate is converted as it plays.",
    measured: "Read from the file's header.",
  },
  sample_rate_lossy: {
    why: "One sample rate for every song keeps playback consistent. A file at another rate is converted as it plays.",
    measured: "Read from the file's header.",
  },
  bit_depth: {
    why: "A higher bit depth keeps detail and headroom when the level is adjusted, without adding noise.",
    measured: "Read from the file's header. Only lossless files (WAV, AIFF, FLAC) have a bit depth.",
  },
  bitrate: {
    why: "Low-bitrate MP3 and AAC files sound thin and smeared on a large sound system.",
    measured: "The file's average bitrate. Only lossy files (MP3, AAC) are checked.",
  },
  integrated_loudness: {
    why: "Songs at the same overall loudness let the DJ play every routine at one level, so no routine sounds louder or quieter than another.",
    measured: "Integrated loudness over the whole song, per ITU-R BS.1770 and EBU R128, in LUFS.",
  },
  true_peak: {
    why: "Peaks above the ceiling clip when the file is converted or played back, which sounds like distortion.",
    measured: "The highest true (oversampled) peak in the song, in dBTP.",
  },
  max_short_term_loudness: {
    why: "Keeps any one section from jumping out above the rest of the song.",
    measured: "The loudest three-second stretch of the song, in LUFS.",
  },
};

/** Which files a rule applies to, in words. */
export function appliesToText(rule: StandardRule, standard: ApiAudioStandard): string {
  if (rule.applies_to === "all") return "Every file";
  const names = standard.formats
    .filter((f) => f.kind === rule.applies_to)
    .map((f) => f.id.toUpperCase())
    .join(", ");
  const kind = rule.applies_to === "lossless" ? "Lossless files" : "Lossy files";
  return names ? `${kind} (${names})` : kind;
}

/** A standard rule in the shape a check's rule has, unmeasured, for the shared wording helpers. */
export function asCheckRule(rule: StandardRule): ApiAudioCheckRule {
  return {
    rule_id: rule.id,
    label: rule.label,
    status: "unmeasured",
    severity: "flag",
    check: rule.check,
    measured: null,
    value: rule.value,
    tolerance: rule.tolerance,
    unit: rule.unit,
  };
}

/** The target of the rule with this id, or null when the standard has no such rule. */
export function ruleValue(standard: ApiAudioStandard, id: string): StandardRule | null {
  return standard.rules.find((r) => r.id === id) ?? null;
}

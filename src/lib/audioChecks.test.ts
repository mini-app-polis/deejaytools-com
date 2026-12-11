import { describe, expect, it } from "vitest";
import type { ApiAudioCheckRule } from "@/schemas";
import {
  aiClassLabel,
  aiVerdict,
  classLikelihoods,
  fixLine,
  formatValue,
  likelihood,
  measuredText,
  percent,
  targetText,
} from "./audioChecks";

function rule(over: Partial<ApiAudioCheckRule>): ApiAudioCheckRule {
  return {
    rule_id: "r",
    label: "R",
    status: "pass",
    severity: "flag",
    check: "equals",
    measured: null,
    value: null,
    tolerance: null,
    unit: null,
    ...over,
  };
}

describe("formatValue", () => {
  it.each([
    [48000, "Hz", "48 kHz"],
    [44100, "Hz", "44.1 kHz"],
    [256000, "bps", "256 kbps"],
    [320668, "bps", "321 kbps"],
    [24, "bit", "24-bit"],
    [-16.04, "LUFS", "-16 LUFS"],
    [-1.25, "dBTP", "-1.3 dBTP"],
    [3.14159, null, "3.1"],
  ] as const)("%s %s is %s", (value, unit, text) => {
    expect(formatValue(value, unit)).toBe(text);
  });
});

describe("targetText", () => {
  it.each([
    [{ check: "equals", value: 48000, unit: "Hz" }, "48 kHz"],
    [{ check: "at_least", value: 256000, unit: "bps" }, "At least 256 kbps"],
    [{ check: "at_most", value: -1, unit: "dBTP" }, "At most -1 dBTP"],
    [{ check: "within", value: -16, tolerance: 1, unit: "LUFS" }, "-16 LUFS ± 1"],
    [{ check: "known_format" }, "A supported format"],
    [{ check: "extension_matches" }, "Matches the file's format"],
    [{ check: "equals" }, ""],
  ] as const)("%o reads %s", (over, text) => {
    expect(targetText(rule(over as Partial<ApiAudioCheckRule>))).toBe(text);
  });
});

describe("measuredText", () => {
  it("names a format in capitals and an extension with its dot", () => {
    expect(measuredText(rule({ check: "known_format", measured: "flac" }))).toBe("FLAC");
    expect(measuredText(rule({ check: "extension_matches", measured: "mp3" }))).toBe(".mp3");
  });

  it("formats a number in its unit, and says when nothing was measured", () => {
    expect(measuredText(rule({ measured: 44100, unit: "Hz" }))).toBe("44.1 kHz");
    expect(measuredText(rule({ measured: null }))).toBe("Not measured");
  });
});

describe("percent", () => {
  it("rounds a number and ignores anything else", () => {
    expect(percent(84.6)).toBe("85%");
    expect(percent("85")).toBeNull();
    expect(percent(Number.NaN)).toBeNull();
    expect(percent(undefined)).toBeNull();
  });
});

describe("fixLine", () => {
  it("takes its numbers from the rule's target", () => {
    expect(fixLine(rule({ rule_id: "sample_rate_lossless", value: 48000, unit: "Hz" }))).toBe(
      "Set the sample rate to 48 kHz in your project and export settings."
    );
    expect(fixLine(rule({ rule_id: "bit_depth", value: 24, unit: "bit" }))).toBe(
      "Set the bit depth to 24-bit in your export settings."
    );
    expect(fixLine(rule({ rule_id: "bitrate", value: 256000, unit: "bps" }))).toMatch(
      /^Export at 256 kbps or higher/
    );
    expect(fixLine(rule({ rule_id: "bitrate", value: 256000, unit: "bps" }))).toMatch(
      /get a better copy of the song instead: a WAV, or a download at 256 kbps or higher/
    );
    expect(fixLine(rule({ rule_id: "true_peak", value: -1, unit: "dBTP" }))).toMatch(
      /ceiling at -1 dBTP\.$/
    );
    expect(fixLine(rule({ rule_id: "max_short_term_loudness", value: -10, unit: "LUFS" }))).toMatch(
      /over -10 LUFS/
    );
  });

  it("says which way to move the overall loudness", () => {
    const loudness = { rule_id: "integrated_loudness", value: -16, tolerance: 1, unit: "LUFS" };
    expect(fixLine(rule({ ...loudness, measured: -9.4 }))).toMatch(/^Too loud overall, by about 6.6 dB: turn the whole song down until it measures -16 LUFS\./);
    expect(fixLine(rule({ ...loudness, measured: -21 }))).toMatch(/^Too quiet overall, by about 5 dB: turn the whole song up/);
    expect(fixLine(rule({ ...loudness, measured: null }))).toBe(
      "Turn the whole song up or down until it measures -16 LUFS."
    );
  });

  it("covers format and extension, and gives nothing for a rule it doesn't know", () => {
    expect(fixLine(rule({ rule_id: "format" }))).toMatch(/^Export as a WAV file/);
    expect(fixLine(rule({ rule_id: "extension" }))).toMatch(/rather than renaming it/);
    expect(fixLine(rule({ rule_id: "bit_depth" }))).toBe(
      "Set the bit depth to the target in your export settings."
    );
    expect(fixLine(rule({ rule_id: "channels" }))).toBeNull();
  });
});

// The standard's loudness rules, as the API sends them for a flagged song.
function loudnessRules(m: { integrated: number; truePeak: number; maxShortTerm: number }): ApiAudioCheckRule[] {
  const flag = (measured: number, ok: boolean) => ({ measured, status: ok ? ("pass" as const) : ("flag" as const) });
  return [
    rule({
      rule_id: "integrated_loudness",
      check: "within",
      value: -16,
      tolerance: 1,
      unit: "LUFS",
      ...flag(m.integrated, Math.abs(m.integrated + 16) <= 1),
    }),
    rule({ rule_id: "true_peak", check: "at_most", value: -1, unit: "dBTP", ...flag(m.truePeak, m.truePeak <= -1) }),
    rule({
      rule_id: "max_short_term_loudness",
      check: "at_most",
      value: -10,
      unit: "LUFS",
      ...flag(m.maxShortTerm, m.maxShortTerm <= -10),
    }),
  ];
}

function lineFor(rules: ApiAudioCheckRule[], id: string): string | null {
  return fixLine(rules.find((r) => r.rule_id === id)!, rules);
}

describe("fixLine, with the loudness on target", () => {
  it("names the level that clears true peak and the loudest section (a real MP3)", () => {
    // 147 kbps, -9.6 LUFS-I, +2.1 dBTP, -3.5 LUFS max short-term. At -16 the
    // loudest section would be -9.9, still over -10: at -16.1 it is -10 and
    // true peak -4.4, both within, and still inside the target window.
    const rules = loudnessRules({ integrated: -9.6, truePeak: 2.1, maxShortTerm: -3.5 });
    expect(lineFor(rules, "integrated_loudness")).toBe(
      "Too loud overall, by about 6.4 dB: turn the whole song down until it measures -16.1 LUFS."
    );
    expect(lineFor(rules, "true_peak")).toBe(
      "This clears once the whole song measures -16.1 LUFS: turning it down brings the peaks down with it."
    );
    expect(lineFor(rules, "max_short_term_loudness")).toBe(
      "This clears once the whole song measures -16.1 LUFS: no section stands out, so turning it down brings this down too."
    );
  });

  it("names the target itself when it already clears both", () => {
    const rules = loudnessRules({ integrated: -12, truePeak: -0.5, maxShortTerm: -8 });
    expect(lineFor(rules, "integrated_loudness")).toMatch(/until it measures -16 LUFS\.$/);
    expect(lineFor(rules, "true_peak")).toMatch(/^This clears once the whole song measures -16 LUFS/);
  });

  it("names a level lower in the window when the loudest section needs it", () => {
    const rules = loudnessRules({ integrated: -9.6, truePeak: 2.1, maxShortTerm: -3.1 });
    expect(lineFor(rules, "integrated_loudness")).toMatch(/until it measures -16.5 LUFS\.$/);
    expect(lineFor(rules, "max_short_term_loudness")).toMatch(/^This clears once the whole song measures -16.5 LUFS/);
  });

  it("keeps each flag's own advice, and the target, when the level would fall below the window", () => {
    // True peak would need -17.6 LUFS, below -16 ± 1.
    const rules = loudnessRules({ integrated: -9.6, truePeak: 7, maxShortTerm: -3.5 });
    expect(lineFor(rules, "integrated_loudness")).toMatch(/until it measures -16 LUFS\.$/);
    expect(lineFor(rules, "true_peak")).toMatch(/^Put a true-peak limiter last/);
    expect(lineFor(rules, "max_short_term_loudness")).not.toMatch(/^This clears/);
  });

  it("says a section stands out only when its gap is wider than the standard allows", () => {
    const outlier = loudnessRules({ integrated: -9.6, truePeak: 2.1, maxShortTerm: -1.5 });
    expect(lineFor(outlier, "max_short_term_loudness")).toMatch(/^Your loudest section stands out from the rest/);
    expect(lineFor(outlier, "true_peak")).toMatch(/^Put a true-peak limiter last/);

    const loudOverall = loudnessRules({ integrated: -15.2, truePeak: -2, maxShortTerm: -9.5 });
    expect(lineFor(loudOverall, "max_short_term_loudness")).toBe(
      "No section stands out from the rest: the song is loud overall. Turning it down within the target loudness brings this under -10 LUFS."
    );
  });

  it("keeps the advice of a too-quiet song: turning it up makes peaks louder", () => {
    const rules = loudnessRules({ integrated: -22, truePeak: 0, maxShortTerm: -8 });
    expect(lineFor(rules, "integrated_loudness")).toMatch(/until it measures -16 LUFS, with a limiter/);
    expect(lineFor(rules, "true_peak")).toMatch(/^Put a true-peak limiter last/);
    expect(lineFor(rules, "max_short_term_loudness")).toMatch(/stands out from the rest/);
  });
});

describe("SH Labs' verdict", () => {
  it("reads the verdict under result, or the answer itself", () => {
    expect(aiVerdict({ result: { prediction: "Human Made" }, version: "v4.3" })).toEqual({ prediction: "Human Made" });
    expect(aiVerdict({ prediction: "Pure AI" })).toEqual({ prediction: "Pure AI" });
    expect(aiVerdict(null)).toEqual({});
  });

  it.each([
    ["Human Made", "Human-made"],
    ["Processed AI", "Hybrid: AI-generated, then processed"],
    ["Pure AI Generated", "AI-generated"],
    ["Something new", "Something new"],
  ])("names %s plainly", (prediction, label) => {
    expect(aiClassLabel(prediction)).toBe(label);
  });

  it("puts a chance in plain words", () => {
    expect(likelihood(92)).toBe("likely");
    expect(likelihood(35)).toBe("could be");
    expect(likelihood(4)).toBe("unlikely");
  });

  it("reads each class's result as percentages or as fractions", () => {
    expect(classLikelihoods({ human: 92.1, processed_ai: 30, pure_ai: 2 })).toBe(
      "likely human (92%) · could be processed AI (30%) · unlikely pure AI (2%)"
    );
    expect(classLikelihoods({ human: 0.1, processed_ai: 0.05, pure_ai: 0.85 })).toBe(
      "unlikely human (10%) · unlikely processed AI (5%) · likely pure AI (85%)"
    );
    expect(classLikelihoods({ human: "high" })).toBeNull();
    expect(classLikelihoods(undefined)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import type { ApiAudioCheckRule } from "@/schemas";
import { fixLine, formatValue, measuredText, percent, targetText } from "./audioChecks";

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

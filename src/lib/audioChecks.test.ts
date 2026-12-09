import { describe, expect, it } from "vitest";
import type { ApiAudioCheckRule } from "@/schemas";
import { formatValue, measuredText, percent, targetText } from "./audioChecks";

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

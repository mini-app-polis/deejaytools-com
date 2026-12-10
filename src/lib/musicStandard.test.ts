import { describe, expect, it } from "vitest";
import { makeStandard } from "@/test/audioStandard";
import { fixLine, targetText } from "./audioChecks";
import { appliesToText, asCheckRule, RULE_NOTES, ruleValue } from "./musicStandard";

const standard = makeStandard();
const rule = (id: string) => ruleValue(standard, id)!;

describe("musicStandard", () => {
  it("names the files each rule is checked on from the standard's formats", () => {
    expect(appliesToText(rule("integrated_loudness"), standard)).toBe("Every file");
    expect(appliesToText(rule("bit_depth"), standard)).toBe("Lossless files (WAV, AIFF, FLAC)");
    expect(appliesToText(rule("bitrate"), standard)).toBe("Lossy files (MP3, AAC)");
  });

  it("reads a standard rule's target with the same wording as a check's", () => {
    expect(targetText(asCheckRule(rule("integrated_loudness")))).toBe("-16 LUFS ± 1");
    expect(targetText(asCheckRule(rule("bitrate")))).toBe("At least 256 kbps");
    expect(fixLine(asCheckRule(rule("integrated_loudness")))).toBe(
      "Turn the whole song up or down until it measures -16 LUFS."
    );
  });

  it("explains every rule in the current standard", () => {
    for (const r of standard.rules) expect(RULE_NOTES[r.id]).toBeDefined();
  });

  it("is null for a rule the standard does not have", () => {
    expect(ruleValue(standard, "channels")).toBeNull();
  });
});

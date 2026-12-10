// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EXPORT_TIP } from "@/lib/audioChecks";
import {
  type ApiAudioCheck,
  type ApiAudioCheckRule,
  ApiAudioCheckSchema,
} from "@/schemas";
import AudioCheckResults from "./AudioCheckResults";

function rule(over: Partial<ApiAudioCheckRule> & { rule_id: string }): ApiAudioCheckRule {
  return {
    label: over.rule_id,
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

const PASSING: ApiAudioCheckRule[] = [
  rule({ rule_id: "format", label: "File format", check: "known_format", measured: "wav" }),
  rule({ rule_id: "extension", label: "File extension", check: "extension_matches", measured: "wav" }),
  rule({ rule_id: "sample_rate_lossless", label: "Sample rate", measured: 48000, value: 48000, unit: "Hz" }),
  rule({ rule_id: "bit_depth", label: "Bit depth", measured: 24, value: 24, unit: "bit" }),
  rule({
    rule_id: "integrated_loudness",
    label: "Integrated loudness",
    check: "within",
    measured: -16.2,
    value: -16,
    tolerance: 1,
    unit: "LUFS",
  }),
  rule({ rule_id: "true_peak", label: "True peak", check: "at_most", measured: -1.4, value: -1, unit: "dBTP" }),
];

function check(over: Partial<ApiAudioCheck> = {}): ApiAudioCheck {
  // Parsed, so every fixture is a shape the API could send.
  return ApiAudioCheckSchema.parse({
    status: "checked",
    checked_at: 1700000000000,
    error: null,
    standard_version: "2027.1",
    format_id: "wav",
    flagged: 0,
    rules: PASSING,
    measurements: { codec: "pcm_s24le" },
    ai: {
      status: "checked",
      response: {
        result: {
          prediction: "Human Made",
          probability_ai_generated: 3.4,
          confidence_score: 91.2,
        },
        version: "v4.3",
      },
      error: null,
    },
    ...over,
  });
}

function item(label: string): HTMLElement {
  const li = screen.getByText(label).closest("li");
  if (!li) throw new Error(`no row for ${label}`);
  return li;
}

describe("AudioCheckResults", () => {
  it("shows every rule meeting the standard, with its target and the file's value", () => {
    render(<AudioCheckResults check={check()} />);

    expect(screen.getByText("Meets the music standard.")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(PASSING.length);
    const rate = within(item("Sample rate"));
    expect(rate.getByText("Meets")).toBeTruthy();
    expect(rate.getByText("Target: 48 kHz")).toBeTruthy();
    expect(rate.getByText("48 kHz")).toBeTruthy();
    const loudness = within(item("Integrated loudness"));
    expect(loudness.getByText("Target: -16 LUFS ± 1")).toBeTruthy();
    expect(loudness.getByText("-16.2 LUFS")).toBeTruthy();
    const peak = within(item("True peak"));
    expect(peak.getByText("Target: At most -1 dBTP")).toBeTruthy();
    expect(peak.getByText("-1.4 dBTP")).toBeTruthy();
    const extension = within(item("File extension"));
    expect(extension.getByText("Target: Matches the file's format")).toBeTruthy();
    expect(extension.getByText(".wav")).toBeTruthy();
    expect(screen.queryByText(EXPORT_TIP)).toBeNull();
    expect(screen.getByText(/Standard 2027\.1/)).toBeTruthy();
  });

  it("flags what misses the standard and says what to change", () => {
    const rules = PASSING.map((r) =>
      r.rule_id === "bit_depth"
        ? { ...r, status: "flag" as const, measured: 16 }
        : r.rule_id === "true_peak"
          ? { ...r, status: "flag" as const, measured: 0.3 }
          : r
    );
    render(
      <AudioCheckResults
        check={check({ rules, flagged: 2 })}
        guideUrl="https://example.test/guide"
      />
    );

    expect(screen.getByText("2 things to check against the music standard.")).toBeTruthy();
    const depth = within(item("Bit depth"));
    expect(depth.getByText("Check")).toBeTruthy();
    expect(depth.getByText("Target: 24-bit")).toBeTruthy();
    expect(depth.getByText("16-bit")).toBeTruthy();
    expect(depth.getByText("Set the bit depth to 24-bit in your export settings.")).toBeTruthy();
    expect(within(item("True peak")).getByText(/true-peak limiter/)).toBeTruthy();
    expect(within(item("Sample rate")).queryByText(/Set the sample rate/)).toBeNull();
    expect(screen.getByText(/Export again from your original project/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Read the music standard" }).getAttribute("href")
    ).toBe("https://example.test/guide");
    expect(screen.getByText(/your song is accepted either way/)).toBeTruthy();
  });

  it("shows only the AI result for a song given as a link", () => {
    const rules = PASSING.map((r) => ({ ...r, status: "unmeasured" as const, measured: null }));
    render(<AudioCheckResults check={check({ rules, flagged: 0 })} fromLink />);

    expect(screen.getByText(/The music standard checks need the file itself/)).toBeTruthy();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    expect(screen.queryByText(/music standard\.$/)).toBeNull();
    expect(within(screen.getByLabelText("AI detection")).getByText(/Human Made/)).toBeTruthy();
  });

  it("says when there is one thing to check, and leaves out the guide link without one", () => {
    const rules = PASSING.map((r) =>
      r.rule_id === "true_peak" ? { ...r, status: "flag" as const } : r
    );
    render(<AudioCheckResults check={check({ rules, flagged: 1 })} guideUrl={null} />);

    expect(screen.getByText("1 thing to check against the music standard.")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows a value that could not be measured as such", () => {
    const rules = PASSING.map((r) =>
      r.rule_id === "bit_depth" ? { ...r, status: "unmeasured" as const, measured: null } : r
    );
    render(<AudioCheckResults check={check({ rules })} />);

    const depth = within(item("Bit depth"));
    expect(depth.getAllByText("Not measured")).toHaveLength(1);
    expect(depth.getByText("Target: 24-bit")).toBeTruthy();
  });

  it("says a file that could not be checked could not be checked", () => {
    render(
      <AudioCheckResults
        check={check({ status: "error", error: "download failed", rules: [], flagged: 0 })}
      />
    );

    expect(screen.getByText("This file could not be checked.")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByText("download failed")).toBeNull();
  });

  it("says a song not checked yet will be", () => {
    render(
      <AudioCheckResults
        check={check({ status: "pending", checked_at: null, rules: [], ai: null })}
      />
    );

    expect(screen.getByText(/Not checked yet/)).toBeTruthy();
    expect(screen.queryByLabelText("AI detection")).toBeNull();
  });

  it("shows SH Labs' result as information", () => {
    render(<AudioCheckResults check={check()} />);

    const ai = within(screen.getByLabelText("AI detection"));
    expect(ai.getByText("Human-made")).toBeTruthy();
    expect(ai.getByText(/\(SH Labs: Human Made\)/)).toBeTruthy();
    expect(ai.getByText("AI probability 3% · confidence 91%")).toBeTruthy();
    expect(ai.queryByText(/Spectral/)).toBeNull();
    expect(ai.getByText(/never affects your song/)).toBeTruthy();
  });

  it("shows SH Labs' spectral and temporal results per class, and the likely AI type", () => {
    const response = {
      result: {
        prediction: "Processed AI",
        probability_ai_generated: 71.6,
        confidence_score: 64,
        spectral_probabilities: { human: 12, processed_ai: 66, pure_ai: 22 },
        temporal_probabilities: { human: 40, processed_ai: 45, pure_ai: 15 },
        most_likely_ai_type: "Suno",
      },
      version: "v4.3",
    };
    render(<AudioCheckResults check={check({ ai: { status: "checked", response, error: null } })} />);

    const ai = within(screen.getByLabelText("AI detection"));
    expect(ai.getByText("Hybrid: AI-generated, then processed")).toBeTruthy();
    expect(ai.getByText("AI probability 72% · confidence 64%")).toBeTruthy();
    expect(
      ai.getByText(
        "Spectral (how it sounds): unlikely human (12%) · likely processed AI (66%) · could be pure AI (22%)"
      )
    ).toBeTruthy();
    expect(ai.getByText(/^Temporal \(how it moves over time\): could be human \(40%\)/)).toBeTruthy();
    expect(ai.getByText(/about 30%, SubmitHub says/)).toBeTruthy();
    expect(ai.getByText("Most likely AI type: Suno")).toBeTruthy();
  });

  it("names the level a loud MP3 is turned down to, at which true peak and the loudest section clear", () => {
    // A real file: MP3 at 147 kbps, -9.6 LUFS-I, +2.1 dBTP, -3.5 LUFS max short-term.
    const rules: ApiAudioCheckRule[] = [
      rule({ rule_id: "bitrate", label: "Bitrate", check: "at_least", status: "flag", measured: 147000, value: 256000, unit: "bps" }),
      rule({ rule_id: "integrated_loudness", label: "Integrated loudness", check: "within", status: "flag", measured: -9.6, value: -16, tolerance: 1, unit: "LUFS" }),
      rule({ rule_id: "true_peak", label: "True peak", check: "at_most", status: "flag", measured: 2.1, value: -1, unit: "dBTP" }),
      rule({ rule_id: "max_short_term_loudness", label: "Maximum short-term loudness", check: "at_most", status: "flag", measured: -3.5, value: -10, unit: "LUFS" }),
    ];
    render(<AudioCheckResults check={check({ rules, flagged: 4, format_id: "mp3" })} />);

    expect(
      within(item("Integrated loudness")).getByText(/Too loud overall, by about 6.4 dB: .* until it measures -16.1 LUFS\./)
    ).toBeTruthy();
    expect(within(item("True peak")).getByText(/clears once the whole song measures -16.1 LUFS/)).toBeTruthy();
    expect(within(item("True peak")).queryByText(/limiter/)).toBeNull();
    const loudest = within(item("Maximum short-term loudness"));
    expect(loudest.getByText(/clears once the whole song measures -16.1 LUFS/)).toBeTruthy();
    expect(loudest.queryByText(/stands out from the rest\./)).toBeNull();
    expect(within(item("Bitrate")).getByText(/get a better copy of the song/)).toBeTruthy();
  });

  it.each([
    [
      "at the top level",
      { prediction: "Pure AI Generated", probability_ai_generated: 95.2, confidence_score: 92.3 },
      "AI probability 95% · confidence 92%",
    ],
    ["with no verdict", { result: {} }, "No prediction"],
  ])("reads SH Labs' answer %s", (_, response, text) => {
    render(
      <AudioCheckResults check={check({ ai: { status: "checked", response, error: null } })} />
    );

    expect(within(screen.getByLabelText("AI detection")).getByText(text)).toBeTruthy();
  });

  it.each([
    ["opted_out", "Not checked: you chose not to send this file."],
    ["not_asked", "Not checked."],
    ["not_configured", "Not checked yet."],
    ["error", "The AI check could not be completed."],
  ] as const)("explains an AI result of %s", (status, text) => {
    render(
      <AudioCheckResults check={check({ ai: { status, response: null, error: null } })} />
    );

    expect(within(screen.getByLabelText("AI detection")).getByText(text)).toBeTruthy();
  });
});

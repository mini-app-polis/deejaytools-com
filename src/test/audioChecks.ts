import { type ApiAudioCheck, ApiAudioCheckSchema } from "@/schemas";

/** A song's audio check as the API sends it: one rule, true peak, flagged. */
export function makeCheck(over: Partial<ApiAudioCheck> = {}): ApiAudioCheck {
  return ApiAudioCheckSchema.parse({
    status: "checked",
    checked_at: 1700000000000,
    error: null,
    standard_version: "2027.1",
    format_id: "mp3",
    flagged: 1,
    rules: [
      {
        rule_id: "true_peak",
        label: "True peak",
        status: "flag",
        severity: "flag",
        check: "at_most",
        measured: 0.2,
        value: -1,
        tolerance: null,
        unit: "dBTP",
      },
    ],
    measurements: {},
    ai: null,
    ...over,
  });
}

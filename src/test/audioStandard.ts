import { type ApiAudioStandard, ApiAudioStandardSchema } from "@/schemas";

/** The music standard as GET /v1/audio-checks/standard sends it, at version 2027.1. */
export function makeStandard(over: Partial<ApiAudioStandard> = {}): ApiAudioStandard {
  const threshold = (id: string, label: string, applies_to: string, check: string, value: number, unit: string, tolerance: number | null = null) => ({
    id, label, applies_to, check, value, tolerance, unit,
  });
  return ApiAudioStandardSchema.parse({
    version: "2027.1",
    name: "Competition music standard, 2027 season",
    formats: [
      { id: "wav", kind: "lossless", extensions: ["wav"] },
      { id: "aiff", kind: "lossless", extensions: ["aiff", "aif"] },
      { id: "flac", kind: "lossless", extensions: ["flac"] },
      { id: "mp3", kind: "lossy", extensions: ["mp3"] },
      { id: "aac", kind: "lossy", extensions: ["m4a", "aac", "mp4"] },
    ],
    rules: [
      { id: "format", label: "File format", applies_to: "all", check: "known_format", value: null, tolerance: null, unit: null },
      { id: "extension", label: "File extension", applies_to: "all", check: "extension_matches", value: null, tolerance: null, unit: null },
      threshold("sample_rate_lossless", "Sample rate", "lossless", "equals", 48000, "Hz"),
      threshold("bit_depth", "Bit depth", "lossless", "equals", 24, "bit"),
      threshold("sample_rate_lossy", "Sample rate", "lossy", "equals", 48000, "Hz"),
      threshold("bitrate", "Bitrate", "lossy", "at_least", 256000, "bps"),
      threshold("integrated_loudness", "Integrated loudness", "all", "within", -16, "LUFS", 1),
      threshold("true_peak", "True peak", "all", "at_most", -1, "dBTP"),
      threshold("max_short_term_loudness", "Maximum short-term loudness", "all", "at_most", -10, "LUFS"),
    ],
    ...over,
  });
}

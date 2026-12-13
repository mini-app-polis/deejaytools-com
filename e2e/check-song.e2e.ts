import { e2eConfig } from "./env";
import { Api, expect, signIn, silentWav, test, toneWav } from "./fixtures";

/**
 * A dancer checks a song on Check a song: first a file, against the music
 * standard (twelve seconds of tones as an 8-bit 8 kHz WAV, which the
 * standard flags for its sample rate and bit depth), then a song given as a
 * link (an ISRC). The page has no AI opt-out, only a disclosure, with the
 * day's limit as the API is configured. The results link to the published
 * music standard. Neither is added to the dancer's songs.
 *
 * The file check is the run's one real SH Labs check, and must succeed:
 * every other upload in the suite opts out, and the link check's answer is
 * stood in for. SH Labs' refusals and failures are covered by mocked tests
 * (the API's SH Labs client tests, the site's AudioCheckResults tests), not
 * by real calls.
 */
let api: Api;

test.beforeAll(async () => {
  api = await Api.start();
});

test("check a song by file and by link without saving it", async ({ page }) => {
  const before = (await api.call<unknown[]>("GET", "/v1/songs")).length;
  await signIn(page, api.session.user.email);

  await test.step("reach the page from the navigation", async () => {
    await page.getByRole("link", { name: "Check a song", exact: true }).first().click();
    await expect(page).toHaveURL(/\/check-song$/);
    await expect(page.getByRole("heading", { name: "Check a song" })).toBeVisible();
  });

  await test.step("check a file", async () => {
    await expect(page.getByText(/Songs you check are sent to SH Labs for an AI check/)).toBeVisible();
    // The day's limit, as the API is configured: never a number of the page's own.
    const limits = await api.call<{ checks_per_day: number }>("GET", "/v1/audio-checks/limits");
    await expect(page.getByText(new RegExp(`You can check ${limits.checks_per_day} songs? a day\\.`))).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await page.getByLabel("Audio file").setInputFiles({
      name: "e2e-check.wav",
      mimeType: "audio/wav",
      buffer: toneWav(12),
    });
    await page.getByRole("button", { name: "Check song" }).click();

    const results = page.getByRole("region", { name: "Audio check" });
    await expect(results).toBeVisible({ timeout: 90_000 });
    await expect(page.getByRole("heading", { name: "e2e-check.wav" })).toBeVisible();
    await expect(results.getByText(/things? to check against the music standard\./)).toBeVisible();
    await expect(results.getByRole("listitem").filter({ hasText: "Sample rate" })).toContainText("Check");
    await expect(results.getByRole("listitem").filter({ hasText: "Bit depth" })).toContainText("Check");
    // SH Labs answered with a result: a probability and a confidence.
    await expect(page.getByLabel("AI detection")).toContainText(/AI probability \d+% · confidence \d+%/);
  });

  await test.step("the results link to the published music standard", async () => {
    await page.getByRole("link", { name: "Read the music standard" }).click();
    await expect(page).toHaveURL(/\/how-it-works\/music-standard$/);
    await expect(page.getByRole("heading", { level: 1, name: "The music standard" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 3, name: "Integrated loudness" })).toBeVisible();
    await page.goto("/check-song");
  });

  await test.step("check a song by its ISRC", async () => {
    // The API's answer is stood in for: the file check above is the run's
    // one real SH Labs check.
    await page.route(`${e2eConfig().apiUrl}/v1/audio-checks/link`, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            headers: {
              "Access-Control-Allow-Origin": route.request().headers()["origin"] ?? "*",
              "Access-Control-Allow-Credentials": "true",
            },
            json: { data: LINK_CHECK, meta: { version: "v1", count: 1, total: 1 } },
          })
        : route.fallback()
    );
    await page.getByRole("radio", { name: "Link" }).click();
    await page.getByLabel("Song link").fill("USRC17607839");
    await page.getByRole("button", { name: "Check song" }).click();

    await expect(page.getByRole("heading", { name: "USRC17607839" })).toBeVisible({ timeout: 60_000 });
    const results = page.getByRole("region", { name: "Audio check" });
    await expect(results.getByText(/The music standard checks need the file itself/)).toBeVisible();
    await expect(page.getByLabel("AI detection")).toBeVisible();
  });

  await test.step("nothing was saved", async () => {
    expect((await api.call<unknown[]>("GET", "/v1/songs")).length).toBe(before);
  });
});

/** A song given as a link, as the API answers it: SH Labs' result, and every rule unmeasured. */
const LINK_CHECK = {
  status: "checked",
  checked_at: 1_765_000_000_000,
  error: null,
  standard_version: "2027.1",
  format_id: null,
  flagged: 0,
  rules: [
    { rule_id: "integrated_loudness", label: "Integrated loudness", status: "unmeasured", severity: "flag", check: "within", measured: null, value: -16, tolerance: 1, unit: "LUFS" },
    { rule_id: "true_peak", label: "True peak", status: "unmeasured", severity: "flag", check: "at_most", measured: null, value: -1, tolerance: null, unit: "dBTP" },
  ],
  measurements: {},
  ai: {
    status: "checked",
    response: {
      result: {
        prediction: "Human Made",
        probability_ai_generated: 3.1,
        confidence_score: 90,
        spectral_probabilities: { human: 93, processed_ai: 5, pure_ai: 2 },
        temporal_probabilities: { human: 80, processed_ai: 15, pure_ai: 5 },
        most_likely_ai_type: null,
      },
      version: "v4.3",
    },
    error: null,
  },
  recheck_after: null,
  waveform_peaks: null,
  waveform_rms: null,
};

/**
 * The results of a loud MP3, with the API's answer stood in for: a real
 * file's measurements (147 kbps, -9.6 LUFS integrated, +2.1 dBTP true peak,
 * -3.5 LUFS loudest three seconds) and an SH Labs v4.3 verdict. Turned down
 * to -16.1 LUFS, inside the target window, the peaks and the loudest section
 * meet the standard, so the results name that level and say they clear
 * there rather than ask for a limiter.
 */
const LOUD_MP3 = {
  status: "checked",
  checked_at: 1_765_000_000_000,
  error: null,
  standard_version: "2027.1",
  format_id: "mp3",
  flagged: 4,
  rules: [
    { rule_id: "bitrate", label: "Bitrate", status: "flag", severity: "flag", check: "at_least", measured: 147000, value: 256000, tolerance: null, unit: "bps" },
    { rule_id: "integrated_loudness", label: "Integrated loudness", status: "flag", severity: "flag", check: "within", measured: -9.6, value: -16, tolerance: 1, unit: "LUFS" },
    { rule_id: "true_peak", label: "True peak", status: "flag", severity: "flag", check: "at_most", measured: 2.1, value: -1, tolerance: null, unit: "dBTP" },
    { rule_id: "max_short_term_loudness", label: "Maximum short-term loudness", status: "flag", severity: "flag", check: "at_most", measured: -3.5, value: -10, tolerance: null, unit: "LUFS" },
  ],
  measurements: {},
  ai: {
    status: "checked",
    response: {
      result: {
        prediction: "Human Made",
        probability_ai_generated: 4.2,
        confidence_score: 88,
        spectral_probabilities: { human: 91, processed_ai: 6, pure_ai: 3 },
        temporal_probabilities: { human: 70, processed_ai: 25, pure_ai: 5 },
        most_likely_ai_type: null,
      },
      version: "v4.3",
    },
    error: null,
  },
  recheck_after: null,
  waveform_peaks: null,
  waveform_rms: null,
};

test("check results name the level at which the flags clear, and SH Labs' result per class", async ({ page }) => {
  await signIn(page, api.session.user.email);
  await page.route(`${e2eConfig().apiUrl}/v1/audio-checks`, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          headers: {
            "Access-Control-Allow-Origin": route.request().headers()["origin"] ?? "*",
            "Access-Control-Allow-Credentials": "true",
          },
          json: { data: LOUD_MP3, meta: { version: "v1", count: 1, total: 1 } },
        })
      : route.fallback()
  );
  await page.goto("/check-song");
  await page.getByLabel("Audio file").setInputFiles({
    name: "e2e-loud.mp3",
    mimeType: "audio/mpeg",
    buffer: silentWav(8000),
  });
  await page.getByRole("button", { name: "Check song" }).click();

  const results = page.getByRole("region", { name: "Audio check" });
  await expect(results).toBeVisible({ timeout: 60_000 });
  const row = (label: string) => results.getByRole("listitem").filter({ hasText: label });
  await expect(row("Integrated loudness")).toContainText("Too loud overall, by about 6.4 dB");
  await expect(row("Integrated loudness")).toContainText("until it measures -16.1 LUFS.");
  await expect(row("True peak")).toContainText("clears once the whole song measures -16.1 LUFS");
  await expect(row("True peak")).not.toContainText("limiter");
  await expect(row("Maximum short-term loudness")).toContainText("clears once the whole song measures -16.1 LUFS");
  await expect(row("Bitrate")).toContainText("get a better copy of the song");

  const ai = page.getByLabel("AI detection");
  await expect(ai).toContainText("Human-made");
  await expect(ai).toContainText("AI probability 4% · confidence 88%");
  await expect(ai).toContainText("Spectral (how it sounds): likely human (91%)");
  await expect(ai).toContainText("about 30%, SubmitHub says");
});

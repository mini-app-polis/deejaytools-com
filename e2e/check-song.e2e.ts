import { Api, expect, signIn, silentWav, test } from "./fixtures";

/**
 * A dancer checks a song on Check a song: first a file, against the music
 * standard (a second of silence as an 8-bit 8 kHz WAV, which the standard
 * flags for its sample rate and bit depth), then a song given as a link (an
 * ISRC), which SH Labs alone checks. The page has no AI opt-out, only a
 * disclosure, with the day's limit as the API is configured. The results link to the published music standard. Neither is
 * added to the dancer's songs.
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
      buffer: silentWav(8000),
    });
    await page.getByRole("button", { name: "Check song" }).click();

    const results = page.getByRole("region", { name: "Audio check" });
    await expect(results).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("heading", { name: "e2e-check.wav" })).toBeVisible();
    await expect(results.getByText(/things? to check against the music standard\./)).toBeVisible();
    await expect(results.getByRole("listitem").filter({ hasText: "Sample rate" })).toContainText("Check");
    await expect(results.getByRole("listitem").filter({ hasText: "Bit depth" })).toContainText("Check");
    await expect(page.getByLabel("AI detection")).toBeVisible();
  });

  await test.step("the results link to the published music standard", async () => {
    await page.getByRole("link", { name: "Read the music standard" }).click();
    await expect(page).toHaveURL(/\/how-it-works\/music-standard$/);
    await expect(page.getByRole("heading", { level: 1, name: "The music standard" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 3, name: "Integrated loudness" })).toBeVisible();
    await page.goto("/check-song");
  });

  await test.step("check a song by its ISRC", async () => {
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

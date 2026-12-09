import { Api, expect, signIn, silentWav, test } from "./fixtures";

/**
 * A dancer checks a file against the music standard before uploading it, on
 * Check a song: they pick a file, opt out of the AI check, and read the
 * results. A second of silence as an 8-bit 8 kHz WAV, which the standard
 * flags for its sample rate and bit depth. Nothing is saved: the song list
 * is the same before and after.
 */
let api: Api;

test.beforeAll(async () => {
  api = await Api.start();
});

test("check a song against the music standard without saving it", async ({ page }) => {
  const before = (await api.call<unknown[]>("GET", "/v1/songs")).length;
  await signIn(page, api.session.user.email);

  await test.step("reach the page from the navigation", async () => {
    await page.getByRole("link", { name: "Check a song", exact: true }).first().click();
    await expect(page).toHaveURL(/\/check-song$/);
    await expect(page.getByRole("heading", { name: "Check a song" })).toBeVisible();
  });

  await test.step("check a file, opted out of the AI check", async () => {
    await page.getByLabel("Audio file").setInputFiles({
      name: "e2e-check.wav",
      mimeType: "audio/wav",
      buffer: silentWav(8000),
    });
    await page.getByRole("checkbox", { name: "Don't send this file to SH Labs" }).check();
    await page.getByRole("button", { name: "Check song" }).click();

    const results = page.getByRole("region", { name: "Audio check" });
    await expect(results).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("heading", { name: "e2e-check.wav" })).toBeVisible();
    await expect(results.getByText(/things? to check against the music standard\./)).toBeVisible();
    await expect(results.getByRole("listitem").filter({ hasText: "Sample rate" })).toContainText("Check");
    await expect(results.getByRole("listitem").filter({ hasText: "Bit depth" })).toContainText("Check");
    await expect(
      page.getByLabel("AI detection").getByText("Not checked: you chose not to send this file.")
    ).toBeVisible();
  });

  await test.step("nothing was saved", async () => {
    expect((await api.call<unknown[]>("GET", "/v1/songs")).length).toBe(before);
  });
});

import { describe, expect, it } from "vitest";
import app from "../pages/App.tsx?raw";
import html from "../../index.html?raw";
import robots from "../../public/robots.txt?raw";
import sitemap from "../../public/sitemap.xml?raw";

const SITE = "https://deejaytools.com";
const PUBLIC_FILES = Object.keys(import.meta.glob("../../public/**/*")).map((path) => path.replace("../../public", ""));
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[1]);

describe("what search engines and share previews are given", () => {
  it("names icons, a manifest and absolute share images that exist", () => {
    const images = all(html, /<meta (?:property="og:image"|name="twitter:image") content="([^"]+)"/g);
    expect(images).toHaveLength(2);
    for (const url of images) expect(url.startsWith(`${SITE}/`), url).toBe(true);
    const files = [
      ...images.map((url) => url.slice(SITE.length)),
      ...all(html, /<link rel="(?:icon|apple-touch-icon|manifest)"[^>]*href="([^"]+)"/g),
    ];
    for (const file of files) expect(PUBLIC_FILES).toContain(file);
    expect(html).toMatch(/<meta name="description" content="[^"]+"/);
  });

  it("lists only real routes in the sitemap robots.txt names", () => {
    expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`);
    const routes = all(app, /path="([^"]+)"/g).map((path) => `/${path.replace(/^\//, "")}`);
    const listed = all(sitemap, /<loc>([^<]+)<\/loc>/g).map((url) => url.slice(SITE.length));
    expect(listed.length).toBeGreaterThan(0);
    for (const path of listed) expect(routes).toContain(path);
  });
});

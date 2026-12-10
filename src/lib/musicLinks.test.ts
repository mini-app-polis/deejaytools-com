import { describe, expect, it } from "vitest";
import { LINK_MAX, musicLinkKind } from "./musicLinks";

const TRACK = "2JUDGXTQYGQZrVVUgq40Ke";

describe("musicLinkKind", () => {
  it.each([
    `https://open.spotify.com/track/${TRACK}`,
    `https://open.spotify.com/track/${TRACK}?si=abc`,
    `https://open.spotify.com/intl-de/track/${TRACK}`,
    `spotify:track:${TRACK}`,
  ])("reads %s as a Spotify track", (text) => {
    expect(musicLinkKind(text)).toBe("spotify");
  });

  it.each(["USRC17607839", "us-rc1-76-07839", "US RC1 76 07839"])("reads %s as an ISRC", (text) => {
    expect(musicLinkKind(text)).toBe("isrc");
  });

  it("reads any other web address as an audio URL", () => {
    expect(musicLinkKind("https://example.com/routine.mp3")).toBe("url");
  });

  it.each([
    "https://example.com/open.spotify.com/album/1DFixLWuPkv3KT3TnV35m3",
    "https://open.spotify.com.example.com/album/1DFixLWuPkv3KT3TnV35m3",
    "https://example.com/?next=open.spotify.com",
  ])("judges Spotify by the host, not the text: %s is an audio URL", (text) => {
    expect(musicLinkKind(text)).toBe("url");
  });

  it.each([
    "https://OPEN.SPOTIFY.COM/playlist/37i9dQZF1DXcBWIGoYBM5M",
    "https://play.spotify.com/album/1DFixLWuPkv3KT3TnV35m3",
    "https://spotify.com/",
  ])("refuses a Spotify page that is not a track: %s", (text) => {
    expect(musicLinkKind(text)).toBeNull();
  });

  it.each([
    "",
    "my song",
    "ftp://example.com/a.mp3",
    "https://open.spotify.com/album/1DFixLWuPkv3KT3TnV35m3",
    "USRC1760783",
    `https://example.com/${"a".repeat(LINK_MAX)}`,
  ])("refuses %s", (text) => {
    expect(musicLinkKind(text)).toBeNull();
  });
});

/**
 * A song given as a link on Check a song: a Spotify track, an ISRC or a
 * direct audio URL. Mirrors the API's reading (api-deejaytools
 * services/music_links.py), so the form refuses what the API would before
 * a check is spent; the API decides.
 */

/** The longest link the API takes, in characters. */
export const LINK_MAX = 2048;

export type MusicLinkKind = "spotify" | "isrc" | "url";

const SPOTIFY_ID = "([0-9A-Za-z]{22})";
const SPOTIFY_URL = new RegExp(
  `^https?://open\\.spotify\\.com/(?:intl-[a-z]{2}(?:-[a-z]{2})?/)?track/${SPOTIFY_ID}(?:[/?#].*)?$`,
  "i"
);
const SPOTIFY_URI = new RegExp(`^spotify:track:${SPOTIFY_ID}$`);
const ISRC = /^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/;

/** Which kind of link `text` is, or null when it is none of the three. */
export function musicLinkKind(text: string): MusicLinkKind | null {
  const raw = text.trim();
  if (!raw || raw.length > LINK_MAX) return null;
  if (SPOTIFY_URL.test(raw) || SPOTIFY_URI.test(raw)) return "spotify";
  // A Spotify URI that is not a track (an album, a playlist).
  if (raw.toLowerCase().startsWith("spotify:")) return null;
  if (ISRC.test(raw.replace(/[\s-]/g, "").toUpperCase())) return "isrc";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if ((url.protocol !== "http:" && url.protocol !== "https:") || !host) return null;
  // A Spotify page that is not a track: judged by the address's host, never
  // by where the text appears in it.
  if (host === "spotify.com" || host.endsWith(".spotify.com")) return null;
  return "url";
}

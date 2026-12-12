import { OTHER_DIVISION, type ApiSong } from "@/schemas";

// The API's /_v(\d+)(?:\.[^.]*)?$/ (labels.py song_version).
/** The song fields a label is built from. */
export type LabelledSong = Pick<
  ApiSong,
  "partnership_label" | "division" | "routine_name" | "processed_filename"
> &
  Partial<Pick<ApiSong, "other_division">>;

/**
 * What a division reads as: an Other song's typed division (ADR-0018 in
 * api-deejaytools), else the division itself.
 */
export function divisionLabel(division: string | null | undefined, otherDivision?: string | null): string {
  const name = division?.trim() ?? "";
  if (name === OTHER_DIVISION) return otherDivision?.trim() || name;
  return name;
}

/** Between the label's pieces; matches the API's dancer submission label. */
const SEPARATOR = " - ";

const VERSION = /_v([0-9]+)(?:\.[^.]*)?$/;

/** The `vNN` a processed filename carries ("..._v03.mp3" → "v03"). */
export function songVersion(processedFilename: string | null | undefined): string | null {
  const match = VERSION.exec(processedFilename ?? "");
  return match ? `v${match[1]}` : null;
}

/**
 * A song as dancers see it: "Partnership - Division - Routine - vNN", the same
 * pieces as the API's dancer-facing submission label.
 *
 * Built from the song's fields, never from the processed filename, and
 * without the season year: the filename's season rolls over on October 1,
 * so a routine for a November event reads as next year's. The year stays in
 * the Drive filename and folders; the app just doesn't show it.
 */
export function songLabel(s: LabelledSong): string {
  return songPieces(s) || "Untitled song";
}

/**
 * An entered song as its owner knows it: the song's own label from their
 * library, else the event's label (`song_label`). The event's label names the
 * event's copy, filed under the event's division with its own version, and
 * stays the staff's name for the file.
 */
export function ownSongLabel(
  entry: { song_id: string; song_label: string },
  songs: readonly (LabelledSong & { id: string })[]
): string {
  const song = songs.find((s) => s.id === entry.song_id);
  return song ? songLabel(song) : entry.song_label;
}

/** The label's pieces alone: "" when the song has none of them. */
export function songPieces(s: LabelledSong): string {
  return [
    s.partnership_label?.trim(),
    divisionLabel(s.division, s.other_division),
    s.routine_name?.trim(),
    songVersion(s.processed_filename),
  ]
    .filter(Boolean)
    .join(SEPARATOR);
}

/**
 * A queue entry's division as staff and dancers read it: Other entries run
 * as one division, with the division typed in beside it ("Other · Solo Jazz").
 */
export function queueDivisionText(entry: { divisionName: string; otherDivision?: string | null }): string {
  const typed = entry.otherDivision?.trim();
  return entry.divisionName === OTHER_DIVISION && typed ? `${entry.divisionName} · ${typed}` : entry.divisionName;
}

/**
 * A song's waveform from its audio check's peaks (api-deejaytools
 * `waveform_peaks`): one bar per stretch of the song, in play order, inside a
 * box whose top and bottom edges are full scale (0 dBFS). The peaks are
 * fractions of full scale and are drawn as they are, not scaled to the
 * loudest, so a quiet song draws small and a bar that reaches the edge is at
 * full scale. Display only: nothing is played or loaded. Draws nothing when
 * there are no peaks.
 */
export default function SongWaveform({
  peaks,
  title,
}: {
  peaks: readonly number[] | null | undefined;
  /** The song, as its card names it, for the label. */
  title: string;
}) {
  if (!peaks || peaks.length === 0) return null;
  const values = peaks.map((p) => (Number.isFinite(p) ? Math.min(Math.max(p, 0), 1) : 0));
  // Half the height either side of the middle is full scale; silence still shows a line.
  const d = values
    .map((p, i) => {
      const h = Math.max(p * 50, 0.5);
      return `M${i + 0.1} ${50 - h}h0.8v${2 * h}h-0.8z`;
    })
    .join("");
  return (
    <svg
      role="img"
      aria-label={`Waveform of ${title}, against full scale`}
      viewBox={`0 0 ${values.length} 100`}
      preserveAspectRatio="none"
      className="block h-12 w-full rounded border border-border bg-muted/30 text-primary/70"
    >
      <path d={d} fill="currentColor" />
    </svg>
  );
}

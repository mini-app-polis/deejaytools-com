import { useLayoutEffect, useMemo, useState } from "react";
import { barsForWidth, mergeWaveform } from "@/lib/waveform";

/** One bar per value, centred on the middle line: half the box either side is full scale. */
function barsPath(values: readonly number[]): string {
  return values
    .map((v, i) => {
      // Silence still shows a line.
      const h = Math.max(v * 50, 0.5);
      return `M${i + 0.1} ${50 - h}h0.8v${2 * h}h-0.8z`;
    })
    .join("");
}

/**
 * The element's width in CSS pixels, kept current as it changes; null until
 * measured. The ref is a callback, so an element mounted after the first
 * render (the box draws nothing until there are peaks) is still measured.
 */
function useWidth<T extends Element>() {
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!el) return;
    const measured = el.getBoundingClientRect().width;
    if (measured > 0) setWidth(measured);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      // The border box, as the first measure reads it.
      const entry = entries[0];
      const w = entry?.borderBoxSize?.[0]?.inlineSize ?? entry?.contentRect.width ?? 0;
      if (w > 0) setWidth(w);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, width] as const;
}

/**
 * A song's waveform from its audio check (api-deejaytools `waveform_peaks`
 * and `waveform_rms`, the same stretches of the song in play order), in a
 * box whose top and bottom edges are full scale (0 dBFS). The levels are
 * fractions of full scale and are drawn as they are, not scaled to the
 * loudest, so a quiet song draws small and a bar that reaches the edge is at
 * full scale.
 *
 * The box measures its width and merges the stored points to about one bar
 * per 2.5 px (lib/waveform), so a phone shows fewer, wider bars than a
 * desktop. Two layers, in blue: the RMS level, the body of the sound, as the
 * solid inner bar, and the peak as a lighter bar around it. A song with no
 * RMS draws its peaks alone. Display only: nothing is played or loaded.
 * Draws nothing when there are no peaks.
 */
export default function SongWaveform({
  peaks,
  rms,
  title,
}: {
  peaks: readonly number[] | null | undefined;
  /** As many as `peaks`; null or missing for a song measured before RMS was kept. */
  rms?: readonly number[] | null;
  /** The song, as its card names it, for the label. */
  title: string;
}) {
  const [ref, width] = useWidth<SVGSVGElement>();
  const bars = useMemo(
    () => (peaks && peaks.length > 0 ? mergeWaveform(peaks, rms, barsForWidth(width)) : null),
    [peaks, rms, width]
  );
  if (!bars) return null;
  return (
    <svg
      ref={ref}
      role="img"
      aria-label={`Waveform of ${title}, against full scale`}
      viewBox={`0 0 ${bars.peaks.length} 100`}
      preserveAspectRatio="none"
      className="block h-12 w-full rounded border border-border bg-muted/30"
    >
      <path data-layer="peak" d={barsPath(bars.peaks)} className="fill-sky-300" fillOpacity={bars.rms ? 0.5 : 0.85} />
      {bars.rms && <path data-layer="rms" d={barsPath(bars.rms)} className="fill-sky-400" />}
    </svg>
  );
}

/**
 * A song's stored waveform (api-deejaytools `waveform_peaks` and
 * `waveform_rms`) merged down to the bars a box of a given width can show.
 */

/** About one bar per this many CSS pixels: a bar and its gap stay readable on a phone. */
export const PX_PER_BAR = 2.5;

/** Bars that fit `widthPx`, at least one; null for a width not measured yet. */
export function barsForWidth(widthPx: number | null): number | null {
  if (widthPx === null || !Number.isFinite(widthPx) || widthPx <= 0) return null;
  return Math.max(1, Math.floor(widthPx / PX_PER_BAR));
}

/** A level as a fraction of full scale: out of range or not a number reads as the nearest it can be. */
function level(v: number): number {
  return Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : 0;
}

export type WaveformBars = {
  /** Each bar's peak, 0 to 1 of full scale. */
  peaks: number[];
  /** Each bar's RMS level, 0 to 1 of full scale; null when the song has none. */
  rms: number[] | null;
};

/**
 * `peaks` and `rms` (the same stretches of the song) as `bars` bars, or as
 * stored when there are no more points than bars, or `bars` is null. Each bar
 * covers an equal run of the stored points, the first runs one point shorter
 * when the count does not divide: its peak is the loudest of them, its RMS
 * the root mean square of theirs, so a merged bar is what one longer stretch
 * would have measured. An RMS list that is missing, or not as long as the
 * peaks, is left out: the peaks are drawn alone.
 */
export function mergeWaveform(
  peaks: readonly number[],
  rms: readonly number[] | null | undefined,
  bars: number | null
): WaveformBars {
  const p = peaks.map(level);
  const r = rms && rms.length === peaks.length ? rms.map(level) : null;
  const n = p.length;
  if (bars === null || n <= bars) return { peaks: p, rms: r };
  const outPeaks: number[] = [];
  const outRms: number[] | null = r ? [] : null;
  for (let b = 0; b < bars; b++) {
    const start = Math.floor((b * n) / bars);
    const end = Math.floor(((b + 1) * n) / bars);
    let peak = 0;
    let squares = 0;
    for (let i = start; i < end; i++) {
      peak = Math.max(peak, p[i]);
      if (r) squares += r[i] * r[i];
    }
    outPeaks.push(peak);
    if (outRms && r) outRms.push(Math.sqrt(squares / (end - start)));
  }
  return { peaks: outPeaks, rms: outRms };
}

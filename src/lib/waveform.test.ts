import { describe, expect, it } from "vitest";
import { barsForWidth, mergeWaveform, PX_PER_BAR } from "./waveform";

describe("barsForWidth", () => {
  it("fits about one bar per 2.5 px, at least one", () => {
    expect(PX_PER_BAR).toBe(2.5);
    expect(barsForWidth(1000)).toBe(400);
    expect(barsForWidth(320)).toBe(128);
    expect(barsForWidth(1)).toBe(1);
  });

  it("says nothing until the width is measured", () => {
    expect(barsForWidth(null)).toBeNull();
    expect(barsForWidth(0)).toBeNull();
    expect(barsForWidth(Number.NaN)).toBeNull();
  });
});

describe("mergeWaveform", () => {
  it("takes each bar's peak as the loudest of its points", () => {
    expect(mergeWaveform([0.1, 0.4, 0.2, 0.3, 0.9, 0.5], null, 3).peaks).toEqual([0.4, 0.3, 0.9]);
  });

  it("takes each bar's RMS as the root mean square of its points", () => {
    const { rms } = mergeWaveform([0.5, 0.5, 0.5, 0.5], [0.3, 0.4, 0, 0.2], 2);
    expect(rms).toHaveLength(2);
    // sqrt((0.09 + 0.16) / 2) and sqrt((0 + 0.04) / 2): not the plain mean.
    expect(rms![0]).toBeCloseTo(Math.sqrt(0.125), 10);
    expect(rms![1]).toBeCloseTo(Math.sqrt(0.02), 10);
  });

  it("covers every point when the count does not divide, the first bars a point shorter", () => {
    // 7 points into 3 bars: runs of 2, 2 and 3.
    const merged = mergeWaveform([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7], [0.1, 0.1, 0.2, 0.2, 0.3, 0.3, 0.6], 3);
    expect(merged.peaks).toEqual([0.2, 0.4, 0.7]);
    expect(merged.rms![0]).toBeCloseTo(0.1, 10);
    expect(merged.rms![1]).toBeCloseTo(0.2, 10);
    expect(merged.rms![2]).toBeCloseTo(Math.sqrt((0.09 + 0.09 + 0.36) / 3), 10);
    // 800 stored points into 333 bars: one bar each, the loudest point kept.
    const many = Array.from({ length: 800 }, (_, i) => (i === 517 ? 1 : 0.25));
    const out = mergeWaveform(many, many, 333);
    expect(out.peaks).toHaveLength(333);
    expect(out.peaks.filter((p) => p === 1)).toHaveLength(1);
    expect(out.rms).toHaveLength(333);
  });

  it("keeps the stored points when there are fewer than the bars, or no width yet", () => {
    expect(mergeWaveform([0.1, 0.5, 0.25], [0.05, 0.3, 0.1], 400)).toEqual({ peaks: [0.1, 0.5, 0.25], rms: [0.05, 0.3, 0.1] });
    expect(mergeWaveform([0.1, 0.5], null, null)).toEqual({ peaks: [0.1, 0.5], rms: null });
  });

  it("leaves the RMS out when it is missing or not as long as the peaks", () => {
    expect(mergeWaveform([0.1, 0.5, 0.2, 0.4], null, 2)).toEqual({ peaks: [0.5, 0.4], rms: null });
    expect(mergeWaveform([0.1, 0.5, 0.2, 0.4], undefined, 2).rms).toBeNull();
    expect(mergeWaveform([0.1, 0.5, 0.2, 0.4], [0.1, 0.2], 2).rms).toBeNull();
  });

  it("reads a value out of range as the nearest it can be, before merging", () => {
    expect(mergeWaveform([Number.NaN, 2, -1, 0.5], [3, Number.NaN, -2, 0.5], 2)).toEqual({ peaks: [1, 0.5], rms: [Math.sqrt(0.5), Math.sqrt(0.125)] });
  });

  it("gives nothing for nothing", () => {
    expect(mergeWaveform([], null, 10)).toEqual({ peaks: [], rms: null });
  });
});

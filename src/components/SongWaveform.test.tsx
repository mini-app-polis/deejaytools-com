// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SongWaveform from "./SongWaveform";

function layer(name: "peak" | "rms"): Element | null {
  return screen.getByRole("img").querySelector(`path[data-layer="${name}"]`);
}

function bars(name: "peak" | "rms" = "peak"): string[] {
  const d = layer(name)!.getAttribute("d")!;
  return d.split("M").filter(Boolean);
}

/** A ResizeObserver jsdom lacks: the test says when the box is resized, and to what. */
function fakeResizeObserver() {
  let notify: ((width: number) => void) | null = null;
  class FakeObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe() {
      notify = (width) =>
        this.callback([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    disconnect() {
      notify = null;
    }
    unobserve() {}
  }
  vi.stubGlobal("ResizeObserver", FakeObserver);
  return (width: number) => act(() => notify?.(width));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SongWaveform", () => {
  it("draws one bar per peak, named for the song, against full scale", () => {
    render(<SongWaveform peaks={[0.1, 0.4, 0.2]} title="Ann & Bo - Classic" />);

    const svg = screen.getByRole("img", { name: "Waveform of Ann & Bo - Classic, against full scale" });
    expect(svg.getAttribute("viewBox")).toBe("0 0 3 100");
    expect(bars()).toHaveLength(3);
    // Not scaled to the loudest: 0.4 of full scale is 0.4 of the box.
    expect(bars()[1]).toBe("1.1 30h0.8v40h-0.8z");
    expect(bars()[0]).toBe("0.1 45h0.8v10h-0.8z");
  });

  it("draws the RMS as the solid inner bar and the peak as a lighter bar around it, in blue", () => {
    render(<SongWaveform peaks={[0.4, 1]} rms={[0.2, 0.5]} title="Both" />);

    expect(bars("rms")).toEqual(["0.1 40h0.8v20h-0.8z", "1.1 25h0.8v50h-0.8z"]);
    expect(bars("peak")).toEqual(["0.1 30h0.8v40h-0.8z", "1.1 0h0.8v100h-0.8z"]);
    // The peak behind, at reduced opacity; the RMS drawn over it, solid.
    const paths = [...screen.getByRole("img").querySelectorAll("path")].map((p) => p.getAttribute("data-layer"));
    expect(paths).toEqual(["peak", "rms"]);
    expect(Number(layer("peak")!.getAttribute("fill-opacity"))).toBeLessThan(1);
    expect(layer("rms")!.getAttribute("fill-opacity")).toBeNull();
    expect(layer("rms")!.getAttribute("class")).toContain("sky");
    expect(layer("peak")!.getAttribute("class")).toContain("sky");
  });

  it("draws the peaks alone for a song with no RMS", () => {
    render(<SongWaveform peaks={[0.4, 0.2]} rms={null} title="Peaks only" />);

    expect(layer("rms")).toBeNull();
    expect(bars("peak")).toHaveLength(2);
  });

  it("merges the stored points to about one bar per 2.5 px of the box, and again when it resizes", () => {
    const resize = fakeResizeObserver();
    const peaks = Array.from({ length: 800 }, (_, i) => (i % 100) / 100);
    const rms = peaks.map((p) => p / 2);
    render(<SongWaveform peaks={peaks} rms={rms} title="Wide" />);
    const svg = screen.getByRole("img");

    resize(1000);
    expect(svg.getAttribute("viewBox")).toBe("0 0 400 100");
    expect(bars("peak")).toHaveLength(400);
    expect(bars("rms")).toHaveLength(400);
    // A phone: fewer, wider bars.
    resize(320);
    expect(svg.getAttribute("viewBox")).toBe("0 0 128 100");
    expect(bars("rms")).toHaveLength(128);
    // Wider than the stored points: one bar per point.
    resize(4000);
    expect(svg.getAttribute("viewBox")).toBe("0 0 800 100");
  });

  it("measures the box when the peaks arrive after a first render with none", () => {
    const resize = fakeResizeObserver();
    const peaks = Array.from({ length: 800 }, () => 0.5);
    const { container, rerender } = render(<SongWaveform peaks={null} title="Late" />);
    expect(container.innerHTML).toBe("");

    rerender(<SongWaveform peaks={peaks} title="Late" />);
    resize(1000);
    expect(screen.getByRole("img").getAttribute("viewBox")).toBe("0 0 400 100");
    expect(bars()).toHaveLength(400);
  });

  it("draws a stored count other than 800 the same way", () => {
    const resize = fakeResizeObserver();
    render(<SongWaveform peaks={Array.from({ length: 333 }, () => 0.5)} title="Older" />);
    resize(250);
    expect(screen.getByRole("img").getAttribute("viewBox")).toBe("0 0 100 100");
    expect(layer("rms")).toBeNull();
  });

  it("draws a full-scale peak from edge to edge of the box", () => {
    render(<SongWaveform peaks={[1, 0.5]} title="Loud" />);

    expect(bars()).toEqual(["0.1 0h0.8v100h-0.8z", "1.1 25h0.8v50h-0.8z"]);
  });

  it("draws silence as a flat line in the middle of the box", () => {
    render(<SongWaveform peaks={[0, 0]} title="Quiet" />);

    expect(bars()).toEqual(["0.1 49.5h0.8v1h-0.8z", "1.1 49.5h0.8v1h-0.8z"]);
  });

  it("treats a value out of range as the nearest it can be", () => {
    render(<SongWaveform peaks={[Number.NaN, 2, -1]} title="Odd" />);

    expect(bars()).toHaveLength(3);
    expect(bars()[1]).toBe("1.1 0h0.8v100h-0.8z");
  });

  it.each([null, undefined, []])("draws nothing for %s", (peaks) => {
    const { container } = render(<SongWaveform peaks={peaks} rms={[0.1]} title="None" />);

    expect(container.innerHTML).toBe("");
  });
});

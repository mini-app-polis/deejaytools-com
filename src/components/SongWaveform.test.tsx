// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import SongWaveform from "./SongWaveform";

function bars(): string[] {
  const d = screen.getByRole("img").querySelector("path")!.getAttribute("d")!;
  return d.split("M").filter(Boolean);
}

describe("SongWaveform", () => {
  it("draws one bar per peak, named for the song, scaled to the loudest", () => {
    render(<SongWaveform peaks={[0.1, 0.4, 0.2]} title="Ann & Bo - Classic" />);

    const svg = screen.getByRole("img", { name: "Waveform of Ann & Bo - Classic" });
    expect(svg.getAttribute("viewBox")).toBe("0 0 3 100");
    expect(bars()).toHaveLength(3);
    // The loudest peak fills the height; a quarter of it a quarter.
    expect(bars()[1]).toBe("1.1 2h0.8v96h-0.8z");
    expect(bars()[0]).toBe("0.1 38h0.8v24h-0.8z");
  });

  it("draws silence as a flat line rather than nothing", () => {
    render(<SongWaveform peaks={[0, 0]} title="Quiet" />);

    expect(bars()).toEqual(["0.1 49.5h0.8v1h-0.8z", "1.1 49.5h0.8v1h-0.8z"]);
  });

  it("treats a value out of range as the nearest it can be", () => {
    render(<SongWaveform peaks={[Number.NaN, 2, -1]} title="Odd" />);

    expect(bars()).toHaveLength(3);
    expect(bars()[1]).toBe("1.1 2h0.8v96h-0.8z");
  });

  it.each([null, undefined, []])("draws nothing for %s", (peaks) => {
    const { container } = render(<SongWaveform peaks={peaks} title="None" />);

    expect(container.innerHTML).toBe("");
  });
});

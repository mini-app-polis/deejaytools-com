// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import SongWaveform from "./SongWaveform";

function bars(): string[] {
  const d = screen.getByRole("img").querySelector("path")!.getAttribute("d")!;
  return d.split("M").filter(Boolean);
}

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
    const { container } = render(<SongWaveform peaks={peaks} title="None" />);

    expect(container.innerHTML).toBe("");
  });
});

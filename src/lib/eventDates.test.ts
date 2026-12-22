import { describe, expect, it } from "vitest";
import { formatEventDate, formatEventDateRange, parseCalendarDate } from "./eventDates";

describe("parseCalendarDate", () => {
  it("anchors to local noon on the stated calendar day", () => {
    const d = parseCalendarDate("2026-08-24")!;
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(7); // August
    expect(d.getDate()).toBe(24);
    // Noon, not midnight — this is what keeps a negative UTC offset from
    // rendering the previous day.
    expect(d.getHours()).toBe(12);
  });

  it("returns null for anything that is not YYYY-MM-DD", () => {
    expect(parseCalendarDate("08/24/2026")).toBeNull();
    expect(parseCalendarDate("2026-8-24")).toBeNull();
    expect(parseCalendarDate("")).toBeNull();
  });
});

describe("formatEventDateRange", () => {
  it("renders a single day with its year", () => {
    expect(formatEventDateRange("2026-06-15", "2026-06-15")).toBe("Jun 15, 2026");
  });

  it("states the month once for a range inside one month", () => {
    expect(formatEventDateRange("2026-07-01", "2026-07-05")).toBe("Jul 1–5, 2026");
  });

  it("states both months once for a range inside one year", () => {
    expect(formatEventDateRange("2026-08-24", "2026-10-02")).toBe("Aug 24 – Oct 2, 2026");
  });

  it("states both years for a range that crosses new year", () => {
    expect(formatEventDateRange("2026-12-30", "2027-01-02")).toBe(
      "Dec 30, 2026 – Jan 2, 2027"
    );
  });

  it("does not shift the day for viewers behind UTC", () => {
    // The bug this guards: new Date("2026-01-01") is UTC midnight, which is
    // Dec 31 in every US timezone.
    expect(formatEventDateRange("2026-01-01", "2026-01-01")).toBe("Jan 1, 2026");
  });

  it("falls back to the raw strings when a date is malformed", () => {
    expect(formatEventDateRange("nope", "nope")).toBe("nope");
    expect(formatEventDateRange("nope", "later")).toBe("nope – later");
  });
});

describe("formatEventDate", () => {
  it("renders one date, or the raw string when it is malformed", () => {
    expect(formatEventDate("2026-06-15")).toBe("Jun 15, 2026");
    expect(formatEventDate("nope")).toBe("nope");
  });
});

import { describe, expect, it } from "vitest";
import {
  formatDateTimeShort,
  formatSessionTitle,
  formatSessionTitleWithEvent,
  formatTimeOnly,
  formatTimezoneAbbr,
} from "./sessionFormat";

// All tests pass an explicit IANA timezone so results are stable regardless of
// the host machine's locale or timezone setting.
const TZ = "America/New_York";

describe("formatTimeOnly", () => {
  it("renders just the hour and minute (no seconds, no date)", () => {
    // 7:30 AM Eastern = 12:30 UTC
    const ts = new Date("2026-04-27T12:30:00Z").getTime();
    expect(formatTimeOnly(ts, TZ)).toBe("8:30 AM");
  });

  it("renders PM times in 12-hour form", () => {
    // 7:30 PM Eastern = 23:30 UTC
    const ts = new Date("2026-04-27T23:30:00Z").getTime();
    expect(formatTimeOnly(ts, TZ)).toBe("7:30 PM");
  });

  it("zero-pads the minutes", () => {
    // 7:05 PM Eastern = 23:05 UTC
    const ts = new Date("2026-04-27T23:05:00Z").getTime();
    expect(formatTimeOnly(ts, TZ)).toBe("7:05 PM");
  });

  it("handles noon and midnight in the given timezone", () => {
    // Noon Eastern = 16:00 UTC; midnight Eastern = 04:00 UTC
    const noon = new Date("2026-04-27T16:00:00Z").getTime();
    const midnight = new Date("2026-04-27T04:00:00Z").getTime();
    expect(formatTimeOnly(noon, TZ)).toBe("12:00 PM");
    expect(formatTimeOnly(midnight, TZ)).toBe("12:00 AM");
  });

  it("falls back gracefully when no timezone is passed (does not throw)", () => {
    const ts = new Date("2026-04-27T12:00:00Z").getTime();
    expect(() => formatTimeOnly(ts)).not.toThrow();
    expect(() => formatTimeOnly(ts, null)).not.toThrow();
  });
});

describe("formatSessionTitleWithEvent", () => {
  it("tells apart two events' sessions at the same time", () => {
    const at = { floor_trial_starts_at: Date.UTC(2026, 4, 23, 17, 0), event_timezone: "America/Chicago" };
    const events = [
      { id: "a", name: "Spring Swing" },
      { id: "b", name: "The Open" },
    ];
    const title = formatSessionTitle(at, at.event_timezone);
    expect(formatSessionTitleWithEvent({ ...at, event_id: "a" }, events)).toBe(`${title} · Spring Swing`);
    expect(formatSessionTitleWithEvent({ ...at, event_id: "b" }, events)).toBe(`${title} · The Open`);
    expect(formatSessionTitleWithEvent({ ...at, event_id: null }, events)).toBe(title);
    expect(formatSessionTitleWithEvent({ ...at, event_id: "a" }, [])).toBe(title);
  });
});

describe("formatSessionTitle", () => {
  it("formats as 'Day - Time - Date' anchored to floor_trial_starts_at", () => {
    // Monday April 27 2026, 8:00 AM Eastern = 12:00 UTC
    const ts = new Date("2026-04-27T12:00:00Z").getTime();
    expect(formatSessionTitle({ floor_trial_starts_at: ts }, TZ))
      .toBe("Monday - 8:00 AM - April 27, 2026");
  });

  it("uses the floor-trial start time, not check-in opens", () => {
    // Saturday May 23 2026, 7:30 PM Eastern = 23:30 UTC
    const ts = new Date("2026-05-23T23:30:00Z").getTime();
    expect(formatSessionTitle({ floor_trial_starts_at: ts }, TZ))
      .toBe("Saturday - 7:30 PM - May 23, 2026");
  });

  it("renders Sunday correctly (timezone boundary must not slip the day)", () => {
    // Sunday May 24 2026, 7:00 AM Eastern = 11:00 UTC
    const ts = new Date("2026-05-24T11:00:00Z").getTime();
    expect(formatSessionTitle({ floor_trial_starts_at: ts }, TZ))
      .toBe("Sunday - 7:00 AM - May 24, 2026");
  });

  it("renders the full month name, not abbreviated", () => {
    // Feb 15 2026, 1:00 PM Eastern = 18:00 UTC
    const ts = new Date("2026-02-15T18:00:00Z").getTime();
    const out = formatSessionTitle({ floor_trial_starts_at: ts }, TZ);
    expect(out).toContain("February");
    expect(out).not.toContain("Feb,");
    expect(out).not.toContain("Feb ");
  });

  it("falls back gracefully when no timezone is passed (does not throw)", () => {
    const ts = new Date("2026-04-27T12:00:00Z").getTime();
    expect(() => formatSessionTitle({ floor_trial_starts_at: ts })).not.toThrow();
    expect(() => formatSessionTitle({ floor_trial_starts_at: ts }, null)).not.toThrow();
  });
});

describe("formatTimezoneAbbr", () => {
  it("returns an empty string when no timezone is given", () => {
    expect(formatTimezoneAbbr(null)).toBe("");
    expect(formatTimezoneAbbr(undefined)).toBe("");
    expect(formatTimezoneAbbr("")).toBe("");
  });

  it("returns the DST-correct abbreviation for the given moment", () => {
    const summer = new Date("2026-07-01T12:00:00Z").getTime();
    const winter = new Date("2026-01-15T12:00:00Z").getTime();
    expect(formatTimezoneAbbr("America/New_York", summer)).toBe("EDT");
    expect(formatTimezoneAbbr("America/New_York", winter)).toBe("EST");
  });

  it("defaults to now when no timestamp is passed", () => {
    expect(["CDT", "CST"]).toContain(formatTimezoneAbbr("America/Chicago"));
  });

  it("returns the raw identifier when the timezone is invalid", () => {
    expect(formatTimezoneAbbr("Not/AZone", 0)).toBe("Not/AZone");
  });
});

describe("formatDateTimeShort", () => {
  it("renders 'Mon D at h:mm AM' in the given timezone", () => {
    // 6:30 AM Eastern (EDT) on May 22 = 10:30 UTC
    const ts = new Date("2026-05-22T10:30:00Z").getTime();
    expect(formatDateTimeShort(ts, TZ)).toBe("May 22 at 6:30 AM");
  });

  it("uses the timezone's date, not UTC's, near midnight", () => {
    // 01:00 UTC on May 23 is still 9:00 PM on May 22 in New York
    const ts = new Date("2026-05-23T01:00:00Z").getTime();
    expect(formatDateTimeShort(ts, TZ)).toBe("May 22 at 9:00 PM");
  });

  it("falls back gracefully when no timezone is passed (does not throw)", () => {
    expect(() => formatDateTimeShort(0)).not.toThrow();
    expect(formatDateTimeShort(0, null)).toContain(" at ");
  });
});

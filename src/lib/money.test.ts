import { describe, expect, it } from "vitest";
import { formatMoney } from "./money";

describe("formatMoney", () => {
  it.each([
    [9900, "usd", "$99"],
    [9950, "usd", "$99.50"],
    [0, "usd", "$0"],
    // No smaller unit: the amount is whole yen.
    [5000, "jpy", "¥5,000"],
  ])("reads %i %s as %s", (amount, currency, text) => {
    expect(formatMoney(amount, currency)).toBe(text);
  });
});

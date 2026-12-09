import { describe, expect, it } from "vitest";
import { TEXT_MAX, createCheckinBodySchema, startEventPurchaseBodySchema } from "@/schemas";

// The app's limits match api-deejaytools' (validation.py), so a form refuses
// what the API would.
describe("free-text limits", () => {
  it("match the API's caps", () => {
    expect(TEXT_MAX).toEqual({ name: 100, title: 200, filename: 255, note: 1000, short: 50 });
  });

  it("cap check-in notes", () => {
    const body = { sessionId: "s", divisionName: "Classic", entityPairId: "p", songId: "x" };
    expect(createCheckinBodySchema.safeParse({ ...body, notes: "x".repeat(TEXT_MAX.note) }).success).toBe(true);
    expect(createCheckinBodySchema.safeParse({ ...body, notes: "x".repeat(TEXT_MAX.note + 1) }).success).toBe(false);
  });

  it("cap a bought event's name", () => {
    const body = { start_date: "2026-05-01", end_date: "2026-05-03", timezone: "UTC" };
    expect(startEventPurchaseBodySchema.safeParse({ ...body, name: "x".repeat(TEXT_MAX.title) }).success).toBe(true);
    expect(startEventPurchaseBodySchema.safeParse({ ...body, name: "x".repeat(TEXT_MAX.title + 1) }).success).toBe(false);
  });
});

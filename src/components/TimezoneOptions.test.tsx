// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import TimezoneOptions from "./TimezoneOptions";

const renderSelect = (value: string) =>
  render(
    <select aria-label="Timezone" defaultValue={value}>
      <TimezoneOptions value={value} />
    </select>
  );

describe("TimezoneOptions", () => {
  it("shows a listed zone by its name", () => {
    renderSelect("America/Chicago");
    expect(screen.getByLabelText("Timezone")).toHaveDisplayValue("Central — Chicago / Dallas");
  });

  it("keeps a zone that is not listed", () => {
    renderSelect("America/Detroit");
    expect(screen.getByLabelText("Timezone")).toHaveValue("America/Detroit");
  });
});

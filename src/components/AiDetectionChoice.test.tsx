// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import AiDetectionChoice, { aiDetectionField } from "./AiDetectionChoice";

function Harness() {
  const [optOut, setOptOut] = useState(false);
  return (
    <>
      <AiDetectionChoice id="ai" optOut={optOut} onChange={setOptOut} />
      <output>{JSON.stringify(aiDetectionField(optOut))}</output>
    </>
  );
}

describe("AiDetectionChoice", () => {
  it("says the file goes to SH Labs unless the box is ticked, and sends the choice", async () => {
    render(<Harness />);

    expect(screen.getByText(/sent to SH Labs for an AI check/)).toBeTruthy();
    expect(screen.getByText(/never affects your song/)).toBeTruthy();
    const box = screen.getByRole("checkbox", { name: "Don't send this file to SH Labs" });
    expect(box).not.toBeChecked();
    expect(screen.getByRole("status").textContent).toBe('{"ai_detection_opt_out":"false"}');

    await userEvent.click(box);

    expect(box).toBeChecked();
    expect(screen.getByRole("status").textContent).toBe('{"ai_detection_opt_out":"true"}');
  });
});

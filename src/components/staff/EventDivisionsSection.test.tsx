// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fx } from "@/test/fixtures";

const { apiPut, apiClient, toastError, toastSuccess } = vi.hoisted(() => {
  const put = vi.fn();
  return {
    apiPut: put,
    apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put, del: vi.fn(), postForm: vi.fn() },
    toastError: vi.fn(),
    toastSuccess: vi.fn(),
  };
});
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));
vi.mock("sonner", () => ({ toast: { error: toastError, success: toastSuccess } }));

import EventDivisionsSection from "./EventDivisionsSection";
import { useEventDivisions } from "@/hooks/useEventDivisions";
import { CHOSEN_EVENT_DIVISIONS, LOADED_EVENT_DIVISIONS } from "@/test/divisions";
import { renderWithQueryClient } from "@/test/render";

const event = fx.event({ id: "ev-1", name: "Fall Fling" });

function render() {
  return renderWithQueryClient(<EventDivisionsSection event={event} />);
}

const pill = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  apiPut.mockReset();
  toastError.mockReset();
  toastSuccess.mockReset();
  vi.mocked(useEventDivisions).mockReturnValue(LOADED_EVENT_DIVISIONS);
});

describe("EventDivisionsSection", () => {
  it("says an event that has not chosen runs every division, and offers no Other pill", () => {
    render();
    expect(screen.getByText(/runs every division until you choose/i)).toBeInTheDocument();
    expect(pill("Classic")).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("button", { name: "Other" })).not.toBeInTheDocument();
    // Nothing chosen and nothing added: nothing to save.
    expect(screen.getByRole("button", { name: "Save divisions" })).toBeDisabled();
  });

  it("starts from what the event chose", () => {
    vi.mocked(useEventDivisions).mockReturnValue(CHOSEN_EVENT_DIVISIONS);
    render();
    expect(pill("Classic")).toHaveAttribute("aria-pressed", "true");
    expect(pill("Showcase")).toHaveAttribute("aria-pressed", "true");
    expect(pill("Masters")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Remove Pro Showcase" })).toBeInTheDocument();
  });

  it("saves the ticked shared divisions and the event's own", async () => {
    apiPut.mockResolvedValue({ ...CHOSEN_EVENT_DIVISIONS });
    const user = userEvent.setup();
    render();

    await user.click(pill("Showcase"));
    await user.click(pill("Classic"));
    await user.type(screen.getByLabelText("New division"), " Pro Showcase {Enter}");
    await user.click(screen.getByRole("button", { name: "Save divisions" }));

    await waitFor(() =>
      expect(apiPut).toHaveBeenCalledWith("/v1/events/ev-1/divisions", {
        shared: ["Showcase", "Classic"],
        own: ["Pro Showcase"],
      })
    );
    expect(toastSuccess).toHaveBeenCalledWith("Divisions saved");
  });

  it("refuses an own division that is already on the list", async () => {
    vi.mocked(useEventDivisions).mockReturnValue(CHOSEN_EVENT_DIVISIONS);
    const user = userEvent.setup();
    render();

    await user.type(screen.getByLabelText("New division"), "masters");
    expect(screen.getByText("That division is already on the list.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    await user.clear(screen.getByLabelText("New division"));
    await user.type(screen.getByLabelText("New division"), "pro showcase");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  });

  it("shows the API's refusal when a division in use is taken away", async () => {
    vi.mocked(useEventDivisions).mockReturnValue(CHOSEN_EVENT_DIVISIONS);
    const message =
      "Still in use, so they can't be removed: Showcase (song submissions). Move or withdraw those entries first.";
    apiPut.mockRejectedValue(new Error(message));
    const user = userEvent.setup();
    render();

    await user.click(pill("Showcase"));
    await user.click(screen.getByRole("button", { name: "Save divisions" }));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith(message));
  });

  it("goes back to every division", async () => {
    vi.mocked(useEventDivisions).mockReturnValue(CHOSEN_EVENT_DIVISIONS);
    apiPut.mockResolvedValue({ ...LOADED_EVENT_DIVISIONS });
    const user = userEvent.setup();
    render();

    await user.click(screen.getByRole("button", { name: "Use every division" }));

    await waitFor(() =>
      expect(apiPut).toHaveBeenCalledWith("/v1/events/ev-1/divisions", { shared: [], own: [] })
    );
  });
});

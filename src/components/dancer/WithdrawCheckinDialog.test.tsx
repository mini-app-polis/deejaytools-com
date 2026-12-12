// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiDel = vi.fn();
const apiClient = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: apiDel, postForm: vi.fn() };
vi.mock("@/api/client", () => ({
  useApiClient: () => apiClient,
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import WithdrawCheckinDialog from "./WithdrawCheckinDialog";
import { renderWithQueryClient } from "@/test/render";

/** A DELETE the test finishes when it says. */
function pendingDelete() {
  let finish!: () => void;
  apiDel.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ withdrawn: true });
      })
  );
  return () => act(() => finish());
}

beforeEach(() => {
  apiDel.mockReset();
});

describe("WithdrawCheckinDialog", () => {
  it("sends one withdraw however many times Withdraw is clicked while it is in flight", async () => {
    const finish = pendingDelete();
    const onClose = vi.fn();
    renderWithQueryClient(<WithdrawCheckinDialog checkinId="ci-1" checkin={undefined} onClose={onClose} />);

    const button = within(screen.getByRole("dialog")).getByRole("button", { name: "Withdraw" });
    // Both in one batch: the second lands before the button renders disabled.
    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(apiDel).toHaveBeenCalledTimes(1));
    await finish();

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(apiDel).toHaveBeenCalledTimes(1);
    expect(apiDel).toHaveBeenCalledWith("/v1/checkins/ci-1");
  });

  it("stays open when the withdraw finishes after the dialog has moved to another check-in", async () => {
    const finish = pendingDelete();
    const onClose = vi.fn();
    const { rerender } = renderWithQueryClient(
      <WithdrawCheckinDialog checkinId="ci-1" checkin={undefined} onClose={onClose} />
    );

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(apiDel).toHaveBeenCalledTimes(1));
    rerender(<WithdrawCheckinDialog checkinId="ci-2" checkin={undefined} onClose={onClose} />);
    await finish();

    await waitFor(() => expect(screen.getByRole("button", { name: "Withdraw" })).toBeEnabled());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Withdraw from queue?" })).toBeInTheDocument();
  });
});

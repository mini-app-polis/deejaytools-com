// @vitest-environment jsdom
import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getToken = vi.fn();
const authState = { isLoaded: true, isSignedIn: true, getToken };
const userState: { isLoaded: boolean; user: unknown } = { isLoaded: true, user: null };

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => authState,
  useUser: () => userState,
}));

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (...args: unknown[]) => toastError(...args) } }));

const log = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() }));
vi.mock("@/lib/logger", () => ({
  createLogger: () => log,
}));

import AuthSync from "./AuthSync";
import { resetAuthSyncStatus, waitForAuthSync } from "@/lib/authSyncStatus";

const fetchMock = vi.fn();

const clerkUser = (id: string) => ({
  id,
  primaryEmailAddress: { emailAddress: `${id}@example.com` },
  firstName: "Test",
  lastName: "User",
  fullName: "Test User",
});

beforeEach(() => {
  sessionStorage.clear();
  getToken.mockReset().mockResolvedValue("tok");
  fetchMock.mockReset();
  toastError.mockReset();
  log.warn.mockReset();
  log.error.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  userState.user = clerkUser("user_a");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const syncedUser = {
  id: "u1",
  email: "user_a@example.com",
  display_name: "Test User",
  first_name: "Test",
  last_name: "User",
  role: "user",
  created_at: 0,
  updated_at: 0,
};
const ok = () => ({ ok: true, text: async () => "", json: async () => ({ data: syncedUser }) }) as unknown as Response;
const fail = (status: number) =>
  ({ ok: false, status, text: async () => "boom" }) as unknown as Response;
const emailConflict = () =>
  ({
    ok: false,
    status: 409,
    text: async () =>
      JSON.stringify({
        error: {
          code: "EMAIL_BELONGS_TO_ANOTHER_ACCOUNT",
          message: "This email address is already linked to a different sign-in.",
        },
      }),
  }) as unknown as Response;

describe("AuthSync", () => {
  it("tells the user when their email belongs to another account, and stops retrying", async () => {
    fetchMock.mockResolvedValue(emailConflict());
    const { rerender } = render(<AuthSync />);
    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    expect(toastError.mock.calls[0][0]).toBe("This email address is already linked to a different sign-in.");

    // A retry cannot resolve it. Clerk handing over a fresh user object would
    // normally re-run the sync (up to three attempts); here it must not.
    userState.user = clerkUser("user_a");
    rerender(<AuthSync />);
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sessionStorage.length).toBe(0);
  });

  it("syncs once and remembers success", async () => {
    fetchMock.mockResolvedValue(ok());
    const { unmount } = render(<AuthSync />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    unmount();

    render(<AuthSync />);
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // The bug: the "already synced" marker was written before the request, and
  // never cleared on failure. One transient failure left the user with no row,
  // so requireAuth answered USER_NOT_SYNCED (401) on every endpoint and the
  // sync never ran again for the life of the tab.
  it("retries after a failed sync instead of marking itself done", async () => {
    fetchMock.mockResolvedValueOnce(fail(500));
    const { unmount } = render(<AuthSync />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    unmount();

    fetchMock.mockResolvedValueOnce(ok());
    render(<AuthSync />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("retries when the session token is briefly unavailable", async () => {
    getToken.mockResolvedValueOnce(null);
    const { unmount } = render(<AuthSync />);
    await waitFor(() => expect(getToken).toHaveBeenCalledTimes(1));
    expect(fetchMock).not.toHaveBeenCalled();
    unmount();

    fetchMock.mockResolvedValueOnce(ok());
    render(<AuthSync />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  // A bare session key survived a sign-out/sign-in in the same tab, so the
  // second user inherited the first user's "already synced" marker.
  it("syncs a second user who signs in to the same tab", async () => {
    fetchMock.mockResolvedValue(ok());
    const { unmount } = render(<AuthSync />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    unmount();

    userState.user = clerkUser("user_b");
    render(<AuthSync />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("reports the sync as settled only once the request has answered", async () => {
    resetAuthSyncStatus();
    let answer: (r: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (answer = resolve)));
    render(<AuthSync />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    let settled = false;
    const waiting = waitForAuthSync().then(() => {
      settled = true;
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(settled).toBe(false);

    answer(ok());
    await waiting;
    expect(settled).toBe(true);
  });

  it("reports the sync as settled at once when this user is already synced", async () => {
    resetAuthSyncStatus();
    sessionStorage.setItem("deejaytools_auth_sync_v1:user_a", "1");
    render(<AuthSync />);
    let settled = false;
    void waitForAuthSync(60_000).then(() => {
      settled = true;
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(settled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // A dropped connection used to be reported as an error on the first try and
  // never retried until something re-rendered the component.
  it("retries a request that got no answer, without reporting an error", async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(ok());
    render(<AuthSync />);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sessionStorage.getItem("deejaytools_auth_sync_v1:user_a")).toBe("1");
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.error).not.toHaveBeenCalled();
  });

  it("reports an error only once every attempt has gone unanswered", async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<AuthSync />);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(log.warn).toHaveBeenCalledTimes(2);
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(log.error.mock.calls[0][0]).toMatchObject({ event: "auth_sync_error", context: { attempt: 3 } });
  });

  it("does not report an error when the device is offline", async () => {
    vi.useFakeTimers();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<AuthSync />);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(log.error).not.toHaveBeenCalled();
  });

  it("does not retry a request the API refused", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(fail(400));
    render(<AuthSync />);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(log.error).toHaveBeenCalledTimes(1);
  });
});

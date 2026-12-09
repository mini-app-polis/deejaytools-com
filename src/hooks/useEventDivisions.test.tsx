// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { renderHook as rtlRenderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The global setup stubs this hook for component tests; test the real one here.
// useDivisions stays stubbed: the shared list is loaded.
vi.unmock("@/hooks/useEventDivisions");

const { apiGet, apiClient } = vi.hoisted(() => {
  const apiGetFn = vi.fn();
  return {
    apiGet: apiGetFn,
    apiClient: { get: apiGetFn, post: vi.fn(), patch: vi.fn(), put: vi.fn(), del: vi.fn(), postForm: vi.fn() },
  };
});
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));

import { useEventDivisions } from "./useEventDivisions";
import { createTestQueryClient } from "@/test/render";
import { TEST_DIVISION_GROUPS, TEST_DIVISIONS } from "@/test/divisions";

let client: QueryClient;

function renderHook<T>(hook: () => T) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return rtlRenderHook(hook, { wrapper });
}

const CHOSEN = {
  groups: [["Classic"], ["Pro Showcase"], ["Other"]],
  divisions: ["Classic", "Pro Showcase", "Other"],
  shared: ["Classic"],
  own: ["Pro Showcase"],
  chosen: true,
};

beforeEach(() => {
  client = createTestQueryClient();
  apiGet.mockReset();
});

describe("useEventDivisions", () => {
  it("loads an event's divisions from GET /v1/events/:id/divisions, without a token", async () => {
    apiGet.mockResolvedValue(CHOSEN);
    const { result } = renderHook(() => useEventDivisions("ev1"));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject({ ...CHOSEN, error: null });
    expect(apiGet).toHaveBeenCalledWith("/v1/events/ev1/divisions", { anonymous: true });
  });

  it("is the shared list without an event, and reads nothing", () => {
    const { result } = renderHook(() => useEventDivisions(undefined));
    expect(result.current.groups).toEqual(TEST_DIVISION_GROUPS);
    expect(result.current.divisions).toEqual(TEST_DIVISIONS);
    expect(result.current.shared).not.toContain("Other");
    expect(result.current.chosen).toBe(false);
    expect(apiGet).not.toHaveBeenCalled();
  });

  it("reports a failed load and retries", async () => {
    apiGet.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(CHOSEN);
    const { result } = renderHook(() => useEventDivisions("ev1"));
    await waitFor(() => expect(result.current.error).toBe("down"));
    expect(result.current.loading).toBe(false);
    result.current.retry();
    await waitFor(() => expect(result.current.divisions).toEqual(CHOSEN.divisions));
  });
});

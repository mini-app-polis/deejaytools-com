// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const apiGet = vi.fn();
const apiPost = vi.fn();
// Build the client object ONCE and return the same reference on every call.
// AddSongPage has `useEffect([api])` that re-runs the data load when `api`
// changes, and shows a full-page Skeleton while loading. A non-stable client
// reference would cause the effect to re-run on every render → loading stays
// true forever in tests.
const apiClient = {
  get: apiGet,
  post: apiPost,
  patch: vi.fn(),
  del: vi.fn(),
  postForm: vi.fn(),
};
vi.mock("@/api/client", () => ({
  useApiClient: () => apiClient,
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

const { getTokenMock } = vi.hoisted(() => ({
  getTokenMock: vi.fn<() => Promise<string | null>>(),
}));

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken: getTokenMock, isLoaded: true, isSignedIn: true, userId: "u1" }),
}));

import AddSongPage from "./AddSongPage";
import { toast } from "sonner";
import { fx } from "@/test/fixtures";
import { renderWithQueryClient } from "@/test/render";

function renderPage(path = "/songs/add") {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[path]}>
      <AddSongPage />
    </MemoryRouter>
  );
}

describe("AddSongPage — mode toggle", () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
    getTokenMock.mockReset();
    getTokenMock.mockResolvedValue("fake-token");
  });

  it.each([
    ["managed", "Upload for a managed partnership"],
    ["special", "Teams, Cabaret, Other"],
  ])("opens the form a ?for=%s link names", async (kind, title) => {
    apiGet.mockResolvedValue([]);
    renderPage(`/songs/add?for=${kind}`);
    // The card that picks the form, and the form's own title.
    expect(await screen.findAllByText(title)).toHaveLength(2);
    expect(screen.queryByText("Upload a song")).toBeNull();
  });

  it("shows the Upload for myself panel by default", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/partners") return Promise.resolve([]);
      if (path === "/v1/auth/me") return Promise.resolve(fx.authMe({ id: "u1", first_name: "U", last_name: "1" }));
      return Promise.resolve([]);
    });

    renderPage();

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: /add song/i })).toBeInTheDocument()
    );

    await waitFor(() =>
      expect(screen.getByLabelText(/audio file/i)).toBeInTheDocument()
    );

    expect(screen.getByRole("button", { name: /upload for myself/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /upload for a managed partnership/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /teams, cabaret, other/i })).toBeInTheDocument();
  });

  it("shows the special upload form when Teams, Cabaret, Other is selected", async () => {
    const user = userEvent.setup();
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/partners") return Promise.resolve([]);
      if (path === "/v1/auth/me") return Promise.resolve(fx.authMe({ id: "u1", first_name: "U", last_name: "1" }));
      if (path === "/v1/teams") return Promise.resolve([fx.team({ id: "team-1", identifier: "Team Alpha" })]);
      return Promise.resolve([]);
    });

    renderPage();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /teams, cabaret, other/i })).toBeInTheDocument()
    );

    await user.click(screen.getByRole("button", { name: /teams, cabaret, other/i }));

    await waitFor(() =>
      expect(screen.getByRole("radiogroup", { name: /^division$/i })).toBeInTheDocument()
    );

    await user.click(screen.getByRole("radio", { name: "Cabaret" }));

    await waitFor(() =>
      expect(screen.getByLabelText(/^group name$/i)).toBeInTheDocument()
    );
  });
});

describe("AddSongPage — a managed partnerships failure is contained", () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
    getTokenMock.mockReset();
    getTokenMock.mockResolvedValue("fake-token");
  });

  it("still loads partners and the user profile when /v1/managed-partnerships rejects", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/partners") {
        return Promise.resolve([
          fx.partner({ id: "partner-1", first_name: "Bob", last_name: "Jones", partner_role: "follower" }),
        ]);
      }
      if (path === "/v1/auth/me") {
        return Promise.resolve(fx.authMe({ id: "u1", first_name: "Ann", last_name: "One" }));
      }
      if (path === "/v1/managed-partnerships") {
        return Promise.reject(new Error("Managed partnerships unavailable"));
      }
      return Promise.resolve([]);
    });

    const user = userEvent.setup();
    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/uploading as:/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Ann One/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /bob jones/i })).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByRole("button", { name: /upload for a managed partnership/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't load your managed partnerships: Managed partnerships unavailable"
    );
    expect(screen.queryByText(/you have no managed partnerships yet/i)).not.toBeInTheDocument();
  });
});

describe("AddSongPage — upload", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
    getTokenMock.mockReset();
    getTokenMock.mockResolvedValue("fake-token");
    vi.mocked(toast.error).mockClear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("disables upload when the user has no partners", async () => {
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/partners") return Promise.resolve([]);
      if (path === "/v1/auth/me") {
        return Promise.resolve(fx.authMe({ id: "u1", first_name: "Ann", last_name: "One" }));
      }
      return Promise.resolve([]);
    });

    renderPage();

    await waitFor(() =>
      expect(screen.getByLabelText(/audio file/i)).toBeInTheDocument()
    );

    expect(screen.getByText(/you need a partner to upload/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /upload song/i })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("AddSongPage — Upload chunk loop", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  async function fillAndSubmitUpload(opts: { fileSizeBytes: number; division?: string }) {
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /upload for myself/i })).toBeInTheDocument()
    );
    await waitFor(() =>
      expect(screen.getByLabelText(/audio file/i)).toBeInTheDocument()
    );

    const fileBytes = new Uint8Array(opts.fileSizeBytes);
    const file = new File([fileBytes], "test.mp3", { type: "audio/mpeg" });
    const fileInput = screen.getByLabelText(/audio file/i) as HTMLInputElement;
    await user.upload(fileInput, file);

    await user.click(screen.getByRole("radio", { name: opts.division ?? "Classic" }));

    await user.click(screen.getByRole("button", { name: /upload song/i }));

    return { user };
  }

  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
    getTokenMock.mockReset();
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/partners") {
        return Promise.resolve([
          fx.partner({ id: "partner-1", first_name: "Bob", last_name: "Jones", partner_role: "follower" }),
        ]);
      }
      if (path === "/v1/auth/me") {
        return Promise.resolve(fx.authMe({ id: "u1", first_name: "U", last_name: "1" }));
      }
      return Promise.resolve([]);
    });
    fetchSpy = vi.spyOn(globalThis, "fetch") as ReturnType<typeof vi.spyOn>;
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("refreshes the Clerk token before each chunk fetch", async () => {
    getTokenMock.mockResolvedValue("fresh-token");
    fetchSpy.mockImplementation(async () =>
      new Response(JSON.stringify({ data: { received: true, complete: false } }), { status: 200 })
    );

    await fillAndSubmitUpload({ fileSizeBytes: 6 * 1024 * 1024 });

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(getTokenMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("aborts the upload with a session-expired message when getToken returns null", async () => {
    getTokenMock.mockResolvedValueOnce("valid-token").mockResolvedValueOnce(null);
    fetchSpy.mockImplementation(async () =>
      new Response(JSON.stringify({ data: { received: true, complete: false } }), { status: 200 })
    );

    await fillAndSubmitUpload({ fileSizeBytes: 6 * 1024 * 1024 });

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/session expired/i))
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("does not retry when the server returns 401", async () => {
    getTokenMock.mockResolvedValue("valid-token");
    fetchSpy.mockImplementation(async () =>
      new Response(JSON.stringify({ error: { message: "Unauthorized" } }), { status: 401 })
    );

    await fillAndSubmitUpload({ fileSizeBytes: 1024 });

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Unauthorized"))
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("still retries on a transient 503 then succeeds", async () => {
    getTokenMock.mockResolvedValue("valid-token");
    fetchSpy
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { received: true, complete: false } }), { status: 200 }));

    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /upload for myself/i })).toBeInTheDocument()
    );
    await waitFor(() =>
      expect(screen.getByLabelText(/audio file/i)).toBeInTheDocument()
    );

    const file = new File([new Uint8Array(1024)], "test.mp3", { type: "audio/mpeg" });
    await user.upload(screen.getByLabelText(/audio file/i) as HTMLInputElement, file);

    await user.click(screen.getByRole("radio", { name: "Classic" }));

    vi.useFakeTimers();
    try {
      fireEvent.submit(screen.getByLabelText(/audio file/i).closest("form")!);
      await vi.advanceTimersByTimeAsync(2000);
      await vi.runAllTimersAsync();

      expect(toast.success).toHaveBeenCalled();
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("AddSongPage — managed partnership upload", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  const samplePartnership = {
    id: "mp_1",
    user_id: "u1",
    leader_first_name: "Wendal",
    leader_last_name: "Smith",
    follower_first_name: "Lara",
    follower_last_name: "Jones",
    created_at: 1,
    updated_at: 2,
  };

  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
    getTokenMock.mockReset();
    getTokenMock.mockResolvedValue("fake-token");
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    apiGet.mockImplementation((path: string) => {
      if (path === "/v1/partners") return Promise.resolve([]);
      if (path === "/v1/auth/me") {
        return Promise.resolve(fx.authMe({ id: "u1", first_name: "Ann", last_name: "One" }));
      }
      if (path === "/v1/managed-partnerships") return Promise.resolve([samplePartnership]);
      return Promise.resolve([]);
    });
    fetchSpy = vi.spyOn(globalThis, "fetch") as ReturnType<typeof vi.spyOn>;
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("uploads via /v1/songs/upload/chunk with managed_partnership_id", async () => {
    fetchSpy.mockImplementation(async () =>
      new Response(JSON.stringify({ data: { received: true, complete: true, song: fx.song() }, meta: { version: "v1" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /upload for a managed partnership/i })).toBeInTheDocument()
    );
    await user.click(screen.getByRole("button", { name: /upload for a managed partnership/i }));

    await waitFor(() => {
      expect(screen.getByText(/leader: wendal smith · follower: lara jones/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole("radiogroup", { name: /^partner$/i })).toBeNull();

    await user.click(screen.getByRole("radio", { name: /^classic$/i }));

    const file = new File(["audio"], "routine.mp3", { type: "audio/mpeg" });
    await user.upload(screen.getByLabelText(/audio file/i), file);

    await user.click(screen.getByRole("button", { name: /upload song/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining("/v1/songs/upload/chunk"),
        expect.objectContaining({ method: "POST" })
      );
    });

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const body = init.body as FormData;
    expect(body.get("managed_partnership_id")).toBe("mp_1");
    expect(body.get("partner_id")).toBeNull();
    expect(body.get("division")).toBe("Classic");

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Song uploaded successfully.");
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(apiPost).not.toHaveBeenCalled();
  });
});

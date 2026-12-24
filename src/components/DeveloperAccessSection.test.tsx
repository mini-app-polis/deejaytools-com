// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { api } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), del: vi.fn(), postForm: vi.fn() },
}));
vi.mock("@/api/client", () => ({ useApiClient: () => api }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { toast } from "sonner";
import { fx } from "@/test/fixtures";
import { renderWithQueryClient } from "@/test/render";
import type { ApiDeveloperAccess, ApiDeveloperKey } from "@/schemas";
import DeveloperAccessSection from "./DeveloperAccessSection";

const KEY = `djt_0123456789abcdef_${"s".repeat(43)}`;

let access: ApiDeveloperAccess | null;
let keys: ApiDeveloperKey[];

beforeEach(() => {
  vi.clearAllMocks();
  access = null;
  keys = [];
  api.get.mockImplementation((path: string) =>
    Promise.resolve(path === "/v1/developer-access" ? access : path === "/v1/developer-access/keys" ? keys : undefined)
  );
});

function show() {
  return renderWithQueryClient(
    <MemoryRouter>
      <DeveloperAccessSection />
    </MemoryRouter>
  );
}

const asked = () => api.get.mock.calls.map(([path]) => path as string);

describe("asking for developer access", () => {
  it("sends what was typed, then shows it waiting, with no keys", async () => {
    api.post.mockImplementation(async () => (access = fx.developerAccess()));
    const user = userEvent.setup();
    show();

    await user.click(await screen.findByRole("button", { name: "Ask for access" }));
    await user.type(screen.getByLabelText("Platform name"), " Dance Calendar ");
    await user.type(screen.getByLabelText("Web address"), "https://calendar.example");
    await user.type(screen.getByLabelText("What it is for"), "Show event dates.");
    await user.click(screen.getByRole("button", { name: "Send request" }));

    expect(await screen.findByText("Waiting for approval")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledExactlyOnceWith("/v1/developer-access", {
      platform_name: "Dance Calendar",
      platform_url: "https://calendar.example",
      purpose: "Show event dates.",
    });
    expect(screen.queryByRole("button", { name: /ask/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Make a key" })).toBeNull();
    expect(asked()).not.toContain("/v1/developer-access/keys");
  });

  it.each(["calendar.example", "javascript:alert(1)", "https://user:pw@calendar.example", "https://"])(
    "refuses %s as a web address before sending",
    async (address) => {
      const user = userEvent.setup();
      show();
      await user.click(await screen.findByRole("button", { name: "Ask for access" }));
      await user.type(screen.getByLabelText("Platform name"), "Dance Calendar");
      await user.type(screen.getByLabelText("Web address"), address);
      await user.type(screen.getByLabelText("What it is for"), "Dates");
      await user.click(screen.getByRole("button", { name: "Send request" }));
      expect(await screen.findByText(/Give a web address starting with/)).toBeInTheDocument();
      expect(api.post).not.toHaveBeenCalled();
    }
  );

  it("keeps the form open with the API's reason when it is refused", async () => {
    api.post.mockRejectedValue(new Error("You have already asked for developer access."));
    access = fx.developerAccess({ status: "declined", decided_at: 1_750_000_000_000 });
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Ask again" }));
    // What was asked before is there to change.
    expect(screen.getByLabelText("Platform name")).toHaveValue("Dance Calendar");
    await user.click(screen.getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You have already asked for developer access."));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it.each([
    ["declined", "Not approved", /was declined/],
    ["withdrawn", "Access removed", /your keys no longer work/],
  ] as const)("says when access is %s, and lets them ask again", async (status, badge, text) => {
    access = fx.developerAccess({ status, decided_at: 1_750_000_000_000 });
    show();
    expect(await screen.findByText(badge)).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask again" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make a key" })).toBeNull();
  });

  it("shows a failed load with a retry", async () => {
    api.get.mockRejectedValue(new Error("server down"));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load developer access: server down");
    expect(screen.queryByRole("button", { name: /ask/i })).toBeNull();
  });
});

describe("an approved account's keys", () => {
  beforeEach(() => {
    access = fx.developerAccess({ status: "approved", decided_at: 1_750_000_000_000 });
  });

  it("lists each with its name and last use", async () => {
    keys = [
      fx.developerKey({ id: "b", label: "New server", last_used_at: null }),
      fx.developerKey({ id: "a", label: "Old server", last_used_at: Date.parse("2026-12-23T18:00:00") }),
    ];
    show();
    const list = await screen.findByRole("list", { name: "Keys" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent(/New server.*Never used/);
    expect(rows[1]).toHaveTextContent(/Old server.*Last used Dec 23, 2026, 6\sPM/);
    // Two is the most: another cannot be made until one goes.
    expect(screen.getByRole("button", { name: "Make a key" })).toBeDisabled();
    expect(screen.getByText(/You can have 2 keys at once/)).toBeInTheDocument();
  });

  it("shows a new key once, copies it, and keeps it nowhere", async () => {
    api.post.mockImplementation(async () => {
      keys = [fx.developerKey({ label: "Server" })];
      return { ...keys[0], key: KEY };
    });
    const user = userEvent.setup();
    const { queryClient, unmount } = show();

    await user.click(await screen.findByRole("button", { name: "Make a key" }));
    await user.type(screen.getByLabelText("Key name"), "Server");
    await user.click(screen.getByRole("button", { name: "Make key" }));

    expect(await screen.findByRole("group", { name: "Your new key" })).toHaveTextContent(KEY);
    expect(api.post).toHaveBeenCalledExactlyOnceWith("/v1/developer-access/keys", { label: "Server" });
    await user.click(screen.getByRole("button", { name: "Copy key" }));
    await expect(navigator.clipboard.readText()).resolves.toBe(KEY);

    const kept = () =>
      JSON.stringify([
        queryClient.getQueryCache().getAll().map((q) => q.state),
        queryClient.getMutationCache().getAll().map((m) => m.state),
        { ...localStorage },
        { ...sessionStorage },
      ]);
    expect(kept()).not.toContain(KEY);
    for (const spy of [toast.success, toast.error]) {
      expect(JSON.stringify(vi.mocked(spy).mock.calls)).not.toContain(KEY);
    }

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(document.body).not.toHaveTextContent(KEY);
    expect(await screen.findByRole("list", { name: "Keys" })).toHaveTextContent("Server");
    // Opening the dialog again starts a new key; the old one cannot come back.
    await user.click(screen.getByRole("button", { name: "Make a key" }));
    expect(screen.getByLabelText("Key name")).toHaveValue("");
    expect(document.body).not.toHaveTextContent(KEY);
    unmount();
    expect(kept()).not.toContain(KEY);
  });

  it("is not closed by a click outside while the key shows", async () => {
    api.post.mockResolvedValue({ ...fx.developerKey(), key: KEY });
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    show();
    await user.click(await screen.findByRole("button", { name: "Make a key" }));
    await user.type(screen.getByLabelText("Key name"), "Server");
    await user.click(screen.getByRole("button", { name: "Make key" }));
    await screen.findByRole("group", { name: "Your new key" });
    await user.click(document.body);
    expect(screen.getByRole("group", { name: "Your new key" })).toBeInTheDocument();
  });

  it("says why a key could not be made", async () => {
    api.post.mockRejectedValue(new Error("You already have 2 keys. Remove one before making another."));
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Make a key" }));
    await user.click(screen.getByRole("button", { name: "Make key" }));
    expect(await screen.findByText("Give the key a name")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Key name"), "Server");
    await user.click(screen.getByRole("button", { name: "Make key" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("You already have 2 keys. Remove one before making another.")
    );
  });

  it("removes a key only after it is confirmed", async () => {
    keys = [fx.developerKey({ id: "k/1", label: "Server" })];
    api.del.mockImplementation(async () => void (keys = []));
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Remove" }));
    expect(screen.getByRole("dialog", { name: "Remove this key?" })).toHaveTextContent("Server stops working at once");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(api.del).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(screen.getByRole("button", { name: "Remove key" }));
    expect(await screen.findByText("No keys yet.")).toBeInTheDocument();
    expect(api.del).toHaveBeenCalledExactlyOnceWith("/v1/developer-access/keys/k%2F1");
  });
});

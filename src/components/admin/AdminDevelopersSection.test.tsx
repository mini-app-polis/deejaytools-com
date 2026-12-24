// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { api } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), del: vi.fn(), postForm: vi.fn() },
}));
vi.mock("@/api/client", () => ({ useApiClient: () => api }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { toast } from "sonner";
import { Tabs } from "@/components/ui/tabs";
import { fx } from "@/test/fixtures";
import { renderWithQueryClient } from "@/test/render";
import type { ApiAdminDeveloperAccess } from "@/schemas";
import AdminDevelopersSection from "./AdminDevelopersSection";

const T = 1_750_000_000_000;
let all: ApiAdminDeveloperAccess[];

beforeEach(() => {
  vi.clearAllMocks();
  all = [
    fx.adminDeveloperAccess({ user_id: "u/1", platform_name: "Waiting One", first_name: "Ada", last_name: "Lee" }),
    fx.adminDeveloperAccess({
      user_id: "u2", platform_name: "Live One", status: "approved", decided_at: T, key_count: 2, last_used_at: null,
    }),
    fx.adminDeveloperAccess({ user_id: "u3", platform_name: "Past One", status: "withdrawn", decided_at: T }),
  ];
  api.get.mockImplementation(async () => all);
  api.post.mockImplementation(async (path: string) => {
    const status = path.endsWith("/approve") ? "approved" : path.endsWith("/decline") ? "declined" : "withdrawn";
    const id = decodeURIComponent(path.split("/")[4]);
    all = all.map((a) => (a.user_id === id ? { ...a, status, decided_at: T, key_count: 0 } : a));
    return all.find((a) => a.user_id === id);
  });
});

const show = (open = true) =>
  renderWithQueryClient(
    <Tabs value="developers">
      <AdminDevelopersSection open={open} />
    </Tabs>
  );
const group = (name: string) => within(screen.getByRole("region", { name }));

describe("AdminDevelopersSection", () => {
  it("shows who is waiting, who has access, and who had it", async () => {
    show();
    expect(await screen.findByText("Waiting One")).toBeInTheDocument();
    const waiting = group("Waiting");
    expect(waiting.getByText("Ada Lee · user@example.com")).toBeInTheDocument();
    expect(waiting.getByRole("link", { name: "https://calendar.example" })).toHaveAttribute("rel", "noopener noreferrer");
    expect(waiting.getByText("Show event dates.")).toBeInTheDocument();
    expect(group("Approved").getByText(/2 keys · Never used/)).toBeInTheDocument();
    expect(group("Approved").queryByRole("button", { name: "Approve" })).toBeNull();
    expect(group("Declined and removed").getByText("Access removed")).toBeInTheDocument();
    expect(group("Declined and removed").queryByRole("button")).toBeNull();
  });

  it.each([
    ["Approve", "approve", "Approved", "Waiting One approved"],
    ["Decline", "decline", "Declined and removed", "Waiting One declined"],
  ])("%s decides a request", async (button, path, lands, said) => {
    show();
    await userEvent.setup().click(await screen.findByRole("button", { name: button }));
    await waitFor(() => expect(group(lands).getByText("Waiting One")).toBeInTheDocument());
    expect(api.post).toHaveBeenCalledExactlyOnceWith(`/v1/admin/developer-access/u%2F1/${path}`, undefined);
    expect(toast.success).toHaveBeenCalledWith(said);
    expect(screen.getByText("No requests waiting.")).toBeInTheDocument();
  });

  it("removes access only after it is confirmed", async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Remove access" }));
    const dialog = within(screen.getByRole("dialog", { name: "Remove access?" }));
    expect(dialog.getByText(/stops working at once/)).toHaveTextContent("Live One");
    expect(api.post).not.toHaveBeenCalled();
    await user.click(dialog.getByRole("button", { name: "Remove access" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.post).toHaveBeenCalledExactlyOnceWith("/v1/admin/developer-access/u2/withdraw", undefined);
    expect(group("Declined and removed").getByText("Live One")).toBeInTheDocument();
  });

  it("says why a decision was refused, and reads the list again", async () => {
    api.post.mockRejectedValue(new Error("This request has already been decided."));
    show();
    await userEvent.setup().click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This request has already been decided."));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  });

  it("asks for nothing while another admin section is open", () => {
    show(false);
    expect(api.get).not.toHaveBeenCalled();
  });

  it("shows a failed load with a retry", async () => {
    api.get.mockRejectedValue(new Error("server down"));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load developer access: server down");
  });
});

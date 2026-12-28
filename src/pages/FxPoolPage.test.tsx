// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fx } from "@/test/fixtures";

const { apiGet, apiPost, apiPatch, apiDel, apiClient, toastError, toastSuccess, upload, chunked } = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  const patch = vi.fn();
  const del = vi.fn();
  const upload = vi.fn();
  return {
    apiGet: get,
    apiPost: post,
    apiPatch: patch,
    apiDel: del,
    apiClient: { get, post, patch, put: vi.fn(), del, postForm: vi.fn() },
    toastError: vi.fn(),
    toastSuccess: vi.fn(),
    upload,
    chunked: {
      progress: { stage: "idle", progress: 0, bytesSent: 0, retry: null } as {
        stage: string;
        progress: number;
        bytesSent: number;
        retry: null;
      },
      interrupted: null as Error | null,
    },
  };
});
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));
vi.mock("sonner", () => ({ toast: { error: toastError, success: toastSuccess } }));
vi.mock("@clerk/clerk-react", () => ({ useAuth: () => ({ getToken: vi.fn() }) }));
vi.mock("@/hooks/useChunkedUpload", () => ({
  useChunkedUpload: () => ({
    progress: chunked.progress,
    interrupted: chunked.interrupted,
    upload,
    clearInterrupted: vi.fn(),
  }),
}));
const me = vi.hoisted(() => ({
  me: { id: "user_em" } as { id: string } | null,
  loading: false,
  error: null as string | null,
  isAdmin: false,
  eventRoles: [] as { event_id: string; role: string }[],
  reload: vi.fn(),
}));
vi.mock("@/hooks/useAuthMe", () => ({ useAuthMe: () => me }));

import FxPoolPage from "./FxPoolPage";
import { renderWithQueryClient } from "@/test/render";

const stingers = fx.fxCategory({ id: "cat-1", name: "Stingers", song_count: 2 });
const bumpers = fx.fxCategory({ id: "cat-2", name: "Bumpers", song_count: 0 });
const songs = [
  fx.fxSong({ id: "fx-1", title: "Air Horn", editable: true, event_count: 2 }),
  fx.fxSong({ id: "fx-2", title: "Rewind", ready: false, uploaded_by_name: "", event_count: 1 }),
  fx.fxSong({ id: "fx-3", title: "Siren", category_id: "cat-2", category_name: "Bumpers", editable: true }),
];

function routes(cats: unknown = [stingers, bumpers], list: unknown = songs) {
  apiGet.mockImplementation((p: string) => {
    const answer = p === "/v1/fx/categories" ? cats : p === "/v1/fx/songs" ? list : [];
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  });
}

function render(path = "/fx") {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/fx" element={<FxPoolPage />} />
        <Route path="/" element={<p>home page</p>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  for (const fn of [apiGet, apiPost, apiPatch, apiDel, toastError, toastSuccess, upload, me.reload]) fn.mockReset();
  Object.assign(me, {
    me: { id: "user_em" },
    loading: false,
    error: null,
    isAdmin: false,
    eventRoles: [{ event_id: "ev-1", role: "event-manager" }],
  });
  chunked.progress = { stage: "idle", progress: 0, bytesSent: 0, retry: null };
  chunked.interrupted = null;
  routes();
});

afterEach(() => vi.restoreAllMocks());

describe("FxPoolPage access", () => {
  it("sends someone with no staff role home", async () => {
    me.eventRoles = [];
    render();
    expect(await screen.findByText("home page")).toBeInTheDocument();
  });

  it("shows a loading state, then the auth error with a retry", () => {
    me.loading = true;
    const { unmount } = render();
    expect(screen.queryByText("FX pool")).toBeNull();
    unmount();
    me.loading = false;
    me.me = null;
    me.error = "auth down";
    render();
    fireEvent.click(screen.getByRole("button", { name: /retry|try again/i }));
    expect(me.reload).toHaveBeenCalled();
  });

  it("lets a DJ browse, without uploading or editing", async () => {
    me.eventRoles = [{ event_id: "ev-1", role: "dj" }];
    // The API marks nothing editable for a DJ: they upload nothing.
    routes([stingers, bumpers], songs.map((s) => ({ ...s, editable: false })));
    render();
    expect(await screen.findByText("Air Horn")).toBeInTheDocument();
    expect(screen.queryByText("Add to the pool")).toBeNull();
    expect(screen.queryByText("Categories")).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});

describe("FxPoolPage songs", () => {
  it("opens on the category in the URL", async () => {
    render("/fx?category=cat-2");
    expect(await screen.findByRole("heading", { name: "Bumpers" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Stingers" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Filter by category" })).toHaveValue("cat-2");
  });

  it("lists the pool by category, and filters by one", async () => {
    render();
    expect(await screen.findByText("Air Horn")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Stingers" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Bumpers" })).toBeInTheDocument();
    expect(screen.getByText("Processing")).toBeInTheDocument();
    expect(screen.getByText(/added by someone · on 1 event$/)).toBeInTheDocument();
    expect(screen.getByText(/added by Eve Manager · on 2 events$/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Filter by category" }), { target: { value: "cat-2" } });
    expect(screen.queryByText("Air Horn")).toBeNull();
    expect(screen.getByText("Siren")).toBeInTheDocument();
  });

  it("files songs under their sub-category, and a category's filter takes them in", async () => {
    const walkOn = fx.fxCategory({ id: "w", name: "Walk-on" });
    const judge = fx.fxCategory({ id: "j", name: "Judge", parent_id: "w" });
    routes(
      [walkOn, judge, stingers],
      [
        fx.fxSong({ id: "fx-7", title: "Lights", category_id: "w", category_name: "Walk-on" }),
        fx.fxSong({ id: "fx-8", title: "Gavel", category_id: "j", category_name: "Walk-on", subcategory_name: "Judge" }),
        fx.fxSong({ id: "fx-9", title: "Air Horn" }),
      ]
    );
    render();
    expect(await screen.findByRole("heading", { name: "Walk-on › Judge" })).toBeInTheDocument();
    const filter = screen.getByRole("combobox", { name: "Filter by category" });
    expect(within(filter).getByRole("option", { name: "Walk-on › Judge" })).toBeInTheDocument();
    fireEvent.change(filter, { target: { value: "w" } });
    expect(screen.getByText("Lights")).toBeInTheDocument();
    expect(screen.getByText("Gavel")).toBeInTheDocument();
    expect(screen.queryByText("Air Horn")).toBeNull();
    fireEvent.change(filter, { target: { value: "j" } });
    expect(screen.queryByText("Lights")).toBeNull();
    expect(screen.getByText("Gavel")).toBeInTheDocument();
  });

  it("says when there are no songs, and shows a load failure", async () => {
    routes([stingers], []);
    const { unmount } = render();
    expect(await screen.findByText("No FX here yet.")).toBeInTheDocument();
    unmount();
    routes([stingers], new Error("down"));
    render();
    expect(await screen.findByText(/Couldn't load the FX pool: down/)).toBeInTheDocument();
    routes([stingers], []);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No FX here yet.")).toBeInTheDocument();
  });

  it("edits a song the caller uploaded, and cancels", async () => {
    apiPatch.mockResolvedValue(fx.fxSong({ id: "fx-1", title: "Big Horn", editable: true }));
    render();
    const row = (await screen.findByText("Air Horn")).closest("div.rounded-lg") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Edit" }));
    fireEvent.click(within(row).getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(row).getByRole("button", { name: "Edit" }));
    fireEvent.change(within(row).getByLabelText("Title"), { target: { value: " Big Horn " } });
    fireEvent.change(within(row).getByLabelText("Category"), { target: { value: "cat-2" } });
    fireEvent.click(within(row).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith("/v1/fx/songs/fx-1", { title: "Big Horn", category_id: "cat-2" })
    );
    expect(toastSuccess).toHaveBeenCalled();
  });

  it("reports a failed edit", async () => {
    apiPatch.mockRejectedValue(new Error("not yours"));
    render();
    const row = (await screen.findByText("Air Horn")).closest("div.rounded-lg") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Edit" }));
    fireEvent.click(within(row).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("not yours"));
  });

  it("removes a song after confirming, keeps it when not, and reports a failure", async () => {
    const confirm = vi.spyOn(window, "confirm");
    render();
    const row = (await screen.findByText("Air Horn")).closest("div.rounded-lg") as HTMLElement;

    confirm.mockReturnValueOnce(false);
    fireEvent.click(within(row).getByRole("button", { name: "Remove" }));
    expect(confirm.mock.calls[0][0]).toMatch(/stays on the 2 events/);
    expect(apiDel).not.toHaveBeenCalled();

    confirm.mockReturnValueOnce(true);
    apiDel.mockResolvedValueOnce({ deleted: true });
    fireEvent.click(within(row).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(apiDel).toHaveBeenCalledWith("/v1/fx/songs/fx-1"));
    expect(toastSuccess).toHaveBeenCalledWith('Removed "Air Horn" from the pool');

    const siren = (await screen.findByText("Siren")).closest("div.rounded-lg") as HTMLElement;
    confirm.mockReturnValueOnce(true);
    apiDel.mockRejectedValueOnce(new Error("gone"));
    fireEvent.click(within(siren).getByRole("button", { name: "Remove" }));
    expect(confirm.mock.calls.at(-1)![0]).toBe('Remove "Siren" from the pool?');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("gone"));
  });
});

describe("FxPoolPage upload", () => {
  const file = new File([new Uint8Array(10)], "Big Horn.mp3", { type: "audio/mpeg" });

  async function pick(f: File = file) {
    fireEvent.change(await screen.findByLabelText("Audio file"), { target: { files: [f] } });
  }

  it("uploads in chunks to the FX endpoint, then refreshes the pool", async () => {
    upload.mockResolvedValue(undefined);
    render();
    await pick();
    // The title defaults to the file's name.
    expect(screen.getByLabelText("Title")).toHaveValue("Big Horn");
    fireEvent.change(screen.getByLabelText("Category", { selector: "#fx-category" }), { target: { value: "cat-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));
    await waitFor(() => expect(upload).toHaveBeenCalled());
    const [options, resume] = upload.mock.calls[0];
    expect(options.file).toBe(file);
    expect(options.endpoint.path()).toBe("/v1/fx/songs/upload/chunk");
    expect(options.buildFormFields()).toEqual({ title: "Big Horn", category_id: "cat-1" });
    expect(resume).toBeNull();
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Added "Big Horn" to the pool'));
  });

  it("asks for each field before uploading", async () => {
    render();
    const submit = await screen.findByRole("button", { name: "Upload" });
    fireEvent.click(submit);
    await waitFor(() => expect(toastError).toHaveBeenLastCalledWith("Choose a file"));
    await pick(Object.defineProperty(new File([""], "huge.wav"), "size", { value: 200 * 1024 * 1024 }));
    fireEvent.click(submit);
    await waitFor(() => expect(toastError).toHaveBeenLastCalledWith("The file is over 100 MB"));
    await pick();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "  " } });
    fireEvent.click(submit);
    await waitFor(() => expect(toastError).toHaveBeenLastCalledWith("Give it a title"));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Horn" } });
    fireEvent.click(submit);
    await waitFor(() => expect(toastError).toHaveBeenLastCalledWith("Choose a category"));
    expect(upload).not.toHaveBeenCalled();
  });

  it("reports a failed upload and offers the resume", async () => {
    upload.mockRejectedValue(new Error("connection dropped"));
    chunked.interrupted = new Error("The upload stopped");
    render();
    await pick();
    fireEvent.change(screen.getByLabelText("Category", { selector: "#fx-category" }), { target: { value: "cat-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("connection dropped"));
    fireEvent.click(screen.getByRole("button", { name: "Retry upload" }));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
    expect(upload.mock.calls[1][1]).toBe(chunked.interrupted);
  });

  it("shows the upload in progress", async () => {
    chunked.progress = { stage: "uploading", progress: 40, bytesSent: 4, retry: null };
    render();
    expect(await screen.findByRole("button", { name: "Uploading…" })).toBeDisabled();
  });

  it("says when there is no category to upload into yet", async () => {
    routes([], []);
    render();
    expect(await screen.findByText(/no categories yet/)).toBeInTheDocument();
  });
});

describe("FxPoolPage categories (admin)", () => {
  beforeEach(() => {
    me.isAdmin = true;
    me.eventRoles = [];
  });

  it("adds, renames and deletes a category", async () => {
    apiPost.mockResolvedValue(fx.fxCategory({ id: "cat-3", name: "Walk-ons" }));
    apiPatch.mockResolvedValue(fx.fxCategory({ id: "cat-2", name: "Beds" }));
    apiDel.mockResolvedValue({ deleted: true });
    render();
    fireEvent.change(await screen.findByRole("textbox", { name: "New category" }), { target: { value: " Walk-ons " } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith("/v1/fx/categories", { name: "Walk-ons" }));

    const cards = screen.getAllByText(/song|songs/).map((n) => n.closest("div.rounded-lg") as HTMLElement);
    const bumpersRow = cards.find((c) => c && within(c).queryByText("Bumpers"))!;
    fireEvent.click(within(bumpersRow).getByRole("button", { name: "Rename" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(bumpersRow).getByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByRole("textbox", { name: "New name for Bumpers" }), { target: { value: "Beds" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Save" })[0]);
    await waitFor(() => expect(apiPatch).toHaveBeenCalledWith("/v1/fx/categories/cat-2", { name: "Beds" }));

    // Stingers has songs: its delete is off.
    const deletes = screen.getAllByRole("button", { name: "Delete" });
    expect(deletes[0]).toBeDisabled();
    fireEvent.click(deletes[1]);
    await waitFor(() => expect(apiDel).toHaveBeenCalledWith("/v1/fx/categories/cat-2"));
  });

  it("adds a sub-category under a category", async () => {
    apiPost.mockResolvedValue(fx.fxCategory({ id: "cat-4", name: "Judge", parent_id: "cat-1" }));
    render();
    fireEvent.change(await screen.findByRole("textbox", { name: "New category" }), { target: { value: "Judge" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Under" }), { target: { value: "cat-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/v1/fx/categories", { name: "Judge", parent_id: "cat-1" })
    );
  });

  it("reports each failure", async () => {
    apiPost.mockRejectedValue(new Error("taken"));
    apiPatch.mockRejectedValue(new Error("taken too"));
    apiDel.mockRejectedValue("x");
    render();
    fireEvent.change(await screen.findByRole("textbox", { name: "New category" }), { target: { value: "Stingers" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("taken"));

    fireEvent.click(screen.getAllByRole("button", { name: "Rename" })[1]);
    fireEvent.click(screen.getAllByRole("button", { name: "Save" })[0]);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("taken too"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[1]);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't delete the category"));
  });
});

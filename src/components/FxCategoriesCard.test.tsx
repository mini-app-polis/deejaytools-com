// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fx } from "@/test/fixtures";

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));

import FxCategoriesCard from "./FxCategoriesCard";

const categories = [
  fx.fxCategory({ id: "w", name: "Walk-on" }),
  fx.fxCategory({ id: "j", name: "Judge", parent_id: "w", song_count: 2 }),
  fx.fxCategory({ id: "s", name: "Stingers" }),
];

function setup() {
  const onCreate = vi.fn().mockResolvedValue(undefined);
  const onRename = vi.fn().mockResolvedValue(undefined);
  const onDelete = vi.fn().mockResolvedValue(undefined);
  render(
    <FxCategoriesCard
      title="Categories"
      badge="Admin"
      intro="Shared."
      categories={categories}
      onCreate={onCreate}
      onRename={onRename}
      onDelete={onDelete}
    />
  );
  return { onCreate, onRename, onDelete };
}

const rowOf = (name: string) => screen.getByText(name, { selector: "span.font-medium" }).closest("div.rounded-lg") as HTMLElement;

beforeEach(() => toastError.mockReset());

describe("FxCategoriesCard", () => {
  it("lists each category with its sub-categories, and guards deletes", () => {
    setup();
    expect(screen.getByText("Admin")).toBeInTheDocument();
    expect(screen.getByText("Shared.")).toBeInTheDocument();
    // Walk-on has a sub-category, Judge has songs: neither is deleted; Stingers is.
    expect(within(rowOf("Walk-on")).getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(within(rowOf("Walk-on")).getByRole("button", { name: "Delete" })).toHaveAttribute(
      "title",
      "Delete its sub-categories first"
    );
    expect(within(rowOf("Judge")).getByRole("button", { name: "Delete" })).toHaveAttribute(
      "title",
      "Move or remove its songs first"
    );
    expect(within(rowOf("Stingers")).getByRole("button", { name: "Delete" })).toBeEnabled();
    // Only top-level categories take sub-categories.
    const under = screen.getByLabelText("Under");
    expect(within(under).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Top level",
      "Under Walk-on",
      "Under Stingers",
    ]);
  });

  it("adds a category, then a sub-category under one", async () => {
    const { onCreate } = setup();
    fireEvent.change(screen.getByLabelText("New category"), { target: { value: " Bumpers " } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith("Bumpers", null));
    await waitFor(() => expect(screen.getByLabelText("New category")).toHaveValue(""));

    fireEvent.change(screen.getByLabelText("Under"), { target: { value: "w" } });
    fireEvent.change(screen.getByLabelText("New category"), { target: { value: "Competitor" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(onCreate).toHaveBeenLastCalledWith("Competitor", "w"));
  });

  it("reports a failed add", async () => {
    const { onCreate } = setup();
    onCreate.mockRejectedValueOnce(new Error("taken"));
    fireEvent.change(screen.getByLabelText("New category"), { target: { value: "Walk-on" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("taken"));
  });

  it("renames, cancels, and reports a failed rename", async () => {
    const { onRename } = setup();
    fireEvent.click(within(rowOf("Stingers")).getByRole("button", { name: "Rename" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("New name for Stingers")).toBeNull();

    fireEvent.click(within(rowOf("Stingers")).getByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByLabelText("New name for Stingers"), { target: { value: "Hits" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onRename).toHaveBeenCalledWith("s", "Hits"));
    await waitFor(() => expect(screen.queryByLabelText("New name for Stingers")).toBeNull());

    onRename.mockRejectedValueOnce("nope");
    fireEvent.click(within(rowOf("Judge")).getByRole("button", { name: "Rename" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't rename the category"));
  });

  it("deletes an empty category, and reports a failure", async () => {
    const { onDelete } = setup();
    fireEvent.click(within(rowOf("Stingers")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith("s"));
    onDelete.mockRejectedValueOnce(new Error("in use"));
    await waitFor(() => expect(within(rowOf("Stingers")).getByRole("button", { name: "Delete" })).toBeEnabled());
    fireEvent.click(within(rowOf("Stingers")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("in use"));
  });
});

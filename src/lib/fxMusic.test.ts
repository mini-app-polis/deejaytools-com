import { describe, expect, it } from "vitest";
import { categoryChoices, categoryPath, categoryTree, formatSize, groupByCategory, notOnEvent } from "./fxMusic";
import { fx } from "@/test/fixtures";
import type { ApiEventFx, ApiFxSong } from "@/schemas";

const song = (id: string, category_name: string | null, subcategory_name: string | null = null): ApiFxSong => ({
  id,
  title: id,
  category_id: category_name,
  category_name,
  subcategory_name,
  original_filename: `${id}.mp3`,
  mime_type: "audio/mpeg",
  size_bytes: 1,
  ready: true,
  uploaded_by_user_id: "u",
  uploaded_by_name: "U",
  editable: false,
  event_count: 0,
  created_at: 0,
  updated_at: 0,
});

describe("fxMusic", () => {
  it("formats sizes", () => {
    expect(formatSize(10)).toBe("1 KB");
    expect(formatSize(812 * 1024)).toBe("812 KB");
    expect(formatSize(3.4 * 1024 * 1024)).toBe("3.4 MB");
  });

  it("groups by category in the order listed, with no category last as listed", () => {
    const groups = groupByCategory([song("a", "Bumpers"), song("b", "Bumpers"), song("c", "Stingers"), song("d", null)]);
    expect(groups.map((g) => [g.category, g.items.map((i) => i.id)])).toEqual([
      ["Bumpers", ["a", "b"]],
      ["Stingers", ["c"]],
      ["Uncategorized", ["d"]],
    ]);
  });

  it("groups a sub-category's songs on their own, after the category's", () => {
    const groups = groupByCategory([song("a", "Walk-on"), song("b", "Walk-on", "Judge"), song("c", "Walk-on", "Judge")]);
    expect(groups.map((g) => [g.category, g.items.map((i) => i.id)])).toEqual([
      ["Walk-on", ["a"]],
      ["Walk-on › Judge", ["b", "c"]],
    ]);
    expect(categoryPath({ category_name: null, subcategory_name: null })).toBe("Uncategorized");
  });

  it("builds the category tree and its choices", () => {
    const categories = [
      fx.fxCategory({ id: "w", name: "Walk-on" }),
      fx.fxCategory({ id: "c", name: "Competitor", parent_id: "w" }),
      fx.fxCategory({ id: "j", name: "Judge", parent_id: "w" }),
      fx.fxCategory({ id: "s", name: "Stingers" }),
      fx.fxCategory({ id: "x", name: "Orphan", parent_id: "gone" }),
    ];
    expect(categoryTree(categories).map((b) => [b.category.id, b.subs.map((s) => s.id)])).toEqual([
      ["w", ["c", "j"]],
      ["s", []],
    ]);
    expect(categoryChoices(categories)).toEqual([
      { id: "w", label: "Walk-on" },
      { id: "c", label: "Walk-on › Competitor" },
      { id: "j", label: "Walk-on › Judge" },
      { id: "s", label: "Stingers" },
    ]);
  });

  it("leaves out pool songs already on the event", () => {
    const onEvent = [{ fx_song_id: "a" }] as ApiEventFx[];
    expect(notOnEvent([song("a", "X"), song("b", "X")], onEvent).map((s) => s.id)).toEqual(["b"]);
  });
});

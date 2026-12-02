import { describe, expect, it } from "vitest";
import { formatSize, groupByCategory, notOnEvent } from "./fxMusic";
import type { ApiEventFx, ApiFxSong } from "@/schemas";

const song = (id: string, category_name: string | null): ApiFxSong => ({
  id,
  title: id,
  category_id: category_name,
  category_name,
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

  it("leaves out pool songs already on the event", () => {
    const onEvent = [{ fx_song_id: "a" }] as ApiEventFx[];
    expect(notOnEvent([song("a", "X"), song("b", "X")], onEvent).map((s) => s.id)).toEqual(["b"]);
  });
});

import type { ApiEventFx, ApiFxSong } from "@/schemas";

/** The largest FX file the API takes: one request, under its 11 MiB body limit. */
export const FX_MAX_BYTES = 10 * 1024 * 1024;

/** What a song with no category is listed under. */
export const UNCATEGORIZED = "Uncategorized";

/** A byte count as a short size: "812 KB", "3.4 MB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Items grouped by their category's name, in the order the API listed them
 * (by category, then title), each group keeping that order.
 */
export function groupByCategory<T extends { category_name: string | null }>(
  items: readonly T[]
): { category: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = item.category_name ?? UNCATEGORIZED;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups].map(([category, grouped]) => ({ category, items: grouped }));
}

/** The pool songs not yet added to the event. */
export function notOnEvent(pool: readonly ApiFxSong[], onEvent: readonly ApiEventFx[]): ApiFxSong[] {
  const added = new Set(onEvent.map((f) => f.fx_song_id));
  return pool.filter((s) => !added.has(s.id));
}

import type { ApiEventFx, ApiFxCategory, ApiFxSong } from "@/schemas";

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
 * Items grouped by their category, and sub-category when they have one
 * ("Walk-on › Judge"), in the order the API listed them (by category,
 * sub-category, then title), each group keeping that order.
 */
export function groupByCategory<T extends { category_name: string | null; subcategory_name: string | null }>(
  items: readonly T[]
): { category: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = categoryPath(item);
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

/** A top-level category with its sub-categories, as the API lists them. */
export type CategoryBranch = { category: ApiFxCategory; subs: ApiFxCategory[] };

/** Categories as a tree, one level deep, keeping the API's order. */
export function categoryTree(categories: readonly ApiFxCategory[]): CategoryBranch[] {
  const branches = new Map<string, CategoryBranch>();
  for (const c of categories) if (c.parent_id === null) branches.set(c.id, { category: c, subs: [] });
  for (const c of categories) if (c.parent_id !== null) branches.get(c.parent_id)?.subs.push(c);
  return [...branches.values()];
}

/** The choices for a song's category: each top-level one, then its sub-categories as "Walk-on › Judge". */
export function categoryChoices(categories: readonly ApiFxCategory[]): { id: string; label: string }[] {
  return categoryTree(categories).flatMap(({ category, subs }) => [
    { id: category.id, label: category.name },
    ...subs.map((s) => ({ id: s.id, label: `${category.name} › ${s.name}` })),
  ]);
}

/** Where a song sits: "Walk-on", or "Walk-on › Judge" in a sub-category. */
export function categoryPath(item: { category_name: string | null; subcategory_name: string | null }): string {
  const top = item.category_name ?? UNCATEGORIZED;
  return item.subcategory_name ? `${top} › ${item.subcategory_name}` : top;
}

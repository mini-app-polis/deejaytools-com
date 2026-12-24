import type { ApiDeveloperAccess } from "@/schemas";

/** Live keys an account may have at once: the one in use, and the one replacing it. */
export const MAX_DEVELOPER_KEYS = 2;

/** How many requests a minute each platform has, across its keys (api-deejaytools ADR-0021). */
export const PLATFORM_REQUESTS_PER_MINUTE = 30;

/** Where a request for developer access stands, in the reader's words. */
export const DEVELOPER_ACCESS_LABELS: Record<ApiDeveloperAccess["status"], string> = {
  requested: "Waiting for approval",
  approved: "Approved",
  declined: "Not approved",
  withdrawn: "Access removed",
};

/** A day, as "Dec 23, 2026". */
export function formatDay(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { dateStyle: "medium" });
}

/** When a key was last used. The API keeps it to the hour, so no minutes are shown. */
export function formatLastUsed(ts: number | null): string {
  if (ts === null) return "Never used";
  const hour = new Date(ts).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
  });
  return `Last used ${hour}`;
}

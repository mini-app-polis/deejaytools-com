import { useCallback } from "react";
import { useEndpointQuery } from "@/api/queries";
import { endpoints } from "@/api/endpoints";
import { useDivisions, type DivisionList } from "@/hooks/useDivisions";
import { OTHER_DIVISION } from "@/schemas";

export type EventDivisionList = DivisionList & {
  /** The shared divisions the event chose; the whole shared list when it chose none. */
  shared: readonly string[];
  /** The event's own divisions, in the order they were added. */
  own: readonly string[];
  /** Whether the event chose its divisions. */
  chosen: boolean;
};

const NO_GROUPS: readonly (readonly string[])[] = [];
const NO_NAMES: readonly string[] = [];

/**
 * The divisions an event runs, read from GET /v1/events/:id/divisions
 * (api-deejaytools ADR-0018): the shared divisions it chose, in the shared
 * list's groups, then its own, then Other. Submitting to the event, checking
 * in for it, its sessions and moving its entries all pick from this list.
 *
 * Without an event it is the shared list (GET /v1/divisions), the choices for
 * uploading a song. Public, so it reads before sign-in.
 */
export function useEventDivisions(eventId: string | null | undefined): EventDivisionList {
  const shared = useDivisions();
  const query = useEndpointQuery(endpoints.events.divisions, {
    params: { id: eventId ?? "" },
    enabled: !!eventId,
  });
  const { data, error, isFetching, refetch } = query;
  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);

  if (!eventId) {
    return {
      ...shared,
      shared: shared.divisions.filter((d) => d !== OTHER_DIVISION),
      own: NO_NAMES,
      chosen: false,
    };
  }
  const failed = error !== null && !isFetching;
  return {
    groups: data?.groups ?? NO_GROUPS,
    divisions: data?.divisions ?? NO_NAMES,
    shared: data?.shared ?? NO_NAMES,
    own: data?.own ?? NO_NAMES,
    chosen: data?.chosen ?? false,
    loading: data === undefined && !failed,
    error: failed ? error.message || "Could not load the event's divisions" : null,
    retry,
  };
}

import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import { formatMoney } from "@/lib/money";

/** The price changes about never, and the API decides it again when someone buys. */
const OFFER_STALE_MS = 5 * 60_000;

/**
 * Whether an event can be bought, and for how much. Anything short of a price,
 * a failed request included, is "not now": nothing offers what cannot be had.
 */
export function useEventOffer(): { loading: boolean; price: string | null } {
  const { data, isLoading } = useEndpointQuery(endpoints.eventPurchases.offer, { staleTime: OFFER_STALE_MS });
  const price =
    data?.available && data.amount !== null && data.currency !== null ? formatMoney(data.amount, data.currency) : null;
  return { loading: isLoading, price };
}

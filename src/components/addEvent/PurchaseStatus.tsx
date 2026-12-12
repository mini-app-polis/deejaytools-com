import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import { queryKey } from "@/api/queryKeys";
import AddEventForm from "@/components/addEvent/AddEventForm";
import AuthMeError from "@/components/AuthMeError";
import QueryError from "@/components/QueryError";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthMe } from "@/hooks/useAuthMe";
import { useEventOffer } from "@/hooks/useEventOffer";
import { eventPortalPath } from "@/lib/eventRoles";
import type { ApiEventPurchase } from "@/schemas";

/** How often the API is asked while a payment is being confirmed, and then, once it takes long. */
export const CONFIRM_POLL_MS = 3_000;
const SLOW_POLL_MS = 15_000;
/** Answers after which it is taking more than a few seconds: about a minute. */
const SLOW_AFTER = 20;

/**
 * How a purchase stands after the payment page: being confirmed, then the new
 * event. It only repeats what the API says.
 */
export default function PurchaseStatus({ id, canBuy }: { id: string; canBuy: boolean }) {
  const { me, error: meError, reload } = useAuthMe();
  const purchase = useEndpointQuery(endpoints.eventPurchases.get, {
    params: { id },
    enabled: me !== null,
    staleTime: 0,
    refetchInterval: (query) =>
      query.state.data?.status !== "pending"
        ? false
        : query.state.dataUpdateCount < SLOW_AFTER
          ? CONFIRM_POLL_MS
          : SLOW_POLL_MS,
  });
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER * CONFIRM_POLL_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!me && meError) return <AuthMeError message={meError} onRetry={() => void reload()} />;
  if (!purchase.data) {
    return purchase.error ? (
      <QueryError what="your event" error={purchase.error} onRetry={() => void purchase.refetch()} />
    ) : (
      <Skeleton className="h-32 w-full" />
    );
  }
  const bought = purchase.data;
  const name = <span translate="no">{bought.name}</span>;

  switch (bought.status) {
    case "pending":
      return (
        <section role="status" className="space-y-2">
          <h2 className="text-lg font-medium">Confirming your payment…</h2>
          <p className="text-sm text-muted-foreground">
            {slow ? (
              <>
                This is taking longer than usual. You can close this page: once the payment is confirmed, {name} is
                added and we email you the link. Haven&apos;t paid yet?{" "}
                <Link to="/add-event" className="text-primary underline underline-offset-2">
                  Go back to the payment
                </Link>
              </>
            ) : (
              <>This takes a few seconds. {name} is added as soon as it is done.</>
            )}
          </p>
        </section>
      );
    case "paid":
      return <Ready purchase={bought} />;
    case "failed":
    case "expired":
      return (
        <section className="space-y-4">
          <p role="status" className="text-sm">
            {bought.status === "failed"
              ? "The payment didn't go through, so your event was not added."
              : "This wasn't paid in time, so your event was not added."}{" "}
            {canBuy && "You can try again with the same details."}
          </p>
          {canBuy && <TryAgain purchase={bought} />}
        </section>
      );
    case "refunded":
    case "disputed":
      return (
        <p role="status" className="text-sm">
          The payment for {name} {bought.status === "refunded" ? "was refunded" : "is being disputed"}. Questions?{" "}
          <Link to="/feedback" className="text-primary underline underline-offset-2">
            Send us a note
          </Link>
        </p>
      );
  }
}

function TryAgain({ purchase }: { purchase: ApiEventPurchase }) {
  const { price } = useEventOffer();
  return <AddEventForm price={price} details={purchase} />;
}

/**
 * The new event. The person's roles are read again before the link shows: the
 * manage page lets in only someone known to hold the role.
 */
function Ready({ purchase }: { purchase: ApiEventPurchase }) {
  const client = useQueryClient();
  const [known, setKnown] = useState(false);
  useEffect(() => {
    let current = true;
    void Promise.all(
      [endpoints.auth.me, endpoints.events.list].map((e) => client.invalidateQueries({ queryKey: queryKey(e) }))
    ).then(() => {
      if (current) setKnown(true);
    });
    return () => {
      current = false;
    };
  }, [client]);

  const name = <span translate="no">{purchase.name}</span>;
  if (purchase.event_id === null) {
    return <p role="status" className="text-sm">{name} was added, and has been deleted since.</p>;
  }
  return (
    <section className="space-y-3">
      <div role="status">
        <h2 className="text-lg font-medium">{name} is ready</h2>
        <p className="text-sm text-muted-foreground">
          You are its event manager. Start by choosing its divisions, then add its floor trial sessions and your staff.
        </p>
      </div>
      {known ? (
        <Button asChild>
          <Link to={eventPortalPath(purchase.event_id, "event-manager")}>Set up your event</Link>
        </Button>
      ) : (
        <Button disabled>Set up your event</Button>
      )}
    </section>
  );
}

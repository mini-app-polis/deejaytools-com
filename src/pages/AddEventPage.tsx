import { SignInButton, useAuth } from "@clerk/clerk-react";
import { Link, useSearchParams } from "react-router-dom";
import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import AddEventForm from "@/components/addEvent/AddEventForm";
import PurchaseStatus from "@/components/addEvent/PurchaseStatus";
import AuthMeError from "@/components/AuthMeError";
import QueryError from "@/components/QueryError";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthMe } from "@/hooks/useAuthMe";
import { useEventOffer } from "@/hooks/useEventOffer";

export const ADD_EVENT_PATH = "/add-event";

const INCLUDED = [
  ["Floor trials", "Sessions with check-in from a phone, a fair queue, and a live view of who is up next."],
  ["Music", "Dancers send their songs in before the event, filed by division in a Drive folder you share with your DJs."],
  ["Registrations", "Bring in your registration list and see who has not sent music yet."],
  ["Your team", "Give your DJs and coordinators their own access to your event."],
  ["DJ songs", "Your DJs plan their songs together, and see when two of them picked the same one."],
] as const;

/**
 * Where an organizer gets their own event: what it includes, what it costs,
 * the event's details, and off to Stripe to pay. Open to anyone; signing in is
 * asked for before the form.
 *
 * Stripe sends the buyer back here with `?purchase=<id>`, and `&cancelled=1`
 * when they turned back. The address proves nothing: how the purchase stands
 * is always what the API says (PurchaseStatus).
 */
export default function AddEventPage() {
  const { isLoaded, isSignedIn } = useAuth();
  const [search] = useSearchParams();
  const { loading, price } = useEventOffer();
  const purchaseId = search.get("purchase");
  const cancelled = search.has("cancelled");
  const query = search.toString();
  const here = query ? `${ADD_EVENT_PATH}?${query}` : ADD_EVENT_PATH;

  return (
    <div className="max-w-2xl space-y-8">
      <div>
        <h1 className="page-title text-2xl">Add your event</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Run your West Coast Swing event&apos;s floor trials and music here, with you as its event manager.
        </p>
      </div>

      {isSignedIn && purchaseId && !cancelled ? (
        <PurchaseStatus key={purchaseId} id={purchaseId} canBuy={price !== null} />
      ) : (
        <>
          <Included />
          {loading || !isLoaded ? (
            <Skeleton className="h-40 w-full" />
          ) : price === null ? (
            <NotNow />
          ) : (
            <section className="space-y-4">
              <Price price={price} />
              {isSignedIn ? (
                <StartOrResume price={price} />
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <SignInButton forceRedirectUrl={here} signUpForceRedirectUrl={here}>
                    <Button>Sign in to add your event</Button>
                  </SignInButton>
                  <p className="text-sm text-muted-foreground">New here? You can make an account on the way.</p>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Included() {
  return (
    <section aria-labelledby="included">
      <h2 id="included" className="mb-3 text-lg font-medium">
        What your event gets
      </h2>
      <dl className="space-y-3">
        {INCLUDED.map(([what, how]) => (
          <div key={what}>
            <dt className="text-sm font-medium">{what}</dt>
            <dd className="text-sm text-muted-foreground">{how}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Price({ price }: { price: string }) {
  return (
    <div>
      <p className="text-3xl font-semibold">{price}</p>
      <p className="mt-1 text-sm text-muted-foreground">
        One payment for one event, on its dates. Next year&apos;s is a new one. You can change the name whenever you
        like, and move the dates by up to 30 days.
      </p>
    </div>
  );
}

function NotNow() {
  return (
    <p className="text-sm text-muted-foreground">
      Events can&apos;t be added here right now. To have yours set up,{" "}
      <Link to="/feedback" className="text-primary underline underline-offset-2">
        send us a note
      </Link>
      .
    </p>
  );
}

/** The form, holding what the person entered last time if they have not paid for it. */
function StartOrResume({ price }: { price: string }) {
  // Once /me has answered, the account is known to the API.
  const { me, error, reload } = useAuthMe();
  const purchases = useEndpointQuery(endpoints.eventPurchases.list, {
    enabled: me !== null,
    // Coming back from Stripe, an earlier answer says nothing.
    staleTime: 0,
    gcTime: 0,
  });
  if (!me && error) return <AuthMeError message={error} onRetry={() => void reload()} />;
  if (purchases.error && !purchases.data) {
    return (
      <QueryError what="your events" error={purchases.error} onRetry={() => void purchases.refetch()} />
    );
  }
  if (!purchases.data) return <Skeleton className="h-64 w-full" />;
  const unpaid = purchases.data.find((p) => p.status === "pending") ?? null;
  return <AddEventForm key={unpaid?.id ?? "new"} price={price} unpaid={unpaid} />;
}

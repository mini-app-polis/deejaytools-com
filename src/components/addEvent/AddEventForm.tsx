import { zodResolver } from "@hookform/resolvers/zod";
import { TEXT_MAX } from "@/schemas";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { z } from "zod";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation } from "@/api/queries";
import TimezoneOptions from "@/components/TimezoneOptions";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormMessage } from "@/components/ui/form";
import { FIELD_INPUT_CLASS, FIELD_LABEL_CLASS } from "@/lib/formFields";
import { leaveFor } from "@/lib/pageNavigation";
import type { ApiEventPurchase } from "@/schemas";

const schema = z
  .object({
    name: z.string().trim().min(1, "Enter your event's name"),
    startDate: z.string().min(1, "Choose the first day"),
    endDate: z.string().min(1, "Choose the last day"),
    timezone: z.string().min(1, "Choose a timezone"),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    path: ["endDate"],
    message: "The last day can't be before the first",
  });
type Values = z.infer<typeof schema>;

/** What an event is bought with, as the API names it. */
type Details = Pick<ApiEventPurchase, "name" | "start_date" | "end_date" | "timezone">;

/**
 * The event's details, then Stripe's page to pay. `details` fills the form in;
 * `unpaid` is a purchase the person started and has not paid for, which does so
 * too. Sending the same details again leads back to the same payment page, so
 * carrying on and starting over are one button.
 */
export default function AddEventForm({
  price,
  unpaid = null,
  details = unpaid,
}: {
  price: string | null;
  unpaid?: ApiEventPurchase | null;
  details?: Details | null;
}) {
  const start = useEndpointMutation(endpoints.eventPurchases.start);
  const [problem, setProblem] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: details?.name ?? "",
      startDate: details?.start_date ?? "",
      endDate: details?.end_date ?? "",
      timezone: details?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
  });

  // The browser's back button can bring this page back exactly as it was left,
  // on its way out.
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => {
      if (e.persisted) setLeaving(false);
    };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);

  const submit = async (v: Values) => {
    setProblem(null);
    try {
      const purchase = await start.mutateAsync({
        body: { name: v.name, start_date: v.startDate, end_date: v.endDate, timezone: v.timezone },
      });
      if (!purchase.checkout_url) throw new Error("The payment page could not be opened. Please try again.");
      setLeaving(true);
      leaveFor(purchase.checkout_url);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    }
  };
  const busy = form.formState.isSubmitting || leaving;

  return (
    <Form {...form}>
      <form noValidate onSubmit={(e) => void form.handleSubmit(submit)(e)} className="max-w-lg space-y-4">
        {unpaid && (
          <p role="status" className="rounded-md border border-primary/40 px-3 py-2 text-sm">
            You started adding <span translate="no">{unpaid.name}</span> and haven&apos;t finished paying. Check the
            details and carry on. Just paid?{" "}
            <Link to={`/add-event?purchase=${encodeURIComponent(unpaid.id)}`} className="text-primary underline underline-offset-2">
              See how it stands
            </Link>
          </p>
        )}
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem className="space-y-0">
              <label htmlFor="add-event-name" className={FIELD_LABEL_CLASS}>Event name</label>
              <FormControl>
                <input id="add-event-name" autoComplete="off" maxLength={TEXT_MAX.title} className={FIELD_INPUT_CLASS} {...field} />
              </FormControl>
              <FormMessage className="mt-1" />
            </FormItem>
          )}
        />
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-3">
          <FormField
            control={form.control}
            name="startDate"
            render={({ field }) => (
              <FormItem className="space-y-0">
                <label htmlFor="add-event-start" className={FIELD_LABEL_CLASS}>First day</label>
                <FormControl>
                  <input id="add-event-start" type="date" className={FIELD_INPUT_CLASS} {...field} />
                </FormControl>
                <FormMessage className="mt-1" />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="endDate"
            render={({ field }) => (
              <FormItem className="space-y-0">
                <label htmlFor="add-event-end" className={FIELD_LABEL_CLASS}>Last day</label>
                <FormControl>
                  <input id="add-event-end" type="date" className={FIELD_INPUT_CLASS} {...field} />
                </FormControl>
                <FormMessage className="mt-1" />
              </FormItem>
            )}
          />
        </div>
        <FormField
          control={form.control}
          name="timezone"
          render={({ field }) => (
            <FormItem className="space-y-0">
              <label htmlFor="add-event-timezone" className={FIELD_LABEL_CLASS}>Timezone</label>
              <FormControl>
                <select id="add-event-timezone" className={FIELD_INPUT_CLASS} {...field}>
                  <TimezoneOptions value={field.value} />
                </select>
              </FormControl>
              <FormMessage className="mt-1" />
            </FormItem>
          )}
        />
        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}
        <div className="space-y-2">
          <Button type="submit" disabled={busy} className="w-full sm:w-auto">
            {busy ? "Opening the payment page…" : price ? `Continue to pay ${price}` : "Continue to payment"}
          </Button>
          <p className="text-sm text-muted-foreground">
            You pay on Stripe&apos;s page. Your event is public as soon as it is paid for. By paying you agree to the{" "}
            <NewTab to="/terms">terms of sale</NewTab> and the <NewTab to="/refunds">refund policy</NewTab>.
          </p>
        </div>
      </form>
    </Form>
  );
}

/** Opens beside the form, so reading it loses nothing that was entered. */
function NewTab({ to, children }: { to: string; children: string }) {
  return (
    <Link to={to} target="_blank" className="text-primary underline underline-offset-2">
      {children}
    </Link>
  );
}

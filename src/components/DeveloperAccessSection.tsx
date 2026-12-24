import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import type { z } from "zod";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import DeveloperKeys from "@/components/DeveloperKeys";
import QueryError from "@/components/QueryError";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { DEVELOPER_ACCESS_LABELS, formatDay } from "@/lib/developerAccess";
import { FIELD_INPUT_CLASS } from "@/lib/formFields";
import { requestDeveloperAccessBodySchema, type ApiDeveloperAccess } from "@/schemas";

type RequestForm = z.infer<typeof requestDeveloperAccessBodySchema>;

/** Asking for access, the first time or again, starting from what was asked before. */
function RequestDialog({ previous, onClose }: { previous: ApiDeveloperAccess | null; onClose: () => void }) {
  const request = useEndpointMutation(endpoints.developerAccess.request, {
    invalidates: [endpoints.developerAccess.get],
  });
  const form = useForm<RequestForm>({
    resolver: zodResolver(requestDeveloperAccessBodySchema),
    defaultValues: {
      platform_name: previous?.platform_name ?? "",
      platform_url: previous?.platform_url ?? "",
      purpose: previous?.purpose ?? "",
    },
  });
  const onSubmit = form.handleSubmit(async (body) => {
    try {
      await request.mutateAsync({ body });
      toast.success("Request sent");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't send your request");
    }
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ask for developer access</DialogTitle>
          <DialogDescription>Tell us about the platform that will read event information.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <FormField
              control={form.control}
              name="platform_name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Platform name</FormLabel>
                  <FormControl><Input {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="platform_url"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Web address</FormLabel>
                  <FormControl><Input type="url" placeholder="https://" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="purpose"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>What it is for</FormLabel>
                  <FormControl><textarea rows={4} className={FIELD_INPUT_CLASS} {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="submit" disabled={request.isPending}>
                {request.isPending ? "Sending..." : "Send request"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** What each answer means for the person who asked. Approved shows the keys instead. */
function Standing({ access }: { access: ApiDeveloperAccess }) {
  const decided = access.decided_at === null ? "" : ` on ${formatDay(access.decided_at)}`;
  switch (access.status) {
    case "requested":
      return <>You asked on {formatDay(access.requested_at)}. Once it is approved, you can make a key here.</>;
    case "declined":
      return <>Your request was declined{decided}. You can change it and ask again.</>;
    case "withdrawn":
      return <>Your access was removed{decided}, and your keys no longer work. You can ask again.</>;
    case "approved":
      return <>Your platform can read event information with a key you make here.</>;
  }
}

/**
 * Developer access on My Profile: asking for it, where that stands, and,
 * once approved, the account's keys (api-deejaytools ADR-0021).
 */
export default function DeveloperAccessSection() {
  const query = useEndpointQuery(endpoints.developerAccess.get);
  const access = query.data;
  const [asking, setAsking] = useState(false);
  const canAsk = access === null || access?.status === "declined" || access?.status === "withdrawn";

  return (
    <>
      <div className="rounded-lg border bg-card">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b">
          <div className="flex items-center gap-3 min-w-0 flex-wrap">
            <h2 className="font-semibold">Developer access</h2>
            <Button asChild variant="outline" size="sm">
              <Link to="/developers">Learn more</Link>
            </Button>
          </div>
          {canAsk && (
            <Button size="sm" onClick={() => setAsking(true)}>
              {access ? "Ask again" : "Ask for access"}
            </Button>
          )}
        </div>
        <div className="p-4 space-y-4">
          {query.error && access === undefined ? (
            <QueryError what="developer access" error={query.error} onRetry={() => void query.refetch()} />
          ) : access === undefined ? (
            <Skeleton className="h-16 w-full" />
          ) : access === null ? (
            <p className="text-sm text-muted-foreground">
              Do you run a site or app for dancers? Ask for access, and it can read event dates, divisions and floor
              trial sessions from DeejayTools.
            </p>
          ) : (
            <>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium break-words min-w-0" translate="no">{access.platform_name}</span>
                  <Badge variant={access.status === "approved" ? "default" : "secondary"}>
                    {DEVELOPER_ACCESS_LABELS[access.status]}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground"><Standing access={access} /></p>
              </div>
              {access.status === "approved" && <DeveloperKeys />}
            </>
          )}
        </div>
      </div>

      {asking && <RequestDialog previous={access ?? null} onClose={() => setAsking(false)} />}
    </>
  );
}

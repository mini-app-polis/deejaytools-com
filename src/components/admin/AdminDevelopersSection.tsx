import { useState } from "react";
import { toast } from "sonner";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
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
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { fullName } from "@/lib/adminUsers";
import { DEVELOPER_ACCESS_LABELS, formatDay, formatLastUsed } from "@/lib/developerAccess";
import type { ApiAdminDeveloperAccess } from "@/schemas";

/** The groups, in the order shown, and the statuses in each. */
const GROUPS: readonly { title: string; empty: string; statuses: readonly ApiAdminDeveloperAccess["status"][] }[] = [
  { title: "Waiting", empty: "No requests waiting.", statuses: ["requested"] },
  { title: "Approved", empty: "No approved platforms.", statuses: ["approved"] },
  { title: "Declined and removed", empty: "None.", statuses: ["declined", "withdrawn"] },
];

function keysText(a: ApiAdminDeveloperAccess): string {
  if (a.key_count === 0) return "No keys";
  return `${a.key_count} ${a.key_count === 1 ? "key" : "keys"} · ${formatLastUsed(a.last_used_at)}`;
}

/**
 * The admin Developers section: who asked for developer access, and the
 * platforms that have it. A request is approved or declined here, and an
 * approved platform's access removed, which ends its keys. Renders its own
 * TabsContent, as every admin section does.
 */
export default function AdminDevelopersSection({ open }: { open: boolean }) {
  const query = useEndpointQuery(endpoints.admin.developerAccess, { enabled: open });
  const all = query.data;
  const options = { invalidates: [endpoints.admin.developerAccess] };
  const approve = useEndpointMutation(endpoints.admin.approveDeveloperAccess, options);
  const decline = useEndpointMutation(endpoints.admin.declineDeveloperAccess, options);
  const withdraw = useEndpointMutation(endpoints.admin.withdrawDeveloperAccess, options);
  const busy = approve.isPending || decline.isPending || withdraw.isPending;
  const [withdrawing, setWithdrawing] = useState<ApiAdminDeveloperAccess | null>(null);

  const decide = async (decision: typeof approve, a: ApiAdminDeveloperAccess, done: string) => {
    try {
      await decision.mutateAsync({ params: { userId: a.user_id } });
      toast.success(`${a.platform_name} ${done}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the decision");
      // Refused when someone else decided first: show what they decided.
      void query.refetch();
    }
  };

  return (
    <TabsContent value="developers" className="mt-4 space-y-6">
      {query.error && !all ? (
        <QueryError what="developer access" error={query.error} onRetry={() => void query.refetch()} />
      ) : !all ? (
        <Skeleton className="h-32 w-full" />
      ) : (
        GROUPS.map((group) => {
          const rows = all.filter((a) => group.statuses.includes(a.status));
          return (
            <section key={group.title} aria-label={group.title} className="rounded-lg border bg-card">
              <h2 className="border-b px-4 py-3 font-semibold">{group.title}</h2>
              {rows.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">{group.empty}</p>
              ) : (
                <ul className="divide-y">
                  {rows.map((a) => (
                    <li key={a.user_id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="min-w-0 break-words font-medium" translate="no">{a.platform_name}</span>
                          {group.statuses.length > 1 && (
                            <Badge variant="secondary">{DEVELOPER_ACCESS_LABELS[a.status]}</Badge>
                          )}
                        </div>
                        <a
                          href={a.platform_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          translate="no"
                          className="block break-all text-primary underline underline-offset-2"
                        >
                          {a.platform_url}
                        </a>
                        <p className="whitespace-pre-line break-words">{a.purpose}</p>
                        <p className="break-words text-muted-foreground">
                          {[fullName(a), a.email].filter(Boolean).join(" · ")}
                        </p>
                        <p className="text-muted-foreground">
                          Asked {formatDay(a.requested_at)}
                          {a.decided_at !== null && ` · Decided ${formatDay(a.decided_at)}`}
                          {a.status === "approved" && ` · ${keysText(a)}`}
                        </p>
                      </div>
                      {a.status === "requested" && (
                        <div className="flex shrink-0 gap-2">
                          <Button size="sm" disabled={busy} onClick={() => void decide(approve, a, "approved")}>
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void decide(decline, a, "declined")}
                          >
                            Decline
                          </Button>
                        </div>
                      )}
                      {a.status === "approved" && (
                        <Button
                          size="sm"
                          variant="destructive"
                          className="shrink-0 self-start"
                          disabled={busy}
                          onClick={() => setWithdrawing(a)}
                        >
                          Remove access
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })
      )}

      <Dialog open={!!withdrawing} onOpenChange={(o) => { if (!o) setWithdrawing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove access?</DialogTitle>
            <DialogDescription>
              Every key of <span translate="no">{withdrawing?.platform_name}</span> stops working at once. Its owner keeps
              their account, and can ask again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setWithdrawing(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                if (!withdrawing) return;
                void decide(withdraw, withdrawing, "no longer has access").then(() => setWithdrawing(null));
              }}
            >
              {withdraw.isPending ? "Removing..." : "Remove access"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TabsContent>
  );
}

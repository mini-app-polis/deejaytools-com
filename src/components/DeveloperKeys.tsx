import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { useApiClient } from "@/api/client";
import { call, endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import { queryKey } from "@/api/queryKeys";
import QueryError from "@/components/QueryError";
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
import { formatDay, formatLastUsed, MAX_DEVELOPER_KEYS } from "@/lib/developerAccess";
import { createDeveloperKeyBodySchema, type ApiDeveloperKey } from "@/schemas";

type KeyForm = z.infer<typeof createDeveloperKeyBodySchema>;

/**
 * Making a key: its name first, then the key, once.
 *
 * The key lives in this component's state and nowhere else, so it is gone
 * when the dialog closes or the page is left. That is why the request goes
 * through `call()`: the query client keeps a mutation's result for a while.
 */
function MakeKeyDialog({ onClose }: { onClose: () => void }) {
  const api = useApiClient();
  const queries = useQueryClient();
  const [key, setKey] = useState<string | null>(null);
  const form = useForm<KeyForm>({
    resolver: zodResolver(createDeveloperKeyBodySchema),
    defaultValues: { label: "" },
  });

  const onSubmit = form.handleSubmit(async (body) => {
    try {
      const made = await call(api, endpoints.developerAccess.createKey, { body });
      setKey(made.key);
      void queries.invalidateQueries({ queryKey: queryKey(endpoints.developerAccess.keys) });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't make the key");
    }
  });

  const copy = async () => {
    if (key === null) return;
    try {
      await navigator.clipboard.writeText(key);
      toast.success("Key copied");
    } catch {
      toast.error("Could not copy to the clipboard. Select the key and copy it yourself.");
    }
  };

  return (
    // Not closed while the key is being made: it would be made and never seen.
    <Dialog open onOpenChange={(open) => { if (!open && !form.formState.isSubmitting) onClose(); }}>
      {/* A stray click outside must not lose a key that cannot be shown again. */}
      <DialogContent onInteractOutside={(e) => { if (key !== null) e.preventDefault(); }}>
        {key === null ? (
          <>
            <DialogHeader>
              <DialogTitle>Make a key</DialogTitle>
              <DialogDescription>Name it for where you will use it, so you can tell your keys apart.</DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={onSubmit} className="space-y-4" noValidate>
                <FormField
                  control={form.control}
                  name="label"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Key name</FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <DialogFooter>
                  <Button type="submit" disabled={form.formState.isSubmitting}>
                    {form.formState.isSubmitting ? "Making..." : "Make key"}
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Copy your key now</DialogTitle>
              <DialogDescription>
                This is the only time it is shown. Keep it on your server, and never put it in a web page or app.
              </DialogDescription>
            </DialogHeader>
            <div role="group" aria-label="Your new key" className="rounded-md border bg-muted px-3 py-2">
              <code translate="no" className="block select-all break-all font-mono text-sm">{key}</code>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={onClose}>Done</Button>
              <Button onClick={() => void copy()}>Copy key</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** An approved account's keys: made, listed with their last use, and removed. */
export default function DeveloperKeys() {
  const query = useEndpointQuery(endpoints.developerAccess.keys);
  const keys = query.data;
  const remove = useEndpointMutation(endpoints.developerAccess.removeKey, {
    invalidates: [endpoints.developerAccess.keys],
  });
  const [making, setMaking] = useState(false);
  const [removing, setRemoving] = useState<ApiDeveloperKey | null>(null);
  const full = (keys?.length ?? 0) >= MAX_DEVELOPER_KEYS;

  const confirmRemove = async () => {
    if (!removing) return;
    try {
      await remove.mutateAsync({ params: { id: removing.id } });
      toast.success("Key removed");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't remove the key");
    }
    setRemoving(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium">Keys</h3>
        <Button size="sm" onClick={() => setMaking(true)} disabled={keys === undefined || full}>
          Make a key
        </Button>
      </div>
      {query.error && !keys ? (
        <QueryError what="your keys" error={query.error} onRetry={() => void query.refetch()} />
      ) : !keys ? (
        <Skeleton className="h-16 w-full" />
      ) : keys.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">No keys yet.</p>
      ) : (
        <ul aria-label="Keys" className="space-y-2">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
              <div className="min-w-0">
                <p className="truncate font-medium" translate="no">{k.label}</p>
                <p className="text-xs text-muted-foreground">
                  Made {formatDay(k.created_at)} · {formatLastUsed(k.last_used_at)}
                </p>
              </div>
              <Button variant="destructive" size="sm" className="shrink-0" onClick={() => setRemoving(k)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {full && (
        <p className="text-xs text-muted-foreground">
          You can have {MAX_DEVELOPER_KEYS} keys at once. To replace one, move your platform to the other, then remove it.
        </p>
      )}

      {making && <MakeKeyDialog onClose={() => setMaking(false)} />}

      <Dialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove this key?</DialogTitle>
            <DialogDescription>
              <span translate="no">{removing?.label}</span> stops working at once, and can&apos;t be brought back.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRemoving(null)} disabled={remove.isPending}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void confirmRemove()} disabled={remove.isPending}>
              {remove.isPending ? "Removing..." : "Remove key"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

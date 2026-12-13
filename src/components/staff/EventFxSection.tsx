import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import { queryKey } from "@/api/queryKeys";
import FxCategoriesCard from "@/components/FxCategoriesCard";
import FxUploadForm from "@/components/FxUploadForm";
import QueryError from "@/components/QueryError";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCanChangeOnEvent } from "@/hooks/useCanChangeOnEvent";
import { DRIVE_FOLDER_ROLES, FX_EDITOR_ROLES } from "@/lib/eventRoles";
import { groupByCategory, notOnEvent } from "@/lib/fxMusic";
import type { ApiEvent, ApiEventFx } from "@/schemas";

/**
 * The event's FX music: the songs its event managers picked from the shared
 * FX pool, and those they uploaded for this event only. Each is written,
 * tagged, into the event's Drive folder under FX/<category>/, which is
 * shared with the event's DJs, Routines staff and event managers, so they download it as
 * they do the routines. Its event managers (and admins) add songs from the
 * pool, upload the event's own, and remove them here.
 */
export default function EventFxSection({ event }: { event: ApiEvent }) {
  const canChange = useCanChangeOnEvent(event.id, FX_EDITOR_ROLES);
  const canOpenDrive = useCanChangeOnEvent(event.id, DRIVE_FOLDER_ROLES);
  const fxQuery = useEndpointQuery(endpoints.events.fx, {
    params: { id: event.id },
    // Files are written in the background: look again until they all are.
    refetchInterval: (q) => (q.state.data?.some((f) => !f.copied) ? 15_000 : false),
  });
  const onEvent = fxQuery.data ?? null;
  // The FX folder appears with the first copy: look again until it has.
  const anyCopied = onEvent?.some((f) => f.copied) ?? false;
  const folderQuery = useEndpointQuery(endpoints.events.fxFolder, {
    params: { id: event.id },
    enabled: canOpenDrive && anyCopied,
    refetchInterval: (q) => (q.state.data?.url ? false : 15_000),
  });
  const fxFolderUrl = folderQuery.data?.url ?? null;
  const remove = useEndpointMutation(endpoints.events.removeFx, {
    invalidates: [endpoints.events.fx, endpoints.fx.songs],
  });
  const [removing, setRemoving] = useState<string | null>(null);

  const drop = async (fx: ApiEventFx) => {
    setRemoving(fx.id);
    try {
      await remove.mutateAsync({ params: { id: event.id, eventFxId: fx.id } });
      toast.success(`Removed "${fx.title}" from ${event.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Remove failed");
    } finally {
      setRemoving(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <CardTitle>FX music</CardTitle>
          {fxFolderUrl && (
            <Button asChild variant="outline" size="sm">
              <a href={fxFolderUrl} target="_blank" rel="noreferrer">
                Open all FX in Drive
              </a>
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            In the event&apos;s Drive folder under <span className="font-medium">FX</span>, a folder per category,
            tagged with genre <span className="font-mono">_FX_</span>.
          </p>
          {fxQuery.error && onEvent === null ? (
            <QueryError what="the event's FX" error={fxQuery.error} onRetry={() => void fxQuery.refetch()} />
          ) : onEvent === null ? (
            <Skeleton className="h-24 w-full" />
          ) : onEvent.length === 0 ? (
            <p className="text-muted-foreground">No FX on this event yet.</p>
          ) : (
            groupByCategory(onEvent).map((group) => {
              // Drive links for those the folder is shared with only.
              const folder = canOpenDrive ? (group.items.find((f) => f.folder_url)?.folder_url ?? null) : null;
              return (
                <section key={group.category} className="space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold">{group.category}</h3>
                    {folder && (
                      <Button asChild variant="outline" size="sm">
                        <a href={folder} target="_blank" rel="noreferrer">
                          Open in Drive
                        </a>
                      </Button>
                    )}
                  </div>
                  {group.items.map((fx) => (
                    <div
                      key={fx.id}
                      className="flex flex-wrap items-center justify-between gap-x-3 rounded-md bg-white/[0.06] px-3 py-1.5"
                    >
                      <p className="min-w-0">
                        {fx.title} {!fx.copied && <Badge variant="secondary">Adding to Drive</Badge>}{" "}
                        {/* Where it came from and who added it: for those who change the list. */}
                        {canChange &&
                          (fx.event_only ? (
                            <Badge variant="outline">This event only</Badge>
                          ) : (
                            !fx.in_pool && <Badge variant="outline">Removed from pool</Badge>
                          ))}
                      </p>
                      {canChange && (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">
                            Added by {fx.added_by_name || "someone"}
                          </span>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-destructive hover:text-destructive"
                            disabled={removing === fx.id}
                            onClick={() => void drop(fx)}
                          >
                            {removing === fx.id ? "Removing…" : "Remove"}
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </section>
              );
            })
          )}
        </CardContent>
      </Card>
      {canChange && onEvent && <AddFromPool event={event} onEvent={onEvent} />}
      {canChange && <UploadForEvent event={event} />}
    </div>
  );
}

function AddFromPool({ event, onEvent }: { event: ApiEvent; onEvent: ApiEventFx[] }) {
  const poolQuery = useEndpointQuery(endpoints.fx.songs);
  const add = useEndpointMutation(endpoints.events.addFx, {
    invalidates: [endpoints.events.fx, endpoints.fx.songs],
  });
  const [adding, setAdding] = useState<string | null>(null);
  const available = poolQuery.data ? notOnEvent(poolQuery.data, onEvent) : null;

  const pick = async (songId: string, title: string) => {
    setAdding(songId);
    try {
      await add.mutateAsync({ params: { id: event.id }, body: { fx_song_id: songId } });
      toast.success(`Added "${title}" to ${event.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Add failed");
    } finally {
      setAdding(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add from the FX pool</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          Something missing? Upload it to the{" "}
          <Link to="/fx" className="font-medium text-primary hover:underline">
            FX pool
          </Link>{" "}
          to share it with every event, or below for this event only.
        </p>
        {poolQuery.error && available === null ? (
          <QueryError what="the FX pool" error={poolQuery.error} onRetry={() => void poolQuery.refetch()} />
        ) : available === null ? (
          <Skeleton className="h-24 w-full" />
        ) : available.length === 0 ? (
          <p className="text-muted-foreground">Everything in the pool is on this event.</p>
        ) : (
          groupByCategory(available).map((group) => (
            <section key={group.category} className="space-y-2">
              <h3 className="font-semibold">{group.category}</h3>
              <ul className="grid gap-2 sm:grid-cols-2">
                {group.items.map((song) => (
                  <li
                    key={song.id}
                    className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.06] px-4 py-2"
                  >
                    <span className="min-w-0 truncate">{song.title}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={adding === song.id}
                      onClick={() => void pick(song.id, song.title)}
                    >
                      {adding === song.id ? "Adding…" : "Add"}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </CardContent>
    </Card>
  );
}

function UploadForEvent({ event }: { event: ApiEvent }) {
  const client = useQueryClient();
  const categoriesQuery = useEndpointQuery(endpoints.fx.categories);
  const ownQuery = useEndpointQuery(endpoints.events.fxCategories, { params: { id: event.id } });
  const categories = categoriesQuery.data ?? null;
  const own = ownQuery.data ?? null;
  const error = categoriesQuery.error ?? ownQuery.error;
  const invalidates = [endpoints.events.fxCategories, endpoints.events.fx] as const;
  const create = useEndpointMutation(endpoints.events.createFxCategory, { invalidates });
  const rename = useEndpointMutation(endpoints.events.renameFxCategory, { invalidates });
  const remove = useEndpointMutation(endpoints.events.removeFxCategory, { invalidates });

  if (error && (categories === null || own === null)) {
    return (
      <QueryError
        what="the FX categories"
        error={error}
        onRetry={() => void Promise.all([categoriesQuery.refetch(), ownQuery.refetch()])}
      />
    );
  }
  if (categories === null || own === null) return <Skeleton className="h-24 w-full" />;
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Upload for this event only</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="text-muted-foreground">
            Not added to the pool: only this event gets it. Removing it from the event deletes it. File it under a
            shared category or one of this event&apos;s own.
          </p>
          <FxUploadForm
            categories={categories}
            eventCategories={own}
            endpoint={endpoints.events.uploadFxChunk}
            params={{ id: event.id }}
            idPrefix="event-fx"
            onUploaded={async (title) => {
              toast.success(`Added "${title}" to ${event.name}`);
              await Promise.all([
                client.invalidateQueries({ queryKey: queryKey(endpoints.events.fx) }),
                client.invalidateQueries({ queryKey: queryKey(endpoints.events.fxCategories) }),
              ]);
            }}
          />
        </CardContent>
      </Card>
      <FxCategoriesCard
        title="This event's categories"
        intro="For this event's own uploads only, such as a post spotlight jingle with its options as sub-categories. The pool never sees them, and they go when the event is deleted."
        categories={own}
        onCreate={(name, parentId) =>
          create.mutateAsync({ params: { id: event.id }, body: parentId ? { name, parent_id: parentId } : { name } })
        }
        onRename={(categoryId, name) => rename.mutateAsync({ params: { id: event.id, categoryId }, body: { name } })}
        onDelete={(categoryId) => remove.mutateAsync({ params: { id: event.id, categoryId } })}
      />
    </>
  );
}

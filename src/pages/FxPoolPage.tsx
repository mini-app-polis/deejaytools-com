import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Navigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import { queryKey } from "@/api/queryKeys";
import AuthMeError from "@/components/AuthMeError";
import FxCategoriesCard from "@/components/FxCategoriesCard";
import FxUploadForm, { FX_SELECT_CLASS } from "@/components/FxUploadForm";
import QueryError from "@/components/QueryError";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthMe } from "@/hooks/useAuthMe";
import { useUrlSelections } from "@/hooks/useUrlSelections";
import { FX_EDITOR_ROLES } from "@/lib/eventRoles";
import { toastFirstError } from "@/lib/formErrors";
import { categoryChoices, formatSize, groupByCategory } from "@/lib/fxMusic";
import type { ApiFxCategory, ApiFxSong } from "@/schemas";

/**
 * The shared FX pool: stingers, bumpers, walk-ons and other FX, by
 * category, for event staff only. Anyone on any event's staff browses it;
 * any event's managers (and admins) add to it, and change or remove what
 * they added; admins keep its categories. Event managers add pool songs to
 * their event from the event's Music page, which is how DJs get them.
 */
export default function FxPoolPage() {
  const { me, loading, error, reload, isAdmin, eventRoles } = useAuthMe();

  if (!me && error) return <AuthMeError message={error} onRetry={() => void reload()} />;
  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  // Event staff and admins only; the API refuses everyone else too.
  if (!me || (!isAdmin && eventRoles.length === 0)) return <Navigate to="/" replace />;

  const canAdd = isAdmin || eventRoles.some((r) => FX_EDITOR_ROLES.includes(r.role));
  return <FxPool canAdd={canAdd} isAdmin={isAdmin} />;
}

const FILTERS = ["category"] as const;

function FxPool({ canAdd, isAdmin }: { canAdd: boolean; isAdmin: boolean }) {
  const categoriesQuery = useEndpointQuery(endpoints.fx.categories);
  const songsQuery = useEndpointQuery(endpoints.fx.songs, {
    // A new upload is stored in the background: look again until it is.
    refetchInterval: (q) => (q.state.data?.some((s) => !s.ready) ? 10_000 : false),
  });
  const categories = categoriesQuery.data ?? null;
  const songs = songsQuery.data ?? null;
  const [{ category }, setFilters] = useUrlSelections(FILTERS);
  const filter = categories?.some((c) => c.id === category) ? category : "";
  // A top-level category takes in its sub-categories' songs.
  const filterIds = new Set([filter, ...(categories ?? []).filter((c) => c.parent_id === filter).map((c) => c.id)]);
  const shown = songs && filter ? songs.filter((s) => s.category_id !== null && filterIds.has(s.category_id)) : songs;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="page-title text-2xl">FX pool</h1>
        <p className="text-sm text-muted-foreground">
          Shared FX for every event: stingers, bumpers, walk-ons. An event manager adds them to an event from its
          Music page, and the event&apos;s DJs get them, tagged, in the event&apos;s Drive folder.
        </p>
      </div>

      {canAdd && categories && <UploadCard categories={categories} />}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <CardTitle>Songs</CardTitle>
          {categories && categories.length > 0 && (
            <select
              aria-label="Filter by category"
              className={`${FX_SELECT_CLASS} max-w-56`}
              value={filter}
              onChange={(e) => setFilters({ category: e.target.value })}
            >
              <option value="">All categories</option>
              {categoryChoices(categories).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {songsQuery.error && songs === null ? (
            <QueryError what="the FX pool" error={songsQuery.error} onRetry={() => void songsQuery.refetch()} />
          ) : shown === null || categories === null ? (
            <Skeleton className="h-32 w-full" />
          ) : shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">No FX here yet.</p>
          ) : (
            groupByCategory(shown).map((group) => (
              <section key={group.category} className="space-y-2">
                <h2 className="text-sm font-semibold">{group.category}</h2>
                {group.items.map((song) => (
                  <SongRow key={song.id} song={song} categories={categories} />
                ))}
              </section>
            ))
          )}
        </CardContent>
      </Card>

      {isAdmin && categories && <CategoriesCard categories={categories} />}
    </div>
  );
}

function UploadCard({ categories }: { categories: ApiFxCategory[] }) {
  const client = useQueryClient();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Add to the pool</CardTitle>
      </CardHeader>
      <CardContent>
        <FxUploadForm
          categories={categories}
          endpoint={endpoints.fx.uploadChunk}
          idPrefix="fx"
          onUploaded={async (title) => {
            toast.success(`Added "${title}" to the pool`);
            await Promise.all([
              client.invalidateQueries({ queryKey: queryKey(endpoints.fx.songs) }),
              client.invalidateQueries({ queryKey: queryKey(endpoints.fx.categories) }),
            ]);
          }}
        />
      </CardContent>
    </Card>
  );
}

const songEditSchema = z.object({
  title: z.string().trim().min(1, "Give it a title").max(120),
  categoryId: z.string(),
});
type SongEditValues = z.input<typeof songEditSchema>;

function SongRow({ song, categories }: { song: ApiFxSong; categories: ApiFxCategory[] }) {
  const [editing, setEditing] = useState(false);
  const invalidates = [endpoints.fx.songs, endpoints.fx.categories, endpoints.events.fx] as const;
  const remove = useEndpointMutation(endpoints.fx.removeSong, { invalidates });

  const drop = async () => {
    const onEvents = song.event_count
      ? ` It stays on the ${song.event_count} event${song.event_count === 1 ? "" : "s"} it was added to until removed there.`
      : "";
    if (!window.confirm(`Remove "${song.title}" from the pool?${onEvents}`)) return;
    try {
      await remove.mutateAsync({ params: { id: song.id } });
      toast.success(`Removed "${song.title}" from the pool`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Remove failed");
    }
  };

  return (
    <div className="rounded-lg bg-white/[0.06] px-4 py-3 text-sm">
      {editing ? (
        <SongEditForm song={song} categories={categories} onDone={() => setEditing(false)} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-medium">
              {song.title} {!song.ready && <Badge variant="secondary">Processing</Badge>}
            </p>
            <p className="text-xs text-muted-foreground">
              {song.original_filename} · {formatSize(song.size_bytes)} · added by {song.uploaded_by_name || "someone"}
              {song.event_count > 0 && ` · on ${song.event_count} event${song.event_count === 1 ? "" : "s"}`}
            </p>
          </div>
          {song.editable && (
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={remove.isPending}
                onClick={() => void drop()}
              >
                Remove
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SongEditForm({
  song,
  categories,
  onDone,
}: {
  song: ApiFxSong;
  categories: ApiFxCategory[];
  onDone: () => void;
}) {
  const invalidates = [endpoints.fx.songs, endpoints.fx.categories, endpoints.events.fx] as const;
  const update = useEndpointMutation(endpoints.fx.updateSong, { invalidates });
  const { register, handleSubmit, watch } = useForm<SongEditValues>({
    resolver: zodResolver(songEditSchema),
    defaultValues: { title: song.title, categoryId: song.category_id ?? "" },
  });
  const title = watch("title");

  const save = async (values: SongEditValues) => {
    try {
      await update.mutateAsync({
        params: { id: song.id },
        body: { title: values.title.trim(), category_id: values.categoryId || undefined },
      });
      toast.success("Saved. Its pool file is re-tagged in a few minutes; events keep the copy they have.");
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    }
  };

  return (
    <form
      className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end"
      onSubmit={(e) => void handleSubmit(save, toastFirstError)(e)}
    >
      <div className="space-y-1">
        <Label htmlFor={`fx-title-${song.id}`}>Title</Label>
        <Input id={`fx-title-${song.id}`} maxLength={120} {...register("title")} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`fx-category-${song.id}`}>Category</Label>
        <select id={`fx-category-${song.id}`} className={FX_SELECT_CLASS} {...register("categoryId")}>
          {categoryChoices(categories).map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={update.isPending || !title.trim()}>
          Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function CategoriesCard({ categories }: { categories: ApiFxCategory[] }) {
  const invalidates = [endpoints.fx.categories, endpoints.fx.songs, endpoints.events.fx] as const;
  const create = useEndpointMutation(endpoints.fx.createCategory, { invalidates });
  const rename = useEndpointMutation(endpoints.fx.renameCategory, { invalidates });
  const remove = useEndpointMutation(endpoints.fx.removeCategory, { invalidates });
  return (
    <FxCategoriesCard
      title="Categories"
      badge="Admin"
      intro="Shared with every event. A category can have sub-categories, such as Walk-on → Competitor, Judge."
      categories={categories}
      onCreate={(name, parentId) => create.mutateAsync({ body: parentId ? { name, parent_id: parentId } : { name } })}
      onRename={(id, name) => rename.mutateAsync({ params: { id }, body: { name } })}
      onDelete={(id) => remove.mutateAsync({ params: { id } })}
    />
  );
}

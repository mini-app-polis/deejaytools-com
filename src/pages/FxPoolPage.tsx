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
import FxUploadForm, { FX_SELECT_CLASS } from "@/components/FxUploadForm";
import QueryError from "@/components/QueryError";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthMe } from "@/hooks/useAuthMe";
import { FX_EDITOR_ROLES } from "@/lib/eventRoles";
import { toastFirstError } from "@/lib/formErrors";
import { formatSize, groupByCategory } from "@/lib/fxMusic";
import type { ApiFxCategory, ApiFxSong } from "@/schemas";

/**
 * The shared FX pool: stingers, bumpers, walk-ons and other FX, by
 * category, for event staff only. Anyone on any event's staff browses it;
 * any event's managers (and admins) add to it, and change or remove what
 * they added; admins keep its categories. Event managers add pool songs to
 * their event from the event's FX music page, which is how DJs get them.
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

function FxPool({ canAdd, isAdmin }: { canAdd: boolean; isAdmin: boolean }) {
  const categoriesQuery = useEndpointQuery(endpoints.fx.categories);
  const songsQuery = useEndpointQuery(endpoints.fx.songs, {
    // A new upload is stored in the background: look again until it is.
    refetchInterval: (q) => (q.state.data?.some((s) => !s.ready) ? 10_000 : false),
  });
  const categories = categoriesQuery.data ?? null;
  const songs = songsQuery.data ?? null;
  const [filter, setFilter] = useState("");
  const shown = songs && filter ? songs.filter((s) => s.category_id === filter) : songs;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="page-title text-2xl">FX pool</h1>
        <p className="text-sm text-muted-foreground">
          Shared FX for every event: stingers, bumpers, walk-ons. An event manager adds them to an event from its FX
          music page, and the event&apos;s DJs get them, tagged, in the event&apos;s Drive folder.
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
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.song_count})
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
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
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

const categorySchema = z.object({ name: z.string().trim().min(1, "Give it a name").max(60) });
type CategoryValues = z.input<typeof categorySchema>;

function CategoriesCard({ categories }: { categories: ApiFxCategory[] }) {
  const invalidates = [endpoints.fx.categories, endpoints.fx.songs, endpoints.events.fx] as const;
  const create = useEndpointMutation(endpoints.fx.createCategory, { invalidates });
  const remove = useEndpointMutation(endpoints.fx.removeCategory, { invalidates });
  const [renaming, setRenaming] = useState<string | null>(null);
  const { register, handleSubmit, watch, reset } = useForm<CategoryValues>({
    resolver: zodResolver(categorySchema),
    defaultValues: { name: "" },
  });
  const name = watch("name");

  const add = async (values: CategoryValues) => {
    try {
      await create.mutateAsync({ body: { name: values.name.trim() } });
      reset({ name: "" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't add the category");
    }
  };

  const drop = async (c: ApiFxCategory) => {
    try {
      await remove.mutateAsync({ params: { id: c.id } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't delete the category");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Categories <Badge variant="secondary">Admin</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {categories.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white/[0.06] px-4 py-2 text-sm">
            {renaming === c.id ? (
              <RenameCategoryForm category={c} onDone={() => setRenaming(null)} />
            ) : (
              <>
                <span>
                  <span className="font-medium">{c.name}</span>{" "}
                  <span className="text-muted-foreground">
                    {c.song_count} song{c.song_count === 1 ? "" : "s"}
                  </span>
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setRenaming(c.id)}>
                    Rename
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    disabled={c.song_count > 0 || remove.isPending}
                    title={c.song_count > 0 ? "Move or remove its songs first" : undefined}
                    onClick={() => void drop(c)}
                  >
                    Delete
                  </Button>
                </div>
              </>
            )}
          </div>
        ))}
        <form className="flex max-w-md gap-2" onSubmit={(e) => void handleSubmit(add, toastFirstError)(e)}>
          <Input aria-label="New category" placeholder="New category" maxLength={60} {...register("name")} />
          <Button type="submit" disabled={create.isPending || !name.trim()}>
            Add
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function RenameCategoryForm({ category, onDone }: { category: ApiFxCategory; onDone: () => void }) {
  const invalidates = [endpoints.fx.categories, endpoints.fx.songs, endpoints.events.fx] as const;
  const rename = useEndpointMutation(endpoints.fx.renameCategory, { invalidates });
  const { register, handleSubmit, watch } = useForm<CategoryValues>({
    resolver: zodResolver(categorySchema),
    defaultValues: { name: category.name },
  });
  const name = watch("name");

  const save = async (values: CategoryValues) => {
    try {
      await rename.mutateAsync({ params: { id: category.id }, body: { name: values.name.trim() } });
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't rename the category");
    }
  };

  return (
    <form className="flex flex-1 gap-2" onSubmit={(e) => void handleSubmit(save, toastFirstError)(e)}>
      <Input aria-label={`New name for ${category.name}`} maxLength={60} {...register("name")} />
      <Button type="submit" size="sm" disabled={rename.isPending || !name.trim()}>
        Save
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>
        Cancel
      </Button>
    </form>
  );
}

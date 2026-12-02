import { useAuth } from "@clerk/clerk-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { toast } from "sonner";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import { queryKey } from "@/api/queryKeys";
import AuthMeError from "@/components/AuthMeError";
import QueryError from "@/components/QueryError";
import UploadProgress from "@/components/UploadProgress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthMe } from "@/hooks/useAuthMe";
import { useChunkedUpload } from "@/hooks/useChunkedUpload";
import { MAX_FILE_BYTES, type UploadInterrupted } from "@/lib/chunkedSongUpload";
import { FX_EDITOR_ROLES } from "@/lib/eventRoles";
import { formatSize, groupByCategory } from "@/lib/fxMusic";
import type { ApiFxCategory, ApiFxSong } from "@/schemas";

const SELECT_CLASS = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return ua.includes("Mac") && typeof document !== "undefined" && "ontouchend" in document;
}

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
              className={`${SELECT_CLASS} max-w-56`}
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
  const { getToken } = useAuth();
  const client = useQueryClient();
  const { progress, interrupted, upload, clearInterrupted } = useChunkedUpload();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [inputKey, setInputKey] = useState(0);
  const busy = progress.stage !== "idle";

  const send = async (resume: UploadInterrupted | null = null) => {
    if (!file) return toast.error("Choose a file");
    if (file.size > MAX_FILE_BYTES) return toast.error("The file is over 100 MB");
    if (!title.trim()) return toast.error("Give it a title");
    if (!categoryId) return toast.error("Choose a category");
    try {
      await upload(
        {
          file,
          getToken,
          endpoint: endpoints.fx.uploadChunk,
          buildFormFields: () => ({ title: title.trim(), category_id: categoryId }),
        },
        resume
      );
      toast.success(`Added "${title.trim()}" to the pool`);
      setFile(null);
      setTitle("");
      setInputKey((k) => k + 1);
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKey(endpoints.fx.songs) }),
        client.invalidateQueries({ queryKey: queryKey(endpoints.fx.categories) }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add to the pool</CardTitle>
      </CardHeader>
      <CardContent>
        {categories.length === 0 ? (
          <p className="text-sm text-muted-foreground">There are no categories yet: an admin adds them.</p>
        ) : (
          <form
            className="grid max-w-lg gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              clearInterrupted();
              void send();
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="fx-file">Audio file</Label>
              <Input
                key={inputKey}
                id="fx-file"
                type="file"
                accept={isIOS() ? undefined : "audio/*"}
                className="cursor-pointer"
                onChange={(e) => {
                  const picked = e.target.files?.[0] ?? null;
                  setFile(picked);
                  if (picked && !title) setTitle(picked.name.replace(/\.[^.]+$/, ""));
                }}
              />
              <p className="text-xs text-muted-foreground">MP3, WAV, FLAC, or M4A — max 100 MB</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="fx-title">Title</Label>
              <Input id="fx-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
              <p className="text-xs text-muted-foreground">
                Written into the file&apos;s tags and its name in each event&apos;s folder.
              </p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="fx-category">Category</Label>
              <select
                id="fx-category"
                className={SELECT_CLASS}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                <option value="">Choose a category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Button type="submit" disabled={busy}>
                {busy ? "Uploading…" : "Upload"}
              </Button>
            </div>
            <UploadProgress
              progress={progress}
              fileSize={file?.size ?? null}
              interrupted={interrupted}
              onResume={() => void send(interrupted)}
              resumeDisabled={busy}
            />
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function SongRow({ song, categories }: { song: ApiFxSong; categories: ApiFxCategory[] }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(song.title);
  const [categoryId, setCategoryId] = useState(song.category_id ?? "");
  const invalidates = [endpoints.fx.songs, endpoints.fx.categories, endpoints.events.fx] as const;
  const update = useEndpointMutation(endpoints.fx.updateSong, { invalidates });
  const remove = useEndpointMutation(endpoints.fx.removeSong, { invalidates });

  const save = async () => {
    try {
      await update.mutateAsync({
        params: { id: song.id },
        body: { title: title.trim(), category_id: categoryId || undefined },
      });
      toast.success("Saved. Events it is on get their files re-tagged in a few minutes.");
      setEditing(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    }
  };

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
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
          <div className="space-y-1">
            <Label htmlFor={`fx-title-${song.id}`}>Title</Label>
            <Input
              id={`fx-title-${song.id}`}
              value={title}
              maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`fx-category-${song.id}`}>Category</Label>
            <select
              id={`fx-category-${song.id}`}
              className={SELECT_CLASS}
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <Button size="sm" disabled={update.isPending || !title.trim()} onClick={() => void save()}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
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

function CategoriesCard({ categories }: { categories: ApiFxCategory[] }) {
  const invalidates = [endpoints.fx.categories, endpoints.fx.songs, endpoints.events.fx] as const;
  const create = useEndpointMutation(endpoints.fx.createCategory, { invalidates });
  const rename = useEndpointMutation(endpoints.fx.renameCategory, { invalidates });
  const remove = useEndpointMutation(endpoints.fx.removeCategory, { invalidates });
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const add = async () => {
    try {
      await create.mutateAsync({ body: { name: name.trim() } });
      setName("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't add the category");
    }
  };

  const saveRename = async () => {
    if (!renaming) return;
    try {
      await rename.mutateAsync({ params: { id: renaming.id }, body: { name: renaming.name.trim() } });
      setRenaming(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't rename the category");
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
            {renaming?.id === c.id ? (
              <div className="flex flex-1 gap-2">
                <Input
                  aria-label={`New name for ${c.name}`}
                  value={renaming.name}
                  maxLength={60}
                  onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
                />
                <Button size="sm" disabled={rename.isPending || !renaming.name.trim()} onClick={() => void saveRename()}>
                  Save
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRenaming(null)}>
                  Cancel
                </Button>
              </div>
            ) : (
              <>
                <span>
                  <span className="font-medium">{c.name}</span>{" "}
                  <span className="text-muted-foreground">
                    {c.song_count} song{c.song_count === 1 ? "" : "s"}
                  </span>
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setRenaming({ id: c.id, name: c.name })}>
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
        <form
          className="flex max-w-md gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Input
            aria-label="New category"
            placeholder="New category"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" disabled={create.isPending || !name.trim()}>
            Add
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

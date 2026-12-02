import { useAuth } from "@clerk/clerk-react";
import { useState } from "react";
import { toast } from "sonner";
import type { Endpoint } from "@/api/endpoints";
import UploadProgress from "@/components/UploadProgress";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useChunkedUpload } from "@/hooks/useChunkedUpload";
import { MAX_FILE_BYTES, type UploadInterrupted } from "@/lib/chunkedSongUpload";
import type { ApiFxCategory } from "@/schemas";

export const FX_SELECT_CLASS = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return ua.includes("Mac") && typeof document !== "undefined" && "ontouchend" in document;
}

type Props = {
  categories: ApiFxCategory[];
  /** The chunk endpoint: the pool's, or an event's own (with `params`). */
  endpoint: Endpoint<void, FormData, unknown> | Endpoint<{ id: string }, FormData, unknown>;
  params?: { id: string };
  /** Field ids are prefixed with this, so two forms can share a page. */
  idPrefix: string;
  /** After a finished upload, with its title: say where it went, refresh what shows it. */
  onUploaded: (title: string) => void | Promise<void>;
};

/**
 * An FX song's upload: the file, its title and category, sent in chunks with
 * the routine upload's own loop (resumable when a chunk keeps failing).
 */
export default function FxUploadForm({ categories, endpoint, params, idPrefix, onUploaded }: Props) {
  const { getToken } = useAuth();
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
          endpoint,
          params,
          buildFormFields: () => ({ title: title.trim(), category_id: categoryId }),
        },
        resume
      );
      const sent = title.trim();
      setFile(null);
      setTitle("");
      setInputKey((k) => k + 1);
      await onUploaded(sent);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    }
  };

  if (categories.length === 0) {
    return <p className="text-sm text-muted-foreground">There are no categories yet: an admin adds them.</p>;
  }
  return (
    <form
      className="grid max-w-lg gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        clearInterrupted();
        void send();
      }}
    >
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-file`}>Audio file</Label>
        <Input
          key={inputKey}
          id={`${idPrefix}-file`}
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
        <Label htmlFor={`${idPrefix}-title`}>Title</Label>
        <Input id={`${idPrefix}-title`} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        <p className="text-xs text-muted-foreground">
          Written into the file&apos;s tags and its name in the event&apos;s folder.
        </p>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-category`}>Category</Label>
        <select
          id={`${idPrefix}-category`}
          className={FX_SELECT_CLASS}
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
  );
}

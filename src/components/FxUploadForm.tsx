import { useAuth } from "@clerk/clerk-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import type { Endpoint } from "@/api/endpoints";
import UploadProgress from "@/components/UploadProgress";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useChunkedUpload } from "@/hooks/useChunkedUpload";
import { MAX_FILE_BYTES, type UploadInterrupted } from "@/lib/chunkedSongUpload";
import { toastFirstError } from "@/lib/formErrors";
import { categoryChoices } from "@/lib/fxMusic";
import type { ApiFxCategory } from "@/schemas";

export const FX_SELECT_CLASS = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return ua.includes("Mac") && typeof document !== "undefined" && "ontouchend" in document;
}

type Props = {
  /** The shared categories (and sub-categories). */
  categories: ApiFxCategory[];
  /** The event's own categories, for an event's own upload. */
  eventCategories?: ApiFxCategory[];
  /** The chunk endpoint: the pool's, or an event's own (with `params`). */
  endpoint: Endpoint<void, FormData, unknown> | Endpoint<{ id: string }, FormData, unknown>;
  params?: { id: string };
  /** Field ids are prefixed with this, so two forms can share a page. */
  idPrefix: string;
  /** After a finished upload, with its title: say where it went, refresh what shows it. */
  onUploaded: (title: string) => void | Promise<void>;
};

/** The upload's fields; a refused submit toasts the first problem. */
const fxUploadSchema = z.object({
  file: z
    .custom<File | null>()
    .refine((f): f is File => f instanceof File, "Choose a file")
    .refine((f) => !f || f.size <= MAX_FILE_BYTES, "The file is over 100 MB"),
  title: z.string().trim().min(1, "Give it a title").max(120),
  categoryId: z.string().min(1, "Choose a category"),
});
type FxUploadValues = z.input<typeof fxUploadSchema>;

/**
 * An FX song's upload: the file, its title and category, sent in chunks with
 * the routine upload's own loop (resumable when a chunk keeps failing).
 */
export default function FxUploadForm({ categories, eventCategories = [], endpoint, params, idPrefix, onUploaded }: Props) {
  const { getToken } = useAuth();
  const { progress, interrupted, upload, clearInterrupted } = useChunkedUpload();
  const form = useForm<FxUploadValues>({
    resolver: zodResolver(fxUploadSchema),
    defaultValues: { file: null, title: "", categoryId: "" },
  });
  const { register, handleSubmit, setValue, getValues, watch, reset } = form;
  const file = watch("file");
  const [inputKey, setInputKey] = useState(0);
  const busy = progress.stage !== "idle";

  const send = async (values: FxUploadValues, resume: UploadInterrupted | null = null) => {
    // The schema has refused a submit without a file.
    if (!values.file) return;
    const title = values.title.trim();
    try {
      await upload(
        {
          file: values.file,
          getToken,
          endpoint,
          params,
          buildFormFields: () => ({ title, category_id: values.categoryId }),
        },
        resume
      );
      reset({ file: null, title: "", categoryId: values.categoryId });
      setInputKey((k) => k + 1);
      await onUploaded(title);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    }
  };

  if (categories.length === 0 && eventCategories.length === 0) {
    return <p className="text-sm text-muted-foreground">There are no categories yet: an admin adds them.</p>;
  }
  const shared = categoryChoices(categories);
  const own = categoryChoices(eventCategories);
  return (
    <form
      className="grid max-w-lg gap-4"
      onSubmit={(e) => {
        clearInterrupted();
        void handleSubmit((values) => send(values), toastFirstError)(e);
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
            setValue("file", picked);
            if (picked && !getValues("title")) setValue("title", picked.name.replace(/\.[^.]+$/, ""));
          }}
        />
        <p className="text-xs text-muted-foreground">MP3, WAV, FLAC, or M4A — max 100 MB</p>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-title`}>Title</Label>
        <Input id={`${idPrefix}-title`} maxLength={120} {...register("title")} />
        <p className="text-xs text-muted-foreground">
          Written into the file&apos;s tags and its name in the event&apos;s folder.
        </p>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-category`}>Category</Label>
        <select id={`${idPrefix}-category`} className={FX_SELECT_CLASS} {...register("categoryId")}>
          <option value="">Choose a category</option>
          {own.length > 0 ? (
            <>
              <optgroup label="This event only">
                {own.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Shared">
                {shared.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </optgroup>
            </>
          ) : (
            shared.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))
          )}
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
        onResume={() => void handleSubmit((values) => send(values, interrupted), toastFirstError)()}
        resumeDisabled={busy}
      />
    </form>
  );
}

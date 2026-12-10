import { useAuth } from "@clerk/clerk-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { AudioLines } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ApiError } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import { aiDetectionField } from "@/components/AiDetectionChoice";
import AudioCheckResults from "@/components/AudioCheckResults";
import UploadProgress from "@/components/UploadProgress";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useChunkedUpload } from "@/hooks/useChunkedUpload";
import { MAX_FILE_BYTES, UploadInterrupted, UploadRefused } from "@/lib/chunkedSongUpload";
import { LINK_MAX, musicLinkKind } from "@/lib/musicLinks";
import { isIOS } from "@/lib/platform";
import { type ApiAudioCheck, ApiAudioCheckSchema } from "@/schemas";

/** What to tell the dancer when a check could not be made. */
export function checkErrorMessage(err: unknown): string {
  const code = err instanceof UploadRefused || err instanceof ApiError ? err.code : undefined;
  if (code === "RATE_LIMITED") {
    // The API's own words carry the configured limit.
    return err instanceof Error && err.message
      ? err.message
      : "You've made all your checks for today. Please try again tomorrow.";
  }
  if (code === "TOO_MANY_CHECKS") {
    return "You already have checks in progress. Wait for them to finish, then try again.";
  }
  if (err instanceof Error) return err.message;
  return "The check didn't finish. Please try again.";
}

type Mode = "file" | "link";

const MODES: { value: Mode; label: string }[] = [
  { value: "file", label: "Audio file" },
  { value: "link", label: "Link" },
];

/** The check form: a file under the upload limit, or a link the API takes. */
const checkSongSchema = z
  .object({
    mode: z.enum(["file", "link"]),
    file: z.custom<File | null>(),
    link: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.mode === "file") {
      if (!v.file) {
        ctx.addIssue({ code: "custom", path: ["file"], message: "Please select an audio file." });
      } else if (v.file.size > MAX_FILE_BYTES) {
        ctx.addIssue({ code: "custom", path: ["file"], message: "The file is over the 100 MB limit." });
      }
    } else if (!musicLinkKind(v.link)) {
      ctx.addIssue({
        code: "custom",
        path: ["link"],
        message: "Give a Spotify track link, an ISRC or a direct link to an audio file.",
      });
    }
  });

type CheckSongValues = z.infer<typeof checkSongSchema>;

/** What was checked, for the results card's title. */
type Checked = { check: ApiAudioCheck; title: string; fromLink: boolean };

/**
 * Check a song before uploading it, or before there is a file. A file is sent
 * in chunks, measured against the music standard and then deleted; a link (a
 * Spotify track, an ISRC or an audio URL) is checked by SH Labs only. Either
 * way the song goes to SH Labs' AI check: that is the page's purpose, so it
 * says so rather than offering an opt-out.
 */
export default function CheckSongPage() {
  const { getToken } = useAuth();
  const { progress, interrupted, upload, clearInterrupted } = useChunkedUpload();
  const checkLink = useEndpointMutation(endpoints.audioChecks.checkLink);
  const limits = useEndpointQuery(endpoints.audioChecks.limits);
  const perDay = limits.data?.checks_per_day;
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<CheckSongValues>({
    resolver: zodResolver(checkSongSchema),
    defaultValues: { mode: "file", file: null, link: "" },
  });
  const mode = watch("mode");
  const file = watch("file");
  const link = watch("link");
  const [checked, setChecked] = useState<Checked | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const error = (mode === "file" ? errors.file?.message : errors.link?.message) ?? checkError;

  const reset = () => {
    setChecked(null);
    setCheckError(null);
  };

  const run = async (values: CheckSongValues, resume: UploadInterrupted | null = null) => {
    reset();
    try {
      if (values.mode === "link") {
        const check = await checkLink.mutateAsync({ body: { link: values.link.trim() } });
        setChecked({ check, title: values.link.trim(), fromLink: true });
        return;
      }
      if (!values.file) return;
      const answer = await upload(
        {
          file: values.file,
          getToken,
          // The page always sends the song to SH Labs: it has no opt-out.
          buildFormFields: () => aiDetectionField(false),
          endpoint: endpoints.audioChecks.check,
        },
        resume
      );
      setChecked({ check: ApiAudioCheckSchema.parse(answer), title: values.file.name, fromLink: false });
      clearInterrupted();
    } catch (err) {
      if (!(err instanceof UploadInterrupted)) setCheckError(checkErrorMessage(err));
    }
  };

  const ready = mode === "file" ? !!file : link.trim() !== "";

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1>Check a song</h1>
          </CardTitle>
          <CardDescription>
            See whether a song meets the{" "}
            <a href="/how-it-works/music-standard" className="text-primary underline underline-offset-2">
              competition music standard
            </a>{" "}
            before you upload it, or check a song you&apos;re thinking of using with a link. A file is checked and then
            deleted: it isn&apos;t added to your songs.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={(e) => void handleSubmit((values) => run(values))(e)}>
            <ChoiceGroup
              ariaLabel="Check a song by"
              options={MODES}
              value={mode}
              onChange={(next) => {
                setValue("mode", next);
                clearErrors();
                reset();
              }}
            />
            {mode === "file" ? (
              <div className="space-y-1">
                <Label htmlFor="check-file">Audio file</Label>
                <Input
                  id="check-file"
                  type="file"
                  accept={isIOS() ? undefined : "audio/*"}
                  onChange={(e) => {
                    setValue("file", e.target.files?.[0] ?? null);
                    clearErrors("file");
                    reset();
                    clearInterrupted();
                  }}
                  className="cursor-pointer"
                />
                <p className="text-xs text-muted-foreground">MP3, AAC (M4A), WAV, AIFF or FLAC — max 100 MB</p>
              </div>
            ) : (
              <div className="space-y-1">
                <Label htmlFor="check-link">Song link</Label>
                <Input
                  id="check-link"
                  type="text"
                  inputMode="url"
                  autoComplete="off"
                  maxLength={LINK_MAX}
                  placeholder="https://open.spotify.com/track/…"
                  {...register("link", {
                    onChange: () => {
                      clearErrors("link");
                      reset();
                    },
                  })}
                />
                <p className="text-xs text-muted-foreground">
                  A Spotify track link, an ISRC or a direct link to an audio file. A link gets the AI check only: the
                  music standard checks need the file.
                </p>
              </div>
            )}
            <p className="text-sm text-muted-foreground">
              Songs you check are sent to SH Labs for an AI check. Its result is shown for information only and never
              affects your song.
              {perDay !== undefined && ` You can check ${perDay} ${perDay === 1 ? "song" : "songs"} a day.`}
            </p>
            <Button type="submit" disabled={!ready || isSubmitting} className="w-full sm:w-auto">
              {isSubmitting ? "Checking…" : "Check song"}
            </Button>
            {mode === "file" && (
              <UploadProgress
                progress={progress}
                fileSize={file?.size ?? null}
                interrupted={interrupted}
                onResume={() => void handleSubmit((values) => run(values, interrupted))()}
                resumeDisabled={isSubmitting}
              />
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </form>
        </CardContent>
      </Card>
      {checked && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-3">
              <AudioLines className="size-7 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0">
                <CardTitle>
                  <h2 translate="no" className="truncate">
                    {checked.title}
                  </h2>
                </CardTitle>
                <CardDescription>
                  {checked.fromLink
                    ? "AI check complete"
                    : `${checked.check.status === "checked" ? "Check complete" : "Check finished"} · Standard ${checked.check.standard_version}`}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <AudioCheckResults check={checked.check} fromLink={checked.fromLink} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

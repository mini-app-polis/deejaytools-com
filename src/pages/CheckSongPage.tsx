import { useAuth } from "@clerk/clerk-react";
import { AudioLines } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import AiDetectionChoice, { aiDetectionField } from "@/components/AiDetectionChoice";
import AudioCheckResults from "@/components/AudioCheckResults";
import UploadProgress from "@/components/UploadProgress";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { endpoints } from "@/api/endpoints";
import { useChunkedUpload } from "@/hooks/useChunkedUpload";
import { MAX_FILE_BYTES, UploadInterrupted, UploadRefused } from "@/lib/chunkedSongUpload";
import { isIOS } from "@/lib/platform";
import { type ApiAudioCheck, ApiAudioCheckSchema } from "@/schemas";

/** What to tell the dancer when a check could not be made. */
export function checkErrorMessage(err: unknown): string {
  if (err instanceof UploadRefused) {
    if (err.code === "RATE_LIMITED") {
      return "You've checked 10 files in the last hour. Please try again later.";
    }
    if (err.code === "TOO_MANY_CHECKS") {
      return "You already have checks in progress. Wait for them to finish, then try again.";
    }
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return "The check didn't finish. Please try again.";
}

/** The check form: one file, under the upload limit, and the AI choice. */
const checkSongSchema = z
  .object({
    file: z.custom<File | null>(),
    aiOptOut: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (!v.file) {
      ctx.addIssue({ code: "custom", path: ["file"], message: "Please select an audio file." });
    } else if (v.file.size > MAX_FILE_BYTES) {
      ctx.addIssue({ code: "custom", path: ["file"], message: "The file is over the 100 MB limit." });
    }
  });

type CheckSongValues = z.infer<typeof checkSongSchema>;

/**
 * Check a song against the music standard before uploading it: the file is
 * sent in chunks, measured and judged, and then deleted. Nothing is saved.
 */
export default function CheckSongPage() {
  const { getToken } = useAuth();
  const { progress, interrupted, upload, clearInterrupted } = useChunkedUpload();
  const {
    handleSubmit,
    setValue,
    watch,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<CheckSongValues>({
    resolver: zodResolver(checkSongSchema),
    defaultValues: { file: null, aiOptOut: false },
  });
  const file = watch("file");
  const aiOptOut = watch("aiOptOut");
  const [check, setCheck] = useState<ApiAudioCheck | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const error = errors.file?.message ?? checkError;

  const run = async (values: CheckSongValues, resume: UploadInterrupted | null = null) => {
    if (!values.file) return;
    setCheckError(null);
    setCheck(null);
    try {
      const answer = await upload(
        {
          file: values.file,
          getToken,
          buildFormFields: () => aiDetectionField(values.aiOptOut),
          endpoint: endpoints.audioChecks.check,
        },
        resume
      );
      setCheck(ApiAudioCheckSchema.parse(answer));
      clearInterrupted();
    } catch (err) {
      if (!(err instanceof UploadInterrupted)) setCheckError(checkErrorMessage(err));
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1>Check a song</h1>
          </CardTitle>
          <CardDescription>
            See whether a file meets the competition music standard before you upload it. The file is checked and
            then deleted: nothing is saved.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-4"
            onSubmit={(e) => void handleSubmit((values) => run(values))(e)}
          >
            <div className="space-y-1">
              <Label htmlFor="check-file">Audio file</Label>
              <Input
                id="check-file"
                type="file"
                accept={isIOS() ? undefined : "audio/*"}
                onChange={(e) => {
                  setValue("file", e.target.files?.[0] ?? null);
                  clearErrors("file");
                  setCheck(null);
                  setCheckError(null);
                  clearInterrupted();
                }}
                className="cursor-pointer"
              />
              <p className="text-xs text-muted-foreground">MP3, AAC (M4A), WAV, AIFF or FLAC — max 100 MB</p>
            </div>
            <AiDetectionChoice
              id="check-ai-opt-out"
              optOut={aiOptOut}
              onChange={(optOut) => setValue("aiOptOut", optOut)}
            />
            <Button type="submit" disabled={!file || isSubmitting} className="w-full sm:w-auto">
              {isSubmitting ? "Checking…" : "Check song"}
            </Button>
            <UploadProgress
              progress={progress}
              fileSize={file?.size ?? null}
              interrupted={interrupted}
              onResume={() => void handleSubmit((values) => run(values, interrupted))()}
              resumeDisabled={isSubmitting}
            />
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </form>
        </CardContent>
      </Card>
      {check && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-3">
              <AudioLines className="size-7 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0">
                <CardTitle>
                  <h2 translate="no" className="truncate">
                    {file?.name ?? "Your file"}
                  </h2>
                </CardTitle>
                <CardDescription>
                  {check.status === "checked" ? "Check complete" : "Check finished"} · Standard{" "}
                  {check.standard_version}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <AudioCheckResults check={check} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

import { useAuth } from "@clerk/clerk-react";
import { useState } from "react";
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

/**
 * Check a song against the music standard before uploading it: the file is
 * sent in chunks, measured and judged, and then deleted. Nothing is saved.
 */
export default function CheckSongPage() {
  const { getToken } = useAuth();
  const { progress, interrupted, upload, clearInterrupted } = useChunkedUpload();
  const [file, setFile] = useState<File | null>(null);
  const [aiOptOut, setAiOptOut] = useState(false);
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState<ApiAudioCheck | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (resume: UploadInterrupted | null = null) => {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setError("The file is over the 100 MB limit.");
      return;
    }
    setChecking(true);
    setError(null);
    setCheck(null);
    try {
      const answer = await upload(
        {
          file,
          getToken,
          buildFormFields: () => aiDetectionField(aiOptOut),
          endpoint: endpoints.audioChecks.check,
        },
        resume
      );
      setCheck(ApiAudioCheckSchema.parse(answer));
      clearInterrupted();
    } catch (err) {
      if (!(err instanceof UploadInterrupted)) setError(checkErrorMessage(err));
    } finally {
      setChecking(false);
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
            onSubmit={(e) => {
              e.preventDefault();
              void run();
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="check-file">Audio file</Label>
              <Input
                id="check-file"
                type="file"
                accept={isIOS() ? undefined : "audio/*"}
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setCheck(null);
                  setError(null);
                  clearInterrupted();
                }}
                className="cursor-pointer"
              />
              <p className="text-xs text-muted-foreground">MP3, AAC (M4A), WAV, AIFF or FLAC — max 100 MB</p>
            </div>
            <AiDetectionChoice id="check-ai-opt-out" optOut={aiOptOut} onChange={setAiOptOut} />
            <Button type="submit" disabled={!file || checking} className="w-full sm:w-auto">
              {checking ? "Checking…" : "Check song"}
            </Button>
            <UploadProgress
              progress={progress}
              fileSize={file?.size ?? null}
              interrupted={interrupted}
              onResume={() => void run(interrupted)}
              resumeDisabled={checking}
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
            <CardTitle>
              <h2 translate="no">{file?.name ?? "Your file"}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <AudioCheckResults check={check} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

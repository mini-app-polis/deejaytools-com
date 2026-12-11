import { useAuth } from "@clerk/clerk-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import { queryKey } from "@/api/queryKeys";
import QueryError from "@/components/QueryError";
import { Button } from "@/components/ui/button";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { Form, FormControl, FormDescription, FormField, FormItem, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { DIVISION_NAME_MAX, OTHER_DIVISION, TEXT_MAX, type ApiTeam } from "@/schemas";
import { toastFirstError } from "@/lib/formErrors";
import { MAX_FILE_BYTES, uploadedSongId, type UploadInterrupted } from "@/lib/chunkedSongUpload";
import AiDetectionChoice, { aiDetectionField } from "@/components/AiDetectionChoice";
import { useChunkedUpload } from "@/hooks/useChunkedUpload";
import { useUploadAudioCheck } from "@/hooks/useUploadAudioCheck";
import UploadProgress, { AudioCheckProgress } from "@/components/UploadProgress";
import SongUploadedDialog from "@/components/SongUploadedDialog";

// A stable empty list while the teams have not loaded, so the effect over it holds.
const NO_TEAMS: readonly ApiTeam[] = [];

// Other means typing the division (ADR-0018 in api-deejaytools).
const SPECIAL_DIVISION_OPTIONS = ["Teams", "Cabaret", "Exhibition", OTHER_DIVISION];

// Checked in this order; only the first problem is reported.
const specialUploadSchema = z
  .object({
    file: z.custom<File | null>(),
    division: z.string(),
    otherDivision: z.string(),
    entityName: z.string(),
    selectedTeamId: z.string(),
    routineName: z.string(),
    descriptor: z.string(),
  })
  .superRefine((v, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (!v.file) return fail("file", "Please select an audio file.");
    if (v.file.size > MAX_FILE_BYTES) {
      return fail("file", "That file is too large. Please choose an audio file under 100 MB.");
    }
    if (!v.division) return fail("division", "Please select a division.");
    if (v.division === OTHER_DIVISION && !v.otherDivision.trim()) {
      return fail("otherDivision", "Please type your division.");
    }
    if (v.otherDivision.trim().length > DIVISION_NAME_MAX) {
      return fail("otherDivision", `Please keep the division under ${DIVISION_NAME_MAX} characters.`);
    }
    if (v.division === "Teams") {
      if (!v.selectedTeamId) fail("selectedTeamId", "Please select a team.");
    } else if (!v.entityName.trim()) {
      fail("entityName", "Please enter a group name.");
    }
  });
type SpecialUploadValues = z.infer<typeof specialUploadSchema>;

const EMPTY_FORM: SpecialUploadValues = {
  file: null,
  division: "",
  otherDivision: "",
  entityName: "",
  selectedTeamId: "",
  routineName: "",
  descriptor: "",
};

function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  if (ua.includes("Mac") && typeof document !== "undefined" && "ontouchend" in document) return true;
  return false;
}

export default function SpecialUploadForm() {
  const queryClient = useQueryClient();
  const { getToken } = useAuth();

  const teamsQuery = useEndpointQuery(endpoints.teams.list);
  const teams = teamsQuery.data ?? NO_TEAMS;
  const loading = teamsQuery.isLoading;

  const form = useForm<SpecialUploadValues>({
    resolver: zodResolver(specialUploadSchema),
    defaultValues: EMPTY_FORM,
  });
  const {
    register,
    handleSubmit,
    reset,
    getValues,
    setValue,
    watch,
    formState: { isSubmitting },
  } = form;
  const file = watch("file");
  const division = watch("division");
  const entityName = watch("entityName");
  const selectedTeamId = watch("selectedTeamId");
  const [fileInputKey, setFileInputKey] = useState(0);
  // The AI detection choice this upload carries (AiDetectionChoice).
  const [aiOptOut, setAiOptOut] = useState(false);
  const [formKey, setFormKey] = useState(0);
  // An upload just finished: the song it saved, whose audio check the form
  // waits for (unless skipped) before the dialog offering to add it to an
  // event.
  const [uploaded, setUploaded] = useState<{ songId: string | null; skipped: boolean } | null>(null);
  const audioCheck = useUploadAudioCheck(uploaded && !uploaded.skipped ? uploaded.songId : null);
  const showUploadedDialog =
    uploaded !== null &&
    (uploaded.songId === null || uploaded.skipped || audioCheck.settled || audioCheck.timedOut);
  const { progress: uploadState, interrupted, upload, clearInterrupted } = useChunkedUpload();

  // An upload that stopped is offered for resuming only with its own file.
  useEffect(() => {
    if (interrupted && interrupted.resume.file !== file) clearInterrupted();
  }, [interrupted, file, clearInterrupted]);

  // Preselect the first team once the teams load.
  useEffect(() => {
    if (teams.length > 0 && getValues("selectedTeamId") === "") setValue("selectedTeamId", teams[0].id);
  }, [teams, getValues, setValue]);

  const handleUpload = async (
    { file, division, otherDivision, entityName, selectedTeamId, routineName, descriptor }: SpecialUploadValues,
    resume: UploadInterrupted | null = null
  ) => {
    // The schema has refused a submit without a file.
    if (!file) return;
    setUploaded(null);
    const isTeams = division === "Teams";
    try {
      const saved = await upload({
        file,
        getToken,
        buildFormFields: () => {
          const fields: Record<string, string> = {
            division,
            ...(division === OTHER_DIVISION ? { other_division: otherDivision.trim() } : {}),
            entity_type: isTeams ? "team" : "other",
            routine_name: routineName.trim() || "",
            personal_descriptor: descriptor.trim() || "",
            ...aiDetectionField(aiOptOut),
          };
          if (isTeams) {
            fields.team_id = selectedTeamId;
          } else {
            fields.entity_name = entityName.trim();
          }
          return fields;
        },
      }, resume);

      toast.success("Song uploaded successfully.");
      // The upload goes through its own fetch loop, so the lists it changes
      // are refreshed here.
      for (const ep of [endpoints.songs.list, endpoints.registrationReminders.list]) {
        void queryClient.invalidateQueries({ queryKey: queryKey(ep) });
      }
      reset({ ...EMPTY_FORM, selectedTeamId: teams.length > 0 ? teams[0].id : "" });
      setFileInputKey((k) => k + 1);
      setFormKey((k) => k + 1);
      setUploaded({ songId: uploadedSongId(saved), skipped: false });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed.");
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const submitDisabled =
    isSubmitting ||
    !division ||
    (division === OTHER_DIVISION && !watch("otherDivision").trim()) ||
    (division === "Teams" ? teams.length === 0 || !selectedTeamId : !entityName.trim());

  return (
    <Form {...form}>
      <form noValidate onSubmit={(e) => void handleSubmit((values) => handleUpload(values), toastFirstError)(e)} className="space-y-4">
        <FormField
          control={form.control}
          name="division"
          render={({ field }) => (
            <FormItem>
              <Label>Division</Label>
              <FormControl>
                <ChoiceGroup
                  key={formKey}
                  ariaLabel="Division"
                  options={SPECIAL_DIVISION_OPTIONS.map((d) => ({ value: d, label: d }))}
                  value={field.value}
                  onChange={field.onChange}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {division === OTHER_DIVISION && (
          <FormField
            control={form.control}
            name="otherDivision"
            render={({ field }) => (
              <FormItem>
                <Label htmlFor="special-other-division">Your division</Label>
                <FormControl>
                  <Input id="special-other-division" maxLength={DIVISION_NAME_MAX} placeholder="e.g. Pro Showcase" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        {division === "Teams" && (
          <FormField
            control={form.control}
            name="selectedTeamId"
            render={({ field }) => (
              <FormItem>
                <Label>Team</Label>
                {teamsQuery.error && !teamsQuery.data ? (
                  <QueryError what="your teams" error={teamsQuery.error} onRetry={() => void teamsQuery.refetch()} />
                ) : teams.length === 0 ? (
                  <p className="text-sm text-amber-600 dark:text-amber-500">
                    You need a team to upload. Add one on the{" "}
                    <Link to="/my-profile" className="underline font-medium">My Profile</Link> page.
                  </p>
                ) : (
                  <FormControl>
                    <ChoiceGroup
                      key={`${formKey}-team`}
                      ariaLabel="Team"
                      options={teams.map((t) => ({ value: t.id, label: t.identifier }))}
                      value={field.value}
                      onChange={field.onChange}
                    />
                  </FormControl>
                )}
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        {division && division !== "Teams" && (
          <FormField
            control={form.control}
            name="entityName"
            render={({ field }) => (
              <FormItem>
                <Label htmlFor="special-group-name">Group Name</Label>
                <FormControl>
                  <Input
                    id="special-group-name"
                    maxLength={TEXT_MAX.name}
                    {...field}
                    placeholder="Enter the group name"
                    required
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        <div className="space-y-2">
          <Label htmlFor="special-routine">Routine / Song name</Label>
          <Input
            id="special-routine"
            maxLength={TEXT_MAX.title}
            {...register("routineName")}
            placeholder="Optional — recommended"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="special-descriptor">Personal descriptor</Label>
          <Input
            id="special-descriptor"
            maxLength={TEXT_MAX.title}
            {...register("descriptor")}
            placeholder="e.g. 98%, -2%, v3, 2026-02-01"
          />
        </div>
        <FormField
          control={form.control}
          name="file"
          render={({ field }) => (
            <FormItem>
              <Label htmlFor="special-file">Audio file</Label>
              <FormControl>
                <Input
                  key={fileInputKey}
                  id="special-file"
                  type="file"
                  accept={isIOS() ? undefined : "audio/*"}
                  name={field.name}
                  ref={field.ref}
                  onBlur={field.onBlur}
                  onChange={(e) => field.onChange(e.target.files?.[0] ?? null)}
                  className="cursor-pointer"
                />
              </FormControl>
              <FormDescription className="text-xs">MP3, WAV, FLAC, or M4A — max 100 MB</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <AiDetectionChoice id="special-ai-opt-out" optOut={aiOptOut} onChange={setAiOptOut} />

        <p className="text-xs text-muted-foreground">
          Uploading doesn&apos;t enter the song in any event. Submit it to each event you&apos;re competing at.
        </p>

        <div className="sticky bottom-0 z-10 -mx-6 border-t bg-card/95 px-6 py-3 backdrop-blur supports-[backdrop-filter]:bg-card/80 sm:static sm:mx-0 sm:border-t-0 sm:bg-transparent sm:px-0 sm:py-0 sm:backdrop-blur-none">
          <Button type="submit" disabled={submitDisabled} className="w-full sm:w-auto">
            {isSubmitting ? "Uploading…" : "Upload song"}
          </Button>
        </div>

        <UploadProgress
          progress={uploadState}
          fileSize={file?.size ?? null}
          interrupted={interrupted}
          onResume={() => void handleSubmit((values) => handleUpload(values, interrupted), toastFirstError)()}
          resumeDisabled={isSubmitting}
        />
        {uploaded && !showUploadedDialog && (
          <AudioCheckProgress onSkip={() => setUploaded({ ...uploaded, skipped: true })} />
        )}
      </form>
      <SongUploadedDialog
        open={showUploadedDialog}
        onOpenChange={(open) => {
          if (!open) setUploaded(null);
        }}
        songId={uploaded?.songId ?? null}
        song={audioCheck.song}
        variant="self"
      />
    </Form>
  );
}

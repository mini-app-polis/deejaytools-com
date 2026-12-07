import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { type ApiEventPerson } from "@/schemas";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation, useEndpointQuery } from "@/api/queries";
import QueryError from "@/components/QueryError";
import { Button } from "@/components/ui/button";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormMessage } from "@/components/ui/form";
import { TabsContent } from "@/components/ui/tabs";
import { toastFirstError } from "@/lib/formErrors";
import { formatSessionTitleWithEvent } from "@/lib/sessionFormat";
import PersonPicker from "@/components/staff/PersonPicker";
import { FIELD_LABEL_CLASS } from "@/lib/formFields";

/** CheckIn For: the user is picked by search, then the session, song and division. */
const checkinForSchema = z.object({
  user: z
    .custom<ApiEventPerson | null>()
    .refine((u) => u !== null, "Select a user")
    .pipe(z.custom<ApiEventPerson>()),
  sessionId: z.string().min(1, "Select a session"),
  songId: z.string().min(1, "Select a song"),
  division: z.string().min(1, "Select a division"),
});
type CheckinForForm = z.input<typeof checkinForSchema>;
type CheckinForValues = z.output<typeof checkinForSchema>;

/**
 * The manager CheckIn For section: a real check-in on behalf of any user.
 * It renders its own TabsContent so it stays mounted while another manager
 * section is shown, keeping the form as it was.
 */
export default function ManagerCheckinForSection() {
  const sessionsQuery = useEndpointQuery(endpoints.sessions.list, { withToken: true });
  const sessions = sessionsQuery.data ?? null;
  const events = useEndpointQuery(endpoints.events.list).data ?? [];

  const form = useForm<CheckinForForm, unknown, CheckinForValues>({
    resolver: zodResolver(checkinForSchema),
    defaultValues: { user: null, sessionId: "", songId: "", division: "" },
  });
  const {
    handleSubmit: cfValidate,
    reset: cfReset,
    setValue: cfSetValue,
    watch: cfWatch,
    formState: { isSubmitting: cfSubmitting },
  } = form;
  const cfSelectedUser = cfWatch("user");
  const cfSessionId = cfWatch("sessionId");
  const cfSongId = cfWatch("songId");
  const cfDivision = cfWatch("division");
  const setCfSongId = (id: string) => cfSetValue("songId", id);
  const setCfDivision = (d: string) => cfSetValue("division", d);

  const cfActiveSessions = (sessions ?? []).filter(
    (s) => s.status === "checkin_open" || s.status === "in_progress"
  );
  const cfSessionObj = sessions?.find((s) => s.id === cfSessionId) ?? null;
  const cfSessionDivisions = (cfSessionObj?.divisions ?? []).map((d) => d.division_name);

  // A new user or session starts the song and division choice again.
  useEffect(() => {
    cfSetValue("songId", "");
    cfSetValue("division", "");
  }, [cfSelectedUser?.user_id, cfSessionId, cfSessionObj?.event_id, cfSetValue]);

  const cfEventId = cfSessionObj?.event_id ?? null;
  const cfSubmissionsQuery = useEndpointQuery(endpoints.admin.userEventSongSubmissions, {
    params: { id: cfSelectedUser?.user_id ?? "", eventId: cfEventId ?? "" },
    enabled: !!cfSelectedUser && !!cfSessionId && !!cfEventId,
  });
  // null until the user and session are chosen and their songs have loaded.
  const cfSubmissions =
    !cfSelectedUser || !cfSessionId ? null : !cfEventId ? [] : (cfSubmissionsQuery.data ?? null);

  // A picked song brings its division, when this session offers it.
  const selectCfSong = (songId: string) => {
    const submission = cfSubmissions?.find((s) => s.song_id === songId);
    if (!submission) return;
    const d = submission.division ?? "";
    setCfDivision(cfSessionDivisions.includes(d) ? d : "");
  };

  const createCheckin = useEndpointMutation(endpoints.checkins.create, {
    invalidates: [endpoints.queue.activeStaff, endpoints.queue.priority, endpoints.queue.nonPriority],
  });

  const submitCheckinFor = async ({ user, sessionId, songId, division }: CheckinForValues) => {
    try {
      await createCheckin.mutateAsync({ body: {
        sessionId,
        songId,
        divisionName: division,
        on_behalf_of_user_id: user.user_id,
      } });
      toast.success(`Checked in ${user.display_name}`);
      setCfSongId("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Check-in failed");
    }
  };

  return (
    <TabsContent value="checkin-for" className="mt-4 space-y-4">
      {!cfSelectedUser ? (
        <Card>
          <CardHeader><CardTitle>CheckIn For</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Find the user you&apos;re checking in for. The check-in is recorded exactly as if they did it themselves.
            </p>
            <div className="max-w-lg">
              <PersonPicker
                id="checkin-for-user"
                allUsers
                label="User to check in"
                value={null}
                onChange={(u) => cfSetValue("user", u)}
                autoFocus
              />
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <CardTitle>
                CheckIn For: {cfSelectedUser.display_name}
              </CardTitle>
              <Button
                variant="outline"
                size="sm"
                onClick={() => cfReset()}
              >
                Change user
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <Form {...form}>
              <form onSubmit={(e) => void cfValidate(submitCheckinFor, toastFirstError)(e)} className="space-y-4 max-w-lg">
                <FormField
                  control={form.control}
                  name="sessionId"
                  render={({ field }) => (
                    <FormItem className="space-y-0">
                      <label className={FIELD_LABEL_CLASS}>Session</label>
                      <FormControl>
                        <ChoiceGroup
                          ariaLabel="Session"
                          options={cfActiveSessions.map((s) => ({
                            value: s.id,
                            label: formatSessionTitleWithEvent(s, events),
                          }))}
                          value={field.value}
                          onChange={field.onChange}
                        />
                      </FormControl>
                      <FormMessage className="mt-1" />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="songId"
                  render={({ field }) => (
                    <FormItem className="space-y-0">
                      <label className={FIELD_LABEL_CLASS}>Song</label>
                      {cfSessionObj && !cfSessionObj.event_id ? (
                        <p className="text-sm text-muted-foreground">This session has no event</p>
                      ) : cfSubmissionsQuery.error && cfSubmissions === null ? (
                        <QueryError
                          what="this user's songs"
                          error={cfSubmissionsQuery.error}
                          onRetry={() => void cfSubmissionsQuery.refetch()}
                        />
                      ) : cfSubmissions !== null && cfSubmissions.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                          No songs submitted to this event for this user
                        </p>
                      ) : (
                        <FormControl>
                          <ChoiceGroup
                            ariaLabel="Song"
                            options={(cfSubmissions ?? []).map((sub) => ({
                              value: sub.song_id,
                              label: sub.song_label,
                            }))}
                            value={field.value}
                            onChange={(songId) => {
                              field.onChange(songId);
                              selectCfSong(songId);
                            }}
                            disabled={!cfSessionId || cfSubmissions === null}
                          />
                        </FormControl>
                      )}
                      <FormMessage className="mt-1" />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="division"
                  render={({ field }) => (
                    <FormItem className="space-y-0">
                      <label className={FIELD_LABEL_CLASS}>Division</label>
                      <FormControl>
                        <ChoiceGroup
                          ariaLabel="Division"
                          options={cfSessionDivisions.map((d) => ({ value: d, label: d }))}
                          value={field.value}
                          onChange={field.onChange}
                          disabled={!cfSessionId || cfSessionDivisions.length === 0}
                        />
                      </FormControl>
                      <FormMessage className="mt-1" />
                    </FormItem>
                  )}
                />

                <Button
                  type="submit"
                  disabled={
                    cfSubmitting ||
                    !cfSessionId ||
                    !cfSongId ||
                    !cfDivision
                  }
                  size="lg"
                  className="w-full sm:w-auto"
                >
                  {cfSubmitting ? "Checking in…" : "Check in"}
                </Button>
              </form>
            </Form>
          </CardContent>
        </Card>
      )}
    </TabsContent>
  );
}

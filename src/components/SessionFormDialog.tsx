import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { endpoints } from "@/api/endpoints";
import { useEndpointMutation } from "@/api/queries";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Form, FormControl, FormDescription, FormField, FormItem, FormMessage } from "@/components/ui/form";
import { useDivisions } from "@/hooks/useDivisions";
import { useEventDivisions } from "@/hooks/useEventDivisions";
import { eventPortalPath } from "@/lib/eventRoles";
import { FIELD_INPUT_CLASS, FIELD_LABEL_CLASS } from "@/lib/formFields";
import { toastFirstError } from "@/lib/formErrors";
import {
  CHECKIN_OFFSET_OPTIONS,
  DURATION_OPTIONS,
  buildSessionPayload,
  newSessionForm,
  sessionFormFromSession,
  sessionFormSchema,
  type SessionForm,
} from "@/lib/sessionForm";
import { DIVISION_STATE_LABELS } from "@/lib/sessionDivisions";
import { formatTimezoneAbbr } from "@/lib/sessionFormat";
import { toEpochInTz } from "@/lib/zonedTime";
import { SESSION_DIVISION_STATES, type ApiEvent, type ApiZonedSession, type SessionDivisionState } from "@/schemas";

const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * The options, plus the form's starting value when it is not one of them, so
 * an edit shows what is saved (and the schema says when that is not allowed).
 */
function withCurrent(options: readonly { value: string; label: string }[], current: string, label: string) {
  return options.some((o) => o.value === current) ? options : [{ value: current, label }, ...options];
}

export type SessionFormDialogProps = {
  /** The session to edit, or null to create one. */
  editing: ApiZonedSession | null;
  onClose: () => void;
} & (
  /** The staff portal: the session's event is fixed. */
  | { event: ApiEvent; events?: never }
  /** The admin page: the admin picks the event, first one by default. */
  | { events: ApiEvent[] | null; event?: never }
);

/**
 * The create / edit session dialog, for the admin Sessions page and the staff
 * portal's Sessions section alike. It is mounted only while open and fills
 * its form from `editing`, so each opening starts from a fresh form. On close
 * it hands focus back to whatever opened it.
 */
export default function SessionFormDialog(props: SessionFormDialogProps) {
  const { editing, onClose } = props;
  const pickEvent = props.event === undefined;
  const events = props.event ? [props.event] : (props.events ?? null);
  const { divisions: sharedDivisions } = useDivisions();
  // What had focus when the dialog opened: its trigger.
  const [returnFocusTo] = useState(() => document.activeElement as HTMLElement | null);

  const timezoneOf = (eventId: string) =>
    events?.find((ev) => ev.id === eventId)?.timezone ?? browserTimezone();

  const [initial] = useState(() =>
    editing
      ? sessionFormFromSession(editing, editing.event_timezone ?? timezoneOf(editing.event_id ?? ""))
      : newSessionForm(props.event ?? events?.[0])
  );
  const form = useForm<SessionForm>({
    resolver: zodResolver(sessionFormSchema(sharedDivisions.length > 0)),
    defaultValues: initial,
  });
  const {
    handleSubmit,
    setValue,
    watch,
    formState: { isSubmitting: submitting },
  } = form;
  const eventId = watch("eventId");
  // The divisions the session's event runs (ADR-0018 in api-deejaytools):
  // every one is in the session, priority, standard or not eligible.
  const eventDivisions = useEventDivisions(eventId || null);
  const divisionList = eventDivisions.divisions;
  // An event that has not chosen its divisions runs the whole shared list.
  const notChosen = !!eventId && !eventDivisions.loading && !eventDivisions.error && !eventDivisions.chosen;
  const date = watch("date");
  const startTime = watch("startTime");
  const divisionStates = watch("divisionStates");
  const savedOffset = initial.checkinOffsetMins;
  const savedDuration = initial.durationMins;
  const eventTz = events?.find((ev) => ev.id === eventId)?.timezone;

  // A session's changes show on every session list, on the session itself,
  // and on its event's page.
  const invalidates = [endpoints.sessions.list, endpoints.sessions.get, endpoints.events.get];
  const createSession = useEndpointMutation(endpoints.sessions.create, { invalidates });
  const updateSession = useEndpointMutation(endpoints.sessions.update, { invalidates });
  const setSessionDivisions = useEndpointMutation(endpoints.sessions.setDivisions, { invalidates });

  // The schema has checked the fields, so the numbers parse and are in range.
  const submit = async (v: SessionForm) => {
    const { fields, divisions } = buildSessionPayload(v, timezoneOf(v.eventId), divisionList);
    try {
      if (editing) {
        // The fields first, then the divisions: two routes, so the message
        // says which one failed when the first succeeds and the second does not.
        try {
          await updateSession.mutateAsync({ params: { id: editing.id }, body: fields });
        } catch (err) {
          throw new Error(
            `Failed to update session fields: ${err instanceof Error ? err.message : String(err)}`,
            { cause: err }
          );
        }
        try {
          await setSessionDivisions.mutateAsync({ params: { id: editing.id }, body: { divisions } });
        } catch (err) {
          throw new Error(
            `Session fields saved, but failed to update divisions: ${err instanceof Error ? err.message : String(err)}`,
            { cause: err }
          );
        }
        toast.success("Session updated");
      } else {
        await createSession.mutateAsync({ body: { ...fields, divisions } });
        toast.success("Session created");
      }
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save session");
    }
  };

  return (
    <Dialog open onOpenChange={(open: boolean) => { if (!open) onClose(); }}>
      <DialogContent
        className="max-h-[92vh] overflow-y-auto"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          returnFocusTo?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{editing ? "Edit session" : "New session"}</DialogTitle>
          <DialogDescription>
            {props.event ? props.event.name : "Times are in the event's timezone."}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form noValidate onSubmit={(e) => void handleSubmit(submit, toastFirstError)(e)} className="space-y-4">
            {pickEvent && (
              <FormField
                control={form.control}
                name="eventId"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <label htmlFor="sess-event" className={FIELD_LABEL_CLASS}>Event</label>
                    <FormControl>
                      <select
                        id="sess-event"
                        className={FIELD_INPUT_CLASS}
                        {...field}
                        onChange={(e) => {
                          field.onChange(e);
                          const ev = events?.find((ev) => ev.id === e.target.value);
                          if (ev) setValue("date", ev.start_date);
                        }}
                      >
                        <option value="">Select event…</option>
                        {events?.map((ev) => (
                          <option key={ev.id} value={ev.id}>{ev.name}</option>
                        ))}
                      </select>
                    </FormControl>
                    <FormMessage className="mt-1" />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem className="space-y-0">
                  <label htmlFor="sess-date" className={FIELD_LABEL_CLASS}>Date</label>
                  <FormControl>
                    <input id="sess-date" type="date" className={FIELD_INPUT_CLASS} {...field} required />
                  </FormControl>
                  <FormMessage className="mt-1" />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="startTime"
              render={({ field }) => (
                <FormItem className="space-y-0">
                  <label htmlFor="sess-start-time" className={FIELD_LABEL_CLASS}>
                    Start time
                    {eventTz && (
                      <span className="ml-1.5 font-normal text-muted-foreground">
                        ({formatTimezoneAbbr(eventTz, date && startTime ? toEpochInTz(date, startTime, eventTz) : undefined)})
                      </span>
                    )}
                  </label>
                  <FormControl>
                    <input id="sess-start-time" type="time" className={FIELD_INPUT_CLASS} {...field} required />
                  </FormControl>
                  <FormMessage className="mt-1" />
                </FormItem>
              )}
            />
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="checkinOffsetMins"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <label htmlFor="sess-checkin-opens" className={FIELD_LABEL_CLASS}>Check-in opens</label>
                    <FormControl>
                      <select id="sess-checkin-opens" className={FIELD_INPUT_CLASS} {...field}>
                        {withCurrent(
                          CHECKIN_OFFSET_OPTIONS,
                          savedOffset,
                          savedOffset === "0" ? "Same as start" : `${savedOffset} min before`
                        ).map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    </FormControl>
                    <FormMessage className="mt-1" />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="durationMins"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <label htmlFor="sess-duration" className={FIELD_LABEL_CLASS}>Floor trial duration</label>
                    <FormControl>
                      <select id="sess-duration" className={FIELD_INPUT_CLASS} {...field}>
                        {withCurrent(DURATION_OPTIONS, savedDuration, `${savedDuration} min`).map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    </FormControl>
                    <FormMessage className="mt-1" />
                  </FormItem>
                )}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="priorityMax"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <label htmlFor="sess-priority-max" className={FIELD_LABEL_CLASS}>Active cap (priority)</label>
                    <FormControl>
                      <input id="sess-priority-max" type="number" min={0} step={1} className={FIELD_INPUT_CLASS} {...field} />
                    </FormControl>
                    <FormMessage className="mt-1" />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="nonPriorityMax"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <label htmlFor="sess-non-priority-max" className={FIELD_LABEL_CLASS}>Active cap (non-priority)</label>
                    <FormControl>
                      <input id="sess-non-priority-max" type="number" min={0} step={1} className={FIELD_INPUT_CLASS} {...field} />
                    </FormControl>
                    <FormMessage className="mt-1" />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="priorityRunLimit"
              render={({ field }) => (
                <FormItem className="space-y-0">
                  <label htmlFor="sess-priority-run-limit" className={FIELD_LABEL_CLASS}>Priority run limit</label>
                  <FormControl>
                    <input id="sess-priority-run-limit" type="number" min={0} step={1} className={FIELD_INPUT_CLASS} {...field} />
                  </FormControl>
                  <FormDescription className="text-xs mt-1">
                    Number of runs that count as priority for each division set to Priority below.
                  </FormDescription>
                  <FormMessage className="mt-1" />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="divisionStates"
              render={() => (
                <FormItem className="space-y-0">
                  <fieldset>
                    <legend className={FIELD_LABEL_CLASS}>Divisions</legend>
                    {notChosen && (
                      <p role="note" className="mt-1 mb-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
                        This event hasn&apos;t chosen its divisions, so every division is included.{" "}
                        <Link
                          to={`${eventPortalPath(eventId, "event-manager")}/event`}
                          className="text-primary underline underline-offset-2"
                        >
                          Choose the event&apos;s divisions
                        </Link>
                      </p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 mt-1">
                      {divisionList.map((d, i) => (
                        <div key={d} className="flex items-center justify-between gap-2 text-sm py-0.5">
                          <label htmlFor={`sess-division-${i}`} translate="no" className="min-w-0 truncate">
                            {d}
                          </label>
                          <select
                            id={`sess-division-${i}`}
                            className="rounded-md border border-white/10 bg-background px-2 py-1 text-xs"
                            value={divisionStates[d] ?? "standard"}
                            onChange={(e) =>
                              setValue("divisionStates", {
                                ...divisionStates,
                                [d]: e.target.value as SessionDivisionState,
                              })
                            }
                          >
                            {SESSION_DIVISION_STATES.map((state) => (
                              <option key={state} value={state}>
                                {DIVISION_STATE_LABELS[state]}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground mt-2">
                      Every division the event runs is in the session. Priority divisions go first; a
                      not-eligible division&apos;s dancers can&apos;t check in to this session.
                    </p>
                  </fieldset>
                  <FormMessage className="mt-1" />
                </FormItem>
              )}
            />
            <Button type="submit" disabled={submitting} size="lg" className="w-full">
              {submitting
                ? editing ? "Saving…" : "Creating…"
                : editing ? "Save changes" : "Create session"}
            </Button>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

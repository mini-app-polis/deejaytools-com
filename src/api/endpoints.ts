import { z } from "zod";
import {
  ApiEventDivisionsSchema,
  putEventDivisionsBodySchema,
  ApiAppendedRegistrationsSchema,
  ApiAdminDeveloperAccessSchema,
  ApiAdminEventSongSubmissionSchema,
  ApiAdminSongSchema,
  ApiAdminUserSchema,
  ApiAuthMeSchema,
  ApiAuthUserSchema,
  ApiCheckinCreatedSchema,
  ApiDeveloperAccessSchema,
  ApiDeveloperKeySchema,
  ApiDivisionsSchema,
  ApiEventDivisionEntitiesSchema,
  ApiEventDriveFolderSchema,
  ApiEventOfferSchema,
  ApiEventPersonSchema,
  ApiEventPurchaseSchema,
  ApiEventDriveDivisionSchema,
  ApiEventRegistrationSchema,
  ApiEventSchema,
  ApiEventSongSubmissionSchema,
  ApiListedEventSongSubmissionSchema,
  ApiEventStaffSchema,
  ApiEventFxSchema,
  ApiEventFxUploadChunkSchema,
  ApiFxCategorySchema,
  ApiFxSongSchema,
  ApiFxUploadChunkSchema,
  ApiLeadingPairSchema,
  ApiManagedPartnershipSchema,
  ApiMyCheckinSchema,
  ApiNewDeveloperKeySchema,
  ApiPairRefSchema,
  ApiPartnerAssociationsSchema,
  ApiPartnerSchema,
  ApiQueueEntrySchema,
  ApiDjSongImportPlanSchema,
  ApiDjSongCheckSchema,
  ApiDjSongRoundSharedSchema,
  type DjSongRound,
  ApiEventDjSongsSchema,
  ApiMyDjSongSchema,
  ApiParsedDjSongsSchema,
  ApiRegistrationPlanSchema,
  ApiRegistrationReminderSchema,
  ApiRegistrationSongsOnFileSchema,
  ApiReminderEmailsSchema,
  ApiRunSchema,
  ApiSessionDetailSchema,
  ApiSessionListItemSchema,
  ApiSessionSchema,
  ApiSongSchema,
  ApiSongUploadChunkSchema,
  ApiAudioCheckChunkSchema,
  ApiAudioCheckSchema,
  ApiAudioCheckLimitsSchema,
  ApiAudioStandardSchema,
  checkAudioLinkBodySchema,
  recheckSongBodySchema,
  ApiSubmissionTimelineSchema,
  ApiTeamSchema,
  ApiTestInjectionCreatedSchema,
  ApiTestInjectionSchema,
  ApiVersionSchema,
  ApiWaitingEntrySchema,
  createCheckinBodySchema,
  createDeveloperKeyBodySchema,
  createEventSongSubmissionBodySchema,
  createManagedPartnershipBodySchema,
  createTeamBodySchema,
  moveEventSongSubmissionBodySchema,
  addEventRegistrationBodySchema,
  patchEventRegistrationBodySchema,
  putEventRegistrationsBodySchema,
  requestDeveloperAccessBodySchema,
  sendReminderEmailsBodySchema,
  addDjSongBodySchema,
  importDjSongsBodySchema,
  parseDjSongsBodySchema,
  startEventPurchaseBodySchema,
  patchDjSongBodySchema,
  type EventStaffRole,
  type SessionStatusSchema,
} from "@/schemas";
import { checkResponse } from "./contract";

/**
 * The web app's API contract: every call it makes, in one place.
 *
 * Each entry names the method, who may call it, the path, and the schema
 * the response must satisfy. Pages and components go through `call()` and
 * never build a path or cast a response themselves, so this file is the
 * complete, checkable statement of what the app expects from the API —
 * and the list the live contract suite walks.
 *
 * `transport: "fetch"` marks the calls that deliberately bypass the client
 * (auth sync runs before it is usable, the chunked uploads own their retry
 * loop, feedback is public). They validate with `checkEndpoint()`.
 */
export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/**
 * Who may call it: anyone, any signed-in user, an admin, or "event-staff":
 * an admin, or a person holding the scope on the event the request names
 * (its coordinator, DJ or event manager, as the route allows).
 *
 * A "public" endpoint goes out without the Clerk token, signed in or not, so
 * the API answers it the same for everyone and it can come from a shared
 * cache. A caller whose answer depends on who it is (an admin or event staff
 * reading the session list fresh) asks for the token with `withToken`.
 */
export type Access = "public" | "user" | "admin" | "event-staff";

// Loose on the input type: a schema with a default or transform has an
// input shape that differs from its output.
type Schema<T> = z.ZodType<T, unknown>;

export interface Endpoint<P, B, R> {
  readonly id: string;
  readonly method: HttpMethod;
  readonly access: Access;
  readonly path: (params: P) => string;
  /** The request body's schema, where the contract shares one. */
  readonly request?: Schema<B>;
  /** The response's schema; `null` for a 204 with no body. */
  readonly response: Schema<R> | null;
  readonly transport?: "client" | "fetch";
  /**
   * `false` for the API's unversioned meta routes, which answer with the bare
   * body rather than the `{data}` envelope. Call one through a transport that
   * does not unwrap (`bareJsonTransport`).
   */
  readonly envelope?: false;
}

function endpoint<P = void, B = void, R = void>(e: Endpoint<P, B, R>): Endpoint<P, B, R> {
  return e;
}

const ack = <K extends string>(key: K) => z.object({ [key]: z.literal(true) } as Record<K, z.ZodLiteral<true>>);
const id = (p: { id: string }) => encodeURIComponent(p.id);
const withQuery = (base: string, query?: string) => (query ? `${base}?${query}` : base);

type Body = Record<string, unknown>;

/** Whose DJ song list: the caller's own, or, for an admin, that of the event's DJ or event manager named. */
export type DjListParams = { id: string; onBehalfOf?: string };
const djListPath = (p: DjListParams, path: string) =>
  withQuery(path, p.onBehalfOf && `on_behalf_of_user_id=${encodeURIComponent(p.onBehalfOf)}`);

export const endpoints = {
  meta: {
    version: endpoint<void, void, z.infer<typeof ApiVersionSchema>>({
      id: "meta.version", method: "GET", access: "public", envelope: false,
      path: () => "/version", response: ApiVersionSchema,
    }),
  },

  auth: {
    me: endpoint<void, void, z.infer<typeof ApiAuthMeSchema>>({
      id: "auth.me", method: "GET", access: "user",
      path: () => "/v1/auth/me", response: ApiAuthMeSchema,
    }),
    updateMe: endpoint<void, Body, z.infer<typeof ApiAuthUserSchema>>({
      id: "auth.updateMe", method: "PATCH", access: "user",
      path: () => "/v1/auth/me", response: ApiAuthUserSchema,
    }),
    sync: endpoint<void, Body, z.infer<typeof ApiAuthUserSchema>>({
      id: "auth.sync", method: "POST", access: "user", transport: "fetch",
      path: () => "/v1/auth/sync", response: ApiAuthUserSchema,
    }),
  },

  divisions: {
    list: endpoint<void, void, z.infer<typeof ApiDivisionsSchema>>({
      id: "divisions.list", method: "GET", access: "public",
      path: () => "/v1/divisions", response: ApiDivisionsSchema,
    }),
  },

  events: {
    list: endpoint<void, void, z.infer<typeof ApiEventSchema>[]>({
      id: "events.list", method: "GET", access: "public",
      path: () => "/v1/events", response: z.array(ApiEventSchema),
    }),
    get: endpoint<{ id: string }, void, z.infer<typeof ApiEventSchema>>({
      id: "events.get", method: "GET", access: "public",
      path: (p) => `/v1/events/${id(p)}`, response: ApiEventSchema,
    }),
    /** The divisions the event runs (ADR-0018 in api-deejaytools): read before sign-in by the pickers. */
    divisions: endpoint<{ id: string }, void, z.infer<typeof ApiEventDivisionsSchema>>({
      id: "events.divisions", method: "GET", access: "public",
      path: (p) => `/v1/events/${id(p)}/divisions`, response: ApiEventDivisionsSchema,
    }),
    /** Set them: the event's managers, and admins. */
    setDivisions: endpoint<{ id: string }, z.infer<typeof putEventDivisionsBodySchema>, z.infer<typeof ApiEventDivisionsSchema>>({
      id: "events.setDivisions", method: "PUT", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/divisions`, request: putEventDivisionsBodySchema,
      response: ApiEventDivisionsSchema,
    }),
    entities: endpoint<{ id: string }, void, z.infer<typeof ApiEventDivisionEntitiesSchema>[]>({
      id: "events.entities", method: "GET", access: "user",
      path: (p) => `/v1/events/${id(p)}/entities`, response: z.array(ApiEventDivisionEntitiesSchema),
    }),
    create: endpoint<void, Body, z.infer<typeof ApiEventSchema>>({
      id: "events.create", method: "POST", access: "admin",
      path: () => "/v1/events", response: ApiEventSchema,
    }),
    update: endpoint<{ id: string }, Body, z.infer<typeof ApiEventSchema>>({
      id: "events.update", method: "PATCH", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}`, response: ApiEventSchema,
    }),
    remove: endpoint<{ id: string }, void, { deleted: true }>({
      id: "events.remove", method: "DELETE", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}`, response: ack("deleted"),
    }),
    /** Every submission to the event, for its staff. */
    songSubmissions: endpoint<{ id: string }, void, z.infer<typeof ApiAdminEventSongSubmissionSchema>[]>({
      id: "events.songSubmissions", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/song-submissions`,
      response: z.array(ApiAdminEventSongSubmissionSchema),
    }),
    /** Submissions by day from the start, beside earlier editions of its series, for its staff. */
    submissionTimeline: endpoint<{ id: string }, void, z.infer<typeof ApiSubmissionTimelineSchema>>({
      id: "events.submissionTimeline", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/submission-timeline`,
      response: ApiSubmissionTimelineSchema,
    }),
    /** The event's imported registration list, for its staff (note is admin-only). */
    registrations: endpoint<{ id: string }, void, z.infer<typeof ApiEventRegistrationSchema>[]>({
      id: "events.registrations", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/registrations`,
      response: z.array(ApiEventRegistrationSchema),
    }),
    /** Replace the event's registration list (its staff, or an admin). */
    importRegistrations: endpoint<
      { id: string },
      z.input<typeof putEventRegistrationsBodySchema>,
      z.infer<typeof ApiEventRegistrationSchema>[]
    >({
      id: "events.importRegistrations", method: "PUT", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/registrations`,
      request: putEventRegistrationsBodySchema,
      response: z.array(ApiEventRegistrationSchema),
    }),
    /** What replacing the event's registration list with the paste would do: kept, renamed, added, removed. Changes nothing. */
    previewRegistrations: endpoint<
      { id: string },
      z.input<typeof putEventRegistrationsBodySchema>,
      z.infer<typeof ApiRegistrationPlanSchema>
    >({
      id: "events.previewRegistrations", method: "POST", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/registrations/preview`,
      request: putEventRegistrationsBodySchema,
      response: ApiRegistrationPlanSchema,
    }),
    /** Add the pasted entries not already on the event's registration list; nothing is removed or changed. */
    appendRegistrations: endpoint<
      { id: string },
      z.input<typeof putEventRegistrationsBodySchema>,
      z.infer<typeof ApiAppendedRegistrationsSchema>
    >({
      id: "events.appendRegistrations", method: "POST", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/registrations/append`,
      request: putEventRegistrationsBodySchema,
      response: ApiAppendedRegistrationsSchema,
    }),
    /** Add one entry at the end of the event's registration list. */
    addRegistration: endpoint<
      { id: string },
      z.input<typeof addEventRegistrationBodySchema>,
      z.infer<typeof ApiEventRegistrationSchema>
    >({
      id: "events.addRegistration", method: "POST", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/registrations`,
      request: addEventRegistrationBodySchema,
      response: ApiEventRegistrationSchema,
    }),
    /** Mark one entry; only an admin may send `note`. */
    updateRegistration: endpoint<
      { id: string; entryId: string },
      z.input<typeof patchEventRegistrationBodySchema>,
      z.infer<typeof ApiEventRegistrationSchema>
    >({
      id: "events.updateRegistration", method: "PATCH", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/registrations/${encodeURIComponent(p.entryId)}`,
      request: patchEventRegistrationBodySchema,
      response: ApiEventRegistrationSchema,
    }),
    /** Remove one entry from the event's registration list. */
    removeRegistration: endpoint<{ id: string; entryId: string }, void, { deleted: true }>({
      id: "events.removeRegistration", method: "DELETE", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/registrations/${encodeURIComponent(p.entryId)}`,
      response: ack("deleted"),
    }),
    staff: endpoint<{ id: string }, void, z.infer<typeof ApiEventStaffSchema>[]>({
      id: "events.staff", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/staff`, response: z.array(ApiEventStaffSchema),
    }),
    grantStaff: endpoint<{ id: string; userId: string; role: EventStaffRole }, void, z.infer<typeof ApiEventStaffSchema>>({
      id: "events.grantStaff", method: "PUT", access: "event-staff",
      path: (p) =>
        `/v1/events/${id(p)}/staff/${encodeURIComponent(p.userId)}/${encodeURIComponent(p.role)}`,
      response: ApiEventStaffSchema,
    }),
    revokeStaff: endpoint<{ id: string; userId: string; role: EventStaffRole }, void, { deleted: true }>({
      id: "events.revokeStaff", method: "DELETE", access: "event-staff",
      path: (p) =>
        `/v1/events/${id(p)}/staff/${encodeURIComponent(p.userId)}/${encodeURIComponent(p.role)}`,
      response: ack("deleted"),
    }),
    /**
     * Search the people connected to the event, for its staff to pick from.
     * `q` must be at least two characters once trimmed; at most 20 come back.
     */
    people: endpoint<{ id: string; q: string }, void, z.infer<typeof ApiEventPersonSchema>[]>({
      id: "events.people", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/people?q=${encodeURIComponent(p.q)}`,
      response: z.array(ApiEventPersonSchema),
    }),
    /**
     * One person's partners, for the event's staff uploading a song on their
     * behalf: only for a person connected to the event.
     */
    personPartners: endpoint<{ id: string; userId: string }, void, z.infer<typeof ApiPartnerSchema>[]>({
      id: "events.personPartners", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/people/${encodeURIComponent(p.userId)}/partners`,
      response: z.array(ApiPartnerSchema),
    }),
    /** The event's shared Drive folder: its DJs, event managers and admins only. */
    driveFolder: endpoint<{ id: string }, void, z.infer<typeof ApiEventDriveFolderSchema>>({
      id: "events.driveFolder", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/drive-folder`, response: ApiEventDriveFolderSchema,
    }),
    /** The event's FX folder in its Drive folder, read from Drive; null until an FX song is copied in. */
    fxFolder: endpoint<{ id: string }, void, z.infer<typeof ApiEventDriveFolderSchema>>({
      id: "events.fxFolder", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/drive-folder/fx`, response: ApiEventDriveFolderSchema,
    }),
    /** The division folders in the event's Drive folder, read from Drive. */
    driveDivisions: endpoint<{ id: string }, void, z.infer<typeof ApiEventDriveDivisionSchema>[]>({
      id: "events.driveDivisions", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/drive-folder/divisions`,
      response: z.array(ApiEventDriveDivisionSchema),
    }),
    /** The event's FX songs (pool songs added to it, and its own uploads), for its staff. */
    fx: endpoint<{ id: string }, void, z.infer<typeof ApiEventFxSchema>[]>({
      id: "events.fx", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/fx`, response: z.array(ApiEventFxSchema),
    }),
    /** Add a pool song to the event: its event managers and admins. Copied into the event's Drive folder. */
    addFx: endpoint<{ id: string }, { fx_song_id: string }, z.infer<typeof ApiEventFxSchema>>({
      id: "events.addFx", method: "POST", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/fx`, response: ApiEventFxSchema,
    }),
    /** The event's own FX categories (and sub-categories), for its own uploads. */
    fxCategories: endpoint<{ id: string }, void, z.infer<typeof ApiFxCategorySchema>[]>({
      id: "events.fxCategories", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/fx/categories`, response: z.array(ApiFxCategorySchema),
    }),
    /** A category for this event only; with parent_id, a sub-category of one of the event's. */
    createFxCategory: endpoint<{ id: string }, { name: string; parent_id?: string }, z.infer<typeof ApiFxCategorySchema>>({
      id: "events.createFxCategory", method: "POST", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/fx/categories`, response: ApiFxCategorySchema,
    }),
    renameFxCategory: endpoint<{ id: string; categoryId: string }, { name: string }, z.infer<typeof ApiFxCategorySchema>>({
      id: "events.renameFxCategory", method: "PATCH", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/fx/categories/${encodeURIComponent(p.categoryId)}`,
      response: ApiFxCategorySchema,
    }),
    removeFxCategory: endpoint<{ id: string; categoryId: string }, void, { deleted: true }>({
      id: "events.removeFxCategory", method: "DELETE", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/fx/categories/${encodeURIComponent(p.categoryId)}`,
      response: ack("deleted"),
    }),
    /**
     * One chunk of an FX song uploaded for this event only, as fx.uploadChunk:
     * never in the pool, added to the event at once. Its event managers and admins.
     */
    uploadFxChunk: endpoint<{ id: string }, FormData, z.infer<typeof ApiEventFxUploadChunkSchema>>({
      id: "events.uploadFxChunk", method: "POST", access: "event-staff", transport: "fetch",
      path: (p) => `/v1/events/${id(p)}/fx/upload/chunk`, response: ApiEventFxUploadChunkSchema,
    }),
    /** Take an FX song off the event; its Drive copy is trashed, and an event-only song removed. */
    removeFx: endpoint<{ id: string; eventFxId: string }, void, { deleted: true }>({
      id: "events.removeFx", method: "DELETE", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/fx/${encodeURIComponent(p.eventFxId)}`, response: ack("deleted"),
    }),
    /** Read a song list exported or pasted from DJ software into songs; saves nothing. */
    parseDjSongs: endpoint<{ id: string }, z.input<typeof parseDjSongsBodySchema>, z.infer<typeof ApiParsedDjSongsSchema>>({
      id: "events.parseDjSongs", method: "POST", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/dj-songs/parse`,
      request: parseDjSongsBodySchema,
      response: ApiParsedDjSongsSchema,
    }),
    /** The caller's DJ songs at the event, each with other people's songs that may be the same (text only). */
    myDjSongs: endpoint<DjListParams, void, z.infer<typeof ApiMyDjSongSchema>[]>({
      id: "events.myDjSongs", method: "GET", access: "event-staff",
      path: (p) => djListPath(p, `/v1/events/${id(p)}/dj-songs/mine`),
      response: z.array(ApiMyDjSongSchema),
    }),
    /** Whether a song is already on a list at the event, before it is planned; saves nothing. */
    checkDjSong: endpoint<DjListParams & { title: string; artist: string }, void, z.infer<typeof ApiDjSongCheckSchema>>({
      id: "events.checkDjSong", method: "GET", access: "event-staff",
      path: (p) => {
        const query = new URLSearchParams({ title: p.title });
        if (p.artist) query.set("artist", p.artist);
        if (p.onBehalfOf) query.set("on_behalf_of_user_id", p.onBehalfOf);
        return withQuery(`/v1/events/${id(p)}/dj-songs/check`, query.toString());
      },
      response: ApiDjSongCheckSchema,
    }),
    /** Whether someone else at the event has songs for a division and round; never who. */
    djSongsRoundShared: endpoint<
      DjListParams & { division: string; round: DjSongRound | null },
      void,
      z.infer<typeof ApiDjSongRoundSharedSchema>
    >({
      id: "events.djSongsRoundShared", method: "GET", access: "event-staff",
      path: (p) => {
        const query = new URLSearchParams({ division: p.division });
        if (p.round) query.set("round", p.round);
        if (p.onBehalfOf) query.set("on_behalf_of_user_id", p.onBehalfOf);
        return withQuery(`/v1/events/${id(p)}/dj-songs/round-shared`, query.toString());
      },
      response: ApiDjSongRoundSharedSchema,
    }),
    /** What importing the caller's list would do to the list of each division its songs name; changes nothing. */
    previewDjSongsImport: endpoint<
      DjListParams,
      z.input<typeof importDjSongsBodySchema>,
      z.infer<typeof ApiDjSongImportPlanSchema>
    >({
      id: "events.previewDjSongsImport", method: "POST", access: "event-staff",
      path: (p) => djListPath(p, `/v1/events/${id(p)}/dj-songs/import/preview`),
      request: importDjSongsBodySchema,
      response: ApiDjSongImportPlanSchema,
    }),
    /** Import the caller's songs as the whole list of each round of a division they name, reconciled with what is there. */
    importDjSongs: endpoint<DjListParams, z.input<typeof importDjSongsBodySchema>, z.infer<typeof ApiMyDjSongSchema>[]>({
      id: "events.importDjSongs", method: "PUT", access: "event-staff",
      path: (p) => djListPath(p, `/v1/events/${id(p)}/dj-songs/import`),
      request: importDjSongsBodySchema,
      response: z.array(ApiMyDjSongSchema),
    }),
    /** Add one song by hand to the caller's list. */
    addDjSong: endpoint<DjListParams, z.input<typeof addDjSongBodySchema>, z.infer<typeof ApiMyDjSongSchema>>({
      id: "events.addDjSong", method: "POST", access: "event-staff",
      path: (p) => djListPath(p, `/v1/events/${id(p)}/dj-songs`),
      request: addDjSongBodySchema,
      response: ApiMyDjSongSchema,
    }),
    /** Edit one of the caller's own songs. */
    updateDjSong: endpoint<
      DjListParams & { entryId: string },
      z.input<typeof patchDjSongBodySchema>,
      z.infer<typeof ApiMyDjSongSchema>
    >({
      id: "events.updateDjSong", method: "PATCH", access: "event-staff",
      path: (p) => djListPath(p, `/v1/events/${id(p)}/dj-songs/${encodeURIComponent(p.entryId)}`),
      request: patchDjSongBodySchema,
      response: ApiMyDjSongSchema,
    }),
    /** Remove one of the caller's own songs. */
    removeDjSong: endpoint<DjListParams & { entryId: string }, void, { deleted: true }>({
      id: "events.removeDjSong", method: "DELETE", access: "event-staff",
      path: (p) => djListPath(p, `/v1/events/${id(p)}/dj-songs/${encodeURIComponent(p.entryId)}`), response: ack("deleted"),
    }),
    /** Every DJ's songs at the event and the matches across them, for its managers. */
    allDjSongs: endpoint<{ id: string }, void, z.infer<typeof ApiEventDjSongsSchema>>({
      id: "events.allDjSongs", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/dj-songs`,
      response: ApiEventDjSongsSchema,
    }),
    /** One person by their exact email, for whoever may grant the event's staff roles. */
    personByEmail: endpoint<{ id: string; email: string }, void, z.infer<typeof ApiEventPersonSchema>>({
      id: "events.personByEmail", method: "GET", access: "event-staff",
      path: (p) => `/v1/events/${id(p)}/people/by-email?email=${encodeURIComponent(p.email)}`,
      response: ApiEventPersonSchema,
    }),
  },

  sessions: {
    list: endpoint<{ eventId?: string } | void, void, z.infer<typeof ApiSessionListItemSchema>[]>({
      id: "sessions.list", method: "GET", access: "public",
      path: (p) =>
        p && p.eventId ? `/v1/sessions?event_id=${encodeURIComponent(p.eventId)}` : "/v1/sessions",
      response: z.array(ApiSessionListItemSchema),
    }),
    get: endpoint<{ id: string }, void, z.infer<typeof ApiSessionDetailSchema>>({
      id: "sessions.get", method: "GET", access: "public",
      path: (p) => `/v1/sessions/${id(p)}`, response: ApiSessionDetailSchema,
    }),
    create: endpoint<void, Body, z.infer<typeof ApiSessionSchema>>({
      id: "sessions.create", method: "POST", access: "event-staff",
      path: () => "/v1/sessions", response: ApiSessionSchema,
    }),
    update: endpoint<{ id: string }, Body, z.infer<typeof ApiSessionSchema>>({
      id: "sessions.update", method: "PATCH", access: "event-staff",
      path: (p) => `/v1/sessions/${id(p)}`, response: ApiSessionSchema,
    }),
    setDivisions: endpoint<{ id: string }, Body, z.infer<typeof ApiSessionSchema>>({
      id: "sessions.setDivisions", method: "PUT", access: "event-staff",
      path: (p) => `/v1/sessions/${id(p)}/divisions`, response: ApiSessionSchema,
    }),
    setStatus: endpoint<{ id: string }, { status: z.infer<typeof SessionStatusSchema> }, z.infer<typeof ApiSessionSchema>>({
      id: "sessions.setStatus", method: "PATCH", access: "event-staff",
      path: (p) => `/v1/sessions/${id(p)}/status`, response: ApiSessionSchema,
    }),
    remove: endpoint<{ id: string }, void, { deleted: true }>({
      id: "sessions.remove", method: "DELETE", access: "event-staff",
      path: (p) => `/v1/sessions/${id(p)}`, response: ack("deleted"),
    }),
  },

  queue: {
    active: endpoint<{ sessionId: string }, void, z.infer<typeof ApiQueueEntrySchema>[]>({
      id: "queue.active", method: "GET", access: "public",
      path: (p) => `/v1/queue/${encodeURIComponent(p.sessionId)}/active`,
      response: z.array(ApiQueueEntrySchema),
    }),
    /** The active queue with each entry's check-in notes, for the event's staff. */
    activeStaff: endpoint<{ sessionId: string }, void, z.infer<typeof ApiQueueEntrySchema>[]>({
      id: "queue.activeStaff", method: "GET", access: "event-staff",
      path: (p) => `/v1/queue/${encodeURIComponent(p.sessionId)}/active/staff`,
      response: z.array(ApiQueueEntrySchema),
    }),
    waiting: endpoint<{ sessionId: string }, void, z.infer<typeof ApiWaitingEntrySchema>[]>({
      id: "queue.waiting", method: "GET", access: "public",
      path: (p) => `/v1/queue/${encodeURIComponent(p.sessionId)}/waiting`,
      response: z.array(ApiWaitingEntrySchema),
    }),
    priority: endpoint<{ sessionId: string }, void, z.infer<typeof ApiQueueEntrySchema>[]>({
      id: "queue.priority", method: "GET", access: "event-staff",
      path: (p) => `/v1/queue/${encodeURIComponent(p.sessionId)}/priority`,
      response: z.array(ApiQueueEntrySchema),
    }),
    nonPriority: endpoint<{ sessionId: string }, void, z.infer<typeof ApiQueueEntrySchema>[]>({
      id: "queue.nonPriority", method: "GET", access: "event-staff",
      path: (p) => `/v1/queue/${encodeURIComponent(p.sessionId)}/non-priority`,
      response: z.array(ApiQueueEntrySchema),
    }),
    complete: endpoint<void, { queueEntryId: string }, { completed: true }>({
      id: "queue.complete", method: "POST", access: "event-staff",
      path: () => "/v1/queue/complete", response: ack("completed"),
    }),
    incomplete: endpoint<void, { queueEntryId: string }, { rotated: true }>({
      id: "queue.incomplete", method: "POST", access: "event-staff",
      path: () => "/v1/queue/incomplete", response: ack("rotated"),
    }),
    moveDown: endpoint<void, { queueEntryId: string }, { moved: true }>({
      id: "queue.moveDown", method: "POST", access: "event-staff",
      path: () => "/v1/queue/move-down", response: ack("moved"),
    }),
    withdraw: endpoint<void, { queueEntryId: string }, { withdrawn: true }>({
      id: "queue.withdraw", method: "POST", access: "event-staff",
      path: () => "/v1/queue/withdraw", response: ack("withdrawn"),
    }),
  },

  checkins: {
    create: endpoint<void, z.input<typeof createCheckinBodySchema>, z.infer<typeof ApiCheckinCreatedSchema>>({
      id: "checkins.create", method: "POST", access: "user",
      path: () => "/v1/checkins", request: createCheckinBodySchema, response: ApiCheckinCreatedSchema,
    }),
    mine: endpoint<void, void, z.infer<typeof ApiMyCheckinSchema>[]>({
      id: "checkins.mine", method: "GET", access: "user",
      path: () => "/v1/checkins/mine", response: z.array(ApiMyCheckinSchema),
    }),
    withdraw: endpoint<{ id: string }, void, { withdrawn: true }>({
      id: "checkins.withdraw", method: "DELETE", access: "user",
      path: (p) => `/v1/checkins/${id(p)}`, response: ack("withdrawn"),
    }),
  },

  /**
   * The shared FX pool. Not about one event, but open only to event staff:
   * anyone on any event's staff reads it, any event's managers add to it,
   * and admins keep its categories. "event-staff" for that reason.
   */
  fx: {
    categories: endpoint<void, void, z.infer<typeof ApiFxCategorySchema>[]>({
      id: "fx.categories", method: "GET", access: "event-staff",
      path: () => "/v1/fx/categories", response: z.array(ApiFxCategorySchema),
    }),
    /** A shared category; with parent_id, a sub-category of a shared top-level one. */
    createCategory: endpoint<void, { name: string; parent_id?: string }, z.infer<typeof ApiFxCategorySchema>>({
      id: "fx.createCategory", method: "POST", access: "admin",
      path: () => "/v1/fx/categories", response: ApiFxCategorySchema,
    }),
    renameCategory: endpoint<{ id: string }, { name: string }, z.infer<typeof ApiFxCategorySchema>>({
      id: "fx.renameCategory", method: "PATCH", access: "admin",
      path: (p) => `/v1/fx/categories/${id(p)}`, response: ApiFxCategorySchema,
    }),
    removeCategory: endpoint<{ id: string }, void, { deleted: true }>({
      id: "fx.removeCategory", method: "DELETE", access: "admin",
      path: (p) => `/v1/fx/categories/${id(p)}`, response: ack("deleted"),
    }),
    songs: endpoint<void, void, z.infer<typeof ApiFxSongSchema>[]>({
      id: "fx.songs", method: "GET", access: "event-staff",
      path: () => "/v1/fx/songs", response: z.array(ApiFxSongSchema),
    }),
    /** One chunk of a pool upload, as songs.uploadChunk; the final one needs title and category_id. */
    uploadChunk: endpoint<void, FormData, z.infer<typeof ApiFxUploadChunkSchema>>({
      id: "fx.uploadChunk", method: "POST", access: "event-staff", transport: "fetch",
      path: () => "/v1/fx/songs/upload/chunk", response: ApiFxUploadChunkSchema,
    }),
    updateSong: endpoint<{ id: string }, { title?: string; category_id?: string }, z.infer<typeof ApiFxSongSchema>>({
      id: "fx.updateSong", method: "PATCH", access: "event-staff",
      path: (p) => `/v1/fx/songs/${id(p)}`, response: ApiFxSongSchema,
    }),
    removeSong: endpoint<{ id: string }, void, { deleted: true }>({
      id: "fx.removeSong", method: "DELETE", access: "event-staff",
      path: (p) => `/v1/fx/songs/${id(p)}`, response: ack("deleted"),
    }),
  },

  audioChecks: {
    /**
     * One chunk of a file checked against the music standard without being
     * saved; the final chunk answers with the check. Any signed-in user.
     */
    check: endpoint<void, FormData, z.infer<typeof ApiAudioCheckChunkSchema>>({
      id: "audioChecks.check", method: "POST", access: "user", transport: "fetch",
      path: () => "/v1/audio-checks", response: ApiAudioCheckChunkSchema,
    }),
    /** The current music standard: its formats and rules. Public. */
    standard: endpoint<void, void, z.infer<typeof ApiAudioStandardSchema>>({
      id: "audioChecks.standard", method: "GET", access: "public",
      path: () => "/v1/audio-checks/standard", response: ApiAudioStandardSchema,
    }),
    /** The audio check limits as the API is configured. Public. */
    limits: endpoint<void, void, z.infer<typeof ApiAudioCheckLimitsSchema>>({
      id: "audioChecks.limits", method: "GET", access: "public",
      path: () => "/v1/audio-checks/limits", response: ApiAudioCheckLimitsSchema,
    }),
    /**
     * An uploaded song checked again, by its owner or an admin: its stored
     * file measured again and the AI question asked again. Counted with file
     * and link checks; a song waits after its last check.
     */
    recheck: endpoint<{ id: string }, z.input<typeof recheckSongBodySchema>, z.infer<typeof ApiAudioCheckSchema>>({
      id: "audioChecks.recheck", method: "POST", access: "user",
      path: (p) => `/v1/audio-checks/songs/${id(p)}`, request: recheckSongBodySchema, response: ApiAudioCheckSchema,
    }),
    /**
     * A song given as a link (Spotify track, ISRC or audio URL), checked by
     * SH Labs only: every standard rule comes back unmeasured. Counted with
     * file checks. Any signed-in user.
     */
    checkLink: endpoint<void, z.input<typeof checkAudioLinkBodySchema>, z.infer<typeof ApiAudioCheckSchema>>({
      id: "audioChecks.checkLink", method: "POST", access: "user",
      path: () => "/v1/audio-checks/link", request: checkAudioLinkBodySchema, response: ApiAudioCheckSchema,
    }),
  },

  songs: {
    list: endpoint<void, void, z.infer<typeof ApiSongSchema>[]>({
      id: "songs.list", method: "GET", access: "user",
      path: () => "/v1/songs", response: z.array(ApiSongSchema),
    }),
    /** One of the caller's songs, or one shared with them, with its audio check (the owner's only). */
    get: endpoint<{ id: string }, void, z.infer<typeof ApiSongSchema>>({
      id: "songs.get", method: "GET", access: "user",
      path: (p) => `/v1/songs/${id(p)}`, response: ApiSongSchema,
    }),
    remove: endpoint<{ id: string }, void, void>({
      id: "songs.remove", method: "DELETE", access: "user",
      path: (p) => `/v1/songs/${id(p)}`, response: null,
    }),
    uploadChunk: endpoint<void, FormData, z.infer<typeof ApiSongUploadChunkSchema>>({
      id: "songs.uploadChunk", method: "POST", access: "user", transport: "fetch",
      path: () => "/v1/songs/upload/chunk", response: ApiSongUploadChunkSchema,
    }),
  },

  partners: {
    list: endpoint<void, void, z.infer<typeof ApiPartnerSchema>[]>({
      id: "partners.list", method: "GET", access: "user",
      path: () => "/v1/partners", response: z.array(ApiPartnerSchema),
    }),
    create: endpoint<void, Body, z.infer<typeof ApiPartnerSchema>>({
      id: "partners.create", method: "POST", access: "user",
      path: () => "/v1/partners", response: ApiPartnerSchema,
    }),
    update: endpoint<{ id: string }, Body, z.infer<typeof ApiPartnerSchema>>({
      id: "partners.update", method: "PATCH", access: "user",
      path: (p) => `/v1/partners/${id(p)}`, response: ApiPartnerSchema,
    }),
    associations: endpoint<{ id: string }, void, z.infer<typeof ApiPartnerAssociationsSchema>>({
      id: "partners.associations", method: "GET", access: "user",
      path: (p) => `/v1/partners/${id(p)}/associations`, response: ApiPartnerAssociationsSchema,
    }),
    remove: endpoint<{ id: string }, void, void>({
      id: "partners.remove", method: "DELETE", access: "user",
      path: (p) => `/v1/partners/${id(p)}`, response: null,
    }),
    leadingPairs: endpoint<void, void, z.infer<typeof ApiLeadingPairSchema>[]>({
      id: "partners.leadingPairs", method: "GET", access: "user",
      path: () => "/v1/partners/leading-pairs", response: z.array(ApiLeadingPairSchema),
    }),
  },

  pairs: {
    findOrCreate: endpoint<void, { partner_id: string }, z.infer<typeof ApiPairRefSchema>>({
      id: "pairs.findOrCreate", method: "POST", access: "user",
      path: () => "/v1/pairs/find-or-create", response: ApiPairRefSchema,
    }),
  },

  teams: {
    list: endpoint<void, void, z.infer<typeof ApiTeamSchema>[]>({
      id: "teams.list", method: "GET", access: "user",
      path: () => "/v1/teams", response: z.array(ApiTeamSchema),
    }),
    create: endpoint<void, z.input<typeof createTeamBodySchema>, z.infer<typeof ApiTeamSchema>>({
      id: "teams.create", method: "POST", access: "user",
      path: () => "/v1/teams", request: createTeamBodySchema, response: ApiTeamSchema,
    }),
    update: endpoint<{ id: string }, z.input<typeof createTeamBodySchema>, z.infer<typeof ApiTeamSchema>>({
      id: "teams.update", method: "PATCH", access: "user",
      path: (p) => `/v1/teams/${id(p)}`, request: createTeamBodySchema, response: ApiTeamSchema,
    }),
    remove: endpoint<{ id: string }, void, void>({
      id: "teams.remove", method: "DELETE", access: "user",
      path: (p) => `/v1/teams/${id(p)}`, response: null,
    }),
  },

  /** The caller's own developer access and keys. The key routes refuse an account that is not approved. */
  developerAccess: {
    /** null: they never asked. */
    get: endpoint<void, void, z.infer<typeof ApiDeveloperAccessSchema> | null>({
      id: "developerAccess.get", method: "GET", access: "user",
      path: () => "/v1/developer-access", response: ApiDeveloperAccessSchema.nullable(),
    }),
    request: endpoint<void, z.input<typeof requestDeveloperAccessBodySchema>, z.infer<typeof ApiDeveloperAccessSchema>>({
      id: "developerAccess.request", method: "POST", access: "user",
      path: () => "/v1/developer-access", request: requestDeveloperAccessBodySchema, response: ApiDeveloperAccessSchema,
    }),
    keys: endpoint<void, void, z.infer<typeof ApiDeveloperKeySchema>[]>({
      id: "developerAccess.keys", method: "GET", access: "user",
      path: () => "/v1/developer-access/keys", response: z.array(ApiDeveloperKeySchema),
    }),
    /** The one answer with a key in it. Call it with `call()`, not a mutation, whose result the query client keeps. */
    createKey: endpoint<void, z.input<typeof createDeveloperKeyBodySchema>, z.infer<typeof ApiNewDeveloperKeySchema>>({
      id: "developerAccess.createKey", method: "POST", access: "user",
      path: () => "/v1/developer-access/keys", request: createDeveloperKeyBodySchema, response: ApiNewDeveloperKeySchema,
    }),
    removeKey: endpoint<{ id: string }, void, void>({
      id: "developerAccess.removeKey", method: "DELETE", access: "user",
      path: (p) => `/v1/developer-access/keys/${id(p)}`, response: null,
    }),
  },

  managedPartnerships: {
    list: endpoint<void, void, z.infer<typeof ApiManagedPartnershipSchema>[]>({
      id: "managedPartnerships.list", method: "GET", access: "user",
      path: () => "/v1/managed-partnerships", response: z.array(ApiManagedPartnershipSchema),
    }),
    create: endpoint<void, z.input<typeof createManagedPartnershipBodySchema>, z.infer<typeof ApiManagedPartnershipSchema>>({
      id: "managedPartnerships.create", method: "POST", access: "user",
      path: () => "/v1/managed-partnerships", request: createManagedPartnershipBodySchema,
      response: ApiManagedPartnershipSchema,
    }),
    update: endpoint<{ id: string }, z.input<typeof createManagedPartnershipBodySchema>, z.infer<typeof ApiManagedPartnershipSchema>>({
      id: "managedPartnerships.update", method: "PATCH", access: "user",
      path: (p) => `/v1/managed-partnerships/${id(p)}`, request: createManagedPartnershipBodySchema,
      response: ApiManagedPartnershipSchema,
    }),
    remove: endpoint<{ id: string }, void, void>({
      id: "managedPartnerships.remove", method: "DELETE", access: "user",
      path: (p) => `/v1/managed-partnerships/${id(p)}`, response: null,
    }),
  },

  eventSongSubmissions: {
    list: endpoint<{ eventId?: string } | void, void, z.infer<typeof ApiListedEventSongSubmissionSchema>[]>({
      id: "eventSongSubmissions.list", method: "GET", access: "user",
      path: (p) =>
        p && p.eventId
          ? `/v1/event-song-submissions?event_id=${encodeURIComponent(p.eventId)}`
          : "/v1/event-song-submissions",
      response: z.array(ApiListedEventSongSubmissionSchema),
    }),
    create: endpoint<void, z.input<typeof createEventSongSubmissionBodySchema>, z.infer<typeof ApiEventSongSubmissionSchema>>({
      id: "eventSongSubmissions.create", method: "POST", access: "user",
      path: () => "/v1/event-song-submissions", request: createEventSongSubmissionBodySchema,
      response: ApiEventSongSubmissionSchema,
    }),
    remove: endpoint<{ id: string }, void, void>({
      id: "eventSongSubmissions.remove", method: "DELETE", access: "user",
      path: (p) => `/v1/event-song-submissions/${id(p)}`, response: null,
    }),
  },

  registrationReminders: {
    /** The caller's own registrations with no music in yet (My Content). */
    list: endpoint<void, void, z.infer<typeof ApiRegistrationReminderSchema>[]>({
      id: "registrationReminders.list", method: "GET", access: "user",
      path: () => "/v1/registration-reminders", response: z.array(ApiRegistrationReminderSchema),
    }),
    /** "That's me": link a possible match to the caller's partnership. */
    confirm: endpoint<{ id: string }, void, void>({
      id: "registrationReminders.confirm", method: "POST", access: "user",
      path: (p) => `/v1/registration-reminders/${id(p)}/confirm`, response: null,
    }),
    /** "Not me": leave this entry out of the caller's reminders from now on. */
    dismiss: endpoint<{ id: string }, void, void>({
      id: "registrationReminders.dismiss", method: "POST", access: "user",
      path: (p) => `/v1/registration-reminders/${id(p)}/dismiss`, response: null,
    }),
  },

  eventPurchases: {
    offer: endpoint<void, void, z.infer<typeof ApiEventOfferSchema>>({
      id: "eventPurchases.offer", method: "GET", access: "public",
      path: () => "/v1/event-purchases/offer", response: ApiEventOfferSchema,
    }),
    start: endpoint<void, z.infer<typeof startEventPurchaseBodySchema>, z.infer<typeof ApiEventPurchaseSchema>>({
      id: "eventPurchases.start", method: "POST", access: "user",
      path: () => "/v1/event-purchases", request: startEventPurchaseBodySchema, response: ApiEventPurchaseSchema,
    }),
    list: endpoint<void, void, z.infer<typeof ApiEventPurchaseSchema>[]>({
      id: "eventPurchases.list", method: "GET", access: "user",
      path: () => "/v1/event-purchases", response: z.array(ApiEventPurchaseSchema),
    }),
    get: endpoint<{ id: string }, void, z.infer<typeof ApiEventPurchaseSchema>>({
      id: "eventPurchases.get", method: "GET", access: "user",
      path: (p) => `/v1/event-purchases/${id(p)}`, response: ApiEventPurchaseSchema,
    }),
  },

  feedback: {
    submit: endpoint<void, Body, null>({
      id: "feedback.submit", method: "POST", access: "public", transport: "fetch",
      path: () => "/v1/feedback", response: z.null(),
    }),
  },

  runs: {
    list: endpoint<{ query?: string } | void, void, z.infer<typeof ApiRunSchema>[]>({
      id: "runs.list", method: "GET", access: "event-staff",
      path: (p) => withQuery("/v1/runs", p ? p.query : undefined), response: z.array(ApiRunSchema),
    }),
  },

  admin: {
    users: endpoint<{ q?: string } | void, void, z.infer<typeof ApiAdminUserSchema>[]>({
      id: "admin.users", method: "GET", access: "admin",
      path: (p) =>
        p && p.q ? `/v1/admin/users?q=${encodeURIComponent(p.q)}` : "/v1/admin/users",
      response: z.array(ApiAdminUserSchema),
    }),
    setUserRole: endpoint<{ id: string }, { role: "user" | "admin" }, z.infer<typeof ApiAdminUserSchema>>({
      id: "admin.setUserRole", method: "PATCH", access: "admin",
      path: (p) => `/v1/admin/users/${id(p)}/role`, response: ApiAdminUserSchema,
    }),
    userPartners: endpoint<{ id: string }, void, z.infer<typeof ApiPartnerSchema>[]>({
      id: "admin.userPartners", method: "GET", access: "admin",
      path: (p) => `/v1/admin/users/${id(p)}/partners`, response: z.array(ApiPartnerSchema),
    }),
    userEventSongSubmissions: endpoint<{ id: string; eventId: string }, void, z.infer<typeof ApiEventSongSubmissionSchema>[]>({
      id: "admin.userEventSongSubmissions", method: "GET", access: "admin",
      path: (p) =>
        `/v1/admin/users/${id(p)}/event-song-submissions?event_id=${encodeURIComponent(p.eventId)}`,
      response: z.array(ApiEventSongSubmissionSchema),
    }),
    songs: endpoint<{ query?: string } | void, void, z.infer<typeof ApiAdminSongSchema>[]>({
      id: "admin.songs", method: "GET", access: "admin",
      path: (p) => withQuery("/v1/admin/songs", p ? p.query : undefined),
      response: z.array(ApiAdminSongSchema),
    }),
    eventSongSubmissions: endpoint<{ eventId: string }, void, z.infer<typeof ApiAdminEventSongSubmissionSchema>[]>({
      id: "admin.eventSongSubmissions", method: "GET", access: "admin",
      path: (p) => `/v1/admin/event-song-submissions?event_id=${encodeURIComponent(p.eventId)}`,
      response: z.array(ApiAdminEventSongSubmissionSchema),
    }),
    /** Move one entry to another division of its event; its Drive copy follows. */
    moveEventSongSubmission: endpoint<
      { id: string },
      z.input<typeof moveEventSongSubmissionBodySchema>,
      z.infer<typeof ApiAdminEventSongSubmissionSchema>
    >({
      id: "admin.moveEventSongSubmission", method: "PATCH", access: "admin",
      path: (p) => `/v1/admin/event-song-submissions/${id(p)}`,
      request: moveEventSongSubmissionBodySchema,
      response: ApiAdminEventSongSubmissionSchema,
    }),
    eventRegistrations: endpoint<{ eventId: string }, void, z.infer<typeof ApiEventRegistrationSchema>[]>({
      id: "admin.eventRegistrations", method: "GET", access: "admin",
      path: (p) => `/v1/admin/events/${encodeURIComponent(p.eventId)}/registrations`,
      response: z.array(ApiEventRegistrationSchema),
    }),
    /** Entries with no music in that likely have a song on file, with the candidate songs (admin only). */
    registrationSongsOnFile: endpoint<{ eventId: string }, void, z.infer<typeof ApiRegistrationSongsOnFileSchema>[]>({
      id: "admin.registrationSongsOnFile", method: "GET", access: "admin",
      path: (p) => `/v1/admin/events/${encodeURIComponent(p.eventId)}/registrations/songs-on-file`,
      response: z.array(ApiRegistrationSongsOnFileSchema),
    }),
    /** Email the confirmed entries' dancers to submit the song they likely have on file (admin only). */
    sendReminderEmails: endpoint<
      { eventId: string },
      z.input<typeof sendReminderEmailsBodySchema>,
      z.infer<typeof ApiReminderEmailsSchema>
    >({
      id: "admin.sendReminderEmails", method: "POST", access: "admin",
      path: (p) => `/v1/admin/events/${encodeURIComponent(p.eventId)}/registrations/reminder-emails`,
      request: sendReminderEmailsBodySchema,
      response: ApiReminderEmailsSchema,
    }),
    importEventRegistrations: endpoint<
      { eventId: string },
      z.input<typeof putEventRegistrationsBodySchema>,
      z.infer<typeof ApiEventRegistrationSchema>[]
    >({
      id: "admin.importEventRegistrations", method: "PUT", access: "admin",
      path: (p) => `/v1/admin/events/${encodeURIComponent(p.eventId)}/registrations`,
      request: putEventRegistrationsBodySchema,
      response: z.array(ApiEventRegistrationSchema),
    }),
    updateEventRegistration: endpoint<
      { id: string },
      z.input<typeof patchEventRegistrationBodySchema>,
      z.infer<typeof ApiEventRegistrationSchema>
    >({
      id: "admin.updateEventRegistration", method: "PATCH", access: "admin",
      path: (p) => `/v1/admin/event-registrations/${id(p)}`,
      request: patchEventRegistrationBodySchema,
      response: ApiEventRegistrationSchema,
    }),
    /** Every account that asked for developer access, waiting requests first. */
    developerAccess: endpoint<void, void, z.infer<typeof ApiAdminDeveloperAccessSchema>[]>({
      id: "admin.developerAccess", method: "GET", access: "admin",
      path: () => "/v1/admin/developer-access", response: z.array(ApiAdminDeveloperAccessSchema),
    }),
    approveDeveloperAccess: endpoint<{ userId: string }, void, z.infer<typeof ApiAdminDeveloperAccessSchema>>({
      id: "admin.approveDeveloperAccess", method: "POST", access: "admin",
      path: (p) => `/v1/admin/developer-access/${encodeURIComponent(p.userId)}/approve`,
      response: ApiAdminDeveloperAccessSchema,
    }),
    declineDeveloperAccess: endpoint<{ userId: string }, void, z.infer<typeof ApiAdminDeveloperAccessSchema>>({
      id: "admin.declineDeveloperAccess", method: "POST", access: "admin",
      path: (p) => `/v1/admin/developer-access/${encodeURIComponent(p.userId)}/decline`,
      response: ApiAdminDeveloperAccessSchema,
    }),
    /** Ends every key of the account at once. */
    withdrawDeveloperAccess: endpoint<{ userId: string }, void, z.infer<typeof ApiAdminDeveloperAccessSchema>>({
      id: "admin.withdrawDeveloperAccess", method: "POST", access: "admin",
      path: (p) => `/v1/admin/developer-access/${encodeURIComponent(p.userId)}/withdraw`,
      response: ApiAdminDeveloperAccessSchema,
    }),
    injectCheckin: endpoint<void, Body, z.infer<typeof ApiTestInjectionCreatedSchema>>({
      id: "admin.injectCheckin", method: "POST", access: "admin",
      path: () => "/v1/admin/checkins", response: ApiTestInjectionCreatedSchema,
    }),
    testCheckins: endpoint<void, void, z.infer<typeof ApiTestInjectionSchema>[]>({
      id: "admin.testCheckins", method: "GET", access: "admin",
      path: () => "/v1/admin/checkins/test", response: z.array(ApiTestInjectionSchema),
    }),
    /** Every injection, or with `session_id` only that session's. */
    clearTestCheckins: endpoint<{ session_id?: string } | void, void, { deleted: number }>({
      id: "admin.clearTestCheckins", method: "DELETE", access: "admin",
      path: (p) =>
        p && p.session_id
          ? `/v1/admin/checkins/test?session_id=${encodeURIComponent(p.session_id)}`
          : "/v1/admin/checkins/test",
      response: z.object({ deleted: z.number() }),
    }),
  },
} as const;

/** Every endpoint as a flat list — what the contract suite iterates. */
export function allEndpoints(): Endpoint<unknown, unknown, unknown>[] {
  const out: Endpoint<unknown, unknown, unknown>[] = [];
  for (const group of Object.values(endpoints)) {
    for (const ep of Object.values(group)) out.push(ep as Endpoint<unknown, unknown, unknown>);
  }
  return out;
}

/** The subset of the API client `call()` needs. */
export interface Transport {
  get<T>(path: string, opts?: { anonymous?: boolean }): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  patch<T>(path: string, body: unknown): Promise<T>;
  put<T>(path: string, body: unknown): Promise<T>;
  del(path: string): Promise<unknown>;
}

/**
 * `withToken` sends the signed-in user's token on a public read, for a caller
 * whose answer depends on who it is. Other endpoints always send it.
 */
type CallFlags = { withToken?: boolean };

// Params (or a body) are optional exactly when `void` is one of their
// allowed values — `void` itself, or e.g. `{ eventId?: string } | void`.
export type CallArgs<P, B> = [void] extends [P]
  ? [void] extends [B]
    ? [opts?: { params?: P; body?: B } & CallFlags]
    : [opts: { params?: P; body: B } & CallFlags]
  : [void] extends [B]
    ? [opts: { params: P; body?: B } & CallFlags]
    : [opts: { params: P; body: B } & CallFlags];

/** Whether a call goes out without the Clerk token. */
export function isAnonymous(ep: Pick<Endpoint<unknown, unknown, unknown>, "access">, withToken = false): boolean {
  return ep.access === "public" && !withToken;
}

/** Call an endpoint through the API client and validate what comes back. */
export async function call<P, B, R>(
  api: Transport,
  ep: Endpoint<P, B, R>,
  ...args: CallArgs<P, B>
): Promise<R> {
  const opts = (args[0] ?? {}) as { params?: P; body?: B } & CallFlags;
  const path = ep.path(opts.params as P);
  let data: unknown;
  switch (ep.method) {
    case "GET":
      data = await (isAnonymous(ep, opts.withToken)
        ? api.get<unknown>(path, { anonymous: true })
        : api.get<unknown>(path));
      break;
    case "POST":
      data = await api.post<unknown>(path, opts.body);
      break;
    case "PATCH":
      data = await api.patch<unknown>(path, opts.body);
      break;
    case "PUT":
      data = await api.put<unknown>(path, opts.body);
      break;
    case "DELETE":
      data = await api.del(path);
      break;
  }
  return checkEndpoint(ep, data);
}

/** Validate a response obtained outside `call()` (the `transport: "fetch"` endpoints). */
export function checkEndpoint<P, B, R>(ep: Endpoint<P, B, R>, data: unknown): R {
  if (ep.response === null) return undefined as R;
  return checkResponse(ep.id, ep.response, data);
}

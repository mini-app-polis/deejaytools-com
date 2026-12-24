// API contract schemas and domain helpers: the app's view of api-deejaytools'
// contract. The live contract suite (src/contract) checks the dev API against it.
import { z } from "zod";

// ---------------------------------------------------------------------------
// Domain enums (used in request bodies / shared across API + frontend)
// ---------------------------------------------------------------------------

/**
 * GET /v1/divisions: the competition divisions. The API owns the list; the app
 * reads it through useDivisions rather than keeping a copy.
 *
 * `groups` is the display grouping (pills render one row per group);
 * `divisions` is the same list flattened, in the same order, for dropdowns,
 * checkbox lists and sorting.
 */
export const ApiDivisionsSchema = z.object({
  groups: z.array(z.array(z.string())),
  divisions: z.array(z.string()),
});
export type ApiDivisions = z.infer<typeof ApiDivisionsSchema>;

/**
 * Every event offers Other, last; choosing it means typing the division
 * (`other_division`), which names the file and its tags (api-deejaytools
 * ADR-0018).
 */
export const OTHER_DIVISION = "Other";
/** The longest typed division, or event's own division, the API takes. */
export const DIVISION_NAME_MAX = 100;

/**
 * How long free text may be, as api-deejaytools caps it (its validation.py):
 * names, titles (event and session names, routines, descriptors, divisions),
 * filenames, notes, and short labels.
 */
export const TEXT_MAX = { name: 100, title: 200, filename: 255, note: 1000, short: 50 } as const;

/**
 * GET /v1/events/:id/divisions: the divisions an event runs. The shared
 * divisions it chose, in the shared list's groups, then its own, then Other.
 * `chosen` false: it runs the whole shared list.
 */
export const ApiEventDivisionsSchema = ApiDivisionsSchema.extend({
  shared: z.array(z.string()),
  own: z.array(z.string()),
  chosen: z.boolean(),
});
export type ApiEventDivisions = z.infer<typeof ApiEventDivisionsSchema>;

/** PUT /v1/events/:id/divisions (the event's managers, and admins). Both empty: the whole shared list. */
export const putEventDivisionsBodySchema = z.object({
  shared: z.array(z.string()),
  own: z.array(z.string()),
});

/**
 * GET /version: the running API deploy. Public, unversioned and outside the
 * `{data}` envelope. `version` is the API's package version, which moves only
 * when the API releases; `commit` is the commit the deploy was built from,
 * null outside Railway (an empty value reads as null too).
 */
export const ApiVersionSchema = z.object({
  version: z.string().min(1),
  commit: z
    .string()
    .nullable()
    .transform((c) => c || null),
});
export type ApiVersion = z.infer<typeof ApiVersionSchema>;

/**
 * Divisions where the entity is ordered amateur-first rather than
 * leader-first, because the pairing is a pro with an amateur and the amateur
 * is the competitor being scored.
 *
 * "ProAm LeaderAm" needs no reordering — the leader IS the amateur, so the
 * default leader-first order is already amateur-first. Only "ProAm FollowerAm"
 * inverts.
 */
export function isFollowerAmDivision(division: string | null | undefined): boolean {
  return division?.trim() === "ProAm FollowerAm";
}

/**
 * Stable identifier for the competing entity a song belongs to.
 *
 * Precedence mirrors how the entity is built for filenames: a managed
 * partnership names itself, otherwise the partner record defines the pairing,
 * otherwise the song is a solo entry owned by the uploader.
 *
 * Prefixed by source table so ids from different tables can never collide —
 * without the prefix a partner id equal to a user id would silently merge two
 * unrelated entities.
 *
 * Keyed by id rather than by resolved name: two partner records describing the
 * same real-world couple are treated as different entities. That is deliberate
 * — matching on names breaks on spelling variants, middle names and typos.
 */
export function songEntityKey(song: {
  userId: string;
  partnerId?: string | null;
  managedPartnershipId?: string | null;
}): string {
  if (song.managedPartnershipId) return `mp:${song.managedPartnershipId}`;
  if (song.partnerId) return `pt:${song.partnerId}`;
  return `us:${song.userId}`;
}

/**
 * Key for the one-song-per-entity-per-division slot within an event.
 *
 * A null division groups all of an entity's division-less songs into a single
 * slot. That is intentional: an entry with no division stated is still one
 * entry.
 */
export function entitySlotKey(entityKey: string, division: string | null | undefined): string {
  return `${entityKey}::${division?.trim() ?? ""}`;
}

export const SUBMISSION_ROUNDS = ["prelims_and_finals", "prelims_only", "finals_only"] as const;
export type SubmissionRound = (typeof SUBMISSION_ROUNDS)[number];

/** The only division where a prelims/finals split is offered. */
export const ROUND_SPLIT_DIVISION = "Classic";

/**
 * Rounds a submission occupies. A song entered for both rounds fills both
 * slots, so nothing else can be added for that entity and division.
 */
export function roundsOccupied(round: SubmissionRound): readonly ("prelims" | "finals")[] {
  switch (round) {
    case "prelims_only":
      return ["prelims"];
    case "finals_only":
      return ["finals"];
    case "prelims_and_finals":
      return ["prelims", "finals"];
  }
}

/**
 * Can two submissions for the same entity and division coexist?
 *
 * Only when their occupied rounds are disjoint — in practice a
 * prelims_only paired with a finals_only. Every other combination overlaps.
 */
export function roundsConflict(a: SubmissionRound, b: SubmissionRound): boolean {
  const bOccupied = new Set(roundsOccupied(b));
  return roundsOccupied(a).some((r) => bOccupied.has(r));
}

export const SessionStatusSchema = z.enum([
  "scheduled",
  "checkin_open",
  "in_progress",
  "completed",
  "cancelled",
]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const createCheckinBodySchema = z
  .object({
    sessionId: z.string().min(1),
    divisionName: z.string().min(1),
    entityPairId: z.string().nullish(),
    entityManagedPartnershipId: z.string().nullish(),
    on_behalf_of_user_id: z.string().trim().nullish(),
    songId: z.string().min(1),
    notes: z.string().max(TEXT_MAX.note).nullish(),
  })
  .refine(
    (b) => {
      const entityCount = [b.entityPairId, b.entityManagedPartnershipId].filter(Boolean).length;
      // On-behalf check-ins let the server derive the entity from the song.
      if (b.on_behalf_of_user_id) return entityCount === 0;
      return entityCount === 1;
    },
    {
      message:
        "Exactly one of entityPairId or entityManagedPartnershipId must be provided (or none when checking in on behalf)",
    }
  );

export const PartnerRoleSchema = z.enum(["leader", "follower"]);
export type PartnerRole = z.infer<typeof PartnerRoleSchema>;

// ---------------------------------------------------------------------------
// API response schemas — Zod validators for every GET endpoint payload.
//
// TypeScript types are derived via z.infer so there is a single source of
// truth: the Zod schema drives both compile-time checking and runtime
// validation in contract tests.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// "The Open"
// ---------------------------------------------------------------------------

/**
 * Does this event name refer to "The Open"?
 *
 * The Open is the one event where a Classic entry may choose its round(s),
 * and its submissions take a distinct Drive filename convention. Every
 * consumer that needs to make that distinction goes through this one
 * predicate, so the rule lives in exactly one place.
 *
 * The name is lowercased and stripped of everything that is not a letter or
 * digit, then must START WITH "theopen". That covers "The Open", "theopen",
 * "THE OPEN 2026", "The-Open", and "The Open - Swing Dance Championships".
 *
 * Two deliberate choices:
 *
 * - A bare leading "Open" does NOT match, so an unrelated "Open Practice
 *   Night" is not treated as The Open.
 * - startsWith, not includes. Normalization removes spaces, so `includes`
 *   matches across word boundaries — "Breathe Open Air" becomes
 *   "breatheopenair", which contains "theopen".
 *
 * Cost of this being strict: a name that leads with something else, like
 * "2026 The Open", will not match. Rename the event or widen this predicate.
 */
export function isOpenEvent(eventName: string | null | undefined): boolean {
  if (!eventName) return false;
  const normalized = eventName.toLowerCase().replace(/[^a-z0-9]/g, "");
  return normalized.startsWith("theopen");
}

/** An event's status, derived by the API from its dates in its own timezone. */
export const EventStatusSchema = z.enum(["upcoming", "active", "completed"]);
export type EventStatus = z.infer<typeof EventStatusSchema>;

export const ApiEventSchema = z.object({
  id: z.string(),
  name: z.string(),
  start_date: z.string(),
  end_date: z.string(),
  timezone: z.string(),
  season_year: z.string(),
  /** The run of events this one is an edition of (e.g. "The Open"); null: none. */
  series: z.string().nullable(),
  status: EventStatusSchema,
  created_by: z.string().nullable(),
  created_at: z.number(),
  updated_at: z.number(),
});
export type ApiEvent = z.infer<typeof ApiEventSchema>;

/** What buying an event costs (GET /v1/event-purchases/offer); amounts are in cents. */
export const ApiEventOfferSchema = z.object({
  available: z.boolean(),
  amount: z.number().nullable(),
  currency: z.string().nullable(),
});
export type ApiEventOffer = z.infer<typeof ApiEventOfferSchema>;

/** One of the caller's event purchases. Whether it is paid is Stripe's word, through the API. */
export const ApiEventPurchaseSchema = z.object({
  id: z.string(),
  /** pending: not paid, or the payment is still being confirmed. */
  status: z.enum(["pending", "paid", "failed", "expired", "refunded", "disputed"]),
  name: z.string(),
  start_date: z.string(),
  end_date: z.string(),
  timezone: z.string(),
  amount: z.number(),
  currency: z.string(),
  amount_paid: z.number().nullable(),
  /** Stripe's payment page; null once it cannot be paid there. */
  checkout_url: z.string().nullable(),
  /** The event it made; null until paid, and once that event is deleted. */
  event_id: z.string().nullable(),
  created_at: z.number(),
  updated_at: z.number(),
});
export type ApiEventPurchase = z.infer<typeof ApiEventPurchaseSchema>;

export const startEventPurchaseBodySchema = z.object({
  name: z.string().min(1).max(TEXT_MAX.title),
  start_date: z.string(),
  end_date: z.string(),
  timezone: z.string(),
});

/**
 * A division's state in a session: priority, standard, or not eligible (its
 * dancers cannot check in to that session). Every division the event runs is
 * in each of its sessions, in one of these states.
 */
export const SESSION_DIVISION_STATES = ["priority", "standard", "not_eligible"] as const;
export const SessionDivisionStateSchema = z.enum(SESSION_DIVISION_STATES);
export type SessionDivisionState = z.infer<typeof SessionDivisionStateSchema>;

export const ApiSessionDivisionSchema = z.object({
  id: z.string(),
  division_name: z.string(),
  state: SessionDivisionStateSchema,
  sort_order: z.number(),
  priority_run_limit: z.number().nullable(),
});
export type ApiSessionDivision = z.infer<typeof ApiSessionDivisionSchema>;

export const ApiSessionSchema = z.object({
  id: z.string(),
  event_id: z.string().nullable(),
  name: z.string(),
  date: z.string().nullable(),
  checkin_opens_at: z.number(),
  floor_trial_starts_at: z.number(),
  floor_trial_ends_at: z.number(),
  active_priority_max: z.number(),
  active_non_priority_max: z.number(),
  status: SessionStatusSchema,
  created_by: z.string().nullable(),
  created_at: z.number(),
  divisions: z.array(ApiSessionDivisionSchema),
  queue_depth: z.object({ priority: z.number(), non_priority: z.number(), active: z.number() }),
});
export type ApiSession = z.infer<typeof ApiSessionSchema>;

/** A session in GET /v1/sessions, which adds the event's timezone. */
export const ApiSessionListItemSchema = ApiSessionSchema.extend({
  event_timezone: z.string().nullable(),
  // Only for a synced caller.
  has_active_checkin: z.boolean().optional(),
});
export type ApiSessionListItem = z.infer<typeof ApiSessionListItemSchema>;

/** GET /v1/sessions/:id, which adds the event's name and timezone. */
export const ApiSessionDetailSchema = ApiSessionSchema.extend({
  event_name: z.string().nullable(),
  event_timezone: z.string().nullable(),
});
export type ApiSessionDetail = z.infer<typeof ApiSessionDetailSchema>;

/** A session read with its event's timezone: a list item or the detail. */
export type ApiZonedSession = ApiSession & { event_timezone: string | null };

export const ApiQueueEntrySchema = z.object({
  queueEntryId: z.string(),
  checkinId: z.string(),
  position: z.number(),
  enteredQueueAt: z.number(),
  entityPairId: z.string().nullable(),
  entitySoloUserId: z.string().nullable(),
  entityManagedPartnershipId: z.string().nullable().optional(),
  entityLabel: z.string(),
  divisionName: z.string(),
  /** For an Other entry, the division typed in; shown beside Other. */
  otherDivision: z.string().nullable().optional(),
  songId: z.string().nullable(),
  songDisplayName: z.string().nullable().optional(),
  songProcessedFilename: z.string().nullable().optional(),
  notes: z.string().nullable(),
  initialQueue: z.string(),
  checkedInAt: z.number(),
});
export type ApiQueueEntry = z.infer<typeof ApiQueueEntrySchema>;

/** An entry of GET /v1/queue/:id/waiting, which tags each with its queue. */
export const ApiWaitingEntrySchema = ApiQueueEntrySchema.extend({
  subQueue: z.enum(["priority", "non_priority"]),
});
export type ApiWaitingEntry = z.infer<typeof ApiWaitingEntrySchema>;

export const ApiMyCheckinSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  eventName: z.string().nullable(),
  sessionName: z.string(),
  sessionFloorTrialStartsAt: z.number(),
  sessionStatus: z.string(),
  eventTimezone: z.string().nullable(),
  divisionName: z.string(),
  entityPairId: z.string().nullable().optional(),
  entitySoloUserId: z.string().nullable().optional(),
  entityManagedPartnershipId: z.string().nullable().optional(),
  entityLabel: z.string(),
  songDisplayName: z.string().nullable(),
  songProcessedFilename: z.string().nullable(),
  notes: z.string().nullable(),
  checkedInAt: z.number(),
  queueEntryId: z.string(),
  queueType: z.string(),
  queuePosition: z.number(),
  overallPosition: z.number(),
  runCount: z.number(),
  /**
   * False for a live check-in of the couple that the caller sees as the
   * linked partner but cannot withdraw (the API refuses DELETE for it).
   */
  canWithdraw: z.boolean(),
});
export type ApiMyCheckin = z.infer<typeof ApiMyCheckinSchema>;

/**
 * One rule of the music standard, judged for a song (api-deejaytools
 * ADR-0019). `value`, `tolerance` and `unit` are the standard's; `measured`
 * is the file's value, or a format id or extension for the format rules.
 */
export const ApiAudioCheckRuleSchema = z.object({
  rule_id: z.string(),
  label: z.string(),
  status: z.enum(["pass", "flag", "unmeasured"]),
  severity: z.enum(["flag", "note"]),
  check: z.string(),
  measured: z.union([z.number(), z.string()]).nullable(),
  value: z.number().nullable(),
  tolerance: z.number().nullable(),
  unit: z.string().nullable(),
});
export type ApiAudioCheckRule = z.infer<typeof ApiAudioCheckRuleSchema>;

/**
 * SH Labs' AI detection, as SH Labs reported it: information, never a flag.
 * `response` is its answer whole when `status` is checked: the verdict
 * (prediction, probability_ai_generated, confidence_score and more) is under
 * `result`, beside SH Labs' version and usage.
 */
export const ApiAudioCheckAiSchema = z.object({
  status: z.enum(["checked", "opted_out", "not_asked", "not_configured", "error"]),
  response: z.record(z.string(), z.unknown()).nullable(),
  error: z.string().nullable(),
});
export type ApiAudioCheckAi = z.infer<typeof ApiAudioCheckAiSchema>;

/**
 * A file's audio check against the music standard: a song's `audio_check`,
 * or the answer of POST /v1/audio-checks. Flags never reject anything.
 */
export const ApiAudioCheckSchema = z.object({
  status: z.enum(["pending", "checked", "error"]),
  checked_at: z.number().nullable(),
  error: z.string().nullable(),
  standard_version: z.string(),
  format_id: z.string().nullable(),
  flagged: z.number(),
  rules: z.array(ApiAudioCheckRuleSchema),
  measurements: z.record(z.string(), z.union([z.number(), z.string(), z.null()])),
  ai: ApiAudioCheckAiSchema.nullable(),
  /**
   * For an uploaded song: when it can be checked again, epoch ms. Null when
   * it has not been checked yet, and on a Check a song answer.
   */
  recheck_after: z.number().nullable().optional(),
  /**
   * For an uploaded song: its waveform to draw, numbers from 0 to 1 in play
   * order, each the peak of one equal stretch as a fraction of full scale
   * (not normalised). Null when there is none yet, and on a Check a song
   * answer: draw nothing then.
   */
  waveform_peaks: z.array(z.number()).nullable().optional(),
  /**
   * For an uploaded song: the body of its waveform, as many numbers as
   * `waveform_peaks`, each the RMS level of the same stretch from 0 to 1 of
   * full scale (not normalised). Null when it has none yet (measured before
   * RMS was kept), and on a Check a song answer: draw the peaks alone then.
   */
  waveform_rms: z.array(z.number()).nullable().optional(),
});
export type ApiAudioCheck = z.infer<typeof ApiAudioCheckSchema>;

/**
 * GET /v1/audio-checks/limits: the audio check limits as the API is
 * configured. The web app shows these and never a number of its own.
 */
export const ApiAudioCheckLimitsSchema = z.object({
  /** Checks a user may make a day: files, links and song re-checks together. */
  checks_per_day: z.number().int().positive(),
  /** Hours after its last check before a song can be checked again. */
  recheck_wait_hours: z.number().int().positive(),
});
export type ApiAudioCheckLimits = z.infer<typeof ApiAudioCheckLimitsSchema>;

/** POST /v1/audio-checks/songs/{id}: the AI detection choice, which replaces the song's stored one. */
export const recheckSongBodySchema = z.object({ ai_detection_opt_out: z.boolean() });

/** GET /v1/audio-checks/standard: the current music standard, as the API's standard file defines it. */
export const ApiAudioStandardSchema = z.object({
  version: z.string(),
  name: z.string(),
  formats: z.array(z.object({ id: z.string(), kind: z.string(), extensions: z.array(z.string()) })),
  rules: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      applies_to: z.string(),
      check: z.string(),
      value: z.number().nullable(),
      tolerance: z.number().nullable(),
      unit: z.string().nullable(),
    })
  ),
});
export type ApiAudioStandard = z.infer<typeof ApiAudioStandardSchema>;

/** POST /v1/audio-checks/link: a song given as a link (Spotify track, ISRC or audio URL). */
export const checkAudioLinkBodySchema = z.object({ link: z.string().min(1).max(2048) });

/**
 * POST /v1/audio-checks, one chunk's answer: chunks before the last are
 * acknowledged; the last answers with the check.
 */
export const ApiAudioCheckChunkSchema = z.union([
  z.object({ received: z.literal(true), complete: z.literal(false) }),
  ApiAudioCheckSchema,
]);

export const ApiSongSchema = z.object({
  id: z.string(),
  user_id: z.string(),
  partner_id: z.string().nullable(),
  display_name: z.string().nullable(),
  original_filename: z.string().nullable(),
  drive_file_id: z.string().nullable(),
  drive_folder_id: z.string().nullable(),
  processed_filename: z.string().nullable(),
  division: z.string().nullable(),
  /** The division typed in when `division` is Other; null otherwise. */
  other_division: z.string().nullable().optional(),
  routine_name: z.string().nullable(),
  personal_descriptor: z.string().nullable(),
  season_year: z.string().nullable(),
  /**
   * True when this row was created via the legacy-claim flow rather than an
   * audio upload. Legacy rows are metadata-only (no Drive file, no playable
   * audio) and the UI surfaces them differently so users/admins aren't
   * misled into expecting playback.
   */
  is_legacy: z.boolean(),
  created_at: z.number(),
  updated_at: z.number(),
  partner_first_name: z.string().nullable().optional(),
  partner_last_name: z.string().nullable().optional(),
  /** 'partner' for real partners; 'solo' | 'team' | 'other' for portal placeholders. */
  partner_kind: z.string().nullable().optional(),
  managed_partnership_id: z.string().nullable().optional(),
  managed_leader_first_name: z.string().nullable().optional(),
  managed_leader_last_name: z.string().nullable().optional(),
  managed_follower_first_name: z.string().nullable().optional(),
  managed_follower_last_name: z.string().nullable().optional(),
  /**
   * Who the song is for, ready to show: leader first (the amateur first in
   * ProAm FollowerAm), a team or placeholder by its own name, a managed
   * couple's leader & follower. Null when the song has no partner and no
   * managed partnership. The API orders it; the site never re-composes it.
   */
  partnership_label: z.string().nullable(),
  /**
   * True when the song belongs to someone else and is listed because the
   * caller is its linked partner. Shared songs can be submitted and checked
   * in, but only the owner may edit or delete them.
   */
  shared_with_me: z.boolean(),
  /**
   * The song's audio check against the music standard, on the song list and
   * single reads: the caller's own songs only, null for a shared song.
   */
  audio_check: ApiAudioCheckSchema.nullable().optional(),
});
export type ApiSong = z.infer<typeof ApiSongSchema>;

export const ApiPartnerSchema = z.object({
  id: z.string(),
  user_id: z.string().nullable(),
  first_name: z.string(),
  last_name: z.string(),
  partner_role: PartnerRoleSchema,
  email: z.string().nullable(),
  linked_user_id: z.string().nullable(),
  created_at: z.number(),
  updated_at: z.number(),
  display_name: z.string(),
});
export type ApiPartner = z.infer<typeof ApiPartnerSchema>;

export const ApiLeadingPairSchema = z.object({
  id: z.string(),
  partner_b_id: z.string().nullable(),
  display_name: z.string(),
});
export type ApiLeadingPair = z.infer<typeof ApiLeadingPairSchema>;

export const ApiRunSchema = z.object({
  id: z.string(),
  completed_at: z.number(),
  division_name: z.string(),
  session_id: z.string(),
  session_floor_trial_starts_at: z.number().nullable(),
  event_id: z.string().nullable(),
  event_name: z.string().nullable(),
  song_id: z.string(),
  song_label: z.string(),
  entity_label: z.string(),
  entity_key: z.string(),
  completed_by_label: z.string(),
});
export type ApiRun = z.infer<typeof ApiRunSchema>;

export const ApiAdminSongOwnerSchema = z.object({
  id: z.string(),
  email: z.string(),
  full_name: z.string().nullable(),
});

export const ApiAdminSongPartnerSchema = z.object({
  id: z.string(),
  full_name: z.string().nullable(),
  /** Set when the partner has been claimed by a real DeejayTools account. */
  linked_user_email: z.string().nullable(),
});

export const ApiAdminSongSchema = z.object({
  id: z.string(),
  /** Pre-rendered "Partnership Division Year Routine v##" display label. */
  song_label: z.string(),
  display_name: z.string().nullable(),
  division: z.string().nullable(),
  routine_name: z.string().nullable(),
  /** Free-text per-song descriptor the uploader chose (e.g. "98%", "v3"). */
  personal_descriptor: z.string().nullable(),
  season_year: z.string().nullable(),
  /**
   * True when this row was claimed from the legacy catalog rather than
   * uploaded as audio. Legacy rows have no Drive file and live only as
   * metadata, so the admin UI flags them visually to avoid confusion
   * with real uploads.
   */
  is_legacy: z.boolean(),
  created_at: z.number(),
  /** Epoch ms when soft-deleted, or null for live rows. */
  deleted_at: z.number().nullable(),
  /** Primary owner — the user who uploaded the file. */
  owner: ApiAdminSongOwnerSchema,
  /** Secondary owner — the partner record, if any. */
  partner: ApiAdminSongPartnerSchema.nullable(),
  /** Every song's audio check, for admins (deejaytools.audio-checks.read). */
  audio_check: ApiAudioCheckSchema.nullable().optional(),
});
export type ApiAdminSong = z.infer<typeof ApiAdminSongSchema>;

export const ApiAdminUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
  role: z.enum(["user", "admin"]),
  created_at: z.number(),
  /** Total songs uploaded by this user. */
  song_count: z.number(),
  /** Total partner records owned by this user. */
  partner_count: z.number(),
  /** Distinct events their songs are submitted to. */
  event_count: z.number(),
  /** Managed partnerships they own, not deleted. */
  managed_partnership_count: z.number(),
  /** Teams they own. */
  team_count: z.number(),
  /** Their per-event staff roles, newest event first. */
  staff_roles: z.array(
    z.object({
      event_id: z.string(),
      event_name: z.string(),
      event_start_date: z.string(),
      // Spelled out: EventStaffRoleSchema is declared further down this file.
      role: z.enum(["coordinator", "dj", "routines", "event-manager"]),
    })
  ),
});
export type ApiAdminUser = z.infer<typeof ApiAdminUserSchema>;

/** Shape returned by GET /v1/admin/checkins/test */
export const ApiTestInjectionSchema = z.object({
  pair_id: z.string(),
  created_at: z.number(),
  leader_name: z.string(),
  follower_name: z.string().nullable(),
  session_id: z.string().nullable(),
  session_name: z.string().nullable(),
  division_name: z.string().nullable(),
  queue_status: z.enum(["active", "priority", "non_priority", "off_queue"]),
  position: z.number().nullable(),
});
export type ApiTestInjection = z.infer<typeof ApiTestInjectionSchema>;

/**
 * Per-event staff roles. Each is held on one event, never globally. The DJ
 * plays the music; Routines runs the floor trials; one person may hold both
 * on one event (see lib/eventRoles for which portals that opens).
 */
export const EVENT_STAFF_ROLES = ["coordinator", "dj", "routines", "event-manager"] as const;
export const EventStaffRoleSchema = z.enum(EVENT_STAFF_ROLES);
export type EventStaffRole = z.infer<typeof EventStaffRoleSchema>;

/** One staff role the caller holds, as GET /v1/auth/me lists it. */
export const ApiEventRoleSchema = z.object({
  event_id: z.string(),
  role: EventStaffRoleSchema,
});
export type ApiEventRole = z.infer<typeof ApiEventRoleSchema>;

/** The caller's users row, as POST /v1/auth/sync and PATCH /v1/auth/me return it. */
export const ApiAuthUserSchema = z.object({
  id: z.string(),
  email: z.string().nullable(),
  display_name: z.string().nullable(),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
  /** The API assigns only these two global roles; staff roles are per event. */
  role: z.enum(["user", "admin"]),
  created_at: z.number(),
  updated_at: z.number(),
});
export type ApiAuthUser = z.infer<typeof ApiAuthUserSchema>;

/** GET /v1/auth/me: the users row plus the caller's per-event staff roles. */
export const ApiAuthMeSchema = ApiAuthUserSchema.extend({
  /** Empty when none. Independent of `role`, which stays user or admin. */
  event_roles: z.array(ApiEventRoleSchema),
});
export type ApiAuthMe = z.infer<typeof ApiAuthMeSchema>;

/** A staff grant on an event, as the event's staff routes return it. */
export const ApiEventStaffSchema = z.object({
  event_id: z.string(),
  user_id: z.string(),
  role: EventStaffRoleSchema,
  email: z.string(),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
  granted_by: z.string(),
  granted_at: z.number(),
});
export type ApiEventStaff = z.infer<typeof ApiEventStaffSchema>;

/**
 * A person connected to an event (on a submitted song, checked in or queued
 * in one of its sessions, or on its staff), as the event's people search
 * returns them to its staff. The email is masked, and may be missing.
 */
export const ApiEventPersonSchema = z.object({
  user_id: z.string(),
  display_name: z.string(),
  email_masked: z.string().nullable(),
});
export type ApiEventPerson = z.infer<typeof ApiEventPersonSchema>;

/**
 * The event's shared Drive folder, for its DJs and event managers: both
 * fields are null until the API has shared the folder with someone.
 */
export const ApiEventDriveFolderSchema = z.object({
  folder_id: z.string().nullable(),
  url: z.string().nullable(),
});
export type ApiEventDriveFolder = z.infer<typeof ApiEventDriveFolderSchema>;

/** One division folder inside the event's Drive folder (GET /v1/events/:id/drive-folder/divisions). */
export const ApiEventDriveDivisionSchema = z.object({
  name: z.string(),
  folder_id: z.string(),
  url: z.string(),
});

/** A category of the shared FX pool (GET /v1/fx/categories). */
export const ApiFxCategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The top-level category this is a sub-category of; null at top level. */
  parent_id: z.string().nullable(),
  /** The event this category belongs to; null when shared. */
  event_id: z.string().nullable(),
  song_count: z.number().int(),
  created_at: z.number(),
  updated_at: z.number(),
});
export type ApiFxCategory = z.infer<typeof ApiFxCategorySchema>;

/** A song in the shared FX pool (GET /v1/fx/songs). `editable`: the caller uploaded it, or is an admin. */
export const ApiFxSongSchema = z.object({
  id: z.string(),
  title: z.string(),
  category_id: z.string().nullable(),
  category_name: z.string().nullable(),
  subcategory_name: z.string().nullable(),
  original_filename: z.string(),
  mime_type: z.string(),
  size_bytes: z.number().int(),
  /** Whether its file is stored yet: the upload is stored in the background. */
  ready: z.boolean(),
  uploaded_by_user_id: z.string(),
  uploaded_by_name: z.string(),
  editable: z.boolean(),
  event_count: z.number().int(),
  created_at: z.number(),
  updated_at: z.number(),
});
export type ApiFxSong = z.infer<typeof ApiFxSongSchema>;

/** Answer to one chunk of an FX upload; the final one carries the new pool song. */
export const ApiFxUploadChunkSchema = z.union([
  z.object({ received: z.literal(true), complete: z.literal(false) }),
  z.object({ received: z.literal(true), complete: z.literal(true), song: ApiFxSongSchema }),
]);

/**
 * An FX song on an event (GET /v1/events/:id/fx): a pool song added to it,
 * or one uploaded for it only (`event_only`). `copied` is false, and
 * `folder_url` null, until its copy is in the event's Drive folder.
 */
export const ApiEventFxSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  fx_song_id: z.string(),
  title: z.string(),
  category_name: z.string().nullable(),
  subcategory_name: z.string().nullable(),
  in_pool: z.boolean(),
  event_only: z.boolean(),
  added_by_user_id: z.string(),
  added_by_name: z.string(),
  copied: z.boolean(),
  folder_url: z.string().nullable(),
  created_at: z.number(),
});
export type ApiEventFx = z.infer<typeof ApiEventFxSchema>;

/** Answer to one chunk of an event-only FX upload; the final one carries its place on the event. */
export const ApiEventFxUploadChunkSchema = z.union([
  z.object({ received: z.literal(true), complete: z.literal(false) }),
  z.object({ received: z.literal(true), complete: z.literal(true), fx: ApiEventFxSchema }),
]);

export const ApiTeamSchema = z.object({
  id: z.string(),
  user_id: z.string(),
  identifier: z.string(),
  created_at: z.number(),
  updated_at: z.number(),
});
export type ApiTeam = z.infer<typeof ApiTeamSchema>;

export const teamIdentifierSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9 ]+$/, "Team name may only contain letters, numbers, and spaces")
  .min(1)
  .max(100);

export const createTeamBodySchema = z.object({
  identifier: teamIdentifierSchema,
});

// ---------------------------------------------------------------------------
// Developer access (api-deejaytools ADR-0021): a platform someone else runs,
// reading event information with keys its owner makes on their account.
// ---------------------------------------------------------------------------

/** The longest web address a platform may give. */
export const PLATFORM_URL_MAX = 500;

/** What an account asked for, and where that stands. */
export const ApiDeveloperAccessSchema = z.object({
  platform_name: z.string(),
  platform_url: z.string(),
  purpose: z.string(),
  status: z.enum(["requested", "approved", "declined", "withdrawn"]),
  requested_at: z.number(),
  decided_at: z.number().nullable(),
});
export type ApiDeveloperAccess = z.infer<typeof ApiDeveloperAccessSchema>;

/** The same, as an admin sees it: whose it is, and whether its keys are used. */
export const ApiAdminDeveloperAccessSchema = ApiDeveloperAccessSchema.extend({
  user_id: z.string(),
  email: z.string(),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
  key_count: z.number(),
  last_used_at: z.number().nullable(),
});
export type ApiAdminDeveloperAccess = z.infer<typeof ApiAdminDeveloperAccessSchema>;

/** A developer key as its account sees it: never the key itself. `last_used_at` is to the hour. */
export const ApiDeveloperKeySchema = z.object({
  id: z.string(),
  label: z.string(),
  created_at: z.number(),
  last_used_at: z.number().nullable(),
});
export type ApiDeveloperKey = z.infer<typeof ApiDeveloperKeySchema>;

/** The answer that makes a key, the only one with the key in it. */
export const ApiNewDeveloperKeySchema = ApiDeveloperKeySchema.extend({ key: z.string() });

function isWebAddress(value: string): boolean {
  if (!/^https?:\/\/[^\s<>"`\\@]+$/i.test(value)) return false;
  return URL.canParse(value);
}

export const requestDeveloperAccessBodySchema = z.object({
  platform_name: z.string().trim().min(1, "Give your platform's name").max(TEXT_MAX.name),
  platform_url: z
    .string()
    .trim()
    .max(PLATFORM_URL_MAX)
    .refine(isWebAddress, "Give a web address starting with https:// or http://"),
  purpose: z.string().trim().min(1, "Say what it is for").max(TEXT_MAX.note),
});

export const createDeveloperKeyBodySchema = z.object({
  label: z.string().trim().min(1, "Give the key a name").max(TEXT_MAX.name),
});

export const ApiManagedPartnershipSchema = z.object({
  id: z.string(),
  user_id: z.string(),
  leader_first_name: z.string(),
  leader_last_name: z.string(),
  follower_first_name: z.string(),
  follower_last_name: z.string(),
  created_at: z.number(),
  updated_at: z.number(),
});
export type ApiManagedPartnership = z.infer<typeof ApiManagedPartnershipSchema>;

export const createManagedPartnershipBodySchema = z.object({
  leader_first_name: z.string().trim().min(1).max(100),
  leader_last_name: z.string().trim().min(1).max(100),
  follower_first_name: z.string().trim().min(1).max(100),
  follower_last_name: z.string().trim().min(1).max(100),
});

export const ApiEventSongSubmissionSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  event_name: z.string(),
  event_start_date: z.string(),
  event_status: z.string(),
  song_id: z.string(),
  song_label: z.string(),
  /** Effective division for this submission (stored override or the song's). */
  division: z.string().nullable(),
  /** The division typed in when `division` is Other; null otherwise. */
  other_division: z.string().nullable().optional(),
  round: z.enum(SUBMISSION_ROUNDS),
  created_at: z.number(),
});
export type ApiEventSongSubmission = z.infer<typeof ApiEventSongSubmissionSchema>;

/** GET /v1/event-song-submissions — also lists a linked partner's submissions of shared songs. */
export const ApiListedEventSongSubmissionSchema = ApiEventSongSubmissionSchema.extend({
  /** False for a partner's submission of a shared song: listed so it can be checked in, not withdrawn. */
  can_withdraw: z.boolean(),
});
export type ApiListedEventSongSubmission = z.infer<typeof ApiListedEventSongSubmissionSchema>;

export const createEventSongSubmissionBodySchema = z.object({
  event_id: z.string().min(1),
  song_id: z.string().min(1),
  /**
   * Overrides the song's own division for this event only. Defaults to the
   * song's. One of the event's divisions (GET /v1/events/:id/divisions); the
   * API refuses any other.
   */
  division: z.string().min(1).optional(),
  /** Required when `division` is Other: the division, typed in. */
  other_division: z.string().trim().min(1).max(DIVISION_NAME_MAX).optional(),
  /** Classic on The Open only; rejected elsewhere. Defaults to prelims_and_finals. */
  round: z.enum(SUBMISSION_ROUNDS).optional(),
  /**
   * True: when the entity's slot is taken by submissions the caller made,
   * withdraw them and enter this song in the same request. A slot held by a
   * partner's submission stays refused (ENTITY_SLOT_TAKEN).
   */
  replace: z.boolean().optional(),
});

/**
 * `error.details` of a 409 ENTITY_SLOT_TAKEN (POST /v1/event-song-submissions,
 * and an upload with submit_to_event): the submission holding the slot (the
 * oldest, when two do), and whether the caller can replace it, which they can
 * only when they submitted it.
 */
export const SlotTakenDetailsSchema = z.object({
  submission: z.object({
    id: z.string(),
    song_id: z.string(),
    song_label: z.string(),
    can_replace: z.boolean(),
  }),
});
export type SlotHolder = z.infer<typeof SlotTakenDetailsSchema>["submission"];

/**
 * Admin-facing joined row for event song submissions (cross-user).
 * Future query: event_song_submissions → songs (division + partnership) → events.
 */
export const ApiAdminEventSongSubmissionSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  event_name: z.string(),
  /** The division it is entered under: the stored override, else the song's. */
  division: z.string().nullable(),
  /** The division typed in when `division` is Other; null otherwise. */
  other_division: z.string().nullable().optional(),
  round: z.enum(SUBMISSION_ROUNDS),
  song_id: z.string(),
  /** The song owner's user id: what a staff check-in for this song sends as on_behalf_of_user_id. */
  owner_user_id: z.string(),
  song_label: z.string(),
  partnership_label: z.string(),
  /** How long the song's file plays, in ms; null until the API has read it from the file, or when it cannot. */
  duration_ms: z.number().nullish(),
  submitter_email: z.string(),
  created_at: z.number(),
});
export type ApiAdminEventSongSubmission = z.infer<typeof ApiAdminEventSongSubmissionSchema>;

/**
 * PATCH /v1/admin/event-song-submissions/:id (admin only): move the entry to
 * another division of the same event. Only this event's entry moves (its
 * per-event division); the song keeps its own. `division` is one of the
 * event's divisions (GET /v1/events/:id/divisions).
 */
export const moveEventSongSubmissionBodySchema = z.object({
  division: z.string().min(1),
  /** Required when `division` is Other: the division, typed in. */
  other_division: z.string().trim().min(1).max(DIVISION_NAME_MAX).optional(),
  /** Classic at The Open only; rejected elsewhere. Defaults to prelims_and_finals. */
  round: z.enum(SUBMISSION_ROUNDS).optional(),
});

/**
 * One entry on an event's registration list, as an admin imported it from the
 * event's own registration export (GET /v1/admin/events/:id/registrations).
 * `division` is the registration's own name for it, not one of /v1/divisions.
 */
export const ApiEventRegistrationSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  position: z.number(),
  division: z.string(),
  dancer_1: z.string(),
  dancer_2: z.string().nullable(),
  /** A submission's partnership label the admin linked this entry to by hand. */
  linked_label: z.string().nullable(),
  /** Marked as needing no submission here (handled elsewhere). */
  handled: z.boolean(),
  note: z.string().nullable(),
  /** Signed up, then withdrew from competing. */
  scratched: z.boolean(),
  /** The event's submissions it hides from the public entry list (GET /v1/events/:id/entities). */
  hidden_submission_ids: z.array(z.string()),
  created_at: z.number(),
  updated_at: z.number(),
});
export type ApiEventRegistration = z.infer<typeof ApiEventRegistrationSchema>;

/** A song on file that looks like a registration entry's, not submitted to its event. */
export const ApiSongOnFileSchema = z.object({
  song_id: z.string(),
  /** strong: names the entry's dancers exactly, either order; possible: one exactly, the other closely, in a related division. */
  match: z.enum(["strong", "possible"]),
  song_label: z.string(),
  partnership_label: z.string(),
  division: z.string().nullable(),
  season_year: z.string().nullable(),
  /** When it was added to deejaytools, epoch ms. */
  added_at: z.number(),
  same_division: z.boolean(),
  /** Other events of this event's season the song is submitted to, by name. */
  submitted_this_season: z.array(z.string()),
});
export type ApiSongOnFile = z.infer<typeof ApiSongOnFileSchema>;

/** GET /v1/admin/events/:id/registrations/songs-on-file: one entry with no music in, and its look-alike songs, best first. */
export const ApiRegistrationSongsOnFileSchema = z.object({
  registration_id: z.string(),
  candidates: z.array(ApiSongOnFileSchema),
  /** Whom a reminder email goes to: the best candidate's owner; null when their account has no email. */
  recipient: z.object({ name: z.string(), email: z.string() }).nullable(),
  /** When it was last emailed about, epoch ms; null: never. */
  reminded_at: z.number().nullable(),
  /** Whether a reminder can be sent now: a recipient, and none sent in the last 24 hours. */
  reminder_due: z.boolean(),
});
export type ApiRegistrationSongsOnFile = z.infer<typeof ApiRegistrationSongsOnFileSchema>;

/** POST /v1/admin/events/:id/registrations/reminder-emails: the entries the admin confirmed. */
export const sendReminderEmailsBodySchema = z.object({
  registration_ids: z.array(z.string().trim().min(1).max(64)).min(1).max(1000),
});

/** What a send did: people emailed, one email each, and the entries it was about. */
export const ApiReminderEmailsSchema = z.object({ emailed: z.number(), entries: z.number() });

/**
 * GET /v1/registration-reminders: one of the caller's own entries on an
 * event's registration list with no music in yet, or one that only nearly
 * names them, and the song of theirs it most likely wants (a strong match
 * only), or null when none is on file.
 */
export const ApiRegistrationReminderSchema = z.object({
  registration_id: z.string(),
  event_id: z.string(),
  event_name: z.string(),
  event_start_date: z.string(),
  /** upcoming or active: completed events are left out. */
  event_status: z.string(),
  /** The division as the registration names it. */
  division: z.string(),
  dancer_1: z.string(),
  dancer_2: z.string().nullable(),
  /**
   * exact: names one of the caller's pairs (or is linked to their label);
   * possible: one name exactly and the other closely, for them to confirm.
   */
  match: z.enum(["exact", "possible"]),
  /** The caller's partnership it matched, as their songs are labelled. */
  partnership_label: z.string(),
  /** possible only: that partnership already has a song in the event. */
  has_music: z.boolean(),
  song: ApiSongOnFileSchema.nullable(),
});
export type ApiRegistrationReminder = z.infer<typeof ApiRegistrationReminderSchema>;

/**
 * PUT /v1/admin/events/:id/registrations: the whole list, in order, and the
 * body of its preview. `fingerprint` (from the preview) refuses an import
 * onto a list that changed since (409); `split` names entries the preview
 * proposed as renamed that are to be removed and added instead.
 */
export const putEventRegistrationsBodySchema = z.object({
  entries: z
    .array(
      z.object({
        division: z.string().trim().min(1).max(200),
        dancer_1: z.string().trim().min(1).max(200),
        dancer_2: z.string().trim().max(200).optional(),
      })
    )
    .max(2000),
  fingerprint: z.string().trim().max(128).nullable().optional(),
  split: z.array(z.string().trim().min(1).max(64)).max(2000).optional(),
});

/** An entry's division and dancers in a registration import plan. */
const PlanNamesSchema = z.object({
  division: z.string(),
  dancer_1: z.string(),
  dancer_2: z.string().nullable(),
});

/**
 * POST /v1/events/:id/registrations/preview: what replacing the list would
 * do, changing nothing. Renamed entries keep their id and marks.
 */
export const ApiRegistrationPlanSchema = z.object({
  fingerprint: z.string(),
  counts: z.object({ kept: z.number(), renamed: z.number(), added: z.number(), removed: z.number() }),
  renamed: z.array(
    z.object({
      id: z.string(),
      position: z.number(),
      from: PlanNamesSchema,
      to: PlanNamesSchema,
      /** Another entry was as close a match: worth a look. */
      ambiguous: z.boolean(),
    })
  ),
  added: z.array(PlanNamesSchema.extend({ position: z.number() })),
  removed: z.array(
    PlanNamesSchema.extend({
      id: z.string(),
      linked_label: z.string().nullable(),
      handled: z.boolean(),
      scratched: z.boolean(),
      hidden_submission_count: z.number(),
    })
  ),
});
export type ApiRegistrationPlan = z.infer<typeof ApiRegistrationPlanSchema>;

/** POST /v1/events/:id/registrations: one entry added at the end of the list. */
/** POST /v1/events/:id/registrations/append: how many pasted entries were new. */
/** One event's submissions by day, counted from its start_date (day 0). */
export const ApiTimelineEventSchema = z.object({
  id: z.string(),
  name: z.string(),
  start_date: z.string(),
  end_date: z.string(),
  /** Entries on its registration list, not scratched; 0 when it has none. */
  registrations: z.number(),
  submissions: z.number(),
  /** Days with submissions, in order. */
  days: z.array(z.object({ day: z.number(), count: z.number() })),
  /** The same submissions by the day each one's song was added to deejaytools, in order. */
  song_added_days: z.array(z.object({ day: z.number(), count: z.number() })),
  /** Admins only, the event itself only: entries likely on file, by the day their song was added. */
  likely_on_file_days: z.array(z.object({ day: z.number(), count: z.number() })),
});
export type ApiTimelineEvent = z.infer<typeof ApiTimelineEventSchema>;

/** GET /v1/events/:id/submission-timeline: the event, then earlier editions of its series. */
export const ApiSubmissionTimelineSchema = z.object({
  series: z.string().nullable(),
  /** Today, in days from the event's start_date. */
  today: z.number(),
  events: z.array(ApiTimelineEventSchema),
});
export type ApiSubmissionTimeline = z.infer<typeof ApiSubmissionTimelineSchema>;

export const ApiAppendedRegistrationsSchema = z.object({
  /** Entries added at the end of the list, in the paste's order. */
  added: z.number().int(),
  /** Entries already on the list, or repeated in the paste. */
  skipped: z.number().int(),
});

export const addEventRegistrationBodySchema = z.object({
  division: z.string().trim().min(1).max(200),
  dancer_1: z.string().trim().min(1).max(200),
  dancer_2: z.string().trim().max(200).optional(),
});

/** PATCH /v1/admin/event-registrations/:id: the admin's marks; unsent fields stay. */
export const patchEventRegistrationBodySchema = z.object({
  linked_label: z.string().trim().max(200).nullable().optional(),
  handled: z.boolean().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
  /** Signed up, then withdrew from competing; unscratching unhides its submissions. */
  scratched: z.boolean().optional(),
  /** With a scratched entry: the submissions to hide from the event's public entry list. */
  hide_submission_ids: z.array(z.string().trim().min(1)).max(50).optional(),
});

/**
 * One competing entity entered in one division of an event.
 *
 * Deliberately carries no song identity — no title, filename, routine name or
 * song id. Multiple songs from the same entity in the same division collapse
 * into `song_count`: the event page shows who is entered and how much, never
 * what they are dancing to.
 */
export const ApiEventEntitySchema = z.object({
  /** Stable per-entity key from `songEntityKey` — `mp:` / `pt:` / `us:` prefixed. */
  entity_key: z.string(),
  label: z.string(),
  /** Songs this entity has submitted in this division. Always ≥ 1. */
  song_count: z.number(),
});
export type ApiEventEntity = z.infer<typeof ApiEventEntitySchema>;

/** Entities entered in one division of an event, sorted by label. */
export const ApiEventDivisionEntitiesSchema = z.object({
  /** Effective division name, or "Unspecified" when neither song nor submission set one. */
  division: z.string(),
  entities: z.array(ApiEventEntitySchema),
});
export type ApiEventDivisionEntities = z.infer<typeof ApiEventDivisionEntitiesSchema>;

// ---------------------------------------------------------------------------
// Mutation and action responses. Declared here, beside the resource shapes,
// so the web app's endpoint catalog and the API's contract tests describe
// the same payloads.
// ---------------------------------------------------------------------------

/** GET /v1/partners/:id/associations — what deleting a partner would affect. */
export const ApiPartnerAssociationsSchema = z.object({
  song_count: z.number(),
  has_active_checkin: z.boolean(),
  has_checkin_history: z.boolean(),
});
export type ApiPartnerAssociations = z.infer<typeof ApiPartnerAssociationsSchema>;

/** POST /v1/checkins — the created check-in and the queue it entered. */
export const ApiCheckinCreatedSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  divisionName: z.string(),
  initialQueue: z.enum(["priority", "non_priority"]),
});
export type ApiCheckinCreated = z.infer<typeof ApiCheckinCreatedSchema>;

/** POST /v1/admin/checkins — a test injection, with the stub pair it made. */
export const ApiTestInjectionCreatedSchema = ApiCheckinCreatedSchema.extend({
  pair: ApiLeadingPairSchema,
});
export type ApiTestInjectionCreated = z.infer<typeof ApiTestInjectionCreatedSchema>;

/** POST /v1/pairs/find-or-create. */
export const ApiPairRefSchema = z.object({ id: z.string() });
export type ApiPairRef = z.infer<typeof ApiPairRefSchema>;

/** POST /v1/songs/upload/chunk — every chunk but the last, then the last. */
export const ApiSongUploadChunkSchema = z.union([
  z.object({ received: z.literal(true), complete: z.literal(false) }),
  z.object({
    received: z.literal(true),
    complete: z.literal(true),
    song: ApiSongSchema,
    /** Only for a staff upload with submit_to_event: the song's submission to the event. */
    submission: ApiEventSongSubmissionSchema.optional(),
  }),
]);
export type ApiSongUploadChunk = z.infer<typeof ApiSongUploadChunkSchema>;

// ---------------------------------------------------------------------------
// DJ song lists (api-deejaytools ADR-0016)
// ---------------------------------------------------------------------------

/** POST /v1/events/:id/dj-songs/parse: an export or paste to read. Saves nothing. */
export const parseDjSongsBodySchema = z.object({
  text: z.string().trim().min(1).max(2_000_000),
  filename: z.string().trim().max(300).nullable().optional(),
  format: z.string().trim().max(20).nullable().optional(),
});

/** POST /v1/events/:id/dj-songs/parse: the songs read, in order, and the lines that were not. */
export const ApiParsedDjSongsSchema = z.object({
  format: z.string(),
  entries: z.array(
    z.object({
      line: z.number(),
      raw: z.string(),
      title: z.string(),
      artist: z.string(),
      remix: z.string(),
      path: z.string(),
    })
  ),
  unreadable: z.array(z.object({ line: z.number(), text: z.string(), reason: z.string() })),
  skipped: z.number(),
  notes: z.array(z.string()),
});
export type ApiParsedDjSongs = z.infer<typeof ApiParsedDjSongsSchema>;

/** Level or contest type: optional, never null (the API refuses null); blank means none. */
const djSongTag = z.string().trim().max(100).optional();

/** A contest's rounds, in order. Heats are numbered within one. */
export const DjSongRoundSchema = z.enum(["prelims", "quarterfinals", "semifinals", "finals"]);
export type DjSongRound = z.infer<typeof DjSongRoundSchema>;

/** A heat's number within its round; null for none. */
const djSongHeat = z.number().int().min(1).max(999).nullable().optional();

/** One song of an import, as the person reviewed it, and what it is for. */
export const djSongImportEntrySchema = z.object({
  division: z.string().trim().min(1).max(200).optional(),
  level: djSongTag,
  contest_type: djSongTag,
  round: DjSongRoundSchema.nullable().optional(),
  heat: djSongHeat,
  title: z.string().trim().min(1).max(300),
  artist: z.string().trim().max(300).optional(),
  remix: z.string().trim().max(200).optional(),
  raw: z.string().trim().max(4000).optional(),
  path: z.string().trim().max(1000).optional(),
});
export type DjSongImportEntry = z.infer<typeof djSongImportEntrySchema>;

/**
 * PUT /v1/events/:id/dj-songs/import and its preview: the caller's whole list
 * for each round of a division its songs name; the import's own division is for
 * songs that name none.
 */
export const importDjSongsBodySchema = z.object({
  division: z.string().trim().min(1).max(200).optional(),
  level: djSongTag,
  contest_type: djSongTag,
  entries: z.array(djSongImportEntrySchema).max(2000),
  fingerprint: z.string().trim().max(128).nullable().optional(),
  split: z.array(z.string().trim().min(1).max(64)).max(2000).optional(),
});

/** POST /v1/events/:id/dj-songs: one song added by hand. */
export const addDjSongBodySchema = z.object({
  division: z.string().trim().min(1).max(200),
  level: djSongTag,
  contest_type: djSongTag,
  round: DjSongRoundSchema.nullable().optional(),
  heat: djSongHeat,
  title: z.string().trim().min(1).max(300),
  artist: z.string().trim().max(300).optional(),
  remix: z.string().trim().max(200).optional(),
});

/** PATCH /v1/events/:id/dj-songs/:entryId: fields not sent stay; an empty level or contest type, or a null round or heat, clears it. */
export const patchDjSongBodySchema = addDjSongBodySchema.partial();

/** How sure a match between two people's songs is. */
export const DjSongMatchLevelSchema = z.enum(["exact", "likely", "possible"]);
export type DjSongMatchLevel = z.infer<typeof DjSongMatchLevelSchema>;

/**
 * GET /v1/events/:id/dj-songs/mine: one of the caller's songs, with other
 * people's songs at the event that may be the same: only their text and the
 * match level, never whose they are or their division. `own_matches` are the
 * caller's own other songs that may be the same, with what each is for.
 * `round_shared`: someone else has songs for the same division and round.
 */
export const ApiMyDjSongSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  division: z.string(),
  level: z.string().nullable(),
  contest_type: z.string().nullable(),
  round: DjSongRoundSchema.nullable(),
  heat: z.number().nullable(),
  position: z.number(),
  title: z.string(),
  artist: z.string(),
  remix: z.string(),
  matches: z.array(z.object({ level: DjSongMatchLevelSchema, text: z.string() })),
  own_matches: z.array(
    z.object({
      level: DjSongMatchLevelSchema,
      id: z.string(),
      text: z.string(),
      division: z.string(),
      round: DjSongRoundSchema.nullable(),
      heat: z.number().nullable(),
    })
  ),
  round_shared: z.boolean(),
  created_at: z.number(),
  updated_at: z.number(),
});
export type ApiMyDjSong = z.infer<typeof ApiMyDjSongSchema>;

const PlanSongSchema = z.object({
  title: z.string(),
  artist: z.string(),
  remix: z.string(),
  division: z.string(),
  round: DjSongRoundSchema.nullable(),
  heat: z.number().nullable(),
});

/** POST /v1/events/:id/dj-songs/import/preview: what an import would do, across every division it names. */
export const ApiDjSongImportPlanSchema = z.object({
  fingerprint: z.string(),
  counts: z.object({ kept: z.number(), moved: z.number(), renamed: z.number(), added: z.number(), removed: z.number() }),
  moved: z.array(
    PlanSongSchema.extend({ id: z.string(), from_round: DjSongRoundSchema.nullable(), from_heat: z.number().nullable() })
  ),
  renamed: z.array(
    z.object({ id: z.string(), position: z.number(), from: PlanSongSchema, to: PlanSongSchema, ambiguous: z.boolean() })
  ),
  added: z.array(PlanSongSchema.extend({ position: z.number() })),
  removed: z.array(PlanSongSchema.extend({ id: z.string() })),
  shared_rounds: z.array(z.object({ division: z.string(), round: DjSongRoundSchema.nullable() })),
});
export type ApiDjSongImportPlan = z.infer<typeof ApiDjSongImportPlanSchema>;

/** GET /v1/events/:id/dj-songs/round-shared: whether someone else has songs for a division and round. */
export const ApiDjSongRoundSharedSchema = z.object({ shared: z.boolean() });

/** GET /v1/events/:id/dj-songs/check: who may already have a song, as `matches` and `own_matches` of the caller's songs. */
export const ApiDjSongCheckSchema = ApiMyDjSongSchema.pick({ matches: true, own_matches: true });

/** GET /v1/events/:id/dj-songs: every list at the event, for its managers, the matches across them, and each person's own repeats. */
export const ApiEventDjSongsSchema = z.object({
  entries: z.array(
    z.object({
      id: z.string(),
      dj: z.object({ id: z.string(), name: z.string() }),
      division: z.string(),
      level: z.string().nullable(),
      contest_type: z.string().nullable(),
      round: DjSongRoundSchema.nullable(),
      heat: z.number().nullable(),
      position: z.number(),
      title: z.string(),
      artist: z.string(),
      remix: z.string(),
      updated_at: z.number(),
    })
  ),
  matches: z.array(z.object({ level: DjSongMatchLevelSchema, a: z.string(), b: z.string() })),
  own_matches: z.array(z.object({ level: DjSongMatchLevelSchema, a: z.string(), b: z.string() })),
});
export type ApiEventDjSongs = z.infer<typeof ApiEventDjSongsSchema>;

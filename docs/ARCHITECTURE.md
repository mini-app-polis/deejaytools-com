# Frontend architecture

Orientation for a developer who has never opened this codebase. The app is a Vite-powered React SPA for floor-trial check-in, song uploads, and admin/manager tooling against the DeejayTools API.

---

## 1. Stack — and deliberate absences

| Layer | Choice | Notes |
|-------|--------|-------|
| Bundler | **Vite 8** | Dev server on `:5173`; proxies `/v1` → API (`vite.config.ts`) |
| UI | **React 19** | StrictMode; Sentry error hooks on `createRoot` |
| Routing | **React Router 7** | `BrowserRouter` in `App.tsx` |
| Styling | **Tailwind CSS 4** (`@tailwindcss/vite`) | CSS variables for theme tokens; `tw-animate-css` |
| Auth | **Clerk** (`@clerk/clerk-react`) | JWT via `getToken()`; `ClerkProvider` in `main.tsx` |
| Server state | **TanStack Query** (`@tanstack/react-query`) | One `QueryClient` (`api/queryClient.ts`), provided in `main.tsx`; see §3 |
| Components | **shadcn/ui** | Radix primitives + Tailwind; config in `components.json` |
| Toasts | **sonner** | `<Toaster />` in `App.tsx` — not a shadcn toast |
| Forms | **react-hook-form** + **@hookform/resolvers** | `useForm` with a zod schema through `zodResolver` holds a form's fields and validation |
| Types | **`@/schemas`** (`src/schemas`) | API contract shapes — the app's own view of api-deejaytools' contract |
| Envelopes | **`src/api/envelope.ts`** | `{ data, meta }` / `{ error }` response typing |
| Observability | **@sentry/react** | Init in `lib/instrument.ts` before React mounts |

**What is intentionally *not* here:**

- **No Redux, Zustand, Jotai, or similar** — no store file, no slices, no selectors.

**Data fetching is on TanStack Query** ([ADR-0003](decisions/ADR-0003-shared-data-fetching-with-tanstack-query.md)). Server state is read with `useEndpointQuery` and changed with `useEndpointMutation` (`api/queries.ts`, §3), which share one cache, deduplicate requests, cancel stale responses and refetch what a mutation invalidates. `useState` stays for what the user is editing and for UI state. Every page and section reads through the query hooks, and `useAuthMe`, `useDivisions` and `useApiVersion` are queries on the same client (§5). New code uses the query hooks — `SessionsPage` is the reference.

---

## 2. Directory map

```
src/
├── api/           HTTP client hook, endpoint catalog, and the TanStack Query layer over them
├── components/    Shared UI, guards, layout, domain sections
│   ├── admin/     AdminPage's sections and their dialogs
│   ├── help/      HelpLayout, HelpSection, HelpStillStuck, helpTopics
│   ├── manager/   ManagerPage's sections (active sessions, event songs, upload for, check in for, guide)
│   ├── staff/     Per-event staff portals and their sections
│   └── ui/        shadcn primitives (+ the custom choice-group)
├── hooks/         Cross-cutting React hooks (auth profile, divisions, staff events, API version)
├── lib/           Pure helpers — no React, safe to import anywhere
├── pages/         Route-level screens (+ colocated *.test.tsx)
│   └── help/      Seven /how-it-works/* topic pages
├── contract/      Live contract suite (`pnpm test:contract`), and the catalog check against the API's OpenAPI snapshot
├── schemas/       zod schemas for API responses (`@/schemas`)
├── test/          Vitest global setup, `fx.*` fixtures, `renderWithQueryClient`
├── main.tsx       Entry: Sentry → ClerkProvider → QueryClientProvider → App
├── index.css      Tailwind + shadcn CSS variables
└── vite-env.d.ts  Vite client types (`import.meta.env`, etc.)
```

### `pages/`

One default-export component per route. Pages orchestrate fetching, local state, and composition of shared components. Tests live beside them (`FooPage.test.tsx`).

| File | Route / role |
|------|----------------|
| `App.tsx` | Route table (not a visible page) |
| `LandingPage.tsx` | `/` — marketing home, outside `Layout` |
| `FloorTrialsPage.tsx` | `/floor-trials`, `/check-in` |
| `HowItWorksPage.tsx` | `/how-it-works` — hub; legacy `#anchor` links redirect to sub-pages |
| `help/HelpFloorTrialsPage.tsx` | `/how-it-works/floor-trials` |
| `help/HelpSubmittingMusicPage.tsx` | `/how-it-works/submitting-music` |
| `help/HelpCheckingInPage.tsx` | `/how-it-works/checking-in` |
| `help/HelpTheQueuePage.tsx` | `/how-it-works/the-queue` |
| `help/HelpPartnersPage.tsx` | `/how-it-works/partners` |
| `help/HelpOnTheFloorPage.tsx` | `/how-it-works/on-the-floor` |
| `help/TroubleshootingPage.tsx` | `/how-it-works/troubleshooting` |
| `FeedbackPage.tsx` | `/feedback` |
| `AddEventPage.tsx` | `/add-event` — buying an event |
| `DevelopersPage.tsx` | `/developers` — for people who run a platform of their own: getting a developer key, sending it, what it reads |
| `legal/TermsPage.tsx`, `legal/RefundsPage.tsx`, `legal/PrivacyPage.tsx` | `/terms`, `/refunds`, `/privacy` |
| `MyContentPage.tsx` | `/my-content` |
| `MyProfilePage.tsx` | `/my-profile` |
| `SongsPage.tsx` | `/songs` (legacy) |
| `AddSongPage.tsx` | `/songs/add` |
| `EventSubmissionsPage.tsx` | `/event-submissions`, `/event-submissions/:eventId`, `/open-submissions` (redirect) |
| `SessionsPage.tsx` | `/sessions` |
| `SessionDetailPage.tsx` | `/sessions/:id` |
| `EventsPage.tsx` | `/events` |
| `EventDetailPage.tsx` | `/events/:slug` (or `/events/:id`) |
| `AdminPage.tsx` | `/admin/:section` |
| `ManagerPage.tsx` | `/manager/:section` |
| `MyEventsPage.tsx` | `/my-events` — the events the caller is on the staff of |
| `CoordinatorPortalPage.tsx` | `/events/:eventId/coordinator/:section` |
| `DjPortalPage.tsx` | `/events/:eventId/dj/:section` |
| `RoutinesPortalPage.tsx` | `/events/:eventId/routines/:section` |
| `EventManagerPortalPage.tsx` | `/events/:eventId/manage/:section` |

### `components/`

| Area | Purpose |
|------|---------|
| `SiteFooter.tsx` | The links to the legal pages and to the feedback form (Contact), at the bottom of `Layout` and the landing page |
| `LegalPage.tsx` | The shell of those pages. Their wording is the owner's: change it only with their approval, with the date it shows. `PrivacyPage` describes what the app and API store, show and send, so a change there may need one here |
| `Layout.tsx` | Shell: `NavBar`, `<Outlet />`, `SiteFooter`, `AuthSync` (signed-in only) |
| `NavBar.tsx` | Primary nav + admin/manager sub-bars; "My events" and an Event staff sub-bar for event staff |
| `AuthSync.tsx` | One-shot POST `/v1/auth/sync` after sign-in |
| `RequireAuth.tsx` | Clerk signed-in gate |
| `AdminGuard.tsx` | Requires `role === "admin"`; guards `/admin` and `/manager` (the API has no global manager role) |
| `AuthMeError.tsx` | What the guards show, with a retry, when `GET /v1/auth/me` fails |
| `QueryError.tsx` | What a page shows, with a retry, where a query's data would be when it fails (§3) |
| `MaintenancePage.tsx` | Replaces the whole app when the build has `VITE_MAINTENANCE=1` |
| `EventRoleGuard.tsx` | Requires a staff role, or one that covers it (`lib/eventRoles.ts`), on the event in `:eventId` |
| `admin/` | Admin dashboard sections that `AdminPage` renders, each owning its state, forms and queries (`AdminEventsSection` with its `AdminEventManagersDialog`, `AdminSessionsSection` with its `AdminSessionDialog`, `AdminRunsSection`, `AdminSongsSection`, `AdminRegistrationsSection`, `AdminTestCheckinSection`, `AdminUsersSection`, `AdminDevelopersSection`), and `adminShared.tsx` for the status badges and time formatting the sections share |
| `staff/` | Per-event staff portals: `StaffPortal` (shell + section tabs, and admins' "View as" switcher), `EventNextSteps` (what a new event still needs, above the manage portal's tabs until it has chosen its divisions and has sessions and staff), `portalSections.tsx` (which sections each portal has) and one component per section |
| `registrations/` | `RegistrationsPanel`: one event's registration list against its submissions (import, add, remove, link, handled, scratched), for the admin Registrations section and every staff portal's Registrations tab |
| `djSongs/` | Music Reporting (api-deejaytools ADR-0016): `DjSongsSection`, **My DJ songs**, the songs the caller plans to play at an event, a list per contest, by round and heat (`ContestPicker`: a contest type and a division, each from the usual ones or Other with a name, and an optional round and heat number; the first two together are the API's `division`, such as "Novice JnJ"): import from DJ software (a file or a paste, read by `POST /v1/events/:id/dj-songs/parse`, reviewed and fixed row by row, title and artist swappable for the whole list, unread lines listed, `ImportRowsTable`). Each row has its own contest, round and heat, so one import covers several: taken from headings in the pasted list ("Novice JnJ", "Heat 2", or with a division of the event's own, "JJ Finals - Masters"), else from where the person already has that song, else picked, for every ticked song at once or on one and filled down (which leaves a round or heat a heading gave). Then the shared plan view, before the songs are applied as the whole list of every round among them: a contest's other rounds stay, and the review says which rounds are replaced (`replacedLists`); songs edited, removed or added by hand; each song shows other DJs' matching songs as text and a match level only, never who or which division, and the person's own songs planned twice, with where. A song with either has a border, as do the matches on All DJ songs: red for a likely or certain match, yellow for a possible one (`MATCH_STYLES`). **Check a song** at the top says whether a title, with or without its artist, is already on a list at the event, before it is added (`GET /v1/events/:id/dj-songs/check`), in the same terms. A round someone else has songs for too is pointed out on the list, in the import's plan and in the form that adds a song (`GET /v1/events/:id/dj-songs/round-shared`), never who, and stops nothing. An admin has a row above it to pick one of the event's DJs or event managers and keep that person's list for them instead. `AllDjSongsSection`, **All DJ songs**, for event managers: every DJ's songs, filtered by DJ and contest, the songs more than one DJ has, the songs one DJ has planned twice, possible matches included, with who and which contest, and the rounds more than one DJ has songs for, with who. Both staff pages leave past events out unless **Show past events** is ticked. `lib/djSongs.ts` holds their plain helpers |
| `addEvent/` | Buying an event (§4): `AddEventForm`, the details and the way to Stripe's page, and `PurchaseStatus`, how a purchase stands on the way back |
| `TimezoneOptions.tsx` | An event's timezones as a `<select>`'s options, for the admin Events page and `AddEventForm`; a zone not in the list is kept |
| `import/` | `ReconcilePlanView`: what re-importing a whole list will do (unchanged, renamed, added, removed), with renames that can be turned into a remove and an add; shared by every import that reconciles against the stored list |
| `SongUploadForm.tsx` | Chunked upload form (self + managed variants) |
| `SongUploadedDialog.tsx`, `SubmitToEvents.tsx` | After an own upload: the audio check, then a Submit for each event open for submissions (§ After an own upload) |
| `SpecialUploadForm.tsx` | Portal-specific upload (Teams/Cabaret/etc.) |
| `SessionInfoHeader.tsx` | Session title + metadata block |
| `SongWaveform.tsx` | A song's waveform on its card and after upload, display only: blue bars against full scale (top and bottom edges 0 dBFS, never scaled to the loudest), the RMS level solid inside a lighter peak bar (the peaks alone for a song without `waveform_rms`); it measures its width (`ResizeObserver`) and merges the stored points to about one bar per 2.5 px (`lib/waveform.ts`: peak the loudest, RMS the root mean square) |
| `dancer/NoEventSongNotice.tsx` | The red notice that a signed-in dancer has nothing submitted to an event (theirs or a linked partner's shared song, from `eventSongSubmissions.list` with the event's id), linking to `/event-submissions/:eventId`; on the event page and its session pages, nothing while the list loads or fails |
| `dancer/WithdrawCheckinDialog.tsx` | The one withdraw confirm (**Withdraw from queue?**) for a dancer's own check-in, on My Content's Check-ins and the session page; withdrawing (`checkins.withdraw`) refreshes the same reads a check-in does (`queue.active`, `queue.waiting`, `sessions.get`, `checkins.mine`) |
| `session/SessionCheckinAction.tsx`, `session/SessionQueues.tsx` | The session page's check-in button with the caller's place in line (Withdraw beside each entry they may withdraw, in the top copy), and its queues, the caller's own rows highlighted with Withdraw, or a line that their partner checked them in (`checkins.mine`'s `canWithdraw`) |
| `dancer/YourEventSongs.tsx` | The event page's **Your songs**: the same list (one fetch, shared with the notice), grouped by each submission's effective division in the event's order (`submissionsByDivision` in `lib/eventSubmission.ts`, with `useEventDivisions`), Other's typed division and any round other than both shown, a partner's shared song marked as theirs, and **Add another song** to `/event-submissions/:eventId`. Read only; signed in with at least one submission only |
| `SessionFormDialog.tsx` | The one create / edit session dialog (shared Radix dialog), for the admin Sessions page (`AdminSessionDialog`, with the event picker) and the staff portal's Sessions section (event fixed); saving refreshes `sessions.list`, `sessions.get` and `events.get` |
| `SessionStatusControl.tsx` | A session's status select with an explicit Apply, and a confirm before cancelling; admin Sessions page and staff portal |
| `DeveloperAccessSection.tsx`, `DeveloperKeys.tsx` | My Profile: asking for developer access, and an approved account's keys. A key just made is held in the dialog's state only and goes through `call()`, not a mutation, so the query client never keeps it |
| `PartnersSection.tsx`, `TeamsSection.tsx`, `ManagedPartnershipsSection.tsx` | Profile / partnership UI |
| `help/HelpLayout.tsx` | Shared shell for help sub-pages (hash scroll, prev/next) |
| `help/HelpSection.tsx` | Section + subheading primitives with `scroll-mt-24` anchors |
| `help/helpTopics.ts` | `HELP_TOPICS` (hub grid + nav order) and `LEGACY_HASH_REDIRECTS` (old `/how-it-works#…` → sub-page + hash) |
| `manager/ManagerActiveSessionsSection.tsx`, `ManagerEventSongsSection.tsx`, `ManagerUploadForSection.tsx`, `ManagerCheckinForSection.tsx` | `ManagerPage`'s sections; each renders its own `<TabsContent>` and stays mounted |
| `manager/FirstStepsGuide.tsx`, `manager/ManagerGuideSection.tsx` | Setting up a new event, and the floor-trial ops guide; both rendered by `GuidePage` at `/guide`, the first at `#first-steps` (`lib/guideLinks.ts`) |
| `ui/` | shadcn primitives (see §7) |

### `hooks/`

| File | Purpose |
|------|---------|
| `useAuthMe.ts` | Reads the caller's `/v1/auth/me` record from the query cache, keyed by Clerk user id; exposes `me`, `loading`, `error`, `reload`, `isAdmin`, `eventRoles`. `useAuthMeQuery` is the raw query underneath (§5) |
| `useEventOffer.ts` | The price of an event from the public `GET /v1/event-purchases/offer`, or null while none can be bought; every link to `/add-event` shows only with a price |
| `useDivisions.ts` | Reads the competition divisions from the public `GET /v1/divisions` as a query, once per page load and shared by every caller; works before sign-in |
| `useEventDivisions.ts` | Reads the divisions one event runs from the public `GET /v1/events/:id/divisions` (api-deejaytools ADR-0018); without an event, the shared list from `useDivisions` |
| `useStaffEvents.ts` | Joins `eventRoles` to the shared events list query: each staff event once per portal it opens (`portalRolesOn`: the DJ's and Routines' side by side, the event manager's alone); a failed list keeps the portals and returns `error` |
| `useLiveQueues.ts` | A session's three staff queues, polled every 8 s (§9), with `updatedAt`, `refreshFailed` and a manual `refresh` |
| `useDebouncedValue.ts` | A value once it has stopped changing for a delay — feeds search boxes into query params |
| `useApiVersion.ts` | Fetches the API's public `GET /version` once per page load as a query (shown in the nav) |

### `lib/` modules

| Module | One-line purpose |
|--------|------------------|
| `authSyncStatus.ts` | Whether this tab's `POST /v1/auth/sync` has settled; `useAuthMe` waits on it after `USER_NOT_SYNCED` |
| `chronoSort.ts` | Bucketed chronological sort for sessions/events (active → upcoming → past) |
| `chunkedSongUpload.ts` | Chunked POST to `/v1/songs/upload/chunk` (or the FX pool's `/v1/fx/songs/upload/chunk`, or an event's own FX upload with `params`) with per-chunk timeouts, retries and resume |
| `clickable.ts` | Shared Tailwind class strings for clickable cards, table rows and the link in a clickable row |
| `env.ts` | `isProdHost()` — true on `deejaytools.com` / `www.deejaytools.com` |
| `developerAccess.ts` | Developer access: the key limit, the request limit, status labels, and how a key's last use reads |
| `eventDates.ts` | Parses and formats an event's calendar dates as local dates |
| `eventRoles.ts` | Per-event staff role ranking, labels and portal paths |
| `fxMusic.ts` | FX pool helpers: sizes, grouping by category and sub-category ("Walk-on › Judge"), the category tree and its choices, pool songs not yet on an event |
| `formFields.ts` | `FIELD_INPUT_CLASS` / `FIELD_LABEL_CLASS`, the classes every hand-built form field shares |
| `floorTrials.ts` | Buckets sessions into active / upcoming / completed / cancelled and formats the counts |
| `instrument.ts` | Sentry browser init (no-op without `SENTRY_DSN_DEEJAYTOOLS`) |
| `logger.ts` | Structured console logger; `error` also forwards to Sentry |
| `money.ts` | An amount in cents as a price (`$99`) |
| `personSearch.ts` | Minimum length, debounce and labels for the event people search |
| `seasonYear.ts` | Default season year from a date (seasons roll over on October 1) |
| `sessionForm.ts` | The session form's schema (one rule set for admin and staff), its starting values and the API payload built from it: every division the event runs, each with its state (priority, standard or not eligible; standard when not set) |
| `sessionDivisions.ts` | A session's division states: their labels, a division's state, the divisions in a state, and why a not-eligible division's dancers cannot check in (in the API's words) |
| `sessionFormat.ts` | Session title and time formatting with optional IANA timezone |
| `songLabel.ts` | A song's display label and version |
| `waveform.ts` | A stored waveform merged to the bars a width shows: bars per width, peak as the max and RMS as the root mean square of each run of points |
| `songLength.ts` | A song's length as `m:ss` (`h:mm:ss` from an hour on), or null when the API has not read it |
| `eventSubmission.ts` | Submitting a song to an event: which events take songs, the entry filled in from the song, what must be asked, the request body, refusals in a dancer's words |
| `submittableSongs.ts` | Which of a user's songs may be submitted to an event |
| `utils.ts` | `cn()` — `twMerge(clsx(...))` for class merging |
| `zonedTime.ts` | Wall-clock ↔ epoch conversions in an IANA timezone (session editor) |

### Config files (repo root)

| File | Role |
|------|------|
| `components.json` | shadcn generator config + path aliases |
| `vite.config.ts` | `@/` alias, API proxy, `VITE_APP_VERSION` injection, bundle chunk groups (below) |
| `vitest.config.ts` | Test runner; default `node` env, jsdom opt-in per file |
| `vitest.contract.config.ts` | Live contract suite (`pnpm test:contract`) — see §3 |
| `playwright.config.ts` | End-to-end suite (`pnpm test:e2e`, `e2e/`) against a deployed dev site |

### Bundle chunks

`build.rolldownOptions.output.codeSplitting.groups` in `vite.config.ts` splits the libraries out of the main chunk: `react` (React, React DOM, React Router), `clerk` (Clerk and its `swr`), `sentry`, and `vendor` for every other `node_modules` package. The main `index` chunk is then the app's own code. The admin, manager, per-event staff, Add your event, developer and legal pages are lazy routes in `App.tsx` with chunks of their own; every other page is in the main chunk. The goal is that no chunk the public pages load passes Vite's 500 kB warning — when one does, the build prints the warning; add a group or make a route lazy rather than raising `chunkSizeWarningLimit`.

Measure with a Clerk publishable key set (any `pk_test_…`, as CI does): without one `main.tsx` throws before rendering, the bundler drops the app as unreachable, and the reported sizes are not the real bundle's.

---

## 3. API client (`api/client.ts`)

### `useApiClient()`

A React hook that returns a stable object of HTTP helpers: `get`, `post`, `postForm`, `patch`, `put`, `del`. Must be called inside a component (it uses Clerk's `useAuth()`).

Pages never pass it a path directly; they go through the endpoint catalog (below):

```ts
const api = useApiClient();
const sessions = await call(api, endpoints.sessions.list, { params: { eventId } });
await call(api, endpoints.partners.create, { body: { first_name, last_name, partner_role } });
```

Base URL: `import.meta.env.VITE_API_URL`, injected at build from `DEEJAYTOOLS_API` (production branch) or `DEEJAYTOOLS_API_DEV` (empty string → same-origin via Vite proxy).

### `withAuth()`

Every request runs through an internal `withAuth()` that:

1. Calls Clerk `getToken()`, unless the request is anonymous (below)
2. Sets `Accept: application/json`
3. Adds `Authorization: Bearer <token>` when a token exists

`get(path, { anonymous: true })` sends no token, signed in or not. `call()` asks for that on every `public` endpoint, so public reads reach the API the same for everyone and can be served from a shared cache. A view whose answer depends on who is asking passes `withToken: true` to `useEndpointQuery` (cached under a separate `"signed-in"` scope of the same key, so invalidating the endpoint covers both): the admin and event-staff session lists do, because the API answers `GET /v1/sessions` fresh for admins and event staff who send a token.

There is no refresh logic here — Clerk owns session lifetime.

### `parseEnvelope()`

Responses are JSON envelopes, typed in `src/api/envelope.ts`:

- Success: `{ data: T, meta: { version: "v1", count?, total? } }` → returns `data`. `SuccessMetaSchema` accepts `meta` with or without `count` and `total`; the live contract suite checks every success's `meta` against it
- Error: `{ error: { code, message, … } }` → throws an `ApiError` (status and code attached) whose message is the client's friendly text for that code, or the server's `message`
- 5xx without an error envelope → `ApiError` with a "server unavailable" message
- 2xx the client cannot read → `ApiError` saying so
- Any other non-JSON failure → `ApiError` `Request failed: <status>`

`del()` returns `undefined` for a `204`.

**Sentry:** before throwing, the client calls `Sentry.captureException` with URL and status for a 5xx or an unreadable 2xx. **4xx are not sent to Sentry** — validation, auth, and not-found are expected user-facing failures, often caught and shown as toasts.

### Queries and mutations (`api/queries.ts`, `api/queryKeys.ts`, `api/queryClient.ts`)

Server state goes through TanStack Query (ADR-0003), and every request still goes through `call()`:

```ts
const { data, error, isLoading, refetch } = useEndpointQuery(endpoints.sessions.list, { params: { eventId } });
const create = useEndpointMutation(endpoints.sessions.create, { invalidates: [endpoints.sessions.list] });
create.mutate({ body: { … } }, { onError: (e) => toast.error(e.message) });
```

- **`useEndpointQuery(ep, { params, ...options })`** reads a GET endpoint. Params are required exactly when `call()` requires them; any other `useQuery` option (`enabled`, `refetchInterval`, `staleTime`, …) passes through. Pages never write a `queryKey` or `queryFn`.
- **`useEndpointMutation(ep, { invalidates, ...options })`** sends `{ params, body }` through `call()`. On success it invalidates every query of each endpoint in `invalidates`, whatever its params, then runs the caller's `onSuccess`.
- **Keys** come only from `queryKey(ep, params?, scope?)`: `[ep.id]`, or `[ep.id, params]` (e.g. `["sessions.list", { eventId: "e1" }]`). `scope` names whose answer it is, for a read that differs per signed-in user, and goes right after the id: `["auth.me", userId]`. TanStack matches keys by prefix, so `queryKey(ep)` covers every variant and every scope.
- **The client** (`queryClient.ts`) is created once and provided in `main.tsx` inside `ClerkProvider`, so every route and guard shares it. Defaults: no retry for an `ApiError` with a 4xx status or a `ContractViolation` (both answer the same way again); a bounded retry for network errors and 5xx (`shouldRetry`); a short `staleTime` so screens reading the same list share one request.
- **Errors are shown, not swallowed.** Render a query's `error` where its data would be — `components/QueryError.tsx` gives the inline message and a "Try again" that calls `refetch` — so a failed load never reads as an empty list. Mutation failures keep using a toast. `isLoading` is true only with no data yet, so a background refetch never brings the skeleton back.

### Call sites that bypass the client

Four places use raw `fetch` instead of `useApiClient()`:

| Location | Why |
|----------|-----|
| **`AuthSync.tsx`** | Runs as a side-effect component; uses raw `fetch` with an explicit token from `getToken()` for its fire-and-forget sync POST. Failures are logged, not surfaced to UI, except an email already linked to another sign-in, which shows a toast. |
| **`lib/chunkedSongUpload.ts`** | Not a React hook — receives `getToken` as a callback. Builds `FormData` per chunk, implements its own retry/backoff, and must re-fetch a fresh token on each attempt. Cannot call `useApiClient()`. |
| **`FeedbackPage.tsx`** | **Unauthenticated** endpoint — no Clerk token. Submits JSON to `POST /v1/feedback` for anonymous bug reports. |
| **`hooks/useApiVersion.ts`** | `GET /version` is public, unversioned and not in the envelope. It is in the catalog as `meta.version`, declared `envelope: false`, and called through `call()` with `bareJsonTransport` (`api/bareTransport.ts`), which returns the body without unwrapping `{data}`. |

For any new authenticated JSON call, use `useApiClient()`. Only bypass it when you have one of the reasons above. `AuthSync`, the chunk uploader and `FeedbackPage` still take their path from the catalog and validate the response with `checkEndpoint()`; `useApiVersion` validates through `call()`.

### Endpoint catalog (`api/endpoints.ts`) and response validation (`api/contract.ts`)

Every API call the app makes is declared once in `endpoints.ts`: method, access (`public` / `user` / `admin` / `event-staff`), path builder, and the zod schema the response must satisfy. `call(api, endpoints.x.y, { params, body })` builds the path, sends the request and validates the response; no `/v1/` path appears anywhere else in `src/`. Endpoints declared `envelope: false` (the unversioned `GET /version`) answer with a bare body and are called through `bareJsonTransport` instead of the API client.

A response that fails its schema is a contract violation. In dev and tests it throws `ContractViolation`; in production it is reported to Sentry (tagged `contract_endpoint`) and the raw data is used, so harmless drift never breaks a page but never goes unnoticed. Unit-test API mocks are built with the `fx.*` factories in `src/test/fixtures.ts`, which parse through the same schemas.

The live contract suite (`src/contract`, `pnpm test:contract`, `.github/workflows/live-suites.yml`) walks the catalog against the development API with a real Clerk session and fails on any endpoint that is neither exercised nor explicitly skipped. See [ADR-0002](decisions/ADR-0002-api-contract.md). This repository owns the API's live contract suite.

Before anything is deployed, the catalog is also checked against api-deejaytools' committed OpenAPI document. `src/contract/api-deejaytools.openapi.json` is a copy of that repository's `docs/openapi.json`; `src/contract/apiSnapshot.test.ts` (run by `pnpm test`, so in every pull request, with no network) uses `openapiCheck.ts` to confirm that every endpoint's route and method exist, that every documented success response satisfies the endpoint's schema (required fields present, types the app accepts, null only where it allows null) with a `meta` that `SuccessMetaSchema` accepts, and that a declared request body fits the route's. It is lenient where the document cannot tell: a loosely typed API field, or a plain string the app narrows to an enum, is not reported.

The flow when the API changes:

1. api-deejaytools regenerates and commits `docs/openapi.json` with the change (its unit tests fail while the snapshot is stale).
2. Its CI runs this repository's `apiSnapshot.test.ts` from `dev` with the new document in place of the copy, so a change that would break this app fails in the API's pull request, before it merges.
3. Once it is on the API's `dev`, `pnpm openapi:sync` here refreshes the copy (from the API's `dev` branch by default; a branch, tag or commit, or a local file, may be named). Commit it with any change here that relies on it.
4. The API reaches production before the web app does: a production build runs the same check against the document the production API serves, and fails if anything is missing ([DEPLOYMENT.md](DEPLOYMENT.md#production-api-check)).

---

## 4. Routing and guards

Defined in `pages/App.tsx`. Pattern: public landing **outside** `Layout`; everything else **inside** `Layout` (nav + main column).

### Route table

| Path | Guard | Page | Notes |
|------|-------|------|-------|
| `/` | — | `LandingPage` | **Outside `Layout`** — no `NavBar`, no `AuthSync` |
| `/floor-trials` | — | `FloorTrialsPage` | Public. Three sections, always shown: **Active** (check-in open or running), **Soon** (not started, at an event on now) and **Scheduled** (not started, at an event to come) |
| `/check-in` | — | `FloorTrialsPage` | Legacy alias |
| `/how-it-works` | — | `HowItWorksPage` | Public hub; legacy `#anchor` links redirect to sub-pages |
| `/how-it-works/floor-trials` | — | `HelpFloorTrialsPage` | Public guide topic |
| `/how-it-works/submitting-music` | — | `HelpSubmittingMusicPage` | Public guide topic |
| `/how-it-works/checking-in` | — | `HelpCheckingInPage` | Public guide topic |
| `/how-it-works/the-queue` | — | `HelpTheQueuePage` | Public guide topic |
| `/how-it-works/partners` | — | `HelpPartnersPage` | Public guide topic (help content, not partner CRUD) |
| `/how-it-works/on-the-floor` | — | `HelpOnTheFloorPage` | Public guide topic |
| `/how-it-works/troubleshooting` | — | `TroubleshootingPage` | Public error-message lookup |
| `/feedback` | — | `FeedbackPage` | Public contact form |
| `/terms`, `/refunds`, `/privacy` | — | `TermsPage`, `RefundsPage`, `PrivacyPage` | Public; linked from the footer, and the first two from the Add your event form |
| `/developers` | — | `DevelopersPage` | Public; linked from the footer and My Profile |
| `/add-event` | — | `AddEventPage` | Public; asks for sign-in before its form. Stripe returns buyers here (below) |
| `/my-content` | `RequireAuth` | `MyContentPage` | |
| `/my-profile` | `RequireAuth` | `MyProfilePage` | |
| `/songs` | `RequireAuth` | `SongsPage` | Legacy |
| `/songs/add` | `RequireAuth` | `AddSongPage` | |
| `/event-submissions` | `RequireAuth` | `EventSubmissionsPage` | Event picker; choosing one opens its page |
| `/event-submissions/:eventId` | `RequireAuth` | `EventSubmissionsPage` | Submit and remove songs for one event: song, division override, and round (Classic at The Open only) |
| `/open-submissions` | `RequireAuth` | `OpenSubmissionsRedirect` | Old link: forwards to The Open's event page, or the picker |
| `/sessions` | `RequireAuth` | `SessionsPage` | |
| `/sessions/:id` | — | `SessionDetailPage` | Public read; check-in and withdraw UI and the no-song notice hidden when signed out |
| `/events` | — | `EventsPage` | Public; lists active + upcoming only |
| `/events/:slug` | — | `EventDetailPage` | Public read; entity roster, the no-song notice and Your songs hidden when signed out. `:slug` is the event's name and start year (`lib/eventSlug.ts`); an id still opens it and is replaced by the slug |
| `/guide` | signed in | `GuidePage` | Floor-trial operations guide, linked from the Event staff bar; `/manager/guide` redirects here |
| `/admin` | — | `<Navigate to="/admin/events">` | |
| `/admin/:section` | `AdminGuard` | `AdminPage` | |
| `/manager` | — | `<Navigate to="/manager/active-sessions">` | |
| `/manager/:section` | `AdminGuard` | `ManagerPage` | |
| `/my-events` | `RequireAuth` | `MyEventsPage` | The caller's staff events, each linking to its portal |
| `/fx` | `RequireAuth` (the page sends anyone with no staff role and not an admin home) | `FxPoolPage` | The shared FX pool (api-deejaytools ADR-0015): browse by category (a category's filter takes in its sub-categories); any event's managers and admins upload (chunked, as routines) and change what they added; admins keep the categories and their sub-categories (`components/FxCategoriesCard.tsx`, shared with the event's own categories). Linked from the Event staff and Admin bars |
| `/events/:eventId/coordinator`, `/events/:eventId/coordinator/:section` | `EventRoleGuard` (coordinator) | `CoordinatorPortalPage` | Bare path lands on the first section |
| `/events/:eventId/dj`, `/events/:eventId/dj/:section` | `EventRoleGuard` (dj) | `DjPortalPage` | Bare path lands on the first section |
| `/events/:eventId/routines`, `/events/:eventId/routines/:section` | `EventRoleGuard` (routines) | `RoutinesPortalPage` | Bare path lands on the first section |
| `/events/:eventId/manage`, `/events/:eventId/manage/:section` | `EventRoleGuard` (event-manager) | `EventManagerPortalPage` | Bare path lands on the first section |

### Guards (behavior)

- **`RequireAuth`** — `<SignedOut>` → redirect `/`. No role check. The redirect carries the page asked for in its history state (`lib/signInReturn.ts`), and the nav bar's **Sign in** returns there, so a shared link works for someone signed out. `AdminGuard` and `EventRoleGuard` do the same.
- **`AdminGuard`** — waits for `useAuthMe().loading`, then requires `isAdmin && me`; else redirect `/`. Shows skeleton while loading, and `AuthMeError` (with a retry) when the record failed to load. It guards the manager area too, which is admin-only: the API's global roles are `user` and `admin`, and staff roles are per event.
- **`EventRoleGuard`** — same loading and error pattern; requires the role it names, or one that covers it, in `eventRoles`. The roles are not a ladder: the event manager covers every role, every role covers the coordinator, and the DJ and Routines cover only themselves (`lib/eventRoles.ts`) for the `:eventId` in the URL. An admin passes every portal guard, to view any event as each role would: the portal header shows admins a "View as" switcher between the portals, and the event page links to them. The API still answers an admin as an admin, so the screens hide admin-only fields (a registration's note) by the portal's role, not the caller's. The API checks every portal call again against the same event.

### Per-event staff portals

The header has up to four bars: the **Main** bar, the same for everyone; the **Event staff** bar, for anyone with a staff role on any event (**User** and the roles held, then, once a role is picked, **My events**, the topics — **Floor Trials** with that role's staff pages from `lib/staffPages.ts` but **Music** (for coordinators, Routines and event managers: `FLOOR_TRIALS_TOPIC_ROLES`, not DJs), **FX** with the **FX pool** and the event's **Music**, and **Music Reporting** with **My DJ songs** (DJs and event managers) and **All DJ songs** (event managers); a topic with no pages for the role is left out — and **Guide**. So a DJ has FX and Music Reporting, Routines has Floor Trials and FX, and someone who is both picks either role. A topic opens its pages in a second bar under it, the current page's topic open on arrival and none on a page in no topic, such as My events (`components/NavTopicMenu.tsx`; in the phone menu a topic opens its pages in place): the pick is kept in the browser (localStorage); staff open on **User**, which shows no staff pages, and an admin holding a role opens on the last of them in the site's order); and the **Admin** bar, admins only, in place of the Event staff bar: the same topics and second bar, styled the same, with **Admin** as its role and My events greyed out (an admin reaches every event from its pages), every `/admin/*` and `/manager/*` page under **Floor Trials** but the site-wide **Users** and **Songs** under a topic of their own, **Admin**, and **Guide**. Admin-only controls live in the admin rows, never in a page's own content. The second bar wraps rather than hiding pages off the edge. On top, the **View as** row, for admins only, always first in the header (on phones too, and in the same place whether or not a view is on), lets an admin view the whole site as one of the staff roles, or as **User** (a signed-in user with no staff role), or go back with **Admin**; it turns amber while a view is on. No event is picked there: a staff role is held on every event, and each staff page picks its event, as the admin pages do. The choice is kept for the browser tab (`lib/viewAs.ts`, sessionStorage) and applied in `useAuthMe`, which then reports that person's `isAdmin` and `eventRoles` (with `realIsAdmin` and `viewAs` alongside), so every bar, guard and page shows what they would: no Admin bar, their Event staff bar, admin pages turned away. Starting or switching lands on the page that role would see in place of the current one (`lib/adminViewAs.ts`: an admin page's staff page, a staff page or portal section the role has, else the role's first staff page or its portal; a user, the events list). Only what the app shows changes: the API still answers as the admin, so screens that hide an admin-only field (a registration's note) hide it by role, not by caller.

The **staff pages** (`/staff/:section`, `pages/StaffSectionPage.tsx`) are one page per portal section, linked from the Event staff bar. Each picks one of the caller's events, as an admin page does: those where a role held has that section (an admin: every event), opening on the one in `?event=`, else the soonest; the event shown is always written into the URL, by its slug (see *Selections in the URL*). A link to an event the caller may not open there says so rather than quietly showing another. They render the same section components as the portals. A person granted a staff role on an event (`event_roles` on `GET /v1/auth/me`) also reaches the portal of each role they hold there from My events, but a role another one held there covers (the event manager's covers every other; the DJ's and Routines' are separate, so someone who is both has both). Each portal shows only its event and calls only event-scoped routes, never `/v1/admin/*`:

- **Coordinator** — the event's submissions (`GET /v1/events/:id/song-submissions`), filterable by division. Read-only.
- **DJ** — plays the music: **Music**, **My DJ songs**, and the registration list and submissions to read. No floor-trial section, and nothing that calls the queue or runs routes, which the DJ role does not hold.
- **Routines** — runs the floor trials: live queue, the event's sessions and registration list to read, run history (always filtered to the event), check in and upload for a dancer (uploads send `event_id`), submissions, and **Music**: where to find the event's Drive folder, then the event's **FX music** (`GET /v1/events/:id/fx`): the pool songs added to it and those uploaded for it only, by category, in compact rows (where each came from and who added it shown only to those who change the list), with a link to the whole `FX/` folder (`GET /v1/events/:id/drive-folder/fx`, behind `deejaytools.drive-folder.read`: for DJs, Routines, event managers and admins, whom the folder is shared with), each linking to its folder under `FX/` in the event's Drive folder, tagged genre `_FX_`. Routines changes neither sessions nor registrations.
- **Event manager** — the DJ and Routines sections and **All DJ songs**, with adding pool songs to the event's FX music, uploading FX for the event only (`components/FxUploadForm.tsx`, shared with the pool page; never in the pool, deleted when removed from the event), keeping the event's own FX categories and sub-categories for those uploads (`components/FxCategoriesCard.tsx`) and removing them, plus changing the event's sessions (create, edit, status, divisions, delete; a status change takes an explicit Apply and cancelling asks first, through `SessionStatusControl`, which the admin Sessions section shares) and its registration list, editing and deleting the event, choosing its divisions and adding its own (`EventDivisionsSection`, ADR-0018 in api-deejaytools), and its staff list, with grant and revoke for coordinator, DJ and Routines (`/v1/events/:id/staff`). Granting event manager and creating events stay with admins: the admin Events section's **Managers** dialog (`admin/AdminEventManagersDialog.tsx`) grants and revokes `event-manager` through the same staff routes, picking from every user.

The section list for each portal is in `components/staff/portalSections.tsx`; a section's slug is its URL (`/events/:eventId/dj/queue`). Check in for, upload for and staff grant pick the person with `components/staff/PersonPicker.tsx`, which searches `GET /v1/events/:id/people?q=` (two characters or more, debounced). It finds only people already connected to the event (a submission, a check-in or queue entry in one of its sessions, or a staff grant), so granting staff to someone new to the event, or uploading for a dancer with no link to it yet, needs an admin.

### Buying an event

`/add-event` (api-deejaytools ADR-0017) says what an event gets and costs, takes its details, and sends the buyer to Stripe's payment page. `GET /v1/event-purchases/offer` decides whether anything is on sale; without a price there is no form, and no link to the page on `/` or `/events`.

Stripe sends the buyer back with `?purchase=<id>`, and `&cancelled=1` when they turned back. **The address proves nothing about the payment.** `PurchaseStatus` shows what `GET /v1/event-purchases/:id` says, asking again while it is `pending` (§9). Once it is `paid` it refetches `auth.me` and the events list, so My events and the manage page know the new role without signing in again, and only then links to the event.

Nothing entered is kept in the browser: the unpaid purchase holds it. Its details fill the form in, and sending them unchanged leads back to the same payment page.

### Admin / manager sections — keeping URL, tabs, and nav in sync

Sections are **URL-driven**, not hidden client-side tab state.

**Admin** (`AdminPage.tsx`):

```ts
export const ADMIN_SECTIONS = [
  "events", "sessions", "songs", "registrations", "users", "runs", "test-checkin",
] as const;
```

**Manager** (`ManagerPage.tsx`):

```ts
export const MANAGER_SECTIONS = [
  "active-sessions", "event-songs", "upload-for", "checkin-for", "guide",
] as const;
```

`ManagerPage` is a shell: each section is a component in `components/manager/` (`ManagerActiveSessionsSection`, `ManagerEventSongsSection`, `ManagerUploadForSection`, `ManagerCheckinForSection`) that renders its own `<TabsContent>` and stays mounted, so its state holds across a section switch. The page keeps the active-sessions session id itself, because the live queue inside unmounts on a switch. `active-sessions` renders the staff `LiveQueueSection` over today's sessions across all events, and check-in-for and upload-for pick the person with `PersonPicker` searching every user (admins only reach this page). The floor-trial ops guide (`ManagerGuideSection`) is not a manager section: it is `/guide` (`GuidePage`), linked last in the Event staff bar for every staff role and in the Admin bar; `/manager/guide` redirects there. The bare `/manager` redirect lands on `active-sessions`.

Each page reads `:section` from `useParams`, validates against its `*_SECTIONS` array, and falls back to a default (`events` / `active-sessions`) when the slug is missing or unknown — so `/admin/foo` shows the default section instead of a blank screen.

**Registrations** (`/admin/registrations`): an event's registration list, pasted in from the event's own export (`PUT /v1/admin/events/:id/registrations`), against the event's submissions, so an admin sees who is still missing music. Optional per event. `lib/eventRegistrations.ts` parses the paste, maps the registration's division names onto deejaytools' divisions, and matches entries to submissions by name: all the entry's names, exactly (case, accents, punctuation and spacing aside), in its division cover it; names that are almost the same (a typo, a shortened first name), or an exact match in another division, show as **Possible match**; one shared name is never a match, and Classic at The Open is checked for both rounds. An entry can be linked to a submission's partnership by hand, marked handled elsewhere, or scratched (signed up, then withdrew from competing), with a note (`PATCH /v1/admin/event-registrations/:id`); those marks survive a re-import. With a list in place, the import adds by default (`POST /v1/events/:id/registrations/append`): only the pasted entries not already on the list are added, at its end, and the rest of the list is left as it is. **Replace list** is reviewed before it is applied: **Review changes** asks the API for the reconcile plan (`POST /v1/events/:id/registrations/preview`) and shows it in `import/ReconcilePlanView.tsx`, the shared plan view: entries unchanged, renamed (a corrected or swapped name, which keeps the entry's link, marks and note), added, and removed with the marks that go with them. **Not the same** turns a proposed rename into a remove and an add (the plan is asked for again with `split`), and **Apply changes** sends the import with the plan's `fingerprint`; if the list changed since the review, the API answers 409 and the dialog shows the plan as it is now. Scratching keeps the entry's songs submitted to the event but sends the ids of the submissions matched to it as `hide_submission_ids`, which the API leaves out of the event page's entry list (`GET /v1/events/:id/entities`). Submissions no entry accounts for are listed as **Submitted but not on the list**. On this admin page only (never a staff portal, so never an admin viewing as a staff role), a **Missing** or **Possible match** entry that looks like it already has a song in deejaytools, not submitted to this event, is marked **Likely has music on file** (the same names, or one the same and the other a near spelling in a related division; one shared name is never enough), with the candidate songs and the other events of the season they went to (`GET /v1/admin/events/:id/registrations/songs-on-file`, read only), so the admin can ask for a specific song; the summary line counts them (**N likely on file**). **Send reminders** emails those dancers to submit it: a dialog lists who gets one (the owner of each entry's best candidate song, once however many entries they have), and nothing is sent until the admin confirms (`POST /v1/admin/events/:id/registrations/reminder-emails`). Each entry then shows when it was last reminded, and is left out of another send for 24 hours. On the event page (`EventDetailPage`), admins and that event's staff see, for each division and for the event, the entries submitted, the total on the registration list (less those scratched), the percent complete (submitted or handled, of that total), then the missing and possible counts; the Entered list counts entries only, never songs. Inside each division they also see every registered entry still without music, by name, among the entered competitors, marked **Missing music**, **Possible match**, or (Classic at The Open) the round still to come on the entered row. Admins (not an admin viewing as a staff role) also see a **Likely on file** badge on those that likely have a song on file, and a likely-on-file count beside the missing and possible counts, per division and for the event. Everyone else sees only who has entered. The event's name, dates and status stay in a bar that sticks under the site header (NavBar keeps its height in `--app-header-height`), and **Expand all** / **Collapse all** open or close every division.

**Run History** (`/admin/runs`): event and session card-button grids (defaults to **All events** / **All sessions**), **Show future events** toggle (off by default), division and partnership summary chips (client-side AND filters), and a flat newest-first run list grouped by `entity_key` on the backend.

Radix `<Tabs value={section}>` wraps the content panes; there is **no tab strip** in the page body. Navigation is the **NavBar sub-bars** (`SUPERUSER_ITEMS` / `MANAGER_ITEMS`), whose `to` paths match the section slugs exactly (`/admin/events`, `/manager/active-sessions`, etc.).

### Selections in the URL

What a page has selected — the event, a session, a filter — is kept in the query string, so the address bar is always a link to what is on screen. Use `useUrlSelections` (`hooks/useUrlSelections.ts`) in place of `useState` for any picker or filter someone might want to share:

- Events are named by slug (`lib/eventSlug.ts`: `eventSlugs` to write, `eventNamed` to read); an id works too.
- A default picked for the user (the soonest event) is written to the URL. A filter showing everything is left out of it.
- A value comes from whoever wrote the link: check it against the loaded options, and show everything (or say so) when it is not one of them.
- A section that stays mounted while hidden (admin, manager) passes `active: open`.
- Changing event navigates to `?event=` alone, so one event's filters do not carry over to the next.
- Never put a name, an email or a search for one in the URL. Dialogs, drafts and unsaved form fields stay in component state.

### Landing page consequence

Because `/` renders **outside** `Layout`:

- `NavBar` is not shown (landing has its own chrome).
- **`AuthSync` does not run** on the landing page — even if the user is signed in via Clerk. Auth sync fires only after navigating into any `Layout` route while signed in.

---

## 5. Auth state — `useAuthMe()`

```ts
const { me, loading, error, reload, isAdmin, eventRoles } = useAuthMe();
```

`GET /v1/auth/me` is a query on the shared client (§3), keyed `["auth.me", userId]` with the Clerk user id as the `queryKey()` scope. Every caller (nav bar, guards, pages) reads that one cache entry, so the record is fetched once per page load however many callers are mounted. Because the key carries the user id, signing out and back in as someone else on the same device starts a fresh entry: the previous account's record is never shown, with no reliance on clearing the cache at the right moment. While signed out the query is disabled and `me` is `null`.

`useAuthMe` calls `useQuery` itself rather than `useEndpointQuery`, because its fetch does two things the shared hooks don't: on a brand-new account `/me` can answer `USER_NOT_SYNCED` before `AuthSync` has created the users row, so it waits for the sync (`lib/authSyncStatus.ts`) and asks once more; and it toasts a failure once per request, however many callers share it. To keep that one toast, the query is not retried, and a caller mounted after a failure shows it (with its retry) rather than asking again. `staleTime` is infinite: the record changes only when the caller changes something, and those changes invalidate it.

**Keeping it fresh.** A mutation that changes the caller's record lists `endpoints.auth.me` in its `invalidates`: the profile update (`MyProfilePage`), staff grants and revokes (`EventStaffSection`, which may be the caller's own), and event edits and deletes (`EventDetailsSection`, `AdminEventsSection` — the nav bar lists staff events by name). `invalidates` uses the prefix `["auth.me"]`, so it covers every user's entry. `reload()` invalidates the same prefix by hand; the guards and pages use it for "Try again".

`useAuthMeQuery({ enabled })` is the raw query underneath, for a caller that wants the record only some of the time — `SongUploadForm` reads it only when uploading for the signed-in dancer, through the same key and fetch.

| Field | Meaning |
|-------|---------|
| `me` | `ApiAuthMe` from `GET /v1/auth/me`, or `null` |
| `loading` | `true` until Clerk is loaded and, when signed in, until this account's first answer arrives |
| `error` | Why the last request failed, or `null` (also while a retry is in flight); with `loading` false, so a guard can offer a retry |
| `reload()` | Invalidate and re-fetch the record; resolves once it is back |
| `isAdmin` | `me?.role === "admin"` |
| `eventRoles` | `me.event_roles`: the caller's `{ event_id, role }` staff roles; `[]` when none or signed out |

### Why `loading` is computed that way

```ts
loading: !isLoaded || (owner !== null && (isPending || (isFetching && me === null))),
```

Clerk can report a signed-in user before `/v1/auth/me` returns. Without the second clause, `AdminGuard` would see `loading: false`, `isAdmin: false`, and redirect a legitimate admin to `/`. `isPending` covers this account's first load (a new user id is a new key, so it starts pending); the `isFetching` clause covers a retry after a failed first load. A refetch with a record already on screen leaves `loading` false. The hook keeps guards in a loading state until this account's record arrives, its request fails, or the user is confirmed signed out.

### Divisions — `useDivisions()`

The API owns the division list; the app keeps no copy. `useDivisions()` returns `{ groups, divisions, loading, error, retry }` from `GET /v1/divisions`, read through `useEndpointQuery` with an infinite `staleTime` (one fetch per page load; a failed load is retried by the next caller to mount): `groups` for the grouped pills on the upload form, `divisions` (the groups flattened, in order) for dropdowns, checkbox lists and sorting. Both are empty until the list loads, so forms that send divisions (the session dialogs) refuse to submit until then. Unit tests get the list already loaded from `src/test/setup.ts`; `useDivisions.test.tsx` tests the hook itself.

The shared list is the set of choices for uploading a song. An event runs its own list (api-deejaytools ADR-0018): the shared divisions its event managers ticked, in the shared list's groups, then the event's own, then **Other**. One that chose none runs the whole shared list. `useEventDivisions(eventId)` returns the same shape plus `shared`, `own` and `chosen`, from `GET /v1/events/:id/divisions`, and is what every event-scoped picker reads: submitting to the event (`EventSubmissionsPage`), staff uploading for a dancer at it (`SongUploadForm` with `onBehalf.eventId`), its sessions (`SessionFormDialog`: every division in each session, set to priority, standard or not eligible; while `chosen` is false the form says every division is included and links to the event's **Event** section, where its divisions are chosen), moving an entry (`MoveEntryDialog`), its registrations and its entry lists, in its order. Its event managers and admins set it on the event-manager portal's **Event** section (`staff/EventDivisionsSection.tsx`, `PUT /v1/events/:id/divisions`): tick shared divisions, add their own, or go back to every division; the API refuses to take away a division still in use and says which, and the section shows that message. **Other** is offered everywhere and asks for the division typed in (`other_division`), which names the file and tags; Other entries run as one division on the floor, shown as "Other · <typed>" (`queueDivisionText`), and labels read the typed division (`divisionLabel` in `lib/songLabel.ts`). Unit tests get an event that chose none from `src/test/setup.ts`; a test of an event with its own list sets `vi.mocked(useEventDivisions).mockReturnValue(CHOSEN_EVENT_DIVISIONS)`.

---

## 6. Chunked song upload (`lib/chunkedSongUpload.ts`)

Used by `SongUploadForm` and `SpecialUploadForm` (and manager “upload for” flows), through `hooks/useChunkedUpload.ts`, with `components/UploadProgress.tsx` showing progress, retries and the resume button. Bypasses the API client — see §3.

Built for slow mobile uplinks. DevTools' Slow 4G is about 400 kbps up (~50 KB/s), where a 1 MiB chunk takes ~21 s.

### Constants

| Constant | Value |
|----------|-------|
| `chunkSizeFor(size)` | 1 MiB (`MIN_CHUNK_BYTES`), or `size / 30` when larger — the API takes at most 30 chunks and 10 MB per chunk, so 100 MB goes as 30 chunks of ~3.3 MiB |
| `chunkTimeoutMs(bytes, isLast)` | 15 s + the time at 25 KiB/s (half Slow 4G) — 56 s for 1 MiB — plus 30 s on the last chunk for the API's processing |
| `MAX_FILE_BYTES` | 100 MB |
| `MAX_ATTEMPTS` | 4 per chunk, the first included |

### Flow

1. Check the file can be read (first and last byte) — an empty file or an unread cloud placeholder fails here, before any request.
2. Generate `uploadId` (`crypto.randomUUID()`).
3. Slice file into chunks; POST each to `/v1/songs/upload/chunk` as `FormData` (`chunk`, `upload_id`, `chunk_index`, `total_chunks`, `total_bytes` (the whole file's size, so the API refuses an assembled file that came out shorter), `original_filename`, `mime_type`, plus caller fields from `buildFormFields()`).
4. **Fresh Clerk token** on every attempt (`getToken()` passed in from the form).
5. Each chunk runs under an `AbortController` with its `chunkTimeoutMs`; a timed-out chunk is retried.
6. **Retryable refusals** — 5xx, 408, 499, and 429 other than `TOO_MANY_UPLOADS` (`isRetryableRefusal`) — retry with **exponential backoff and jitter** (`retryDelay`: 1, 2, 4 s, each scaled by a random 50–100%). Every other refusal, 401 included, throws `UploadRefused` at once with the server's `error.message` (or `Upload failed (<status>)`).
7. Network errors → re-check the file (an unreadable file throws at once), otherwise retry with a message built from the underlying error.
8. While a chunk waits to be retried, `onProgress` carries `retry` (attempt, delay, reason) for the form's notice.
9. A chunk that fails `MAX_ATTEMPTS` times for a transient reason throws `UploadInterrupted`, whose `resume` (file, `upload_id`, chunk size, next chunk) continues the same upload from that chunk. The API keeps staged chunks for two hours. A resume for another file starts over.
10. Each accepted chunk's response is checked against the catalog (`checkEndpoint`).

### Progress stages (`UploadStage`)

| Stage | UI meaning | Progress hints |
|-------|------------|----------------|
| `uploading` | Bytes on the wire | 10–85% scaled by bytes sent |
| `processing` | Last chunk sent; server processing | ~90% on multi-chunk, ~50% on single-chunk |
| `finishing` | Done | 95% → 100%, then 400 ms delay for UX |

(`idle` is the form's pre-upload state, not set by the uploader itself.)

### After an own upload: the audio check

After a dancer's own upload (self, managed partnership, or a special division; never an upload on someone's behalf), the form shows a second stage, **Checking the audio…** (`AudioCheckProgress` in `UploadProgress.tsx`), while `useUploadAudioCheck` reads `GET /v1/songs/{id}` every 3 s until the song's `audio_check` is no longer `pending` (the API checks the song once its build finishes, whether anyone waits or not). Then `SongUploadedDialog` opens with the waveform and `AudioCheckResults` above the add-to-event choices. After two minutes, or on **Skip**, it opens anyway and says the results will appear on My Content. Leaving the page only stops the reads.

The add-to-event choices are `SubmitToEvents`: every event open for submissions (`GET /v1/events`), the ones an exact registration reminder names first, each with a **Submit to** button that posts `POST /v1/event-song-submissions` from the dialog, with no page change, and confirms or shows the refusal in place. The entry is filled in from the song (`GET /v1/songs/{id}`) by the same helpers as the event submission page (`lib/eventSubmission.ts`); only a division the event does not run, Other's typed division, or the rounds of Classic at The Open are asked first, in place. The upload itself never submits anywhere. Registration reminders are read again when the dialog closes, so the list holds still while it is open.

A taken division slot (409 `ENTITY_SLOT_TAKEN`) carries `error.details.submission` (the song holding it, and `can_replace`: whether the caller submitted it), which `ApiError` and `UploadRefused` keep as `details`. Every place a dancer submits to an event (the event submission page, `SubmitToEvents`, the **Music needed** notice's one-tap submit) sends through `sendOrReplace` in `lib/eventSubmission.ts`: a slot the caller can replace asks first (`hooks/useReplaceConfirm.tsx`, naming both songs, the division and the event) and, on **Replace**, sends the same request again with `replace`; **Cancel** changes nothing. A slot a partner's submission holds is refused, `submissionRefusalMessage` saying the partner submitted it. Staff uploading for a dancer with `submit_to_event` are never offered the replace: a taken slot is refused, naming the dancer ("Dana Fox already has … at …. Nothing was uploaded."), and nothing is sent again.

### User-facing error strings (exact)

**Chunk uploader** (`lib/chunkedSongUpload.ts`):

| Condition | Message |
|-----------|---------|
| Empty file | `"<name>" is empty (0 bytes).` |
| File cannot be read (e.g. a cloud placeholder) | `"<name>" couldn't be read from disk. …` (names iCloud Drive, Google Drive, Dropbox) |
| No token from Clerk | `Your session expired. Please sign in again and retry the upload.` |
| Network failure (while retrying) | `Upload failed (<ErrorName>: <message>) — the connection may have dropped.` then `Trying again in <n> s (attempt <n> of 4)…` |
| Chunk timed out (while retrying) | `This part of the file took longer than <n> s to send — the connection is too slow or has dropped.` then the same retry notice |
| Every attempt failed (`UploadInterrupted`) | `The upload stopped at <x> of <y> MB after 4 tries. <last reason> Retry to continue from where it stopped.` with a **Retry upload** button |
| HTTP error with JSON body | Server's `error.message` |
| Non-retryable refusal (e.g. **401**) | Same as above — server's `error.message` (aborts immediately, no retry) |
| HTTP error without parseable body | `Upload failed (<status>)` |

**Client-side validation** in `SongUploadForm` / `SpecialUploadForm` (before upload starts):

| Condition | Message |
|-----------|---------|
| No file selected | `Please select an audio file.` |
| File over 100 MB | `That file is too large. Please choose an audio file under 100 MB.` |

### iOS file picker carve-out

In `SongUploadForm.tsx`:

```tsx
<Input type="file" accept={isIOS() ? undefined : "audio/*"} … />
```

On iOS (iPhone/iPad, and iPad-as-Mac with touch), the `accept="audio/*"` attribute is **omitted** because iOS Files picker over-filters and hides valid files. Non-iOS browsers still get `accept="audio/*"`. **Server-side magic-byte validation** is the backstop for file type safety.

---

## 7. UI conventions

### shadcn config (`components.json`)

| Setting | Value |
|---------|-------|
| `style` | `default` |
| `baseColor` | `slate` |
| `cssVariables` | `true` |
| Aliases | `@/components`, `@/lib/utils`, `@/components/ui` |

Add new shadcn components with the CLI from the repo root (see cheatsheet §10).

### `components/ui/` inventory

Installed shadcn primitives: `badge`, `button`, `card`, `dialog`, `form`, `input`, `label`, `select`, `separator`, `skeleton`, `table`, `tabs`.

**`choice-group.tsx` is custom** — a segmented control built for this app, not from the shadcn registry.

### Patterns

- **`cn()`** (`lib/utils.ts`) — `twMerge(clsx(...))`; use when merging Tailwind classes so later wins (e.g. `CLICKABLE_ROW_CLASS` over shadcn defaults).
- **Variants** — `class-variance-authority` (`cva`) in components like `button.tsx`.
- **Icons** — `lucide-react`.
- **Toasts** — `import { toast } from "sonner"`; global `<Toaster richColors closeButton position="top-center" />` in `App.tsx`. There is no shadcn toast component in this project.
- **Click affordances** — `CLICKABLE_CARD_CLASS` / `CLICKABLE_ROW_CLASS` from `lib/clickable.ts` for consistent hover on cards and table rows. A clickable card is a `<Link>`; a clickable row keeps its `onClick` for the mouse and puts a `<Link>` (`ROW_LINK_CLASS`) in its primary cell, so the row is reachable with Tab and Enter.

---

## 8. Testing

### Layout

- Tests are **colocated**: `src/**/*.test.{ts,tsx}` next to source.
- **`lib/` pure functions** — default Vitest `node` environment (fast, no DOM).
- **Components / pages** — opt into jsdom with a file-level directive:

```ts
// @vitest-environment jsdom
```

### Global setup (`test/setup.ts`)

- Loaded via `vitest.config.ts` → `setupFiles`.
- Detects `window` at runtime; only in jsdom:
  - Imports `@testing-library/jest-dom/vitest`
  - Registers `afterEach(cleanup)` from Testing Library
  - Stubs Radix pointer/scroll APIs jsdom lacks
- Mocks `useDivisions` with the list already loaded, so a test's API mock need not serve `/v1/divisions`, and `useEventDivisions` with an event that chose none

Default environment is **`node`** so pure tests do not pull DOM deps.

### Coverage

`pnpm test:coverage` counts every file under `src/` (the `coverage.include` / `exclude` in `vitest.config.ts`), not only the ones a test imports, so a file with no test shows as uncovered rather than missing from the report. The thresholds there are a floor: the run fails below them and rewrites them upward when coverage rises.

### Worked example — page that uses the API client

From `SessionDetailPage.test.tsx` — the pattern used across page tests:

```ts
// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";
import { renderWithQueryClient } from "@/test/render";

const apiGet = vi.fn();
const apiClient = { get: apiGet, post: vi.fn(), patch: vi.fn(), del: vi.fn(), postForm: vi.fn() };
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

vi.mock("@clerk/clerk-react", () => ({
  SignedIn: ({ children }) => <>{children}</>,
  SignedOut: ({ children }) => null,
  useAuth: () => ({ isSignedIn: true }),
  useUser: () => ({ user: { id: "user_1" } }),
}));

// apiGet.mockImplementation((path) => { … return fixtures by path … });

renderWithQueryClient(
  <MemoryRouter initialEntries={["/sessions/s1"]}>
    <Routes>
      <Route path="/sessions/:id" element={<SessionDetailPage />} />
    </Routes>
  </MemoryRouter>
);

await waitFor(() => expect(screen.getByText(/…/)).toBeInTheDocument());
expect(apiGet).toHaveBeenCalledWith("/v1/sessions/s1");
```

`renderWithQueryClient(ui)` from `src/test/render.tsx` stands in for `render(ui)` for a component that reads through the query hooks: it wraps the tree in a `QueryClientProvider` with a fresh client per render and retries off, so no cache or retry leaks between tests (`SessionsPage.test.tsx`). The `@/api/client` mock stays the same — the query functions call through it.

**Key practices:**

1. Mock `@/api/client` with a **stable** `apiClient` object (recreated mocks break `useCallback` deps).
2. Mock Clerk and sonner — pages assume signed-in unless testing public behavior.
3. Use `MemoryRouter` + `Routes` to supply `:params`.
4. Assert on rendered output and which API paths were called.

---

## 9. Polling and refresh cadence

Four screens poll on an interval. **Do not shorten these casually** — they trade API load against freshness.

Polling is TanStack Query's `refetchInterval` (ADR-0003). A background refetch never brings a skeleton back, because `isLoading` is true only with no data, and a failed one leaves the last data on screen.

### `SessionDetailPage` — 60 seconds

The session (`sessions.get`) and its public queues (`queue.active`, `queue.waiting`) are queries with `refetchInterval: 60_000`.

**Why 60s:** Attendees watching the queue on their phone do not need sub-second updates. Floor trials span hours; a one-minute lag is acceptable and keeps hundreds of open tabs from hammering queue endpoints.

A failed refresh shows `Couldn't refresh the queue; it may be out of date` with **Retry now**, without blocking the page. The check-in clock (`now`) ticks on its own timer at the window's next edge; it does not fetch.

### `PurchaseStatus` (`/add-event?purchase=…`) — 3 seconds

The purchase, only while it is `pending`: every 3 seconds (`CONFIRM_POLL_MS`) for the first minute, which nearly every payment is confirmed in, then every 15. It stops as soon as the purchase is settled.

### `LiveQueueSection` (staff portals and the manager's active sessions) — 8 seconds

`components/staff/LiveQueueSection.tsx` is the one live queue: a staff portal shows it for its event, and `ManagerPage`'s active-sessions section shows it for today's sessions across all events. It reads through `hooks/useLiveQueues.ts`: `queue.activeStaff`, `queue.priority` and `queue.nonPriority` with `refetchInterval: LIVE_QUEUE_POLL_MS` (8000), plus a **1 second** tick only to refresh the “Updated Xs ago” label without re-fetching.

**Why 8s:** Managers actively reorder and advance the queue; they need near-real-time state. A failed background refetch is silent but turns the label amber: `Couldn't refresh — tap to retry`; a refresh someone taps says why it failed in a toast. Success shows `Updated {formatAgo(...)}` (e.g. `just now`, `12s ago`).

### After a queue action

`useQueueActions` (`components/staff/queueActions.tsx`) runs one action at a time, then invalidates every queue, session, run-history and check-in query and waits for the ones on screen to refetch before it takes another action.

| Surface | Interval | Rationale |
|---------|----------|-----------|
| Public session detail | 60s | Low urgency, many passive viewers |
| Manager live queue | 8s | Operational tool; stale queue causes wrong decisions |
| Staff portal live queue (`components/staff/LiveQueueSection.tsx`) | 8s (`LIVE_QUEUE_POLL_MS`), plus a 1s label tick | Same as the manager live queue |

`SessionInfoHeader` also re-renders every 30s to keep its time-relative text current; it does not fetch.

---

## 10. “Where do I add…?” cheatsheet

### A new page

1. Create `src/pages/MyPage.tsx` (default export).
2. Add a `<Route>` in `App.tsx` inside or outside `Layout` as appropriate.
3. Wrap with `RequireAuth`, `AdminGuard` or `EventRoleGuard` if needed.
4. Read with `useEndpointQuery` and change with `useEndpointMutation` (§3); render a query's error with `QueryError`.
5. Add `MyPage.test.tsx` with `// @vitest-environment jsdom` if it renders UI, rendering through `renderWithQueryClient`.
6. Link from `NavBar` or an existing page if it should be discoverable.

### A new admin section

1. Add slug to `ADMIN_SECTIONS` in `AdminPage.tsx`.
2. Add a section component under `components/admin/` that renders its own `<TabsContent value="your-slug">` (and its dialogs), and render it from `AdminPage.tsx`.
3. Add `{ to: "/admin/your-slug", label: "…" }` to `SUPERUSER_ITEMS` in `NavBar.tsx`.
4. Section is immediately bookmarkable at `/admin/your-slug`.

### A new manager section

Same pattern with `MANAGER_SECTIONS`, a section component under `components/manager/` rendered from `ManagerPage.tsx`, and `MANAGER_ITEMS` in `NavBar.tsx`.

### A new API call

1. Declare it in `api/endpoints.ts` (method, access, path, response schema).
2. A read is `useEndpointQuery(endpoints.x.y, { params })`; a change is `useEndpointMutation(endpoints.x.y, { invalidates: [...] })` naming the endpoints whose data it changes.
3. Show a query error inline (`QueryError`); toast a mutation error with `toast.error(e.message)`.
4. Only use raw `fetch` if unauthenticated, non-React (chunk upload), or a documented exception.

### A new shadcn component

From the repo root:

```bash
pnpm dlx shadcn@latest add <component>
```

Config is in `components.json`; output goes to `src/components/ui/`. Import via `@/components/ui/...`.

### A new shared helper

- **Pure logic / formatting** → `src/lib/myHelper.ts` + optional `myHelper.test.ts` (no jsdom).
- **Reusable React UI** → `src/components/MyWidget.tsx`.
- **Shared auth-aware logic** → `src/hooks/useMyHook.ts`.

---

## Quick reference — entrypoints

| Concern | File |
|---------|------|
| Bootstrap | `main.tsx` |
| Routes | `pages/App.tsx` |
| HTTP | `api/client.ts` |
| Server state | `api/queryClient.ts`, `api/queries.ts`, `api/queryKeys.ts` |
| Profile / roles | `hooks/useAuthMe.ts` |
| Clerk → DB sync | `components/AuthSync.tsx` |
| Upload pipeline | `lib/chunkedSongUpload.ts`, `components/SongUploadForm.tsx` |
| Tests setup | `vitest.config.ts`, `test/setup.ts` |

For API shapes, auth rules, and endpoint details, see the [`api-deejaytools` README](https://github.com/mini-app-polis/api-deejaytools/blob/main/README.md) (every route and the scope it requires) and the API's own OpenAPI docs at `/docs`.

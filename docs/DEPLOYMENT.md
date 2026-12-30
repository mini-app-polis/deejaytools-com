# Deployment

How the deejaytools.com web app is built, released, and served from **Cloudflare Pages**. The API lives in [`api-deejaytools`](https://github.com/mini-app-polis/api-deejaytools/blob/main/README.md) and deploys separately to Railway.

---

## Topology

| Surface | Host | What deploys it |
|---------|------|-----------------|
| **Web app** (this repo) | Cloudflare Pages | The fleet's canonical pipeline (`ci.yml` → `mini-app-polis/.github`'s `pipeline.yml`): it builds the site and uploads it with `wrangler pages deploy` |
| **API** ([`api-deejaytools`](https://github.com/mini-app-polis/api-deejaytools/blob/main/)) | Railway | See its README |

Cloudflare's Git integration does not build this repository: the Pages project has `git_deployments = false` in mini-app-polis/infra (`cloudflare_pages_sites.tf`), so a push deploys only through the pipeline, after its stages pass.

---

## Cloudflare Pages (web app)

The Pages project, `deejaytools-com`, is declared in mini-app-polis/infra (`cloudflare_pages_sites.tf`), with its domains. There is no Pages configuration checked in here:

- no `wrangler.toml`
- no `public/_redirects`, `public/_headers` or `_routes.json`

The pipeline's deploy stage uploads the built `dist` to the project: as the production branch (`main`) for a release, and as `dev` for a push to `dev`, which serves at `dev.<project>.pages.dev` and behind `dev.deejaytools.com`. Each upload carries the message `pipeline-deploy version=<version> artifact=<digest>`, which the pipeline reads to decide whether a deploy is needed and to verify what Pages serves.

### SPA routing / deep links

With **no `_redirects` file** in the repo, deep links such as `/sessions/:id` or `/admin/events` rely on **Cloudflare Pages' default SPA behaviour**: it serves `index.html` for unknown paths and React Router handles the route client-side. The `smoke` job in `ci.yml` checks this on every deploy by loading `/events` directly. Verify current Pages behaviour before adding a redirect file.

---

## Build-time values

The pipeline builds each run once, for the environment that run deploys to: a push to `main` builds the production site, a push to `dev` and every pull request the development one. `ci.yml` passes each environment's values to the build as `site-build-env` and `site-build-env-development`, from repository variables that mini-app-polis/infra syncs from Doppler (`doppler/github.tf`):

| Build variable | Production (`main`) | Development (every other build) |
|----------------|---------------------|---------------------------------|
| `DEEJAYTOOLS_ENVIRONMENT` | `production` | `development` |
| `DEEJAYTOOLS_API` / `DEEJAYTOOLS_API_DEV` | `DEEJAYTOOLS_API` ← `API_URL_PRODUCTION` | `DEEJAYTOOLS_API_DEV` ← `API_URL_DEVELOPMENT` |
| `DEEJAYTOOLS_CLERK_PUBLISHABLE_KEY` | ← `CLERK_PUBLISHABLE_KEY_PRODUCTION` (`pk_live_…`) | ← `CLERK_PUBLISHABLE_KEY_DEVELOPMENT` (`pk_test_…`) |
| `SENTRY_DSN_DEEJAYTOOLS` | ← `SENTRY_DSN_DEEJAYTOOLS` | ← `SENTRY_DSN_DEEJAYTOOLS` |

A push whose build would get an empty value fails the build stage; a pull request's build warns instead, since it is never deployed. `vite.config.ts` maps these into the bundle with `define`:

| Value | Source | Used by |
|-------|--------|---------|
| `VITE_APP_VERSION` | Root `package.json` `version` (bumped by semantic-release) | Sentry release tag (`src/lib/instrument.ts`). Without it, browser errors group under an unknown release. |
| `VITE_COMMIT_SHA` | `git rev-parse`, in the pipeline's checkout and locally | Nav bar, on non-production hosts |
| `VITE_API_URL` | `DEEJAYTOOLS_API` when `DEEJAYTOOLS_ENVIRONMENT` is `production`, otherwise `DEEJAYTOOLS_API_DEV`; empty means same-origin through the dev-server proxy | `src/api/client.ts` and the direct `fetch` callers (ARCHITECTURE §3) |
| `VITE_CLERK_PUBLISHABLE_KEY` | `DEEJAYTOOLS_CLERK_PUBLISHABLE_KEY` | `ClerkProvider` in `src/main.tsx` |
| `VITE_SENTRY_DSN` | `SENTRY_DSN_DEEJAYTOOLS` | `src/lib/instrument.ts` |
| `VITE_SENTRY_ENVIRONMENT` | `DEEJAYTOOLS_ENVIRONMENT` (`production` or `development`), otherwise `local` | `src/lib/instrument.ts` |

The nav bar's version text comes from `NavBar.tsx` importing `package.json` directly, not from `VITE_APP_VERSION`; both read the same file at build time. On `main` the pipeline writes the coming release's version into `package.json` before it builds (with the `prepareCmd` in `.releaserc.json`), so a production bundle carries the version it is released as.

---

## Workflows (GitHub Actions)

| File | Runs on | What it does |
|------|---------|--------------|
| `ci.yml` | Pushes to `main`/`dev`, pull requests | The canonical pipeline, then `smoke` on pushes and the `contract` and `e2e` live suites, side by side, on pushes to `dev` |
| `live-suites.yml` | Called by `ci.yml` and `contract.yml` | Live contract suite against the development API and the e2e suite against the dev site, side by side, or one of them |
| `contract.yml` | `dev-api-deployed` dispatch, manual | `live-suites.yml`, when api-deejaytools has deployed its development API |
| `promote.yml` | Pushes to `dev` | Keeps a `dev` → `main` pull request open while `dev` has something to release |
| `automerge.yml` | A finished `CI` run on another branch | Merges a pull request into `dev` once every check on it has passed |
| `agent.yml` | Manual dispatch (from task-manager-cog) | Implements one board task and opens a draft pull request into `dev` |

`ci.yml`'s `pipeline` job, `promote.yml`, `automerge.yml` and `agent.yml` call shared workflows in `mini-app-polis/.github` (`@v3`); their logic is documented there.

### `ci.yml`

**`pipeline` job** calls `pipeline.yml` with the `astro-site` profile, the profile for a site the pipeline builds and uploads to Pages. Its stages run what `package.json` names, so they fit this Vite app:

1. **Stages**, on every event: `lint` (`pnpm typecheck`, `pnpm lint`), `unit` (`pnpm test:coverage`), `integration` and `contract` (skipped, each saying why: this repository has no `test:integration` script, and its live suites run after the pipeline, below), `security` (gitleaks, the dependency audit against `pnpm-lock.yaml`, semgrep, a CycloneDX SBOM), and `test`, the gate over them.
2. **Build**: `pnpm build` with the environment's values (above); `dist` becomes the run's sealed artifact. On `main` it first checks the production API ([below](#production-api-check)).
3. On a push to `dev`: **deploy** the artifact to the `dev` branch of the Pages project, and **verify** that the dev site answers and serves that upload.
4. On a push to `main`: **evaluate-pre** (the conformance evaluation, which gates the release), **release** (semantic-release: `CHANGELOG.md` and `package.json` `version`, committed as `chore(release): … [skip ci]` by the promote App, and a GitHub release), then, when a release was published, **deploy** to production in the `production` environment, **verify**, and **evaluate-post**.

It needs the repository variables in the table above, `CLOUDFLARE_ACCOUNT_ID`, `SITE_URL_PRODUCTION` and `SITE_URL_DEVELOPMENT` (the project's pages.dev addresses, synced by infra), the repository secret `CLOUDFLARE_PAGES_API_TOKEN` (Account → Cloudflare Pages → Edit, nothing else), and the organisation's secrets the pipeline takes (`secrets: inherit`).

#### Production API check

`pnpm build` starts with `scripts/check-production-api.mjs`. In a production build it reads `/openapi.json` from the API the site is built to call (`DEEJAYTOOLS_API`) and checks every endpoint in the catalog against it, with the same comparison the unit tests run on the committed copy ([ARCHITECTURE §3](ARCHITECTURE.md)). Release and deploy need the build, so when the check fails nothing is released and the live site stays as it is. Every other build skips it, so `dev` may be ahead of the production API.

| The build fails with | What to do |
|----------------------|------------|
| `The production API is missing what this app needs`, and a line for each route or field | Release api-deejaytools to production, then re-run the failed jobs of the same run |
| `Production API not checked`, and why | The API did not answer after several tries. Re-run the failed jobs once it does |

To check by hand: `DEEJAYTOOLS_ENVIRONMENT=production DEEJAYTOOLS_API=https://api.deejaytools.com pnpm openapi:check`.

**`smoke` job** runs after the pipeline on every push. It loads the site the push deployed (production's or development's pages.dev address, outside deejaytools.com's bot protection) and checks that the site and a deep link (`/events`) load, that the bundle carries the right Clerk key for the environment (`pk_test_` on `dev`, `pk_live_` on `main`, never the other), the right API URL and a Sentry DSN (by its shape, never printed), and that the API answers `/health`. All read-only, so it is safe against production.

**`contract` and `e2e` jobs** run after the pipeline on pushes to `dev`, once the dev site serves the push, each calling `live-suites.yml` for one suite. The two run at the same time.

### `live-suites.yml`

**`contract` job** runs `pnpm test:contract` against the development API, after waiting for it to serve api-deejaytools' latest `dev` commit (`scripts/wait-for-api-deploy.sh`). The event it works in is made first; the tests then run in groups side by side, each group in order (`group` in `src/contract/api.contract.ts`). Fails when its configuration is missing. Configuration: secret `CONTRACT_CLERK_SECRET_KEY` (`sk_test_…`), variables `CONTRACT_API_URL`, `CONTRACT_USER_ID` (the admin test user), `CONTRACT_DANCER_USER_ID` and `CONTRACT_STAFF_USER_ID` (two plain test users). See [ADR-0002](decisions/ADR-0002-api-contract.md).

**`e2e` job** waits for the development API as the `contract` job does, reads the Clerk publishable key from the dev site's bundle, then runs `pnpm test:e2e` (Playwright, Chromium) against the dev site (`SITE_URL_DEVELOPMENT`) signed in as its own test users, and uploads the Playwright report on failure. It runs as four jobs side by side: the desktop project in three groups of files (`pages`, `dancers` and `events`, in `playwright.config.ts`; a new file runs in `events` unless listed in another), and the phone project (a Pixel 7 screen, only the tests tagged `@phone`: checking in and signing in). Each is its own set of three test users (`E2E_USER_SET`), so none writes as another's. The browser is cached by Playwright's version. Each set's three test users are its own, never the contract suite's, and need no configuration: the suite's global setup (`e2e/provision.ts`) finds them in Clerk's development instance by their `+clerk_test` emails or creates them, syncs them with the API, makes the admin an admin (one call as `CONTRACT_USER_ID`, the first time), and gives the admin a partner with the dancer's email, which the API links to the dancer's account. Configuration: the secret `CONTRACT_CLERK_SECRET_KEY`, and the variables `CONTRACT_API_URL`, `CONTRACT_USER_ID` and `SITE_URL_DEVELOPMENT`.

The `suites` input picks `contract`, `e2e` or `both` (the default). Both suites write to the dev API, each as its own users, so they run side by side; each run of one suite waits for the last run of the same suite, in its own concurrency group (`contract-dev-api`, and `e2e-<set>-dev-api` for each end-to-end job), without cancelling a run in progress. GitHub keeps one run waiting per group and replaces it with any newer one, so the run that survives a burst of pushes and API deploys tests the latest of each.

### `contract.yml`

Runs `live-suites.yml` when api-deejaytools sends the `dev-api-deployed` dispatch after a successful development deploy (that run checks out `dev`), or by hand.

#### Linked partner for the test suites

Both suites check what a linked partner sees (songs, submissions and check-ins shared with them, which they may not withdraw), as the dancer test user. That needs a partner row in the admin test user's address book whose `linked_user_id` is the dancer test user, and no endpoint sets `linked_user_id`. So the row is made once, by hand, in the development database, and the suites only ever look it up (as the admin, `GET /v1/partners`, by `linked_user_id`): they never create, rename or delete it, and fail at once, naming this section, when it is missing.

This is the contract suite's pair. The end-to-end suite has its own, which its global setup links itself (`e2e/provision.ts`).

Both users need a `users` row first (the foreign keys), so let each sign in to the dev site once, or run either suite once — it syncs them before it looks for the row. Then, with the two Clerk user ids in the environment as the suites have them:

```bash
psql "$DATABASE_URL" -v admin_id="$CONTRACT_USER_ID" -v dancer_id="$CONTRACT_DANCER_USER_ID" <<'SQL'
INSERT INTO partners (id, user_id, first_name, last_name, partner_role, kind, email, linked_user_id, created_at, updated_at)
SELECT gen_random_uuid()::text, :'admin_id', 'E2E', 'Linked Dancer', 'follower', 'partner',
       u.email, u.id, (extract(epoch FROM now()) * 1000)::bigint, (extract(epoch FROM now()) * 1000)::bigint
FROM users u
WHERE u.id = :'dancer_id'
  AND NOT EXISTS (SELECT 1 FROM partners p WHERE p.user_id = :'admin_id' AND p.linked_user_id = :'dancer_id');
SQL
```

`DATABASE_URL` is the dev API's database. The insert takes the email from the dancer's `users` row (`e2e-dancer+clerk_test@deejaytools.com`), inserts nothing when the row already exists, and inserts nothing — `INSERT 0 0` — when the dancer has not signed in yet. The suites' sweeps delete only partners by names they give their own (none matches "E2E Linked Dancer"), and the dancer suite's also skips any partner with a `linked_user_id`.

---

## Environment variables

Every variable this repository reads, for the app, the contract suite and
the end-to-end suite, is listed in [`.env.example`](../.env.example).

### Build values — Doppler → GitHub Actions variables

The app's variables are build-time: Vite maps them into the bundle, so a
change reaches a site with its next build (a push to `dev`, or a release).
Their Doppler names and the repository variables they sync to are in
[Build-time values](#build-time-values). `VITE_MAINTENANCE=1` replaces the
app with a maintenance page: add it to `site-build-env` (and
`site-build-env-development`) in `ci.yml`, then push and release.

### Set by the pipeline (do not set manually unless debugging)

| Variable | Where | Purpose |
|----------|-------|---------|
| `MODE` | Vite build | `"production"` for every build; not used to tell environments apart. |
| `DEEJAYTOOLS_ENVIRONMENT` | The pipeline's build (`site-build-env`) | `production` selects `DEEJAYTOOLS_API` and the Sentry environment `production`; `development` selects `DEEJAYTOOLS_API_DEV` and `development`. |

---

## First deploy to a new environment (runbook)

Deploy the API first (see [`api-deejaytools`' README](https://github.com/mini-app-polis/api-deejaytools/blob/main/README.md#deployment)) and note its public URL. Then:

1. **Cloudflare Pages project** — Declare it in mini-app-polis/infra (`cloudflare_pages_sites.tf`) with `git_deployments = false`, and the repository variables `ci.yml` reads in `doppler/github.tf`; set `CLOUDFLARE_PAGES_API_TOKEN` and a `production` environment (deployment branch `main`) on this repository. The pipeline uploads the site on the next push.
2. **CORS** — Add the Pages URL (and custom domain) to the API's `DEEJAYTOOLS_CORS_ORIGINS` (shared Doppler config).
3. **Clerk** — Add the production frontend URL to Clerk allowed origins / redirect URLs.
4. **Smoke test** — Open the Pages URL, sign in, confirm `AuthSync` (`POST /v1/auth/sync`) succeeds, load an authenticated page, upload a small test song if Drive is configured. For the `dev` and `main` branches, `ci.yml`'s `smoke` job repeats the automated checks on every push.

---

## Related docs

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — frontend structure
- [`api-deejaytools` README](https://github.com/mini-app-polis/api-deejaytools/blob/main/README.md) — Railway side, migrations, API env vars

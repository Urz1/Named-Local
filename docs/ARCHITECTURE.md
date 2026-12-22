# Architecture (target)

```mermaid
flowchart LR
  Visitor((Visitor)) --> Web[apps/web — Astro]
  Owner((Owner)) --> Admin[apps/admin — React SPA]
  Client((Client)) --> Report[Report page — apps/web]
  Web -->|POST /api/leads| API
  Admin -->|session cookie| API
  Report -->|GET /api/report/:token| API
  API[apps/api — Hono Worker] --> DB[(D1 via Drizzle)]
  API --> R2[(R2 evidence)]
  API --> Email[Resend]
  Core[[packages/core — scoring, schemas, constants]] --- API
  Core --- Admin
  Core --- Web
  DBpkg[[packages/db — schema + migrations]] --- API
  UI[[packages/ui — shared components]] --- Admin
  UI --- Web
```

Status after Chunk 3: the API is complete and documented (`apps/api/openapi.json`, 28 paths, generated from the Zod route definitions and checked for drift by a test). The admin shell and Astro site are still empty; they are built in Chunks 4–5.

## Data model (Chunk 2)

`leads` 1─* `checks` 1─* `results` (unique `check_id, q, tool`); `leads` 1─* `tasks` (PK `lead_id, key`); `leads` 1─1 `reports` 1─* `report_versions` 1─* `report_gaps`; `leads` 1─* `evidence` (R2 keys); `audit_log` (no FKs, append-only); Better Auth: `user`, `session`, `account`, `verification`, `two_factor`.
All child FKs are `ON DELETE CASCADE`. Scores are derived by `scoreCheck` in `packages/core` when a check is written; the client-facing report is built by `buildPublicReport`, which only receives business name, city, report text, check scores/results and task labels — contact details, notes and money cannot reach it.

Local database workflow (from the repo root):
`pnpm db:migrate:local` · `pnpm db:seed` · `pnpm db:wipe-demo` · `pnpm db:purge [days]` · `pnpm db:import-legacy backup.json [--keep-tokens] [--allow-existing]` · `pnpm db:generate` (after editing `packages/db/src/schema.ts`).

## API (Chunk 3)

Request pipeline, outermost first: request id → structured access log (route pattern only) → security headers → size limit → D1/Drizzle handle → per-group middleware → handler. Errors anywhere become problem+json in one `onError`.

| Group | Middleware, in order |
|---|---|
| `/api/leads` (POST), `/api/report/*` (GET) | public CORS (allow-listed origins only) → rate limit binding (`LEAD_LIMITER` 5/min, `REPORT_LIMITER` 30/min, per `cf-connecting-ip`) → Zod validation → Turnstile + honeypot (leads) |
| `/api/auth/*` | no-store → `AUTH_LIMITER` 10/min → CSRF Origin check → per-account lockout (sign-in only) → Better Auth |
| `/api/admin/*` | no-store → `ADMIN_LIMITER` 120/min → session required (503 if secret unusable) → CSRF Origin check → Zod validation → handler → audit |

Routes (all in `openapi.json`): leads CRUD + search/paging/restore; checks create/edit/delete + bulk results upsert; tasks set; report draft/publish/unpublish/rotate-token; evidence presign/confirm/list/download/delete; dashboard, stats, audit; export JSON/CSV, import (v2 and prototype v1), purge; demo seed/wipe.

Domain logic lives in `packages/core` (scoring, report projection, schemas) and `packages/db` (`repo.ts` writers, `queries.ts` read models). The API only validates, authorises, calls those, and records the audit entry.

## Admin app (Chunk 5)
`apps/admin`: React 19 + Vite 8, TanStack Router (code-based routes, lazy per screen) + Query, Tailwind v4, Radix dialog/tabs. Same-origin with the API (cookie `SameSite=Strict`); in dev and E2E, Vite proxies `/api` and sets `Origin` to the Worker's origin.

- **Data:** `src/api/schema.d.ts` (generated from `apps/api/openapi.json`) + `openapi-fetch` (`lib/api.ts`). Every non-2xx is an `ApiError` (RFC 9457 `problem+json`). A 401 anywhere clears the cache and goes to `/login` once (`sessionEvents.onExpired`).
- **Screens:** `/login` (+ TOTP step), `/dashboard`, `/pipeline` (table with server-side search/sort/filter/paging, board, saved views, bulk actions, quick add, shortcuts), `/leads/$leadId?tab=` (overview, checks, evidence, report, fix pack, delivery, scripts & calls, activity), `/settings`.
- **Where the rules live:** scoring, tallies, grid cell logic, report building, fix pack, merge fields and validation schemas are all in `packages/core` and shared with the API. The admin app contains no scoring or report rules of its own.
- **State:** server state in TanStack Query (keys in `lib/queries.ts`); optimistic patches roll back on error. Drafts and preferences in `localStorage` (schema-validated).

## Assisted check (Chunk 7)
```
admin (Assisted tab) ─POST dry run/start─▶ API ─plan+caps─▶ D1: assist_jobs, assist_runs(pending)
                                            └─sendBatch({runId}) ─▶ Queue ─▶ consumer (same Worker, concurrency 1)
consumer: reserveRun (atomic cap check) ─▶ provider ask ─▶ parser (strict JSON) ─▶ match (core) ─▶ assist_runs(ok)
owner: review (verify / correct / reject) ─▶ Apply ─▶ addCheck / upsertResults ─▶ normal scoring and report
Cron 13:00 UTC ─▶ sweep stale runs ─▶ due re-checks + follow-ups ─▶ one digest email (digest_log)
```
Pure logic (matching, budget, planning, parse interpretation, aggregation, re-check dates, keymap) is in `packages/core`; persistence in `packages/db/src/assist.ts`; providers/queue/cron in `apps/api/src/assist/`.


## Operations (Chunk 8)
`apps/api/src/ops/`: `health.ts` (D1 + R2 probes), `dump.ts` (logical D1 dump), `backup.ts` (write, verify, record, 30-day retention), `watchdog.ts` (alert state machine), `cron.ts` (schedule → job), `state.ts` (Drizzle access to `ops_state`). The Worker's `scheduled()` dispatches on the cron string: `0 13 * * *` morning digest, `17 3 * * *` backup, `*/10 * * * *` watchdog. Scripts: `apps/api/scripts/restore-backup.ts`, `apps/api/loadtest/*`, repo-level `scripts/smoke.mjs`, `check-licenses.mjs`, `sbom.mjs`. Workflows: `ci.yml` (+ `supply-chain`), `deploy.yml` (staging on `main`, production on tag), `uptime.yml`. Procedures: docs/RUNBOOK.md.

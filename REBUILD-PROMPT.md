# REBUILD PROMPT — Named Local v2

Paste ONE chunk at a time into a fresh Claude Code session in this repo. Do not skip order. Each chunk ends with a gate. Do not start the next chunk until the gate passes and is committed.

---

## 0. Shared context (paste at the top of EVERY chunk)

You are rebuilding "Named Local" from a prototype into a production-grade product.

**Product:** a one-person service for pool companies. The owner checks whether AI tools (ChatGPT, Google AI, Gemini, Perplexity) name a business for 10 customer questions x 4 tools x 3 runs, scores it out of 100 (40 AI mentions / 20 Google profile / 15 reviews / 10 listings / 15 website), fixes the business's info, and re-checks on day 14 and day 30. Clients get a private report link. Never claim causation or guarantee results.

**Source of truth for behaviour:** `app/src/index.js` (API + scoring), `app/public/*.html`, `OFFER.md`, `ops/`, `files/`. Read them first. Keep all scoring rules, prices ($349 / $249 launch / $549 + $149/mo / $149/mo), the 13 delivery tasks, the 10 questions and the report honesty wording exactly. Old code stays in `legacy/` until Chunk 9, then is deleted.

**Target stack (do not substitute without writing why in `docs/DECISIONS.md`):**

- Monorepo: pnpm workspaces + Turborepo. TypeScript strict everywhere (`noUncheckedIndexedAccess`).
- Lint/format: Biome. Git hooks: lefthook. Commits: Conventional Commits.
- API: Hono on Cloudflare Workers, `@hono/zod-openapi` (typed routes + generated OpenAPI), Zod for all validation.
- DB: Cloudflare D1 + Drizzle ORM + drizzle-kit migrations (no runtime `CREATE TABLE`).
- Admin app: React 19 + Vite + TanStack Router + TanStack Query + TanStack Table + React Hook Form + Zod resolver + Tailwind v4 + shadcn/ui. Typed API client via Hono RPC or the generated OpenAPI client.
- Public site + guides: Astro (static, content collections for guides, sitemap/RSS/OG via official integrations). The lead form is one small island.
- Auth: Better Auth (D1/Drizzle adapter), email+password, single owner account, httpOnly secure sameSite cookies, optional TOTP. No shared admin key anywhere.
- Spam/abuse: Cloudflare Turnstile on public form + Workers Rate Limiting binding (not DB rows).
- Email: Resend (new-lead alert to owner, optional report-ready email to client) via a queue-less `waitUntil` call with retry.
- Files: Cloudflare R2 for screenshots/evidence, presigned upload from the admin app.
- Observability: Sentry (Workers + React), structured logs with pino-style JSON, Cloudflare Logpush optional.
- Tests: Vitest (+ `@cloudflare/vitest-pool-workers` for API against real D1), Playwright (E2E), axe for accessibility, Lighthouse CI.
- CI/CD: GitHub Actions: lint, typecheck, unit, API tests, E2E, build, deploy preview per PR, deploy prod on tag. Wrangler config in `wrangler.jsonc`, secrets via `wrangler secret`.
- Package layout:

  ```
  apps/api      Hono Worker
  apps/admin    React admin (served from the Worker assets or Pages)
  apps/web      Astro public site + guides + /report shell
  packages/core scoring, constants (questions, tools, tasks, plans), Zod schemas, pure functions
  packages/db   Drizzle schema + migrations + seed
  packages/ui   shared shadcn components/tokens
  docs/         DECISIONS.md, ARCHITECTURE.md, RUNBOOK.md, SECURITY.md
  ```

**Rules for every chunk:**

1. Plan first (short), then implement. Small commits, one concern each.
2. Pure logic (scoring, tallying, plan validation) lives in `packages/core` with tests written BEFORE the UI uses it.
3. No secrets in the repo, README, docs or seed data. Provide `.env.example` / `.dev.vars.example` only.
4. Everything validated at the boundary with Zod; DB access only through Drizzle; no string-built SQL.
5. Every chunk finishes by running its gate commands and pasting real output. If a gate fails, fix it; do not report "done".
6. Report honestly: what you ran, what you did not run, what is still open.

---

## CHUNK 1 — Foundation and tooling

**Goal:** empty but fully wired monorepo that builds, lints, type-checks, tests and deploys a "hello" Worker.

Tasks

- Move current `app/` to `legacy/app/` untouched. Keep all `.md` business docs; move them under `docs/business/` and fix links.
- Init pnpm + Turborepo, TS base config, Biome, lefthook, commitlint, `.editorconfig`, `.gitignore`, `.nvmrc`.
- Create the package layout above with placeholders and working `build`, `dev`, `lint`, `typecheck`, `test` scripts at root.
- `wrangler.jsonc` for api with D1 binding, R2 binding, env vars for `dev`, `preview`, `production` (separate databases).
- GitHub Actions: lint + typecheck + test on PR; preview deploy.
- `docs/DECISIONS.md` (ADR list), `docs/ARCHITECTURE.md` (diagram in Mermaid).

Gate: `pnpm i && pnpm lint && pnpm typecheck && pnpm test && pnpm build` all pass; CI green; `pnpm dev` serves api health at `/api/health`.

---

## CHUNK 2 — Domain core and database

**Goal:** the business logic is a tested library, and the database is migration-managed.

Tasks

- `packages/core`: constants (10 questions with `{city}`, tools, statuses, plans/prices, 13 delivery tasks), Zod schemas for every entity and every API input/output, `scoreCheck`, `tallyWho` (dedupe case-insensitively, exclude the client itself, normalise punctuation), `publicReport` builder, share/percent helpers, date helpers.
- Property/unit tests: clamping, named<=runs, empty runs, 0/120 and 12/120 cases from the old smoke test, competitor tally edge cases, plan validation, amount caps.
- `packages/db`: Drizzle schema for `leads`, `checks`, `results`, `tasks`, `report` (separate table, versioned, not a JSON blob), `evidence` (R2 keys), `audit_log`, plus Better Auth tables. Proper FKs with `ON DELETE CASCADE`, indexes, `CHECK` constraints, unique `(lead_id, key)`, report `token` unique and 128-bit random (not 24 chars of UUID).
- Money as integer cents. Timestamps as integers (UTC). Soft-delete for leads (with a purge command).
- Migrations generated and committed; a `seed` script that creates clearly marked demo data via the same domain functions (never via hand-written SQL), and a `wipe-demo` that matches on an explicit `is_demo` column, not a name prefix.
- Importer: `pnpm db:import-legacy backup.json` that reads the old export format.

Gate: core test coverage >= 95% lines on scoring/report code; migrations apply on a clean D1; importer round-trips the old demo export.

---

## CHUNK 3 — API (Hono) and security

**Goal:** a typed, documented, secure API replacing `legacy/app/src/index.js`, no behaviour lost.

Tasks

- Routes (zod-openapi): public `POST /api/leads` (Turnstile verified, honeypot kept, rate-limited by the Workers binding keyed on `cf-connecting-ip` only — never trust `x-forwarded-for`), `GET /api/report/:token`. Admin (session required): leads CRUD with pagination/search/filter, checks create/delete/edit, bulk results upsert, tasks toggle, report draft/publish/unpublish/rotate-token, evidence upload (presigned R2), dashboard/stats (single SQL aggregations, no per-lead query loops), export (JSON + CSV) and import.
- Auth with Better Auth: owner account bootstrapped by a one-time CLI/command, not by a default password. Lockout/backoff on failed logins. CSRF protection for cookie auth. No shared key header.
- Security headers (CSP, HSTS, frame-ancestors none, referrer-policy, permissions-policy), strict CORS (same origin), request size limit, `Cache-Control: no-store` on private routes, constant-time comparisons for tokens.
- Error model: RFC 9457 problem+json, generic messages to clients, full detail to Sentry; request IDs on every response.
- Audit log: who changed what on leads, reports, payments.
- Report tokens: revoke/regenerate; public report is rendered from a projection that structurally cannot include contact data (separate Zod output schema, tested).
- Emails: Resend alert on new lead (retry + failure logged, never blocks the 201).

Tests (Vitest + workers pool, real D1): auth required on every admin route (table-driven test enumerating all routes from the OpenAPI doc — fails if a new route lacks auth), unset-secret / missing-session cases deny, public report leaks nothing, SQL-injection and XSS payloads stored inertly, rate limit and Turnstile paths, honeypot, cascade deletes, concurrency on task toggles.

Gate: all API tests pass; OpenAPI JSON is generated and committed; `pnpm audit` clean for high/critical; a written `docs/SECURITY.md` threat model (assets, actors, controls, residual risk).

---

## CHUNK 4 — Public website (Astro)

**Goal:** fast, credible, accessible marketing site and guides that convert.

Tasks

- Port landing, about, terms, refund, privacy, cookies, 404, five guides to Astro with content collections (Markdown/MDX), shared layout, design tokens from `packages/ui`.
- Design: a real visual identity (typography, colour scale, spacing, dark mode optional), designed for mobile first, no stock-AI look. Pool-owner-friendly plain language. Keep every claim sourced; sources listed in a data file and rendered as footnotes; no testimonials until real ones exist.
- Free-check form as an Astro island (React Hook Form + Zod from `packages/core`, Turnstile, accessible errors, success state, no layout shift, analytics event).
- SEO: per-page titles/descriptions, canonical, OG images generated at build (satori), JSON-LD (Organization, FAQPage, Article, Service), sitemap, robots, `llms.txt` generated from the same content.
- Privacy-friendly analytics (Cloudflare Web Analytics or Plausible), cookie banner only if a non-essential cookie exists.
- Legal pages keep draft banners and read their owner details (name, address, email) from one config file; build fails if placeholders remain when `NODE_ENV=production`.

Gate: Lighthouse CI >= 95 on performance/accessibility/best-practices/SEO for home + one guide (mobile); axe: 0 violations; Playwright test submits the form end to end against a local API and asserts the lead appears.

---

## CHUNK 5 — Admin app (React)

**Goal:** a delightful back office the owner can run all day without touching raw data.

Tasks

- Auth screens (login, change password, optional TOTP). Route guards; session expiry handled gracefully.
- Dashboard: stage funnel, follow-ups due, delivery progress, revenue/MRR, today's calls — from the single stats endpoint, with TanStack Query caching and optimistic updates.
- Pipeline: TanStack Table (sort, filter, saved views, search, keyboard shortcuts), kanban board view with drag between stages, bulk actions, lead quick-add.
- Lead detail: tabs (Overview, Checks, Evidence, Report, Fix pack, Delivery, Activity). Autosave with visible state, undo for destructive actions, confirm dialogs for deletes (soft delete).
- Check entry: a fast grid (10 questions x 4 tools x 3 runs) with keyboard navigation, per-cell named/not-named toggles, "who was named" chips with autocomplete from previous entries, screenshot attach per cell (R2), live score preview using `packages/core`.
- Report editor: structured fields, live preview of the exact client page, publish / unpublish / rotate link, honesty note locked in, "copy link" and "email to client".
- Fix pack generator: GBP description, services, FAQ, JSON-LD (validated with a schema validator before copy), review request text, 30-day plan; unconfirmed facts rendered as visible `[placeholders]` that block "copy" until filled.
- Scripts tab with merge fields, copy buttons, call log (outcome + next follow-up date).
- Settings: pricing display, backup/export/import, danger zone, session list.
- UX baseline: responsive, keyboard accessible, focus management, skeleton loaders, error boundaries, empty states, toasts, light/dark.

Gate: Playwright E2E for the golden path (login -> add lead -> enter baseline check -> publish report -> open public link -> verify no contact data) passes; axe 0 serious violations; no `any` in the app; bundle budget checked in CI.

---

## CHUNK 6 — Client report page and PDF

**Goal:** the thing the client sees must look excellent and be trustworthy.

Tasks

- Report page in `apps/web` (SSR/edge-rendered, `noindex`, token in path, `Cache-Control: private, no-store`).
- Score gauge, 5-area breakdown, baseline vs day-14 vs day-30 chart (accessible table fallback), "named in X of Y runs" language, top-6 competitors (from tally), evidence screenshots (signed, expiring URLs), gaps, next steps, honesty/limitations block.
- Print stylesheet + server-generated PDF (Cloudflare Browser Rendering or a pure-React PDF renderer; pick one and record in DECISIONS), file named `business-ai-visibility-YYYY-MM-DD.pdf`.
- Token revocation page ("This report is no longer available").
- Optional: client "view" receipt (first-opened timestamp, no tracking pixels).

Gate: visual regression snapshots (Playwright) at 390 / 768 / 1280 px; PDF opens and matches; privacy test proves no email/phone/contact in HTML, JSON or PDF.

---

## CHUNK 7 — Check workflow upgrade (assisted, still honest)

**Goal:** cut the 7-9 hour first-check effort without making the results untrustworthy.

Tasks

- Keep "manual in a clean browser" as the source of truth. Add an OPTIONAL assist: run the same 10 questions through official APIs (OpenAI with web search, Gemini with Google Search grounding, Perplexity API) via a Worker queue, store raw answers + citations + model/version + timestamp, and parse "who was named" with a structured-output LLM call that returns names and positions.
- Every assisted result is labelled `source = api` with a visible note that API answers can differ from consumer apps; the score uses only results the owner marks "verified" (default: manual). A side-by-side review screen lets the owner confirm or correct each parsed cell in one keystroke.
- Cost guard: per-check budget cap, per-day cap, dry-run mode, all costs recorded.
- Name-matching: fuzzy match against the client's business name + aliases + phone + website domain, with the owner confirming ambiguous matches.
- Scheduled reminders (Cron Triggers) for day-14 and day-30 re-checks; email digest of due follow-ups each morning.

Gate: tests with recorded fixtures (no live API calls in CI); budget caps enforced; docs explain exactly what is automated and what is not.

---

## CHUNK 8 — Reliability, observability, operations

**Goal:** it can run unattended and recover from mistakes.

Tasks

- Sentry release tracking with sourcemaps; uptime monitor on `/api/health` (checks D1 + R2 reachability, returns build SHA); alerting to owner email.
- Daily automated D1 export to R2 (Cron Trigger) with 30-day retention; documented restore drill; run it once and record the time taken in `docs/RUNBOOK.md`.
- Staging environment with its own D1/R2; migrations run in CI against staging before production; rollback procedure.
- Load/abuse test (k6) against preview for the public form and report page; confirm rate-limit behaviour.
- Dependency hygiene: Renovate, `pnpm audit` in CI, license check, SBOM.
- `docs/RUNBOOK.md`: deploy, rotate secrets, revoke a report, restore backup, handle a data-deletion request (GDPR/CCPA export + delete command).

Gate: restore drill completed from a real backup; staging -> production promotion tested; alert fires on a forced failure.

---

## CHUNK 9 — Final hardening, migration and cutover

**Goal:** a clean, verified system ready for real client checks.

Tasks

- Full security pass: run `/security-review`, OWASP ASVS L1 checklist, secret scan (gitleaks), CSP in report-only then enforced, dependency audit, confirm no credential appears in repo history or docs (rotate anything that ever did, including the old the old prototype admin key key).
- Full code review (`/code-review high`) and fix all findings; remove dead code; delete `legacy/` after confirming the importer reproduced all data.
- Rewrite all business docs so they match the new system (one `START-HERE.md`, one `LAUNCH.md`; archive the rest under `docs/business/archive/`). Remove any claim in docs that was not verified; add a "Verified / Unverified" table with source links for every market statistic.
- End-to-end rehearsal on production-like staging: register owner, create a fake client, enter a baseline, upload screenshots, publish report, open on phone, export PDF, take a backup, restore it.
- Production checklist: domain + DNS + TLS, Turnstile and Resend keys set, owner legal details filled, privacy page final, Sentry live, payment link added (owner-only step; do not enter payment credentials).
- Tag `v1.0.0` and produce `docs/HANDOVER.md`: how to operate day to day, how to run a client check in under 5 hours, where every secret lives (names only, never values).

Gate (the definition of "ready for client checkups"):

1. `pnpm lint typecheck test build` and E2E all green in CI on `main`.
2. Lighthouse and axe budgets met; security review has zero open high/critical items.
3. Rehearsal completed with the output pasted into `docs/REHEARSAL.md`.
4. No secrets or sample data in production; demo data wiped.
5. A final honest report listing anything not verified.

---

## What NOT to do

- Do not add features that are not in these chunks (no billing engine, no multi-tenant, no client logins) until the first 10 real checks are done.
- Do not invent statistics, testimonials or results. Placeholders stay visible.
- Do not weaken the honesty rules: no guarantees, no implied causation, no fake reviews.
- Do not run chunks in parallel or merge two chunks into one session.

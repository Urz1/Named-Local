# Runbook (API)

## First-time setup (local)
```bash
pnpm install
pnpm db:migrate:local                       # applies packages/db/migrations to local D1
cp apps/api/.dev.vars.example apps/api/.dev.vars   # then fill BETTER_AUTH_SECRET (openssl rand -base64 48)
pnpm --filter @named-local/api owner:create --email you@example.com --name "Your Name" --local
pnpm --filter @named-local/api dev          # http://localhost:8787
```
If port 8787 is taken, run `pnpm --filter @named-local/api exec wrangler dev --port 8799 --var APP_ORIGIN:http://localhost:8799`; `APP_ORIGIN` must equal the origin you browse, or Better Auth rejects sign-in with 403.

## Deploy (preview, then production)
1. Create D1 databases and R2 buckets; put the real ids in `apps/api/wrangler.jsonc` (`REPLACE_WITH_*_D1_ID`) and replace the `*.example.com` origins in `vars`.
2. Migrate: `pnpm --filter @named-local/api exec wrangler d1 migrations apply DB --remote --env production`.
3. Secrets, per environment (`--env production`): `BETTER_AUTH_SECRET`, `TURNSTILE_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `OWNER_ALERT_EMAIL`, `SENTRY_DSN`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `WEB_SHARED_SECRET` (`wrangler secret put NAME --env production`). `WEB_SHARED_SECRET` (16+ random characters) must be set to the **same value** on the API Worker and on the website Worker; it lets the report page pass the visitor's IP so the report rate limit is per visitor instead of one shared bucket. Unset on either side: the limit falls back to one bucket for the website. Without `BETTER_AUTH_SECRET` the admin is 503; without `TURNSTILE_SECRET` the lead form is 503; the rest degrade quietly.
4. Create the owner (once): `pnpm --filter @named-local/api owner:create --email … --name … --remote --env production`.
5. `pnpm --filter @named-local/api exec wrangler deploy --env production`.
6. **Verify sign-in on the deployed Worker** (scrypt CPU; needs Workers Paid): sign in, `GET /api/admin/me`, submit a test lead, publish a test report and open its link.
7. R2 evidence uploads need the bucket CORS rule to allow `PUT` from the admin origin with header `content-type`.

## After changing routes or schemas
```bash
pnpm --filter @named-local/api openapi      # regenerates apps/api/openapi.json; commit it
pnpm db:generate                            # after editing packages/db/src/schema.ts; commit the migration
```

## Incidents
- **Locked out of admin:** wait out `Retry-After` (≤15 min), or clear the counter: `wrangler d1 execute DB --remote --env production --command "delete from login_throttle"`.
- **Report link leaked:** admin → report → *Rotate link* (or `POST /api/admin/leads/{id}/report/rotate-token`); *Unpublish* to take it down entirely.
- **Suspected session theft:** rotate `BETTER_AUTH_SECRET` (signs everyone out), then change the password.
- **Support ticket with a request id:** search logs for `"requestId":"<id>"`; the same id is in the audit entry's `meta`.
- **Restore from backup:** `POST /api/admin/import` with the JSON export into an empty database (add `?allowExisting=true` only to merge; duplicate report links are refused).

## Public website (`apps/web`)
```bash
cp apps/web/.env.example apps/web/.env      # PUBLIC_* only; never put a secret here
pnpm --filter @named-local/web dev          # http://localhost:4321 (API on 8787 for the form)
pnpm --filter @named-local/web test         # unit: sources, cites, prices, placeholder guard
pnpm --filter @named-local/web typecheck    # astro check: .astro files included
pnpm --filter @named-local/web e2e          # builds, starts the real Worker + throwaway D1, runs form/axe/SEO
pnpm --filter @named-local/web lhci         # Lighthouse CI against the built site (build first)
```
**Before the first production deploy**
1. Edit `apps/web/site.config.json`: `siteUrl`, `owner.name`, `owner.address`, `owner.email`. `NODE_ENV=production pnpm --filter @named-local/web build` refuses to run while any `[placeholder]` or `example.com` remains. Set `legalReviewed` to `true` only after a lawyer has read terms, refund, privacy and cookies; that removes the draft banner.
2. Set build-time variables in the host: `PUBLIC_SITE_URL`, `PUBLIC_API_URL` (empty if the API is on the same origin), `PUBLIC_TURNSTILE_SITE_KEY` (the real key; the API holds the secret), optionally `PUBLIC_PLAUSIBLE_DOMAIN`. `PUBLIC_ORIGINS` on the API must contain the site origin.
3. **Source links still missing.** `src/data/sources.ts` entries with `url: null` (SOCi, Local Falcon, OpenAI Businesses, competitor prices) are citations with no verified public link yet. Add the URL and re-read the claim against it; a test lists them so they cannot be forgotten silently.
4. The 5 guides carry `published`/`updated` dates of 2026-12-22. Change `updated` whenever you edit one; it feeds Article JSON-LD, the sitemap and RSS.

## Admin app (`apps/admin`)
```bash
pnpm --filter @named-local/api dev                      # Worker on :8787 (needs apps/api/.dev.vars)
pnpm --filter @named-local/api owner:create --email you@example.com --name "You" --local
pnpm --filter @named-local/admin dev                    # http://localhost:5173, proxies /api to :8787
```
- Change an API route or schema, then: `pnpm --filter @named-local/api openapi && pnpm --filter @named-local/admin gen:api`. The typecheck fails until the admin code matches.
- Tests: `pnpm --filter @named-local/admin test` (unit), `pnpm --filter @named-local/admin e2e` (Playwright: starts its own Worker on :8790 and the built app on :5174; run `pnpm --filter @named-local/admin exec playwright install chromium` once). Other gates: `check:any`, `check:bundle` (after `pnpm build`).
- **Evidence uploads** go from the browser straight to R2 with a presigned URL, so the bucket needs a CORS rule allowing `PUT` with header `content-type` from the admin origin, and the API needs the four `R2_*` secrets (see `apps/api/.dev.vars.example`). Without them the Evidence tab says storage is not configured.
- **Headers:** `apps/admin/public/_headers` carries the CSP and is written for Pages-style hosting. If the Worker serves the app, send the same headers from the Worker.
- **Lost the password / 2FA device:** there is no reset email. Re-run `owner:create` only works on an empty user table; otherwise change the password hash through `wrangler d1 execute` after generating one with Better Auth's `hashPassword`, and clear `two_factor`.

## Client report
- Build the site with `PUBLIC_API_URL` set to the API origin (baked in). Output: `apps/web/.cloudflare/output/v1/workers/default/`. `pnpm --filter @named-local/web preview` serves it locally in workerd.
- Web e2e (report): `pnpm --filter @named-local/web e2e`. Refresh visual baselines after an intended design change: `pnpm --filter @named-local/web exec playwright test report.spec.ts --update-snapshots` and review the PNGs in `e2e/report.spec.ts-snapshots/`.
- Revoke a client's link: Report tab > Unpublish (or Rotate link for a new one). Show a screenshot to the client: Evidence tab > tick "Show in client report".

## Assisted check and morning digest
Full explanation: [ASSIST.md](./ASSIST.md). Operations only:
- **Create queues once per environment:** `wrangler queues create named-local-assist-preview` / `named-local-assist-prod` (dev uses `named-local-assist-dev`). The consumer is the same Worker (`queue()` export), concurrency 1, 3 retries.
- **Secrets / vars:** `wrangler secret put OPENAI_API_KEY --env production` (and Gemini, Perplexity); vars `ASSIST_MODEL_*`, `ASSIST_PRICING_JSON` in `wrangler.jsonc` or the dashboard. `OWNER_ALERT_EMAIL`, `EMAIL_FROM`, `RESEND_API_KEY` already power the digest.
- **Cron:** production only, `0 13 * * *` UTC. Local test: `pnpm --filter @named-local/api dev -- --test-scheduled`, then `curl "http://localhost:8787/__scheduled?cron=0+13+*+*+*"`.
- **Stop spending now:** Lead → Assisted check → *Cancel waiting runs*, or untick *Allow live API calls* in Assist settings (queued runs then cancel themselves without calling anything). Last resort: delete the provider key secret.
- **A job looks stuck:** runs left `running` by a crashed consumer are swept by the daily cron; use *Retry failed / stopped* after raising a cap or the next UTC day.
- **Query spend:** `select spent_day, sum(cost_micros)/1e6 as usd from assist_runs group by spent_day order by spent_day desc limit 14;`
- **Verify fixtures against reality:** `pnpm --filter @named-local/api assist:record --yes` (live, a few cents).


---

# Operations (Chunk 8)

Status key used below: **ran** = executed here with the output seen; **local only** = executed against local D1/R2 (workerd), not Cloudflare; **not run** = written, never executed, needs your accounts.

## Environments and promotion
| Env | Worker | D1 | R2 (evidence / backups) | Crons | Deploys when |
|---|---|---|---|---|---|
| `dev` | `wrangler dev` | local | local | via `--test-scheduled` | by hand |
| `preview` | `named-local-api-preview` | `named-local-preview` | `…-evidence-preview` / `…-backups-preview` | none | every same-repo PR (`ci.yml`) |
| `staging` | `named-local-api-staging` | `named-local-staging` | `…-evidence-staging` / `…-backups-staging` | backup + watchdog | every push to `main` (`deploy.yml`) |
| `production` | `named-local-api` | `named-local-prod` | `…-evidence-prod` / `…-backups-prod` | morning digest, backup, watchdog | tag `vX.Y.Z` (`deploy.yml`), after reviewer approval |

**Promotion rule.** The production job refuses to run unless (1) the tag's commit is an ancestor of `main`, and (2) `GET <staging>/api/health` reports `build == <tag sha>`. So only a commit that already ran on staging, with its migrations applied there first, can reach production. Migrations are applied to staging on every `main` push and to production only in the tag job, always the same files in the same order.

**First-time setup (not run: needs your Cloudflare account)**
1. Create D1 + R2 + queue per env: `wrangler d1 create named-local-staging`, `wrangler r2 bucket create named-local-evidence-staging`, `…backups-staging`, `wrangler queues create named-local-assist-staging`; same for `prod` (backups bucket: **no public access, no custom domain**). Put the D1 ids into `apps/api/wrangler.jsonc` (`REPLACE_WITH_STAGING_D1_ID`, `REPLACE_WITH_PROD_D1_ID`) and replace the `*.example.com` origins.
2. Set the per-environment secrets from "Deploy" step 3 for `--env staging` too (use different values than production, never copy `BETTER_AUTH_SECRET`). Staging should **not** get `OWNER_ALERT_EMAIL` pointing at clients, and never real provider keys unless you want to spend money there.
3. GitHub: Environments `staging` and `production` (production → *Required reviewers*: you). Secrets `CLOUDFLARE_API_TOKEN` (Workers, D1, R2, Queues edit; nothing else), `CLOUDFLARE_ACCOUNT_ID`, optional `SENTRY_AUTH_TOKEN`. Variables `STAGING_API_URL`, `PRODUCTION_API_URL` (origin only), `SENTRY_ORG`, `SENTRY_PROJECT`.
4. Release: `git tag v0.1.0 && git push origin v0.1.0`, approve the `production` job. It records the rollback point in the job summary, migrates, deploys, smoke-tests `/api/health` for the exact sha, and rolls the Worker back by itself if that smoke test fails.

**Tested here:** `scripts/smoke.mjs` passes for the right sha and fails (after its 60 s of retries) for a wrong one, against a local Worker started with `--var BUILD_SHA:abc123def` (**ran, local only**). The workflow YAML parses; **the workflows themselves have never run** (no GitHub or Cloudflare access in the build session).

## Rollback
- **Worker code only (most incidents):** `wrangler rollback --env production --message "why"` (or Dashboard → Deployments → Rollback). Instant, no data change. `deploy.yml` does this automatically when the post-deploy smoke test fails.
- **Migrations are forward-only and written expand-then-contract:** add columns/tables in release N, stop using old ones in N+1, drop in N+2. That is what makes "roll the Worker back one version" safe with the newer schema in place. Never ship a migration that old code cannot run against.
- **Bad data change or bad migration:** D1 Time Travel restores the whole database to any minute of the last 30 days: `wrangler d1 time-travel info DB --env production` (note the bookmark; the deploy job prints it before migrating), then `wrangler d1 time-travel restore DB --env production --timestamp <ISO>` or `--bookmark <id>`. It restores in place and is itself undoable (it prints the bookmark to return to). Writes made after the timestamp are lost, so export first if in doubt (`/api/admin/export`).
- **Time Travel unavailable or insufficient (older than 30 days, wrong database):** use the nightly backup below.

## Backups
- **What:** a data-only SQL dump of every table (including auth tables and the audit log) written by `runBackup` (`apps/api/src/ops/backup.ts`) to the private `BACKUPS` R2 bucket as `backups/<UTC timestamp>.sql.gz`, one statement per line, ending with a `-- manifest {…}` line of per-table row counts. It reads through the D1 binding (no API token in the Worker). The object's size is verified after the write.
- **When:** Cron `17 3 * * *` UTC, staging and production. The previous good backup is never deleted by a failed run; retention (delete keys older than **30 days**) runs only after a verified write.
- **Contains personal data and report tokens.** Treat the bucket like the database: private, no public URL, API token scoped to this account. It is not encrypted beyond R2's own at-rest encryption; if you copy a backup anywhere, encrypt it (`age -p` or similar).
- **Tell if it is working:** `/api/health` is about reachability; backup freshness is checked by the watchdog (alert if the last good backup is older than 36 h) and `select value from ops_state where key='last_backup'` shows the last key, time, row count and sha-256.
- Backups are logical, not point-in-time: they lose up to 24 h. Time Travel (above) covers the minutes.

### Restore a backup
1. Pick the object: Dashboard → R2 → `named-local-backups-prod` → `backups/`, or `wrangler r2 object get named-local-backups-prod/backups/<key> --remote --file backup.sql.gz`.
2. Create a **new, empty** D1 (`wrangler d1 create named-local-restore`), add it to the env in `wrangler.jsonc` as a temporary second binding, or point the existing env at it only after verifying (step 5). Never restore into the live database.
3. Apply the schema: `wrangler d1 migrations apply DB --remote --env <env>` (against the new database). The backup header names the last migration it was taken at (`schema=`); apply at least that many.
4. Load and verify: `pnpm --filter @named-local/api exec tsx scripts/restore-backup.ts backup.sql.gz --remote --env <env>` (local: `--local --persist-to DIR`). It refuses a target that already has data, loads the file, then counts every table against the manifest and fails loudly on any difference.
5. Sign in on a staging Worker bound to the restored database, open a lead and a published report link, then swap the production binding (edit `database_id`, `wrangler deploy`) or `wrangler d1 export` the restored DB and import into the original.
6. Report links keep working (tokens are in the data). Backups deliberately leave out sessions, one-time verification values and TOTP secrets, and the restored owner has the 2FA flag cleared: everyone signs in again, and you re-enrol TOTP (Admin → Account). If you restored because of a compromise, rotate `BETTER_AUTH_SECRET` too. The dump is built in memory and fails (alerting you) above ~48 MB of SQL; that is the signal to move to streamed exports.
- JSON alternative (small, portable, merges): `/api/admin/export` and `POST /api/admin/import` (see Incidents).

### Restore drill (record)
**Ran 2026-12-22, local only** (workerd's local D1/R2 through `wrangler dev`, not Cloudflare): seeded 7 demo leads (354 rows in 23 tables), triggered the real Cron handler (`/__scheduled?cron=17+3+*+*+*`) which wrote `backups/2026-12-22T10-03-12Z.sql.gz` (3,745 bytes) to the local `BACKUPS` bucket, downloaded it with `wrangler r2 object get`, created a fresh empty database with `wrangler d1 migrations apply` (4 s), then ran `restore-backup.ts` (**2.3 s** to load 354 rows; **9.5 s** wall clock for the script including its two table-count passes). Every table count matched the manifest; leads, results, reports, checks and tasks were identical row-for-row (same SHA-256 over their contents in source and restored DB); a second restore into the same target was refused.
- **This is a lower bound, not your recovery time.** Real D1 over the network is slower, and a production database will be larger. **To do on the real thing, then replace this paragraph with the measured time:** run the steps above against the staging backup once, with a stopwatch. Target: under 15 minutes end to end.
- Also in the automated suite (`apps/api/test/ops.test.ts`): dump → delete every row → replay the file with `D1.exec` → same counts and byte-identical re-dump, including quotes, newlines, emoji and `;`/`--` inside text.

## Alerting and uptime
Three independent layers, because each misses something:
1. **Health endpoint** `GET /api/health`: `200` with `ok:true` only when a round trip to D1 (`select 1`) and R2 (`head` on both buckets) succeeds within 3 s each; otherwise `503` with `ok:false` and which probe failed (booleans and milliseconds only, no error text). Returns `build` = the deployed commit sha. Public by design; it reveals nothing beyond what `/api/health` already did.
2. **In-Worker watchdog** (Cron `*/10 * * * *`): runs the same probes plus backup freshness. Emails `OWNER_ALERT_EMAIL` once when something breaks, again every 6 h while it stays broken, and once when it recovers; also sends a Sentry event. If D1 itself is down it cannot store alert state, so it re-alerts every 10 minutes until D1 returns (noisy on purpose). It cannot see a total Worker outage.
3. **External monitor, independent of the Worker:** `.github/workflows/uptime.yml` calls `scripts/smoke.mjs` against production and staging every 5 minutes (GitHub cron is best effort, 5-15 min jitter); a failing run emails whoever last edited the schedule. Optional stronger layer: Cloudflare Health Checks or UptimeRobot/Better Stack pointed at `<api>/api/health` with an email alert (needs your account).
- **Forced-failure test: ran** in `apps/api/test/ops.test.ts` against real D1/R2 in workerd: R2 made to fail → one `PROBLEM` email to the owner, no repeat at +10 min, reminder at +6 h, `recovered` email, then silence; D1 made to fail → alert still sent; backup older than 36 h → alert; `/api/health` returns 503 for D1-down and R2-down. The email sender is injected, so **actual delivery through Resend was not exercised** and neither was a live external monitor. Do both once after the first deploy: on staging, point the `uptime.yml` variable `STAGING_API_URL` at a wrong host and confirm the failed run emails you; and confirm a real email arrives from Resend by submitting a test lead (the new-lead alert uses the same sender).
- **When an alert fires:** (1) open `<api>/api/health` and see which probe failed; (2) check <https://www.cloudflarestatus.com>; (3) `wrangler tail --env production` and Sentry for errors in the failing release; (4) if it started with a deploy, roll back (above); (5) if only the backup is stale, run it by hand: `curl "<api>/__scheduled…"` is dev only, so redeploy or wait for 03:17 UTC and read the `backup failed` log line for the reason (usually the `BACKUPS` bucket binding or R2 quota).

## Sentry
- Worker is wrapped with `Sentry.withSentry`; `release` = `BUILD_SHA`, `environment` = `ENVIRONMENT`; bodies, cookies and report tokens are stripped (`apps/api/src/index.ts`).
- Releases and source maps: `deploy.yml` deploys with `--outdir dist` (wrangler emits `dist/index.js.map`, `upload_source_maps` is on for Cloudflare's own traces) and `getsentry/action-release@v3` uploads `apps/api/dist` under release `<sha>`, tagged with the environment. Skipped when `SENTRY_AUTH_TOKEN` is unset. **Not run**; confirm in Sentry that a thrown test error shows an un-minified stack for the release.
- **Gap:** the admin SPA and the Astro site do not report to Sentry yet. Browser errors are invisible to you today. Next step: `@sentry/react` in `apps/admin` with the same release id and a Vite plugin for its maps.

## Rotate secrets
Rotate on a schedule (yearly) and immediately after any suspected exposure. Each is `pnpm --filter @named-local/api exec wrangler secret put NAME --env production`, then verify.
| Secret | Effect of rotating | Steps |
|---|---|---|
| `BETTER_AUTH_SECRET` | Signs the owner out everywhere (sessions are invalid). Report links unaffected | `openssl rand -base64 48 \| wrangler secret put …`; sign in again; check `/api/admin/me` |
| `TURNSTILE_SECRET` | Lead form 503s until both halves match | rotate in Cloudflare → Turnstile, put the new secret, update `PUBLIC_TURNSTILE_SITE_KEY` only if the site key changed, rebuild the site |
| `RESEND_API_KEY` | Alerts and digest stop until set | create the new key in Resend, put it, trigger a test lead, delete the old key |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | Evidence uploads fail until both set | create a new R2 API token (Object Read & Write, evidence bucket only), put both, test an upload, revoke the old token |
| `OPENAI_API_KEY`, `GEMINI_API_KEY`, `PERPLEXITY_API_KEY` | Assisted check pauses | put new, revoke old at the provider |
| `SENTRY_DSN` | Errors stop reporting | put new DSN |
| `CLOUDFLARE_API_TOKEN` (GitHub) | Deploys fail until replaced | create a new scoped token, update the repo secret, delete the old one |
Report links are separate from secrets: they live in D1 and are rotated per report (next section). Report tokens are not derived from any secret; there is no signing key to rotate for them. Screenshot URLs inside a report are HMAC-signed with `BETTER_AUTH_SECRET` and an expiry (`apps/api/src/lib/signing.ts`), so rotating that secret also invalidates screenshot URLs already loaded in someone's open browser tab; a page reload gets fresh ones.

## Revoke a report
- **One client:** Admin → lead → Report → *Unpublish* (link 404s immediately; versions kept) or *Rotate link* (new token, old one dies at once). API: `POST /api/admin/leads/{id}/report/rotate-token`, `…/report/unpublish`.
- **Verify:** open the old link in a private window: it must show the "no longer available" page (HTTP 404, same page as an unknown token).
- **A leaked-in-bulk situation (backup or export left somewhere):** rotate every published report (loop over leads in the admin UI), then treat it as a data incident: rotate `BETTER_AUTH_SECRET`, review the audit log (`backup.export` entries), and tell affected clients if the law or your terms require it.

## Data-subject requests (GDPR / CCPA: access, export, deletion)
Personal data held per lead: contact name, email, phone, website, notes, call log, report (with that business's public details), evidence screenshots (R2), audit-log entries naming the lead, assisted-check answers. Verify the requester controls the email on file before acting; answer within 30 days (GDPR) / 45 days (CCPA).
1. **Find the lead:** Admin → Pipeline → search by email / business. Note the lead id.
2. **Access / portability export:** Admin → Settings → *Backup, export and import* gives JSON of all leads (includes this person's data; **filter to that lead before sending**, do not send other clients' data). Per-lead view: `GET /api/admin/leads/{id}` returns the full record with checks, tasks, calls, report and evidence list. Send as a file over a channel the requester controls.
3. **Delete:** Lead → *Delete* (soft delete, restorable), then Admin → Settings → *Danger zone* → *Permanently delete leads that were deleted more than N days ago*, **Older than (days) = 0** → confirm. This hard-deletes the lead and every child row (checks, results, tasks, calls, reports and versions, evidence rows, assist data via cascade) and deletes the lead's R2 files. The same endpoint: `POST /api/admin/maintenance/purge {"olderThanDays":0}` (note it purges **all** soft-deleted leads, so restore any you meant to keep first).
4. **Verify:** search again (no hit), open the old report link (404), and read the audit entry `lead.purge` which records counts only.
5. **What remains, and for how long (say so in your reply):** the nightly backups still contain the person until they age out: **up to 30 days**. Do not edit old backups. If a restore happens inside that window, re-run step 3 immediately after it. The audit log keeps the action name and lead id, no contact data. Email you already sent (Resend) and anything in Sentry is outside this system: Sentry events strip bodies and tokens, so they should hold no contact data; Resend keeps its own delivery log per its retention setting, delete from there on request.
6. Record the request (date, requester, what was done) in your own log; the audit log is not a substitute.
- **Not built:** a one-click per-lead export file and a one-click per-lead erase. Steps 2 and 3 are the manual equivalent and are deliberately explicit. If requests become frequent, add `GET /api/admin/leads/{id}/export` (single JSON) and a hard-erase action for one lead, with a test that every table's rows for that lead are gone.

## Dependencies
- **Renovate** (`renovate.json`): weekly (Monday before 06:00 UTC), 3-day release-age delay, grouped Cloudflare / Sentry / Astro / Drizzle, security fixes immediately, monthly lockfile maintenance, actions pinned to digests. **Not active until you install the Renovate GitHub App on the repo** (or run it self-hosted).
- **CI `supply-chain` job:** `pnpm audit --audit-level high` (blocks), moderate advisories printed (do not block), `scripts/check-licenses.mjs` (allow-list, blocks), `scripts/sbom.mjs --prod` → CycloneDX 1.5 artifact `sbom-<sha>`, kept 90 days. The SBOM is generated from the installed tree (`pnpm licenses list`): names, versions, licenses, purls; it carries no dependency graph or hashes.
- **State on 2026-12-22 (ran):** `pnpm audit`: 0 high/critical, **4 moderate**, all build-time chains: `esbuild <=0.24.2` via `drizzle-kit > @esbuild-kit` (dev-server CORS issue; only affects a local dev server, never deployed) and `css-what <8.1.0` via `astro > svgo` (three advisories; parses selectors from the site's own SVGs at build time). Neither ships in a Worker bundle. They clear when drizzle-kit and Astro update; Renovate will raise those PRs.
- **Licenses (ran):** 887 package versions, all on the allow-list, with two documented exceptions in the script: `@img/sharp-libvips-linux-x64` (LGPL-3.0, dynamically linked by sharp on the build machine, not distributed) and `sentry@0.50` (FSL-1.1-Apache-2.0, the Sentry CLI inside `@sentry/bundler-plugins`, a build-time tool). Fonts are OFL-1.1. This is a policy check, not legal advice.

## Load and abuse test
- **Ran (local Worker, real Workers Rate Limiting binding in workerd):** `node apps/api/loadtest/rate-limit-check.mjs http://localhost:8791` → lead form: 5 × `201` then 7 × `429` with `Retry-After: 60`; report page: 30 × `404` then 15 × `429`; `/api/health` stayed `200` throughout. All 6 checks PASS. The lead requests carried a filled honeypot, so nothing was stored and no email or Turnstile call was made.
- **Not run:** `apps/api/loadtest/public.k6.js` (k6 is not installed in the build environment and installing it was not approved). Run it against **preview or staging only**: `k6 run -e BASE_URL=https://<preview-api> apps/api/loadtest/public.k6.js` (60 s: 5 lead posts/s, 10 report GETs/s from one IP, plus 1 health/s). It passes when every response is a designed status (201/429 for the form, 404/429 for the report), `Retry-After` is `60`, `/api/health` never fails and stays under 500 ms p95, and more than 100 requests were rate limited. Deployed limits are per Cloudflare location and eventually consistent, so counts will not be as exact as the local run; `rate-limit-check.mjs --tolerance 3` is the quick deployed check.
- Knowing the limits: leads 5/min, report 30/min, auth 10/min, admin 120/min, each per client IP (`wrangler.jsonc` → `ratelimits`). A visitor behind a shared NAT shares a bucket.

## Reading logs
Logs are one JSON object per line (`level`, `msg`, `ts`, `requestId`, route pattern, status, ms). Live: `wrangler tail --env production --format json`. Retained: Workers Logs (enabled in `wrangler.jsonc`, `observability`); add Logpush to R2 if you need more than the dashboard retention. Never log bodies, emails or tokens; the code does not.

## Deploying the website and admin on Vercel

The **API stays a Cloudflare Worker** (D1, R2, Queues, Cron cannot run on Vercel). The two front ends deploy to Vercel as two projects from this repo:

| Project | Root Directory | Notes |
|---|---|---|
| Website | `apps/web` | `vercel.json` sets install/build. Astro uses `@astrojs/vercel` automatically when `VERCEL=1`. |
| Admin | `apps/admin` | Static Vite SPA. `vercel.json` proxies `/api/*` to the Worker so cookies stay same-origin. |

1. Deploy the Worker first (`wrangler deploy --env staging|production`) and note its URL.
2. **Website env vars:** `PUBLIC_SITE_URL` (the Vercel/custom URL; the build fails while it is `example.com`), `PUBLIC_API_URL` (Worker URL), optional `PUBLIC_TURNSTILE_SITE_KEY`, `PUBLIC_PLAUSIBLE_DOMAIN`, `WEB_SHARED_SECRET` (same value as on the Worker).
3. **Admin:** edit `apps/admin/vercel.json` and replace `REPLACE_WITH_API_ORIGIN` with the Worker host (e.g. `named-local-api.<acct>.workers.dev`).
4. On the Worker set `APP_ORIGIN` = admin Vercel URL, `PUBLIC_SITE_URL` / `PUBLIC_ORIGINS` = website URL (`apps/api/wrangler.jsonc`, replacing the `example.com` values) and the R2 CORS rule for the admin origin.
5. The GitHub `Deploy` workflow's "staging" failure means Worker deploy lacks `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` secrets and the `REPLACE_WITH_*_D1_ID` placeholders in `wrangler.jsonc`. Fix those, or disable the workflow if you do not deploy the Worker from CI.

# Handover

For the owner. Setup steps are in `docs/RUNBOOK.md`; business steps in `docs/business/LAUNCH.md`. **Status: v1.0.0 has not been tagged** (see "Open before tagging").

## Day to day
1. Sign in to the admin. New leads arrive by email (`OWNER_ALERT_EMAIL`) and in the pipeline.
2. Work leads one at a time. Move status as you go; log every call with a follow-up date; the Dashboard shows what is due today.
3. Check `/api/health` (or your uptime alert). A watchdog emails you when something breaks.
4. Export a JSON backup before any risky change (Admin → export). The nightly backup runs by Cron in staging and production.
5. Unpublish or rotate a report link when an engagement ends.

## Running one client check in under 5 hours (target, not measured)
This is a planning budget. **No full check has been timed on real tools**; time your first one and replace these numbers.

| Block | Budget | Notes |
|---|---|---|
| Baseline: 10 questions × 4 tools × 3 runs = 120 answers, in clean browser sessions, recorded in the Check grid | 90–120 min | Manual is the source of truth. The optional assist (`docs/ASSIST.md`) can speed this up; its answers still need your review |
| Score and Google profile / reviews / listings / website audit | 30 min | The score is computed on save |
| Fix pack: fill every placeholder, copy fixes | 45 min | Copy stays disabled until placeholders are filled |
| Apply fixes (client access or client does it) | 30–60 min | The 13 delivery tasks (`OFFER.md`, `ops/02-delivery.md`) |
| Screenshots as evidence, short answer, top gaps, publish report | 30 min | Report wording is fixed: no causation, no guarantees |
| Day-14 and day-30 re-checks | repeat the baseline block each | |

## Where every secret lives (names only)
| Name | Where | Used for |
|---|---|---|
| `BETTER_AUTH_SECRET` | Worker secret, per env | Signs sessions. Unset or short → admin returns 503 |
| `TURNSTILE_SECRET` | Worker secret | Verifies the public form. Unset → form returns 503 |
| `WEB_SHARED_SECRET` | Secret on BOTH the API and the website Worker (same value, 16+ chars) | Lets the report page forward the visitor's IP for rate limiting |
| `PUBLIC_TURNSTILE_SITE_KEY` | Web build variable (public by design) | Widget on the form |
| `RESEND_API_KEY`, `EMAIL_FROM`, `OWNER_ALERT_EMAIL` | Worker secrets | Email |
| `SENTRY_DSN` | Worker secret / web build variable | Error reports |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` | Worker secrets | Presigned evidence uploads |
| `OPENAI_API_KEY`, `GEMINI_API_KEY`, `PERPLEXITY_API_KEY`, `ASSIST_*` | Worker secrets, optional | Assisted check only |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `SENTRY_AUTH_TOKEN` | GitHub Actions secrets | CI deploys |
| Owner password and TOTP device | You (password manager) | Admin sign-in |

Local development uses `apps/api/.dev.vars` (git-ignored; template `.dev.vars.example`). The payment link is created at your payment provider; its credentials never go in this repo.

## Rotation
- **The old prototype admin key** appeared in the prototype's README, scripts and docs. Treat it as compromised. The new system has no shared key. If the prototype is still hosted, switch it off or change its `ADMIN_KEY`; this was **not** done by the cleanup (it is a hosting action).
- Suspected session theft: rotate `BETTER_AUTH_SECRET`, then change the password.
- Leaked report link: rotate or unpublish it (admin → report).

## Open before tagging v1.0.0
See the final report in the Chunk 9 hand-back and `docs/REHEARSAL.md`. The blockers are: the repo has been re-initialised but has no commits yet (first commit, push, CI on `main` and a tag are still open), CI on `main` and a real staging rehearsal have not run, and the owner-only production steps in `LAUNCH.md` are open.

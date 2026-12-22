# Security: threat model (API, Chunk 3)

Scope: `apps/api` (Hono Worker), its D1 database and R2 bucket, and the secrets it uses. The admin SPA and Astro site are separate chunks; the requirements they inherit from this API are listed at the end.
Last reviewed: 2026-12-22. Status of every claim below is either **tested** (a named test in `apps/api/test`), **configured** (set in code or `wrangler.jsonc`, not exercised by a test), or **assumed** (relies on Cloudflare or a vendor and was not verified here).

## 1. What we protect (assets)

| Asset | Where | Why it matters |
|---|---|---|
| Lead and client contact data (names, emails, phones, websites, notes) | D1 `leads`, backups, CSV/JSON exports | Personal data about small-business owners; the product's core data |
| Payment facts (plan, amount, paid, monthly fee, pay date) | D1 `leads` | Business-confidential; changes are audited |
| Report links (128-bit tokens) | D1 `reports.token`, client emails, backups | A token *is* read access to one client's report |
| Owner credentials and session | D1 `user`, `account` (scrypt hash), `session` | Full control of everything above |
| Evidence files (screenshots, PDFs) | R2 bucket | May show client data and competitor names |
| Secrets: `BETTER_AUTH_SECRET`, `TURNSTILE_SECRET`, `RESEND_API_KEY`, R2 S3 keys, `SENTRY_DSN` | Worker secrets | Compromise = forged sessions, email abuse, bucket access |
| Audit log | D1 `audit_log` | Integrity of "who changed what" |
| Report honesty wording | `packages/core` | A report must never claim causation or guarantee results |

## 2. Who might attack, and who we trust (actors)

| Actor | Capability | Trust |
|---|---|---|
| Owner (one person) | Full admin | Trusted. Single account; no other users exist |
| Anonymous visitor | Can call the three public endpoints | Untrusted |
| Spam bot / scraper | High-volume public form posts | Untrusted |
| Client holding a report link | Reads exactly one report | Trusted only for that report |
| Anyone who obtains a link (forwarded email, shared screen) | Same as the client | Untrusted, but indistinguishable from the client |
| Attacker on another website | Can make the owner's browser send requests (CSRF) | Untrusted |
| Attacker who phishes or guesses the owner password | Tries sign-in | Untrusted |
| Malicious lead data (SQL, script, formula payloads typed into the form) | Stored, then read by owner tools | Untrusted data |
| Cloudflare, Resend, Sentry, Turnstile | Process data on our behalf | Trusted vendors (assumed) |
| Developer machine / CI | Holds deploy rights | Trusted; out of scope here |

Trust boundaries: Internet → Worker; Worker → D1/R2/Resend/Turnstile/Sentry; Owner's browser → Worker (cookie auth); Browser → R2 directly (presigned URL only).

## 3. Attack surface

Generated list: `apps/api/openapi.json` (28 paths). Three operations are public by design: `GET /api/health`, `POST /api/leads`, `GET /api/report/{token}`. `/api/auth/*` (Better Auth) is public only for sign-in, sign-out and session lookup; sign-up is disabled. Everything under `/api/admin/*` requires a session.
`GET /api/openapi.json` is served only when `ENVIRONMENT != production`.

## 4. Controls, by threat

| # | Threat | Control | Status |
|---|---|---|---|
| T1 | Unauthenticated access to admin data | Session middleware on the whole `/api/admin/*` subtree (so unknown paths are 401 too). A table-driven test reads the OpenAPI document, fails if any operation is neither on the explicit public allowlist nor declares the session scheme, fails if a registered route is undocumented, and calls every admin operation anonymously, with a junk cookie, with legacy `x-admin-key`/`Authorization` headers, with the secret unset and with a short secret | **tested** (`auth.test.ts`) |
| T2 | Shared/default admin key or default password | None exists. No `x-admin-key` is read anywhere. The owner is created once by `pnpm --filter @named-local/api owner:create` (hidden password prompt, min 12 chars, scrypt hash written, nothing else), which inserts only when no user exists; a second run is a no-op. On an empty database no credentials sign in | **tested** (`platform.test.ts`, plus a manual run of the real CLI against local D1) |
| T3 | Auth silently running on a built-in dev secret | `BETTER_AUTH_SECRET` shorter than 32 chars or unset → every admin and auth route answers 503 | **tested** |
| T4 | Password guessing | (a) Escalating lockout in D1 (`login_throttle`), keyed by a hash of the email AND the caller's IP so unknown emails behave identically and a stranger cannot lock the owner out from the owner's own address: 5th failure → 30 s, doubling to 15 min, reset on success or a quiet hour. (a2) The second factor has its own account-wide lock (`totp|owner` key, same schedule): it is only reachable after the password was accepted, so a stranger cannot trigger it, and an attacker with the password cannot dodge it by changing address. Only HTTP 401 counts, so malformed or cross-origin requests cannot lock the owner out. (b) IP limit on `/api/auth/*` via the Workers Rate Limiting binding. (c) scrypt hashing (Better Auth default). (d) Min length 12. (e) Optional TOTP | (a) (b) **tested**; (c) (d) (e) **configured** |
| T5 | CSRF against the owner's browser | Session cookie is `HttpOnly; Secure; SameSite=Strict`. Every state-changing request to `/api/admin/*` and `/api/auth/*` must carry an `Origin` equal to our own origin (or `Sec-Fetch-Site: same-origin`). Better Auth additionally enforces `trustedOrigins` | **tested** |
| T6 | Cross-origin reads of private data | No CORS headers on admin or auth routes, ever. CORS on the two public routes only for origins listed in `PUBLIC_ORIGINS`, never with credentials | **tested** |
| T7 | Form spam | Turnstile verified server-side (fails **closed**: unset secret, missing token, network error, non-success all deny); honeypot `_hp` (filled → success-shaped 201, nothing stored, no vendor calls); Workers Rate Limiting binding keyed on `cf-connecting-ip` only (`x-forwarded-for` is never read; a request without the header shares one strict bucket); 32 KiB body limit | **tested** (Turnstile also exercised once against Cloudflare's real siteverify with its public test secret in `wrangler dev`) |
| T8 | SQL injection | Zod at every boundary; all DB access through Drizzle with bound parameters; `LIKE` wildcards escaped; enum-typed query params. The only text-built SQL is the owner bootstrap (wrangler cannot bind parameters): its values are generated or pass a strict allow-list regex, then quote-escaped. Payload suites hit the public form, every admin text field, search, filters and path params, then assert the schema, row counts and `foreign_keys` pragma are intact | **tested** (`injection.test.ts`, `platform.test.ts`) |
| T9 | Stored XSS / HTML injection | The API serves only JSON with `nosniff` and `default-src 'none'`; payloads are stored verbatim as data. Emails: all visitor text is HTML-escaped and subjects are stripped of control characters (header injection). The SPA must escape on render (see §7) | API/email **tested**; SPA is a later chunk |
| T10 | CSV/spreadsheet formula injection from exports | Cells starting `= + - @ TAB CR` are prefixed with `'` | **tested** |
| T11 | Report link leaks contact data or notes | The public report is built by `buildPublicReport`, whose input type has no contact, notes, money or evidence fields, then re-parsed through `publicReportSchema` (strips unknown keys). Tests assert the exact key set, that none of email/phone/website/contact/notes/money/payment date appear anywhere in the body, and that a polluted object is stripped | **tested** (`report.test.ts`) |
| T12 | Report link guessing | 128-bit CSPRNG tokens; malformed tokens rejected by validation; unknown, unpublished and revoked tokens give the same 404; per-IP rate limit; tokens never appear in logs or error bodies (logs use the route pattern) | **tested** |
| T13 | Leaked or forwarded link | Owner can **unpublish** (link 404s, versions kept) or **rotate** (new token, old one dies immediately). No automatic expiry | **tested** |
| T14 | Timing side channel on token comparison | After the index lookup, stored and presented tokens are compared with a constant-time function. The B-tree lookup itself is not constant-time; at 128 bits plus rate limiting this is not exploitable in practice | **tested** (comparison) / residual (lookup) |
| T15 | Clickjacking, MIME sniffing, referrer leaks, caching of private data | On every response including errors: CSP `default-src 'none'; frame-ancestors 'none'`, HSTS (2 years, preload), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, Permissions-Policy denying sensors/camera/mic/payment/usb, COOP/CORP. `Cache-Control: no-store` on admin, auth, report and health | **tested** |
| T16 | Oversized requests | 1 MiB default, 32 KiB on the public form, 5 MiB on import; enforced on the stream, so chunked bodies are caught too | **tested** |
| T17 | Information disclosure through errors | RFC 9457 `application/problem+json`; unexpected errors return a generic message plus `requestId`; stack and SQL text go only to structured logs and Sentry under that id; validation problems list field paths and rule messages, never submitted values; inbound request ids are not trusted | **tested** |
| T18 | Untraceable changes | `audit_log` records actor (Better Auth user id, `public`, `anonymous` or `cli`), action, entity, request id. Payment changes store old→new values; other lead changes store field names only (no contact data in the log). Lockouts are audited without the email | **tested** |
| T19 | Malicious file upload | Presigned PUT only for png/jpeg/webp/pdf; server picks the key (`leads/<id>/<uuid>.<ext>`, so no overwrite or traversal); 5-minute expiry; confirm step re-checks key prefix, existence, content type and ≤10 MiB and **deletes** rejects; downloads are 5-minute presigned GETs | presign shape, confirm checks and deletion **tested** against the local R2 binding; the signed upload to real R2 was **not** exercised |
| T20 | Email abuse / blocking | Resend call runs in `waitUntil` with 3 attempts and backoff (4xx is not retried); failures are logged and sent to Sentry; the 201 is never delayed or failed. Owner alert goes only to `OWNER_ALERT_EMAIL`; client emails are sent only when the owner passes `notifyClient: true` when publishing | **tested** with a stubbed Resend; real delivery **not** exercised |
| T21 | Data loss / bad restore | Soft delete with 30-day purge (purge also deletes R2 files); JSON backup with report tokens; import re-validates with Zod, recomputes every score, refuses a non-empty database unless forced and refuses duplicate report tokens before writing anything | **tested** |
| T22 | Demo data in production | `POST /api/admin/demo` returns 409 when `ENVIRONMENT=production`; wipe matches the `is_demo` flag, never a name | **tested** |
| T23 | Secrets in the repo | None committed. `.dev.vars.example` lists names only; test values are generated at test time; `.env*` and `.dev.vars` are git-ignored | **configured** (re-check before each release with a secret scan) |
| T24 | Vulnerable dependencies | `pnpm audit --audit-level high` exits 0. Four *moderate* advisories remain, all in build/dev tooling, none in the deployed Worker: `esbuild` ≤0.24.2 via `drizzle-kit`, and `css-what` via `astro > svgo` (Chunk 4's site, build time only) | **tested** (audit run); revisit when upstreams release fixes |

## 5. Residual risk (what is still open, said plainly)

1. **Distributed password guessing.** Because the lock is per (account, IP), an attacker with many addresses is limited only by the per-IP rate limit (10/min each) and the 12-character minimum. Chosen over an account-wide lock, which let any stranger lock the owner out (code review finding, 2026-12-22). Mitigations: enable TOTP, or put Cloudflare Access in front of the admin hostname. A burst of parallel sign-ins can pass the check before the first failure is recorded; the per-IP limit bounds it to 10 per minute per address.
1a. **Evidence uploads.** A presigned PUT limits the content type and lasts 5 minutes but cannot cap the size; the 10 MiB limit is enforced at confirm (the object is deleted if larger). Unconfirmed or oversized objects are removed by the daily sweep after 24 h (`ops/sweep.ts`).
2. **Rate limiting is coarse.** The Workers Rate Limiting binding only supports 10 s or 60 s periods, is per Cloudflare location and eventually consistent. The prototype's 30/hour/IP is now 5/minute/IP. A distributed bot can exceed it; Turnstile and the honeypot are the real filters. Local `wrangler dev` has no `cf-connecting-ip`, so all dev traffic shares one bucket.
3. **scrypt CPU on Workers.** Better Auth's default password hash is CPU-heavy. It ran fine in the local workerd runtime, which does not enforce production CPU limits. Production needs the Workers **Paid** plan (30 s CPU); on the Free plan (10 ms) sign-in may fail. Workers' WebCrypto caps PBKDF2 at 100 000 iterations, so swapping to PBKDF2 would weaken the hash. **Verify the first sign-in on the deployed preview before relying on it.**
4. **TOTP is available, not enforced.** Enable it for the owner account once the admin UI exists (Chunk 4).
5. **Sessions last 7 days** (sliding). Sign-out revokes the session; there is no "sign out everywhere" button yet (Better Auth's revoke-sessions endpoint exists).
6. **Report links never expire** by themselves and can be forwarded. Unpublish or rotate when an engagement ends.
7. **Audit log is not atomic with the change** (D1 has no cross-statement transactions) and not tamper-proof against someone with database access; a failed audit write is logged and reported but does not undo the change.
8. **Uploads are not content-scanned.** The type is the declared R2 metadata, not magic-byte sniffing; files are never served from our origin, only via short presigned URLs. Treat downloaded files as untrusted.
9. **Data at rest.** Lead data is plaintext in D1 (Cloudflare encrypts storage). Backups and CSV exports contain personal data and report tokens; the owner must store them accordingly.
10. **Not verified in this chunk:** real Resend delivery, a signed upload to a real R2 bucket, Sentry ingestion, Turnstile with production keys, the Rate Limiting binding under real edge traffic, any deployed environment, and every behaviour of the admin SPA. The DSN-less Sentry wrapper is a no-op in tests.
11. **Prototype behaviours intentionally changed** (listed in `docs/DECISIONS.md`): lead POST no longer returns the new id; per-IP window shrank from 30/hour to 5/minute; `DELETE /api/admin/rate-limits` is gone with the `rate_limits` table; demo seeding is blocked in production; money is integer cents.

## 6. Operating rules

- Secrets only via `wrangler secret put`; rotate `BETTER_AUTH_SECRET` to invalidate every session at once.
- Never log request bodies, emails, phones, cookies or report tokens (`lib/log.ts` rule; routes are logged by pattern).
- A new admin route must declare `security: SESSION_SECURITY` and appear in the OpenAPI file; the test suite fails otherwise. A new public route must be added to the allowlist in `auth.test.ts` on purpose, in the same PR as its own abuse tests.
- Regenerate and commit the spec after any route change: `pnpm --filter @named-local/api openapi` (a test fails when the committed file is stale).

## 7. Requirements this API places on later chunks

- **Admin SPA (Chunk 4):** same origin as the API (cookie is `SameSite=Strict`, CORS is off); render all API strings as text, never as HTML; ship its own CSP (`script-src 'self'`, no inline); send credentials only to the same origin; offer TOTP setup, sign-out and "revoke other sessions".
- **Public site (Chunk 5):** the Turnstile widget supplies `turnstileToken`; the hidden `_hp` field must be empty and invisible to humans; set the site origin in `PUBLIC_ORIGINS`; the report page must send `Referrer-Policy: no-referrer` and `noindex`, and read the token from `?t=`.

## 8. Public site (Chunk 4): what it adds
- **Headers:** `dist/_headers` sets a CSP with no `eval`, only `'self'`, the API origin and Cloudflare Turnstile (plus Plausible when enabled), `frame-ancestors 'none'`, `nosniff`, a strict referrer policy. `'unsafe-inline'` remains for scripts and styles because Astro emits small inline island/bootstrap scripts; moving to hashes is a follow-up.
- **No secrets in the bundle.** Only `PUBLIC_*` values are read; the Turnstile *site* key is public by design.
- **Form:** honeypot `_hp` is off-screen, `aria-hidden`, `tabindex=-1`; a filled honeypot gets the same success screen and stores nothing (tested end to end). Turnstile token is single use and is reset after a failed send.
- **Not done here:** the private report page (`/report`, `noindex`, `Referrer-Policy: no-referrer`, token from `?t=`) belongs to a later chunk; this site does not link to it.

## 9. Admin app (Chunk 5): what it adds
- **No secret in the browser.** The session is the httpOnly cookie from Better Auth; the app never sees or stores a token, password or key. There is no shared admin key anywhere.
- **CSP** (`apps/admin/public/_headers`): scripts `'self'` only, no `eval` (Zod runs jitless), `connect-src` limited to the app's own origin and R2 (for presigned uploads), `frame-ancestors 'none'`. `e2e/csp.spec.ts` runs the production bundle under this policy and fails on any violation.
- **Client report data:** the preview in the report tab is rendered from `PublicReport`, a type with no contact, notes, money or evidence fields; the golden-path E2E test fetches the public endpoint and asserts none of the lead's email, phone, website, notes or amounts appear in it.
- **Session handling:** a 401 from any admin call clears every cached response and returns to sign-in; "sign out all others" and per-session revoke are in Settings; changing the password signs out other sessions.
- **Local storage holds no client secrets,** but it does hold fix-pack facts and call-script details (business facts the owner typed). Treat the browser profile as sensitive; "Sign out" does not clear them.
- **Backups contain client contact data and report tokens.** The download warns about it; store them like credentials.
- **Residual:** TOTP setup shows the secret and backup codes on screen (no QR image, so no extra library); anyone looking over the owner's shoulder at that moment could copy them.

## Client report (Chunk 6)
- The link is the credential (128-bit token in the path). Pages, JSON, PDF and screenshots are `private, no-store`, `noindex`, `no-referrer`; the page ships no JavaScript (`script-src 'none'`).
- Unknown, revoked, rotated and malformed links are indistinguishable. Rotating or unpublishing also kills signed screenshot addresses at once.
- Screenshots: private unless the owner ticks them; PNG/JPEG/WebP only; HMAC-signed, 15 minutes.
- Residual risk: anyone who has the link can forward it; a screenshot may itself contain private details.

## Assisted checks (Chunk 7)
- **New secrets:** `OPENAI_API_KEY`, `GEMINI_API_KEY`, `PERPLEXITY_API_KEY` (Worker secrets, never in vars, the repo, logs, responses or audit rows). Keys travel only in request headers (Gemini's `x-goog-api-key`, not the URL). The settings endpoint reports missing variables by **name only**. Set a spending limit at each provider too; a leaked key is not capped by our guard.
- **Cost abuse / runaway spend:** owner-only routes (session + CSRF + rate limit like every admin route); live calls off by default; per-check and per-day caps enforced inside one SQL statement with hard ceilings no request can raise; a run can only be reserved once; the queue message carries an id, not content. Residual: a stolen *owner session* can still start jobs up to the caps.
- **Prompt injection through AI answers:** answer text is attacker-influenced (it comes from web pages). It is wrapped as untrusted data for the parser, the parser's output must match a strict schema, the only effects are a suggested yes/no and a list of names, and **no suggestion can verify itself**: verification is a separate owner action. The UI renders answers as plain text.
- **Data sent to providers:** the 10 generic questions with the lead's city. No client name, phone, email or website is sent to the answering tools. The **parser** receives the answer text and the question (no client details); matching against the client's profile happens locally.
- **Outbound calls:** only to `api.openai.com`, `generativelanguage.googleapis.com`, `api.perplexity.ai`, 60 s timeout, response bodies never copied into errors or logs.
- **Residual:** hand-written fixtures (see ASSIST.md); API answers stored in D1 are third-party text (no PII expected, but they can quote anything); not in the backup export yet.


## 10. Operations (Chunk 8): what it adds
- **Backups hold everything** (contacts, report tokens, password hashes, sessions, audit log) in a private R2 bucket for 30 days. Anyone with R2 read access to that bucket has the database. Scope the Cloudflare API token and dashboard access accordingly; backups are not separately encrypted (**assumed**: R2 at-rest encryption). The bucket must never get a public domain or the evidence CORS rule. Status: **configured**, round trip **tested** (`apps/api/test/ops.test.ts`).
- **`/api/health` is public** and returns build sha, environment, D1/R2 reachability and timings. It exposes the deployed commit, which helps an attacker match known issues in a dependency; accepted because it is needed for promotion checks and monitoring. No error text, no secrets, no row counts. **tested**
- **Deletion requests** are manual (RUNBOOK "Data-subject requests"); deleted people remain in backups for up to 30 days. This must be stated to the requester.
- **CI deploy credentials:** one Cloudflare token in GitHub secrets can deploy and migrate production. Production deploys require a GitHub Environment reviewer, and the job refuses a commit that did not run on staging. Keep the token scoped to Workers, D1, R2 and Queues for this account only. **configured, never run**
- **Supply chain:** `pnpm audit` blocks on high+, license allow-list blocks, Renovate (once installed) raises updates after a 3-day delay. Four moderate build-time advisories are open (RUNBOOK, "Dependencies").

## 10. Chunk 9 hardening review (2026-12-22)
- Pattern secret scan of the working tree found only the retired prototype admin key (in `legacy/app` and old docs). Removed from all current docs. `legacy/app` was deleted from the repo on 2026-12-22 (archived outside it). **gitleaks and a git-history scan were not run** (no gitleaks binary; the checkout's git metadata is broken). Treat the old key as compromised and rotate/retire it at its host.
- `pnpm audit`: 0 high/critical, 4 moderate in build/dev tooling (see T24).
- Admin and public-site CSP are enforced (E2E asserts no violations). A report-only phase was not run.
- ASVS L1 checklist, `/security-review` and an external review were **not** performed.

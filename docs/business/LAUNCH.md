# Launch checklist

Order matters. Steps marked **Owner** need your accounts or your decision; they are not automated and nothing here has been done for you.

## A. Infrastructure (Owner, about 1–2 hours; details in `docs/RUNBOOK.md`)
1. Create Cloudflare D1, R2 and queue for staging and production; put the ids in `apps/api/wrangler.jsonc`.
2. Domain, DNS and TLS on Cloudflare; set the real origins in `wrangler.jsonc` and `PUBLIC_ORIGINS`.
3. Set secrets with `wrangler secret put` per environment (names only in `docs/HANDOVER.md`). Create a Turnstile widget and a Resend sending domain.
4. Create the owner account once: `pnpm --filter @named-local/api owner:create --remote --env production`. Enable TOTP.
5. Deploy staging, then run `docs/REHEARSAL.md` steps against it. **Verify the first sign-in on the deployed Worker** (password hashing needs Workers Paid).
6. Create the Sentry projects and set `SENTRY_DSN`.

## B. Business (Owner)
1. Check the name "Named Local" in your company register and a web search before buying a domain.
2. Register the business as your country requires; separate bank account.
3. Create a payment link for $349 and $249 at your payment provider. Never put payment credentials in this repo or give them to Claude.
4. Fill `apps/web/site.config.json` (`siteUrl`, owner name, address, email). The production build refuses to run while placeholders remain.
5. Have a lawyer read terms, refund, privacy and cookies; then set `legalReviewed: true`.
6. Close the unverified items in `CLAIMS.md` or leave them off the site.

## C. Go-live gate
- Production has no demo data (`POST /api/admin/demo` is refused there; confirm the Leads list is empty).
- Staging rehearsal passed; backup restore timed on the real thing (`docs/RUNBOOK.md`).
- The retired prototype admin key is rotated or the prototype host is switched off (see HANDOVER, "Rotation").

## D. First clients
Use `ops/01-intake.md` → `ops/05-problems.md`. Contact only people who asked or who you speak to one at a time; stop and delete their details the same day if asked. Compliance notes: `files/acquisition/05-compliance.md`.

# Marketing, ads and retention playbook

Everything here is wired in code. What is left for you is accounts and money (see "Owner to-do").

## What exists
| Need | Where |
|---|---|
| Ad landing page (noindex, not in sitemap) | `/lp/ai-check/` |
| Where each lead came from (channel, campaign, ad-click kind, landing page, referrer) | stored on every web lead; shown in Admin → **Marketing** |
| Ad spend entry, cost per lead, cost per customer, revenue per channel | Admin → Marketing |
| Retention to-do list: re-check due, offer Watch plan, review ask, referral ask, win-back | Admin → Marketing (bottom card) |
| Cookie banner that blocks Google/Meta tags until Accept | `Tracking.astro`; "Cookie choices" link in the footer |
| Conversion events (`lead_submitted`) to Plausible, GA4, Google Ads, Meta | `LeadForm.tsx` → `window.nlTrack` |
| Owner alert email shows source and campaign | API `POST /api/leads` |

## Tag every ad link (this is what makes the numbers work)
```
https://YOURSITE/lp/ai-check/?utm_source=google&utm_medium=cpc&utm_campaign=pool-repair-phoenix&utm_content=ad1&utm_term={keyword}
https://YOURSITE/lp/ai-check/?utm_source=meta&utm_medium=paid_social&utm_campaign=pool-owners-phoenix&utm_content=video1
```
Rules: lowercase, no spaces, `utm_source` equals the **Channel** you type in Admin → Marketing → Ad spend (`google`, `meta`, `tiktok`, `email`, `facebook-group`). Leads without tags are labelled `ref:<site>` or `web`.

## Enable tracking (Vercel project env vars, then redeploy)
`PUBLIC_GA4_ID`, `PUBLIC_GOOGLE_ADS_ID`, `PUBLIC_GOOGLE_ADS_LEAD_LABEL`, `PUBLIC_META_PIXEL_ID`. Leave empty to ship with no ad tags and no banner. The CSP, cookie notice and privacy notice adjust themselves to what is configured.
In Google Ads create a conversion action "Lead" (website) and copy its label; in Meta Events Manager pick the standard event `Lead`. Mark `generate_lead` as a key event in GA4.

## Budget discipline (from `docs/GO-TO-MARKET.md`)
Do not scale spend before one real before/after exists. Start at $10-20/day on one channel, one city, one campaign. After 14 days read Admin → Marketing: if cost per lead is under about $25 but cost per customer is high, the problem is follow-up (Dashboard → follow-ups), not the ad. Kill a campaign after 30 leads with 0 customers.

## Retention routine (10 minutes, twice a week)
Open Admin → Marketing → *Retention*:
- **Re-check due**: Watch client with no check for 35+ days. Run it, send the delta.
- **Ask for a review** (day 14-45): one short message, link to your Google profile; ask permission to use the before/after in `apps/web/src/data/proof.ts`.
- **Ask for an intro** (day 30-60): "who is one other pool company owner that would want to see this?"
- **Offer Watch plan** (day 30-120, paid but no monthly): send their latest score and what moved.
- **Win back** (lost 30-180 days ago): one message with a fresh check result. No discount.
Contact people one at a time. Anyone flagged "No marketing email" gets a call or nothing. There is no bulk mailer on purpose (see `docs/business/files/acquisition/05-compliance.md`).

## Owner to-do (needs you)
1. Create Google Ads / Meta Ads accounts and billing; create the conversion actions above.
2. Add the four `PUBLIC_*` ids in Vercel.
3. Real `siteUrl`, payment links, lawyer read of legal pages (`docs/business/LAUNCH.md` B).
4. Paste a real case study into `proof.ts` once permission is given.
5. Ad creative and copy: reuse only claims that pass `docs/business/CLAIMS.md`.

## Known limits
- Ad spend is not included in the JSON backup/export yet (leads' attribution columns are in D1 and in D1 Time Travel). Keep your ad platform as the source of truth for spend.
- Attribution is first-touch, stored 30 days in the visitor's browser; cross-device journeys are not stitched.

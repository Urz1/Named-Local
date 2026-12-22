# Start here — Named Local

Read this first, then `LAUNCH.md` (what to do before the first client), then `../HANDOVER.md` (how to run it day to day).

## What the business is

A one-person service for pool service and repair companies. You check whether AI tools (ChatGPT, Google AI, Gemini, Perplexity) name a business for 10 customer questions × 4 tools × 3 runs, score it out of 100 (40 AI mentions / 20 Google profile / 15 reviews / 10 listings / 15 website), fix the business's own information, and re-check on day 14 and day 30. The client gets a private report link.

Prices: Free check $0 · AI Visibility Fix $349 once ($249 launch price for the first five) · Fix + Watch $549 once + $149/month · Watch $149/month. Full terms: `OFFER.md`.

**What it is not.** It does not control AI answers. It does not promise any mention, ranking or number of customers, and a report never says a change *caused* a result. It does not buy or fake reviews and does not run ads.

## What exists

| Part | Where | State |
|---|---|---|
| Public site, 5 guides, legal pages, lead form | `apps/web` | Built, tested locally; not deployed by this work |
| Admin (pipeline, checks, scoring, fix pack, evidence, report publishing, backup export) | `apps/admin` | Built, tested locally |
| API, database, backups, health watchdog | `apps/api`, `packages/db` | Built, tested locally; no production Cloudflare resources were created or touched |
| Scoring and report wording | `packages/core` | Unit-tested |

## Market claims

Nothing on this site or in these docs states a market statistic as fact unless it is in the table in [CLAIMS.md](CLAIMS.md) with its status. Several are **unverified**. The older versions of this page quoted figures (adoption rates, agency prices, cold-email reply rates) that had no checked source; they were removed.

## Biggest risks

- **Nothing is proven yet.** No client has paid and no fix is shown to move an AI answer.
- **One person.** You are sales, delivery and support.
- **Legal pages are drafts** until a lawyer has read them (`legalReviewed` in `apps/web/site.config.json`).
- **Cold outreach is hard.** Start with calls and referrals, one at a time, never bulk.

## Stop rule

0 paid after 8 free checks and 15 conversations → stop and reconsider the offer before spending more.

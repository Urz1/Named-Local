# Assisted check: what is automated and what is not

Chunk 7. **Manual in a clean browser is still the source of truth.** The assist is optional and only
saves typing and clicking; it cannot change a score on its own.

## The short version

| Step | Automated? | Notes |
|---|---|---|
| Ask the 10 questions on ChatGPT, Gemini, Perplexity | Yes, through their **official APIs** | 10 questions × 3 tools × 3 runs = **90 runs**, queued one at a time |
| Ask Google AI (AI Overviews / AI Mode) | **No, always manual** | There is no API. Gemini with Search grounding is *not* the same product, so it is never used as a stand-in |
| Read the answer and list who was named, in order | Yes, one structured-output LLM call per answer | Output is validated against a schema; anything else is an error, not a guess |
| Decide whether the **client** was named | Partly | Exact name / alias / phone / website domain → pre-filled "named". Merely **similar** names are never decided by the machine: you answer yes/no |
| Put the result in the score | **No, never automatic** | Only runs you press *verify* on can count, and only when you press *Apply* |
| Google profile, reviews, listings, website scores (the other 60 points) | **No** | Still entered by hand |
| Screenshots / evidence | **No** | Still captured by hand; API answers are not screenshots and are not shown to clients |
| Day-14 / day-30 re-check **reminders** | Yes (daily Cron Trigger) | A morning email lists what is due. It does **not** run the re-check |
| The re-checks themselves | Manual, or assisted exactly like the baseline | Same 90 runs, same verification |

## Honesty rules built into the code

1. **Every assisted answer is `source = api`.** A database `CHECK` constraint makes any other value
   impossible, and every screen shows: *"Source: API. Answers from the official APIs can differ from
   what the consumer apps show a real customer. They count toward the score only after the owner
   verifies them."*
2. **Verified-only.** `aggregateVerified` (core) ignores unreviewed and rejected runs. A question/tool
   cell needs all 3 runs verified, otherwise it is listed as "left out" and not scored, unless you tick
   "allow partial cells". Tests: `packages/core/src/assist-run.test.ts`, `packages/db/test/assist.test.ts`.
3. **No auto-verify of doubtful matches.** A candidate name that is similar but not equal
   ("Blue Wave Pool Service" vs "Blue Wave Pools") leaves the run *undecided*; verifying it without a
   yes/no is refused (HTTP 409). `a` = "yes, and remember it as an alias" so the next run matches by
   itself.
4. **Nothing is claimed about cause.** Results are "named / not named in these runs", same wording as
   before. The client report text is unchanged. **The client report does not say which cells came from
   an API** (the report wording is fixed); if you used the assist, say so in the report summary you
   write. The check's internal note records it.
5. **Dry run first, live calls off by default.** A fresh install can only plan and estimate.

## Review screen (Lead → *Assisted check*)

Side by side: the parsed API result (matched name and position, other businesses named, model +
version, cost) next to the **manual** result for the same cell, with the raw answer underneath.

Keyboard (click the review area first): `j`/`k` next/previous run · `]`/`[` next/previous cell ·
`Enter`/`v` verify as parsed · `y` / `n` verify as named / not named · `a` named + remember alias ·
`Shift+V` verify every undecided run in the cell · `x` reject · `u` undo. Shortcuts are ignored while
a text field has focus. Everything is also clickable.

## Name matching

Compared (case, punctuation, "&"/"and", "LLC/Inc/The" ignored):

- business name and **aliases** → `match`
- **phone** (last 10 digits) → `match`
- website **domain** (`www.` and paths ignored; shared platforms such as facebook.com or yelp.com only
  count with the page segment, so one Facebook page never matches another) → `match`
- otherwise token similarity on the *distinctive* words (trade words like "pool", "service", "LLC" are
  ignored; one typo tolerated in long words); ≥ 0.6 → `ambiguous`, else `none`.

Known limits: a client with a very generic name ("Pool Pros") will produce many ambiguous cells; add
aliases and a phone number. A phone number the answer never mentions cannot help.

## Cost guard

- **Per-check cap** (default $5, hard ceiling $50) and **per-day cap** (default $10, hard ceiling $100,
  UTC day, all checks together). Change them in the *Assist settings* card; the ceilings cannot be
  raised from the UI or API.
- **Enforced in the database, not in a loop.** Before each run, a single `UPDATE … WHERE
  (sum so far) + estimate <= cap` reserves its estimated cost against both caps. Two consumers cannot
  both squeeze under a limit. When the guard says no, the run is parked as `skipped_budget` and **no
  provider is called**. Queue concurrency is also 1.
- The reservation is an **upper bound** (max output tokens + one search fee). When the run ends it is
  replaced by the **actual cost** from the provider's reported token usage. Failed runs record what was
  really spent (an answer that was paid for but could not be parsed keeps its cost and its text).
- **Dry run** (`POST /api/admin/leads/{id}/assist/jobs`, the default) shows run counts per tool, the
  upper-bound estimate, how many runs fit under the caps and which cap stops it. It writes nothing and
  calls nothing.
- **Live calls are off** until you tick it in settings. Switching it off again cancels queued runs.
- Every cost is stored per run (`assist_runs.cost_micros`, micro-dollars). Totals per check and per day
  are shown on the lead and come from the same column the guard uses.
- **Prices are placeholders** (deliberately high) until you set `ASSIST_PRICING_JSON`. Provider prices
  change; check each pricing page. With wrong low prices the *estimate* is wrong, but the hard
  ceilings and the provider-side spend limits you should also set remain your backstop.

## Setup (once)

1. Create the queues: `wrangler queues create named-local-assist-dev` (and `-preview`, `-prod`).
2. Set secrets per environment: `wrangler secret put OPENAI_API_KEY` (also used by the parser),
   `GEMINI_API_KEY`, `PERPLEXITY_API_KEY`. A tool is offered only when its key **and** model are set.
3. Set the model names as variables (not secrets): `ASSIST_MODEL_CHATGPT`, `ASSIST_MODEL_GEMINI`,
   `ASSIST_MODEL_PERPLEXITY`, `ASSIST_MODEL_PARSER`. They are **not defaulted**: use each provider's
   current names; the exact version the provider reports is stored on every run.
4. Set `ASSIST_PRICING_JSON` (shape in `apps/api/.dev.vars.example`).
5. Set a spending limit **at each provider** as well. Our cap protects against our own bugs; theirs
   protects against a leaked key.
6. Deploy, then open a lead → *Assisted check* → **Dry run**. Check the numbers, then tick *Allow live
   API calls* and start. Start with one lead.
7. Before trusting results, run `pnpm --filter @named-local/api assist:record --yes` once (about 4
   calls, a few cents). It saves one real response per provider to `test/fixtures/assist/recorded/`;
   diff them against the fixtures in `test/fixtures/assist/` and fix the parsers if a shape differs.

## Reminders and the morning digest

One Cron Trigger (`0 13 * * *` UTC, production only) runs `runMorningJob`:

1. marks `running` assist rows left behind by a crashed consumer as failed (keeping their reserved cost);
2. emails `OWNER_ALERT_EMAIL` the **day-14 and day-30 re-checks** due tomorrow, today or overdue
   (counted from the baseline check date; clients only = status *won* or *paid*, not *lost*; a recorded
   day-30 closes day-14), plus **call follow-ups** due today or earlier (latest call per open lead).

No email is sent when nothing is due. One digest per UTC date (a `digest_log` row), so a doubled or
retried trigger never repeats it; a failed send releases the claim. It can be switched off in settings.
Test locally with `wrangler dev --test-scheduled` and `curl "http://localhost:8787/__scheduled"`.

## What is NOT covered (said plainly)

- **Fixtures are hand-written from provider docs, not recorded from live traffic** (no keys here). CI
  proves our code handles those shapes; it cannot prove the shapes are what the providers send today.
  Step 7 above closes this gap. Until then, treat the first live job as a trial.
- API answers can differ from consumer apps (different model, no personalisation, no location, no
  conversation memory). That is why they are labelled and verified, and why manual stays authoritative.
- The parser is an LLM and can be wrong; verification is the control, not the parser.
- The backup/export (`GET /export`) does **not** include assist runs yet. Raw answers are re-askable
  but cost money; export before purging a lead if you want to keep them.
- Retry of a failed run asks the provider again and costs again (still under the caps).
- Re-parsing a stored answer with a different parser is not built; correct it by hand instead.

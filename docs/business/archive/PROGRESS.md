> **ARCHIVE (Chunk 9).** Written for the old prototype. Claims here were not re-verified and may describe features that no longer exist. Do not rely on it; see ../START-HERE.md.

# PROGRESS

Running log. Updated after each finished step. Newest entry at the top.

## Current state (21 Dec 2026, night)

- **Business:** Named Local — AI visibility checks and fixes for pool service and repair companies.
- **Status:** Working web app deployed to a **preview** address. Production site not published.
- **Preview:** https://named-local-fy38ci-preview.freebuff.site (public site: `/`, back office: `/app`, client report: `/report?t=…`)
- **Admin key:** `[retired prototype key, rotated]` (stored as a secret in the preview; fallback in code)
- **Default launch city:** Phoenix, Arizona (see Step 2 — Tampa has a direct competitor)
- **Money spent:** $0
- **Anything sent to anyone:** No

## Decisions made alone, with reasons

| Decision | Reason |
|---|---|
| Keep the business idea: AI visibility service for pool companies | Research still shows the largest gap in a high-value trade (75% of pool companies not named by AI). Paid pool-specific competitors now prove demand. No better idea found for a solo, zero-cost start. |
| Keep the name "Named Local" | Clear and plain. The user must check it is free in their country (see NEEDS-ME.md). |
| Change default city from Tampa to Phoenix | Competitor check found Pool Pros Marketing (poolpros.io) based in Tampa, selling the same service to pool companies from $3,000/month. Phoenix is a large pool market with no known pool-specific competitor. |
| Compete on one fixed price and done-for-you fixes | Competitors charge $297 setup + $79–$297/mo, $159–$199/mo, or $3,000/mo. Our $349 once (launch $249) with day 14 and day 30 re-checks is the clear gap. Never claim "we are the only ones". |
| Demo lead uses invented businesses ("Desert Sun Pool Service", "Cactus Pool Co") and says "SAMPLE / invented data" | Standing rule: never invent customers, reviews or statistics and pass them off as real. Sample data is labelled. |
| Remove the placeholder email from the public site | A fake address looks unfinished. The working form is the only contact route until the owner gives a real email. |
| Preview deployment kept on, production not published | Preview is a test address for this project, not a public launch in the user's name. Publishing production needs the user (standing rule). |
| **Attack survived; keep the idea; change the channel order (21 Dec, late night)** | Investor attack (files/10) found no proven-fatal reason. Two serious risks: owners may not pay $349; fixes may not move AI answers in 30 days. Both testable for $0 in 3 weeks. Cold-email economics are too weak to be the main channel (0.15%–0.5% positive replies). Fix: phone calls first, partner referrals second, email as follow-up only. Qualification gate added: 50+ reviews, website, phone. Written kill rule. |
| **Cold email removed as the main channel** | Public 2026 data: Instantly 3.43% any reply; Sales.co 0.147% interested per email; Reachdome 0.16% real replies from local businesses. The old plan's "100 checks → 25–35 replies" was wrong by about 10×. Corrected in files/02 §12. |

## Log

### Step 30 — Loop check and final verification (22 Dec, night)
- I was looping on small polish (setup checklist, invoice printer, 404, favicon, backup reminder). Changed approach: stopped adding features; remaining blockers are all owner items (publish, payment link, registration, customers, lawyer, domain, email alerts).
- Final verification: all 20 public pages return 200, smoke test passes, JS syntax OK, demo re-seeded (7 leads), canonical/SEO URLs now point to the production address.
- Nothing I control is left to build. Next move is the owner's: open START-HERE.md.

### Step 29 — START-HERE.md (22 Dec, night)
- Wrote START-HERE.md: one page, plain language, no hype. Covers what the business is and why, what exists and works, today's tasks (~2 hours), biggest risks, first revenue target.
- Nothing spent or published.

### Step 28 — Weakness rounds (22 Dec, night)
- Round 1 fixed 8 controllable items (security hardening, rubric, free-check procedure, report honesty, 404/favicon).
- Round 2 fixed 1 more (backup reminder). Skipped app-split and UI tests as non-launch-blockers.
- Wrote WEAKNESSES.md: remaining 10 items all need the owner. Nothing I control left.
- Smoke test passes; demo re-seeded.

### Step 27 — Audit (22 Dec, night)
- Wrote AUDIT.md: all 62 items checked against files/code/pages. 51 I-control items verified done, 11 owner items open, 0 partly done or missing. No fixes needed.
- Nothing spent or published.

### Step 26 — LAUNCH.md (22 Dec, night)
- Wrote LAUNCH.md: 11 ordered steps, 2-hour budget, most important first (publish production), exact commands and copy-paste text, done-when list.
- Nothing sent or published.

### Step 25 — Financial model (22 Dec, night)
- Wrote files/finance/01-model.md: cash costs $0, time cost model, break-even (1 paid Fix in cash; ~10 Fixes/month for $2,000 net), three scenarios (bad/expected/good), assumptions marked, first revenue milestones.
- Plain answer: yes, it can pay for your time, but only at a few Fixes per month; even the good month nets ~$1,700 for 62 hours. Honest part-time income, not a windfall.
- Nothing spent.

### Step 24 — Red-team QA (22 Dec, night)
- Wrote QA-REPORT.md: 0 critical, 0 high, 2 medium (fixed), 4 low (fixed), 9 verified-safe items, plus 4 open owner items.
- Fixed: admin login rate limit (5/15min), wipe-demo marker (business LIKE 'Sample:%'), amount cap, plan validation, unverified email claim in templates and mailto.
- Verified safe: XSS (esc), SQL injection (parameterized), honeypot, rate limit, admin auth, report 404, check clamping, wipe protects real leads, all links 200, mobile, claim accuracy (SOCi 52%/9%, Local Falcon 64% and 75.3%).
- Smoke test passes. Demo re-seeded (7 leads). Nothing sent.

### Step 23 — Sales process (22 Dec, night)
- Wrote files/sales/: 01-discovery-call.md (10-15 min script, 7 steps), 02-objections.md (top 10 with honest answers), 03-proposal-template.md, 04-follow-up-sequence.md (5 touches over 2 weeks), 05-role-play-notes.md (3 difficult-customer rounds with improvements applied to the script).
- Role-play found and fixed: agency-burn needed specific differences not slogans; AI-skeptic needed listening not arguing; price+guarantee needed separate answers and a clear scope.
- Nothing sent.

### Step 22 — Content, SEO and AI readability (22 Dec, night)
- Added 5 guide pages answering real questions from the customer research: why-pool-company-not-on-google, google-business-profile-pool-company, get-google-reviews-pool-company, first-20-pool-customers, does-chatgpt-recommend-pool-companies, plus a guides index.
- Added /sitemap.xml, /robots.txt, /llms.txt. Added canonical, og, twitter and schema.org tags to the home page and guides. Added a Guides link to the home nav and footer.
- Wrote files/content-record.md documenting what each piece is meant to achieve.
- No keyword stuffing. No invented statistics, customers, awards or case studies. Nothing published in the user's name.

### Step 21 — First ten outreach messages (22 Dec, night)
- Wrote files/outreach/01-messages.md: 10 tailored first messages for real Phoenix prospects, each with the reason picked, verified facts used, claims-to-verify notes, two follow-ups, and an opt-out line. AI-visibility claim is written as an offer (not a stated fact) because no check has been run yet.
- Wrote files/outreach/02-tracking-sheet.md: status tracking for the ten prospects, follow-up due dates, weekly totals.
- Updated NEEDS-ME.md item 14 with the new files. Nothing sent.

### Step 20 — Customer acquisition package (22 Dec, night)
- Designed 3 zero-cost channels: phone calls to owners (primary), partner referrals (supply stores, builders, realtors, property managers), and personalised email only to publicly listed addresses.
- Prepared files/acquisition/: 01-channels.md, 02-lead-list.md (31 real Phoenix pool companies with ratings/reviews/websites/maps links), 03-templates.md (phone, voicemail, SMS, email x2, partner visit, price reply, opt-out), 04-two-week-plan.md (14-day daily checklist with day-by-day), 05-compliance.md (anti-spam + honesty rules).
- Marked user-only steps in NEEDS-ME.md item 14. Nothing was sent.

### Step 19 — Legal and trust pages (22 Dec, night)
- Added /terms, /refund, /cookies, /about pages in plain English. Updated footers on index, privacy, report and the new pages to link to all of them.
- /cookies is short because the site uses no cookies (admin key lives in browser local storage only; no analytics or ad scripts).
- /about does not claim credentials, awards or customers that do not exist; it says business details will be added once registration is done.
- Marked lawyer review, business registration, and cookie-consent follow-up in NEEDS-ME.md item 13.
- Verified all four pages return 200 on the preview (after cache cleared). Nothing sent, spent or published in your name.

### Step 18 — Dashboard made useful + demo data (22 Dec, night)
- Added a Dashboard tab (default) to /app with: stage breakdown (clickable, filters pipeline), follow-up reminders with reasons and days since update, delivery status table (tasks done/13, baseline/day14/day30, last score), revenue tracking (collected, invoiced, pipeline, MRR, paid-client table), and key numbers (total leads, new, free checks, calls booked, won, lost, tasks done, watch clients) plus gate-test targets.
- Added server endpoints: GET /api/admin/dashboard, POST /api/admin/seed-demo (7 labelled SAMPLE leads across stages with checks/tasks/reports), DELETE /api/admin/wipe-demo (removes only SAMPLE leads).
- Added "Seed demo data" and "Wipe demo data" buttons in the dashboard. Demo data is labelled "SAMPLE — demo data. Delete before going live."
- Added app/seed-dashboard.py for local testing.
- Verified in browser: dashboard renders, seed/wipe work, mobile (390 px) no overflow. Smoke test passes. Preview redeployed (deploy-preview-0019); dashboard seeded (7 demo leads).
- Nothing sent, nothing spent, nothing published in your name.

### Step 17 — Lead flow hardened and tested end to end (22 Dec, night)
- Server: added IP rate limit (30/hour), stronger input validation (phone length, website spaces, field caps), honeypot spam trap. Added admin endpoint to reset rate limits.
- Client: success message now states next steps. Form already shows server errors.
- Verified in browser: form submit -> success message; lead appears in dashboard with status "New".
- Wrote `app/test-lead-flow.py`: 15 tests covering valid submit, dashboard status, status changes, missing business/contact, bad email, short phone, website spaces, honeypot non-storage, XSS name stored raw, stats, export, delete cleanup, rate limit 429. All pass.
- Smoke test updated for new phone validation; passes. Preview redeployed (deploy-preview-0018); demo re-seeded (report token `1a3f22cfbb884e419e6b2374`).
- Nothing sent, nothing spent, nothing published in your name.

### Step 16 — Landing page rewritten for a 10-second read (22 Dec, night)
- New headline: "You do good work. AI does not know you exist." Subheading leads with the pain, not the label.
- Sections cut to 3 steps (Check, Fix, Re-check). Comparison table moved into a collapsible block. Offer section folded into price/FAQ.
- FAQ now answers 8 objections from customer research: guarantee, agency burn, Maps still works, time, reviews with few customers, AI answers vary, one trade, payment.
- Removed generic AI-marketing phrasing. Proof kept: 3 stats with US sources.
- Mobile checked at 320/390/768 px: no horizontal overflow on landing, app or report. Form submit verified (success message shown).
- Smoke test passes; preview redeployed (deploy-preview-0016); demo re-seeded (report token `3b118bfd574b4dcda2ea6524`).
- Nothing sent, nothing spent, nothing published in your name.

### Step 15 — Operations runbooks written (21 Dec, night)
- Created `ops/` with 5 runbooks (intake, delivery, quality checks, delivery, problems) plus 10 templates (free check, agreement, invoice, report, handoff, review request, scripts A-E, support replies).
- Describes how a request comes in, the 13 tasks in order, quality gates, delivery order, and problem handling.
- Marks what is automated (scoring, report link, task tracking, Fix pack) and what is manual (AI checks, emails, calls, access changes).
- Copied to `files/ops/` so it appears in chat sources.
- Nothing sent, nothing spent, nothing published in your name.

### Step 14 — Five-customer end-to-end test + placeholder removal (21 Dec, night)
- Ran 5 realistic made-up pool companies through the full flow on the preview: public form → admin patch → baseline check (10 questions × 4 tools × 3 runs) → report save → all 13 tasks ticked → public report verified (score, competitors, 13 done items, no email/phone leak) → export verified → day-14 re-check verified (before/after). All 5 passed. Test leads cleaned up.
- Removed the only product placeholder: the privacy page's bracketed "[Owner: add your legal name…]" is replaced with a working contact route (home-page form + reply to our emails). Updated NEEDS-ME item 11 to optional.
- Smoke test passes; preview redeployed (deploy-preview-0015); demo re-seeded (report token `ffed6ee7fa0b4efeab6ee56c`).
- Nothing sent, nothing spent, nothing published in your name.

### Step 13 — Phone layout fixed (21 Dec, night)
- P5 done: at 390 px width the landing, back office and client report no longer scroll sideways. Fixed the back-office header (`.top` now wraps) and added `overflow-x:hidden` on body plus `max-width:100%` on the table scrollers.
- Tests: landing/back office/report all return `overflow:false` at 390 px; smoke test passes; preview redeployed (deploy-preview-0014); demo re-seeded (report token `064577a8e63d451c9cebed01`).
- Next executable tasks with no owner dependency: none left (P3 needs production; W2/W3/O1/O2 need owner or production). Waiting on you for L1 and L4.
- Nothing sent, nothing spent, nothing published in your name.

### Step 12 — Implementation plan + first tasks executed (21 Dec, night)
- Wrote `PLAN.md`: 7 workstreams (legal, product, website, acquisition, delivery, operations, metrics), 30+ tasks, each with owner, exact output, test, time estimate and dependencies; execution order; lists what I can do now vs what needs the owner.
- Executed P1 (audit copy vs OFFER.md): synced stale `files/website/index.html` to the updated landing page; verified prices in `app/public/app.html`, `report.html`, `privacy.html` and client kit all match OFFER.md. No mismatches found.
- Executed P2 (smoke test on preview): passed.
- Executed P4 (dry-run delivery on sample lead): ticked all 13 checklist items, back office shows "13 of 13 done". Re-seeded demo (report token `a78b7345021540cab9ccfc3a`).
- Blocked on owner: L1 (name check), L4 (city), L7 (publish production), and all acquisition tasks. Under 30 minutes of owner time (L1 + L4) unblocks the rest.
- Nothing sent, nothing spent, nothing published in your name.

### Step 11 — Offer designed and published (21 Dec, night)
- Wrote `OFFER.md`: full service definition — who it is for / not for, Free AI Check, AI Visibility Fix ($349 once per location), Fix + Watch ($549 once), launch offer ($249 for first 5), what is not included, honest guarantee (work, not AI), price reason, comparison table vs 11 alternatives, intake list, payment terms.
- Made the landing page match `OFFER.md` word for word: updated how-it-works steps, price grid bullets, FAQ guarantee, and added a new "The full offer" section with the 10-item include list, 8-item not-included list, 4-point guarantee, price reason, and 12-row comparison table.
- Tests: landing JS syntax OK; smoke test passes on preview; preview redeployed (deploy-preview-0012); demo re-seeded (report token `969313d5ee484c42ac333fe9`).
- Nothing sent, nothing spent, nothing published in the owner's name.

### Step 10 — Competitor map (21 Dec, late night)
- Wrote `COMPETITORS.md`: 14 direct competitors (pool-specific), 7 pool-builder agencies, 3 groups of indirect rivals (AI visibility software, general agencies, paid-lead platforms), free substitutes, complaint themes, gap test table, switch reasons, watch list, sources, unverified list.
- Verdict: **a gap exists, narrow:** no one sells a fixed-price, one-time, done-for-you AI visibility fix with day-14 and day-30 re-checks to one-truck pool firms. **Idea stays.**
- New facts: Pool Profits is based in **Scottsdale, AZ** (same metro as our launch city) and sells a $197/mo CRM + community at $29/mo; Come Through Media publishes **$297 one-time setup** plus plans at $497+$79/mo, $997+$346/mo, $1,997+$1,044/mo; FoundByName sells done-for-you AI visibility at **$249/mo** (launch price, $299 from 1 Jan 2027); Pool Monopoly owner reports: ~$1,000/mo + $40/day ads, $210/lead, $5,000 in ~6 weeks; Pool Pros Marketing has an Arizona page; oGoing.ai: $199/mo or $159/mo yearly, monitor $14.95/mo, one-off scan $19.99.
- Closest threats to the gap: Come Through Media (price), Pool Profits (local), owners doing the free parts themselves.
- No app changes needed. No money spent, nothing sent.

### Step 9 — Deeper customer research (21 Dec, late night)
- Wrote `CUSTOMER-RESEARCH.md`: exact customer in one sentence + fit and anti-fit checklist; 10 places they gather; 10 pains ranked by frequency with verbatim quotes and sources; wants, objections, what they already pay; 7 actions; unverified list; source list.
- Key findings: owners' loudest pains are "phone not ringing / invisible" (9 sources), "agencies overpromise" (7), "ads cost too much" (6). "AI recommends competitors instead of me" is loud among small businesses (9 sources) but **not found among pool owners** (marked unverified for pool). Official: OpenAI launched ChatGPT Business Hub (10 Nov 2026, free claim + insights; claiming does not guarantee placement).
- Acted on findings: added "ChatGPT Business Hub: claim profile" to the delivery checklist (now 13 items) and step 8 of the Fix pack 30-day plan; noted pitch order (pain first, AI as evidence) and "never advise paying for reviews" in files/05 §J.
- Tests: JS syntax OK; smoke test updated to 13 tasks and passes locally and on preview; preview redeployed (deploy-preview-0011); demo re-seeded (new report token `3a34e4e318f041a2994d9faa`).
- Nothing sent, nothing spent, nothing published in the owner's name.

### Step 8 — Investor attack, verdict, and channel fix (21 Dec, late night)
- Wrote `files/10-investor-attack.md`: 10 failure reasons, each with evidence for/against, what would prove it wrong, cheapest test, risk level. Verdict: **survives for now, no reason proven fatal**; two serious risks (price acceptance, 30-day effect) testable for $0.
- Corrected the plan: phone-first + partner referrals; cold email is follow-up only. Realistic numbers from public 2026 benchmarks (Instantly, Sales.co, Reachdome, Woodpecker). Qualification gate: 50+ reviews, website, phone. Three-week gate test with a kill rule (50 calls → 15 talks → 8 free checks → 2 paid; 0 paid = stop and use a fallback).
- App: added Script E (partner intro) to the Scripts tab; Playbook tab now says phone-first and shows the gate numbers.
- Updated `files/02-business-plan.md` (§12), `files/08-client-kit.md` (§H), `NEEDS-ME.md` (#9), `DONE-CRITERIA.md` (6.9 added → 62 items: 51 done, 11 owner).
- Tests: JS syntax OK; preview redeployed (deploy-preview-0010); browser check of 5 scripts and the new Playbook text.
- Nothing spent, nothing sent, nothing published in the owner's name.

### Step 7 — DONE-CRITERIA.md created and every owner-doable item closed (21 Dec, night)
- Wrote `DONE-CRITERIA.md`: 61 checklist items in 9 areas. 50 done (everything I control), 0 in progress, 11 owner-only (all in NEEDS-ME.md).
- Added backup export: `GET /api/admin/export` + "Export backup" button in Pipeline; 401 without key; smoke test extended; browser download `named-local-backup-2026-12-21.json` triggered.
- Added `/privacy` page (legal placeholder for owner) and linked it from site footer, report footer.
- Added support reply templates and weekly scorecard to `files/08-client-kit.md`.
- Wrote `files/09-phoenix-demand.md`: Phoenix pool market from public data ($406M revenue, ~865 employer firms, ~1,017 licensed pool businesses, ~580k pool homes).
- Added `app/seed-demo.py` (re-seeds the labelled sample lead).
- Fixed smoke-test default admin key to the current key.
- Tests: local smoke test passed; preview smoke test passed; browser checks passed (privacy link, export download + toast, report privacy link).
- Preview redeployed (deploy-preview-0009). Demo re-seeded with new report token: `/report?t=87dcd7a5cc534da28a806916`.
- NEEDS-ME.md gained items 11 (privacy legal details) and 12 (optional new-lead email alerts).

### Step 6 — Client kit + site claims check (21 Dec, night)
- Added `files/08-client-kit.md`: Phoenix prospect worksheet (map searches, tracker rules, daily targets), sample invoice, short client agreement with the no-guarantee clause, day-30 handoff one-pager, and a claims check for every number on the public site.
- Confirmed on the live preview that the Fix pack title fix is deployed and the sample report link works.
- Nothing was sent, bought or published in the owner's name.

### Step 5 — Docs updated, footer and preview refreshed (21 Dec, night)
- Updated `files/01-research-and-pick.md` (competitor update), `files/02-business-plan.md` (Phoenix default, competitor answers), `NEEDS-ME.md`, `app/README.md`.
- Demo data on the preview re-seeded for Phoenix (one sample lead, labelled as invented data).
- Preview redeployed (deploy-preview-0008).

### Step 4 — Tested the new features (21 Dec, night)
- JS syntax check of `app.html` and `index.html`: OK.
- Browser test on preview: placeholder email gone, form still present; back office opens the sample lead; Fix pack shows 6 blocks; Google description includes business name and city; FAQ has 10 questions; schema parses and has 12 services; copy button shows "Copied".
- New sample client report link works: https://named-local-fy38ci-preview.freebuff.site/report?t=f131c262c9254c99af188982

### Step 3 — Fix pack added to the back office (21 Dec, night)
- New section "5 · Fix pack — copy-paste deliverables" in each lead: Google Business Profile description, 12 services to list, 10-question website FAQ, LocalBusiness schema (JSON-LD), review request text, 30-day action list.
- Facts only the client can confirm stay as brackets `[price]`, `[years in business]` — never guessed.
- Data comes from the lead's own fields (name, city, phone, website).

### Step 2 — Competitor check, city changed (21 Dec, night)
- Found direct pool-specific competitors: Pool Pros Marketing (Tampa, from $3,000/mo), Come Through Media ($297 setup + $79–$297/mo), oGoing.ai ($159–$199/mo), Actual Visibility (Long Island).
- Corrected the earlier wrong claim "almost no one sells this to pool companies".
- New default launch city: **Phoenix, Arizona**.

### Step 1 — Standing-rule files created (21 Dec, night)
- Created `PROGRESS.md` (this file) and `NEEDS-ME.md`.

### Step 0 — Earlier work this run (before standing rules)
- Researched market, chose the business, wrote plan and cross-check (`files/01`–`03`, `05`, `06`).
- Built the full app in `app/`: public site with lead form, back office (`/app`), client report page, API, database schema.
- Fixed 8 bugs found by tests; API smoke test passes locally and on preview; browser flow tested.
- Wrote `files/07-system.md` and `app/README.md`.

## Next steps (planned)

1. Everything I control is done per DONE-CRITERIA.md. Further work needs the owner (NEEDS-ME.md).
2. The owner runs the 3-week phone-first gate test (files/08 §H). Pitch order from CUSTOMER-RESEARCH.md §7: open with the pain they say (phone not ringing, agencies burned me, ads cost too much), then the free-check screenshots. Read the result against the kill rule in files/10.
3. If the gate fails, use a fallback from files/10: sell to multi-truck pool firms/builders; or another Phoenix trade; or sell the system to small agencies.
4. After the owner publishes production: run the smoke test on the production address and set the production admin key secret.
5. When the owner confirms the city, name and email: update site, docs and demo data, redeploy.

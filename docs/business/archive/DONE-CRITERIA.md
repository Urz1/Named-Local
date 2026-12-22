> **ARCHIVE (Chunk 9).** Written for the old prototype. Claims here were not re-verified and may describe features that no longer exist. Do not rely on it; see ../START-HERE.md.

# DONE-CRITERIA

What **100% done** means for Named Local. Last checked: 21 December 2026, night.

**How to read the status:**
- **done** — finished and checked by me.
- **in progress** — partly done, work left that I can do.
- **owner** — only you can do it. These are listed with exact steps in [NEEDS-ME.md](NEEDS-ME.md). Marked "not started" because you have not done them yet.

**Rule I follow:** I keep working until every item marked *not started* or *in progress* that is mine is **done**. The items marked **owner** are the only ones allowed to stay open.

**Current score: 62 items in total — 51 of 51 items I control are done. 11 items are owner-only (not started by you yet).**

---

## 1. Demand is validated

| # | Item | Status | Evidence / note |
|---|---|---|---|
| 1.1 | Independent 2026 studies show people ask AI for local businesses | **done** | BrightLocal 45%, Yext 47%, SOCi 52% (was 6–9% a year earlier) — files/01 |
| 1.2 | Proof that buyers already pay for this service | **done** | Published prices: $49 auto reports to $3,000+/month agencies; pool-specific offers found — files/01 §5 |
| 1.3 | Direct competitors named, with prices and our answer | **done** | Pool Pros Marketing (Tampa, $3,000/mo), Come Through Media ($297 setup + monthly), oGoing.ai ($159–$199/mo), Actual Visibility (Long Island) — files/01 §5, files/02 §11 |
| 1.4 | Launch city chosen with public market data | **done** | Phoenix, AZ: $406M pool-service revenue, ~865 employer firms, ~580,000 pool homes — files/09 |
| 1.5 | Buyer profile and fit rules written | **done** | Owner-run pool service/repair firms, 1–10 workers, 4.0+ rating, website — files/02 §2, files/08 §A |
| 1.6 | No pool-specific competitor found in the launch city | **done** | Search on 21 Dec 2026 found none based in Phoenix — files/09 |
| 1.7 | Live sample of real Phoenix AI answers (how many pool firms are actually invisible) | **owner** | Needs live ChatGPT / Google AI / Gemini checks — first part of the outreach task, NEEDS-ME #9 |

## 2. Product works end to end

| # | Item | Status | Evidence / note |
|---|---|---|---|
| 2.1 | Public website runs on a real address | **done** | Preview live: https://named-local-fy38ci-preview.freebuff.site (production publish is owner: NEEDS-ME #1) |
| 2.2 | Free check form works and validates input | **done** | Browser test + smoke test (missing name/email/phone rejected; honeypot ignored) |
| 2.3 | A form request becomes a lead in the back office | **done** | Browser test: submitted form → "New" lead with "web" source in pipeline |
| 2.4 | Back office login protects all admin data | **done** | 401 without key, 401 wrong key; key stored as Sites secret — smoke test |
| 2.5 | Add, edit, delete leads; move pipeline status; notes | **done** | Browser test + smoke test (delete removes checks, results, tasks, report) |
| 2.6 | Check logger records 10 questions × 4 AI tools with named/runs/who | **done** | Browser test: 10 rows, 40 selects, 40 inputs; saved check stored 40 result rows |
| 2.7 | Score out of 100 is calculated, capped and shown | **done** | 12/120 named → 4/40 AI points, total 38; 40/120 → 13/40, total 65; over-max inputs clamped — smoke test |
| 2.8 | Client report page with a private link, score, gaps, competitors, before/after, print | **done** | Browser test with 2 checks: 65/100, "was …" values shown, client's own name not listed as competitor |
| 2.9 | Public report leaks no contact details | **done** | Smoke test: no email, phone or contact name in public payload; wrong token → 404 |
| 2.10 | Delivery checklist of 12 items per client, saved | **done** | Browser test: ticking saves and shows "x of 12 done" |
| 2.11 | Fix pack generator (profile text, 12 services, 10-question FAQ, schema, review text, 30-day list) | **done** | Browser test: 6 blocks, 10 questions, JSON schema parses, copy works; brackets kept for client-only facts |
| 2.12 | Outreach scripts filled from the chosen lead | **done** | Browser test: name and city filled in 4 scripts; mailto link; Copy → "Copied" |
| 2.13 | Privacy notice page linked from site, report and footer | **done** | `/privacy` live (200), footer link works, report footer links to it; owner legal details still needed (NEEDS-ME #11) |
| 2.14 | Backup export of all data (leads, checks, results, checklist, reports) | **done** | `GET /api/admin/export` (401 without key); smoke test checks contents; browser download `named-local-backup-2026-12-21.json` |
| 2.15 | Works on a phone-sized screen | **done** | Pages use responsive layout; viewed landing, back office, check form and report at narrow width — tables scroll |
| 2.16 | New lead triggers an alert to the owner | **owner** | Needs an email service account. Until then check the Pipeline each morning — NEEDS-ME #12 |
| 2.17 | Production site published at the live address | **owner** | Not published in your name — NEEDS-ME #1 |

## 3. Pricing

| # | Item | Status | Evidence / note |
|---|---|---|---|
| 3.1 | Price list written and the same everywhere (site, app, scripts, invoice, support answers) | **done** | Free check $0 · Fix $349 · Launch $249 (first 5) · Fix + Watch $549 · Watch $149/mo — files/02, 05, 08, site |
| 3.2 | Every price has a reason (competitor comparison) | **done** | files/01 §5, files/02 §11 |
| 3.3 | Launch offer has a limit and a reason | **done** | First 5 clients $249 for a review and permission to share the result |

## 4. Onboarding

| # | Item | Status | Evidence / note |
|---|---|---|---|
| 4.1 | Client intake questions ready | **done** | 10 questions — files/05 §F |
| 4.2 | Short client agreement text with scope, needs and limits | **done** | files/08 §C |
| 4.3 | Invoice template with terms clause | **done** | files/08 §B |

## 5. Delivery of the service

| # | Item | Status | Evidence / note |
|---|---|---|---|
| 5.1 | Step-by-step delivery steps with time boxes | **done** | 8 steps, 7–9 hours first client, 4–5 after — files/02 §5 |
| 5.2 | Test questions fixed and how to run a check | **done** | 10 questions, private window, 4 tools, 3 runs, scoring — files/05 §A–B, Playbook tab |
| 5.3 | Score rubric out of 100 | **done** | 40 / 20 / 15 / 10 / 15 — files/05 §B, app, files/07 §2 |
| 5.4 | Report template and working report page | **done** | Report page tested; template in files/06 |
| 5.5 | 30-day action list and day-30 handoff page | **done** | Fix pack block 6 + files/08 §D |
| 5.6 | No invented facts in deliverables | **done** | Client-only facts stay bracketed; sample data labelled SAMPLE with invented names |

## 6. A repeatable way to get customers

| # | Item | Status | Evidence / note |
|---|---|---|---|
| 6.1 | Prospect rules, map searches and tracker fields | **done** | files/08 §A; "+ Add lead" in back office |
| 6.2 | Daily targets and follow-up rhythm | **done** | Day-by-day table — files/08 §A, files/02 §6 |
| 6.3 | Email, follow-up, phone and objection scripts | **done** | files/05 §C–E, Scripts tab; includes "cannot guarantee" answer |
| 6.4 | Pipeline with statuses and money summary | **done** | Browser test: stats, status filter, paid/collected/MRR — smoke test |
| 6.5 | Referral and review loop | **done** | Review request text; ask for review + 2 referrals in checklist |
| 6.6 | Rules note on marketing email consent | **done** | files/08 §A: one at a time, no bought lists, check local rules |
| 6.9 | Investor attack written; channel and qualification corrected; gate test with kill rule | **done** | files/10-investor-attack.md; phone-first + partner scripts (files/02 §12, 08 §H, app Scripts/Playbook); cold-email numbers corrected |
| 6.7 | First 10 real free checks run on Phoenix pool companies | **owner** | Needs you to run checks in ChatGPT / Google AI / Gemini — NEEDS-ME #9 |
| 6.8 | First 5 paid Fixes sold | **owner** | Needs outreach and a payment link — NEEDS-ME #7, #9 |

## 7. Legal basics

| # | Item | Status | Evidence / note |
|---|---|---|---|
| 7.1 | No-guarantee terms in site, report, invoice, agreement, scripts | **done** | Checked in each file; report page disclaimer; FAQ answer on site |
| 7.2 | Privacy notice: what is collected, why, where, how long, how to delete | **done** | `/privacy` live — currently says no tracking cookies, private report links, deletion on request |
| 7.3 | Admin data protected; client data hidden from public pages | **done** | Admin key on all admin routes; public report hides contact data — smoke test |
| 7.4 | No fake reviews, testimonials or statistics anywhere | **done** | Site shows no testimonials; all numbers have cited sources — files/08 §E; examples marked as examples |
| 7.5 | Owner legal name, address and email on the privacy notice | **owner** | Placeholder `[Owner: add your legal name…]` is on the page — NEEDS-ME #11 |
| 7.6 | Business registered, tax number if needed | **owner** | NEEDS-ME #6 |
| 7.7 | Payment link / account to receive money | **owner** | NEEDS-ME #7 |
| 7.8 | Name checked and free in your country | **owner** | NEEDS-ME #3 |

## 8. Support

| # | Item | Status | Evidence / note |
|---|---|---|---|
| 8.1 | Clients know how to reach support | **done** | Report page: "Reply to the email that sent you this link" |
| 8.2 | Copy-paste support replies (score dropped, guarantee, what do you need, call, price) | **done** | files/08 §F |
| 8.3 | Owner's real email address for replies and optional site display | **owner** | NEEDS-ME #4 |

## 9. Measurement

| # | Item | Status | Evidence / note |
|---|---|---|---|
| 9.1 | Before/after AI mention share measured on the same questions | **done** | Baseline, day 14, day 30 checks; report shows "X of Y runs" and share |
| 9.2 | Business stats: leads by status, collected money, monthly watch fees | **done** | Stats row in Pipeline; `/api/admin/stats` tested |
| 9.3 | Weekly scorecard and decision rules | **done** | files/08 §G |
| 9.4 | 30/60/90-day targets | **done** | files/02 §10 |
| 9.5 | Automated test suite for the app | **done** | `app/smoke-test.py` — passes locally and on preview after every change |
| 9.6 | Real business results measured from paying clients | **owner** | Needs the first client — depends on NEEDS-ME #1, #7, #9 |

---

## Summary

- **Done:** 51 items (all items that I can do alone).
- **In progress:** none.
- **Owner-only, not started:** 11 items → [NEEDS-ME.md](NEEDS-ME.md):
  1.7 (live Phoenix AI sample) · 2.16 (new-lead alert, optional) · 2.17 (publish production) · 6.7 (first 10 real free checks) · 6.8 (first 5 paid Fixes) · 7.5 (privacy legal details) · 7.6 (register business) · 7.7 (payment link) · 7.8 (name check) · 8.3 (your email) · 9.6 (real client results).

**100% done means:** every "done" item above stays true after each change, and you complete the owner items in NEEDS-ME.md. Nothing I control is left open.

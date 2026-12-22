> **ARCHIVE (Chunk 9).** Written for the old prototype. Claims here were not re-verified and may describe features that no longer exist. Do not rely on it; see ../START-HERE.md.

# PLAN — Named Local

Implementation plan for the whole business. Workstreams: product, delivery, website, acquisition, operations, legal, metrics. Each task has an owner, an exact output, a test, a time estimate, and dependencies. Tasks are ordered by dependency; within the same level, any order works.

**Owners:** **Me** = the coding agent (I can do these now). **You** = the owner (steps are in NEEDS-ME.md). **Both** = I prepare, you act.

**Status key:** not started · in progress · done · blocked (waiting on owner).

---

## 0. Summary of where we are

- 51 of 51 items I control are done (DONE-CRITERIA.md).
- 11 items are owner-only and not started (NEEDS-ME.md).
- Preview is live and tested. Production is not published.
- No money spent, nothing sent, nothing published in your name.

---

## Workstream: Legal (owner-first; blocks sales)

| ID | Task | Owner | Output | Test | Time | Depends on |
|---|---|---|---|---|---|---|
| L1 | Check the name "Named Local" is free in your country | You | Note of result (free / taken) | Web + register search done | 30 min | — |
| L2 | Register the business and get a tax number if needed | You | Registration confirmation | Document on file | 2–5 days | L1 |
| L3 | Create a payment link for $349 (and $249 launch) | You | Payment link URL | Test payment of $1 | 1 hour | L2 |
| L4 | Choose launch city and country (default Phoenix, AZ) | You | City recorded in PROGRESS.md | PROGRESS updated | 5 min | — |
| L5 | Provide your reply email address | You | Email recorded | Mailto works on site | 5 min | — |
| L6 | Fill in privacy notice legal details | Both | `/privacy` shows your name, address, email | Open `/privacy`, read "Who runs this site" | 30 min | L5 |
| L7 | Publish the production site | You | Live URL returns 200 | Open `/`, `/app`, `/report?t=…`, `/privacy` on prod | 10 min | L1, L4, L5, L6 |
| L8 | Set the production admin key secret | Me | Secret set in Sites | Log in to `/app` on prod | 10 min | L7 |
| L9 | (Optional) Set up new-lead email alerts | Both | Email arrives on form submit | Submit test form, check inbox | 1 hour | L7, L5 |

## Workstream: Product (me; can run now)

| ID | Task | Owner | Output | Test | Time | Depends on |
|---|---|---|---|---|---|---|
| P1 | Audit all copy vs OFFER.md for price and offer mismatches | Me | Fixed mismatches in files and pages | Grep prices; compare lists | 1 hour | — |
| P2 | Re-run full smoke test on preview | Me | "ALL API TESTS PASSED" | `smoke-test.py` against preview | 15 min | — |
| P3 | Re-run full smoke test on production | Me | "ALL API TESTS PASSED" | `smoke-test.py` against prod | 15 min | L8 |
| P4 | Dry-run the delivery on the sample lead | Me | Checklist notes for one full client | All 12 checklist items ticked on sample | 2 hours | — |
| P5 | Verify phone-sized layout on landing, back office, check form, report | Me | Notes or fixes | View at 390 px width | 30 min | — |
| P6 | (Optional) Add ChatGPT Business Hub as a tracked task key (done) | Me | 13 task keys in API | Smoke test tasks count = 13 | done | — |

## Workstream: Website (me; mostly done)

| ID | Task | Owner | Output | Test | Time | Depends on |
|---|---|---|---|---|---|---|
| W1 | Landing page matches OFFER.md word for word | Me | Updated `index.html` | Read side by side | done | — |
| W2 | Privacy page legal details | Both | Updated `privacy.html` | `/privacy` on prod | 30 min | L6 |
| W3 | Add your email to site if you want it shown | Me | Updated footer/contact | Email visible only if approved | 10 min | L5 |
| W4 | Report page shows no contact details | Me | Verified public payload | Smoke test (already passes) | done | — |

## Workstream: Acquisition (you; phone-first)

| ID | Task | Owner | Output | Test | Time | Depends on |
|---|---|---|---|---|---|---|
| A1 | Qualify 30+ Phoenix pool firms on Google Maps | You | Leads in `/app` | Count ≥ 30, each with 50+ reviews | 3 hours | L7, L4 |
| A2 | Run 10 real free checks on Phoenix pool firms | You | Screenshots + report links | 10 reports delivered | 5 hours | A1 |
| A3 | Phone outreach: 50 dials using the Scripts tab | You | Call log + status updates | Scorecard filled | 8 hours | A1 |
| A4 | Partner outreach: 3 pool supply stores or builders | You | Call log | Script E used, 3 calls | 2 hours | A1 |
| A5 | Sell first 2 paid Fixes at $249 (launch price) | You | Paid invoices | Pipeline shows 2 paid | — | A2, A3 |
| A6 | Deliver first client end to end | Both | 12/12 checklist ticked + day-30 report | Checklist + report link | 7–9 hours | A5 |
| A7 | Weekly scorecard and decision | You | Scorecard filled | files/08 §G | 30 min/week | A3 |

## Workstream: Delivery (both; kit done, practice needed)

| ID | Task | Owner | Output | Test | Time | Depends on |
|---|---|---|---|---|---|---|
| D1 | Delivery kit (questions, steps, scoring, report, checklist) | Me | files/05, 06, 07, 08 | Read-through | done | — |
| D2 | Dry-run delivery on sample lead | Me | Notes + all 12 items ticked | Back office shows 12/12 | 2 hours | — |
| D3 | Practice the phone script out loud 3 times | You | Confident delivery | Self-check | 30 min | — |

## Workstream: Operations (me)

| ID | Task | Owner | Output | Test | Time | Depends on |
|---|---|---|---|---|---|---|
| O1 | Weekly data backup to a file | Me | `named-local-backup-YYYY-MM-DD.json` | File opens and has leads | 10 min/week | L8 |
| O2 | Check preview and production health | Me | OK / not OK note | HTTP 200 on key pages | 5 min/week | L7 |
| O3 | Keep PROGRESS.md and DONE-CRITERIA.md current | Me | Updated files | Read after each step | 10 min/step | — |

## Workstream: Metrics (both)

| ID | Task | Owner | Output | Test | Time | Depends on |
|---|---|---|---|---|---|---|
| M1 | 30/60/90-day targets written | Me | files/02 §10 | Read | done | — |
| M2 | Weekly scorecard with decision rules | Me | files/08 §G | Read | done | — |
| M3 | First real client results measured | Both | Before/after report + review | Report link + review text | — | A6 |
| M4 | Gate test verdict (go / kill / fallback) | You | Note in PROGRESS.md | After 50 dials, 8 free checks | 1 day | A3 |

---

## Execution order (by dependency)

1. L1 → L2 → L3
2. L4, L5 (can run with L1)
3. L6 (needs L5)
4. L7 (needs L1, L4, L5, L6)
5. L8, L9 (need L7)
6. P2, P4, P5, W1, D2, O3 (no dependency — run now)
7. A1 (needs L7, L4)
8. A2, A3, A4 (need A1)
9. A5 (needs A2, A3)
10. A6 (needs A5)
11. M3 (needs A6)
12. M4 (needs A3)

**Tasks I can do without waiting on you:** P1, P2, P4, P5, D2, O3, W1 (done), W4 (done), M1 (done), M2 (done).

**Tasks only you can do:** L1, L2, L3, L4, L5, L7, A1, A2, A3, A4, A5, A7, D3, M4.

**Tasks we do together:** L6, L9, A6, M3, W2, W3, O1, O2.

---

## What I am doing now

I cannot do L1–L3 (they need you). The first task I can execute is **P1: audit all copy vs OFFER.md**. I am running it now. After that I will run P2 and P4.

If you want to unblock the business, do L1 (name check) and L4 (city) first — those take under 30 minutes total and unlock everything else.
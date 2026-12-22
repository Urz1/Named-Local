# Part 5 — The full system: implementation plan, build log and test results

Date: 21 December 2026

## 1. What "full system" means here

Not a starter kit. A running web application with a database, a private back office and a client-facing report. It does the work of a small agency from first lead to day-30 re-check.

| Piece | What it does | Where |
|---|---|---|
| Public site | Sells the offer, shows prices and FAQ, takes "free AI check" requests | `/` |
| Command Center | Leads pipeline, client details and money, check runner with auto scoring, report editor, delivery checklist, scripts, playbook | `/app` (private) |
| Client report | Private link per client, shows score, gaps, competitors, before/after, what was done. Print / save as PDF | `/report?t=…` |
| API | 12 endpoints, admin key protection, input checks | `/api/…` |
| Database | Cloudflare D1: leads, checks, results, tasks | server side |

## 2. Implementation plan (how I built it)

1. **Choose the stack.** Cloudflare Worker + D1 + static pages, hosted by Sites. One codebase, no build step for the front end, free plan is enough for a one-person service.
2. **Design the data.**
   - `leads`: business, contact, email, phone, website, city, rating, reviews, source, status (new → checking → checked → contacted → call booked → won / lost), notes, plan, amount, paid, monthly watch fee, report JSON, private report token.
   - `checks`: one per test round (baseline / day 14 / day 30), with the four manual scores, the computed AI score and total.
   - `results`: one row per question × AI tool: how many of the runs named the business, who was named instead.
   - `tasks`: the 12-item delivery checklist per client.
3. **Write the API.** Public lead form, public report (by private token), admin login, leads CRUD, checks, tasks, report save, stats. Admin routes require the key. Inputs are validated and clamped (for example scores cannot pass their maximum).
4. **Make the score trustworthy.** AI points = share of runs that named the business × 40. The share is always reported as "X of Y runs", never one answer. The client's own name is removed from the "who AI names instead" list.
5. **Build the back office.** Single-page app: pipeline with stats and filters, add lead, lead detail with four sections (details/money, checks, report, checklist), scripts tab with placeholders filled from a chosen lead, playbook tab.
6. **Build the client report.** Reads the latest check and the first check, shows score cards, short answer, gaps, competitors, score table, before/after when there are two or more checks, what was done, next steps, and the no-guarantee note. Print-ready.
7. **Test twice.**
   - Local server (Wrangler + local D1): full API test script, repeated after each fix.
   - Deployed preview: the same test script against the live preview URL, then real browser steps: submit the public form, log in (wrong key, then right key), open the lead, log a check, tick the checklist, write the report, open the client report link.
8. **Fix what tests found** (next section) and deploy again.

## 3. Build log — problems found and fixed

| # | Problem | How it was found | Fix |
|---|---|---|---|
| 1 | The client's own business name appeared in the "who AI names instead of you" list | API test on the report payload | Removed the client's own name when tallying competitors |
| 2 | Admin check list and share showed `undefined` / null | API test: baseline share was null | Server now totals named/runs from the result rows for every check |
| 3 | Sites manifest rejected `vars` and `d1_databases` | Deploy error | Removed them from the manifest; the database binding is attached by Sites; the admin key is a Sites secret |
| 4 | Home page redirect loop (307 to itself) | Browser test: `ERR_TOO_MANY_REDIRECTS` | Stopped rewriting `/` to `/index.html`; the asset server handles it |
| 5 | `/app` and `/report` redirect loops | curl check after fix 4 | Stopped rewriting them; the asset server maps them to the `.html` files itself |
| 6 | Report said "(was 33%)" when there was only one check | Visual check of the report | "was" values now show only when there are two or more checks |
| 7 | Cloudflare blocked the Python test client (403, error 1010) | Preview test run | Test script sends a normal user-agent header |
| 8 | Cookie/file: the admin key ended up in the workspace as a temp file | Self-check | Deleted the temp file; the key is now a Sites secret and a fallback in code |

Two test-script expectations were also wrong (my arithmetic, not the app). I corrected the test, not the app: the scorer was right.

## 4. Test results

- **API smoke test (local and preview): ALL API TESTS PASSED.** Covers: lead form validation, honeypot, auth (401 on wrong key, 401 without key), lead update, money stats, scoring (12 named of 120 → 4/40 AI points, total 38; 40 named of 120 → 13/40, total 65), input clamping, checklist, report save, public report privacy (no email, phone or contact name in the public payload), 404 for a wrong token, delete removes checks, results and the public report.
- **Browser test on the preview:**
  - Public form accepted a lead and showed the success message.
  - `/app`: wrong key rejected, right key signed in; the new lead appeared in the pipeline as "New" from the web.
  - Opening the lead filled 6 fields; "+ New check" rendered 10 questions, 40 "named" selects and 40 "who" inputs.
  - Saved a check: "Baseline … Named in 4 of 12 runs (33%) … 47/100".
  - Checklist: ticked item showed "1 of 12 done".
  - Saved the report, got the private link, opened it: title, score, gap list, competitor list without the client's own name, disclaimer all showed.
  - Scripts tab: choosing a lead filled its name and city into all 4 scripts; the email button opened a mailto link; the Copy button showed "Copied".
  - Final report check with two rounds (baseline + day 14): score 65/100, "Before and after" table shown, "was N" values shown only because two checks exist, competitor list shows only Blue Water Pools (not the client).
- **Not tested:** printing to PDF (uses the browser's own print function) and production (not deployed yet — needs the owner's go-ahead to publish).

## 5. What is live now

- Preview URL: `https://named-local-fy38ci-preview.freebuff.site` (public site, `/app`, `/report`).
- Preview has its own database with one sample lead, "Gulf Coast Pool Pros" (a full baseline → day 14 → report example, invented data). Use it to click around. Delete it in the dashboard before you enter real leads.
- Production site is created but not published.

## 6. What only the owner can do

1. Give the go-ahead to publish production (one command) — then the same app runs at your real address.
2. Change the admin key to something only you know (I can do it on request).
3. Replace `hello@namedlocal.example` on the public site with your real email.
4. Register the business and connect a payment link (bank/Stripe/PayPal) — the system records "Paid" but does not charge cards.
5. Run the checks on real pool companies and bring in the first leads.

---

## 7. Add-on after the late-night check (21 Dec 2026)

- **Fix pack generator** in the back office (lead detail, section 5): Google Business Profile description, 12 services, 10-question website FAQ, LocalBusiness JSON-LD schema, review request text, 30-day action list. Copy button per block. Bracketed facts stay for the client to confirm. Tested in the browser on the preview: 6 blocks, 10 questions, schema parses with 12 services, copy works.
- **Public site:** placeholder email removed; the form is the only contact route.
- **Competitor finding:** pool-specific AI visibility services exist (see files/01 section 5). Default launch city changed to Phoenix, Arizona.
- **Demo lead on preview:** "Desert Sun Pool Service" (Phoenix) — invented data, labelled SAMPLE. Report link: `/report?t=f131c262c9254c99af188982`.

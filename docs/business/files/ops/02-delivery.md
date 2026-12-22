# 02 — Delivery: the 13 tasks, in order

Open the client in `/app`. Work the 13 tasks in the checklist tab. Tick a task only when it is done. The client report shows only ticked tasks.

Time box: 10 hours total over 30 days. If a task takes longer, stop and write a note in the lead notes.

## Task 1 — Intake complete, invoice paid

Check: client has accepted the agreement and paid. Access received: Google Business Profile manager invite, website access, 3 happy customer names, confirmed facts (prices, years, licence, payment methods, towns).

If access is missing after 3 days, send one reminder email. If still missing after 7 days, pause the project and tell the client.

## Task 2 — Baseline check: 10 questions × 4 tools × 3 runs

Run the full check. 10 questions from `files/05-delivery-and-scripts.md` section A. 4 tools: ChatGPT, Google AI, Gemini, Perplexity. 3 runs each. 120 answers total.

For each question and tool:

1. Open a fresh private window. Do not log in.
2. Ask the question exactly as written.
3. Write down: named (yes/no), which businesses named, which sites cited.
4. Take a screenshot. Name it `q1-chatgpt-run1.png`.

Save all screenshots in a folder per client.

In `/app`, open "New check", set kind = baseline, date = today, enter the 4 scores (Google Business Profile 0-20, reviews 0-15, listings 0-10, website 0-15) and the 120 result rows (q, tool, named, runs, who, sources). Click "Save check". The AI score and total are calculated on save.

## Task 3 — Score out of 100 calculated

Done automatically by the app on save of the check. Read the score. If it looks wrong, re-check the result rows: named cannot exceed runs, runs must be 3.

## Task 4 — Report filled and sent

Write the short answer (2-4 sentences, plain words) and the top 5 gaps, one per line. Add what happens next (day 14 date). Click "Save report". A private link is created.

Open the link. Check it reads well on a phone. Send the link to the client by email with one line: "Here is your report. The short answer is on top. Reply with any question."

Use `templates/report.md` for the longer written report if the client wants a PDF. Save the PDF with the same name as the business.

Tick this task only after the client has the link or the PDF.

## Task 5 — Google Business Profile

Claim or verify the profile. Then, in order:

1. Primary category exact (e.g. "Pool cleaning service" or "Swimming pool repair service", not "Contractor").
2. All services listed, one by one, with a short description each.
3. Hours, phone, website, service area correct.
4. Description: 750 characters, plain facts, services and towns.
5. 10+ real photos: logo, cover, team, trucks, jobs.
6. Q&A: add 5 common questions with answers (use the 10 test questions).
7. Reply to every review, good and bad, in plain words.
8. Create the review link and save it for task 8.

Get client approval before publishing any text.

## Task 6 — Listings match

Check and fix these sites: Google, Apple Maps, Bing Places, Yelp, Facebook, Nextdoor, plus trade directories for the city. Name, address, phone, website, hours must match exactly on all.

Log each site fixed in the lead notes.

## Task 7 — Website

1. Answer-first service text on the home page and each service page.
2. FAQ page built from the 10 test questions, with plain answers.
3. LocalBusiness schema (JSON-LD) with name, address, phone, hours, service area.
4. robots.txt allows AI crawlers and Googlebot.
5. Submit the sitemap to Google Search Console.
6. Check the pages are indexed (site: search).

Get client approval before publishing.

## Task 8 — ChatGPT Business Hub

Help the client claim the free profile at `chatgpt.com/business-hub`. Verify by phone, business email or website. Then look at the mentions and clicks shown there.

Say plainly: claiming does not guarantee higher placement. This is OpenAI's own words.

Tick this task when the profile is claimed and verified.

## Task 9 — Review requests

Use `templates/review-request.md`. Fill the review link from task 5. Send to the 3 happy customers the client named. The client sends it, not you, unless agreed otherwise.

## Task 10 — Day 14 re-check

Run the same 10 questions, same 4 tools, 3 runs each. Same screenshots. In `/app`, "New check", kind = day14. Enter scores and results. Save.

Open the report link. It now shows baseline and current side by side. Send the client one line: "Day 14 check done. You moved from X to Y out of 100. Here is the link."

## Task 11 — Day 30 re-check

Same as task 10 but kind = day30. Send the before/after report.

## Task 12 — Handoff

Send `templates/handoff-one-pager.md`. Remove your access: Google Business Profile manager, website login, CMS. Ask the client for a review and 2 referrals.

## Task 13 — Close

Move the lead to "Won" if not already. Add a final note with dates and the report link. Export a backup (`/app` → Export). Save the backup file somewhere safe.

## Automation level

- Tasks 3, 10-11 scoring: automatic on save.
- Report link: automatic on save.
- Task tracking: manual ticks, but the app stores them and shows "X of 13 done".
- Everything else: manual work. No automation is safe for client-facing text or access changes.
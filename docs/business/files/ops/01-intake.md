# 01 — Intake: how a request comes in

## Trigger

One of these happens:

- A pool company owner replies to an email or a call and says "yes, send the free check".
- An owner fills the form on the home page.
- A partner (pool supply store, builder, agent) passes a name.

## Step 1 — Add the lead (1 minute)

Open `/app`. Click "+ Add lead". Fill:

- Business name (required).
- Contact name, city, email, phone, website.
- Rating and review count from Google Maps.
- Source: "Google Maps", "reply email", "partner intro" or "web form".

Click "Save lead". The lead appears in the pipeline as "New".

## Step 2 — Qualify (30 seconds)

Check all four:

- Pool service or repair, not a shop or a big chain.
- Has a Google Business Profile with a rating.
- Has a website, even a thin one.
- Owner-run look: local phone number, no franchise logo.

If any fail, move the lead to "Lost" with a note and stop. Do not run a check.

## Step 3 — Run the free check (10 minutes)

Free check uses 5 questions and 3 tools, one run each. Questions 1, 2, 3, 4 and 6 from `files/05-delivery-and-scripts.md` section A. Tools: ChatGPT, Google AI, Gemini.

1. Open a private browser window. Do not log in.
2. Ask each question in each tool.
3. For each answer write down: named (yes/no), who was named, sources linked.
4. Take a screenshot of each answer. Name files `company-q1-chatgpt.png`.
5. Save screenshots in a folder per company.

## Step 4 — Send the free check (5 minutes)

Use template `templates/free-check-summary.md`. Fill the numbers and attach the screenshots. Send one email. Move the lead status to "Checked" after sending.

If the free check shows nothing to fix (named in most runs, strong profile), tell the owner plainly and stop. Do not sell a Fix.

## Step 5 — If the owner wants the Fix

Send `templates/client-agreement.md`. Wait for "Agreed". Then send `templates/invoice.md` with the payment link. Work starts when payment arrives. Move the lead to "Call" when booked, then "Won" when paid.

## Step 6 — Record payment

In `/app`, open the lead. Set plan, amount, paid = yes, pay date. The status moves to "Won". The lead is now a client.

## Automation level

- Steps 1, 6: manual data entry in the app. The app stores and shows the pipeline.
- Steps 2-5: manual. No automation is safe here: each email is personal and one at a time.
- Never automate the sending of emails or calls. See golden rules in README.
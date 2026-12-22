# Operations runbooks — Named Local

These runbooks describe how a customer moves from the first message to the final report. They are written for one person. No team is needed.

## What is automated

- The app at `/app` stores leads, checks, tasks, reports and exports a backup.
- The score out of 100 is calculated on save of each check.
- The client report link is created on save of the report.
- The 13 delivery tasks are tracked per client.
- The Fix pack tab builds the 6 fix texts from the client's data.
- The Scripts tab fills the message templates with the client's name, city and score.

## What is manual (by design)

- Running the AI checks (ChatGPT, Google AI, Gemini, Perplexity). No paid API is used.
- Sending emails and making calls. One at a time, never bulk.
- Writing the short answer and the top gaps in the report. You know the client best.

## Runbook order

1. [Intake](01-intake.md) — a request comes in.
2. [Delivery](02-delivery.md) — the 13 tasks, in order.
3. [Quality checks](03-quality-checks.md) — before anything is sent.
4. [Deliver](04-deliver.md) — how the result reaches the client.
5. [Problems](05-problems.md) — when something breaks or a client is unhappy.

## Templates

All message and report templates are in [templates/](templates/).

## Golden rules

- Never say "guaranteed", "number one" or a customer count you do not have.
- Never buy reviews or fake listings.
- Never send bulk email. One email at a time.
- If a fix is not done, do not tick the task. The client report shows only ticked tasks.
- If the free check shows nothing to fix, tell the client. Do not sell a Fix.
- Keep the admin key secret. It is the only lock on the back office.
# 05 — Problems: when something breaks or a client is unhappy

## P1 — A check scores 0 or looks wrong

Cause: data entry error. named cannot exceed runs; runs must be 3 per question per tool.

Fix: open the check in `/app`, delete it (trash icon), re-enter carefully. Re-save. The score recalculates.

## P2 — The report link shows "Report not ready"

Cause: no report saved yet, or the report has no summary.

Fix: open the client, fill the short answer and at least one gap, click "Save report". The link appears.

## P3 — The client cannot open the report

Cause: link copied wrong, or the token expired (tokens do not expire, so this is a copy error).

Fix: open the client, click "Open report" to get the full URL, copy it again, send it. Test the link in a private window first.

## P4 — A client is unhappy with the result

1. Listen. Do not defend.
2. Re-read the report together, line by line.
3. If a fact is wrong, fix it and re-save the report. The link stays the same.
4. If the score did not move at day 14, say so plainly. Offer to look at which sources AI is citing and adjust. Do not promise a number.
5. If the client wants a refund, follow your refund rule (state it in the agreement). The honest rule: refund if the work was not done; not if AI did not mention them.

## P5 — A client asks for a guarantee

Use `templates/support-replies.md` reply "Can you promise I will show up in ChatGPT?". Do not change the answer. No guarantee is given, ever.

## P6 — Score went down on a re-check

Use `templates/support-replies.md` reply "Why did my score go down?". Run the same 10 questions 3 times. Show the share, not a single answer.

## P7 — Access lost (Google profile or website)

1. Ask the client to re-invite you as manager.
2. If the client cannot, ask them to make the changes from a short list you send.
3. Pause the project, do not tick tasks, note the date.

## P8 — You are behind on delivery

1. Stop taking new clients.
2. Finish the current client first. The Fix pack tab has all 6 texts ready to copy.
3. Use the time boxes in `02-delivery.md`.
4. Tell the client the new date. One email, plain words.

## P9 — A lead is not a fit

Move to "Lost" with a note. Do not run a check. Do not send a Fix offer. Keep the note short: "not a fit — [reason]".

## P10 — The site or the app is down

1. Check the preview URL.
2. If the app fails to load, check the browser console for errors.
3. If the API returns 500, check the Worker logs in the Cloudflare dashboard.
4. If a deploy is broken, redeploy the last good version. The manifest is `app/freebuff-site.json`.
5. Do not change production until preview is fixed and tested.

## P11 — Data loss fear

Export a backup from `/app` → Export at the end of every delivery and every Friday. Save the file somewhere safe. Restore is manual: re-import is not automated, so keep the backups.

## Escalation

There is no team. If a problem is outside these runbooks, write it down, sleep on it, and decide the next day. Never decide under pressure in front of a client.
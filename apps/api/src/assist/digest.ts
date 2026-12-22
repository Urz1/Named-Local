import { buildDigest, dueRechecks, toIsoDate } from "@named-local/core";
import {
  abandonStaleRuns,
  claimDigest,
  drizzle,
  dueFollowUpsOn,
  getAssistSettings,
  recheckSubjects,
  releaseDigest,
  schema,
} from "@named-local/db";
import type { Bindings } from "../env";
import { escapeHtml, sendEmail } from "../lib/email";
import { log } from "../lib/log";

export type DigestOutcome =
  "sent" | "nothing_due" | "already_sent" | "disabled" | "no_recipient" | "failed";

const STALE_RUN_MS = 15 * 60_000;

/**
 * Daily Cron Trigger: (1) sweeps runs a dead consumer left `running`, (2) emails the owner what is due
 * today: day-14 / day-30 re-checks (due tomorrow, today, overdue) and call follow-ups.
 * Idempotent: a retried or doubled trigger sends at most one digest per UTC date.
 */
export async function runMorningJob(
  env: Bindings,
  now: number = Date.now(),
  send: typeof sendEmail = sendEmail,
): Promise<DigestOutcome> {
  const db = drizzle(env.DB, { schema });
  const abandoned = await abandonStaleRuns(db, now - STALE_RUN_MS, now);
  if (abandoned > 0) log("warn", "assist: abandoned stale runs", { abandoned });

  const settings = await getAssistSettings(db);
  if (!settings.digestEnabled) return "disabled";
  const to = env.OWNER_ALERT_EMAIL;
  if (!to) {
    log("warn", "digest skipped: OWNER_ALERT_EMAIL is not set");
    return "no_recipient";
  }

  const today = toIsoDate(now);
  const [subjects, followUps] = await Promise.all([recheckSubjects(db), dueFollowUpsOn(db, today)]);
  const digest = buildDigest(dueRechecks(subjects, today), followUps, today, env.APP_ORIGIN);
  if (!digest) return "nothing_due";

  if (!(await claimDigest(db, today, digest.count, now))) return "already_sent";
  const ok = await send(env, {
    to,
    subject: digest.subject,
    text: digest.text,
    html: `<pre style="font:14px/1.5 system-ui,sans-serif;white-space:pre-wrap">${escapeHtml(digest.text)}</pre>`,
  });
  if (!ok) {
    await releaseDigest(db, today); // lets a manual re-run or the next trigger try again
    return "failed";
  }
  log("info", "digest sent", { items: digest.count });
  return "sent";
}

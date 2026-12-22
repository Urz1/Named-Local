import * as Sentry from "@sentry/cloudflare";
import type { Bindings } from "../env";
import { escapeHtml, sendEmail } from "../lib/email";
import { log } from "../lib/log";
import { lastBackupAt, STALE_AFTER_MS } from "./backup";
import { checkHealth } from "./health";
import { getOpsState, setOpsState } from "./state";

const REMIND_EVERY_MS = 6 * 3_600_000;
const KEY = "watchdog";

interface State {
  failing: boolean;
  since: number;
  lastAlertAt: number;
  problems: string[];
}

export type WatchdogOutcome = "ok" | "alerted" | "still_failing" | "recovered" | "no_recipient";

/** Problems right now, as short human sentences. Empty = healthy. */
export async function findProblems(env: Bindings, now: number): Promise<string[]> {
  const h = await checkHealth(env);
  const problems: string[] = [];
  if (!h.db.ok) problems.push("D1 database is not answering");
  if (!h.storage.ok) problems.push("R2 storage is not answering");
  if (h.db.ok && env.BACKUPS) {
    const at = await lastBackupAt(env).catch(() => null);
    // A brand-new environment has no backup until its first 03:17 UTC run; do not page for that.
    if (at !== null && now - at > STALE_AFTER_MS)
      problems.push(`last good backup is ${Math.round((now - at) / 3_600_000)} h old`);
  }
  return problems;
}

async function readState(env: Bindings): Promise<State | null> {
  try {
    const v = await getOpsState(env.DB, KEY);
    return v ? (JSON.parse(v) as State) : null;
  } catch {
    return null; // D1 is the thing that is down; fall through and alert anyway
  }
}

async function writeState(env: Bindings, s: State, now: number): Promise<void> {
  try {
    await setOpsState(env.DB, KEY, JSON.stringify(s), now);
  } catch {
    // cannot persist while D1 is down; the next run will alert again, which is the safe direction
  }
}

/**
 * Cron every 10 minutes. Emails the owner when something breaks (once), a reminder every 6 h while it
 * stays broken, and an all-clear. Also reports to Sentry. This runs inside the Worker, so it cannot see
 * a total outage: the external monitor in docs/RUNBOOK.md covers that.
 */
export async function runWatchdog(
  env: Bindings,
  now: number = Date.now(),
  send: typeof sendEmail = sendEmail,
): Promise<WatchdogOutcome> {
  const problems = await findProblems(env, now);
  const prev = await readState(env);
  const to = env.OWNER_ALERT_EMAIL;

  if (problems.length === 0) {
    if (prev?.failing) {
      await writeState(
        env,
        { failing: false, since: now, lastAlertAt: prev.lastAlertAt, problems: [] },
        now,
      );
      if (to)
        await send(
          env,
          mail(to, `[Named Local ${env.ENVIRONMENT}] recovered`, "Everything is answering again."),
        );
      return "recovered";
    }
    return "ok";
  }

  log("error", "watchdog: unhealthy", { problems, env: env.ENVIRONMENT });
  const stillFailing = prev?.failing === true;
  if (!stillFailing || now - prev.lastAlertAt >= REMIND_EVERY_MS) {
    Sentry.captureMessage(`Named Local unhealthy: ${problems.join("; ")}`, "error");
    await writeState(
      env,
      { failing: true, since: stillFailing ? prev.since : now, lastAlertAt: now, problems },
      now,
    );
    if (!to) return "no_recipient";
    await send(
      env,
      mail(
        to,
        `[Named Local ${env.ENVIRONMENT}] PROBLEM: ${problems[0]}`,
        `Build ${env.BUILD_SHA}\n${problems.map((p) => `- ${p}`).join("\n")}\n\nSee docs/RUNBOOK.md, "When an alert fires".`,
      ),
    );
    return "alerted";
  }
  return "still_failing";
}

const mail = (to: string, subject: string, text: string) => ({
  to,
  subject,
  text,
  html: `<pre style="font:14px/1.5 system-ui,sans-serif;white-space:pre-wrap">${escapeHtml(text)}</pre>`,
});

import { type Db, drizzle, failRun, getRun, releaseRun, schema, settleJob } from "@named-local/db";
import * as Sentry from "@sentry/cloudflare";
import { z } from "zod";
import type { AssistMessage, Bindings } from "../env";
import { errorFields, log } from "../lib/log";
import { type AssistDeps, buildDeps } from "./config";
import { MAX_ATTEMPTS, processRun } from "./process";

export const assistMessageSchema = z.object({ runId: z.number().int().positive() });

export const RETRY_DELAY_SECONDS = (attempt: number) => Math.min(300, 15 * 2 ** (attempt - 1));

/**
 * A run that crashed after its budget was reserved is `running`; a retry would find it that way and
 * do nothing. Put it back to `pending` for the retry, or on the last attempt fail it for good (and
 * free the job) so nothing stays reserved. Never throws: it runs inside an error handler.
 */
async function recoverRun(db: Db, runId: number, attempts: number): Promise<void> {
  try {
    if (attempts < MAX_ATTEMPTS) {
      await releaseRun(db, runId);
      return;
    }
    const run = await getRun(db, runId);
    if (run?.status !== "running") return;
    const now = Date.now();
    await failRun(db, runId, "Stopped by an unexpected error; see the logs", now);
    await settleJob(db, run.jobId, now);
  } catch (e) {
    log("error", "assist: could not recover run", { runId, ...errorFields(e) });
  }
}

/** Queue consumer. Messages carry only a run id; everything else is read from D1. */
export async function handleAssistQueue(
  batch: MessageBatch<AssistMessage>,
  env: Bindings,
  deps: AssistDeps = buildDeps(env),
): Promise<void> {
  const db = drizzle(env.DB, { schema });
  for (const msg of batch.messages) {
    const body = assistMessageSchema.safeParse(msg.body);
    if (!body.success) {
      log("warn", "assist: dropped malformed message");
      msg.ack();
      continue;
    }
    try {
      const out = await processRun(db, deps, body.data.runId, msg.attempts);
      if (out.status === "retry") {
        log("info", "assist: retrying", {
          runId: body.data.runId,
          reason: out.reason,
          attempt: msg.attempts,
        });
        msg.retry({ delaySeconds: RETRY_DELAY_SECONDS(msg.attempts) });
      } else {
        msg.ack();
      }
    } catch (e) {
      log("error", "assist: unexpected failure", { runId: body.data.runId, ...errorFields(e) });
      Sentry.captureException(e);
      await recoverRun(db, body.data.runId, msg.attempts);
      if (msg.attempts < MAX_ATTEMPTS)
        msg.retry({ delaySeconds: RETRY_DELAY_SECONDS(msg.attempts) });
      else msg.ack();
    }
  }
}

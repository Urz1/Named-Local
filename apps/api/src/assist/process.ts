import {
  ASSIST_PROVIDER,
  type AssistTool,
  costMicros,
  estimateRunMicros,
  interpretParse,
  toIsoDate,
} from "@named-local/core";
import {
  cancelRun,
  completeRun,
  type Db,
  failRun,
  getAssistSettings,
  getProfile,
  getRun,
  markJobRunning,
  releaseRun,
  reserveRun,
  settleJob,
} from "@named-local/db";
import { log } from "../lib/log";
import type { AssistDeps } from "./config";
import { ProviderError } from "./providers";

export type ProcessResult =
  { status: "done" } | { status: "skipped"; reason: string } | { status: "retry"; reason: string };

export const MAX_ATTEMPTS = 3;

/**
 * Runs ONE queued run: reserve budget -> ask the tool -> parse who was named -> match -> store.
 *
 * Guarantees:
 *   - nothing is called unless live calls are enabled AND the reservation fit both caps;
 *   - the reservation is an upper bound, replaced by the actual cost when the run ends;
 *   - a failed call records what was really spent and never half-writes a result;
 *   - the same message delivered twice does nothing the second time (status must be `pending`).
 */
export async function processRun(
  db: Db,
  deps: AssistDeps,
  runId: number,
  attempt: number,
): Promise<ProcessResult> {
  const now = deps.now();
  const run = await getRun(db, runId);
  if (!run) return { status: "skipped", reason: "run not found" };
  if (run.status !== "pending") return { status: "skipped", reason: `already ${run.status}` };

  const settings = await getAssistSettings(db);
  if (!settings.liveEnabled) {
    await cancelRun(db, runId, "Live calls are switched off", now);
    await settleJob(db, run.jobId, now);
    return { status: "skipped", reason: "live calls off" };
  }

  const tool = run.tool as AssistTool;
  const provider = deps.providers[tool];
  const parser = deps.parser;
  if (!provider || !parser) {
    await cancelRun(db, runId, `${tool} is not configured`, now);
    await settleJob(db, run.jobId, now);
    return { status: "skipped", reason: "not configured" };
  }

  const reservation = await reserveRun(
    db,
    runId,
    estimateRunMicros(tool, deps.pricing),
    { perCheckMicros: settings.perCheckCapMicros, perDayMicros: settings.perDayCapMicros },
    toIsoDate(now),
    now,
  );
  if (!reservation.ok) {
    await settleJob(db, run.jobId, now);
    return { status: "skipped", reason: reservation.reason };
  }
  await markJobRunning(db, run.jobId, now);

  const profile = await getProfile(db, run.leadId);
  if (!profile) {
    await failRun(db, runId, "Lead no longer exists", deps.now());
    await settleJob(db, run.jobId, deps.now());
    return { status: "done" };
  }

  // ---- 1. ask
  let ask: Awaited<ReturnType<typeof provider.ask>>;
  try {
    ask = await provider.ask(run.question);
  } catch (e) {
    const err = e instanceof ProviderError ? e : new ProviderError("unexpected error", false);
    if (err.retryable && attempt < MAX_ATTEMPTS) {
      await releaseRun(db, runId);
      return { status: "retry", reason: err.message };
    }
    await failRun(db, runId, `Ask failed: ${err.message}`, deps.now(), {
      provider: provider.provider,
    });
    await settleJob(db, run.jobId, deps.now());
    log("warn", "assist ask failed", { runId, tool, reason: err.message });
    return { status: "done" };
  }
  const askCost = costMicros(ask.usage, deps.pricing[ASSIST_PROVIDER[tool]]);

  // ---- 2. parse who was named
  let parsedUsage: { inputTokens: number; outputTokens: number; searches: number };
  let parsed: Awaited<ReturnType<typeof parser.parse>>["parsed"];
  try {
    const out = await parser.parse(run.question, ask.text);
    parsed = out.parsed;
    parsedUsage = out.usage;
  } catch (e) {
    const err = e instanceof ProviderError ? e : new ProviderError("unexpected error", false);
    // The answer was paid for: keep it so the owner can read it and enter the result by hand.
    await failRun(db, runId, `Parse failed: ${err.message}`, deps.now(), {
      provider: provider.provider,
      model: ask.model,
      modelVersion: ask.modelVersion,
      rawAnswer: ask.text,
      citations: ask.citations,
      costMicros: askCost,
    });
    await settleJob(db, run.jobId, deps.now());
    log("warn", "assist parse failed", { runId, tool, reason: err.message });
    return { status: "done" };
  }

  // ---- 3. match and store
  const interpretation = interpretParse(parsed, profile, ask.citations);
  await completeRun(
    db,
    runId,
    {
      provider: provider.provider,
      model: ask.model,
      modelVersion: ask.modelVersion,
      rawAnswer: ask.text,
      citations: ask.citations,
      parserModel: parser.model,
      parsed,
      interpretation,
      costMicros: askCost + costMicros(parsedUsage, deps.pricing.parser),
    },
    deps.now(),
  );
  await settleJob(db, run.jobId, deps.now());
  return { status: "done" };
}

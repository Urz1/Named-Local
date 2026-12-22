import type { CloudflareOptions } from "@sentry/cloudflare";
import * as Sentry from "@sentry/cloudflare";
import { app } from "./app";
import { runMorningJob } from "./assist/digest";
import { handleAssistQueue } from "./assist/queue";
import type { AssistMessage, Bindings } from "./env";
import { errorFields, log } from "./lib/log";
import { reportBackupFailure, runBackup } from "./ops/backup";
import { jobsFor } from "./ops/cron";
import { sweepOrphanEvidence } from "./ops/sweep";
import { runWatchdog } from "./ops/watchdog";

export { app } from "./app";
export type { Bindings } from "./env";

/**
 * Sentry wraps the Worker so unhandled errors, and everything passed to captureException, are
 * reported. With no SENTRY_DSN it is inert. PII and request bodies are never sent.
 */
const worker = Sentry.withSentry(
  (env: Bindings): CloudflareOptions => ({
    dsn: env.SENTRY_DSN,
    environment: env.ENVIRONMENT,
    release: env.BUILD_SHA,
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request) {
        delete event.request.cookies;
        delete event.request.data;
        if (event.request.headers) {
          for (const h of ["cookie", "authorization", "x-forwarded-for", "cf-connecting-ip"])
            delete event.request.headers[h];
        }
        // Report tokens live in the path; keep only the route shape.
        if (event.request.url)
          event.request.url = event.request.url
            .replace(/\/api\/report\/[^/?#]+/, "/api/report/:token")
            .replace(/\/evidence\/\d+.*$/, "/evidence/:id"); // drops exp & sig as well
      }
      return event;
    },
  }),
  app,
);

/**
 * One Worker, three entry points: HTTP (`fetch`), the assisted-check queue consumer (`queue`) and the
 * daily Cron Trigger (`scheduled`: stale-run sweep + morning digest).
 */
export default {
  fetch: worker.fetch,
  async queue(batch: MessageBatch<AssistMessage>, env: Bindings): Promise<void> {
    await handleAssistQueue(batch, env);
  },
  async scheduled(event: ScheduledController, env: Bindings, ctx: ExecutionContext): Promise<void> {
    const fail = (job: string) => (e: unknown) => {
      log("error", `${job} job failed`, errorFields(e));
      Sentry.captureException(e);
    };
    for (const job of jobsFor(event.cron)) {
      if (job === "morning") ctx.waitUntil(runMorningJob(env).catch(fail("morning")));
      if (job === "backup") {
        ctx.waitUntil(sweepOrphanEvidence(env).catch(fail("sweep")));
        ctx.waitUntil(
          runBackup(env).catch(async (e) => {
            reportBackupFailure(e);
            // The watchdog reports "backup is stale" within 36 h; this tells the owner right away.
            await runWatchdog(env).catch(fail("watchdog"));
          }),
        );
      }
      if (job === "watchdog") ctx.waitUntil(runWatchdog(env).catch(fail("watchdog")));
    }
  },
} satisfies ExportedHandler<Bindings, AssistMessage>;

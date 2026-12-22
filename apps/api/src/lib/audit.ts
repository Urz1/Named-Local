import { audit } from "@named-local/db";
import * as Sentry from "@sentry/cloudflare";
import type { Context } from "hono";
import type { AppEnv } from "../env";
import { errorFields, log } from "./log";

/**
 * Appends to the audit log as the signed-in owner. `meta` carries field NAMES and ids, never
 * contact details or secrets. A failed audit write is logged and reported but does not undo the
 * change that already happened (D1 has no cross-statement transactions).
 */
export async function record(
  c: Context<AppEnv>,
  action: string,
  entity: string,
  entityId?: string | number,
  meta: Record<string, unknown> = {},
  actor?: string,
): Promise<void> {
  try {
    await audit(c.get("db"), {
      at: Date.now(),
      actor: actor ?? c.get("user")?.id ?? "anonymous",
      action,
      entity,
      entityId,
      meta: { ...meta, requestId: c.get("requestId") },
    });
  } catch (e) {
    log("error", "audit write failed", { action, entity, ...errorFields(e) });
    Sentry.captureException(e);
  }
}

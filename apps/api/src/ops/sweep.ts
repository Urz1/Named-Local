import type { Bindings } from "../env";
import { log } from "../lib/log";

/** An upload younger than this may still be waiting for its confirm call (presign lasts 5 minutes). */
export const ORPHAN_GRACE_MS = 24 * 3_600_000;
const IN_CLAUSE_MAX = 90; // D1 allows 100 bound parameters per statement

/**
 * Deletes R2 objects under `leads/` that no `evidence` row points to: uploads that were never
 * confirmed (abandoned, rejected, or larger than allowed) and files left behind when a delete or a
 * purge failed half way. The confirm step is what makes an upload real, so an unreferenced object
 * older than the grace period is garbage by definition. Returns how many objects were removed.
 */
export async function sweepOrphanEvidence(
  env: Bindings,
  now: number = Date.now(),
  graceMs: number = ORPHAN_GRACE_MS,
): Promise<number> {
  let removed = 0;
  let cursor: string | undefined;
  do {
    const page = await env.EVIDENCE.list({ prefix: "leads/", cursor });
    const old = page.objects.filter((o) => o.uploaded.getTime() < now - graceMs);
    for (let i = 0; i < old.length; i += IN_CLAUSE_MAX) {
      const part = old.slice(i, i + IN_CLAUSE_MAX).map((o) => o.key);
      const { results } = await env.DB.prepare(
        `select r2_key from evidence where r2_key in (${part.map(() => "?").join(",")})`,
      )
        .bind(...part)
        .all<{ r2_key: string }>();
      const known = new Set(results.map((r) => r.r2_key));
      const orphans = part.filter((k) => !known.has(k));
      if (orphans.length) {
        await env.EVIDENCE.delete(orphans);
        removed += orphans.length;
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  if (removed) log("info", "orphan evidence removed", { removed });
  return removed;
}

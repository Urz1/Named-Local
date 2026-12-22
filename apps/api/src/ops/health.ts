import type { Bindings } from "../env";

export interface Probe {
  ok: boolean;
  ms: number;
}
export interface HealthReport {
  ok: boolean;
  db: Probe;
  storage: Probe;
}

const TIMEOUT_MS = 3000;

async function probe(fn: () => Promise<unknown>): Promise<Probe> {
  const t0 = Date.now();
  try {
    await Promise.race([
      fn(),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), TIMEOUT_MS)),
    ]);
    return { ok: true, ms: Date.now() - t0 };
  } catch {
    return { ok: false, ms: Date.now() - t0 };
  }
}

/**
 * Reachability of the two stores the product cannot work without. `head` of a key that does not exist
 * returns null: that is a successful round trip to R2. Only booleans and timings leave this function;
 * error text stays out of a public response.
 */
export async function checkHealth(env: Bindings): Promise<HealthReport> {
  const [db, storage] = await Promise.all([
    probe(() => env.DB.prepare("select 1 as ok").first()),
    probe(async () => {
      await env.EVIDENCE.head("__health__");
      if (env.BACKUPS) await env.BACKUPS.head("__health__");
    }),
  ]);
  return { ok: db.ok && storage.ok, db, storage };
}

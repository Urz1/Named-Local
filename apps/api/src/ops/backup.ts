import * as Sentry from "@sentry/cloudflare";
import type { Bindings } from "../env";
import { errorFields, log } from "../lib/log";
import { type DumpManifest, dumpToString } from "./dump";
import { getOpsState, setOpsState } from "./state";

export const BACKUP_PREFIX = "backups/";
export const RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;
/** The backup runs daily; anything older than this is a missed run. */
export const STALE_AFTER_MS = 36 * 3_600_000;

const hex = (buf: ArrayBuffer) =>
  Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** `backups/2026-12-22T03-17-00Z.sql.gz` (sortable, no colons so it is a safe file name). */
export const backupKey = (now: number) =>
  `${BACKUP_PREFIX}${new Date(now).toISOString().slice(0, 19).replaceAll(":", "-")}Z.sql.gz`;

/** Date a key was written for, or null if the key is not one of ours. */
export function keyTime(key: string): number | null {
  const m = /^backups\/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.sql\.gz$/.exec(key);
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`);
  return Number.isNaN(t) ? null : t;
}

export interface BackupResult {
  key: string;
  bytes: number;
  sha256: string;
  manifest: DumpManifest;
  deletedOld: number;
}

/**
 * Dumps D1 to the private backups bucket, verifies the object by reading its metadata back, records
 * success in `ops_state`, then deletes backups older than 30 days. Throws on any failure so the caller
 * can alert; retention never runs after a failed write, so a broken job cannot eat the last good backup.
 */
export async function runBackup(env: Bindings, now: number = Date.now()): Promise<BackupResult> {
  const bucket = env.BACKUPS;
  if (!bucket) throw new Error("BACKUPS bucket is not bound");
  const { sql, manifest } = await dumpToString(env.DB, now);
  const body = await gzip(sql);
  const sha256 = hex(await crypto.subtle.digest("SHA-256", body));
  const key = backupKey(now);
  await bucket.put(key, body, {
    sha256,
    httpMetadata: { contentType: "application/gzip" },
    customMetadata: {
      rows: String(manifest.rows),
      schema: manifest.schema ?? "",
      tables: JSON.stringify(manifest.tables),
    },
  });
  const head = await bucket.head(key);
  if (!head || head.size !== body.byteLength)
    throw new Error("backup verification failed: size mismatch");

  await setOpsState(
    env.DB,
    "last_backup",
    JSON.stringify({ key, at: now, rows: manifest.rows, sha256 }),
    now,
  );

  const deletedOld = await pruneBackups(bucket, now);
  log("info", "backup complete", { key, bytes: body.byteLength, rows: manifest.rows, deletedOld });
  return { key, bytes: body.byteLength, sha256, manifest, deletedOld };
}

export async function pruneBackups(bucket: R2Bucket, now: number): Promise<number> {
  const cutoff = now - RETENTION_DAYS * DAY_MS;
  let deleted = 0;
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: BACKUP_PREFIX, cursor });
    const doomed = page.objects
      .map((o) => o.key)
      .filter((k) => {
        const t = keyTime(k);
        return t !== null && t < cutoff;
      });
    if (doomed.length) await bucket.delete(doomed);
    deleted += doomed.length;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return deleted;
}

/** Epoch ms of the last successful backup, or null if there has never been one. */
export async function lastBackupAt(env: Bindings): Promise<number | null> {
  const value = await getOpsState(env.DB, "last_backup");
  if (!value) return null;
  try {
    const at = (JSON.parse(value) as { at?: unknown }).at;
    return typeof at === "number" ? at : null;
  } catch {
    return null;
  }
}

export function reportBackupFailure(e: unknown): void {
  log("error", "backup failed", errorFields(e));
  Sentry.captureException(e);
}

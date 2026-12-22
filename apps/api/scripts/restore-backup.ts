/**
 * Restore a nightly backup (docs/RUNBOOK.md, "Restore a backup").
 *
 *   tsx scripts/restore-backup.ts <backup.sql.gz> --local [--persist-to DIR]
 *   tsx scripts/restore-backup.ts <backup.sql.gz> --remote --env staging|production
 *
 * The target must already have the schema (`wrangler d1 migrations apply`) and hold NO data; the
 * script refuses otherwise. After loading it counts every table and compares with the manifest line
 * at the end of the backup, so a silent partial restore is impossible.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";

const API_DIR = resolve(import.meta.dirname, "..");
const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

export interface Target {
  remote: boolean;
  env?: string;
  persistTo?: string;
}

function wrangler(t: Target, extra: string[]): string {
  const args = ["exec", "wrangler", "d1", "execute", "DB", ...extra, "--json"];
  args.push(t.remote ? "--remote" : "--local");
  if (t.env) args.push("--env", t.env);
  if (!t.remote && t.persistTo) args.push("--persist-to", t.persistTo);
  const r = spawnSync("pnpm", args, {
    cwd: API_DIR,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`wrangler failed:\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

function run(t: Target, sql: string): { results: Record<string, unknown>[] }[] {
  return JSON.parse(wrangler(t, ["--command", sql]));
}

/** Row count of every data table. One statement per table: D1 caps compound SELECTs at a few terms. */
export function tableCounts(t: Target): Record<string, number> {
  const names = (
    run(
      t,
      "select name from sqlite_master where type='table' and name not like 'sqlite_%' and name not like '_cf_%' and name != 'd1_migrations' order by name",
    )[0]?.results ?? []
  ).map((r) => String(r.name));
  const out = run(t, names.map((n) => `select count(*) as n from "${n}"`).join("; "));
  return Object.fromEntries(names.map((n, i) => [n, Number(out[i]?.results[0]?.n)]));
}

export function restore(file: string, t: Target): { ms: number; rows: number } {
  const sql = gunzipSync(readFileSync(file)).toString("utf8");
  const m = /^-- manifest (.+)$/m.exec(sql);
  if (!m) throw new Error("not a Named Local backup: no manifest line (truncated file?)");
  const manifest = JSON.parse(m[1] as string) as { tables: Record<string, number>; rows: number };

  const existing = tableCounts(t);
  const nonEmpty = Object.entries(existing).filter(([, n]) => n > 0);
  if (nonEmpty.length)
    throw new Error(`refusing: target already has data in ${nonEmpty.map(([k]) => k).join(", ")}`);
  for (const name of Object.keys(manifest.tables))
    if (!(name in existing))
      throw new Error(`target is missing table ${name}: run migrations first`);

  const dir = mkdtempSync(join(tmpdir(), "nl-restore-"));
  const path = join(dir, "restore.sql");
  writeFileSync(path, sql, { mode: 0o600 });
  const t0 = Date.now();
  try {
    wrangler(t, ["--file", path]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const ms = Date.now() - t0;

  const after = tableCounts(t);
  for (const [name, n] of Object.entries(manifest.tables))
    if (after[name] !== n)
      throw new Error(`verification failed: ${name} has ${after[name]} rows, backup had ${n}`);
  return { ms, rows: manifest.rows };
}

if (import.meta.main) {
  const file = process.argv[2];
  if (!file || file.startsWith("--"))
    throw new Error(
      "usage: restore-backup <file.sql.gz> --local|--remote [--env E] [--persist-to DIR]",
    );
  const remote = process.argv.includes("--remote");
  if (remote && !arg("env")) throw new Error("--remote needs --env staging|production");
  const r = restore(resolve(file), { remote, env: arg("env"), persistTo: arg("persist-to") });
  console.log(
    `Restored ${r.rows} rows in ${(r.ms / 1000).toFixed(1)} s; every table count matches the backup manifest.`,
  );
}

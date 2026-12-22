import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { drizzle } from "drizzle-orm/d1";
import { getPlatformProxy } from "wrangler";
import type { Db } from "../src/repo";
import * as schema from "../src/schema";

export const MIGRATIONS = resolve(import.meta.dirname, "../migrations");

/** Applies the committed .sql files exactly as wrangler would: file by file, in order. */
export async function applyMigrations(d1: D1Database): Promise<string[]> {
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const f of files) {
    const sql = readFileSync(join(MIGRATIONS, f), "utf8");
    const stmts = sql
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    await d1.batch(stmts.map((s) => d1.prepare(s)));
  }
  return files;
}

/** A fresh, empty, in-memory local D1 (real SQLite inside workerd) with all migrations applied. */
export async function freshDb(): Promise<{ db: Db; d1: D1Database; close: () => Promise<void> }> {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({
    configPath: resolve(import.meta.dirname, "../../../apps/api/wrangler.jsonc"),
    persist: false,
  });
  await applyMigrations(proxy.env.DB);
  return { db: drizzle(proxy.env.DB, { schema }), d1: proxy.env.DB, close: () => proxy.dispose() };
}

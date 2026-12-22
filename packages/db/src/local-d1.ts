/**
 * Opens the LOCAL D1 database (the same SQLite-in-workerd that `wrangler dev` uses) so CLI scripts
 * run the exact same Drizzle D1 driver and domain functions as the Worker.
 * Remote D1 is intentionally not reachable from here; production data changes go through the API.
 */
import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/d1";
import { getPlatformProxy } from "wrangler";
import type { Db } from "./repo";
import * as schema from "./schema";

const API_DIR = resolve(import.meta.dirname, "../../../apps/api");

export async function openLocalDb(
  opts: { persist?: string | false } = {},
): Promise<{ db: Db; close: () => Promise<void> }> {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({
    configPath: resolve(API_DIR, "wrangler.jsonc"),
    persist:
      opts.persist === false
        ? false
        : { path: opts.persist ?? resolve(API_DIR, ".wrangler/state/v3") },
  });
  return { db: drizzle(proxy.env.DB, { schema }), close: () => proxy.dispose() };
}

export const MIGRATIONS_DIR = resolve(import.meta.dirname, "../migrations");

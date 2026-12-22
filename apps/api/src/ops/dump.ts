/**
 * Logical backup of the whole D1 database as data-only SQL, one statement per line.
 *
 * Why not the D1 export API: it needs an account-scoped API token inside the Worker. This reads
 * through the D1 binding the Worker already has. Why data-only: the schema is owned by the
 * committed migrations, so a restore is "empty database + `migrations apply` + this file".
 *
 * The only text-built SQL in the codebase besides the owner bootstrap lives here: table names come
 * from `sqlite_master` (never from a request) and are double-quote escaped, values are rendered as
 * SQL literals. Nothing here is reachable with user-chosen identifiers.
 */

const PAGE = 500;
/** Tables D1 or SQLite own; they are not ours to restore. */
const SKIP = /^(sqlite_|_cf_|d1_migrations$)/;

export const quoteIdent = (name: string) => `"${name.replaceAll('"', '""')}"`;

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** Renders one value as a single-line SQL literal. */
export function literal(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("cannot back up a non-finite number");
    return String(v);
  }
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v instanceof ArrayBuffer) return `X'${toHex(new Uint8Array(v))}'`;
  if (Array.isArray(v)) return `X'${toHex(Uint8Array.from(v as number[]))}'`; // D1 returns BLOBs as number[]
  if (typeof v === "string") {
    // Anything with a control character is emitted as hex so the statement stays on one line.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: that is exactly the point
    if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(v))
      return `CAST(X'${toHex(new TextEncoder().encode(v))}' AS TEXT)`;
    return `'${v.replaceAll("'", "''")}'`;
  }
  throw new Error(`cannot back up a value of type ${typeof v}`);
}

export interface DumpManifest {
  createdAt: string;
  /** Last applied migration, so a restore knows which schema the data belongs to. */
  schema: string | null;
  tables: Record<string, number>;
  rows: number;
}

export async function tableNames(db: D1Database): Promise<string[]> {
  const { results } = await db
    .prepare("select name from sqlite_master where type = 'table' order by name")
    .all<{ name: string }>();
  return results.map((r) => r.name).filter((n) => !SKIP.test(n));
}

/** Calls `emit` with consecutive chunks of SQL text. Returns what was dumped. */
export async function dumpData(
  db: D1Database,
  emit: (sql: string) => void | Promise<void>,
  now: number = Date.now(),
): Promise<DumpManifest> {
  const names = await tableNames(db);
  const last = await db
    .prepare("select name from d1_migrations order by id desc limit 1")
    .first<{ name: string }>()
    .catch(() => null);
  const manifest: DumpManifest = {
    createdAt: new Date(now).toISOString(),
    schema: last?.name ?? null,
    tables: {},
    rows: 0,
  };
  // Header: foreign keys are checked at the end of the transaction, so table order does not matter.
  await emit(
    `-- named-local backup ${manifest.createdAt} schema=${manifest.schema ?? "unknown"}\nPRAGMA defer_foreign_keys = on;\n`,
  );
  for (const name of names) {
    const q = quoteIdent(name);
    let offset = 0;
    let count = 0;
    for (;;) {
      const { results } = await db
        .prepare(`select * from ${q} order by rowid limit ${PAGE} offset ${offset}`)
        .all<Record<string, unknown>>();
      if (results.length === 0) break;
      let buf = "";
      for (const row of results) {
        const cols = Object.keys(row);
        buf += `INSERT INTO ${q} (${cols.map(quoteIdent).join(", ")}) VALUES (${cols
          .map((c) => literal(row[c]))
          .join(", ")});\n`;
      }
      await emit(buf);
      count += results.length;
      offset += results.length;
      if (results.length < PAGE) break;
    }
    manifest.tables[name] = count;
    manifest.rows += count;
  }
  // Last line: what a restore must find afterwards. `restore-backup` checks it and fails loudly.
  await emit(`-- manifest ${JSON.stringify(manifest)}\n`);
  return manifest;
}

export async function dumpToString(db: D1Database, now?: number) {
  const parts: string[] = [];
  const manifest = await dumpData(db, (s) => void parts.push(s), now);
  return { sql: parts.join(""), manifest };
}

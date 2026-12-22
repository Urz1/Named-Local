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

/**
 * Credentials that must not sit in a backup file. Live session tokens and one-time verification
 * values are useless after a restore (everyone signs in again) and TOTP secrets are the one thing
 * that turns a stolen password into a working login. Password hashes ARE kept: without them a
 * restored database has an owner who cannot sign in, and a salted scrypt hash is the least sensitive
 * credential here. After a restore the owner re-enrols TOTP (see docs/RUNBOOK.md).
 */
export const SECRET_TABLES = new Set(["session", "verification", "two_factor"]);
/** Values forced in the dump so the restored row stays consistent with the omitted tables. */
const OVERRIDES: Record<string, Record<string, unknown>> = { user: { two_factor_enabled: 0 } };

/** The dump is built in memory, so it must fail loudly long before the Worker's memory limit. */
export const MAX_DUMP_CHARS = 48 * 1024 * 1024;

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
  return results.map((r) => r.name).filter((n) => !SKIP.test(n) && !SECRET_TABLES.has(n));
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
  let chars = 0;
  for (const name of names) {
    const q = quoteIdent(name);
    const override = OVERRIDES[name] ?? {};
    // Keyset paging on rowid: rows inserted or deleted while the dump runs can never make a page
    // repeat or skip a row (OFFSET paging could, and a repeated primary key breaks the restore).
    let after = Number.MIN_SAFE_INTEGER;
    let count = 0;
    for (;;) {
      const { results } = await db
        .prepare(
          `select rowid as "__rowid", * from ${q} where rowid > ? order by rowid limit ${PAGE}`,
        )
        .bind(after)
        .all<Record<string, unknown>>();
      if (results.length === 0) break;
      let buf = "";
      for (const { __rowid, ...row } of results) {
        after = Number(__rowid);
        const data = { ...row, ...override };
        const cols = Object.keys(data);
        buf += `INSERT INTO ${q} (${cols.map(quoteIdent).join(", ")}) VALUES (${cols
          .map((c) => literal(data[c]))
          .join(", ")});\n`;
      }
      chars += buf.length;
      if (chars > MAX_DUMP_CHARS)
        throw new Error(`backup too large for an in-Worker dump (> ${MAX_DUMP_CHARS} characters)`);
      await emit(buf);
      count += results.length;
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

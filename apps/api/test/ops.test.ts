import { drizzle, schema, seedDemo } from "@named-local/db";
import { describe, expect, it } from "vitest";
import { app } from "../src/app";
import type { Bindings } from "../src/env";
import {
  BACKUP_PREFIX,
  backupKey,
  keyTime,
  lastBackupAt,
  pruneBackups,
  runBackup,
} from "../src/ops/backup";
import { jobsFor } from "../src/ops/cron";
import { dumpToString, literal, tableNames } from "../src/ops/dump";
import { ORPHAN_GRACE_MS, sweepOrphanEvidence } from "../src/ops/sweep";
import { runWatchdog } from "../src/ops/watchdog";
import { baseEnv, freshSession } from "./helpers";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-22T03:17:00Z");

/** A D1 that fails every call: the forced failure the alert gate asks for. */
const brokenDb = {
  prepare() {
    throw new Error("D1 is down (forced by test)");
  },
} as unknown as D1Database;
const brokenR2 = {
  head: () => Promise.reject(new Error("R2 is down (forced by test)")),
} as unknown as R2Bucket;

async function counts(d1: D1Database) {
  const out: Record<string, number> = {};
  for (const t of await tableNames(d1)) {
    const r = await d1.prepare(`select count(*) as n from "${t}"`).first<{ n: number }>();
    out[t] = r?.n ?? 0;
  }
  return out;
}

describe("literal()", () => {
  it("renders single-line SQL literals", () => {
    expect(literal(null)).toBe("NULL");
    expect(literal(42)).toBe("42");
    expect(literal("o'brien")).toBe("'o''brien'");
    expect(literal("a\nb")).toMatch(/^CAST\(X'[0-9a-f]+' AS TEXT\)$/);
    expect(literal("a\nb")).not.toContain("\n");
    expect(literal([1, 255])).toBe("X'01ff'");
    expect(() => literal(Number.NaN)).toThrow();
  });
});

describe("backup and restore", () => {
  it("dumps every table and restores byte-for-byte into emptied tables", async () => {
    const db = drizzle(baseEnv.DB, { schema });
    await seedDemo(db, NOW);
    // awkward values: quote, newline, unicode, emoji
    await baseEnv.DB.prepare("update leads set notes = ?1 where id = (select min(id) from leads)")
      .bind("it's a\nmulti-line note, café 🏊 ; -- drop")
      .run();

    const before = await counts(baseEnv.DB);
    const first = await dumpToString(baseEnv.DB, NOW);
    expect(first.manifest.rows).toBeGreaterThan(20);
    expect(first.manifest.tables.leads).toBeGreaterThan(0);
    expect(
      first.sql
        .split("\n")
        .every(
          (l) =>
            l === "" || l.startsWith("--") || l.startsWith("PRAGMA") || l.startsWith("INSERT INTO"),
        ),
    ).toBe(true);

    // wipe all data, then replay the file exactly as `wrangler d1 execute --file` would
    const names = await tableNames(baseEnv.DB);
    await baseEnv.DB.exec(
      `PRAGMA defer_foreign_keys = on;\n${names.map((n) => `DELETE FROM "${n}";`).join("\n")}`,
    );
    expect(Object.values(await counts(baseEnv.DB)).every((n) => n === 0)).toBe(true);
    await baseEnv.DB.exec(first.sql.replaceAll("\n\n", "\n"));

    expect(await counts(baseEnv.DB)).toEqual(before);
    const second = await dumpToString(baseEnv.DB, NOW);
    expect(second.sql).toBe(first.sql); // identical content, identical order
    const note = await baseEnv.DB.prepare("select notes from leads order by id limit 1").first<{
      notes: string;
    }>();
    expect(note?.notes).toBe("it's a\nmulti-line note, café 🏊 ; -- drop");
  });

  it("keeps credentials out of the file: no sessions, no TOTP secrets, 2FA flag reset", async () => {
    const cookie = await freshSession(); // creates the owner and a live session
    const uid = (await baseEnv.DB.prepare("select id from user").first<{ id: string }>())?.id;
    await baseEnv.DB.prepare(
      "insert into two_factor (id, secret, backup_codes, user_id) values ('tf1', 'TOP-SECRET-TOTP', 'BACKUP-CODES', ?)",
    )
      .bind(uid)
      .run();
    await baseEnv.DB.prepare("update user set two_factor_enabled = 1").run();
    const token = cookie.split("=")[1]?.split(".")[0] ?? "";
    expect(token.length).toBeGreaterThan(10);
    const sessions = await baseEnv.DB.prepare("select count(*) as n from session").first<{
      n: number;
    }>();
    expect(sessions?.n).toBeGreaterThan(0);

    const { sql, manifest } = await dumpToString(baseEnv.DB, NOW);
    expect(Object.keys(manifest.tables)).not.toContain("session");
    expect(Object.keys(manifest.tables)).not.toContain("two_factor");
    expect(Object.keys(manifest.tables)).not.toContain("verification");
    expect(sql).not.toContain("TOP-SECRET-TOTP");
    expect(sql).not.toContain(token);
    expect(manifest.tables.account).toBe(1); // the password hash is kept on purpose
    // a restored owner must not be left demanding a TOTP code whose secret was never saved
    const userInsert = sql.split("\n").find((l) => l.startsWith('INSERT INTO "user"')) ?? "";
    expect(userInsert).toMatch(/"two_factor_enabled"/);
    const cols = /\(([^)]*)\) VALUES \((.*)\);$/.exec(userInsert);
    const names = (cols?.[1] ?? "").split(", ").map((c) => c.replaceAll('"', ""));
    const vals = (cols?.[2] ?? "").split(", ");
    expect(vals[names.indexOf("two_factor_enabled")]).toBe("0");
  });

  it("pages by rowid: more rows than one page, none repeated or skipped", async () => {
    const stmts = [];
    for (let i = 0; i < 1203; i++)
      stmts.push(
        baseEnv.DB.prepare(
          "insert into audit_log (at, actor, action, entity, entity_id, meta) values (?, 'test', 'x', 'lead', ?, null)",
        ).bind(NOW + i, String(i)),
      );
    await baseEnv.DB.batch(stmts);
    const before = await counts(baseEnv.DB);
    const { sql, manifest } = await dumpToString(baseEnv.DB, NOW);
    expect(manifest.tables.audit_log).toBe(before.audit_log);
    const ids = sql.split("\n").filter((l) => l.startsWith('INSERT INTO "audit_log"'));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("writes a verified, gzip'd object, records it, and applies 30-day retention", async () => {
    const bucket = baseEnv.BACKUPS as R2Bucket;
    for (const d of [45, 31, 29, 1]) await bucket.put(backupKey(NOW - d * DAY), "x");
    await bucket.put(`${BACKUP_PREFIX}not-ours.txt`, "x");

    const res = await runBackup(baseEnv, NOW);
    expect(res.key).toBe("backups/2026-12-22T03-17-00Z.sql.gz");
    expect(res.deletedOld).toBe(2);
    const keys = (await bucket.list({ prefix: BACKUP_PREFIX })).objects.map((o) => o.key);
    expect(keys).toContain(backupKey(NOW - 29 * DAY));
    expect(keys).toContain(`${BACKUP_PREFIX}not-ours.txt`);
    expect(keys).not.toContain(backupKey(NOW - 31 * DAY));
    expect(await lastBackupAt(baseEnv)).toBe(NOW);

    // read it back and gunzip it: a backup you cannot read is not a backup
    const obj = await bucket.get(res.key);
    const text = await new Response(obj?.body.pipeThrough(new DecompressionStream("gzip"))).text();
    expect(text).toContain("INSERT INTO");
    expect(text.startsWith("-- named-local backup 2026-12-22T03:17:00.000Z")).toBe(true);
  });

  it("a failed backup never deletes older ones", async () => {
    const bucket = baseEnv.BACKUPS as R2Bucket;
    await bucket.put(backupKey(NOW - 40 * DAY), "old");
    await expect(runBackup({ ...baseEnv, DB: brokenDb }, NOW)).rejects.toThrow();
    expect((await bucket.head(backupKey(NOW - 40 * DAY)))?.size).toBe(3);
    expect(await pruneBackups(bucket, NOW)).toBeGreaterThanOrEqual(1);
  });

  it("parses only our own keys", () => {
    expect(keyTime(backupKey(NOW))).toBe(NOW);
    expect(keyTime("backups/evil.sql.gz")).toBeNull();
    expect(keyTime("evidence/1.png")).toBeNull();
  });
});

describe("health endpoint", () => {
  it("is 200 with build sha and probe timings when D1 and R2 answer", async () => {
    const res = await app.request("/api/health", {}, baseEnv);
    expect(res.status).toBe(200);
    const b = (await res.json()) as {
      ok: boolean;
      build: string;
      checks: { db: { ok: boolean }; storage: { ok: boolean } };
    };
    expect(b.ok).toBe(true);
    expect(b.build).toBe(baseEnv.BUILD_SHA);
    expect(b.checks.db.ok && b.checks.storage.ok).toBe(true);
  });

  it("is 503 when D1 is down, and leaks no error text", async () => {
    const res = await app.request("/api/health", {}, { ...baseEnv, DB: brokenDb });
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text).checks.db.ok).toBe(false);
    expect(text).not.toContain("forced by test");
  });

  it("is 503 when R2 is down", async () => {
    const res = await app.request("/api/health", {}, { ...baseEnv, EVIDENCE: brokenR2 });
    expect(res.status).toBe(503);
  });
});

describe("watchdog: the alert fires on a forced failure", () => {
  const sent: { to: string; subject: string; text: string }[] = [];
  const send = async (_e: Bindings, m: { to: string; subject: string; text: string }) => {
    sent.push(m);
    return true;
  };

  it("is silent when healthy", async () => {
    sent.length = 0;
    expect(await runWatchdog(baseEnv, NOW, send)).toBe("ok");
    expect(sent).toHaveLength(0);
  });

  it("alerts once on failure, reminds after 6 h, then sends an all-clear", async () => {
    sent.length = 0;
    const down = { ...baseEnv, EVIDENCE: brokenR2 }; // D1 still up so state can be stored
    expect(await runWatchdog(down, NOW, send)).toBe("alerted");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe("owner@mail.test");
    expect(sent[0]?.subject).toContain("PROBLEM");
    expect(sent[0]?.text).toContain("R2 storage is not answering");
    expect(sent[0]?.text).toContain(baseEnv.BUILD_SHA);

    expect(await runWatchdog(down, NOW + 10 * 60_000, send)).toBe("still_failing");
    expect(sent).toHaveLength(1);
    expect(await runWatchdog(down, NOW + 6 * 3_600_000, send)).toBe("alerted");
    expect(sent).toHaveLength(2);

    expect(await runWatchdog(baseEnv, NOW + 7 * 3_600_000, send)).toBe("recovered");
    expect(sent[2]?.subject).toContain("recovered");
    expect(await runWatchdog(baseEnv, NOW + 8 * 3_600_000, send)).toBe("ok");
  });

  it("alerts even when D1 itself is the thing that is down", async () => {
    sent.length = 0;
    expect(await runWatchdog({ ...baseEnv, DB: brokenDb }, NOW, send)).toBe("alerted");
    expect(sent[0]?.text).toContain("D1 database is not answering");
  });

  it("flags a backup older than 36 h", async () => {
    sent.length = 0;
    await runBackup(baseEnv, NOW);
    expect(await runWatchdog(baseEnv, NOW + 40 * 3_600_000, send)).toBe("alerted");
    expect(sent[0]?.text).toMatch(/last good backup is 40 h old/);
  });
});

describe("cron dispatch", () => {
  it("maps each schedule to exactly one job and ignores unknown ones", () => {
    expect(jobsFor("0 13 * * *")).toEqual(["morning"]);
    expect(jobsFor("17 3 * * *")).toEqual(["backup"]);
    expect(jobsFor("*/10 * * * *")).toEqual(["watchdog"]);
    expect(jobsFor("* * * * *")).toEqual([]);
  });
});

describe("orphan evidence sweep", () => {
  it("removes unreferenced uploads older than the grace period and nothing else", async () => {
    const db = drizzle(baseEnv.DB, { schema });
    await seedDemo(db, NOW);
    const lead = await baseEnv.DB.prepare("select id from leads order by id limit 1").first<{
      id: number;
    }>();
    const bucket = baseEnv.EVIDENCE;
    const kept = `leads/${lead?.id}/11111111-1111-1111-1111-111111111111.png`;
    const orphan = `leads/${lead?.id}/22222222-2222-2222-2222-222222222222.png`;
    await bucket.put(kept, "k");
    await bucket.put(orphan, "o");
    await baseEnv.DB.prepare(
      "insert into evidence (lead_id, r2_key, content_type, size_bytes, in_report, created_at) values (?, ?, 'image/png', 1, 0, ?)",
    )
      .bind(lead?.id, kept, NOW)
      .run();

    // Fresh uploads are inside the grace period: nothing is touched.
    expect(await sweepOrphanEvidence(baseEnv, Date.now())).toBe(0);
    expect(await bucket.head(orphan)).not.toBeNull();

    // A day later the unconfirmed one is garbage; the referenced one stays.
    expect(await sweepOrphanEvidence(baseEnv, Date.now() + ORPHAN_GRACE_MS + 60_000)).toBe(1);
    expect(await bucket.head(orphan)).toBeNull();
    expect(await bucket.head(kept)).not.toBeNull();
  });
});

import { readdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { freshDb, MIGRATIONS } from "./helpers";

let ctx: Awaited<ReturnType<typeof freshDb>>;
beforeAll(async () => {
  ctx = await freshDb();
});
afterAll(async () => {
  await ctx.close();
});

const run = (sql: string, ...binds: unknown[]) =>
  ctx.d1
    .prepare(sql)
    .bind(...binds)
    .run();
const fails = async (sql: string, ...binds: unknown[]) => {
  await expect(run(sql, ...binds)).rejects.toThrow();
};

const leadSql = "INSERT INTO leads (business, status, created_at, updated_at) VALUES (?, ?, 1, 1)";

describe("migrations", () => {
  it("apply cleanly on an empty D1 and create every table", async () => {
    expect(readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).length).toBeGreaterThan(0);
    const { results } = await ctx.d1
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name",
      )
      .all<{ name: string }>();
    expect(results.map((r) => r.name)).toEqual([
      "account",
      "ad_spend",
      "assist_jobs",
      "assist_runs",
      "assist_settings",
      "audit_log",
      "calls",
      "checks",
      "digest_log",
      "evidence",
      "lead_aliases",
      "leads",
      "login_throttle",
      "ops_state",
      "report_drafts",
      "report_gaps",
      "report_versions",
      "reports",
      "results",
      "session",
      "tasks",
      "two_factor",
      "user",
      "verification",
    ]);
  });
  it("D1 enforces foreign keys", async () => {
    const { results } = await ctx.d1.prepare("PRAGMA foreign_keys").all<{ foreign_keys: number }>();
    expect(results[0]?.foreign_keys).toBe(1);
  });
});

describe("CHECK constraints", () => {
  it("leads", async () => {
    await fails(leadSql, "X", "new"); // name too short
    await fails(leadSql, "Fine Pools", "maybe");
    await fails(
      "INSERT INTO leads (business, plan, created_at, updated_at) VALUES ('Fine Pools','gold',1,1)",
    );
    await fails(
      "INSERT INTO leads (business, rating, created_at, updated_at) VALUES ('Fine Pools',5.5,1,1)",
    );
    await fails(
      "INSERT INTO leads (business, amount_cents, created_at, updated_at) VALUES ('Fine Pools',-1,1,1)",
    );
    await fails(
      "INSERT INTO leads (business, amount_cents, created_at, updated_at) VALUES ('Fine Pools',100000001,1,1)",
    );
    await fails(
      "INSERT INTO leads (business, pay_date, created_at, updated_at) VALUES ('Fine Pools','21/12/2026',1,1)",
    );
    await run(
      "INSERT INTO leads (business, plan, amount_cents, pay_date, created_at, updated_at) VALUES ('Valid Pools','fixwatch',54900,'2026-12-21',1,1)",
    );
  });
  it("checks and results", async () => {
    const { meta } = await run(leadSql, "Check Pools", "new");
    const id = meta.last_row_id;
    const chk =
      "INSERT INTO checks (lead_id, kind, date, gbp, ai, total, created_at) VALUES (?,?,?,?,?,?,1)";
    await fails(chk, id, "weekly", "2026-12-21", 0, 0, 0);
    await fails(chk, id, "baseline", "yesterday", 0, 0, 0);
    await fails(chk, id, "baseline", "2026-12-21", 21, 0, 0);
    await fails(chk, id, "baseline", "2026-12-21", 0, 41, 0);
    await fails(chk, id, "baseline", "2026-12-21", 0, 0, 101);
    const ok = await run(chk, id, "baseline", "2026-12-21", 20, 40, 60);
    const cid = ok.meta.last_row_id;
    const res = "INSERT INTO results (check_id, q, tool, named, runs) VALUES (?,?,?,?,?)";
    await fails(res, cid, 0, "chatgpt", 0, 3);
    await fails(res, cid, 11, "chatgpt", 0, 3);
    await fails(res, cid, 1, "bing", 0, 3);
    await fails(res, cid, 1, "chatgpt", 4, 3); // named > runs
    await fails(res, cid, 1, "chatgpt", 0, 0);
    await fails(res, cid, 1, "chatgpt", 0, 21);
    await run(res, cid, 1, "chatgpt", 3, 3);
    await fails(res, cid, 1, "chatgpt", 1, 3); // unique (check, q, tool)
  });
  it("tasks: unique (lead_id,key) and key whitelist", async () => {
    const { meta } = await run(leadSql, "Task Pools", "new");
    const id = meta.last_row_id;
    await run("INSERT INTO tasks (lead_id, key, done) VALUES (?,?,0)", id, "gbp");
    await fails("INSERT INTO tasks (lead_id, key, done) VALUES (?,?,1)", id, "gbp");
    await fails("INSERT INTO tasks (lead_id, key, done) VALUES (?,?,1)", id, "nope");
  });
  it("reports: unique token, min length, one report per lead, unique version", async () => {
    const a = (await run(leadSql, "Rep A Pools", "new")).meta.last_row_id;
    const b = (await run(leadSql, "Rep B Pools", "new")).meta.last_row_id;
    const token = "a".repeat(32);
    const ins = "INSERT INTO reports (lead_id, token, created_at) VALUES (?,?,1)";
    await fails(ins, a, "short");
    const r = await run(ins, a, token);
    await fails(ins, b, token); // token unique
    await fails(ins, a, "b".repeat(32)); // one per lead
    const v =
      "INSERT INTO report_versions (report_id, version, summary, published_at) VALUES (?,?,?,1)";
    await fails(v, r.meta.last_row_id, 0, "s");
    await run(v, r.meta.last_row_id, 1, "s");
    await fails(v, r.meta.last_row_id, 1, "again");
  });
  it("evidence: unique R2 key and non-negative size", async () => {
    const id = (await run(leadSql, "Ev Pools", "new")).meta.last_row_id;
    const ev =
      "INSERT INTO evidence (lead_id, r2_key, content_type, size_bytes, created_at) VALUES (?,?,?,?,1)";
    await run(ev, id, "k/1.png", "image/png", 10);
    await fails(ev, id, "k/1.png", "image/png", 10);
    await fails(ev, id, "k/2.png", "image/png", -1);
  });
  it("foreign keys reject orphans", async () => {
    await fails(
      "INSERT INTO checks (lead_id, kind, date, created_at) VALUES (999999,'baseline','2026-12-21',1)",
    );
    await fails("INSERT INTO tasks (lead_id, key) VALUES (999999,'gbp')");
  });
});

describe("ON DELETE CASCADE", () => {
  it("deleting a lead removes every child row; audit_log survives", async () => {
    const id = (await run(leadSql, "Cascade Pools", "new")).meta.last_row_id;
    const cid = (
      await run(
        "INSERT INTO checks (lead_id, kind, date, created_at) VALUES (?, 'baseline','2026-12-21',1)",
        id,
      )
    ).meta.last_row_id;
    await run(
      "INSERT INTO results (check_id, q, tool, named, runs) VALUES (?,1,'chatgpt',1,3)",
      cid,
    );
    await run("INSERT INTO tasks (lead_id, key) VALUES (?, 'gbp')", id);
    const rid = (
      await run(
        "INSERT INTO reports (lead_id, token, created_at) VALUES (?,?,1)",
        id,
        "c".repeat(32),
      )
    ).meta.last_row_id;
    const vid = (
      await run(
        "INSERT INTO report_versions (report_id, version, summary, published_at) VALUES (?,1,'s',1)",
        rid,
      )
    ).meta.last_row_id;
    await run("INSERT INTO report_gaps (version_id, position, text) VALUES (?,0,'g')", vid);
    await run(
      "INSERT INTO evidence (lead_id, check_id, r2_key, content_type, size_bytes, created_at) VALUES (?,?,?,?,1,1)",
      id,
      cid,
      "cascade/1.png",
      "image/png",
    );
    await run(
      "INSERT INTO audit_log (at, actor, action, entity, entity_id) VALUES (1,'cli','x','leads',?)",
      String(id),
    );

    await run("DELETE FROM leads WHERE id = ?", id);
    for (const [table, col, val] of [
      ["checks", "lead_id", id],
      ["results", "check_id", cid],
      ["tasks", "lead_id", id],
      ["reports", "lead_id", id],
      ["report_versions", "report_id", rid],
      ["report_gaps", "version_id", vid],
      ["evidence", "lead_id", id],
    ] as const) {
      const row = await ctx.d1
        .prepare(`SELECT count(*) AS n FROM ${table} WHERE ${col} = ?`)
        .bind(val)
        .first<{ n: number }>();
      expect(row?.n, table).toBe(0);
    }
    const audit = await ctx.d1
      .prepare("SELECT count(*) AS n FROM audit_log WHERE entity_id = ?")
      .bind(String(id))
      .first<{ n: number }>();
    expect(audit?.n).toBe(1);
  });
});

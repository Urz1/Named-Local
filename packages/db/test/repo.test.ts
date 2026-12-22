import {
  adminLeadCreateSchema,
  checkInputSchema,
  publicReportSchema,
  REPORT_TOKEN_RE,
  reportInputSchema,
  TASKS,
} from "@named-local/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addCheck,
  addEvidence,
  audit,
  chunk,
  countLeads,
  createLead,
  deleteCheck,
  getLead,
  getLeadFull,
  getPublicReportByToken,
  listLeads,
  NotFoundError,
  publishReport,
  purgeDeletedLeads,
  restoreLead,
  setTask,
  softDeleteLead,
  updateLead,
  wipeDemo,
} from "../src/repo";
import { seedDemo } from "../src/seed";
import { freshDb } from "./helpers";

let ctx: Awaited<ReturnType<typeof freshDb>>;
beforeAll(async () => {
  ctx = await freshDb();
});
afterAll(async () => {
  await ctx.close();
});

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 21, 9);
const newLead = (business = "Blue Wave Pools", extra: Record<string, unknown> = {}) =>
  createLead(
    ctx.db,
    adminLeadCreateSchema.parse({
      business,
      contact: "Dana",
      email: "dana@bluewave.test",
      phone: "555-0101",
      city: "Tampa",
      ...extra,
    }),
    T0,
  );

const cells = (named: (q: number, t: string) => number, who = "Clearwater Co") =>
  ["chatgpt", "google", "gemini", "perplexity"].flatMap((tool) =>
    Array.from({ length: 10 }, (_, i) => ({
      q: i + 1,
      tool,
      runs: 3,
      named: named(i + 1, tool),
      who: named(i + 1, tool) ? "Blue Wave Pools" : who,
    })),
  );
const baselineInput = () =>
  checkInputSchema.parse({
    kind: "baseline",
    date: "2026-12-21",
    gbp: 12,
    revs: 9,
    listings: 6,
    website: 7,
    notes: "test",
    results: cells((q, t) =>
      t === "chatgpt" && [1, 2, 4, 6, 7].includes(q)
        ? 1
        : t === "gemini" && q === 1
          ? 3
          : (t === "google" && q === 2) || (t === "perplexity" && q === 3)
            ? 2
            : 0,
    ),
  });

describe("chunk", () => {
  it("keeps every statement under D1's 100 bound parameters", () => {
    const rows = Array.from({ length: 40 }, (_, i) => i);
    const parts = chunk(rows, 7);
    expect(parts.flat()).toEqual(rows);
    for (const p of parts) expect(p.length * 7).toBeLessThanOrEqual(100);
    expect(chunk([], 7)).toEqual([]);
  });
});

describe("leads", () => {
  it("create, get, list, update", async () => {
    const l = await newLead("Lead One Pools");
    expect(l).toMatchObject({
      business: "Lead One Pools",
      status: "new",
      paid: false,
      amountCents: 0,
      isDemo: false,
      deletedAt: null,
      createdAt: T0,
    });
    expect(await getLead(ctx.db, l.id)).toEqual(l);
    expect((await listLeads(ctx.db)).map((x) => x.id)).toContain(l.id);
    const u = await updateLead(
      ctx.db,
      l.id,
      { status: "won", plan: "fix", amountCents: 34_900, paid: true, payDate: "2026-12-21" },
      T0 + 1,
    );
    expect(u).toMatchObject({
      status: "won",
      plan: "fix",
      amountCents: 34_900,
      paid: true,
      updatedAt: T0 + 1,
      business: "Lead One Pools",
    });
    await expect(updateLead(ctx.db, 999_999, { status: "won" }, T0)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
  it("partial patch with undefined keys does not null columns", async () => {
    const l = await newLead("Patch Pools");
    const u = await updateLead(ctx.db, l.id, { notes: "hello", city: undefined }, T0 + 5);
    expect(u.city).toBe("Tampa");
    expect(u.notes).toBe("hello");
  });
  it("soft delete hides the lead, restore brings it back", async () => {
    const l = await newLead("Soft Pools");
    await softDeleteLead(ctx.db, l.id, T0 + 10);
    expect(await getLead(ctx.db, l.id)).toBeNull();
    expect(await getLead(ctx.db, l.id, { includeDeleted: true })).toMatchObject({
      deletedAt: T0 + 10,
    });
    expect((await listLeads(ctx.db)).some((x) => x.id === l.id)).toBe(false);
    expect((await listLeads(ctx.db, { onlyDeleted: true })).some((x) => x.id === l.id)).toBe(true);
    expect((await listLeads(ctx.db, { includeDeleted: true })).some((x) => x.id === l.id)).toBe(
      true,
    );
    await expect(softDeleteLead(ctx.db, l.id, T0)).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateLead(ctx.db, l.id, { notes: "x" }, T0)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await restoreLead(ctx.db, l.id, T0 + 20);
    expect(await getLead(ctx.db, l.id)).toMatchObject({ deletedAt: null });
    await expect(restoreLead(ctx.db, l.id, T0)).rejects.toBeInstanceOf(NotFoundError);
  });
  it("purge removes only leads soft-deleted before the cutoff, and returns their R2 keys", async () => {
    const old = await newLead("Old Purge Pools");
    const recent = await newLead("Recent Purge Pools");
    const live = await newLead("Live Purge Pools");
    await addEvidence(
      ctx.db,
      { leadId: old.id, r2Key: `purge/${old.id}/a.png`, contentType: "image/png", sizeBytes: 5 },
      T0,
    );
    await softDeleteLead(ctx.db, old.id, T0 - 40 * DAY);
    await softDeleteLead(ctx.db, recent.id, T0 - 5 * DAY);
    const r = await purgeDeletedLeads(ctx.db, { now: T0, olderThanMs: 30 * DAY });
    expect(r.leads).toBe(1);
    expect(r.r2Keys).toEqual([`purge/${old.id}/a.png`]);
    expect(await getLead(ctx.db, old.id, { includeDeleted: true })).toBeNull();
    expect(await getLead(ctx.db, recent.id, { includeDeleted: true })).not.toBeNull();
    expect(await getLead(ctx.db, live.id)).not.toBeNull();
    expect(await purgeDeletedLeads(ctx.db, { now: T0, olderThanMs: 30 * DAY })).toEqual({
      leads: 0,
      r2Keys: [],
    });
  });
});

describe("checks", () => {
  it("scores 12/120 -> AI 4, total 38 and flips new -> checked (old smoke test)", async () => {
    const l = await newLead("Score Pools");
    const { check, score } = await addCheck(ctx.db, l.id, baselineInput(), T0);
    expect(score).toEqual({
      ai: 4,
      gbp: 12,
      revs: 9,
      listings: 6,
      website: 7,
      total: 38,
      named: 12,
      runs: 120,
    });
    expect(check).toMatchObject({ ai: 4, total: 38, named: 12, runs: 120 });
    expect(check.results).toHaveLength(40);
    expect((await getLead(ctx.db, l.id))?.status).toBe("checked");
  });
  it("40 result rows are written despite D1's 100-parameter limit", async () => {
    const l = await newLead("Param Pools");
    await addCheck(ctx.db, l.id, baselineInput(), T0);
    const full = await getLeadFull(ctx.db, l.id);
    expect(full?.checks[0]?.results).toHaveLength(40);
  });
  it("0/120 and empty results", async () => {
    const l = await newLead("Zero Pools");
    const z = await addCheck(
      ctx.db,
      l.id,
      checkInputSchema.parse({
        kind: "day14",
        date: "2027-01-04",
        gbp: 0,
        revs: 0,
        listings: 0,
        website: 0,
        results: cells(() => 0),
      }),
      T0,
    );
    expect(z.score).toMatchObject({ ai: 0, total: 0, named: 0, runs: 120 });
    const e = await addCheck(
      ctx.db,
      l.id,
      checkInputSchema.parse({
        kind: "extra",
        date: "2027-01-05",
        gbp: 20,
        revs: 15,
        listings: 10,
        website: 15,
        results: [],
      }),
      T0,
    );
    expect(e.score).toMatchObject({ ai: 0, total: 60, runs: 0 });
  });
  it("a non-baseline check does not change status; unknown lead is NotFound", async () => {
    const l = await newLead("Status Pools");
    await addCheck(
      ctx.db,
      l.id,
      checkInputSchema.parse({
        kind: "day14",
        date: "2027-01-04",
        gbp: 1,
        revs: 1,
        listings: 1,
        website: 1,
        results: [],
      }),
      T0,
    );
    expect((await getLead(ctx.db, l.id))?.status).toBe("new");
    await expect(addCheck(ctx.db, 999_999, baselineInput(), T0)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
  it("a failed results write removes the check row (compensation)", async () => {
    const l = await newLead("Rollback Pools");
    const bad = {
      ...baselineInput(),
      results: [{ q: 1, tool: "chatgpt", runs: 3, named: 9, who: null, sources: null }],
    } as never; // violates named <= runs CHECK
    await expect(addCheck(ctx.db, l.id, bad, T0)).rejects.toThrow();
    expect((await getLeadFull(ctx.db, l.id))?.checks).toEqual([]);
  });
  it("deleteCheck cascades results", async () => {
    const l = await newLead("Del Check Pools");
    const { check } = await addCheck(ctx.db, l.id, baselineInput(), T0);
    await deleteCheck(ctx.db, check.id);
    expect((await getLeadFull(ctx.db, l.id))?.checks).toEqual([]);
    const n = await ctx.d1
      .prepare("SELECT count(*) AS n FROM results WHERE check_id = ?")
      .bind(check.id)
      .first<{ n: number }>();
    expect(n?.n).toBe(0);
    await expect(deleteCheck(ctx.db, check.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("tasks", () => {
  it("returns all 13 in canonical order, toggles idempotently", async () => {
    const l = await newLead("Task Pools");
    await setTask(ctx.db, l.id, "gbp", true, T0);
    await setTask(ctx.db, l.id, "gbp", true, T0 + 1);
    await setTask(ctx.db, l.id, "intake", true, T0);
    await setTask(ctx.db, l.id, "intake", false, T0);
    const t = (await getLeadFull(ctx.db, l.id))?.tasks ?? [];
    expect(t).toHaveLength(13);
    expect(t.map((x) => x.key)).toEqual(TASKS.map((x) => x.key));
    expect(t.filter((x) => x.done).map((x) => x.key)).toEqual(["gbp"]);
    await expect(setTask(ctx.db, 999_999, "gbp", true, T0)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("reports", () => {
  it("issues a 128-bit token once, versions content, keeps the link stable", async () => {
    const l = await newLead("Report Pools");
    const a = await publishReport(
      ctx.db,
      l.id,
      reportInputSchema.parse({ summary: "v1", gaps: ["g1", "g2"], next: "n" }),
      T0,
    );
    expect(a.version).toBe(1);
    expect(REPORT_TOKEN_RE.test(a.token)).toBe(true);
    const b = await publishReport(
      ctx.db,
      l.id,
      reportInputSchema.parse({ summary: "v2", gaps: [] }),
      T0 + 1,
    );
    expect(b).toEqual({ token: a.token, version: 2 });
    const full = await getLeadFull(ctx.db, l.id);
    expect(full?.report).toMatchObject({ version: 2, summary: "v2", gaps: [], token: a.token });
    const n = await ctx.d1
      .prepare(
        "SELECT count(*) AS n FROM report_versions v JOIN reports r ON r.id = v.report_id WHERE r.lead_id = ?",
      )
      .bind(l.id)
      .first<{ n: number }>();
    expect(n?.n).toBe(2);
    await expect(
      publishReport(ctx.db, 999_999, reportInputSchema.parse({ summary: "x", gaps: [] }), T0),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
  it("public report by token: matches the old smoke test and leaks nothing private", async () => {
    const l = await newLead("Blue Wave Pools", {
      contact: "Dana",
      email: "dana@bluewave.test",
      phone: "555-0101",
      website: "publicpools.example",
      notes: "private notes",
    });
    await updateLead(ctx.db, l.id, { amountCents: 34_900 }, T0);
    await addCheck(ctx.db, l.id, baselineInput(), T0);
    await addCheck(
      ctx.db,
      l.id,
      checkInputSchema.parse({
        kind: "day14",
        date: "2027-01-04",
        gbp: 18,
        revs: 12,
        listings: 10,
        website: 12,
        results: cells((_q, t) => (t === "chatgpt" ? 2 : t === "google" || t === "gemini" ? 1 : 0)),
      }),
      T0,
    );
    for (const k of ["intake", "baseline", "gbp", "site_text"] as const)
      await setTask(ctx.db, l.id, k, true, T0);
    const { token } = await publishReport(
      ctx.db,
      l.id,
      reportInputSchema.parse({
        summary: "Score rose from 38 to 65.",
        gaps: "one\ntwo",
        next: "Day 30.",
      }),
      T0 + DAY,
    );

    const pr = await getPublicReportByToken(ctx.db, token);
    expect(pr).not.toBeNull();
    expect(publicReportSchema.safeParse(pr).success).toBe(true);
    expect(pr?.business).toBe("Blue Wave Pools");
    expect(pr?.baseline).toMatchObject({ total: 38, share: 10 });
    expect(pr?.current).toMatchObject({ total: 65, share: 33 });
    expect(pr?.checks).toHaveLength(2);
    expect(pr?.done).toHaveLength(4);
    expect(pr?.competitors[0]?.name).toBe("Clearwater Co");
    const blob = JSON.stringify(pr).toLowerCase();
    for (const s of [
      "dana",
      "555-0101",
      "bluewave.test",
      "publicpools.example",
      "private notes",
      "34900",
    ])
      expect(blob).not.toContain(s);
  });
  it("unknown, unpublished and soft-deleted leads return null", async () => {
    expect(await getPublicReportByToken(ctx.db, "f".repeat(32))).toBeNull();
    const l = await newLead("Hidden Pools");
    const { token } = await publishReport(
      ctx.db,
      l.id,
      reportInputSchema.parse({ summary: "s", gaps: [] }),
      T0,
    );
    expect(await getPublicReportByToken(ctx.db, token)).not.toBeNull();
    await softDeleteLead(ctx.db, l.id, T0);
    expect(await getPublicReportByToken(ctx.db, token)).toBeNull();
    await restoreLead(ctx.db, l.id, T0);
    expect(await getPublicReportByToken(ctx.db, token)).not.toBeNull();
  });
  it("a legacy token can be preserved explicitly", async () => {
    const l = await newLead("Legacy Token Pools");
    const r = await publishReport(
      ctx.db,
      l.id,
      reportInputSchema.parse({ summary: "s", gaps: [] }),
      T0,
      { token: "a1b2c3d4e5f60718293a4b5c" },
    );
    expect(r.token).toBe("a1b2c3d4e5f60718293a4b5c");
  });
});

describe("audit + evidence", () => {
  it("writes audit rows with JSON meta", async () => {
    await audit(ctx.db, {
      at: T0,
      actor: "cli",
      action: "test",
      entity: "leads",
      entityId: 5,
      meta: { a: 1 },
    });
    await audit(ctx.db, { at: T0, actor: "cli", action: "test2", entity: "leads" });
    const rows = await ctx.d1
      .prepare("SELECT entity_id, meta FROM audit_log WHERE action IN ('test','test2') ORDER BY id")
      .all<{ entity_id: string | null; meta: string | null }>();
    expect(rows.results).toEqual([
      { entity_id: "5", meta: '{"a":1}' },
      { entity_id: null, meta: null },
    ]);
  });
  it("evidence needs a unique R2 key", async () => {
    const l = await newLead("Evidence Pools");
    await addEvidence(
      ctx.db,
      {
        leadId: l.id,
        r2Key: `ev/${l.id}/1.png`,
        contentType: "image/png",
        sizeBytes: 100,
        q: 1,
        tool: "chatgpt",
        caption: "c",
      },
      T0,
    );
    await expect(
      addEvidence(
        ctx.db,
        { leadId: l.id, r2Key: `ev/${l.id}/1.png`, contentType: "image/png", sizeBytes: 100 },
        T0,
      ),
    ).rejects.toThrow();
  });
});

describe("demo seed and wipe-demo", () => {
  it("seeds through domain functions, flags is_demo, and wipes by flag (not by name)", async () => {
    const real = await newLead("Sample: A real client whose name starts with Sample"); // looks like demo, is not
    const realBefore = await countLeads(ctx.db, { demo: false });

    const r = await seedDemo(ctx.db, T0);
    expect(r.leads).toBe(7);
    expect(await countLeads(ctx.db, { demo: true })).toBe(7);
    // idempotent: running again does not duplicate
    await seedDemo(ctx.db, T0 + 1);
    expect(await countLeads(ctx.db, { demo: true })).toBe(7);

    const demo = (await listLeads(ctx.db)).filter((l) => l.isDemo);
    expect(demo.every((l) => l.notes?.includes("DEMO DATA"))).toBe(true);
    const won = demo.find((l) => l.status === "won" && l.plan === "fixwatch");
    expect(won).toMatchObject({ amountCents: 54_900, mgmtCents: 14_900, paid: true });
    const full = await getLeadFull(ctx.db, won?.id ?? 0);
    expect(full?.checks.map((c) => c.kind)).toEqual(["baseline", "day14"]);
    expect(full?.checks[1]?.total).toBeGreaterThan(full?.checks[0]?.total ?? 0);
    expect(full?.tasks.every((t) => t.done)).toBe(true);
    expect(full?.report?.token).toMatch(REPORT_TOKEN_RE);

    const w = await wipeDemo(ctx.db);
    expect(w.leads).toBe(7);
    expect(await countLeads(ctx.db, { demo: true })).toBe(0);
    expect(await countLeads(ctx.db, { demo: false })).toBe(realBefore);
    expect(await getLead(ctx.db, real.id)).not.toBeNull();
    expect((await wipeDemo(ctx.db)).leads).toBe(0);
  });
});

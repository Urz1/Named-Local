import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { legacyExportSchema, REPORT_TOKEN_RE, TASKS } from "@named-local/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importLegacy } from "../src/import-legacy";
import { countLeads, getLeadFull, getPublicReportByToken, listLeads } from "../src/repo";
import { freshDb } from "./helpers";

const FIXTURE = resolve(import.meta.dirname, "../fixtures/legacy-demo-export.json");
const raw = JSON.parse(readFileSync(FIXTURE, "utf8"));
const NOW = Date.UTC(2027, 0, 6);

let ctx: Awaited<ReturnType<typeof freshDb>>;
beforeAll(async () => {
  ctx = await freshDb();
});
afterAll(async () => {
  await ctx.close();
});

describe("legacy importer", () => {
  it("fixture is a valid legacy v1 export", () => {
    expect(legacyExportSchema.safeParse(raw).success).toBe(true);
    expect(raw.leads).toHaveLength(2);
  });

  it("round-trips the old demo export: every business fact survives", async () => {
    const rep = await importLegacy(ctx.db, raw, { now: NOW });
    expect(rep).toMatchObject({ leads: 2, checks: 2, reports: 1 });
    expect(rep.warnings).toEqual([]);

    const imported = await listLeads(ctx.db);
    expect(imported).toHaveLength(2);

    for (const entry of raw.leads) {
      const old = entry.lead;
      const id = rep.idMap[old.id];
      expect(id).toBeDefined();
      const full = await getLeadFull(ctx.db, id as number);
      expect(full).not.toBeNull();
      const l = full!.lead;

      // lead fields (blank strings become null, dollars become cents, ISO strings become epoch ms)
      expect(l.business).toBe(old.business);
      expect(l.contact).toBe(old.contact || null);
      expect(l.email).toBe(old.email || null);
      expect(l.phone).toBe(old.phone || null);
      expect(l.city).toBe(old.city || null);
      expect(l.status).toBe(old.status);
      expect(l.plan).toBe(old.plan || null);
      expect(l.amountCents).toBe(Math.round(old.amount * 100));
      expect(l.mgmtCents).toBe(Math.round(old.mgmt * 100));
      expect(l.paid).toBe(!!old.paid);
      expect(l.payDate).toBe(old.pay_date);
      expect(l.createdAt).toBe(Date.parse(old.created_at));
      expect(l.updatedAt).toBe(Date.parse(old.updated_at));
      expect(l.isDemo).toBe(false);

      // checks: same count, same scores, same cells
      expect(full!.checks).toHaveLength(entry.checks.length);
      entry.checks.forEach((oc: any, i: number) => {
        const c = full!.checks[i]!;
        expect(c).toMatchObject({
          kind: oc.kind,
          date: oc.date,
          gbp: oc.gbp,
          revs: oc.revs,
          listings: oc.listings,
          website: oc.website,
          ai: oc.ai,
          total: oc.total,
          named: oc.named,
          runs: oc.runs,
        });
        expect(c.results).toHaveLength(oc.results.length);
        for (const or of oc.results) {
          const r = c.results.find((x) => x.q === or.q && x.tool === or.tool);
          expect(r, `q${or.q}/${or.tool}`).toMatchObject({
            named: or.named,
            runs: or.runs,
            who: or.who || null,
          });
        }
      });

      // tasks
      const oldDone = entry.tasks.filter((t: any) => t.done).map((t: any) => t.key);
      expect(full!.tasks.filter((t) => t.done).map((t) => t.key)).toEqual(
        TASKS.map((t) => t.key).filter((k) => oldDone.includes(k)),
      );

      // report
      if (old.report) {
        expect(full!.report).toMatchObject({
          summary: old.report.summary,
          gaps: old.report.gaps,
          next: old.report.next,
          publishedAt: Date.parse(old.report_at),
        });
      } else {
        expect(full!.report).toBeNull();
      }
    }
  });

  it("headline numbers from the old smoke test are reproduced (38 -> 65, 10% -> 33%)", async () => {
    const lead = (await listLeads(ctx.db)).find((l) => l.business === "Blue Wave Pools")!;
    const full = await getLeadFull(ctx.db, lead.id);
    expect(full?.checks.map((c) => [c.ai, c.total, c.named])).toEqual([
      [4, 38, 12],
      [13, 65, 40],
    ]);
    const token = full!.report!.token;
    expect(token).toMatch(REPORT_TOKEN_RE); // new 128-bit token, not the legacy 24-char one
    expect(token).not.toBe("a1b2c3d4e5f60718293a4b5c");
    const pr = await getPublicReportByToken(ctx.db, token);
    expect(pr?.baseline).toMatchObject({ total: 38, share: 10 });
    expect(pr?.current).toMatchObject({ total: 65, share: 33 });
    expect(pr?.competitors[0]?.name).toBe("Clearwater Co");
    expect(JSON.stringify(pr).toLowerCase()).not.toContain("dana");
  });

  it("refuses to import twice into a non-empty database", async () => {
    await expect(importLegacy(ctx.db, raw, { now: NOW })).rejects.toThrow(/already has leads/);
    expect(await countLeads(ctx.db)).toBe(2);
  });

  it("keeps legacy tokens only when asked, and drops invalid contact fields instead of losing the lead", async () => {
    const other = await freshDb();
    try {
      const dirty = structuredClone(raw);
      dirty.leads[0].lead.email = "not-an-email";
      const rep = await importLegacy(other.db, dirty, { now: NOW, keepLegacyTokens: true });
      expect(rep.warnings.join()).toContain("invalid email dropped");
      const lead = (await listLeads(other.db)).find((l) => l.business === "Blue Wave Pools")!;
      expect(lead.email).toBeNull();
      expect((await getLeadFull(other.db, lead.id))?.report?.token).toBe(
        "a1b2c3d4e5f60718293a4b5c",
      );
    } finally {
      await other.close();
    }
  });

  it("allowExisting lets a second import add to a populated database", async () => {
    const rep = await importLegacy(ctx.db, raw, { now: NOW, allowExisting: true });
    expect(rep.leads).toBe(2);
    expect(await countLeads(ctx.db)).toBe(4);
  });
});

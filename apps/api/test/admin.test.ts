import { TASK_KEYS } from "@named-local/core";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import legacyFixture from "../../../packages/db/fixtures/legacy-demo-export.json";
import { queryHooks } from "../src/lib/middleware";
import { baseEnv, body, call, freshSession } from "./helpers";

let cookie = "";
beforeAll(async () => {
  cookie = await freshSession();
});
beforeEach(async () => {
  await baseEnv.DB.batch(
    ["audit_log", "evidence", "leads"].map((t) => baseEnv.DB.prepare(`DELETE FROM ${t}`)),
  );
  const list = await baseEnv.EVIDENCE.list();
  if (list.objects.length) await baseEnv.EVIDENCE.delete(list.objects.map((o) => o.key));
});

const api = {
  get: (p: string) => call(p, { cookie }),
  post: (p: string, json: unknown = {}) => call(p, { json, cookie }),
  put: (p: string, json: unknown) => call(p, { method: "PUT", json, cookie }),
  patch: (p: string, json: unknown) => call(p, { method: "PATCH", json, cookie }),
  del: (p: string) => call(p, { method: "DELETE", cookie }),
};
type Lead = {
  id: number;
  business: string;
  status: string;
  deletedAt: number | null;
  updatedAt: number;
};
const newLead = async (extra: Record<string, unknown> = {}) =>
  body<Lead>(
    await api.post("/api/admin/leads", { business: "Aqua Test Pools", city: "Phoenix", ...extra }),
  );
const cell = (q: number, tool: string, named: number, runs = 3, who: string | null = null) => ({
  q,
  tool,
  named,
  runs,
  who,
});
const audit = async () =>
  (
    await baseEnv.DB.prepare("SELECT * FROM audit_log ORDER BY id").all<{
      actor: string;
      action: string;
      entity: string;
      entity_id: string;
      meta: string;
    }>()
  ).results;

describe("leads", () => {
  it("creates, reads, patches and soft-deletes with validation", async () => {
    const lead = await newLead({ email: "a@mail.test", rating: 4.5, reviews: 10 });
    expect(lead).toMatchObject({ business: "Aqua Test Pools", status: "new", source: "manual" });
    const full = await body<{ lead: Lead; checks: unknown[]; tasks: unknown[]; report: unknown }>(
      await api.get(`/api/admin/leads/${lead.id}`),
    );
    expect(full.tasks).toHaveLength(13);
    expect(full.report).toBeNull();

    expect(
      (await api.patch(`/api/admin/leads/${lead.id}`, { status: "contacted", notes: "called" }))
        .status,
    ).toBe(200);
    expect((await api.patch(`/api/admin/leads/${lead.id}`, {})).status).toBe(400);
    expect((await api.patch(`/api/admin/leads/${lead.id}`, { status: "bogus" })).status).toBe(400);
    expect((await api.patch(`/api/admin/leads/${lead.id}`, { plan: "enterprise" })).status).toBe(
      400,
    );
    expect((await api.patch(`/api/admin/leads/${lead.id}`, { rating: 9 })).status).toBe(400);
    expect((await api.patch(`/api/admin/leads/999999`, { status: "won" })).status).toBe(404);

    expect((await api.del(`/api/admin/leads/${lead.id}`)).status).toBe(200);
    expect((await api.get(`/api/admin/leads/${lead.id}`)).status).toBe(404);
    expect((await api.del(`/api/admin/leads/${lead.id}`)).status).toBe(404);
    const deleted = await body<{ items: Lead[] }>(await api.get("/api/admin/leads?scope=deleted"));
    expect(deleted.items.map((l) => l.id)).toEqual([lead.id]);
    expect((await api.post(`/api/admin/leads/${lead.id}/restore`)).status).toBe(200);
    expect((await api.get(`/api/admin/leads/${lead.id}`)).status).toBe(200);
  });

  it("rejects bad ids and bodies as validation errors, not 500s", async () => {
    expect((await api.get("/api/admin/leads/abc")).status).toBe(400);
    expect((await api.get("/api/admin/leads/-1")).status).toBe(400);
    expect((await api.post("/api/admin/leads", { business: "x" })).status).toBe(400);
    expect(
      (
        await call("/api/admin/leads", {
          cookie,
          body: "[]",
          headers: { "content-type": "application/json" },
          method: "POST",
        })
      ).status,
    ).toBe(400);
  });

  describe("pagination, search, filter, sort", () => {
    beforeEach(async () => {
      for (let i = 1; i <= 30; i++) {
        await newLead({
          business: `Pool Co ${String(i).padStart(2, "0")}`,
          city: i % 2 ? "Tempe" : "Mesa",
          email: `lead${i}@mail.test`,
        });
      }
      const [first] = (
        await body<{ items: Lead[] }>(
          await api.get("/api/admin/leads?pageSize=1&sort=business&order=asc"),
        )
      ).items;
      await api.patch(`/api/admin/leads/${first?.id}`, {
        status: "won",
        plan: "fix",
        paid: true,
        amountCents: 34900,
      });
    });

    it("pages with a stable total", async () => {
      const p1 = await body<{ items: Lead[]; total: number; page: number; pageSize: number }>(
        await api.get("/api/admin/leads?page=1&pageSize=10&sort=business&order=asc"),
      );
      const p3 = await body<{ items: Lead[] }>(
        await api.get("/api/admin/leads?page=3&pageSize=10&sort=business&order=asc"),
      );
      const p4 = await body<{ items: Lead[] }>(
        await api.get("/api/admin/leads?page=4&pageSize=10&sort=business&order=asc"),
      );
      expect(p1).toMatchObject({ total: 30, page: 1, pageSize: 10 });
      expect(p1.items[0]?.business).toBe("Pool Co 01");
      expect(p3.items.at(-1)?.business).toBe("Pool Co 30");
      expect(p4.items).toEqual([]);
    });
    it("caps pageSize and validates paging", async () => {
      expect((await api.get("/api/admin/leads?pageSize=101")).status).toBe(400);
      expect((await api.get("/api/admin/leads?page=0")).status).toBe(400);
      expect((await api.get("/api/admin/leads?sort=password")).status).toBe(400);
    });
    it("searches business/city/email, case-insensitively", async () => {
      expect(
        (await body<{ total: number }>(await api.get("/api/admin/leads?q=pool%20co%200"))).total,
      ).toBe(9);
      expect((await body<{ total: number }>(await api.get("/api/admin/leads?q=MESA"))).total).toBe(
        15,
      );
      expect(
        (await body<{ total: number }>(await api.get("/api/admin/leads?q=lead17@"))).total,
      ).toBe(1);
    });
    it("treats % and _ in the search as literal characters", async () => {
      expect((await body<{ total: number }>(await api.get("/api/admin/leads?q=%25"))).total).toBe(
        0,
      );
      expect((await body<{ total: number }>(await api.get("/api/admin/leads?q=_"))).total).toBe(0);
    });
    it("filters by status, plan and paid", async () => {
      expect(
        (await body<{ total: number }>(await api.get("/api/admin/leads?status=won"))).total,
      ).toBe(1);
      expect(
        (await body<{ total: number }>(await api.get("/api/admin/leads?plan=fix&paid=true"))).total,
      ).toBe(1);
      expect(
        (await body<{ total: number }>(await api.get("/api/admin/leads?paid=false"))).total,
      ).toBe(29);
      expect(
        (await body<{ total: number }>(await api.get("/api/admin/leads?source=web"))).total,
      ).toBe(0);
    });
  });
});

describe("checks and scoring", () => {
  const all40 = (named: (q: number, tool: string) => number) =>
    Array.from({ length: 10 }, (_, i) => i + 1).flatMap((q) =>
      ["chatgpt", "google", "gemini", "perplexity"].map((t) => cell(q, t, named(q, t))),
    );

  it("scores out of 100 on the server and ignores any client-supplied ai/total", async () => {
    const lead = await newLead();
    const res = await api.post(`/api/admin/leads/${lead.id}/checks`, {
      kind: "baseline",
      date: "2026-12-20",
      results: all40((_q, t) => (t === "chatgpt" ? 3 : 0)),
      gbp: 14,
      revs: 9,
      listings: 6,
      website: 8,
      ai: 40,
      total: 100,
    });
    expect(res.status).toBe(201);
    const { check, score } = await body<{
      check: { id: number; ai: number; total: number; runs: number; named: number };
      score: Record<string, number>;
    }>(res);
    expect(score).toMatchObject({
      named: 30,
      runs: 120,
      ai: 10,
      gbp: 14,
      revs: 9,
      listings: 6,
      website: 8,
      total: 47,
    });
    expect(check).toMatchObject({ ai: 10, total: 47 });
    const lead2 = (await body<{ lead: Lead }>(await api.get(`/api/admin/leads/${lead.id}`))).lead;
    expect(lead2.status).toBe("checked");
  });

  it("rejects out-of-range and inconsistent input instead of clamping it", async () => {
    const lead = await newLead();
    const bad = (extra: object) =>
      api.post(`/api/admin/leads/${lead.id}/checks`, {
        kind: "baseline",
        date: "2026-12-20",
        results: [],
        gbp: 0,
        revs: 0,
        listings: 0,
        website: 0,
        ...extra,
      });
    expect((await bad({ gbp: 21 })).status).toBe(400);
    expect((await bad({ revs: -1 })).status).toBe(400);
    expect((await bad({ date: "20-12-2026" })).status).toBe(400);
    expect((await bad({ kind: "monthly" })).status).toBe(400);
    expect((await bad({ results: [cell(1, "chatgpt", 4, 3)] })).status).toBe(400);
    expect((await bad({ results: [cell(11, "chatgpt", 1)] })).status).toBe(400);
    expect((await bad({ results: [cell(1, "bing", 1)] })).status).toBe(400);
    expect((await bad({ results: [cell(1, "chatgpt", 1), cell(1, "chatgpt", 2)] })).status).toBe(
      400,
    );
    expect(
      (
        await api.post("/api/admin/leads/99999/checks", {
          kind: "baseline",
          date: "2026-12-20",
          results: [],
          gbp: 0,
          revs: 0,
          listings: 0,
          website: 0,
        })
      ).status,
    ).toBe(404);
  });

  it("edits a check: replaces scores and every result cell atomically", async () => {
    const lead = await newLead();
    const mk = await body<{ check: { id: number } }>(
      await api.post(`/api/admin/leads/${lead.id}/checks`, {
        kind: "baseline",
        date: "2026-12-20",
        results: [cell(1, "chatgpt", 1), cell(2, "google", 0)],
        gbp: 5,
        revs: 5,
        listings: 5,
        website: 5,
      }),
    );
    const id = mk.check.id;
    const res = await api.put(`/api/admin/checks/${id}`, {
      kind: "day14",
      date: "2027-01-03",
      results: [cell(3, "gemini", 3, 3, "Rival Pools")],
      gbp: 10,
      revs: 10,
      listings: 8,
      website: 12,
      notes: "re-test",
    });
    expect(res.status).toBe(200);
    const out = await body<{
      check: { kind: string; results: { q: number }[]; ai: number; total: number };
      score: { total: number };
    }>(res);
    expect(out.check.kind).toBe("day14");
    expect(out.check.results.map((r) => r.q)).toEqual([3]);
    expect(out.check).toMatchObject({ ai: 40, total: 80 });
    const bad = await api.put(`/api/admin/checks/${id}`, {
      kind: "day14",
      date: "2027-01-03",
      results: [cell(1, "chatgpt", 9, 3)],
      gbp: 1,
      revs: 1,
      listings: 1,
      website: 1,
    });
    expect(bad.status).toBe(400);
    const still = await body<{ checks: { results: unknown[] }[] }>(
      await api.get(`/api/admin/leads/${lead.id}`),
    );
    expect(still.checks[0]?.results).toHaveLength(1); // failed edit changed nothing
    expect(
      (
        await api.put("/api/admin/checks/99999", {
          kind: "baseline",
          date: "2026-12-20",
          results: [],
          gbp: 0,
          revs: 0,
          listings: 0,
          website: 0,
        })
      ).status,
    ).toBe(404);
  });

  it("bulk upserts result cells and recomputes the AI score from every stored cell", async () => {
    const lead = await newLead();
    const mk = await body<{ check: { id: number } }>(
      await api.post(`/api/admin/leads/${lead.id}/checks`, {
        kind: "baseline",
        date: "2026-12-20",
        results: [cell(1, "chatgpt", 0)],
        gbp: 0,
        revs: 0,
        listings: 0,
        website: 0,
      }),
    );
    const url = `/api/admin/checks/${mk.check.id}/results`;
    let out = await body<{
      check: { results: unknown[]; ai: number };
      score: { runs: number; named: number };
    }>(
      await api.put(url, {
        results: [cell(1, "chatgpt", 3), cell(2, "chatgpt", 0), cell(3, "chatgpt", 0)],
      }),
    );
    expect(out.check.results).toHaveLength(3); // (1,chatgpt) updated in place, two added
    expect(out.score).toMatchObject({ runs: 9, named: 3, ai: 13 });
    out = await body(await api.put(url, { results: [cell(2, "chatgpt", 3, 3, "A; B")] }));
    expect(out.check.results).toHaveLength(3);
    expect(out.score).toMatchObject({ runs: 9, named: 6, ai: 27 });
    expect((await api.put(url, { results: [] })).status).toBe(400);
    expect(
      (await api.put("/api/admin/checks/99999/results", { results: [cell(1, "chatgpt", 1)] }))
        .status,
    ).toBe(404);
  });

  it("deletes a check and its results", async () => {
    const lead = await newLead();
    const mk = await body<{ check: { id: number } }>(
      await api.post(`/api/admin/leads/${lead.id}/checks`, {
        kind: "baseline",
        date: "2026-12-20",
        results: [cell(1, "chatgpt", 1)],
        gbp: 0,
        revs: 0,
        listings: 0,
        website: 0,
      }),
    );
    expect((await api.del(`/api/admin/checks/${mk.check.id}`)).status).toBe(200);
    expect((await api.del(`/api/admin/checks/${mk.check.id}`)).status).toBe(404);
    expect(
      (await baseEnv.DB.prepare("SELECT count(*) AS n FROM results").first<{ n: number }>())?.n,
    ).toBe(0);
  });
});

describe("tasks", () => {
  it("sets any of the 13 tasks and rejects unknown keys", async () => {
    const lead = await newLead();
    const res = await api.put(`/api/admin/leads/${lead.id}/tasks`, { key: "gbp", done: true });
    const { tasks } = await body<{ tasks: { key: string; done: boolean }[] }>(res);
    expect(tasks).toHaveLength(13);
    expect(tasks.filter((t) => t.done).map((t) => t.key)).toEqual(["gbp"]);
    expect(
      (await api.put(`/api/admin/leads/${lead.id}/tasks`, { key: "make_coffee", done: true }))
        .status,
    ).toBe(400);
    expect(
      (await api.put(`/api/admin/leads/${lead.id}/tasks`, { key: "gbp", done: "yes" })).status,
    ).toBe(400);
    expect((await api.put("/api/admin/leads/99999/tasks", { key: "gbp", done: true })).status).toBe(
      404,
    );
  });

  it("concurrent toggles on different keys all land, none is lost", async () => {
    const lead = await newLead();
    const rs = await Promise.all(
      TASK_KEYS.map((key) => api.put(`/api/admin/leads/${lead.id}/tasks`, { key, done: true })),
    );
    expect(rs.map((r) => r.status)).toEqual(TASK_KEYS.map(() => 200));
    const { tasks } = await body<{ tasks: { done: boolean }[] }>(
      await api.get(`/api/admin/leads/${lead.id}`),
    );
    expect(tasks.every((t) => t.done)).toBe(true);
  });

  it("concurrent writes to the same key never error or duplicate; the last value written wins", async () => {
    const lead = await newLead();
    const rs = await Promise.all(
      Array.from({ length: 24 }, (_, i) =>
        api.put(`/api/admin/leads/${lead.id}/tasks`, { key: "intake", done: i % 2 === 0 }),
      ),
    );
    expect(rs.map((r) => r.status)).toEqual(Array(24).fill(200));
    const rows = (
      await baseEnv.DB.prepare("SELECT done FROM tasks WHERE lead_id = ? AND key = 'intake'")
        .bind(lead.id)
        .all<{ done: number }>()
    ).results;
    expect(rows).toHaveLength(1);
    await api.put(`/api/admin/leads/${lead.id}/tasks`, { key: "intake", done: false });
    const { tasks } = await body<{ tasks: { key: string; done: boolean }[] }>(
      await api.get(`/api/admin/leads/${lead.id}`),
    );
    expect(tasks.find((t) => t.key === "intake")?.done).toBe(false);
  });
});

describe("dashboard and stats", () => {
  async function seed(n: number) {
    for (let i = 0; i < n; i++) {
      const l = await newLead({ business: `Dash Pools ${i}` });
      if (i % 3 === 0)
        await api.patch(`/api/admin/leads/${l.id}`, {
          status: "won",
          plan: "fixwatch",
          paid: true,
          amountCents: 54900,
          mgmtCents: 14900,
          payDate: "2026-12-10",
        });
      if (i % 3 === 1)
        await api.patch(`/api/admin/leads/${l.id}`, { plan: "fix", amountCents: 34900 });
      if (i % 2 === 0)
        await api.post(`/api/admin/leads/${l.id}/checks`, {
          kind: "baseline",
          date: "2026-12-20",
          results: [cell(1, "chatgpt", 1)],
          gbp: 10,
          revs: 5,
          listings: 5,
          website: 5,
        });
      await api.put(`/api/admin/leads/${l.id}/tasks`, { key: "intake", done: true });
    }
  }

  it("aggregates stages, revenue, delivery and follow-ups correctly", async () => {
    await seed(6); // i=0,3 won+paid(fixwatch); i=1,4 invoiced fix; i=2,5 plain new
    const d = await body<{
      stages: Record<string, number>;
      followups: { id: number }[];
      delivery: {
        tasksDone: number;
        tasksTotal: number;
        hasBaseline: boolean;
        lastScore: number | null;
      }[];
      revenue: {
        collectedCents: number;
        invoicedCents: number;
        mrrCents: number;
        paidClients: unknown[];
      };
      numbers: Record<string, number>;
    }>(await api.get("/api/admin/dashboard"));
    expect(d.stages).toMatchObject({ won: 2 });
    expect(d.revenue).toMatchObject({
      collectedCents: 109800,
      invoicedCents: 69800,
      mrrCents: 29800,
    });
    expect(d.revenue.paidClients).toHaveLength(2);
    expect(d.numbers).toMatchObject({
      totalLeads: 6,
      won: 2,
      watchClients: 2,
      mrrCents: 29800,
      tasksTotalTotal: d.delivery.length * 13,
    });
    expect(d.delivery.map((x) => [x.tasksTotal, x.tasksDone])).toEqual(
      d.delivery.map(() => [13, 1]),
    );
    expect(d.delivery.filter((x) => x.hasBaseline).map((x) => x.lastScore)).toEqual([38, 38, 38]);
    expect(d.delivery.filter((x) => !x.hasBaseline && x.lastScore !== null)).toEqual([]);
    expect(d.followups.length).toBeGreaterThan(0);
    const s = await body<{
      total: number;
      byStatus: Record<string, number>;
      revenueCents: number;
      mrrCents: number;
      clients: number;
    }>(await api.get("/api/admin/stats"));
    expect(s).toMatchObject({ total: 6, revenueCents: 109800, mrrCents: 29800, clients: 2 });
    expect(s.byStatus.won).toBe(2);
  });

  it("uses a fixed number of SQL statements no matter how many leads exist (no per-lead loops)", async () => {
    let n = 0;
    queryHooks.onQuery = () => n++;
    try {
      const measure = async () => {
        const out: Record<string, number> = {};
        for (const p of ["/api/admin/dashboard", "/api/admin/stats", "/api/admin/export"]) {
          n = 0;
          expect((await call(p, { cookie })).status).toBe(200);
          out[p] = n;
        }
        return out;
      };
      await seed(2);
      const small = await measure();
      await seed(25);
      const large = await measure();
      expect(small["/api/admin/dashboard"]).toBeGreaterThan(0); // the hook really counts
      expect(large).toEqual(small);
    } finally {
      queryHooks.onQuery = undefined;
    }
  }, 60_000);
});

describe("cascades, soft delete and purge", () => {
  async function fullLead() {
    const lead = await newLead();
    await api.post(`/api/admin/leads/${lead.id}/checks`, {
      kind: "baseline",
      date: "2026-12-20",
      results: [cell(1, "chatgpt", 1), cell(2, "google", 0)],
      gbp: 1,
      revs: 1,
      listings: 1,
      website: 1,
    });
    await api.put(`/api/admin/leads/${lead.id}/tasks`, { key: "intake", done: true });
    await api.put(`/api/admin/leads/${lead.id}/report/draft`, {
      summary: "s",
      gaps: ["g1", "g2"],
      next: "",
    });
    await api.post(`/api/admin/leads/${lead.id}/report/publish`);
    const key = `leads/${lead.id}/${crypto.randomUUID()}.png`;
    await baseEnv.EVIDENCE.put(key, new Uint8Array([1, 2, 3]), {
      httpMetadata: { contentType: "image/png" },
    });
    await api.post(`/api/admin/leads/${lead.id}/evidence`, { key });
    return { lead, key };
  }
  const counts = async () =>
    Object.fromEntries(
      await Promise.all(
        [
          "leads",
          "checks",
          "results",
          "tasks",
          "reports",
          "report_versions",
          "report_gaps",
          "report_drafts",
          "evidence",
        ].map(async (t) => [
          t,
          (await baseEnv.DB.prepare(`SELECT count(*) AS n FROM ${t}`).first<{ n: number }>())?.n,
        ]),
      ),
    ) as Record<string, number>;

  it("hard-deleting a lead cascades through every child table (database level)", async () => {
    const { lead } = await fullLead();
    expect((await counts()).results).toBe(2);
    await baseEnv.DB.prepare("DELETE FROM leads WHERE id = ?").bind(lead.id).run();
    expect(Object.values(await counts()).every((n) => n === 0)).toBe(true);
  });

  it("soft delete keeps the data; purge removes rows and R2 files, honouring the retention age", async () => {
    const { lead, key } = await fullLead();
    await api.del(`/api/admin/leads/${lead.id}`);
    const kept = await body<{ leads: number }>(
      await api.post("/api/admin/maintenance/purge", { olderThanDays: 30 }),
    );
    expect(kept.leads).toBe(0);
    expect((await counts()).leads).toBe(1);
    await new Promise((r) => setTimeout(r, 5));
    const purged = await body<{ leads: number; r2ObjectsDeleted: number }>(
      await api.post("/api/admin/maintenance/purge", { olderThanDays: 0 }),
    );
    expect(purged).toEqual({ leads: 1, r2ObjectsDeleted: 1 });
    expect(Object.values(await counts()).every((n) => n === 0)).toBe(true);
    expect(await baseEnv.EVIDENCE.head(key)).toBeNull();
    expect((await audit()).some((a) => a.action === "lead.purge")).toBe(true);
  });

  it("deleting a check cascades to its results and evidence rows", async () => {
    const { lead } = await fullLead();
    const full = await body<{ checks: { id: number }[] }>(
      await api.get(`/api/admin/leads/${lead.id}`),
    );
    await api.del(`/api/admin/checks/${full.checks[0]?.id}`);
    expect((await counts()).results).toBe(0);
  });

  it("demo data can be loaded outside production and wiped by flag; it is blocked in production", async () => {
    expect(
      (await call("/api/admin/demo", { json: {}, cookie, env: { ENVIRONMENT: "production" } }))
        .status,
    ).toBe(409);
    const seeded = await body<{ leads: number }>(await api.post("/api/admin/demo"));
    expect(seeded.leads).toBeGreaterThan(3);
    const real = await newLead({ business: "Real Customer Pools" });
    const wiped = await body<{ leads: number }>(await api.del("/api/admin/demo"));
    expect(wiped.leads).toBe(seeded.leads);
    expect((await api.get(`/api/admin/leads/${real.id}`)).status).toBe(200);
  });
});

describe("export and import", () => {
  async function populated() {
    const lead = await newLead({
      business: '=HYPERLINK("http://evil.test")',
      email: "csv@mail.test",
      contact: "+cmd|' /C calc'!A0",
    });
    await api.post(`/api/admin/leads/${lead.id}/checks`, {
      kind: "baseline",
      date: "2026-12-20",
      results: [cell(1, "chatgpt", 2, 3, "Rival")],
      gbp: 10,
      revs: 5,
      listings: 5,
      website: 5,
    });
    await api.put(`/api/admin/leads/${lead.id}/tasks`, { key: "intake", done: true });
    await api.patch(`/api/admin/leads/${lead.id}`, {
      plan: "fix",
      amountCents: 34900,
      paid: true,
      payDate: "2026-12-15",
    });
    await api.put(`/api/admin/leads/${lead.id}/report/draft`, {
      summary: "sum",
      gaps: ["g"],
      next: "n",
    });
    const { token } = await body<{ token: string }>(
      await api.post(`/api/admin/leads/${lead.id}/report/publish`),
    );
    return { lead, token };
  }

  it("exports JSON as an attachment with report tokens, and CSV with formula injection neutralised", async () => {
    await populated();
    const j = await api.get("/api/admin/export");
    expect(j.headers.get("content-disposition")).toMatch(
      /attachment; filename="named-local-backup-\d{4}-\d{2}-\d{2}\.json"/,
    );
    expect(j.headers.get("cache-control")).toBe("no-store");
    const data = await body<{
      app: string;
      version: number;
      leads: { report: { token: string } | null }[];
    }>(j);
    expect(data).toMatchObject({ app: "Named Local", version: 2 });
    expect(data.leads[0]?.report?.token).toMatch(/^[a-f0-9]{32}$/);

    const c = await api.get("/api/admin/export/csv");
    expect(c.headers.get("content-type")).toContain("text/csv");
    const csv = await c.text();
    expect(csv.split("\r\n")[0]).toContain("business,contact,email");
    expect(csv).toContain('"\'=HYPERLINK(""http://evil.test"")"');
    expect(csv).toContain(",'+cmd|' /C calc'!A0,");
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/);
    expect(csv).toContain("349.00");
  });

  it("round-trips: export, wipe, import restores leads, scores, tasks, report and the same client link", async () => {
    const { token } = await populated();
    const backup = await body<Record<string, unknown>>(await api.get("/api/admin/export"));
    await baseEnv.DB.prepare("DELETE FROM leads").run();
    expect((await call(`/api/report/${token}`)).status).toBe(404);

    const res = await api.post("/api/admin/import", backup);
    expect(res.status).toBe(201);
    expect(await body(res)).toMatchObject({
      leads: 1,
      checks: 1,
      tasks: 1,
      reports: 1,
      warnings: [],
    });
    const pub = await body<{ summary: string; score: { total: number } }>(
      await call(`/api/report/${token}`),
    );
    expect(pub.summary).toBe("sum");
    expect(pub.score.total).toBe(10 + 5 + 5 + 5 + Math.round((40 * 2) / 3));
    const again = await api.post("/api/admin/import", backup);
    expect(again.status).toBe(409);
    // Even with allowExisting, a client link that already exists is refused up front and nothing is written.
    const dup = await api.post("/api/admin/import?allowExisting=true", { ...backup });
    expect(dup.status).toBe(409);
    expect(
      (await baseEnv.DB.prepare("SELECT count(*) AS n FROM leads").first<{ n: number }>())?.n,
    ).toBe(1);
  });

  it("recomputes scores on import instead of trusting the file", async () => {
    await populated();
    const backup = await body<{ leads: { checks: { gbp: number }[] }[] }>(
      await api.get("/api/admin/export"),
    );
    await baseEnv.DB.prepare("DELETE FROM leads").run();
    (backup.leads[0] as { checks: { gbp: number }[] }).checks[0]!.gbp = 20;
    const res = await api.post("/api/admin/import", backup);
    expect(res.status).toBe(201);
    const row = await baseEnv.DB.prepare("SELECT gbp, ai, total FROM checks").first<{
      gbp: number;
      ai: number;
      total: number;
    }>();
    expect(row?.total).toBe(row!.ai + 20 + 5 + 5 + 5);
  });

  it("rejects a malformed backup with a problem listing the bad paths, and writes nothing", async () => {
    const res = await api.post("/api/admin/import", {
      app: "Named Local",
      version: 2,
      exportedAt: 1,
      leads: [{ lead: { id: "x" } }],
    });
    expect(res.status).toBe(400);
    expect(
      await baseEnv.DB.prepare("SELECT count(*) AS n FROM leads").first<{ n: number }>(),
    ).toEqual({ n: 0 });
  });

  it("imports a prototype (v1) export through the legacy converter", async () => {
    const res = await api.post("/api/admin/import", legacyFixture);
    expect(res.status).toBe(201);
    const out = await body<{ leads: number; checks: number }>(res);
    expect(out.leads).toBeGreaterThan(0);
    const total = (
      await baseEnv.DB.prepare("SELECT count(*) AS n FROM leads").first<{ n: number }>()
    )?.n;
    expect(total).toBe(out.leads);
  });

  it("limits import size to 5 MiB", async () => {
    const res = await call("/api/admin/import", {
      cookie,
      body: `{"pad":"${"a".repeat(5 * 1024 * 1024 + 10)}"}`,
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(res.status).toBe(413);
    const normal = await call("/api/admin/leads", {
      cookie,
      body: `{"business":"${"a".repeat(1024 * 1024 + 10)}"}`,
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(normal.status).toBe(413);
  }, 30_000);
});

describe("evidence (R2 presigned upload)", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

  it("presigns a short-lived PUT URL for an allowed type with a server-chosen key", async () => {
    const lead = await newLead();
    const res = await api.post(`/api/admin/leads/${lead.id}/evidence/presign`, {
      contentType: "image/png",
      sizeBytes: 1234,
    });
    expect(res.status).toBe(200);
    const out = await body<{
      key: string;
      uploadUrl: string;
      method: string;
      headers: Record<string, string>;
      expiresInSeconds: number;
    }>(res);
    expect(out.key).toMatch(new RegExp(`^leads/${lead.id}/[0-9a-f-]{36}\\.png$`));
    const url = new URL(out.uploadUrl);
    expect(url.host).toBe("0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
    expect(url.pathname).toBe(`/test-bucket/${out.key}`);
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(out).toMatchObject({
      method: "PUT",
      headers: { "content-type": "image/png" },
      expiresInSeconds: 300,
    });
    expect(out.uploadUrl).not.toContain(baseEnv.R2_SECRET_ACCESS_KEY as string);
  });

  it("refuses disallowed types and sizes, unknown leads, and unconfigured storage", async () => {
    const lead = await newLead();
    const p = (json: unknown, env?: object) =>
      call(`/api/admin/leads/${lead.id}/evidence/presign`, { json, cookie, env: env as never });
    expect((await p({ contentType: "text/html", sizeBytes: 10 })).status).toBe(400);
    expect((await p({ contentType: "image/svg+xml", sizeBytes: 10 })).status).toBe(400);
    expect((await p({ contentType: "image/png", sizeBytes: 11 * 1024 * 1024 })).status).toBe(400);
    expect(
      (await p({ contentType: "image/png", sizeBytes: 10 }, { R2_SECRET_ACCESS_KEY: undefined }))
        .status,
    ).toBe(503);
    expect(
      (
        await api.post("/api/admin/leads/99999/evidence/presign", {
          contentType: "image/png",
          sizeBytes: 10,
        })
      ).status,
    ).toBe(404);
  });

  it("confirm records an uploaded object; list, download URL and delete work", async () => {
    const lead = await newLead();
    const key = `leads/${lead.id}/${crypto.randomUUID()}.png`;
    await baseEnv.EVIDENCE.put(key, png, { httpMetadata: { contentType: "image/png" } });
    const res = await api.post(`/api/admin/leads/${lead.id}/evidence`, {
      key,
      q: 3,
      tool: "gemini",
      caption: "Gemini answer",
    });
    expect(res.status).toBe(201);
    const row = await body<{
      id: number;
      sizeBytes: number;
      contentType: string;
      q: number;
      tool: string;
    }>(res);
    expect(row).toMatchObject({ sizeBytes: 4, contentType: "image/png", q: 3, tool: "gemini" });
    expect(
      (await body<unknown[]>(await api.get(`/api/admin/leads/${lead.id}/evidence`))).length,
    ).toBe(1);
    const dl = await body<{ url: string }>(await api.get(`/api/admin/evidence/${row.id}/url`));
    expect(new URL(dl.url).searchParams.get("X-Amz-Signature")).toBeTruthy();
    expect((await api.del(`/api/admin/evidence/${row.id}`)).status).toBe(200);
    expect(await baseEnv.EVIDENCE.head(key)).toBeNull();
    expect((await api.del(`/api/admin/evidence/${row.id}`)).status).toBe(404);
  });

  it("confirm validates the key: another lead's prefix, traversal and unknown objects are rejected", async () => {
    const a = await newLead();
    const b = await newLead({ business: "Other Pools" });
    const keyB = `leads/${b.id}/${crypto.randomUUID()}.png`;
    await baseEnv.EVIDENCE.put(keyB, png, { httpMetadata: { contentType: "image/png" } });
    expect((await api.post(`/api/admin/leads/${a.id}/evidence`, { key: keyB })).status).toBe(400);
    expect(
      (
        await api.post(`/api/admin/leads/${a.id}/evidence`, {
          key: `leads/${a.id}/../${b.id}/x.png`,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api.post(`/api/admin/leads/${a.id}/evidence`, {
          key: `leads/${a.id}/${crypto.randomUUID()}.png`,
        })
      ).status,
    ).toBe(409);
  });

  it("confirm rejects and deletes a wrong-type or oversize upload", async () => {
    const lead = await newLead();
    const bad = `leads/${lead.id}/${crypto.randomUUID()}.png`;
    await baseEnv.EVIDENCE.put(bad, "<script>alert(1)</script>", {
      httpMetadata: { contentType: "text/html" },
    });
    expect((await api.post(`/api/admin/leads/${lead.id}/evidence`, { key: bad })).status).toBe(422);
    expect(await baseEnv.EVIDENCE.head(bad)).toBeNull();
    const big = `leads/${lead.id}/${crypto.randomUUID()}.png`;
    await baseEnv.EVIDENCE.put(big, new Uint8Array(10 * 1024 * 1024 + 1), {
      httpMetadata: { contentType: "image/png" },
    });
    expect((await api.post(`/api/admin/leads/${lead.id}/evidence`, { key: big })).status).toBe(422);
    expect(await baseEnv.EVIDENCE.head(big)).toBeNull();
  }, 30_000);
});

describe("audit log", () => {
  it("records who changed what; payment changes carry old and new values, other changes only field names", async () => {
    const lead = await newLead();
    await api.patch(`/api/admin/leads/${lead.id}`, {
      plan: "launch",
      amountCents: 24900,
      paid: true,
    });
    await api.patch(`/api/admin/leads/${lead.id}`, {
      email: "secret-new@mail.test",
      phone: "602-555-0111",
      status: "contacted",
    });
    await api.patch(`/api/admin/leads/${lead.id}`, { status: "contacted" }); // no-op: nothing recorded
    await api.del(`/api/admin/leads/${lead.id}`);
    const rows = await audit();
    expect(rows.map((r) => r.action)).toEqual([
      "lead.create",
      "payment.update",
      "lead.update",
      "lead.delete",
    ]);
    const owner = (await baseEnv.DB.prepare("SELECT id FROM user").first<{ id: string }>())?.id;
    expect(rows.every((r) => r.actor === owner)).toBe(true);
    const pay = JSON.parse(rows[1]?.meta ?? "{}") as {
      changes: Record<string, { from: unknown; to: unknown }>;
      requestId: string;
    };
    expect(pay.changes.amountCents).toEqual({ from: 0, to: 24900 });
    expect(pay.changes.paid).toEqual({ from: false, to: true });
    expect(pay.requestId).toMatch(/^[0-9a-f-]{36}$/);
    const other = rows[2]?.meta ?? "";
    expect(other).not.toContain("secret-new@mail.test");
    expect(other).not.toContain("602-555-0111");
    expect(JSON.parse(other).fields.sort()).toEqual(["email", "phone", "status"]);
  });

  it("is readable through the API, paged, filterable and never writable", async () => {
    const lead = await newLead();
    await api.patch(`/api/admin/leads/${lead.id}`, { notes: "n" });
    const res = await body<{ items: { entity: string; entityId: string }[]; total: number }>(
      await api.get(`/api/admin/audit?entity=lead&entityId=${lead.id}&pageSize=1`),
    );
    expect(res.total).toBe(2);
    expect(res.items).toHaveLength(1);
    expect((await call("/api/admin/audit", { method: "DELETE", cookie })).status).toBe(404);
    expect((await call("/api/admin/audit", { json: {}, cookie })).status).toBe(404);
  });
});

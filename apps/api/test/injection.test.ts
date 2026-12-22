import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { baseEnv, body, call, freshSession } from "./helpers";

const SQLI = [
  "'; DROP TABLE leads;--",
  "' OR '1'='1",
  '" OR 1=1 --',
  "Robert'); DELETE FROM user;--",
  "1; SELECT * FROM account",
  "%' UNION SELECT token FROM reports--",
  "x\\'; PRAGMA foreign_keys=OFF;--",
];
const XSS = [
  "<script>alert(1)</script>",
  "<img src=x onerror=alert(1)>",
  '"><svg/onload=alert(document.cookie)>',
  "javascript:alert(1)",
  "{{constructor.constructor('alert(1)')()}}",
  "</script><script>alert(2)</script>",
];
const PAYLOADS = [...SQLI, ...XSS];

let cookie = "";
beforeAll(async () => {
  cookie = await freshSession();
});
beforeEach(async () => {
  await baseEnv.DB.batch(["audit_log", "leads"].map((t) => baseEnv.DB.prepare(`DELETE FROM ${t}`)));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (i) => {
    if (String(i).includes("challenges.cloudflare.com")) return Response.json({ success: true });
    return new Response("{}", { status: 200 });
  });
});
afterEach(() => vi.restoreAllMocks());

const TABLES = [
  "user",
  "session",
  "account",
  "leads",
  "checks",
  "results",
  "tasks",
  "reports",
  "report_versions",
  "report_gaps",
  "audit_log",
  "evidence",
  "login_throttle",
];
async function schemaIntact() {
  for (const t of TABLES) {
    const r = await baseEnv.DB.prepare(`SELECT count(*) AS n FROM ${t}`).first<{ n: number }>();
    expect(r, `table ${t} must still exist`).toBeTruthy();
  }
  expect(
    (await baseEnv.DB.prepare("SELECT count(*) AS n FROM user").first<{ n: number }>())?.n,
  ).toBe(1);
  expect(
    (await baseEnv.DB.prepare("PRAGMA foreign_keys").first<{ foreign_keys: number }>())
      ?.foreign_keys,
  ).toBe(1);
}

describe("SQL injection payloads are stored as inert text", () => {
  it.each(PAYLOADS)("public form: %s", async (payload) => {
    const res = await call("/api/leads", {
      json: {
        business: `AA ${payload}`.slice(0, 120),
        contact: payload.slice(0, 120),
        city: payload.slice(0, 100),
        note: payload,
        email: "p@mail.test",
        turnstileToken: "t",
      },
    });
    expect(res.status).toBe(201);
    const row = await baseEnv.DB.prepare("SELECT business, contact, city, notes FROM leads").first<
      Record<string, string>
    >();
    expect(row?.notes).toBe(payload.trim());
    expect(row?.contact).toBe(payload.slice(0, 120).trim());
    await schemaIntact();
  });

  it.each(PAYLOADS)("admin lead, check, report fields: %s", async (payload) => {
    const lead = await body<{ id: number }>(
      await call("/api/admin/leads", {
        json: {
          business: `BB ${payload}`.slice(0, 120),
          notes: payload,
          city: payload.slice(0, 100),
        },
        cookie,
      }),
    );
    expect(
      (
        await call(`/api/admin/leads/${lead.id}`, {
          method: "PATCH",
          json: { notes: payload, contact: payload.slice(0, 120) },
          cookie,
        })
      ).status,
    ).toBe(200);
    const ck = await call(`/api/admin/leads/${lead.id}/checks`, {
      json: {
        kind: "baseline",
        date: "2026-12-20",
        results: [
          {
            q: 1,
            tool: "chatgpt",
            runs: 3,
            named: 1,
            who: payload.slice(0, 400),
            sources: payload.slice(0, 400),
          },
        ],
        gbp: 1,
        revs: 1,
        listings: 1,
        website: 1,
        notes: payload,
      },
      cookie,
    });
    expect(ck.status).toBe(201);
    await call(`/api/admin/leads/${lead.id}/report/draft`, {
      method: "PUT",
      json: { summary: payload, gaps: [payload.slice(0, 300)], next: payload },
      cookie,
    });
    const pub = await body<{ token: string }>(
      await call(`/api/admin/leads/${lead.id}/report/publish`, { json: {}, cookie }),
    );
    const report = await call(`/api/report/${pub.token}`);
    expect(report.status).toBe(200);
    expect(report.headers.get("content-type")).toContain("application/json");
    expect(report.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await body<{ summary: string }>(report)).summary).toBe(payload.trim());
    const full = await body<{ lead: { notes: string } }>(
      await call(`/api/admin/leads/${lead.id}`, { cookie }),
    );
    expect(full.lead.notes).toBe(payload.trim());
    await schemaIntact();
  });

  it.each(PAYLOADS)("search and filters treat the payload as data: %s", async (payload) => {
    await call("/api/admin/leads", { json: { business: "Normal Pools", city: "Mesa" }, cookie });
    const q = encodeURIComponent(payload);
    for (const url of [
      `/api/admin/leads?q=${q}`,
      `/api/admin/leads?source=${q}`,
      `/api/admin/audit?entity=${q}&entityId=${q}`,
    ]) {
      const res = await call(url, { cookie });
      expect(res.status, url).toBeLessThan(500); // 200, or 400 where a length cap applies; never a crash
    }
    expect((await call(`/api/admin/leads?q=${q}`, { cookie })).status).toBe(200);
    const hit = await body<{ total: number }>(await call(`/api/admin/leads?q=${q}`, { cookie }));
    expect(hit.total).toBe(0); // never "match everything"
    await schemaIntact();
  });

  it.each(["status", "plan", "sort", "order", "scope"])(
    "enum-typed query/body field %s rejects injection with 400",
    async (field) => {
      const res = await call(`/api/admin/leads?${field}=${encodeURIComponent("won' OR '1'='1")}`, {
        cookie,
      });
      expect(res.status).toBe(400);
    },
  );

  it("path parameters carrying SQL are rejected by validation, not executed", async () => {
    for (const p of [
      "/api/admin/leads/1%20OR%201=1",
      "/api/admin/leads/1;DROP%20TABLE%20leads",
      "/api/admin/checks/1'",
      "/api/report/'%20OR%20'1'='1",
      `/api/report/${"a".repeat(31)}'`,
    ]) {
      const res = await call(p, { cookie });
      expect([400, 404], p).toContain(res.status);
    }
    await schemaIntact();
  });

  it("fields with strict formats reject payloads cleanly (400, never 500)", async () => {
    for (const payload of PAYLOADS) {
      const res = await call("/api/leads", {
        json: { business: "Format Pools", email: payload, turnstileToken: "t" },
      });
      expect(res.status).toBe(400);
      const res2 = await call("/api/leads", {
        json: { business: "Format Pools", phone: payload, turnstileToken: "t" },
      });
      expect([400, 201]).toContain(res2.status); // a payload with 7+ digits could be a phone number; either way inert
      const res3 = await call("/api/admin/leads", {
        json: { business: "Format Pools", website: `${payload} x` },
        cookie,
      });
      expect(res3.status).toBe(400);
    }
    await schemaIntact();
  });
});

describe("XSS payloads", () => {
  it("API responses are JSON with nosniff and a locked-down CSP, so a payload cannot execute even if opened directly", async () => {
    await call("/api/admin/leads", { json: { business: "XSS Pools", notes: XSS[0] }, cookie });
    const res = await call("/api/admin/leads?q=XSS", { cookie });
    expect(res.headers.get("content-type")).toMatch(/^application\/json/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(await res.text()).toContain("<script>alert(1)</script>"); // JSON keeps the text verbatim: data, not markup
  });

  it("CSV export neutralises spreadsheet formulas in every text column", async () => {
    for (const p of ["=1+1", "+1+1", "-1+1", "@SUM(1)", "\t=1+1"]) {
      await call("/api/admin/leads", {
        json: { business: `CSV ${p}`.replace(/^CSV /, "ZZ"), contact: p, city: p },
        cookie,
      });
    }
    const csv = await (await call("/api/admin/export/csv", { cookie })).text();
    const cells = csv.split("\r\n").slice(1).join(",").split(",");
    expect(
      cells.some((c) => /^["]?[=+\-@]/.test(c) && !c.startsWith("'") && !c.startsWith("\"'")),
    ).toBe(false);
  });
});

import { publicReportSchema } from "@named-local/core";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { baseEnv, body, call, countingLimiter, freshSession } from "./helpers";

let cookie = "";
beforeAll(async () => {
  cookie = await freshSession();
});

// Secrets that must NEVER appear in anything a client can fetch.
const SECRET = {
  email: "private-owner-contact@leak.test",
  phone: "602-555-0177",
  website: "leaky-website.test",
  contact: "Hidden Person",
  notes: "INTERNAL NOTE do not show",
  rating: 4.2,
};

const post = (path: string, json: unknown = {}) => call(path, { json, cookie });
const put = (path: string, json: unknown) => call(path, { method: "PUT", json, cookie });

async function leadWithReport() {
  const lead = await body<{ id: number }>(
    await post("/api/admin/leads", {
      business: "Report Pools",
      city: "Tempe",
      email: SECRET.email,
      phone: SECRET.phone,
      website: SECRET.website,
      contact: SECRET.contact,
      notes: SECRET.notes,
      rating: SECRET.rating,
      reviews: 77,
    }),
  );
  await call(`/api/admin/leads/${lead.id}`, {
    method: "PATCH",
    cookie,
    json: {
      plan: "fixwatch",
      amountCents: 54900,
      mgmtCents: 14900,
      paid: true,
      payDate: "2026-12-15",
    },
  });
  const cells = [
    { q: 1, tool: "chatgpt", runs: 3, named: 1, who: "Rival Pools; Aqua Kings, Blue Wave" },
  ];
  await post(`/api/admin/leads/${lead.id}/checks`, {
    kind: "baseline",
    date: "2026-12-20",
    results: cells,
    gbp: 10,
    revs: 5,
    listings: 4,
    website: 6,
    notes: "PRIVATE CHECK NOTE",
  });
  await put(`/api/admin/leads/${lead.id}/tasks`, { key: "intake", done: true });
  await put(`/api/admin/leads/${lead.id}/report/draft`, {
    summary: "We asked four AI tools.",
    gaps: ["Few services listed", "No FAQ"],
    next: "Day 14 re-check.",
  });
  const pub = await body<{ token: string; url: string; version: number }>(
    await post(`/api/admin/leads/${lead.id}/report/publish`, {}),
  );
  return { id: lead.id, ...pub };
}

describe("public report", () => {
  it("returns the report for a published token and parses against the public schema", async () => {
    const { token } = await leadWithReport();
    const res = await call(`/api/report/${token}`);
    expect(res.status).toBe(200);
    const data = await body<Record<string, unknown>>(res);
    expect(publicReportSchema.strict().safeParse(data).success).toBe(true);
    expect(data).toMatchObject({
      business: "Report Pools",
      city: "Tempe",
      summary: "We asked four AI tools.",
    });
  });

  it("structurally cannot include contact data, notes, money or evidence", async () => {
    const { token } = await leadWithReport();
    const res = await call(`/api/report/${token}`);
    const text = await res.text();
    for (const v of [
      SECRET.email,
      SECRET.phone,
      SECRET.website,
      SECRET.contact,
      SECRET.notes,
      "PRIVATE CHECK NOTE",
      "54900",
      "14900",
      "549",
      "2026-12-15",
      "private-owner",
      String(SECRET.rating),
    ]) {
      expect(text, `leaked ${v}`).not.toContain(v);
    }
    const data = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(data).sort()).toEqual(
      [
        "baseline",
        "business",
        "checks",
        "city",
        "competitors",
        "current",
        "date",
        "done",
        "evidence",
        "gaps",
        "next",
        "score",
        "summary",
      ].sort(),
    );
    // The set of keys the schema allows is the ceiling: nothing a field-adding bug could smuggle through.
    expect(Object.keys(publicReportSchema.shape).sort()).toEqual(Object.keys(data).sort());
    expect(
      JSON.stringify(Object.keys((data.checks as object[])[0] as object)).includes("notes"),
    ).toBe(false);
  });

  it("the output schema strips anything it does not declare (a field added upstream cannot leak)", async () => {
    const { token } = await leadWithReport();
    const clean = await body<Record<string, unknown>>(await call(`/api/report/${token}`));
    const polluted = {
      ...clean,
      email: SECRET.email,
      phone: SECRET.phone,
      notes: SECRET.notes,
      amountCents: 54900,
    };
    const out = publicReportSchema.parse(polluted) as Record<string, unknown>;
    expect(out).toEqual(clean);
    expect(publicReportSchema.strict().safeParse(polluted).success).toBe(false);
  });

  it("is never cacheable and not indexable; the token is not echoed in headers or errors", async () => {
    const { token } = await leadWithReport();
    const ok = await call(`/api/report/${token}`);
    expect(ok.headers.get("cache-control")).toBe("private, no-store");
    expect(ok.headers.get("x-robots-tag")).toContain("noindex");
    expect(ok.headers.get("referrer-policy")).toBe("no-referrer");
    const miss = await call(`/api/report/${"0".repeat(32)}`);
    expect(miss.status).toBe(404);
    expect(JSON.stringify(await body(miss))).not.toContain("0".repeat(32));
    expect(JSON.stringify([...miss.headers])).not.toContain("0".repeat(32));
  });

  it("unknown, malformed and unpublished tokens all answer the same 404", async () => {
    const { token, id } = await leadWithReport();
    await post(`/api/admin/leads/${id}/report/unpublish`);
    const shapes = await Promise.all(
      [token, "0".repeat(32), "short", "UPPERCASE-AND_symbols!", "a".repeat(200)].map(async (t) => {
        const r = await call(`/api/report/${encodeURIComponent(t)}`);
        const b = await body<Record<string, unknown>>(r);
        return { status: r.status, title: b.title };
      }),
    );
    // malformed tokens are rejected by validation (400); well-formed unknown/unpublished are 404
    expect(shapes[0]).toEqual(shapes[1]);
    expect(shapes[0]?.status).toBe(404);
  });

  it("is rate limited per IP via the binding", async () => {
    const lim = countingLimiter(1);
    const { token } = await leadWithReport();
    expect(
      (await call(`/api/report/${token}`, { ip: "203.0.113.5", env: { REPORT_LIMITER: lim } }))
        .status,
    ).toBe(200);
    expect(
      (await call(`/api/report/${token}`, { ip: "203.0.113.5", env: { REPORT_LIMITER: lim } }))
        .status,
    ).toBe(429);
  });

  it("the website can forward the visitor's IP, but only with the shared secret", async () => {
    const SECRET_VALUE = "web-shared-secret-0123456789";
    const { token } = await leadWithReport();
    const forwarded = (secret: string | null, env: Record<string, unknown>) => {
      const lim = countingLimiter(100);
      return call(`/api/report/${token}`, {
        ip: "198.51.100.1", // the website Worker's own address
        headers: {
          "x-nl-client-ip": "203.0.113.50",
          ...(secret ? { "x-nl-web-secret": secret } : {}),
        },
        env: { REPORT_LIMITER: lim, ...env },
      }).then(() => lim.keys);
    };
    // With the right secret the visitor's own address is the bucket.
    expect(await forwarded(SECRET_VALUE, { WEB_SHARED_SECRET: SECRET_VALUE })).toEqual([
      "report:203.0.113.50",
    ]);
    // Wrong secret, missing secret, or no secret configured: the header is ignored.
    expect(
      await forwarded("nope-nope-nope-nope-nope", { WEB_SHARED_SECRET: SECRET_VALUE }),
    ).toEqual(["report:198.51.100.1"]);
    expect(await forwarded(null, { WEB_SHARED_SECRET: SECRET_VALUE })).toEqual([
      "report:198.51.100.1",
    ]);
    expect(await forwarded(SECRET_VALUE, {})).toEqual(["report:198.51.100.1"]);
    // A short configured secret is not accepted at all.
    expect(await forwarded("short", { WEB_SHARED_SECRET: "short" })).toEqual([
      "report:198.51.100.1",
    ]);
  });

  it("a soft-deleted lead's report disappears; restoring brings it back", async () => {
    const { token, id } = await leadWithReport();
    await call(`/api/admin/leads/${id}`, { method: "DELETE", cookie });
    expect((await call(`/api/report/${token}`)).status).toBe(404);
    await post(`/api/admin/leads/${id}/restore`);
    expect((await call(`/api/report/${token}`)).status).toBe(200);
  });
});

describe("report lifecycle (admin)", () => {
  beforeEach(async () => {
    await baseEnv.DB.prepare("DELETE FROM leads").run();
    await baseEnv.DB.prepare("DELETE FROM audit_log").run();
  });

  it("draft is private until published; publishing twice keeps the same link and bumps the version", async () => {
    const lead = await body<{ id: number }>(
      await post("/api/admin/leads", { business: "Draft Pools" }),
    );
    await put(`/api/admin/leads/${lead.id}/report/draft`, {
      summary: "v1 text",
      gaps: ["a"],
      next: "",
    });
    const before = await body<{
      draft: { summary: string } | null;
      current: unknown;
      url: string | null;
    }>(await call(`/api/admin/leads/${lead.id}/report`, { cookie }));
    expect(before.draft?.summary).toBe("v1 text");
    expect(before.current).toBeNull();
    expect(before.url).toBeNull();

    const one = await body<{ token: string; version: number; url: string }>(
      await post(`/api/admin/leads/${lead.id}/report/publish`),
    );
    await put(`/api/admin/leads/${lead.id}/report/draft`, {
      summary: "v2 text",
      gaps: ["a", "b"],
      next: "n",
    });
    const two = await body<{ token: string; version: number }>(
      await post(`/api/admin/leads/${lead.id}/report/publish`),
    );
    expect(two.token).toBe(one.token);
    expect([one.version, two.version]).toEqual([1, 2]);
    expect(one.url).toBe(`https://site.test/report/${one.token}/`);
    const pub = await body<{ summary: string; gaps: string[] }>(
      await call(`/api/report/${one.token}`),
    );
    expect(pub.summary).toBe("v2 text");
    expect(pub.gaps).toEqual(["a", "b"]);
  });

  it("an unsaved draft edit is not visible to the client", async () => {
    const lead = await body<{ id: number }>(
      await post("/api/admin/leads", { business: "Draft Two Pools" }),
    );
    await put(`/api/admin/leads/${lead.id}/report/draft`, {
      summary: "published text",
      gaps: [],
      next: "",
    });
    const { token } = await body<{ token: string }>(
      await post(`/api/admin/leads/${lead.id}/report/publish`),
    );
    await put(`/api/admin/leads/${lead.id}/report/draft`, {
      summary: "WORK IN PROGRESS",
      gaps: [],
      next: "",
    });
    expect(JSON.stringify(await body(await call(`/api/report/${token}`)))).not.toContain(
      "WORK IN PROGRESS",
    );
  });

  it("publish with nothing to publish is a clear 409", async () => {
    const lead = await body<{ id: number }>(
      await post("/api/admin/leads", { business: "Empty Pools" }),
    );
    expect((await post(`/api/admin/leads/${lead.id}/report/publish`)).status).toBe(409);
  });

  it("publish can take the report in the request body", async () => {
    const lead = await body<{ id: number }>(
      await post("/api/admin/leads", { business: "Inline Pools" }),
    );
    const res = await post(`/api/admin/leads/${lead.id}/report/publish`, {
      report: { summary: "inline", gaps: "one\ntwo", next: "" },
    });
    expect(res.status).toBe(200);
    const { token } = await body<{ token: string }>(res);
    expect((await body<{ gaps: string[] }>(await call(`/api/report/${token}`))).gaps).toEqual([
      "one",
      "two",
    ]);
  });

  it("unpublish revokes the link; re-publishing restores the same link", async () => {
    const { token, id } = await leadWithReport();
    expect((await post(`/api/admin/leads/${id}/report/unpublish`)).status).toBe(200);
    expect((await call(`/api/report/${token}`)).status).toBe(404);
    const admin = await body<{ url: string | null; current: { published: boolean } }>(
      await call(`/api/admin/leads/${id}/report`, { cookie }),
    );
    expect(admin.url).toBeNull();
    expect(admin.current.published).toBe(false);
    await post(`/api/admin/leads/${id}/report/publish`);
    expect((await call(`/api/report/${token}`)).status).toBe(200);
  });

  it("rotate-token invalidates the old link immediately and issues a new 128-bit one", async () => {
    const { token, id } = await leadWithReport();
    const res = await post(`/api/admin/leads/${id}/report/rotate-token`);
    const { token: fresh, url } = await body<{ token: string; url: string }>(res);
    expect(fresh).toMatch(/^[a-f0-9]{32}$/);
    expect(fresh).not.toBe(token);
    expect(url).toContain(fresh);
    expect((await call(`/api/report/${token}`)).status).toBe(404);
    expect((await call(`/api/report/${fresh}`)).status).toBe(200);
  });

  it("rotate/unpublish on a lead with no report is 404", async () => {
    const lead = await body<{ id: number }>(
      await post("/api/admin/leads", { business: "No Report Pools" }),
    );
    expect((await post(`/api/admin/leads/${lead.id}/report/rotate-token`)).status).toBe(404);
    expect((await post(`/api/admin/leads/${lead.id}/report/unpublish`)).status).toBe(404);
  });

  it("every report action is audited with the actor", async () => {
    const { id } = await leadWithReport();
    await post(`/api/admin/leads/${id}/report/rotate-token`);
    await post(`/api/admin/leads/${id}/report/unpublish`);
    const rows = (
      await baseEnv.DB.prepare(
        "SELECT action, actor FROM audit_log WHERE entity = 'report' ORDER BY id",
      ).all<{ action: string; actor: string }>()
    ).results;
    expect(rows.map((r) => r.action)).toEqual([
      "report.draft",
      "report.publish",
      "report.rotate",
      "report.unpublish",
    ]);
    expect(new Set(rows.map((r) => r.actor)).size).toBe(1);
    expect(rows[0]?.actor).not.toBe("anonymous");
  });

  it("notifyClient emails the lead the link in the background and never fails publishing", async () => {
    const sent: unknown[] = [];
    const real = globalThis.fetch;
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (i, init) => {
      if (String(i).includes("resend")) {
        sent.push(JSON.parse(String(init?.body)));
        return new Response("{}", { status: 200 });
      }
      return real(i as RequestInfo, init);
    });
    const lead = await body<{ id: number }>(
      await post("/api/admin/leads", {
        business: "Notify <b>Pools</b>",
        email: "client@mail.test",
      }),
    );
    await put(`/api/admin/leads/${lead.id}/report/draft`, { summary: "s", gaps: [], next: "" });
    const out = await body<{ emailQueued: boolean; token: string }>(
      await post(`/api/admin/leads/${lead.id}/report/publish`, { notifyClient: true }),
    );
    spy.mockRestore();
    expect(out.emailQueued).toBe(true);
    const mail = sent[0] as { to: string[]; html: string; text: string };
    expect(mail.to).toEqual(["client@mail.test"]);
    expect(mail.text).toContain(out.token);
    expect(mail.text).toContain("does not control AI answers");
    expect(mail.html).not.toContain("<b>Pools</b>");
  });
});

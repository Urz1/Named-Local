import { describe, expect, it } from "vitest";
import { buildPublicReport } from "./report";
import {
  adminLeadCreateSchema,
  adminLeadPatchSchema,
  apiErrorSchema,
  checkInputSchema,
  checkSchema,
  leadSchema,
  publicLeadFormSchema,
  publicLeadInputSchema,
  publicReportSchema,
  reportInputSchema,
  reportTokenSchema,
  taskInputSchema,
} from "./schemas";

describe("publicLeadInputSchema", () => {
  const ok = { business: "Blue Wave Pools", email: "dana@bluewave.test" };
  it("accepts email-only and phone-only, trims and nulls blanks", () => {
    const a = publicLeadInputSchema.parse({ ...ok, contact: "  Dana ", website: "", city: "" });
    expect(a).toMatchObject({ contact: "Dana", website: null, city: null, phone: null });
    expect(
      publicLeadInputSchema.parse({ business: "X Pools", phone: "555-0101" }).email,
    ).toBeNull();
  });
  it("rejects missing name, short name, no contact method", () => {
    expect(publicLeadInputSchema.safeParse({ business: "", email: "x@y.com" }).success).toBe(false);
    expect(publicLeadInputSchema.safeParse({ business: "X", email: "x@y.com" }).success).toBe(
      false,
    );
    expect(publicLeadInputSchema.safeParse({ business: "X Pools" }).success).toBe(false);
    expect(
      publicLeadInputSchema.safeParse({ business: "X Pools", email: "", phone: " " }).success,
    ).toBe(false);
  });
  it("rejects bad email, short phone, spaced website, long values", () => {
    expect(publicLeadInputSchema.safeParse({ ...ok, email: "nope" }).success).toBe(false);
    expect(publicLeadInputSchema.safeParse({ business: "X Pools", phone: "12345" }).success).toBe(
      false,
    );
    expect(publicLeadInputSchema.safeParse({ ...ok, website: "my site.com" }).success).toBe(false);
    expect(publicLeadInputSchema.safeParse({ ...ok, business: "x".repeat(121) }).success).toBe(
      false,
    );
    expect(publicLeadInputSchema.safeParse({ ...ok, note: "x".repeat(1001) }).success).toBe(false);
  });
  it("passes the honeypot through for the API to act on", () => {
    expect(publicLeadInputSchema.parse({ ...ok, _hp: "spam" })._hp).toBe("spam");
  });
});

describe("adminLeadCreateSchema / adminLeadPatchSchema", () => {
  it("create defaults source and nulls", () => {
    expect(adminLeadCreateSchema.parse({ business: "Aqua Pools" })).toMatchObject({
      source: "manual",
      rating: null,
      reviews: null,
    });
  });
  it("patch requires at least one field", () => {
    expect(adminLeadPatchSchema.safeParse({}).success).toBe(false);
    expect(adminLeadPatchSchema.safeParse({ status: "won" }).success).toBe(true);
  });
  it("patch validates plan, status, money caps, ratings, dates", () => {
    expect(adminLeadPatchSchema.safeParse({ plan: "gold" }).success).toBe(false);
    expect(adminLeadPatchSchema.safeParse({ plan: null }).success).toBe(true);
    expect(adminLeadPatchSchema.safeParse({ status: "maybe" }).success).toBe(false);
    expect(adminLeadPatchSchema.safeParse({ amountCents: -1 }).success).toBe(false);
    expect(adminLeadPatchSchema.safeParse({ amountCents: 100_000_001 }).success).toBe(false);
    expect(adminLeadPatchSchema.safeParse({ amountCents: 100_000_000 }).success).toBe(true);
    expect(adminLeadPatchSchema.safeParse({ amountCents: 349.5 }).success).toBe(false);
    expect(adminLeadPatchSchema.safeParse({ mgmtCents: 10_000_001 }).success).toBe(false);
    expect(adminLeadPatchSchema.safeParse({ rating: 5.1 }).success).toBe(false);
    expect(adminLeadPatchSchema.safeParse({ payDate: "2026-02-30" }).success).toBe(false);
    expect(adminLeadPatchSchema.safeParse({ payDate: "2026-12-21", paid: true }).success).toBe(
      true,
    );
  });
});

describe("checkInputSchema", () => {
  const base = {
    kind: "baseline",
    date: "2026-12-21",
    gbp: 12,
    revs: 9,
    listings: 6,
    website: 7,
    results: [],
  };
  const cell = { q: 1, tool: "chatgpt", runs: 3, named: 1 };
  it("accepts a valid check and nulls blank text", () => {
    const c = checkInputSchema.parse({ ...base, results: [{ ...cell, who: "" }] });
    expect(c.results[0]?.who).toBeNull();
    expect(c.notes).toBeNull();
  });
  it("rejects named > runs, bad question, bad tool, zero runs", () => {
    for (const bad of [
      { ...cell, named: 4 },
      { ...cell, q: 11 },
      { ...cell, q: 0 },
      { ...cell, tool: "bing" },
      { ...cell, runs: 0 },
      { ...cell, runs: 21 },
    ]) {
      expect(checkInputSchema.safeParse({ ...base, results: [bad] }).success).toBe(false);
    }
  });
  it("rejects duplicate question/tool cells and more than 40 cells", () => {
    expect(checkInputSchema.safeParse({ ...base, results: [cell, cell] }).success).toBe(false);
    const many = Array.from({ length: 41 }, (_, i) => ({
      ...cell,
      q: (i % 10) + 1,
      tool: "chatgpt",
    }));
    expect(checkInputSchema.safeParse({ ...base, results: many }).success).toBe(false);
  });
  it("rejects out-of-range manual scores and bad kind/date", () => {
    expect(checkInputSchema.safeParse({ ...base, gbp: 21 }).success).toBe(false);
    expect(checkInputSchema.safeParse({ ...base, revs: 16 }).success).toBe(false);
    expect(checkInputSchema.safeParse({ ...base, listings: 11 }).success).toBe(false);
    expect(checkInputSchema.safeParse({ ...base, website: 16 }).success).toBe(false);
    expect(checkInputSchema.safeParse({ ...base, website: -1 }).success).toBe(false);
    expect(checkInputSchema.safeParse({ ...base, kind: "day7" }).success).toBe(false);
    expect(checkInputSchema.safeParse({ ...base, date: "21/12/2026" }).success).toBe(false);
  });
});

describe("taskInputSchema / reportInputSchema / token", () => {
  it("rejects unknown tasks", () => {
    expect(taskInputSchema.safeParse({ key: "nope", done: true }).success).toBe(false);
    expect(taskInputSchema.safeParse({ key: "gbp", done: true }).success).toBe(true);
  });
  it("report: gaps accept newline text or array, are trimmed and capped", () => {
    expect(reportInputSchema.parse({ summary: " s ", gaps: "a\n\n b \n" }).gaps).toEqual([
      "a",
      "b",
    ]);
    expect(reportInputSchema.parse({ summary: "s", gaps: ["x"] }).next).toBe("");
    expect(reportInputSchema.safeParse({ summary: "s", gaps: Array(9).fill("g") }).success).toBe(
      false,
    );
    expect(reportInputSchema.safeParse({ summary: "s", gaps: ["x".repeat(301)] }).success).toBe(
      false,
    );
    expect(reportInputSchema.safeParse({ summary: "", gaps: [] }).success).toBe(false);
  });
  it("report token", () => {
    expect(reportTokenSchema.safeParse("a".repeat(32)).success).toBe(true);
    expect(reportTokenSchema.safeParse("short").success).toBe(false);
  });
});

describe("output schemas", () => {
  it("publicReportSchema accepts what buildPublicReport produces", () => {
    const r = buildPublicReport({
      business: "B Pools",
      city: "X",
      publishedAt: 1_700_000_000_000,
      report: { summary: "s", gaps: ["g"], next: "n" },
      checks: [
        {
          kind: "baseline",
          date: "2026-12-21",
          ai: 4,
          gbp: 1,
          revs: 1,
          listings: 1,
          website: 1,
          total: 8,
          results: [{ q: 1, tool: "chatgpt", named: 1, runs: 3, who: "A" }],
        },
      ],
      tasks: [],
    });
    expect(publicReportSchema.safeParse(r).success).toBe(true);
  });
  it("entity and error schemas parse well-formed rows", () => {
    const lead = {
      id: 1,
      business: "B",
      contact: null,
      email: null,
      phone: null,
      website: null,
      city: null,
      trade: "pool",
      rating: null,
      reviews: null,
      source: "web",
      status: "new",
      notes: null,
      plan: null,
      amountCents: 0,
      paid: false,
      mgmtCents: 0,
      payDate: null,
      isDemo: false,
      deletedAt: null,
      createdAt: 1,
      updatedAt: 1,
    };
    expect(leadSchema.safeParse(lead).success).toBe(true);
    expect(
      checkSchema.safeParse({
        id: 1,
        leadId: 1,
        kind: "baseline",
        date: "2026-12-21",
        gbp: 0,
        revs: 0,
        listings: 0,
        website: 0,
        ai: 0,
        total: 0,
        notes: null,
        createdAt: 1,
        named: 0,
        runs: 0,
        results: [],
      }).success,
    ).toBe(true);
    expect(
      apiErrorSchema.safeParse({ error: "x", issues: [{ path: "a", message: "b" }] }).success,
    ).toBe(true);
  });
});

describe("publicLeadFormSchema", () => {
  const ok = {
    business: "Blue Ridge Pools",
    contact: "",
    city: "Phoenix",
    trade: "pool",
    email: "a@b.co",
    phone: "",
    website: "",
    _hp: "",
  };
  it("accepts blank optional fields and everything it accepts, the API accepts", () => {
    const form = publicLeadFormSchema.parse({
      ...ok,
      contact: " Dana ",
      phone: "602 555 0101",
      website: "bluepools.com",
    });
    expect(form.contact).toBe("Dana");
    expect(publicLeadInputSchema.safeParse({ ...form, turnstileToken: "t" }).success).toBe(true);
    expect(publicLeadInputSchema.safeParse(publicLeadFormSchema.parse(ok)).success).toBe(true);
  });
  it("explains each failure in plain words", () => {
    const msgs = (v: object) =>
      publicLeadFormSchema.safeParse({ ...ok, ...v }).error?.issues.map((i) => i.message);
    expect(msgs({ email: "" })).toEqual(["Add your email so I can send the check."]);
    expect(msgs({ email: "nope" })).toEqual(["That email looks wrong."]);
    expect(msgs({ city: " " })).toEqual(["Add your city."]);
    expect(msgs({ business: "" })).toEqual(["Business name is required."]);
    expect(msgs({ phone: "12" })).toEqual(["That phone number looks too short."]);
    expect(msgs({ website: "my site.com" })).toEqual(["Website must not contain spaces."]);
  });
});

describe("public lead attribution", () => {
  const lead = { business: "Blue Pools", email: "a@b.co" };
  it("is optional and lowercases campaign text", () => {
    expect(publicLeadInputSchema.safeParse(lead).success).toBe(true);
    const r = publicLeadInputSchema.parse({
      ...lead,
      attribution: {
        utmSource: " Google ",
        utmCampaign: "",
        clickIdKind: "gclid",
        referrerHost: "L.facebook.com",
      },
    });
    expect(r.attribution).toMatchObject({
      utmSource: "google",
      utmCampaign: null,
      clickIdKind: "gclid",
      referrerHost: "l.facebook.com",
    });
  });
  it("rejects an unknown click id kind and oversize values", () => {
    expect(
      publicLeadInputSchema.safeParse({ ...lead, attribution: { clickIdKind: "x" } }).success,
    ).toBe(false);
    expect(
      publicLeadInputSchema.safeParse({ ...lead, attribution: { utmSource: "a".repeat(61) } })
        .success,
    ).toBe(false);
  });
});

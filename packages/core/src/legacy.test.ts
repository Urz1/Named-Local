import { describe, expect, it } from "vitest";
import { convertLegacyExport, legacyExportSchema } from "./legacy";

const NOW = Date.UTC(2026, 11, 22);
const tools = ["chatgpt", "google", "gemini", "perplexity"];
const results = (named: (q: number, t: string) => number) =>
  Array.from({ length: 10 }, (_, i) => i + 1).flatMap((q) =>
    tools.map((tool) => ({
      q,
      tool,
      named: named(q, tool),
      runs: 3,
      who: named(q, tool) ? "Blue Wave Pools" : "Clearwater Co",
      sources: "",
    })),
  );

function legacy(over: Record<string, unknown> = {}, leadOver: Record<string, unknown> = {}) {
  return {
    exported_at: "2026-12-22T00:00:00.000Z",
    app: "Named Local",
    version: 1,
    leads: [
      {
        lead: {
          id: 7,
          business: " Blue Wave Pools ",
          contact: "Dana",
          email: "dana@bluewave.test",
          phone: "",
          website: "bluewavepools.com",
          city: "Tampa",
          rating: 4.6,
          reviews: 62,
          source: "web",
          status: "won",
          notes: "",
          plan: "fix",
          amount: 349,
          paid: 1,
          mgmt: 149,
          pay_date: "2026-12-21",
          report: { summary: "In December…", gaps: ["a", "b"], next: "Day 30" },
          token: "abcdefghijklmnopqrstuvwx",
          report_at: "2026-12-22T10:00:00.000Z",
          created_at: "2026-12-20T10:00:00.000Z",
          updated_at: "2026-12-21T10:00:00.000Z",
          ...leadOver,
        },
        checks: [
          {
            kind: "baseline",
            date: "2026-12-21",
            gbp: 12,
            revs: 9,
            listings: 6,
            website: 7,
            notes: "",
            ai: 4,
            total: 38,
            created_at: "2026-12-21T10:00:00.000Z",
            results: results((q, t) => (t === "chatgpt" && q <= 4 ? 3 : 0)),
          },
        ],
        tasks: [
          { key: "intake", done: 1 },
          { key: "gbp", done: 0 },
          { key: "bogus", done: 1 },
        ],
        ...over,
      },
    ],
  };
}

describe("convertLegacyExport", () => {
  it("converts money to cents, times to ms, blanks to null", () => {
    const { leads, warnings } = convertLegacyExport(legacy(), { now: NOW });
    const l = leads[0]!;
    expect(l.lead).toMatchObject({
      business: "Blue Wave Pools",
      phone: null,
      notes: null,
      plan: "fix",
      amountCents: 34_900,
      mgmtCents: 14_900,
      paid: true,
      createdAt: Date.UTC(2026, 11, 20, 10),
      status: "won",
      payDate: "2026-12-21",
    });
    expect(l.legacyId).toBe(7);
    expect(l.tasks).toEqual([
      { key: "intake", done: true },
      { key: "gbp", done: false },
    ]);
    expect(l.report).toMatchObject({
      summary: "In December…",
      legacyToken: null,
      publishedAt: Date.UTC(2026, 11, 22, 10),
    });
    expect(l.checks[0]?.results).toHaveLength(40);
    expect(warnings).toEqual([]);
  });

  it("keeps legacy tokens only when asked", () => {
    expect(
      convertLegacyExport(legacy(), { now: NOW, keepLegacyTokens: true }).leads[0]?.report
        ?.legacyToken,
    ).toBe("abcdefghijklmnopqrstuvwx");
  });

  it("warns on unknown status/plan/bad dates, falling back safely", () => {
    const { leads, warnings } = convertLegacyExport(
      legacy(
        {},
        {
          status: "weird",
          plan: "gold",
          pay_date: "soon",
          created_at: null,
          updated_at: null,
          report: null,
        },
      ),
      { now: NOW },
    );
    expect(leads[0]?.lead).toMatchObject({
      status: "new",
      plan: null,
      payDate: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(leads[0]?.report).toBeNull();
    expect(warnings).toHaveLength(3);
  });

  it("recomputes totals and warns when the stored total was wrong", () => {
    const d = legacy();
    d.leads[0]!.checks[0]!.total = 99;
    const { warnings, leads } = convertLegacyExport(d, { now: NOW });
    expect(warnings.join()).toContain("recomputed 38");
    expect(leads[0]?.checks[0]?.gbp).toBe(12);
  });

  it("skips unknown kinds, undated checks, bad cells and duplicates", () => {
    const d = legacy();
    const c = d.leads[0]!.checks[0]!;
    d.leads[0]!.checks = [
      { ...c, kind: "weekly" },
      { ...c, date: null as unknown as string },
      {
        ...c,
        results: [
          { q: 1, tool: "chatgpt", named: 9, runs: 3, who: "", sources: "" },
          { q: 1, tool: "chatgpt", named: 1, runs: 3, who: "", sources: "" },
          { q: 99, tool: "chatgpt", named: 1, runs: 3, who: "", sources: "" },
          { q: 2, tool: "bing", named: 1, runs: 3, who: "", sources: "" },
          { q: 3, tool: "google", named: 1, runs: 0, who: "", sources: "" },
        ],
      },
    ];
    const { leads, warnings } = convertLegacyExport(d, { now: NOW });
    expect(leads[0]?.checks).toHaveLength(1);
    expect(leads[0]?.checks[0]?.results).toEqual([
      { q: 1, tool: "chatgpt", runs: 3, named: 3, who: null, sources: null },
    ]);
    expect(warnings.length).toBe(4); // kind, date, duplicate, stored total 38 != recomputed 3
  });

  it("handles empty export, missing optional fields and null numerics", () => {
    expect(
      convertLegacyExport({ app: "Named Local", version: 1, leads: [] }, { now: NOW }),
    ).toEqual({ leads: [], warnings: [] });
    const r = convertLegacyExport(
      {
        app: "Named Local",
        version: 1,
        leads: [{ lead: { business: "Min Pools" }, checks: [], tasks: [] }],
      },
      { now: NOW },
    );
    expect(r.leads[0]?.lead).toMatchObject({
      amountCents: 0,
      rating: null,
      reviews: null,
      source: "manual",
      paid: false,
    });
  });

  it("clamps rating and reviews; ignores empty-summary report", () => {
    const r = convertLegacyExport(
      legacy({}, { rating: 9, reviews: 9_999_999, report: { summary: "  ", gaps: [], next: "" } }),
      { now: NOW },
    );
    expect(r.leads[0]?.lead).toMatchObject({ rating: 5, reviews: 100_000 });
    expect(r.leads[0]?.report).toBeNull();
  });

  it("rejects files that are not a Named Local v1 export", () => {
    expect(legacyExportSchema.safeParse({ app: "Other", version: 1, leads: [] }).success).toBe(
      false,
    );
    expect(() =>
      convertLegacyExport({ app: "Named Local", version: 2, leads: [] }, { now: NOW }),
    ).toThrow();
  });
});

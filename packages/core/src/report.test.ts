import { describe, expect, it } from "vitest";
import { TASKS } from "./constants";
import { buildPublicReport, cleanReport, type ReportSource } from "./report";

const cell = (q: number, tool: "chatgpt" | "google", named: number, who = "") => ({
  q,
  tool,
  named,
  runs: 3,
  who,
});

function source(over: Partial<ReportSource> = {}): ReportSource {
  return {
    business: "Blue Wave Pools",
    city: "Tampa",
    publishedAt: Date.UTC(2027, 0, 4, 15),
    report: {
      summary: "In December AI named Blue Wave in 12 of 120 checks.",
      gaps: ["Gap one", "Gap two"],
      next: "Day 30 re-check.",
    },
    checks: [
      {
        kind: "baseline",
        date: "2026-12-21",
        ai: 4,
        gbp: 12,
        revs: 9,
        listings: 6,
        website: 7,
        total: 38,
        results: [
          cell(1, "chatgpt", 1, "Blue Wave Pools"),
          cell(2, "chatgpt", 0, "Clearwater Co"),
          cell(3, "google", 0, "Clearwater Co, Other"),
        ],
      },
      {
        kind: "day14",
        date: "2027-01-04",
        ai: 13,
        gbp: 18,
        revs: 12,
        listings: 10,
        website: 12,
        total: 65,
        results: [
          cell(1, "chatgpt", 2, "Blue Wave Pools"),
          cell(2, "chatgpt", 0, "clearwater co."),
          cell(3, "google", 1, ""),
        ],
      },
    ],
    tasks: [
      { key: "gbp", done: true },
      { key: "intake", done: true },
      { key: "schema", done: false },
    ],
    ...over,
  };
}

describe("buildPublicReport", () => {
  it("returns null when nothing is published", () => {
    expect(buildPublicReport(source({ report: null }))).toBeNull();
  });

  it("builds baseline, current and share like the old smoke test", () => {
    const r = buildPublicReport(source());
    expect(r).not.toBeNull();
    expect(r?.business).toBe("Blue Wave Pools");
    expect(r?.baseline?.total).toBe(38);
    expect(r?.current?.total).toBe(65);
    expect(r?.score).toEqual(r?.current);
    expect(r?.baseline).toMatchObject({ named: 1, runs: 9, share: 11 });
    expect(r?.checks).toHaveLength(2);
    expect(r?.date).toBe("2027-01-04");
  });

  it("lists done tasks by label in canonical order", () => {
    const r = buildPublicReport(source());
    expect(r?.done).toEqual([TASKS[0].label, TASKS[4].label]);
  });

  it("competitors come from the latest check and exclude the client", () => {
    const r = buildPublicReport(source());
    expect(r?.competitors).toEqual([{ name: "clearwater co", n: 1 }]);
    expect(JSON.stringify(r).toLowerCase()).not.toContain('"blue wave pools","n"');
  });

  it("baseline falls back to the first check when none is tagged baseline", () => {
    const s = source();
    const r = buildPublicReport({ ...s, checks: s.checks.slice(1) });
    expect(r?.baseline?.kind).toBe("day14");
  });

  it("works with zero checks", () => {
    const r = buildPublicReport(source({ checks: [], publishedAt: null }));
    expect(r).toMatchObject({
      score: null,
      baseline: null,
      current: null,
      checks: [],
      competitors: [],
      date: "",
    });
  });

  it("date falls back to the latest check date", () => {
    expect(buildPublicReport(source({ publishedAt: null }))?.date).toBe("2027-01-04");
  });

  it("caps gaps at 8 and null city becomes empty", () => {
    const gaps = Array.from({ length: 12 }, (_, i) => `g${i}`);
    const r = buildPublicReport(source({ city: null, report: { summary: "s", gaps, next: "" } }));
    expect(r?.gaps).toHaveLength(8);
    expect(r?.city).toBe("");
  });

  it("never leaks private lead fields, even if extra properties are passed at runtime", () => {
    const dirty = {
      ...source(),
      contact: "Dana",
      email: "dana@bluewave.test",
      phone: "555-0101",
      website: "bluewavepools.com",
      notes: "secret",
      amountCents: 34900,
    } as ReportSource;
    const blob = JSON.stringify(buildPublicReport(dirty)).toLowerCase();
    for (const s of ["dana", "555-0101", "bluewave.test", "bluewavepools.com", "secret", "34900"])
      expect(blob).not.toContain(s);
  });
});

describe("cleanReport", () => {
  it("null stays null and missing fields default to empty", () => {
    expect(cleanReport(null)).toBeNull();
    expect(cleanReport({} as never)).toEqual({ summary: "", gaps: [], next: "" });
  });
});

describe("report evidence", () => {
  const ev = (id: number, over: Record<string, unknown> = {}) => ({
    id,
    q: 1,
    tool: "chatgpt" as const,
    caption: "  ChatGPT, question 1  ",
    contentType: "image/png",
    ...over,
  });

  it("has no evidence unless the caller passes some", () => {
    expect(buildPublicReport(source())?.evidence).toEqual([]);
  });

  it("keeps images, trims captions and never carries a storage key", () => {
    const r = buildPublicReport(
      source({
        evidence: [
          ev(1),
          ev(2, { contentType: "application/pdf" }),
          { ...ev(3), r2Key: undefined },
        ],
      }),
    );
    expect(r?.evidence.map((e) => e.id)).toEqual([1, 3]);
    expect(r?.evidence[0]?.caption).toBe("ChatGPT, question 1");
    expect(JSON.stringify(r)).not.toMatch(/r2Key|leads\//);
  });

  it("caps the number of screenshots and the caption length", () => {
    const many = Array.from({ length: 30 }, (_, i) => ev(i + 1, { caption: "x".repeat(500) }));
    const r = buildPublicReport(source({ evidence: many }));
    expect(r?.evidence).toHaveLength(12);
    expect(r?.evidence[0]?.caption).toHaveLength(200);
  });
});

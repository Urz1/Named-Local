import { describe, expect, it } from "vitest";
import type { ScoreSummary } from "./report";
import {
  AREAS,
  areaBreakdown,
  deltaText,
  gaugeGeometry,
  namedLine,
  reportFileName,
  trendPoints,
} from "./report-view";

const sum = (over: Partial<ScoreSummary> = {}): ScoreSummary => ({
  kind: "baseline",
  date: "2026-12-21",
  ai: 4,
  gbp: 12,
  revs: 9,
  listings: 6,
  website: 7,
  total: 38,
  named: 12,
  runs: 120,
  share: 10,
  ...over,
});

describe("AREAS", () => {
  it("keeps the 40/20/15/10/15 weights, which add up to 100", () => {
    expect(AREAS.map((a) => [a.key, a.max])).toEqual([
      ["ai", 40],
      ["gbp", 20],
      ["revs", 15],
      ["listings", 10],
      ["website", 15],
    ]);
    expect(AREAS.reduce((n, a) => n + a.max, 0)).toBe(100);
  });
});

describe("areaBreakdown", () => {
  it("returns five rows with whole-percent fill and no comparison when there is no baseline", () => {
    const rows = areaBreakdown(sum(), null);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatchObject({
      key: "ai",
      points: 4,
      max: 40,
      pct: 10,
      was: null,
      delta: null,
    });
    expect(rows[4]).toMatchObject({ key: "website", points: 7, max: 15, pct: 47 });
  });

  it("compares against the baseline", () => {
    const rows = areaBreakdown(sum({ kind: "day14", ai: 10, gbp: 12 }), sum());
    expect(rows[0]).toMatchObject({ was: 4, delta: 6 });
    expect(rows[1]).toMatchObject({ was: 12, delta: 0 });
  });

  it("does not compare a check with itself", () => {
    const s = sum();
    expect(areaBreakdown(s, s).every((r) => r.was === null && r.delta === null)).toBe(true);
  });

  it("clamps fill to 0..100 even for out-of-range points", () => {
    const rows = areaBreakdown(sum({ ai: 99, gbp: -3 }), null);
    expect(rows[0]?.pct).toBe(100);
    expect(rows[1]?.pct).toBe(0);
  });
});

describe("namedLine", () => {
  it("uses 'named in X of Y runs' language with a whole percent", () => {
    expect(namedLine(12, 120)).toBe("Named in 12 of 120 runs (10%)");
    expect(namedLine(1, 3)).toBe("Named in 1 of 3 runs (33%)");
    expect(namedLine(0, 120)).toBe("Named in 0 of 120 runs (0%)");
  });
  it("says so when nothing was recorded", () => {
    expect(namedLine(0, 0)).toBe("No runs recorded yet");
  });
  it("never implies causation or a guarantee", () => {
    expect(namedLine(12, 120)).not.toMatch(/because|guarantee|due to|result of/i);
  });
});

describe("deltaText", () => {
  it("formats signed changes with a real minus sign", () => {
    expect(deltaText(14)).toBe("+14");
    expect(deltaText(-3)).toBe("\u22123");
    expect(deltaText(0)).toBe("no change");
  });
});

describe("trendPoints", () => {
  it("returns baseline, day 14, day 30 in that order regardless of input order", () => {
    const pts = trendPoints([
      sum({ kind: "day30", date: "2027-01-20", total: 60 }),
      sum({ kind: "baseline" }),
      sum({ kind: "day14", date: "2027-01-04", total: 50 }),
      sum({ kind: "extra", date: "2027-01-10", total: 99 }),
    ]);
    expect(pts.map((p) => [p.kind, p.total, p.label])).toEqual([
      ["baseline", 38, "Baseline"],
      ["day14", 50, "Day 14"],
      ["day30", 60, "Day 30"],
    ]);
  });

  it("uses the latest check when a kind was recorded twice", () => {
    const pts = trendPoints([
      sum({ date: "2026-12-21", total: 30 }),
      sum({ date: "2026-12-22", total: 35 }),
    ]);
    expect(pts).toHaveLength(1);
    expect(pts[0]?.total).toBe(35);
  });

  it("is empty with no checks and carries per-area points", () => {
    expect(trendPoints([])).toEqual([]);
    expect(trendPoints([sum()])[0]?.areas).toEqual({
      ai: 4,
      gbp: 12,
      revs: 9,
      listings: 6,
      website: 7,
    });
  });
});

describe("gaugeGeometry", () => {
  it("draws no value arc at 0 and a full 270 degree arc at 100", () => {
    const zero = gaugeGeometry(0);
    expect(zero.value).toBe("");
    expect(zero.track).toMatch(/^M/);
    const full = gaugeGeometry(100);
    expect(full.value).toBe(full.track);
  });
  it("clamps and survives bad input", () => {
    expect(gaugeGeometry(150).value).toBe(gaugeGeometry(100).value);
    expect(gaugeGeometry(-5).value).toBe("");
    expect(gaugeGeometry(Number.NaN).value).toBe("");
  });
  it("is monotonic: a higher score sweeps further", () => {
    const sweep = (t: number) => gaugeGeometry(t).degrees;
    expect(sweep(25)).toBeLessThan(sweep(50));
    expect(sweep(50)).toBeLessThan(sweep(75));
    expect(sweep(100)).toBe(270);
  });
  it("uses the large-arc flag only past 180 degrees", () => {
    expect(gaugeGeometry(50).value).toMatch(/ A [\d.]+ [\d.]+ 0 0 1 /);
    expect(gaugeGeometry(90).value).toMatch(/ A [\d.]+ [\d.]+ 0 1 1 /);
  });
});

describe("reportFileName", () => {
  it("is business-ai-visibility-YYYY-MM-DD.pdf", () => {
    expect(reportFileName("2027-01-04")).toBe("business-ai-visibility-2027-01-04.pdf");
  });
  it("rejects anything that is not a real calendar date (no header injection)", () => {
    expect(() => reportFileName("2027-13-40")).toThrow();
    expect(() => reportFileName('2027-01-04"; x=')).toThrow();
    expect(() => reportFileName("")).toThrow();
  });
});

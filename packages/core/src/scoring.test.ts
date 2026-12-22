import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BASELINE_RUNS, QUESTION_COUNT, TOOLS } from "./constants";
import { clamp, scoreCheck, sharePercent, tallyRuns } from "./scoring";

const TOOL_LIST = [...TOOLS];

/** Mirrors the retired prototype smoke test: 10 questions x 4 tools x 3 runs. */
function grid(named: (q: number, t: string) => number) {
  const cells = [];
  for (let q = 1; q <= QUESTION_COUNT; q++)
    for (const t of TOOL_LIST) cells.push({ q, tool: t, runs: 3, named: named(q, t) });
  return cells;
}

describe("constants sanity", () => {
  it("baseline is 120 runs", () => expect(BASELINE_RUNS).toBe(120));
});

describe("clamp", () => {
  it("rounds and clamps", () => {
    expect(clamp(999, 0, 20)).toBe(20);
    expect(clamp(-5, 0, 15)).toBe(0);
    expect(clamp(7.6, 0, 20)).toBe(8);
    expect(clamp("12", 0, 20)).toBe(12);
  });
  it("non-numbers become the lower bound", () => {
    for (const v of ["x", NaN, undefined, Number.POSITIVE_INFINITY, {}])
      expect(clamp(v, 0, 10)).toBe(0);
    expect(clamp(null, 0, 10)).toBe(0);
  });
  it("hostile objects whose conversion throws are treated as 0 (found by property test)", () => {
    const hostile = { toString: 0, valueOf: 0 };
    expect(clamp(hostile, 0, 10)).toBe(0);
    expect(tallyRuns([{ runs: hostile as never, named: 1 }])).toEqual({ named: 0, runs: 0 });
  });
  it("property: result is always an integer within bounds", () => {
    fc.assert(
      fc.property(
        fc.anything(),
        fc.integer({ min: 0, max: 5 }),
        fc.integer({ min: 5, max: 50 }),
        (v, lo, hi) => {
          const r = clamp(v, lo, hi);
          return Number.isInteger(r) && r >= lo && r <= hi;
        },
      ),
    );
  });
});

describe("tallyRuns", () => {
  it("empty runs", () => expect(tallyRuns([])).toEqual({ named: 0, runs: 0 }));
  it("ignores cells with no runs and bad numbers", () => {
    expect(
      tallyRuns([
        { runs: 0, named: 5 },
        { runs: -2, named: 1 },
        { runs: Number.NaN, named: 1 },
        { runs: 3, named: Number.NaN },
        { runs: 3.9, named: 2.9 },
      ]),
    ).toEqual({ named: 2, runs: 6 });
  });
  it("clamps named to runs and to zero", () => {
    expect(tallyRuns([{ runs: 3, named: 99 }])).toEqual({ named: 3, runs: 3 });
    expect(tallyRuns([{ runs: 3, named: -4 }])).toEqual({ named: 0, runs: 3 });
  });
  it("property: named <= runs, both non-negative", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            runs: fc.integer({ min: -5, max: 30 }),
            named: fc.integer({ min: -5, max: 60 }),
          }),
        ),
        (cells) => {
          const t = tallyRuns(cells);
          return t.named >= 0 && t.named <= t.runs;
        },
      ),
    );
  });
});

describe("scoreCheck", () => {
  it("empty runs score 0 AI and keep manual parts", () => {
    expect(scoreCheck([], { gbp: 10, revs: 5, listings: 5, website: 5 })).toEqual({
      ai: 0,
      gbp: 10,
      revs: 5,
      listings: 5,
      website: 5,
      total: 25,
      named: 0,
      runs: 0,
    });
  });
  it("0/120 (old smoke test)", () => {
    const s = scoreCheck(
      grid(() => 0),
      { gbp: 0, revs: 0, listings: 0, website: 0 },
    );
    expect(s).toMatchObject({ ai: 0, total: 0, named: 0, runs: 120 });
  });
  it("12/120 -> AI 4, total 38 (old smoke test baseline)", () => {
    const cells = grid((q, t) =>
      t === "chatgpt" && [1, 2, 4, 6, 7].includes(q)
        ? 1
        : t === "gemini" && q === 1
          ? 3
          : (t === "google" && q === 2) || (t === "perplexity" && q === 3)
            ? 2
            : 0,
    );
    expect(scoreCheck(cells, { gbp: 12, revs: 9, listings: 6, website: 7 })).toEqual({
      ai: 4,
      gbp: 12,
      revs: 9,
      listings: 6,
      website: 7,
      total: 38,
      named: 12,
      runs: 120,
    });
  });
  it("40/120 -> AI 13, total 65 (old smoke test day 14)", () => {
    const cells = grid((_q, t) => (t === "chatgpt" ? 2 : t === "google" || t === "gemini" ? 1 : 0));
    expect(scoreCheck(cells, { gbp: 18, revs: 12, listings: 10, website: 12 })).toEqual({
      ai: 13,
      gbp: 18,
      revs: 12,
      listings: 10,
      website: 12,
      total: 65,
      named: 40,
      runs: 120,
    });
  });
  it("120/120 and maxed manual parts is exactly 100", () => {
    expect(
      scoreCheck(
        grid(() => 3),
        { gbp: 20, revs: 15, listings: 10, website: 15 },
      ).total,
    ).toBe(100);
  });
  it("clamps out-of-range manual scores (old smoke test)", () => {
    const s = scoreCheck([{ runs: 3, named: 99 }], {
      gbp: 999,
      revs: -5,
      listings: "x",
      website: 50,
    });
    expect(s).toMatchObject({
      ai: 40,
      gbp: 20,
      revs: 0,
      listings: 0,
      website: 15,
      named: 3,
      runs: 3,
    });
  });
  it("missing manual scores count as 0", () => {
    expect(scoreCheck([], {}).total).toBe(0);
  });
  it("property: total is within 0..100 and equals the sum of parts", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            runs: fc.integer({ min: -2, max: 25 }),
            named: fc.integer({ min: -2, max: 50 }),
          }),
          { maxLength: 60 },
        ),
        fc.record({
          gbp: fc.anything(),
          revs: fc.anything(),
          listings: fc.anything(),
          website: fc.anything(),
        }),
        (cells, manual) => {
          const s = scoreCheck(cells, manual);
          return (
            s.total >= 0 &&
            s.total <= 100 &&
            s.total === s.ai + s.gbp + s.revs + s.listings + s.website &&
            s.named <= s.runs
          );
        },
      ),
    );
  });
  it("property: AI part is monotone in named", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        (runs, a, b) => {
          const lo = Math.min(a, b);
          const hi = Math.max(a, b);
          return (
            scoreCheck([{ runs, named: lo }], {}).ai <= scoreCheck([{ runs, named: hi }], {}).ai
          );
        },
      ),
    );
  });
});

describe("sharePercent", () => {
  it("12/120 is 10 and 40/120 is 33 (old smoke test)", () => {
    expect(sharePercent(12, 120)).toBe(10);
    expect(sharePercent(40, 120)).toBe(33);
  });
  it("null when no runs", () => {
    expect(sharePercent(0, 0)).toBeNull();
    expect(sharePercent(3, -1)).toBeNull();
  });
  it("clamps named", () => {
    expect(sharePercent(500, 10)).toBe(100);
    expect(sharePercent(-3, 10)).toBe(0);
  });
});

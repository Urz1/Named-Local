import { describe, expect, it } from "vitest";
import {
  ASSIST_LIMITS,
  ASSIST_TOOLS,
  assistSettingsSchema,
  costMicros,
  DEFAULT_ASSIST_SETTINGS,
  DEFAULT_PRICING,
  decideSpend,
  estimateRunMicros,
  formatUsd,
  isAssistTool,
  MICROS_PER_USD,
  planAssist,
  renderQuestion,
  resolvePricing,
} from "./assist-budget";

const price = { inputPerMTokUsd: 2, outputPerMTokUsd: 10, perSearchUsd: 0.01 };

describe("tools", () => {
  it("Google AI is never assisted", () => {
    expect(ASSIST_TOOLS).toEqual(["chatgpt", "gemini", "perplexity"]);
    expect(isAssistTool("google")).toBe(false);
    expect(isAssistTool("gemini")).toBe(true);
  });
});

describe("costMicros", () => {
  it("prices tokens per million and searches per call, rounding up", () => {
    // 1000 in * $2/M = $0.002 ; 500 out * $10/M = $0.005 ; 1 search = $0.01  -> $0.017
    expect(costMicros({ inputTokens: 1000, outputTokens: 500, searches: 1 }, price)).toBe(17_000);
    expect(costMicros({ inputTokens: 1, outputTokens: 0, searches: 0 }, price)).toBe(2);
    expect(costMicros({ inputTokens: 0, outputTokens: 0, searches: 0 }, price)).toBe(0);
  });
  it("ignores negative usage", () => {
    expect(costMicros({ inputTokens: -5, outputTokens: -5, searches: -1 }, price)).toBe(0);
  });
});

describe("pricing", () => {
  it("falls back to defaults for unset, invalid or non-JSON overrides", () => {
    expect(resolvePricing(undefined)).toEqual({ pricing: DEFAULT_PRICING, overridden: false });
    expect(resolvePricing("  ").overridden).toBe(false);
    expect(resolvePricing("{}").error).toMatch(/invalid/);
    expect(resolvePricing("nope").error).toMatch(/not JSON/);
  });
  it("accepts a full override", () => {
    const p = {
      ...DEFAULT_PRICING,
      parser: { inputPerMTokUsd: 1, outputPerMTokUsd: 1, perSearchUsd: 0 },
    };
    const r = resolvePricing(JSON.stringify(p));
    expect(r.overridden).toBe(true);
    expect(r.pricing.parser.inputPerMTokUsd).toBe(1);
  });
  it("an estimate is the ask plus the parse, and is the same for the same tool", () => {
    const a = estimateRunMicros("chatgpt", DEFAULT_PRICING);
    expect(a).toBeGreaterThan(0);
    expect(estimateRunMicros("chatgpt", DEFAULT_PRICING)).toBe(a);
    expect(estimateRunMicros("gemini", DEFAULT_PRICING)).not.toBe(a);
  });
});

describe("settings", () => {
  it("defaults are dry-run only and inside the hard ceilings", () => {
    expect(DEFAULT_ASSIST_SETTINGS.liveEnabled).toBe(false);
    expect(assistSettingsSchema.safeParse(DEFAULT_ASSIST_SETTINGS).success).toBe(true);
  });
  it("rejects caps above the hard ceilings and negative or fractional caps", () => {
    const base = DEFAULT_ASSIST_SETTINGS;
    expect(
      assistSettingsSchema.safeParse({
        ...base,
        perCheckCapMicros: ASSIST_LIMITS.perCheckMaxMicros + 1,
      }).success,
    ).toBe(false);
    expect(
      assistSettingsSchema.safeParse({
        ...base,
        perDayCapMicros: ASSIST_LIMITS.perDayMaxMicros + 1,
      }).success,
    ).toBe(false);
    expect(assistSettingsSchema.safeParse({ ...base, perDayCapMicros: -1 }).success).toBe(false);
    expect(assistSettingsSchema.safeParse({ ...base, perDayCapMicros: 1.5 }).success).toBe(false);
  });
});

describe("decideSpend", () => {
  const caps = { perCheckMicros: 1000, perDayMicros: 5000 };
  it("allows exactly up to the cap", () => {
    expect(decideSpend(100, caps, { checkMicros: 900, dayMicros: 0 })).toEqual({ ok: true });
    expect(decideSpend(101, caps, { checkMicros: 900, dayMicros: 0 })).toEqual({
      ok: false,
      reason: "per_check",
      remainingMicros: 100,
    });
  });
  it("applies the day cap across checks", () => {
    expect(decideSpend(100, caps, { checkMicros: 0, dayMicros: 4950 })).toEqual({
      ok: false,
      reason: "per_day",
      remainingMicros: 50,
    });
  });
  it("never reports negative remaining", () => {
    expect(decideSpend(1, caps, { checkMicros: 2000, dayMicros: 0 })).toMatchObject({
      remainingMicros: 0,
    });
  });
});

describe("planAssist", () => {
  const big = { perCheckMicros: 1e12, perDayMicros: 1e12 };
  it("plans 10 questions x 3 tools x 3 runs, run-major, with the city filled in", () => {
    const p = planAssist({
      city: " Phoenix ",
      pricing: DEFAULT_PRICING,
      caps: big,
      spent: { checkMicros: 0, dayMicros: 0 },
    });
    expect(p.runs).toHaveLength(90);
    expect(p.fitsAll).toBe(true);
    expect(p.limitedBy).toBeNull();
    expect(p.runs.slice(0, 30).every((r) => r.run === 1)).toBe(true);
    expect(p.runs[0]?.question).toBe("Who is the best pool service company in Phoenix?");
    expect(p.runs.every((r) => !r.question.includes("{city}"))).toBe(true);
    expect(p.estimateMicros).toBe(p.runs.reduce((s, r) => s + r.estimateMicros, 0));
  });

  it("stops at the per-check cap and reports how much fits", () => {
    const one = estimateRunMicros("chatgpt", DEFAULT_PRICING);
    const p = planAssist({
      city: "Phoenix",
      tools: ["chatgpt"],
      runsPerCell: 1,
      pricing: DEFAULT_PRICING,
      caps: { perCheckMicros: one * 3 + 1, perDayMicros: 1e12 },
      spent: { checkMicros: 0, dayMicros: 0 },
    });
    expect(p.runs).toHaveLength(10);
    expect(p.affordableRuns).toBe(3);
    expect(p.affordableMicros).toBe(one * 3);
    expect(p.fitsAll).toBe(false);
    expect(p.limitedBy).toBe("per_check");
  });

  it("counts what the day has already spent", () => {
    const one = estimateRunMicros("chatgpt", DEFAULT_PRICING);
    const p = planAssist({
      city: "Phoenix",
      tools: ["chatgpt"],
      runsPerCell: 1,
      pricing: DEFAULT_PRICING,
      caps: { perCheckMicros: 1e12, perDayMicros: one * 5 },
      spent: { checkMicros: 0, dayMicros: one * 4 },
    });
    expect(p.affordableRuns).toBe(1);
    expect(p.limitedBy).toBe("per_day");
  });

  it("a zero cap affords nothing", () => {
    const p = planAssist({
      city: "X",
      pricing: DEFAULT_PRICING,
      caps: { perCheckMicros: 0, perDayMicros: 0 },
      spent: { checkMicros: 0, dayMicros: 0 },
    });
    expect(p.affordableRuns).toBe(0);
  });
});

describe("helpers", () => {
  it("renderQuestion rejects unknown questions", () => {
    expect(() => renderQuestion(0, "X")).toThrow(RangeError);
    expect(() => renderQuestion(11, "X")).toThrow(RangeError);
  });
  it("formatUsd shows sub-cent amounts", () => {
    expect(formatUsd(5 * MICROS_PER_USD)).toBe("$5.00");
    expect(formatUsd(1_234)).toBe("$0.0012");
  });
});

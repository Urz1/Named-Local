import { describe, expect, it } from "vitest";
import { renderQuestion } from "./assist-budget";
import { QUESTION_COUNT, QUESTIONS } from "./constants";
import { generateFixPack } from "./fixpack";
import { DEFAULT_TRADE, isTradeKey, TRADE_KEYS, TRADES, tradePack } from "./trades";

describe("trade packs", () => {
  it("every pack fits the same 10-question grid, with city in every question", () => {
    for (const key of TRADE_KEYS) {
      const p = TRADES[key];
      expect(p.questions, key).toHaveLength(QUESTION_COUNT);
      expect(p.questionService, key).toHaveLength(QUESTION_COUNT);
      for (const q of p.questions) expect(q, `${key}: ${q}`).toContain("{city}");
      const keys = new Set(p.services.map((s) => s.key));
      for (const svc of p.questionService)
        if (svc !== null) expect(keys.has(svc), `${key}: ${svc}`).toBe(true);
    }
  });

  it("keeps pool as the default and falls back safely", () => {
    expect(QUESTIONS).toBe(TRADES.pool.questions);
    expect(DEFAULT_TRADE).toBe("pool");
    expect(tradePack(undefined).key).toBe("pool");
    expect(tradePack("nonsense").key).toBe("pool");
    expect(isTradeKey("roofing")).toBe(true);
    expect(isTradeKey("nope")).toBe(false);
  });

  it("renders questions and the fix pack for the chosen trade", () => {
    expect(renderQuestion(1, "Tempe", "roofing")).toBe("Who is the best roofer in Tempe?");
    expect(renderQuestion(1, "Tempe")).toBe("Who is the best pool service company in Tempe?");
    const pack = generateFixPack({
      trade: "plumbing",
      facts: { business: "Riverside Plumbing", city: "Mesa", phone: "555-0100" },
      services: ["water_heater"],
    });
    expect(pack.gbpDescription).toContain("plumbing company");
    expect(pack.gbpDescription).not.toContain("pool");
    expect(pack.faq[5]?.a).toContain("water heater");
  });
});

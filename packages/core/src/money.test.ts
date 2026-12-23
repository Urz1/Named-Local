import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_AMOUNT_CENTS, PLANS } from "./constants";
import {
  centsToDollars,
  dollarsToCents,
  formatMoney,
  isPlanKey,
  parsePlan,
  summariseRevenue,
} from "./money";

describe("plans", () => {
  it("keeps the published prices in cents", () => {
    expect(PLANS.fix.priceCents).toBe(34_900);
    expect(PLANS.launch.priceCents).toBe(24_900);
    expect(PLANS.fixwatch.priceCents).toBe(54_900);
    expect(PLANS.fixwatch.monthlyCents).toBe(14_900);
    expect(PLANS.watch.monthlyCents).toBe(14_900);
  });
  it("parsePlan accepts known keys, blanks -> null, rejects unknown", () => {
    expect(parsePlan("fix")).toBe("fix");
    expect(parsePlan("")).toBeNull();
    expect(parsePlan(null)).toBeNull();
    expect(parsePlan(undefined)).toBeNull();
    expect(() => parsePlan("gold")).toThrow(RangeError);
    expect(() => parsePlan("toString")).toThrow(RangeError);
    expect(isPlanKey("watch")).toBe(true);
    expect(isPlanKey(5)).toBe(false);
  });
});

describe("dollarsToCents", () => {
  it("converts and rounds", () => {
    expect(dollarsToCents(349)).toBe(34_900);
    expect(dollarsToCents("149.99")).toBe(14_999);
    expect(dollarsToCents(0.1 + 0.2)).toBe(30);
  });
  it("rejects negatives and junk as 0, caps at the amount cap", () => {
    expect(dollarsToCents(-5)).toBe(0);
    expect(dollarsToCents("abc")).toBe(0);
    expect(dollarsToCents(null)).toBe(0);
    expect(dollarsToCents(1e12)).toBe(MAX_AMOUNT_CENTS);
    // Regression: found by the property test (CI seed 772672216). Number() throws on this object.
    expect(dollarsToCents({ toString: 0 })).toBe(0);
  });
  it("property: always an integer within 0..cap", () => {
    fc.assert(
      fc.property(fc.anything(), (v) => {
        const c = dollarsToCents(v);
        return Number.isInteger(c) && c >= 0 && c <= MAX_AMOUNT_CENTS;
      }),
    );
  });
  it("property: round-trips whole-cent amounts", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: MAX_AMOUNT_CENTS }),
        (c) => dollarsToCents(centsToDollars(c)) === c,
      ),
    );
  });
});

describe("formatMoney", () => {
  it("formats", () => {
    expect(formatMoney(34_900)).toBe("$349");
    expect(formatMoney(14_950)).toBe("$149.50");
    expect(formatMoney(100_000_000)).toBe("$1,000,000");
    expect(formatMoney(5)).toBe("$0.05");
    expect(formatMoney(-1_250)).toBe("-$12.50");
  });
});

describe("summariseRevenue", () => {
  it("separates collected, pipeline and MRR", () => {
    const r = summariseRevenue([
      { paid: true, amountCents: 24_900, plan: "fix", mgmtCents: 0 },
      { paid: true, amountCents: 54_900, plan: "fixwatch", mgmtCents: 14_900 },
      { paid: false, amountCents: 34_900, plan: "fix", mgmtCents: 0 },
      { paid: false, amountCents: 99_900, plan: null, mgmtCents: 0 },
    ]);
    expect(r).toEqual({
      collectedCents: 79_800,
      pipelineCents: 34_900,
      mrrCents: 14_900,
      paidClients: 2,
      watchClients: 1,
    });
  });
  it("empty", () => expect(summariseRevenue([]).collectedCents).toBe(0));
});

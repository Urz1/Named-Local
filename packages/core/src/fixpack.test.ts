import { describe, expect, it } from "vitest";
import { QUESTION_COUNT } from "./constants";
import {
  FACT_KEYS,
  type FixPackFacts,
  faqToText,
  generateFixPack,
  planToText,
  validateJsonLd,
} from "./fixpack";
import { findPlaceholders, hasPlaceholders } from "./placeholders";

const full: FixPackFacts = {
  business: "Aqua Test Pools",
  city: "Phoenix",
  phone: "602-555-0100",
  website: "https://aquatest.example",
  address: "1 Test Way",
  hours: "Mo-Fr 08:00-17:00",
  serviceArea: "Phoenix, Tempe and Mesa",
  yearsInBusiness: "12 years",
  licence: "Licensed and insured",
  priceFrom: "$120",
  reviewLink: "https://g.page/r/test",
};
const allServices = [
  "cleaning",
  "repair",
  "pump",
  "heater",
  "tile_plaster",
  "opening_closing",
  "green_pool",
  "weekend",
] as const;

describe("placeholders", () => {
  it("finds visible placeholders but not JSON arrays or numbers", () => {
    expect(findPlaceholders("say [Phone number] and [Phone number] and [Hours]")).toEqual([
      "[Phone number]",
      "[Hours]",
    ]);
    expect(hasPlaceholders('{"a": ["x", "y"], "b": [1,2]}')).toBe(false);
  });
});

describe("generateFixPack", () => {
  it("with nothing confirmed, every unconfirmed fact is a visible placeholder", () => {
    const p = generateFixPack({ facts: {}, services: [] });
    for (const text of [p.gbpDescription, p.jsonLd, p.reviewRequest, faqToText(p.faq)]) {
      expect(hasPlaceholders(text)).toBe(true);
    }
    expect(p.gbpDescription).toContain("[Business name]");
    expect(p.gbpDescription).toContain("[Phone number]");
    expect(p.services).toEqual(["[Confirmed services]"]);
  });

  it("with every fact and service confirmed there is no placeholder left, except the 2 free-text prompts", () => {
    const p = generateFixPack({ facts: full, services: allServices });
    expect(findPlaceholders(p.gbpDescription)).toEqual([]);
    expect(findPlaceholders(p.jsonLd)).toEqual([]);
    expect(findPlaceholders(p.reviewRequest)).toEqual([]);
    // Questions 1 and 5 have no single service; they always ask for verifiable facts.
    expect(findPlaceholders(faqToText(p.faq))).toEqual([
      "[Add one or two verifiable facts for this answer]",
    ]);
  });

  it("keeps {name} in the review request: it is filled per customer, not a blocker", () => {
    const p = generateFixPack({ facts: full, services: [] });
    expect(p.reviewRequest).toContain("Hi {name},");
    expect(hasPlaceholders(p.reviewRequest)).toBe(false);
  });

  it("only claims services the owner confirmed", () => {
    const p = generateFixPack({ facts: full, services: ["cleaning"] });
    expect(p.gbpDescription).toContain("weekly pool cleaning and maintenance");
    expect(p.gbpDescription).not.toContain("heater");
    const heaterQ = p.faq.find((x) => x.q.includes("heater"));
    expect(heaterQ?.a).toMatch(/^\[Confirm that pool heater replacement is offered/);
  });

  it("has one FAQ item per question, a 30-day plan with ChatGPT Business Hub as step 8", () => {
    const p = generateFixPack({ facts: full, services: allServices });
    expect(p.faq).toHaveLength(QUESTION_COUNT);
    expect(p.faq[0]?.q).toBe("Who is the best pool service company in Phoenix?");
    expect(p.plan).toHaveLength(10);
    expect(p.plan[7]).toMatchObject({ step: 8, title: "ChatGPT Business Hub" });
    expect(planToText(p.plan)).toContain("Day 30");
  });

  it("never promises results or claims superlatives about the client", () => {
    const p = generateFixPack({ facts: full, services: allServices });
    const all = [p.gbpDescription, faqToText(p.faq), p.reviewRequest, planToText(p.plan)].join(
      "\n",
    );
    expect(all).not.toMatch(/guarantee(?!s? (any|a)|d? ?higher)/i);
    expect(all).not.toMatch(/\b#1\b|number one|best pool company/i);
    expect(p.faq[0]?.a).not.toMatch(/\bbest\b/i);
  });

  it("covers every fact key in the labels", () => {
    expect(FACT_KEYS).toHaveLength(11);
  });
});

describe("validateJsonLd", () => {
  it("accepts the generated JSON-LD when facts and services are confirmed", () => {
    expect(validateJsonLd(generateFixPack({ facts: full, services: ["cleaning"] }).jsonLd)).toEqual(
      {
        ok: true,
      },
    );
  });
  it("rejects JSON-LD that still holds a [placeholder], naming the field", () => {
    const r = validateJsonLd(
      generateFixPack({ facts: { ...full, phone: "" }, services: ["cleaning"] }).jsonLd,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join("|")).toMatch(/telephone: Still a \[placeholder\]/);
  });
  it("rejects bad JSON, wrong @type and missing fields with readable paths", () => {
    expect(validateJsonLd("{nope")).toEqual({ ok: false, errors: ["Not valid JSON."] });
    const r = validateJsonLd(
      JSON.stringify({ "@context": "https://schema.org", "@type": "Thing", name: "" }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.join("|")).toMatch(/@type/);
      expect(r.errors.join("|")).toMatch(/name/);
      expect(r.errors.join("|")).toMatch(/address/);
    }
  });
});

describe("fix pack defaults", () => {
  it("treats blank/whitespace facts as unconfirmed", () => {
    const p = generateFixPack({ facts: { business: "  ", phone: null }, services: [] });
    expect(p.gbpDescription).toContain("[Business name]");
    expect(p.gbpDescription).toContain("[Phone number]");
  });
});

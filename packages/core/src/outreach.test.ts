import { describe, expect, it } from "vitest";
import { firstName, MERGE_FIELDS, mergeScript, missingMergeFields, SCRIPTS } from "./outreach";

describe("outreach scripts", () => {
  it("fills merge fields and leaves visible placeholders for empty ones", () => {
    const text = mergeScript("Hi {{first_name}}, {{business}} in {{city}} ({{rating}})", {
      first_name: "Maria",
      business: "Aqua",
      city: "  ",
    });
    expect(text).toBe("Hi Maria, Aqua in [City] ([Google rating])");
    expect(missingMergeFields(text)).toEqual(["[City]", "[Google rating]"]);
  });

  it("leaves unknown {{fields}} alone instead of inventing a value", () => {
    expect(mergeScript("{{nope}}", {})).toBe("{{nope}}");
  });

  it("only uses merge fields that exist, and states prices from the offer", () => {
    for (const s of SCRIPTS) {
      for (const m of `${s.subject ?? ""}${s.body}`.matchAll(/\{\{(\w+)\}\}/g)) {
        expect(Object.keys(MERGE_FIELDS)).toContain(m[1]);
      }
    }
    const phone = SCRIPTS.find((s) => s.key === "C");
    expect(phone?.body).toContain("$349");
    expect(phone?.body).toContain("nobody honest can");
  });

  it("takes the first word of the contact name", () => {
    expect(firstName(" Maria  Lopez")).toBe("Maria");
    expect(firstName(null)).toBe("");
  });
});

import { callInputSchema } from "./schemas";

describe("call log input", () => {
  it("trims notes, nulls empty values, and rejects a bad date or outcome", () => {
    expect(callInputSchema.parse({ outcome: "spoke", notes: "  hi  " })).toEqual({
      outcome: "spoke",
      notes: "hi",
      nextFollowUp: null,
    });
    expect(
      callInputSchema.parse({ outcome: "booked", notes: "", nextFollowUp: "2026-12-30" }),
    ).toMatchObject({ notes: null, nextFollowUp: "2026-12-30" });
    expect(callInputSchema.safeParse({ outcome: "spoke", nextFollowUp: "30/12" }).success).toBe(
      false,
    );
    expect(callInputSchema.safeParse({ outcome: "maybe" }).success).toBe(false);
  });
});

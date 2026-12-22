import { describe, expect, it } from "vitest";
import { findPlaceholders, isPlaceholder } from "./placeholders";

const ok = {
  siteUrl: "https://namedlocal.test",
  owner: { name: "Dana Reyes", address: "1 Main St, Phoenix AZ", email: "dana@namedlocal.test" },
  legalReviewed: false,
};

describe("placeholders", () => {
  it("flags bracketed, empty and example.com values", () => {
    expect(isPlaceholder("[OWNER LEGAL NAME]")).toBe(true);
    expect(isPlaceholder("   ")).toBe(true);
    expect(isPlaceholder("https://example.com")).toBe(true);
    expect(isPlaceholder("Dana [surname]")).toBe(true);
    expect(isPlaceholder("Dana Reyes")).toBe(false);
  });
  it("lists exactly the fields that are still placeholders", () => {
    expect(findPlaceholders(ok)).toEqual([]);
    expect(
      findPlaceholders({ ...ok, owner: { ...ok.owner, address: "[BUSINESS ADDRESS]", email: "" } }),
    ).toEqual(["owner.address", "owner.email"]);
  });
});

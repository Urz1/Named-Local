import { describe, expect, it } from "vitest";
import { domainKey, legalKey, matchBusiness, nameSimilarity, phoneKey } from "./assist-match";

const profile = {
  name: "Blue Wave Pools LLC",
  aliases: ["BWP Phoenix"],
  phone: "(602) 555-0100",
  website: "https://www.bluewave.test/",
};

describe("keys", () => {
  it("legalKey ignores legal suffixes, 'the', case and punctuation", () => {
    expect(legalKey("The Blue-Wave Pools, L.L.C.")).toBe(
      "blue wave pools l l c".replace(" l l c", ""),
    );
    expect(legalKey("Blue Wave Pools Inc.")).toBe("blue wave pools");
    expect(legalKey("   ")).toBe("");
  });

  it("phoneKey keeps the last 10 digits and rejects short numbers", () => {
    expect(phoneKey("+1 (602) 555-0100")).toBe("6025550100");
    expect(phoneKey("555-0100")).toBeNull();
    expect(phoneKey(null)).toBeNull();
    expect(phoneKey(undefined)).toBeNull();
  });

  it("domainKey normalises hosts and refuses unusable input", () => {
    expect(domainKey("https://www.BlueWave.test/contact?x=1")).toBe("bluewave.test");
    expect(domainKey("bluewave.test")).toBe("bluewave.test");
    expect(domainKey("http://user@bluewave.test:8080/")).toBe("bluewave.test");
    expect(domainKey("not a site")).toBeNull();
    expect(domainKey("localhost")).toBeNull();
    expect(domainKey("")).toBeNull();
    expect(domainKey(null)).toBeNull();
  });

  it("domainKey never lets a shared platform identify one business by host alone", () => {
    expect(domainKey("https://facebook.com")).toBeNull();
    expect(domainKey("https://www.facebook.com/bluewavepools")).toBe("facebook.com/bluewavepools");
    expect(domainKey("https://facebook.com/other")).not.toBe(
      domainKey("https://facebook.com/bluewavepools"),
    );
  });
});

describe("nameSimilarity", () => {
  it("scores shared distinctive tokens, ignoring trade words", () => {
    expect(nameSimilarity("Blue Wave Pools", "Blue Wave Pool Service")).toBe(1);
    expect(nameSimilarity("Blue Wave Pools", "Blue Ocean Pools")).toBe(0.5);
    expect(nameSimilarity("Blue Wave Pools", "Desert Oasis")).toBe(0);
  });
  it("tolerates one typo in longer words only", () => {
    expect(nameSimilarity("Sunrise Pools", "Sunrize Pools")).toBe(1);
    expect(nameSimilarity("Sun Pools", "Sin Pools")).toBe(0);
  });
  it("falls back to every token when a name is all trade words", () => {
    expect(nameSimilarity("Pool Service", "Pool Service")).toBe(1);
    expect(nameSimilarity("", "Pool Service")).toBe(0);
  });
  it("tolerates a length difference of one edit (insertion)", () => {
    expect(nameSimilarity("Aquatica Pools", "Aquatic Pools")).toBe(1);
  });
});

describe("matchBusiness", () => {
  it("exact name (case, punctuation and LLC insensitive) is a match", () => {
    for (const name of ["blue wave pools", "Blue Wave Pools, Inc.", "THE BLUE WAVE POOLS"]) {
      expect(matchBusiness(profile, { name })).toEqual({
        verdict: "match",
        score: 1,
        reason: "exact",
      });
    }
  });

  it("alias is a match", () => {
    expect(matchBusiness(profile, { name: "BWP Phoenix" })).toMatchObject({
      verdict: "match",
      reason: "alias",
    });
  });

  it("same phone number is a match even under a different name", () => {
    expect(
      matchBusiness(profile, { name: "Totally Different", phone: "602.555.0100" }),
    ).toMatchObject({
      verdict: "match",
      reason: "phone",
    });
  });

  it("same website domain is a match", () => {
    expect(
      matchBusiness(profile, { name: "Other", website: "http://bluewave.test/about" }),
    ).toMatchObject({
      verdict: "match",
      reason: "domain",
    });
  });

  it("a different phone or domain alone does not match", () => {
    expect(
      matchBusiness(profile, { name: "Other", phone: "602-555-9999", website: "other.test" })
        .verdict,
    ).toBe("none");
  });

  it("similar-but-not-equal names are ambiguous, never auto-matched", () => {
    const r = matchBusiness(profile, { name: "Blue Wave Pool Service" });
    expect(r.verdict).toBe("ambiguous");
    expect(r.reason).toBe("similar");
    expect(r.score).toBe(1);
    expect(matchBusiness(profile, { name: "Blue Wave Pools of Mesa" }).verdict).toBe("ambiguous");
  });

  it("a name sharing only a generic word, or one weak token, is none", () => {
    expect(matchBusiness(profile, { name: "Desert Pools" }).verdict).toBe("none");
    expect(matchBusiness(profile, { name: "Blue Ocean Pools" }).verdict).toBe("none");
  });

  it("an empty or all-punctuation candidate name is none", () => {
    expect(matchBusiness(profile, { name: "---" })).toEqual({
      verdict: "none",
      score: 0,
      reason: "none",
    });
  });

  it("a profile with no usable phone/site/aliases still matches by name", () => {
    expect(matchBusiness({ name: "Aqua Pro" }, { name: "Aqua Pro" }).verdict).toBe("match");
    expect(
      matchBusiness({ name: "Aqua Pro", phone: "12" }, { name: "x", phone: "12" }).verdict,
    ).toBe("none");
  });
});

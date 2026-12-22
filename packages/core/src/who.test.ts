import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cleanName, nameKey, splitWho, tallyWho, topCompetitors } from "./who";

describe("nameKey / cleanName", () => {
  it("is case, punctuation and spacing insensitive", () => {
    expect(nameKey("Clearwater Co.")).toBe(nameKey("  clearwater   CO "));
    expect(nameKey("Joe's Pools")).toBe(nameKey("Joes Pools"));
    expect(nameKey("Smith & Sons")).toBe(nameKey("Smith and Sons"));
    expect(nameKey("Blue-Wave Pools")).toBe(nameKey("Blue Wave Pools"));
  });
  it("cleanName strips surrounding punctuation and caps length", () => {
    expect(cleanName('  "Acme Pools."  ')).toBe("Acme Pools");
    expect(cleanName("x".repeat(200))).toHaveLength(80);
  });
  it("handles non-latin names", () => {
    expect(nameKey("Café Piscine")).toBe("café piscine");
  });
});

describe("splitWho", () => {
  it("splits on comma, semicolon and newline; drops blanks", () => {
    expect(splitWho("A Co, B Co;C Co\n\n ,, ")).toEqual(["A Co", "B Co", "C Co"]);
  });
  it("handles null, undefined and punctuation-only", () => {
    expect(splitWho(null)).toEqual([]);
    expect(splitWho(undefined)).toEqual([]);
    expect(splitWho("---, ...")).toEqual([]);
  });
});

describe("tallyWho", () => {
  it("counts cells and sorts by count then name", () => {
    const t = tallyWho([{ who: "B Co, A Co" }, { who: "B Co" }, { who: "C Co" }], "Me");
    expect(t).toEqual([
      { name: "B Co", n: 2 },
      { name: "A Co", n: 1 },
      { name: "C Co", n: 1 },
    ]);
  });
  it("dedupes case-insensitively and keeps first-seen spelling", () => {
    expect(
      tallyWho([{ who: "Clearwater Co" }, { who: "CLEARWATER CO." }, { who: "clearwater co" }]),
    ).toEqual([{ name: "Clearwater Co", n: 3 }]);
  });
  it("a name repeated inside one cell counts once", () => {
    expect(tallyWho([{ who: "A Co, a co; A CO" }])).toEqual([{ name: "A Co", n: 1 }]);
  });
  it("never lists the client itself, whatever the case or punctuation", () => {
    expect(
      tallyWho(
        [{ who: "Blue Wave Pools, Other Co" }, { who: "BLUE WAVE POOLS." }],
        "blue wave pools",
      ),
    ).toEqual([{ name: "Other Co", n: 1 }]);
  });
  it("empty, null and missing who cells", () => {
    expect(tallyWho([])).toEqual([]);
    expect(tallyWho([{ who: "" }, { who: null }, {}])).toEqual([]);
  });
  it("no own name given excludes nothing", () => {
    expect(tallyWho([{ who: "A" }], null)).toEqual([{ name: "A", n: 1 }]);
    expect(tallyWho([{ who: "A" }], "")).toEqual([{ name: "A", n: 1 }]);
  });
  it("topCompetitors limits to 6 by default", () => {
    const cells = ["a", "b", "c", "d", "e", "f", "g", "h"].map((n) => ({ who: `Co ${n}` }));
    expect(topCompetitors(cells, "x")).toHaveLength(6);
    expect(topCompetitors(cells, "x", 2)).toHaveLength(2);
  });
  it("property: never contains own name, no duplicate keys, sorted desc", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ who: fc.option(fc.string({ maxLength: 40 }), { nil: undefined }) }), {
          maxLength: 20,
        }),
        fc.string({ maxLength: 20 }),
        (cells, own) => {
          const t = tallyWho(cells, own);
          const keys = t.map((c) => nameKey(c.name));
          const sorted = t.every((c, i) => i === 0 || (t[i - 1]?.n ?? 0) >= c.n);
          return (
            new Set(keys).size === keys.length &&
            (nameKey(own) === "" || !keys.includes(nameKey(own))) &&
            sorted
          );
        },
      ),
    );
  });
});

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PLANS } from "@named-local/core";
import { describe, expect, it } from "vitest";
import { SOURCES } from "../data/sources";
import { dollars } from "../lib/money";

const dir = join(import.meta.dirname, "guides");
const files = readdirSync(dir).filter((f) => f.endsWith(".md"));

function parse(file: string) {
  const raw = readFileSync(join(dir, file), "utf8");
  const [, fm = "", body = ""] = raw.split(/^---\s*$/m);
  const list = (key: string) => {
    const m = fm.match(new RegExp(`^${key}:\\s*\\[(.*)\\]\\s*$`, "m"));
    return m?.[1]?.trim() ? m[1].split(",").map((s) => s.trim()) : [];
  };
  return {
    slug: file.replace(/\.md$/, ""),
    sources: list("sources"),
    related: list("related"),
    body,
  };
}
const guides = files.map(parse);

describe("guides", () => {
  it("there are exactly the five ported guides", () => {
    expect(guides.map((g) => g.slug).sort()).toEqual([
      "does-chatgpt-recommend-pool-companies",
      "first-20-pool-customers",
      "get-google-reviews-pool-company",
      "google-business-profile-pool-company",
      "why-pool-company-not-on-google",
    ]);
  });

  for (const g of guides) {
    describe(g.slug, () => {
      it("cites only known sources, numbered in the order the frontmatter lists them", () => {
        for (const id of g.sources) expect(SOURCES[id], `unknown source ${id}`).toBeDefined();
        const cites = [...g.body.matchAll(/<sup><a href="#src-([a-z0-9-]+)">(\d+)<\/a><\/sup>/g)];
        for (const [, id, n] of cites) {
          expect(g.sources.indexOf(id as string) + 1, `cite ${id} number`).toBe(Number(n));
        }
        const cited = new Set(cites.map((c) => c[1]));
        for (const id of g.sources) {
          expect(cited.has(id), `source ${id} listed but never cited`).toBe(true);
        }
      });
      it("links only to guides that exist", () => {
        for (const r of g.related) expect(guides.some((x) => x.slug === r)).toBe(true);
      });
      it("makes no promise of results", () => {
        expect(g.body).not.toMatch(/\bwill (rank|get you)\b/i);
        for (const m of g.body.matchAll(/guarantee/gi)) {
          const before = g.body.slice(Math.max(0, (m.index ?? 0) - 12), m.index);
          expect(before, "guarantee only ever appears negated").toMatch(
            /\b(not|no|nobody) $|cannot $/i,
          );
        }
      });
      it("quotes prices exactly as packages/core defines them", () => {
        const prices = [...g.body.matchAll(/\$(\d[\d,]*)/g)].map((m) => `$${m[1]}`);
        const allowed = new Set(
          [PLANS.fix, PLANS.launch, PLANS.fixwatch].map((p) => dollars(p.priceCents)),
        );
        for (const p of prices) expect(allowed.has(p), `${p} is not a plan price`).toBe(true);
      });
    });
  }
});

describe("sources", () => {
  it("every source has a publisher, title, date and the claim it supports", () => {
    for (const s of Object.values(SOURCES)) {
      expect(s.publisher && s.title && s.date && s.supports).toBeTruthy();
    }
  });
  it("tracks the citations that still need a verified link", () => {
    const pending = Object.values(SOURCES)
      .filter((s) => s.url === null)
      .map((s) => s.id);
    expect(pending.sort()).toEqual([
      "competitor-prices",
      "localfalcon",
      "openai-businesses",
      "soci",
    ]);
  });
});

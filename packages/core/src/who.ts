import { REPORT_COMPETITORS_MAX } from "./constants";

const NAME_MAX = 80;

/** Comparison key: case-insensitive, punctuation/spacing-insensitive, "&" == "and". */
export function nameKey(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Display form: trimmed, whitespace collapsed, surrounding punctuation stripped, length-capped. */
export function cleanName(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .trim()
    .slice(0, NAME_MAX)
    .trim();
}

/** Splits a free-text "who was named" cell into display names. */
export function splitWho(who: string | null | undefined): string[] {
  if (!who) return [];
  return String(who)
    .split(/[,\n;]/)
    .map(cleanName)
    .filter((n) => nameKey(n) !== "");
}

export interface WhoCell {
  who?: string | null | undefined;
}

export interface Competitor {
  name: string;
  n: number;
}

/**
 * Counts how many result cells name each competitor.
 * - dedupes case/punctuation-insensitively (first-seen spelling is displayed)
 * - a name repeated inside one cell counts once
 * - never lists the client itself
 * - sorted by count desc, then name asc (deterministic)
 */
export function tallyWho(results: readonly WhoCell[], ownName?: string | null): Competitor[] {
  const own = nameKey(ownName ?? "");
  const counts = new Map<string, Competitor>();
  for (const r of results) {
    const seenInCell = new Set<string>();
    for (const name of splitWho(r.who)) {
      const key = nameKey(name);
      if (!key || key === own || seenInCell.has(key)) continue;
      seenInCell.add(key);
      const existing = counts.get(key);
      if (existing) existing.n += 1;
      else counts.set(key, { name, n: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}

export function topCompetitors(
  results: readonly WhoCell[],
  ownName: string | null | undefined,
  limit: number = REPORT_COMPETITORS_MAX,
): Competitor[] {
  return tallyWho(results, ownName).slice(0, limit);
}

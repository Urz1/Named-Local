import { SCORE_MAX } from "./constants";

export interface RunCell {
  runs: number;
  named: number;
}

export interface ManualScores {
  gbp?: unknown;
  revs?: unknown;
  listings?: unknown;
  website?: unknown;
}

export interface CheckScore {
  ai: number;
  gbp: number;
  revs: number;
  listings: number;
  website: number;
  total: number;
  named: number;
  runs: number;
}

/** Number() that never throws (objects with hostile toString/valueOf become NaN). */
function toNumber(v: unknown): number {
  try {
    return Number(v);
  } catch {
    return Number.NaN;
  }
}

/** Rounds to an integer, clamps into [lo, hi]. Non-finite -> lo. */
export function clamp(v: unknown, lo: number, hi: number): number {
  const n = Math.round(toNumber(v));
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

/** Sum of valid cells. Cells with runs <= 0 are ignored; named is clamped to [0, runs]. */
export function tallyRuns(cells: readonly RunCell[]): { named: number; runs: number } {
  let named = 0;
  let runs = 0;
  for (const c of cells) {
    const t = toNumber(c.runs);
    if (!Number.isFinite(t) || t <= 0) continue;
    const r = Math.floor(t);
    runs += r;
    const n = toNumber(c.named);
    named += Number.isFinite(n) ? Math.max(0, Math.min(Math.floor(n), r)) : 0;
  }
  return { named, runs };
}

/** Score out of 100: 40 AI mentions / 20 Google profile / 15 reviews / 10 listings / 15 website. */
export function scoreCheck(cells: readonly RunCell[], manual: ManualScores): CheckScore {
  const { named, runs } = tallyRuns(cells);
  const ai = runs > 0 ? Math.round((SCORE_MAX.ai * named) / runs) : 0;
  const gbp = clamp(manual.gbp, 0, SCORE_MAX.gbp);
  const revs = clamp(manual.revs, 0, SCORE_MAX.revs);
  const listings = clamp(manual.listings, 0, SCORE_MAX.listings);
  const website = clamp(manual.website, 0, SCORE_MAX.website);
  return {
    ai,
    gbp,
    revs,
    listings,
    website,
    total: ai + gbp + revs + listings + website,
    named,
    runs,
  };
}

/** Share of runs that named the business, as a whole percent. null when there were no runs. */
export function sharePercent(named: number, runs: number): number | null {
  if (!(runs > 0)) return null;
  return Math.round((100 * Math.min(Math.max(named, 0), runs)) / runs);
}

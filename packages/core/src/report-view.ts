import { type CheckKind, SCORE_MAX } from "./constants";
import { isIsoDate } from "./dates";
import type { ScoreSummary } from "./report";

/** The five scored areas, in report order. Weights come from SCORE_MAX (40/20/15/10/15). */
export const AREAS = [
  { key: "ai", label: "Named in AI answers", max: SCORE_MAX.ai },
  { key: "gbp", label: "Google Business Profile", max: SCORE_MAX.gbp },
  { key: "revs", label: "Reviews", max: SCORE_MAX.revs },
  { key: "listings", label: "Consistent listings", max: SCORE_MAX.listings },
  { key: "website", label: "Website", max: SCORE_MAX.website },
] as const;
export type AreaKey = (typeof AREAS)[number]["key"];

export const CHECK_KIND_LABEL: Record<CheckKind, string> = {
  baseline: "Baseline",
  day14: "Day 14 re-check",
  day30: "Day 30 re-check",
  extra: "Extra check",
};

const clampPct = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

export interface AreaRow {
  key: AreaKey;
  label: string;
  points: number;
  max: number;
  /** Whole percent of the area's maximum, 0..100. */
  pct: number;
  /** Points in the baseline, or null when there is nothing to compare with. */
  was: number | null;
  delta: number | null;
}

/** Five-area breakdown of `current`, compared with `baseline` unless they are the same check. */
export function areaBreakdown(current: ScoreSummary, baseline: ScoreSummary | null): AreaRow[] {
  const compare = baseline !== null && baseline !== current;
  return AREAS.map((a) => {
    const points = current[a.key];
    const was = compare ? baseline[a.key] : null;
    return {
      key: a.key,
      label: a.label,
      points,
      max: a.max,
      pct: clampPct((points / a.max) * 100),
      was,
      delta: was === null ? null : points - was,
    };
  });
}

/** "Named in X of Y runs (Z%)": a count of what was observed, never a claim about why. */
export function namedLine(named: number, runs: number): string {
  if (runs <= 0) return "No runs recorded yet";
  return `Named in ${named} of ${runs} runs (${Math.round((named / runs) * 100)}%)`;
}

export function deltaText(n: number): string {
  if (n === 0) return "no change";
  return n > 0 ? `+${n}` : `\u2212${Math.abs(n)}`;
}

export interface TrendPoint {
  kind: CheckKind;
  /** Short chart label: Baseline, Day 14, Day 30. */
  label: string;
  date: string;
  total: number;
  areas: Record<AreaKey, number>;
  named: number;
  runs: number;
  share: number | null;
}

const TREND_ORDER = ["baseline", "day14", "day30"] as const;
const TREND_LABEL = { baseline: "Baseline", day14: "Day 14", day30: "Day 30" } as const;

/** One point per milestone (baseline, day 14, day 30); the latest check wins if one was repeated. */
export function trendPoints(checks: readonly ScoreSummary[]): TrendPoint[] {
  const out: TrendPoint[] = [];
  for (const kind of TREND_ORDER) {
    const latest = checks
      .filter((c) => c.kind === kind)
      .sort((a, b) => a.date.localeCompare(b.date))
      .at(-1);
    if (!latest) continue;
    out.push({
      kind,
      label: TREND_LABEL[kind],
      date: latest.date,
      total: latest.total,
      areas: {
        ai: latest.ai,
        gbp: latest.gbp,
        revs: latest.revs,
        listings: latest.listings,
        website: latest.website,
      },
      named: latest.named,
      runs: latest.runs,
      share: latest.share,
    });
  }
  return out;
}

const GAUGE = { cx: 100, cy: 100, r: 80, start: 135, sweep: 270 } as const;
const point = (deg: number) => {
  const rad = (deg * Math.PI) / 180;
  return `${(GAUGE.cx + GAUGE.r * Math.cos(rad)).toFixed(2)} ${(GAUGE.cy + GAUGE.r * Math.sin(rad)).toFixed(2)}`;
};
const arc = (degrees: number) =>
  `M ${point(GAUGE.start)} A ${GAUGE.r} ${GAUGE.r} 0 ${degrees > 180 ? 1 : 0} 1 ${point(GAUGE.start + degrees)}`;

export interface GaugeGeometry {
  /** SVG path of the full 270 degree track. */
  track: string;
  /** SVG path of the filled part; empty at a score of 0. */
  value: string;
  degrees: number;
}

/** Arc paths for a 270 degree gauge in a 200x200 box. Pure geometry: no colour, no judgement. */
export function gaugeGeometry(total: number): GaugeGeometry {
  const t = Number.isFinite(total) ? Math.max(0, Math.min(100, total)) : 0;
  const degrees = Math.round((t / 100) * GAUGE.sweep * 100) / 100;
  return { track: arc(GAUGE.sweep), value: degrees === 0 ? "" : arc(degrees), degrees };
}

/** Download name for the PDF. The date is validated so it can never inject header text. */
export function reportFileName(date: string): string {
  if (!isIsoDate(date)) throw new RangeError(`Invalid report date: ${date}`);
  return `business-ai-visibility-${date}.pdf`;
}

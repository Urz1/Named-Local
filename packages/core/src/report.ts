import {
  type CheckKind,
  REPORT_CAPTION_MAX,
  REPORT_EVIDENCE_MAX,
  REPORT_GAPS_MAX,
  TASKS,
  type Tool,
} from "./constants";
import { toIsoDate } from "./dates";
import { sharePercent, tallyRuns } from "./scoring";
import { type Competitor, topCompetitors } from "./who";

export interface ReportResultCell {
  q: number;
  tool: Tool;
  named: number;
  runs: number;
  who?: string | null;
}

export interface ReportCheckSource {
  kind: CheckKind;
  /** YYYY-MM-DD */
  date: string;
  ai: number;
  gbp: number;
  revs: number;
  listings: number;
  website: number;
  total: number;
  results: readonly ReportResultCell[];
}

/** A screenshot the owner marked "show in client report". The storage key is deliberately absent. */
export interface PublicEvidence {
  id: number;
  q: number | null;
  tool: Tool | null;
  caption: string;
  contentType: string;
}

/** `PublicEvidence` plus the signed, expiring address the API adds when it answers a request. */
export interface SignedEvidence extends PublicEvidence {
  url: string;
  /** Epoch ms after which `url` stops working. */
  expiresAt: number;
}

export interface ReportContent {
  summary: string;
  gaps: readonly string[];
  next: string;
}

/**
 * Everything the builder may read. Deliberately has no contact, email, phone, website,
 * notes, money or evidence fields, so none of them can reach a client.
 */
export interface ReportSource {
  business: string;
  city: string | null;
  /** Content of the current published version, or null if no report is published. */
  report: ReportContent | null;
  publishedAt: number | null;
  checks: readonly ReportCheckSource[];
  tasks: readonly { key: string; done: boolean }[];
  /** Only evidence the owner marked for the report. Optional so older callers keep working. */
  evidence?: readonly (PublicEvidence & { r2Key?: never })[];
}

export interface ScoreSummary {
  kind: CheckKind;
  date: string;
  ai: number;
  gbp: number;
  revs: number;
  listings: number;
  website: number;
  total: number;
  named: number;
  runs: number;
  /** Whole percent of runs that named the business; null when no runs were recorded. */
  share: number | null;
}

export interface PublicReport {
  business: string;
  city: string;
  date: string;
  summary: string;
  gaps: string[];
  next: string;
  score: ScoreSummary | null;
  baseline: ScoreSummary | null;
  current: ScoreSummary | null;
  checks: ScoreSummary[];
  done: string[];
  competitors: Competitor[];
  evidence: PublicEvidence[];
}

/** Client-safe copy of report content: trimmed and capped. */
export function cleanReport(report: ReportContent | null): ReportContent | null {
  if (!report) return null;
  return {
    summary: report.summary ?? "",
    gaps: (Array.isArray(report.gaps) ? report.gaps : []).slice(0, REPORT_GAPS_MAX),
    next: report.next ?? "",
  };
}

export function summariseCheck(c: ReportCheckSource): ScoreSummary {
  const { named, runs } = tallyRuns(c.results);
  return {
    kind: c.kind,
    date: c.date,
    ai: c.ai,
    gbp: c.gbp,
    revs: c.revs,
    listings: c.listings,
    website: c.website,
    total: c.total,
    named,
    runs,
    share: sharePercent(named, runs),
  };
}

/** Images only, capped, captions trimmed. Anything else the source carried is dropped. */
export function cleanEvidence(items: ReportSource["evidence"]): PublicEvidence[] {
  return (items ?? [])
    .filter((e) => e.contentType.startsWith("image/"))
    .slice(0, REPORT_EVIDENCE_MAX)
    .map((e) => ({
      id: e.id,
      q: e.q,
      tool: e.tool,
      caption: (e.caption ?? "").trim().slice(0, REPORT_CAPTION_MAX),
      contentType: e.contentType,
    }));
}

/** Builds the client-facing report, or null when nothing is published. */
export function buildPublicReport(src: ReportSource): PublicReport | null {
  const rep = cleanReport(src.report);
  if (!rep) return null;

  const summaries = src.checks.map(summariseCheck);
  const latestCheck = src.checks[src.checks.length - 1];
  const latest = summaries[summaries.length - 1] ?? null;
  const baseline = summaries.find((c) => c.kind === "baseline") ?? summaries[0] ?? null;
  const doneKeys = new Set(src.tasks.filter((t) => t.done).map((t) => t.key));

  return {
    business: src.business,
    city: src.city ?? "",
    date: src.publishedAt != null ? toIsoDate(src.publishedAt) : (latestCheck?.date ?? ""),
    summary: rep.summary,
    gaps: [...rep.gaps],
    next: rep.next,
    score: latest,
    baseline,
    current: latest,
    checks: summaries,
    done: TASKS.filter((t) => doneKeys.has(t.key)).map((t) => t.label),
    competitors: latestCheck ? topCompetitors(latestCheck.results, src.business) : [],
    evidence: cleanEvidence(src.evidence),
  };
}

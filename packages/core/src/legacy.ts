import { z } from "zod";
import {
  CHECK_KINDS,
  type CheckKind,
  MAX_RUNS_PER_CELL,
  PLANS,
  type PlanKey,
  QUESTION_COUNT,
  STATUSES,
  type Status,
  TASK_KEYS,
  TOOLS,
} from "./constants";
import { isIsoDate, parseLegacyTime } from "./dates";
import { dollarsToCents } from "./money";
import type { CheckInput } from "./schemas";
import { clamp, scoreCheck } from "./scoring";

/** Shape of the old `GET /api/admin/export` file (version 1). Lenient on purpose. */
const nullableStr = z.string().nullish();
const num = z.coerce.number().nullish();

const legacyResult = z.object({
  q: z.coerce.number(),
  tool: z.string(),
  named: num,
  runs: num,
  who: nullableStr,
  sources: nullableStr,
});
const legacyCheck = z.object({
  kind: z.string(),
  date: nullableStr,
  gbp: num,
  revs: num,
  listings: num,
  website: num,
  notes: nullableStr,
  ai: num,
  total: num,
  created_at: nullableStr,
  results: z.array(legacyResult).default([]),
});
const legacyLead = z.object({
  id: z.number().optional(),
  business: z.string(),
  contact: nullableStr,
  email: nullableStr,
  phone: nullableStr,
  website: nullableStr,
  city: nullableStr,
  rating: num,
  reviews: num,
  source: nullableStr,
  status: nullableStr,
  notes: nullableStr,
  plan: nullableStr,
  amount: num,
  paid: z.coerce.number().nullish(),
  mgmt: num,
  pay_date: nullableStr,
  report: z
    .object({
      summary: nullableStr,
      gaps: z.array(z.string()).nullish(),
      next: nullableStr,
    })
    .nullish(),
  token: nullableStr,
  report_at: nullableStr,
  created_at: nullableStr,
  updated_at: nullableStr,
});

export const legacyExportSchema = z.object({
  exported_at: z.string().optional(),
  app: z.literal("Named Local"),
  version: z.literal(1),
  leads: z.array(
    z.object({
      lead: legacyLead,
      checks: z.array(legacyCheck).default([]),
      tasks: z.array(z.object({ key: z.string(), done: z.coerce.number().nullish() })).default([]),
    }),
  ),
});
export type LegacyExport = z.infer<typeof legacyExportSchema>;

export interface ImportedCheck extends CheckInput {
  createdAt: number;
}

export interface ImportedLead {
  legacyId: number | null;
  lead: {
    business: string;
    contact: string | null;
    email: string | null;
    phone: string | null;
    website: string | null;
    city: string | null;
    rating: number | null;
    reviews: number | null;
    source: string;
    status: Status;
    notes: string | null;
    plan: PlanKey | null;
    amountCents: number;
    paid: boolean;
    mgmtCents: number;
    payDate: string | null;
    createdAt: number;
    updatedAt: number;
  };
  checks: ImportedCheck[];
  tasks: { key: (typeof TASK_KEYS)[number]; done: boolean }[];
  report: {
    summary: string;
    gaps: string[];
    next: string;
    publishedAt: number;
    /** Only present when the caller asked to keep the legacy (weak) token. */
    legacyToken: string | null;
  } | null;
}

export interface ImportPlan {
  leads: ImportedLead[];
  warnings: string[];
}

function textOrNull(v: string | null | undefined, max: number): string | null {
  const t = (v ?? "").trim().slice(0, max);
  return t === "" ? null : t;
}

/**
 * Pure conversion of an old export into the new domain shapes.
 * Money goes dollars -> integer cents; timestamps go ISO strings -> epoch ms;
 * AI / total scores are recomputed with scoreCheck and mismatches are reported as warnings.
 */
export function convertLegacyExport(
  raw: unknown,
  opts: { now: number; keepLegacyTokens?: boolean },
): ImportPlan {
  const data = legacyExportSchema.parse(raw);
  const warnings: string[] = [];
  const leads: ImportedLead[] = [];

  for (const entry of data.leads) {
    const l = entry.lead;
    const label = `lead ${l.id ?? "?"} (${l.business})`;
    const created = parseLegacyTime(l.created_at) ?? opts.now;
    const updated = parseLegacyTime(l.updated_at) ?? created;

    let status: Status = "new";
    if (l.status && (STATUSES as readonly string[]).includes(l.status)) status = l.status as Status;
    else if (l.status) warnings.push(`${label}: unknown status "${l.status}" -> new`);

    let plan: PlanKey | null = null;
    if (l.plan) {
      if (Object.hasOwn(PLANS, l.plan)) plan = l.plan as PlanKey;
      else warnings.push(`${label}: unknown plan "${l.plan}" -> none`);
    }

    const payDate = l.pay_date && isIsoDate(l.pay_date) ? l.pay_date : null;
    if (l.pay_date && !payDate)
      warnings.push(`${label}: pay_date "${l.pay_date}" is not YYYY-MM-DD -> dropped`);

    const checks: ImportedCheck[] = [];
    for (const c of entry.checks) {
      if (!(CHECK_KINDS as readonly string[]).includes(c.kind)) {
        warnings.push(`${label}: unknown check kind "${c.kind}" skipped`);
        continue;
      }
      const date = c.date && isIsoDate(c.date) ? c.date : null;
      if (!date) {
        warnings.push(`${label}: check "${c.kind}" has no valid date, skipped`);
        continue;
      }
      const seen = new Set<string>();
      const results: CheckInput["results"] = [];
      for (const r of c.results) {
        const runs = clamp(r.runs, 0, MAX_RUNS_PER_CELL);
        const tool = r.tool as (typeof TOOLS)[number];
        if (
          !(TOOLS as readonly string[]).includes(tool) ||
          r.q < 1 ||
          r.q > QUESTION_COUNT ||
          runs < 1
        )
          continue;
        const key = `${r.q}:${tool}`;
        if (seen.has(key)) {
          warnings.push(`${label}: duplicate result ${key} skipped`);
          continue;
        }
        seen.add(key);
        results.push({
          q: r.q,
          tool,
          runs,
          named: clamp(r.named, 0, runs),
          who: textOrNull(r.who, 400),
          sources: textOrNull(r.sources, 400),
        });
      }
      const sc = scoreCheck(results, c);
      if (c.total != null && Number(c.total) !== sc.total) {
        warnings.push(`${label}: ${c.kind} total was ${c.total}, recomputed ${sc.total}`);
      }
      checks.push({
        kind: c.kind as CheckKind,
        date,
        results,
        gbp: sc.gbp,
        revs: sc.revs,
        listings: sc.listings,
        website: sc.website,
        notes: textOrNull(c.notes, 2000),
        createdAt: parseLegacyTime(c.created_at) ?? created,
      });
    }

    const tasks = entry.tasks
      .filter((t) => (TASK_KEYS as readonly string[]).includes(t.key))
      .map((t) => ({ key: t.key as (typeof TASK_KEYS)[number], done: !!t.done }));

    let report: ImportedLead["report"] = null;
    if (l.report && (l.report.summary ?? "").trim() !== "") {
      report = {
        summary: (l.report.summary ?? "").trim().slice(0, 2000),
        gaps: (l.report.gaps ?? [])
          .map((g) => g.trim().slice(0, 300))
          .filter(Boolean)
          .slice(0, 8),
        next: (l.report.next ?? "").trim().slice(0, 1000),
        publishedAt: parseLegacyTime(l.report_at) ?? updated,
        legacyToken: opts.keepLegacyTokens && l.token ? l.token : null,
      };
    }

    leads.push({
      legacyId: l.id ?? null,
      lead: {
        business: l.business.trim().slice(0, 120),
        contact: textOrNull(l.contact, 120),
        email: textOrNull(l.email, 160),
        phone: textOrNull(l.phone, 60),
        website: textOrNull(l.website, 200),
        city: textOrNull(l.city, 100),
        rating:
          l.rating == null || !Number.isFinite(l.rating)
            ? null
            : Math.max(0, Math.min(5, l.rating)),
        reviews:
          l.reviews == null || !Number.isFinite(l.reviews) ? null : clamp(l.reviews, 0, 100_000),
        source: textOrNull(l.source, 40) ?? "manual",
        status,
        notes: textOrNull(l.notes, 4000),
        plan,
        amountCents: dollarsToCents(l.amount),
        paid: !!l.paid,
        mgmtCents: dollarsToCents(l.mgmt),
        payDate,
        createdAt: created,
        updatedAt: updated,
      },
      checks,
      tasks,
      report,
    });
  }
  return { leads, warnings };
}

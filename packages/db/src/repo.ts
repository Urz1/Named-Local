/**
 * Domain functions: the only place that reads/writes domain tables.
 * Callers (API, seed, importer) pass already-validated input (Zod at the boundary) and an explicit
 * timestamp `at` so everything is deterministic and testable. No string-built SQL.
 *
 * D1 notes: no interactive transactions (use batch); max 100 bound parameters per statement,
 * so multi-row inserts are chunked.
 */
import {
  type AdminLeadCreate,
  type AdminLeadPatch,
  buildPublicReport,
  type CallInput,
  type CheckInput,
  type CheckKind,
  type CheckWithResults,
  generateReportToken,
  type Lead,
  type PlanKey,
  type PublicReport,
  type ReportInput,
  type ResultCellInput,
  type Status,
  scoreCheck,
  TASKS,
  type TaskKey,
  tallyRuns,
} from "@named-local/core";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, max, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type * as schemaNs from "./schema";
import {
  auditLog,
  calls,
  checks,
  evidence,
  leads,
  reportDrafts,
  reportGaps,
  reports,
  reportVersions,
  results,
  tasks,
} from "./schema";

export type Db = DrizzleD1Database<typeof schemaNs>;

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = "NotFoundError";
  }
}

/** The request is valid but clashes with existing data (maps to HTTP 409). */
export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

/** D1 allows 100 bound parameters per statement. */
const MAX_PARAMS = 100;
export function chunk<T>(rows: readonly T[], columns: number): T[][] {
  const size = Math.max(1, Math.floor(MAX_PARAMS / columns) - 1);
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

type LeadRow = typeof leads.$inferSelect;
const toLead = (r: LeadRow): Lead => ({
  id: r.id,
  business: r.business,
  contact: r.contact,
  email: r.email,
  phone: r.phone,
  website: r.website,
  city: r.city,
  trade: r.trade,
  rating: r.rating,
  reviews: r.reviews,
  source: r.source,
  status: r.status,
  notes: r.notes,
  plan: r.plan,
  amountCents: r.amountCents,
  paid: r.paid,
  mgmtCents: r.mgmtCents,
  payDate: r.payDate,
  isDemo: r.isDemo,
  deletedAt: r.deletedAt,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

// ---------------------------------------------------------------- audit

export async function audit(
  db: Db,
  entry: {
    at: number;
    actor: string;
    action: string;
    entity: string;
    entityId?: string | number;
    meta?: unknown;
  },
): Promise<void> {
  await db.insert(auditLog).values({
    at: entry.at,
    actor: entry.actor,
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId === undefined ? null : String(entry.entityId),
    meta: entry.meta === undefined ? null : JSON.stringify(entry.meta),
  });
}

// ---------------------------------------------------------------- leads

export interface NewLead extends AdminLeadCreate {
  status?: Status;
  plan?: PlanKey | null;
  amountCents?: number;
  paid?: boolean;
  mgmtCents?: number;
  payDate?: string | null;
  isDemo?: boolean;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  clickIdKind?: string | null;
  landingPath?: string | null;
  referrerHost?: string | null;
  marketingOptOut?: boolean;
}

export async function createLead(db: Db, input: NewLead, at: number): Promise<Lead> {
  const [row] = await db
    .insert(leads)
    .values({
      business: input.business,
      contact: input.contact,
      email: input.email,
      phone: input.phone,
      website: input.website,
      city: input.city,
      trade: input.trade ?? "general",
      rating: input.rating,
      reviews: input.reviews,
      notes: input.notes,
      source: input.source,
      status: input.status ?? "new",
      plan: input.plan ?? null,
      amountCents: input.amountCents ?? 0,
      paid: input.paid ?? false,
      mgmtCents: input.mgmtCents ?? 0,
      payDate: input.payDate ?? null,
      isDemo: input.isDemo ?? false,
      utmSource: input.utmSource ?? null,
      utmMedium: input.utmMedium ?? null,
      utmCampaign: input.utmCampaign ?? null,
      utmContent: input.utmContent ?? null,
      utmTerm: input.utmTerm ?? null,
      clickIdKind: input.clickIdKind ?? null,
      landingPath: input.landingPath ?? null,
      referrerHost: input.referrerHost ?? null,
      marketingOptOut: input.marketingOptOut ?? false,
      createdAt: at,
      updatedAt: at,
    })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return toLead(row);
}

export async function getLead(
  db: Db,
  id: number,
  opts: { includeDeleted?: boolean } = {},
): Promise<Lead | null> {
  const [row] = await db
    .select()
    .from(leads)
    .where(opts.includeDeleted ? eq(leads.id, id) : and(eq(leads.id, id), isNull(leads.deletedAt)));
  return row ? toLead(row) : null;
}

export async function listLeads(
  db: Db,
  opts: { includeDeleted?: boolean; onlyDeleted?: boolean } = {},
): Promise<Lead[]> {
  const where = opts.onlyDeleted
    ? isNotNull(leads.deletedAt)
    : opts.includeDeleted
      ? undefined
      : isNull(leads.deletedAt);
  const rows = await db.select().from(leads).where(where).orderBy(desc(leads.id));
  return rows.map(toLead);
}

export async function updateLead(
  db: Db,
  id: number,
  patch: AdminLeadPatch,
  at: number,
): Promise<Lead> {
  // Drop undefined keys so partial patches never null a column by accident.
  const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  const [row] = await db
    .update(leads)
    .set({ ...set, updatedAt: at })
    .where(and(eq(leads.id, id), isNull(leads.deletedAt)))
    .returning();
  if (!row) throw new NotFoundError("Lead");
  return toLead(row);
}

/** Importer only: pin timestamps to the legacy values after child rows were written. */
export async function setLeadTimestamps(
  db: Db,
  id: number,
  t: { createdAt: number; updatedAt: number },
): Promise<void> {
  await db.update(leads).set(t).where(eq(leads.id, id));
}

export async function softDeleteLead(db: Db, id: number, at: number): Promise<void> {
  const rows = await db
    .update(leads)
    .set({ deletedAt: at, updatedAt: at })
    .where(and(eq(leads.id, id), isNull(leads.deletedAt)))
    .returning({ id: leads.id });
  if (rows.length === 0) throw new NotFoundError("Lead");
}

export async function restoreLead(db: Db, id: number, at: number): Promise<void> {
  const rows = await db
    .update(leads)
    .set({ deletedAt: null, updatedAt: at })
    .where(and(eq(leads.id, id), isNotNull(leads.deletedAt)))
    .returning({ id: leads.id });
  if (rows.length === 0) throw new NotFoundError("Deleted lead");
}

export interface PurgeResult {
  leads: number;
  /** R2 object keys that belonged to the purged leads. The caller must delete them from R2. */
  r2Keys: string[];
}

/** Hard-deletes soft-deleted leads whose deletion is older than `olderThanMs`. Children cascade. */
export async function purgeDeletedLeads(
  db: Db,
  opts: { now: number; olderThanMs: number },
): Promise<PurgeResult> {
  const cutoff = opts.now - opts.olderThanMs;
  const doomed = await db
    .select({ id: leads.id })
    .from(leads)
    .where(and(isNotNull(leads.deletedAt), lt(leads.deletedAt, cutoff)));
  return hardDeleteLeads(
    db,
    doomed.map((d) => d.id),
  );
}

async function hardDeleteLeads(db: Db, ids: number[]): Promise<PurgeResult> {
  if (ids.length === 0) return { leads: 0, r2Keys: [] };
  const r2Keys: string[] = [];
  for (const part of chunk(ids, 1)) {
    const keys = await db
      .select({ k: evidence.r2Key })
      .from(evidence)
      .where(inArray(evidence.leadId, part));
    r2Keys.push(...keys.map((k) => k.k));
    await db.delete(leads).where(inArray(leads.id, part)); // FKs cascade to every child table
  }
  return { leads: ids.length, r2Keys };
}

/** Deletes every lead flagged `is_demo` (never matches on name). */
export async function wipeDemo(db: Db): Promise<PurgeResult> {
  const rows = await db.select({ id: leads.id }).from(leads).where(eq(leads.isDemo, true));
  return hardDeleteLeads(
    db,
    rows.map((r) => r.id),
  );
}

export async function countLeads(db: Db, opts: { demo?: boolean } = {}): Promise<number> {
  const where = opts.demo === undefined ? undefined : eq(leads.isDemo, opts.demo);
  return (await db.select({ id: leads.id }).from(leads).where(where)).length;
}

// ---------------------------------------------------------------- checks

type CheckRow = typeof checks.$inferSelect;
type ResultRow = typeof results.$inferSelect;

function toCheck(c: CheckRow, rs: ResultRow[]): CheckWithResults {
  const t = tallyRuns(rs);
  return { ...c, notes: c.notes, results: rs, named: t.named, runs: t.runs };
}

/**
 * Scores and stores a check. Score parts are computed here, never trusted from the caller.
 * D1 has no interactive transactions, so if writing results fails the check row is removed again.
 */
export async function addCheck(
  db: Db,
  leadId: number,
  input: CheckInput,
  at: number,
): Promise<{ check: CheckWithResults; score: ReturnType<typeof scoreCheck> }> {
  const lead = await getLead(db, leadId);
  if (!lead) throw new NotFoundError("Lead");
  const score = scoreCheck(input.results, input);

  const [row] = await db
    .insert(checks)
    .values({
      leadId,
      kind: input.kind,
      date: input.date,
      gbp: score.gbp,
      revs: score.revs,
      listings: score.listings,
      website: score.website,
      ai: score.ai,
      total: score.total,
      notes: input.notes,
      createdAt: at,
    })
    .returning();
  if (!row) throw new Error("insert returned no row");

  try {
    const values = input.results.map((r) => ({
      checkId: row.id,
      q: r.q,
      tool: r.tool,
      named: r.named,
      runs: r.runs,
      who: r.who,
      sources: r.sources,
    }));
    const parts = chunk(values, 7);
    const [first, ...rest] = parts.map((p) => db.insert(results).values(p));
    if (first) await db.batch([first, ...rest]);
  } catch (e) {
    await db.delete(checks).where(eq(checks.id, row.id));
    throw e;
  }

  const nextStatus: Status | null =
    (lead.status === "new" || lead.status === "checking") && input.kind === "baseline"
      ? "checked"
      : null;
  await db
    .update(leads)
    .set({ updatedAt: at, ...(nextStatus ? { status: nextStatus } : {}) })
    .where(eq(leads.id, leadId));

  const rs = await db
    .select()
    .from(results)
    .where(eq(results.checkId, row.id))
    .orderBy(asc(results.q), asc(results.tool));
  return { check: toCheck(row, rs), score };
}

export async function deleteCheck(db: Db, checkId: number): Promise<void> {
  const rows = await db.delete(checks).where(eq(checks.id, checkId)).returning({ id: checks.id });
  if (rows.length === 0) throw new NotFoundError("Check");
}

export async function listChecks(db: Db, leadId: number): Promise<CheckWithResults[]> {
  const cs = await db
    .select()
    .from(checks)
    .where(eq(checks.leadId, leadId))
    .orderBy(asc(checks.id));
  if (cs.length === 0) return [];
  const rs = await db
    .select()
    .from(results)
    .where(
      inArray(
        results.checkId,
        cs.map((c) => c.id),
      ),
    )
    .orderBy(asc(results.q), asc(results.tool));
  return cs.map((c) =>
    toCheck(
      c,
      rs.filter((r) => r.checkId === c.id),
    ),
  );
}

// ---------------------------------------------------------------- tasks

export async function setTask(
  db: Db,
  leadId: number,
  key: TaskKey,
  done: boolean,
  at: number,
): Promise<void> {
  const lead = await getLead(db, leadId);
  if (!lead) throw new NotFoundError("Lead");
  await db
    .insert(tasks)
    .values({ leadId, key, done, doneAt: done ? at : null })
    .onConflictDoUpdate({
      target: [tasks.leadId, tasks.key],
      set: { done, doneAt: done ? at : null },
    });
}

export async function listTasks(
  db: Db,
  leadId: number,
): Promise<{ key: TaskKey; label: string; done: boolean }[]> {
  const rows = await db.select().from(tasks).where(eq(tasks.leadId, leadId));
  const done = new Map(rows.map((r) => [r.key, r.done]));
  return TASKS.map((t) => ({ key: t.key, label: t.label, done: done.get(t.key) ?? false }));
}

// ---------------------------------------------------------------- reports

export interface CurrentReport {
  token: string;
  /** false once unpublished: the public link answers 404 until the report is published again. */
  published: boolean;
  version: number;
  summary: string;
  gaps: string[];
  next: string;
  publishedAt: number;
  /** First time the client opened the current link, or null. */
  firstViewedAt: number | null;
}

/**
 * Publishes a new version of the lead's report. The token is created once and never changes,
 * so the link already sent to the client keeps working.
 */
export async function publishReport(
  db: Db,
  leadId: number,
  input: ReportInput,
  at: number,
  opts: { token?: string } = {},
): Promise<{ token: string; version: number }> {
  const lead = await getLead(db, leadId);
  if (!lead) throw new NotFoundError("Lead");

  let [report] = await db.select().from(reports).where(eq(reports.leadId, leadId));
  if (!report) {
    [report] = await db
      .insert(reports)
      .values({ leadId, token: opts.token ?? generateReportToken(), createdAt: at })
      .returning();
  }
  if (!report) throw new Error("insert returned no row");
  if (!report.published) {
    await db.update(reports).set({ published: true }).where(eq(reports.id, report.id));
  }

  const [m] = await db
    .select({ v: max(reportVersions.version) })
    .from(reportVersions)
    .where(eq(reportVersions.reportId, report.id));
  const version = (m?.v ?? 0) + 1;
  const [ver] = await db
    .insert(reportVersions)
    .values({
      reportId: report.id,
      version,
      summary: input.summary,
      next: input.next,
      publishedAt: at,
    })
    .returning();
  if (!ver) throw new Error("insert returned no row");

  if (input.gaps.length > 0) {
    try {
      await db
        .insert(reportGaps)
        .values(input.gaps.map((text, position) => ({ versionId: ver.id, position, text })));
    } catch (e) {
      await db.delete(reportVersions).where(eq(reportVersions.id, ver.id));
      throw e;
    }
  }
  await db.update(leads).set({ updatedAt: at }).where(eq(leads.id, leadId));
  return { token: report.token, version };
}

export async function getCurrentReport(db: Db, leadId: number): Promise<CurrentReport | null> {
  const [report] = await db.select().from(reports).where(eq(reports.leadId, leadId));
  if (!report) return null;
  const [ver] = await db
    .select()
    .from(reportVersions)
    .where(eq(reportVersions.reportId, report.id))
    .orderBy(desc(reportVersions.version))
    .limit(1);
  if (!ver) return null;
  const gaps = await db
    .select()
    .from(reportGaps)
    .where(eq(reportGaps.versionId, ver.id))
    .orderBy(asc(reportGaps.position));
  return {
    token: report.token,
    published: report.published,
    version: ver.version,
    summary: ver.summary,
    gaps: gaps.map((g) => g.text),
    next: ver.next,
    publishedAt: ver.publishedAt,
    firstViewedAt: report.firstViewedAt,
  };
}

export interface LeadFull {
  lead: Lead;
  checks: CheckWithResults[];
  tasks: { key: TaskKey; label: string; done: boolean }[];
  report: CurrentReport | null;
}

export async function getLeadFull(db: Db, id: number): Promise<LeadFull | null> {
  const lead = await getLead(db, id);
  if (!lead) return null;
  const [cs, ts, report] = await Promise.all([
    listChecks(db, id),
    listTasks(db, id),
    getCurrentReport(db, id),
  ]);
  return { lead, checks: cs, tasks: ts, report };
}

/** Published report row for a token, or null (unknown, unpublished, soft-deleted lead, mismatch). */
async function findPublishedReport(
  db: Db,
  token: string,
  matches?: (stored: string, presented: string) => boolean,
): Promise<{ id: number; leadId: number; token: string } | null> {
  const [report] = await db.select().from(reports).where(eq(reports.token, token));
  if (!report) return null;
  if (matches && !matches(report.token, token)) return null;
  if (!report.published) return null;
  if (!(await getLead(db, report.leadId))) return null;
  return { id: report.id, leadId: report.leadId, token: report.token };
}

export type TokenMatcher = { matches?: (stored: string, presented: string) => boolean };

/** Client-safe report by token. Soft-deleted leads and unpublished reports return null. */
export async function getPublicReportByToken(
  db: Db,
  token: string,
  opts: TokenMatcher = {},
): Promise<PublicReport | null> {
  const report = await findPublishedReport(db, token, opts.matches);
  if (!report) return null;
  const full = await getLeadFull(db, report.leadId);
  if (!full?.report) return null;
  const shown = await db
    .select()
    .from(evidence)
    .where(and(eq(evidence.leadId, report.leadId), eq(evidence.inReport, true)))
    .orderBy(asc(sql`coalesce(${evidence.q}, 999)`), asc(evidence.id));
  return buildPublicReport({
    business: full.lead.business,
    city: full.lead.city,
    report: { summary: full.report.summary, gaps: full.report.gaps, next: full.report.next },
    publishedAt: full.report.publishedAt,
    checks: full.checks.map((c) => ({
      kind: c.kind as CheckKind,
      date: c.date,
      ai: c.ai,
      gbp: c.gbp,
      revs: c.revs,
      listings: c.listings,
      website: c.website,
      total: c.total,
      results: c.results,
    })),
    tasks: full.tasks,
    // Explicit field list: the storage key never leaves this function.
    evidence: shown.map((e) => ({
      id: e.id,
      q: e.q,
      tool: e.tool,
      caption: e.caption ?? "",
      contentType: e.contentType,
    })),
  });
}

/**
 * The stored object behind one screenshot of a published report, or null. Allowed only when the
 * token is live AND the owner marked this exact file for the report AND it is an image.
 */
export async function getPublicEvidenceFile(
  db: Db,
  token: string,
  evidenceId: number,
  opts: TokenMatcher = {},
): Promise<{ r2Key: string; contentType: string } | null> {
  const report = await findPublishedReport(db, token, opts.matches);
  if (!report) return null;
  const [row] = await db
    .select({ r2Key: evidence.r2Key, contentType: evidence.contentType })
    .from(evidence)
    .where(
      and(
        eq(evidence.id, evidenceId),
        eq(evidence.leadId, report.leadId),
        eq(evidence.inReport, true),
      ),
    );
  if (!row?.contentType.startsWith("image/")) return null;
  return row;
}

/**
 * Receipt: remembers the FIRST time the client opened the current link. One timestamp, nothing
 * else (no count, no IP, no user agent). Returns true only for the call that set it.
 */
export async function markReportViewed(
  db: Db,
  token: string,
  at: number,
  opts: TokenMatcher = {},
): Promise<boolean> {
  const report = await findPublishedReport(db, token, opts.matches);
  if (!report) return false;
  const rows = await db
    .update(reports)
    .set({ firstViewedAt: at })
    .where(and(eq(reports.id, report.id), isNull(reports.firstViewedAt)))
    .returning({ id: reports.id });
  return rows.length > 0;
}

// ---------------------------------------------------------------- evidence

export async function addEvidence(
  db: Db,
  input: {
    leadId: number;
    checkId?: number | null;
    r2Key: string;
    contentType: string;
    sizeBytes: number;
    q?: number | null;
    tool?: (typeof evidence.$inferInsert)["tool"];
    caption?: string | null;
  },
  at: number,
): Promise<number> {
  const [row] = await db
    .insert(evidence)
    .values({
      leadId: input.leadId,
      checkId: input.checkId ?? null,
      r2Key: input.r2Key,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
      q: input.q ?? null,
      tool: input.tool ?? null,
      caption: input.caption ?? null,
      createdAt: at,
    })
    .returning({ id: evidence.id });
  if (!row) throw new Error("insert returned no row");
  return row.id;
}

// ---------------------------------------------------------------- report drafts / lifecycle

export interface ReportDraft {
  summary: string;
  gaps: string[];
  next: string;
  updatedAt: number;
}

export async function saveReportDraft(
  db: Db,
  leadId: number,
  input: ReportInput,
  at: number,
): Promise<ReportDraft> {
  const lead = await getLead(db, leadId);
  if (!lead) throw new NotFoundError("Lead");
  const values = {
    summary: input.summary,
    next: input.next,
    gaps: JSON.stringify(input.gaps),
    updatedAt: at,
  };
  await db
    .insert(reportDrafts)
    .values({ leadId, ...values })
    .onConflictDoUpdate({ target: reportDrafts.leadId, set: values });
  return { summary: input.summary, gaps: input.gaps, next: input.next, updatedAt: at };
}

export async function getReportDraft(db: Db, leadId: number): Promise<ReportDraft | null> {
  const [row] = await db.select().from(reportDrafts).where(eq(reportDrafts.leadId, leadId));
  if (!row) return null;
  let gaps: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.gaps);
    if (Array.isArray(parsed)) gaps = parsed.filter((g): g is string => typeof g === "string");
  } catch {
    gaps = [];
  }
  return { summary: row.summary, gaps, next: row.next, updatedAt: row.updatedAt };
}

/** Takes the public link down without losing versions or the token. */
export async function unpublishReport(db: Db, leadId: number, at: number): Promise<void> {
  const lead = await getLead(db, leadId);
  if (!lead) throw new NotFoundError("Lead");
  const rows = await db
    .update(reports)
    .set({ published: false })
    .where(eq(reports.leadId, leadId))
    .returning({ id: reports.id });
  if (rows.length === 0) throw new NotFoundError("Report");
  await db.update(leads).set({ updatedAt: at }).where(eq(leads.id, leadId));
}

/** Issues a new token; the previous link stops resolving immediately. */
export async function rotateReportToken(
  db: Db,
  leadId: number,
  at: number,
  token: string = generateReportToken(),
): Promise<string> {
  const lead = await getLead(db, leadId);
  if (!lead) throw new NotFoundError("Lead");
  const rows = await db
    .update(reports)
    .set({ token, tokenRotatedAt: at, firstViewedAt: null })
    .where(eq(reports.leadId, leadId))
    .returning({ id: reports.id });
  if (rows.length === 0) throw new NotFoundError("Report");
  await db.update(leads).set({ updatedAt: at }).where(eq(leads.id, leadId));
  return token;
}

// ---------------------------------------------------------------- checks: edit + bulk results

export async function getCheck(db: Db, checkId: number): Promise<CheckWithResults | null> {
  const [c] = await db.select().from(checks).where(eq(checks.id, checkId));
  if (!c) return null;
  const rs = await db
    .select()
    .from(results)
    .where(eq(results.checkId, checkId))
    .orderBy(asc(results.q), asc(results.tool));
  return toCheck(c, rs);
}

/** Replaces a check's header, manual scores and result cells in one atomic D1 batch. */
export async function updateCheck(
  db: Db,
  checkId: number,
  input: CheckInput,
  at: number,
): Promise<{ check: CheckWithResults; score: ReturnType<typeof scoreCheck> }> {
  const existing = await getCheck(db, checkId);
  if (!existing) throw new NotFoundError("Check");
  const score = scoreCheck(input.results, input);
  const values = input.results.map((r) => ({
    checkId,
    q: r.q,
    tool: r.tool,
    named: r.named,
    runs: r.runs,
    who: r.who,
    sources: r.sources,
  }));
  const [first, ...rest] = chunk(values, 7).map((p) => db.insert(results).values(p));
  await db.batch([
    db
      .update(checks)
      .set({
        kind: input.kind,
        date: input.date,
        gbp: score.gbp,
        revs: score.revs,
        listings: score.listings,
        website: score.website,
        ai: score.ai,
        total: score.total,
        notes: input.notes,
      })
      .where(eq(checks.id, checkId)),
    db.delete(results).where(eq(results.checkId, checkId)),
    ...(first ? [first, ...rest] : []),
    db.update(leads).set({ updatedAt: at }).where(eq(leads.id, existing.leadId)),
  ]);
  const check = await getCheck(db, checkId);
  if (!check) throw new NotFoundError("Check");
  return { check, score };
}

/**
 * Upserts result cells on (check, q, tool), then recomputes the check's AI score and total from
 * every stored cell, so the stored score can never drift from the stored results.
 */
export async function upsertResults(
  db: Db,
  checkId: number,
  cells: readonly ResultCellInput[],
  at: number,
): Promise<{ check: CheckWithResults; score: ReturnType<typeof scoreCheck> }> {
  const existing = await getCheck(db, checkId);
  if (!existing) throw new NotFoundError("Check");
  const stmts = chunk(
    cells.map((r) => ({
      checkId,
      q: r.q,
      tool: r.tool,
      named: r.named,
      runs: r.runs,
      who: r.who,
      sources: r.sources,
    })),
    7,
  ).map((part) =>
    db
      .insert(results)
      .values(part)
      .onConflictDoUpdate({
        target: [results.checkId, results.q, results.tool],
        set: {
          named: sql`excluded.named`,
          runs: sql`excluded.runs`,
          who: sql`excluded.who`,
          sources: sql`excluded.sources`,
        },
      }),
  );
  const [first, ...rest] = stmts;
  if (first) await db.batch([first, ...rest]);
  const merged = await getCheck(db, checkId);
  if (!merged) throw new NotFoundError("Check");
  const score = scoreCheck(merged.results, merged);
  await db.batch([
    db.update(checks).set({ ai: score.ai, total: score.total }).where(eq(checks.id, checkId)),
    db.update(leads).set({ updatedAt: at }).where(eq(leads.id, existing.leadId)),
  ]);
  const check = await getCheck(db, checkId);
  if (!check) throw new NotFoundError("Check");
  return { check, score };
}

// ---------------------------------------------------------------- evidence

export type EvidenceRow = typeof evidence.$inferSelect;

export async function listEvidence(db: Db, leadId: number): Promise<EvidenceRow[]> {
  return db.select().from(evidence).where(eq(evidence.leadId, leadId)).orderBy(desc(evidence.id));
}

export async function getEvidence(db: Db, id: number): Promise<EvidenceRow | null> {
  const [row] = await db.select().from(evidence).where(eq(evidence.id, id));
  return row ?? null;
}

export async function deleteEvidence(db: Db, id: number): Promise<EvidenceRow> {
  const [row] = await db.delete(evidence).where(eq(evidence.id, id)).returning();
  if (!row) throw new NotFoundError("Evidence");
  return row;
}

// ---------------------------------------------------------------- call log

export type CallRow = typeof calls.$inferSelect;

export async function addCall(
  db: Db,
  leadId: number,
  input: CallInput,
  at: number,
): Promise<CallRow> {
  const lead = await getLead(db, leadId);
  if (!lead) throw new NotFoundError("Lead");
  const [row] = await db
    .insert(calls)
    .values({
      leadId,
      outcome: input.outcome,
      notes: input.notes,
      nextFollowUp: input.nextFollowUp,
      createdAt: at,
    })
    .returning();
  if (!row) throw new Error("call insert returned no row");
  await db.update(leads).set({ updatedAt: at }).where(eq(leads.id, leadId));
  return row;
}

export async function listCalls(db: Db, leadId: number): Promise<CallRow[]> {
  return db.select().from(calls).where(eq(calls.leadId, leadId)).orderBy(desc(calls.id));
}

export async function deleteCall(db: Db, id: number): Promise<CallRow> {
  const [row] = await db.delete(calls).where(eq(calls.id, id)).returning();
  if (!row) throw new NotFoundError("Call");
  return row;
}

/** Owner edits to one evidence file: caption and whether a client may see it. */
export async function updateEvidence(
  db: Db,
  id: number,
  patch: { caption?: string | null; inReport?: boolean },
): Promise<EvidenceRow> {
  const set: Partial<typeof evidence.$inferInsert> = {};
  if (patch.caption !== undefined) set.caption = patch.caption;
  if (patch.inReport !== undefined) set.inReport = patch.inReport;
  if (Object.keys(set).length === 0) {
    const row = await getEvidence(db, id);
    if (!row) throw new NotFoundError("Evidence");
    return row;
  }
  const [row] = await db.update(evidence).set(set).where(eq(evidence.id, id)).returning();
  if (!row) throw new NotFoundError("Evidence");
  return row;
}

/**
 * Read models for the admin API: paged lead search, dashboard aggregates, audit log, backup
 * export/import. Every query is a fixed number of statements regardless of how many leads exist
 * (no per-lead loops). All values are bound parameters; `LIKE` wildcards in user text are escaped.
 */
import {
  adminLeadCreateSchema,
  type CallOutcome,
  type CheckKind,
  checkInputSchema,
  followUps,
  type Lead,
  type PlanKey,
  reportInputSchema,
  STATUSES,
  type Status,
  TASK_COUNT,
  type TaskKey,
  toIsoDate,
} from "@named-local/core";
import type { SQL } from "drizzle-orm";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
  addCheck,
  ConflictError,
  chunk,
  createLead,
  type Db,
  type NewLead,
  publishReport,
  setLeadTimestamps,
  setTask,
} from "./repo";
import {
  auditLog,
  calls,
  checks,
  leads,
  reportGaps,
  reports,
  reportVersions,
  results,
  tasks,
} from "./schema";

// ---------------------------------------------------------------- paged lead search

export const LEAD_SORTS = ["createdAt", "updatedAt", "business", "status"] as const;
export type LeadSort = (typeof LEAD_SORTS)[number];

export interface LeadQuery {
  q?: string;
  status?: Status;
  plan?: PlanKey;
  paid?: boolean;
  source?: string;
  /** "active" (default) hides soft-deleted leads, "deleted" shows only those, "all" both. */
  scope?: "active" | "deleted" | "all";
  sort?: LeadSort;
  order?: "asc" | "desc";
  page: number;
  pageSize: number;
}

/** Escapes LIKE metacharacters so user text matches literally (paired with ESCAPE '\'). */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function leadFilters(q: LeadQuery): SQL | undefined {
  const parts: (SQL | undefined)[] = [];
  const scope = q.scope ?? "active";
  if (scope === "active") parts.push(isNull(leads.deletedAt));
  if (scope === "deleted") parts.push(isNotNull(leads.deletedAt));
  if (q.status) parts.push(eq(leads.status, q.status));
  if (q.plan) parts.push(eq(leads.plan, q.plan));
  if (q.paid !== undefined) parts.push(eq(leads.paid, q.paid));
  if (q.source) parts.push(eq(leads.source, q.source));
  const term = q.q?.trim();
  if (term) {
    const pat = `%${escapeLike(term.toLowerCase())}%`;
    const cols = [
      leads.business,
      leads.contact,
      leads.email,
      leads.phone,
      leads.city,
      leads.website,
    ];
    parts.push(or(...cols.map((c) => sql`lower(coalesce(${c}, '')) like ${pat} escape '\\'`)));
  }
  return and(...parts);
}

export async function listLeadsPage(
  db: Db,
  q: LeadQuery,
): Promise<{ items: Lead[]; total: number }> {
  const where = leadFilters(q);
  const col = {
    createdAt: leads.createdAt,
    updatedAt: leads.updatedAt,
    business: leads.business,
    status: leads.status,
  }[q.sort ?? "createdAt"];
  const dir = (q.order ?? "desc") === "asc" ? asc : desc;
  const [rows, totals] = await db.batch([
    db
      .select()
      .from(leads)
      .where(where)
      .orderBy(dir(col), desc(leads.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize),
    db.select({ n: count() }).from(leads).where(where),
  ]);
  return {
    items: rows.map((r) => ({ ...r })),
    total: totals[0]?.n ?? 0,
  };
}

// ---------------------------------------------------------------- dashboard

export interface Dashboard {
  stages: Record<Status, number>;
  followups: ReturnType<typeof followUps>;
  delivery: {
    id: number;
    business: string;
    city: string | null;
    status: Status;
    tasksDone: number;
    tasksTotal: number;
    hasBaseline: boolean;
    hasDay14: boolean;
    hasDay30: boolean;
    lastCheckDate: string | null;
    lastScore: number | null;
  }[];
  revenue: {
    collectedCents: number;
    invoicedCents: number;
    pipelineCents: number;
    mrrCents: number;
    paidClients: {
      id: number;
      business: string;
      amountCents: number;
      plan: PlanKey | null;
      payDate: string | null;
      mgmtCents: number;
    }[];
  };
  /** Open leads whose latest call log entry has a follow-up date on or before today. */
  dueCalls: {
    leadId: number;
    business: string;
    city: string | null;
    phone: string | null;
    nextFollowUp: string;
    outcome: CallOutcome;
    overdue: boolean;
  }[];
  numbers: {
    totalLeads: number;
    newLeads: number;
    freeChecks: number;
    callsBooked: number;
    won: number;
    lost: number;
    collectedCents: number;
    invoicedCents: number;
    pipelineCents: number;
    mrrCents: number;
    watchClients: number;
    tasksDoneTotal: number;
    tasksTotalTotal: number;
  };
}

/** Five fixed statements in one D1 batch, whatever the number of leads. */
export async function dashboard(db: Db, nowMs: number): Promise<Dashboard> {
  const alive = isNull(leads.deletedAt);
  const today = toIsoDate(nowMs);
  const [byStatus, money, open, paidRows, deliveryRows, dueRows] = await db.batch([
    db.select({ status: leads.status, n: count() }).from(leads).where(alive).groupBy(leads.status),
    db
      .select({
        collected: sql<number>`coalesce(sum(case when ${leads.paid} = 1 then ${leads.amountCents} else 0 end), 0)`,
        invoiced: sql<number>`coalesce(sum(case when ${leads.paid} = 0 and ${leads.plan} is not null then ${leads.amountCents} else 0 end), 0)`,
        mrr: sql<number>`coalesce(sum(case when ${leads.paid} = 1 then ${leads.mgmtCents} else 0 end), 0)`,
        watch: sql<number>`coalesce(sum(case when ${leads.paid} = 1 and ${leads.mgmtCents} > 0 then 1 else 0 end), 0)`,
      })
      .from(leads)
      .where(alive),
    db
      .select({
        id: leads.id,
        business: leads.business,
        city: leads.city,
        status: leads.status,
        updatedAt: leads.updatedAt,
      })
      .from(leads)
      .where(and(alive, sql`${leads.status} not in ('won','lost')`)),
    db
      .select({
        id: leads.id,
        business: leads.business,
        amountCents: leads.amountCents,
        plan: leads.plan,
        payDate: leads.payDate,
        mgmtCents: leads.mgmtCents,
      })
      .from(leads)
      .where(and(alive, eq(leads.paid, true)))
      .orderBy(desc(leads.id)),
    db
      .select({
        id: leads.id,
        business: leads.business,
        city: leads.city,
        status: leads.status,
        // Static SQL fragments, fully qualified: drizzle drops table prefixes in single-table
        // selects, which would silently turn `lead_id = id` into a comparison inside the subquery.
        tasksDone: sql<number>`(select count(*) from "tasks" "t" where "t"."lead_id" = "leads"."id" and "t"."done" = 1)`,
        hasBaseline: sql<number>`exists(select 1 from "checks" "c" where "c"."lead_id" = "leads"."id" and "c"."kind" = 'baseline')`,
        hasDay14: sql<number>`exists(select 1 from "checks" "c" where "c"."lead_id" = "leads"."id" and "c"."kind" = 'day14')`,
        hasDay30: sql<number>`exists(select 1 from "checks" "c" where "c"."lead_id" = "leads"."id" and "c"."kind" = 'day30')`,
        hasAnyCheck: sql<number>`exists(select 1 from "checks" "c" where "c"."lead_id" = "leads"."id")`,
        lastCheckDate: sql<
          string | null
        >`(select "c"."date" from "checks" "c" where "c"."lead_id" = "leads"."id" order by "c"."id" desc limit 1)`,
        lastScore: sql<
          number | null
        >`(select "c"."total" from "checks" "c" where "c"."lead_id" = "leads"."id" order by "c"."id" desc limit 1)`,
      })
      .from(leads)
      .where(alive)
      .orderBy(desc(leads.id)),
    // Latest call per open lead (by id); only those with a follow-up due today or earlier.
    db
      .select({
        leadId: leads.id,
        business: leads.business,
        city: leads.city,
        phone: leads.phone,
        nextFollowUp: calls.nextFollowUp,
        outcome: calls.outcome,
      })
      .from(calls)
      .innerJoin(leads, eq(leads.id, calls.leadId))
      .where(
        and(
          alive,
          sql`${leads.status} not in ('won','lost')`,
          isNotNull(calls.nextFollowUp),
          sql`${calls.nextFollowUp} <= ${today}`,
          sql`${calls.id} = (select max("c2"."id") from "calls" "c2" where "c2"."lead_id" = "leads"."id")`,
        ),
      )
      .orderBy(asc(calls.nextFollowUp), asc(leads.id)),
  ]);

  const stages = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<Status, number>;
  for (const r of byStatus) stages[r.status] = r.n;
  const totalLeads = STATUSES.reduce((s, k) => s + stages[k], 0);
  const m = money[0] ?? { collected: 0, invoiced: 0, mrr: 0, watch: 0 };

  const delivery = deliveryRows
    .filter((d) => d.status !== "new" || d.hasAnyCheck)
    .map((d) => ({
      id: d.id,
      business: d.business,
      city: d.city,
      status: d.status,
      tasksDone: Number(d.tasksDone),
      tasksTotal: TASK_COUNT,
      hasBaseline: Boolean(d.hasBaseline),
      hasDay14: Boolean(d.hasDay14),
      hasDay30: Boolean(d.hasDay30),
      lastCheckDate: d.lastCheckDate,
      lastScore: d.lastScore,
    }));

  return {
    stages,
    followups: followUps(open, nowMs),
    dueCalls: dueRows.flatMap((r) =>
      r.nextFollowUp
        ? [{ ...r, nextFollowUp: r.nextFollowUp, overdue: r.nextFollowUp < today }]
        : [],
    ),
    delivery,
    revenue: {
      collectedCents: Number(m.collected),
      invoicedCents: Number(m.invoiced),
      pipelineCents: Number(m.invoiced),
      mrrCents: Number(m.mrr),
      paidClients: paidRows,
    },
    numbers: {
      totalLeads,
      newLeads: stages.new,
      freeChecks: stages.checked + stages.contacted + stages.call + stages.won,
      callsBooked: stages.call,
      won: stages.won,
      lost: stages.lost,
      collectedCents: Number(m.collected),
      invoicedCents: Number(m.invoiced),
      pipelineCents: Number(m.invoiced),
      mrrCents: Number(m.mrr),
      watchClients: Number(m.watch),
      tasksDoneTotal: delivery.reduce((s, d) => s + d.tasksDone, 0),
      tasksTotalTotal: delivery.reduce((s, d) => s + d.tasksTotal, 0),
    },
  };
}

/** Light-weight counters for `GET /stats` (one statement). */
export async function stats(db: Db): Promise<{
  total: number;
  byStatus: Record<Status, number>;
  revenueCents: number;
  mrrCents: number;
  clients: number;
}> {
  const alive = isNull(leads.deletedAt);
  const [byStatus, money] = await db.batch([
    db.select({ status: leads.status, n: count() }).from(leads).where(alive).groupBy(leads.status),
    db
      .select({
        revenue: sql<number>`coalesce(sum(case when ${leads.paid} = 1 then ${leads.amountCents} else 0 end), 0)`,
        mrr: sql<number>`coalesce(sum(case when ${leads.paid} = 1 then ${leads.mgmtCents} else 0 end), 0)`,
        clients: sql<number>`coalesce(sum(case when ${leads.paid} = 1 then 1 else 0 end), 0)`,
      })
      .from(leads)
      .where(alive),
  ]);
  const by = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<Status, number>;
  let total = 0;
  for (const r of byStatus) {
    by[r.status] = r.n;
    total += r.n;
  }
  const m = money[0];
  return {
    total,
    byStatus: by,
    revenueCents: Number(m?.revenue ?? 0),
    mrrCents: Number(m?.mrr ?? 0),
    clients: Number(m?.clients ?? 0),
  };
}

// ---------------------------------------------------------------- audit log

export async function listAudit(
  db: Db,
  opts: { page: number; pageSize: number; entity?: string; entityId?: string },
) {
  const where = and(
    opts.entity ? eq(auditLog.entity, opts.entity) : undefined,
    opts.entityId ? eq(auditLog.entityId, opts.entityId) : undefined,
  );
  const [rows, totals] = await db.batch([
    db
      .select()
      .from(auditLog)
      .where(where)
      .orderBy(desc(auditLog.id))
      .limit(opts.pageSize)
      .offset((opts.page - 1) * opts.pageSize),
    db.select({ n: count() }).from(auditLog).where(where),
  ]);
  return { items: rows, total: totals[0]?.n ?? 0 };
}

// ---------------------------------------------------------------- backup (export / import)

export const BACKUP_APP = "Named Local";
export const BACKUP_VERSION = 2;

export interface BackupLead {
  lead: Lead;
  checks: {
    kind: CheckKind;
    date: string;
    gbp: number;
    revs: number;
    listings: number;
    website: number;
    notes: string | null;
    createdAt: number;
    results: {
      q: number;
      tool: string;
      named: number;
      runs: number;
      who: string | null;
      sources: string | null;
    }[];
  }[];
  tasks: { key: TaskKey; done: boolean }[];
  report: {
    token: string;
    published: boolean;
    summary: string;
    gaps: string[];
    next: string;
    publishedAt: number;
  } | null;
}

export interface Backup {
  app: typeof BACKUP_APP;
  version: typeof BACKUP_VERSION;
  exportedAt: number;
  leads: BackupLead[];
}

/** Whole-database export in six statements (leads, checks, results, tasks, reports + children). */
export async function exportBackup(
  db: Db,
  now: number,
  opts: { includeDeleted?: boolean } = {},
): Promise<Backup> {
  const leadWhere = opts.includeDeleted ? undefined : isNull(leads.deletedAt);
  const [leadRows, checkRows, resultRows, taskRows, reportRows, versionRows, gapRows] =
    await db.batch([
      db.select().from(leads).where(leadWhere).orderBy(asc(leads.id)),
      db.select().from(checks).orderBy(asc(checks.id)),
      db.select().from(results).orderBy(asc(results.checkId), asc(results.q), asc(results.tool)),
      db.select().from(tasks),
      db.select().from(reports),
      db.select().from(reportVersions).orderBy(asc(reportVersions.version)),
      db.select().from(reportGaps).orderBy(asc(reportGaps.position)),
    ]);

  const checksByLead = new Map<number, typeof checkRows>();
  for (const c of checkRows) {
    const l = checksByLead.get(c.leadId) ?? [];
    l.push(c);
    checksByLead.set(c.leadId, l);
  }
  const resultsByCheck = new Map<number, typeof resultRows>();
  for (const r of resultRows) {
    const l = resultsByCheck.get(r.checkId) ?? [];
    l.push(r);
    resultsByCheck.set(r.checkId, l);
  }
  const tasksByLead = new Map<number, typeof taskRows>();
  for (const t of taskRows) {
    const l = tasksByLead.get(t.leadId) ?? [];
    l.push(t);
    tasksByLead.set(t.leadId, l);
  }
  const reportByLead = new Map(reportRows.map((r) => [r.leadId, r]));
  const latestVersion = new Map<number, (typeof versionRows)[number]>();
  for (const v of versionRows) latestVersion.set(v.reportId, v); // ascending: last wins
  const gapsByVersion = new Map<number, string[]>();
  for (const g of gapRows) {
    const l = gapsByVersion.get(g.versionId) ?? [];
    l.push(g.text);
    gapsByVersion.set(g.versionId, l);
  }

  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now,
    leads: leadRows.map((l) => {
      const rep = reportByLead.get(l.id);
      const ver = rep ? latestVersion.get(rep.id) : undefined;
      return {
        lead: { ...l },
        checks: (checksByLead.get(l.id) ?? []).map((c) => ({
          kind: c.kind,
          date: c.date,
          gbp: c.gbp,
          revs: c.revs,
          listings: c.listings,
          website: c.website,
          notes: c.notes,
          createdAt: c.createdAt,
          results: (resultsByCheck.get(c.id) ?? []).map((r) => ({
            q: r.q,
            tool: r.tool,
            named: r.named,
            runs: r.runs,
            who: r.who,
            sources: r.sources,
          })),
        })),
        tasks: (tasksByLead.get(l.id) ?? []).map((t) => ({ key: t.key, done: t.done })),
        report:
          rep && ver
            ? {
                token: rep.token,
                published: rep.published,
                summary: ver.summary,
                gaps: gapsByVersion.get(ver.id) ?? [],
                next: ver.next,
                publishedAt: ver.publishedAt,
              }
            : null,
      };
    }),
  };
}

export interface BackupImportResult {
  leads: number;
  checks: number;
  tasks: number;
  reports: number;
  warnings: string[];
}

/**
 * Restores a v2 backup through the domain functions (so scores are recomputed, never trusted).
 * `raw` must already have passed the API's Zod backup schema. Leads are always created new;
 * report tokens are kept so links already sent to clients keep working.
 */
export async function importBackup(db: Db, raw: Backup): Promise<BackupImportResult> {
  const out: BackupImportResult = { leads: 0, checks: 0, tasks: 0, reports: 0, warnings: [] };

  // Refuse up front (before writing anything) if a client link in the file already exists here.
  const tokens = raw.leads.flatMap((l) => (l.report ? [l.report.token] : []));
  for (const part of chunk(tokens, 1)) {
    const clash = await db
      .select({ t: reports.token })
      .from(reports)
      .where(inArray(reports.token, part));
    if (clash.length > 0) {
      throw new ConflictError("A report link in this file already exists in the database.");
    }
  }
  if (new Set(tokens).size !== tokens.length) {
    throw new ConflictError("The file contains the same report link twice.");
  }

  for (const item of raw.leads) {
    const l = item.lead;
    const base = adminLeadCreateSchema.safeParse(l);
    if (!base.success) {
      out.warnings.push(`lead "${l.business}" skipped: invalid contact data`);
      continue;
    }
    const created = await createLead(
      db,
      {
        ...base.data,
        status: l.status,
        plan: l.plan,
        amountCents: l.amountCents,
        paid: l.paid,
        mgmtCents: l.mgmtCents,
        payDate: l.payDate,
      } satisfies NewLead,
      l.createdAt,
    );
    out.leads++;
    for (const c of item.checks) {
      const input = checkInputSchema.safeParse(c);
      if (!input.success) {
        out.warnings.push(`lead "${l.business}": a ${c.kind} check on ${c.date} was skipped`);
        continue;
      }
      await addCheck(db, created.id, input.data, c.createdAt);
      out.checks++;
    }
    for (const t of item.tasks) {
      await setTask(db, created.id, t.key, t.done, l.updatedAt);
      out.tasks++;
    }
    if (item.report) {
      const input = reportInputSchema.safeParse(item.report);
      if (input.success) {
        await publishReport(db, created.id, input.data, item.report.publishedAt, {
          token: item.report.token,
        });
        if (!item.report.published) {
          await db.update(reports).set({ published: false }).where(eq(reports.leadId, created.id));
        }
        out.reports++;
      } else {
        out.warnings.push(`lead "${l.business}": report skipped`);
      }
    }
    await setLeadTimestamps(db, created.id, { createdAt: l.createdAt, updatedAt: l.updatedAt });
    if (l.deletedAt != null) {
      await db.update(leads).set({ deletedAt: l.deletedAt }).where(eq(leads.id, created.id));
    }
  }
  return out;
}

import {
  adminLeadCreateSchema,
  checkInputSchema,
  convertLegacyExport,
  type ImportPlan,
  reportInputSchema,
} from "@named-local/core";
import {
  addCheck,
  countLeads,
  createLead,
  type Db,
  publishReport,
  setLeadTimestamps,
  setTask,
} from "./repo";

export interface ImportReport {
  leads: number;
  checks: number;
  tasks: number;
  reports: number;
  /** legacy lead id -> new lead id */
  idMap: Record<number, number>;
  warnings: string[];
}

/**
 * Imports a legacy `GET /api/admin/export` file through the domain functions.
 * - Legacy report tokens are 24 chars of UUID: weak. New 128-bit tokens are issued unless keepLegacyTokens.
 * - Refuses to run into a database that already holds leads unless allowExisting (it would duplicate them).
 */
export async function importLegacy(
  db: Db,
  raw: unknown,
  opts: { now: number; keepLegacyTokens?: boolean; allowExisting?: boolean },
): Promise<ImportReport> {
  if (!opts.allowExisting && (await countLeads(db)) > 0) {
    throw new Error(
      "Database already has leads; refusing to import (pass allowExisting to override).",
    );
  }
  const plan: ImportPlan = convertLegacyExport(raw, {
    now: opts.now,
    keepLegacyTokens: opts.keepLegacyTokens ?? false,
  });
  const report: ImportReport = {
    leads: 0,
    checks: 0,
    tasks: 0,
    reports: 0,
    idMap: {},
    warnings: [...plan.warnings],
  };

  for (const item of plan.leads) {
    const l = item.lead;
    // Boundary validation again: drop individual contact fields that fail rather than losing the lead.
    let base = adminLeadCreateSchema.safeParse(l);
    if (!base.success) {
      const bad = new Set(base.error.issues.map((i) => String(i.path[0])));
      const cleaned: Record<string, unknown> = { ...l };
      for (const f of bad) {
        if (f === "business") continue;
        cleaned[f] = null;
        report.warnings.push(`lead "${l.business}": invalid ${f} dropped`);
      }
      base = adminLeadCreateSchema.safeParse(cleaned);
    }
    if (!base.success) {
      report.warnings.push(
        `lead "${l.business}" skipped: ${base.error.issues.map((i) => i.message).join("; ")}`,
      );
      continue;
    }
    const lead = await createLead(
      db,
      {
        ...base.data,
        status: l.status,
        plan: l.plan,
        amountCents: l.amountCents,
        paid: l.paid,
        mgmtCents: l.mgmtCents,
        payDate: l.payDate,
      },
      l.createdAt,
    );
    report.leads++;
    if (item.legacyId !== null) report.idMap[item.legacyId] = lead.id;

    for (const c of item.checks) {
      const input = checkInputSchema.parse(c);
      await addCheck(db, lead.id, input, c.createdAt);
      report.checks++;
    }
    for (const t of item.tasks) {
      await setTask(db, lead.id, t.key, t.done, l.updatedAt);
      report.tasks++;
    }
    if (item.report) {
      const input = reportInputSchema.parse({
        summary: item.report.summary,
        gaps: item.report.gaps,
        next: item.report.next,
      });
      await publishReport(
        db,
        lead.id,
        input,
        item.report.publishedAt,
        item.report.legacyToken ? { token: item.report.legacyToken } : {},
      );
      report.reports++;
    }
    // addCheck/setTask/publishReport bump updated_at; restore the legacy values and status.
    await setLeadTimestamps(db, lead.id, { createdAt: l.createdAt, updatedAt: l.updatedAt });
  }
  return report;
}

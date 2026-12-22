import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { scoreCheck } from "@named-local/core";
import {
  type Backup,
  countLeads,
  dashboard,
  exportBackup,
  importBackup,
  importLegacy,
  listAudit,
  purgeDeletedLeads,
  seedDemo,
  stats,
  wipeDemo,
} from "@named-local/db";
import type { AppEnv } from "../../env";
import { record } from "../../lib/audit";
import { ApiProblem, adminProblems } from "../../lib/problem";
import {
  auditQuery,
  auditRowSchema,
  backupV2Schema,
  dashboardSchema,
  demoResult,
  exportQuery,
  importBody,
  importQuery,
  importResult,
  meSchema,
  pageOf,
  purgeInput,
  purgeResult,
  statsSchema,
} from "../../lib/schemas";
import { json, jsonBody, SESSION_SECURITY } from "./shared";

const DAY_MS = 86_400_000;

/** Spreadsheet formula-injection guard: a cell that starts with = + - @ TAB CR is prefixed with '. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const dollars = (cents: number) => (cents / 100).toFixed(2);

export function backupToCsv(b: Backup): string {
  const head = [
    "id",
    "business",
    "contact",
    "email",
    "phone",
    "website",
    "city",
    "rating",
    "reviews",
    "source",
    "status",
    "plan",
    "amount",
    "paid",
    "monthly",
    "pay_date",
    "checks",
    "latest_score",
    "created_at",
    "updated_at",
  ];
  const lines = [head.join(",")];
  for (const { lead: l, checks } of b.leads) {
    const last = checks[checks.length - 1];
    const latest = last ? scoreCheck(last.results, last).total : "";
    lines.push(
      [
        l.id,
        l.business,
        l.contact,
        l.email,
        l.phone,
        l.website,
        l.city,
        l.rating,
        l.reviews,
        l.source,
        l.status,
        l.plan,
        dollars(l.amountCents),
        l.paid ? "yes" : "no",
        dollars(l.mgmtCents),
        l.payDate,
        checks.length,
        latest,
        new Date(l.createdAt).toISOString(),
        new Date(l.updatedAt).toISOString(),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

export function opsRoutes(hook: ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]) {
  const r = new OpenAPIHono<AppEnv>(hook);
  const base = { tags: ["admin"], security: SESSION_SECURITY };

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/me",
      summary: "The signed-in owner",
      responses: { 200: json(meSchema), ...adminProblems },
    }),
    (c) => c.json(c.get("user"), 200),
  );

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/dashboard",
      summary: "Pipeline, follow-ups, delivery progress and revenue",
      description:
        "Five fixed SQL statements in one D1 batch, independent of the number of leads. Money is integer cents.",
      responses: { 200: json(dashboardSchema), ...adminProblems },
    }),
    async (c) => c.json(await dashboard(c.get("db"), Date.now()), 200),
  );

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/stats",
      summary: "Counts by status and revenue",
      responses: { 200: json(statsSchema), ...adminProblems },
    }),
    async (c) => c.json(await stats(c.get("db")), 200),
  );

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/audit",
      summary: "Audit log (who changed what), newest first",
      request: { query: auditQuery },
      responses: { 200: json(pageOf(auditRowSchema)), ...adminProblems },
    }),
    async (c) => {
      const q = c.req.valid("query");
      const { items, total } = await listAudit(c.get("db"), q);
      return c.json({ items, total, page: q.page, pageSize: q.pageSize }, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/export",
      summary:
        "Full backup as JSON (v2). Contains client contact data and report tokens: store it safely.",
      request: { query: exportQuery.pick({ includeDeleted: true }) },
      responses: { 200: json(backupV2Schema), ...adminProblems },
    }),
    async (c) => {
      const now = Date.now();
      const backup = await exportBackup(c.get("db"), now, {
        includeDeleted: c.req.valid("query").includeDeleted,
      });
      await record(c, "backup.export", "backup", undefined, {
        format: "json",
        leads: backup.leads.length,
      });
      c.header(
        "content-disposition",
        `attachment; filename="named-local-backup-${new Date(now).toISOString().slice(0, 10)}.json"`,
      );
      return c.json(backup as z.infer<typeof backupV2Schema>, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/export/csv",
      summary: "Leads as CSV (spreadsheet formulas neutralised)",
      responses: {
        200: { description: "CSV", content: { "text/csv": { schema: z.string() } } },
        ...adminProblems,
      },
    }),
    async (c) => {
      const now = Date.now();
      const backup = await exportBackup(c.get("db"), now);
      await record(c, "backup.export", "backup", undefined, {
        format: "csv",
        leads: backup.leads.length,
      });
      return c.text(backupToCsv(backup), 200, {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="named-local-leads-${new Date(now).toISOString().slice(0, 10)}.csv"`,
      });
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/import",
      summary: "Restore a backup (v2) or a prototype export (v1)",
      description:
        "Max 200 leads / 5 MiB per request. Refuses a database that already has leads unless `allowExisting=true`. Scores are recomputed, never trusted.",
      request: { query: importQuery, body: jsonBody(importBody) },
      responses: { 201: json(importResult, "Imported"), ...adminProblems, 409: adminProblems[404] },
    }),
    async (c) => {
      const db = c.get("db");
      const { allowExisting } = c.req.valid("query");
      const body = c.req.valid("json") as Record<string, unknown>;
      if (!allowExisting && (await countLeads(db)) > 0) {
        throw new ApiProblem(
          409,
          "Database already has leads",
          "Pass allowExisting=true to import anyway (it will duplicate).",
          { slug: "not-empty" },
        );
      }
      const now = Date.now();
      let out: z.infer<typeof importResult>;
      if (body.version === 2) {
        const parsed = backupV2Schema.safeParse(body);
        if (!parsed.success) {
          throw new ApiProblem(400, "Invalid backup file", undefined, {
            errors: parsed.error.issues
              .slice(0, 20)
              .map((i) => ({ path: i.path.join("."), message: i.message })),
          });
        }
        out = await importBackup(db, parsed.data as unknown as Backup);
      } else {
        const rep = await importLegacy(db, body, { now, allowExisting: true });
        out = {
          leads: rep.leads,
          checks: rep.checks,
          tasks: rep.tasks,
          reports: rep.reports,
          warnings: rep.warnings,
        };
      }
      await record(c, "backup.import", "backup", undefined, {
        leads: out.leads,
        checks: out.checks,
        version: body.version ?? 1,
      });
      return c.json(out, 201);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/maintenance/purge",
      summary: "Permanently delete leads soft-deleted more than N days ago, and their R2 files",
      request: { body: jsonBody(purgeInput) },
      responses: { 200: json(purgeResult), ...adminProblems },
    }),
    async (c) => {
      const { olderThanDays } = c.req.valid("json");
      const res = await purgeDeletedLeads(c.get("db"), {
        now: Date.now(),
        olderThanMs: olderThanDays * DAY_MS,
      });
      let deleted = 0;
      for (let i = 0; i < res.r2Keys.length; i += 1000) {
        const part = res.r2Keys.slice(i, i + 1000);
        await c.env.EVIDENCE.delete(part);
        deleted += part.length;
      }
      await record(c, "lead.purge", "lead", undefined, {
        leads: res.leads,
        r2Objects: deleted,
        olderThanDays,
      });
      return c.json({ leads: res.leads, r2ObjectsDeleted: deleted }, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/demo",
      summary: "Load clearly-marked demo data (disabled in production)",
      responses: { 201: json(demoResult, "Seeded"), ...adminProblems, 409: adminProblems[404] },
    }),
    async (c) => {
      if (c.env.ENVIRONMENT === "production") {
        throw new ApiProblem(409, "Demo data is disabled in production", undefined, {
          slug: "demo-disabled",
        });
      }
      const res = await seedDemo(c.get("db"), Date.now());
      await record(c, "demo.seed", "lead", undefined, { leads: res.leads });
      return c.json({ leads: res.leads }, 201);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "delete",
      path: "/demo",
      summary: "Delete every demo lead (matches the is_demo flag only)",
      responses: { 200: json(demoResult), ...adminProblems },
    }),
    async (c) => {
      const res = await wipeDemo(c.get("db"));
      for (let i = 0; i < res.r2Keys.length; i += 1000)
        await c.env.EVIDENCE.delete(res.r2Keys.slice(i, i + 1000));
      await record(c, "demo.wipe", "lead", undefined, { leads: res.leads });
      return c.json({ leads: res.leads }, 200);
    },
  );

  return r;
}

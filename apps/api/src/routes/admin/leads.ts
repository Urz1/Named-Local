import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  createLead,
  getLead,
  getLeadFull,
  listLeadsPage,
  restoreLead,
  softDeleteLead,
  updateLead,
} from "@named-local/db";
import type { AppEnv } from "../../env";
import { record } from "../../lib/audit";
import { adminProblems } from "../../lib/problem";
import {
  adminLeadCreateSchema,
  adminLeadPatchSchema,
  idParam,
  leadFullSchema,
  leadListQuery,
  leadSchema,
  okSchema,
  pageOf,
} from "../../lib/schemas";
import { json, jsonBody, notFound, orNotFound, SESSION_SECURITY } from "./shared";

const PAYMENT_FIELDS = ["plan", "paid", "amountCents", "mgmtCents", "payDate"] as const;

export function leadRoutes(hook: ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]) {
  const r = new OpenAPIHono<AppEnv>(hook);
  const base = { tags: ["leads"], security: SESSION_SECURITY };

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/leads",
      summary: "List leads (search, filter, sort, paginate)",
      request: { query: leadListQuery },
      responses: { 200: json(pageOf(leadSchema)), ...adminProblems },
    }),
    async (c) => {
      const q = c.req.valid("query");
      const { items, total } = await listLeadsPage(c.get("db"), q);
      return c.json({ items, total, page: q.page, pageSize: q.pageSize }, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/leads",
      summary: "Create a lead by hand",
      request: { body: jsonBody(adminLeadCreateSchema) },
      responses: { 201: json(leadSchema, "Created"), ...adminProblems },
    }),
    async (c) => {
      const lead = await createLead(c.get("db"), c.req.valid("json"), Date.now());
      await record(c, "lead.create", "lead", lead.id, { source: lead.source });
      return c.json(lead, 201);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/leads/{id}",
      summary: "One lead with checks, tasks and current report",
      request: { params: idParam },
      responses: { 200: json(leadFullSchema), ...adminProblems },
    }),
    async (c) => {
      const full = await getLeadFull(c.get("db"), c.req.valid("param").id);
      if (!full) notFound("Lead");
      return c.json(full, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "patch",
      path: "/leads/{id}",
      summary: "Update lead fields (partial)",
      description:
        "Changes to plan, paid, amountCents, mgmtCents or payDate are audited as `payment.update` with old and new values; other changes are audited as `lead.update` with field names only.",
      request: { params: idParam, body: jsonBody(adminLeadPatchSchema) },
      responses: { 200: json(leadSchema), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const patch = c.req.valid("json");
      const before = await getLead(c.get("db"), id);
      if (!before) notFound("Lead");
      const after = await orNotFound(updateLead(c.get("db"), id, patch, Date.now()));

      const changed = (Object.keys(patch) as (keyof typeof patch)[]).filter(
        (k) =>
          patch[k] !== undefined &&
          (before as Record<string, unknown>)[k] !== (after as Record<string, unknown>)[k],
      );
      const payment = changed.filter((k) => (PAYMENT_FIELDS as readonly string[]).includes(k));
      const other = changed.filter((k) => !(PAYMENT_FIELDS as readonly string[]).includes(k));
      if (payment.length) {
        await record(c, "payment.update", "lead", id, {
          changes: Object.fromEntries(
            payment.map((k) => [
              k,
              {
                from: (before as Record<string, unknown>)[k],
                to: (after as Record<string, unknown>)[k],
              },
            ]),
          ),
        });
      }
      if (other.length) await record(c, "lead.update", "lead", id, { fields: other });
      return c.json(after, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "delete",
      path: "/leads/{id}",
      summary: "Soft-delete a lead (recoverable until purged)",
      request: { params: idParam },
      responses: { 200: json(okSchema), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      await orNotFound(softDeleteLead(c.get("db"), id, Date.now()));
      await record(c, "lead.delete", "lead", id);
      return c.json({ ok: true as const }, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/leads/{id}/restore",
      summary: "Restore a soft-deleted lead",
      request: { params: idParam },
      responses: { 200: json(okSchema), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      await orNotFound(restoreLead(c.get("db"), id, Date.now()));
      await record(c, "lead.restore", "lead", id);
      return c.json({ ok: true as const }, 200);
    },
  );

  return r;
}

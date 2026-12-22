import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { REPORT_FOOTER_NOTE } from "@named-local/core";
import {
  getCurrentReport,
  getLead,
  getReportDraft,
  publishReport,
  rotateReportToken,
  saveReportDraft,
  unpublishReport,
} from "@named-local/db";
import type { Context } from "hono";
import type { AppEnv } from "../../env";
import { record } from "../../lib/audit";
import { escapeHtml, sendEmail } from "../../lib/email";
import { errorFields, log } from "../../lib/log";
import { ApiProblem, adminProblems } from "../../lib/problem";
import {
  adminReportSchema,
  idParam,
  okSchema,
  publishInput,
  publishResponse,
  reportDraftSchema,
  reportInputSchema,
} from "../../lib/schemas";
import { json, jsonBody, notFound, orNotFound, SESSION_SECURITY } from "./shared";

export function reportUrl(c: Context<AppEnv>, token: string): string {
  const base = c.env.PUBLIC_SITE_URL ?? c.env.APP_ORIGIN ?? new URL(c.req.url).origin;
  return `${base.replace(/\/$/, "")}/report/${token}/`;
}

export function reportRoutes(hook: ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]) {
  const r = new OpenAPIHono<AppEnv>(hook);
  const base = { tags: ["reports"], security: SESSION_SECURITY };

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/leads/{id}/report",
      summary: "Draft and currently published report for a lead (includes the client link)",
      request: { params: idParam },
      responses: { 200: json(adminReportSchema), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const db = c.get("db");
      if (!(await getLead(db, id))) notFound("Lead");
      const [draft, current] = await Promise.all([
        getReportDraft(db, id),
        getCurrentReport(db, id),
      ]);
      return c.json(
        { draft, current, url: current?.published ? reportUrl(c, current.token) : null },
        200,
      );
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "put",
      path: "/leads/{id}/report/draft",
      summary: "Save the working draft (never visible to the client)",
      request: { params: idParam, body: jsonBody(reportInputSchema) },
      responses: { 200: json(reportDraftSchema), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const draft = await orNotFound(
        saveReportDraft(c.get("db"), id, c.req.valid("json"), Date.now()),
      );
      await record(c, "report.draft", "report", id);
      return c.json(draft, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/leads/{id}/report/publish",
      summary: "Publish the draft (or the report in the body) as a new version",
      description:
        "The link token is created once and survives re-publishing. With `notifyClient`, the lead's email (if any) is sent the link in the background; failure never fails this request.",
      request: { params: idParam, body: jsonBody(publishInput) },
      responses: { 200: json(publishResponse), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { report, notifyClient } = c.req.valid("json");
      const db = c.get("db");
      const lead = await getLead(db, id);
      if (!lead) notFound("Lead");
      const draft = report ?? (await getReportDraft(db, id));
      if (!draft) {
        throw new ApiProblem(
          409,
          "Nothing to publish",
          "Save a draft or send the report in the request body.",
          { slug: "no-draft" },
        );
      }
      const input = reportInputSchema.parse({
        summary: draft.summary,
        gaps: draft.gaps,
        next: draft.next,
      });
      const out = await orNotFound(publishReport(db, id, input, Date.now()));
      const url = reportUrl(c, out.token);
      await record(c, "report.publish", "report", id, { version: out.version, notifyClient });

      let emailQueued = false;
      if (notifyClient && lead.email) {
        emailQueued = true;
        const to = lead.email;
        const text = `Hello,\n\nYour AI visibility report for ${lead.business} is ready:\n${url}\n\n${REPORT_FOOTER_NOTE}\n`;
        const html = `<p>Hello,</p><p>Your AI visibility report for ${escapeHtml(lead.business)} is ready:</p><p><a href="${escapeHtml(url)}">View your report</a></p><p style="color:#555;font-size:12px">${escapeHtml(REPORT_FOOTER_NOTE)}</p>`;
        c.executionCtx.waitUntil(
          sendEmail(c.env, { to, subject: "Your AI visibility report is ready", text, html }).catch(
            (e) => log("error", "report email crashed", errorFields(e)),
          ),
        );
      }
      return c.json({ token: out.token, version: out.version, url, emailQueued }, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/leads/{id}/report/unpublish",
      summary: "Take the client link down (revoke access; versions and token are kept)",
      request: { params: idParam },
      responses: { 200: json(okSchema), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      await orNotFound(unpublishReport(c.get("db"), id, Date.now()));
      await record(c, "report.unpublish", "report", id);
      return c.json({ ok: true as const }, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/leads/{id}/report/rotate-token",
      summary: "Issue a new link token; the old link stops working immediately",
      request: { params: idParam },
      responses: {
        200: json(publishResponse.pick({ token: true, url: true })),
        ...adminProblems,
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const token = await orNotFound(rotateReportToken(c.get("db"), id, Date.now()));
      await record(c, "report.rotate", "report", id);
      return c.json({ token, url: reportUrl(c, token) }, 200);
    },
  );

  return r;
}

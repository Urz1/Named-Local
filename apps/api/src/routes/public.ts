import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  PRODUCT_NAME,
  QUESTIONS,
  reportFileName,
  reportTokenSchema,
  TOOLS,
  toIsoDate,
} from "@named-local/core";
import {
  createLead,
  getPublicEvidenceFile,
  getPublicReportByToken,
  markReportViewed,
} from "@named-local/db";
import type { AppEnv } from "../env";
import { record } from "../lib/audit";
import { timingSafeEqual } from "../lib/crypto";
import { escapeHtml, oneLine, sendEmail } from "../lib/email";
import { errorFields, log } from "../lib/log";
import { clientIp, privateNoStore, publicCors, rateLimit } from "../lib/middleware";
import { ApiProblem, publicProblems } from "../lib/problem";
import { type PdfImage, renderReportPdf } from "../lib/report-pdf";
import { publicLeadAck, publicLeadInputSchema, publicReportSchema } from "../lib/schemas";
import { signEvidence, verifyEvidence } from "../lib/signing";
import { verifyTurnstile } from "../lib/turnstile";
import { checkHealth } from "../ops/health";

/** Total bytes of screenshots embedded in one PDF. */
const PDF_IMAGE_BUDGET_BYTES = 6 * 1024 * 1024;

const probeSchema = z.object({ ok: z.boolean(), ms: z.number() });
const healthBody = z.object({
  ok: z.boolean(),
  product: z.string(),
  env: z.string(),
  build: z.string(),
  checks: z.object({ db: probeSchema, storage: probeSchema }),
  questions: z.array(z.string()),
  tools: z.array(z.string()),
});

export function publicRoutes(hook: ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]) {
  const r = new OpenAPIHono<AppEnv>(hook);

  r.use("/api/leads", publicCors);
  r.use("/api/report/*", publicCors);

  // ---- health -------------------------------------------------------------------------------
  r.openapi(
    createRoute({
      method: "get",
      path: "/api/health",
      tags: ["public"],
      summary: "Liveness and the fixed question/tool lists the lead form needs",
      responses: {
        200: {
          description: "ok",
          content: {
            "application/json": {
              schema: healthBody,
            },
          },
        },
        503: {
          description: "D1 or R2 did not answer; same body with ok=false",
          content: { "application/json": { schema: healthBody } },
        },
      },
    }),
    async (c) => {
      c.header("cache-control", "no-store");
      const h = await checkHealth(c.env);
      const body = {
        ok: h.ok,
        product: PRODUCT_NAME,
        env: c.env.ENVIRONMENT,
        build: c.env.BUILD_SHA,
        checks: { db: h.db, storage: h.storage },
        questions: [...QUESTIONS],
        tools: [...TOOLS],
      };
      return h.ok ? c.json(body, 200) : c.json(body, 503);
    },
  );

  // ---- POST /api/leads ------------------------------------------------------------------------
  r.use("/api/leads", async (c, next) => {
    if (c.req.method !== "POST") return next();
    return rateLimit((e) => e.LEAD_LIMITER, "lead", "lead:")(c, next);
  });

  r.openapi(
    createRoute({
      method: "post",
      path: "/api/leads",
      tags: ["public"],
      summary: "Submit the public lead form",
      description:
        "Rate limited per client IP (Workers Rate Limiting binding), Turnstile verified, honeypot field `_hp` must be empty. A filled honeypot answers exactly like success and stores nothing.",
      request: {
        body: {
          required: true,
          content: { "application/json": { schema: publicLeadInputSchema } },
        },
      },
      responses: {
        201: {
          description: "Accepted",
          content: { "application/json": { schema: publicLeadAck } },
        },
        ...publicProblems,
        503: {
          description: "Verification or service unavailable",
          content: publicProblems[500].content,
        },
      },
    }),
    async (c) => {
      const input = c.req.valid("json");

      // Honeypot first: bots get a success-shaped answer and cost us nothing else.
      if (input._hp && input._hp.trim() !== "") {
        return c.json({ ok: true as const }, 201);
      }

      const verdict = await verifyTurnstile(
        c.env.TURNSTILE_SECRET,
        input.turnstileToken,
        clientIp(c),
      );
      if (verdict === "unconfigured") {
        log("error", "TURNSTILE_SECRET unset; lead form denied");
        throw new ApiProblem(503, "Service unavailable", undefined, { slug: "unavailable" });
      }
      if (verdict === "unavailable") {
        throw new ApiProblem(503, "Verification unavailable", "Please try again in a moment.", {
          slug: "verification-unavailable",
        });
      }
      if (verdict === "failed") {
        throw new ApiProblem(400, "Verification failed", "Please reload the page and try again.", {
          slug: "turnstile-failed",
        });
      }

      const a = input.attribution ?? {};
      const leadSource =
        a.utmSource ?? (a.clickIdKind ? "paid" : a.referrerHost ? `ref:${a.referrerHost}` : "web");
      const lead = await createLead(
        c.get("db"),
        {
          business: input.business,
          contact: input.contact,
          email: input.email,
          phone: input.phone,
          website: input.website,
          city: input.city,
          trade: input.trade,
          notes: input.note,
          rating: null,
          reviews: null,
          source: leadSource.slice(0, 40),
          utmSource: a.utmSource ?? null,
          utmMedium: a.utmMedium ?? null,
          utmCampaign: a.utmCampaign ?? null,
          utmContent: a.utmContent ?? null,
          utmTerm: a.utmTerm ?? null,
          clickIdKind: a.clickIdKind ?? null,
          landingPath: a.landingPath ?? null,
          referrerHost: a.referrerHost ?? null,
          marketingOptOut: input.marketingOptOut ?? false,
        },
        Date.now(),
      );
      await record(
        c,
        "lead.create",
        "lead",
        lead.id,
        { source: leadSource.slice(0, 40) },
        "public",
      );

      // Owner alert: never blocks or fails the 201 (retry + failure logging live in sendEmail).
      if (c.env.OWNER_ALERT_EMAIL) {
        const to = c.env.OWNER_ALERT_EMAIL;
        const link = `${c.env.APP_ORIGIN ?? new URL(c.req.url).origin}/admin/leads/${lead.id}`;
        const rows: [string, string | null][] = [
          ["Business", lead.business],
          ["City", lead.city],
          ["Contact", lead.contact],
          ["Email", lead.email],
          ["Phone", lead.phone],
          ["Website", lead.website],
          ["Source", [lead.source, a.utmCampaign].filter(Boolean).join(" / ")],
          ["Note", lead.notes],
        ];
        const shown = rows.filter((x): x is [string, string] => Boolean(x[1]));
        const text = `New lead\n\n${shown.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nOpen: ${link}\n`;
        const html = `<h2>New lead</h2><table>${shown
          .map(([k, v]) => `<tr><td><b>${escapeHtml(k)}</b></td><td>${escapeHtml(v)}</td></tr>`)
          .join("")}</table><p><a href="${escapeHtml(link)}">Open lead</a></p>`;
        c.executionCtx.waitUntil(
          sendEmail(c.env, {
            to,
            subject: `New lead: ${oneLine(lead.business, 80)}`,
            text,
            html,
          }).catch((e) => log("error", "lead alert crashed", errorFields(e))),
        );
      }
      // Confirmation to the visitor, so they know it arrived. Same rules as the owner alert:
      // never blocks the 201. Abuse is bounded by Turnstile, the honeypot and the per-IP limit.
      if (lead.email) {
        const hello = lead.contact ? `Hi ${lead.contact},` : "Hi,";
        const where = lead.city ? ` in ${lead.city}` : "";
        const lines = [
          hello,
          "",
          `I received your request for a free AI check of ${lead.business}${where}.`,
          "I will ask ChatGPT, Google AI and Gemini five real customer questions for your city and send you the screenshots within 1 business day.",
          "",
          "Nothing to pay and nothing for you to do now.",
          "If you did not make this request, or you want your details deleted, just reply to this email.",
          "",
          PRODUCT_NAME,
        ];
        c.executionCtx.waitUntil(
          sendEmail(c.env, {
            to: lead.email,
            subject: "I got your free AI check request",
            text: `${lines.join("\n")}\n`,
            html: lines.map((l) => (l ? `<p>${escapeHtml(l)}</p>` : "")).join(""),
            replyTo: c.env.OWNER_ALERT_EMAIL || undefined,
          }).catch((e) => log("error", "lead confirmation crashed", errorFields(e))),
        );
      }
      return c.json({ ok: true as const }, 201);
    },
  );

  // ---- GET /api/report/:token -----------------------------------------------------------------
  r.use("/api/report/*", privateNoStore);
  // The JSON and the PDF are rate limited. Screenshot files are not: a page legitimately loads up
  // to 12 of them at once, and each needs an unexpired HMAC bound to token and file.
  const reportLimit = rateLimit((e) => e.REPORT_LIMITER, "report", "report:");
  r.use("/api/report/:token", (c, next) =>
    c.req.method === "GET" ? reportLimit(c, next) : next(),
  );
  r.use("/api/report/:token/pdf", (c, next) =>
    c.req.method === "GET" ? reportLimit(c, next) : next(),
  );

  const notFound = () => new ApiProblem(404, "Report not found", undefined, { slug: "not-found" });
  const tokenParam = reportTokenSchema.openapi({ param: { name: "token", in: "path" } });

  r.openapi(
    createRoute({
      method: "get",
      path: "/api/report/{token}",
      tags: ["public"],
      summary: "Client report by private link token",
      description:
        "The response is built by `buildPublicReport` and parsed through `publicReportSchema`: it has no field that could carry contact details, notes, or money. Screenshots appear only if the owner marked them for the report, as signed addresses that expire after 15 minutes. Unknown, unpublished and revoked tokens all answer the same 404. `view=1` (sent only by the report page) records the first-opened receipt.",
      request: {
        params: z.object({ token: tokenParam }),
        query: z.object({ view: z.literal("1").optional() }),
      },
      responses: {
        200: {
          description: "Report",
          content: { "application/json": { schema: publicReportSchema } },
        },
        ...publicProblems,
        404: {
          description: "Unknown, unpublished or revoked token",
          content: publicProblems[400].content,
        },
      },
    }),
    async (c) => {
      const { token } = c.req.valid("param");
      const { view } = c.req.valid("query");
      // The DB finds the row by index; the stored token must then equal the presented one in constant time.
      const found = await getPublicReportByToken(c.get("db"), token, { matches: timingSafeEqual });
      if (!found) throw notFound();

      const now = Date.now();
      const secret = c.env.BETTER_AUTH_SECRET;
      if (!secret && found.evidence.length > 0)
        log("error", "no signing secret; screenshots omitted");
      const base = (c.env.APP_ORIGIN ?? new URL(c.req.url).origin).replace(/\/$/, "");
      const evidence = secret
        ? await Promise.all(
            found.evidence.map(async (e) => {
              const { exp, sig } = await signEvidence(secret, token, e.id, now);
              return {
                ...e,
                url: `${base}/api/report/${token}/evidence/${e.id}?exp=${exp}&sig=${sig}`,
                expiresAt: exp,
              };
            }),
          )
        : [];

      if (view === "1") {
        c.executionCtx.waitUntil(
          markReportViewed(c.get("db"), token, now, { matches: timingSafeEqual }).catch((e) =>
            log("error", "report receipt failed", errorFields(e)),
          ),
        );
      }
      // `parse` strips anything not in the public schema, so a future field added upstream cannot leak.
      return c.json(publicReportSchema.parse({ ...found, evidence }), 200);
    },
  );

  // ---- GET /api/report/:token/evidence/:id ------------------------------------------------------
  r.openapi(
    createRoute({
      method: "get",
      path: "/api/report/{token}/evidence/{id}",
      tags: ["public"],
      summary: "One screenshot of a published report (signed, expiring address)",
      description:
        "Served only while the report is published and the owner marked this file for the report. The `exp`/`sig` pair comes from the report response and is bound to the token and file. Every failure answers the same 404.",
      request: {
        params: z.object({
          token: tokenParam,
          id: z.coerce
            .number()
            .int()
            .positive()
            .openapi({ param: { name: "id", in: "path" } }),
        }),
        query: z.object({
          exp: z.coerce.number().int(),
          sig: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
        }),
      },
      responses: {
        200: {
          description: "Image bytes",
          content: { "image/*": { schema: z.string().openapi({ format: "binary" }) } },
        },
        ...publicProblems,
        404: { description: "Not available", content: publicProblems[400].content },
      },
    }),
    async (c) => {
      const { token, id } = c.req.valid("param");
      const { exp, sig } = c.req.valid("query");
      const secret = c.env.BETTER_AUTH_SECRET;
      if (!secret || !(await verifyEvidence(secret, token, id, exp, sig, Date.now())))
        throw notFound();
      const file = await getPublicEvidenceFile(c.get("db"), token, id, {
        matches: timingSafeEqual,
      });
      if (!file) throw notFound();
      const obj = await c.env.EVIDENCE.get(file.r2Key);
      if (!obj) throw notFound();
      return new Response(obj.body, {
        status: 200,
        headers: {
          "content-type": file.contentType,
          "content-length": String(obj.size),
          "content-disposition": "inline",
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox",
          "cross-origin-resource-policy": "cross-origin",
        },
      }) as never;
    },
  );

  // ---- GET /api/report/:token/pdf ---------------------------------------------------------------
  r.openapi(
    createRoute({
      method: "get",
      path: "/api/report/{token}/pdf",
      tags: ["public"],
      summary: "Client report as a PDF",
      description:
        "Same content as the report page (built from the same public report; no contact, note or money data). File name: business-ai-visibility-YYYY-MM-DD.pdf.",
      request: { params: z.object({ token: tokenParam }) },
      responses: {
        200: {
          description: "PDF",
          content: { "application/pdf": { schema: z.string().openapi({ format: "binary" }) } },
        },
        ...publicProblems,
        404: { description: "Not available", content: publicProblems[400].content },
      },
    }),
    async (c) => {
      const { token } = c.req.valid("param");
      const db = c.get("db");
      const found = await getPublicReportByToken(db, token, { matches: timingSafeEqual });
      if (!found) throw notFound();

      // PNG and JPEG are embedded (the PDF library cannot read WebP); big files are skipped so a
      // report can never exhaust the Worker's memory. Skipped files stay in the online report.
      const images: PdfImage[] = [];
      let budget = PDF_IMAGE_BUDGET_BYTES;
      for (const e of found.evidence) {
        const type =
          e.contentType === "image/png" ? "png" : e.contentType === "image/jpeg" ? "jpg" : null;
        if (!type) continue;
        const file = await getPublicEvidenceFile(db, token, e.id, { matches: timingSafeEqual });
        const obj = file ? await c.env.EVIDENCE.get(file.r2Key) : null;
        if (!obj || obj.size > budget) continue;
        budget -= obj.size;
        images.push({ id: e.id, type, bytes: new Uint8Array(await obj.arrayBuffer()) });
      }

      const { bytes } = await renderReportPdf(found, images);
      return new Response(bytes, {
        status: 200,
        headers: {
          "content-type": "application/pdf",
          "content-disposition": `attachment; filename="${reportFileName(found.date || toIsoDate(Date.now()))}"`,
          "content-length": String(bytes.byteLength),
          "x-content-type-options": "nosniff",
        },
      }) as never;
    },
  );

  return r;
}

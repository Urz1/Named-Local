import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  addEvidence,
  deleteEvidence,
  getEvidence,
  getLead,
  listEvidence,
  updateEvidence,
} from "@named-local/db";
import type { AppEnv } from "../../env";
import { record } from "../../lib/audit";
import { ApiProblem, adminProblems } from "../../lib/problem";
import {
  EVIDENCE_MAX_BYTES,
  EVIDENCE_TYPES,
  type EvidenceType,
  keyBelongsToLead,
  newEvidenceKey,
  PRESIGN_SECONDS,
  presign,
  r2Configured,
} from "../../lib/r2";
import {
  evidenceConfirmInput,
  evidencePatchInput,
  evidencePresignInput,
  evidencePresignResponse,
  evidenceSchema,
  idParam,
  okSchema,
} from "../../lib/schemas";
import { json, jsonBody, notFound, orNotFound, SESSION_SECURITY } from "./shared";

const unavailable = () =>
  new ApiProblem(503, "Uploads unavailable", "File storage is not configured.", {
    slug: "unavailable",
  });

export function evidenceRoutes(hook: ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]) {
  const r = new OpenAPIHono<AppEnv>(hook);
  const base = { tags: ["evidence"], security: SESSION_SECURITY };

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/leads/{id}/evidence",
      summary: "List evidence files for a lead",
      request: { params: idParam },
      responses: { 200: json(z.array(evidenceSchema)), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      if (!(await getLead(c.get("db"), id))) notFound("Lead");
      return c.json(await listEvidence(c.get("db"), id), 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/leads/{id}/evidence/presign",
      summary:
        "Step 1: get a short-lived presigned R2 PUT URL (png, jpeg, webp or pdf, max 10 MiB)",
      description:
        "The server chooses the object key. Upload the file to `uploadUrl` with the returned headers, then call `POST /leads/{id}/evidence` to confirm it.",
      request: { params: idParam, body: jsonBody(evidencePresignInput) },
      responses: { 200: json(evidencePresignResponse), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      if (!r2Configured(c.env)) throw unavailable();
      if (!(await getLead(c.get("db"), id))) notFound("Lead");
      const { contentType } = c.req.valid("json");
      const key = newEvidenceKey(id, contentType as EvidenceType);
      const uploadUrl = await presign(c.env, "PUT", key, { "content-type": contentType });
      return c.json(
        {
          key,
          method: "PUT" as const,
          uploadUrl,
          headers: { "content-type": contentType },
          expiresInSeconds: PRESIGN_SECONDS,
        },
        200,
      );
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/leads/{id}/evidence",
      summary: "Step 2: confirm an uploaded object and record it",
      description:
        "The object must exist in R2 under this lead's key prefix, be an allowed type and at most 10 MiB; otherwise it is deleted from R2 and the request is rejected.",
      request: { params: idParam, body: jsonBody(evidenceConfirmInput) },
      responses: { 201: json(evidenceSchema, "Recorded"), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      if (!(await getLead(c.get("db"), id))) notFound("Lead");
      if (!keyBelongsToLead(body.key, id)) {
        throw new ApiProblem(400, "Invalid key", undefined, { slug: "invalid-key" });
      }
      const head = await c.env.EVIDENCE.head(body.key);
      if (!head)
        throw new ApiProblem(409, "Upload not found", "Upload the file first.", {
          slug: "no-upload",
        });
      const type = head.httpMetadata?.contentType ?? "";
      if (!(type in EVIDENCE_TYPES) || head.size > EVIDENCE_MAX_BYTES) {
        await c.env.EVIDENCE.delete(body.key);
        throw new ApiProblem(
          422,
          "File rejected",
          "Wrong type or larger than 10 MiB; the upload was removed.",
          { slug: "file-rejected" },
        );
      }
      const rowId = await orNotFound(
        addEvidence(
          c.get("db"),
          {
            leadId: id,
            checkId: body.checkId ?? null,
            r2Key: body.key,
            contentType: type,
            sizeBytes: head.size,
            q: body.q ?? null,
            tool: body.tool ?? null,
            caption: body.caption ?? null,
          },
          Date.now(),
        ),
      );
      await record(c, "evidence.add", "lead", id, { evidenceId: rowId, bytes: head.size });
      const row = await getEvidence(c.get("db"), rowId);
      if (!row) notFound("Evidence");
      return c.json(row, 201);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/evidence/{id}/url",
      summary: "Short-lived presigned download URL",
      request: { params: idParam },
      responses: {
        200: json(z.object({ url: z.string(), expiresInSeconds: z.number().int() })),
        ...adminProblems,
      },
    }),
    async (c) => {
      if (!r2Configured(c.env)) throw unavailable();
      const row = await getEvidence(c.get("db"), c.req.valid("param").id);
      if (!row) notFound("Evidence");
      return c.json(
        { url: await presign(c.env, "GET", row.r2Key), expiresInSeconds: PRESIGN_SECONDS },
        200,
      );
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "patch",
      path: "/evidence/{id}",
      summary: "Edit a screenshot's caption and whether the client sees it in their report",
      description:
        "Screenshots are private until `inReport` is set. Only PNG, JPEG and WebP images can be shown to a client.",
      request: { params: idParam, body: jsonBody(evidencePatchInput) },
      responses: { 200: json(evidenceSchema), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const patch = c.req.valid("json");
      const current = await getEvidence(c.get("db"), id);
      if (!current) notFound("Evidence");
      if (patch.inReport && !current.contentType.startsWith("image/")) {
        throw new ApiProblem(422, "Images only", "Only images can be shown in a client report.", {
          slug: "not-an-image",
        });
      }
      const row = await orNotFound(updateEvidence(c.get("db"), id, patch));
      await record(c, "evidence.update", "lead", row.leadId, {
        evidenceId: id,
        inReport: patch.inReport,
      });
      return c.json(row, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "delete",
      path: "/evidence/{id}",
      summary: "Delete an evidence file (database row and R2 object)",
      request: { params: idParam },
      responses: { 200: json(okSchema), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      // File first, row second: if the file delete fails the row is still there to retry, and a
      // failure after it leaves only a row whose file is gone (never an unreferenced file).
      const existing = await getEvidence(c.get("db"), id);
      if (!existing) notFound("Evidence");
      await c.env.EVIDENCE.delete(existing.r2Key);
      const row = await orNotFound(deleteEvidence(c.get("db"), id));
      await record(c, "evidence.delete", "lead", row.leadId, { evidenceId: id });
      return c.json({ ok: true as const }, 200);
    },
  );

  return r;
}

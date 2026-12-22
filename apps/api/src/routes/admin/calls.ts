import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { addCall, deleteCall, getLead, listCalls } from "@named-local/db";
import type { AppEnv } from "../../env";
import { record } from "../../lib/audit";
import { adminProblems } from "../../lib/problem";
import { callInputSchema, callSchema, idParam, okSchema } from "../../lib/schemas";
import { json, jsonBody, notFound, orNotFound, SESSION_SECURITY } from "./shared";

export function callRoutes(hook: ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]) {
  const r = new OpenAPIHono<AppEnv>(hook);
  const base = { tags: ["calls"], security: SESSION_SECURITY };

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/leads/{id}/calls",
      summary: "Call log for a lead, newest first",
      request: { params: idParam },
      responses: { 200: json(z.array(callSchema)), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      if (!(await getLead(c.get("db"), id))) notFound("Lead");
      return c.json(await listCalls(c.get("db"), id), 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/leads/{id}/calls",
      summary: "Log a call (outcome, notes, next follow-up date)",
      request: { params: idParam, body: jsonBody(callInputSchema) },
      responses: { 201: json(callSchema, "Logged"), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const row = await orNotFound(addCall(c.get("db"), id, c.req.valid("json"), Date.now()));
      await record(c, "call.add", "lead", id, { callId: row.id, outcome: row.outcome });
      return c.json(row, 201);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "delete",
      path: "/calls/{id}",
      summary: "Delete a call log entry",
      request: { params: idParam },
      responses: { 200: json(okSchema), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const row = await orNotFound(deleteCall(c.get("db"), id));
      await record(c, "call.delete", "lead", row.leadId, { callId: id });
      return c.json({ ok: true as const }, 200);
    },
  );

  return r;
}

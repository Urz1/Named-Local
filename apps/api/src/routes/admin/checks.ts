import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  addCheck,
  deleteCheck,
  getCheck,
  listTasks,
  setTask,
  updateCheck,
  upsertResults,
} from "@named-local/db";
import type { AppEnv } from "../../env";
import { record } from "../../lib/audit";
import { adminProblems } from "../../lib/problem";
import {
  bulkResultsInput,
  checkInputSchema,
  checkWriteResponse,
  idParam,
  okSchema,
  taskInputSchema,
  tasksResponse,
} from "../../lib/schemas";
import { json, jsonBody, notFound, orNotFound, SESSION_SECURITY } from "./shared";

export function checkRoutes(hook: ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]) {
  const r = new OpenAPIHono<AppEnv>(hook);
  const base = { tags: ["checks"], security: SESSION_SECURITY };

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/leads/{id}/checks",
      summary: "Record a check (baseline, day14, day30, extra)",
      description:
        "The AI part of the score is computed here from the result cells (40 × named / runs); the client never supplies it. Score out of 100: 40 AI mentions / 20 Google profile / 15 reviews / 10 listings / 15 website.",
      request: { params: idParam, body: jsonBody(checkInputSchema) },
      responses: { 201: json(checkWriteResponse, "Created"), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const out = await orNotFound(addCheck(c.get("db"), id, c.req.valid("json"), Date.now()));
      await record(c, "check.create", "check", out.check.id, {
        leadId: id,
        kind: out.check.kind,
        total: out.score.total,
      });
      return c.json(out, 201);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "put",
      path: "/checks/{id}",
      summary: "Edit a check (replaces its manual scores and all result cells atomically)",
      request: { params: idParam, body: jsonBody(checkInputSchema) },
      responses: { 200: json(checkWriteResponse), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const out = await orNotFound(updateCheck(c.get("db"), id, c.req.valid("json"), Date.now()));
      await record(c, "check.update", "check", id, {
        leadId: out.check.leadId,
        total: out.score.total,
      });
      return c.json(out, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "put",
      path: "/checks/{id}/results",
      summary: "Bulk upsert result cells; the AI score is recomputed from every stored cell",
      request: { params: idParam, body: jsonBody(bulkResultsInput) },
      responses: { 200: json(checkWriteResponse), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { results } = c.req.valid("json");
      const out = await orNotFound(upsertResults(c.get("db"), id, results, Date.now()));
      await record(c, "check.results", "check", id, {
        leadId: out.check.leadId,
        cells: results.length,
        total: out.score.total,
      });
      return c.json(out, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "delete",
      path: "/checks/{id}",
      summary: "Delete a check and its results",
      request: { params: idParam },
      responses: { 200: json(okSchema), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const existing = await getCheck(c.get("db"), id);
      if (!existing) notFound("Check");
      await orNotFound(deleteCheck(c.get("db"), id));
      await record(c, "check.delete", "check", id, {
        leadId: existing.leadId,
        kind: existing.kind,
      });
      return c.json({ ok: true as const }, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "put",
      path: "/leads/{id}/tasks",
      summary: "Set one of the 13 delivery tasks done / not done",
      description:
        "Idempotent set (not a blind flip), so concurrent or repeated requests converge to the last value written.",
      request: { params: idParam, body: jsonBody(taskInputSchema) },
      responses: { 200: json(tasksResponse), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { key, done } = c.req.valid("json");
      await orNotFound(setTask(c.get("db"), id, key, done, Date.now()));
      await record(c, "task.set", "lead", id, { key, done });
      return c.json({ tasks: await listTasks(c.get("db"), id) }, 200);
    },
  );

  return r;
}

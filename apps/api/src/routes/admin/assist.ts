import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  ASSIST_LIMITS,
  ASSIST_NOTE,
  ASSIST_TOOLS,
  type AssistTool,
  assistSettingsSchema,
  checkKindSchema,
  isoDateSchema,
  planAssist,
  questionNumberSchema,
  resolvePricing,
  toIsoDate,
  toolSchema,
} from "@named-local/core";
import {
  appliedCells,
  applyVerified,
  assistSpend,
  cancelJob,
  createAssistJob,
  getAssistSettings,
  getJob,
  getLead,
  getRun,
  latestJob,
  listAliases,
  listJobRuns,
  requeueRuns,
  reviewRun,
  saveAssistSettings,
  setAliases,
  toRunView,
  verifyCell,
} from "@named-local/db";
import { assistStatus } from "../../assist/config";
import type { AppEnv } from "../../env";
import { record } from "../../lib/audit";
import { ApiProblem, adminProblems } from "../../lib/problem";
import { idParam } from "../../lib/schemas";
import { json, jsonBody, notFound, orNotFound, SESSION_SECURITY } from "./shared";

const micros = z.number().int().nonnegative();

const statusSchema = z
  .object({
    availableTools: z.array(toolSchema),
    missing: z.array(z.string()),
    queueBound: z.boolean(),
    pricingOverridden: z.boolean(),
    pricingError: z.string().nullable(),
  })
  .openapi("AssistStatus");

const settingsResponse = z
  .object({
    settings: assistSettingsSchema,
    status: statusSchema,
    limits: z.object({ perCheckMaxMicros: micros, perDayMaxMicros: micros }),
    note: z.string(),
  })
  .openapi("AssistSettings");

const amb = z.object({ name: z.string(), position: z.number().int(), score: z.number() });
export const assistRunSchema = z
  .object({
    id: z.number().int(),
    jobId: z.number().int(),
    q: questionNumberSchema,
    tool: toolSchema,
    run: z.number().int(),
    source: z.literal("api"),
    status: z.enum(["pending", "running", "ok", "error", "skipped_budget", "cancelled"]),
    error: z.string().nullable(),
    provider: z.string().nullable(),
    model: z.string().nullable(),
    modelVersion: z.string().nullable(),
    citations: z.array(z.string()),
    suggestedNamed: z.boolean().nullable(),
    reviewedNamed: z.boolean().nullable(),
    finalNamed: z.boolean().nullable(),
    review: z.enum(["unreviewed", "verified", "rejected"]),
    needsConfirm: z.boolean(),
    ownPosition: z.number().int().nullable(),
    matchedName: z.string().nullable(),
    ambiguous: z.array(amb),
    competitors: z.array(z.string()),
    citesWebsite: z.boolean(),
    costMicros: micros,
    appliedCheckId: z.number().int().nullable(),
    askedAt: z.number().int().nullable(),
  })
  .openapi("AssistRun");

const jobSchema = z
  .object({
    id: z.number().int(),
    kind: checkKindSchema,
    status: z.enum(["queued", "running", "done", "cancelled"]),
    estimateMicros: micros,
    createdAt: z.number().int(),
    updatedAt: z.number().int(),
  })
  .openapi("AssistJob");

const overviewSchema = z
  .object({
    job: jobSchema.nullable(),
    runs: z.array(assistRunSchema),
    spend: z.object({ jobMicros: micros, dayMicros: micros }),
    caps: z.object({ perCheckMicros: micros, perDayMicros: micros }),
    aliases: z.array(z.string()),
    liveEnabled: z.boolean(),
    note: z.string(),
  })
  .openapi("AssistOverview");

const startInput = z
  .object({
    kind: checkKindSchema.default("baseline"),
    /** true = plan and estimate only. Nothing is queued, nothing is called, nothing is spent. */
    dryRun: z.boolean().default(true),
  })
  .openapi("AssistStart");

const planSchema = z
  .object({
    dryRun: z.boolean(),
    runs: z.number().int(),
    perTool: z.record(z.string(), z.number().int()),
    estimateMicros: micros,
    affordableRuns: z.number().int(),
    affordableMicros: micros,
    fitsAll: z.boolean(),
    limitedBy: z.enum(["per_check", "per_day"]).nullable(),
    caps: z.object({ perCheckMicros: micros, perDayMicros: micros }),
    spentTodayMicros: micros,
    liveEnabled: z.boolean(),
    availableTools: z.array(toolSchema),
    blockers: z.array(z.string()),
    job: jobSchema.nullable(),
    note: z.string(),
  })
  .openapi("AssistPlan");

const reviewInput = z
  .discriminatedUnion("action", [
    z.object({
      action: z.literal("verify"),
      /** Required when the answer named a similar business and the machine did not decide. */
      named: z.boolean().optional(),
      addAlias: z.boolean().optional(),
    }),
    z.object({ action: z.literal("reject") }),
    z.object({ action: z.literal("reset") }),
  ])
  .openapi("AssistReview");

const applyInput = z
  .object({
    checkId: z.number().int().positive().optional(),
    kind: checkKindSchema.optional(),
    date: isoDateSchema.optional(),
    allowPartial: z.boolean().optional(),
    dryRun: z.boolean().default(true),
  })
  .openapi("AssistApply");

const cellSchema = z.object({
  q: z.number().int(),
  tool: z.string(),
  runs: z.number().int(),
  named: z.number().int(),
});
const applyResult = z
  .object({
    dryRun: z.boolean(),
    cells: z.array(
      z.object({
        q: z.number().int(),
        tool: toolSchema,
        runs: z.number().int(),
        named: z.number().int(),
        who: z.string().nullable(),
        sources: z.string().nullable(),
      }),
    ),
    overwrites: z.array(cellSchema),
    partial: z.array(
      z.object({ q: z.number().int(), tool: z.string(), verified: z.number().int() }),
    ),
    verifiedRuns: z.number().int(),
    excludedRuns: z.number().int(),
    checkId: z.number().int().nullable(),
  })
  .openapi("AssistApplyResult");

const runDetail = assistRunSchema
  .extend({ question: z.string(), rawAnswer: z.string().nullable() })
  .openapi("AssistRunDetail");

const withConflict = {
  ...adminProblems,
  409: adminProblems[404],
} as const;

const runIdParam = z.object({
  id: z.coerce
    .number()
    .int()
    .positive()
    .openapi({ param: { name: "id", in: "path" } }),
});

export function assistRoutes(hook: ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]) {
  const r = new OpenAPIHono<AppEnv>(hook);
  const base = { tags: ["assist"], security: SESSION_SECURITY };

  const caps = (s: { perCheckCapMicros: number; perDayCapMicros: number }) => ({
    perCheckMicros: s.perCheckCapMicros,
    perDayMicros: s.perDayCapMicros,
  });

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/assist/settings",
      summary: "Assisted-check settings, spending caps and which tools are configured",
      responses: { 200: json(settingsResponse), ...adminProblems },
    }),
    async (c) =>
      c.json(
        {
          settings: await getAssistSettings(c.get("db")),
          status: assistStatus(c.env),
          limits: {
            perCheckMaxMicros: ASSIST_LIMITS.perCheckMaxMicros,
            perDayMaxMicros: ASSIST_LIMITS.perDayMaxMicros,
          },
          note: ASSIST_NOTE,
        },
        200,
      ),
  );

  r.openapi(
    createRoute({
      ...base,
      method: "put",
      path: "/assist/settings",
      summary: "Change the caps, switch live calls on/off, switch the morning digest on/off",
      description:
        "Live calls are OFF by default. Caps can never exceed the hard ceilings in `limits`, whatever is sent.",
      request: { body: jsonBody(assistSettingsSchema) },
      responses: { 200: json(settingsResponse), ...adminProblems },
    }),
    async (c) => {
      const next = c.req.valid("json");
      const before = await getAssistSettings(c.get("db"));
      const saved = await saveAssistSettings(c.get("db"), next, Date.now());
      await record(c, "assist.settings", "assist", 1, {
        liveEnabled: [before.liveEnabled, saved.liveEnabled],
        perCheckCapMicros: [before.perCheckCapMicros, saved.perCheckCapMicros],
        perDayCapMicros: [before.perDayCapMicros, saved.perDayCapMicros],
        digestEnabled: [before.digestEnabled, saved.digestEnabled],
      });
      return c.json(
        {
          settings: saved,
          status: assistStatus(c.env),
          limits: {
            perCheckMaxMicros: ASSIST_LIMITS.perCheckMaxMicros,
            perDayMaxMicros: ASSIST_LIMITS.perDayMaxMicros,
          },
          note: ASSIST_NOTE,
        },
        200,
      );
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/leads/{id}/assist",
      summary: "Latest assisted check for a lead: runs, spend, caps, aliases",
      request: { params: idParam },
      responses: { 200: json(overviewSchema), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const db = c.get("db");
      if (!(await getLead(db, id))) notFound("Lead");
      const [settings, job, aliases] = await Promise.all([
        getAssistSettings(db),
        latestJob(db, id),
        listAliases(db, id),
      ]);
      const spend = await assistSpend(db, job?.id ?? null, toIsoDate(Date.now()));
      return c.json(
        {
          job: job ?? null,
          runs: job ? await listJobRuns(db, job.id) : [],
          spend,
          caps: caps(settings),
          aliases,
          liveEnabled: settings.liveEnabled,
          note: ASSIST_NOTE,
        },
        200,
      );
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "put",
      path: "/leads/{id}/assist/aliases",
      summary: "Other names this business goes by (used when matching answers)",
      request: {
        params: idParam,
        body: jsonBody(z.object({ aliases: z.array(z.string().max(120)).max(10) })),
      },
      responses: { 200: json(z.object({ aliases: z.array(z.string()) })), ...withConflict },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const aliases = await orNotFound(setAliases(c.get("db"), id, c.req.valid("json").aliases));
      await record(c, "assist.aliases", "lead", id, { count: aliases.length });
      return c.json({ aliases }, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/leads/{id}/assist/jobs",
      summary: "Plan (dry run, the default) or start an assisted check",
      description:
        "Asks the 10 questions x 3 API-backed tools x 3 runs through a queue. Google AI is never included (no API). With `dryRun: true` nothing is queued or called and the response is the plan with its estimated cost. A real start needs live calls switched on in settings and refuses while another job for this lead is open.",
      request: { params: idParam, body: jsonBody(startInput) },
      responses: {
        200: json(planSchema, "Plan"),
        202: json(planSchema, "Started"),
        ...withConflict,
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { kind, dryRun } = c.req.valid("json");
      const db = c.get("db");
      const lead = await getLead(db, id);
      if (!lead) notFound("Lead");
      const settings = await getAssistSettings(db);
      const status = assistStatus(c.env);
      const now = Date.now();
      const today = toIsoDate(now);
      const spentToday = (await assistSpend(db, null, today)).dayMicros;
      const tools: AssistTool[] = ASSIST_TOOLS.filter((t) => status.availableTools.includes(t));
      // Plan against ALL assist tools when nothing is configured, so a dry run still shows the cost.
      const planTools = tools.length > 0 ? tools : [...ASSIST_TOOLS];
      const plan = planAssist({
        city: lead.city?.trim() || "your city",
        trade: lead.trade,
        tools: planTools,
        pricing: resolvePricing(c.env.ASSIST_PRICING_JSON).pricing,
        caps: caps(settings),
        spent: { checkMicros: 0, dayMicros: spentToday },
      });

      const open = await latestJob(db, id);
      const blockers: string[] = [];
      if (!lead.city?.trim()) blockers.push("Add the lead's city first: the questions need it.");
      if (tools.length === 0)
        blockers.push("No tool is configured (see missing variables in settings).");
      if (!c.env.ASSIST_QUEUE) blockers.push("The queue binding is not configured.");
      if (!settings.liveEnabled)
        blockers.push("Live calls are switched off in settings (dry-run only).");
      if (open && (open.status === "queued" || open.status === "running"))
        blockers.push("Another assisted check for this lead is still running.");
      if (plan.affordableRuns === 0) blockers.push("The budget caps leave room for nothing.");

      const summary = {
        runs: plan.runs.length,
        perTool: Object.fromEntries(
          planTools.map((t) => [t, plan.runs.filter((x) => x.tool === t).length]),
        ),
        estimateMicros: plan.estimateMicros,
        affordableRuns: plan.affordableRuns,
        affordableMicros: plan.affordableMicros,
        fitsAll: plan.fitsAll,
        limitedBy: plan.limitedBy,
        caps: caps(settings),
        spentTodayMicros: spentToday,
        liveEnabled: settings.liveEnabled,
        availableTools: tools,
        blockers,
        note: ASSIST_NOTE,
      };
      if (dryRun) return c.json({ dryRun: true as const, ...summary, job: null }, 200);

      if (blockers.length > 0) {
        throw new ApiProblem(409, "Cannot start", blockers.join(" "), { slug: "assist-blocked" });
      }
      const queue = c.env.ASSIST_QUEUE;
      if (!queue) throw new ApiProblem(409, "Cannot start", "The queue binding is not configured.");
      const { job, runIds } = await orNotFound(
        createAssistJob(db, id, kind, plan.runs, plan.estimateMicros, now),
      );
      try {
        for (let i = 0; i < runIds.length; i += 100) {
          await queue.sendBatch(runIds.slice(i, i + 100).map((runId) => ({ body: { runId } })));
        }
      } catch {
        await cancelJob(db, job.id, Date.now());
        throw new ApiProblem(502, "Queue unavailable", "Nothing was asked or spent. Try again.", {
          slug: "queue-unavailable",
        });
      }
      await record(c, "assist.start", "lead", id, {
        jobId: job.id,
        runs: runIds.length,
        estimateMicros: plan.estimateMicros,
        perCheckCapMicros: settings.perCheckCapMicros,
        perDayCapMicros: settings.perDayCapMicros,
      });
      return c.json({ dryRun: false as const, ...summary, job }, 202);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/assist/jobs/{id}/cancel",
      summary: "Stop queued runs of a job (runs already in flight finish and are recorded)",
      request: { params: runIdParam },
      responses: { 200: json(z.object({ cancelled: z.number().int() })), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      if (!(await getJob(c.get("db"), id))) notFound("Job");
      const cancelled = await cancelJob(c.get("db"), id, Date.now());
      await record(c, "assist.cancel", "assist_job", id, { cancelled });
      return c.json({ cancelled }, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/assist/jobs/{id}/retry",
      summary: "Queue failed, budget-skipped and cancelled runs again (budget is checked again)",
      request: { params: runIdParam },
      responses: { 200: json(z.object({ queued: z.number().int() })), ...withConflict },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const db = c.get("db");
      if (!(await getJob(db, id))) notFound("Job");
      const settings = await getAssistSettings(db);
      if (!settings.liveEnabled || !c.env.ASSIST_QUEUE) {
        throw new ApiProblem(
          409,
          "Cannot retry",
          "Live calls are off or the queue is not configured.",
          {
            slug: "assist-blocked",
          },
        );
      }
      const ids = await requeueRuns(db, id, Date.now());
      for (let i = 0; i < ids.length; i += 100) {
        await c.env.ASSIST_QUEUE.sendBatch(
          ids.slice(i, i + 100).map((runId) => ({ body: { runId } })),
        );
      }
      await record(c, "assist.retry", "assist_job", id, { queued: ids.length });
      return c.json({ queued: ids.length }, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/assist/runs/{id}",
      summary: "One run with the full raw answer, for the review screen",
      request: { params: runIdParam },
      responses: { 200: json(runDetail), ...adminProblems },
    }),
    async (c) => {
      const row = await getRun(c.get("db"), c.req.valid("param").id);
      if (!row) notFound("Run");
      return c.json({ ...toRunView(row), question: row.question, rawAnswer: row.rawAnswer }, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "patch",
      path: "/assist/runs/{id}",
      summary: "Verify, correct, reject or reset one run",
      description:
        "Only VERIFIED runs can ever count toward a score. A run whose answer named a similar-but-not-equal business is undecided: `named` must be given to verify it.",
      request: { params: runIdParam, body: jsonBody(reviewInput) },
      responses: { 200: json(assistRunSchema), ...withConflict },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      const out = await orNotFound(reviewRun(c.get("db"), id, body, Date.now()));
      await record(c, `assist.${body.action}`, "assist_run", id, {
        ...(body.action === "verify" && body.named !== undefined ? { named: body.named } : {}),
      });
      return c.json(out, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/assist/jobs/{id}/cells/verify",
      summary: "Verify every decidable run of one question/tool cell in one go",
      request: {
        params: runIdParam,
        body: jsonBody(z.object({ q: questionNumberSchema, tool: toolSchema })),
      },
      responses: {
        200: json(z.object({ verified: z.number().int(), blocked: z.number().int() })),
        ...adminProblems,
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { q, tool } = c.req.valid("json");
      if (!(await getJob(c.get("db"), id))) notFound("Job");
      const out = await verifyCell(c.get("db"), id, q, tool, Date.now());
      await record(c, "assist.verify_cell", "assist_job", id, { q, tool, ...out });
      return c.json(out, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/assist/jobs/{id}/apply",
      summary: "Preview (default) or apply VERIFIED runs to a check",
      description:
        "Unreviewed and rejected runs are never used. A cell needs all 3 runs verified unless `allowPartial` is set. With no `checkId` a new check is created from `kind` and `date`; its Google profile, reviews, listings and website scores start at 0 and must be entered by hand.",
      request: { params: runIdParam, body: jsonBody(applyInput) },
      responses: { 200: json(applyResult), ...withConflict },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      const out = await orNotFound(applyVerified(c.get("db"), { jobId: id, ...body }, Date.now()));
      if (!body.dryRun) {
        await record(c, "assist.apply", "assist_job", id, {
          checkId: out.checkId,
          cells: out.cells.length,
          overwrites: out.overwrites.length,
          allowPartial: body.allowPartial === true,
        });
      }
      return c.json(out, 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/checks/{id}/assist",
      summary: "Which cells of this check came from verified API runs",
      request: { params: idParam },
      responses: {
        200: json(z.object({ cells: z.array(cellSchema), note: z.string() })),
        ...adminProblems,
      },
    }),
    async (c) =>
      c.json(
        { cells: await appliedCells(c.get("db"), c.req.valid("param").id), note: ASSIST_NOTE },
        200,
      ),
  );

  return r;
}

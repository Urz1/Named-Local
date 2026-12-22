/**
 * API-only Zod schemas (request queries, paging, response envelopes). Domain entities and their
 * validation rules live in @named-local/core and are re-used, never redefined here.
 */
import { z } from "@hono/zod-openapi";
import {
  adminLeadCreateSchema,
  adminLeadPatchSchema,
  callInputSchema,
  callOutcomeSchema,
  callSchema,
  checkInputSchema,
  checkSchema,
  evidenceSchema,
  isoDateSchema,
  leadSchema,
  planKeySchema,
  publicLeadInputSchema,
  publicReportSchema,
  questionNumberSchema,
  reportInputSchema,
  resultCellInputSchema,
  scoreSchema,
  statusSchema,
  taskInputSchema,
  taskSchema,
  toolSchema,
} from "@named-local/core";
import { LEAD_SORTS } from "@named-local/db";

export {
  adminLeadCreateSchema,
  adminLeadPatchSchema,
  callInputSchema,
  callSchema,
  checkInputSchema,
  checkSchema,
  evidenceSchema,
  leadSchema,
  publicLeadInputSchema,
  publicReportSchema,
  reportInputSchema,
  resultCellInputSchema,
  scoreSchema,
  taskInputSchema,
  taskSchema,
};

export const idParam = z.object({
  id: z.coerce
    .number()
    .int()
    .positive()
    .openapi({ param: { name: "id", in: "path" }, example: 1 }),
});

export const okSchema = z.object({ ok: z.literal(true) }).openapi("Ok");

const boolQuery = z
  .enum(["true", "false"])
  .transform((v) => v === "true")
  .optional();

export const leadListQuery = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .openapi({ description: "Matches business, contact, email, phone, city, website" }),
  status: statusSchema.optional(),
  plan: planKeySchema.optional(),
  paid: boolQuery.openapi({ type: "string", enum: ["true", "false"] }),
  source: z.string().trim().max(40).optional(),
  scope: z.enum(["active", "deleted", "all"]).default("active"),
  sort: z.enum(LEAD_SORTS).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    total: z.number().int(),
    page: z.number().int(),
    pageSize: z.number().int(),
  });

export const publicLeadAck = z.object({ ok: z.literal(true) }).openapi("LeadAck");

export const bulkResultsInput = z.object({
  results: z.array(resultCellInputSchema).min(1).max(40),
});

export const checkWriteResponse = z.object({ check: checkSchema, score: scoreSchema });

export const tasksResponse = z.object({ tasks: z.array(taskSchema) });

export const leadFullSchema = z.object({
  lead: leadSchema,
  checks: z.array(checkSchema),
  tasks: z.array(taskSchema),
  report: z
    .object({
      token: z.string(),
      published: z.boolean(),
      version: z.number().int(),
      summary: z.string(),
      gaps: z.array(z.string()),
      next: z.string(),
      publishedAt: z.number().int(),
      firstViewedAt: z
        .number()
        .int()
        .nullable()
        .openapi({ description: "First time the client opened the current link (receipt)" }),
    })
    .nullable(),
});

export const reportDraftSchema = z.object({
  summary: z.string(),
  gaps: z.array(z.string()),
  next: z.string(),
  updatedAt: z.number().int(),
});

export const adminReportSchema = z.object({
  draft: reportDraftSchema.nullable(),
  current: leadFullSchema.shape.report,
  url: z.string().nullable().openapi({ description: "Client link; present only while published" }),
});

export const publishInput = z.object({
  report: reportInputSchema.optional().openapi({ description: "Omit to publish the saved draft" }),
  notifyClient: z.boolean().default(false),
});

export const publishResponse = z.object({
  token: z.string(),
  version: z.number().int(),
  url: z.string(),
  emailQueued: z.boolean(),
});

export const evidencePresignInput = z.object({
  contentType: z.enum(["image/png", "image/jpeg", "image/webp", "application/pdf"]),
  sizeBytes: z
    .number()
    .int()
    .min(1)
    .max(10 * 1024 * 1024),
});
export const evidencePresignResponse = z.object({
  key: z.string(),
  method: z.literal("PUT"),
  uploadUrl: z.string(),
  headers: z.object({ "content-type": z.string() }),
  expiresInSeconds: z.number().int(),
});
export const evidenceConfirmInput = z.object({
  key: z.string().max(200),
  checkId: z.number().int().positive().nullish(),
  q: questionNumberSchema.nullish(),
  tool: toolSchema.nullish(),
  caption: z.string().trim().max(300).nullish(),
});

export const evidencePatchInput = z
  .object({
    caption: z.string().trim().max(300).nullable().optional(),
    /** true = a client may see this screenshot in their report. */
    inReport: z.boolean().optional(),
  })
  .strict();

export const auditQuery = z.object({
  entity: z.string().max(40).optional(),
  entityId: z.string().max(40).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export const auditRowSchema = z.object({
  id: z.number().int(),
  at: z.number().int(),
  actor: z.string(),
  action: z.string(),
  entity: z.string(),
  entityId: z.string().nullable(),
  meta: z.string().nullable(),
});

export const dashboardSchema = z
  .object({
    stages: z.record(statusSchema, z.number().int()),
    followups: z.array(
      z.object({
        id: z.number().int(),
        business: z.string(),
        city: z.string().nullable(),
        status: statusSchema,
        daysSinceUpdate: z.number().int(),
        reason: z.string(),
      }),
    ),
    dueCalls: z.array(
      z.object({
        leadId: z.number().int(),
        business: z.string(),
        city: z.string().nullable(),
        phone: z.string().nullable(),
        nextFollowUp: isoDateSchema,
        outcome: callOutcomeSchema,
        overdue: z.boolean(),
      }),
    ),
    delivery: z.array(
      z.object({
        id: z.number().int(),
        business: z.string(),
        city: z.string().nullable(),
        status: statusSchema,
        tasksDone: z.number().int(),
        tasksTotal: z.number().int(),
        hasBaseline: z.boolean(),
        hasDay14: z.boolean(),
        hasDay30: z.boolean(),
        lastCheckDate: isoDateSchema.nullable(),
        lastScore: z.number().int().nullable(),
      }),
    ),
    revenue: z.object({
      collectedCents: z.number().int(),
      invoicedCents: z.number().int(),
      pipelineCents: z.number().int(),
      mrrCents: z.number().int(),
      paidClients: z.array(
        z.object({
          id: z.number().int(),
          business: z.string(),
          amountCents: z.number().int(),
          plan: planKeySchema.nullable(),
          payDate: z.string().nullable(),
          mgmtCents: z.number().int(),
        }),
      ),
    }),
    numbers: z.object({
      totalLeads: z.number().int(),
      newLeads: z.number().int(),
      freeChecks: z.number().int(),
      callsBooked: z.number().int(),
      won: z.number().int(),
      lost: z.number().int(),
      collectedCents: z.number().int(),
      invoicedCents: z.number().int(),
      pipelineCents: z.number().int(),
      mrrCents: z.number().int(),
      watchClients: z.number().int(),
      tasksDoneTotal: z.number().int(),
      tasksTotalTotal: z.number().int(),
    }),
  })
  .openapi("Dashboard");

export const statsSchema = z.object({
  total: z.number().int(),
  byStatus: z.record(statusSchema, z.number().int()),
  revenueCents: z.number().int(),
  mrrCents: z.number().int(),
  clients: z.number().int(),
});

export const exportQuery = z.object({
  format: z.enum(["json", "csv"]).default("json"),
  includeDeleted: boolQuery.openapi({ type: "string", enum: ["true", "false"] }),
});

export const importQuery = z.object({
  allowExisting: boolQuery.openapi({ type: "string", enum: ["true", "false"] }),
});

const backupResult = z.object({
  q: questionNumberSchema,
  tool: toolSchema,
  named: z.number().int().min(0),
  runs: z.number().int().min(1),
  who: z.string().nullish(),
  sources: z.string().nullish(),
});
/** Backup file v2 (what GET /export?format=json produces). Strict about shape; values re-validated on import. */
export const backupV2Schema = z.object({
  app: z.literal("Named Local"),
  version: z.literal(2),
  exportedAt: z.number().int(),
  leads: z
    .array(
      z.object({
        lead: leadSchema,
        checks: z.array(
          z.object({
            kind: checkInputSchema.shape.kind,
            date: isoDateSchema,
            gbp: z.number().int(),
            revs: z.number().int(),
            listings: z.number().int(),
            website: z.number().int(),
            notes: z.string().nullish(),
            createdAt: z.number().int(),
            results: z.array(backupResult),
          }),
        ),
        tasks: z.array(taskInputSchema),
        report: z
          .object({
            token: z.string().regex(/^[a-z0-9]{24,64}$/),
            published: z.boolean(),
            summary: z.string(),
            gaps: z.array(z.string()),
            next: z.string(),
            publishedAt: z.number().int(),
          })
          .nullable(),
      }),
    )
    .max(200),
});

/** Legacy (prototype) export: version 1. Converted by core `convertLegacyExport`, which validates. */
export const importBody = z
  .union([
    backupV2Schema,
    z.looseObject({ app: z.string().optional(), leads: z.array(z.unknown()).max(200) }),
  ])
  .openapi("ImportBody");

export const importResult = z.object({
  leads: z.number().int(),
  checks: z.number().int(),
  tasks: z.number().int(),
  reports: z.number().int(),
  warnings: z.array(z.string()),
});

export const purgeInput = z.object({
  olderThanDays: z.number().int().min(0).max(3650).default(30),
});
export const purgeResult = z.object({
  leads: z.number().int(),
  r2ObjectsDeleted: z.number().int(),
});

export const meSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  twoFactorEnabled: z.boolean(),
});

export const demoResult = z.object({ leads: z.number().int() });

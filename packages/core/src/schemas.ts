import { z } from "zod";
import {
  CALL_OUTCOMES,
  CHECK_KINDS,
  MAX_AMOUNT_CENTS,
  MAX_MONTHLY_CENTS,
  MAX_RUNS_PER_CELL,
  PLAN_KEYS,
  QUESTION_COUNT,
  REPORT_GAPS_MAX,
  SCORE_MAX,
  STATUSES,
  TASK_KEYS,
  TOOLS,
} from "./constants";
import { isIsoDate } from "./dates";
import { REPORT_TOKEN_LOOKUP_RE } from "./token";
import { TRADE_KEYS } from "./trades";

// ---------- primitives ----------

/** Trimmed text; "" and null become null. */
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const tradeSchema = z.enum(TRADE_KEYS);

export const isoDateSchema = z.string().refine(isIsoDate, "Expected a date as YYYY-MM-DD");
export const epochMsSchema = z.number().int().nonnegative();
const idSchema = z.number().int().positive();

export const toolSchema = z.enum(TOOLS);
export const statusSchema = z.enum(STATUSES);
export const checkKindSchema = z.enum(CHECK_KINDS);
export const planKeySchema = z.enum(PLAN_KEYS);
export const taskKeySchema = z.enum(TASK_KEYS);
export const questionNumberSchema = z.number().int().min(1).max(QUESTION_COUNT);
export const reportTokenSchema = z.string().regex(REPORT_TOKEN_LOOKUP_RE, "Invalid report token");

const businessSchema = z.string().trim().min(2, "Business name is required.").max(120);
const emailSchema = z
  .string()
  .trim()
  .max(160)
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "That email looks wrong.");
const phoneSchema = z
  .string()
  .trim()
  .max(60)
  .refine((p) => p.replace(/[^0-9]/g, "").length >= 7, "That phone number looks too short.");
const websiteSchema = z
  .string()
  .trim()
  .max(200)
  .refine((w) => !/\s/.test(w), "Website must not contain spaces.");

const blankToNull = <T extends z.ZodType>(s: T) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    s.nullish().transform((v) => v ?? null),
  );

// ---------- API inputs ----------

const attrText = (n: number) =>
  z
    .string()
    .trim()
    .max(n)
    .transform((v) => (v === "" ? null : v.toLowerCase()))
    .nullish()
    .transform((v) => v ?? null);

/** First-touch campaign attribution the public site captures from the landing URL. All optional. */
export const attributionSchema = z
  .object({
    utmSource: attrText(60),
    utmMedium: attrText(60),
    utmCampaign: attrText(100),
    utmContent: attrText(100),
    utmTerm: attrText(100),
    clickIdKind: z
      .enum(["gclid", "fbclid", "msclkid", "ttclid"])
      .nullish()
      .transform((v) => v ?? null),
    landingPath: z
      .string()
      .trim()
      .max(200)
      .nullish()
      .transform((v) => v ?? null),
    referrerHost: attrText(120),
  })
  .partial()
  .optional();
export type Attribution = NonNullable<z.infer<typeof attributionSchema>>;

/** Public lead form. `_hp` is the honeypot; the API drops the submission silently if it is set. */
export const publicLeadInputSchema = z
  .object({
    business: businessSchema,
    contact: optText(120),
    email: blankToNull(emailSchema),
    phone: blankToNull(phoneSchema),
    website: blankToNull(websiteSchema),
    city: optText(100),
    trade: tradeSchema.default("general"),
    note: optText(1000),
    attribution: attributionSchema,
    marketingOptOut: z.boolean().optional(),
    _hp: z.string().max(200).optional(),
    turnstileToken: z.string().max(2048).optional(),
  })
  .refine((v) => v.email !== null || v.phone !== null, {
    message: "Add an email or a phone number.",
    path: ["email"],
  });
export type PublicLeadInput = z.infer<typeof publicLeadInputSchema>;

const blankOr = (schema: z.ZodType<string>) =>
  z
    .string()
    .trim()
    .max(200)
    .refine((v) => v === "" || schema.safeParse(v).success, {
      error: (iss) => {
        const r = schema.safeParse(iss.input);
        return r.success ? "Invalid value." : (r.error.issues[0]?.message ?? "Invalid value.");
      },
    });

/**
 * The public free-check form as the browser edits it: plain strings only (an empty box is "").
 * Stricter than `publicLeadInputSchema` (city and email are required here); every value that
 * passes this schema also passes the API schema, which is asserted in schemas.test.ts.
 */
export const publicLeadFormSchema = z.object({
  business: businessSchema,
  contact: z.string().trim().max(120),
  city: z.string().trim().min(2, "Add your city.").max(100),
  trade: tradeSchema,
  email: z.string().trim().min(1, "Add your email so I can send the check.").pipe(emailSchema),
  phone: blankOr(phoneSchema),
  website: blankOr(websiteSchema),
  _hp: z.string().max(200),
});
export type PublicLeadFormValues = z.infer<typeof publicLeadFormSchema>;

export const adminLeadCreateSchema = z.object({
  business: businessSchema,
  contact: optText(120),
  email: blankToNull(emailSchema),
  phone: blankToNull(phoneSchema),
  website: blankToNull(websiteSchema),
  city: optText(100),
  trade: tradeSchema.optional(),
  rating: z
    .number()
    .min(0)
    .max(5)
    .nullish()
    .transform((v) => v ?? null),
  reviews: z
    .number()
    .int()
    .min(0)
    .max(100_000)
    .nullish()
    .transform((v) => v ?? null),
  notes: optText(2000),
  source: z.string().trim().min(1).max(40).default("manual"),
});
export type AdminLeadCreate = z.infer<typeof adminLeadCreateSchema>;

export const adminLeadPatchSchema = z
  .object({
    business: businessSchema,
    contact: optText(120),
    email: blankToNull(emailSchema),
    phone: blankToNull(phoneSchema),
    website: blankToNull(websiteSchema),
    city: optText(100),
    trade: tradeSchema,
    notes: optText(4000),
    rating: z.number().min(0).max(5).nullable(),
    reviews: z.number().int().min(0).max(100_000).nullable(),
    status: statusSchema,
    plan: planKeySchema.nullable(),
    paid: z.boolean(),
    amountCents: z.number().int().min(0).max(MAX_AMOUNT_CENTS),
    mgmtCents: z.number().int().min(0).max(MAX_MONTHLY_CENTS),
    payDate: isoDateSchema.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");
export type AdminLeadPatch = z.infer<typeof adminLeadPatchSchema>;

export const resultCellInputSchema = z
  .object({
    q: questionNumberSchema,
    tool: toolSchema,
    runs: z.number().int().min(1).max(MAX_RUNS_PER_CELL),
    named: z.number().int().min(0).max(MAX_RUNS_PER_CELL),
    who: optText(400),
    sources: optText(400),
  })
  .refine((r) => r.named <= r.runs, { message: "named cannot exceed runs", path: ["named"] });
export type ResultCellInput = z.infer<typeof resultCellInputSchema>;

export const checkInputSchema = z
  .object({
    kind: checkKindSchema,
    date: isoDateSchema,
    results: z.array(resultCellInputSchema).max(QUESTION_COUNT * TOOLS.length),
    gbp: z.number().int().min(0).max(SCORE_MAX.gbp),
    revs: z.number().int().min(0).max(SCORE_MAX.revs),
    listings: z.number().int().min(0).max(SCORE_MAX.listings),
    website: z.number().int().min(0).max(SCORE_MAX.website),
    notes: optText(2000),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.results.forEach((r, i) => {
      const k = `${r.q}:${r.tool}`;
      if (seen.has(k)) {
        ctx.addIssue({
          code: "custom",
          message: "Duplicate question/tool result",
          path: ["results", i],
        });
      }
      seen.add(k);
    });
  });
export type CheckInput = z.infer<typeof checkInputSchema>;

export const taskInputSchema = z.object({ key: taskKeySchema, done: z.boolean() });
export type TaskInput = z.infer<typeof taskInputSchema>;

const gapsSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.split("\n") : v),
  z
    .array(z.string())
    .transform((a) => a.map((g) => g.trim()).filter(Boolean))
    .pipe(z.array(z.string().max(300)).max(REPORT_GAPS_MAX)),
);

export const reportInputSchema = z.object({
  summary: z.string().trim().min(1).max(2000),
  gaps: gapsSchema,
  next: z.string().trim().max(1000).default(""),
});
export type ReportInput = z.infer<typeof reportInputSchema>;

// ---------- API outputs / entities ----------

export const leadSchema = z.object({
  id: idSchema,
  business: z.string(),
  contact: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  website: z.string().nullable(),
  city: z.string().nullable(),
  trade: tradeSchema,
  rating: z.number().nullable(),
  reviews: z.number().int().nullable(),
  source: z.string(),
  status: statusSchema,
  notes: z.string().nullable(),
  plan: planKeySchema.nullable(),
  amountCents: z.number().int(),
  paid: z.boolean(),
  mgmtCents: z.number().int(),
  payDate: isoDateSchema.nullable(),
  isDemo: z.boolean(),
  deletedAt: epochMsSchema.nullable(),
  createdAt: epochMsSchema,
  updatedAt: epochMsSchema,
});
export type Lead = z.infer<typeof leadSchema>;

export const resultSchema = z.object({
  id: idSchema,
  checkId: idSchema,
  q: questionNumberSchema,
  tool: toolSchema,
  named: z.number().int(),
  runs: z.number().int(),
  who: z.string().nullable(),
  sources: z.string().nullable(),
});
export type Result = z.infer<typeof resultSchema>;

export const scoreSchema = z.object({
  ai: z.number().int(),
  gbp: z.number().int(),
  revs: z.number().int(),
  listings: z.number().int(),
  website: z.number().int(),
  total: z.number().int(),
  named: z.number().int(),
  runs: z.number().int(),
});

export const checkSchema = z.object({
  id: idSchema,
  leadId: idSchema,
  kind: checkKindSchema,
  date: isoDateSchema,
  gbp: z.number().int(),
  revs: z.number().int(),
  listings: z.number().int(),
  website: z.number().int(),
  ai: z.number().int(),
  total: z.number().int(),
  notes: z.string().nullable(),
  createdAt: epochMsSchema,
  named: z.number().int(),
  runs: z.number().int(),
  results: z.array(resultSchema),
});
export type CheckWithResults = z.infer<typeof checkSchema>;

export const taskSchema = z.object({ key: taskKeySchema, label: z.string(), done: z.boolean() });

export const reportVersionSchema = z.object({
  version: z.number().int().positive(),
  summary: z.string(),
  gaps: z.array(z.string()),
  next: z.string(),
  createdAt: epochMsSchema,
});

export const evidenceSchema = z.object({
  id: idSchema,
  leadId: idSchema,
  checkId: idSchema.nullable(),
  r2Key: z.string(),
  contentType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  q: questionNumberSchema.nullable(),
  tool: toolSchema.nullable(),
  caption: z.string().nullable(),
  inReport: z.boolean(),
  createdAt: epochMsSchema,
});

export const scoreSummarySchema = scoreSchema.extend({
  kind: checkKindSchema,
  date: z.string(),
  share: z.number().int().nullable(),
});

export const publicReportSchema = z.object({
  business: z.string(),
  city: z.string(),
  date: z.string(),
  summary: z.string(),
  gaps: z.array(z.string()),
  next: z.string(),
  score: scoreSummarySchema.nullable(),
  baseline: scoreSummarySchema.nullable(),
  current: scoreSummarySchema.nullable(),
  checks: z.array(scoreSummarySchema),
  done: z.array(z.string()),
  competitors: z.array(z.object({ name: z.string(), n: z.number().int() })),
  evidence: z.array(
    z.object({
      id: idSchema,
      q: questionNumberSchema.nullable(),
      tool: toolSchema.nullable(),
      caption: z.string(),
      contentType: z.string(),
      /** Signed, expiring address (HMAC); only valid while the report is published. */
      url: z.string(),
      expiresAt: epochMsSchema,
    }),
  ),
});

export const apiErrorSchema = z.object({
  error: z.string(),
  issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});

// ---------- call log ----------

export const callOutcomeSchema = z.enum(CALL_OUTCOMES);

export const callInputSchema = z.object({
  outcome: callOutcomeSchema,
  notes: optText(1000),
  /** Next follow-up date (YYYY-MM-DD) or null when nothing is planned. */
  nextFollowUp: isoDateSchema.nullish().transform((v) => v ?? null),
});
export type CallInput = z.infer<typeof callInputSchema>;

export const callSchema = z.object({
  id: idSchema,
  leadId: idSchema,
  outcome: callOutcomeSchema,
  notes: z.string().nullable(),
  nextFollowUp: isoDateSchema.nullable(),
  createdAt: epochMsSchema,
});
export type CallLogEntry = z.infer<typeof callSchema>;

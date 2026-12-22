import {
  CALL_OUTCOMES,
  CHECK_KINDS,
  MAX_AMOUNT_CENTS,
  MAX_MONTHLY_CENTS,
  MAX_RUNS_PER_CELL,
  PLAN_KEYS,
  QUESTION_COUNT,
  SCORE_MAX,
  SCORE_TOTAL_MAX,
  STATUSES,
  TASK_KEYS,
  TOOLS,
  TRADE_KEYS,
} from "@named-local/core";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export * from "./auth-schema";

/** SQL list literal from trusted constants, e.g. ('a','b'). Never used with user input. */
const inList = (xs: readonly string[]) => sql.raw(`(${xs.map((x) => `'${x}'`).join(",")})`);
const DATE_GLOB = sql.raw("'[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'");

/** All timestamps are integer epoch milliseconds (UTC). All money is integer cents. */
export const leads = sqliteTable(
  "leads",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    business: text("business").notNull(),
    contact: text("contact"),
    email: text("email"),
    phone: text("phone"),
    website: text("website"),
    city: text("city"),
    /** Which trade pack the check questions and fix pack use. See packages/core/src/trades.ts. */
    trade: text("trade", { enum: TRADE_KEYS }).notNull().default("pool"),
    rating: real("rating"),
    reviews: integer("reviews"),
    source: text("source").notNull().default("manual"),
    /** First-touch attribution captured by the public site (ads, email, referrals). All optional. */
    utmSource: text("utm_source"),
    utmMedium: text("utm_medium"),
    utmCampaign: text("utm_campaign"),
    utmContent: text("utm_content"),
    utmTerm: text("utm_term"),
    /** Which ad click id was present (gclid, fbclid, msclkid, ttclid). The id itself is not stored. */
    clickIdKind: text("click_id_kind"),
    landingPath: text("landing_path"),
    referrerHost: text("referrer_host"),
    /** Marketing email opt-out for retention/nurture messages (never affects service emails). */
    marketingOptOut: integer("marketing_opt_out", { mode: "boolean" }).notNull().default(false),
    status: text("status", { enum: STATUSES }).notNull().default("new"),
    notes: text("notes"),
    plan: text("plan", { enum: PLAN_KEYS }),
    amountCents: integer("amount_cents").notNull().default(0),
    paid: integer("paid", { mode: "boolean" }).notNull().default(false),
    mgmtCents: integer("mgmt_cents").notNull().default(0),
    /** Calendar date YYYY-MM-DD. */
    payDate: text("pay_date"),
    isDemo: integer("is_demo", { mode: "boolean" }).notNull().default(false),
    /** Soft delete. Rows older than the retention window are removed by `db:purge`. */
    deletedAt: integer("deleted_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    check("leads_business_len", sql`length(${t.business}) between 2 and 120`),
    check("leads_status", sql`${t.status} in ${inList(STATUSES)}`),
    check("leads_plan", sql`${t.plan} is null or ${t.plan} in ${inList(PLAN_KEYS)}`),
    check("leads_rating", sql`${t.rating} is null or ${t.rating} between 0 and 5`),
    check("leads_reviews", sql`${t.reviews} is null or ${t.reviews} >= 0`),
    check("leads_amount", sql`${t.amountCents} between 0 and ${sql.raw(String(MAX_AMOUNT_CENTS))}`),
    check("leads_mgmt", sql`${t.mgmtCents} between 0 and ${sql.raw(String(MAX_MONTHLY_CENTS))}`),
    check("leads_pay_date", sql`${t.payDate} is null or ${t.payDate} glob ${DATE_GLOB}`),
    index("leads_status_idx").on(t.status),
    index("leads_deleted_idx").on(t.deletedAt),
    index("leads_demo_idx").on(t.isDemo),
    index("leads_created_idx").on(t.createdAt),
  ],
);

/** Money spent on ads or promotion, entered by the owner, so the admin can show cost per lead and per customer. */
export const adSpend = sqliteTable(
  "ad_spend",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** Calendar date YYYY-MM-DD the spend applies to. */
    date: text("date").notNull(),
    channel: text("channel").notNull(),
    campaign: text("campaign"),
    cents: integer("cents").notNull(),
    note: text("note"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    check("ad_spend_date", sql`${t.date} glob ${DATE_GLOB}`),
    check("ad_spend_cents", sql`${t.cents} between 0 and 100000000`),
    index("ad_spend_date_idx").on(t.date),
  ],
);

export const checks = sqliteTable(
  "checks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    leadId: integer("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: CHECK_KINDS }).notNull(),
    /** Calendar date YYYY-MM-DD the check was run. */
    date: text("date").notNull(),
    gbp: integer("gbp").notNull().default(0),
    revs: integer("revs").notNull().default(0),
    listings: integer("listings").notNull().default(0),
    website: integer("website").notNull().default(0),
    /** Derived by core `scoreCheck` when the check is written. */
    ai: integer("ai").notNull().default(0),
    total: integer("total").notNull().default(0),
    notes: text("notes"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    check("checks_kind", sql`${t.kind} in ${inList(CHECK_KINDS)}`),
    check("checks_date", sql`${t.date} glob ${DATE_GLOB}`),
    check("checks_gbp", sql`${t.gbp} between 0 and ${sql.raw(String(SCORE_MAX.gbp))}`),
    check("checks_revs", sql`${t.revs} between 0 and ${sql.raw(String(SCORE_MAX.revs))}`),
    check(
      "checks_listings",
      sql`${t.listings} between 0 and ${sql.raw(String(SCORE_MAX.listings))}`,
    ),
    check("checks_website", sql`${t.website} between 0 and ${sql.raw(String(SCORE_MAX.website))}`),
    check("checks_ai", sql`${t.ai} between 0 and ${sql.raw(String(SCORE_MAX.ai))}`),
    check("checks_total", sql`${t.total} between 0 and ${sql.raw(String(SCORE_TOTAL_MAX))}`),
    index("checks_lead_idx").on(t.leadId, t.date),
  ],
);

export const results = sqliteTable(
  "results",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    checkId: integer("check_id")
      .notNull()
      .references(() => checks.id, { onDelete: "cascade" }),
    /** Question number 1..10 (index into QUESTIONS + 1). */
    q: integer("q").notNull(),
    tool: text("tool", { enum: TOOLS }).notNull(),
    named: integer("named").notNull().default(0),
    runs: integer("runs").notNull(),
    who: text("who"),
    sources: text("sources"),
  },
  (t) => [
    uniqueIndex("results_cell_uq").on(t.checkId, t.q, t.tool),
    check("results_q", sql`${t.q} between 1 and ${sql.raw(String(QUESTION_COUNT))}`),
    check("results_tool", sql`${t.tool} in ${inList(TOOLS)}`),
    check("results_runs", sql`${t.runs} between 1 and ${sql.raw(String(MAX_RUNS_PER_CELL))}`),
    check("results_named", sql`${t.named} between 0 and ${t.runs}`),
  ],
);

export const tasks = sqliteTable(
  "tasks",
  {
    leadId: integer("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    key: text("key", { enum: TASK_KEYS }).notNull(),
    done: integer("done", { mode: "boolean" }).notNull().default(false),
    doneAt: integer("done_at"),
  },
  (t) => [
    // Composite primary key = unique (lead_id, key).
    primaryKey({ columns: [t.leadId, t.key] }),
    check("tasks_key", sql`${t.key} in ${inList(TASK_KEYS)}`),
  ],
);

/** One report per lead; the client link (token) stays stable across versions. */
export const reports = sqliteTable(
  "reports",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    leadId: integer("lead_id")
      .notNull()
      .unique()
      .references(() => leads.id, { onDelete: "cascade" }),
    /** 128-bit random, lowercase hex (32 chars). Legacy 24-char tokens only if imported with --keep-tokens. */
    token: text("token").notNull().unique(),
    /** false = unpublished/revoked: the public link answers 404 but the token and versions are kept. */
    published: integer("published", { mode: "boolean" }).notNull().default(true),
    /** Set when the token was regenerated; the previous link stops working immediately. */
    tokenRotatedAt: integer("token_rotated_at"),
    /** First time the client opened the CURRENT link (epoch ms). No counter, no IP, no user agent. */
    firstViewedAt: integer("first_viewed_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [check("reports_token_len", sql`length(${t.token}) >= 24`)],
);

/** Working copy of the report text. Never reachable from the public report endpoint. */
export const reportDrafts = sqliteTable("report_drafts", {
  leadId: integer("lead_id")
    .primaryKey()
    .references(() => leads.id, { onDelete: "cascade" }),
  summary: text("summary").notNull(),
  next: text("next").notNull().default(""),
  /** JSON array of strings (max 8, validated by core `reportInputSchema` before it is stored). */
  gaps: text("gaps").notNull().default("[]"),
  updatedAt: integer("updated_at").notNull(),
});

export const reportVersions = sqliteTable(
  "report_versions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    reportId: integer("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    summary: text("summary").notNull(),
    next: text("next").notNull().default(""),
    publishedAt: integer("published_at").notNull(),
  },
  (t) => [
    uniqueIndex("report_versions_uq").on(t.reportId, t.version),
    check("report_versions_version", sql`${t.version} >= 1`),
  ],
);

export const reportGaps = sqliteTable(
  "report_gaps",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    versionId: integer("version_id")
      .notNull()
      .references(() => reportVersions.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    text: text("text").notNull(),
  },
  (t) => [uniqueIndex("report_gaps_uq").on(t.versionId, t.position)],
);

/** Screenshots / proof stored in R2; this table only holds the keys. */
export const evidence = sqliteTable(
  "evidence",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    leadId: integer("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    checkId: integer("check_id").references(() => checks.id, { onDelete: "cascade" }),
    r2Key: text("r2_key").notNull().unique(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    q: integer("q"),
    tool: text("tool", { enum: TOOLS }),
    caption: text("caption"),
    /** Only evidence the owner explicitly marks is ever shown to a client. Default: private. */
    inReport: integer("in_report", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    check("evidence_size", sql`${t.sizeBytes} >= 0`),
    check(
      "evidence_q",
      sql`${t.q} is null or ${t.q} between 1 and ${sql.raw(String(QUESTION_COUNT))}`,
    ),
    index("evidence_lead_idx").on(t.leadId),
    index("evidence_check_idx").on(t.checkId),
  ],
);

/** Append-only. No foreign keys on purpose: entries must outlive the rows they describe. */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    at: integer("at").notNull(),
    /** Better Auth user id, or "system" / "cli". */
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    /** JSON text. Never put secrets or full client data here. */
    meta: text("meta"),
  },
  (t) => [index("audit_at_idx").on(t.at), index("audit_entity_idx").on(t.entity, t.entityId)],
);

/**
 * Failed-login backoff, keyed by sha256(lower-cased email) so unknown emails are throttled the
 * same way as real ones. A Workers Rate Limiting binding cannot do escalating lockout.
 */
export const loginThrottle = sqliteTable("login_throttle", {
  key: text("key").primaryKey(),
  failures: integer("failures").notNull().default(0),
  lockedUntil: integer("locked_until").notNull().default(0),
  lastFailureAt: integer("last_failure_at").notNull().default(0),
});

/** Outreach log: one row per call/message, with the date of the next planned follow-up. */
export const calls = sqliteTable(
  "calls",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    leadId: integer("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    outcome: text("outcome", { enum: CALL_OUTCOMES }).notNull(),
    notes: text("notes"),
    /** Calendar date YYYY-MM-DD, or null when nothing is planned. */
    nextFollowUp: text("next_follow_up"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("calls_lead_idx").on(t.leadId, t.createdAt),
    index("calls_follow_idx").on(t.nextFollowUp),
    check("calls_outcome", sql`${t.outcome} in ${inList(CALL_OUTCOMES)}`),
    check(
      "calls_follow_date",
      sql`${t.nextFollowUp} is null or ${t.nextFollowUp} glob ${DATE_GLOB}`,
    ),
  ],
);

// ------------------------------------------------------------------ assisted checks (Chunk 7)

export const ASSIST_JOB_STATUSES = ["queued", "running", "done", "cancelled"] as const;
export const ASSIST_RUN_STATUSES = [
  "pending",
  "running",
  "ok",
  "error",
  "skipped_budget",
  "cancelled",
] as const;
export type AssistRunStatus = (typeof ASSIST_RUN_STATUSES)[number];

/** Single-row settings (id = 1). No row = the safe defaults from core (live calls OFF). */
export const assistSettings = sqliteTable(
  "assist_settings",
  {
    id: integer("id").primaryKey(),
    liveEnabled: integer("live_enabled", { mode: "boolean" }).notNull().default(false),
    perCheckCapMicros: integer("per_check_cap_micros").notNull(),
    perDayCapMicros: integer("per_day_cap_micros").notNull(),
    digestEnabled: integer("digest_enabled", { mode: "boolean" }).notNull().default(true),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    check("assist_settings_single", sql`${t.id} = 1`),
    check("assist_settings_caps", sql`${t.perCheckCapMicros} >= 0 and ${t.perDayCapMicros} >= 0`),
  ],
);

/** Other names the business goes by, for name matching. `key` is the normalised form. */
export const leadAliases = sqliteTable(
  "lead_aliases",
  {
    leadId: integer("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    alias: text("alias").notNull(),
  },
  (t) => [primaryKey({ columns: [t.leadId, t.key] })],
);

/** One assisted check attempt for a lead. The per-check budget cap applies to its runs together. */
export const assistJobs = sqliteTable(
  "assist_jobs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    leadId: integer("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: CHECK_KINDS }).notNull(),
    status: text("status", { enum: ASSIST_JOB_STATUSES }).notNull().default("queued"),
    /** Upper-bound estimate shown to the owner before the job was started. */
    estimateMicros: integer("estimate_micros").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    check("assist_jobs_status", sql`${t.status} in ${inList(ASSIST_JOB_STATUSES)}`),
    check("assist_jobs_kind", sql`${t.kind} in ${inList(CHECK_KINDS)}`),
    index("assist_jobs_lead_idx").on(t.leadId, t.id),
  ],
);

/**
 * One question asked once on one tool through an official API, plus how it was parsed and what the
 * owner decided. `source` is always 'api' (a CHECK enforces it) so nothing here can pass as manual.
 * A run counts toward a score only when review = 'verified'.
 */
export const assistRuns = sqliteTable(
  "assist_runs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    jobId: integer("job_id")
      .notNull()
      .references(() => assistJobs.id, { onDelete: "cascade" }),
    leadId: integer("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    q: integer("q").notNull(),
    tool: text("tool", { enum: TOOLS }).notNull(),
    run: integer("run").notNull(),
    source: text("source").notNull().default("api"),
    question: text("question").notNull(),
    status: text("status", { enum: ASSIST_RUN_STATUSES }).notNull().default("pending"),
    error: text("error"),

    provider: text("provider"),
    /** Model name we asked for. */
    model: text("model"),
    /** Exact model/version string the provider reports in its response. */
    modelVersion: text("model_version"),
    rawAnswer: text("raw_answer"),
    /** JSON array of cited URLs. */
    citations: text("citations").notNull().default("[]"),
    parserModel: text("parser_model"),
    /** JSON: the validated structured output of the parser call. */
    parsed: text("parsed"),
    /** JSON: matcher output (ownPosition, matchedName, ambiguous, competitors, citesWebsite, ...). */
    interpretation: text("interpretation"),
    suggestedNamed: integer("suggested_named", { mode: "boolean" }),
    reviewedNamed: integer("reviewed_named", { mode: "boolean" }),
    review: text("review", { enum: ["unreviewed", "verified", "rejected"] })
      .notNull()
      .default("unreviewed"),
    reviewedAt: integer("reviewed_at"),
    appliedCheckId: integer("applied_check_id").references(() => checks.id, {
      onDelete: "set null",
    }),

    /** Reserved while running, replaced by the actual cost when the run finishes. */
    costMicros: integer("cost_micros").notNull().default(0),
    /** UTC date the cost was reserved on; the per-day cap sums over this. */
    spentDay: text("spent_day"),
    createdAt: integer("created_at").notNull(),
    startedAt: integer("started_at"),
    finishedAt: integer("finished_at"),
  },
  (t) => [
    check("assist_runs_source", sql`${t.source} = 'api'`),
    check("assist_runs_status", sql`${t.status} in ${inList(ASSIST_RUN_STATUSES)}`),
    check("assist_runs_review", sql`${t.review} in ('unreviewed','verified','rejected')`),
    check("assist_runs_q", sql`${t.q} between 1 and ${sql.raw(String(QUESTION_COUNT))}`),
    check("assist_runs_cost", sql`${t.costMicros} >= 0`),
    check("assist_runs_spent_day", sql`${t.spentDay} is null or ${t.spentDay} glob ${DATE_GLOB}`),
    uniqueIndex("assist_runs_cell_uq").on(t.jobId, t.q, t.tool, t.run),
    index("assist_runs_lead_idx").on(t.leadId, t.q, t.tool),
    index("assist_runs_day_idx").on(t.spentDay),
  ],
);

/** One row per morning digest, so a retried cron never sends it twice. */
export const digestLog = sqliteTable("digest_log", {
  date: text("date").primaryKey(),
  sentAt: integer("sent_at").notNull(),
  count: integer("count").notNull(),
});

/** Small key/value state for scheduled jobs (watchdog alert state, last successful backup). */
export const opsState = sqliteTable("ops_state", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

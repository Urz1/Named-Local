/**
 * Assisted-check persistence (Chunk 7). Same rules as repo.ts: Drizzle only, explicit timestamps,
 * no interactive transactions. The two budget caps are enforced INSIDE one UPDATE statement
 * (`reserveRun`), so concurrent consumers cannot both pass a check-then-write race.
 */
import {
  type AmbiguousName,
  type AssistSettings,
  aggregateVerified,
  type BusinessProfile,
  type Caps,
  type CheckKind,
  canVerify,
  cleanName,
  DEFAULT_ASSIST_SETTINGS,
  type DigestFollowUp,
  decideSpend,
  type Interpretation,
  nameKey,
  type ParsedAnswer,
  type PlannedRun,
  type RecheckSubject,
  type ResultCellInput,
  type ReviewableRun,
} from "@named-local/core";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import {
  addCheck,
  ConflictError,
  chunk,
  type Db,
  getCheck,
  getLead,
  NotFoundError,
  upsertResults,
} from "./repo";
import {
  assistJobs,
  assistRuns,
  assistSettings,
  calls,
  digestLog,
  leadAliases,
  leads,
} from "./schema";

export type AssistRunRow = typeof assistRuns.$inferSelect;
export type AssistJobRow = typeof assistJobs.$inferSelect;

const json = <T>(text: string | null): T | null => {
  if (text === null) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
};

// ---------------------------------------------------------------- settings and aliases

export async function getAssistSettings(db: Db): Promise<AssistSettings> {
  const [r] = await db.select().from(assistSettings).where(eq(assistSettings.id, 1));
  if (!r) return { ...DEFAULT_ASSIST_SETTINGS };
  return {
    liveEnabled: r.liveEnabled,
    perCheckCapMicros: r.perCheckCapMicros,
    perDayCapMicros: r.perDayCapMicros,
    digestEnabled: r.digestEnabled,
  };
}

export async function saveAssistSettings(
  db: Db,
  s: AssistSettings,
  at: number,
): Promise<AssistSettings> {
  await db
    .insert(assistSettings)
    .values({ id: 1, ...s, updatedAt: at })
    .onConflictDoUpdate({ target: assistSettings.id, set: { ...s, updatedAt: at } });
  return getAssistSettings(db);
}

export const MAX_ALIASES = 10;

export async function listAliases(db: Db, leadId: number): Promise<string[]> {
  const rows = await db
    .select({ alias: leadAliases.alias })
    .from(leadAliases)
    .where(eq(leadAliases.leadId, leadId))
    .orderBy(asc(leadAliases.alias));
  return rows.map((r) => r.alias);
}

/** Replaces the alias list. Names are cleaned, de-duplicated (case/punctuation-insensitive), capped. */
export async function setAliases(db: Db, leadId: number, aliases: readonly string[]) {
  if (!(await getLead(db, leadId))) throw new NotFoundError("Lead");
  const byKey = new Map<string, string>();
  for (const a of aliases) {
    const alias = cleanName(a);
    const key = nameKey(alias);
    if (key !== "" && !byKey.has(key)) byKey.set(key, alias);
  }
  if (byKey.size > MAX_ALIASES) throw new ConflictError(`At most ${MAX_ALIASES} aliases.`);
  const rows = [...byKey].map(([key, alias]) => ({ leadId, key, alias }));
  const [first, ...rest] = chunk(rows, 3).map((p) => db.insert(leadAliases).values(p));
  await db.batch([
    db.delete(leadAliases).where(eq(leadAliases.leadId, leadId)),
    ...(first ? [first, ...rest] : []),
  ]);
  return listAliases(db, leadId);
}

export async function getProfile(
  db: Db,
  leadId: number,
): Promise<(BusinessProfile & { city: string | null }) | null> {
  const lead = await getLead(db, leadId);
  if (!lead) return null;
  return {
    name: lead.business,
    aliases: await listAliases(db, leadId),
    phone: lead.phone,
    website: lead.website,
    city: lead.city,
  };
}

// ---------------------------------------------------------------- jobs

export interface AssistSpend {
  jobMicros: number;
  dayMicros: number;
}

export async function assistSpend(
  db: Db,
  jobId: number | null,
  today: string,
): Promise<AssistSpend> {
  const [job] =
    jobId === null
      ? [{ n: 0 }]
      : await db
          .select({ n: sql<number>`coalesce(sum(${assistRuns.costMicros}), 0)` })
          .from(assistRuns)
          .where(eq(assistRuns.jobId, jobId));
  const [day] = await db
    .select({ n: sql<number>`coalesce(sum(${assistRuns.costMicros}), 0)` })
    .from(assistRuns)
    .where(eq(assistRuns.spentDay, today));
  return { jobMicros: Number(job?.n ?? 0), dayMicros: Number(day?.n ?? 0) };
}

/** Creates the job and one pending row per planned run. Returns the run ids to enqueue. */
export async function createAssistJob(
  db: Db,
  leadId: number,
  kind: CheckKind,
  runs: readonly PlannedRun[],
  estimateMicros: number,
  at: number,
): Promise<{ job: AssistJobRow; runIds: number[] }> {
  if (!(await getLead(db, leadId))) throw new NotFoundError("Lead");
  const [job] = await db
    .insert(assistJobs)
    .values({ leadId, kind, status: "queued", estimateMicros, createdAt: at, updatedAt: at })
    .returning();
  if (!job) throw new Error("insert returned no row");
  try {
    const rows = runs.map((r) => ({
      jobId: job.id,
      leadId,
      q: r.q,
      tool: r.tool,
      run: r.run,
      question: r.question,
      createdAt: at,
    }));
    // 12 bound parameters per row: Drizzle binds the column defaults too.
    const [first, ...rest] = chunk(rows, 12).map((p) =>
      db.insert(assistRuns).values(p).returning({ id: assistRuns.id }),
    );
    if (!first) return { job, runIds: [] };
    const out = await db.batch([first, ...rest]);
    return { job, runIds: out.flat().map((r) => r.id) };
  } catch (e) {
    await db.delete(assistJobs).where(eq(assistJobs.id, job.id));
    throw e;
  }
}

export async function getRun(db: Db, runId: number): Promise<AssistRunRow | null> {
  const [r] = await db.select().from(assistRuns).where(eq(assistRuns.id, runId));
  return r ?? null;
}

export async function latestJob(db: Db, leadId: number): Promise<AssistJobRow | null> {
  const [j] = await db
    .select()
    .from(assistJobs)
    .where(eq(assistJobs.leadId, leadId))
    .orderBy(desc(assistJobs.id))
    .limit(1);
  return j ?? null;
}

export async function getJob(db: Db, jobId: number): Promise<AssistJobRow | null> {
  const [j] = await db.select().from(assistJobs).where(eq(assistJobs.id, jobId));
  return j ?? null;
}

/** Cancels every run that has not started. Runs already in flight finish and are recorded. */
export async function cancelJob(db: Db, jobId: number, at: number): Promise<number> {
  const rows = await db
    .update(assistRuns)
    .set({ status: "cancelled", finishedAt: at })
    .where(and(eq(assistRuns.jobId, jobId), eq(assistRuns.status, "pending")))
    .returning({ id: assistRuns.id });
  await db
    .update(assistJobs)
    .set({ status: "cancelled", updatedAt: at })
    .where(eq(assistJobs.id, jobId));
  return rows.length;
}

/** Puts failed / budget-skipped / cancelled runs back to pending. Returns their ids to enqueue. */
export async function requeueRuns(db: Db, jobId: number, at: number): Promise<number[]> {
  const rows = await db
    .update(assistRuns)
    .set({ status: "pending", error: null, finishedAt: null, startedAt: null })
    .where(
      and(
        eq(assistRuns.jobId, jobId),
        inArray(assistRuns.status, ["error", "skipped_budget", "cancelled"]),
      ),
    )
    .returning({ id: assistRuns.id });
  if (rows.length > 0) {
    await db
      .update(assistJobs)
      .set({ status: "queued", updatedAt: at })
      .where(eq(assistJobs.id, jobId));
  }
  return rows.map((r) => r.id);
}

// ---------------------------------------------------------------- running a run

export type Reservation =
  { ok: true; run: AssistRunRow } | { ok: false; reason: "not_pending" | "per_check" | "per_day" };

/**
 * Atomically moves a pending run to running AND reserves `estimateMicros` against both caps. The
 * caps are checked inside the same UPDATE, so two consumers cannot both squeeze under a limit.
 * When the budget is exhausted the run is parked as `skipped_budget` (no provider call is made).
 */
export async function reserveRun(
  db: Db,
  runId: number,
  estimateMicros: number,
  caps: Caps,
  today: string,
  at: number,
): Promise<Reservation> {
  const run = await getRun(db, runId);
  if (run?.status !== "pending") return { ok: false, reason: "not_pending" };

  const rows = await db
    .update(assistRuns)
    .set({ status: "running", costMicros: estimateMicros, spentDay: today, startedAt: at })
    .where(
      and(
        eq(assistRuns.id, runId),
        eq(assistRuns.status, "pending"),
        sql`(select coalesce(sum("a2"."cost_micros"), 0) from "assist_runs" "a2" where "a2"."job_id" = ${run.jobId}) + ${estimateMicros} <= ${caps.perCheckMicros}`,
        sql`(select coalesce(sum("a3"."cost_micros"), 0) from "assist_runs" "a3" where "a3"."spent_day" = ${today}) + ${estimateMicros} <= ${caps.perDayMicros}`,
      ),
    )
    .returning();
  const reserved = rows[0];
  if (reserved) return { ok: true, run: reserved };

  const spent = await assistSpend(db, run.jobId, today);
  const d = decideSpend(estimateMicros, caps, {
    checkMicros: spent.jobMicros,
    dayMicros: spent.dayMicros,
  });
  const reason = d.ok ? "not_pending" : d.reason;
  if (!d.ok) {
    await db
      .update(assistRuns)
      .set({
        status: "skipped_budget",
        error:
          reason === "per_check" ? "Per-check budget cap reached" : "Per-day budget cap reached",
        finishedAt: at,
      })
      .where(and(eq(assistRuns.id, runId), eq(assistRuns.status, "pending")));
  }
  return { ok: false, reason };
}

export interface RunOutcome {
  provider: string;
  model: string;
  modelVersion: string | null;
  rawAnswer: string;
  citations: string[];
  parserModel: string;
  parsed: ParsedAnswer;
  interpretation: Interpretation;
  /** Actual cost of the ask + parse calls. */
  costMicros: number;
}

export async function completeRun(db: Db, runId: number, o: RunOutcome, at: number) {
  await db
    .update(assistRuns)
    .set({
      status: "ok",
      provider: o.provider,
      model: o.model,
      modelVersion: o.modelVersion,
      rawAnswer: o.rawAnswer,
      citations: JSON.stringify(o.citations),
      parserModel: o.parserModel,
      parsed: JSON.stringify(o.parsed),
      interpretation: JSON.stringify(o.interpretation),
      suggestedNamed: o.interpretation.suggestedNamed,
      costMicros: o.costMicros,
      finishedAt: at,
      error: null,
    })
    .where(eq(assistRuns.id, runId));
}

/** Failure. `costMicros` is what was really spent (e.g. the ask succeeded, the parse failed). */
export async function failRun(
  db: Db,
  runId: number,
  error: string,
  at: number,
  partial: Partial<
    Pick<RunOutcome, "provider" | "model" | "modelVersion" | "rawAnswer" | "citations">
  > & {
    costMicros?: number;
  } = {},
) {
  await db
    .update(assistRuns)
    .set({
      status: "error",
      error: error.slice(0, 500),
      costMicros: partial.costMicros ?? 0,
      provider: partial.provider ?? null,
      model: partial.model ?? null,
      modelVersion: partial.modelVersion ?? null,
      rawAnswer: partial.rawAnswer ?? null,
      citations: JSON.stringify(partial.citations ?? []),
      finishedAt: at,
    })
    .where(eq(assistRuns.id, runId));
}

/** A consumer that died mid-run leaves `running` rows; keep their reservation as the cost. */
export async function abandonStaleRuns(db: Db, olderThanMs: number, at: number): Promise<number> {
  const rows = await db
    .update(assistRuns)
    .set({
      status: "error",
      error: "Abandoned (worker stopped); reservation kept as cost",
      finishedAt: at,
    })
    .where(and(eq(assistRuns.status, "running"), sql`${assistRuns.startedAt} < ${olderThanMs}`))
    .returning({ id: assistRuns.id });
  return rows.length;
}

/** Marks a job done once nothing is pending or running. */
export async function settleJob(db: Db, jobId: number, at: number): Promise<boolean> {
  const [open] = await db
    .select({ n: sql<number>`count(*)` })
    .from(assistRuns)
    .where(and(eq(assistRuns.jobId, jobId), inArray(assistRuns.status, ["pending", "running"])));
  if (Number(open?.n ?? 0) > 0) return false;
  await db
    .update(assistJobs)
    .set({ status: "done", updatedAt: at })
    .where(and(eq(assistJobs.id, jobId), inArray(assistJobs.status, ["queued", "running"])));
  return true;
}

export async function markJobRunning(db: Db, jobId: number, at: number) {
  await db
    .update(assistJobs)
    .set({ status: "running", updatedAt: at })
    .where(and(eq(assistJobs.id, jobId), eq(assistJobs.status, "queued")));
}

// ---------------------------------------------------------------- reading for review

export interface AssistRunView {
  id: number;
  jobId: number;
  q: number;
  tool: AssistRunRow["tool"];
  run: number;
  source: "api";
  status: AssistRunRow["status"];
  error: string | null;
  provider: string | null;
  model: string | null;
  modelVersion: string | null;
  citations: string[];
  suggestedNamed: boolean | null;
  reviewedNamed: boolean | null;
  /** The owner's decision, else the suggestion. null = undecided (ambiguous match). */
  finalNamed: boolean | null;
  review: AssistRunRow["review"];
  needsConfirm: boolean;
  ownPosition: number | null;
  matchedName: string | null;
  ambiguous: AmbiguousName[];
  competitors: string[];
  citesWebsite: boolean;
  costMicros: number;
  appliedCheckId: number | null;
  askedAt: number | null;
}

export const toRunView = (r: AssistRunRow): AssistRunView => {
  const it = json<Partial<Interpretation>>(r.interpretation) ?? {};
  const finalNamed = r.reviewedNamed ?? r.suggestedNamed;
  return {
    id: r.id,
    jobId: r.jobId,
    q: r.q,
    tool: r.tool,
    run: r.run,
    source: "api",
    status: r.status,
    error: r.error,
    provider: r.provider,
    model: r.model,
    modelVersion: r.modelVersion,
    citations: json<string[]>(r.citations) ?? [],
    suggestedNamed: r.suggestedNamed,
    reviewedNamed: r.reviewedNamed,
    finalNamed,
    review: r.review,
    needsConfirm: r.status === "ok" && finalNamed === null,
    ownPosition: it.ownPosition ?? null,
    matchedName: it.matchedName ?? null,
    ambiguous: it.ambiguous ?? [],
    competitors: it.competitors ?? [],
    citesWebsite: it.citesWebsite ?? false,
    costMicros: r.costMicros,
    appliedCheckId: r.appliedCheckId,
    askedAt: r.startedAt,
  };
};

export async function listJobRuns(db: Db, jobId: number): Promise<AssistRunView[]> {
  const rows = await db
    .select()
    .from(assistRuns)
    .where(eq(assistRuns.jobId, jobId))
    .orderBy(asc(assistRuns.q), asc(assistRuns.tool), asc(assistRuns.run));
  return rows.map(toRunView);
}

// ---------------------------------------------------------------- review

export type ReviewAction =
  | { action: "verify"; named?: boolean | undefined; addAlias?: boolean | undefined }
  | { action: "reject" }
  | { action: "reset" };

/**
 * The owner's decision on one run. Verifying needs a decided answer: a run with a similar-but-not-
 * equal name must be given `named` explicitly (that is the "owner confirms ambiguous matches" rule).
 */
export async function reviewRun(
  db: Db,
  runId: number,
  a: ReviewAction,
  at: number,
): Promise<AssistRunView> {
  const run = await getRun(db, runId);
  if (!run) throw new NotFoundError("Run");
  if (run.status !== "ok") throw new ConflictError("Only answered runs can be reviewed.");

  if (a.action === "reject") {
    await db
      .update(assistRuns)
      .set({ review: "rejected", reviewedAt: at })
      .where(eq(assistRuns.id, runId));
  } else if (a.action === "reset") {
    await db
      .update(assistRuns)
      .set({ review: "unreviewed", reviewedNamed: null, reviewedAt: null })
      .where(eq(assistRuns.id, runId));
  } else {
    const reviewedNamed = a.named ?? run.reviewedNamed;
    if (!canVerify({ suggestedNamed: run.suggestedNamed, reviewedNamed })) {
      throw new ConflictError(
        "This answer names a similar business. Say whether it is the client (named: true/false) before verifying.",
      );
    }
    await db
      .update(assistRuns)
      .set({ review: "verified", reviewedNamed: reviewedNamed ?? null, reviewedAt: at })
      .where(eq(assistRuns.id, runId));
    if (a.addAlias && a.named === true) {
      const first = (json<Partial<Interpretation>>(run.interpretation)?.ambiguous ?? [])[0];
      if (first) {
        const existing = await listAliases(db, run.leadId);
        if (existing.length < MAX_ALIASES)
          await setAliases(db, run.leadId, [...existing, first.name]);
      }
    }
  }
  const after = await getRun(db, runId);
  if (!after) throw new NotFoundError("Run");
  return toRunView(after);
}

/** One keystroke on a whole cell: verifies every answered, decidable run in it. */
export async function verifyCell(
  db: Db,
  jobId: number,
  q: number,
  tool: AssistRunRow["tool"],
  at: number,
): Promise<{ verified: number; blocked: number }> {
  const rows = await db
    .select()
    .from(assistRuns)
    .where(
      and(
        eq(assistRuns.jobId, jobId),
        eq(assistRuns.q, q),
        eq(assistRuns.tool, tool),
        eq(assistRuns.status, "ok"),
        eq(assistRuns.review, "unreviewed"),
      ),
    );
  const ok = rows.filter((r) => canVerify(r)).map((r) => r.id);
  if (ok.length > 0) {
    await db
      .update(assistRuns)
      .set({ review: "verified", reviewedAt: at })
      .where(inArray(assistRuns.id, ok));
  }
  return { verified: ok.length, blocked: rows.length - ok.length };
}

// ---------------------------------------------------------------- apply to a check

const reviewable = (v: AssistRunView): ReviewableRun => ({
  q: v.q,
  tool: v.tool as ReviewableRun["tool"],
  review: v.review,
  finalNamed: v.finalNamed,
  competitors: v.competitors,
  ambiguous: v.ambiguous,
  citations: v.citations,
});

export interface ApplyInput {
  jobId: number;
  /** Existing check to merge into. Omit to create a new check of `kind` dated `date`. */
  checkId?: number | undefined;
  kind?: CheckKind | undefined;
  date?: string | undefined;
  allowPartial?: boolean | undefined;
  /** Preview only: report what would change, write nothing. */
  dryRun?: boolean | undefined;
}

export interface ApplyResult {
  dryRun: boolean;
  cells: ResultCellInput[];
  /** Cells that already have a value on the target check and would be replaced. */
  overwrites: { q: number; tool: string; runs: number; named: number }[];
  partial: { q: number; tool: string; verified: number }[];
  verifiedRuns: number;
  excludedRuns: number;
  checkId: number | null;
}

/**
 * Moves VERIFIED runs into a check as ordinary result cells (so scoring, the report and the
 * history all work unchanged). Unreviewed and rejected runs are never used. The manual part of the
 * score (Google profile, reviews, listings, website) is untouched on an existing check and starts at
 * 0 on a new one.
 */
export async function applyVerified(db: Db, input: ApplyInput, at: number): Promise<ApplyResult> {
  const job = await getJob(db, input.jobId);
  if (!job) throw new NotFoundError("Assist job");
  const views = await listJobRuns(db, job.id);
  const agg = aggregateVerified(views.map(reviewable), {
    allowPartial: input.allowPartial === true,
  });

  let existing = null;
  if (input.checkId !== undefined) {
    existing = await getCheck(db, input.checkId);
    if (!existing || existing.leadId !== job.leadId) throw new NotFoundError("Check");
  }
  const overwrites = (existing?.results ?? []).flatMap((r) =>
    agg.cells.some((c) => c.q === r.q && c.tool === r.tool)
      ? [{ q: r.q, tool: r.tool, runs: r.runs, named: r.named }]
      : [],
  );
  const base: ApplyResult = {
    dryRun: input.dryRun === true,
    cells: agg.cells,
    overwrites,
    partial: agg.partial,
    verifiedRuns: agg.verifiedRuns,
    excludedRuns: agg.excludedRuns,
    checkId: existing?.id ?? null,
  };
  if (input.dryRun) return base;
  if (agg.cells.length === 0) throw new ConflictError("No verified runs to apply yet.");

  let checkId: number;
  if (existing) {
    await upsertResults(db, existing.id, agg.cells, at);
    checkId = existing.id;
  } else {
    if (!input.date) throw new ConflictError("A date is needed to create a new check.");
    const created = await addCheck(
      db,
      job.leadId,
      {
        kind: input.kind ?? job.kind,
        date: input.date,
        results: agg.cells,
        gbp: 0,
        revs: 0,
        listings: 0,
        website: 0,
        notes:
          "Assisted check (API answers verified by the owner). Google AI was not run. Google profile, reviews, listings and website scores still need to be entered by hand.",
      },
      at,
    );
    checkId = created.check.id;
  }

  const used = new Set(agg.cells.map((c) => `${c.q}:${c.tool}`));
  const ids = views
    .filter((v) => v.review === "verified" && used.has(`${v.q}:${v.tool}`))
    .map((v) => v.id);
  if (ids.length > 0) {
    await db.update(assistRuns).set({ appliedCheckId: checkId }).where(inArray(assistRuns.id, ids));
  }
  return { ...base, checkId };
}

/** Which cells of a check came from verified API runs, and whether they still match. */
export async function appliedCells(db: Db, checkId: number) {
  const rows = await db
    .select({
      q: assistRuns.q,
      tool: assistRuns.tool,
      runs: sql<number>`count(*)`,
      named: sql<number>`coalesce(sum(case when coalesce(${assistRuns.reviewedNamed}, ${assistRuns.suggestedNamed}) = 1 then 1 else 0 end), 0)`,
    })
    .from(assistRuns)
    .where(and(eq(assistRuns.appliedCheckId, checkId), eq(assistRuns.review, "verified")))
    .groupBy(assistRuns.q, assistRuns.tool);
  return rows.map((r) => ({ q: r.q, tool: r.tool, runs: Number(r.runs), named: Number(r.named) }));
}

// ---------------------------------------------------------------- morning digest

/** Clients (won or paid, not deleted/lost) with their baseline date and the checks already done. */
export async function recheckSubjects(db: Db): Promise<RecheckSubject[]> {
  const rows = await db
    .select({
      leadId: leads.id,
      business: leads.business,
      city: leads.city,
      // Fully qualified: drizzle drops table prefixes in single-table selects.
      baselineDate: sql<
        string | null
      >`(select min("c"."date") from "checks" "c" where "c"."lead_id" = "leads"."id" and "c"."kind" = 'baseline')`,
      done: sql<
        string | null
      >`(select group_concat(distinct "c"."kind") from "checks" "c" where "c"."lead_id" = "leads"."id")`,
    })
    .from(leads)
    .where(
      and(
        isNull(leads.deletedAt),
        sql`${leads.status} <> 'lost'`,
        sql`(${leads.paid} = 1 or ${leads.status} = 'won')`,
      ),
    )
    .orderBy(asc(leads.id));
  return rows.map((r) => ({
    leadId: r.leadId,
    business: r.business,
    city: r.city,
    baselineDate: r.baselineDate,
    done: r.done ? r.done.split(",") : [],
  }));
}

export async function dueFollowUpsOn(db: Db, today: string): Promise<DigestFollowUp[]> {
  const rows = await db
    .select({ leadId: leads.id, business: leads.business, nextFollowUp: calls.nextFollowUp })
    .from(calls)
    .innerJoin(leads, eq(leads.id, calls.leadId))
    .where(
      and(
        isNull(leads.deletedAt),
        sql`${leads.status} not in ('won','lost')`,
        isNotNull(calls.nextFollowUp),
        sql`${calls.nextFollowUp} <= ${today}`,
        sql`${calls.id} = (select max("c2"."id") from "calls" "c2" where "c2"."lead_id" = "leads"."id")`,
      ),
    )
    .orderBy(asc(calls.nextFollowUp), asc(leads.id));
  return rows.flatMap((r) =>
    r.nextFollowUp
      ? [
          {
            leadId: r.leadId,
            business: r.business,
            nextFollowUp: r.nextFollowUp,
            overdue: r.nextFollowUp < today,
          },
        ]
      : [],
  );
}

/** Claims today's digest. false = already sent (or being sent) for this date. */
export async function claimDigest(
  db: Db,
  date: string,
  count: number,
  at: number,
): Promise<boolean> {
  const rows = await db
    .insert(digestLog)
    .values({ date, sentAt: at, count })
    .onConflictDoNothing()
    .returning({ date: digestLog.date });
  return rows.length > 0;
}

export async function releaseDigest(db: Db, date: string): Promise<void> {
  await db.delete(digestLog).where(eq(digestLog.date, date));
}

/** Gives a reserved run back (a retryable provider error): pending again, nothing spent. */
export async function releaseRun(db: Db, runId: number): Promise<void> {
  await db
    .update(assistRuns)
    .set({ status: "pending", costMicros: 0, spentDay: null, startedAt: null })
    .where(and(eq(assistRuns.id, runId), eq(assistRuns.status, "running")));
}

/** Parks a run without calling anything (e.g. live calls were switched off after queuing). */
export async function cancelRun(db: Db, runId: number, reason: string, at: number): Promise<void> {
  await db
    .update(assistRuns)
    .set({ status: "cancelled", error: reason, finishedAt: at })
    .where(and(eq(assistRuns.id, runId), eq(assistRuns.status, "pending")));
}

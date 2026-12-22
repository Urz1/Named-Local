import {
  adminLeadCreateSchema,
  DEFAULT_ASSIST_SETTINGS,
  interpretParse,
  type PlannedRun,
} from "@named-local/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  abandonStaleRuns,
  applyVerified,
  assistSpend,
  cancelJob,
  claimDigest,
  completeRun,
  createAssistJob,
  dueFollowUpsOn,
  failRun,
  getAssistSettings,
  getProfile,
  getRun,
  listAliases,
  listJobRuns,
  recheckSubjects,
  releaseDigest,
  requeueRuns,
  reserveRun,
  reviewRun,
  saveAssistSettings,
  setAliases,
  settleJob,
  verifyCell,
} from "../src/assist";
import { addCall, addCheck, createLead, NotFoundError, updateLead } from "../src/repo";
import { freshDb } from "./helpers";

let ctx: Awaited<ReturnType<typeof freshDb>>;
beforeAll(async () => {
  ctx = await freshDb();
});
afterAll(async () => {
  await ctx.close();
});

const T0 = Date.UTC(2026, 0, 15, 13);
const TODAY = "2026-01-15";
const newLead = (business = "Blue Wave Pools", extra: Record<string, unknown> = {}) =>
  createLead(
    ctx.db,
    adminLeadCreateSchema.parse({ business, city: "Phoenix", website: "bluewave.test", ...extra }),
    T0,
  );
const plan = (n: number, tool: PlannedRun["tool"] = "chatgpt", q = 1): PlannedRun[] =>
  Array.from({ length: n }, (_, i) => ({
    q,
    tool,
    run: i + 1,
    question: `Q${q}?`,
    estimateMicros: 100,
  }));
const BIG = { perCheckMicros: 1e12, perDayMicros: 1e12 };

const outcome = (named: boolean | null, over = {}) => {
  const parsed = {
    businesses:
      named === true
        ? [{ name: "Blue Wave Pools", position: 1, phone: null, website: null }]
        : named === null
          ? [{ name: "Blue Wave Pool Service", position: 1, phone: null, website: null }]
          : [{ name: "Aqua Co", position: 1, phone: null, website: null }],
    declined: false,
  };
  return {
    provider: "openai",
    model: "m",
    modelVersion: "m-2026-01-01",
    rawAnswer: "answer text",
    citations: ["https://a.test/x"],
    parserModel: "p",
    parsed,
    interpretation: interpretParse(parsed, { name: "Blue Wave Pools", website: "bluewave.test" }),
    costMicros: 40,
    ...over,
  };
};

/** Creates a lead + job and runs every run to "ok" with the given suggestions. */
async function answered(
  namedPerRun: (boolean | null)[],
  q = 1,
  tool: PlannedRun["tool"] = "chatgpt",
) {
  const lead = await newLead(`Lead ${Math.random()}`);
  const { job, runIds } = await createAssistJob(
    ctx.db,
    lead.id,
    "baseline",
    plan(namedPerRun.length, tool, q),
    999,
    T0,
  );
  for (const [i, id] of runIds.entries()) {
    const r = await reserveRun(ctx.db, id, 100, BIG, TODAY, T0);
    expect(r.ok).toBe(true);
    await completeRun(
      ctx.db,
      id,
      outcome(namedPerRun[i] === undefined ? false : (namedPerRun[i] as boolean | null)),
      T0,
    );
  }
  return { lead, job, runIds };
}

describe("settings and aliases", () => {
  it("defaults to live calls OFF, then saves and clamps through the schema table", async () => {
    expect(await getAssistSettings(ctx.db)).toEqual(DEFAULT_ASSIST_SETTINGS);
    const saved = await saveAssistSettings(
      ctx.db,
      { liveEnabled: true, perCheckCapMicros: 123, perDayCapMicros: 456, digestEnabled: false },
      T0,
    );
    expect(saved).toEqual({
      liveEnabled: true,
      perCheckCapMicros: 123,
      perDayCapMicros: 456,
      digestEnabled: false,
    });
    await saveAssistSettings(ctx.db, { ...saved, liveEnabled: false }, T0 + 1);
    expect((await getAssistSettings(ctx.db)).liveEnabled).toBe(false);
  });

  it("aliases are cleaned, de-duplicated and replace the previous list", async () => {
    const l = await newLead("Alias Pools");
    expect(await setAliases(ctx.db, l.id, [" BWP, ", "bwp", "Alias Pool Co"])).toEqual([
      "Alias Pool Co",
      "BWP",
    ]);
    expect(await setAliases(ctx.db, l.id, ["Only"])).toEqual(["Only"]);
    expect(await setAliases(ctx.db, l.id, [])).toEqual([]);
    await expect(setAliases(ctx.db, 99999, ["x"])).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      setAliases(
        ctx.db,
        l.id,
        Array.from({ length: 11 }, (_, i) => `Name ${i}`),
      ),
    ).rejects.toThrow(/At most/);
  });

  it("getProfile returns the matching inputs, or null for an unknown lead", async () => {
    const l = await newLead("Profile Pools", { phone: "602-555-0100" });
    await setAliases(ctx.db, l.id, ["PP"]);
    expect(await getProfile(ctx.db, l.id)).toMatchObject({
      name: "Profile Pools",
      aliases: ["PP"],
      phone: "602-555-0100",
      city: "Phoenix",
    });
    expect(await getProfile(ctx.db, 99999)).toBeNull();
  });
});

describe("the database refuses anything that is not an API run", () => {
  it("source must be 'api'", async () => {
    const l = await newLead();
    const { job } = await createAssistJob(ctx.db, l.id, "baseline", plan(1), 1, T0);
    await expect(
      ctx.d1
        .prepare(
          "insert into assist_runs (job_id, lead_id, q, tool, run, source, question, created_at) values (?, ?, 1, 'chatgpt', 9, 'manual', 'q', 1)",
        )
        .bind(job.id, l.id)
        .run(),
    ).rejects.toThrow();
  });
});

describe("budget enforcement (inside the database)", () => {
  it("stops at the per-check cap and parks the rest as skipped_budget, with no provider call needed", async () => {
    const l = await newLead();
    const { job, runIds } = await createAssistJob(ctx.db, l.id, "baseline", plan(5), 500, T0);
    const caps = { perCheckMicros: 350, perDayMicros: 1e12 };
    const results = [];
    for (const id of runIds)
      results.push(await reserveRun(ctx.db, id, 100, caps, "2030-01-01", T0));
    expect(results.map((r) => r.ok)).toEqual([true, true, true, false, false]);
    expect(results[3]).toEqual({ ok: false, reason: "per_check" });
    const runs = await listJobRuns(ctx.db, job.id);
    expect(runs.map((r) => r.status)).toEqual([
      "running",
      "running",
      "running",
      "skipped_budget",
      "skipped_budget",
    ]);
    expect((await assistSpend(ctx.db, job.id, "2030-01-01")).jobMicros).toBe(300);
  });

  it("the day cap is shared across checks and leads", async () => {
    const day = "2031-02-02";
    const a = await newLead("Day A");
    const b = await newLead("Day B");
    const ja = await createAssistJob(ctx.db, a.id, "baseline", plan(2), 200, T0);
    const jb = await createAssistJob(ctx.db, b.id, "baseline", plan(2), 200, T0);
    const caps = { perCheckMicros: 1e12, perDayMicros: 300 };
    const first = await Promise.all(
      ja.runIds.map((id) => reserveRun(ctx.db, id, 100, caps, day, T0)),
    );
    expect(first.every((r) => r.ok)).toBe(true);
    const second = await reserveRun(ctx.db, jb.runIds[0] as number, 100, caps, day, T0);
    expect(second.ok).toBe(true);
    const third = await reserveRun(ctx.db, jb.runIds[1] as number, 100, caps, day, T0);
    expect(third).toEqual({ ok: false, reason: "per_day" });
    expect((await assistSpend(ctx.db, jb.job.id, day)).dayMicros).toBe(300);
    // A different UTC day has its own budget.
    const l = await newLead("Next Day");
    const j = await createAssistJob(ctx.db, l.id, "baseline", plan(1), 100, T0);
    expect((await reserveRun(ctx.db, j.runIds[0] as number, 100, caps, "2031-02-03", T0)).ok).toBe(
      true,
    );
  });

  it("concurrent reservations cannot overshoot a cap", async () => {
    const l = await newLead();
    const { job, runIds } = await createAssistJob(ctx.db, l.id, "baseline", plan(20), 2000, T0);
    const caps = { perCheckMicros: 500, perDayMicros: 1e12 };
    const out = await Promise.all(
      runIds.map((id) => reserveRun(ctx.db, id, 100, caps, "2032-03-03", T0)),
    );
    expect(out.filter((r) => r.ok)).toHaveLength(5);
    expect((await assistSpend(ctx.db, job.id, "2032-03-03")).jobMicros).toBeLessThanOrEqual(500);
  });

  it("a zero cap reserves nothing; a run can be reserved only once", async () => {
    const l = await newLead();
    const { runIds } = await createAssistJob(ctx.db, l.id, "baseline", plan(2), 200, T0);
    expect(
      await reserveRun(
        ctx.db,
        runIds[0] as number,
        1,
        { perCheckMicros: 0, perDayMicros: 0 },
        TODAY,
        T0,
      ),
    ).toEqual({ ok: false, reason: "per_check" });
    const ok = await reserveRun(ctx.db, runIds[1] as number, 1, BIG, TODAY, T0);
    expect(ok.ok).toBe(true);
    expect(await reserveRun(ctx.db, runIds[1] as number, 1, BIG, TODAY, T0)).toEqual({
      ok: false,
      reason: "not_pending",
    });
    expect(await reserveRun(ctx.db, 987654, 1, BIG, TODAY, T0)).toEqual({
      ok: false,
      reason: "not_pending",
    });
  });

  it("the actual cost replaces the reservation, and failures record what was really spent", async () => {
    const l = await newLead();
    const { job, runIds } = await createAssistJob(ctx.db, l.id, "baseline", plan(3), 300, T0);
    for (const id of runIds) await reserveRun(ctx.db, id, 100, BIG, "2033-01-01", T0);
    await completeRun(ctx.db, runIds[0] as number, outcome(true, { costMicros: 37 }), T0);
    await failRun(ctx.db, runIds[1] as number, "parse failed", T0, {
      costMicros: 25,
      rawAnswer: "raw",
      provider: "openai",
    });
    await failRun(ctx.db, runIds[2] as number, "http 500", T0);
    expect((await assistSpend(ctx.db, job.id, "2033-01-01")).jobMicros).toBe(62);
    const runs = await listJobRuns(ctx.db, job.id);
    expect(runs.map((r) => r.status)).toEqual(["ok", "error", "error"]);
    expect((await getRun(ctx.db, runIds[1] as number))?.rawAnswer).toBe("raw");
  });

  it("abandoned running rows keep their reservation as the cost", async () => {
    const l = await newLead();
    const { job, runIds } = await createAssistJob(ctx.db, l.id, "baseline", plan(1), 100, T0);
    await reserveRun(ctx.db, runIds[0] as number, 100, BIG, "2034-01-01", T0);
    expect(await abandonStaleRuns(ctx.db, T0 + 1000, T0 + 5000)).toBeGreaterThanOrEqual(1);
    expect((await listJobRuns(ctx.db, job.id))[0]?.status).toBe("error");
    expect((await assistSpend(ctx.db, job.id, "2034-01-01")).jobMicros).toBe(100);
  });

  it("settleJob waits for open runs; cancel and requeue move runs back and forth", async () => {
    const l = await newLead();
    const { job, runIds } = await createAssistJob(ctx.db, l.id, "baseline", plan(3), 300, T0);
    expect(await settleJob(ctx.db, job.id, T0)).toBe(false);
    await reserveRun(ctx.db, runIds[0] as number, 10, BIG, TODAY, T0);
    await completeRun(ctx.db, runIds[0] as number, outcome(true), T0);
    expect(await cancelJob(ctx.db, job.id, T0)).toBe(2);
    expect(await settleJob(ctx.db, job.id, T0)).toBe(true);
    expect(await requeueRuns(ctx.db, job.id, T0)).toHaveLength(2);
    expect((await listJobRuns(ctx.db, job.id)).map((r) => r.status)).toEqual([
      "ok",
      "pending",
      "pending",
    ]);
  });
});

describe("review", () => {
  it("verifies a confident answer as-is, and a verified run keeps the machine's suggestion", async () => {
    const { runIds } = await answered([true]);
    const v = await reviewRun(ctx.db, runIds[0] as number, { action: "verify" }, T0);
    expect(v).toMatchObject({
      review: "verified",
      finalNamed: true,
      suggestedNamed: true,
      reviewedNamed: null,
      source: "api",
    });
  });

  it("an ambiguous name cannot be verified until the owner decides", async () => {
    const { runIds } = await answered([null]);
    const id = runIds[0] as number;
    const pending = (await listJobRuns(ctx.db, (await getRun(ctx.db, id))?.jobId as number))[0];
    expect(pending).toMatchObject({ needsConfirm: true, finalNamed: null });
    await expect(reviewRun(ctx.db, id, { action: "verify" }, T0)).rejects.toThrow(
      /similar business/,
    );
    const yes = await reviewRun(ctx.db, id, { action: "verify", named: true }, T0);
    expect(yes).toMatchObject({
      review: "verified",
      finalNamed: true,
      reviewedNamed: true,
      suggestedNamed: null,
    });
  });

  it("confirming an ambiguous match can teach the alias, so the next run matches by itself", async () => {
    const { lead, runIds } = await answered([null]);
    await reviewRun(
      ctx.db,
      runIds[0] as number,
      { action: "verify", named: true, addAlias: true },
      T0,
    );
    expect(await listAliases(ctx.db, lead.id)).toEqual(["Blue Wave Pool Service"]);
  });

  it("the owner can correct a suggestion either way, reject, and reset", async () => {
    const { runIds } = await answered([true, false]);
    const [a, b] = runIds as [number, number];
    expect((await reviewRun(ctx.db, a, { action: "verify", named: false }, T0)).finalNamed).toBe(
      false,
    );
    expect((await reviewRun(ctx.db, b, { action: "verify", named: true }, T0)).finalNamed).toBe(
      true,
    );
    expect((await reviewRun(ctx.db, a, { action: "reject" }, T0)).review).toBe("rejected");
    expect(await reviewRun(ctx.db, a, { action: "reset" }, T0)).toMatchObject({
      review: "unreviewed",
      reviewedNamed: null,
    });
  });

  it("only answered runs can be reviewed", async () => {
    const l = await newLead();
    const { runIds } = await createAssistJob(ctx.db, l.id, "baseline", plan(1), 1, T0);
    await expect(reviewRun(ctx.db, runIds[0] as number, { action: "verify" }, T0)).rejects.toThrow(
      /answered runs/,
    );
    await expect(reviewRun(ctx.db, 987654, { action: "verify" }, T0)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("verifyCell verifies the decidable runs of a cell and reports the blocked ones", async () => {
    const { job } = await answered([true, false, null]);
    expect(await verifyCell(ctx.db, job.id, 1, "chatgpt", T0)).toEqual({ verified: 2, blocked: 1 });
    expect(await verifyCell(ctx.db, job.id, 1, "chatgpt", T0)).toEqual({ verified: 0, blocked: 1 });
  });
});

describe("apply verified runs to a check", () => {
  it("unverified, rejected and partial cells never reach the score", async () => {
    const { job, runIds } = await answered([true, true, false]);
    // verify only 2 of 3 -> partial cell -> nothing applied yet
    await reviewRun(ctx.db, runIds[0] as number, { action: "verify" }, T0);
    await reviewRun(ctx.db, runIds[1] as number, { action: "verify" }, T0);
    const preview = await applyVerified(ctx.db, { jobId: job.id, dryRun: true }, T0);
    expect(preview).toMatchObject({
      dryRun: true,
      cells: [],
      partial: [{ q: 1, tool: "chatgpt", verified: 2 }],
      excludedRuns: 1,
    });
    await expect(applyVerified(ctx.db, { jobId: job.id, date: TODAY }, T0)).rejects.toThrow(
      /No verified runs/,
    );
    // allow partial: counts only the two verified runs
    const loose = await applyVerified(
      ctx.db,
      { jobId: job.id, dryRun: true, allowPartial: true },
      T0,
    );
    expect(loose.cells).toMatchObject([{ q: 1, tool: "chatgpt", runs: 2, named: 2 }]);
  });

  it("creates a new check from verified runs; the manual scores stay 0 and the note says so", async () => {
    const { lead, job, runIds } = await answered([true, false, false]);
    for (const id of runIds) await reviewRun(ctx.db, id, { action: "verify" }, T0);
    const r = await applyVerified(ctx.db, { jobId: job.id, kind: "baseline", date: TODAY }, T0);
    expect(r.cells).toEqual([
      { q: 1, tool: "chatgpt", runs: 3, named: 1, who: "Aqua Co", sources: "https://a.test/x" },
    ]);
    expect(r.checkId).not.toBeNull();
    const { getCheck } = await import("../src/repo");
    const check = await getCheck(ctx.db, r.checkId as number);
    expect(check).toMatchObject({
      leadId: lead.id,
      kind: "baseline",
      gbp: 0,
      revs: 0,
      ai: 13,
    });
    expect(check?.notes).toMatch(/Google AI was not run/);
    // provenance is recorded on the runs
    expect((await listJobRuns(ctx.db, job.id)).every((v) => v.appliedCheckId === r.checkId)).toBe(
      true,
    );
    await expect(applyVerified(ctx.db, { jobId: job.id, kind: "baseline" }, T0)).rejects.toThrow(
      /date is needed/,
    );
  });

  it("merges into an existing check, reports what it overwrites, and keeps manual scores", async () => {
    const { lead, job, runIds } = await answered([true, true, true]);
    for (const id of runIds) await reviewRun(ctx.db, id, { action: "verify" }, T0);
    const manual = await addCheck(
      ctx.db,
      lead.id,
      {
        kind: "baseline",
        date: TODAY,
        gbp: 12,
        revs: 9,
        listings: 6,
        website: 8,
        notes: null,
        results: [
          { q: 1, tool: "chatgpt", runs: 3, named: 0, who: null, sources: null },
          { q: 2, tool: "google", runs: 3, named: 3, who: null, sources: null },
        ],
      },
      T0,
    );
    const preview = await applyVerified(
      ctx.db,
      { jobId: job.id, checkId: manual.check.id, dryRun: true },
      T0,
    );
    expect(preview.overwrites).toEqual([{ q: 1, tool: "chatgpt", runs: 3, named: 0 }]);
    const done = await applyVerified(ctx.db, { jobId: job.id, checkId: manual.check.id }, T0);
    expect(done.checkId).toBe(manual.check.id);
    const { getCheck } = await import("../src/repo");
    const after = await getCheck(ctx.db, manual.check.id);
    expect(after).toMatchObject({ gbp: 12, revs: 9, listings: 6, website: 8 });
    expect(after?.results.map((r) => `${r.q}:${r.tool}:${r.named}/${r.runs}`).sort()).toEqual([
      "1:chatgpt:3/3",
      "2:google:3/3",
    ]);
    // 6 of 6 runs named -> 40, plus manual 35
    expect(after?.total).toBe(75);
  });

  it("refuses another lead's check and unknown jobs", async () => {
    const { job } = await answered([true]);
    const other = await newLead("Other");
    const c = await addCheck(
      ctx.db,
      other.id,
      {
        kind: "baseline",
        date: TODAY,
        gbp: 0,
        revs: 0,
        listings: 0,
        website: 0,
        notes: null,
        results: [],
      },
      T0,
    );
    await expect(
      applyVerified(ctx.db, { jobId: job.id, checkId: c.check.id, dryRun: true }, T0),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(applyVerified(ctx.db, { jobId: 987654 }, T0)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      applyVerified(ctx.db, { jobId: job.id, checkId: 987654 }, T0),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("morning digest inputs", () => {
  it("lists only clients (won or paid) with their baseline date and the checks done", async () => {
    const won = await createLead(
      ctx.db,
      {
        ...adminLeadCreateSchema.parse({ business: "Won Client", city: "Phoenix" }),
        status: "won",
      },
      T0,
    );
    const paid = await updateLead(ctx.db, (await newLead("Paid Client")).id, { paid: true }, T0);
    const prospect = await newLead("Prospect Only");
    const lost = await updateLead(
      ctx.db,
      (await newLead("Lost Client")).id,
      { paid: true, status: "lost" },
      T0,
    );
    const base = { gbp: 0, revs: 0, listings: 0, website: 0, notes: null, results: [] };
    await addCheck(ctx.db, won.id, { ...base, kind: "baseline", date: "2026-01-01" }, T0);
    await addCheck(ctx.db, won.id, { ...base, kind: "day14", date: "2026-01-15" }, T0);
    await addCheck(ctx.db, prospect.id, { ...base, kind: "baseline", date: "2026-01-01" }, T0);
    const subjects = await recheckSubjects(ctx.db);
    const names = subjects.map((s) => s.business);
    expect(names).toContain("Won Client");
    expect(names).toContain("Paid Client");
    expect(names).not.toContain("Prospect Only");
    expect(names).not.toContain("Lost Client");
    expect(subjects.find((s) => s.leadId === won.id)).toMatchObject({
      baselineDate: "2026-01-01",
      done: expect.arrayContaining(["baseline", "day14"]),
    });
    expect(subjects.find((s) => s.leadId === paid.id)).toMatchObject({
      baselineDate: null,
      done: [],
    });
    expect(lost.status).toBe("lost");
  });

  it("due follow-ups come from each open lead's latest call only", async () => {
    const l = await newLead("Call Pools");
    await addCall(
      ctx.db,
      l.id,
      { outcome: "left_message", notes: null, nextFollowUp: "2026-01-10" },
      T0,
    );
    const due = await dueFollowUpsOn(ctx.db, TODAY);
    expect(due.find((d) => d.leadId === l.id)).toEqual({
      leadId: l.id,
      business: "Call Pools",
      nextFollowUp: "2026-01-10",
      overdue: true,
    });
    await addCall(
      ctx.db,
      l.id,
      { outcome: "spoke", notes: null, nextFollowUp: "2026-02-01" },
      T0 + 5,
    );
    expect((await dueFollowUpsOn(ctx.db, TODAY)).some((d) => d.leadId === l.id)).toBe(false);
  });

  it("a digest can be claimed once per date; releasing allows a retry", async () => {
    expect(await claimDigest(ctx.db, "2040-01-01", 3, T0)).toBe(true);
    expect(await claimDigest(ctx.db, "2040-01-01", 3, T0)).toBe(false);
    await releaseDigest(ctx.db, "2040-01-01");
    expect(await claimDigest(ctx.db, "2040-01-01", 3, T0)).toBe(true);
  });
});

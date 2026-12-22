import { DEFAULT_PRICING, estimateRunMicros } from "@named-local/core";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { handleAssistQueue } from "../src/assist/queue";
import type { AssistMessage } from "../src/env";
import { ASSIST_ENV, depsFor, replayFetch, standardRoute } from "./assist-helpers";
import { baseEnv, body, call, freshSession } from "./helpers";

let cookie = "";
beforeAll(async () => {
  cookie = await freshSession();
});
beforeEach(async () => {
  await baseEnv.DB.batch(
    ["assist_runs", "assist_jobs", "assist_settings", "lead_aliases", "audit_log", "leads"].map(
      (t) => baseEnv.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
});

const get = (p: string, env?: object) => call(p, { cookie, env: env as never });
const send = (p: string, json: unknown, method = "POST", env?: object) =>
  call(p, { method, json, cookie, env: env as never });
const newLead = async (extra: object = { city: "Phoenix" }) =>
  (
    await body<{ id: number }>(
      await send("/api/admin/leads", {
        business: "Blue Wave Pools",
        website: "bluewave.test",
        ...extra,
      }),
    )
  ).id;

/** A queue that records what would be enqueued. */
function fakeQueue() {
  const sent: AssistMessage[] = [];
  return {
    sent,
    queue: {
      send: async (m: AssistMessage) => void sent.push(m),
      sendBatch: async (ms: { body: AssistMessage }[]) => void sent.push(...ms.map((m) => m.body)),
    },
  };
}
const configured = (q: ReturnType<typeof fakeQueue>) => ({ ...ASSIST_ENV, ASSIST_QUEUE: q.queue });
const liveOn = (over: object = {}) =>
  send(
    "/api/admin/assist/settings",
    {
      liveEnabled: true,
      perCheckCapMicros: 5_000_000,
      perDayCapMicros: 10_000_000,
      digestEnabled: true,
      ...over,
    },
    "PUT",
  );

describe("authentication", () => {
  it("every assist route needs the session", async () => {
    for (const [m, p] of [
      ["GET", "/api/admin/assist/settings"],
      ["PUT", "/api/admin/assist/settings"],
      ["GET", "/api/admin/leads/1/assist"],
      ["POST", "/api/admin/leads/1/assist/jobs"],
      ["GET", "/api/admin/assist/runs/1"],
      ["PATCH", "/api/admin/assist/runs/1"],
      ["POST", "/api/admin/assist/jobs/1/apply"],
    ] as const) {
      const res = await call(p, { method: m, json: m === "GET" ? undefined : {} });
      expect(res.status, `${m} ${p}`).toBe(401);
    }
  });
});

describe("settings", () => {
  it("defaults to live calls OFF with the safe caps, and reports what is missing by NAME only", async () => {
    const res = await get("/api/admin/assist/settings", {
      OPENAI_API_KEY: undefined,
      GEMINI_API_KEY: undefined,
    });
    const b = await body<any>(res);
    expect(b.settings).toEqual({
      liveEnabled: false,
      perCheckCapMicros: 5_000_000,
      perDayCapMicros: 10_000_000,
      digestEnabled: true,
    });
    expect(b.status.availableTools).toEqual([]);
    expect(b.status.missing).toContain("ASSIST_MODEL_PARSER");
    expect(JSON.stringify(b)).not.toMatch(/sk-|test-not-real/);
    expect(b.note).toMatch(/can differ from what the consumer apps show/);
  });

  it("lists a tool as available only with BOTH key and model, and a parser", async () => {
    const q = fakeQueue();
    const b = await body<any>(
      await get("/api/admin/assist/settings", { ...configured(q), ASSIST_MODEL_GEMINI: undefined }),
    );
    expect(b.status.availableTools).toEqual(["chatgpt", "perplexity"]);
    expect(b.status.missing).toEqual(["ASSIST_MODEL_GEMINI"]);
    const noParser = await body<any>(
      await get("/api/admin/assist/settings", { ...configured(q), ASSIST_MODEL_PARSER: undefined }),
    );
    expect(noParser.status.availableTools).toEqual([]);
  });

  it("saves, audits, and refuses caps above the hard ceiling or negative caps", async () => {
    expect((await liveOn({ perCheckCapMicros: 1_000_000 })).status).toBe(200);
    expect(
      (await body<any>(await get("/api/admin/assist/settings"))).settings.perCheckCapMicros,
    ).toBe(1_000_000);
    expect((await liveOn({ perCheckCapMicros: 50_000_001 })).status).toBe(400);
    expect((await liveOn({ perDayCapMicros: 100_000_001 })).status).toBe(400);
    expect((await liveOn({ perDayCapMicros: -1 })).status).toBe(400);
    expect((await send("/api/admin/assist/settings", { liveEnabled: "yes" }, "PUT")).status).toBe(
      400,
    );
    const audit = await body<any>(await get("/api/admin/audit?entity=assist"));
    expect(JSON.stringify(audit)).toContain("assist.settings");
  });
});

describe("dry run (the default)", () => {
  it("plans 90 runs with a cost estimate and creates / sends / calls nothing", async () => {
    const id = await newLead();
    const q = fakeQueue();
    const { fn, calls } = replayFetch(standardRoute());
    const res = await send(`/api/admin/leads/${id}/assist/jobs`, {}, "POST", configured(q));
    expect(res.status).toBe(200);
    const b = await body<any>(res);
    expect(b).toMatchObject({
      dryRun: true,
      runs: 90,
      perTool: { chatgpt: 30, gemini: 30, perplexity: 30 },
      job: null,
      liveEnabled: false,
    });
    const per = ["chatgpt", "gemini", "perplexity"].reduce(
      (s, t) => s + 30 * estimateRunMicros(t as never, DEFAULT_PRICING),
      0,
    );
    expect(b.estimateMicros).toBe(per);
    expect(b.blockers.join(" ")).toMatch(/Live calls are switched off/);
    expect(q.sent).toHaveLength(0);
    expect(calls).toHaveLength(0);
    expect(fn).toBeDefined();
    expect((await body<any>(await get(`/api/admin/leads/${id}/assist`))).runs).toEqual([]);
  });

  it("shows that a small cap cannot afford the whole plan", async () => {
    const id = await newLead();
    await liveOn({ perCheckCapMicros: 200_000 });
    const q = fakeQueue();
    const b = await body<any>(
      await send(`/api/admin/leads/${id}/assist/jobs`, { dryRun: true }, "POST", configured(q)),
    );
    expect(b.fitsAll).toBe(false);
    expect(b.limitedBy).toBe("per_check");
    expect(b.affordableRuns).toBeGreaterThan(0);
    expect(b.affordableRuns).toBeLessThan(90);
    expect(b.affordableMicros).toBeLessThanOrEqual(200_000);
  });

  it("still plans (for the cost) when no provider is configured, and says why it cannot start", async () => {
    const id = await newLead();
    const b = await body<any>(
      await send(`/api/admin/leads/${id}/assist/jobs`, {}, "POST", {
        OPENAI_API_KEY: undefined,
        GEMINI_API_KEY: undefined,
        PERPLEXITY_API_KEY: undefined,
      }),
    );
    expect(b.runs).toBe(90);
    expect(b.availableTools).toEqual([]);
    expect(b.blockers.join(" ")).toMatch(/No tool is configured/);
  });
});

describe("starting a job", () => {
  it("is refused (409) while live calls are off, with no rows and nothing queued", async () => {
    const id = await newLead();
    const q = fakeQueue();
    const res = await send(
      `/api/admin/leads/${id}/assist/jobs`,
      { dryRun: false },
      "POST",
      configured(q),
    );
    expect(res.status).toBe(409);
    expect(JSON.stringify(await body(res))).toMatch(/switched off/);
    expect(q.sent).toHaveLength(0);
    expect((await body<any>(await get(`/api/admin/leads/${id}/assist`))).job).toBeNull();
  });

  it("needs the lead's city", async () => {
    const id = await newLead({});
    await liveOn();
    const res = await send(
      `/api/admin/leads/${id}/assist/jobs`,
      { dryRun: false },
      "POST",
      configured(fakeQueue()),
    );
    expect(res.status).toBe(409);
    expect(JSON.stringify(await body(res))).toMatch(/city/);
  });

  it("queues one message per run (90), stores the plan, audits, and refuses a second open job", async () => {
    const id = await newLead();
    await liveOn();
    const q = fakeQueue();
    const res = await send(
      `/api/admin/leads/${id}/assist/jobs`,
      { dryRun: false, kind: "baseline" },
      "POST",
      configured(q),
    );
    expect(res.status).toBe(202);
    const b = await body<any>(res);
    expect(b.job).toMatchObject({ kind: "baseline", status: "queued" });
    expect(q.sent).toHaveLength(90);
    expect(new Set(q.sent.map((m) => m.runId)).size).toBe(90);
    const overview = await body<any>(await get(`/api/admin/leads/${id}/assist`));
    expect(overview.runs).toHaveLength(90);
    expect(
      overview.runs.every(
        (r: any) => r.source === "api" && r.status === "pending" && r.review === "unreviewed",
      ),
    ).toBe(true);
    expect(overview.runs[0].tool).toBe("chatgpt");
    const again = await send(
      `/api/admin/leads/${id}/assist/jobs`,
      { dryRun: false },
      "POST",
      configured(fakeQueue()),
    );
    expect(again.status).toBe(409);
    expect(JSON.stringify(await body(again))).toMatch(/still running/);
    expect(JSON.stringify(await body<any>(await get("/api/admin/audit?entity=lead")))).toContain(
      "assist.start",
    );
  });

  it("a queue failure cancels the job, spends nothing, and tells the owner", async () => {
    const id = await newLead();
    await liveOn();
    const broken = {
      ...ASSIST_ENV,
      ASSIST_QUEUE: {
        send: async () => {},
        sendBatch: async () => {
          throw new Error("down");
        },
      },
    };
    const res = await send(`/api/admin/leads/${id}/assist/jobs`, { dryRun: false }, "POST", broken);
    expect(res.status).toBe(502);
    const overview = await body<any>(await get(`/api/admin/leads/${id}/assist`));
    expect(overview.job.status).toBe("cancelled");
    expect(overview.spend.jobMicros).toBe(0);
  });

  it("404 for an unknown lead", async () => {
    expect(
      (await send("/api/admin/leads/99999/assist/jobs", {}, "POST", configured(fakeQueue())))
        .status,
    ).toBe(404);
    expect((await get("/api/admin/leads/99999/assist")).status).toBe(404);
  });
});

describe("end to end: queue -> review -> apply", () => {
  it("runs through the consumer, lets the owner verify in one keystroke, and only verified runs reach the score", async () => {
    const id = await newLead();
    await liveOn();
    const q = fakeQueue();
    await send(`/api/admin/leads/${id}/assist/jobs`, { dryRun: false }, "POST", configured(q));

    // The consumer works through all 90 queued runs.
    const { fn, calls } = replayFetch(standardRoute("named"));
    const acked: number[] = [];
    const batch = {
      messages: q.sent.map((m, i) => ({
        body: m,
        attempts: 1,
        ack: () => void acked.push(i),
        retry: () => {},
      })),
    } as never;
    await handleAssistQueue(batch, { ...baseEnv, ...ASSIST_ENV }, depsFor(baseEnv, fn));
    expect(acked).toHaveLength(90);
    expect(calls).toHaveLength(180); // one ask + one parse per run

    const overview = await body<any>(await get(`/api/admin/leads/${id}/assist`));
    const done = overview.runs.filter((r: any) => r.status === "ok");
    expect(done).toHaveLength(90);
    expect(overview.spend.jobMicros).toBeGreaterThan(0);

    // Nothing verified yet -> nothing can be applied.
    const preview0 = await body<any>(
      await send(`/api/admin/assist/jobs/${overview.job.id}/apply`, {}),
    );
    expect(preview0).toMatchObject({ cells: [], verifiedRuns: 0, excludedRuns: 90 });

    // One keystroke verifies the whole q1/chatgpt cell (3 runs).
    const cell = await body<any>(
      await send(`/api/admin/assist/jobs/${overview.job.id}/cells/verify`, {
        q: 1,
        tool: "chatgpt",
      }),
    );
    expect(cell).toEqual({ verified: 3, blocked: 0 });
    // Reject one q1/gemini run, verify the other two.
    const gem = done.filter((r: any) => r.tool === "gemini" && r.q === 1);
    expect(
      (await send(`/api/admin/assist/runs/${gem[0].id}`, { action: "reject" }, "PATCH")).status,
    ).toBe(200);
    await send(`/api/admin/assist/runs/${gem[1].id}`, { action: "verify", named: false }, "PATCH");
    await send(`/api/admin/assist/runs/${gem[2].id}`, { action: "verify" }, "PATCH");

    const preview = await body<any>(
      await send(`/api/admin/assist/jobs/${overview.job.id}/apply`, {}),
    );
    // only the fully verified cell is applied; the half-reviewed gemini cell is reported, not scored
    expect(preview.cells).toEqual([
      {
        q: 1,
        tool: "chatgpt",
        runs: 3,
        named: 3,
        who: "Sunny Day Pool Care, Desert Aqua Services",
        sources: "https://www.bluewave.test/services https://www.yelp.test/biz/sunny-day",
      },
    ]);
    expect(preview.partial).toEqual([{ q: 1, tool: "gemini", verified: 2 }]);
    expect(preview.dryRun).toBe(true);
    expect((await body<any>(await get(`/api/admin/leads/${id}`))).checks).toHaveLength(0); // preview wrote nothing

    const applied = await send(`/api/admin/assist/jobs/${overview.job.id}/apply`, {
      dryRun: false,
      kind: "baseline",
      date: "2026-01-15",
    });
    expect(applied.status).toBe(200);
    const full = await body<any>(await get(`/api/admin/leads/${id}`));
    expect(full.checks).toHaveLength(1);
    expect(full.checks[0]).toMatchObject({ kind: "baseline", ai: 40, gbp: 0, runs: 3, named: 3 });
    expect(full.checks[0].notes).toMatch(/Google AI was not run/);
    const marks = await body<any>(await get(`/api/admin/checks/${full.checks[0].id}/assist`));
    expect(marks.cells).toEqual([{ q: 1, tool: "chatgpt", runs: 3, named: 3 }]);
  });

  it("the full answer is available for review, with the question and no secrets", async () => {
    const id = await newLead();
    await liveOn();
    const q = fakeQueue();
    await send(`/api/admin/leads/${id}/assist/jobs`, { dryRun: false }, "POST", configured(q));
    const { fn } = replayFetch(standardRoute("named"));
    await handleAssistQueue(
      { messages: [{ body: q.sent[0], attempts: 1, ack() {}, retry() {} }] } as never,
      { ...baseEnv, ...ASSIST_ENV },
      depsFor(baseEnv, fn),
    );
    const detail = await body<any>(await get(`/api/admin/assist/runs/${q.sent[0]?.runId}`));
    expect(detail.question).toBe("Who is the best local service provider in Phoenix?");
    expect(detail.rawAnswer).toContain("Blue Wave Pools LLC");
    expect(detail.modelVersion).toBe("fixture-model-2026-01-01");
    expect(JSON.stringify(detail)).not.toMatch(/sk-test|Bearer/);
    expect((await get("/api/admin/assist/runs/99999")).status).toBe(404);
  });

  it("a crash after the budget was reserved is recovered: retried while attempts remain, failed and freed on the last", async () => {
    const id = await newLead();
    await liveOn();
    const q = fakeQueue();
    await send(`/api/admin/leads/${id}/assist/jobs`, { dryRun: false }, "POST", configured(q));
    const rid = q.sent[0]?.runId;
    const crashing = () => {
      const { fn } = replayFetch(standardRoute("named"));
      let n = 0;
      // The 2nd clock read happens after the paid calls, outside any provider error handling.
      return depsFor(baseEnv, fn, () => {
        if (++n === 2) throw new Error("simulated crash after reservation");
        return Date.UTC(2026, 0, 15, 13);
      });
    };
    const events: string[] = [];
    const msg = (attempts: number) =>
      ({
        messages: [
          {
            body: q.sent[0],
            attempts,
            ack: () => void events.push("ack"),
            retry: () => void events.push("retry"),
          },
        ],
      }) as never;

    await handleAssistQueue(msg(1), { ...baseEnv, ...ASSIST_ENV }, crashing());
    expect(events).toEqual(["retry"]);
    let run = await body<any>(await get(`/api/admin/assist/runs/${rid}`));
    expect(run.status).toBe("pending"); // reservation released, so the retry can run

    await handleAssistQueue(msg(3), { ...baseEnv, ...ASSIST_ENV }, crashing());
    expect(events).toEqual(["retry", "ack"]);
    run = await body<any>(await get(`/api/admin/assist/runs/${rid}`));
    expect(run.status).toBe("error");
    const open = await baseEnv.DB.prepare(
      "SELECT count(*) AS n FROM assist_runs WHERE id = ? AND status IN ('pending','running')",
    )
      .bind(rid)
      .first<{ n: number }>();
    expect(open?.n).toBe(0);
  });

  it("an ambiguous answer needs an explicit yes/no (409 otherwise), and can teach the alias", async () => {
    const id = await newLead();
    await liveOn();
    const q = fakeQueue();
    await send(`/api/admin/leads/${id}/assist/jobs`, { dryRun: false }, "POST", configured(q));
    const { fn } = replayFetch(standardRoute("ambiguous"));
    await handleAssistQueue(
      { messages: [{ body: q.sent[0], attempts: 1, ack() {}, retry() {} }] } as never,
      { ...baseEnv, ...ASSIST_ENV },
      depsFor(baseEnv, fn),
    );
    const rid = q.sent[0]?.runId;
    const run = await body<any>(await get(`/api/admin/assist/runs/${rid}`));
    expect(run).toMatchObject({
      needsConfirm: true,
      finalNamed: null,
      ambiguous: [{ name: "Blue Wave Pool Service" }],
    });
    const refused = await send(`/api/admin/assist/runs/${rid}`, { action: "verify" }, "PATCH");
    expect(refused.status).toBe(409);
    const yes = await send(
      `/api/admin/assist/runs/${rid}`,
      { action: "verify", named: true, addAlias: true },
      "PATCH",
    );
    expect(yes.status).toBe(200);
    expect(await body(yes)).toMatchObject({ finalNamed: true, review: "verified" });
    expect((await body<any>(await get(`/api/admin/leads/${id}/assist`))).aliases).toEqual([
      "Blue Wave Pool Service",
    ]);
  });

  it("rejects bad review bodies", async () => {
    expect((await send("/api/admin/assist/runs/1", { action: "approve" }, "PATCH")).status).toBe(
      400,
    );
    expect(
      (await send("/api/admin/assist/runs/1", { action: "verify", named: "yes" }, "PATCH")).status,
    ).toBe(400);
    expect((await send("/api/admin/assist/runs/99999", { action: "reject" }, "PATCH")).status).toBe(
      404,
    );
  });

  it("cancel stops queued runs; retry re-queues them under the budget check", async () => {
    const id = await newLead();
    await liveOn();
    const q = fakeQueue();
    await send(`/api/admin/leads/${id}/assist/jobs`, { dryRun: false }, "POST", configured(q));
    const job = (await body<any>(await get(`/api/admin/leads/${id}/assist`))).job.id;
    expect(await body(await send(`/api/admin/assist/jobs/${job}/cancel`, {}))).toEqual({
      cancelled: 90,
    });
    const q2 = fakeQueue();
    expect(
      await body(await send(`/api/admin/assist/jobs/${job}/retry`, {}, "POST", configured(q2))),
    ).toEqual({ queued: 90 });
    expect(q2.sent).toHaveLength(90);
    // retry is refused when live calls are off
    await liveOn({ liveEnabled: false });
    expect(
      (await send(`/api/admin/assist/jobs/${job}/retry`, {}, "POST", configured(fakeQueue())))
        .status,
    ).toBe(409);
    expect((await send("/api/admin/assist/jobs/99999/cancel", {})).status).toBe(404);
    expect((await send("/api/admin/assist/jobs/99999/retry", {})).status).toBe(404);
  });

  it("aliases are validated and limited", async () => {
    const id = await newLead();
    expect(
      await body(
        await send(`/api/admin/leads/${id}/assist/aliases`, { aliases: ["BWP", "bwp"] }, "PUT"),
      ),
    ).toEqual({ aliases: ["BWP"] });
    expect(
      (
        await send(
          `/api/admin/leads/${id}/assist/aliases`,
          { aliases: Array.from({ length: 11 }, (_, i) => `n${i}`) },
          "PUT",
        )
      ).status,
    ).toBe(400);
    expect(
      (await send("/api/admin/leads/99999/assist/aliases", { aliases: ["x"] }, "PUT")).status,
    ).toBe(404);
  });
});

describe("queue consumer", () => {
  it("drops malformed messages, retries retryable failures with backoff, and acks the rest", async () => {
    const id = await newLead();
    await liveOn();
    const q = fakeQueue();
    await send(`/api/admin/leads/${id}/assist/jobs`, { dryRun: false }, "POST", configured(q));
    const log: string[] = [];
    const msg = (b: unknown, attempts = 1) => ({
      body: b,
      attempts,
      ack: () => void log.push("ack"),
      retry: (o?: { delaySeconds?: number }) => void log.push(`retry:${o?.delaySeconds}`),
    });
    const { fn } = replayFetch(() => ({ status: 429, body: {} }));
    await handleAssistQueue(
      { messages: [msg({ nope: true }), msg(q.sent[0]), msg(q.sent[1], 2)] } as never,
      { ...baseEnv, ...ASSIST_ENV },
      depsFor(baseEnv, fn),
    );
    expect(log).toEqual(["ack", "retry:15", "retry:30"]);
  });

  it("an unexpected crash retries, then acks after the last attempt instead of looping forever", async () => {
    const log: string[] = [];
    const m = (attempts: number) => ({
      body: { runId: 1 },
      attempts,
      ack: () => void log.push("ack"),
      retry: () => void log.push("retry"),
    });
    const boom = {
      providers: {},
      parser: null,
      pricing: DEFAULT_PRICING,
      now: () => {
        throw new Error("boom");
      },
    };
    await handleAssistQueue({ messages: [m(1), m(3)] } as never, baseEnv, boom as never);
    expect(log).toEqual(["retry", "ack"]);
  });
});

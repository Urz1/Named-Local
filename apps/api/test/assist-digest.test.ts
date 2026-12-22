import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { adminLeadCreateSchema } from "@named-local/core";
import {
  addCall,
  addCheck,
  createLead,
  drizzle,
  saveAssistSettings,
  schema,
} from "@named-local/db";
import { beforeEach, describe, expect, it } from "vitest";
import { runMorningJob } from "../src/assist/digest";
import worker from "../src/index";
import type { Email } from "../src/lib/email";
import { baseEnv } from "./helpers";

const db = drizzle(baseEnv.DB, { schema });
const NOW = Date.UTC(2026, 0, 20, 13); // 2026-01-20: day 14 of a 01-01 baseline is 5 days overdue
const TODAY_AT = (d: string) => Date.parse(`${d}T13:00:00Z`);

beforeEach(async () => {
  await baseEnv.DB.batch(
    ["digest_log", "assist_settings", "calls", "checks", "leads"].map((t) =>
      baseEnv.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
});

const base = { gbp: 0, revs: 0, listings: 0, website: 0, notes: null, results: [] };
async function client(business: string, baseline: string, extra: string[] = []) {
  const lead = await createLead(
    db,
    { ...adminLeadCreateSchema.parse({ business, city: "Phoenix" }), status: "won" },
    NOW,
  );
  await addCheck(db, lead.id, { ...base, kind: "baseline", date: baseline }, NOW);
  for (const kind of extra)
    await addCheck(db, lead.id, { ...base, kind: kind as "day14", date: baseline }, NOW);
  return lead;
}
const recorder = (ok = true) => {
  const sent: Email[] = [];
  const send = async (_env: unknown, mail: Email) => {
    sent.push(mail);
    return ok;
  };
  return { sent, send: send as never };
};

describe("morning digest", () => {
  it("sends nothing (no empty email) when nothing is due", async () => {
    await client("Fresh Pools", "2026-01-19");
    const r = recorder();
    expect(await runMorningJob(baseEnv, NOW, r.send)).toBe("nothing_due");
    expect(r.sent).toHaveLength(0);
  });

  it("emails the owner the due re-checks and follow-ups, once per day", async () => {
    await client("Overdue Pools", "2026-01-01");
    await client("Tomorrow Pools", "2026-01-06"); // day 14 = 01-20 -> due today
    const prospect = await createLead(
      db,
      adminLeadCreateSchema.parse({ business: "Call Me Pools" }),
      NOW,
    );
    await addCall(
      db,
      prospect.id,
      { outcome: "left_message", notes: null, nextFollowUp: "2026-01-19" },
      NOW,
    );

    const r = recorder();
    expect(await runMorningJob(baseEnv, NOW, r.send)).toBe("sent");
    expect(r.sent).toHaveLength(1);
    const mail = r.sent[0] as Email;
    expect(mail.to).toBe("owner@mail.test");
    expect(mail.subject).toBe("Due today: 2 re-checks, 1 follow-up");
    expect(mail.text).toContain("Overdue Pools (Phoenix): Day 14, 5 days overdue");
    expect(mail.text).not.toContain("Day 30"); // due 01-31, still days away
    expect(mail.text).toContain("Tomorrow Pools (Phoenix): Day 14, due today");
    expect(mail.text).toContain("Call Me Pools: overdue since 2026-01-19");
    expect(mail.text).toContain("https://app.test/leads/");
    expect(mail.html).toContain("<pre");

    // A doubled or retried trigger the same day must not send again.
    expect(await runMorningJob(baseEnv, NOW + 3_600_000, r.send)).toBe("already_sent");
    expect(r.sent).toHaveLength(1);
    // The next day is a new digest.
    expect(await runMorningJob(baseEnv, TODAY_AT("2026-01-21"), r.send)).toBe("sent");
    expect(r.sent).toHaveLength(2);
  });

  it("a recorded re-check stops being listed; prospects that are not clients never get re-check reminders", async () => {
    await client("Done Pools", "2025-12-21", ["day14"]); // day 30 = 2026-01-20 = today
    const prospect = await createLead(
      db,
      adminLeadCreateSchema.parse({ business: "Prospect Pools" }),
      NOW,
    );
    await addCheck(db, prospect.id, { ...base, kind: "baseline", date: "2026-01-01" }, NOW);
    const r = recorder();
    await runMorningJob(baseEnv, NOW, r.send);
    const text = r.sent[0]?.text ?? "";
    expect(text).toContain("Done Pools (Phoenix): Day 30");
    expect(text).not.toContain("Day 14");
    expect(text).not.toContain("Prospect Pools");
  });

  it("a failed send releases the claim so the next run can try again", async () => {
    await client("Overdue Pools", "2026-01-01");
    const bad = recorder(false);
    expect(await runMorningJob(baseEnv, NOW, bad.send)).toBe("failed");
    const good = recorder(true);
    expect(await runMorningJob(baseEnv, NOW + 60_000, good.send)).toBe("sent");
  });

  it("can be switched off, and skips cleanly with no recipient", async () => {
    await client("Overdue Pools", "2026-01-01");
    const r = recorder();
    await saveAssistSettings(
      db,
      { liveEnabled: false, perCheckCapMicros: 1, perDayCapMicros: 1, digestEnabled: false },
      NOW,
    );
    expect(await runMorningJob(baseEnv, NOW, r.send)).toBe("disabled");
    await saveAssistSettings(
      db,
      { liveEnabled: false, perCheckCapMicros: 1, perDayCapMicros: 1, digestEnabled: true },
      NOW,
    );
    expect(await runMorningJob({ ...baseEnv, OWNER_ALERT_EMAIL: undefined }, NOW, r.send)).toBe(
      "no_recipient",
    );
    expect(r.sent).toHaveLength(0);
  });

  it("sweeps runs a dead consumer left 'running'", async () => {
    const lead = await client("Sweep Pools", "2026-01-19");
    await baseEnv.DB.prepare(
      "insert into assist_jobs (lead_id, kind, status, estimate_micros, created_at, updated_at) values (?, 'baseline', 'running', 1, 1, 1)",
    )
      .bind(lead.id)
      .run();
    const job = await baseEnv.DB.prepare("select id from assist_jobs where lead_id = ?")
      .bind(lead.id)
      .first<{ id: number }>();
    await baseEnv.DB.prepare(
      "insert into assist_runs (job_id, lead_id, q, tool, run, question, status, cost_micros, started_at, created_at) values (?, ?, 1, 'chatgpt', 1, 'q', 'running', 123, ?, 1)",
    )
      .bind(job?.id, lead.id, NOW - 3_600_000)
      .run();
    await runMorningJob(baseEnv, NOW, recorder().send);
    const run = await baseEnv.DB.prepare(
      "select status, cost_micros from assist_runs where job_id = ?",
    )
      .bind(job?.id)
      .first<{ status: string; cost_micros: number }>();
    expect(run).toEqual({ status: "error", cost_micros: 123 });
  });

  it("the Worker's scheduled() entry point runs the job without throwing", async () => {
    const ctx = createExecutionContext();
    await worker.scheduled(
      { cron: "0 13 * * *", scheduledTime: NOW, noRetry() {} } as never,
      baseEnv,
      ctx,
    );
    await waitOnExecutionContext(ctx);
    expect(typeof worker.queue).toBe("function");
    expect(typeof worker.fetch).toBe("function");
  });
});

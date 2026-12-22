import { toIsoDate } from "@named-local/core";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { baseEnv, body, call, freshSession } from "./helpers";

let cookie = "";
beforeAll(async () => {
  cookie = await freshSession();
});
beforeEach(async () => {
  await baseEnv.DB.batch(["audit_log", "leads"].map((t) => baseEnv.DB.prepare(`DELETE FROM ${t}`)));
});

const post = (p: string, json: unknown) => call(p, { json, cookie });
const newLead = async (business: string) =>
  (await body<{ id: number }>(await post("/api/admin/leads", { business }))).id;
const day = (offset: number) => toIsoDate(Date.now() + offset * 86_400_000);

describe("call log", () => {
  it("logs, lists newest first and deletes; validates input", async () => {
    const id = await newLead("Call Pools");
    expect((await post(`/api/admin/leads/${id}/calls`, { outcome: "nope" })).status).toBe(400);
    expect(
      (await post(`/api/admin/leads/${id}/calls`, { outcome: "spoke", nextFollowUp: "tomorrow" }))
        .status,
    ).toBe(400);
    expect((await post("/api/admin/leads/9999/calls", { outcome: "spoke" })).status).toBe(404);

    const a = await body<{ id: number }>(
      await post(`/api/admin/leads/${id}/calls`, { outcome: "no_answer", notes: " first " }),
    );
    const b = await body<{ id: number; notes: string | null }>(
      await post(`/api/admin/leads/${id}/calls`, { outcome: "spoke", nextFollowUp: day(2) }),
    );
    const list = await body<{ id: number; notes: string | null }[]>(
      await call(`/api/admin/leads/${id}/calls`, { cookie }),
    );
    expect(list.map((c) => c.id)).toEqual([b.id, a.id]);
    expect(list[1]?.notes).toBe("first");

    const del = await call(`/api/admin/calls/${a.id}`, { method: "DELETE", cookie });
    expect(del.status).toBe(200);
    expect((await call(`/api/admin/calls/${a.id}`, { method: "DELETE", cookie })).status).toBe(404);
  });

  it("dashboard lists only the LATEST call per open lead when its follow-up is due", async () => {
    const due = await newLead("Due Pools");
    const later = await newLead("Later Pools");
    const superseded = await newLead("Superseded Pools");
    const won = await newLead("Won Pools");
    await post(`/api/admin/leads/${due}/calls`, { outcome: "left_message", nextFollowUp: day(-3) });
    await post(`/api/admin/leads/${later}/calls`, { outcome: "spoke", nextFollowUp: day(5) });
    await post(`/api/admin/leads/${superseded}/calls`, {
      outcome: "no_answer",
      nextFollowUp: day(-1),
    });
    await post(`/api/admin/leads/${superseded}/calls`, { outcome: "spoke", nextFollowUp: null });
    await post(`/api/admin/leads/${won}/calls`, { outcome: "booked", nextFollowUp: day(0) });
    await call(`/api/admin/leads/${won}`, { method: "PATCH", json: { status: "won" }, cookie });

    const dash = await body<{
      dueCalls: { leadId: number; overdue: boolean; nextFollowUp: string }[];
    }>(await call("/api/admin/dashboard", { cookie }));
    expect(dash.dueCalls.map((d) => d.leadId)).toEqual([due]);
    expect(dash.dueCalls[0]).toMatchObject({ overdue: true, nextFollowUp: day(-3) });
  });

  it("is removed with the lead when purged (cascade)", async () => {
    const id = await newLead("Gone Pools");
    await post(`/api/admin/leads/${id}/calls`, { outcome: "spoke" });
    await call(`/api/admin/leads/${id}`, { method: "DELETE", cookie });
    await post("/api/admin/maintenance/purge", { olderThanDays: 0 });
    const n = await baseEnv.DB.prepare("SELECT count(*) AS n FROM calls").first<{ n: number }>();
    expect(n?.n).toBe(0);
  });
});

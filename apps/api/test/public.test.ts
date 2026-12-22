import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { baseEnv, body, call, countingLimiter, resetDb, VALID_LEAD } from "./helpers";

type Fetch = typeof fetch;
let turnstile: "ok" | "fail" | "down" | "http500" = "ok";
let resendStatuses: number[] = [];
const sent: { url: string; init: RequestInit }[] = [];
const realFetch: Fetch = globalThis.fetch;

beforeEach(async () => {
  await resetDb();
  turnstile = "ok";
  resendStatuses = [200];
  sent.length = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://challenges.cloudflare.com/")) {
      sent.push({ url, init: init ?? {} });
      if (turnstile === "down") throw new TypeError("network down");
      if (turnstile === "http500") return new Response("boom", { status: 500 });
      return Response.json({ success: turnstile === "ok" });
    }
    if (url === "https://api.resend.com/emails") {
      sent.push({ url, init: init ?? {} });
      // The scripted statuses apply to the owner alert; the visitor confirmation always succeeds.
      const isAlert = String(init?.body ?? "").includes("New lead");
      const status = !isAlert
        ? 200
        : resendStatuses.length > 1
          ? (resendStatuses.shift() as number)
          : (resendStatuses[0] as number);
      return new Response(JSON.stringify({ id: "x" }), { status });
    }
    return realFetch(input as RequestInfo, init);
  });
});
afterEach(() => vi.restoreAllMocks());

const submit = (extra: Record<string, unknown> = {}, opts: Parameters<typeof call>[1] = {}) =>
  call("/api/leads", { json: { ...VALID_LEAD, turnstileToken: "tok", ...extra }, ...opts });
const count = async (t = "leads") =>
  (await baseEnv.DB.prepare(`SELECT count(*) AS n FROM ${t}`).first<{ n: number }>())?.n;

describe("POST /api/leads attribution", () => {
  it("stores campaign attribution and labels the lead by utm source", async () => {
    const res = await submit({
      attribution: {
        utmSource: "Google",
        utmMedium: "cpc",
        utmCampaign: "pool-repair",
        clickIdKind: "gclid",
        landingPath: "/lp/ai-check/",
      },
    });
    expect(res.status).toBe(201);
    const row = await baseEnv.DB.prepare("SELECT * FROM leads").first<Record<string, unknown>>();
    expect(row).toMatchObject({
      source: "google",
      utm_source: "google",
      utm_medium: "cpc",
      utm_campaign: "pool-repair",
      click_id_kind: "gclid",
      landing_path: "/lp/ai-check/",
    });
  });
  it("falls back to referrer then web when there is no campaign", async () => {
    await submit({ attribution: { referrerHost: "l.facebook.com" } });
    expect(
      (await baseEnv.DB.prepare("SELECT source FROM leads").first<{ source: string }>())?.source,
    ).toBe("ref:l.facebook.com");
    await resetDb();
    await submit();
    expect(
      (await baseEnv.DB.prepare("SELECT source FROM leads").first<{ source: string }>())?.source,
    ).toBe("web");
  });
});

describe("POST /api/leads", () => {
  it("stores a valid lead, answers 201 without leaking the id, and audits it", async () => {
    const res = await submit();
    expect(res.status).toBe(201);
    expect(await body(res)).toEqual({ ok: true });
    const row = await baseEnv.DB.prepare("SELECT * FROM leads").first<Record<string, unknown>>();
    expect(row).toMatchObject({
      business: "Blue Wave Pools",
      source: "web",
      status: "new",
      email: "pat@bluewave.test",
    });
    const a = await baseEnv.DB.prepare("SELECT actor, action FROM audit_log").first();
    expect(a).toEqual({ actor: "public", action: "lead.create" });
  });

  it("verifies Turnstile server-side with the secret, token and client IP", async () => {
    await submit({}, { ip: "198.51.100.20" });
    const ts = sent.find((s) => s.url.includes("challenges.cloudflare.com"));
    const form = ts?.init.body as URLSearchParams;
    expect(form.get("response")).toBe("tok");
    expect(form.get("secret")).toBe(baseEnv.TURNSTILE_SECRET);
    expect(form.get("remoteip")).toBe("198.51.100.20");
  });

  it("rejects a failed Turnstile check (400) and stores nothing", async () => {
    turnstile = "fail";
    const res = await submit();
    expect(res.status).toBe(400);
    expect(await count()).toBe(0);
  });

  it("rejects a missing Turnstile token without calling Cloudflare", async () => {
    const res = await call("/api/leads", { json: VALID_LEAD });
    expect(res.status).toBe(400);
    expect(sent.filter((s) => s.url.includes("challenges"))).toHaveLength(0);
    expect(await count()).toBe(0);
  });

  it("fails closed when TURNSTILE_SECRET is unset or tiny (503), stores nothing", async () => {
    expect((await submit({}, { env: { TURNSTILE_SECRET: undefined } })).status).toBe(503);
    expect((await submit({}, { env: { TURNSTILE_SECRET: "x" } })).status).toBe(503);
    expect(await count()).toBe(0);
  });

  it("fails closed when Cloudflare is unreachable or errors (503), stores nothing", async () => {
    turnstile = "down";
    expect((await submit()).status).toBe(503);
    turnstile = "http500";
    expect((await submit()).status).toBe(503);
    expect(await count()).toBe(0);
  });

  it("honeypot: looks like success, stores nothing, never contacts Turnstile or email", async () => {
    const res = await submit({ _hp: "https://spam.test" });
    expect(res.status).toBe(201);
    expect(await body(res)).toEqual({ ok: true });
    expect(await count()).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it("rate limits per client IP using the Workers binding, keyed on cf-connecting-ip only", async () => {
    const lim = countingLimiter(2);
    const go = (xff: string) =>
      submit(
        {},
        { ip: "203.0.113.50", headers: { "x-forwarded-for": xff }, env: { LEAD_LIMITER: lim } },
      );
    expect((await go("9.9.9.1")).status).toBe(201);
    expect((await go("9.9.9.2")).status).toBe(201);
    const blocked = await go("9.9.9.3");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("60");
    expect(blocked.headers.get("content-type")).toContain("application/problem+json");
    expect(new Set(lim.keys)).toEqual(new Set(["lead:203.0.113.50"]));
    expect(await count()).toBe(2);
    // A different real IP gets its own budget.
    expect((await submit({}, { ip: "203.0.113.51", env: { LEAD_LIMITER: lim } })).status).toBe(201);
  });

  it("requests with no cf-connecting-ip share one strict bucket instead of trusting x-forwarded-for", async () => {
    const lim = countingLimiter(1);
    await submit({}, { headers: { "x-forwarded-for": "1.2.3.4" }, env: { LEAD_LIMITER: lim } });
    const second = await submit(
      {},
      { headers: { "x-forwarded-for": "5.6.7.8" }, env: { LEAD_LIMITER: lim } },
    );
    expect(second.status).toBe(429);
    expect(lim.keys).toEqual(["lead:no-ip", "lead:no-ip"]);
  });

  it("a missing limiter binding denies the request (fail closed)", async () => {
    expect((await submit({}, { env: { LEAD_LIMITER: undefined } })).status).toBe(503);
    expect(await count()).toBe(0);
  });

  it("validates input at the boundary with a problem+json listing the bad fields", async () => {
    const res = await submit({ business: "x", email: "nope", phone: undefined });
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    const p = await body<{ errors: { path: string }[]; requestId: string }>(res);
    expect(p.errors.map((e) => e.path)).toContain("business");
    expect(p.requestId).toBe(res.headers.get("x-request-id"));
  });

  it("requires an email or a phone", async () => {
    expect((await submit({ email: "", phone: "" })).status).toBe(400);
  });

  it("rejects malformed JSON with a generic message", async () => {
    const res = await call("/api/leads", {
      body: "{not json",
      headers: { "content-type": "application/json" },
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(await body(res))).not.toMatch(/JSON|Unexpected|position/);
  });

  it("rejects bodies over 32 KiB (413) before parsing them", async () => {
    const res = await call("/api/leads", {
      body: JSON.stringify({ ...VALID_LEAD, note: "a".repeat(40 * 1024) }),
      headers: { "content-type": "application/json" },
    });
    expect(res.status).toBe(413);
    expect(await count()).toBe(0);
  });

  it("does not need a session or Origin (it is a public form)", async () => {
    expect((await submit({}, { origin: false })).status).toBe(201);
  });
});

const ownerMails = () =>
  sent.filter((s) => s.url.includes("resend") && String(s.init.body).includes("New lead"));

describe("lead confirmation email", () => {
  it("emails the visitor a plain confirmation with the owner as reply-to", async () => {
    await submit();
    const mail = sent.find(
      (s) =>
        s.url.includes("resend") &&
        String(s.init.body).includes("pat@bluewave.test") &&
        String(s.init.body).includes("received your request"),
    );
    const p = JSON.parse(String(mail?.init.body)) as Record<string, unknown>;
    expect(p.to).toEqual(["pat@bluewave.test"]);
    expect(p.reply_to).toBe("owner@mail.test");
    expect(String(p.text)).toContain("Blue Wave Pools");
  });

  it("escapes what the visitor typed", async () => {
    await submit({ business: "<b>x</b>" });
    const mail = sent.find((s) => String(s.init.body).includes("received your request"));
    expect(String(JSON.parse(String(mail?.init.body)).html)).not.toContain("<b>");
  });

  it("sends nothing to a honeypot submission", async () => {
    await submit({ _hp: "bot" });
    expect(sent.filter((s) => s.url.includes("resend"))).toHaveLength(0);
  });
});

describe("owner alert email (Resend)", () => {
  it("sends a plain-text + HTML alert with the lead details, without delaying the 201", async () => {
    const res = await submit();
    expect(res.status).toBe(201);
    const mail = sent.find(
      (s) =>
        s.url === "https://api.resend.com/emails" &&
        String(s.init.body).includes("owner@mail.test"),
    );
    const payload = JSON.parse(String(mail?.init.body)) as Record<string, string>;
    expect(payload.to).toEqual(["owner@mail.test"]);
    expect(payload.subject).toBe("New lead: Blue Wave Pools");
    expect(payload.text).toContain("pat@bluewave.test");
    expect(payload.text).toContain("https://app.test/admin/leads/");
    expect((mail?.init.headers as Record<string, string> | undefined)?.authorization).toBe(
      `Bearer ${baseEnv.RESEND_API_KEY}`,
    );
  });

  it("HTML-escapes everything the visitor typed and keeps the subject on one line", async () => {
    await submit({
      business: "<img src=x onerror=alert(1)>\r\nBcc: evil@x.test",
      note: "<script>alert(1)</script>",
    });
    const payload = JSON.parse(
      String(
        sent.find((s) => s.url.includes("resend") && String(s.init.body).includes("New lead"))?.init
          .body,
      ),
    ) as Record<string, string>;
    expect(payload.html).not.toContain("<script>");
    expect(payload.html).not.toContain("<img");
    expect(payload.html).toContain("&#60;script&#62;");
    expect(payload.subject).not.toMatch(/[\r\n]/);
  });

  it("retries on 5xx/429 with backoff and still returns 201", async () => {
    resendStatuses = [500, 429, 200];
    const res = await submit();
    expect(res.status).toBe(201);
    expect(ownerMails()).toHaveLength(3);
  }, 15_000);

  it("failure is logged and never blocks or fails the request", async () => {
    resendStatuses = [500];
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await submit();
    expect(res.status).toBe(201);
    expect(await count()).toBe(1);
    expect(errors.mock.calls.some((c) => String(c[0]).includes("email send failed"))).toBe(true);
  }, 15_000);

  it("does not retry a 4xx (it cannot succeed)", async () => {
    resendStatuses = [422];
    await submit();
    expect(ownerMails()).toHaveLength(1);
  });

  it("no alert is attempted when email is not configured", async () => {
    const res = await submit({}, { env: { RESEND_API_KEY: undefined } });
    expect(res.status).toBe(201);
    expect(sent.filter((s) => s.url.includes("resend"))).toHaveLength(0);
  });
});

describe("CORS", () => {
  it("allows only configured origins on the public routes", async () => {
    const ok = await submit({}, { headers: { origin: "https://site.test" }, origin: false });
    expect(ok.headers.get("access-control-allow-origin")).toBe("https://site.test");
    expect(ok.headers.get("vary")).toContain("Origin");
    const evil = await submit({}, { headers: { origin: "https://evil.test" }, origin: false });
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
  });
  it("answers preflight only for allowed origins", async () => {
    const ok = await call("/api/leads", {
      method: "OPTIONS",
      headers: { origin: "https://site.test" },
      origin: false,
    });
    expect(ok.status).toBe(204);
    expect(ok.headers.get("access-control-allow-methods")).toBe("GET, POST, OPTIONS");
    const evil = await call("/api/leads", {
      method: "OPTIONS",
      headers: { origin: "https://evil.test" },
      origin: false,
    });
    expect(evil.status).toBe(204);
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
  });
  it("admin and auth routes never send CORS headers, even to an allowed origin", async () => {
    for (const p of ["/api/admin/me", "/api/auth/get-session"]) {
      const r = await call(p, { headers: { origin: "https://site.test" }, origin: false });
      expect(r.headers.get("access-control-allow-origin"), p).toBeNull();
    }
    const pre = await call("/api/admin/leads", {
      method: "OPTIONS",
      headers: { origin: "https://site.test", "access-control-request-method": "POST" },
      origin: false,
    });
    expect(pre.headers.get("access-control-allow-origin")).toBeNull();
  });
});

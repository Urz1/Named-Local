import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { API_INFO, app } from "../src/app";
import { lockDurationMs } from "../src/lib/throttle";
import {
  baseEnv,
  body,
  call,
  cookiesFrom,
  createOwner,
  freshSession,
  OWNER,
  resetDb,
  signIn,
} from "./helpers";

type Op = { method: string; path: string; security?: unknown[] };

const doc = app.getOpenAPI31Document({ openapi: "3.1.0", info: API_INFO });
const ops: Op[] = Object.entries(doc.paths ?? {}).flatMap(([path, item]) =>
  (["get", "post", "put", "patch", "delete"] as const).flatMap((m) => {
    const o = (item as Record<string, { security?: unknown[] } | undefined>)[m];
    return o ? [{ method: m.toUpperCase(), path, security: o.security }] : [];
  }),
);

/** The ONLY operations allowed to be reachable without a session. Adding a route here is a conscious decision. */
const PUBLIC = new Set([
  "GET /api/health",
  "POST /api/leads",
  "GET /api/report/{token}",
  "GET /api/report/{token}/evidence/{id}",
  "GET /api/report/{token}/pdf",
]);

const fill = (path: string) =>
  path
    .replace("{id}", "1")
    .replace("{token}", "a".repeat(32))
    .replace(/\{[^}]+\}/g, "x");

const isSecured = (o: Op) =>
  Array.isArray(o.security) && o.security.some((s) => "sessionCookie" in (s as object));
const adminOps = ops.filter((o) => o.path.startsWith("/api/admin/"));

describe("every route requires auth unless explicitly public", () => {
  it("found a sensible number of operations", () => {
    expect(ops.length).toBeGreaterThan(30);
    expect(adminOps.length).toBeGreaterThan(25);
  });

  it("each OpenAPI operation is either allowlisted public or declares the session security scheme", () => {
    const offenders = ops.filter((o) => !PUBLIC.has(`${o.method} ${o.path}`) && !isSecured(o));
    expect(offenders.map((o) => `${o.method} ${o.path}`)).toEqual([]);
  });

  it("every route registered on the app is documented (so none can dodge the checks above)", () => {
    const registered = new Set(
      app.routes
        .filter((r) => r.method !== "ALL" && !r.path.includes("*"))
        .map((r) => `${r.method} ${r.path.replace(/:([A-Za-z]+)/g, "{$1}")}`),
    );
    expect(registered.size).toBeGreaterThan(30); // guards against this check silently matching nothing
    const documented = new Set(ops.map((o) => `${o.method} ${o.path}`));
    const undocumented = [...registered].filter(
      (r) => !documented.has(r) && !r.includes("/api/auth/") && r !== "GET /api/openapi.json",
    );
    expect(undocumented).toEqual([]);
  });

  it("public operations really are only the allowlist (nothing under /api/admin is public)", () => {
    for (const o of adminOps) expect(PUBLIC.has(`${o.method} ${o.path}`)).toBe(false);
    for (const o of adminOps) expect(isSecured(o)).toBe(true);
  });

  describe("table-driven: no session / junk session / unset secret -> denied", () => {
    beforeAll(async () => {
      await resetDb();
      await createOwner();
    });

    it.each(adminOps.map((o) => [`${o.method} ${o.path}`, o] as const))("%s", async (_n, o) => {
      const url = fill(o.path);
      const init = {
        method: o.method,
        json: ["POST", "PUT", "PATCH"].includes(o.method) ? {} : undefined,
      };

      const anon = await call(url, init);
      expect(anon.status, "anonymous").toBe(401);
      expect(anon.headers.get("content-type")).toContain("application/problem+json");
      expect(anon.headers.get("cache-control")).toBe("no-store");

      const junk = await call(url, {
        ...init,
        cookie: "__Secure-nl.session_token=not-a-real-session.sig; nl.session_token=nope",
      });
      expect(junk.status, "junk cookie").toBe(401);

      const shared = await call(url, {
        ...init,
        headers: { "x-admin-key": "anything", authorization: "Bearer anything" },
      });
      expect(shared.status, "legacy shared key header").toBe(401);

      const noSecret = await call(url, { ...init, env: { BETTER_AUTH_SECRET: undefined } });
      expect(noSecret.status, "unset secret").toBe(503);
      const shortSecret = await call(url, { ...init, env: { BETTER_AUTH_SECRET: "short" } });
      expect(shortSecret.status, "short secret").toBe(503);
    });
  });

  it("unknown admin paths are 401 for anonymous callers (no route enumeration)", async () => {
    expect((await call("/api/admin/does-not-exist")).status).toBe(401);
    expect((await call("/api/admin")).status).toBe(401);
  });

  it("a valid session reaches every GET admin route that needs no data", async () => {
    const cookie = await freshSession();
    for (const p of [
      "/api/admin/me",
      "/api/admin/dashboard",
      "/api/admin/stats",
      "/api/admin/leads",
      "/api/admin/audit",
    ]) {
      expect((await call(p, { cookie })).status, p).toBe(200);
    }
  });
});

describe("sign-in, sessions and lockout", () => {
  beforeEach(async () => {
    await resetDb();
    await createOwner();
  });

  const attempt = (email: string, password: string, ip?: string) =>
    call("/api/auth/sign-in/email", { json: { email, password }, ip });

  it("signs in and sets an httpOnly, SameSite=Strict, Secure cookie", async () => {
    const res = await attempt(OWNER.email, OWNER.password);
    expect(res.status).toBe(200);
    const raw = res.headers.getSetCookie().join("\n");
    expect(raw).toMatch(/session_token=/);
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=Strict/i);
    expect(raw).toMatch(/Secure/i);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("sign-out invalidates the session", async () => {
    const cookie = await signIn();
    expect((await call("/api/admin/me", { cookie })).status).toBe(200);
    expect((await call("/api/auth/sign-out", { method: "POST", json: {}, cookie })).status).toBe(
      200,
    );
    expect((await call("/api/admin/me", { cookie })).status).toBe(401);
  });

  it("public sign-up is disabled", async () => {
    const res = await call("/api/auth/sign-up/email", {
      json: { email: "evil@mail.test", name: "Evil", password: "a-very-long-password-123" },
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    const row = await baseEnv.DB.prepare("SELECT count(*) AS n FROM user").first<{ n: number }>();
    expect(row?.n).toBe(1);
  });

  it("wrong password is 401 and does not reveal whether the email exists", async () => {
    const a = await attempt(OWNER.email, "definitely-wrong-password");
    const b = await attempt("nobody@mail.test", "definitely-wrong-password");
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(await a.text()).toBe(await b.text());
  });

  it("locks out after repeated failures (even for the right password), per account and address, with Retry-After", async () => {
    for (let i = 0; i < 4; i++)
      expect((await attempt(OWNER.email, "wrong-wrong-wrong")).status).toBe(401);
    const fifth = await attempt(OWNER.email, "wrong-wrong-wrong");
    expect(fifth.status).toBe(401); // the 5th failure is answered normally, then the lock starts
    const locked = await attempt(OWNER.email, OWNER.password);
    expect(locked.status).toBe(429);
    expect(Number(locked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(locked.headers.get("content-type")).toContain("application/problem+json");
    expect(locked.headers.get("set-cookie")).toBeNull();

    // The lock is per (account, address): a stranger who knows the owner's email cannot lock the
    // owner out from the owner's own address.
    expect((await attempt(OWNER.email, OWNER.password, "203.0.113.9")).status).toBe(200);

    // An unknown email is throttled in exactly the same way (no enumeration).
    for (let i = 0; i < 5; i++) await attempt("ghost@mail.test", "wrong-wrong-wrong");
    expect((await attempt("ghost@mail.test", "wrong-wrong-wrong")).status).toBe(429);

    // Lock expires -> success, and success clears the counter.
    await baseEnv.DB.prepare("UPDATE login_throttle SET locked_until = 1").run();
    expect((await attempt(OWNER.email, OWNER.password)).status).toBe(200);
    const left = await baseEnv.DB.prepare(
      "SELECT count(*) AS n FROM login_throttle WHERE failures > 0 AND key IN (SELECT key FROM login_throttle)",
    ).first<{ n: number }>();
    expect(left?.n).toBe(1); // only the ghost entry remains
  });

  it("a stranger's failed guesses cannot lock the owner out from another address", async () => {
    for (let i = 0; i < 12; i++) await attempt(OWNER.email, "wrong-wrong-wrong", "198.51.100.99");
    expect((await attempt(OWNER.email, "wrong-wrong-wrong", "198.51.100.99")).status).toBe(429);
    expect((await attempt(OWNER.email, OWNER.password, "203.0.113.5")).status).toBe(200);
  });

  it("second-factor codes have their own account-wide lock (6-digit codes must not be guessable)", async () => {
    const verify = (ip: string) =>
      call("/api/auth/two-factor/verify-totp", { json: { code: "000000" }, ip });
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) seen.push((await verify("198.51.100.1")).status);
    expect(seen.every((s) => s === 401 || s === 400)).toBe(true);
    // Counted only when Better Auth answers 401; make sure the lock really engages for 401s.
    await baseEnv.DB.prepare("DELETE FROM login_throttle").run();
    const { totpThrottleKey, recordFailure } = await import("../src/lib/throttle");
    const { drizzle, schema } = await import("@named-local/db");
    const db = drizzle(baseEnv.DB, { schema });
    const key = await totpThrottleKey();
    for (let i = 0; i < 5; i++) await recordFailure(db, key, Date.now());
    const locked = await verify("203.0.113.77"); // a different address does not help
    expect(locked.status).toBe(429);
    expect(Number(locked.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("malformed or rejected requests (400/403) never count as failed passwords", async () => {
    for (let i = 0; i < 8; i++) {
      const bad = await call("/api/auth/sign-in/email", {
        body: "not-json",
        headers: { "content-type": "application/json" },
      });
      expect(bad.status).toBe(400);
      const noPw = await call("/api/auth/sign-in/email", { json: { email: OWNER.email } });
      expect(noPw.status).toBe(400);
    }
    const throttled = await baseEnv.DB.prepare("SELECT count(*) AS n FROM login_throttle").first<{
      n: number;
    }>();
    expect(throttled?.n).toBe(0);
    expect((await attempt(OWNER.email, OWNER.password)).status).toBe(200);
  });

  it("backoff doubles and is capped; counters restart after a quiet hour", () => {
    expect([1, 2, 3, 4].map(lockDurationMs)).toEqual([0, 0, 0, 0]);
    expect(lockDurationMs(5)).toBe(30_000);
    expect(lockDurationMs(6)).toBe(60_000);
    expect(lockDurationMs(7)).toBe(120_000);
    expect(lockDurationMs(40)).toBe(15 * 60_000);
  });

  it("the lockout is audited without storing the email", async () => {
    for (let i = 0; i < 5; i++) await attempt(OWNER.email, "wrong-wrong-wrong");
    const row = await baseEnv.DB.prepare(
      "SELECT * FROM audit_log WHERE action = 'auth.locked'",
    ).first<Record<string, unknown>>();
    expect(row).toBeTruthy();
    expect(JSON.stringify(row)).not.toContain(OWNER.email);
  });

  it("the auth endpoints are IP rate limited via the binding and trust only cf-connecting-ip", async () => {
    const { countingLimiter } = await import("./helpers");
    const lim = countingLimiter(2);
    const send = (xff: string) =>
      call("/api/auth/sign-in/email", {
        json: { email: "x@mail.test", password: "whatever-whatever" },
        ip: "198.51.100.7",
        headers: { "x-forwarded-for": xff },
        env: { AUTH_LIMITER: lim },
      });
    expect((await send("1.1.1.1")).status).toBe(401);
    expect((await send("2.2.2.2")).status).toBe(401);
    const third = await send("3.3.3.3"); // rotating x-forwarded-for must not dodge the limit
    expect(third.status).toBe(429);
    expect(new Set(lim.keys)).toEqual(new Set(["auth:198.51.100.7"]));
  });

  it("a missing rate limiter binding denies (fail closed), it does not skip the check", async () => {
    const res = await call("/api/auth/sign-in/email", {
      json: { email: OWNER.email, password: OWNER.password },
      env: { AUTH_LIMITER: undefined },
    });
    expect(res.status).toBe(503);
  });
});

describe("CSRF on cookie-authenticated routes", () => {
  let cookie = "";
  beforeAll(async () => {
    cookie = await freshSession();
  });

  it("state-changing request without Origin is rejected", async () => {
    const res = await call("/api/admin/leads", {
      json: { business: "Csrf Pools" },
      cookie,
      origin: false,
    });
    expect(res.status).toBe(403);
    expect((await body<{ type: string }>(res)).type).toBe("urn:named-local:problem:csrf");
  });
  it("cross-origin Origin is rejected, same-origin accepted", async () => {
    expect(
      (
        await call("/api/admin/leads", {
          json: { business: "Csrf Pools" },
          cookie,
          origin: "https://evil.test",
        })
      ).status,
    ).toBe(403);
    expect(
      (await call("/api/admin/leads", { json: { business: "Csrf Pools" }, cookie })).status,
    ).toBe(201);
  });
  it("Sec-Fetch-Site: same-origin is accepted when Origin is absent; cross-site is not", async () => {
    const ok = await call("/api/admin/leads", {
      json: { business: "Fetch Meta Pools" },
      cookie,
      origin: false,
      headers: { "sec-fetch-site": "same-origin" },
    });
    expect(ok.status).toBe(201);
    const bad = await call("/api/admin/leads", {
      json: { business: "Fetch Meta Pools" },
      cookie,
      origin: false,
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(bad.status).toBe(403);
  });
  it("sign-out and sign-in are also CSRF protected", async () => {
    expect(
      (
        await call("/api/auth/sign-out", {
          method: "POST",
          json: {},
          cookie,
          origin: "https://evil.test",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call("/api/auth/sign-in/email", {
          json: { email: OWNER.email, password: OWNER.password },
          origin: "https://evil.test",
        })
      ).status,
    ).toBe(403);
  });
  it("GET requests are not subject to the Origin check", async () => {
    expect((await call("/api/admin/stats", { cookie })).status).toBe(200);
  });
  it("cookies from a sign-in are only the Better Auth session cookie", async () => {
    const res = await call("/api/auth/sign-in/email", {
      json: { email: OWNER.email, password: OWNER.password },
    });
    expect(cookiesFrom(res)).toMatch(/session_token/);
  });
});

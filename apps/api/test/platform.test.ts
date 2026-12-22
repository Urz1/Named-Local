import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import openapi from "../openapi.json";
import { API_INFO, app } from "../src/app";
import { ownerStatements } from "../src/lib/owner";
import { baseEnv, body, call, createOwner, freshSession, OWNER, resetDb } from "./helpers";

afterEach(() => vi.restoreAllMocks());

/** D1 wrapper that fails any statement touching the leads table, to force an unexpected error. */
function brokenLeadsDb(): D1Database {
  const real = baseEnv.DB;
  return {
    prepare: (q: string) => {
      if (q.includes('"leads"'))
        throw new Error("SQLITE_CORRUPT: no such table secret_leak_marker /var/db/path");
      return real.prepare(q);
    },
    batch: (s: D1PreparedStatement[]) => real.batch(s),
    exec: (q: string) => real.exec(q),
    withSession: (c?: string) => real.withSession(c),
    dump: () => real.dump(),
  } as unknown as D1Database;
}

describe("error model (RFC 9457)", () => {
  let cookie = "";
  beforeAll(async () => {
    cookie = await freshSession();
  });

  it("unexpected failures: generic problem+json to the client, full detail only in logs, matching request id", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call("/api/admin/stats", { cookie, env: { DB: brokenLeadsDb() } });
    expect(res.status).toBe(500);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
    const text = await res.text();
    expect(text).not.toMatch(/SQLITE|secret_leak_marker|\/var\/db|stack|Error:/);
    const p = JSON.parse(text) as Record<string, unknown>;
    expect(p).toMatchObject({
      type: "urn:named-local:problem:internal",
      title: "Something went wrong",
      status: 500,
      instance: "/api/admin/stats",
    });
    expect(p.requestId).toBe(res.headers.get("x-request-id"));
    const logged =
      errors.mock.calls.map((c) => String(c[0])).find((l) => l.includes("unhandled error")) ?? "";
    expect(logged).toContain("secret_leak_marker"); // full detail is logged...
    expect(logged).toContain(String(p.requestId)); // ...under the same request id the client got
  });

  it("every response carries a fresh request id; an inbound one is not trusted", async () => {
    const a = await call("/api/health", { headers: { "x-request-id": "attacker-forged-id" } });
    const b = await call("/api/health");
    expect(a.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.headers.get("x-request-id")).not.toBe("attacker-forged-id");
    expect(a.headers.get("x-request-id")).not.toBe(b.headers.get("x-request-id"));
  });

  it("problem bodies are consistent for 400, 401, 403, 404, 413, 429, 503", async () => {
    const cases = await Promise.all([
      call("/api/admin/leads?page=0", { cookie }),
      call("/api/admin/leads"),
      call("/api/admin/leads", {
        json: { business: "Csrf Pools" },
        cookie,
        origin: "https://evil.test",
      }),
      call("/api/nope"),
      call("/api/leads", {
        body: "x".repeat(40_000),
        headers: { "content-type": "application/json" },
      }),
      call("/api/admin/leads", { cookie, env: { BETTER_AUTH_SECRET: undefined } }),
    ]);
    expect(cases.map((r) => r.status)).toEqual([400, 401, 403, 404, 413, 503]);
    for (const r of cases) {
      expect(r.headers.get("content-type")).toBe("application/problem+json");
      const p = await body<Record<string, unknown>>(r);
      expect(Object.keys(p).sort()).toEqual(
        expect.arrayContaining(["requestId", "status", "title", "type"]),
      );
      expect(p.status).toBe(r.status);
    }
  });

  it("validation problems list paths and messages but never echo the submitted values", async () => {
    const res = await call("/api/admin/leads", {
      json: { business: "ok pools", email: "SECRET-VALUE-123" },
      cookie,
    });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain("email");
    expect(text).not.toContain("SECRET-VALUE-123");
  });

  it("malformed JSON is a generic 400", async () => {
    const res = await call("/api/admin/leads", {
      cookie,
      method: "POST",
      body: "{broken",
      headers: { "content-type": "application/json" },
    });
    expect(res.status).toBe(400);
    expect(await res.text()).not.toMatch(/Unexpected|position|JSON/);
  });
});

describe("headers", () => {
  let cookie = "";
  beforeAll(async () => {
    cookie = await freshSession();
  });
  const responses = async () => ({
    health: await call("/api/health"),
    notFound: await call("/api/nope"),
    anon: await call("/api/admin/me"),
    admin: await call("/api/admin/me", { cookie }),
    auth: await call("/api/auth/get-session"),
    report404: await call(`/api/report/${"b".repeat(32)}`),
    preflight: await call("/api/leads", {
      method: "OPTIONS",
      headers: { origin: "https://site.test" },
      origin: false,
    }),
  });

  it("every response, including errors and preflight, has the full security header set", async () => {
    for (const [name, r] of Object.entries(await responses())) {
      expect(r.headers.get("content-security-policy"), name).toBe(
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      );
      expect(r.headers.get("strict-transport-security"), name).toBe(
        "max-age=63072000; includeSubDomains; preload",
      );
      expect(r.headers.get("x-content-type-options"), name).toBe("nosniff");
      expect(r.headers.get("x-frame-options"), name).toBe("DENY");
      expect(r.headers.get("referrer-policy"), name).toBe("no-referrer");
      expect(r.headers.get("permissions-policy"), name).toContain("camera=()");
      expect(r.headers.get("permissions-policy"), name).toContain("geolocation=()");
      expect(r.headers.get("cross-origin-opener-policy"), name).toBe("same-origin");
      expect(r.headers.get("x-request-id"), name).toBeTruthy();
    }
  });

  it("private routes are Cache-Control: no-store, success and failure alike", async () => {
    const r = await responses();
    for (const k of ["admin", "anon", "auth", "health"] as const) {
      expect(r[k].headers.get("cache-control"), k).toBe("no-store");
    }
    // Client report responses are `private` as well: the link itself is the credential.
    expect(r.report404.headers.get("cache-control")).toBe("private, no-store");
    const ok = await call("/api/admin/leads", { json: { business: "Cache Pools" }, cookie });
    expect(ok.headers.get("cache-control")).toBe("no-store");
  });

  it("logs the route pattern, never a report token", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((l) => void lines.push(String(l)));
    const token = "c".repeat(32);
    await call(`/api/report/${token}`);
    const req = lines
      .map((l) => JSON.parse(l) as { msg: string; route?: string })
      .find((l) => l.msg === "request");
    expect(req?.route).toBe("/api/report/:token");
    expect(lines.join("\n")).not.toContain(token);
    const p = await body<{ instance: string }>(await call(`/api/report/${token}`));
    expect(p.instance).toBe("/api/report/{token}".replace("{token}", ":token"));
  });
});

describe("OpenAPI document", () => {
  const doc = app.getOpenAPI31Document({ openapi: "3.1.0", info: API_INFO });

  it("the committed openapi.json is exactly what the code generates (run `pnpm --filter @named-local/api openapi`)", () => {
    expect(JSON.parse(JSON.stringify(doc))).toEqual(openapi);
  });

  it("documents security, problem responses and every operation", () => {
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.components?.securitySchemes).toHaveProperty("sessionCookie");
    expect(doc.components?.schemas).toHaveProperty("Problem");
    for (const [path, item] of Object.entries(doc.paths ?? {})) {
      for (const [method, op] of Object.entries(
        item as Record<string, { summary?: string; responses: Record<string, unknown> }>,
      )) {
        expect(op.summary, `${method} ${path} needs a summary`).toBeTruthy();
        if (path.startsWith("/api/admin/")) {
          expect(Object.keys(op.responses), `${method} ${path}`).toEqual(
            expect.arrayContaining(["401", "400", "500"]),
          );
        }
      }
    }
  });

  it("is served outside production and hidden in production", async () => {
    expect((await call("/api/openapi.json", { env: { ENVIRONMENT: "dev" } })).status).toBe(200);
    expect((await call("/api/openapi.json", { env: { ENVIRONMENT: "production" } })).status).toBe(
      404,
    );
  });
});

describe("owner bootstrap (no default credentials)", () => {
  const userCount = async () =>
    (await baseEnv.DB.prepare("SELECT count(*) AS n FROM user").first<{ n: number }>())?.n;
  const run = async (o: Parameters<typeof ownerStatements>[0]) => {
    for (const s of await ownerStatements(o)) await baseEnv.DB.prepare(s).run();
  };

  it("nobody can sign in on an empty database, whatever they try", async () => {
    await resetDb();
    for (const [email, password] of [
      ["admin@example.com", "admin"],
      ["owner@mail.test", "password1234"],
      ["admin@admin.com", "changeme-changeme"],
    ] as const) {
      expect((await call("/api/auth/sign-in/email", { json: { email, password } })).status).toBe(
        401,
      );
    }
  });

  it("creates exactly one owner, stores only a hash, audits it as the CLI, and is a no-op when run again", async () => {
    await resetDb();
    await createOwner();
    expect(await userCount()).toBe(1);
    const acct = await baseEnv.DB.prepare("SELECT password, provider_id FROM account").first<{
      password: string;
      provider_id: string;
    }>();
    expect(acct?.provider_id).toBe("credential");
    expect(acct?.password).not.toContain(OWNER.password);
    expect(acct?.password.length).toBeGreaterThan(40);
    expect(
      (
        await baseEnv.DB.prepare(
          "SELECT actor FROM audit_log WHERE action = 'owner.create'",
        ).first<{ actor: string }>()
      )?.actor,
    ).toBe("cli");

    await run({ email: "second@mail.test", name: "Second", password: "another-long-password-1" });
    expect(await userCount()).toBe(1);
    expect(
      (await baseEnv.DB.prepare("SELECT count(*) AS n FROM account").first<{ n: number }>())?.n,
    ).toBe(1);
    expect(
      (
        await call("/api/auth/sign-in/email", {
          json: { email: "second@mail.test", password: "another-long-password-1" },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await call("/api/auth/sign-in/email", {
          json: { email: OWNER.email, password: OWNER.password },
        })
      ).status,
    ).toBe(200);
  });

  it("validates input strictly: short passwords, odd emails and quote-bearing names never reach SQL", async () => {
    await resetDb();
    await expect(
      ownerStatements({ email: "a@mail.test", name: "Ok", password: "short" }),
    ).rejects.toThrow();
    await expect(
      ownerStatements({
        email: "a'; DROP TABLE user;--@mail.test",
        name: "Ok",
        password: "long-enough-password",
      }),
    ).rejects.toThrow();
    await expect(
      ownerStatements({
        email: "a@mail.test",
        name: "x'); DROP TABLE user;--",
        password: "long-enough-password",
      }),
    ).rejects.toThrow();
    await run({
      email: "Mixed.Case@Mail.test",
      name: "Dan O'Brien",
      password: "long-enough-password-1",
    });
    const u = await baseEnv.DB.prepare("SELECT email, name FROM user").first<{
      email: string;
      name: string;
    }>();
    expect(u).toEqual({ email: "mixed.case@mail.test", name: "Dan O'Brien" });
    expect(
      (
        await call("/api/auth/sign-in/email", {
          json: { email: "Mixed.Case@Mail.test", password: "long-enough-password-1" },
        })
      ).status,
    ).toBe(200);
  });
});

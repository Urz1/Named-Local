import { drizzle, schema } from "@named-local/db";
import type { Context, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { routePath } from "hono/route";
import type { AppEnv, RateLimiter } from "../env";
import { timingSafeEqual } from "./crypto";
import { log } from "./log";
import { ApiProblem } from "./problem";

export const KiB = 1024;
export const MiB = 1024 * KiB;

const IP_SHAPE = /^[0-9a-fA-F:.]{3,45}$/;

/**
 * The client IP we rate-limit on. Normally the one Cloudflare's edge sets (`cf-connecting-ip`, not
 * spoofable by the caller). One exception: our own website server calls this API on behalf of a
 * visitor (the client report page), and from the API's side every such call comes from the same
 * place. If that call proves it is our website, by sending `WEB_SHARED_SECRET` in `x-nl-web-secret`,
 * the address it forwards in `x-nl-client-ip` is used instead. Without the secret the header is
 * ignored, so nobody else can choose their own bucket.
 */
export function clientIp(c: Context<AppEnv>): string {
  const edge = c.req.header("cf-connecting-ip") ?? "no-ip";
  const secret = c.env.WEB_SHARED_SECRET;
  const presented = c.req.header("x-nl-web-secret");
  const forwarded = c.req.header("x-nl-client-ip");
  if (
    secret &&
    secret.length >= 16 &&
    presented &&
    forwarded &&
    IP_SHAPE.test(forwarded) &&
    timingSafeEqual(secret, presented)
  )
    return forwarded;
  return edge;
}

/** Fresh request id per request. An inbound id is NOT trusted (log forging); cf-ray is logged beside it. */
export const requestId: MiddlewareHandler<AppEnv> = async (c, next) => {
  const id = crypto.randomUUID();
  c.set("requestId", id);
  await next();
  c.res.headers.set("x-request-id", id);
};

/** Test seam: lets a test count the SQL statements a request issues. Never set in production code. */
export const queryHooks: { onQuery?: (sql: string) => void } = {};

/** Explicit delegate (not a Proxy) that reports every statement prepared on the D1 binding. */
function observedD1(db: D1Database, onQuery: (sql: string) => void): D1Database {
  return {
    prepare: (q: string) => {
      onQuery(q);
      return db.prepare(q);
    },
    batch: (stmts: D1PreparedStatement[]) => db.batch(stmts),
    exec: (q: string) => db.exec(q),
    withSession: (c?: string) => db.withSession(c),
    dump: () => db.dump(),
  } as unknown as D1Database;
}

export const database: MiddlewareHandler<AppEnv> = async (c, next) => {
  // Never in production: a hook set by mistake must not change how live requests reach the database.
  const hook = c.env.ENVIRONMENT === "production" ? undefined : queryHooks.onQuery;
  const d1 = hook ? observedD1(c.env.DB, hook) : c.env.DB;
  c.set("db", drizzle(d1, { schema }));
  await next();
};

export const requestLog: MiddlewareHandler<AppEnv> = async (c, next) => {
  const start = Date.now();
  await next();
  log("info", "request", {
    requestId: c.get("requestId"),
    ray: c.req.header("cf-ray"),
    method: c.req.method,
    // Route pattern, not the URL: report tokens are secrets and must stay out of logs.
    route: routePath(c, -1),
    status: c.res.status,
    ms: Date.now() - start,
  });
};

/** CSP / HSTS / framing / referrer / permissions headers on every response. */
export const securityHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  const h = c.res.headers;
  h.set(
    "content-security-policy",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  h.set("strict-transport-security", "max-age=63072000; includeSubDomains; preload");
  h.set("x-content-type-options", "nosniff");
  h.set("x-frame-options", "DENY");
  h.set("referrer-policy", "no-referrer");
  h.set(
    "permissions-policy",
    "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
  );
  h.set("cross-origin-opener-policy", "same-origin");
  h.set("cross-origin-resource-policy", "same-site");
  h.set("x-robots-tag", "noindex, nofollow");
};

/** Anything private (admin, auth, report) must never be stored by a browser cache or CDN. */
export const noStore: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  c.res.headers.set("cache-control", "no-store");
  c.res.headers.append("vary", "Cookie");
};

/** For client-report responses: shared caches must never keep them (the URL is the credential). */
export const privateNoStore: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  c.res.headers.set("cache-control", "private, no-store");
  c.res.headers.append("vary", "Cookie");
};

const SIZE_LIMITS: [prefix: string, bytes: number][] = [
  ["/api/admin/import", 5 * MiB],
  ["/api/leads", 32 * KiB],
];
export const DEFAULT_BODY_LIMIT = 1 * MiB;

export function bodyLimitFor(path: string): number {
  return SIZE_LIMITS.find(([p]) => path.startsWith(p))?.[1] ?? DEFAULT_BODY_LIMIT;
}

/** Streaming-safe request size limit (also catches chunked bodies with no Content-Length). */
export const sizeLimit: MiddlewareHandler<AppEnv> = (c, next) =>
  bodyLimit({
    maxSize: bodyLimitFor(c.req.path),
    onError: () => {
      throw new ApiProblem(413, "Request too large", undefined, { slug: "too-large" });
    },
  })(c, next);

/** Origins that may talk to PUBLIC routes cross-origin (the marketing site). Same origin needs nothing. */
export function publicOrigins(c: Context<AppEnv>): string[] {
  return (c.env.PUBLIC_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

/**
 * Strict CORS for the two public routes only. Admin and auth routes never get CORS headers, so a
 * browser on any other origin cannot read their responses.
 */
export const publicCors: MiddlewareHandler<AppEnv> = async (c, next) => {
  const origin = c.req.header("origin");
  const allowed = origin && publicOrigins(c).includes(origin) ? origin : null;
  if (c.req.method === "OPTIONS") {
    const h: Record<string, string> = { vary: "Origin" };
    if (allowed) {
      h["access-control-allow-origin"] = allowed;
      h["access-control-allow-methods"] = "GET, POST, OPTIONS";
      h["access-control-allow-headers"] = "content-type";
      h["access-control-max-age"] = "600";
    }
    return new Response(null, { status: 204, headers: h });
  }
  await next();
  c.res.headers.append("vary", "Origin");
  if (allowed) c.res.headers.set("access-control-allow-origin", allowed);
};

function sameOrigins(c: Context<AppEnv>): string[] {
  const out = [new URL(c.req.url).origin];
  if (c.env.APP_ORIGIN) out.push(new URL(c.env.APP_ORIGIN).origin);
  return out;
}

/**
 * CSRF defence for cookie-authenticated routes: every state-changing request must carry an Origin
 * header equal to our own origin (browsers always send it on cross-site POST/PUT/PATCH/DELETE), or
 * a same-origin Fetch Metadata header. Cookies are also SameSite=Strict, so this is a second layer.
 */
export const csrf: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
  const origin = c.req.header("origin");
  const site = c.req.header("sec-fetch-site");
  const ok = origin ? sameOrigins(c).includes(origin) : site === "same-origin"; // no Origin (some same-origin requests): require browser proof
  if (!ok) {
    throw new ApiProblem(403, "Cross-site request rejected", undefined, { slug: "csrf" });
  }
  return next();
};

/**
 * Workers Rate Limiting binding, keyed on the Cloudflare-set client IP only.
 * Missing binding = misconfiguration = deny (503). A runtime error from the binding itself fails
 * open for that request (and is logged) so an edge hiccup cannot lock the owner out.
 */
export function rateLimit(
  pick: (env: AppEnv["Bindings"]) => RateLimiter | undefined,
  name: string,
  keyPrefix = "",
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const limiter = pick(c.env);
    if (!limiter) {
      log("error", "rate limiter binding missing", { limiter: name });
      throw new ApiProblem(503, "Service unavailable", undefined, { slug: "unavailable" });
    }
    let success = true;
    try {
      ({ success } = await limiter.limit({ key: `${keyPrefix}${clientIp(c)}` }));
    } catch (e) {
      log("error", "rate limiter failed open", { limiter: name, error: String(e).slice(0, 200) });
    }
    if (!success) {
      throw new ApiProblem(429, "Too many requests", "Please slow down and try again shortly.", {
        slug: "rate-limited",
        headers: { "retry-after": "60" },
      });
    }
    return next();
  };
}

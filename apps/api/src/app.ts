import { OpenAPIHono } from "@hono/zod-openapi";
import { ConflictError, NotFoundError } from "@named-local/db";
import * as Sentry from "@sentry/cloudflare";
import { HTTPException } from "hono/http-exception";
import { routePath } from "hono/route";
import { ZodError } from "zod";
import type { AppEnv } from "./env";
import { authConfigured, getAuth } from "./lib/auth";
import { errorFields, log } from "./lib/log";
import {
  clientIp,
  csrf,
  database,
  noStore,
  rateLimit,
  requestId,
  requestLog,
  securityHeaders,
  sizeLimit,
} from "./lib/middleware";
import { ApiProblem, problemResponse } from "./lib/problem";
import {
  lockedForSeconds,
  recordFailure,
  recordSuccess,
  throttleKey,
  totpThrottleKey,
} from "./lib/throttle";
import { adminRoutes, appOrigin } from "./routes/admin";
import { publicRoutes } from "./routes/public";

export const API_INFO = {
  title: "WhenAIAsks API",
  version: "1.0.0",
  description:
    "Public lead form and client report endpoints, plus the owner-only admin API (session cookie). Errors are RFC 9457 problem+json.",
};

function issuesOf(e: ZodError) {
  return e.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message }));
}

export function createApp() {
  const opts = {
    defaultHook: (
      result: { success: boolean; error?: ZodError },
      // biome-ignore lint/suspicious/noExplicitAny: hook context type is internal to zod-openapi
      _c: any,
    ) => {
      if (!result.success && result.error) {
        throw new ApiProblem(400, "Invalid request", "One or more fields are invalid.", {
          slug: "validation",
          errors: issuesOf(result.error),
        });
      }
    },
  };

  const app = new OpenAPIHono<AppEnv>(opts);

  app.openAPIRegistry.registerComponent("securitySchemes", "sessionCookie", {
    type: "apiKey",
    in: "cookie",
    name: "nl.session_token",
    description:
      "Better Auth session cookie (httpOnly, SameSite=Strict). Sign in via POST /api/auth/sign-in/email.",
  });

  // Outermost first: id, access log, security headers on every response (including errors).
  app.use("*", requestId);
  app.use("*", requestLog);
  app.use("*", securityHeaders);
  app.use("/api/*", sizeLimit);
  app.use("/api/*", database);

  // ---- Better Auth (sign-in, sign-out, session, two-factor) -------------------------------------
  app.use("/api/auth/*", noStore);
  app.use(
    "/api/auth/*",
    rateLimit((e) => e.AUTH_LIMITER, "auth", "auth:"),
  );
  app.use("/api/auth/*", csrf);

  // Escalating lockout per account (and per unknown email, identically).
  app.use("/api/auth/sign-in/email", async (c, next) => {
    if (c.req.method !== "POST" || !authConfigured(c.env)) return next();
    let email = "";
    try {
      const body = (await c.req.raw.clone().json()) as { email?: unknown };
      if (typeof body.email === "string") email = body.email.slice(0, 320);
    } catch {
      return next(); // malformed body: Better Auth will reject it without touching any account
    }
    if (!email) return next();
    const db = c.get("db");
    const key = await throttleKey(email, clientIp(c));
    const wait = await lockedForSeconds(db, key, Date.now());
    if (wait > 0) {
      throw new ApiProblem(429, "Too many failed sign-ins", "Try again later.", {
        slug: "locked",
        headers: { "retry-after": String(wait) },
      });
    }
    await next();
    if (c.res.status === 200) await recordSuccess(db, key);
    else if (c.res.status === 401) {
      // Only a real "wrong email or password" answer counts. 400/403 (bad body, bad Origin) must not
      // be usable to lock the owner out, nor be able to hide behind them.
      await recordFailure(db, key, Date.now());
    }
  });

  // Second factor: one lock for the whole account (see `totpThrottleKey`). A wrong code is a 401.
  app.use("/api/auth/two-factor/verify-*", async (c, next) => {
    if (c.req.method !== "POST" || !authConfigured(c.env)) return next();
    const db = c.get("db");
    const key = await totpThrottleKey();
    const wait = await lockedForSeconds(db, key, Date.now());
    if (wait > 0) {
      throw new ApiProblem(429, "Too many failed codes", "Try again later.", {
        slug: "locked",
        headers: { "retry-after": String(wait) },
      });
    }
    await next();
    if (c.res.status === 200) await recordSuccess(db, key);
    else if (c.res.status === 401) await recordFailure(db, key, Date.now());
  });

  app.on(["GET", "POST"], "/api/auth/*", (c) => {
    if (!authConfigured(c.env)) {
      log("error", "BETTER_AUTH_SECRET unset or too short; auth denied");
      throw new ApiProblem(503, "Service unavailable", undefined, { slug: "unavailable" });
    }
    return getAuth(c.env, appOrigin(c)).handler(c.req.raw);
  });

  // ---- routes -------------------------------------------------------------------------------------
  app.route("/", publicRoutes(opts));
  app.route("/api/admin", adminRoutes(opts));

  // The spec itself is only served outside production (it is committed to the repo anyway).
  app.get("/api/openapi.json", (c) => {
    if (c.env.ENVIRONMENT === "production") throw new ApiProblem(404, "Not found");
    return c.json(app.getOpenAPI31Document({ openapi: "3.1.0", info: API_INFO }));
  });

  app.notFound((c) =>
    problemResponse(c, new ApiProblem(404, "Not found", undefined, { slug: "not-found" })),
  );

  app.onError((err, c) => {
    if (err instanceof ApiProblem) {
      if (err.status >= 500)
        log("warn", "problem", {
          requestId: c.get("requestId"),
          status: err.status,
          slug: err.extra.slug,
        });
      return problemResponse(c, err);
    }
    if (err instanceof ZodError) {
      return problemResponse(
        c,
        new ApiProblem(400, "Invalid request", undefined, {
          slug: "validation",
          errors: issuesOf(err),
        }),
      );
    }
    if (err instanceof ConflictError) {
      return problemResponse(c, new ApiProblem(409, "Conflict", err.message, { slug: "conflict" }));
    }
    if (err instanceof NotFoundError) {
      return problemResponse(
        c,
        new ApiProblem(404, "Not found", err.message, { slug: "not-found" }),
      );
    }
    if (err instanceof HTTPException && err.status < 500) {
      // Hono-level client errors (e.g. malformed JSON): generic message, never the parser's text.
      return problemResponse(
        c,
        new ApiProblem(
          err.status,
          err.status === 400 ? "Invalid request" : "Request rejected",
          undefined,
          { slug: "bad-request" },
        ),
      );
    }
    // Everything else is ours: full detail to logs + Sentry, a generic message to the client.
    const requestIdValue = c.get("requestId");
    log("error", "unhandled error", {
      requestId: requestIdValue,
      route: routePath(c, -1),
      ...errorFields(err),
    });
    Sentry.captureException(err, { tags: { requestId: requestIdValue } });
    return problemResponse(
      c,
      new ApiProblem(
        500,
        "Something went wrong",
        "Please try again. If it keeps happening, quote the request id.",
        { slug: "internal" },
      ),
    );
  });

  return app;
}

export const app = createApp();

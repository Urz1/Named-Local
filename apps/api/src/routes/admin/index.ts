import { OpenAPIHono } from "@hono/zod-openapi";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../../env";
import { authConfigured, getAuth } from "../../lib/auth";
import { log } from "../../lib/log";
import { csrf, noStore, rateLimit } from "../../lib/middleware";
import { ApiProblem } from "../../lib/problem";
import { assistRoutes } from "./assist";
import { callRoutes } from "./calls";
import { checkRoutes } from "./checks";
import { evidenceRoutes } from "./evidence";
import { leadRoutes } from "./leads";
import { marketingRoutes } from "./marketing";
import { opsRoutes } from "./ops";
import { reportRoutes } from "./reports";

export const appOrigin = (c: Parameters<MiddlewareHandler<AppEnv>>[0]): string =>
  new URL(c.env.APP_ORIGIN ?? c.req.url).origin;

/**
 * Every /api/admin/* request needs a valid Better Auth session. Fails closed: with no usable
 * BETTER_AUTH_SECRET the answer is 503 (never a default secret, never "allow").
 */
export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!authConfigured(c.env)) {
    log("error", "BETTER_AUTH_SECRET unset or too short; admin denied");
    throw new ApiProblem(503, "Service unavailable", undefined, { slug: "unavailable" });
  }
  const session = await getAuth(c.env, appOrigin(c)).api.getSession({ headers: c.req.raw.headers });
  if (!session) {
    throw new ApiProblem(401, "Not signed in", undefined, { slug: "unauthorized" });
  }
  c.set("user", {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    twoFactorEnabled: Boolean((session.user as { twoFactorEnabled?: boolean }).twoFactorEnabled),
  });
  return next();
};

export function adminRoutes(hook: ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]) {
  const r = new OpenAPIHono<AppEnv>(hook);
  // Order matters: no-store on everything (even errors), cheap IP limit, session, then CSRF.
  r.use("*", noStore);
  r.use(
    "*",
    rateLimit((e) => e.ADMIN_LIMITER, "admin", "admin:"),
  );
  r.use("*", requireSession);
  r.use("*", csrf);
  r.route("/", leadRoutes(hook));
  r.route("/", checkRoutes(hook));
  r.route("/", callRoutes(hook));
  r.route("/", assistRoutes(hook));
  r.route("/", reportRoutes(hook));
  r.route("/", evidenceRoutes(hook));
  r.route("/", marketingRoutes(hook));
  r.route("/", opsRoutes(hook));
  return r;
}

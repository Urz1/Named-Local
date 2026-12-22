import type { RouteConfig, z } from "@hono/zod-openapi";
import { NotFoundError } from "@named-local/db";
import { ApiProblem } from "../../lib/problem";

/** Marks a route as requiring the session cookie in the OpenAPI document (read by the auth test). */
export const SESSION_SECURITY = [{ sessionCookie: [] }] as NonNullable<RouteConfig["security"]>;

export const json = <T extends z.ZodType>(schema: T, description = "OK") => ({
  description,
  content: { "application/json": { schema } },
});

export const jsonBody = <T extends z.ZodType>(schema: T) => ({
  required: true as const,
  content: { "application/json": { schema } },
});

/** Domain NotFoundError -> 404 problem. Everything else is left to the global handler. */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof NotFoundError) {
      throw new ApiProblem(404, "Not found", e.message, { slug: "not-found" });
    }
    throw e;
  }
}

export function notFound(what: string): never {
  throw new ApiProblem(404, "Not found", `${what} not found`, { slug: "not-found" });
}

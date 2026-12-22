import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { routePath } from "hono/route";
import type { AppEnv } from "../env";

/** RFC 9457 problem details. `requestId` is an extension member so support can find the log line. */
export const problemSchema = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    detail: z.string().optional(),
    instance: z.string().optional(),
    requestId: z.string(),
    errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  })
  .openapi("Problem");
export type Problem = z.infer<typeof problemSchema>;

export const PROBLEM_CONTENT_TYPE = "application/problem+json";

/** Thrown anywhere in the API; the global error handler turns it into problem+json. */
export class ApiProblem extends Error {
  constructor(
    readonly status: number,
    readonly title: string,
    readonly detail?: string,
    readonly extra: {
      slug?: string;
      errors?: { path: string; message: string }[];
      headers?: Record<string, string>;
    } = {},
  ) {
    super(`${status} ${title}`);
    this.name = "ApiProblem";
  }
}

export function problemBody(c: Context<AppEnv>, p: ApiProblem): Problem {
  return {
    type: p.extra.slug ? `urn:named-local:problem:${p.extra.slug}` : "about:blank",
    title: p.title,
    status: p.status,
    ...(p.detail ? { detail: p.detail } : {}),
    // Route pattern, never the concrete path: report tokens live in the URL.
    instance: routePath(c, -1),
    requestId: c.get("requestId"),
    ...(p.extra.errors?.length ? { errors: p.extra.errors } : {}),
  };
}

export function problemResponse(c: Context<AppEnv>, p: ApiProblem): Response {
  return new Response(JSON.stringify(problemBody(c, p)), {
    status: p.status,
    headers: { "content-type": PROBLEM_CONTENT_TYPE, ...p.extra.headers },
  });
}

/** Standard error responses for the OpenAPI document. */
const problemContent = { "application/problem+json": { schema: problemSchema } };
export const publicProblems = {
  400: { description: "Invalid request", content: problemContent },
  413: { description: "Request too large", content: problemContent },
  429: { description: "Too many requests", content: problemContent },
  500: { description: "Server error", content: problemContent },
} as const;
export const adminProblems = {
  ...publicProblems,
  401: { description: "Not signed in", content: problemContent },
  403: { description: "Cross-site request rejected", content: problemContent },
  404: { description: "Not found", content: problemContent },
} as const;

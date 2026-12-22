import createClient, { type Middleware } from "openapi-fetch";
import type { components, paths } from "@/api/schema";

export type Schemas = components["schemas"];

/** RFC 9457 problem+json as the API sends it. */
export class ApiError extends Error {
  readonly status: number;
  readonly slug: string | undefined;
  readonly issues: { path: string; message: string }[];
  readonly requestId: string | undefined;

  constructor(
    status: number,
    title: string,
    detail: string | undefined,
    slug: string | undefined,
    issues: { path: string; message: string }[],
    requestId: string | undefined,
  ) {
    super(detail ?? title);
    this.name = "ApiError";
    this.status = status;
    this.slug = slug;
    this.issues = issues;
    this.requestId = requestId;
  }
}

type Problem = {
  title?: unknown;
  detail?: unknown;
  slug?: unknown;
  errors?: unknown;
};

function toIssues(v: unknown): { path: string; message: string }[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((i) => {
    if (typeof i !== "object" || i === null) return [];
    const o = i as Record<string, unknown>;
    return typeof o.message === "string"
      ? [{ path: typeof o.path === "string" ? o.path : "", message: o.message }]
      : [];
  });
}

export async function toApiError(res: Response, body?: unknown): Promise<ApiError> {
  let p: Problem = {};
  if (body && typeof body === "object") p = body as Problem;
  else {
    try {
      p = (await res.clone().json()) as Problem;
    } catch {
      /* not JSON */
    }
  }
  return new ApiError(
    res.status,
    typeof p.title === "string" ? p.title : res.statusText || "Request failed",
    typeof p.detail === "string" ? p.detail : undefined,
    typeof p.slug === "string" ? p.slug : undefined,
    toIssues(p.errors),
    res.headers.get("x-request-id") ?? undefined,
  );
}

/** Called once when any admin request answers 401 (session expired or revoked). */
export const sessionEvents = { onExpired: (() => {}) as () => void };

const expiry: Middleware = {
  onResponse({ response, schemaPath }) {
    if (response.status === 401 && !schemaPath.includes("/api/auth")) sessionEvents.onExpired();
    return undefined;
  },
};

export const client = createClient<paths>({ baseUrl: "", credentials: "same-origin" });
client.use(expiry);

type Result<T> = { data?: T; error?: unknown; response: Response };

/** Unwraps an openapi-fetch result: returns the data or throws an ApiError. */
export async function ok<T>(p: Promise<Result<T>>): Promise<T> {
  const r = await p;
  if (r.error !== undefined || r.data === undefined) throw await toApiError(r.response, r.error);
  return r.data;
}

/** Plain JSON call for endpoints that are not in the OpenAPI document (Better Auth). */
export async function authFetch<T>(
  path: string,
  init: { method?: "GET" | "POST"; json?: unknown } = {},
): Promise<T> {
  const res = await fetch(`/api/auth${path}`, {
    method: init.method ?? (init.json === undefined ? "GET" : "POST"),
    credentials: "same-origin",
    headers: init.json === undefined ? undefined : { "content-type": "application/json" },
    body: init.json === undefined ? undefined : JSON.stringify(init.json),
  });
  if (!res.ok) {
    let body: unknown;
    try {
      body = await res.clone().json();
    } catch {
      body = undefined;
    }
    const b = body as { message?: unknown; code?: unknown } | undefined;
    throw new ApiError(
      res.status,
      typeof b?.message === "string" ? b.message : res.statusText,
      typeof b?.message === "string" ? b.message : undefined,
      typeof b?.code === "string" ? b.code : undefined,
      [],
      res.headers.get("x-request-id") ?? undefined,
    );
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 429) return "Too many attempts. Wait a minute and try again.";
    if (e.status === 503) return "The service is not available right now.";
    if (e.issues.length) return e.issues.map((i) => i.message).join(" ");
    return e.message;
  }
  return e instanceof Error ? e.message : "Something went wrong.";
}

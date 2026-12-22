import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env as rawEnv } from "cloudflare:workers";
import { app } from "../src/app";
import type { Bindings, RateLimiter } from "../src/env";
import { ownerStatements } from "../src/lib/owner";

export const BASE = "https://app.test";
export const baseEnv = rawEnv as unknown as Bindings;

/** Random per run; never a real credential. */
export const OWNER = {
  email: "owner@mail.test",
  name: "Test Owner",
  password: `pw-${crypto.randomUUID()}`,
};

export const allow: RateLimiter = { limit: async () => ({ success: true }) };
export const deny: RateLimiter = { limit: async () => ({ success: false }) };

/** Deterministic limiter: allows `max` calls per key, then denies. Records the keys it saw. */
export function countingLimiter(max: number) {
  const seen = new Map<string, number>();
  const limiter: RateLimiter & { keys: string[] } = {
    keys: [],
    async limit({ key }) {
      limiter.keys.push(key);
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      return { success: n <= max };
    },
  };
  return limiter;
}

/** Limiters that never get in the way, so a test only trips the one it is about. */
export const openLimiters: Partial<Bindings> = {
  LEAD_LIMITER: allow,
  REPORT_LIMITER: allow,
  AUTH_LIMITER: allow,
  ADMIN_LIMITER: allow,
};

export interface CallOptions {
  method?: string;
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
  cookie?: string;
  /** Overrides for the Worker environment (secrets unset, fake limiters, ...). */
  env?: Partial<Record<keyof Bindings, unknown>>;
  ip?: string;
  /** Send `Origin: https://app.test` (default true for state-changing calls). */
  origin?: string | false;
}

export async function call(path: string, opts: CallOptions = {}) {
  const method =
    opts.method ?? (opts.json !== undefined || opts.body !== undefined ? "POST" : "GET");
  const headers = new Headers(opts.headers);
  if (opts.json !== undefined) headers.set("content-type", "application/json");
  if (opts.cookie) headers.set("cookie", opts.cookie);
  if (opts.ip) headers.set("cf-connecting-ip", opts.ip);
  const unsafe = !["GET", "HEAD", "OPTIONS"].includes(method);
  if (opts.origin !== false && (opts.origin || unsafe)) headers.set("origin", opts.origin || BASE);
  const req = new Request(`${BASE}${path}`, {
    method,
    headers,
    body: opts.json !== undefined ? JSON.stringify(opts.json) : opts.body,
  });
  const ctx = createExecutionContext();
  const env = { ...baseEnv, ...openLimiters, ...(opts.env ?? {}) } as Bindings;
  const res = await app.fetch(req, env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

export async function body<T = unknown>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

const TABLES = [
  "assist_settings",
  "digest_log",
  "audit_log",
  "login_throttle",
  "report_drafts",
  "evidence",
  "leads", // cascades to checks/results/tasks/reports/versions/gaps
  "session",
  "account",
  "verification",
  "two_factor",
  "user",
];

export async function resetDb(): Promise<void> {
  await baseEnv.DB.batch(TABLES.map((t) => baseEnv.DB.prepare(`DELETE FROM ${t}`)));
}

/** Creates the owner through the same SQL the CLI runs. */
export async function createOwner(): Promise<void> {
  const stmts = await ownerStatements(OWNER);
  await baseEnv.DB.batch(stmts.map((s) => baseEnv.DB.prepare(s)));
}

export function cookiesFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0] ?? "")
    .filter((c) => c !== "" && !c.endsWith("="))
    .join("; ");
}

/** Signs in as the owner and returns a Cookie header value. */
export async function signIn(): Promise<string> {
  const res = await call("/api/auth/sign-in/email", {
    json: { email: OWNER.email, password: OWNER.password },
  });
  if (res.status !== 200) throw new Error(`sign-in failed: ${res.status} ${await res.text()}`);
  const cookie = cookiesFrom(res);
  if (!cookie) throw new Error("no session cookie");
  return cookie;
}

/** Fresh database + owner + signed-in cookie. */
export async function freshSession(): Promise<string> {
  await resetDb();
  await createOwner();
  return signIn();
}

export const VALID_LEAD = {
  business: "Blue Wave Pools",
  contact: "Pat Example",
  email: "pat@bluewave.test",
  phone: "602-555-0100",
  website: "bluewave.test",
  city: "Phoenix",
  note: "Found you via Google",
};

import { drizzle, schema } from "@named-local/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { twoFactor } from "better-auth/plugins";
import type { Bindings } from "../env";

export const AUTH_BASE_PATH = "/api/auth";
export const MIN_SECRET_LENGTH = 32;

/** An unset or short secret disables auth entirely: Better Auth would otherwise fall back to a built-in dev secret. */
export function authConfigured(env: Bindings): boolean {
  return (env.BETTER_AUTH_SECRET ?? "").length >= MIN_SECRET_LENGTH;
}

/**
 * Better Auth for a single owner account.
 * - email + password only; public sign-up is disabled (the owner is created by `pnpm owner:create`)
 * - httpOnly, Secure (https), SameSite=Strict session cookie; 7-day sliding session
 * - client IP comes from cf-connecting-ip only (never x-forwarded-for)
 * - its built-in in-memory rate limiter is off (useless across isolates); IP limits use the Workers
 *   binding and per-account lockout lives in `lib/throttle.ts`
 * - optional TOTP via the two-factor plugin
 */
export function createAuth(env: Bindings, origin: string) {
  const db = drizzle(env.DB, { schema });
  const secure = origin.startsWith("https://");
  return betterAuth({
    appName: "Named Local",
    baseURL: origin,
    basePath: AUTH_BASE_PATH,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [origin],
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      autoSignIn: false,
      revokeSessionsOnPasswordReset: true,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: false },
    },
    rateLimit: { enabled: false },
    advanced: {
      useSecureCookies: secure,
      cookiePrefix: "nl",
      defaultCookieAttributes: { httpOnly: true, sameSite: "strict", secure },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    plugins: [twoFactor({ issuer: "Named Local" })],
  });
}

export type Auth = ReturnType<typeof createAuth>;

const cache = new WeakMap<D1Database, { key: string; auth: Auth }>();

/** One Auth instance per isolate/binding/secret/origin (construction is not free). */
export function getAuth(env: Bindings, origin: string): Auth {
  const key = `${origin}|${env.BETTER_AUTH_SECRET}`;
  const hit = cache.get(env.DB);
  if (hit && hit.key === key) return hit.auth;
  const auth = createAuth(env, origin);
  cache.set(env.DB, { key, auth });
  return auth;
}

import type { Db } from "@named-local/db";

/** Queue message for the assisted-check consumer: one run, by id. All state lives in D1. */
export interface AssistMessage {
  runId: number;
}

/** Workers Rate Limiting binding (`ratelimits` in wrangler.jsonc). */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/**
 * Everything the Worker reads from its environment. Secrets are optional in the type on purpose:
 * code must handle "unset" by denying, never by falling back to a default.
 */
export interface Bindings {
  DB: D1Database;
  EVIDENCE: R2Bucket;
  /** Private bucket for nightly D1 dumps. Optional so a missing binding degrades, not crashes. */
  BACKUPS?: R2Bucket;
  ENVIRONMENT: string;
  BUILD_SHA: string;

  /** Origin the admin app and API are served from, e.g. https://app.example.com */
  APP_ORIGIN?: string;
  /** Public marketing site, used to build client report links. */
  PUBLIC_SITE_URL?: string;
  /** Comma-separated origins allowed to call the PUBLIC routes cross-origin (the Astro site). */
  PUBLIC_ORIGINS?: string;

  // secrets (wrangler secret put ...)
  BETTER_AUTH_SECRET?: string;
  TURNSTILE_SECRET?: string;
  /** Shared with the website Worker so it can forward the visitor's IP for rate limiting (>= 16 chars). */
  WEB_SHARED_SECRET?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  OWNER_ALERT_EMAIL?: string;
  SENTRY_DSN?: string;
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;

  // Assisted checks (all optional: a tool without a key AND a model is simply not offered)
  ASSIST_QUEUE?: Queue<AssistMessage>;
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
  PERPLEXITY_API_KEY?: string;
  /** Model names are required config, not defaults: model ids and prices change. */
  ASSIST_MODEL_CHATGPT?: string;
  ASSIST_MODEL_GEMINI?: string;
  ASSIST_MODEL_PERPLEXITY?: string;
  /** Structured-output parser model (called through the OpenAI key). */
  ASSIST_MODEL_PARSER?: string;
  /** Optional JSON that overrides the placeholder prices in core (see docs/ASSIST.md). */
  ASSIST_PRICING_JSON?: string;

  // Workers Rate Limiting bindings
  LEAD_LIMITER?: RateLimiter;
  REPORT_LIMITER?: RateLimiter;
  AUTH_LIMITER?: RateLimiter;
  ADMIN_LIMITER?: RateLimiter;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  twoFactorEnabled: boolean;
}

export interface Variables {
  requestId: string;
  db: Db;
  user: SessionUser;
}

export interface AppEnv {
  Bindings: Bindings;
  Variables: Variables;
}

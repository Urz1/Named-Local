import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// The real committed migrations, applied to a real D1 (SQLite in workerd), once per test file.
const e = env as unknown as {
  DB: D1Database;
  TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
};
await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);

// CI must never reach a real AI provider. Tests replay fixtures through an injected fetch; anything
// that slips through to the global fetch and targets a provider fails loudly instead of spending money.
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (/api\.openai\.com|generativelanguage\.googleapis\.com|api\.perplexity\.ai/.test(url)) {
    throw new Error(`Live AI provider call blocked in tests: ${new URL(url).host}`);
  }
  return realFetch(input, init);
}) as typeof fetch;

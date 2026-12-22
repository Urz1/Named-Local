import { type AssistDeps, buildDeps } from "../src/assist/config";
import type { FetchFn } from "../src/assist/providers";
import type { Bindings } from "../src/env";

// workerd has no filesystem: fixtures are bundled as JSON modules.
import geminiAsk from "./fixtures/assist/gemini-ask.json";
import openaiAskAmbiguous from "./fixtures/assist/openai-ask-ambiguous.json";
import openaiAskNamed from "./fixtures/assist/openai-ask-named.json";
import openaiAskNotNamed from "./fixtures/assist/openai-ask-not-named.json";
import openaiParseAmbiguous from "./fixtures/assist/openai-parse-ambiguous.json";
import openaiParseInvalid from "./fixtures/assist/openai-parse-invalid.json";
import openaiParseNamed from "./fixtures/assist/openai-parse-named.json";
import openaiParseNotNamed from "./fixtures/assist/openai-parse-not-named.json";
import perplexityAsk from "./fixtures/assist/perplexity-ask.json";
import perplexitySearchResultsOnly from "./fixtures/assist/perplexity-ask-search-results-only.json";

const FIXTURES = {
  "gemini-ask": geminiAsk,
  "openai-ask-ambiguous": openaiAskAmbiguous,
  "openai-ask-named": openaiAskNamed,
  "openai-ask-not-named": openaiAskNotNamed,
  "openai-parse-ambiguous": openaiParseAmbiguous,
  "openai-parse-invalid": openaiParseInvalid,
  "openai-parse-named": openaiParseNamed,
  "openai-parse-not-named": openaiParseNotNamed,
  "perplexity-ask": perplexityAsk,
  "perplexity-ask-search-results-only": perplexitySearchResultsOnly,
} as const;
export type FixtureName = keyof typeof FIXTURES;
export const fixture = (name: FixtureName): unknown => structuredClone(FIXTURES[name]);

export interface RecordedCall {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

type Reply = { status?: number; body?: unknown } | Error;

/**
 * Replays fixtures instead of calling a provider. `route` picks the reply for each request; every
 * request is recorded so tests can assert on exactly what would have been sent (and that nothing
 * was sent when it must not be).
 */
export function replayFetch(route: (call: RecordedCall) => Reply) {
  const calls: RecordedCall[] = [];
  const fn: FetchFn = async (url, init) => {
    const call: RecordedCall = {
      url,
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      body: JSON.parse(String(init.body ?? "{}")),
    };
    calls.push(call);
    const r = route(call);
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body ?? {}), {
      status: r.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { fn, calls };
}

export const isParserCall = (c: RecordedCall) =>
  c.url.includes("api.openai.com") && c.body.text !== undefined;

/** Fixture router: which ask fixture by the question's wording, which parse fixture by the answer. */
export function standardRoute(kind: "named" | "not-named" | "ambiguous" = "named") {
  return (c: RecordedCall): Reply => {
    if (isParserCall(c)) return { body: fixture(`openai-parse-${kind}` as FixtureName) };
    if (c.url.includes("api.openai.com"))
      return { body: fixture(`openai-ask-${kind}` as FixtureName) };
    if (c.url.includes("generativelanguage")) return { body: fixture("gemini-ask") };
    return { body: fixture("perplexity-ask") };
  };
}

export const ASSIST_ENV: Partial<Bindings> = {
  OPENAI_API_KEY: "sk-test-not-real",
  GEMINI_API_KEY: "gem-test-not-real",
  PERPLEXITY_API_KEY: "pplx-test-not-real",
  ASSIST_MODEL_CHATGPT: "fixture-chat",
  ASSIST_MODEL_GEMINI: "fixture-gemini",
  ASSIST_MODEL_PERPLEXITY: "fixture-sonar",
  ASSIST_MODEL_PARSER: "fixture-parser",
};

export function depsFor(
  env: Bindings,
  fn: FetchFn,
  now = () => Date.UTC(2026, 0, 15, 13),
): AssistDeps {
  return buildDeps({ ...env, ...ASSIST_ENV } as Bindings, fn, now);
}

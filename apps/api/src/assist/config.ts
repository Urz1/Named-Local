import { ASSIST_TOOLS, type AssistTool, type Pricing, resolvePricing } from "@named-local/core";
import type { Bindings } from "../env";
import {
  type AskProviders,
  type FetchFn,
  geminiAsk,
  openAiAsk,
  openAiParser,
  type Parser,
  perplexityAsk,
} from "./providers";

export interface AssistDeps {
  providers: AskProviders;
  parser: Parser | null;
  pricing: Pricing;
  now: () => number;
}

const set = (v: string | undefined): v is string => typeof v === "string" && v.trim() !== "";

/** Builds the provider clients from the Worker environment. Nothing is called here. */
export function buildDeps(
  env: Bindings,
  fetchFn: FetchFn = (url, init) => fetch(url, init),
  now: () => number = Date.now,
): AssistDeps {
  const providers: AskProviders = {};
  if (set(env.OPENAI_API_KEY) && set(env.ASSIST_MODEL_CHATGPT))
    providers.chatgpt = openAiAsk(env.OPENAI_API_KEY, env.ASSIST_MODEL_CHATGPT.trim(), fetchFn);
  if (set(env.GEMINI_API_KEY) && set(env.ASSIST_MODEL_GEMINI))
    providers.gemini = geminiAsk(env.GEMINI_API_KEY, env.ASSIST_MODEL_GEMINI.trim(), fetchFn);
  if (set(env.PERPLEXITY_API_KEY) && set(env.ASSIST_MODEL_PERPLEXITY))
    providers.perplexity = perplexityAsk(
      env.PERPLEXITY_API_KEY,
      env.ASSIST_MODEL_PERPLEXITY.trim(),
      fetchFn,
    );
  const parser =
    set(env.OPENAI_API_KEY) && set(env.ASSIST_MODEL_PARSER)
      ? openAiParser(env.OPENAI_API_KEY, env.ASSIST_MODEL_PARSER.trim(), fetchFn)
      : null;
  return { providers, parser, pricing: resolvePricing(env.ASSIST_PRICING_JSON).pricing, now };
}

export interface AssistStatus {
  /** Tools that can run right now (a key AND a model, plus a working parser). */
  availableTools: AssistTool[];
  /** What is missing, by variable NAME only. */
  missing: string[];
  queueBound: boolean;
  pricingOverridden: boolean;
  pricingError: string | null;
}

export function assistStatus(env: Bindings): AssistStatus {
  const deps = buildDeps(env);
  const missing: string[] = [];
  if (!set(env.OPENAI_API_KEY)) missing.push("OPENAI_API_KEY (needed by the parser)");
  if (!set(env.ASSIST_MODEL_PARSER)) missing.push("ASSIST_MODEL_PARSER");
  for (const [tool, key, model] of [
    ["chatgpt", "OPENAI_API_KEY", "ASSIST_MODEL_CHATGPT"],
    ["gemini", "GEMINI_API_KEY", "ASSIST_MODEL_GEMINI"],
    ["perplexity", "PERPLEXITY_API_KEY", "ASSIST_MODEL_PERPLEXITY"],
  ] as const) {
    if (!deps.providers[tool]) {
      if (!set(env[key]) && key !== "OPENAI_API_KEY") missing.push(key);
      if (!set(env[model])) missing.push(model);
    }
  }
  const p = resolvePricing(env.ASSIST_PRICING_JSON);
  return {
    availableTools: deps.parser ? ASSIST_TOOLS.filter((t) => deps.providers[t]) : [],
    missing: [...new Set(missing)],
    queueBound: env.ASSIST_QUEUE !== undefined,
    pricingOverridden: p.overridden,
    pricingError: p.error ?? null,
  };
}

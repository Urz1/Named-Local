import { z } from "zod";
import { RUNS_PER_CELL, type Tool } from "./constants";
import { questionsFor } from "./trades";

/**
 * Assisted check: which tools can be asked through an official API, what a call may cost, and the
 * spending guard. Money here is integer MICRO-dollars (1 USD = 1_000_000) because one API call costs
 * a fraction of a cent; the rest of the product stays in integer cents.
 */

export const MICROS_PER_USD = 1_000_000;

/**
 * Tools an official API can stand in for. "google" (Google AI Overviews / AI Mode) has no API, and
 * Gemini with Search grounding is NOT the same product, so Google AI is always checked by hand.
 */
export const ASSIST_TOOLS = ["chatgpt", "gemini", "perplexity"] as const satisfies readonly Tool[];
export type AssistTool = (typeof ASSIST_TOOLS)[number];
export const isAssistTool = (t: string): t is AssistTool =>
  (ASSIST_TOOLS as readonly string[]).includes(t);

export const ASSIST_PROVIDER: Record<AssistTool, "openai" | "gemini" | "perplexity"> = {
  chatgpt: "openai",
  gemini: "gemini",
  perplexity: "perplexity",
};

/** Shown next to every API-sourced answer. */
export const ASSIST_NOTE =
  "Source: API. Answers from the official APIs can differ from what the consumer apps show a real customer. They count toward the score only after the owner verifies them.";

// ------------------------------------------------------------------ settings and hard ceilings

export const ASSIST_LIMITS = {
  /** No setting can exceed these, whatever is stored or sent. */
  perCheckMaxMicros: 50 * MICROS_PER_USD,
  perDayMaxMicros: 100 * MICROS_PER_USD,
  defaultPerCheckMicros: 5 * MICROS_PER_USD,
  defaultPerDayMicros: 10 * MICROS_PER_USD,
} as const;

export const assistSettingsSchema = z.object({
  /** false (the default) = dry-run only: plans and estimates, never calls a provider. */
  liveEnabled: z.boolean(),
  perCheckCapMicros: z.number().int().min(0).max(ASSIST_LIMITS.perCheckMaxMicros),
  perDayCapMicros: z.number().int().min(0).max(ASSIST_LIMITS.perDayMaxMicros),
  digestEnabled: z.boolean(),
});
export type AssistSettings = z.infer<typeof assistSettingsSchema>;

export const DEFAULT_ASSIST_SETTINGS: AssistSettings = {
  liveEnabled: false,
  perCheckCapMicros: ASSIST_LIMITS.defaultPerCheckMicros,
  perDayCapMicros: ASSIST_LIMITS.defaultPerDayMicros,
  digestEnabled: true,
};

// ------------------------------------------------------------------ pricing and cost

export const priceSchema = z.object({
  /** USD per 1,000,000 input tokens. */
  inputPerMTokUsd: z.number().min(0).max(1000),
  /** USD per 1,000,000 output tokens. */
  outputPerMTokUsd: z.number().min(0).max(1000),
  /** USD per web search / grounded request, where the provider bills it separately. */
  perSearchUsd: z.number().min(0).max(10),
});
export type Price = z.infer<typeof priceSchema>;

export const PRICE_KEYS = ["openai", "gemini", "perplexity", "parser"] as const;
export type PriceKey = (typeof PRICE_KEYS)[number];
export const pricingSchema = z.object({
  openai: priceSchema,
  gemini: priceSchema,
  perplexity: priceSchema,
  parser: priceSchema,
});
export type Pricing = z.infer<typeof pricingSchema>;

/**
 * PLACEHOLDER upper bounds, not quotes. Provider prices change; set the real ones with the
 * ASSIST_PRICING_JSON variable and check them against each provider's pricing page. They are
 * deliberately on the high side so the guard errs toward stopping early.
 */
export const DEFAULT_PRICING: Pricing = {
  openai: { inputPerMTokUsd: 10, outputPerMTokUsd: 40, perSearchUsd: 0.03 },
  gemini: { inputPerMTokUsd: 5, outputPerMTokUsd: 20, perSearchUsd: 0.04 },
  perplexity: { inputPerMTokUsd: 5, outputPerMTokUsd: 15, perSearchUsd: 0.03 },
  parser: { inputPerMTokUsd: 3, outputPerMTokUsd: 12, perSearchUsd: 0 },
};

/** Parses the optional ASSIST_PRICING_JSON override; anything invalid falls back to the defaults. */
export function resolvePricing(json: string | undefined): {
  pricing: Pricing;
  overridden: boolean;
  error?: string;
} {
  if (!json || json.trim() === "") return { pricing: DEFAULT_PRICING, overridden: false };
  try {
    const parsed = pricingSchema.safeParse(JSON.parse(json));
    if (parsed.success) return { pricing: parsed.data, overridden: true };
    return { pricing: DEFAULT_PRICING, overridden: false, error: "ASSIST_PRICING_JSON is invalid" };
  } catch {
    return {
      pricing: DEFAULT_PRICING,
      overridden: false,
      error: "ASSIST_PRICING_JSON is not JSON",
    };
  }
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  searches: number;
}

/** Cost of one call in micro-dollars, rounded UP (never under-count). */
export function costMicros(usage: Usage, price: Price): number {
  const usd =
    (Math.max(0, usage.inputTokens) * price.inputPerMTokUsd +
      Math.max(0, usage.outputTokens) * price.outputPerMTokUsd) /
      1_000_000 +
    Math.max(0, usage.searches) * price.perSearchUsd;
  return Math.max(0, Math.ceil(usd * MICROS_PER_USD - 1e-9));
}

/** Request limits that bound the worst case, so an estimate is a true upper bound. */
export const ASK_MAX_OUTPUT_TOKENS = 1200;
export const ASK_INPUT_TOKENS_ESTIMATE = 150;
/** Answers longer than this are cut before parsing. */
export const PARSE_MAX_ANSWER_CHARS = 12_000;
export const PARSE_INPUT_TOKENS_MAX = Math.ceil(PARSE_MAX_ANSWER_CHARS / 3) + 500;
export const PARSE_MAX_OUTPUT_TOKENS = 800;

/** Upper bound for one run: the question on one tool plus the structured parse of its answer. */
export function estimateRunMicros(tool: AssistTool, pricing: Pricing): number {
  const ask = costMicros(
    {
      inputTokens: ASK_INPUT_TOKENS_ESTIMATE,
      outputTokens: ASK_MAX_OUTPUT_TOKENS,
      searches: 1,
    },
    pricing[ASSIST_PROVIDER[tool]],
  );
  const parse = costMicros(
    { inputTokens: PARSE_INPUT_TOKENS_MAX, outputTokens: PARSE_MAX_OUTPUT_TOKENS, searches: 0 },
    pricing.parser,
  );
  return ask + parse;
}

// ------------------------------------------------------------------ the guard

export interface Caps {
  perCheckMicros: number;
  perDayMicros: number;
}
export interface Spent {
  /** Already spent or reserved on this assisted check. */
  checkMicros: number;
  /** Already spent or reserved today (UTC), across all checks. */
  dayMicros: number;
}
export type SpendDecision =
  { ok: true } | { ok: false; reason: "per_check" | "per_day"; remainingMicros: number };

/** Pure rule behind the database guard: would `estimateMicros` more fit under both caps? */
export function decideSpend(estimateMicros: number, caps: Caps, spent: Spent): SpendDecision {
  const checkLeft = caps.perCheckMicros - spent.checkMicros;
  const dayLeft = caps.perDayMicros - spent.dayMicros;
  if (estimateMicros > checkLeft) {
    return { ok: false, reason: "per_check", remainingMicros: Math.max(0, checkLeft) };
  }
  if (estimateMicros > dayLeft) {
    return { ok: false, reason: "per_day", remainingMicros: Math.max(0, dayLeft) };
  }
  return { ok: true };
}

// ------------------------------------------------------------------ the plan (dry run)

export interface PlannedRun {
  q: number;
  tool: AssistTool;
  /** 1-based run number within the question/tool cell. */
  run: number;
  question: string;
  estimateMicros: number;
}

export interface AssistPlan {
  runs: PlannedRun[];
  estimateMicros: number;
  /** How many runs, in order, fit under both caps given what is already spent. */
  affordableRuns: number;
  affordableMicros: number;
  fitsAll: boolean;
  limitedBy: "per_check" | "per_day" | null;
}

export function renderQuestion(q: number, city: string, trade?: string | null): string {
  const template = questionsFor(trade)[q - 1];
  if (!template) throw new RangeError(`No question ${q}`);
  return template.replace("{city}", city.trim());
}

/**
 * Every run for the 10 questions on the assist tools, ordered run-major (run 1 of every cell, then
 * run 2, ...), so if a cap stops the job early the owner has one pass over everything instead of
 * three passes over the first questions.
 */
export function planAssist(opts: {
  city: string;
  /** Trade pack key. Defaults to pool. */
  trade?: string | null;
  tools?: readonly AssistTool[];
  runsPerCell?: number;
  pricing: Pricing;
  caps: Caps;
  spent: Spent;
}): AssistPlan {
  const tools = opts.tools ?? ASSIST_TOOLS;
  const perCell = opts.runsPerCell ?? RUNS_PER_CELL;
  const runs: PlannedRun[] = [];
  for (let run = 1; run <= perCell; run++) {
    for (let q = 1; q <= questionsFor(opts.trade).length; q++) {
      for (const tool of tools) {
        runs.push({
          q,
          tool,
          run,
          question: renderQuestion(q, opts.city, opts.trade),
          estimateMicros: estimateRunMicros(tool, opts.pricing),
        });
      }
    }
  }
  const estimateMicros = runs.reduce((s, r) => s + r.estimateMicros, 0);

  let affordableRuns = 0;
  let affordableMicros = 0;
  let limitedBy: AssistPlan["limitedBy"] = null;
  for (const r of runs) {
    const d = decideSpend(r.estimateMicros, opts.caps, {
      checkMicros: opts.spent.checkMicros + affordableMicros,
      dayMicros: opts.spent.dayMicros + affordableMicros,
    });
    if (!d.ok) {
      limitedBy = d.reason;
      break;
    }
    affordableRuns++;
    affordableMicros += r.estimateMicros;
  }
  return {
    runs,
    estimateMicros,
    affordableRuns,
    affordableMicros,
    fitsAll: affordableRuns === runs.length,
    limitedBy,
  };
}

export const formatUsd = (micros: number): string =>
  `$${(micros / MICROS_PER_USD).toFixed(micros >= 100_000 ? 2 : 4)}`;

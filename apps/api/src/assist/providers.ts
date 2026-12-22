import {
  ASK_MAX_OUTPUT_TOKENS,
  type AssistTool,
  PARSE_MAX_OUTPUT_TOKENS,
  PARSER_SYSTEM_PROMPT,
  type ParsedAnswer,
  parsedAnswerSchema,
  parserUserPrompt,
  type Usage,
} from "@named-local/core";
import { z } from "zod";

/**
 * Thin clients for the three official APIs plus the structured "who was named" parser.
 *
 * Every response is validated with Zod before use. Anything unexpected becomes a ProviderError, never
 * a silent guess. `fetch` is injected so tests replay recorded fixtures and CI never calls a live API.
 *
 * The request/response shapes follow each provider's public docs at the time of writing. They are NOT
 * verified against live traffic in this repository (no keys, no network in CI); see docs/ASSIST.md.
 */

export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export interface AskResult {
  text: string;
  citations: string[];
  /** The model we requested. */
  model: string;
  /** What the provider says it actually served (version/snapshot), when it says. */
  modelVersion: string | null;
  usage: Usage;
}

export interface AskProvider {
  readonly provider: "openai" | "gemini" | "perplexity";
  ask(question: string): Promise<AskResult>;
}

export interface Parser {
  readonly model: string;
  parse(question: string, answer: string): Promise<{ parsed: ParsedAnswer; usage: Usage }>;
}

const TIMEOUT_MS = 60_000;

async function postJson(
  fetchFn: FetchFn,
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new ProviderError(`network error: ${String(e).slice(0, 120)}`, true);
  }
  if (!res.ok) {
    // Never include the response body: providers sometimes echo request content.
    throw new ProviderError(
      `http ${res.status}`,
      res.status === 429 || res.status >= 500,
      res.status,
    );
  }
  try {
    return await res.json();
  } catch {
    throw new ProviderError("response was not JSON", false, res.status);
  }
}

function validate<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw new ProviderError("unexpected response shape", false);
  return r.data;
}

const nonEmpty = (text: string): string => {
  const t = text.trim();
  if (t === "") throw new ProviderError("empty answer", false);
  return t;
};

const uniq = (xs: readonly string[]): string[] => [...new Set(xs)];

// ------------------------------------------------------------------ OpenAI (Responses API)

const openAiResponse = z.object({
  model: z.string().optional(),
  output: z
    .array(
      z.looseObject({
        type: z.string(),
        content: z
          .array(
            z.looseObject({
              type: z.string(),
              text: z.string().optional(),
              annotations: z
                .array(z.looseObject({ type: z.string(), url: z.string().optional() }))
                .optional(),
            }),
          )
          .optional(),
      }),
    )
    .default([]),
  usage: z
    .object({ input_tokens: z.number().default(0), output_tokens: z.number().default(0) })
    .optional(),
});

function openAiText(r: z.infer<typeof openAiResponse>): {
  text: string;
  citations: string[];
  searches: number;
} {
  let text = "";
  const citations: string[] = [];
  let searches = 0;
  for (const item of r.output) {
    if (item.type === "web_search_call") searches++;
    if (item.type !== "message") continue;
    for (const part of item.content ?? []) {
      if (part.type !== "output_text") continue;
      text += part.text ?? "";
      for (const a of part.annotations ?? []) {
        if (a.type === "url_citation" && a.url) citations.push(a.url);
      }
    }
  }
  return { text, citations: uniq(citations), searches };
}

export function openAiAsk(apiKey: string, model: string, fetchFn: FetchFn): AskProvider {
  return {
    provider: "openai",
    async ask(question) {
      const raw = await postJson(
        fetchFn,
        "https://api.openai.com/v1/responses",
        { authorization: `Bearer ${apiKey}` },
        {
          model,
          input: question,
          tools: [{ type: "web_search" }],
          max_output_tokens: ASK_MAX_OUTPUT_TOKENS,
          store: false,
        },
      );
      const r = validate(openAiResponse, raw);
      const { text, citations, searches } = openAiText(r);
      return {
        text: nonEmpty(text),
        citations,
        model,
        modelVersion: r.model ?? null,
        usage: {
          inputTokens: r.usage?.input_tokens ?? 0,
          outputTokens: r.usage?.output_tokens ?? 0,
          searches: Math.max(searches, 1),
        },
      };
    },
  };
}

/** Hand-written JSON Schema for strict structured output; Zod re-validates what comes back. */
const PARSER_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["businesses", "declined"],
  properties: {
    businesses: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "position", "phone", "website"],
        properties: {
          name: { type: "string" },
          position: { type: "integer" },
          phone: { type: ["string", "null"] },
          website: { type: ["string", "null"] },
        },
      },
    },
    declined: { type: "boolean" },
  },
} as const;

export function openAiParser(apiKey: string, model: string, fetchFn: FetchFn): Parser {
  return {
    model,
    async parse(question, answer) {
      const raw = await postJson(
        fetchFn,
        "https://api.openai.com/v1/responses",
        { authorization: `Bearer ${apiKey}` },
        {
          model,
          instructions: PARSER_SYSTEM_PROMPT,
          input: parserUserPrompt(question, answer),
          text: {
            format: {
              type: "json_schema",
              name: "named_businesses",
              strict: true,
              schema: PARSER_JSON_SCHEMA,
            },
          },
          max_output_tokens: PARSE_MAX_OUTPUT_TOKENS,
          store: false,
        },
      );
      const r = validate(openAiResponse, raw);
      const { text } = openAiText(r);
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new ProviderError("parser did not return JSON", false);
      }
      const parsed = parsedAnswerSchema.safeParse(json);
      if (!parsed.success) throw new ProviderError("parser output failed validation", false);
      return {
        parsed: parsed.data,
        usage: {
          inputTokens: r.usage?.input_tokens ?? 0,
          outputTokens: r.usage?.output_tokens ?? 0,
          searches: 0,
        },
      };
    },
  };
}

// ------------------------------------------------------------------ Gemini (Google Search grounding)

const geminiResponse = z.object({
  candidates: z
    .array(
      z.looseObject({
        content: z
          .looseObject({
            parts: z.array(z.looseObject({ text: z.string().optional() })).default([]),
          })
          .optional(),
        groundingMetadata: z
          .looseObject({
            groundingChunks: z
              .array(
                z.looseObject({
                  web: z
                    .looseObject({ uri: z.string().optional(), title: z.string().optional() })
                    .optional(),
                }),
              )
              .optional(),
          })
          .optional(),
      }),
    )
    .default([]),
  usageMetadata: z
    .looseObject({
      promptTokenCount: z.number().optional(),
      candidatesTokenCount: z.number().optional(),
      thoughtsTokenCount: z.number().optional(),
    })
    .optional(),
  modelVersion: z.string().optional(),
});

const GROUNDING_REDIRECT = /(^|\.)vertexaisearch\.cloud\.google\.com$/;

/** Gemini cites through a redirect host; the chunk title is the real site, so prefer it. */
export function geminiCitation(uri: string, title: string | undefined): string {
  try {
    if (
      GROUNDING_REDIRECT.test(new URL(uri).hostname) &&
      title &&
      /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(title)
    ) {
      return `https://${title.toLowerCase()}`;
    }
  } catch {
    /* fall through */
  }
  return uri;
}

export function geminiAsk(apiKey: string, model: string, fetchFn: FetchFn): AskProvider {
  return {
    provider: "gemini",
    async ask(question) {
      const raw = await postJson(
        fetchFn,
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { "x-goog-api-key": apiKey },
        {
          contents: [{ role: "user", parts: [{ text: question }] }],
          tools: [{ google_search: {} }],
          generationConfig: { maxOutputTokens: ASK_MAX_OUTPUT_TOKENS },
        },
      );
      const r = validate(geminiResponse, raw);
      const cand = r.candidates[0];
      const text = (cand?.content?.parts ?? []).map((p) => p.text ?? "").join("");
      const chunks = cand?.groundingMetadata?.groundingChunks ?? [];
      const citations = uniq(
        chunks.flatMap((c) => (c.web?.uri ? [geminiCitation(c.web.uri, c.web.title)] : [])),
      );
      const u = r.usageMetadata;
      return {
        text: nonEmpty(text),
        citations,
        model,
        modelVersion: r.modelVersion ?? null,
        usage: {
          inputTokens: u?.promptTokenCount ?? 0,
          // Thinking tokens are billed as output.
          outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
          searches: 1,
        },
      };
    },
  };
}

// ------------------------------------------------------------------ Perplexity

const perplexityResponse = z.object({
  model: z.string().optional(),
  choices: z
    .array(z.looseObject({ message: z.looseObject({ content: z.string().optional() }).optional() }))
    .default([]),
  citations: z.array(z.string()).optional(),
  search_results: z.array(z.looseObject({ url: z.string().optional() })).optional(),
  usage: z
    .looseObject({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() })
    .optional(),
});

export function perplexityAsk(apiKey: string, model: string, fetchFn: FetchFn): AskProvider {
  return {
    provider: "perplexity",
    async ask(question) {
      const raw = await postJson(
        fetchFn,
        "https://api.perplexity.ai/chat/completions",
        { authorization: `Bearer ${apiKey}` },
        {
          model,
          messages: [{ role: "user", content: question }],
          max_tokens: ASK_MAX_OUTPUT_TOKENS,
        },
      );
      const r = validate(perplexityResponse, raw);
      const text = r.choices[0]?.message?.content ?? "";
      const citations = uniq(
        r.citations ?? (r.search_results ?? []).flatMap((s) => (s.url ? [s.url] : [])),
      );
      return {
        text: nonEmpty(text),
        citations,
        model,
        modelVersion: r.model ?? null,
        usage: {
          inputTokens: r.usage?.prompt_tokens ?? 0,
          outputTokens: r.usage?.completion_tokens ?? 0,
          searches: 1,
        },
      };
    },
  };
}

export type AskProviders = Partial<Record<AssistTool, AskProvider>>;

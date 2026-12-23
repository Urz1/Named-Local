import type { APIRoute } from "astro";
import { abs } from "../lib/seo";

/**
 * Search and AI crawlers we welcome by name. A crawler with its own group ignores the `*` group,
 * so each group repeats the private paths. Listing them is not required to be crawled; it states
 * our intent and survives a future change to the default.
 */
const WELCOME = [
  "Googlebot",
  "Bingbot",
  "GPTBot", // OpenAI training
  "OAI-SearchBot", // ChatGPT search
  "ChatGPT-User", // ChatGPT fetching a page for a user
  "PerplexityBot",
  "Perplexity-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "Google-Extended", // Gemini training and grounding opt-in
  "Applebot",
  "Applebot-Extended",
  "CCBot",
];
const PRIVATE = "Disallow: /report/\nDisallow: /lp/";

export const GET: APIRoute = () => {
  const groups = WELCOME.map((ua) => `User-agent: ${ua}\nAllow: /\n${PRIVATE}`).join("\n\n");
  const body = `User-agent: *\nAllow: /\n${PRIVATE}\n\n${groups}\n\nSitemap: ${abs("/sitemap-index.xml")}\n`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
};

import { defineMiddleware } from "astro:middleware";
import { apiUrl } from "./config/site";
import { reportHeaders } from "./lib/report";

/**
 * Applies the private-report headers to everything under /report/, whatever the page does
 * (success, "no longer available", error). Static pages are served from Cloudflare's asset
 * layer with `_headers` instead; this only ever runs for the on-demand report routes.
 */
export const onRequest = defineMiddleware(async (ctx, next) => {
  const res = await next();
  if (new URL(ctx.request.url).pathname.startsWith("/report")) {
    for (const [k, v] of Object.entries(reportHeaders(apiUrl))) res.headers.set(k, v);
  }
  return res;
});

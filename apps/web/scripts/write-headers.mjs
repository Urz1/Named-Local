// Writes _headers into the built asset directory (Cloudflare static assets) after the build, so the Content-Security-Policy
// names exactly the origins this build talks to: the API (PUBLIC_API_URL), Turnstile, and
// Plausible only when it is enabled.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assetsDir } from "./paths.mjs";

const vercelConfig = new URL("../.vercel/output/config.json", import.meta.url);

const api = process.env.PUBLIC_API_URL ? new URL(process.env.PUBLIC_API_URL).origin : "";
const plausible = process.env.PUBLIC_PLAUSIBLE_DOMAIN ? "https://plausible.io" : "";
// Ad and analytics tags: origins are only allowed when the build actually configures that tag.
const google = process.env.PUBLIC_GA4_ID || process.env.PUBLIC_GOOGLE_ADS_ID;
const meta = process.env.PUBLIC_META_PIXEL_ID;
const adScripts = [
  google && "https://www.googletagmanager.com",
  meta && "https://connect.facebook.net",
];
const adConnect = [
  google &&
    "https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.doubleclick.net https://www.google.com https://*.googleadservices.com",
  meta && "https://www.facebook.com https://connect.facebook.net",
];
const adImg = [
  google &&
    "https://www.googletagmanager.com https://*.google-analytics.com https://*.doubleclick.net https://www.google.com",
  meta && "https://www.facebook.com",
];
// Cloudflare Web Analytics: cookieless, injected by Cloudflare itself (a dashboard toggle), so its origins are always allowed.
const cfAnalytics = "https://static.cloudflareinsights.com";
const cfBeacon = "https://cloudflareinsights.com";
const sp = (...a) => a.filter(Boolean).join(" ");

const csp = [
  "default-src 'self'",
  `script-src ${sp("'self'", "'unsafe-inline'", "https://challenges.cloudflare.com", cfAnalytics, plausible, ...adScripts)}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src ${sp("'self'", "data:", ...adImg)}`,
  "font-src 'self'",
  `connect-src ${sp("'self'", api, cfBeacon, plausible, ...adConnect)}`,
  "frame-src https://challenges.cloudflare.com",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
].join("; ");

const baseHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": csp,
};

if (process.env.VERCEL === "1" && existsSync(vercelConfig)) {
  // Vercel Build Output API: prepend header routes (`continue: true` keeps routing afterwards).
  const cfg = JSON.parse(readFileSync(vercelConfig, "utf8"));
  const routes = cfg.routes ?? [];
  cfg.routes = [
    { src: "/(.*)", headers: baseHeaders, continue: true },
    {
      src: "/_astro/(.*)",
      headers: { "Cache-Control": "public, max-age=31536000, immutable" },
      continue: true,
    },
    ...routes,
  ];
  writeFileSync(vercelConfig, JSON.stringify(cfg, null, 2));
  console.log("[write-headers] headers added to .vercel/output/config.json");
} else {
  const headers = `/*
${Object.entries(baseHeaders)
  .map(([k, v]) => `  ${k}: ${v}`)
  .join("\n")}

/_astro/*
  Cache-Control: public, max-age=31536000, immutable
`;
  // Where @astrojs/cloudflare puts the files the asset layer serves (see scripts/paths.mjs).
  const out = join(assetsDir, "_headers");
  writeFileSync(out, headers);
  console.log(`[write-headers] ${out} written`);
}

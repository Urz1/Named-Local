// Writes _headers into the built asset directory (Cloudflare static assets) after the build, so the Content-Security-Policy
// names exactly the origins this build talks to: the API (PUBLIC_API_URL), Turnstile, and
// Plausible only when it is enabled.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { assetsDir } from "./paths.mjs";

const api = process.env.PUBLIC_API_URL ? new URL(process.env.PUBLIC_API_URL).origin : "";
const plausible = process.env.PUBLIC_PLAUSIBLE_DOMAIN ? "https://plausible.io" : "";
const sp = (...a) => a.filter(Boolean).join(" ");

const csp = [
  "default-src 'self'",
  `script-src ${sp("'self'", "'unsafe-inline'", "https://challenges.cloudflare.com", plausible)}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  `connect-src ${sp("'self'", api, plausible)}`,
  "frame-src https://challenges.cloudflare.com",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
].join("; ");

const headers = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  X-Frame-Options: DENY
  Content-Security-Policy: ${csp}

/_astro/*
  Cache-Control: public, max-age=31536000, immutable
`;
// Where @astrojs/cloudflare puts the files the asset layer serves (see scripts/paths.mjs).
const out = join(assetsDir, "_headers");
writeFileSync(out, headers);
console.log(`[write-headers] ${out} written`);

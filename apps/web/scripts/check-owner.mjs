// Fails the production build while owner details or the site URL are still placeholders.
// Usage: node scripts/check-owner.mjs   (a no-op unless NODE_ENV=production)
import { readFileSync } from "node:fs";

// SITE_CONFIG_PATH lets the test run against a fixture instead of the real config.
const cfgPath = process.env.SITE_CONFIG_PATH ?? new URL("../site.config.json", import.meta.url);
const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
const siteUrl = process.env.PUBLIC_SITE_URL || cfg.siteUrl;
const isPlaceholder = (v) => {
  const s = String(v ?? "").trim();
  return s === "" || /\[[^\]]*\]/.test(s) || /example\.(com|org|net)/i.test(s);
};
const bad = [
  ["siteUrl (site.config.json or PUBLIC_SITE_URL)", siteUrl],
  ["owner.name", cfg.owner?.name],
  ["owner.address", cfg.owner?.address],
  ["owner.email", cfg.owner?.email],
].filter(([, v]) => isPlaceholder(v));

if (process.env.NODE_ENV === "production" && bad.length > 0) {
  console.error("\nBuild blocked: placeholders remain in apps/web/site.config.json:");
  for (const [k] of bad) console.error(`  - ${k}`);
  console.error("Fill them in (legal pages print these), then build again.\n");
  process.exit(1);
}
if (bad.length > 0)
  console.warn(
    `[check-owner] ${bad.length} placeholder(s) remain; allowed outside NODE_ENV=production.`,
  );

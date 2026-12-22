import { readFileSync } from "node:fs";
import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import { defineConfig } from "astro/config";

const cfg = JSON.parse(readFileSync(new URL("./site.config.json", import.meta.url), "utf8"));

export default defineConfig({
  site: (process.env.PUBLIC_SITE_URL || cfg.siteUrl).replace(/\/$/, ""),
  trailingSlash: "always",
  build: { format: "directory", inlineStylesheets: "always" },
  server: { port: 4321 },
  // Static by default; only /report/* is rendered on demand (see src/pages/report). Prerendering
  // stays in Node because the OG image endpoint needs native modules (resvg) that workerd cannot load.
  // No sessions and no image binding: the site uses neither, so deploy provisions no KV or Images.
  adapter: cloudflare({ prerenderEnvironment: "node", imageService: "compile" }),
  session: false,
  integrations: [
    react(),
    sitemap({ filter: (page) => !page.endsWith("/404/") && !page.includes("/report/") }),
  ],
});

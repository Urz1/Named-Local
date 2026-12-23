import { existsSync, readFileSync } from "node:fs";
import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import vercel from "@astrojs/vercel";
import { defineConfig } from "astro/config";

// Vercel sets VERCEL=1 during its builds; everywhere else (CI, local, Cloudflare) the Worker adapter is used.
const onVercel = process.env.VERCEL === "1";
const cfg = JSON.parse(readFileSync(new URL("./site.config.json", import.meta.url), "utf8"));

export default defineConfig({
  site: (process.env.PUBLIC_SITE_URL || cfg.siteUrl).replace(/\/$/, ""),
  trailingSlash: "always",
  build: { format: "directory", inlineStylesheets: "always" },
  server: { port: 4321 },
  // Static by default; only /report/* is rendered on demand (see src/pages/report). Prerendering
  // stays in Node because the OG image endpoint needs native modules (resvg) that workerd cannot load.
  // No sessions and no image binding: the site uses neither, so deploy provisions no KV or Images.
  adapter: onVercel
    ? vercel()
    : cloudflare({ prerenderEnvironment: "node", imageService: "compile" }),
  session: false,
  // Dev only: the OG image endpoint loads resvg's native .node binary, which the dependency
  // optimizer cannot bundle. Keep it external so `astro dev` starts.
  vite: {
    optimizeDeps: { exclude: ["@resvg/resvg-js"] },
    ssr: { external: ["@resvg/resvg-js"] },
  },
  integrations: [
    react(),
    sitemap({
      filter: (page) =>
        !page.endsWith("/404/") && !page.includes("/report/") && !page.includes("/lp/"),
      // lastmod only where we know it is true: a guide's own "updated" date. Never the build date.
      serialize(item) {
        const m = item.url.match(/\/guides\/([^/]+)\/$/);
        const file = m && new URL(`./src/content/guides/${m[1]}.md`, import.meta.url);
        if (file && existsSync(file)) {
          const u = readFileSync(file, "utf8").match(/^updated:\s*(\d{4}-\d{2}-\d{2})/m);
          if (u) item.lastmod = new Date(`${u[1]}T00:00:00Z`).toISOString();
        }
        return item;
      },
    }),
  ],
});

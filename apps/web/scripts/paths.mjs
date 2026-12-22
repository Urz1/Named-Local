import { fileURLToPath } from "node:url";

/** Static files of the build (HTML, CSS, fonts, `_headers`), as laid out by @astrojs/cloudflare. */
export const assetsDir = fileURLToPath(
  new URL("../.cloudflare/output/v1/workers/default/assets", import.meta.url),
);

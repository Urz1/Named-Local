// One icon, every size, both apps. Source: packages/ui/assets/icon.svg.
// Usage: node scripts/build-icons.mjs   (outputs are committed; rerun only when the icon changes)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { Resvg } = createRequire(join(root, "apps/web/package.json"))("@resvg/resvg-js");
const src = readFileSync(join(root, "packages/ui/assets/icon.svg"), "utf8");
const inner = src.replace(/^[\s\S]*?<rect[^>]*\/>/, "").replace(/<\/svg>\s*$/, "");

const png = (svg, size) =>
  new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
// Maskable: full-bleed square, glyph inside the central 60% so any launcher mask keeps it.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none"><rect width="32" height="32" fill="#0a4d58"/><g transform="translate(6.4 6.4) scale(0.6)">${inner}</g></svg>`;

// ICO with PNG payloads (supported by every current browser).
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const o = 6 + 16 * i;
    head[o] = size === 256 ? 0 : size;
    head[o + 1] = size === 256 ? 0 : size;
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(data.length, o + 8);
    head.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.data)]);
}

const apps = [
  { dir: "apps/web/public", name: "WhenAIAsks", short: "WhenAIAsks" },
  { dir: "apps/admin/public", name: "WhenAIAsks Admin", short: "Admin" },
];
for (const app of apps) {
  const out = join(root, app.dir);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "favicon.svg"), src);
  writeFileSync(
    join(out, "favicon.ico"),
    ico([16, 32, 48].map((size) => ({ size, data: png(src, size) }))),
  );
  writeFileSync(join(out, "apple-touch-icon.png"), png(src, 180));
  writeFileSync(join(out, "icon-192.png"), png(src, 192));
  writeFileSync(join(out, "icon-512.png"), png(src, 512));
  writeFileSync(join(out, "icon-maskable-512.png"), png(maskable, 512));
  writeFileSync(
    join(out, "site.webmanifest"),
    `${JSON.stringify(
      {
        name: app.name,
        short_name: app.short,
        start_url: "/",
        display: "standalone",
        background_color: "#f6f1e7",
        theme_color: "#0a4d58",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
          { src: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
        ],
      },
      null,
      2,
    )}\n`,
  );
  console.log("icons ->", app.dir);
}

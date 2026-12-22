// Bundle budget for the admin app, checked in CI after `vite build`.
// Sizes are gzip bytes of what the browser downloads. Raise a limit only with a reason in docs/DECISIONS.md.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const BUDGET = {
  /** The entry chunk: everything needed before the first screen (React, router, query, sonner). */
  entryJs: 185 * 1024,
  /** Any single lazy chunk (a route or a shared vendor chunk). */
  chunkJs: 60 * 1024,
  css: 12 * 1024,
  /** First screen after sign-in = entry + css + the largest route chunk it can load. */
  firstScreen: 260 * 1024,
};

const dist = fileURLToPath(new URL("../dist/assets/", import.meta.url));
const files = readdirSync(dist).filter((f) => /\.(js|css)$/.test(f));
const size = (f) => gzipSync(readFileSync(join(dist, f))).length;
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

const html = readFileSync(fileURLToPath(new URL("../dist/index.html", import.meta.url)), "utf8");
const entry = /src="\/assets\/([^"]+\.js)"/.exec(html)?.[1];
if (!entry)
  throw new Error("Could not find the entry script in dist/index.html. Run `vite build` first.");

const rows = files.map((f) => ({ f, n: size(f) })).sort((a, b) => b.n - a.n);
const failures = [];
for (const { f, n } of rows) {
  const limit = f === entry ? BUDGET.entryJs : f.endsWith(".css") ? BUDGET.css : BUDGET.chunkJs;
  console.log(
    `${n > limit ? "FAIL" : "ok  "} ${kb(n).padStart(9)} / ${kb(limit).padStart(9)}  ${f}`,
  );
  if (n > limit) failures.push(`${f}: ${kb(n)} > ${kb(limit)}`);
}
const entryN = size(entry);
const css = rows.filter((r) => r.f.endsWith(".css")).reduce((s, r) => s + r.n, 0);
const lazyMax = Math.max(
  ...rows.filter((r) => r.f !== entry && r.f.endsWith(".js")).map((r) => r.n),
);
const first = entryN + css + lazyMax;
console.log(
  `first screen (entry + css + largest lazy chunk): ${kb(first)} / ${kb(BUDGET.firstScreen)}`,
);
if (first > BUDGET.firstScreen)
  failures.push(`first screen ${kb(first)} > ${kb(BUDGET.firstScreen)}`);

if (failures.length) {
  console.error(`\nBundle budget exceeded:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("bundle budget ok");

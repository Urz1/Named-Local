// Fails when the admin source uses the `any` type. The generated API types (src/api/schema.d.ts)
// are checked too: they must not contain it either.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const patterns = [
  /:\s*any\b/,
  /\bas\s+any\b/,
  /<any[>,\s]/,
  /\bany\[\]/,
  /\bArray<any>/,
  /Record<[^>]*,\s*any>/,
];
const bad = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (["node_modules", "dist", ".state"].includes(name)) continue;
      walk(p);
    } else if (/\.(ts|tsx)$/.test(name)) {
      readFileSync(p, "utf8")
        .split("\n")
        .forEach((line, i) => {
          const code = line.replace(/\/\/.*$/, "").replace(/"(?:[^"\\]|\\.)*"/g, '""');
          if (patterns.some((re) => re.test(code)))
            bad.push(`${p.replace(root, "")}:${i + 1}: ${line.trim()}`);
        });
    }
  }
}
for (const d of ["src", "e2e"]) walk(join(root, d));
if (bad.length) {
  console.error(`Found ${bad.length} use(s) of \`any\`:\n${bad.join("\n")}`);
  process.exit(1);
}
console.log("no `any` in apps/admin (src, e2e, generated API types)");

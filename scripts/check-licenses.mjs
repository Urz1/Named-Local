// License gate: fails when any installed dependency has a license outside the allow-list, or none.
//   node scripts/check-licenses.mjs [--prod]
// An SPDX expression such as "(MIT OR Apache-2.0)" passes if ANY alternative is allowed; "AND"
// requires all. Add an exception to EXCEPTIONS with a reason, never silently widen ALLOWED.
import { execFileSync } from "node:child_process";

const ALLOWED = new Set([
  "MIT",
  "ISC",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "Unlicense",
  "Python-2.0",
  "PSF-2.0",
  "MPL-2.0",
  "CC-BY-4.0",
  "Zlib",
  "OFL-1.1", // fonts (fontsource): the license is written for embedding in web pages
]);
/** package name -> reason. Review each on upgrade. */
const EXCEPTIONS = {
  "@img/sharp-libvips-linux-x64":
    "LGPL-3.0 libvips, dynamically linked by sharp for Astro image builds; build machine only, never shipped",
  sentry:
    "FSL-1.1-Apache-2.0 Sentry CLI pulled in by @sentry/bundler-plugins; build-time tool, internal use is permitted, converts to Apache-2.0",
};

const args = ["licenses", "list", "--json", ...(process.argv.includes("--prod") ? ["--prod"] : [])];
const byLicense = JSON.parse(
  execFileSync("pnpm", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }),
);

function ok(expr) {
  const e = expr.replace(/[()]/g, " ").trim();
  if (/\sAND\s/.test(e)) return e.split(/\sAND\s/).every((p) => ok(p));
  return e.split(/\sOR\s/).some((p) => ALLOWED.has(p.trim()));
}

const bad = [];
let total = 0;
for (const [license, pkgs] of Object.entries(byLicense)) {
  for (const p of pkgs) {
    total += p.versions.length;
    if (!ok(license) && !(p.name in EXCEPTIONS))
      bad.push(`${p.name}@${p.versions.join(",")}  ${license}`);
  }
}
console.log(
  `${total} package versions checked, ${Object.keys(byLicense).length} distinct license expressions.`,
);
if (bad.length) {
  console.error(`\nNot on the allow-list:\n  ${bad.join("\n  ")}`);
  process.exit(1);
}
console.log("License check passed.");

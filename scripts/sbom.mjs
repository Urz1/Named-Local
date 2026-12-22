// Minimal CycloneDX 1.5 SBOM of every installed package version (name, version, license, purl).
//   node scripts/sbom.mjs [--prod] > sbom.cdx.json
// Built from `pnpm licenses list`, so it needs no extra dependency and reflects the lockfile install.
import { execFileSync } from "node:child_process";

const args = ["licenses", "list", "--json", ...(process.argv.includes("--prod") ? ["--prod"] : [])];
const byLicense = JSON.parse(
  execFileSync("pnpm", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }),
);
const sha = process.env.GITHUB_SHA ?? "local";
const components = [];
for (const [license, pkgs] of Object.entries(byLicense))
  for (const p of pkgs)
    for (const version of p.versions) {
      const purl = `pkg:npm/${p.name.replace(/^@/, "%40")}@${version}`;
      components.push({
        type: "library",
        "bom-ref": purl,
        name: p.name,
        version,
        purl,
        licenses: [{ expression: license }],
      });
    }
components.sort((a, b) => a["bom-ref"].localeCompare(b["bom-ref"]));
process.stdout.write(
  `${JSON.stringify(
    {
      bomFormat: "CycloneDX",
      specVersion: "1.5",
      serialNumber: `urn:uuid:${crypto.randomUUID()}`,
      version: 1,
      metadata: {
        timestamp: new Date().toISOString(),
        component: { type: "application", name: "named-local", version: sha },
      },
      components,
    },
    null,
    2,
  )}\n`,
);

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { importLegacy } from "../src/import-legacy";
import { openLocalDb } from "../src/local-d1";
import { audit } from "../src/repo";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const file = args.find((a) => !a.startsWith("--"));
if (!file) {
  console.error("usage: pnpm db:import-legacy <backup.json> [--keep-tokens] [--allow-existing]");
  process.exit(2);
}
// pnpm runs scripts inside packages/db; INIT_CWD is where the user typed the command.
const path = resolve(process.env.INIT_CWD ?? process.cwd(), file);
const raw = JSON.parse(readFileSync(path, "utf8"));

const { db, close } = await openLocalDb();
try {
  const now = Date.now();
  const r = await importLegacy(db, raw, {
    now,
    keepLegacyTokens: flags.has("--keep-tokens"),
    allowExisting: flags.has("--allow-existing"),
  });
  await audit(db, {
    at: now,
    actor: "cli",
    action: "import-legacy",
    entity: "leads",
    meta: { leads: r.leads, checks: r.checks },
  });
  console.log(
    `Imported ${r.leads} leads, ${r.checks} checks, ${r.tasks} tasks, ${r.reports} reports.`,
  );
  for (const w of r.warnings) console.warn(`warning: ${w}`);
  if (r.reports && !flags.has("--keep-tokens")) {
    console.log(
      "Report links have NEW tokens (legacy ones were weak). Re-send links, or re-run with --keep-tokens.",
    );
  }
} finally {
  await close();
}

/**
 * Records ONE real response per configured provider (plus one parser call) so the hand-written test
 * fixtures can be checked against live traffic. This is the only place outside the Worker that makes a
 * live AI call, it costs a few cents, and it refuses to run without --yes.
 *
 *   OPENAI_API_KEY=... ASSIST_MODEL_CHATGPT=... ASSIST_MODEL_PARSER=... \
 *   GEMINI_API_KEY=... ASSIST_MODEL_GEMINI=... PERPLEXITY_API_KEY=... ASSIST_MODEL_PERPLEXITY=... \
 *   pnpm --filter @named-local/api assist:record --yes
 *
 * Output: test/fixtures/assist/recorded/<provider>.json (git-ignored until you review and rename them).
 * It asks a generic question about a city, never a client's data.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDeps } from "../src/assist/config";
import type { FetchFn } from "../src/assist/providers";
import type { Bindings } from "../src/env";

if (!process.argv.includes("--yes")) {
  console.error("This makes real, billed API calls (a few cents). Re-run with --yes to continue.");
  process.exit(1);
}

const out = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "test",
  "fixtures",
  "assist",
  "recorded",
);
mkdirSync(out, { recursive: true });

const names = [
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "PERPLEXITY_API_KEY",
  "ASSIST_MODEL_CHATGPT",
  "ASSIST_MODEL_GEMINI",
  "ASSIST_MODEL_PERPLEXITY",
  "ASSIST_MODEL_PARSER",
] as const;
const env = Object.fromEntries(names.map((n) => [n, process.env[n]])) as unknown as Bindings;

const recorded: { kind: string; host: string; body: unknown }[] = [];
const recordingFetch: FetchFn = async (url, init) => {
  const res = await fetch(url, init);
  const body = await res
    .clone()
    .json()
    .catch(() => null);
  const isParser = String(init.body).includes('"json_schema"');
  recorded.push({ kind: isParser ? "parse" : "ask", host: new URL(url).host, body });
  return res;
};

const deps = buildDeps(env, recordingFetch);
const question = "Who is the best pool service company in Phoenix?";
let answer = "";
for (const [tool, provider] of Object.entries(deps.providers)) {
  try {
    const r = await provider.ask(question);
    answer ||= r.text;
    console.log(
      `${tool}: ok (${r.text.length} chars, ${r.citations.length} citations, usage ${JSON.stringify(r.usage)})`,
    );
  } catch (e) {
    console.error(`${tool}: failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}
if (deps.parser && answer) {
  try {
    const r = await deps.parser.parse(question, answer);
    console.log(`parser: ok (${r.parsed.businesses.length} businesses)`);
  } catch (e) {
    console.error(`parser: failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}
recorded.forEach((r, i) => {
  const file = join(
    out,
    `${String(i + 1).padStart(2, "0")}-${r.kind}-${r.host.split(".")[1] ?? r.host}.json`,
  );
  writeFileSync(file, `${JSON.stringify(r.body, null, 2)}\n`);
  console.log(`wrote ${file}`);
});
if (recorded.length === 0)
  console.error("Nothing recorded: set at least one key + model (see the header).");

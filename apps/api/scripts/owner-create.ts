/**
 * One-time bootstrap of the owner account. There is no default password and no signup endpoint.
 *
 *   pnpm --filter @named-local/api owner:create --email you@example.com --name "Your Name" [--local | --remote [--env production]]
 *
 * The password is read from a hidden prompt (or OWNER_PASSWORD for CI), hashed here with Better
 * Auth's own scrypt, and only the hash is written. It refuses if any user already exists.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { ownerInputSchema, ownerStatements } from "../src/lib/owner";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function askHidden(prompt: string): Promise<string> {
  return new Promise((res) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    // biome-ignore lint/suspicious/noExplicitAny: readline's muting hook is not typed
    (rl as any)._writeToOutput = (s: string) => {
      if (s.includes(prompt)) process.stdout.write(s);
    };
    rl.question(prompt, (a) => {
      rl.close();
      process.stdout.write("\n");
      res(a);
    });
  });
}

const remote = process.argv.includes("--remote");
const env = arg("env");
const email = arg("email") ?? "";
const name = arg("name") ?? "Owner";

let password = process.env.OWNER_PASSWORD ?? "";
if (!password) {
  password = await askHidden("Password (min 12 chars): ");
  if (process.stdin.isTTY && (await askHidden("Repeat password: ")) !== password) {
    console.error("Passwords do not match.");
    process.exit(1);
  }
}

const parsed = ownerInputSchema.safeParse({ email, name, password });
if (!parsed.success) {
  for (const i of parsed.error.issues) console.error(`- ${i.path.join(".")}: ${i.message}`);
  process.exit(1);
}

const statements = await ownerStatements(parsed.data);
const dir = mkdtempSync(join(tmpdir(), "nl-owner-"));
const file = join(dir, "owner.sql");
writeFileSync(file, `${statements.join("\n")}\n`, { mode: 0o600 });
try {
  const args = ["wrangler", "d1", "execute", "DB", "--file", file, remote ? "--remote" : "--local"];
  if (env) args.push("--env", env);
  const persist = arg("persist-to"); // local state directory (used by the E2E harness)
  if (persist && !remote) args.push("--persist-to", persist);
  const r = spawnSync("pnpm", ["exec", ...args], {
    cwd: resolve(import.meta.dirname, ".."),
    stdio: "inherit",
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
  console.log(
    `\nIf no user existed, the owner ${parsed.data.email} now exists (${remote ? "remote" : "local"}). Re-running changes nothing.`,
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// Starts the real Hono Worker (wrangler dev) on a throwaway local D1 for the admin E2E tests,
// creates the single owner account, and writes the throwaway credentials to e2e/.state/owner.json
// (gitignored). Secrets are random per run; the Turnstile secret is Cloudflare's published
// always-pass TEST secret. Nothing here is a real credential.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const apiDir = join(here, "..", "..", "api");
const state = join(here, ".state");
const port = process.env.E2E_API_PORT ?? "8790";

rmSync(state, { recursive: true, force: true });
mkdirSync(state, { recursive: true });
const varsFile = join(state, "api.vars");
writeFileSync(
  varsFile,
  [
    `BETTER_AUTH_SECRET=${randomBytes(48).toString("base64")}`,
    "TURNSTILE_SECRET=1x0000000000000000000000000000000AA",
    "",
  ].join("\n"),
);
const owner = {
  email: "owner@e2e.test",
  name: "E2E Owner",
  password: `e2e-${randomBytes(18).toString("hex")}`,
};
writeFileSync(join(state, "owner.json"), JSON.stringify(owner), { mode: 0o600 });

const bin = (n) => join(apiDir, "node_modules", ".bin", n);
const run = (cmd, args, env = {}) =>
  spawnSync(cmd, args, { cwd: apiDir, stdio: "inherit", env: { ...process.env, CI: "1", ...env } });

let r = run(bin("wrangler"), [
  "d1",
  "migrations",
  "apply",
  "DB",
  "--local",
  "--env",
  "e2e",
  "--persist-to",
  state,
]);
if (r.status !== 0) process.exit(r.status ?? 1);
r = run(
  bin("tsx"),
  [
    "scripts/owner-create.ts",
    "--email",
    owner.email,
    "--name",
    owner.name,
    "--local",
    "--env",
    "e2e",
    "--persist-to",
    state,
  ],
  { OWNER_PASSWORD: owner.password },
);
if (r.status !== 0) process.exit(r.status ?? 1);

const dev = spawn(
  bin("wrangler"),
  ["dev", "--env", "e2e", "--port", port, "--persist-to", state, "--env-file", varsFile],
  { cwd: apiDir, stdio: "inherit" },
);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => dev.kill(sig));
dev.on("exit", (code) => process.exit(code ?? 0));

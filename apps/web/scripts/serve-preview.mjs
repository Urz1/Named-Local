// Runs `astro preview` (the real Worker build: static assets + on-demand /report/* routes, in
// workerd) in a way a test runner can own. In this environment `astro preview` detaches into a
// background daemon and exits, which test runners read as "server died"; this wrapper stays alive,
// waits until the site answers, and stops the daemon when it is told to stop.
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const port = process.env.PORT ?? "4321";
const root = fileURLToPath(new URL("..", import.meta.url));
const astro = fileURLToPath(new URL("../node_modules/.bin/astro", import.meta.url));
const args = ["preview", "--port", port, "--ignore-lock"];

const child = spawn(astro, args, { cwd: root, stdio: "inherit", env: process.env });
let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  child.kill("SIGTERM");
  spawnSync(astro, ["preview", "stop"], { cwd: root, stdio: "ignore" });
  process.exit(0);
};
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, stop);
child.on("exit", (code) => {
  // Non-zero = it really failed. Zero while still starting = it detached: keep waiting.
  if (code && !stopping) process.exit(code);
});

for (let i = 0; i < 120; i++) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/`);
    if (res.status < 500) {
      console.log(`serving dist on http://localhost:${port}`);
      break;
    }
  } catch {}
  await new Promise((r) => setTimeout(r, 500));
}
setInterval(() => {}, 1 << 30);

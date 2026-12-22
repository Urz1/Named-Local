import { defineConfig, devices } from "@playwright/test";

const WEB = "http://localhost:4321";
const API = `http://localhost:${process.env.E2E_API_PORT ?? 8788}`; // 8787 is often taken by other local tools
process.env.E2E_API_PORT = String(process.env.E2E_API_PORT ?? 8788);

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: { baseURL: WEB, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node e2e/start-api.mjs",
      stdout: "pipe",
      url: `${API}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      // Build with the test wiring baked in, then serve the real static output.
      command: "pnpm build && node scripts/serve-preview.mjs",
      url: WEB,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        PUBLIC_SITE_URL: WEB,
        PUBLIC_API_URL: API,
        // Cloudflare's published always-pass TEST site key.
        PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
      },
    },
  ],
});

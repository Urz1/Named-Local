import { defineConfig, devices } from "@playwright/test";

const API_PORT = process.env.E2E_API_PORT ?? "8790";
const API = `http://localhost:${API_PORT}`;
const ADMIN_PORT = process.env.ADMIN_PREVIEW_PORT ?? "5174";
const ADMIN = `http://localhost:${ADMIN_PORT}`;
process.env.E2E_API_PORT = API_PORT;

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: { baseURL: ADMIN, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  metadata: { api: API },
  webServer: [
    {
      command: "node e2e/start-api.mjs",
      stdout: "ignore",
      url: `${API}/api/health`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      // The real production bundle, served by `vite preview`, which proxies /api to the Worker
      // so the app and the API are same-origin exactly as in production.
      command: "pnpm exec vite build && pnpm exec vite preview --strictPort",
      url: ADMIN,
      reuseExistingServer: false,
      timeout: 180_000,
      env: { ADMIN_API_URL: API, ADMIN_PREVIEW_PORT: ADMIN_PORT },
    },
  ],
});

import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The admin app and the API are same-origin in production (cookie SameSite=Strict, no CORS).
// In development and in E2E, Vite proxies /api to the Worker and sets Origin to the Worker's own
// origin, so the API's CSRF check sees what it would see in production.
const api = process.env.ADMIN_API_URL ?? "http://localhost:8787";
const proxy = { "/api": { target: api, changeOrigin: true, headers: { origin: api } } };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
  server: { port: 5173, proxy },
  preview: { port: Number(process.env.ADMIN_PREVIEW_PORT ?? 5174), proxy },
  build: { target: "es2022", sourcemap: process.env.ADMIN_SOURCEMAP === "1" },
  test: { environment: "node", include: ["src/**/*.test.{ts,tsx}"] },
});

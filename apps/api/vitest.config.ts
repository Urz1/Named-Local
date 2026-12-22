import { resolve } from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(
    resolve(import.meta.dirname, "../../packages/db/migrations"),
  );
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            // Throwaway values generated per run; nothing here is a real credential.
            BETTER_AUTH_SECRET: `${crypto.randomUUID()}${crypto.randomUUID()}`,
            TURNSTILE_SECRET: `test-${crypto.randomUUID()}`,
            RESEND_API_KEY: `test-${crypto.randomUUID()}`,
            EMAIL_FROM: "Named Local <alerts@mail.test>",
            OWNER_ALERT_EMAIL: "owner@mail.test",
            APP_ORIGIN: "https://app.test",
            PUBLIC_ORIGINS: "https://site.test",
            PUBLIC_SITE_URL: "https://site.test",
            R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
            R2_ACCESS_KEY_ID: "test-access-key",
            R2_SECRET_ACCESS_KEY: `test-${crypto.randomUUID()}`,
            R2_BUCKET_NAME: "test-bucket",
          },
        },
      }),
    ],
    test: {
      include: ["test/**/*.test.ts"],
      setupFiles: ["./test/setup.ts"],
      testTimeout: 30_000,
      hookTimeout: 30_000,
    },
  };
});

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("./check-owner.mjs", import.meta.url));
const run = (env: Record<string, string>) =>
  spawnSync(process.execPath, [script], {
    env: { PATH: process.env.PATH ?? "", ...env },
    encoding: "utf8",
  });

describe("check-owner (production build guard)", () => {
  it("fails NODE_ENV=production while site.config.json holds placeholders", () => {
    const r = run({ NODE_ENV: "production" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("owner.name");
    expect(r.stderr).toContain("owner.address");
    expect(r.stderr).toContain("owner.email");
  });
  it("only warns outside production", () => {
    const r = run({ NODE_ENV: "development" });
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("placeholder");
  });
});

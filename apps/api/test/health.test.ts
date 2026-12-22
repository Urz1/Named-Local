import { SELF } from "cloudflare:test";
import { expect, it } from "vitest";

it("GET /api/health returns ok", async () => {
  const res = await SELF.fetch("http://example.com/api/health");
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  const body = (await res.json()) as { ok: boolean; product: string };
  expect(body.ok).toBe(true);
  expect(body.product).toBe("Named Local");
});

it("unknown route returns 404 json", async () => {
  const res = await SELF.fetch("http://example.com/api/nope");
  expect(res.status).toBe(404);
});

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

/** Astro removes `ssr` from the island once React has hydrated it; typing earlier would be lost. */
async function openHome(page: Page) {
  await page.goto("/");
  await page.locator("astro-island[client]:not([ssr])").waitFor({ state: "attached" });
}

/** The home page also has a small demo with its own "City" field, so scope to the real form. */
const leadForm = (page: Page) => page.getByRole("form", { name: "Free AI check request" });

const apiDir = join(import.meta.dirname, "..", "..", "api");
const state = join(import.meta.dirname, ".state");

/** Reads the lead straight out of the same local D1 the Worker wrote to. */
function leadsByEmail(email: string): Record<string, unknown>[] {
  const r = spawnSync(
    join(apiDir, "node_modules", ".bin", "wrangler"),
    [
      "d1",
      "execute",
      "DB",
      "--local",
      "--persist-to",
      state,
      "--json",
      "--command",
      `SELECT business, contact, city, email, phone, website, source, status FROM leads WHERE email = '${email.replace(/'/g, "''")}'`,
    ],
    { cwd: apiDir, encoding: "utf8", env: { ...process.env, CI: "1" } },
  );
  expect(r.status, r.stderr).toBe(0);
  const out = JSON.parse(r.stdout) as { results: Record<string, unknown>[] }[];
  return out[0]?.results ?? [];
}

test("free-check form: submit end to end and the lead appears in the database", async ({
  page,
}) => {
  const email = `e2e-${Date.now()}@namedlocal.test`;
  await openHome(page);

  await leadForm(page)
    .getByLabel(/Business name/)
    .fill("Blue Ridge Pool Care");
  await leadForm(page).getByLabel(/^City/).fill("Phoenix");
  await leadForm(page)
    .getByLabel(/^Email/)
    .fill(email);
  await leadForm(page).getByLabel("Your name").fill("Dana Reyes");
  await leadForm(page).getByLabel("Phone").fill("602 555 0142");
  await leadForm(page)
    .getByLabel(/Website/)
    .fill("blueridgepools.example");

  // Turnstile loads on first interaction; its always-pass test key issues a token on its own.
  await expect(page.getByText("Spam check passed.")).toBeVisible();

  const cls = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let total = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as {
            value: number;
            hadRecentInput: boolean;
          }[]) {
            if (!e.hadRecentInput) total += e.value;
          }
        }).observe({ type: "layout-shift", buffered: true });
        setTimeout(() => resolve(total), 100);
      }),
  );
  expect(cls).toBeLessThan(0.1);

  const box = await page.locator(".form-card").boundingBox();
  await page.getByRole("button", { name: "Send me the free AI check" }).click();

  await expect(page.getByTestId("lead-success")).toBeVisible();
  await expect(page.getByTestId("lead-success")).toContainText("Your request is in");
  // The card keeps its height: nothing below it jumps.
  const after = await page.locator(".form-card").boundingBox();
  expect(after?.height ?? 0).toBeGreaterThanOrEqual((box?.height ?? 0) - 1);

  const rows = leadsByEmail(email);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    business: "Blue Ridge Pool Care",
    contact: "Dana Reyes",
    city: "Phoenix",
    email,
    status: "new",
  });
  expect(String(rows[0]?.website)).toContain("blueridgepools.example");
  expect(String(rows[0]?.phone)).toContain("555 0142");

  // Our own site sets no cookies and writes nothing to storage.
  const own = (await page.context().cookies(page.url())).filter((c) => c.domain === "localhost");
  expect(own).toEqual([]);
});

test("free-check form: bad input shows accessible errors and sends nothing", async ({ page }) => {
  let posted = false;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/leads") && r.method() === "POST") posted = true;
  });
  await openHome(page);
  await leadForm(page)
    .getByLabel(/^Email/)
    .fill("not-an-email");
  await page.getByRole("button", { name: "Send me the free AI check" }).click();

  const summary = page.getByRole("alert").filter({ hasText: "Please fix" });
  await expect(summary).toBeVisible();
  await expect(summary).toBeFocused();
  await expect(summary).toContainText("Business name is required.");
  await expect(summary).toContainText("Add your city.");
  await expect(summary).toContainText("That email looks wrong.");
  await expect(leadForm(page).getByLabel(/^Email/)).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#f_email_err")).toHaveText("That email looks wrong.");
  expect(posted).toBe(false);
});

test("free-check form: a filled honeypot is dropped without a trace", async ({ page }) => {
  const email = `bot-${Date.now()}@namedlocal.test`;
  await openHome(page);
  await leadForm(page)
    .getByLabel(/Business name/)
    .fill("Bot Pools");
  await leadForm(page).getByLabel(/^City/).fill("Phoenix");
  await leadForm(page)
    .getByLabel(/^Email/)
    .fill(email);
  // A bot fills every input it finds, including the one humans never see.
  await page.locator("#f__hp").fill("http://spam.example", { force: true });
  await expect(page.getByText("Spam check passed.")).toBeVisible();
  await page.getByRole("button", { name: "Send me the free AI check" }).click();
  await expect(page.getByTestId("lead-success")).toBeVisible();
  expect(leadsByEmail(email)).toHaveLength(0);
});

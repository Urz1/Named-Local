import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const PAGES = [
  "/",
  "/guides/",
  "/guides/does-chatgpt-recommend-pool-companies/",
  "/guides/why-pool-company-not-on-google/",
  "/guides/get-google-reviews-pool-company/",
  "/guides/google-business-profile-pool-company/",
  "/guides/first-20-pool-customers/",
  "/about/",
  "/how-we-check/",
  "/terms/",
  "/refund/",
  "/privacy/",
  "/cookies/",
  "/404.html",
];

for (const path of PAGES) {
  test(`axe: 0 violations on ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.getByRole("heading", { level: 1 }).waitFor();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
}

test("axe: 0 violations on the form in its error state", async ({ page }) => {
  await page.goto("/");
  await page.locator("astro-island[client]:not([ssr])").waitFor({ state: "attached" });
  await page.getByRole("button", { name: "Send me the free AI check" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Please fix" })).toBeVisible();
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
});

test("axe: 0 violations on a phone-sized home page", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test.describe("SEO", () => {
  test("every page has a title, description, canonical, OG image and valid JSON-LD", async ({
    page,
    request,
  }) => {
    for (const path of PAGES.filter((p) => p !== "/404.html")) {
      await page.goto(path);
      const title = await page.title();
      expect(title.length, path).toBeGreaterThan(10);
      const desc = await page.locator('meta[name="description"]').getAttribute("content");
      expect(desc?.length ?? 0, path).toBeGreaterThan(40);
      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(canonical, path).toBe(`http://localhost:4321${path}`);
      const og = await page.locator('meta[property="og:image"]').getAttribute("content");
      expect(og).toMatch(/\.png$/);
      const res = await request.get(og as string);
      expect(res.status(), `${path} og image`).toBe(200);
      expect(res.headers()["content-type"]).toBe("image/png");

      const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
      expect(blocks.length, path).toBeGreaterThan(0);
      const types = blocks.map((b) => (JSON.parse(b) as { "@type": string })["@type"]);
      expect(types, path).toContain("Organization");
      if (path === "/") expect(types).toEqual(expect.arrayContaining(["Service", "FAQPage"]));
      if (path.startsWith("/guides/") && path !== "/guides/") expect(types).toContain("Article");
    }
  });

  test("FAQPage JSON-LD matches the visible FAQ", async ({ page }) => {
    await page.goto("/");
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const faq = blocks
      .map((b) => JSON.parse(b) as { "@type": string; mainEntity?: { name: string }[] })
      .find((b) => b["@type"] === "FAQPage");
    const visible = await page.locator(".faq summary").allTextContents();
    expect(faq?.mainEntity?.map((q) => q.name)).toEqual(visible.map((v) => v.trim()));
  });

  test("sitemap, robots, llms.txt and RSS are generated from the content", async ({ request }) => {
    const index = await (await request.get("/sitemap-index.xml")).text();
    expect(index).toContain("sitemap-0.xml");
    const sm = await (await request.get("/sitemap-0.xml")).text();
    for (const p of PAGES.filter((p) => p !== "/404.html")) {
      expect(sm, p).toContain(`<loc>http://localhost:4321${p}</loc>`);
    }
    expect(sm).not.toContain("/404");
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Sitemap: http://localhost:4321/sitemap-index.xml");
    const llms = await (await request.get("/llms.txt")).text();
    expect(llms).toContain("$349");
    expect(llms).toContain("$249");
    expect(llms).toContain("$549");
    expect(llms).toContain("/guides/does-chatgpt-recommend-pool-companies/");
    expect(llms).toContain("does not guarantee any mention, ranking or number of customers");
    const rss = await (await request.get("/rss.xml")).text();
    expect(rss.match(/<item>/g)).toHaveLength(5);
  });
});

test.describe("content rules", () => {
  test("prices, the ten questions' count and the honesty wording are on the page", async ({
    page,
  }) => {
    await page.goto("/");
    const text = await page.locator("main").innerText();
    for (const s of ["$349", "$249", "$549", "$149/month", "10 questions × 4 AI tools × 3 runs"]) {
      expect(text).toContain(s);
    }
    await expect(page.locator("footer")).toContainText(
      "WhenAIAsks improves the information AI tools read. It does not control AI answers and does not guarantee any mention, ranking or number of customers.",
    );
    expect(text.toLowerCase()).not.toContain("testimonial");
  });

  test("every statistic on the home page has a footnote that resolves", async ({ page }) => {
    await page.goto("/");
    const cites = await page
      .locator("sup a[href^='#src-']")
      .evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    expect(cites.length).toBeGreaterThanOrEqual(2);
    for (const h of new Set(cites)) {
      await expect(page.locator(h as string), `${h} target`).toHaveCount(1);
    }
  });

  test("legal pages carry the owner details and no draft banner", async ({ page }) => {
    for (const p of ["/terms/", "/refund/", "/privacy/"]) {
      await page.goto(p);
      await expect(page.getByRole("note").filter({ hasText: "Draft." })).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Who runs this site" })).toBeVisible();
    }
  });
});

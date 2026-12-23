// End-to-end tests for the private client report: /report/<token>/ (rendered on demand by the Worker
// build of apps/web) fed by the real API on a throwaway local database.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { REPORT_HONESTY_NOTE, TASKS, TOOLS } from "@named-local/core";
import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  request as pw,
  test,
} from "@playwright/test";

const API = `http://localhost:${process.env.E2E_API_PORT ?? 8788}`;
const apiDir = join(import.meta.dirname, "..", "..", "api");
const state = join(import.meta.dirname, ".state");
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

// Everything an owner keeps private. None of it may reach a client in HTML, JSON or PDF.
const PRIVATE = {
  email: "dana.whitfield@bluewave-private.test",
  phone: "813-555-0142",
  phoneDigits: "8135550142",
  contact: "Dana Whitfield",
  website: "bluewave-private.test",
  notes: "PRIVATE-NOTE-9187",
  checkNotes: "PRIVATE-CHECK-NOTE-4410",
  hiddenCaption: "PRIVATE-EVIDENCE-CAPTION-7731",
  money: ["54900", "14900", "$549", "$149"],
};
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z.]{2,}/;
const PHONE_RE = /\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/;

const COMPETITORS = [
  "Clearwater Co",
  "Aqua Kings",
  "Pool Pros",
  "Sunny Pools",
  "Blue Haven",
  "Splash Zone",
  "Deep End Pools",
  "Sparkle Co",
];

interface Fixture {
  leadId: number;
  token: string;
  url: string;
  api: APIRequestContext;
}
let fx: Fixture;

function cells(phase: "baseline" | "day14" | "day30") {
  const out: { q: number; tool: string; runs: number; named: number; who: string }[] = [];
  for (let q = 1; q <= 10; q++) {
    TOOLS.forEach((tool, ti) => {
      const k = q + ti;
      const named =
        phase === "baseline"
          ? k % 5 === 0
            ? 1
            : 0
          : phase === "day14"
            ? k % 3 === 0
              ? 2
              : k % 4 === 0
                ? 1
                : 0
            : k % 2 === 0
              ? 2
              : 1;
      const rot = (q * 3 + ti) % COMPETITORS.length;
      const who =
        named >= 3
          ? ""
          : [0, 1, 2].map((j) => COMPETITORS[(rot + j) % COMPETITORS.length]).join("; ");
      out.push({ q, tool, runs: 3, named, who });
    });
  }
  return out;
}

function putFixtureImage(leadId: number): string {
  const key = `leads/${leadId}/${randomUUID()}.png`;
  const r = spawnSync(
    join(apiDir, "node_modules", ".bin", "wrangler"),
    [
      "r2",
      "object",
      "put",
      `named-local-evidence-e2e/${key}`,
      "--file",
      join(import.meta.dirname, "fixtures", "answer-sample.png"),
      "--content-type",
      "image/png",
      "--local",
      "--persist-to",
      state,
    ],
    { cwd: apiDir, encoding: "utf8", env: { ...process.env, CI: "1" } },
  );
  expect(r.status, r.stderr + r.stdout).toBe(0);
  return key;
}

async function seed(): Promise<Fixture> {
  const owner = JSON.parse(readFileSync(join(state, "owner.json"), "utf8")) as {
    email: string;
    password: string;
  };
  const api = await pw.newContext({ baseURL: API, extraHTTPHeaders: { origin: API } });
  const ok = async <T>(
    p: Promise<import("@playwright/test").APIResponse>,
    status = 200,
  ): Promise<T> => {
    const res = await p;
    expect(res.status(), await res.text()).toBe(status);
    return (await res.json()) as T;
  };
  await ok(
    api.post("/api/auth/sign-in/email", { data: { email: owner.email, password: owner.password } }),
  );

  const lead = await ok<{ id: number }>(
    api.post("/api/admin/leads", {
      data: {
        business: "Blue Wave Pools",
        city: "Tampa",
        contact: PRIVATE.contact,
        email: PRIVATE.email,
        phone: PRIVATE.phone,
        website: PRIVATE.website,
        notes: PRIVATE.notes,
        rating: 4.4,
        reviews: 61,
      },
    }),
    201,
  );
  const id = lead.id;
  await ok(
    api.patch(`/api/admin/leads/${id}`, {
      data: {
        plan: "fixwatch",
        amountCents: 54900,
        mgmtCents: 14900,
        paid: true,
        payDate: "2026-12-03",
      },
    }),
  );
  const checks = [
    { kind: "baseline", date: "2026-12-01", gbp: 9, revs: 6, listings: 4, website: 5 },
    { kind: "day14", date: "2026-12-15", gbp: 14, revs: 8, listings: 7, website: 9 },
    { kind: "day30", date: "2026-12-30", gbp: 17, revs: 10, listings: 8, website: 12 },
  ] as const;
  for (const c of checks) {
    await ok(
      api.post(`/api/admin/leads/${id}/checks`, {
        data: { ...c, results: cells(c.kind), notes: PRIVATE.checkNotes },
      }),
      201,
    );
  }
  for (const t of TASKS.slice(0, 6)) {
    await ok(api.put(`/api/admin/leads/${id}/tasks`, { data: { key: t.key, done: true } }));
  }

  const shown = putFixtureImage(id);
  const hidden = putFixtureImage(id);
  const ev1 = await ok<{ id: number }>(
    api.post(`/api/admin/leads/${id}/evidence`, {
      data: { key: shown, q: 1, tool: "chatgpt", caption: "Answer on December 30" },
    }),
    201,
  );
  await ok(api.patch(`/api/admin/evidence/${ev1.id}`, { data: { inReport: true } }));
  await ok(
    api.post(`/api/admin/leads/${id}/evidence`, {
      data: { key: hidden, q: 2, tool: "google", caption: PRIVATE.hiddenCaption },
    }),
    201,
  );

  await ok(
    api.put(`/api/admin/leads/${id}/report/draft`, {
      data: {
        summary:
          "In December we asked four AI tools ten customer questions, three times each. Blue Wave Pools was named in some of those answers. Here is what we found and what we fixed.",
        gaps: [
          "The Google Business Profile listed only two of your services.",
          "The website had no questions-and-answers section.",
          "Your business name was written three different ways across listings.",
        ],
        next: "We will re-check on day 30 and send you the same report with the new numbers.",
      },
    }),
  );
  const pub = await ok<{ token: string; url: string }>(
    api.post(`/api/admin/leads/${id}/report/publish`, { data: {} }),
  );
  return { leadId: id, token: pub.token, url: `/report/${pub.token}/`, api };
}

test.describe.configure({ mode: "serial" });
// Automated runs look like a scanner to the receipt logic (headless), so only the receipt test,
// which sets a browser User-Agent itself, can record a "first opened".
test.use({ userAgent: `${BROWSER_UA} HeadlessChrome/130.0` });
test.beforeAll(async () => {
  fx = await seed();
});
test.afterAll(async () => {
  await fx?.api.dispose();
});

async function open(page: Page, url = fx.url) {
  const res = await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  return res;
}

async function apiJson(token = fx.token) {
  const res = await fx.api.get(`/api/report/${token}`);
  expect(res.status()).toBe(200);
  return { text: await res.text(), json: JSON.parse(await res.text()) as Record<string, any> };
}

test("the report page shows the score, five areas, trend, competitors, evidence, gaps and the honesty note", async ({
  page,
}) => {
  const { json } = await apiJson();
  await open(page);
  await expect(page.getByRole("heading", { level: 1, name: "AI Visibility Report" })).toBeVisible();
  await expect(page.getByText("Blue Wave Pools").first()).toBeVisible();

  // Gauge: accessible name carries the score.
  await expect(
    page.getByRole("img", { name: `AI Visibility Score: ${json.current.total} out of 100` }),
  ).toBeVisible();
  // "Named in X of Y runs" language, straight from the data.
  await expect(page.getByTestId("named-line")).toHaveText(
    `Named in ${json.current.named} of ${json.current.runs} runs (${json.current.share}%)`,
  );
  expect(json.current.runs).toBe(120);
  await expect(page.getByTestId("compare-line")).toContainText(
    `Baseline ${json.baseline.total} \u2192 Day 30 re-check ${json.current.total}`,
  );

  // Five areas with the fixed weights.
  const areas = page.getByRole("region", { name: "Your score by area" }).getByRole("listitem");
  await expect(areas).toHaveCount(5);
  for (const [label, max] of [
    ["Named in AI answers", 40],
    ["Google Business Profile", 20],
    ["Reviews", 15],
    ["Consistent listings", 10],
    ["Website", 15],
  ] as const) {
    await expect(page.getByRole("region", { name: "Your score by area" })).toContainText(
      `${label}`,
    );
    await expect(page.getByRole("region", { name: "Your score by area" })).toContainText(
      `/ ${max}`,
    );
  }

  // Chart + its table fallback list the same three checks.
  const trend = page.getByRole("region", { name: "Baseline, day 14 and day 30" });
  await expect(
    trend.getByRole("img", { name: /Score at baseline, day 14 and day 30/ }),
  ).toBeVisible();
  const trendRows = trend.getByRole("table").getByRole("row");
  await expect(trendRows).toHaveCount(4); // header + 3 checks
  for (const c of json.checks)
    await expect(trend.getByRole("table")).toContainText(`${c.total} / 100`);

  // Competitors: from the tally, at most six, most-named first.
  const comp = page.getByTestId("competitors").locator("tbody tr");
  expect(await comp.count()).toBeLessThanOrEqual(6);
  expect(await comp.count()).toBe(json.competitors.length);
  await expect(comp.first()).toContainText(json.competitors[0].name);

  // Evidence: only the marked screenshot, loaded from a signed URL.
  const shots = page.getByTestId("evidence").getByRole("img");
  await expect(shots).toHaveCount(1);
  expect(await shots.first().getAttribute("src")).toMatch(
    /\/api\/report\/[a-f0-9]{32}\/evidence\/\d+\?exp=\d+&sig=[\w-]{43}$/,
  );
  await expect
    .poll(() => shots.first().evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.getByTestId("evidence")).not.toContainText(PRIVATE.hiddenCaption);

  for (const g of json.gaps) await expect(page.getByText(g)).toBeVisible();
  await expect(
    page.getByRole("region", { name: "What was done" }).getByRole("listitem"),
  ).toHaveCount(6);
  await expect(page.getByTestId("honesty-note")).toContainText(REPORT_HONESTY_NOTE);
  await expect(page.getByTestId("pdf-link")).toHaveAttribute(
    "href",
    new RegExp(`/api/report/${fx.token}/pdf$`),
  );
});

test("responses are private, unindexed, referrer-less and script-free", async ({ page }) => {
  const res = await open(page);
  const h = res?.headers() ?? {};
  expect(res?.status()).toBe(200);
  expect(h["cache-control"]).toBe("private, no-store");
  expect(h["x-robots-tag"]).toContain("noindex");
  expect(h["referrer-policy"]).toBe("no-referrer");
  expect(h["content-security-policy"]).toContain("script-src 'none'");
  expect(await page.locator('meta[name="robots"]').getAttribute("content")).toContain("noindex");
  expect(await page.locator("script").count()).toBe(0);
  expect(await page.locator('link[rel="canonical"], meta[property^="og:"]').count()).toBe(0);
  // Never in the sitemap or robots-allowed.
  const robots = await (await page.request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /report/");
  const sitemap = await (await page.request.get("/sitemap-0.xml")).text();
  expect(sitemap).not.toContain("/report");
  // The API answers the same way.
  const api = await fx.api.get(`/api/report/${fx.token}`);
  expect(api.headers()["cache-control"]).toBe("private, no-store");
});

test("the page raises no console errors or CSP violations", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(String(e)));
  await open(page);
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
});

// Pixel snapshots are only compared locally: the CI runner lays the page out a few hundred px
// differently (the 390px page is 4703 tall there, 4496 here), so they cannot be shared. Every
// structural and accessibility assertion in these tests still runs in CI.
for (const [name, width, height] of [
  ["390", 390, 844],
  ["768", 768, 1024],
  ["1280", 1280, 900],
] as const) {
  test(`visual regression at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await expect(page.getByTestId("evidence").getByRole("img")).toBeVisible();
    await expect
      .poll(() =>
        page
          .locator(".rp-shot img")
          .evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0),
      )
      .toBe(true);
    if (!process.env.CI) {
      await expect(page).toHaveScreenshot(`report-${name}.png`, {
        fullPage: true,
        animations: "disabled",
        // Publish date = today: the only value that changes between runs.
        mask: [page.getByTestId("report-date")],
        maxDiffPixelRatio: 0.002,
      });
    }
  });
}

test("print stylesheet: no buttons, A4 layout, nothing cut off", async ({ page }) => {
  await page.setViewportSize({ width: 794, height: 1123 });
  await open(page);
  await page.emulateMedia({ media: "print" });
  await expect(page.getByTestId("pdf-link")).toBeHidden();
  await expect(page.locator(".skip")).toBeHidden();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  if (!process.env.CI) {
    await expect(page).toHaveScreenshot("report-print-a4.png", {
      fullPage: true,
      animations: "disabled",
      mask: [page.getByTestId("report-date")],
      maxDiffPixelRatio: 0.002,
    });
  }
  // The browser's own PDF of the print view works and keeps the text.
  const pdf = await page.pdf({ format: "A4", printBackground: true });
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
});

async function pdfText(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
  }).promise;
  const parts: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    parts.push(tc.items.map((it) => ("str" in it ? it.str : "")).join("\n"));
  }
  return { text: parts.join("\n"), pages: doc.numPages };
}

test("the PDF opens, is named business-ai-visibility-YYYY-MM-DD.pdf and says what the page says", async ({
  page,
}) => {
  const { json } = await apiJson();
  await open(page);
  const href = (await page.getByTestId("pdf-link").getAttribute("href")) ?? "";
  const res = await page.request.get(href);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("application/pdf");
  expect(res.headers()["content-disposition"]).toBe(
    `attachment; filename="business-ai-visibility-${json.date}.pdf"`,
  );
  expect(res.headers()["cache-control"]).toBe("private, no-store");
  const bytes = await res.body();
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");

  const { text, pages } = await pdfText(bytes);
  expect(pages).toBeGreaterThanOrEqual(1);
  const flat = text.replace(/\s+/g, " ");
  // Same facts as the page, taken from the DOM (not from the API JSON the PDF was built from).
  const named = (await page.getByTestId("named-line").textContent()) ?? "";
  expect(named).not.toBe("");
  expect(flat).toContain(named.trim());
  expect(flat).toContain("AI Visibility Report");
  expect(flat).toContain("Blue Wave Pools");
  expect(flat).toContain(`${json.current.total}`);
  for (const c of json.checks) expect(flat).toContain(`${c.total} / 100`);
  for (const c of json.competitors) expect(flat).toContain(c.name);
  for (const g of json.gaps) expect(flat).toContain(g.split(" ").slice(0, 5).join(" "));
  for (const d of json.done) expect(flat).toContain(d.split(" ").slice(0, 3).join(" "));
  expect(flat).toContain("AI answers change by day");
  expect(flat).toContain("do not guarantee any mention");
  expect(flat).toContain("Answer on December 30");
  // Wrong link -> same 404 as the page.
  expect((await page.request.get(href.replace(fx.token, "0".repeat(32)))).status()).toBe(404);
});

test("privacy: no email, phone, contact, website, note or money in the HTML, the JSON or the PDF", async ({
  page,
}) => {
  const { text: apiText } = await apiJson();
  await open(page);
  const html = await page.content();
  const visible = await page.locator("body").innerText();
  const pdfRes = await page.request.get(`${API}/api/report/${fx.token}/pdf`);
  const pdfBytes = await pdfRes.body();
  const { text: pdfPlain } = await pdfText(pdfBytes);
  const pdfRaw = Buffer.from(pdfBytes).toString("latin1"); // document info (title, author) is readable here

  const needles: string[] = [
    PRIVATE.email,
    PRIVATE.email.split("@")[0] ?? "",
    PRIVATE.phone,
    PRIVATE.phoneDigits,
    "555-0142",
    PRIVATE.contact,
    "Dana",
    "Whitfield",
    PRIVATE.website,
    PRIVATE.notes,
    PRIVATE.checkNotes,
    PRIVATE.hiddenCaption,
    ...PRIVATE.money,
  ];
  for (const [where, blob] of [
    ["html", html],
    ["visible text", visible],
    ["api json", apiText],
    ["pdf text", pdfPlain],
    ["pdf bytes", pdfRaw],
  ] as const) {
    for (const n of needles)
      expect(blob.toLowerCase(), `${where} leaks ${n}`).not.toContain(n.toLowerCase());
    // And nothing that merely looks like contact data (the fixtures above are not the only risk).
    expect(blob.match(EMAIL_RE)?.[0] ?? null, `${where} contains an email-like string`).toBeNull();
    expect(blob.match(PHONE_RE)?.[0] ?? null, `${where} contains a phone-like string`).toBeNull();
  }
  // No storage keys or internal ids either.
  for (const blob of [html, apiText]) {
    expect(blob).not.toMatch(/leads\/\d+\//);
    expect(blob).not.toMatch(/named-local-evidence/);
  }
});

test("receipt: only a person's first open is recorded (scanners and previews are not)", async ({
  browser,
}) => {
  const state = async () => {
    const r = await fx.api.get(`/api/admin/leads/${fx.leadId}/report`);
    return ((await r.json()) as { current: { firstViewedAt: number | null } }).current
      .firstViewedAt;
  };
  expect(await state()).toBeNull();

  // A link previewer fetching the page does not count.
  const bot = await pw.newContext({
    baseURL: "http://localhost:4321",
    userAgent: "Slackbot-LinkExpanding 1.0",
  });
  expect((await bot.get(fx.url)).status()).toBe(200);
  await bot.dispose();
  expect(await state()).toBeNull();

  const person = async (b: Browser) => {
    const ctx = await b.newContext({ userAgent: BROWSER_UA });
    const p = await ctx.newPage();
    await p.goto(fx.url);
    await ctx.close();
  };
  await person(browser);
  const first = await state();
  expect(first).toBeGreaterThan(0);
  await person(browser);
  expect(await state()).toBe(first);
});

test("accessibility: axe finds nothing on the report at phone and desktop widths", async ({
  page,
}) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    const r = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    expect(r.violations, JSON.stringify(r.violations, null, 2)).toEqual([]);
  }
});

test("old ?t= links are forwarded to the path form without leaking the token", async ({ page }) => {
  const res = await page.request.get(`/report/?t=${fx.token}`, { maxRedirects: 0 });
  expect(res.status()).toBe(302);
  expect(res.headers().location).toBe(`/report/${fx.token}/`);
  expect(res.headers()["referrer-policy"]).toBe("no-referrer");
  const bad = await page.request.get("/report/?t=nope", { maxRedirects: 0 });
  expect(bad.status()).toBe(404);
});

test("revocation: rotated, unpublished and unknown links all show the same 'no longer available' page", async ({
  page,
}) => {
  const imgUrl = (await apiJson()).json.evidence[0].url as string;
  expect((await fx.api.get(imgUrl)).status()).toBe(200);

  // Rotate: the old link dies at once (page, JSON, PDF and its signed images); the new one works.
  const rot = await (
    await fx.api.post(`/api/admin/leads/${fx.leadId}/report/rotate-token`, { data: {} })
  ).json();
  const newToken = rot.token as string;
  const oldRes = await open(page);
  expect(oldRes?.status()).toBe(404);
  await expect(
    page.getByRole("heading", { level: 1, name: "This report is no longer available" }),
  ).toBeVisible();
  const goneHtml = await page.content();
  expect((await fx.api.get(imgUrl)).status()).toBe(404);
  expect((await fx.api.get(`/api/report/${fx.token}/pdf`)).status()).toBe(404);
  expect((await open(page, `/report/${newToken}/`))?.status()).toBe(200);

  // An unknown token gives the identical page (no way to tell "revoked" from "never existed").
  const unknown = await open(page, `/report/${"0".repeat(32)}/`);
  expect(unknown?.status()).toBe(404);
  expect(await page.content()).toBe(goneHtml);
  expect(unknown?.headers()["cache-control"]).toBe("private, no-store");
  expect(unknown?.headers()["x-robots-tag"]).toContain("noindex");
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "best-practice"])
    .analyze();
  expect(r.violations, JSON.stringify(r.violations, null, 2)).toEqual([]);
  if (!process.env.CI) {
    await expect(page).toHaveScreenshot("report-gone-390.png", {
      fullPage: true,
      animations: "disabled",
    });
  }

  // Unpublish -> gone; publish again -> back, same token.
  await fx.api.post(`/api/admin/leads/${fx.leadId}/report/unpublish`, { data: {} });
  expect((await open(page, `/report/${newToken}/`))?.status()).toBe(404);
  await fx.api.post(`/api/admin/leads/${fx.leadId}/report/publish`, { data: {} });
  expect((await open(page, `/report/${newToken}/`))?.status()).toBe(200);

  // Malformed token: same page, no API call needed.
  expect((await open(page, "/report/not-a-token/"))?.status()).toBe(404);
  expect(await page.content()).toBe(goneHtml);
});

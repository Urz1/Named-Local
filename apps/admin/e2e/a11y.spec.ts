import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { addLead, signIn } from "./helpers";

/** Fails on any serious or critical WCAG 2.x A/AA violation; prints what and where. */
async function expectNoSeriousViolations(page: Page, label: string) {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  const summary = bad
    .map(
      (v) =>
        `${v.impact} ${v.id}: ${v.help}\n  ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(" "))
          .join("\n  ")}`,
    )
    .join("\n");
  expect(bad, `${label}\n${summary}`).toEqual([]);
}

const TABS = [
  "Overview",
  "Checks",
  "Assisted check",
  "Evidence",
  "Report",
  "Fix pack",
  "Delivery",
  "Scripts & calls",
  "Activity",
];

test.describe.configure({ mode: "serial" });

for (const theme of ["light", "dark"] as const) {
  test.describe(`axe, ${theme} theme`, () => {
    test.use({ colorScheme: theme });

    test("login page", async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("nl.theme", t), theme);
      await page.goto("/login");
      await expect(page.getByRole("heading", { name: "Named Local" })).toBeVisible();
      await expectNoSeriousViolations(page, `login (${theme})`);
    });

    test("every screen and tab", async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("nl.theme", t), theme);
      await signIn(page);
      const id = await addLead(page, {
        business: `A11y Pools ${theme}`,
        city: "Tempe",
        email: "a11y@pools.test",
        phone: "480-555-0100",
      });
      // give the screens some data to render
      const body = {
        kind: "baseline",
        date: "2026-12-20",
        gbp: 8,
        revs: 6,
        listings: 4,
        website: 5,
        results: [
          {
            q: 1,
            tool: "chatgpt",
            runs: 3,
            named: 1,
            who: "Crystal Clear Pools, Blue Wave",
            sources: null,
          },
          { q: 2, tool: "google", runs: 3, named: 0, who: "Blue Wave", sources: null },
        ],
      };
      expect(
        (await page.request.post(`/api/admin/leads/${id}/checks`, { data: body })).ok(),
      ).toBeTruthy();
      await page.request.post(`/api/admin/leads/${id}/calls`, {
        data: { outcome: "left_message", notes: "Left a voicemail", nextFollowUp: "2026-12-20" },
      });

      await page.goto("/dashboard");
      await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
      await expect(page.getByText(`A11y Pools ${theme}`).first()).toBeVisible();
      await expectNoSeriousViolations(page, `dashboard (${theme})`);

      await page.goto("/pipeline");
      await expect(page.getByRole("link", { name: `A11y Pools ${theme}` })).toBeVisible();
      await expectNoSeriousViolations(page, `pipeline table (${theme})`);

      await page.getByRole("checkbox", { name: `Select A11y Pools ${theme}` }).check();
      await expect(page.getByRole("region", { name: "Bulk actions" })).toBeVisible();
      await expectNoSeriousViolations(page, `pipeline bulk bar (${theme})`);
      await page.getByRole("button", { name: "Clear selection" }).click();

      await page.getByRole("button", { name: "Add lead" }).click();
      await expect(page.getByRole("dialog", { name: "Add a lead" })).toBeVisible();
      await expectNoSeriousViolations(page, `quick add dialog (${theme})`);
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
      await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
      await expectNoSeriousViolations(page, `shortcuts dialog (${theme})`);
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Board view" }).click();
      await expect(page.getByRole("region", { name: /Pipeline board/ })).toBeVisible();
      await expectNoSeriousViolations(page, `pipeline board (${theme})`);

      await page.goto(`/leads/${id}`);
      for (const name of TABS) {
        await page.getByRole("tab", { name }).click();
        await expect(page.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
        await page.waitForLoadState("networkidle");
        await expectNoSeriousViolations(page, `lead tab ${name} (${theme})`);
      }

      // The check entry grid itself.
      await page.getByRole("tab", { name: "Checks" }).click();
      await page.getByRole("button", { name: /New day14 check|New day 14 check/i }).click();
      await expect(page.getByRole("grid")).toBeVisible();
      await expectNoSeriousViolations(page, `check grid (${theme})`);

      await page.goto("/settings");
      await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expectNoSeriousViolations(page, `settings (${theme})`);
    });
  });
}

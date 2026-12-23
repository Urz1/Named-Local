import { expect, test } from "@playwright/test";
import { addLead, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

test("an expired session sends you to sign in, with a message", async ({ page, context }) => {
  await signIn(page);
  await context.clearCookies(); // what an expired or revoked session looks like to the browser
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Pipeline" })
    .click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText("Your session ended").first()).toBeVisible();
  await signIn(page); // and signing in again works
});

test("bulk move, bulk delete with undo, and the board", async ({ page }) => {
  await signIn(page);
  await addLead(page, { business: "Bulk One Pools", city: "Mesa" });
  await addLead(page, { business: "Bulk Two Pools", city: "Mesa" });
  await page.goto("/pipeline?q=Bulk");
  await expect(page.getByRole("link", { name: "Bulk One Pools" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Bulk Two Pools" })).toBeVisible();

  await page.getByRole("checkbox", { name: "Select all leads on this page" }).check();
  await page.getByLabel("Move selected leads to stage").selectOption("contacted");
  await expect(page.getByText("Moved 2 to Contacted")).toBeVisible();
  await expect(page.getByRole("row", { name: /Bulk One Pools/ })).toContainText("Contacted");

  // board: change a card's stage with the keyboard-friendly select
  await page.getByRole("button", { name: "Board view" }).click();
  const card = page.getByRole("listitem").filter({ hasText: "Bulk One Pools" });
  await card.getByLabel("Move Bulk One Pools to stage").selectOption("call");
  await expect(
    page
      .getByRole("region", { name: /^Call booked, 1 lead$/ })
      .getByRole("link", { name: "Bulk One Pools" }),
  ).toBeVisible();

  // delete both, then undo
  await page.getByRole("button", { name: "Table view" }).click();
  await page.getByRole("checkbox", { name: "Select all leads on this page" }).check();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Deleted 2 leads")).toBeVisible();
  await expect(page.getByRole("link", { name: "Bulk One Pools" })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("link", { name: "Bulk One Pools" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Bulk Two Pools" })).toBeVisible();
});

test("keyboard shortcuts: / focuses search, n opens quick add", async ({ page }) => {
  await signIn(page);
  await page.goto("/pipeline");
  await expect(page.getByRole("button", { name: "Add lead" })).toBeVisible(); // the lazy route has loaded
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox", { name: "Search" })).toBeFocused();
  await page.getByRole("heading", { name: "Pipeline" }).click();
  await page.keyboard.press("n");
  await expect(page.getByRole("dialog", { name: "Add a lead" })).toBeVisible();
});

test("fix pack: copy stays off until every placeholder is filled and the JSON-LD is valid", async ({
  page,
}) => {
  await signIn(page);
  await addLead(page, { business: "Fix Pack Pools" });
  // New leads default to "other local service"; the pool service list below belongs to the pool trade.
  await page.getByLabel("Kind of business").selectOption("pool");
  await expect(page.getByText("Saved", { exact: false }).first()).toBeVisible();
  await page.getByRole("tab", { name: "Fix pack" }).click();

  const gbp = page
    .locator("section, div")
    .filter({ has: page.getByRole("heading", { name: "Google Business Profile description" }) })
    .last();
  await expect(gbp.getByRole("button", { name: /Copy/ })).toBeDisabled();
  await expect(gbp.getByText(/to fill/)).toBeVisible();
  await expect(page.getByText("Not valid yet")).toBeVisible();

  const facts: Record<string, string> = {
    City: "Phoenix",
    "Phone number": "602-555-0100",
    "Website address": "https://fixpack.example",
    "Street address": "1 Test Way",
    "Opening hours": "Mo-Fr 08:00-17:00",
    "Towns served": "Phoenix and Tempe",
    "Years in business": "12 years",
    "Licence or insurance": "Licensed and insured",
    "Typical price from": "$120",
    "Google review link": "https://g.page/r/test",
  };
  for (const [label, value] of Object.entries(facts))
    await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole("checkbox", { name: "Weekly pool cleaning and maintenance" }).check();

  await expect(page.getByText("Valid LocalBusiness JSON-LD")).toBeVisible();
  await expect(gbp.getByRole("button", { name: /Copy/ })).toBeEnabled();
});

test("call log: log a call with a follow-up due today and see it on the dashboard", async ({
  page,
}) => {
  await signIn(page);
  const id = await addLead(page, {
    business: "Call Log Pools",
    city: "Tempe",
    phone: "480-555-0111",
  });
  await page.getByRole("tab", { name: "Scripts & calls" }).click();
  await page.getByLabel("Outcome").selectOption("left_message");
  await page.getByLabel("Notes").fill("Left a voicemail about the free check");
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  await page.getByLabel("Next follow-up").fill(iso);
  await page.getByRole("button", { name: "Log call" }).click();
  await expect(page.getByText("Call logged")).toBeVisible();
  await expect(
    page.getByRole("list").getByText("Left a voicemail about the free check"),
  ).toBeVisible();

  // merge fields: with no owner details, the script shows visible placeholders
  await expect(page.getByText("[Your name]").first()).toBeVisible();
  await page.getByLabel("Your name").fill("Sam Owner");
  await expect(page.getByText("Sam Owner").first()).toBeVisible();

  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: "Call Log Pools" }).first()).toBeVisible();
  expect(id).toBeGreaterThan(0);
});

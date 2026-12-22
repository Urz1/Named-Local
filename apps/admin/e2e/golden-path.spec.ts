import { expect, test } from "@playwright/test";
import { API, addLead, owner, signIn } from "./helpers";

const PRIVATE = {
  business: "E2E Blue Pools",
  email: "secret-owner@bluepools.test",
  phone: "602-555-0188",
  website: "https://bluepools-private.test",
  note: "PRIVATE-NOTE-do-not-share",
};

test.describe("golden path", () => {
  test("login -> add lead -> baseline check -> publish report -> public link has no contact data", async ({
    page,
    request,
  }) => {
    // --- route guard and login --------------------------------------------------------------
    await page.goto("/pipeline");
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel("Email").fill(owner().email);
    await page.getByLabel("Password").fill("not-the-password-123");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toContainText("Wrong email or password");
    await signIn(page);

    // --- add a lead -------------------------------------------------------------------------
    const leadId = await addLead(page, {
      business: PRIVATE.business,
      city: "Phoenix",
      email: PRIVATE.email,
      phone: PRIVATE.phone,
    });
    await expect(page.getByRole("heading", { name: PRIVATE.business })).toBeVisible();

    // Website, private notes and money are stored on the lead (autosave) but must never reach the client.
    await page.getByLabel("Website", { exact: true }).fill(PRIVATE.website);
    await page.getByLabel(/Notes \(never shown/).fill(PRIVATE.note);
    await page.getByLabel("One-time amount ($)").fill("349");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    // --- baseline check, entered with the keyboard -----------------------------------------
    await page.getByRole("tab", { name: "Checks" }).click();
    await page.getByRole("button", { name: /New baseline check/ }).click();
    const cell = page.getByRole("gridcell").filter({ hasText: "Question 1, ChatGPT" });
    await cell.focus();
    await page.keyboard.press("n"); // run 1 named
    await page.keyboard.press("n"); // run 2 named
    await page.keyboard.press("m"); // run 3 not named
    await expect(
      page.getByRole("gridcell").filter({ hasText: "Question 1, ChatGPT: named in 2 of 3 runs" }),
    ).toBeVisible();
    await page.keyboard.press("ArrowRight"); // Google AI
    await page.keyboard.press("m");
    await page.keyboard.press("m");
    await page.keyboard.press("m");
    await expect(
      page.getByRole("gridcell").filter({ hasText: "Question 1, Google AI: named in 0 of 3 runs" }),
    ).toBeVisible();

    // who was named instead (chips)
    await page.getByLabel(/Who was named instead/).fill("Crystal Clear Pools");
    await page.getByLabel(/Who was named instead/).press("Enter");
    await expect(
      page
        .getByRole("list", { name: "Names recorded for this cell" })
        .getByText("Crystal Clear Pools"),
    ).toBeVisible();

    await page.getByLabel(/Google profile/).fill("10");
    await page.getByLabel(/^Reviews/).fill("5");
    await page.getByLabel(/^Listings/).fill("5");
    await page.getByLabel(/^Website \(0/).fill("5");

    // live score uses the shared scoring: AI = round(40 x 2/6) = 13, plus 25 by hand = 38
    const live = page.getByRole("region", { name: "Live score" });
    await expect(live).toContainText("38");
    await expect(live).toContainText("named 2 of 6 runs");
    await page.getByRole("button", { name: "Save check" }).click();
    await expect(page.getByText("Saved: 38 / 100")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Baseline/ })).toBeVisible();

    // --- report: not published yet means nobody can read it --------------------------------
    await page.getByRole("tab", { name: "Report" }).click();
    await expect(page.getByText("Not published")).toBeVisible();
    await page
      .getByLabel("The short answer")
      .fill(
        "We asked four AI tools ten questions, three times each. They named you in some answers.",
      );
    await page
      .getByLabel(/Top gaps and fixes/)
      .fill("Google profile has no services listed\nWebsite has no FAQ");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    // live preview is the exact client page, with the locked honesty note
    const preview = page.getByRole("article", { name: "Client report preview" });
    await expect(preview).toContainText("38/100");
    await expect(preview).toContainText("Crystal Clear Pools");
    await expect(preview.getByTestId("honesty-note")).toContainText("do not guarantee any mention");
    await expect(page.getByTestId("locked-honesty-note")).toContainText(
      "do not guarantee any mention",
    );

    await page.getByRole("button", { name: "Publish report" }).click();
    await expect(page.getByText(/^Published v\d+/)).toBeVisible();
    const url = (await page.getByTestId("report-url").textContent())?.trim() ?? "";
    expect(url).toMatch(/\/report\/[a-f0-9]{32}\/$/);
    const token = new URL(url).pathname.split("/")[2] ?? "";

    // --- the public link: no contact data, no private notes, no money ----------------------
    // (The public /report/<token>/ page renders exactly this API response; see apps/web/e2e/report.spec.ts.)
    const pub = await request.get(`${API}/api/report/${token}`);
    expect(pub.status()).toBe(200);
    const text = await pub.text();
    const data = JSON.parse(text);
    expect(data.business).toBe(PRIVATE.business);
    expect(data.score.total).toBe(38);
    for (const secret of [
      PRIVATE.email,
      PRIVATE.phone,
      PRIVATE.website,
      PRIVATE.note,
      "bluepools",
      "602",
      "349",
      "email",
      "phone",
      "notes",
      "amount",
      "paid",
    ]) {
      expect(text.toLowerCase(), `public report must not contain "${secret}"`).not.toContain(
        secret.toLowerCase(),
      );
    }
    expect(Object.keys(data).sort()).toEqual(
      [
        "baseline",
        "business",
        "checks",
        "city",
        "competitors",
        "current",
        "date",
        "done",
        "evidence",
        "gaps",
        "next",
        "score",
        "summary",
      ].sort(),
    );

    // Opening the link in a browser tab with no session shows the same thing.
    const anon = await page.context().browser()?.newContext();
    if (!anon) throw new Error("no browser");
    const anonPage = await anon.newPage();
    await anonPage.goto(`${API}/api/report/${token}`);
    await expect(anonPage.locator("body")).toContainText(PRIVATE.business);
    await expect(anonPage.locator("body")).not.toContainText(PRIVATE.email);
    await anon.close();

    // --- unpublish takes the link down -----------------------------------------------------
    await page.getByRole("button", { name: "Unpublish" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Unpublish" }).click();
    await expect(page.getByText("Not published")).toBeVisible();
    expect((await request.get(`${API}/api/report/${token}`)).status()).toBe(404);

    // The lead is still there with its checks; leadId is real.
    expect(leadId).toBeGreaterThan(0);
  });
});

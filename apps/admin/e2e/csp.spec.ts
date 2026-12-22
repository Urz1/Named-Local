import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { addLead, signIn } from "./helpers";

// The CSP shipped in public/_headers is applied to every response from the admin origin here, so
// the production bundle runs under the production policy. Any violation fails the test.
const csp = /Content-Security-Policy: (.+)/.exec(
  readFileSync(join(import.meta.dirname, "..", "public", "_headers"), "utf8"),
)?.[1];

test("the admin app runs under its content security policy with no violations", async ({
  page,
  baseURL,
}) => {
  expect(csp).toBeTruthy();
  await page.route(`${baseURL}/**`, async (route) => {
    const res = await route.fetch();
    await route.fulfill({
      response: res,
      headers: { ...res.headers(), "content-security-policy": csp ?? "" },
    });
  });
  const violations: string[] = [];
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __csp: string[] }).__csp = [
        ...((window as unknown as { __csp?: string[] }).__csp ?? []),
        `${e.violatedDirective} ${e.blockedURI}`,
      ];
    });
  });
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });

  await signIn(page);
  const id = await addLead(page, { business: "CSP Pools", city: "Mesa", email: "csp@pools.test" });
  for (const tab of ["checks", "report", "fixpack", "scripts"]) {
    await page.goto(`/leads/${id}?tab=${tab}`);
    await page.waitForLoadState("networkidle");
  }
  await page.goto("/pipeline?view=board");
  await page.waitForLoadState("networkidle");
  await page.goto("/settings");
  await page.waitForLoadState("networkidle");
  violations.push(
    ...((await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp)) ?? []),
  );

  expect(violations).toEqual([]);
  expect(errors.filter((e) => /content security policy|refused to/i.test(e))).toEqual([]);
});

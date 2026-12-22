import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";

export const API = `http://localhost:${process.env.E2E_API_PORT ?? "8790"}`;

export function owner(): { email: string; password: string } {
  return JSON.parse(readFileSync(join(import.meta.dirname, ".state", "owner.json"), "utf8"));
}

export async function signIn(page: Page): Promise<void> {
  const o = owner();
  await page.goto("/login");
  await page.getByLabel("Email").fill(o.email);
  await page.getByLabel("Password").fill(o.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

/** Creates a lead through the real UI and returns its id. */
export async function addLead(
  page: Page,
  v: { business: string; city?: string; email?: string; phone?: string },
): Promise<number> {
  await page.goto("/pipeline");
  await page.getByRole("button", { name: "Add lead" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a lead" });
  await dialog.getByLabel("Business name").fill(v.business);
  if (v.city) await dialog.getByLabel("City").fill(v.city);
  if (v.email) await dialog.getByLabel("Email").fill(v.email);
  if (v.phone) await dialog.getByLabel("Phone").fill(v.phone);
  await dialog.getByRole("button", { name: "Add lead" }).click();
  await expect(page.getByText(`Added ${v.business}`)).toBeVisible();
  await page.getByRole("link", { name: v.business }).first().click();
  await expect(page).toHaveURL(/\/leads\/(\d+)/);
  return Number(/\/leads\/(\d+)/.exec(page.url())?.[1]);
}

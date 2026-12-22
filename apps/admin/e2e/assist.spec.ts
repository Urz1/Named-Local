import { execFileSync } from "node:child_process";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { addLead, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const apiDir = join(import.meta.dirname, "..", "..", "api");
const state = join(import.meta.dirname, ".state");

/** Test-only: puts a finished assisted job (3 answered runs) into the throwaway local D1. */
function seedAssist(leadId: number) {
  const run = (n: number, named: 1 | 0 | "NULL", interp: string, answer: string) =>
    `(${leadId}, (select max(id) from assist_jobs), 1, 'chatgpt', ${n}, 'Who is the best pool service company in Phoenix?', 'ok', 'openai', 'fixture-chat', 'fixture-2026', '${answer}', '["https://www.example.test/a"]', '{}', '${interp}', ${named}, 500, '2026-01-15', 1, 1)`;
  const sql = [
    `insert into assist_jobs (lead_id, kind, status, estimate_micros, created_at, updated_at) values (${leadId}, 'baseline', 'done', 9000, 1, 1)`,
    `insert into assist_runs (lead_id, job_id, q, tool, run, question, status, provider, model, model_version, raw_answer, citations, parsed, interpretation, suggested_named, cost_micros, spent_day, created_at, started_at) values ${[
      run(
        1,
        1,
        '{"ownPosition":2,"matchedName":"Seed Pools","ambiguous":[],"competitors":["Aqua Co"],"citesWebsite":false}',
        "Try Aqua Co or Seed Pools.",
      ),
      run(
        2,
        0,
        '{"ownPosition":null,"matchedName":null,"ambiguous":[],"competitors":["Aqua Co","Zed Pools"],"citesWebsite":false}',
        "Call Aqua Co or Zed Pools.",
      ),
      run(
        3,
        "NULL",
        '{"ownPosition":null,"matchedName":null,"ambiguous":[{"name":"Seed Pool Service","position":1,"score":1}],"competitors":[],"citesWebsite":false}',
        "I would call Seed Pool Service.",
      ),
    ].join(", ")}`,
  ].join("; ");
  execFileSync(
    join(apiDir, "node_modules", ".bin", "wrangler"),
    ["d1", "execute", "DB", "--local", "--env", "e2e", "--persist-to", state, "--command", sql],
    { cwd: apiDir, stdio: "pipe", env: { ...process.env, CI: "1" } },
  );
}

test("dry run shows the plan and cost, sends nothing, and says what is missing", async ({
  page,
}) => {
  await signIn(page);
  const id = await addLead(page, { business: "Assist Dry Pools", city: "Phoenix" });
  const providerCalls: string[] = [];
  page.on("request", (r) => {
    if (/openai|googleapis|perplexity/.test(r.url())) providerCalls.push(r.url());
  });
  await page.goto(`/leads/${id}?tab=assist`);
  await expect(page.getByRole("heading", { name: "Assisted check", exact: true })).toBeVisible();
  await expect(page.getByText(/can differ from what the consumer apps show/).first()).toBeVisible();
  await expect(page.getByText("Dry run only: nothing is sent")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start assisted check" })).toBeDisabled();

  await page.getByRole("button", { name: "Dry run: show plan and cost" }).click();
  await expect(page.getByText(/90 runs \(/)).toBeVisible();
  await expect(page.getByText(/at most \$/)).toBeVisible();
  await expect(page.getByText(/Live calls are switched off/)).toBeVisible();
  await expect(page.getByText(/Missing Worker variables: .*ASSIST_MODEL_PARSER/)).toBeVisible();
  expect(providerCalls).toEqual([]);

  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
});

test("review with the keyboard: confirm an ambiguous name, then add only verified answers to a check", async ({
  page,
}) => {
  await signIn(page);
  const id = await addLead(page, { business: "Seed Pools", city: "Phoenix" });
  seedAssist(id);
  await page.goto(`/leads/${id}?tab=assist`);

  await expect(page.getByText("Source: API.").first()).toBeVisible();
  await expect(page.getByText("0 verified · 3 to review (1 need a yes/no)")).toBeVisible();
  const dot = (run: number, text: RegExp) =>
    page.getByRole("button", {
      name: new RegExp(`Question 1, chatgpt, run ${run}: ${text.source}`),
    });
  await expect(dot(3, /similar name: you decide/)).toBeVisible();

  const review = page.getByRole("region", { name: /Review assisted answers/ });
  await review.focus();
  await page.keyboard.press("Enter"); // run 1: parsed "named" -> verified as parsed
  await expect(dot(1, /verified: named/)).toBeVisible();
  await page.keyboard.press("n"); // run 2: owner says not named
  await expect(dot(2, /verified: not named/)).toBeVisible();

  // run 3 names a similar business: Enter must NOT verify it
  await page.keyboard.press("Enter");
  await expect(page.getByText(/names a similar business/)).toBeVisible();
  await expect(dot(3, /similar name: you decide/)).toBeVisible();
  await page.keyboard.press("y"); // it IS the client
  await expect(dot(3, /verified: named/)).toBeVisible();
  await expect(page.getByText("3 verified · 0 to review")).toBeVisible();

  await page.getByLabel("Add to").selectOption("new");
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(
    page.getByText(/Would write 1 cells from 3 verified runs; 0 runs are not counted/),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Apply 1 cells/ }).click();
  await expect(page.getByText(/Verified answers added to the check/)).toBeVisible();

  await page.getByRole("tab", { name: "Checks" }).click();
  await expect(page.getByText("Named in 2 of 3 runs (67%)")).toBeVisible();
});

import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { isoDateSchema } from "@named-local/core";
import { addAdSpend, deleteAdSpend, marketingOverview } from "@named-local/db";
import type { AppEnv } from "../../env";
import { record } from "../../lib/audit";
import { adminProblems } from "../../lib/problem";
import { json, jsonBody, notFound, SESSION_SECURITY } from "./shared";

const spendRow = z.object({
  id: z.number().int(),
  date: isoDateSchema,
  channel: z.string(),
  campaign: z.string().nullable(),
  cents: z.number().int(),
  note: z.string().nullable(),
});

const kind = z.enum(["stale_check", "upsell_watch", "referral_ask", "review_ask", "win_back"]);
const nullableInt = z.number().int().nullable();

const overviewSchema = z.object({
  windowDays: z.number().int(),
  totals: z.object({
    leads: z.number().int(),
    won: z.number().int(),
    revenueCents: z.number().int(),
    spendCents: z.number().int(),
    cplCents: nullableInt,
    cacCents: nullableInt,
    conversionPct: z.number().nullable(),
    mrrCents: z.number().int(),
  }),
  channels: z.array(
    z.object({
      channel: z.string(),
      leads: z.number().int(),
      checked: z.number().int(),
      won: z.number().int(),
      revenueCents: z.number().int(),
      spendCents: z.number().int(),
      cplCents: nullableInt,
      cacCents: nullableInt,
    }),
  ),
  campaigns: z.array(
    z.object({
      campaign: z.string(),
      source: z.string(),
      leads: z.number().int(),
      won: z.number().int(),
      revenueCents: z.number().int(),
    }),
  ),
  spend: z.array(spendRow),
  retention: z.array(
    z.object({
      leadId: z.number().int(),
      business: z.string(),
      city: z.string().nullable(),
      email: z.string().nullable(),
      kind,
      detail: z.string(),
      optedOut: z.boolean(),
    }),
  ),
});

const spendInput = z.object({
  date: isoDateSchema,
  channel: z.string().trim().min(1).max(40),
  campaign: z
    .string()
    .trim()
    .max(100)
    .nullish()
    .transform((v) => (v ? v : null)),
  /** Dollars would invite float bugs; the admin sends integer cents. */
  cents: z.number().int().min(0).max(100_000_000),
  note: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((v) => (v ? v : null)),
});

export function marketingRoutes(hook: ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]) {
  const r = new OpenAPIHono<AppEnv>(hook);
  const base = { tags: ["admin"], security: SESSION_SECURITY };

  r.openapi(
    createRoute({
      ...base,
      method: "get",
      path: "/marketing",
      summary:
        "Acquisition by channel and campaign, ad spend, cost per lead/customer, retention to-dos",
      request: { query: z.object({ days: z.coerce.number().int().min(7).max(365).default(30) }) },
      responses: { 200: json(overviewSchema), ...adminProblems },
    }),
    async (c) => {
      const { days } = c.req.valid("query");
      return c.json(await marketingOverview(c.get("db"), Date.now(), days), 200);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "post",
      path: "/marketing/spend",
      summary: "Record ad spend",
      request: { body: jsonBody(spendInput) },
      responses: { 201: json(spendRow, "Created"), ...adminProblems },
    }),
    async (c) => {
      const row = await addAdSpend(c.get("db"), c.req.valid("json"), Date.now());
      await record(c, "marketing.spend.add", "ad_spend", row.id, { channel: row.channel });
      return c.json(row, 201);
    },
  );

  r.openapi(
    createRoute({
      ...base,
      method: "delete",
      path: "/marketing/spend/{id}",
      summary: "Delete an ad spend entry",
      request: { params: z.object({ id: z.coerce.number().int().positive() }) },
      responses: { 200: json(z.object({ ok: z.literal(true) })), ...adminProblems },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      if (!(await deleteAdSpend(c.get("db"), id))) notFound("Spend entry");
      await record(c, "marketing.spend.delete", "ad_spend", id);
      return c.json({ ok: true as const }, 200);
    },
  );

  return r;
}

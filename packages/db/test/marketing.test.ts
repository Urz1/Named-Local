import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addAdSpend, deleteAdSpend, marketingOverview } from "../src/marketing";
import type { Db } from "../src/repo";
import { createLead, updateLead } from "../src/repo";
import { freshDb } from "./helpers";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 22, 12);
let db: Db;
let close: () => Promise<void>;

beforeAll(async () => {
  ({ db, close } = await freshDb());
});
afterAll(async () => close());

const base = {
  contact: null,
  email: null,
  phone: null,
  website: null,
  city: "Phoenix",
  rating: null,
  reviews: null,
  notes: null,
};

describe("marketingOverview", () => {
  it("attributes leads and customers to channels and computes cost per lead / customer", async () => {
    const a = await createLead(
      db,
      {
        ...base,
        business: "Alpha Pools",
        source: "google",
        utmSource: "google",
        utmCampaign: "pool-repair",
      },
      NOW - 2 * DAY,
    );
    await createLead(
      db,
      {
        ...base,
        business: "Beta Pools",
        source: "google",
        utmSource: "google",
        utmCampaign: "pool-repair",
      },
      NOW - 3 * DAY,
    );
    await createLead(db, { ...base, business: "Gamma Pools", source: "web" }, NOW - DAY);
    await updateLead(
      db,
      a.id,
      { status: "won", plan: "fix", amountCents: 34900, paid: true, payDate: "2026-12-20" },
      NOW - DAY,
    );
    await addAdSpend(
      db,
      { date: "2026-12-20", channel: "Google", campaign: "pool-repair", cents: 20000, note: null },
      NOW,
    );

    const m = await marketingOverview(db, NOW, 30);
    const g = m.channels.find((c) => c.channel === "google");
    expect(g).toMatchObject({
      leads: 2,
      won: 1,
      revenueCents: 34900,
      spendCents: 20000,
      cplCents: 10000,
      cacCents: 20000,
    });
    expect(m.channels.find((c) => c.channel === "web")?.leads).toBe(1);
    expect(m.campaigns[0]).toMatchObject({ campaign: "pool-repair", leads: 2, won: 1 });
    expect(m.totals).toMatchObject({
      leads: 3,
      won: 1,
      spendCents: 20000,
      cplCents: 6667,
      cacCents: 20000,
    });
  });

  it("lists retention nudges only on the right day and removes spend", async () => {
    const m0 = await marketingOverview(db, NOW + 20 * DAY, 30);
    // Alpha paid 2026-12-20; 20 days later it is day 20: review ask yes, referral (30+) not yet.
    expect(m0.retention.some((r) => r.business === "Alpha Pools" && r.kind === "review_ask")).toBe(
      true,
    );
    expect(m0.retention.some((r) => r.kind === "referral_ask")).toBe(false);
    const m1 = await marketingOverview(db, NOW + 35 * DAY, 30);
    expect(
      m1.retention.some((r) => r.business === "Alpha Pools" && r.kind === "referral_ask"),
    ).toBe(true);
    expect(
      m1.retention.some((r) => r.business === "Alpha Pools" && r.kind === "upsell_watch"),
    ).toBe(true);

    const [row] = (await marketingOverview(db, NOW, 30)).spend;
    expect(row).toBeDefined();
    expect(await deleteAdSpend(db, row?.id ?? 0)).toBe(true);
    expect(await deleteAdSpend(db, row?.id ?? 0)).toBe(false);
  });
});

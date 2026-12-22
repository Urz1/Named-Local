/**
 * Marketing read models: where leads come from, what each channel costs, and who to talk to
 * next to keep customers (retention). Money is integer cents. Dates are YYYY-MM-DD (UTC).
 */
import { daysBetween, toIsoDate } from "@named-local/core";
import { and, desc, eq, gte, isNull } from "drizzle-orm";
import type { Db } from "./repo";
import { adSpend, checks, leads } from "./schema";

const DAY_MS = 86_400_000;

export interface ChannelRow {
  channel: string;
  leads: number;
  checked: number;
  won: number;
  revenueCents: number;
  spendCents: number;
  /** null when there is no spend or no leads to divide by. */
  cplCents: number | null;
  cacCents: number | null;
}

export interface CampaignRow {
  campaign: string;
  source: string;
  leads: number;
  won: number;
  revenueCents: number;
}

export type RetentionKind =
  "stale_check" | "upsell_watch" | "referral_ask" | "review_ask" | "win_back";

export interface RetentionItem {
  leadId: number;
  business: string;
  city: string | null;
  email: string | null;
  kind: RetentionKind;
  detail: string;
  /** Marketing email opt-out: still shown (a call is fine), but never queue a bulk email. */
  optedOut: boolean;
}

export interface AdSpendRow {
  id: number;
  date: string;
  channel: string;
  campaign: string | null;
  cents: number;
  note: string | null;
}

export interface MarketingOverview {
  windowDays: number;
  totals: {
    leads: number;
    won: number;
    revenueCents: number;
    spendCents: number;
    cplCents: number | null;
    cacCents: number | null;
    conversionPct: number | null;
    /** Recurring monthly revenue from Watch clients, for context next to CAC. */
    mrrCents: number;
  };
  channels: ChannelRow[];
  campaigns: CampaignRow[];
  spend: AdSpendRow[];
  retention: RetentionItem[];
}

const div = (a: number, b: number): number | null => (b > 0 ? Math.round(a / b) : null);

export async function marketingOverview(
  db: Db,
  nowMs: number,
  windowDays = 30,
): Promise<MarketingOverview> {
  const today = toIsoDate(nowMs);
  const since = nowMs - windowDays * DAY_MS;
  const sinceDate = toIsoDate(since);

  const [rows, spendRows, lastChecks] = await db.batch([
    db
      .select()
      .from(leads)
      .where(and(isNull(leads.deletedAt), eq(leads.isDemo, false))),
    db
      .select()
      .from(adSpend)
      .where(gte(adSpend.date, sinceDate))
      .orderBy(desc(adSpend.date), desc(adSpend.id)),
    db.select({ leadId: checks.leadId, date: checks.date }).from(checks).orderBy(desc(checks.id)),
  ]);

  const lastCheck = new Map<number, string>();
  for (const c of lastChecks) if (!lastCheck.has(c.leadId)) lastCheck.set(c.leadId, c.date);

  const recent = rows.filter((l) => l.createdAt >= since);
  const channelKey = (l: (typeof rows)[number]) => l.utmSource ?? l.source;

  const chan = new Map<string, ChannelRow>();
  const get = (k: string): ChannelRow => {
    let r = chan.get(k);
    if (!r) {
      r = {
        channel: k,
        leads: 0,
        checked: 0,
        won: 0,
        revenueCents: 0,
        spendCents: 0,
        cplCents: null,
        cacCents: null,
      };
      chan.set(k, r);
    }
    return r;
  };
  for (const l of recent) {
    const r = get(channelKey(l));
    r.leads += 1;
    if (l.status !== "new") r.checked += 1;
    if (l.status === "won") {
      r.won += 1;
      if (l.paid) r.revenueCents += l.amountCents;
    }
  }
  for (const s of spendRows) get(s.channel.toLowerCase()).spendCents += s.cents;
  const channels = [...chan.values()]
    .map((r) => ({
      ...r,
      cplCents: div(r.spendCents, r.leads),
      cacCents: div(r.spendCents, r.won),
    }))
    .sort((a, b) => b.leads - a.leads || b.spendCents - a.spendCents);

  const camp = new Map<string, CampaignRow>();
  for (const l of recent) {
    if (!l.utmCampaign) continue;
    const key = `${l.utmSource ?? "?"}|${l.utmCampaign}`;
    const r = camp.get(key) ?? {
      campaign: l.utmCampaign,
      source: l.utmSource ?? "?",
      leads: 0,
      won: 0,
      revenueCents: 0,
    };
    r.leads += 1;
    if (l.status === "won") {
      r.won += 1;
      if (l.paid) r.revenueCents += l.amountCents;
    }
    camp.set(key, r);
  }

  const spendCents = spendRows.reduce((n, s) => n + s.cents, 0);
  const won = recent.filter((l) => l.status === "won").length;
  const revenueCents = recent.reduce(
    (n, l) => n + (l.status === "won" && l.paid ? l.amountCents : 0),
    0,
  );
  const mrrCents = rows.reduce((n, l) => n + (l.paid ? l.mgmtCents : 0), 0);

  // ---- retention
  const retention: RetentionItem[] = [];
  const push = (l: (typeof rows)[number], kind: RetentionKind, detail: string) =>
    retention.push({
      leadId: l.id,
      business: l.business,
      city: l.city,
      email: l.email,
      kind,
      detail,
      optedOut: l.marketingOptOut,
    });
  for (const l of rows) {
    if (l.status === "won" && l.paid) {
      const since0 = l.payDate ?? toIsoDate(l.createdAt);
      const age = daysBetween(since0, today);
      const last = lastCheck.get(l.id);
      const sinceCheck = last ? daysBetween(last, today) : null;
      if (l.mgmtCents > 0 && (sinceCheck === null || sinceCheck > 35))
        push(
          l,
          "stale_check",
          sinceCheck === null
            ? "Watch client, no check on record"
            : `Watch client, last check ${sinceCheck} days ago. Re-check before they notice.`,
        );
      if (l.mgmtCents === 0 && age >= 30 && age <= 120)
        push(
          l,
          "upsell_watch",
          `Paid ${age} days ago, not on the monthly Watch plan. Offer it with their latest score.`,
        );
      if (age >= 30 && age <= 60)
        push(l, "referral_ask", `Day ${age}: ask for one introduction to another pool company.`);
      if (age >= 14 && age <= 45)
        push(
          l,
          "review_ask",
          `Day ${age}: ask for a Google review and written permission for the before/after.`,
        );
    } else if (l.status === "lost") {
      const idle = daysBetween(toIsoDate(l.updatedAt), today);
      if (idle >= 30 && idle <= 180)
        push(l, "win_back", `Lost ${idle} days ago. Send one fresh check result, no discount.`);
    }
  }
  const order: Record<RetentionKind, number> = {
    stale_check: 0,
    upsell_watch: 1,
    review_ask: 2,
    referral_ask: 3,
    win_back: 4,
  };
  retention.sort((a, b) => order[a.kind] - order[b.kind] || a.business.localeCompare(b.business));

  return {
    windowDays,
    totals: {
      leads: recent.length,
      won,
      revenueCents,
      spendCents,
      cplCents: div(spendCents, recent.length),
      cacCents: div(spendCents, won),
      conversionPct: recent.length ? Math.round((won / recent.length) * 1000) / 10 : null,
      mrrCents,
    },
    channels,
    campaigns: [...camp.values()].sort((a, b) => b.leads - a.leads).slice(0, 50),
    spend: spendRows.slice(0, 100).map(({ id, date, channel, campaign, cents, note }) => ({
      id,
      date,
      channel,
      campaign,
      cents,
      note,
    })),
    retention,
  };
}

export async function addAdSpend(
  db: Db,
  input: {
    date: string;
    channel: string;
    campaign: string | null;
    cents: number;
    note: string | null;
  },
  at: number,
): Promise<AdSpendRow> {
  const [row] = await db
    .insert(adSpend)
    .values({ ...input, channel: input.channel.toLowerCase(), createdAt: at })
    .returning();
  if (!row) throw new Error("insert returned no row");
  const { id, date, channel, campaign, cents, note } = row;
  return { id, date, channel, campaign, cents, note };
}

export async function deleteAdSpend(db: Db, id: number): Promise<boolean> {
  const rows = await db.delete(adSpend).where(eq(adSpend.id, id)).returning({ id: adSpend.id });
  return rows.length > 0;
}

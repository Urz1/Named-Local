import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorPanel } from "@/components/ErrorBoundary";
import { Button } from "@/components/ui/button";
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Skeleton,
} from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { client, errorMessage, ok } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { marketingQuery } from "@/lib/queries";
import type { Marketing } from "@/lib/types";

const money = (c: number | null) => (c === null ? "–" : formatMoney(c));

const KIND_LABEL: Record<Marketing["retention"][number]["kind"], string> = {
  stale_check: "Re-check due",
  upsell_watch: "Offer Watch plan",
  review_ask: "Ask for a review",
  referral_ask: "Ask for an intro",
  win_back: "Win back",
};

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
        {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  );
}

function SpendForm({ days }: { days: number }) {
  const qc = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [channel, setChannel] = useState("google");
  const [campaign, setCampaign] = useState("");
  const [dollars, setDollars] = useState("");
  const add = useMutation({
    mutationFn: () =>
      ok(
        client.POST("/api/admin/marketing/spend", {
          body: {
            date,
            channel,
            campaign: campaign || null,
            cents: Math.round(Number(dollars) * 100),
            note: null,
          },
        }),
      ),
    onSuccess: () => {
      setDollars("");
      void qc.invalidateQueries({ queryKey: ["marketing"] });
      toast.success("Spend recorded");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const valid = Number(dollars) > 0 && channel.trim() !== "";
  return (
    <form
      className="grid gap-3 sm:grid-cols-5 sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) add.mutate();
      }}
    >
      <Field id="sp-date" label="Date">
        <Input id="sp-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field id="sp-channel" label="Channel" hint="Match utm_source: google, meta, tiktok…">
        <Input id="sp-channel" value={channel} onChange={(e) => setChannel(e.target.value)} />
      </Field>
      <Field id="sp-campaign" label="Campaign (optional)">
        <Input id="sp-campaign" value={campaign} onChange={(e) => setCampaign(e.target.value)} />
      </Field>
      <Field id="sp-amount" label="Amount (USD)">
        <Input
          id="sp-amount"
          inputMode="decimal"
          value={dollars}
          onChange={(e) => setDollars(e.target.value)}
        />
      </Field>
      <Button type="submit" disabled={!valid || add.isPending}>
        Add spend
      </Button>
      <span className="sr-only">Window {days} days</span>
    </form>
  );
}

export function MarketingPage() {
  const [days, setDays] = useState(30);
  const q = useQuery(marketingQuery(days));
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: (id: number) =>
      ok(client.DELETE("/api/admin/marketing/spend/{id}", { params: { path: { id } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["marketing"] }),
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError) return <ErrorPanel error={q.error} />;
  const m = q.data;
  const t = m.totals;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Marketing and retention</h1>
        <div className="w-40">
          <label className="sr-only" htmlFor="window">
            Time window
          </label>
          <Select id="window" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={365}>Last 12 months</option>
          </Select>
        </div>
      </div>

      <section aria-label="Totals" className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="New leads"
          value={String(t.leads)}
          hint={t.conversionPct === null ? undefined : `${t.conversionPct}% became customers`}
        />
        <Stat label="Ad spend" value={money(t.spendCents)} />
        <Stat label="Cost per lead" value={money(t.cplCents)} />
        <Stat
          label="Cost per customer"
          value={money(t.cacCents)}
          hint={`Revenue in window ${money(t.revenueCents)}`}
        />
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Where leads come from</CardTitle>
        </CardHeader>
        <CardContent>
          {m.channels.length === 0 ? (
            <EmptyState title="No leads in this window yet">
              Put <code>?utm_source=google&amp;utm_medium=cpc&amp;utm_campaign=pool-repair</code> on
              every ad link and each lead is labelled automatically.
            </EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Channel</th>
                    <th className="pr-4 font-medium">Leads</th>
                    <th className="pr-4 font-medium">Customers</th>
                    <th className="pr-4 font-medium">Spend</th>
                    <th className="pr-4 font-medium">Cost/lead</th>
                    <th className="pr-4 font-medium">Cost/customer</th>
                    <th className="font-medium">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {m.channels.map((c) => (
                    <tr key={c.channel} className="border-t border-border tabular-nums">
                      <td className="py-2 pr-4 font-medium">{c.channel}</td>
                      <td className="pr-4">{c.leads}</td>
                      <td className="pr-4">{c.won}</td>
                      <td className="pr-4">{money(c.spendCents)}</td>
                      <td className="pr-4">{money(c.cplCents)}</td>
                      <td className="pr-4">{money(c.cacCents)}</td>
                      <td>{money(c.revenueCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {m.campaigns.length > 0 ? (
            <div className="mt-6 overflow-x-auto">
              <h2 className="mb-2 text-sm font-semibold">Campaigns</h2>
              <table className="w-full text-left text-sm">
                <tbody>
                  {m.campaigns.map((c) => (
                    <tr
                      key={`${c.source}|${c.campaign}`}
                      className="border-t border-border tabular-nums"
                    >
                      <td className="py-2 pr-4">{c.campaign}</td>
                      <td className="pr-4 text-muted-foreground">{c.source}</td>
                      <td className="pr-4">{c.leads} leads</td>
                      <td className="pr-4">{c.won} won</td>
                      <td>{money(c.revenueCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ad spend</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <SpendForm days={days} />
          {m.spend.length === 0 ? (
            <p className="text-sm text-muted-foreground">No spend recorded in this window.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {m.spend.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    {s.date} · <strong>{s.channel}</strong>
                    {s.campaign ? ` · ${s.campaign}` : ""}
                  </span>
                  <span className="flex items-center gap-3 tabular-nums">
                    {money(s.cents)}
                    <Button variant="ghost" size="sm" onClick={() => del.mutate(s.id)}>
                      Delete
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Retention: who to talk to next</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-sm text-muted-foreground">
            Monthly recurring revenue now: <strong>{money(t.mrrCents)}</strong>. Keeping a Watch
            client is cheaper than finding a new one.
          </p>
          {m.retention.length === 0 ? (
            <EmptyState title="Nobody needs a nudge today">
              Customers and lost leads show up here on the right day (re-check, review,
              introduction, Watch plan, win-back).
            </EmptyState>
          ) : (
            <ul className="divide-y divide-border">
              {m.retention.map((r) => (
                <li
                  key={`${r.leadId}-${r.kind}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                >
                  <div className="flex flex-col gap-0.5">
                    <Link
                      to="/leads/$leadId"
                      params={{ leadId: String(r.leadId) }}
                      className="font-medium hover:underline"
                    >
                      {r.business}
                      {r.city ? `, ${r.city}` : ""}
                    </Link>
                    <span className="text-muted-foreground">{r.detail}</span>
                  </div>
                  <span className="flex items-center gap-2">
                    {r.optedOut ? <Badge>No marketing email</Badge> : null}
                    <Badge>{KIND_LABEL[r.kind]}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

import { CALL_OUTCOME_LABEL, TASK_COUNT } from "@named-local/core";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ErrorPanel } from "@/components/ErrorBoundary";
import { STATUS_LABEL, STATUS_ORDER, StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Progress,
  Skeleton,
} from "@/components/ui/card";
import { formatCalendarDate, formatMoney, plural } from "@/lib/format";
import { dashboardQuery } from "@/lib/queries";
import type { Dashboard } from "@/lib/types";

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

function DashboardSkeleton() {
  return (
    <div role="status" aria-busy="true" className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      <span className="sr-only">Loading dashboard</span>
      {Array.from({ length: 8 }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
        <Skeleton key={i} className="h-28" />
      ))}
    </div>
  );
}

function Funnel({ stages }: { stages: Dashboard["stages"] }) {
  const max = Math.max(1, ...STATUS_ORDER.map((s) => stages[s] ?? 0));
  return (
    <ul className="flex flex-col gap-2" aria-label="Leads by stage">
      {STATUS_ORDER.map((s) => {
        const n = stages[s] ?? 0;
        return (
          <li key={s} className="grid grid-cols-[6.5rem_1fr_2rem] items-center gap-2 text-sm">
            <Link to="/pipeline" search={{ status: s }} className="hover:underline">
              {STATUS_LABEL[s]}
            </Link>
            <div className="h-3 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div className="h-full bg-primary" style={{ width: `${(100 * n) / max}%` }} />
            </div>
            <span className="text-right tabular-nums">{n}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function DashboardPage() {
  const q = useQuery(dashboardQuery);
  if (q.isPending) return <DashboardSkeleton />;
  if (q.isError) return <ErrorPanel error={q.error} reset={() => void q.refetch()} />;
  const d = q.data;
  const today = d.dueCalls.filter((c) => !c.overdue);
  const overdue = d.dueCalls.filter((c) => c.overdue);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <Button asChild variant="secondary" size="sm">
          <Link to="/pipeline">Open pipeline</Link>
        </Button>
      </div>

      <section aria-label="Key numbers" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Collected"
          value={formatMoney(d.revenue.collectedCents)}
          hint={`${d.revenue.paidClients.length} paid ${d.revenue.paidClients.length === 1 ? "client" : "clients"}`}
        />
        <Stat
          label="Monthly recurring (MRR)"
          value={formatMoney(d.revenue.mrrCents)}
          hint={`${plural(d.numbers.watchClients, "Watch client")}`}
        />
        <Stat label="Invoiced, not paid" value={formatMoney(d.revenue.invoicedCents)} />
        <Stat
          label="Calls booked"
          value={String(d.numbers.callsBooked)}
          hint={`${d.numbers.won} won, ${d.numbers.lost} lost`}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Pipeline funnel</CardTitle>
          </CardHeader>
          <CardContent>
            {d.numbers.totalLeads === 0 ? (
              <EmptyState
                title="No leads yet"
                action={
                  <Button asChild>
                    <Link to="/pipeline">Add your first lead</Link>
                  </Button>
                }
              >
                Leads from the website form appear here. You can also add one by hand.
              </EmptyState>
            ) : (
              <Funnel stages={d.stages} />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Calls today</CardTitle>
          </CardHeader>
          <CardContent>
            {d.dueCalls.length === 0 ? (
              <EmptyState title="No calls due">
                Log a call on a lead with a next follow-up date and it shows up here on that day.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-border">
                {[...overdue, ...today].map((c) => (
                  <li
                    key={c.leadId}
                    className="flex items-center justify-between gap-2 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <Link
                        to="/leads/$leadId"
                        params={{ leadId: String(c.leadId) }}
                        search={{ tab: "scripts" }}
                        className="font-medium hover:underline"
                      >
                        {c.business}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {c.city ?? "—"} · last: {CALL_OUTCOME_LABEL[c.outcome]}
                        {c.phone ? ` · ${c.phone}` : ""}
                      </p>
                    </div>
                    <span
                      className={
                        c.overdue
                          ? "text-xs font-medium text-destructive"
                          : "text-xs text-muted-foreground"
                      }
                    >
                      {c.overdue ? `Overdue since ${formatCalendarDate(c.nextFollowUp)}` : "Today"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Follow-ups due</CardTitle>
          </CardHeader>
          <CardContent>
            {d.followups.length === 0 ? (
              <EmptyState title="Nothing waiting">
                Every open lead has been touched in the last two days.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-border">
                {d.followups.slice(0, 8).map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <Link
                        to="/leads/$leadId"
                        params={{ leadId: String(f.id) }}
                        className="font-medium hover:underline"
                      >
                        {f.business}
                      </Link>
                      <p className="text-xs text-muted-foreground">{f.reason}</p>
                    </div>
                    <StatusBadge status={f.status} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Delivery progress</CardTitle>
          </CardHeader>
          <CardContent>
            {d.delivery.length === 0 ? (
              <EmptyState title="No client work started">
                When a lead has a check or moves past “New”, its 13 delivery tasks show here.
              </EmptyState>
            ) : (
              <ul className="flex flex-col gap-3">
                {d.delivery.slice(0, 8).map((x) => (
                  <li key={x.id} className="flex flex-col gap-1 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        to="/leads/$leadId"
                        params={{ leadId: String(x.id) }}
                        search={{ tab: "delivery" }}
                        className="font-medium hover:underline"
                      >
                        {x.business}
                      </Link>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {x.tasksDone}/{x.tasksTotal || TASK_COUNT} · {x.hasBaseline ? "B" : "–"}{" "}
                        {x.hasDay14 ? "D14" : "–"} {x.hasDay30 ? "D30" : "–"}
                        {x.lastScore !== null ? ` · ${x.lastScore}/100` : ""}
                      </span>
                    </div>
                    <Progress
                      value={x.tasksDone}
                      max={x.tasksTotal || TASK_COUNT}
                      label={`${x.business} delivery tasks`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

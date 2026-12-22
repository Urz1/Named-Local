import { TASK_COUNT, type TaskKey } from "@named-local/core";
import { Card, CardContent, Progress } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/form";
import { addDaysIso, formatCalendarDate, todayIso } from "@/lib/format";
import { useToggleTask } from "@/lib/queries";
import type { LeadFull } from "@/lib/types";

export function DeliveryTab({ full }: { full: LeadFull }) {
  const toggle = useToggleTask(full.lead.id);
  const done = full.tasks.filter((t) => t.done).length;
  const baseline = full.checks.find((c) => c.kind === "baseline");
  const today = todayIso();
  const due = baseline
    ? [
        {
          label: "Day 14 re-test",
          date: addDaysIso(baseline.date, 14),
          has: full.checks.some((c) => c.kind === "day14"),
        },
        {
          label: "Day 30 re-test",
          date: addDaysIso(baseline.date, 30),
          has: full.checks.some((c) => c.kind === "day30"),
        },
      ]
    : [];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Delivery tasks</h2>
        <p className="text-sm text-muted-foreground tabular-nums">
          {done} of {full.tasks.length || TASK_COUNT} done
        </p>
      </div>
      <Progress value={done} max={full.tasks.length || TASK_COUNT} label="Delivery tasks done" />
      {due.length > 0 ? (
        <ul className="flex flex-wrap gap-3 text-sm">
          {due.map((d) => (
            <li key={d.label} className="rounded-md border border-border bg-card px-3 py-2">
              <span className="font-medium">{d.label}</span>: {formatCalendarDate(d.date)}{" "}
              {d.has ? (
                <span className="text-success">· done</span>
              ) : d.date < today ? (
                <span className="text-destructive">· overdue</span>
              ) : (
                <span className="text-muted-foreground">· upcoming</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          Save a baseline check to see the day 14 and day 30 dates.
        </p>
      )}
      <Card>
        <CardContent className="pt-4">
          <ul className="flex flex-col divide-y divide-border">
            {full.tasks.map((t) => (
              <li key={t.key}>
                <label className="flex cursor-pointer items-start gap-3 py-2.5 text-sm">
                  <Checkbox
                    className="mt-0.5"
                    checked={t.done}
                    onChange={(e) =>
                      toggle.mutate({ key: t.key as TaskKey, done: e.target.checked })
                    }
                  />
                  <span className={t.done ? "text-muted-foreground line-through" : undefined}>
                    {t.label}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

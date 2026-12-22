import { ASSIST_NOTE, TOOL_LABEL } from "@named-local/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle, Progress } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { client, errorMessage, ok } from "@/lib/api";
import { formatCalendarDate, todayIso } from "@/lib/format";
import { invalidateLead } from "@/lib/queries";
import type {
  AssistApplyResult,
  AssistOverview,
  AssistPlan,
  AssistSettingsResponse,
  LeadFull,
} from "@/lib/types";
import { AssistReview } from "./AssistReview";

const usd = (micros: number) => `$${(micros / 1_000_000).toFixed(micros >= 100_000 ? 2 : 4)}`;
const toMicros = (dollars: string) => Math.round(Number(dollars) * 1_000_000);

const assistKey = (leadId: number) => ["assist", leadId] as const;
const settingsKey = ["assist-settings"] as const;

export function AssistTab({ full }: { full: LeadFull }) {
  const lead = full.lead;
  const qc = useQueryClient();

  const overview = useQuery({
    queryKey: assistKey(lead.id),
    queryFn: (): Promise<AssistOverview> =>
      ok(client.GET("/api/admin/leads/{id}/assist", { params: { path: { id: lead.id } } })),
    // Poll while a job is open; stop as soon as it settles.
    refetchInterval: (q) =>
      q.state.data?.job && ["queued", "running"].includes(q.state.data.job.status) ? 4000 : false,
  });
  const settings = useQuery({
    queryKey: settingsKey,
    queryFn: (): Promise<AssistSettingsResponse> => ok(client.GET("/api/admin/assist/settings")),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: assistKey(lead.id) });

  if (overview.isPending || settings.isPending) return <p aria-busy="true">Loading…</p>;
  if (overview.isError) return <p role="alert">{errorMessage(overview.error)}</p>;
  if (settings.isError) return <p role="alert">{errorMessage(settings.error)}</p>;
  const o = overview.data;
  const s = settings.data;

  const counts = { ok: 0, pending: 0, running: 0, error: 0, skipped_budget: 0, cancelled: 0 };
  for (const r of o.runs) counts[r.status]++;
  const finished = counts.ok + counts.error + counts.skipped_budget + counts.cancelled;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold">Assisted check</h2>
        <p className="text-sm text-muted-foreground">
          Optional. A clean-browser manual check stays the source of truth. This asks the same 10
          questions through ChatGPT, Gemini and Perplexity's official APIs (Google AI is always
          manual), then you verify each answer. {ASSIST_NOTE}
        </p>
      </div>

      <PlanCard lead={lead} overview={o} settings={s} onStarted={refresh} />

      {o.job && (
        <Card>
          <CardHeader>
            <CardTitle>
              Job #{o.job.id} · {o.job.status}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <Progress value={finished} max={o.runs.length} label="Runs finished" />
            <p>
              {counts.ok} answered · {counts.pending + counts.running} waiting · {counts.error}{" "}
              failed · {counts.skipped_budget} stopped by a budget cap · {counts.cancelled}{" "}
              cancelled
            </p>
            <p>
              Spent on this check {usd(o.spend.jobMicros)} of {usd(o.caps.perCheckMicros)} · today{" "}
              {usd(o.spend.dayMicros)} of {usd(o.caps.perDayMicros)} (estimated until each run
              ends).
            </p>
            <JobActions jobId={o.job.id} status={o.job.status} counts={counts} onDone={refresh} />
          </CardContent>
        </Card>
      )}

      {o.job && o.runs.some((r) => r.status === "ok") && (
        <>
          <AssistReview
            runs={o.runs}
            jobId={o.job.id}
            leadId={lead.id}
            trade={lead.trade}
            checks={full.checks}
            onChanged={refresh}
          />
          <ApplyCard
            jobId={o.job.id}
            leadId={lead.id}
            checks={full.checks}
            onApplied={() => {
              refresh();
              invalidateLead(qc, lead.id);
            }}
          />
        </>
      )}

      <AliasCard leadId={lead.id} aliases={o.aliases} onSaved={refresh} />
      <SettingsCard data={s} />
    </div>
  );
}

// ------------------------------------------------------------------ plan / start

function PlanCard({
  lead,
  overview,
  settings,
  onStarted,
}: {
  lead: LeadFull["lead"];
  overview: AssistOverview;
  settings: AssistSettingsResponse;
  onStarted: () => void;
}) {
  const [plan, setPlan] = useState<AssistPlan | null>(null);
  const [confirm, setConfirm] = useState(false);

  const run = useMutation({
    mutationFn: (dryRun: boolean) =>
      ok(
        client.POST("/api/admin/leads/{id}/assist/jobs", {
          params: { path: { id: lead.id } },
          body: { kind: "baseline", dryRun },
        }),
      ),
    onSuccess: (p) => {
      setPlan(p);
      if (!p.dryRun) {
        setConfirm(false);
        toast.success("Started. Answers arrive over the next few minutes.");
        onStarted();
      }
    },
    onError: (e) => {
      setConfirm(false);
      toast.error(errorMessage(e));
    },
  });

  const open = overview.job && ["queued", "running"].includes(overview.job.status);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Plan and cost</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p>
          <Badge tone={settings.settings.liveEnabled ? "warning" : "success"}>
            {settings.settings.liveEnabled
              ? "Live calls ON (costs money)"
              : "Dry run only: nothing is sent"}
          </Badge>
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={run.isPending} onClick={() => run.mutate(true)}>
            Dry run: show plan and cost
          </Button>
          <Button
            disabled={run.isPending || !settings.settings.liveEnabled || Boolean(open)}
            onClick={() => (plan?.dryRun ? setConfirm(true) : run.mutate(true))}
          >
            Start assisted check
          </Button>
        </div>
        {plan && (
          <div className="rounded-md border border-border p-3" aria-live="polite">
            <p className="font-medium">
              {plan.runs} runs (
              {Object.entries(plan.perTool)
                .map(([t, n]) => `${TOOL_LABEL[t as keyof typeof TOOL_LABEL] ?? t} ${n}`)
                .join(", ")}
              ) · at most {usd(plan.estimateMicros)}
            </p>
            <p className="text-muted-foreground">
              {plan.fitsAll
                ? "Fits under both caps."
                : `Only ${plan.affordableRuns} of ${plan.runs} fit (${usd(plan.affordableMicros)}): the ${plan.limitedBy === "per_day" ? "per-day" : "per-check"} cap stops the rest.`}{" "}
              Caps: {usd(plan.caps.perCheckMicros)} per check, {usd(plan.caps.perDayMicros)} per
              day; {usd(plan.spentTodayMicros)} spent today. The estimate is an upper bound.
            </p>
            {plan.blockers.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-warning">
                {plan.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Start the assisted check?"
        description={`This sends ${plan?.runs ?? 90} questions to paid APIs for ${lead.business}. It is capped at ${usd(plan?.caps.perCheckMicros ?? 0)} for this check and ${usd(plan?.caps.perDayMicros ?? 0)} per day, and each run stops when a cap is reached.`}
        confirmLabel="Start and spend up to the cap"
        busy={run.isPending}
        onConfirm={() => run.mutate(false)}
      />
    </Card>
  );
}

function JobActions({
  jobId,
  status,
  counts,
  onDone,
}: {
  jobId: number;
  status: string;
  counts: { error: number; skipped_budget: number; cancelled: number; pending: number };
  onDone: () => void;
}) {
  const cancel = useMutation({
    mutationFn: () =>
      ok(client.POST("/api/admin/assist/jobs/{id}/cancel", { params: { path: { id: jobId } } })),
    onSuccess: (r) => {
      toast(`Cancelled ${r.cancelled} waiting runs.`);
      onDone();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const retry = useMutation({
    mutationFn: () =>
      ok(client.POST("/api/admin/assist/jobs/{id}/retry", { params: { path: { id: jobId } } })),
    onSuccess: (r) => {
      toast(`Queued ${r.queued} runs again. The budget is checked again for each.`);
      onDone();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const retryable = counts.error + counts.skipped_budget + counts.cancelled;
  return (
    <div className="flex gap-2">
      {(status === "queued" || status === "running") && counts.pending > 0 && (
        <Button
          size="sm"
          variant="secondary"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate()}
        >
          Cancel waiting runs
        </Button>
      )}
      {retryable > 0 && (
        <Button
          size="sm"
          variant="secondary"
          disabled={retry.isPending}
          onClick={() => retry.mutate()}
        >
          Retry {retryable} failed / stopped
        </Button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ apply

function ApplyCard({
  jobId,
  leadId,
  checks,
  onApplied,
}: {
  jobId: number;
  leadId: number;
  checks: LeadFull["checks"];
  onApplied: () => void;
}) {
  const [target, setTarget] = useState<string>("new");
  const [date, setDate] = useState(todayIso());
  const [partial, setPartial] = useState(false);
  const [preview, setPreview] = useState<AssistApplyResult | null>(null);

  // A stale preview must never be applied: any change of inputs clears it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: clearing on input change is the point
  useEffect(() => setPreview(null), [target, date, partial]);

  const send = useMutation({
    mutationFn: (dryRun: boolean) =>
      ok(
        client.POST("/api/admin/assist/jobs/{id}/apply", {
          params: { path: { id: jobId } },
          body: {
            dryRun,
            allowPartial: partial,
            ...(target === "new"
              ? { kind: "baseline" as const, date }
              : { checkId: Number(target) }),
          },
        }),
      ),
    onSuccess: (r) => {
      setPreview(r);
      if (!r.dryRun) {
        toast.success("Verified answers added to the check. Enter the manual scores next.");
        onApplied();
      }
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add verified answers to a check</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="text-muted-foreground">
          Only runs you verified count. Unreviewed and rejected runs are left out, and a cell needs
          all 3 runs verified unless you allow partial cells.
        </p>
        <div className="grid gap-3 md:grid-cols-3">
          <Field id={`apply-target-${leadId}`} label="Add to">
            <Select
              id={`apply-target-${leadId}`}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              <option value="new">A new baseline check</option>
              {checks.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.kind} · {formatCalendarDate(c.date)}
                </option>
              ))}
            </Select>
          </Field>
          {target === "new" && (
            <Field id={`apply-date-${leadId}`} label="Check date">
              <Input
                id={`apply-date-${leadId}`}
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
          )}
          <label className="flex items-end gap-2 pb-2">
            <Checkbox checked={partial} onChange={(e) => setPartial(e.target.checked)} />
            Allow cells with fewer than 3 verified runs
          </label>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" disabled={send.isPending} onClick={() => send.mutate(true)}>
            Preview
          </Button>
          <Button
            disabled={send.isPending || !preview?.dryRun || preview.cells.length === 0}
            onClick={() => send.mutate(false)}
          >
            Apply {preview?.dryRun ? `${preview.cells.length} cells` : ""}
          </Button>
        </div>
        {preview && (
          <div className="rounded-md border border-border p-3" aria-live="polite">
            <p>
              {preview.dryRun ? "Would write" : "Wrote"} {preview.cells.length} cells from{" "}
              {preview.verifiedRuns} verified runs; {preview.excludedRuns} runs are not counted.
            </p>
            {preview.partial.length > 0 && (
              <p className="text-muted-foreground">
                Left out (not all runs verified):{" "}
                {preview.partial.map((p) => `Q${p.q} ${p.tool} ${p.verified}/3`).join(", ")}
              </p>
            )}
            {preview.overwrites.length > 0 && (
              <p className="text-warning">
                Replaces existing results for:{" "}
                {preview.overwrites
                  .map((p) => `Q${p.q} ${p.tool} (${p.named}/${p.runs})`)
                  .join(", ")}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------------ aliases and settings

function AliasCard({
  leadId,
  aliases,
  onSaved,
}: {
  leadId: number;
  aliases: string[];
  onSaved: () => void;
}) {
  const [text, setText] = useState(aliases.join(", "));
  const save = useMutation({
    mutationFn: () =>
      ok(
        client.PUT("/api/admin/leads/{id}/assist/aliases", {
          params: { path: { id: leadId } },
          body: {
            aliases: text
              .split(",")
              .map((a) => a.trim())
              .filter(Boolean),
          },
        }),
      ),
    onSuccess: (r) => {
      setText(r.aliases.join(", "));
      toast.success("Aliases saved");
      onSaved();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Other names for matching</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        <p className="text-muted-foreground">
          An answer counts as naming the client when it uses the business name, one of these
          aliases, the phone number or the website domain. A merely similar name is never counted
          without your yes.
        </p>
        <Field id={`aliases-${leadId}`} label="Aliases (comma separated, up to 10)">
          <Input id={`aliases-${leadId}`} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <div>
          <Button
            size="sm"
            variant="secondary"
            disabled={save.isPending}
            onClick={() => save.mutate()}
          >
            Save aliases
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function SettingsCard({ data }: { data: AssistSettingsResponse }) {
  const qc = useQueryClient();
  const [live, setLive] = useState(data.settings.liveEnabled);
  const [digest, setDigest] = useState(data.settings.digestEnabled);
  const [perCheck, setPerCheck] = useState(String(data.settings.perCheckCapMicros / 1_000_000));
  const [perDay, setPerDay] = useState(String(data.settings.perDayCapMicros / 1_000_000));
  const save = useMutation({
    mutationFn: () =>
      ok(
        client.PUT("/api/admin/assist/settings", {
          body: {
            liveEnabled: live,
            digestEnabled: digest,
            perCheckCapMicros: toMicros(perCheck),
            perDayCapMicros: toMicros(perDay),
          },
        }),
      ),
    onSuccess: () => {
      toast.success("Assist settings saved");
      void qc.invalidateQueries({ queryKey: settingsKey });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const st = data.status;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Assist settings (apply to every lead)</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p>
          Tools ready:{" "}
          {st.availableTools.length
            ? st.availableTools.map((t) => TOOL_LABEL[t]).join(", ")
            : "none"}
          .{st.missing.length > 0 && <> Missing Worker variables: {st.missing.join(", ")}.</>}
          {!st.queueBound && " The queue binding is not set up."}
          {st.pricingError
            ? ` ${st.pricingError}.`
            : st.pricingOverridden
              ? ""
              : " Using placeholder prices (high on purpose); set ASSIST_PRICING_JSON for real ones."}
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          <Field
            id="cap-check"
            label="Cap per check (USD)"
            hint={`At most ${usd(data.limits.perCheckMaxMicros)}`}
          >
            <Input
              id="cap-check"
              inputMode="decimal"
              value={perCheck}
              onChange={(e) => setPerCheck(e.target.value)}
            />
          </Field>
          <Field
            id="cap-day"
            label="Cap per day (USD, all checks)"
            hint={`At most ${usd(data.limits.perDayMaxMicros)}`}
          >
            <Input
              id="cap-day"
              inputMode="decimal"
              value={perDay}
              onChange={(e) => setPerDay(e.target.value)}
            />
          </Field>
        </div>
        <label className="flex items-center gap-2">
          <Checkbox checked={live} onChange={(e) => setLive(e.target.checked)} />
          Allow live API calls (off = dry run only)
        </label>
        <label className="flex items-center gap-2">
          <Checkbox checked={digest} onChange={(e) => setDigest(e.target.checked)} />
          Email me a morning digest of due re-checks and follow-ups
        </label>
        <div>
          <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>
            Save settings
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

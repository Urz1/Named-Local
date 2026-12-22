import {
  CHECK_KINDS,
  type CheckInput,
  type CheckKind,
  checkInputSchema,
  type GridCell,
  gridFromResults,
  gridProgress,
  gridToResults,
  QUESTION_COUNT,
  SCORE_MAX,
  scoreCheck,
  sharePercent,
  whoSuggestions,
} from "@named-local/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Progress,
} from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { client, errorMessage, ok } from "@/lib/api";
import { formatCalendarDate, todayIso } from "@/lib/format";
import { invalidateLead } from "@/lib/queries";
import { readStored, writeStored } from "@/lib/storage";
import type { CheckFull, LeadFull } from "@/lib/types";
import { type Cells, CheckGrid } from "./CheckGrid";

const KIND_LABEL: Record<CheckKind, string> = {
  baseline: "Baseline",
  day14: "Day 14",
  day30: "Day 30",
  extra: "Extra",
};

interface Draft {
  kind: CheckKind;
  date: string;
  notes: string;
  gbp: string;
  revs: string;
  listings: string;
  website: string;
  cells: Cells;
}

const cellSchema = z.object({
  marks: z.array(z.boolean().nullable()),
  who: z.array(z.string()),
  sources: z.string(),
});
const draftSchema = z.object({
  kind: z.enum(CHECK_KINDS),
  date: z.string(),
  notes: z.string(),
  gbp: z.string(),
  revs: z.string(),
  listings: z.string(),
  website: z.string(),
  cells: z.record(z.string(), cellSchema),
});

const draftKey = (leadId: number, checkId: number | null) =>
  `nl.check.draft.${leadId}.${checkId ?? "new"}`;

function initialDraft(existing: CheckFull | null, nextKind: CheckKind): Draft {
  if (existing) {
    return {
      kind: existing.kind,
      date: existing.date,
      notes: existing.notes ?? "",
      gbp: String(existing.gbp),
      revs: String(existing.revs),
      listings: String(existing.listings),
      website: String(existing.website),
      cells: gridFromResults(existing.results),
    };
  }
  return {
    kind: nextKind,
    date: todayIso(),
    notes: "",
    gbp: "0",
    revs: "0",
    listings: "0",
    website: "0",
    cells: {},
  };
}

export function ChecksTab({ full }: { full: LeadFull }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<{ check: CheckFull | null } | null>(null);
  const [toDelete, setToDelete] = useState<CheckFull | null>(null);
  const lead = full.lead;

  const nextKind: CheckKind = !full.checks.some((c) => c.kind === "baseline")
    ? "baseline"
    : !full.checks.some((c) => c.kind === "day14")
      ? "day14"
      : !full.checks.some((c) => c.kind === "day30")
        ? "day30"
        : "extra";

  const remove = useMutation({
    mutationFn: (c: CheckFull) =>
      ok(client.DELETE("/api/admin/checks/{id}", { params: { path: { id: c.id } } })),
    onSuccess: (_d, c) => {
      invalidateLead(qc, lead.id);
      setToDelete(null);
      toast("Check deleted", {
        action: {
          label: "Undo",
          onClick: async () => {
            try {
              const body: CheckInput = checkInputSchema.parse({
                kind: c.kind,
                date: c.date,
                gbp: c.gbp,
                revs: c.revs,
                listings: c.listings,
                website: c.website,
                notes: c.notes,
                results: c.results.map((r) => ({
                  q: r.q,
                  tool: r.tool,
                  runs: r.runs,
                  named: r.named,
                  who: r.who,
                  sources: r.sources,
                })),
              });
              await ok(
                client.POST("/api/admin/leads/{id}/checks", {
                  params: { path: { id: lead.id } },
                  body,
                }),
              );
              invalidateLead(qc, lead.id);
              toast.success("Check restored");
            } catch (e) {
              toast.error(errorMessage(e));
            }
          },
        },
      });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (editing) {
    return (
      <CheckEditor
        key={editing.check?.id ?? "new"}
        full={full}
        existing={editing.check}
        nextKind={nextKind}
        onClose={() => setEditing(null)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Checks</h2>
        <Button onClick={() => setEditing({ check: null })}>
          <Plus className="h-4 w-4" aria-hidden="true" /> New {KIND_LABEL[nextKind].toLowerCase()}{" "}
          check
        </Button>
      </div>
      {full.checks.length === 0 ? (
        <EmptyState
          title="No checks yet"
          action={
            <Button onClick={() => setEditing({ check: null })}>Enter the baseline check</Button>
          }
        >
          A baseline is 10 questions on 4 tools, 3 runs each (120 runs). Day 14 and day 30 re-checks
          repeat it.
        </EmptyState>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {[...full.checks].reverse().map((c) => (
            <li key={c.id}>
              <Card>
                <CardHeader>
                  <CardTitle>
                    {KIND_LABEL[c.kind]} · {formatCalendarDate(c.date)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2 text-sm">
                  <p>
                    <span className="text-2xl font-semibold tabular-nums">{c.total}</span>
                    <span className="text-muted-foreground"> / 100</span>
                  </p>
                  <p className="text-muted-foreground">
                    AI {c.ai}/{SCORE_MAX.ai} · Google profile {c.gbp}/{SCORE_MAX.gbp} · Reviews{" "}
                    {c.revs}/{SCORE_MAX.revs} · Listings {c.listings}/{SCORE_MAX.listings} · Website{" "}
                    {c.website}/{SCORE_MAX.website}
                  </p>
                  <p className="text-muted-foreground">
                    Named in {c.named} of {c.runs} runs
                    {sharePercent(c.named, c.runs) !== null
                      ? ` (${sharePercent(c.named, c.runs)}%)`
                      : ""}
                  </p>
                  <div className="mt-1 flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setEditing({ check: c })}>
                      Edit
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setToDelete(c)}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this check?"
        description="Its result cells are deleted with it. Undo recreates it from what is on screen now (screenshots stay on the lead)."
        confirmLabel="Delete check"
        busy={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete)}
      />
    </div>
  );
}

function CheckEditor({
  full,
  existing,
  nextKind,
  onClose,
}: {
  full: LeadFull;
  existing: CheckFull | null;
  nextKind: CheckKind;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const lead = full.lead;
  const key = draftKey(lead.id, existing?.id ?? null);
  const restored = useMemo(
    () => readStored<Draft | null>(key, draftSchema as unknown as z.ZodType<Draft | null>, null),
    [key],
  );
  const [d, setD] = useState<Draft>(() => restored ?? initialDraft(existing, nextKind));
  const [errors, setErrors] = useState<string[]>([]);
  const [wasRestored] = useState(restored !== null);

  useEffect(() => {
    writeStored(key, d);
  }, [key, d]);

  const suggestions = useMemo(() => {
    const own = full.checks.flatMap((c) => c.results.map((r) => r.who ?? ""));
    const history = readStored(WHO_HISTORY, z.array(z.string()), []);
    return whoSuggestions([...own, ...history]);
  }, [full.checks]);

  const results = useMemo(() => gridToResults(d.cells), [d.cells]);
  const manual = { gbp: d.gbp, revs: d.revs, listings: d.listings, website: d.website };
  const score = scoreCheck(results, manual);
  const progress = gridProgress(d.cells);

  const save = useMutation({
    mutationFn: async () => {
      const parsed = checkInputSchema.safeParse({
        kind: d.kind,
        date: d.date,
        notes: d.notes,
        results,
        gbp: Number(d.gbp),
        revs: Number(d.revs),
        listings: Number(d.listings),
        website: Number(d.website),
      });
      if (!parsed.success)
        throw new FormErrors(
          parsed.error.issues.map((i) => `${i.path.join(".") || "check"}: ${i.message}`),
        );
      const body: CheckInput = parsed.data;
      return existing
        ? ok(client.PUT("/api/admin/checks/{id}", { params: { path: { id: existing.id } }, body }))
        : ok(
            client.POST("/api/admin/leads/{id}/checks", {
              params: { path: { id: lead.id } },
              body,
            }),
          );
    },
    onSuccess: (out) => {
      localStorage.removeItem(key);
      const names = results.flatMap((r) => (r.who ? [r.who] : []));
      const prev = readStored(WHO_HISTORY, z.array(z.string()), []);
      writeStored(WHO_HISTORY, [...names, ...prev].slice(0, 400));
      invalidateLead(qc, lead.id);
      toast.success(`Saved: ${out.score.total} / 100`);
      onClose();
    },
    onError: (e) => {
      if (e instanceof FormErrors) setErrors(e.list);
      else toast.error(errorMessage(e));
    },
  });

  const num = (k: "gbp" | "revs" | "listings" | "website", max: number, label: string) => (
    <Field id={`ck-${k}`} label={`${label} (0–${max})`}>
      <Input
        id={`ck-${k}`}
        type="number"
        min={0}
        max={max}
        value={d[k]}
        onChange={(e) => setD({ ...d, [k]: e.target.value })}
      />
    </Field>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{existing ? "Edit check" : "New check"}</h2>
        <Button variant="ghost" onClick={onClose}>
          Back to checks
        </Button>
      </div>
      {wasRestored ? (
        <p role="status" className="rounded-md bg-muted p-2 text-sm">
          Restored your unsaved entries from this browser.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => {
              localStorage.removeItem(key);
              setD(initialDraft(existing, nextKind));
            }}
          >
            Discard them
          </button>
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-4">
        <Field id="ck-kind" label="Type">
          <Select
            id="ck-kind"
            value={d.kind}
            onChange={(e) => setD({ ...d, kind: e.target.value as CheckKind })}
          >
            {CHECK_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="ck-date" label="Date of the check">
          <Input
            id="ck-date"
            type="date"
            value={d.date}
            onChange={(e) => setD({ ...d, date: e.target.value })}
          />
        </Field>
      </div>

      <CheckGrid
        leadId={lead.id}
        checkId={existing?.id ?? null}
        city={lead.city}
        trade={lead.trade}
        cells={d.cells}
        onChange={(k, cell: GridCell) => setD((s) => ({ ...s, cells: { ...s.cells, [k]: cell } }))}
        suggestions={suggestions}
      />

      <Card>
        <CardHeader>
          <CardTitle>Other score parts</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-4">
          {num("gbp", SCORE_MAX.gbp, "Google profile")}
          {num("revs", SCORE_MAX.revs, "Reviews")}
          {num("listings", SCORE_MAX.listings, "Listings")}
          {num("website", SCORE_MAX.website, "Website")}
          <Field id="ck-notes" label="Notes" className="sm:col-span-4">
            <Textarea
              id="ck-notes"
              rows={2}
              value={d.notes}
              onChange={(e) => setD({ ...d, notes: e.target.value })}
            />
          </Field>
        </CardContent>
      </Card>

      <section
        aria-label="Live score"
        className="sticky bottom-0 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-border bg-card p-3 shadow-lg"
      >
        <p aria-live="polite" className="text-sm">
          <span className="text-3xl font-semibold tabular-nums">{score.total}</span>
          <span className="text-muted-foreground"> / 100</span>
          <span className="ml-3 text-muted-foreground">
            AI {score.ai}/40 · named {score.named} of {score.runs} runs
            {sharePercent(score.named, score.runs) !== null
              ? ` (${sharePercent(score.named, score.runs)}%)`
              : ""}
          </span>
        </p>
        <div className="min-w-40 flex-1">
          <p className="text-xs text-muted-foreground tabular-nums">
            {progress.entered} / {progress.expected} runs entered · {progress.cellsDone}/
            {progress.cellsTotal} cells complete ({QUESTION_COUNT} questions × 4 tools × 3 runs)
          </p>
          <Progress
            value={Math.min(progress.entered, progress.expected)}
            max={progress.expected}
            label="Baseline runs entered"
          />
        </div>
        <Button
          onClick={() => {
            setErrors([]);
            save.mutate();
          }}
          disabled={save.isPending}
        >
          {save.isPending ? "Saving…" : existing ? "Save changes" : "Save check"}
        </Button>
      </section>
      {errors.length ? (
        <ul
          role="alert"
          className="list-disc rounded-md bg-muted p-3 pl-6 text-sm text-destructive"
        >
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const WHO_HISTORY = "nl.who.history";

class FormErrors extends Error {
  readonly list: string[];
  constructor(list: string[]) {
    super("Invalid check");
    this.list = list;
  }
}

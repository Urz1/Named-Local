import {
  ASSIST_NOTE,
  questionsFor,
  REVIEW_KEYS,
  reviewKey,
  stepCell,
  stepIndex,
  TOOL_LABEL,
} from "@named-local/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CircleHelp, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { client, errorMessage, ok } from "@/lib/api";
import type { AssistRun, AssistRunDetail, CheckFull } from "@/lib/types";

const cellKeyOf = (r: { q: number; tool: string }) => `${r.q}:${r.tool}`;
const usd = (micros: number) => `$${(micros / 1_000_000).toFixed(micros >= 100_000 ? 2 : 4)}`;

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

const BADGE_TONE = { ok: "success", warn: "warning", muted: "neutral", bad: "danger" } as const;

/** What the machine suggested, and what the owner decided, in words. */
function stateLabel(r: AssistRun): { text: string; tone: "ok" | "warn" | "muted" | "bad" } {
  if (r.status !== "ok") {
    return {
      text: r.status === "skipped_budget" ? "stopped by budget cap" : r.status,
      tone: r.status === "error" || r.status === "skipped_budget" ? "bad" : "muted",
    };
  }
  if (r.review === "rejected") return { text: "rejected (not scored)", tone: "muted" };
  if (r.review === "verified")
    return { text: r.finalNamed ? "verified: named" : "verified: not named", tone: "ok" };
  if (r.needsConfirm) return { text: "similar name: you decide", tone: "warn" };
  return {
    text: r.finalNamed ? "parsed: named (unverified)" : "parsed: not named (unverified)",
    tone: "muted",
  };
}

function RunDot({ r, active }: { r: AssistRun; active: boolean }) {
  const s = stateLabel(r);
  return (
    <span
      title={`Run ${r.run}: ${s.text}`}
      className={`inline-flex h-6 w-6 items-center justify-center rounded-full border text-xs ${
        active ? "ring-2 ring-primary" : ""
      } ${
        r.review === "verified"
          ? "border-transparent bg-primary text-primary-foreground"
          : r.review === "rejected" || r.status !== "ok"
            ? "border-border bg-muted text-muted-foreground"
            : "border-border bg-card"
      }`}
    >
      {r.review === "verified" ? (
        r.finalNamed ? (
          <Check className="h-3 w-3" aria-hidden="true" />
        ) : (
          "–"
        )
      ) : r.review === "rejected" || r.status === "error" || r.status === "skipped_budget" ? (
        <X className="h-3 w-3" aria-hidden="true" />
      ) : r.needsConfirm ? (
        <CircleHelp className="h-3 w-3" aria-hidden="true" />
      ) : r.status === "ok" ? (
        r.finalNamed ? (
          "y"
        ) : (
          "n"
        )
      ) : (
        "…"
      )}
      <span className="sr-only">{s.text}</span>
    </span>
  );
}

/**
 * Side-by-side review: the parsed API result on one side, the manual result for the same cell on the
 * other, the raw answer underneath. Everything is keyboard driven (legend below the grid).
 */
export function AssistReview({
  runs,
  jobId,
  leadId,
  trade,
  checks,
  onChanged,
}: {
  runs: AssistRun[];
  jobId: number;
  leadId: number;
  trade: string;
  checks: CheckFull[];
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const ordered = useMemo(
    () => [...runs].sort((a, b) => a.q - b.q || a.tool.localeCompare(b.tool) || a.run - b.run),
    [runs],
  );
  const cells = useMemo(() => ordered.map(cellKeyOf), [ordered]);
  const [index, setIndex] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const current = ordered[Math.min(index, Math.max(0, ordered.length - 1))];

  const detail = useQuery({
    queryKey: ["assist-run", current?.id],
    enabled: current !== undefined && current.status === "ok",
    queryFn: (): Promise<AssistRunDetail> =>
      ok(client.GET("/api/admin/assist/runs/{id}", { params: { path: { id: current?.id ?? 0 } } })),
  });

  const done = () => {
    onChanged();
    void qc.invalidateQueries({ queryKey: ["assist-run"] });
  };
  const review = useMutation({
    mutationFn: (v: {
      id: number;
      body:
        | { action: "verify"; named?: boolean; addAlias?: boolean }
        | { action: "reject" }
        | { action: "reset" };
    }) =>
      ok(
        client.PATCH("/api/admin/assist/runs/{id}", {
          params: { path: { id: v.id } },
          body: v.body,
        }),
      ),
    onSuccess: done,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const verifyCell = useMutation({
    mutationFn: (r: AssistRun) =>
      ok(
        client.POST("/api/admin/assist/jobs/{id}/cells/verify", {
          params: { path: { id: jobId } },
          body: { q: r.q, tool: r.tool },
        }),
      ),
    onSuccess: (o) => {
      toast(
        o.blocked > 0
          ? `Verified ${o.verified}; ${o.blocked} need your yes/no.`
          : `Verified ${o.verified}.`,
      );
      done();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const intent = reviewKey(e.key);
      if (!intent || !current) return;
      e.preventDefault();
      if (intent.type === "move")
        return setIndex((i) => stepIndex(i, intent.delta, ordered.length));
      if (intent.type === "move_cell") return setIndex((i) => stepCell(i, intent.delta, cells));
      if (current.status !== "ok") return;
      if (intent.type === "verify_cell") return verifyCell.mutate(current);
      if (intent.type === "reject") review.mutate({ id: current.id, body: { action: "reject" } });
      else if (intent.type === "reset")
        review.mutate({ id: current.id, body: { action: "reset" } });
      else if (intent.type === "verify_named")
        review.mutate({
          id: current.id,
          body: {
            action: "verify",
            named: intent.named,
            ...(intent.addAlias ? { addAlias: true } : {}),
          },
        });
      else if (current.needsConfirm)
        toast.warning(
          "This answer names a similar business. Press y (it is the client) or n (it is not).",
        );
      else review.mutate({ id: current.id, body: { action: "verify" } });
      if (intent.type !== "reset") setIndex((i) => stepIndex(i, 1, ordered.length));
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [current, ordered.length, cells, review, verifyCell]);

  const manual = useMemo(() => {
    if (!current) return null;
    for (const c of [...checks].reverse()) {
      const cell = c.results.find((r) => r.q === current.q && r.tool === current.tool);
      if (cell) return { check: c, cell };
    }
    return null;
  }, [checks, current]);

  const byCell = useMemo(() => {
    const m = new Map<string, AssistRun[]>();
    for (const r of ordered) m.set(cellKeyOf(r), [...(m.get(cellKeyOf(r)) ?? []), r]);
    return m;
  }, [ordered]);
  const tools = useMemo(() => [...new Set(ordered.map((r) => r.tool))], [ordered]);
  const counts = useMemo(() => {
    const c = { verified: 0, rejected: 0, undecided: 0, open: 0, failed: 0 };
    for (const r of ordered) {
      if (r.status === "ok") {
        if (r.review === "verified") c.verified++;
        else if (r.review === "rejected") c.rejected++;
        else {
          c.open++;
          if (r.needsConfirm) c.undecided++;
        }
      } else if (r.status === "error" || r.status === "skipped_budget") c.failed++;
    }
    return c;
  }, [ordered]);

  return (
    <section
      ref={root}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the review surface owns the keyboard shortcuts
      tabIndex={0}
      aria-label="Review assisted answers. Press j and k to move, y or n to verify."
      className="flex flex-col gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <p role="note" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>Source: API.</strong> {ASSIST_NOTE.replace(/^Source: API\.\s*/, "")}
      </p>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {counts.verified} verified · {counts.open} to review ({counts.undecided} need a yes/no) ·{" "}
        {counts.rejected} rejected · {counts.failed} failed or stopped. Click here, then use the
        keys below.
      </p>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Assisted runs by question and tool</caption>
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="py-1 pr-2 font-medium">
                Question
              </th>
              {tools.map((t) => (
                <th key={t} scope="col" className="px-2 py-1 font-medium">
                  {TOOL_LABEL[t as keyof typeof TOOL_LABEL] ?? t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...new Set(ordered.map((r) => r.q))].map((q) => (
              <tr key={q} className="border-t border-border">
                <th scope="row" className="max-w-xs py-1 pr-2 text-left font-normal">
                  <span className="text-muted-foreground">{q}.</span>{" "}
                  {questionsFor(trade)[q - 1]?.replace("{city}", "…")}
                </th>
                {tools.map((t) => (
                  <td key={t} className="px-2 py-1">
                    <span className="inline-flex gap-1">
                      {(byCell.get(`${q}:${t}`) ?? []).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          tabIndex={-1}
                          aria-label={`Question ${q}, ${t}, run ${r.run}: ${stateLabel(r).text}`}
                          aria-current={current?.id === r.id ? "true" : undefined}
                          onClick={() => setIndex(ordered.indexOf(r))}
                        >
                          <RunDot r={r} active={current?.id === r.id} />
                        </button>
                      ))}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {current && (
        <div className="grid gap-3 md:grid-cols-2" aria-live="polite">
          <Card>
            <CardHeader>
              <CardTitle>
                API result · Q{current.q} · {TOOL_LABEL[current.tool as keyof typeof TOOL_LABEL]} ·
                run {current.run}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              <p>
                <Badge tone={BADGE_TONE[stateLabel(current).tone]}>
                  {stateLabel(current).text}
                </Badge>{" "}
                <span className="text-muted-foreground">source: api</span>
              </p>
              {current.status !== "ok" && current.error && (
                <p className="text-destructive">{current.error}</p>
              )}
              {current.status === "ok" && (
                <>
                  <p>
                    {current.matchedName
                      ? `Matched "${current.matchedName}" at position ${current.ownPosition}.`
                      : "The client was not matched in this answer."}
                    {current.citesWebsite ? " It cites the client's own website." : ""}
                  </p>
                  {current.ambiguous.length > 0 && (
                    <p className="rounded-md border border-border bg-muted px-2 py-1">
                      Similar name:{" "}
                      {current.ambiguous
                        .map((a) => `"${a.name}" (position ${a.position})`)
                        .join(", ")}
                      . Is it the client? <kbd>y</kbd> yes · <kbd>n</kbd> no · <kbd>a</kbd> yes, and
                      remember it.
                    </p>
                  )}
                  <p>
                    <span className="text-muted-foreground">Others named: </span>
                    {current.competitors.length ? current.competitors.join(", ") : "none"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {current.model} {current.modelVersion ? `(${current.modelVersion})` : ""} · cost{" "}
                    {usd(current.costMicros)}
                  </p>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Manual result for this cell</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              {manual ? (
                <>
                  <p>
                    Named in {manual.cell.named} of {manual.cell.runs} runs ({manual.check.kind}{" "}
                    check, {manual.check.date}).
                  </p>
                  {manual.cell.who && (
                    <p className="text-muted-foreground">Others: {manual.cell.who}</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Source: you, in a clean browser. This is the source of truth; the API answer
                    above is only an assist.
                  </p>
                </>
              ) : (
                <p className="text-muted-foreground">
                  No manual result entered for this cell yet. Google AI is always manual.
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="md:col-span-2">
            <CardHeader>
              <CardTitle>Question and raw answer</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              {detail.isPending && current.status === "ok" && <p>Loading…</p>}
              {detail.data && (
                <>
                  <p className="font-medium">{detail.data.question}</p>
                  {/* Plain text on purpose: the answer is untrusted content from an AI tool. */}
                  <p className="whitespace-pre-wrap rounded-md border border-border bg-muted p-3">
                    {detail.data.rawAnswer}
                  </p>
                  {detail.data.citations.length > 0 && (
                    <ul className="list-disc pl-5 text-xs text-muted-foreground">
                      {detail.data.citations.map((c) => (
                        <li key={c} className="break-all">
                          {c}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <details className="text-sm">
        <summary className="cursor-pointer font-medium">Keyboard shortcuts</summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {REVIEW_KEYS.map((k) => (
            <div key={k.keys} className="contents">
              <dt>
                <kbd className="rounded border border-border bg-muted px-1">{k.keys}</kbd>
              </dt>
              <dd className="text-muted-foreground">{k.does}</dd>
            </div>
          ))}
        </dl>
      </details>
      <span className="sr-only">Lead {leadId}</span>
    </section>
  );
}

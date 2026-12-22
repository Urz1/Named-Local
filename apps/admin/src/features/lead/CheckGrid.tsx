import {
  addWho,
  cellCounts,
  cellKey,
  clearLast,
  emptyCell,
  fillNext,
  type GridCell,
  MAX_RUNS_PER_CELL,
  QUESTION_COUNT,
  questionsFor,
  RUNS_PER_CELL,
  removeWho,
  setRunCount,
  TOOL_LABEL,
  TOOLS,
  type Tool,
  toggleRun,
} from "@named-local/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Paperclip, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form";
import { client, errorMessage, ok } from "@/lib/api";
import { keys } from "@/lib/queries";
import { uploadEvidence } from "@/lib/upload";
import { cn } from "@/lib/utils";

export type Cells = Record<string, GridCell>;

const label = (m: boolean | null) => (m === true ? "named" : m === false ? "not named" : "not run");

function cellSummary(q: number, tool: Tool, cell: GridCell) {
  const { runs, named } = cellCounts(cell);
  return runs === 0
    ? `Question ${q}, ${TOOL_LABEL[tool]}: no runs entered`
    : `Question ${q}, ${TOOL_LABEL[tool]}: named in ${named} of ${runs} runs`;
}

export function CheckGrid({
  leadId,
  checkId,
  city,
  trade,
  cells,
  onChange,
  suggestions,
}: {
  leadId: number;
  checkId: number | null;
  city: string | null;
  trade: string;
  cells: Cells;
  onChange: (key: string, next: GridCell) => void;
  suggestions: string[];
}) {
  const [sel, setSel] = useState<{ q: number; t: number }>({ q: 1, t: 0 });
  const refs = useRef(new Map<string, HTMLTableCellElement>());
  const hintId = useId();
  const tool = TOOLS[sel.t] as Tool;
  const keyOf = (q: number, t: number) => cellKey(q, TOOLS[t] as Tool);
  const cell = (q: number, t: number): GridCell => cells[keyOf(q, t)] ?? emptyCell();

  const focusCell = (q: number, t: number) => {
    const nq = Math.max(1, Math.min(QUESTION_COUNT, q));
    const nt = Math.max(0, Math.min(TOOLS.length - 1, t));
    setSel({ q: nq, t: nt });
    refs.current.get(`${nq}:${nt}`)?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent, q: number, t: number) => {
    if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
    const c = cell(q, t);
    const set = (n: GridCell) => onChange(keyOf(q, t), n);
    switch (e.key) {
      case "ArrowRight":
        focusCell(q, t + 1);
        break;
      case "ArrowLeft":
        focusCell(q, t - 1);
        break;
      case "ArrowDown":
        focusCell(q + 1, t);
        break;
      case "ArrowUp":
        focusCell(q - 1, t);
        break;
      case "Home":
        focusCell(q, 0);
        break;
      case "End":
        focusCell(q, TOOLS.length - 1);
        break;
      case "n":
        set(fillNext(c, true));
        break;
      case "m":
        set(fillNext(c, false));
        break;
      case "Backspace":
      case "Delete":
        set(clearLast(c));
        break;
      case "1":
      case "2":
      case "3":
      case "4":
      case "5":
        set(toggleRun(c, Number(e.key) - 1));
        break;
      case "w":
        document.getElementById("cell-who")?.focus();
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  return (
    <div className="flex flex-col gap-4">
      <p id={hintId} className="text-sm text-muted-foreground">
        Arrow keys move between cells.{" "}
        <kbd className="rounded border border-border px-1 font-mono text-xs">n</kbd> marks the next
        run <strong>named</strong>,{" "}
        <kbd className="rounded border border-border px-1 font-mono text-xs">m</kbd> marks it{" "}
        <strong>not named</strong>,{" "}
        <kbd className="rounded border border-border px-1 font-mono text-xs">1</kbd>–
        <kbd className="rounded border border-border px-1 font-mono text-xs">3</kbd> cycle one run,{" "}
        <kbd className="rounded border border-border px-1 font-mono text-xs">Backspace</kbd> undoes
        the last, <kbd className="rounded border border-border px-1 font-mono text-xs">w</kbd> edits
        who was named.
      </p>
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table
          // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: ARIA grid pattern with arrow-key navigation
          role="grid"
          aria-label="Check results: 10 questions by 4 tools, 3 runs each"
          aria-describedby={hintId}
          className="w-full min-w-[44rem] border-collapse text-sm"
        >
          <thead>
            <tr className="bg-muted">
              <th scope="col" className="px-3 py-2 text-left font-medium">
                Question
              </th>
              {TOOLS.map((t) => (
                <th key={t} scope="col" className="w-32 px-2 py-2 text-center font-medium">
                  {TOOL_LABEL[t]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {questionsFor(trade).map((text, i) => {
              const q = i + 1;
              return (
                <tr key={q} className="border-t border-border">
                  <th scope="row" className="px-3 py-2 text-left align-top font-normal">
                    <span className="mr-1 font-semibold tabular-nums">{q}.</span>
                    {text.replace("{city}", city ?? "[city]")}
                  </th>
                  {TOOLS.map((tl, t) => {
                    const c = cell(q, t);
                    const { runs, named } = cellCounts(c);
                    const active = sel.q === q && sel.t === t;
                    return (
                      <td
                        key={tl}
                        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: ARIA grid pattern (roving tabindex)
                        role="gridcell"
                        ref={(el) => {
                          if (el) refs.current.set(`${q}:${t}`, el);
                        }}
                        tabIndex={active ? 0 : -1}
                        aria-describedby={`cs-${q}-${t}`}
                        aria-selected={active}
                        onFocus={() => setSel({ q, t })}
                        onKeyDown={(e) => onKeyDown(e, q, t)}
                        className={cn("p-1.5 text-center align-top", active && "bg-accent")}
                      >
                        <span id={`cs-${q}-${t}`} className="sr-only">
                          {cellSummary(q, tl, c)}
                        </span>
                        <div className="flex items-center justify-center gap-1">
                          {c.marks.slice(0, Math.max(RUNS_PER_CELL, c.marks.length)).map((m, r) => (
                            <button
                              // biome-ignore lint/suspicious/noArrayIndexKey: runs are positional
                              key={r}
                              type="button"
                              tabIndex={-1}
                              aria-label={`Question ${q}, ${TOOL_LABEL[tl]}, run ${r + 1}: ${label(m)}. Activate to change.`}
                              onClick={() => {
                                onChange(keyOf(q, t), toggleRun(c, r));
                                setSel({ q, t });
                              }}
                              className={cn(
                                "flex h-7 w-7 items-center justify-center rounded border text-xs font-semibold",
                                m === true && "border-transparent bg-success text-background",
                                m === false && "border-border bg-muted text-muted-foreground",
                                m === null && "border-dashed border-border text-muted-foreground",
                              )}
                            >
                              {m === true ? (
                                <Check className="h-4 w-4" aria-hidden="true" />
                              ) : m === false ? (
                                <X className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                r + 1
                              )}
                            </button>
                          ))}
                        </div>
                        <p
                          className="mt-1 text-xs tabular-nums text-muted-foreground"
                          aria-hidden="true"
                        >
                          {runs === 0 ? "-" : `${named}/${runs}`}
                          {c.who.length > 0 ? ` · ${c.who.length} named` : ""}
                        </p>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <CellPanel
        key={`${sel.q}:${sel.t}`}
        leadId={leadId}
        checkId={checkId}
        q={sel.q}
        tool={tool}
        cell={cell(sel.q, sel.t)}
        onChange={(n) => onChange(keyOf(sel.q, sel.t), n)}
        suggestions={suggestions}
      />
    </div>
  );
}

function CellPanel({
  leadId,
  checkId,
  q,
  tool,
  cell,
  onChange,
  suggestions,
}: {
  leadId: number;
  checkId: number | null;
  q: number;
  tool: Tool;
  cell: GridCell;
  onChange: (c: GridCell) => void;
  suggestions: string[];
}) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const listId = useId();
  const evidence = useQuery({
    queryKey: keys.evidence(leadId),
    queryFn: () =>
      ok(client.GET("/api/admin/leads/{id}/evidence", { params: { path: { id: leadId } } })),
  });
  const attached = (evidence.data ?? []).filter((e) => e.q === q && e.tool === tool);

  const commit = () => {
    if (draft.trim()) onChange({ ...cell, who: addWho(cell.who, draft) });
    setDraft("");
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await uploadEvidence(leadId, file, { checkId, q, tool });
      await qc.invalidateQueries({ queryKey: keys.evidence(leadId) });
      toast.success("Screenshot attached");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const { runs, named } = cellCounts(cell);
  return (
    <section
      aria-label={`Details for question ${q}, ${TOOL_LABEL[tool]}`}
      className="rounded-lg border border-border bg-card p-4"
    >
      <h3 className="text-sm font-semibold">
        Question {q} · {TOOL_LABEL[tool]}{" "}
        <span className="font-normal text-muted-foreground">
          , named in {named} of {runs} runs
        </span>
      </h3>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="cell-who">Who was named instead (press Enter or comma)</Label>
          <ul className="flex flex-wrap gap-1.5" aria-label="Names recorded for this cell">
            {cell.who.map((w) => (
              <li
                key={w}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs"
              >
                {w}
                <button
                  type="button"
                  aria-label={`Remove ${w}`}
                  onClick={() => onChange({ ...cell, who: removeWho(cell.who, w) })}
                  className="rounded-full hover:bg-border"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <Input
            id="cell-who"
            list={listId}
            value={draft}
            autoComplete="off"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                commit();
              }
              e.stopPropagation();
            }}
          />
          <datalist id={listId}>
            {suggestions
              .filter((s) => !cell.who.includes(s))
              .map((s) => (
                <option key={s} value={s} />
              ))}
          </datalist>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="cell-sources">Sources the tool showed</Label>
          <Input
            id="cell-sources"
            value={cell.sources}
            maxLength={400}
            onChange={(e) => onChange({ ...cell, sources: e.target.value })}
            onKeyDown={(e) => e.stopPropagation()}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor="cell-runs" className="text-xs">
              Runs
            </Label>
            <Input
              id="cell-runs"
              type="number"
              min={RUNS_PER_CELL}
              max={MAX_RUNS_PER_CELL}
              value={cell.marks.length}
              className="w-20"
              onChange={(e) => onChange(setRunCount(cell, Number(e.target.value)))}
              onKeyDown={(e) => e.stopPropagation()}
            />
            <label
              className={cn(
                "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium hover:bg-muted",
                busy && "opacity-50",
              )}
            >
              <Paperclip className="h-4 w-4" aria-hidden="true" />
              {busy ? "Uploading…" : "Attach screenshot"}
              <input
                type="file"
                className="sr-only"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                disabled={busy}
                onChange={(e) => {
                  void upload(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <span className="text-xs text-muted-foreground">{attached.length} attached</span>
          </div>
          {checkId === null ? (
            <p className="text-xs text-muted-foreground">
              Attached files are saved to this lead now and linked to this question and tool.
            </p>
          ) : null}
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => onChange(emptyCell())}>
          Clear this cell
        </Button>
      </div>
    </section>
  );
}

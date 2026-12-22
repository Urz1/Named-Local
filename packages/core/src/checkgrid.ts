import { MAX_RUNS_PER_CELL, QUESTION_COUNT, RUNS_PER_CELL, TOOLS, type Tool } from "./constants";
import type { ResultCellInput } from "./schemas";
import { cleanName, nameKey, splitWho } from "./who";

/** One run of one question on one tool: named, not named, or not run yet. */
export type RunMark = boolean | null;

export interface GridCell {
  /** At least RUNS_PER_CELL entries; up to MAX_RUNS_PER_CELL. */
  marks: RunMark[];
  who: string[];
  sources: string;
}

export const cellKey = (q: number, tool: Tool): string => `${q}:${tool}`;

export const emptyCell = (): GridCell => ({
  marks: Array.from({ length: RUNS_PER_CELL }, () => null),
  who: [],
  sources: "",
});

/** null -> named -> not named -> null. */
export function cycleMark(m: RunMark): RunMark {
  return m === null ? true : m === true ? false : null;
}

export function toggleRun(cell: GridCell, run: number): GridCell {
  if (run < 0 || run >= cell.marks.length) return cell;
  const marks = cell.marks.slice();
  marks[run] = cycleMark(marks[run] ?? null);
  return { ...cell, marks };
}

/** Fills the first empty run with `mark`. A full cell is returned unchanged. */
export function fillNext(cell: GridCell, mark: boolean): GridCell {
  const i = cell.marks.indexOf(null);
  if (i < 0) return cell;
  const marks = cell.marks.slice();
  marks[i] = mark;
  return { ...cell, marks };
}

/** Clears the last filled run. */
export function clearLast(cell: GridCell): GridCell {
  let i = cell.marks.length - 1;
  while (i >= 0 && cell.marks[i] === null) i--;
  if (i < 0) return cell;
  const marks = cell.marks.slice();
  marks[i] = null;
  return { ...cell, marks };
}

export function setRunCount(cell: GridCell, count: number): GridCell {
  const n = Math.max(RUNS_PER_CELL, Math.min(MAX_RUNS_PER_CELL, Math.floor(count)));
  if (n === cell.marks.length) return cell;
  const marks =
    n > cell.marks.length
      ? [...cell.marks, ...Array.from({ length: n - cell.marks.length }, () => null)]
      : cell.marks.slice(0, n);
  return { ...cell, marks };
}

export function cellCounts(cell: GridCell): { runs: number; named: number } {
  let runs = 0;
  let named = 0;
  for (const m of cell.marks) {
    if (m === null) continue;
    runs++;
    if (m) named++;
  }
  return { runs, named };
}

/** Adds a competitor name once (case/punctuation-insensitive). Returns the same array if nothing changed. */
export function addWho(who: readonly string[], raw: string): string[] {
  const added = splitWho(raw);
  if (added.length === 0) return who.slice();
  const keys = new Set(who.map(nameKey));
  const out = who.slice();
  for (const n of added) {
    if (!keys.has(nameKey(n))) {
      keys.add(nameKey(n));
      out.push(n);
    }
  }
  return out;
}

export function removeWho(who: readonly string[], name: string): string[] {
  const k = nameKey(name);
  return who.filter((w) => nameKey(w) !== k);
}

/** Stored result -> editable cell. Order of marks is not stored, so named runs come first. */
export function cellFromResult(r: {
  runs: number;
  named: number;
  who?: string | null;
  sources?: string | null;
}): GridCell {
  const runs = Math.max(0, Math.min(MAX_RUNS_PER_CELL, Math.floor(r.runs)));
  const named = Math.max(0, Math.min(runs, Math.floor(r.named)));
  const filled: RunMark[] = [
    ...Array.from({ length: named }, () => true as const),
    ...Array.from({ length: runs - named }, () => false as const),
  ];
  const pad = Math.max(0, RUNS_PER_CELL - filled.length);
  return {
    marks: [...filled, ...Array.from({ length: pad }, () => null)],
    who: splitWho(r.who ?? null),
    sources: r.sources ?? "",
  };
}

/** Editable cell -> API result, or null while no run has been entered. */
export function cellToResult(q: number, tool: Tool, cell: GridCell): ResultCellInput | null {
  const { runs, named } = cellCounts(cell);
  if (runs === 0) return null;
  const who = cell.who.map(cleanName).filter(Boolean).join(", ");
  return {
    q,
    tool,
    runs,
    named,
    who: who === "" ? null : who,
    sources: cell.sources.trim() === "" ? null : cell.sources.trim(),
  };
}

export function gridToResults(cells: Readonly<Record<string, GridCell>>): ResultCellInput[] {
  const out: ResultCellInput[] = [];
  for (let q = 1; q <= QUESTION_COUNT; q++) {
    for (const tool of TOOLS) {
      const c = cells[cellKey(q, tool)];
      const r = c ? cellToResult(q, tool, c) : null;
      if (r) out.push(r);
    }
  }
  return out;
}

export function gridFromResults(
  results: readonly {
    q: number;
    tool: Tool;
    runs: number;
    named: number;
    who?: string | null;
    sources?: string | null;
  }[],
): Record<string, GridCell> {
  const out: Record<string, GridCell> = {};
  for (const r of results) out[cellKey(r.q, r.tool)] = cellFromResult(r);
  return out;
}

/** "87 / 120 runs": how much of the baseline matrix has been entered. */
export function gridProgress(cells: Readonly<Record<string, GridCell>>): {
  entered: number;
  expected: number;
  cellsDone: number;
  cellsTotal: number;
} {
  let entered = 0;
  let cellsDone = 0;
  for (const c of Object.values(cells)) {
    const { runs } = cellCounts(c);
    entered += runs;
    if (runs >= RUNS_PER_CELL) cellsDone++;
  }
  return {
    entered,
    expected: QUESTION_COUNT * TOOLS.length * RUNS_PER_CELL,
    cellsDone,
    cellsTotal: QUESTION_COUNT * TOOLS.length,
  };
}

/** Names seen before, most frequent first, for autocomplete. Case-insensitive de-duplication. */
export function whoSuggestions(history: readonly string[], limit = 50): string[] {
  const seen = new Map<string, { name: string; n: number }>();
  for (const raw of history) {
    for (const name of splitWho(raw)) {
      const k = nameKey(name);
      const e = seen.get(k);
      if (e) e.n++;
      else seen.set(k, { name, n: 1 });
    }
  }
  return [...seen.values()]
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((e) => e.name);
}

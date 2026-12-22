import { describe, expect, it } from "vitest";
import {
  addWho,
  cellCounts,
  cellFromResult,
  cellKey,
  cellToResult,
  clearLast,
  cycleMark,
  emptyCell,
  fillNext,
  gridFromResults,
  gridProgress,
  gridToResults,
  removeWho,
  setRunCount,
  toggleRun,
  whoSuggestions,
} from "./checkgrid";
import { checkInputSchema, resultCellInputSchema } from "./schemas";
import { scoreCheck } from "./scoring";

describe("run marks", () => {
  it("cycles empty -> named -> not named -> empty", () => {
    expect(cycleMark(null)).toBe(true);
    expect(cycleMark(true)).toBe(false);
    expect(cycleMark(false)).toBeNull();
  });
  it("toggles one run and ignores out-of-range runs", () => {
    const c = toggleRun(emptyCell(), 1);
    expect(c.marks).toEqual([null, true, null]);
    expect(toggleRun(c, 7)).toBe(c);
    expect(toggleRun(c, -1)).toBe(c);
  });
  it("fills the next empty run and clears the last filled one", () => {
    let c = fillNext(emptyCell(), true);
    c = fillNext(c, false);
    expect(c.marks).toEqual([true, false, null]);
    expect(clearLast(c).marks).toEqual([true, null, null]);
    expect(fillNext(fillNext(c, true), true)).toEqual({ ...c, marks: [true, false, true] });
    const full = fillNext(fillNext(c, true), true);
    expect(fillNext(full, true)).toBe(full);
    expect(clearLast(emptyCell()).marks).toEqual([null, null, null]);
  });
  it("counts runs and named", () => {
    expect(cellCounts({ ...emptyCell(), marks: [true, false, null] })).toEqual({
      runs: 2,
      named: 1,
    });
  });
  it("changes the run count within 3..20", () => {
    expect(setRunCount(emptyCell(), 5).marks).toHaveLength(5);
    expect(setRunCount(emptyCell(), 1).marks).toHaveLength(3);
    expect(setRunCount(emptyCell(), 99).marks).toHaveLength(20);
    const c = emptyCell();
    expect(setRunCount(c, 3)).toBe(c);
    expect(setRunCount({ ...c, marks: [true, false, true, true, null] }, 4).marks).toEqual([
      true,
      false,
      true,
      true,
    ]);
  });
});

describe("who chips", () => {
  it("adds once, case/punctuation-insensitively, and splits pasted lists", () => {
    let w = addWho([], "Blue Wave Pools, Crystal & Sons");
    expect(w).toEqual(["Blue Wave Pools", "Crystal & Sons"]);
    w = addWho(w, "blue wave pools");
    w = addWho(w, "Crystal and Sons");
    expect(w).toHaveLength(2);
    expect(addWho(w, "  ")).toEqual(w);
  });
  it("removes by comparison key", () => {
    expect(removeWho(["Blue Wave", "Other"], "blue wave")).toEqual(["Other"]);
  });
  it("suggests the most frequent names first", () => {
    expect(whoSuggestions(["A Pools, B Pools", "b pools", "C Pools, B Pools"])).toEqual([
      "B Pools",
      "A Pools",
      "C Pools",
    ]);
    expect(whoSuggestions(["A", "B", "C"], 2)).toHaveLength(2);
  });
});

describe("conversion to and from API results", () => {
  it("round-trips counts and names", () => {
    const cell = cellFromResult({ runs: 3, named: 2, who: "A Pools; B Pools", sources: "maps" });
    expect(cell.marks).toEqual([true, true, false]);
    expect(cell.who).toEqual(["A Pools", "B Pools"]);
    expect(cellToResult(4, "gemini", cell)).toEqual({
      q: 4,
      tool: "gemini",
      runs: 3,
      named: 2,
      who: "A Pools, B Pools",
      sources: "maps",
    });
  });
  it("pads short results to 3 runs and clamps nonsense", () => {
    expect(cellFromResult({ runs: 1, named: 5 }).marks).toEqual([true, null, null]);
    expect(cellFromResult({ runs: 50, named: -1 }).marks).toHaveLength(20);
  });
  it("an untouched cell produces no result; a cell with only misses does", () => {
    expect(cellToResult(1, "google", emptyCell())).toBeNull();
    expect(
      cellToResult(1, "google", { ...emptyCell(), marks: [false, false, false] }),
    ).toMatchObject({ runs: 3, named: 0, who: null, sources: null });
  });
  it("produces results the API schema accepts, ordered by question then tool", () => {
    const cells = {
      [cellKey(2, "google")]: { ...emptyCell(), marks: [true, true, true] },
      [cellKey(1, "perplexity")]: { ...emptyCell(), marks: [false, null, null] },
      [cellKey(1, "chatgpt")]: { ...emptyCell(), marks: [true, false, false] },
    };
    const results = gridToResults(cells);
    expect(results.map((r) => `${r.q}:${r.tool}`)).toEqual([
      "1:chatgpt",
      "1:perplexity",
      "2:google",
    ]);
    for (const r of results) expect(resultCellInputSchema.safeParse(r).success).toBe(true);
    const check = checkInputSchema.safeParse({
      kind: "baseline",
      date: "2026-12-20",
      results,
      gbp: 10,
      revs: 5,
      listings: 5,
      website: 5,
    });
    expect(check.success).toBe(true);
  });
  it("live score from the grid equals the server's formula (40 x named / runs)", () => {
    const cells = gridFromResults([
      { q: 1, tool: "chatgpt", runs: 3, named: 3 },
      { q: 2, tool: "gemini", runs: 3, named: 0 },
    ]);
    const s = scoreCheck(gridToResults(cells), { gbp: 10, revs: 5, listings: 5, website: 5 });
    expect(s).toMatchObject({ named: 3, runs: 6, ai: 20, total: 45 });
  });
});

describe("progress", () => {
  it("measures the entered share of the 120-run baseline", () => {
    expect(gridProgress({})).toEqual({ entered: 0, expected: 120, cellsDone: 0, cellsTotal: 40 });
    const p = gridProgress({
      a: { ...emptyCell(), marks: [true, true, true] },
      b: { ...emptyCell(), marks: [true, null, null] },
    });
    expect(p).toMatchObject({ entered: 4, cellsDone: 1 });
  });
});

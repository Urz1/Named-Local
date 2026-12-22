import { describe, expect, it } from "vitest";
import { REVIEW_KEYS, reviewKey, stepCell, stepIndex } from "./assist-keys";

describe("reviewKey", () => {
  it("maps every documented key", () => {
    expect(reviewKey("j")).toEqual({ type: "move", delta: 1 });
    expect(reviewKey("ArrowDown")).toEqual({ type: "move", delta: 1 });
    expect(reviewKey("k")).toEqual({ type: "move", delta: -1 });
    expect(reviewKey("ArrowUp")).toEqual({ type: "move", delta: -1 });
    expect(reviewKey("]")).toEqual({ type: "move_cell", delta: 1 });
    expect(reviewKey("[")).toEqual({ type: "move_cell", delta: -1 });
    expect(reviewKey("Enter")).toEqual({ type: "verify" });
    expect(reviewKey("v")).toEqual({ type: "verify" });
    expect(reviewKey("V")).toEqual({ type: "verify_cell" });
    expect(reviewKey("y")).toEqual({ type: "verify_named", named: true, addAlias: false });
    expect(reviewKey("n")).toEqual({ type: "verify_named", named: false, addAlias: false });
    expect(reviewKey("a")).toEqual({ type: "verify_named", named: true, addAlias: true });
    expect(reviewKey("x")).toEqual({ type: "reject" });
    expect(reviewKey("u")).toEqual({ type: "reset" });
  });
  it("ignores other keys", () => {
    for (const k of ["q", "Escape", "Tab", "1", " "]) expect(reviewKey(k)).toBeNull();
  });
  it("documents each key family", () => {
    expect(REVIEW_KEYS.length).toBeGreaterThanOrEqual(7);
  });
});

describe("stepIndex / stepCell", () => {
  it("clamps inside the list", () => {
    expect(stepIndex(0, -1, 5)).toBe(0);
    expect(stepIndex(4, 1, 5)).toBe(4);
    expect(stepIndex(2, 1, 5)).toBe(3);
    expect(stepIndex(0, 1, 0)).toBe(0);
  });
  const cells = ["1:a", "1:a", "1:a", "1:b", "1:b", "2:a"];
  it("jumps to the first run of the next / previous cell", () => {
    expect(stepCell(1, 1, cells)).toBe(3);
    expect(stepCell(3, 1, cells)).toBe(5);
    expect(stepCell(5, -1, cells)).toBe(3);
    expect(stepCell(4, -1, cells)).toBe(0);
  });
  it("stays put at the ends and on an empty list", () => {
    expect(stepCell(5, 1, cells)).toBe(5);
    expect(stepCell(0, -1, cells)).toBe(0);
    expect(stepCell(0, 1, [])).toBe(0);
  });
});

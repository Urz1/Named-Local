/**
 * Keyboard map of the assisted-check review screen. Pure, so it is tested without a browser and the
 * on-screen legend is generated from the same table.
 */
export type ReviewIntent =
  | { type: "move"; delta: 1 | -1 }
  | { type: "move_cell"; delta: 1 | -1 }
  | { type: "verify" }
  | { type: "verify_named"; named: boolean; addAlias: boolean }
  | { type: "reject" }
  | { type: "reset" }
  | { type: "verify_cell" };

export const REVIEW_KEYS: readonly { keys: string; does: string }[] = [
  { keys: "j / k  or  ↓ / ↑", does: "next / previous run" },
  { keys: "] / [", does: "next / previous question-tool cell" },
  { keys: "Enter  or  v", does: "verify as parsed" },
  { keys: "y / n", does: "verify as named / not named (use for a similar name)" },
  { keys: "a", does: "named, and remember the similar name as an alias" },
  { keys: "Shift+V", does: "verify every undecided run in this cell" },
  { keys: "x", does: "reject (leave out of the score)" },
  { keys: "u", does: "undo the review" },
];

/** null = not a review key. Callers must not call this while a text field has focus. */
export function reviewKey(key: string): ReviewIntent | null {
  switch (key) {
    case "j":
    case "ArrowDown":
      return { type: "move", delta: 1 };
    case "k":
    case "ArrowUp":
      return { type: "move", delta: -1 };
    case "]":
      return { type: "move_cell", delta: 1 };
    case "[":
      return { type: "move_cell", delta: -1 };
    case "Enter":
    case "v":
      return { type: "verify" };
    case "V":
      return { type: "verify_cell" };
    case "y":
      return { type: "verify_named", named: true, addAlias: false };
    case "n":
      return { type: "verify_named", named: false, addAlias: false };
    case "a":
      return { type: "verify_named", named: true, addAlias: true };
    case "x":
      return { type: "reject" };
    case "u":
      return { type: "reset" };
    default:
      return null;
  }
}

/** Index of the next/previous run after `from`, staying inside [0, count). */
export function stepIndex(from: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, from + delta));
}

/** Index of the first run of the next/previous (q, tool) cell. `cells[i]` is run i's cell key. */
export function stepCell(from: number, delta: 1 | -1, cells: readonly string[]): number {
  if (cells.length === 0) return 0;
  const here = cells[from];
  let i = from;
  while (i >= 0 && i < cells.length && cells[i] === here) i += delta;
  if (i < 0 || i >= cells.length) return from;
  if (delta === -1) {
    const target = cells[i];
    while (i > 0 && cells[i - 1] === target) i--;
  }
  return i;
}

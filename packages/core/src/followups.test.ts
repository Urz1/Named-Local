import { describe, expect, it } from "vitest";
import { followUps } from "./followups";

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 22);
const lead = (
  id: number,
  status: "new" | "checked" | "contacted" | "won" | "lost" | "call",
  ageDays: number,
) => ({
  id,
  business: `B${id}`,
  city: null,
  status,
  updatedAt: now - ageDays * DAY,
});

describe("followUps", () => {
  it("skips won/lost, flags new/checked always, others after 2 days; longest first", () => {
    const out = followUps(
      [
        lead(1, "won", 9),
        lead(2, "lost", 9),
        lead(3, "new", 0),
        lead(4, "checked", 1),
        lead(5, "contacted", 1),
        lead(6, "call", 5),
      ],
      now,
    );
    expect(out.map((o) => o.id)).toEqual([6, 4, 3]);
    expect(out.find((o) => o.id === 3)?.reason).toBe("New lead — no contact yet");
    expect(out.find((o) => o.id === 4)?.reason).toBe("Checked — send the report");
    expect(out.find((o) => o.id === 6)?.reason).toBe("No update in 5 days");
  });
});

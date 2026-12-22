import { describe, expect, it } from "vitest";
import { buildDigest, dueRechecks, type RecheckSubject } from "./rechecks";

const s = (over: Partial<RecheckSubject> = {}): RecheckSubject => ({
  leadId: 1,
  business: "Blue Wave",
  city: "Phoenix",
  baselineDate: "2026-01-01", // day 14 = 01-15, day 30 = 01-31
  done: ["baseline"],
  ...over,
});

describe("dueRechecks", () => {
  it("lists a re-check from the day before it is due", () => {
    expect(dueRechecks([s()], "2026-01-13")).toEqual([]);
    expect(dueRechecks([s()], "2026-01-14")).toEqual([
      {
        leadId: 1,
        business: "Blue Wave",
        city: "Phoenix",
        kind: "day14",
        dueDate: "2026-01-15",
        daysOverdue: -1,
      },
    ]);
  });

  it("is due today, then overdue, until the check is recorded", () => {
    expect(dueRechecks([s()], "2026-01-15")[0]?.daysOverdue).toBe(0);
    expect(dueRechecks([s()], "2026-01-20")[0]?.daysOverdue).toBe(5);
    expect(dueRechecks([s({ done: ["baseline", "day14"] })], "2026-01-20")).toEqual([]);
  });

  it("lists day 14 and day 30 together when both are outstanding", () => {
    expect(dueRechecks([s()], "2026-02-05").map((r) => [r.kind, r.daysOverdue])).toEqual([
      ["day14", 21],
      ["day30", 5],
    ]);
  });

  it("a recorded day 30 closes day 14 too", () => {
    expect(dueRechecks([s({ done: ["baseline", "day30"] })], "2026-02-05")).toEqual([]);
  });

  it("ignores leads with no baseline", () => {
    expect(dueRechecks([s({ baselineDate: null, done: [] })], "2026-02-05")).toEqual([]);
  });

  it("sorts most overdue first, then by name, deterministically", () => {
    const out = dueRechecks(
      [
        s({ leadId: 2, business: "Zed" }),
        s({ leadId: 3, business: "Aqua" }),
        s({ leadId: 4, business: "Old", baselineDate: "2025-12-01", done: ["baseline", "day14"] }),
      ],
      "2026-01-16",
    );
    expect(out.map((r) => r.business)).toEqual(["Old", "Aqua", "Zed"]);
  });
});

describe("buildDigest", () => {
  const re = dueRechecks([s()], "2026-01-16");

  it("is null when nothing is due, so no empty email is sent", () => {
    expect(buildDigest([], [], "2026-01-16")).toBeNull();
  });

  it("lists re-checks and follow-ups, with links when an app URL is given", () => {
    const d = buildDigest(
      re,
      [
        { leadId: 9, business: "Sun", nextFollowUp: "2026-01-10", overdue: true },
        { leadId: 8, business: "Moon", nextFollowUp: "2026-01-16", overdue: false },
      ],
      "2026-01-16",
      "https://app.test/",
    );
    expect(d?.count).toBe(3);
    expect(d?.subject).toBe("Due today: 1 re-check, 2 follow-ups");
    expect(d?.text).toContain(
      "Blue Wave (Phoenix): Day 14, 1 day overdue https://app.test/leads/1",
    );
    expect(d?.text).toContain("Sun: overdue since 2026-01-10 https://app.test/leads/9");
    expect(d?.text).toContain("Moon: planned for 2026-01-16");
  });

  it("describes due today and due tomorrow, and works without a city or link", () => {
    const today = dueRechecks([s({ city: null })], "2026-01-15");
    expect(buildDigest(today, [], "2026-01-15")?.text).toContain("Blue Wave: Day 14, due today");
    const tomorrow = dueRechecks(
      [s({ baselineDate: "2026-01-02", done: ["baseline", "day14"] })],
      "2026-01-31",
    );
    expect(buildDigest(tomorrow, [], "2026-01-31")?.text).toContain("Day 30, due tomorrow");
  });

  it("subject pluralises", () => {
    const two = dueRechecks([s(), s({ leadId: 2, business: "B" })], "2026-01-15");
    expect(buildDigest(two, [], "2026-01-15")?.subject).toBe("Due today: 2 re-checks");
  });
});

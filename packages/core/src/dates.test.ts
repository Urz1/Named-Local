import { describe, expect, it } from "vitest";
import {
  addDays,
  daysBetween,
  daysSince,
  isIsoDate,
  parseLegacyTime,
  recheckDates,
  toIsoDate,
} from "./dates";

describe("dates", () => {
  it("validates real calendar dates only", () => {
    expect(isIsoDate("2026-12-21")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-2-3")).toBe(false);
    expect(isIsoDate("tomorrow")).toBe(false);
  });
  it("toIsoDate is UTC", () => expect(toIsoDate(Date.UTC(2027, 0, 4, 23, 59))).toBe("2027-01-04"));
  it("addDays crosses month and year, and leap days", () => {
    expect(addDays("2026-12-21", 14)).toBe("2027-01-04");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2026-12-21", -21)).toBe("2026-11-30");
    expect(() => addDays("nope", 1)).toThrow(RangeError);
  });
  it("daysBetween", () => {
    expect(daysBetween("2026-12-21", "2027-01-04")).toBe(14);
    expect(daysBetween("2027-01-04", "2026-12-21")).toBe(-14);
    expect(() => daysBetween("x", "2026-12-21")).toThrow(RangeError);
  });
  it("recheckDates: day 14 and day 30 from baseline", () => {
    expect(recheckDates("2026-12-21")).toEqual({ day14: "2027-01-04", day30: "2027-01-20" });
  });
  it("daysSince never negative and tolerates missing", () => {
    expect(daysSince(null, 1000)).toBe(0);
    expect(daysSince(undefined, 1000)).toBe(0);
    expect(daysSince(Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 4, 5))).toBe(3);
    expect(daysSince(Date.UTC(2026, 0, 4), Date.UTC(2026, 0, 1))).toBe(0);
  });
  it("parseLegacyTime", () => {
    expect(parseLegacyTime("2026-12-21T10:00:00.000Z")).toBe(Date.UTC(2026, 11, 21, 10));
    expect(parseLegacyTime("garbage")).toBeNull();
    expect(parseLegacyTime("")).toBeNull();
    expect(parseLegacyTime(5)).toBeNull();
  });
});

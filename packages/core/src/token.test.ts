import { describe, expect, it } from "vitest";
import {
  generateReportToken,
  REPORT_TOKEN_BYTES,
  REPORT_TOKEN_LOOKUP_RE,
  REPORT_TOKEN_RE,
} from "./token";

describe("generateReportToken", () => {
  it("is 128-bit lowercase hex", () => {
    const t = generateReportToken();
    expect(t).toHaveLength(32);
    expect(REPORT_TOKEN_RE.test(t)).toBe(true);
    expect(REPORT_TOKEN_BYTES * 8).toBe(128);
  });
  it("uses the supplied random source", () => {
    expect(generateReportToken((a) => a.fill(0xab))).toBe("ab".repeat(16));
  });
  it("does not repeat (1000 draws)", () => {
    expect(new Set(Array.from({ length: 1000 }, () => generateReportToken())).size).toBe(1000);
  });
  it("lookup regex accepts new and legacy 24-char tokens, rejects short or odd ones", () => {
    expect(REPORT_TOKEN_LOOKUP_RE.test(generateReportToken())).toBe(true);
    expect(REPORT_TOKEN_LOOKUP_RE.test("a".repeat(24))).toBe(true);
    expect(REPORT_TOKEN_LOOKUP_RE.test("doesnotexist123")).toBe(false);
    expect(REPORT_TOKEN_LOOKUP_RE.test("../etc/passwd")).toBe(false);
  });
});

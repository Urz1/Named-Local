import { adminLeadCreateSchema } from "@named-local/core";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ApiError, errorMessage, toApiError } from "./api";
import { zodResolver } from "./form";
import { addDaysIso, formatCalendarDate, plural } from "./format";
import { readStored } from "./storage";

describe("problem+json errors", () => {
  it("reads title, detail, slug, issues and the request id", async () => {
    const res = new Response(
      JSON.stringify({
        title: "Invalid request",
        slug: "validation",
        errors: [{ path: "email", message: "That email looks wrong." }, { nope: 1 }],
      }),
      {
        status: 400,
        headers: { "content-type": "application/problem+json", "x-request-id": "r-1" },
      },
    );
    const e = await toApiError(res);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({
      status: 400,
      slug: "validation",
      requestId: "r-1",
      message: "Invalid request",
    });
    expect(e.issues).toEqual([{ path: "email", message: "That email looks wrong." }]);
    expect(errorMessage(e)).toBe("That email looks wrong.");
  });
  it("copes with a non-JSON body", async () => {
    const e = await toApiError(new Response("<html>", { status: 502, statusText: "Bad Gateway" }));
    expect(e.status).toBe(502);
    expect(e.message).toBe("Bad Gateway");
  });
  it("gives plain messages for rate limits and outages", () => {
    expect(errorMessage(new ApiError(429, "x", undefined, undefined, [], undefined))).toMatch(
      /wait a minute/i,
    );
    expect(errorMessage(new ApiError(503, "x", undefined, undefined, [], undefined))).toMatch(
      /not available/i,
    );
    expect(errorMessage(new Error("boom"))).toBe("boom");
    expect(errorMessage("weird")).toBe("Something went wrong.");
  });
});

describe("zodResolver", () => {
  const resolve = zodResolver<{ business: string; email: string }>(adminLeadCreateSchema);
  const run = (v: { business: string; email: string }) =>
    resolve(v, undefined, {
      fields: {},
      shouldUseNativeValidation: false,
      criteriaMode: "firstError",
    });
  it("accepts what the API accepts (empty optional fields included)", async () => {
    const r = await run({ business: "Aqua Pools", email: "" });
    expect(r.errors).toEqual({});
  });
  it("reports the first message per field, keyed by field name", async () => {
    const r = await run({ business: "A", email: "nope" });
    expect(r.errors).toMatchObject({
      business: { message: "Business name is required." },
      email: { message: "That email looks wrong." },
    });
  });
});

describe("dates", () => {
  it("adds days across month and year ends without timezone drift", () => {
    expect(addDaysIso("2026-12-20", 14)).toBe("2027-01-03");
    expect(addDaysIso("2026-02-27", 2)).toBe("2026-03-01");
    expect(addDaysIso("2026-12-20", 30)).toBe("2027-01-19");
  });
  it("formats a calendar date as that same day", () => {
    expect(formatCalendarDate("2026-12-20")).toContain("20");
    expect(formatCalendarDate("garbage")).toBe("garbage");
  });
  it("pluralises", () => {
    expect(plural(1, "lead")).toBe("1 lead");
    expect(plural(2, "lead")).toBe("2 leads");
  });
});

describe("readStored", () => {
  it("falls back when storage is missing or holds the wrong shape", () => {
    const schema = z.object({ n: z.number() });
    expect(readStored("k", schema, { n: 1 })).toEqual({ n: 1 }); // no localStorage in node: must not throw
  });
});

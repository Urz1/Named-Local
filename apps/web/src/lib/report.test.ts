import { describe, expect, it, vi } from "vitest";
import { fetchReport, formatDay, isLikelyBot, isValidToken, pdfUrl, reportHeaders } from "./report";

const TOKEN = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
const score = {
  kind: "baseline",
  date: "2026-12-20",
  ai: 4,
  gbp: 10,
  revs: 5,
  listings: 4,
  website: 6,
  total: 29,
  named: 1,
  runs: 3,
  share: 33,
};
const okBody = {
  business: "Blue Wave Pools",
  city: "Tampa",
  date: "2026-12-21",
  summary: "s",
  gaps: [],
  next: "",
  score,
  baseline: score,
  current: score,
  checks: [score],
  done: [],
  competitors: [],
  evidence: [],
};
const respond = (status: number, body?: unknown) =>
  vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );

describe("fetchReport", () => {
  it("forwards the visitor's address with the shared secret, and sends neither when unset", async () => {
    const f = respond(200, okBody);
    await fetchReport(TOKEN, {
      apiUrl: "https://api.test",
      countView: false,
      fetcher: f,
      client: { ip: "203.0.113.9", secret: "web-shared-secret-0123456789" },
    });
    const sent = new Headers(f.mock.calls[0]?.[1]?.headers);
    expect(sent.get("x-nl-client-ip")).toBe("203.0.113.9");
    expect(sent.get("x-nl-web-secret")).toBe("web-shared-secret-0123456789");

    const g = respond(200, okBody);
    await fetchReport(TOKEN, {
      apiUrl: "https://api.test",
      countView: false,
      fetcher: g,
      client: { ip: "203.0.113.9", secret: "" },
    });
    const bare = new Headers(g.mock.calls[0]?.[1]?.headers);
    expect(bare.has("x-nl-client-ip")).toBe(false);
    expect(bare.has("x-nl-web-secret")).toBe(false);
  });

  it("returns the parsed report and asks for a receipt only when told to", async () => {
    const f = respond(200, okBody);
    const r = await fetchReport(TOKEN, {
      apiUrl: "https://api.test/",
      countView: true,
      fetcher: f,
    });
    expect(r.kind).toBe("ok");
    expect(f.mock.calls[0]?.[0]).toBe(`https://api.test/api/report/${TOKEN}?view=1`);
    const g = respond(200, okBody);
    await fetchReport(TOKEN, { apiUrl: "https://api.test", countView: false, fetcher: g });
    expect(g.mock.calls[0]?.[0]).toBe(`https://api.test/api/report/${TOKEN}`);
  });

  it("treats 404, 400 and malformed tokens as the same 'gone' without calling the API for bad tokens", async () => {
    const f = respond(404);
    expect(
      (await fetchReport(TOKEN, { apiUrl: "https://api.test", countView: false, fetcher: f })).kind,
    ).toBe("gone");
    expect(
      (
        await fetchReport(TOKEN, {
          apiUrl: "https://api.test",
          countView: false,
          fetcher: respond(400),
        })
      ).kind,
    ).toBe("gone");
    const never = respond(200, okBody);
    for (const bad of ["", "abc", "../../etc/passwd", `${TOKEN}/x`, "A".repeat(32)]) {
      expect(
        (await fetchReport(bad, { apiUrl: "https://api.test", countView: false, fetcher: never }))
          .kind,
      ).toBe("gone");
    }
    expect(never).not.toHaveBeenCalled();
  });

  it("never calls an outage 'no longer available'", async () => {
    const down = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      throw new Error("network");
    });
    expect(
      await fetchReport(TOKEN, { apiUrl: "https://api.test", countView: false, fetcher: down }),
    ).toEqual({ kind: "unavailable", reason: "api-error" });
    expect(
      await fetchReport(TOKEN, {
        apiUrl: "https://api.test",
        countView: false,
        fetcher: respond(500),
      }),
    ).toEqual({ kind: "unavailable", reason: "api-error" });
    expect(
      await fetchReport(TOKEN, {
        apiUrl: "https://api.test",
        countView: false,
        fetcher: respond(429),
      }),
    ).toEqual({ kind: "unavailable", reason: "api-error" });
    expect(await fetchReport(TOKEN, { apiUrl: "", countView: false })).toEqual({
      kind: "unavailable",
      reason: "not-configured",
    });
    const junk = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response("<html>", { status: 200 }),
    );
    expect(
      await fetchReport(TOKEN, { apiUrl: "https://api.test", countView: false, fetcher: junk }),
    ).toEqual({ kind: "unavailable", reason: "bad-response" });
    expect(
      await fetchReport(TOKEN, {
        apiUrl: "https://api.test",
        countView: false,
        fetcher: respond(200, { business: 1 }),
      }),
    ).toEqual({ kind: "unavailable", reason: "bad-response" });
  });

  it("drops any field the public schema does not declare", async () => {
    const polluted = { ...okBody, email: "leak@example.test", phone: "555-0100" };
    const r = await fetchReport(TOKEN, {
      apiUrl: "https://api.test",
      countView: false,
      fetcher: respond(200, polluted),
    });
    expect(r.kind === "ok" && JSON.stringify(r.report)).not.toMatch(/leak@|555-0100/);
  });
});

describe("isLikelyBot", () => {
  it("does not count mail scanners, previewers or prefetches as the client opening the report", () => {
    for (const ua of [
      "Slackbot-LinkExpanding 1.0",
      "facebookexternalhit/1.1",
      "WhatsApp/2.23",
      "Mozilla/5.0 (compatible; Googlebot/2.1)",
      "curl/8.4",
      "Mozilla/5.0 HeadlessChrome/120",
      "",
    ])
      expect(isLikelyBot(ua), ua).toBe(true);
    expect(isLikelyBot(null)).toBe(true);
    expect(
      isLikelyBot(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Mobile Safari",
        "prefetch",
      ),
    ).toBe(true);
  });
  it("counts ordinary browsers", () => {
    expect(
      isLikelyBot(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
      ),
    ).toBe(false);
    expect(
      isLikelyBot(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Version/17.0 Mobile Safari/604.1",
      ),
    ).toBe(false);
  });
});

describe("isValidToken / pdfUrl / reportHeaders", () => {
  it("accepts only the token format", () => {
    expect(isValidToken(TOKEN)).toBe(true);
    expect(isValidToken(undefined)).toBe(false);
    expect(isValidToken("short")).toBe(false);
  });
  it("builds the PDF address on the API", () => {
    expect(pdfUrl("https://api.test/", TOKEN)).toBe(`https://api.test/api/report/${TOKEN}/pdf`);
  });
  it("is private, unindexed, referrer-less and script-free, with images from the API only", () => {
    const h = reportHeaders("https://api.test/some/path");
    expect(h["cache-control"]).toBe("private, no-store");
    expect(h["x-robots-tag"]).toContain("noindex");
    expect(h["referrer-policy"]).toBe("no-referrer");
    expect(h["content-security-policy"]).toContain("script-src 'none'");
    expect(h["content-security-policy"]).toContain("img-src 'self' data: https://api.test;");
    expect(h["content-security-policy"]).not.toContain("some/path");
    expect(reportHeaders("")["content-security-policy"]).toContain("img-src 'self' data:;");
  });
});

describe("formatDay", () => {
  it("formats calendar dates in UTC and leaves anything else alone", () => {
    expect(formatDay("2027-01-04")).toBe("January 4, 2027");
    expect(formatDay("2026-12-31")).toBe("December 31, 2026");
    expect(formatDay("")).toBe("");
    expect(formatDay("2027-13-45")).toBe("2027-13-45");
    expect(formatDay("tomorrow")).toBe("tomorrow");
  });
});

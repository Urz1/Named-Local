import { type PublicReport, REPORT_FOOTER_NOTE, REPORT_HONESTY_NOTE } from "@named-local/core";
import { PDFDocument } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import { renderReportPdf } from "../src/lib/report-pdf";
import { signEvidence, verifyEvidence } from "../src/lib/signing";
import { baseEnv, body, call, deny, freshSession } from "./helpers";

let cookie = "";
beforeAll(async () => {
  cookie = await freshSession();
});

const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);
const SECRET = baseEnv.BETTER_AUTH_SECRET ?? "";

const post = (path: string, json: unknown = {}) => call(path, { json, cookie });
const patch = (path: string, json: unknown) => call(path, { method: "PATCH", json, cookie });

async function reportWithShot(opts: { show?: boolean } = {}) {
  const lead = await body<{ id: number }>(
    await post("/api/admin/leads", {
      business: "Shot Pools",
      city: "Tempe",
      email: "private-owner-contact@leak.test",
      phone: "602-555-0177",
      contact: "Hidden Person",
    }),
  );
  await post(`/api/admin/leads/${lead.id}/checks`, {
    kind: "baseline",
    date: "2026-12-20",
    results: [{ q: 1, tool: "chatgpt", runs: 3, named: 1, who: "Rival Pools" }],
    gbp: 10,
    revs: 5,
    listings: 4,
    website: 6,
  });
  const key = `leads/${lead.id}/${crypto.randomUUID()}.png`;
  await baseEnv.EVIDENCE.put(key, PNG, { httpMetadata: { contentType: "image/png" } });
  const ev = await body<{ id: number }>(
    await post(`/api/admin/leads/${lead.id}/evidence`, {
      key,
      q: 1,
      tool: "chatgpt",
      caption: "Answer on 20 Dec",
    }),
  );
  if (opts.show !== false) await patch(`/api/admin/evidence/${ev.id}`, { inReport: true });
  await call(`/api/admin/leads/${lead.id}/report/draft`, {
    method: "PUT",
    json: { summary: "We asked four AI tools.", gaps: ["Few services listed"], next: "Day 14." },
    cookie,
  });
  const pub = await body<{ token: string }>(
    await post(`/api/admin/leads/${lead.id}/report/publish`),
  );
  return { leadId: lead.id, evId: ev.id, token: pub.token, key };
}

type Rep = PublicReport & { evidence: { id: number; url: string; expiresAt: number }[] };
const path = (url: string) => url.replace("https://app.test", "");

describe("screenshots in the client report", () => {
  it("are private until the owner marks them, then served from a signed, expiring address", async () => {
    const hidden = await reportWithShot({ show: false });
    expect((await body<Rep>(await call(`/api/report/${hidden.token}`))).evidence).toEqual([]);

    const { token, evId, leadId } = await reportWithShot();
    const rep = await body<Rep>(await call(`/api/report/${token}`));
    expect(rep.evidence).toHaveLength(1);
    const e = rep.evidence[0];
    expect(e?.id).toBe(evId);
    expect(e?.expiresAt).toBeGreaterThan(Date.now());
    expect(e?.expiresAt).toBeLessThanOrEqual(Date.now() + 15 * 60_000 + 1000);
    // No storage key anywhere in the public JSON.
    expect(JSON.stringify(rep)).not.toContain(`leads/${leadId}`);

    const img = await call(path(e?.url ?? ""));
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect(img.headers.get("cache-control")).toBe("private, no-store");
    expect(img.headers.get("x-content-type-options")).toBe("nosniff");
    expect(img.headers.get("x-robots-tag")).toContain("noindex");
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(PNG);
  });

  it("answer the same 404 for a bad signature, wrong file, expired address or unmarked file", async () => {
    const { token, evId } = await reportWithShot();
    const rep = await body<Rep>(await call(`/api/report/${token}`));
    const good = path(rep.evidence[0]?.url ?? "");
    const url = new URL(`https://x.test${good}`);
    const tamper = (q: Record<string, string>) => {
      const u = new URL(url);
      for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
      return u.pathname + u.search;
    };
    const flip = (s: string) => (s.startsWith("A") ? `B${s.slice(1)}` : `A${s.slice(1)}`);
    const bads = [
      tamper({ sig: flip(url.searchParams.get("sig") ?? "") }),
      tamper({ exp: String(Number(url.searchParams.get("exp")) + 1000) }),
      good.replace(`/evidence/${evId}`, `/evidence/${evId + 1}`),
      good.replace(token, "0".repeat(32)),
    ];
    for (const b of bads) expect((await call(b)).status, b).toBe(404);

    // A malformed signature fails validation before any lookup.
    expect((await call(tamper({ sig: "short" }))).status).toBe(400);

    const old = await signEvidence(SECRET, token, evId, Date.now() - 20 * 60_000);
    expect(
      (await call(`/api/report/${token}/evidence/${evId}?exp=${old.exp}&sig=${old.sig}`)).status,
    ).toBe(404);

    // Valid signature, but the owner un-marks the file: still 404.
    await patch(`/api/admin/evidence/${evId}`, { inReport: false });
    expect((await call(good)).status).toBe(404);
  });

  it("stop being served when the link is unpublished or rotated", async () => {
    const { token, leadId } = await reportWithShot();
    const good = path((await body<Rep>(await call(`/api/report/${token}`))).evidence[0]?.url ?? "");
    expect((await call(good)).status).toBe(200);
    await post(`/api/admin/leads/${leadId}/report/rotate-token`);
    expect((await call(good)).status).toBe(404);
  });

  it("signatures are bound to token, file and expiry", async () => {
    const now = Date.now();
    const { exp, sig } = await signEvidence(SECRET, "t".repeat(32), 7, now);
    expect(await verifyEvidence(SECRET, "t".repeat(32), 7, exp, sig, now)).toBe(true);
    expect(await verifyEvidence(SECRET, "u".repeat(32), 7, exp, sig, now)).toBe(false);
    expect(await verifyEvidence(SECRET, "t".repeat(32), 8, exp, sig, now)).toBe(false);
    expect(await verifyEvidence(`${SECRET}x`, "t".repeat(32), 7, exp, sig, now)).toBe(false);
    expect(await verifyEvidence(SECRET, "t".repeat(32), 7, exp, sig, exp + 1)).toBe(false);
    expect(await verifyEvidence(SECRET, "t".repeat(32), 7, Number.NaN, sig, now)).toBe(false);
  });

  it("a PDF cannot be marked for the client", async () => {
    const lead = await body<{ id: number }>(
      await post("/api/admin/leads", { business: "Pdf Pools" }),
    );
    const key = `leads/${lead.id}/${crypto.randomUUID()}.pdf`;
    await baseEnv.EVIDENCE.put(key, new Uint8Array([37, 80, 68, 70]), {
      httpMetadata: { contentType: "application/pdf" },
    });
    const ev = await body<{ id: number }>(
      await post(`/api/admin/leads/${lead.id}/evidence`, { key }),
    );
    const res = await patch(`/api/admin/evidence/${ev.id}`, { inReport: true });
    expect(res.status).toBe(422);
    expect((await patch(`/api/admin/evidence/${ev.id}`, { nope: 1 })).status).toBe(400);
    expect((await patch("/api/admin/evidence/999999", { inReport: false })).status).toBe(404);
  });
});

describe("first-opened receipt", () => {
  it("is set by the report page's view=1 request, once, and shown to the owner", async () => {
    const { token, leadId } = await reportWithShot();
    const state = async () =>
      (
        await body<{ current: { firstViewedAt: number | null } }>(
          await call(`/api/admin/leads/${leadId}/report`, { cookie }),
        )
      ).current.firstViewedAt;
    expect(await state()).toBeNull();
    await call(`/api/report/${token}`); // JSON/other reads do not count
    expect(await state()).toBeNull();
    expect((await call(`/api/report/${token}?view=1`)).status).toBe(200);
    const first = await state();
    expect(first).toBeGreaterThan(0);
    await call(`/api/report/${token}?view=1`);
    expect(await state()).toBe(first);
    expect((await call(`/api/report/${token}?view=2`)).status).toBe(400);
  });
});

describe("PDF download", () => {
  it("is a real PDF with the dated file name, never cacheable, rate limited, and 404 when revoked", async () => {
    const { token, leadId } = await reportWithShot();
    const res = await call(`/api/report/${token}/pdf`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="business-ai-visibility-\d{4}-\d{2}-\d{2}\.pdf"$/,
    );
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(doc.getTitle()).toContain("Shot Pools");

    expect((await call(`/api/report/${token}/pdf`, { env: { REPORT_LIMITER: deny } })).status).toBe(
      429,
    );
    expect((await call(`/api/report/${"0".repeat(32)}/pdf`)).status).toBe(404);
    await post(`/api/admin/leads/${leadId}/report/unpublish`);
    expect((await call(`/api/report/${token}/pdf`)).status).toBe(404);
  });
});

describe("renderReportPdf", () => {
  const score = (kind: "baseline" | "day14" | "day30", total: number, named: number) => ({
    kind,
    date: kind === "baseline" ? "2026-12-20" : "2027-01-04",
    ai: Math.round(total * 0.4),
    gbp: 10,
    revs: 8,
    listings: 5,
    website: 7,
    total,
    named,
    runs: 120,
    share: Math.round((named / 120) * 100),
  });
  const report = (over: Partial<PublicReport> = {}): PublicReport => ({
    business: "Blue Wave Pools",
    city: "Tampa",
    date: "2027-01-04",
    summary: "We asked four AI tools.\nSecond line.",
    gaps: ["Few services listed", "No FAQ"],
    next: "Day 30 re-check.",
    score: score("day14", 52, 30),
    baseline: score("baseline", 38, 12),
    current: score("day14", 52, 30),
    checks: [score("baseline", 38, 12), score("day14", 52, 30)],
    done: ["Intake", "Google Business Profile fixed"],
    competitors: [{ name: "Clearwater Co", n: 9 }],
    evidence: [],
    ...over,
  });

  it("says what the web page says, including the fixed honesty wording", async () => {
    const { bytes, textRuns, pages } = await renderReportPdf(report());
    const text = textRuns.join("\n");
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe("%PDF-");
    expect(pages).toBeGreaterThanOrEqual(1);
    for (const needle of [
      "AI Visibility Report",
      "Blue Wave Pools",
      "Tampa",
      "Named in 30 of 120 runs (25%)",
      "Clearwater Co",
      "Few services listed",
      "Day 30 re-check.",
    ])
      expect(text).toContain(needle);
    // Wrapped lines are separate runs, so check the fixed notes word by word.
    for (const note of [REPORT_HONESTY_NOTE, REPORT_FOOTER_NOTE])
      expect(text.replace(/\s+/g, " ")).toContain(note.split(" ").slice(0, 6).join(" "));
    expect(text).not.toMatch(/guarantee(?!\s+any)/i);
  });

  it("survives characters the standard PDF fonts cannot draw, empty reports and huge words", async () => {
    const odd = await renderReportPdf(
      report({
        business: "Piscinas \u5e73\u548c \u{1F3CA} \u2212 O\u2019Brien",
        summary: "x".repeat(400),
        gaps: Array.from({ length: 8 }, (_, i) => `Gap ${i} ${"word ".repeat(120)}`),
      }),
    );
    expect(odd.pages).toBeGreaterThan(1);
    expect(odd.textRuns.join("")).toContain("O\u2019Brien");
    const empty = await renderReportPdf(
      report({
        score: null,
        current: null,
        baseline: null,
        checks: [],
        competitors: [],
        gaps: [],
        done: [],
        next: "",
        summary: "",
      }),
    );
    expect(empty.pages).toBe(1);
  });

  it("embeds PNG screenshots and notes ones it could not embed", async () => {
    const ev = (id: number, contentType: string) => ({
      id,
      q: id,
      tool: "chatgpt" as const,
      caption: `Shot ${id}`,
      contentType,
    });
    const out = await renderReportPdf(
      report({ evidence: [ev(1, "image/png"), ev(2, "image/webp")] }),
      [{ id: 1, bytes: PNG, type: "png" }],
    );
    const text = out.textRuns.join("\n");
    expect(text).toContain("ChatGPT, question 1 - Shot 1");
    expect(text).toContain("(shown in the online report)");
  });
});

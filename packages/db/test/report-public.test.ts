import { reportInputSchema } from "@named-local/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addEvidence,
  createLead,
  getCurrentReport,
  getPublicEvidenceFile,
  getPublicReportByToken,
  markReportViewed,
  publishReport,
  rotateReportToken,
  softDeleteLead,
  unpublishReport,
  updateEvidence,
} from "../src/repo";
import { freshDb } from "./helpers";

let ctx: Awaited<ReturnType<typeof freshDb>>;
beforeAll(async () => {
  ctx = await freshDb();
});
afterAll(async () => {
  await ctx.close();
});

const T0 = Date.UTC(2026, 11, 21, 9);

async function published(name: string) {
  const lead = await createLead(
    ctx.db,
    {
      business: name,
      contact: "Private Person",
      email: "owner@private.test",
      phone: "555-0100",
      website: null,
      city: "Tampa",
      notes: null,
      rating: null,
      reviews: null,
      source: "manual",
    },
    T0,
  );
  const { token } = await publishReport(
    ctx.db,
    lead.id,
    reportInputSchema.parse({ summary: "s", gaps: [] }),
    T0,
  );
  return { lead, token };
}

const file = (leadId: number, key: string, type = "image/png") =>
  addEvidence(
    ctx.db,
    {
      leadId,
      r2Key: key,
      contentType: type,
      sizeBytes: 10,
      q: 2,
      tool: "chatgpt",
      caption: " cap ",
    },
    T0,
  );

describe("report evidence visibility", () => {
  it("is private by default and shows up only after the owner marks it", async () => {
    const { lead, token } = await published("Evidence Pools");
    const id = await file(lead.id, `leads/${lead.id}/a.png`);
    expect((await getPublicReportByToken(ctx.db, token))?.evidence).toEqual([]);
    expect(await getPublicEvidenceFile(ctx.db, token, id)).toBeNull();

    await updateEvidence(ctx.db, id, { inReport: true });
    const rep = await getPublicReportByToken(ctx.db, token);
    expect(rep?.evidence).toEqual([
      { id, q: 2, tool: "chatgpt", caption: "cap", contentType: "image/png" },
    ]);
    expect(JSON.stringify(rep)).not.toContain("leads/");
    expect(await getPublicEvidenceFile(ctx.db, token, id)).toEqual({
      r2Key: `leads/${lead.id}/a.png`,
      contentType: "image/png",
    });
  });

  it("never exposes a PDF or another lead's file", async () => {
    const a = await published("Pools A");
    const b = await published("Pools B");
    const pdf = await file(a.lead.id, `leads/${a.lead.id}/p.pdf`, "application/pdf");
    const other = await file(b.lead.id, `leads/${b.lead.id}/b.png`);
    await updateEvidence(ctx.db, pdf, { inReport: true });
    await updateEvidence(ctx.db, other, { inReport: true });
    expect((await getPublicReportByToken(ctx.db, a.token))?.evidence).toEqual([]);
    expect(await getPublicEvidenceFile(ctx.db, a.token, pdf)).toBeNull();
    expect(await getPublicEvidenceFile(ctx.db, a.token, other)).toBeNull();
  });

  it("stops serving files the moment the link is revoked, rotated or the lead deleted", async () => {
    const { lead, token } = await published("Revoked Pools");
    const id = await file(lead.id, `leads/${lead.id}/r.png`);
    await updateEvidence(ctx.db, id, { inReport: true });
    expect(await getPublicEvidenceFile(ctx.db, token, id)).not.toBeNull();

    await unpublishReport(ctx.db, lead.id, T0);
    expect(await getPublicEvidenceFile(ctx.db, token, id)).toBeNull();
    await publishReport(ctx.db, lead.id, reportInputSchema.parse({ summary: "s", gaps: [] }), T0);
    expect(await getPublicEvidenceFile(ctx.db, token, id)).not.toBeNull();

    const next = await rotateReportToken(ctx.db, lead.id, T0);
    expect(await getPublicEvidenceFile(ctx.db, token, id)).toBeNull();
    expect(await getPublicEvidenceFile(ctx.db, next, id)).not.toBeNull();

    await softDeleteLead(ctx.db, lead.id, T0);
    expect(await getPublicEvidenceFile(ctx.db, next, id)).toBeNull();
  });

  it("a rejected token matcher hides the file too", async () => {
    const { lead, token } = await published("Matcher Pools");
    const id = await file(lead.id, `leads/${lead.id}/m.png`);
    await updateEvidence(ctx.db, id, { inReport: true });
    expect(await getPublicEvidenceFile(ctx.db, token, id, { matches: () => false })).toBeNull();
  });

  it("updateEvidence edits the caption, ignores an empty patch and 404s on a missing id", async () => {
    const { lead } = await published("Caption Pools");
    const id = await file(lead.id, `leads/${lead.id}/c.png`);
    expect((await updateEvidence(ctx.db, id, { caption: "new" })).caption).toBe("new");
    expect((await updateEvidence(ctx.db, id, {})).caption).toBe("new");
    await expect(updateEvidence(ctx.db, 999999, { caption: "x" })).rejects.toThrow(/not found/i);
    await expect(updateEvidence(ctx.db, 999999, {})).rejects.toThrow(/not found/i);
  });
});

describe("first-opened receipt", () => {
  it("records only the first open, as a single timestamp", async () => {
    const { lead, token } = await published("Receipt Pools");
    expect((await getCurrentReport(ctx.db, lead.id))?.firstViewedAt).toBeNull();
    expect(await markReportViewed(ctx.db, token, T0 + 1000)).toBe(true);
    expect(await markReportViewed(ctx.db, token, T0 + 2000)).toBe(false);
    expect((await getCurrentReport(ctx.db, lead.id))?.firstViewedAt).toBe(T0 + 1000);
  });

  it("does not record opens of unknown or unpublished links", async () => {
    expect(await markReportViewed(ctx.db, "e".repeat(32), T0)).toBe(false);
    const { lead, token } = await published("Dark Pools");
    await unpublishReport(ctx.db, lead.id, T0);
    expect(await markReportViewed(ctx.db, token, T0)).toBe(false);
    expect((await getCurrentReport(ctx.db, lead.id))?.firstViewedAt).toBeNull();
  });

  it("starts again for a rotated link (a new link has not been opened yet)", async () => {
    const { lead, token } = await published("Rotated Pools");
    await markReportViewed(ctx.db, token, T0);
    const next = await rotateReportToken(ctx.db, lead.id, T0 + 5);
    expect((await getCurrentReport(ctx.db, lead.id))?.firstViewedAt).toBeNull();
    expect(await markReportViewed(ctx.db, next, T0 + 9)).toBe(true);
  });
});

// Server-generated PDF of the client report. Pure JS (pdf-lib), so it runs inside a Worker with no
// browser and no WebAssembly (see docs/DECISIONS.md, Chunk 6). The input is the same
// `PublicReport` the web page renders: no contact, note or money field exists on it.
import {
  areaBreakdown,
  CHECK_KIND_LABEL,
  deltaText,
  gaugeGeometry,
  namedLine,
  type PublicReport,
  REPORT_FOOTER_NOTE,
  REPORT_HONESTY_NOTE,
  TOOL_LABEL,
  trendPoints,
} from "@named-local/core";
import {
  LineCapStyle,
  PDFDocument,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";

export interface PdfImage {
  id: number;
  bytes: Uint8Array;
  type: "png" | "jpg";
}

const INK = rgb(0x11 / 255, 0x26 / 255, 0x2d / 255);
const MUTED = rgb(0x45 / 255, 0x59 / 255, 0x5f / 255);
const TEAL = rgb(0x0a / 255, 0x4d / 255, 0x58 / 255);
const TRACK = rgb(0xe8 / 255, 0xdf / 255, 0xce / 255);
const RULE = rgb(0xd6 / 255, 0xc9 / 255, 0xb1 / 255);
const SAND = rgb(0xf4 / 255, 0xee / 255, 0xe3 / 255);

const W = 595.28;
const H = 841.89;
const M = 48;
const CW = W - 2 * M;
const BOTTOM = 56;

const SUBSTITUTES: Record<string, string> = {
  "\u2212": "-",
  "\u2192": "->",
  "\u00a0": " ",
  "\u2009": " ",
  "\u202f": " ",
  "\u2011": "-",
};

export interface PdfResult {
  bytes: Uint8Array;
  /** Every string drawn, in order. Lets tests prove what the PDF says without parsing it. */
  textRuns: string[];
  pages: number;
}

export async function renderReportPdf(
  report: PublicReport,
  images: readonly PdfImage[] = [],
): Promise<PdfResult> {
  const pdf = await PDFDocument.create();
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const charset = new Set(reg.getCharacterSet());
  const runs: string[] = [];

  /** Standard PDF fonts cover WinAnsi only: map or replace anything outside it. */
  const safe = (s: string): string =>
    [...s.normalize("NFC")]
      .map((ch) => {
        const cp = ch.codePointAt(0) ?? 63;
        if (charset.has(cp)) return ch;
        return SUBSTITUTES[ch] ?? "?";
      })
      .join("");

  const pageDate = Date.parse(`${report.date || "2000-01-01"}T00:00:00Z`);
  pdf.setTitle(`AI visibility report: ${safe(report.business)}`);
  pdf.setAuthor("Named Local");
  pdf.setSubject("AI visibility report");
  pdf.setProducer("Named Local");
  pdf.setCreator("Named Local");
  pdf.setCreationDate(new Date(pageDate));
  pdf.setModificationDate(new Date(pageDate));

  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;

  const newPage = () => {
    page = pdf.addPage([W, H]);
    y = H - M;
  };
  const need = (h: number) => {
    if (y - h < BOTTOM) newPage();
  };

  const wrap = (s: string, font: PDFFont, size: number, width: number): string[] => {
    const lines: string[] = [];
    for (const para of safe(s).split(/\r?\n/)) {
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const test = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(test, size) <= width) line = test;
        else {
          if (line) lines.push(line);
          line = word;
          // A single word wider than the column is cut so it can never run off the page.
          while (font.widthOfTextAtSize(line, size) > width && line.length > 1) {
            let cut = line.length - 1;
            while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > width) cut--;
            lines.push(line.slice(0, cut));
            line = line.slice(cut);
          }
        }
      }
      lines.push(line);
    }
    return lines;
  };

  const draw = (s: string, x: number, yy: number, font: PDFFont, size: number, color = INK) => {
    const t = safe(s);
    if (!t) return;
    runs.push(t);
    page.drawText(t, { x, y: yy, font, size, color });
  };

  /** Wrapped paragraph; moves the cursor down. */
  const para = (
    s: string,
    o: {
      size?: number;
      font?: PDFFont;
      color?: typeof INK;
      x?: number;
      width?: number;
      gap?: number;
    } = {},
  ) => {
    const size = o.size ?? 10.5;
    const font = o.font ?? reg;
    const x = o.x ?? M;
    const lh = size * 1.45;
    for (const line of wrap(s, font, size, o.width ?? CW - (x - M))) {
      need(lh);
      y -= lh;
      draw(line, x, y, font, size, o.color ?? INK);
    }
    y -= o.gap ?? 4;
  };

  const heading = (s: string) => {
    need(40);
    y -= 14;
    page.drawLine({
      start: { x: M, y: y + 4 },
      end: { x: W - M, y: y + 4 },
      thickness: 0.6,
      color: RULE,
    });
    y -= 14;
    draw(s, M, y, bold, 13, TEAL);
    y -= 8;
  };

  const bullets = (items: readonly string[], numbered = false) => {
    items.forEach((it, i) => {
      const mark = numbered ? `${i + 1}.` : "-";
      const lines = wrap(it, reg, 10.5, CW - 22);
      need(lines.length * 15 + 2);
      lines.forEach((line, j) => {
        y -= 15;
        if (j === 0) draw(mark, M + 4, y, reg, 10.5, MUTED);
        draw(line, M + 22, y, reg, 10.5);
      });
      y -= 3;
    });
  };

  /** Simple table: columns are [header, width fraction, right-align]. */
  const table = (cols: readonly [string, number, boolean?][], rows: readonly string[][]) => {
    const widths = cols.map((c) => c[1] * CW);
    const size = 10;
    need(22 + 18);
    y -= 16;
    let x = M;
    cols.forEach((c, i) => {
      const w = widths[i] ?? 0;
      const label = safe(c[0]);
      const tx = c[2] ? x + w - bold.widthOfTextAtSize(label, size) - 4 : x + 4;
      draw(c[0], tx, y, bold, size, MUTED);
      x += w;
    });
    y -= 5;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: RULE });
    for (const row of rows) {
      const cellLines = row.map((cell, i) => wrap(cell, reg, size, (widths[i] ?? 0) - 8));
      const n = Math.max(1, ...cellLines.map((l) => l.length));
      need(n * 14 + 8);
      y -= 5;
      let cx = M;
      cellLines.forEach((lines, i) => {
        const w = widths[i] ?? 0;
        lines.forEach((line, j) => {
          const tx = cols[i]?.[2] ? cx + w - reg.widthOfTextAtSize(line, size) - 4 : cx + 4;
          draw(line, tx, y - 9 - j * 14, reg, size);
        });
        cx += w;
      });
      y -= n * 14 + 2;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.3, color: TRACK });
    }
    y -= 6;
  };

  // ---------------------------------------------------------------- header
  y -= 14;
  draw("NAMED LOCAL", M, y, bold, 9, TEAL);
  y -= 30;
  draw("AI Visibility Report", M, y, bold, 24, INK);
  y -= 8;
  para([report.business, report.city, report.date].filter(Boolean).join("  \u00b7  "), {
    size: 11,
    color: MUTED,
    gap: 8,
  });

  // ---------------------------------------------------------------- score
  const cur = report.current;
  const base = report.baseline;
  if (cur) {
    need(150);
    const top = y;
    const g = gaugeGeometry(cur.total);
    const scale = 0.62;
    const gx = M + 4;
    const gy = top - 4; // pdf-lib flips y: the path hangs DOWN from this point
    page.drawSvgPath(g.track, {
      x: gx,
      y: gy,
      scale,
      borderColor: TRACK,
      borderWidth: 11 * scale,
      borderLineCap: LineCapStyle.Round,
    });
    if (g.value) {
      page.drawSvgPath(g.value, {
        x: gx,
        y: gy,
        scale,
        borderColor: TEAL,
        borderWidth: 11 * scale,
        borderLineCap: LineCapStyle.Round,
      });
    }
    const totalText = String(cur.total);
    runs.push(totalText);
    page.drawText(totalText, {
      x: gx + 100 * scale - bold.widthOfTextAtSize(totalText, 30) / 2,
      y: gy - 100 * scale - 6,
      font: bold,
      size: 30,
      color: INK,
    });
    const out = "out of 100";
    runs.push(out);
    page.drawText(out, {
      x: gx + 100 * scale - reg.widthOfTextAtSize(out, 9) / 2,
      y: gy - 100 * scale - 22,
      font: reg,
      size: 9,
      color: MUTED,
    });

    const tx = M + 150;
    let ty = top - 22;
    draw("AI Visibility Score", tx, ty, bold, 13, INK);
    ty -= 22;
    draw(namedLine(cur.named, cur.runs), tx, ty, bold, 11.5, TEAL);
    ty -= 18;
    if (base && base !== cur) {
      const d = cur.total - base.total;
      draw(
        `${CHECK_KIND_LABEL[base.kind]} ${base.total} \u2192 ${CHECK_KIND_LABEL[cur.kind]} ${cur.total} (${deltaText(d)} points)`,
        tx,
        ty,
        reg,
        10.5,
        INK,
      );
      ty -= 16;
      draw(
        `Share of runs naming the business: ${base.share ?? 0}% \u2192 ${cur.share ?? 0}%`,
        tx,
        ty,
        reg,
        10.5,
        MUTED,
      );
    }
    y = top - 132;
  }

  // ---------------------------------------------------------------- short answer
  if (report.summary) {
    heading("The short answer");
    para(report.summary);
  }

  // ---------------------------------------------------------------- five areas
  if (cur) {
    heading("Your score by area");
    for (const row of areaBreakdown(cur, base)) {
      need(30);
      y -= 14;
      draw(row.label, M, y, reg, 10.5);
      const right = `${row.points} / ${row.max}${row.was !== null ? `   (was ${row.was})` : ""}`;
      runs.push(safe(right));
      page.drawText(safe(right), {
        x: W - M - reg.widthOfTextAtSize(safe(right), 10.5),
        y,
        font: reg,
        size: 10.5,
        color: INK,
      });
      y -= 10;
      page.drawRectangle({ x: M, y, width: CW, height: 5, color: TRACK });
      if (row.pct > 0)
        page.drawRectangle({ x: M, y, width: (CW * row.pct) / 100, height: 5, color: TEAL });
      y -= 4;
    }
  }

  // ---------------------------------------------------------------- trend
  const trend = trendPoints(report.checks);
  if (trend.length > 0) {
    heading("Baseline, day 14 and day 30");
    if (trend.length > 1) {
      const ch = 110;
      need(ch + 30);
      const x0 = M + 28;
      const x1 = W - M - 20;
      const yTop = y - 10;
      const yBot = yTop - ch;
      const yAt = (v: number) => yBot + (Math.max(0, Math.min(100, v)) / 100) * ch;
      for (const v of [0, 50, 100]) {
        page.drawLine({
          start: { x: x0, y: yAt(v) },
          end: { x: x1, y: yAt(v) },
          thickness: 0.3,
          color: RULE,
        });
        draw(String(v), M, yAt(v) - 3, reg, 8, MUTED);
      }
      const pts = trend.map((p, i) => ({
        x: x0 + ((x1 - x0) * i) / (trend.length - 1),
        y: yAt(p.total),
        p,
      }));
      pts.slice(1).forEach((pt, i) => {
        const a = pts[i];
        if (a)
          page.drawLine({
            start: { x: a.x, y: a.y },
            end: { x: pt.x, y: pt.y },
            thickness: 2,
            color: TEAL,
          });
      });
      for (const pt of pts) {
        page.drawCircle({ x: pt.x, y: pt.y, size: 3.5, color: TEAL });
        const label = String(pt.p.total);
        draw(label, pt.x - bold.widthOfTextAtSize(label, 10) / 2, pt.y + 8, bold, 10, INK);
        draw(pt.p.label, pt.x - reg.widthOfTextAtSize(pt.p.label, 9) / 2, yBot - 14, reg, 9, MUTED);
      }
      y = yBot - 22;
    }
    table(
      [
        ["Check", 0.34],
        ["Date", 0.2],
        ["Named in", 0.26],
        ["Score", 0.2, true],
      ],
      report.checks.map((c) => [
        CHECK_KIND_LABEL[c.kind],
        c.date,
        `${c.named} of ${c.runs} runs${c.share !== null ? ` (${c.share}%)` : ""}`,
        `${c.total} / 100`,
      ]),
    );
  }

  // ---------------------------------------------------------------- competitors
  if (report.competitors.length > 0) {
    heading("Who AI names instead of you");
    para("Businesses named most often in the same answers (top 6).", { size: 9.5, color: MUTED });
    table(
      [
        ["Business", 0.72],
        ["Times named", 0.28, true],
      ],
      report.competitors.map((c) => [c.name, String(c.n)]),
    );
  }

  // ---------------------------------------------------------------- evidence
  if (report.evidence.length > 0) {
    heading("Evidence");
    const byId = new Map(images.map((i) => [i.id, i]));
    const colW = (CW - 16) / 2;
    let col = 0;
    let rowTop = y;
    let rowH = 0;
    const embedded = new Map<number, PDFImage>();
    for (const img of images) {
      embedded.set(
        img.id,
        img.type === "png" ? await pdf.embedPng(img.bytes) : await pdf.embedJpg(img.bytes),
      );
    }
    for (const ev of report.evidence) {
      const caption = [ev.tool ? TOOL_LABEL[ev.tool] : null, ev.q ? `question ${ev.q}` : null]
        .filter(Boolean)
        .join(", ");
      const text = [caption, ev.caption].filter(Boolean).join(" - ") || "Screenshot";
      const pic = embedded.get(ev.id);
      const capLines = wrap(text, reg, 9, colW);
      const ph = pic ? Math.min(150, (colW * pic.height) / pic.width) : 18;
      const cellH = ph + capLines.length * 12 + 14;
      if (col === 0) {
        need(cellH);
        rowTop = y;
        rowH = 0;
      } else if (rowTop - cellH < BOTTOM) {
        newPage();
        col = 0;
        rowTop = y;
        rowH = 0;
      }
      const x = M + col * (colW + 16);
      let cy = rowTop - 8;
      if (pic && byId.has(ev.id)) {
        const scale = Math.min(colW / pic.width, 150 / pic.height);
        const w = pic.width * scale;
        const h = pic.height * scale;
        page.drawRectangle({ x, y: cy - h, width: colW, height: h, color: SAND });
        page.drawImage(pic, { x: x + (colW - w) / 2, y: cy - h, width: w, height: h });
        cy -= h + 2;
      } else {
        draw("(shown in the online report)", x, cy - 10, reg, 9, MUTED);
        cy -= 18;
      }
      for (const line of capLines) {
        cy -= 12;
        draw(line, x, cy, reg, 9, MUTED);
      }
      rowH = Math.max(rowH, rowTop - cy + 8);
      if (col === 1) {
        y = rowTop - rowH;
        col = 0;
      } else col = 1;
    }
    if (col === 1) y = rowTop - rowH;
  }

  // ---------------------------------------------------------------- gaps, done, next
  if (report.gaps.length > 0) {
    heading("Top gaps and fixes");
    bullets(report.gaps, true);
  }
  if (report.done.length > 0) {
    heading("What was done");
    bullets(report.done);
  }
  if (report.next) {
    heading("What happens next");
    para(report.next);
  }

  // ---------------------------------------------------------------- honesty
  const honestyLines = wrap(`About this report: ${REPORT_HONESTY_NOTE}`, reg, 10, CW - 20);
  const boxH = honestyLines.length * 14 + 16;
  need(boxH + 50);
  y -= 16;
  page.drawRectangle({ x: M, y: y - boxH, width: CW, height: boxH, color: SAND });
  let hy = y - 8;
  for (const line of honestyLines) {
    hy -= 14;
    draw(line, M + 10, hy, reg, 10, INK);
  }
  y -= boxH + 8;
  para(`Prepared by Named Local. ${REPORT_FOOTER_NOTE}`, { size: 8.5, color: MUTED });

  // ---------------------------------------------------------------- page footers
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const label = `Named Local  \u00b7  AI visibility report  \u00b7  page ${i + 1} of ${pages.length}`;
    const t = safe(label);
    runs.push(t);
    p.drawText(t, { x: M, y: 28, font: reg, size: 8, color: MUTED });
  });

  return { bytes: await pdf.save(), textRuns: runs, pages: pages.length };
}

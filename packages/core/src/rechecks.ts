import { addDays, daysBetween } from "./dates";

export type RecheckKind = "day14" | "day30";

export interface RecheckSubject {
  leadId: number;
  business: string;
  city: string | null;
  /** Date of the baseline check (YYYY-MM-DD). Leads with no baseline are never listed. */
  baselineDate: string | null;
  /** Check kinds already recorded for this lead. */
  done: readonly string[];
}

export interface DueRecheck {
  leadId: number;
  business: string;
  city: string | null;
  kind: RecheckKind;
  dueDate: string;
  /** > 0 overdue, 0 due today, < 0 not yet due (only -1, "due tomorrow", is listed). */
  daysOverdue: number;
}

export const RECHECK_DAYS: Record<RecheckKind, number> = { day14: 14, day30: 30 };

/**
 * Re-checks due today or overdue, plus those due tomorrow, counted from the baseline date.
 * A day-30 check on record also closes the day-14 one (it no longer needs doing).
 * Most overdue first, then business name, so the output is deterministic.
 */
export function dueRechecks(subjects: readonly RecheckSubject[], today: string): DueRecheck[] {
  const out: DueRecheck[] = [];
  for (const s of subjects) {
    if (!s.baselineDate) continue;
    for (const kind of ["day14", "day30"] as const) {
      if (s.done.includes(kind)) continue;
      if (kind === "day14" && s.done.includes("day30")) continue;
      const dueDate = addDays(s.baselineDate, RECHECK_DAYS[kind]);
      const daysOverdue = daysBetween(dueDate, today);
      if (daysOverdue >= -1) {
        out.push({
          leadId: s.leadId,
          business: s.business,
          city: s.city,
          kind,
          dueDate,
          daysOverdue,
        });
      }
    }
  }
  return out.sort(
    (a, b) =>
      b.daysOverdue - a.daysOverdue || a.business.localeCompare(b.business) || a.leadId - b.leadId,
  );
}

export interface DigestFollowUp {
  leadId: number;
  business: string;
  nextFollowUp: string;
  overdue: boolean;
}

export interface Digest {
  subject: string;
  text: string;
  count: number;
}

const when = (d: number): string =>
  d > 0 ? `${d} day${d === 1 ? "" : "s"} overdue` : d === 0 ? "due today" : "due tomorrow";

/** Plain-text morning digest; null when nothing is due (no empty emails). */
export function buildDigest(
  rechecks: readonly DueRecheck[],
  followUps: readonly DigestFollowUp[],
  today: string,
  appUrl?: string,
): Digest | null {
  const count = rechecks.length + followUps.length;
  if (count === 0) return null;
  const link = (id: number) => (appUrl ? ` ${appUrl.replace(/\/$/, "")}/leads/${id}` : "");
  const lines: string[] = [`Named Local — ${today}`, ""];
  if (rechecks.length > 0) {
    lines.push("Re-checks due");
    for (const r of rechecks) {
      const label = r.kind === "day14" ? "Day 14" : "Day 30";
      lines.push(
        `- ${r.business}${r.city ? ` (${r.city})` : ""}: ${label}, ${when(r.daysOverdue)}${link(r.leadId)}`,
      );
    }
    lines.push("");
  }
  if (followUps.length > 0) {
    lines.push("Follow-ups due");
    for (const f of followUps) {
      lines.push(
        `- ${f.business}: ${f.overdue ? "overdue since" : "planned for"} ${f.nextFollowUp}${link(f.leadId)}`,
      );
    }
    lines.push("");
  }
  const parts: string[] = [];
  if (rechecks.length) parts.push(`${rechecks.length} re-check${rechecks.length === 1 ? "" : "s"}`);
  if (followUps.length)
    parts.push(`${followUps.length} follow-up${followUps.length === 1 ? "" : "s"}`);
  return { subject: `Due today: ${parts.join(", ")}`, text: lines.join("\n").trimEnd(), count };
}

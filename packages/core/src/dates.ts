const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

export function isIsoDate(s: string): boolean {
  const m = ISO_DATE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** Epoch ms -> UTC calendar date "YYYY-MM-DD". */
export function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  if (!isIsoDate(isoDate)) throw new RangeError(`Invalid date: ${isoDate}`);
  return toIsoDate(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  if (!isIsoDate(a) || !isIsoDate(b)) throw new RangeError("Invalid date");
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

/** Whole days elapsed since an instant, never negative. */
export function daysSince(thenMs: number | null | undefined, nowMs: number): number {
  if (!thenMs) return 0;
  return Math.max(0, Math.floor((nowMs - thenMs) / DAY_MS));
}

/** Re-check dates, counted from the baseline date. */
export function recheckDates(baselineDate: string): { day14: string; day30: string } {
  return { day14: addDays(baselineDate, 14), day30: addDays(baselineDate, 30) };
}

/** Parses a legacy ISO timestamp or date into epoch ms; returns null if unparseable. */
export function parseLegacyTime(v: unknown): number | null {
  if (typeof v !== "string" || !v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

import { MAX_AMOUNT_CENTS, PLANS, type PlanKey } from "./constants";

/** Dollars (possibly fractional, from a form or legacy export) -> integer cents. */
export function dollarsToCents(dollars: unknown): number {
  let n: number;
  try {
    n = Number(dollars);
  } catch {
    // An object whose toString/valueOf is broken (for example {toString: 0}) makes Number() throw.
    return 0;
  }
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.round(n * 100), MAX_AMOUNT_CENTS);
}

export function centsToDollars(cents: number): number {
  return cents / 100;
}

export function formatMoney(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const grouped = dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}$${grouped}${rem === 0 ? "" : `.${rem.toString().padStart(2, "0")}`}`;
}

export function isPlanKey(v: unknown): v is PlanKey {
  return typeof v === "string" && Object.hasOwn(PLANS, v);
}

/** Normalises a plan from user/legacy input. "" and null mean "no plan". Unknown throws. */
export function parsePlan(v: unknown): PlanKey | null {
  if (v === null || v === undefined || v === "") return null;
  if (isPlanKey(v)) return v;
  throw new RangeError(`Unknown plan: ${String(v)}`);
}

export interface PaidLike {
  paid: boolean;
  amountCents: number;
  plan: PlanKey | null;
  mgmtCents: number;
}

export interface RevenueSummary {
  collectedCents: number;
  /** Plan chosen, not yet paid. */
  pipelineCents: number;
  mrrCents: number;
  paidClients: number;
  watchClients: number;
}

export function summariseRevenue(leads: readonly PaidLike[]): RevenueSummary {
  let collectedCents = 0;
  let pipelineCents = 0;
  let mrrCents = 0;
  let paidClients = 0;
  let watchClients = 0;
  for (const l of leads) {
    if (l.paid) {
      collectedCents += l.amountCents;
      mrrCents += l.mgmtCents;
      paidClients++;
      if (l.mgmtCents > 0) watchClients++;
    } else if (l.plan) {
      pipelineCents += l.amountCents;
    }
  }
  return { collectedCents, pipelineCents, mrrCents, paidClients, watchClients };
}

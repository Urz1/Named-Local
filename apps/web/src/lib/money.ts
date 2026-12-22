import { PLANS, type PlanKey } from "@named-local/core";

/** Whole-dollar display of integer cents ("$349"). Prices come from packages/core only. */
export const dollars = (cents: number): string => `$${(cents / 100).toLocaleString("en-US")}`;
export const price = (key: PlanKey): string => dollars(PLANS[key].priceCents);
export const monthly = (key: PlanKey): string => `${dollars(PLANS[key].monthlyCents)}/month`;

import type { Status } from "./constants";
import { daysSince } from "./dates";

export interface FollowUpLead {
  id: number;
  business: string;
  city: string | null;
  status: Status;
  updatedAt: number;
}

export interface FollowUp {
  id: number;
  business: string;
  city: string | null;
  status: Status;
  daysSinceUpdate: number;
  reason: string;
}

/** Open leads that need attention, longest-waiting first. Rules carried over from the prototype. */
export function followUps(leads: readonly FollowUpLead[], nowMs: number): FollowUp[] {
  const out: FollowUp[] = [];
  for (const l of leads) {
    if (l.status === "won" || l.status === "lost") continue;
    const days = daysSince(l.updatedAt, nowMs);
    if (l.status === "new" || l.status === "checked" || days >= 2) {
      out.push({
        id: l.id,
        business: l.business,
        city: l.city,
        status: l.status,
        daysSinceUpdate: days,
        reason:
          l.status === "new"
            ? "New lead — no contact yet"
            : l.status === "checked"
              ? "Checked — send the report"
              : `No update in ${days} days`,
      });
    }
  }
  return out.sort((a, b) => b.daysSinceUpdate - a.daysSinceUpdate);
}

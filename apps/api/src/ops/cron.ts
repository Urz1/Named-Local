/** Cron expressions as written in wrangler.jsonc; `scheduled()` dispatches on the exact string. */
export const CRON_MORNING = "0 13 * * *";
export const CRON_BACKUP = "17 3 * * *";
export const CRON_WATCHDOG = "*/10 * * * *";

export type Job = "morning" | "backup" | "watchdog";

export function jobsFor(cron: string): Job[] {
  switch (cron) {
    case CRON_MORNING:
      return ["morning"];
    case CRON_BACKUP:
      return ["backup"];
    case CRON_WATCHDOG:
      return ["watchdog"];
    default:
      return [];
  }
}

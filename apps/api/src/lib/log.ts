/**
 * Structured JSON logs (one object per line, Workers Logs / Logpush friendly).
 * Rules: never log request bodies, emails, phone numbers, cookies, or report tokens.
 */
export type Level = "debug" | "info" | "warn" | "error";

export function log(level: Level, msg: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ level, msg, ts: new Date().toISOString(), ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

/** Safe, bounded view of an unknown thrown value for logs. */
export function errorFields(e: unknown): Record<string, unknown> {
  if (e instanceof Error) {
    return {
      errorName: e.name,
      errorMessage: e.message.slice(0, 500),
      stack: e.stack?.slice(0, 2000),
    };
  }
  return { errorMessage: String(e).slice(0, 500) };
}

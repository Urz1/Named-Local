// Server-side helpers for the client report page (/report/<token>/). Runs in the Worker only.
import { publicReportSchema, reportTokenSchema } from "@named-local/core";

export type ReportData = ReturnType<typeof publicReportSchema.parse>;

export type ReportResult =
  | { kind: "ok"; report: ReportData }
  /** Unknown, malformed, unpublished, rotated or revoked: deliberately indistinguishable. */
  | { kind: "gone" }
  /** Our fault or the API's, and worth retrying. Never shown as "no longer available". */
  | { kind: "unavailable"; reason: "not-configured" | "api-error" | "bad-response" };

/** Mail scanners and link previewers open links too; they must not count as "the client opened it". */
export function isLikelyBot(
  userAgent: string | null | undefined,
  purpose?: string | null,
): boolean {
  if (purpose && /prefetch|preview/i.test(purpose)) return true;
  if (!userAgent) return true;
  return /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|slack|telegram|discord|curl|wget|python-requests|go-http-client|headless|lighthouse|mimecast|proofpoint|barracuda/i.test(
    userAgent,
  );
}

export function isValidToken(token: string | undefined): token is string {
  return token !== undefined && reportTokenSchema.safeParse(token).success;
}

export interface FetchOptions {
  apiUrl: string;
  /** Record the first-opened receipt (only for a real person's page view). */
  countView: boolean;
  fetcher?: typeof fetch;
  timeoutMs?: number;
  /**
   * The visitor's address and the shared secret that lets the API trust it. Without them the API
   * sees only this Worker's address, so every visitor would share one rate-limit bucket.
   */
  client?: { ip: string; secret: string };
}

export async function fetchReport(token: string, o: FetchOptions): Promise<ReportResult> {
  if (!isValidToken(token)) return { kind: "gone" };
  if (!o.apiUrl) return { kind: "unavailable", reason: "not-configured" };
  const url = `${o.apiUrl.replace(/\/$/, "")}/api/report/${token}${o.countView ? "?view=1" : ""}`;
  let res: Response;
  try {
    res = await (o.fetcher ?? fetch)(url, {
      headers: {
        accept: "application/json",
        ...(o.client?.ip && o.client.secret
          ? { "x-nl-client-ip": o.client.ip, "x-nl-web-secret": o.client.secret }
          : {}),
      },
      signal: AbortSignal.timeout(o.timeoutMs ?? 8000),
    });
  } catch {
    return { kind: "unavailable", reason: "api-error" };
  }
  if (res.status === 404 || res.status === 400) return { kind: "gone" };
  if (!res.ok) return { kind: "unavailable", reason: "api-error" };
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return { kind: "unavailable", reason: "bad-response" };
  }
  // `parse` strips unknown keys: even if the API one day sent more, the page could not render it.
  const parsed = publicReportSchema.safeParse(json);
  if (!parsed.success) return { kind: "unavailable", reason: "bad-response" };
  return { kind: "ok", report: parsed.data };
}

/** The PDF lives on the API, behind the same token. */
export function pdfUrl(apiUrl: string, token: string): string {
  return `${apiUrl.replace(/\/$/, "")}/api/report/${token}/pdf`;
}

/**
 * Headers for every client-report response. The URL is the credential, so: never cached, never
 * indexed, never sent as a Referer, no scripts at all, images only from this site and the API.
 */
export function reportHeaders(apiUrl: string): Record<string, string> {
  const api = apiUrl ? new URL(apiUrl).origin : "";
  const csp = [
    "default-src 'none'",
    "script-src 'none'",
    "style-src 'self' 'unsafe-inline'",
    `img-src ${["'self'", "data:", api].filter(Boolean).join(" ")}`,
    "font-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join("; ");
  return {
    "cache-control": "private, no-store",
    "x-robots-tag": "noindex, nofollow, noarchive, nosnippet",
    "referrer-policy": "no-referrer",
    "content-security-policy": csp,
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "cross-origin-opener-policy": "same-origin",
  };
}

const DAY = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});

/** "2027-01-04" -> "January 4, 2027". Anything that is not a calendar date is returned as is. */
export function formatDay(iso: string): string {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? Date.parse(`${iso}T00:00:00Z`) : Number.NaN;
  return Number.isNaN(t) ? iso : DAY.format(t);
}

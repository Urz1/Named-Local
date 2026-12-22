import * as Sentry from "@sentry/cloudflare";
import type { Bindings } from "../env";
import { log } from "./log";

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Where replies should go (the owner), when From is a no-reply style sender. */
  replyTo?: string;
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Header values must be single-line: control characters (CR, LF, NUL, ...) become spaces. */
export const oneLine = (s: string, max = 150) => {
  let out = "";
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    out += code < 32 || code === 127 ? " " : ch;
  }
  return out.replace(/ +/g, " ").trim().slice(0, max);
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Sends through Resend with up to 3 attempts (429/5xx/network errors retry with backoff). Returns
 * false instead of throwing: callers run this inside `waitUntil`, so email can never block or
 * fail the request that triggered it. Failures are logged and sent to Sentry.
 */
export async function sendEmail(
  env: Bindings,
  mail: Email,
  opts: { attempts?: number; baseDelayMs?: number } = {},
): Promise<boolean> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    log("warn", "email not configured; skipped", { subject: oneLine(mail.subject, 40) });
    return false;
  }
  const attempts = opts.attempts ?? 3;
  const base = opts.baseDelayMs ?? 300;
  let lastError = "";
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [mail.to],
          subject: oneLine(mail.subject),
          text: mail.text,
          html: mail.html,
          ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) return true;
      lastError = `http ${res.status}`;
      if (res.status !== 429 && res.status < 500) break; // 4xx: retrying cannot help
    } catch (e) {
      lastError = String(e).slice(0, 200);
    }
    if (i < attempts) await sleep(base * 4 ** (i - 1));
  }
  log("error", "email send failed", { error: lastError, attempts });
  Sentry.captureException(new Error(`Resend send failed: ${lastError}`));
  return false;
}

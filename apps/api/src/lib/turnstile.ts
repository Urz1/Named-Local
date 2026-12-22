import { log } from "./log";

export type TurnstileResult = "ok" | "failed" | "unconfigured" | "unavailable";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Server-side Turnstile check. Fails CLOSED: an unset secret, a missing token, a network error or
 * a non-success answer all deny the submission. (Cloudflare publishes always-pass/always-fail test
 * secrets for local development; there is no code-level bypass.)
 */
export async function verifyTurnstile(
  secret: string | undefined,
  token: string | undefined,
  ip: string,
): Promise<TurnstileResult> {
  if (!secret || secret.length < 8) return "unconfigured";
  if (!token) return "failed";
  const body = new URLSearchParams({ secret, response: token });
  if (ip !== "no-ip") body.set("remoteip", ip);
  try {
    const res = await fetch(VERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      log("warn", "turnstile http error", { status: res.status });
      return "unavailable";
    }
    const data = (await res.json()) as { success?: boolean };
    return data.success === true ? "ok" : "failed";
  } catch (e) {
    log("warn", "turnstile unreachable", { error: String(e).slice(0, 200) });
    return "unavailable";
  }
}

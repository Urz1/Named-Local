// Signed, expiring addresses for client-visible screenshots.
//
// Why HMAC URLs served by the Worker instead of R2 presigned URLs: the signature is bound to the
// report token, so (a) a revoked or rotated link stops serving files immediately, not when the
// presigned URL expires; (b) no R2 S3 credentials are needed for clients; (c) the bucket name and
// account id never appear in a page a client can forward. Cost: the bytes pass through the Worker.
const enc = new TextEncoder();
const VERSION = "evidence-url.v1";

/** How long a screenshot address stays valid after the report page was rendered. */
export const EVIDENCE_URL_TTL_MS = 15 * 60 * 1000;

const b64url = (buf: ArrayBuffer): string =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

/**
 * The signing key is derived for this one purpose (SHA-256 over a fixed label and the secret), so the
 * raw session secret is never used directly as an HMAC key for anything else.
 */
async function signingKey(secret: string): Promise<CryptoKey> {
  const material = await crypto.subtle.digest("SHA-256", enc.encode(`${VERSION}:key\n${secret}`));
  return crypto.subtle.importKey("raw", material, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
}

async function hmac(secret: string, token: string, evidenceId: number, exp: number) {
  const key = await signingKey(secret);
  return crypto.subtle.sign("HMAC", key, enc.encode(`${VERSION}\n${token}\n${evidenceId}\n${exp}`));
}

export async function signEvidence(
  secret: string,
  token: string,
  evidenceId: number,
  now: number,
): Promise<{ exp: number; sig: string }> {
  const exp = now + EVIDENCE_URL_TTL_MS;
  return { exp, sig: b64url(await hmac(secret, token, evidenceId, exp)) };
}

/** True only for an unexpired signature made for exactly this token, file and expiry. */
export async function verifyEvidence(
  secret: string,
  token: string,
  evidenceId: number,
  exp: number,
  sig: string,
  now: number,
): Promise<boolean> {
  if (!Number.isSafeInteger(exp) || exp < now || exp - now > EVIDENCE_URL_TTL_MS) return false;
  const expected = b64url(await hmac(secret, token, evidenceId, exp));
  // Equal lengths by construction (43 chars) unless `sig` is malformed; compare without early exit.
  let diff = expected.length ^ sig.length;
  for (let i = 0; i < expected.length; i++)
    diff |= expected.charCodeAt(i) ^ (sig.charCodeAt(i) || 0);
  return diff === 0;
}

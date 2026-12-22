// Web Crypto is present on Workers and Node 20+; the base tsconfig has no DOM lib.
declare const crypto: { getRandomValues<T extends ArrayBufferView>(array: T): T };

/** 128 bits from a CSPRNG, lowercase hex (32 chars). */
export const REPORT_TOKEN_BYTES = 16;

export function generateReportToken(
  getRandomValues: (a: Uint8Array) => Uint8Array = (a) => crypto.getRandomValues(a),
): string {
  const bytes = getRandomValues(new Uint8Array(REPORT_TOKEN_BYTES));
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

/** Tokens we issue. */
export const REPORT_TOKEN_RE = /^[a-f0-9]{32}$/;
/** Lookup accepts legacy 24-char tokens too, so previously-sent links keep working if kept. */
export const REPORT_TOKEN_LOOKUP_RE = /^[a-z0-9]{24,64}$/;

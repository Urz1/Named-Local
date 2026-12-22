import { AwsClient } from "aws4fetch";
import type { Bindings } from "../env";

export const EVIDENCE_TYPES = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "application/pdf": "pdf",
} as const;
export type EvidenceType = keyof typeof EVIDENCE_TYPES;
export const EVIDENCE_MAX_BYTES = 10 * 1024 * 1024;
export const PRESIGN_SECONDS = 300;

/** `leads/<leadId>/<uuid>.<ext>`: server-chosen, so a caller can never pick or overwrite a key. */
export function newEvidenceKey(leadId: number, type: EvidenceType): string {
  return `leads/${leadId}/${crypto.randomUUID()}.${EVIDENCE_TYPES[type]}`;
}

export function keyBelongsToLead(key: string, leadId: number): boolean {
  return new RegExp(`^leads/${leadId}/[0-9a-f-]{36}\\.(png|jpg|webp|pdf)$`).test(key);
}

export function r2Configured(env: Bindings): boolean {
  return Boolean(
    env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET_NAME,
  );
}

/** SigV4 presigned URL against R2's S3 endpoint. The signature lives in the query string. */
export async function presign(
  env: Bindings,
  method: "PUT" | "GET",
  key: string,
  headers: Record<string, string> = {},
): Promise<string> {
  const client = new AwsClient({
    accessKeyId: env.R2_ACCESS_KEY_ID ?? "",
    secretAccessKey: env.R2_SECRET_ACCESS_KEY ?? "",
    service: "s3",
    region: "auto",
  });
  const url = new URL(
    `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_BUCKET_NAME}/${key}`,
  );
  url.searchParams.set("X-Amz-Expires", String(PRESIGN_SECONDS));
  const signed = await client.sign(new Request(url, { method, headers }), {
    aws: { signQuery: true },
  });
  return signed.url;
}

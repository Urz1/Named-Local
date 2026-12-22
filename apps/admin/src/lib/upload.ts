import type { Tool } from "@named-local/core";
import { client, ok, toApiError } from "./api";

export const UPLOAD_TYPES = ["image/png", "image/jpeg", "image/webp", "application/pdf"] as const;
export type UploadType = (typeof UPLOAD_TYPES)[number];
export const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

export function checkFile(file: File): string | null {
  if (!(UPLOAD_TYPES as readonly string[]).includes(file.type))
    return "Use a PNG, JPEG, WebP or PDF file.";
  if (file.size === 0) return "That file is empty.";
  if (file.size > UPLOAD_MAX_BYTES) return "That file is larger than 10 MB.";
  return null;
}

/** Presign -> PUT straight to R2 -> confirm. The server picks the object key and re-checks type and size. */
export async function uploadEvidence(
  leadId: number,
  file: File,
  meta: { checkId?: number | null; q?: number | null; tool?: Tool | null; caption?: string | null },
) {
  const bad = checkFile(file);
  if (bad) throw new Error(bad);
  const contentType = file.type as UploadType;
  const pre = await ok(
    client.POST("/api/admin/leads/{id}/evidence/presign", {
      params: { path: { id: leadId } },
      body: { contentType, sizeBytes: file.size },
    }),
  );
  const put = await fetch(pre.uploadUrl, { method: "PUT", headers: pre.headers, body: file });
  if (!put.ok) throw new Error("The file could not be uploaded to storage.");
  return ok(
    client.POST("/api/admin/leads/{id}/evidence", {
      params: { path: { id: leadId } },
      body: {
        key: pre.key,
        checkId: meta.checkId ?? null,
        q: meta.q ?? null,
        tool: meta.tool ?? null,
        caption: meta.caption ?? null,
      },
    }),
  );
}

export { toApiError };

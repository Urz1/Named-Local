import { questionsFor, TOOL_LABEL } from "@named-local/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, EmptyState, Skeleton } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { ApiError, client, errorMessage, ok } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { keys } from "@/lib/queries";
import type { EvidenceRow, LeadFull } from "@/lib/types";
import { uploadEvidence } from "@/lib/upload";

export function EvidenceTab({ full }: { full: LeadFull }) {
  const id = full.lead.id;
  const qc = useQueryClient();
  const [caption, setCaption] = useState("");
  const [toDelete, setToDelete] = useState<EvidenceRow | null>(null);
  const q = useQuery({
    queryKey: keys.evidence(id),
    queryFn: () => ok(client.GET("/api/admin/leads/{id}/evidence", { params: { path: { id } } })),
  });
  const upload = useMutation({
    mutationFn: (file: File) => uploadEvidence(id, file, { caption: caption.trim() || null }),
    onSuccess: () => {
      setCaption("");
      void qc.invalidateQueries({ queryKey: keys.evidence(id) });
      toast.success("File uploaded");
    },
    onError: (e) =>
      toast.error(
        e instanceof ApiError && e.status === 503
          ? "File storage is not configured on this server yet."
          : errorMessage(e),
      ),
  });
  const remove = useMutation({
    mutationFn: (e: EvidenceRow) =>
      ok(client.DELETE("/api/admin/evidence/{id}", { params: { path: { id: e.id } } })),
    onSuccess: () => {
      setToDelete(null);
      void qc.invalidateQueries({ queryKey: keys.evidence(id) });
      toast.success("File deleted");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const show = useMutation({
    mutationFn: (v: { id: number; inReport: boolean }) =>
      ok(
        client.PATCH("/api/admin/evidence/{id}", {
          params: { path: { id: v.id } },
          body: { inReport: v.inReport },
        }),
      ),
    onSuccess: (_row, v) => {
      void qc.invalidateQueries({ queryKey: keys.evidence(id) });
      toast.success(v.inReport ? "Shown in the client report" : "Hidden from the client report");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const open = async (e: EvidenceRow) => {
    try {
      const r = await ok(
        client.GET("/api/admin/evidence/{id}/url", { params: { path: { id: e.id } } }),
      );
      window.open(r.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Evidence</h2>
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <Field id="ev-caption" label="Caption (optional)" className="min-w-56 flex-1">
            <Input
              id="ev-caption"
              value={caption}
              maxLength={300}
              onChange={(e) => setCaption(e.target.value)}
            />
          </Field>
          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90">
            <Upload className="h-4 w-4" aria-hidden="true" />
            {upload.isPending ? "Uploading…" : "Upload screenshot or PDF"}
            <input
              type="file"
              className="sr-only"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              disabled={upload.isPending}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) upload.mutate(f);
              }}
            />
          </label>
          <p className="basis-full text-xs text-muted-foreground">
            PNG, JPEG, WebP or PDF, up to 10 MB. Evidence is private. Only images you tick
            &ldquo;Show in client report&rdquo; appear on the client&rsquo;s report page and PDF.
            Check a screenshot for names, phone numbers and other private details before you tick
            it.
          </p>
        </CardContent>
      </Card>
      {q.isPending ? (
        <Skeleton className="h-24" aria-busy="true" />
      ) : q.isError ? (
        <p role="alert">{errorMessage(q.error)}</p>
      ) : q.data.length === 0 ? (
        <EmptyState title="No evidence yet">
          Screenshots of AI answers go here, or attach them to a single question and tool on the
          Checks tab.
        </EmptyState>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {q.data.map((e) => (
            <li key={e.id}>
              <Card>
                <CardContent className="flex flex-col gap-2 pt-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{e.contentType === "application/pdf" ? "PDF" : "Image"}</Badge>
                    {e.q !== null && e.tool !== null ? (
                      <Badge tone="primary" title={questionsFor(full.lead.trade)[e.q - 1]}>
                        Q{e.q} · {TOOL_LABEL[e.tool]}
                      </Badge>
                    ) : null}
                    <span className="text-xs text-muted-foreground">
                      {(e.sizeBytes / 1024).toFixed(0)} KB
                    </span>
                  </div>
                  <p>{e.caption ?? <span className="text-muted-foreground">No caption</span>}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(e.createdAt)}</p>
                  {e.contentType.startsWith("image/") ? (
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        checked={e.inReport}
                        disabled={show.isPending}
                        onChange={(ev) => show.mutate({ id: e.id, inReport: ev.target.checked })}
                      />
                      Show in client report
                    </label>
                  ) : null}
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => void open(e)}>
                      <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setToDelete(e)}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this file?"
        description="The file is removed from storage and cannot be recovered."
        confirmLabel="Delete file"
        busy={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete)}
      />
    </div>
  );
}

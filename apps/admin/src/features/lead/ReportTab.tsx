import {
  buildPublicReport,
  REPORT_GAPS_MAX,
  REPORT_HONESTY_NOTE,
  reportInputSchema,
} from "@named-local/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Eye, EyeOff, Mail, RefreshCw, Rocket } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { copyText } from "@/components/CopyButton";
import { SaveState } from "@/components/SaveState";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/form";
import { client, errorMessage, ok } from "@/lib/api";
import { useAutosave } from "@/lib/autosave";
import { formatDateTime } from "@/lib/format";
import { keys } from "@/lib/queries";
import type { AdminReport, LeadFull } from "@/lib/types";
import { ReportView } from "./ReportView";

interface Fields {
  summary: string;
  gaps: string;
  next: string;
}

export function ReportTab({ full }: { full: LeadFull }) {
  const lead = full.lead;
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: keys.report(lead.id),
    queryFn: () =>
      ok(client.GET("/api/admin/leads/{id}/report", { params: { path: { id: lead.id } } })),
  });
  if (q.isPending) return <Skeleton className="h-64" aria-busy="true" />;
  if (q.isError) return <p role="alert">{errorMessage(q.error)}</p>;
  return (
    <Editor
      full={full}
      data={q.data}
      onChanged={() => void qc.invalidateQueries({ queryKey: keys.report(lead.id) })}
    />
  );
}

function Editor({
  full,
  data,
  onChanged,
}: {
  full: LeadFull;
  data: AdminReport;
  onChanged: () => void;
}) {
  const lead = full.lead;
  const qc = useQueryClient();
  const seed = data.draft ?? data.current;
  const [f, setF] = useState<Fields>({
    summary: seed?.summary ?? "",
    gaps: (seed?.gaps ?? []).join("\n"),
    next: seed?.next ?? "",
  });
  const [confirm, setConfirm] = useState<null | "rotate" | "unpublish">(null);
  const first = useRef(true);

  const save = useAutosave(async (v: Fields) => {
    await ok(
      client.PUT("/api/admin/leads/{id}/report/draft", {
        params: { path: { id: lead.id } },
        body: { summary: v.summary, gaps: v.gaps.split("\n"), next: v.next },
      }),
    );
  });
  const { queue } = save;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (f.summary.trim()) queue(f);
  }, [f, queue]);

  const parsed = reportInputSchema.safeParse({ summary: f.summary, gaps: f.gaps, next: f.next });
  const gapCount = f.gaps.split("\n").filter((g) => g.trim()).length;
  const published = Boolean(data.current?.published);

  // The preview is built by the same function the API uses for the public endpoint.
  const preview = useMemo(
    () =>
      buildPublicReport({
        business: lead.business,
        city: lead.city,
        report: parsed.success
          ? parsed.data
          : { summary: f.summary || "(write the short answer)", gaps: [], next: "" },
        publishedAt: data.current?.publishedAt ?? Date.now(),
        checks: full.checks.map((c) => ({
          kind: c.kind,
          date: c.date,
          ai: c.ai,
          gbp: c.gbp,
          revs: c.revs,
          listings: c.listings,
          website: c.website,
          total: c.total,
          results: c.results,
        })),
        tasks: full.tasks,
      }),
    [
      lead.business,
      lead.city,
      parsed,
      f.summary,
      data.current?.publishedAt,
      full.checks,
      full.tasks,
    ],
  );

  const publish = useMutation({
    mutationFn: async (notifyClient: boolean) => {
      if (!parsed.success)
        throw new Error(parsed.error.issues[0]?.message ?? "The report is not complete.");
      await save.flush();
      return ok(
        client.POST("/api/admin/leads/{id}/report/publish", {
          params: { path: { id: lead.id } },
          body: {
            report: { summary: f.summary, gaps: f.gaps.split("\n"), next: f.next },
            notifyClient,
          },
        }),
      );
    },
    onSuccess: (r, notify) => {
      onChanged();
      void qc.invalidateQueries({ queryKey: keys.lead(lead.id) });
      toast.success(
        notify
          ? r.emailQueued
            ? "Published and emailed to the client"
            : "Published (no email sent: the lead has no email)"
          : "Published",
      );
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const unpublish = useMutation({
    mutationFn: () =>
      ok(
        client.POST("/api/admin/leads/{id}/report/unpublish", {
          params: { path: { id: lead.id } },
        }),
      ),
    onSuccess: () => {
      setConfirm(null);
      onChanged();
      void qc.invalidateQueries({ queryKey: keys.lead(lead.id) });
      toast.success("Unpublished. The client link now shows “not available”.");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const rotate = useMutation({
    mutationFn: () =>
      ok(
        client.POST("/api/admin/leads/{id}/report/rotate-token", {
          params: { path: { id: lead.id } },
        }),
      ),
    onSuccess: () => {
      setConfirm(null);
      onChanged();
      toast.success("New link created. The old link no longer works.");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const url = data.url;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Report</h2>
          <div className="flex items-center gap-3">
            <Badge tone={published ? "success" : "neutral"}>
              {published ? `Published v${data.current?.version ?? ""}` : "Not published"}
            </Badge>
            <SaveState status={save.status} error={save.error} onRetry={() => void save.retry()} />
          </div>
        </div>
        <Card>
          <CardContent className="flex flex-col gap-4 pt-4">
            <Field
              id="rp-summary"
              label="The short answer"
              error={f.summary.trim() === "" ? "Required before publishing." : undefined}
              hint="Two or three plain sentences. Describe what was checked and what changed. Never promise results."
            >
              <Textarea
                id="rp-summary"
                rows={5}
                maxLength={2000}
                value={f.summary}
                onChange={(e) => setF({ ...f, summary: e.target.value })}
                aria-invalid={f.summary.trim() === "" || undefined}
              />
            </Field>
            <Field
              id="rp-gaps"
              label={`Top gaps and fixes (one per line, ${gapCount}/${REPORT_GAPS_MAX})`}
              error={gapCount > REPORT_GAPS_MAX ? `At most ${REPORT_GAPS_MAX} lines.` : undefined}
            >
              <Textarea
                id="rp-gaps"
                rows={6}
                value={f.gaps}
                onChange={(e) => setF({ ...f, gaps: e.target.value })}
              />
            </Field>
            <Field id="rp-next" label="What happens next">
              <Textarea
                id="rp-next"
                rows={3}
                maxLength={1000}
                value={f.next}
                onChange={(e) => setF({ ...f, next: e.target.value })}
              />
            </Field>
            <div>
              <p className="text-sm font-medium">About this report (locked)</p>
              <p className="mt-1 rounded-md bg-muted p-3 text-sm" data-testid="locked-honesty-note">
                <span className="sr-only">Read only: </span>
                {REPORT_HONESTY_NOTE}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                This text is added to every client report and cannot be edited or removed.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Client link</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {published && url ? (
              <>
                <p
                  className="break-all rounded-md bg-muted p-2 font-mono text-xs"
                  data-testid="report-url"
                >
                  {url}
                </p>
                <p className="text-xs text-muted-foreground" data-testid="report-receipt">
                  {data.current?.firstViewedAt
                    ? `First opened by the client: ${formatDateTime(data.current.firstViewedAt)}`
                    : "Not opened yet. (Only the first open is recorded: no count, no IP address.)"}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () =>
                      (await copyText(url))
                        ? toast.success("Link copied")
                        : toast.error("Could not copy")
                    }
                  >
                    <Copy className="h-4 w-4" aria-hidden="true" /> Copy link
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!lead.email || publish.isPending}
                    title={lead.email ? undefined : "Add an email to the lead first"}
                    onClick={() => publish.mutate(true)}
                  >
                    <Mail className="h-4 w-4" aria-hidden="true" /> Email to client
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setConfirm("rotate")}>
                    <RefreshCw className="h-4 w-4" aria-hidden="true" /> New link
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setConfirm("unpublish")}>
                    <EyeOff className="h-4 w-4" aria-hidden="true" /> Unpublish
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  “Email to client” publishes the current text as a new version and sends the link
                  to {lead.email ?? "the lead's email"}.
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Nobody can open a report until you publish it.
                {data.current
                  ? " It was unpublished: the old link stays off until you publish again."
                  : ""}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => publish.mutate(false)}
                disabled={!parsed.success || publish.isPending}
              >
                <Rocket className="h-4 w-4" aria-hidden="true" />{" "}
                {published ? "Publish changes" : "Publish report"}
              </Button>
              {!parsed.success ? (
                <span className="self-center text-xs text-destructive">
                  {parsed.error.issues[0]?.message}
                </span>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>

      <div>
        <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold">
          <Eye className="h-5 w-5" aria-hidden="true" /> Exactly what the client sees
        </h2>
        {preview ? (
          <ReportView report={preview} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Write the short answer to see the preview.
          </p>
        )}
      </div>

      <ConfirmDialog
        open={confirm === "unpublish"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Unpublish this report?"
        description="The client link stops working right away. The text and the link are kept, so publishing again turns the same link back on."
        confirmLabel="Unpublish"
        busy={unpublish.isPending}
        onConfirm={() => unpublish.mutate()}
      />
      <ConfirmDialog
        open={confirm === "rotate"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Create a new link?"
        description="The current link stops working immediately, for everyone who has it. You will need to send the new link to the client."
        confirmLabel="Create new link"
        busy={rotate.isPending}
        onConfirm={() => rotate.mutate()}
      />
    </div>
  );
}

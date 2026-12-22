import type { Status } from "@named-local/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { ArrowLeft, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorPanel } from "@/components/ErrorBoundary";
import { STATUS_LABEL, STATUS_ORDER } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ActivityTab } from "@/features/lead/ActivityTab";
import { AssistTab } from "@/features/lead/AssistTab";
import { ChecksTab } from "@/features/lead/ChecksTab";
import { DeliveryTab } from "@/features/lead/DeliveryTab";
import { EvidenceTab } from "@/features/lead/EvidenceTab";
import { FixPackTab } from "@/features/lead/FixPackTab";
import { OverviewTab } from "@/features/lead/OverviewTab";
import { ReportTab } from "@/features/lead/ReportTab";
import { ScriptsTab } from "@/features/lead/ScriptsTab";
import { client, errorMessage, ok } from "@/lib/api";
import { invalidateLead, keys, leadQuery, usePatchLead } from "@/lib/queries";
import type { LeadTab } from "@/router";

const TAB_LABEL: Record<LeadTab, string> = {
  overview: "Overview",
  checks: "Checks",
  assist: "Assisted check",
  evidence: "Evidence",
  report: "Report",
  fixpack: "Fix pack",
  delivery: "Delivery",
  scripts: "Scripts & calls",
  activity: "Activity",
};
const TABS = Object.keys(TAB_LABEL) as LeadTab[];

export function LeadPage() {
  const { leadId } = useParams({ from: "/_app/leads/$leadId" });
  const id = Number(leadId);
  const { tab = "overview" } = useSearch({ from: "/_app/leads/$leadId" });
  const navigate = useNavigate({ from: "/leads/$leadId" });
  const qc = useQueryClient();
  const q = useQuery({ ...leadQuery(id), enabled: Number.isInteger(id) && id > 0 });
  const patch = usePatchLead();
  const [confirm, setConfirm] = useState(false);

  const remove = useMutation({
    mutationFn: () => ok(client.DELETE("/api/admin/leads/{id}", { params: { path: { id } } })),
    onSuccess: () => {
      invalidateLead(qc, id);
      setConfirm(false);
      void navigate({ to: "/pipeline" });
      toast("Lead deleted", {
        description: "You can still restore it.",
        action: {
          label: "Undo",
          onClick: async () => {
            try {
              await ok(client.POST("/api/admin/leads/{id}/restore", { params: { path: { id } } }));
              invalidateLead(qc, id);
              void qc.invalidateQueries({ queryKey: keys.leads });
              toast.success("Restored");
            } catch (e) {
              toast.error(errorMessage(e));
            }
          },
        },
      });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (!Number.isInteger(id) || id <= 0)
    return <ErrorPanel error={new Error("That lead address is not valid.")} />;
  if (q.isPending) return <Skeleton className="h-64" aria-busy="true" />;
  if (q.isError) return <ErrorPanel error={q.error} reset={() => void q.refetch()} />;
  const full = q.data;
  const lead = full.lead;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link
          to="/pipeline"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Pipeline
        </Link>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold">{lead.business}</h1>
            <p className="text-sm text-muted-foreground">
              {lead.city ?? "No city"}
              {lead.isDemo ? " · demo data" : ""}
              {lead.deletedAt ? " · deleted" : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm font-medium">
              Stage
              <Select
                value={lead.status}
                onChange={(e) => patch.mutate({ id, patch: { status: e.target.value as Status } })}
              >
                {STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </Select>
            </label>
            <Button variant="destructive" onClick={() => setConfirm(true)}>
              <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
            </Button>
          </div>
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(t) => void navigate({ search: { tab: t as LeadTab }, replace: true })}
      >
        <TabsList aria-label="Lead sections">
          {TABS.map((t) => (
            <TabsTrigger key={t} value={t}>
              {TAB_LABEL[t]}
            </TabsTrigger>
          ))}
        </TabsList>
        {/* Only the open tab is mounted: no hidden grids or editors running in the background. */}
        <TabsContent value="overview">
          {tab === "overview" && <OverviewTab key={lead.id} lead={lead} />}
        </TabsContent>
        <TabsContent value="checks">{tab === "checks" && <ChecksTab full={full} />}</TabsContent>
        <TabsContent value="assist">{tab === "assist" && <AssistTab full={full} />}</TabsContent>
        <TabsContent value="evidence">
          {tab === "evidence" && <EvidenceTab full={full} />}
        </TabsContent>
        <TabsContent value="report">{tab === "report" && <ReportTab full={full} />}</TabsContent>
        <TabsContent value="fixpack">{tab === "fixpack" && <FixPackTab lead={lead} />}</TabsContent>
        <TabsContent value="delivery">
          {tab === "delivery" && <DeliveryTab full={full} />}
        </TabsContent>
        <TabsContent value="scripts">{tab === "scripts" && <ScriptsTab full={full} />}</TabsContent>
        <TabsContent value="activity">
          {tab === "activity" && <ActivityTab leadId={id} />}
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Delete ${lead.business}?`}
        description="The lead is hidden and can be restored (Undo appears right after). Its checks, evidence and report link stay stored until you purge deleted leads in Settings."
        confirmLabel="Delete lead"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}

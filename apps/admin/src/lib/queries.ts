import type { Status, TaskKey } from "@named-local/core";
import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { authFetch, client, errorMessage, ok } from "./api";
import type { Dashboard, Lead, LeadFull, LeadPage, LeadQueryParams, Marketing, Me } from "./types";

export const keys = {
  me: ["me"] as const,
  dashboard: ["dashboard"] as const,
  marketing: (days: number) => ["marketing", days] as const,
  leads: ["leads"] as const,
  leadList: (p: LeadQueryParams) => ["leads", "list", p] as const,
  leadAll: ["leads", "all"] as const,
  lead: (id: number) => ["lead", id] as const,
  report: (id: number) => ["report", id] as const,
  evidence: (id: number) => ["evidence", id] as const,
  calls: (id: number) => ["calls", id] as const,
  audit: (id: number) => ["audit", id] as const,
};

export const meQuery = queryOptions({
  queryKey: keys.me,
  queryFn: (): Promise<Me> => ok(client.GET("/api/admin/me")),
  staleTime: 60_000,
  retry: false,
});

export const dashboardQuery = queryOptions({
  queryKey: keys.dashboard,
  queryFn: (): Promise<Dashboard> => ok(client.GET("/api/admin/dashboard")),
  staleTime: 15_000,
});

export const marketingQuery = (days: number) =>
  queryOptions({
    queryKey: keys.marketing(days),
    queryFn: (): Promise<Marketing> =>
      ok(client.GET("/api/admin/marketing", { params: { query: { days } } })),
    staleTime: 15_000,
  });

export const leadListQuery = (params: LeadQueryParams) =>
  queryOptions({
    queryKey: keys.leadList(params),
    queryFn: (): Promise<LeadPage> =>
      ok(client.GET("/api/admin/leads", { params: { query: params } })),
    placeholderData: (prev) => prev,
  });

/** Every (non-deleted) lead, for the board. Pages of 100, capped at 500. */
export const allLeadsQuery = queryOptions({
  queryKey: keys.leadAll,
  queryFn: async (): Promise<Lead[]> => {
    const out: Lead[] = [];
    for (let page = 1; page <= 5; page++) {
      const r = await ok(
        client.GET("/api/admin/leads", {
          params: { query: { page, pageSize: 100, sort: "updatedAt", order: "desc" } },
        }),
      );
      out.push(...r.items);
      if (out.length >= r.total) break;
    }
    return out;
  },
  staleTime: 15_000,
});

export const leadQuery = (id: number) =>
  queryOptions({
    queryKey: keys.lead(id),
    queryFn: (): Promise<LeadFull> =>
      ok(client.GET("/api/admin/leads/{id}", { params: { path: { id } } })),
  });

export function useMe() {
  return useQuery(meQuery);
}

/** Everything that depends on a lead's data after a write. */
export function invalidateLead(qc: QueryClient, id: number) {
  void qc.invalidateQueries({ queryKey: keys.lead(id) });
  void qc.invalidateQueries({ queryKey: keys.leads });
  void qc.invalidateQueries({ queryKey: keys.dashboard });
}

type PatchBody = NonNullable<
  import("@/api/schema").paths["/api/admin/leads/{id}"]["patch"]["requestBody"]
>["content"]["application/json"];

function patchCaches(qc: QueryClient, id: number, patch: Partial<Lead>) {
  const apply = (l: Lead): Lead => (l.id === id ? { ...l, ...patch } : l);
  qc.setQueriesData<LeadPage>({ queryKey: ["leads", "list"] }, (old) =>
    old ? { ...old, items: old.items.map(apply) } : old,
  );
  qc.setQueryData<Lead[]>(keys.leadAll, (old) => old?.map(apply));
  qc.setQueryData<LeadFull>(keys.lead(id), (old) =>
    old ? { ...old, lead: { ...old.lead, ...patch } } : old,
  );
}

/** PATCH a lead with an optimistic cache update and rollback on failure. */
export function usePatchLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: PatchBody }) =>
      ok(client.PATCH("/api/admin/leads/{id}", { params: { path: { id } }, body: patch })),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: keys.leads });
      await qc.cancelQueries({ queryKey: keys.lead(id) });
      const snapshot = {
        all: qc.getQueryData<Lead[]>(keys.leadAll),
        lists: qc.getQueriesData<LeadPage>({ queryKey: ["leads", "list"] }),
        full: qc.getQueryData<LeadFull>(keys.lead(id)),
      };
      // Only fields the cache already holds in the same shape can be applied optimistically.
      const { notes, ...rest } = patch;
      patchCaches(qc, id, {
        ...rest,
        ...(notes !== undefined ? { notes: notes ?? null } : {}),
      } as Partial<Lead>);
      return { id, snapshot };
    },
    onError: (e, _v, ctx) => {
      if (ctx) {
        qc.setQueryData(keys.leadAll, ctx.snapshot.all);
        for (const [k, v] of ctx.snapshot.lists) qc.setQueryData(k, v);
        qc.setQueryData(keys.lead(ctx.id), ctx.snapshot.full);
      }
      toast.error(errorMessage(e));
    },
    onSettled: (_d, _e, v) => invalidateLead(qc, v.id),
  });
}

export function useSetStatus() {
  const patch = usePatchLead();
  return (id: number, status: Status) => patch.mutate({ id, patch: { status } });
}

export function useToggleTask(leadId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, done }: { key: TaskKey; done: boolean }) =>
      ok(
        client.PUT("/api/admin/leads/{id}/tasks", {
          params: { path: { id: leadId } },
          body: { key, done },
        }),
      ),
    onMutate: async ({ key, done }) => {
      await qc.cancelQueries({ queryKey: keys.lead(leadId) });
      const prev = qc.getQueryData<LeadFull>(keys.lead(leadId));
      qc.setQueryData<LeadFull>(keys.lead(leadId), (old) =>
        old ? { ...old, tasks: old.tasks.map((t) => (t.key === key ? { ...t, done } : t)) } : old,
      );
      return { prev };
    },
    onError: (e, _v, ctx) => {
      qc.setQueryData(keys.lead(leadId), ctx?.prev);
      toast.error(errorMessage(e));
    },
    onSettled: () => invalidateLead(qc, leadId),
  });
}

export function useSignOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => authFetch("/sign-out", { method: "POST", json: {} }),
    onSettled: () => {
      qc.clear();
      window.location.assign("/login");
    },
  });
}

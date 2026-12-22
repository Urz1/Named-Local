import { PLAN_KEYS, PLANS, STATUSES, type Status } from "@named-local/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Columns3, Keyboard, Plus, Table2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ErrorPanel } from "@/components/ErrorBoundary";
import { STATUS_LABEL } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { EmptyState, Skeleton } from "@/components/ui/card";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/form";
import { Board } from "@/features/pipeline/Board";
import { LeadTable } from "@/features/pipeline/LeadTable";
import { QuickAdd } from "@/features/pipeline/QuickAdd";
import {
  DEFAULT_VIEWS,
  type SavedView,
  savedViewsSchema,
  VIEWS_KEY,
  type ViewFilter,
} from "@/features/pipeline/views";
import { client, errorMessage, ok } from "@/lib/api";
import { allLeadsQuery, invalidateLead, keys, leadListQuery, usePatchLead } from "@/lib/queries";
import { useStored } from "@/lib/storage";
import type { LeadQueryParams } from "@/lib/types";

const PAGE_SIZE = 25;
const SHORTCUTS: [string, string][] = [
  ["/", "Focus search"],
  ["n", "Add a lead"],
  ["j / k", "Next / previous row"],
  ["Enter", "Open the highlighted lead"],
  ["x", "Select the highlighted lead"],
  ["b", "Switch table / board"],
  ["?", "Show this list"],
];

function isTyping(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return (
    t.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) ||
    t.closest("[role=dialog]") !== null
  );
}

export function PipelinePage() {
  const search = useSearch({ from: "/_app/pipeline" });
  const navigate = useNavigate({ from: "/pipeline" });
  const qc = useQueryClient();
  const view = search.view ?? "table";
  const sort = search.sort ?? "updatedAt";
  const order = search.order ?? "desc";
  const page = search.page ?? 1;

  const [addOpen, setAddOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [activeIndex, setActiveIndex] = useState(-1);
  const [views, setViews] = useStored(VIEWS_KEY, savedViewsSchema, DEFAULT_VIEWS);
  const searchRef = useRef<HTMLInputElement>(null);
  const [qText, setQText] = useState(search.q ?? "");

  const setSearch = useCallback(
    (patch: Partial<typeof search>) =>
      void navigate({ search: (prev) => ({ ...prev, page: 1, ...patch }), replace: true }),
    [navigate],
  );

  // Debounce the search box into the URL.
  useEffect(() => {
    const t = setTimeout(() => {
      if ((search.q ?? "") !== qText.trim()) setSearch({ q: qText.trim() || undefined });
    }, 300);
    return () => clearTimeout(t);
  }, [qText, search.q, setSearch]);

  const params: LeadQueryParams = {
    q: search.q,
    status: search.status,
    plan: search.plan,
    paid: search.paid,
    sort,
    order,
    page,
    pageSize: PAGE_SIZE,
  };
  const list = useQuery({ ...leadListQuery(params), enabled: view === "table" });
  const all = useQuery({ ...allLeadsQuery, enabled: view === "board" });
  const leads = view === "table" ? (list.data?.items ?? []) : [];
  const total = list.data?.total ?? 0;
  const patch = usePatchLead();

  const boardLeads = useMemo(() => {
    const q = (search.q ?? "").toLowerCase();
    return (all.data ?? []).filter(
      (l) =>
        (!q ||
          [l.business, l.city, l.contact, l.email, l.phone].some((v) =>
            v?.toLowerCase().includes(q),
          )) &&
        (!search.plan || l.plan === search.plan),
    );
  }, [all.data, search.q, search.plan]);

  // Keyboard shortcuts (not while typing or while a dialog is open).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      const k = e.key;
      if (k === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (k === "n") {
        e.preventDefault();
        setAddOpen(true);
      } else if (k === "?") setHelpOpen(true);
      else if (k === "b") setSearch({ view: view === "table" ? "board" : "table" });
      else if (view === "table" && (k === "j" || k === "k")) {
        setActiveIndex((i) => Math.max(0, Math.min(leads.length - 1, i + (k === "j" ? 1 : -1))));
      } else if (view === "table" && k === "Enter" && leads[activeIndex]) {
        void navigate({ to: "/leads/$leadId", params: { leadId: String(leads[activeIndex].id) } });
      } else if (view === "table" && k === "x" && leads[activeIndex]) {
        const id = leads[activeIndex].id;
        setSelected((s) => {
          const n = new Set(s);
          if (n.has(id)) n.delete(id);
          else n.add(id);
          return n;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, leads, activeIndex, navigate, setSearch]);

  const toggle = useCallback((id: number) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);
  const toggleAll = useCallback(
    (all: boolean) => setSelected(all ? new Set(leads.map((l) => l.id)) : new Set()),
    [leads],
  );

  const bulkStatus = async (status: Status) => {
    const ids = [...selected];
    const res = await Promise.allSettled(
      ids.map((id) =>
        ok(client.PATCH("/api/admin/leads/{id}", { params: { path: { id } }, body: { status } })),
      ),
    );
    const failed = res.filter((r) => r.status === "rejected").length;
    for (const id of ids) invalidateLead(qc, id);
    if (failed) toast.error(`${failed} of ${ids.length} could not be updated.`);
    else toast.success(`Moved ${ids.length} to ${STATUS_LABEL[status]}`);
    setSelected(new Set());
  };

  const remove = useMutation({
    mutationFn: async (ids: number[]) => {
      const res = await Promise.allSettled(
        ids.map((id) => ok(client.DELETE("/api/admin/leads/{id}", { params: { path: { id } } }))),
      );
      return ids.filter((_, i) => res[i]?.status === "fulfilled");
    },
    onSuccess: (done) => {
      for (const id of done) invalidateLead(qc, id);
      setSelected(new Set());
      setConfirmDelete(false);
      toast(`Deleted ${done.length} ${done.length === 1 ? "lead" : "leads"}`, {
        description: "They stay recoverable until purged.",
        action: {
          label: "Undo",
          onClick: async () => {
            await Promise.allSettled(
              done.map((id) =>
                ok(client.POST("/api/admin/leads/{id}/restore", { params: { path: { id } } })),
              ),
            );
            void qc.invalidateQueries({ queryKey: keys.leads });
            void qc.invalidateQueries({ queryKey: keys.dashboard });
            toast.success("Restored");
          },
        },
      });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const currentFilter: ViewFilter = {
    q: search.q,
    status: search.status,
    plan: search.plan,
    paid: search.paid,
    sort,
    order,
  };
  const applyView = (v: SavedView) =>
    setSearch({
      q: undefined,
      status: undefined,
      plan: undefined,
      paid: undefined,
      sort: undefined,
      order: undefined,
      ...v.filter,
    });
  const [viewName, setViewName] = useState("");

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const loading = view === "table" ? list.isPending : all.isPending;
  const error = view === "table" ? list.error : all.error;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Pipeline</h1>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setHelpOpen(true)}
            aria-label="Keyboard shortcuts"
          >
            <Keyboard className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            variant="secondary"
            onClick={() => setSearch({ view: view === "table" ? "board" : "table" })}
          >
            {view === "table" ? (
              <Columns3 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Table2 className="h-4 w-4" aria-hidden="true" />
            )}
            {view === "table" ? "Board view" : "Table view"}
          </Button>
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Add lead
          </Button>
        </div>
      </div>

      <search className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-medium">
          Search
          <Input
            ref={searchRef}
            type="search"
            value={qText}
            onChange={(e) => setQText(e.target.value)}
            placeholder="Business, contact, city, email… (press /)"
          />
        </label>
        {view === "table" ? (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Stage
            <Select
              value={search.status ?? ""}
              onChange={(e) =>
                setSearch({ status: (e.target.value || undefined) as Status | undefined })
              }
            >
              <option value="">All stages</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
        <label className="flex flex-col gap-1 text-sm font-medium">
          Plan
          <Select
            value={search.plan ?? ""}
            onChange={(e) =>
              setSearch({
                plan: (e.target.value || undefined) as (typeof PLAN_KEYS)[number] | undefined,
              })
            }
          >
            <option value="">Any plan</option>
            {PLAN_KEYS.map((p) => (
              <option key={p} value={p}>
                {PLANS[p].label}
              </option>
            ))}
          </Select>
        </label>
        {view === "table" ? (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Payment
            <Select
              value={search.paid ?? ""}
              onChange={(e) =>
                setSearch({ paid: (e.target.value || undefined) as "true" | "false" | undefined })
              }
            >
              <option value="">Any</option>
              <option value="true">Paid</option>
              <option value="false">Not paid</option>
            </Select>
          </label>
        ) : null}
      </search>

      {view === "table" ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-2">
            <span className="font-medium">Saved views</span>
            <Select
              aria-label="Saved views"
              value=""
              onChange={(e) => {
                const v = views.find((x) => x.name === e.target.value);
                if (v) applyView(v);
              }}
            >
              <option value="">Choose…</option>
              {views.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name}
                </option>
              ))}
            </Select>
          </label>
          <Input
            aria-label="Name for this view"
            className="w-44"
            placeholder="Name this view"
            value={viewName}
            onChange={(e) => setViewName(e.target.value)}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={!viewName.trim()}
            onClick={() => {
              const name = viewName.trim().slice(0, 40);
              setViews((vs) =>
                [...vs.filter((v) => v.name !== name), { name, filter: currentFilter }].slice(-20),
              );
              setViewName("");
              toast.success(`Saved view “${name}”`);
            }}
          >
            Save view
          </Button>
          {views.some((v) => !DEFAULT_VIEWS.some((d) => d.name === v.name)) ? (
            <Button variant="ghost" size="sm" onClick={() => setViews(DEFAULT_VIEWS)}>
              Reset views
            </Button>
          ) : null}
        </div>
      ) : null}

      {selected.size > 0 && view === "table" ? (
        <section
          aria-label="Bulk actions"
          className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-accent p-2 text-sm"
        >
          <span className="font-medium">{selected.size} selected</span>
          <label className="flex items-center gap-2">
            <span>Move to</span>
            <Select
              aria-label="Move selected leads to stage"
              value=""
              onChange={(e) => {
                if (e.target.value) void bulkStatus(e.target.value as Status);
              }}
            >
              <option value="">Stage…</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </label>
          <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}>
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            Clear selection
          </Button>
        </section>
      ) : null}

      {error ? (
        <ErrorPanel
          error={error}
          reset={() => void (view === "table" ? list.refetch() : all.refetch())}
        />
      ) : loading ? (
        <div role="status" aria-busy="true" className="flex flex-col gap-2">
          <span className="sr-only">Loading leads</span>
          {Array.from({ length: 6 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : view === "board" ? (
        boardLeads.length === 0 ? (
          <EmptyState
            title="No leads match"
            action={<Button onClick={() => setAddOpen(true)}>Add a lead</Button>}
          >
            Try clearing the search, or add a lead.
          </EmptyState>
        ) : (
          <Board
            leads={boardLeads}
            onMove={(id, status) => patch.mutate({ id, patch: { status } })}
          />
        )
      ) : leads.length === 0 ? (
        <EmptyState
          title={
            search.q || search.status || search.plan || search.paid
              ? "No leads match these filters"
              : "No leads yet"
          }
          action={<Button onClick={() => setAddOpen(true)}>Add a lead</Button>}
        >
          {search.q || search.status || search.plan || search.paid
            ? "Clear a filter or try different words."
            : "Website form submissions land here. You can also add a lead by hand."}
        </EmptyState>
      ) : (
        <>
          <LeadTable
            leads={leads}
            sort={sort}
            order={order}
            onSort={(s) =>
              setSearch({
                sort: s,
                order:
                  s === sort && order === "desc"
                    ? "asc"
                    : s === sort
                      ? "desc"
                      : s === "business"
                        ? "asc"
                        : "desc",
              })
            }
            selected={selected}
            onToggle={toggle}
            onToggleAll={toggleAll}
            activeId={leads[activeIndex]?.id ?? null}
          />
          <nav aria-label="Pages" className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground" aria-live="polite">
              {total} {total === 1 ? "lead" : "leads"} · page {page} of {pages}
            </span>
            <span className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => void navigate({ search: (p) => ({ ...p, page: page - 1 }) })}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= pages}
                onClick={() => void navigate({ search: (p) => ({ ...p, page: page + 1 }) })}
              >
                Next
              </Button>
            </span>
          </nav>
        </>
      )}

      <QuickAdd open={addOpen} onOpenChange={setAddOpen} />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${selected.size} ${selected.size === 1 ? "lead" : "leads"}?`}
        description="They are hidden from the pipeline and can be restored with Undo right after, or purged later in Settings."
        confirmLabel="Delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate([...selected])}
      />
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent title="Keyboard shortcuts">
          <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1.5 text-sm">
            {SHORTCUTS.map(([k, d]) => (
              <div key={k} className="contents">
                <dt>
                  <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">
                    {k}
                  </kbd>
                </dt>
                <dd>{d}</dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </div>
  );
}

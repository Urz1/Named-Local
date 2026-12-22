import { PLANS } from "@named-local/core";
import { Link } from "@tanstack/react-router";
import { type ColumnDef, flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useMemo } from "react";
import { StatusBadge } from "@/components/StatusBadge";
import { Checkbox } from "@/components/ui/form";
import { formatDate, formatMoney } from "@/lib/format";
import type { Lead } from "@/lib/types";
import { cn } from "@/lib/utils";

type Sort = "createdAt" | "updatedAt" | "business" | "status";

export function LeadTable({
  leads,
  sort,
  order,
  onSort,
  selected,
  onToggle,
  onToggleAll,
  activeId,
}: {
  leads: Lead[];
  sort: Sort;
  order: "asc" | "desc";
  onSort: (s: Sort) => void;
  selected: ReadonlySet<number>;
  onToggle: (id: number) => void;
  onToggleAll: (all: boolean) => void;
  activeId: number | null;
}) {
  const columns = useMemo<ColumnDef<Lead>[]>(
    () => [
      {
        id: "select",
        header: () => (
          <Checkbox
            aria-label="Select all leads on this page"
            checked={leads.length > 0 && leads.every((l) => selected.has(l.id))}
            onChange={(e) => onToggleAll(e.target.checked)}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label={`Select ${row.original.business}`}
            checked={selected.has(row.original.id)}
            onChange={() => onToggle(row.original.id)}
          />
        ),
      },
      {
        id: "business",
        header: "Business",
        cell: ({ row }) => (
          <div className="min-w-0">
            <Link
              to="/leads/$leadId"
              params={{ leadId: String(row.original.id) }}
              className="font-medium hover:underline"
            >
              {row.original.business}
            </Link>
            <p className="truncate text-xs text-muted-foreground">
              {row.original.contact ?? row.original.email ?? row.original.phone ?? ""}
            </p>
          </div>
        ),
      },
      { id: "city", header: "City", cell: ({ row }) => row.original.city ?? "-" },
      {
        id: "status",
        header: "Stage",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        id: "plan",
        header: "Plan",
        cell: ({ row }) => {
          const l = row.original;
          if (!l.plan) return <span className="text-muted-foreground">-</span>;
          return (
            <span>
              {PLANS[l.plan].label.replace(" (launch price)", "")}
              <span className="block text-xs text-muted-foreground">
                {formatMoney(l.amountCents)} · {l.paid ? "paid" : "unpaid"}
              </span>
            </span>
          );
        },
      },
      { id: "updatedAt", header: "Updated", cell: ({ row }) => formatDate(row.original.updatedAt) },
    ],
    [leads, selected, onToggle, onToggleAll],
  );
  const table = useReactTable({
    data: leads,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (l) => String(l.id),
    manualSorting: true,
  });

  const sortable: Record<string, Sort> = {
    business: "business",
    status: "status",
    updatedAt: "updatedAt",
  };

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">
          Leads. Use j and k to move, Enter to open, x to select.
        </caption>
        <thead className="border-b border-border bg-muted">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((h) => {
                const s = sortable[h.column.id];
                const active = s === sort;
                return (
                  <th
                    key={h.id}
                    scope="col"
                    className="px-3 py-2 font-medium"
                    aria-sort={
                      s && active ? (order === "asc" ? "ascending" : "descending") : undefined
                    }
                  >
                    {s ? (
                      <button
                        type="button"
                        onClick={() => onSort(s)}
                        className="inline-flex items-center gap-1 hover:underline"
                      >
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        {active ? (
                          order === "asc" ? (
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown
                            className="h-3.5 w-3.5 text-muted-foreground"
                            aria-hidden="true"
                          />
                        )}
                        <span className="sr-only">, sort</span>
                      </button>
                    ) : (
                      flexRender(h.column.columnDef.header, h.getContext())
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              data-active={activeId === row.original.id ? "true" : undefined}
              aria-selected={selected.has(row.original.id) || undefined}
              className={cn(
                "border-b border-border last:border-0 hover:bg-muted/60",
                activeId === row.original.id && "bg-accent",
              )}
            >
              {row.getVisibleCells().map((c) => (
                <td key={c.id} className="px-3 py-2 align-top">
                  {flexRender(c.column.columnDef.cell, c.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

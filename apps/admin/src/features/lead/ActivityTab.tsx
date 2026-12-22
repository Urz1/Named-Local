import { useQuery } from "@tanstack/react-query";
import { EmptyState, Skeleton } from "@/components/ui/card";
import { client, errorMessage, ok } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { keys } from "@/lib/queries";

/** Never show raw JSON blobs: keep to a short, readable "key: value" line. */
function describe(meta: string | null): string {
  if (!meta) return "";
  try {
    const m = JSON.parse(meta) as Record<string, unknown>;
    return Object.entries(m)
      .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
      .join(" · ")
      .slice(0, 160);
  } catch {
    return "";
  }
}

export function ActivityTab({ leadId }: { leadId: number }) {
  const q = useQuery({
    queryKey: keys.audit(leadId),
    queryFn: async () => {
      // Lead edits are logged under "lead"; report and check changes under their own entities.
      const get = (entity: string, entityId: string) =>
        ok(
          client.GET("/api/admin/audit", {
            params: { query: { entity, entityId, pageSize: 100 } },
          }),
        );
      const [a, b] = await Promise.all([
        get("lead", String(leadId)),
        get("report", String(leadId)),
      ]);
      return { items: [...a.items, ...b.items].sort((x, y) => y.at - x.at || y.id - x.id) };
    },
  });
  if (q.isPending) return <Skeleton className="h-40" aria-busy="true" />;
  if (q.isError) return <p role="alert">{errorMessage(q.error)}</p>;
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Activity</h2>
      {q.data.items.length === 0 ? (
        <EmptyState title="Nothing recorded yet">
          Changes made to this lead show up here.
        </EmptyState>
      ) : (
        <ol className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
          {q.data.items.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-sm"
            >
              <span>
                <span className="font-medium">{a.action}</span>
                <span className="ml-2 text-xs text-muted-foreground">{describe(a.meta)}</span>
              </span>
              <span className="text-xs text-muted-foreground">
                {a.actor} ·{" "}
                <time dateTime={new Date(a.at).toISOString()}>{formatDateTime(a.at)}</time>
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

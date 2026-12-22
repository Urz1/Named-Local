import {
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { Status } from "@named-local/core";
import { Link } from "@tanstack/react-router";
import { GripVertical } from "lucide-react";
import { STATUS_LABEL, STATUS_ORDER } from "@/components/StatusBadge";
import { Select } from "@/components/ui/form";
import { plural } from "@/lib/format";
import type { Lead } from "@/lib/types";
import { cn } from "@/lib/utils";

function Card({ lead, onMove }: { lead: Lead; onMove: (id: number, s: Status) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: lead.id,
  });
  return (
    <li
      ref={setNodeRef}
      style={
        transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined
      }
      className={cn(
        "rounded-md border border-border bg-card p-2 text-sm shadow-sm",
        isDragging && "relative z-10 opacity-80 shadow-lg",
      )}
    >
      <div className="flex items-start gap-1">
        <button
          type="button"
          aria-label={`Drag ${lead.business}`}
          className="mt-0.5 cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:bg-muted"
          {...listeners}
          {...attributes}
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <Link
            to="/leads/$leadId"
            params={{ leadId: String(lead.id) }}
            className="block truncate font-medium hover:underline"
          >
            {lead.business}
          </Link>
          <p className="truncate text-xs text-muted-foreground">{lead.city ?? "—"}</p>
        </div>
      </div>
      <label className="mt-2 block">
        <span className="sr-only">Move {lead.business} to stage</span>
        <Select
          value={lead.status}
          onChange={(e) => onMove(lead.id, e.target.value as Status)}
          className="h-8 text-xs"
        >
          {STATUS_ORDER.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
      </label>
    </li>
  );
}

function Column({
  status,
  leads,
  onMove,
}: {
  status: Status;
  leads: Lead[];
  onMove: (id: number, s: Status) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      aria-label={`${STATUS_LABEL[status]}, ${plural(leads.length, "lead")}`}
      className={cn(
        "flex w-64 shrink-0 flex-col rounded-lg border border-border bg-muted p-2",
        isOver && "ring-2 ring-primary",
      )}
    >
      <h3 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold">
        {STATUS_LABEL[status]}
        <span className="text-xs font-normal text-muted-foreground tabular-nums">
          {leads.length}
        </span>
      </h3>
      <ul ref={setNodeRef} className="flex min-h-16 flex-1 flex-col gap-2">
        {leads.map((l) => (
          <Card key={l.id} lead={l} onMove={onMove} />
        ))}
      </ul>
    </section>
  );
}

export function Board({
  leads,
  onMove,
}: {
  leads: Lead[];
  onMove: (id: number, s: Status) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );
  const onDragEnd = (e: DragEndEvent) => {
    const to = e.over?.id;
    const id = Number(e.active.id);
    if (typeof to === "string" && (STATUS_ORDER as readonly string[]).includes(to)) {
      const lead = leads.find((l) => l.id === id);
      if (lead && lead.status !== to) onMove(id, to as Status);
    }
  };
  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      {/* A scrollable region must be focusable so keyboard users can scroll it (axe: scrollable-region-focusable). */}
      <section
        className="flex gap-3 overflow-x-auto pb-3"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be focusable for keyboard scrolling
        tabIndex={0}
        aria-label="Pipeline board (scrollable)"
      >
        {STATUS_ORDER.map((s) => (
          <Column key={s} status={s} leads={leads.filter((l) => l.status === s)} onMove={onMove} />
        ))}
      </section>
    </DndContext>
  );
}

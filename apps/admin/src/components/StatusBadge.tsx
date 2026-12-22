import { STATUSES, type Status } from "@named-local/core";
import { Badge } from "./ui/card";

export const STATUS_LABEL: Record<Status, string> = {
  new: "New",
  checking: "Checking",
  checked: "Checked",
  contacted: "Contacted",
  call: "Call booked",
  won: "Won",
  lost: "Lost",
};
export const STATUS_ORDER = STATUSES;

const tone: Record<Status, "neutral" | "primary" | "success" | "warning" | "danger"> = {
  new: "primary",
  checking: "warning",
  checked: "warning",
  contacted: "neutral",
  call: "primary",
  won: "success",
  lost: "danger",
};

export function StatusBadge({ status }: { status: Status }) {
  return <Badge tone={tone[status]}>{STATUS_LABEL[status]}</Badge>;
}

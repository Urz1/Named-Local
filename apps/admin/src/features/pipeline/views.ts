import { PLAN_KEYS, STATUSES } from "@named-local/core";
import { z } from "zod";

export const viewFilterSchema = z.object({
  q: z.string().max(100).optional(),
  status: z.enum(STATUSES).optional(),
  plan: z.enum(PLAN_KEYS).optional(),
  paid: z.enum(["true", "false"]).optional(),
  sort: z.enum(["createdAt", "updatedAt", "business", "status"]).optional(),
  order: z.enum(["asc", "desc"]).optional(),
});
export type ViewFilter = z.infer<typeof viewFilterSchema>;

export const savedViewSchema = z.object({
  name: z.string().min(1).max(40),
  filter: viewFilterSchema,
});
export const savedViewsSchema = z.array(savedViewSchema).max(20);
export type SavedView = z.infer<typeof savedViewSchema>;

export const VIEWS_KEY = "nl.pipeline.views";

export const DEFAULT_VIEWS: SavedView[] = [
  { name: "Needs first contact", filter: { status: "new", sort: "createdAt", order: "asc" } },
  { name: "Unpaid invoices", filter: { paid: "false", plan: "fix" } },
];

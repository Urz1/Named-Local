import type { paths } from "@/api/schema";

type Json<T> = T extends { content: { "application/json": infer B } } ? B : never;
type Ok<Op> = Op extends { responses: { 200: infer R } } ? Json<R> : never;
type Created<Op> = Op extends { responses: { 201: infer R } } ? Json<R> : never;

export type Dashboard = Ok<paths["/api/admin/dashboard"]["get"]>;
export type Marketing = Ok<paths["/api/admin/marketing"]["get"]>;
export type LeadPage = Ok<paths["/api/admin/leads"]["get"]>;
export type Lead = LeadPage["items"][number];
export type LeadFull = Ok<paths["/api/admin/leads/{id}"]["get"]>;
export type CheckFull = LeadFull["checks"][number];
export type TaskRow = LeadFull["tasks"][number];
export type AdminReport = Ok<paths["/api/admin/leads/{id}/report"]["get"]>;
export type PublishResult = Ok<paths["/api/admin/leads/{id}/report/publish"]["post"]>;
export type EvidenceRow = Ok<paths["/api/admin/leads/{id}/evidence"]["get"]>[number];
export type CallRowT = Ok<paths["/api/admin/leads/{id}/calls"]["get"]>[number];
export type AuditPage = Ok<paths["/api/admin/audit"]["get"]>;
export type CheckWrite = Ok<paths["/api/admin/leads/{id}/checks"]["post"]> &
  Created<paths["/api/admin/leads/{id}/checks"]["post"]>;
export type Me = Ok<paths["/api/admin/me"]["get"]>;
export type ImportResult = Created<paths["/api/admin/import"]["post"]>;

export type LeadQueryParams = NonNullable<paths["/api/admin/leads"]["get"]["parameters"]["query"]>;

export type AssistOverview = Ok<paths["/api/admin/leads/{id}/assist"]["get"]>;
export type AssistRun = AssistOverview["runs"][number];
export type AssistSettingsResponse = Ok<paths["/api/admin/assist/settings"]["get"]>;
export type AssistPlan = Ok<paths["/api/admin/leads/{id}/assist/jobs"]["post"]>;
export type AssistApplyResult = Ok<paths["/api/admin/assist/jobs/{id}/apply"]["post"]>;
export type AssistRunDetail = Ok<paths["/api/admin/assist/runs/{id}"]["get"]>;

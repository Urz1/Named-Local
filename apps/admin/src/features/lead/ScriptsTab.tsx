import {
  CALL_OUTCOME_LABEL,
  CALL_OUTCOMES,
  type CallOutcome,
  callInputSchema,
  firstName,
  type MergeContext,
  mergeScript,
  SCRIPTS,
} from "@named-local/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CopyButton } from "@/components/CopyButton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, EmptyState } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { client, errorMessage, ok } from "@/lib/api";
import { addDaysIso, formatCalendarDate, formatDateTime, todayIso } from "@/lib/format";
import { keys } from "@/lib/queries";
import { useStored } from "@/lib/storage";
import type { CallRowT, LeadFull } from "@/lib/types";

const ownerSchema = z.object({ name: z.string(), phone: z.string(), website: z.string() });

export function ScriptsTab({ full }: { full: LeadFull }) {
  const lead = full.lead;
  const [owner, setOwner] = useStored("nl.owner.profile", ownerSchema, {
    name: "",
    phone: "",
    website: "",
  });
  const [link, setLink] = useState("");
  const ctx: MergeContext = {
    business: lead.business,
    city: lead.city,
    first_name: firstName(lead.contact),
    rating: lead.rating === null ? "" : String(lead.rating),
    owner_name: owner.name,
    owner_phone: owner.phone,
    owner_website: owner.website,
    link,
  };

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Merge fields</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Field id="sc-name" label="Your name">
              <Input
                id="sc-name"
                value={owner.name}
                onChange={(e) => setOwner({ ...owner, name: e.target.value })}
                autoComplete="name"
              />
            </Field>
            <Field id="sc-phone" label="Your phone">
              <Input
                id="sc-phone"
                value={owner.phone}
                onChange={(e) => setOwner({ ...owner, phone: e.target.value })}
                autoComplete="tel"
              />
            </Field>
            <Field id="sc-site" label="Your website">
              <Input
                id="sc-site"
                value={owner.website}
                onChange={(e) => setOwner({ ...owner, website: e.target.value })}
              />
            </Field>
            <Field id="sc-link" label="Screenshot link or attachment note">
              <Input id="sc-link" value={link} onChange={(e) => setLink(e.target.value)} />
            </Field>
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Your details are stored in this browser. Business, city, first name and rating come
              from the lead. Anything missing shows as a highlighted [placeholder].
            </p>
          </CardContent>
        </Card>
        {SCRIPTS.map((s) => {
          const body = mergeScript(s.body, ctx);
          const subject = s.subject ? mergeScript(s.subject, ctx) : null;
          const missing = /\[[A-Za-z][^\]]*\]/.test(`${subject ?? ""}${body}`);
          return (
            <Card key={s.key}>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>{s.title}</CardTitle>
                <div className="flex gap-2">
                  {subject ? (
                    <CopyButton
                      text={subject}
                      label="Copy subject"
                      warn={missing ? "Copied, but a [placeholder] is still in the text." : null}
                    />
                  ) : null}
                  <CopyButton
                    text={body}
                    label="Copy text"
                    warn={missing ? "Copied, but a [placeholder] is still in the text." : null}
                  />
                </div>
              </CardHeader>
              <CardContent>
                {subject ? (
                  <p className="mb-2 text-sm">
                    <span className="font-medium">Subject:</span> {subject}
                  </p>
                ) : null}
                <pre className="whitespace-pre-wrap break-words rounded-md bg-muted p-3 font-sans text-sm">
                  {body}
                </pre>
                {missing ? (
                  <p className="mt-2 text-xs text-warning">
                    Some merge fields are empty (shown in [brackets]).
                  </p>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>
      <CallLog leadId={lead.id} />
    </div>
  );
}

function CallLog({ leadId }: { leadId: number }) {
  const qc = useQueryClient();
  const [outcome, setOutcome] = useState<CallOutcome>("no_answer");
  const [notes, setNotes] = useState("");
  const [next, setNext] = useState(addDaysIso(todayIso(), 2));
  const [error, setError] = useState<string | null>(null);

  const calls = useQuery({
    queryKey: keys.calls(leadId),
    queryFn: () =>
      ok(client.GET("/api/admin/leads/{id}/calls", { params: { path: { id: leadId } } })),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keys.calls(leadId) });
    void qc.invalidateQueries({ queryKey: keys.dashboard });
  };
  const add = useMutation({
    mutationFn: (body: {
      outcome: CallOutcome;
      notes: string | null;
      nextFollowUp: string | null;
    }) =>
      ok(client.POST("/api/admin/leads/{id}/calls", { params: { path: { id: leadId } }, body })),
    onSuccess: () => {
      setNotes("");
      refresh();
      toast.success("Call logged");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const del = useMutation({
    mutationFn: (c: CallRowT) =>
      ok(client.DELETE("/api/admin/calls/{id}", { params: { path: { id: c.id } } })),
    onSuccess: (_d, c) => {
      refresh();
      toast("Call entry deleted", {
        action: {
          label: "Undo",
          onClick: () =>
            add.mutate({ outcome: c.outcome, notes: c.notes, nextFollowUp: c.nextFollowUp }),
        },
      });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle>Call log</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form
          className="grid gap-3 sm:grid-cols-2"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const p = callInputSchema.safeParse({
              outcome,
              notes,
              nextFollowUp: next === "" ? null : next,
            });
            if (!p.success) return setError(p.error.issues[0]?.message ?? "Check the form.");
            setError(null);
            add.mutate(p.data);
          }}
        >
          <Field id="cl-outcome" label="Outcome">
            <Select
              id="cl-outcome"
              value={outcome}
              onChange={(e) => setOutcome(e.target.value as CallOutcome)}
            >
              {CALL_OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {CALL_OUTCOME_LABEL[o]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="cl-next" label="Next follow-up" hint="Leave empty if none.">
            <Input
              id="cl-next"
              type="date"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </Field>
          <Field id="cl-notes" label="Notes" className="sm:col-span-2">
            <Textarea
              id="cl-notes"
              rows={2}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
          {error ? (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          ) : null}
          <div className="sm:col-span-2">
            <Button type="submit" disabled={add.isPending}>
              Log call
            </Button>
          </div>
        </form>
        {calls.isPending ? null : calls.isError ? (
          <p role="alert">{errorMessage(calls.error)}</p>
        ) : calls.data.length === 0 ? (
          <EmptyState title="No calls logged">
            Log each call or message with an outcome and the next follow-up date.
          </EmptyState>
        ) : (
          <ol className="flex flex-col divide-y divide-border">
            {calls.data.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-2 py-2 text-sm">
                <div>
                  <p className="font-medium">{CALL_OUTCOME_LABEL[c.outcome]}</p>
                  {c.notes ? <p>{c.notes}</p> : null}
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(c.createdAt)}
                    {c.nextFollowUp ? ` · follow up ${formatCalendarDate(c.nextFollowUp)}` : ""}
                  </p>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Delete call entry"
                  onClick={() => del.mutate(c)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

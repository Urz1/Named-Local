import {
  adminLeadPatchSchema,
  centsToDollars,
  dollarsToCents,
  PLAN_KEYS,
  PLANS,
  type PlanKey,
  TRADE_KEYS,
  TRADES,
  type TradeKey,
} from "@named-local/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { SaveState } from "@/components/SaveState";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { client, ok } from "@/lib/api";
import { useAutosave } from "@/lib/autosave";
import { zodResolver } from "@/lib/form";
import { invalidateLead } from "@/lib/queries";
import type { Lead } from "@/lib/types";

interface Values {
  business: string;
  contact: string;
  email: string;
  phone: string;
  website: string;
  city: string;
  trade: TradeKey;
  rating: string;
  reviews: string;
  notes: string;
  plan: PlanKey | "";
  paid: boolean;
  amount: string;
  mgmt: string;
  payDate: string;
}

const text = (v: string | null) => v ?? "";
const dollars = (c: number) => (c === 0 ? "" : String(centsToDollars(c)));

function toValues(l: Lead): Values {
  return {
    business: l.business,
    contact: text(l.contact),
    email: text(l.email),
    phone: text(l.phone),
    website: text(l.website),
    city: text(l.city),
    trade: l.trade,
    rating: l.rating === null ? "" : String(l.rating),
    reviews: l.reviews === null ? "" : String(l.reviews),
    notes: text(l.notes),
    plan: l.plan ?? "",
    paid: l.paid,
    amount: dollars(l.amountCents),
    mgmt: dollars(l.mgmtCents),
    payDate: text(l.payDate),
  };
}

const num = (s: string): number | null => (s.trim() === "" ? null : Number(s));

/** Form strings -> the API's patch shape (before validation). */
export function toPatchInput(v: Values) {
  return {
    business: v.business,
    contact: v.contact,
    email: v.email,
    phone: v.phone,
    website: v.website,
    city: v.city,
    trade: v.trade,
    notes: v.notes,
    rating: num(v.rating),
    reviews: num(v.reviews),
    plan: v.plan === "" ? null : v.plan,
    paid: v.paid,
    amountCents: dollarsToCents(v.amount),
    mgmtCents: dollarsToCents(v.mgmt),
    payDate: v.payDate === "" ? null : v.payDate,
  };
}

const KEY_TO_FIELD: Record<string, string> = { amountCents: "amount", mgmtCents: "mgmt" };

function resolver() {
  const inner = zodResolver<Values>(adminLeadPatchSchema);
  return (async (values, ctx, opts) => {
    const r = await inner(toPatchInput(values) as never, ctx, opts);
    const errors: Record<string, unknown> = {};
    for (const [k, e] of Object.entries(r.errors)) errors[KEY_TO_FIELD[k] ?? k] = e;
    return Object.keys(errors).length ? { values: {}, errors } : { values, errors: {} };
  }) as ReturnType<typeof zodResolver<Values>>;
}

export function OverviewTab({ lead }: { lead: Lead }) {
  const qc = useQueryClient();
  const latest = useRef(lead);
  latest.current = lead;
  const form = useForm<Values>({
    resolver: resolver(),
    defaultValues: toValues(lead),
    mode: "onChange",
  });
  const { status, error, queue, retry } = useAutosave(async (patch: Record<string, unknown>) => {
    await ok(
      client.PATCH("/api/admin/leads/{id}", { params: { path: { id: lead.id } }, body: patch }),
    );
    invalidateLead(qc, lead.id);
  });

  // Save only what changed from the stored lead; invalid input is shown, not sent.
  useEffect(() => {
    const sub = form.watch((_v, info) => {
      if (!info.name) return;
      void form.trigger().then((valid) => {
        if (!valid) return;
        const parsed = adminLeadPatchSchema.safeParse(toPatchInput(form.getValues()));
        if (!parsed.success) return;
        const stored = latest.current as unknown as Record<string, unknown>;
        const changed = Object.fromEntries(
          Object.entries(parsed.data).filter(([k, v]) => v !== undefined && stored[k] !== v),
        );
        if (Object.keys(changed).length) queue(changed);
      });
    });
    return () => sub.unsubscribe();
  }, [form, queue]);

  const e = form.formState.errors;
  const reg = form.register;
  const err = (k: keyof Values) => e[k]?.message;
  const inv = (k: keyof Values) => ({
    "aria-invalid": Boolean(e[k]) || undefined,
    "aria-describedby": `ov-${k}-error`,
  });

  const onPlan = (plan: PlanKey | "") => {
    form.setValue("plan", plan, { shouldDirty: true, shouldValidate: true });
    if (plan && dollarsToCents(form.getValues("amount")) === 0) {
      form.setValue("amount", dollars(PLANS[plan].priceCents));
      form.setValue("mgmt", dollars(PLANS[plan].monthlyCents));
    }
  };

  return (
    <form
      onSubmit={(ev) => ev.preventDefault()}
      className="grid gap-4 lg:grid-cols-2"
      noValidate
      aria-label="Lead details"
    >
      <div className="flex items-center justify-between lg:col-span-2">
        <h2 className="text-lg font-semibold">Details</h2>
        <SaveState status={status} error={error} onRetry={() => void retry()} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Contact</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <Field
            id="ov-business"
            label="Business name"
            error={err("business")}
            className="sm:col-span-2"
          >
            <Input id="ov-business" {...inv("business")} {...reg("business")} />
          </Field>
          <Field id="ov-contact" label="Contact name" error={err("contact")}>
            <Input id="ov-contact" {...reg("contact")} />
          </Field>
          <Field id="ov-city" label="City" error={err("city")}>
            <Input id="ov-city" {...reg("city")} />
          </Field>
          <Field id="ov-trade" label="Kind of business" error={err("trade")}>
            <Select id="ov-trade" {...reg("trade")}>
              {TRADE_KEYS.map((k) => (
                <option key={k} value={k}>
                  {TRADES[k].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="ov-email" label="Email" error={err("email")}>
            <Input id="ov-email" type="email" {...inv("email")} {...reg("email")} />
          </Field>
          <Field id="ov-phone" label="Phone" error={err("phone")}>
            <Input id="ov-phone" type="tel" {...inv("phone")} {...reg("phone")} />
          </Field>
          <Field id="ov-website" label="Website" error={err("website")} className="sm:col-span-2">
            <Input id="ov-website" {...inv("website")} {...reg("website")} />
          </Field>
          <Field id="ov-rating" label="Google rating (0–5)" error={err("rating")}>
            <Input id="ov-rating" inputMode="decimal" {...inv("rating")} {...reg("rating")} />
          </Field>
          <Field id="ov-reviews" label="Google reviews" error={err("reviews")}>
            <Input id="ov-reviews" inputMode="numeric" {...inv("reviews")} {...reg("reviews")} />
          </Field>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Plan and payment</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <Field id="ov-plan" label="Plan" className="sm:col-span-2">
            <Select
              id="ov-plan"
              value={form.watch("plan")}
              onChange={(ev) => onPlan(ev.target.value as PlanKey | "")}
            >
              <option value="">No plan chosen</option>
              {PLAN_KEYS.map((p) => (
                <option key={p} value={p}>
                  {PLANS[p].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="ov-amount" label="One-time amount ($)" error={err("amount")}>
            <Input id="ov-amount" inputMode="decimal" {...inv("amount")} {...reg("amount")} />
          </Field>
          <Field id="ov-mgmt" label="Monthly amount ($)" error={err("mgmt")}>
            <Input id="ov-mgmt" inputMode="decimal" {...inv("mgmt")} {...reg("mgmt")} />
          </Field>
          <Field id="ov-payDate" label="Paid on" error={err("payDate")}>
            <Input id="ov-payDate" type="date" {...inv("payDate")} {...reg("payDate")} />
          </Field>
          <div className="flex items-end gap-2 pb-2">
            <Checkbox id="ov-paid" {...reg("paid")} />
            <label htmlFor="ov-paid" className="text-sm font-medium">
              Paid
            </label>
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Prices: $349 once, $249 launch price, $549 then $149/month, or $149/month Watch. Changes
            to money fields are written to the activity log.
          </p>
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Private notes</CardTitle>
        </CardHeader>
        <CardContent>
          <Field id="ov-notes" label="Notes (never shown to the client)" error={err("notes")}>
            <Textarea id="ov-notes" rows={5} {...reg("notes")} />
          </Field>
        </CardContent>
      </Card>
    </form>
  );
}

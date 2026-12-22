import { adminLeadCreateSchema } from "@named-local/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { client, errorMessage, ok } from "@/lib/api";
import { zodResolver } from "@/lib/form";
import { keys } from "@/lib/queries";

interface Values {
  business: string;
  city: string;
  contact: string;
  phone: string;
  email: string;
  website: string;
}
const empty: Values = { business: "", city: "", contact: "", phone: "", email: "", website: "" };

export function QuickAdd({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const form = useForm<Values>({
    resolver: zodResolver<Values>(adminLeadCreateSchema),
    defaultValues: empty,
  });
  const create = useMutation({
    mutationFn: (v: Values) =>
      ok(client.POST("/api/admin/leads", { body: { ...v, source: "manual" } })),
    onSuccess: (lead) => {
      void qc.invalidateQueries({ queryKey: keys.leads });
      void qc.invalidateQueries({ queryKey: keys.dashboard });
      toast.success(`Added ${lead.business}`, {
        action: {
          label: "Open",
          onClick: () =>
            void navigate({ to: "/leads/$leadId", params: { leadId: String(lead.id) } }),
        },
      });
      form.reset(empty);
      onOpenChange(false);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const e = form.formState.errors;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Add a lead"
        description="Only the business name is required. You can fill in the rest later."
      >
        <form
          onSubmit={form.handleSubmit((v) => create.mutate(v))}
          className="grid gap-3 sm:grid-cols-2"
          noValidate
        >
          <Field
            id="qa-business"
            label="Business name"
            error={e.business?.message}
            className="sm:col-span-2"
          >
            <Input
              id="qa-business"
              autoFocus
              aria-invalid={Boolean(e.business)}
              aria-describedby="qa-business-error"
              {...form.register("business")}
            />
          </Field>
          <Field id="qa-city" label="City" error={e.city?.message}>
            <Input id="qa-city" {...form.register("city")} />
          </Field>
          <Field id="qa-contact" label="Contact name" error={e.contact?.message}>
            <Input id="qa-contact" autoComplete="off" {...form.register("contact")} />
          </Field>
          <Field id="qa-phone" label="Phone" error={e.phone?.message}>
            <Input
              id="qa-phone"
              type="tel"
              aria-invalid={Boolean(e.phone)}
              aria-describedby="qa-phone-error"
              {...form.register("phone")}
            />
          </Field>
          <Field id="qa-email" label="Email" error={e.email?.message}>
            <Input
              id="qa-email"
              type="email"
              aria-invalid={Boolean(e.email)}
              aria-describedby="qa-email-error"
              {...form.register("email")}
            />
          </Field>
          <Field
            id="qa-website"
            label="Website"
            error={e.website?.message}
            className="sm:col-span-2"
          >
            <Input
              id="qa-website"
              aria-invalid={Boolean(e.website)}
              aria-describedby="qa-website-error"
              {...form.register("website")}
            />
          </Field>
          <div className="mt-2 flex justify-end gap-2 sm:col-span-2">
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Adding…" : "Add lead"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

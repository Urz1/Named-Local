import { PLAN_KEYS, PLANS } from "@named-local/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { ApiError, authFetch, client, errorMessage, ok, toApiError } from "@/lib/api";
import { zodResolver } from "@/lib/form";
import { formatDateTime, formatMoney } from "@/lib/format";
import { keys, useMe } from "@/lib/queries";
import type { ImportResult } from "@/lib/types";

// ---------------------------------------------------------------- password
const pwSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: z.string().min(12, "At least 12 characters.").max(128, "At most 128 characters."),
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, {
    message: "The two passwords do not match.",
    path: ["confirm"],
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    message: "Choose a different password.",
    path: ["newPassword"],
  });
type PwValues = z.infer<typeof pwSchema>;

function PasswordCard() {
  const form = useForm<PwValues>({
    resolver: zodResolver<PwValues>(pwSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirm: "" },
  });
  const e = form.formState.errors;
  const [serverError, setServerError] = useState<string | null>(null);
  const submit = form.handleSubmit(async (v) => {
    setServerError(null);
    try {
      await authFetch("/change-password", {
        json: {
          currentPassword: v.currentPassword,
          newPassword: v.newPassword,
          revokeOtherSessions: true,
        },
      });
      form.reset();
      toast.success("Password changed. Other sessions were signed out.");
    } catch (err) {
      setServerError(
        err instanceof ApiError && err.status === 400
          ? "The current password is wrong, or the new one is not allowed."
          : errorMessage(err),
      );
    }
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Change password</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid max-w-md gap-3" noValidate>
          <Field id="pw-current" label="Current password" error={e.currentPassword?.message}>
            <Input
              id="pw-current"
              type="password"
              autoComplete="current-password"
              aria-invalid={Boolean(e.currentPassword)}
              aria-describedby="pw-current-error"
              {...form.register("currentPassword")}
            />
          </Field>
          <Field
            id="pw-new"
            label="New password"
            error={e.newPassword?.message}
            hint="At least 12 characters."
          >
            <Input
              id="pw-new"
              type="password"
              autoComplete="new-password"
              aria-invalid={Boolean(e.newPassword)}
              aria-describedby="pw-new-hint pw-new-error"
              {...form.register("newPassword")}
            />
          </Field>
          <Field id="pw-confirm" label="Repeat the new password" error={e.confirm?.message}>
            <Input
              id="pw-confirm"
              type="password"
              autoComplete="new-password"
              aria-invalid={Boolean(e.confirm)}
              aria-describedby="pw-confirm-error"
              {...form.register("confirm")}
            />
          </Field>
          {serverError ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {serverError}
            </p>
          ) : null}
          <div>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              Change password
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- two-factor
function TotpCard() {
  const me = useMe();
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<{ totpURI: string; backupCodes: string[] } | null>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const enabled = me.data?.twoFactorEnabled ?? false;
  const refresh = () => void qc.invalidateQueries({ queryKey: keys.me });
  const secret = setup ? new URL(setup.totpURI).searchParams.get("secret") : null;

  const start = async () => {
    setErr(null);
    try {
      setSetup(await authFetch("/two-factor/enable", { json: { password } }));
      setPassword("");
    } catch (e) {
      setErr(e instanceof ApiError && e.status < 500 ? "Wrong password." : errorMessage(e));
    }
  };
  const verify = async () => {
    setErr(null);
    try {
      await authFetch("/two-factor/verify-totp", { json: { code } });
      setSetup(null);
      setCode("");
      refresh();
      toast.success("Two-factor sign-in is on.");
    } catch {
      setErr("That code did not work. Check the time on your phone and try the next code.");
    }
  };
  const disable = async () => {
    setErr(null);
    try {
      await authFetch("/two-factor/disable", { json: { password } });
      setPassword("");
      refresh();
      toast.success("Two-factor sign-in is off.");
    } catch (e) {
      setErr(e instanceof ApiError && e.status < 500 ? "Wrong password." : errorMessage(e));
    }
  };

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Two-factor sign-in (optional)</CardTitle>
        <Badge tone={enabled ? "success" : "neutral"}>{enabled ? "On" : "Off"}</Badge>
      </CardHeader>
      <CardContent className="flex max-w-md flex-col gap-3">
        {setup ? (
          <>
            <p className="text-sm">
              Add this account to an authenticator app by entering the key below (or open the link
              on your phone), then enter the 6-digit code it shows.
            </p>
            <p
              className="break-all rounded-md bg-muted p-2 font-mono text-sm"
              data-testid="totp-secret"
            >
              {secret ?? "Key unavailable"}
            </p>
            <a href={setup.totpURI} className="text-sm text-primary underline">
              Open in authenticator app
            </a>
            <div>
              <p className="text-sm font-medium">
                Backup codes (save them now, they are shown once)
              </p>
              <p className="mt-1 rounded-md bg-muted p-2 font-mono text-xs">
                {setup.backupCodes.join("  ")}
              </p>
            </div>
            <Field id="totp-code" label="Code from the app">
              <Input
                id="totp-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>
            <div className="flex gap-2">
              <Button onClick={() => void verify()} disabled={!/^\d{6}$/.test(code)}>
                Turn on
              </Button>
              <Button variant="secondary" onClick={() => setSetup(null)}>
                Cancel
              </Button>
            </div>
          </>
        ) : (
          <>
            <Field
              id="totp-pw"
              label="Your password"
              hint={enabled ? "Needed to turn it off." : "Needed to start setup."}
            >
              <Input
                id="totp-pw"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <div>
              {enabled ? (
                <Button variant="destructive" disabled={!password} onClick={() => void disable()}>
                  Turn off
                </Button>
              ) : (
                <Button disabled={!password} onClick={() => void start()}>
                  Set up two-factor
                </Button>
              )}
            </div>
          </>
        )}
        {err ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {err}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- sessions
const sessionSchema = z.array(
  z.object({
    token: z.string(),
    createdAt: z.union([z.string(), z.number()]),
    expiresAt: z.union([z.string(), z.number()]),
    ipAddress: z.string().nullish(),
    userAgent: z.string().nullish(),
  }),
);
const currentSchema = z.object({ session: z.object({ token: z.string() }) }).nullable();

function SessionsCard() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ["sessions"],
    queryFn: async () => {
      const [sessions, current] = await Promise.all([
        authFetch<unknown>("/list-sessions"),
        authFetch<unknown>("/get-session"),
      ]);
      return {
        sessions: sessionSchema.parse(sessions),
        current: currentSchema.parse(current)?.session.token ?? "",
      };
    },
  });
  const revoke = useMutation({
    mutationFn: (token: string) => authFetch("/revoke-session", { json: { token } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["sessions"] });
      toast.success("Session signed out");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const revokeOthers = useMutation({
    mutationFn: () => authFetch("/revoke-other-sessions", { json: {} }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["sessions"] });
      toast.success("Other sessions signed out");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const when = (v: string | number) => formatDateTime(typeof v === "number" ? v : Date.parse(v));
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Signed-in sessions</CardTitle>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => revokeOthers.mutate()}
          disabled={revokeOthers.isPending || (list.data?.sessions.length ?? 0) < 2}
        >
          Sign out all others
        </Button>
      </CardHeader>
      <CardContent>
        {list.isPending ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : list.isError ? (
          <p role="alert">{errorMessage(list.error)}</p>
        ) : (
          <ul className="divide-y divide-border">
            {list.data.sessions.map((s) => (
              <li
                key={s.token}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {s.userAgent ?? "Unknown device"}{" "}
                    {s.token === list.data.current ? (
                      <Badge tone="primary">This device</Badge>
                    ) : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Started {when(s.createdAt)} · expires {when(s.expiresAt)}
                  </p>
                </div>
                {s.token !== list.data.current ? (
                  <Button size="sm" variant="ghost" onClick={() => revoke.mutate(s.token)}>
                    Sign out
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- pricing
function PricingCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pricing</CardTitle>
      </CardHeader>
      <CardContent>
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Plans and prices</caption>
          <thead>
            <tr>
              <th scope="col" className="py-1 font-medium">
                Plan
              </th>
              <th scope="col" className="py-1 font-medium">
                One time
              </th>
              <th scope="col" className="py-1 font-medium">
                Monthly
              </th>
            </tr>
          </thead>
          <tbody>
            {PLAN_KEYS.map((k) => (
              <tr key={k} className="border-t border-border">
                <th scope="row" className="py-1.5 font-normal">
                  {PLANS[k].label}
                </th>
                <td className="py-1.5 tabular-nums">
                  {PLANS[k].priceCents ? formatMoney(PLANS[k].priceCents) : "-"}
                </td>
                <td className="py-1.5 tabular-nums">
                  {PLANS[k].monthlyCents ? `${formatMoney(PLANS[k].monthlyCents)}/mo` : "-"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted-foreground">
          Prices are fixed in the product and shown here for reference. They are not editable.
        </p>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- backup
async function download(path: string, fallbackName: string) {
  const res = await fetch(path, { credentials: "same-origin" });
  if (!res.ok) throw await toApiError(res);
  const name =
    /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function BackupCard() {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [allowExisting, setAllowExisting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [confirm, setConfirm] = useState(false);
  const exp = useMutation({
    mutationFn: (kind: "json" | "csv") =>
      kind === "json"
        ? download("/api/admin/export?includeDeleted=false", "named-local-backup.json")
        : download("/api/admin/export/csv", "named-local-leads.csv"),
    onSuccess: () =>
      toast.success("Download started. The backup contains client contact data: store it safely."),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const imp = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Choose a file first.");
      if (file.size > 5 * 1024 * 1024) throw new Error("That file is larger than 5 MB.");
      let body: unknown;
      try {
        body = JSON.parse(await file.text());
      } catch {
        throw new Error("That file is not valid JSON.");
      }
      const res = await fetch(`/api/admin/import?allowExisting=${allowExisting}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw await toApiError(res);
      return (await res.json()) as ImportResult;
    },
    onSuccess: (r) => {
      setResult(r);
      setConfirm(false);
      void qc.invalidateQueries();
      toast.success(`Imported ${r.leads} leads`);
    },
    onError: (e) => {
      setConfirm(false);
      toast.error(
        e instanceof ApiError && e.slug === "not-empty"
          ? "The database already has leads. Tick “Import even if leads exist” to add anyway."
          : errorMessage(e),
      );
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Backup, export and import</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => exp.mutate("json")} disabled={exp.isPending}>
            Download full backup (JSON)
          </Button>
          <Button variant="secondary" onClick={() => exp.mutate("csv")} disabled={exp.isPending}>
            Download leads (CSV)
          </Button>
        </div>
        <div className="flex max-w-md flex-col gap-2">
          <Field
            id="imp-file"
            label="Restore from a backup or an old prototype export (.json, up to 200 leads)"
          >
            <Input
              id="imp-file"
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setResult(null);
              }}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={allowExisting}
              onChange={(e) => setAllowExisting(e.target.checked)}
            />{" "}
            Import even if leads exist (may duplicate)
          </label>
          <div>
            <Button disabled={!file || imp.isPending} onClick={() => setConfirm(true)}>
              Import file
            </Button>
          </div>
        </div>
        {result ? (
          <p role="status" className="rounded-md bg-muted p-3 text-sm">
            Imported {result.leads} leads, {result.checks} checks, {result.tasks} tasks,{" "}
            {result.reports} reports.
            {result.warnings.length
              ? ` ${result.warnings.length} warnings: ${result.warnings.slice(0, 3).join(" · ")}`
              : ""}
          </p>
        ) : null}
      </CardContent>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Import this file?"
        description="Scores are recomputed from the check results, never trusted from the file. This adds leads to the database."
        confirmLabel="Import"
        busy={imp.isPending}
        onConfirm={() => imp.mutate()}
      />
    </Card>
  );
}

// ---------------------------------------------------------------- danger zone
function DangerCard() {
  const qc = useQueryClient();
  const [days, setDays] = useState("30");
  const [typed, setTyped] = useState("");
  const [confirm, setConfirm] = useState<null | "purge" | "demo-wipe">(null);
  const purge = useMutation({
    mutationFn: () =>
      ok(client.POST("/api/admin/maintenance/purge", { body: { olderThanDays: Number(days) } })),
    onSuccess: (r) => {
      setConfirm(null);
      setTyped("");
      void qc.invalidateQueries();
      toast.success(`Permanently deleted ${r.leads} leads and ${r.r2ObjectsDeleted} files.`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const demo = useMutation({
    mutationFn: (on: boolean) =>
      on ? ok(client.POST("/api/admin/demo")) : ok(client.DELETE("/api/admin/demo")),
    onSuccess: (r, on) => {
      setConfirm(null);
      void qc.invalidateQueries();
      toast.success(on ? `Loaded ${r.leads} demo leads` : `Removed ${r.leads} demo leads`);
    },
    onError: (e) =>
      toast.error(
        e instanceof ApiError && e.slug === "demo-disabled"
          ? "Demo data is disabled in production."
          : errorMessage(e),
      ),
  });
  const valid = /^\d{1,4}$/.test(days) && Number(days) <= 3650;
  return (
    <Card className="border-destructive">
      <CardHeader>
        <CardTitle className="text-destructive">Danger zone</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex max-w-md flex-col gap-2">
          <p className="text-sm">
            Permanently delete leads that were deleted more than this many days ago, with their
            checks, report links and files. This cannot be undone.
          </p>
          <Field
            id="purge-days"
            label="Older than (days)"
            error={valid ? undefined : "Enter a whole number from 0 to 3650."}
          >
            <Input
              id="purge-days"
              inputMode="numeric"
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          </Field>
          <div>
            <Button variant="destructive" disabled={!valid} onClick={() => setConfirm("purge")}>
              Purge deleted leads…
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => demo.mutate(true)} disabled={demo.isPending}>
            Load demo data
          </Button>
          <Button variant="secondary" onClick={() => setConfirm("demo-wipe")}>
            Remove demo data
          </Button>
        </div>
      </CardContent>
      <ConfirmDialog
        open={confirm === "purge"}
        onOpenChange={(o) => {
          if (!o) {
            setConfirm(null);
            setTyped("");
          }
        }}
        title="Permanently delete old leads?"
        description={`Every lead deleted more than ${days} days ago, and everything attached to it, is removed for good. Type PURGE to confirm.`}
        confirmLabel="Delete permanently"
        busy={purge.isPending || typed !== "PURGE"}
        onConfirm={() => purge.mutate()}
      >
        <Field id="purge-confirm" label="Type PURGE">
          <Input
            id="purge-confirm"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
          />
        </Field>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "demo-wipe"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Remove demo data?"
        description="Only leads marked as demo are deleted. Your real leads are not touched."
        confirmLabel="Remove demo data"
        busy={demo.isPending}
        onConfirm={() => demo.mutate(false)}
      />
    </Card>
  );
}

export function SettingsPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <div className="grid gap-4 xl:grid-cols-2">
        <PricingCard />
        <SessionsCard />
        <PasswordCard />
        <TotpCard />
        <BackupCard />
        <DangerCard />
      </div>
    </div>
  );
}

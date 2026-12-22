import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { ApiError, authFetch, errorMessage } from "@/lib/api";
import { zodResolver } from "@/lib/form";

const loginSchema = z.object({
  email: z.string().trim().min(1, "Enter your email.").pipe(z.email("That email looks wrong.")),
  password: z.string().min(1, "Enter your password."),
});
type LoginValues = z.infer<typeof loginSchema>;
const codeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code."),
});
type CodeValues = z.infer<typeof codeSchema>;

export function LoginPage() {
  const search = useSearch({ from: "/login" });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [needCode, setNeedCode] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const finish = async () => {
    await qc.invalidateQueries();
    await navigate({ to: search.redirect?.startsWith("/") ? search.redirect : "/dashboard" });
  };

  const login = useForm<LoginValues>({
    resolver: zodResolver<LoginValues>(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  const code = useForm<CodeValues>({
    resolver: zodResolver<CodeValues>(codeSchema),
    defaultValues: { code: "" },
  });

  const onLogin = login.handleSubmit(async (v) => {
    setFormError(null);
    try {
      const res = await authFetch<{ twoFactorRedirect?: boolean }>("/sign-in/email", {
        json: { email: v.email, password: v.password },
      });
      if (res?.twoFactorRedirect) setNeedCode(true);
      else await finish();
    } catch (e) {
      setFormError(
        e instanceof ApiError && e.status === 401 ? "Wrong email or password." : errorMessage(e),
      );
    }
  });

  const onCode = code.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await authFetch("/two-factor/verify-totp", { json: { code: v.code } });
      await finish();
    } catch (e) {
      setFormError(
        e instanceof ApiError && e.status < 500 ? "That code did not work." : errorMessage(e),
      );
    }
  });

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <svg
            viewBox="0 0 32 32"
            className="mb-2 h-10 w-10"
            fill="none"
            aria-hidden="true"
            focusable="false"
          >
            <rect width="32" height="32" rx="8" fill="#0a4d58" />
            <path
              d="M6 18c2.5-3.2 5-3.2 7.5 0s5 3.2 7.5 0 3.2-2.7 5-1.8"
              stroke="#f6f1e7"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <circle cx="22.5" cy="9.5" r="2.6" fill="#f0b44c" />
          </svg>
          <CardTitle className="text-2xl">WhenAIAsks</CardTitle>
          <p className="text-sm text-muted-foreground">Owner sign in</p>
        </CardHeader>
        <CardContent>
          {search.expired ? (
            <p role="status" className="mb-3 rounded-md bg-muted p-2 text-sm">
              Your session ended. Sign in again to continue.
            </p>
          ) : null}
          {formError ? (
            <p
              role="alert"
              className="mb-3 rounded-md bg-muted p-2 text-sm font-medium text-destructive"
            >
              {formError}
            </p>
          ) : null}
          {needCode ? (
            <form onSubmit={onCode} className="flex flex-col gap-4" noValidate>
              <Field
                id="code"
                label="Authenticator code"
                error={code.formState.errors.code?.message}
                hint="From your authenticator app."
              >
                <Input
                  id="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  aria-invalid={Boolean(code.formState.errors.code)}
                  aria-describedby="code-hint code-error"
                  {...code.register("code")}
                />
              </Field>
              <Button type="submit" disabled={code.formState.isSubmitting}>
                Verify
              </Button>
            </form>
          ) : (
            <form onSubmit={onLogin} className="flex flex-col gap-4" noValidate>
              <Field id="email" label="Email" error={login.formState.errors.email?.message}>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  autoFocus
                  aria-invalid={Boolean(login.formState.errors.email)}
                  aria-describedby="email-error"
                  {...login.register("email")}
                />
              </Field>
              <Field
                id="password"
                label="Password"
                error={login.formState.errors.password?.message}
              >
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  aria-invalid={Boolean(login.formState.errors.password)}
                  aria-describedby="password-error"
                  {...login.register("password")}
                />
              </Field>
              <Button type="submit" disabled={login.formState.isSubmitting}>
                {login.formState.isSubmitting ? "Signing in…" : "Sign in"}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  );
}

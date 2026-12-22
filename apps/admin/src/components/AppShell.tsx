import { Link, Outlet, useRouter } from "@tanstack/react-router";
import { LayoutDashboard, LogOut, Megaphone, Moon, Settings, Sun, Users } from "lucide-react";
import { Toaster } from "sonner";
import { useMe, useSignOut } from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import { ErrorBoundary } from "./ErrorBoundary";
import { Button } from "./ui/button";

const nav = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/pipeline", label: "Pipeline", icon: Users },
  { to: "/marketing", label: "Marketing", icon: Megaphone },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

export function Shell({ children }: { children: React.ReactNode }) {
  const { theme } = useTheme();
  return (
    <>
      {children}
      <Toaster theme={theme} position="bottom-right" richColors closeButton />
    </>
  );
}

export function AppShell() {
  const { theme, toggle } = useTheme();
  const me = useMe();
  const signOut = useSignOut();
  const router = useRouter();
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="border-b border-border bg-card md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:border-b-0 md:border-r">
        <div className="flex items-center justify-between gap-2 p-3 md:flex-col md:items-stretch md:gap-6 md:p-4">
          <p className="flex items-center gap-2.5 text-base font-semibold tracking-tight">
            <svg
              viewBox="0 0 32 32"
              className="h-7 w-7 shrink-0"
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
            WhenAIAsks
          </p>
          <nav aria-label="Main" className="flex gap-1 md:flex-col">
            {nav.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                activeProps={{
                  "aria-current": "page",
                  className: "bg-accent text-primary shadow-[inset_2px_0_0_var(--primary)]",
                }}
                className="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{label}</span>
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-1 md:mt-auto md:flex-col md:items-stretch">
            <p className="hidden truncate px-3 text-xs text-muted-foreground md:block">
              {me.data?.email}
            </p>
            <Button
              variant="ghost"
              size="sm"
              className="md:justify-start"
              onClick={toggle}
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
              <span className="hidden md:inline">{theme === "dark" ? "Light" : "Dark"} theme</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="md:justify-start"
              onClick={() => signOut.mutate()}
              disabled={signOut.isPending}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden md:inline">Sign out</span>
              <span className="sr-only md:hidden">Sign out</span>
            </Button>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-4 md:p-6">
        <ErrorBoundary key={router.state.location.pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}

import { PLAN_KEYS, STATUSES } from "@named-local/core";
import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { z } from "zod";
import { AppShell, Shell } from "@/components/AppShell";
import { ErrorPanel } from "@/components/ErrorBoundary";
import { Skeleton } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import { meQuery } from "@/lib/queries";

export const LEAD_TABS = [
  "overview",
  "checks",
  "assist",
  "evidence",
  "report",
  "fixpack",
  "delivery",
  "scripts",
  "activity",
] as const;
export type LeadTab = (typeof LEAD_TABS)[number];

const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
  notFoundComponent: () => <ErrorPanel error={new Error("Page not found")} />,
});

const login = createRoute({
  getParentRoute: () => root,
  path: "/login",
  validateSearch: z.object({ expired: z.boolean().optional(), redirect: z.string().optional() }),
  component: lazyRouteComponent(() => import("@/routes/login"), "LoginPage"),
});

const index = createRoute({
  getParentRoute: () => root,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/dashboard" });
  },
});

/** Everything below needs a session. An expired or missing one sends you to /login. */
const app = createRoute({
  getParentRoute: () => root,
  id: "_app",
  beforeLoad: async ({ context, location }) => {
    try {
      await context.queryClient.ensureQueryData(meQuery);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        throw redirect({ to: "/login", search: { redirect: location.href } });
      }
      throw e;
    }
  },
  component: AppShell,
});

const dashboard = createRoute({
  getParentRoute: () => app,
  path: "/dashboard",
  component: lazyRouteComponent(() => import("@/routes/dashboard"), "DashboardPage"),
  pendingComponent: () => <Skeleton className="h-64" />,
});

const pipeline = createRoute({
  getParentRoute: () => app,
  path: "/pipeline",
  validateSearch: z.object({
    view: z.enum(["table", "board"]).optional(),
    q: z.string().max(100).optional(),
    status: z.enum(STATUSES).optional(),
    plan: z.enum(PLAN_KEYS).optional(),
    paid: z.enum(["true", "false"]).optional(),
    sort: z.enum(["createdAt", "updatedAt", "business", "status"]).optional(),
    order: z.enum(["asc", "desc"]).optional(),
    page: z.number().int().min(1).optional(),
  }),
  component: lazyRouteComponent(() => import("@/routes/pipeline"), "PipelinePage"),
  pendingComponent: () => <Skeleton className="h-64" />,
});

const lead = createRoute({
  getParentRoute: () => app,
  path: "/leads/$leadId",
  validateSearch: z.object({ tab: z.enum(LEAD_TABS).optional() }),
  component: lazyRouteComponent(() => import("@/routes/lead"), "LeadPage"),
  pendingComponent: () => <Skeleton className="h-64" />,
});

const settings = createRoute({
  getParentRoute: () => app,
  path: "/settings",
  component: lazyRouteComponent(() => import("@/routes/settings"), "SettingsPage"),
  pendingComponent: () => <Skeleton className="h-64" />,
});

const marketing = createRoute({
  getParentRoute: () => app,
  path: "/marketing",
  component: lazyRouteComponent(() => import("@/routes/marketing"), "MarketingPage"),
  pendingComponent: () => <Skeleton className="h-64" />,
});

const routeTree = root.addChildren([
  login,
  index,
  app.addChildren([dashboard, pipeline, lead, marketing, settings]),
]);

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: "intent",
    defaultErrorComponent: ({ error, reset }) => <ErrorPanel error={error} reset={reset} />,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}

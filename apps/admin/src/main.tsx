import "@/lib/zod-jitless";
import "./index.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { toast } from "sonner";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ApiError, sessionEvents } from "@/lib/api";
import { createAppRouter } from "./router";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: true,
      retry: (count, e) => !(e instanceof ApiError && e.status < 500) && count < 2,
    },
  },
});
const router = createAppRouter(queryClient);

// One place decides what an expired session means: drop cached data, go to the sign-in page.
let expiring = false;
sessionEvents.onExpired = () => {
  if (expiring || router.state.location.pathname === "/login") return;
  expiring = true;
  queryClient.clear();
  toast.info("Your session ended. Please sign in again.");
  void router
    .navigate({ to: "/login", search: { expired: true, redirect: router.state.location.href } })
    .finally(() => {
      expiring = false;
    });
};

// Move focus to the main region after each navigation so keyboard and screen-reader users land on the new page.
router.subscribe("onResolved", ({ pathChanged }) => {
  if (pathChanged) document.getElementById("main")?.focus({ preventScroll: false });
});

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("Missing #root element");

createRoot(rootEl).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);

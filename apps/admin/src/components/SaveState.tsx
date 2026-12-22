import { AlertCircle, Check, Loader2 } from "lucide-react";
import type { SaveStatus } from "@/lib/autosave";
import { Button } from "./ui/button";

/** Visible autosave state. role=status so screen readers hear "Saved" without stealing focus. */
export function SaveState({
  status,
  error,
  onRetry,
}: {
  status: SaveStatus;
  error?: string | null;
  onRetry?: () => void;
}) {
  return (
    <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5 text-xs">
      {status === "saving" && (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Saving…
        </>
      )}
      {status === "dirty" && <span className="text-muted-foreground">Unsaved changes…</span>}
      {status === "saved" && (
        <span className="inline-flex items-center gap-1 text-success">
          <Check className="h-3.5 w-3.5" aria-hidden="true" /> Saved
        </span>
      )}
      {status === "error" && (
        <span className="inline-flex items-center gap-1 text-destructive">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /> Not saved
          {error ? `: ${error}` : ""}
          {onRetry ? (
            <Button size="sm" variant="ghost" onClick={onRetry}>
              Retry
            </Button>
          ) : null}
        </span>
      )}
    </span>
  );
}

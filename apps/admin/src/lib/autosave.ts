import { useCallback, useEffect, useRef, useState } from "react";

export type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "error";

/**
 * Debounced autosave with a visible state. `queue(value)` schedules a save; `flush()` saves now and
 * resolves when done (use it before publishing). A newer value always wins over an older in-flight
 * save: the status only returns to "saved" when the LAST queued value has been written.
 */
export function useAutosave<T>(save: (value: T) => Promise<unknown>, delayMs = 800) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<{ value: T } | null>(null);
  /** A value whose save failed. Only an explicit retry/flush writes it again (never a tight loop). */
  const failed = useRef<{ value: T } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async (): Promise<void> => {
    if (inflight.current) await inflight.current;
    const job = pending.current ?? failed.current;
    if (!job) return;
    pending.current = null;
    failed.current = null;
    if (mounted.current) setStatus("saving");
    const p = (async () => {
      try {
        await saveRef.current(job.value);
        if (mounted.current && !pending.current) {
          setStatus("saved");
          setError(null);
        }
      } catch (e) {
        if (mounted.current) {
          setStatus("error");
          setError(e instanceof Error ? e.message : "Could not save");
        }
        // Keep the failed value so "retry" and flush() can try again (unless a newer one is queued).
        if (!pending.current) failed.current = job;
      }
    })();
    inflight.current = p;
    await p;
    inflight.current = null;
    if (pending.current && !timer.current && mounted.current) {
      // A newer value arrived while saving: write it too.
      await run();
    }
  }, []);

  const queue = useCallback(
    (value: T) => {
      pending.current = { value };
      setStatus("dirty");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        void run();
      }, delayMs);
    },
    [run, delayMs],
  );

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    await run();
  }, [run]);

  // Save what is pending when the editor goes away (tab change, navigation).
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (pending.current) void saveRef.current(pending.current.value).catch(() => {});
    },
    [],
  );

  return { status, error, queue, flush, retry: flush };
}

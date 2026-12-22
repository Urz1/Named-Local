import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "./ui/button";

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Copy button. `blockedReason` disables it and says why (used by the fix pack: no copying while a
 * [placeholder] is left or the JSON-LD is invalid).
 */
export function CopyButton({
  text,
  label = "Copy",
  blockedReason,
  warn,
}: {
  text: string;
  label?: string;
  blockedReason?: string | null | undefined;
  warn?: string | null | undefined;
}) {
  const [done, setDone] = useState(false);
  const blocked = Boolean(blockedReason);
  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={blocked}
      title={blockedReason ?? undefined}
      aria-describedby={undefined}
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
          if (warn) toast.warning(warn);
          else toast.success("Copied");
        } else toast.error("Could not copy. Select the text and copy it by hand.");
      }}
    >
      {done ? (
        <Check className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Copy className="h-4 w-4" aria-hidden="true" />
      )}
      {done ? "Copied" : label}
      {blocked ? <span className="sr-only"> (disabled: {blockedReason})</span> : null}
    </Button>
  );
}

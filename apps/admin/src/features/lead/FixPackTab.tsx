import {
  FACT_KEYS,
  FACT_LABEL,
  type FactKey,
  faqToText,
  findPlaceholders,
  generateFixPack,
  planToText,
  type ServiceKey,
  tradePack,
  validateJsonLd,
} from "@named-local/core";
import { useMemo } from "react";
import { z } from "zod";
import { CopyButton } from "@/components/CopyButton";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { useStored } from "@/lib/storage";
import type { Lead } from "@/lib/types";

const stateSchema = z.object({
  facts: z.record(z.string(), z.string()),
  services: z.array(z.string()),
});
type State = z.infer<typeof stateSchema>;

/** Wraps every [placeholder] in a visible highlight. Keys are character offsets (stable and unique). */
function Highlighted({ text }: { text: string }) {
  const found = findPlaceholders(text);
  if (found.length === 0) return <>{text}</>;
  const escaped = found.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(${escaped.join("|")})`));
  let offset = 0;
  return (
    <>
      {parts.map((p) => {
        const key = offset;
        offset += p.length;
        return found.includes(p) ? (
          <mark
            key={key}
            className="rounded bg-[#fde68a] px-0.5 font-semibold text-[#451a03] dark:bg-[#5b3a05] dark:text-[#fde9b8]"
          >
            {p}
          </mark>
        ) : (
          <span key={key}>{p}</span>
        );
      })}
    </>
  );
}

function Section({
  title,
  text,
  extraBlock,
  children,
}: {
  title: string;
  text: string;
  extraBlock?: string | null;
  children?: React.ReactNode;
}) {
  const missing = findPlaceholders(text);
  const reason =
    extraBlock ??
    (missing.length
      ? `Fill ${missing.length} placeholder${missing.length === 1 ? "" : "s"} first: ${missing.join(", ")}`
      : null);
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>{title}</CardTitle>
        <div className="flex items-center gap-2">
          {missing.length > 0 ? (
            <Badge tone="warning">{missing.length} to fill</Badge>
          ) : (
            <Badge tone="success">Ready</Badge>
          )}
          <CopyButton text={text} blockedReason={reason} />
        </div>
      </CardHeader>
      <CardContent>
        {children}
        <pre className="whitespace-pre-wrap break-words rounded-md bg-muted p-3 font-sans text-sm">
          <Highlighted text={text} />
        </pre>
        {reason ? (
          <p className="mt-2 text-xs text-muted-foreground" data-testid="copy-blocked">
            Copy is off: {reason}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function FixPackTab({ lead }: { lead: Lead }) {
  const initial: State = {
    facts: {
      business: lead.business,
      city: lead.city ?? "",
      phone: lead.phone ?? "",
      website: lead.website ?? "",
    },
    services: [],
  };
  const [state, setState] = useStored(`nl.fixpack.${lead.id}`, stateSchema, initial);
  const pack = useMemo(
    () =>
      generateFixPack({
        facts: state.facts as Partial<Record<FactKey, string>>,
        services: state.services as ServiceKey[],
        trade: lead.trade,
      }),
    [state, lead.trade],
  );
  const ld = validateJsonLd(pack.jsonLd);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold">Fix pack</h2>
        <p className="text-sm text-muted-foreground">
          Confirm each fact with the client. Anything you have not confirmed stays a{" "}
          <mark className="rounded bg-[#fde68a] px-0.5 font-semibold text-[#451a03] dark:bg-[#5b3a05] dark:text-[#fde9b8]">
            [placeholder]
          </mark>{" "}
          and that block cannot be copied until it is filled. Facts are saved in this browser only.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Confirmed facts</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FACT_KEYS.map((k) => (
            <Field key={k} id={`fp-${k}`} label={FACT_LABEL[k]}>
              <Input
                id={`fp-${k}`}
                value={state.facts[k] ?? ""}
                onChange={(e) =>
                  setState((s) => ({ ...s, facts: { ...s.facts, [k]: e.target.value } }))
                }
              />
            </Field>
          ))}
          <fieldset className="sm:col-span-2 lg:col-span-3">
            <legend className="text-sm font-medium">Services the client confirms they offer</legend>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
              {tradePack(lead.trade).services.map((s) => (
                <label key={s.key} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={state.services.includes(s.key)}
                    onChange={(e) =>
                      setState((st) => ({
                        ...st,
                        services: e.target.checked
                          ? [...st.services, s.key]
                          : st.services.filter((x) => x !== s.key),
                      }))
                    }
                  />
                  {s.label}
                </label>
              ))}
            </div>
          </fieldset>
        </CardContent>
      </Card>

      <Section title="Google Business Profile description" text={pack.gbpDescription} />
      <Section title="Services list" text={pack.services.join("\n")} />
      <Section title="FAQ (from the 10 customer questions)" text={faqToText(pack.faq)} />
      <Section
        title="LocalBusiness JSON-LD"
        text={pack.jsonLd}
        extraBlock={ld.ok ? null : `Fails validation: ${ld.errors.join("; ")}`}
      >
        <p className="mb-2 text-sm" role="status">
          {ld.ok ? (
            <Badge tone="success">Valid LocalBusiness JSON-LD</Badge>
          ) : (
            <Badge tone="danger">Not valid yet</Badge>
          )}
          {!ld.ok ? (
            <span className="ml-2 text-xs text-muted-foreground">
              {ld.errors.slice(0, 3).join(" · ")}
            </span>
          ) : null}
        </p>
      </Section>
      <Section title="Review request text (client sends it)" text={pack.reviewRequest} />
      <Section title="30-day plan" text={planToText(pack.plan)} />
    </div>
  );
}

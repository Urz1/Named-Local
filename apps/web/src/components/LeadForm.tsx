import "./zod-jitless";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  type PublicLeadFormValues,
  publicLeadFormSchema,
  TRADE_KEYS,
  TRADES,
} from "@named-local/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { owner } from "../config/site";

interface Props {
  apiUrl: string;
  turnstileSiteKey: string;
}

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id?: string) => void;
    };
    nlTrack?: (event: string, params?: Record<string, string>) => void;
    plausible?: (event: string, opts?: Record<string, unknown>) => void;
  }
}

const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const SUBMIT_LABEL = "Send me the free AI check";

type Phase = "idle" | "sending" | "done";

function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = TURNSTILE_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("turnstile script failed"));
    document.head.appendChild(s);
  });
}

async function problemMessage(res: Response): Promise<string> {
  if (res.status === 429) return "Too many tries. Please wait a minute and send it again.";
  if (res.status === 503)
    return "The form is unavailable right now. Please try again in a few minutes.";
  try {
    const p = (await res.json()) as { detail?: string; errors?: { message: string }[] };
    return p.errors?.[0]?.message ?? p.detail ?? "Something went wrong. Please try again.";
  } catch {
    return "Something went wrong. Please try again.";
  }
}

/** First-touch campaign data saved by Tracking.astro (never contains a click id value). */
function readAttribution(): Record<string, string | null> | undefined {
  try {
    const a = JSON.parse(localStorage.getItem("nl_attr") ?? "null") as Record<
      string,
      unknown
    > | null;
    if (!a) return undefined;
    const pick = (k: string) => (typeof a[k] === "string" ? (a[k] as string) : null);
    return {
      utmSource: pick("utmSource"),
      utmMedium: pick("utmMedium"),
      utmCampaign: pick("utmCampaign"),
      utmContent: pick("utmContent"),
      utmTerm: pick("utmTerm"),
      clickIdKind: pick("clickIdKind"),
      landingPath: pick("landingPath"),
      referrerHost: pick("referrerHost"),
    };
  } catch {
    return undefined;
  }
}

export default function LeadForm({ apiUrl, turnstileSiteKey }: Props) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, submitCount },
  } = useForm<PublicLeadFormValues>({
    resolver: zodResolver(publicLeadFormSchema),
    defaultValues: {
      business: "",
      contact: "",
      city: "",
      trade: "general",
      email: "",
      phone: "",
      website: "",
      _hp: "",
    },
    mode: "onTouched",
    shouldFocusError: false,
  });

  const [phase, setPhase] = useState<Phase>("idle");
  const [serverError, setServerError] = useState("");
  const [checkNote, setCheckNote] = useState("The spam check loads when you start typing.");
  const [token, setToken] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);
  const started = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const successRef = useRef<HTMLDivElement>(null);
  const [lockedHeight, setLockedHeight] = useState<number | undefined>(undefined);

  // Load Turnstile on first interaction, not on page load: keeps the page fast and the
  // third-party script off visitors who never touch the form.
  const startCheck = useCallback(async () => {
    if (started.current || !turnstileSiteKey) return;
    started.current = true;
    setCheckNote("Running the spam check…");
    try {
      await loadTurnstile();
      if (!boxRef.current || !window.turnstile) return;
      widgetId.current = window.turnstile.render(boxRef.current, {
        sitekey: turnstileSiteKey,
        appearance: "interaction-only",
        theme: "light",
        callback: (t: string) => {
          setToken(t);
          setCheckNote("Spam check passed.");
        },
        "expired-callback": () => {
          setToken("");
          setCheckNote("The spam check expired. It will run again when you send.");
        },
        "error-callback": () => {
          setToken("");
          setCheckNote("The spam check could not run. Reload the page and try again.");
        },
      });
    } catch {
      started.current = false;
      setCheckNote("The spam check could not load. Check your connection and try again.");
    }
  }, [turnstileSiteKey]);

  useEffect(() => {
    return () => {
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
    };
  }, []);

  // After a successful send the form is replaced by a short message: bring it into view.
  useEffect(() => {
    if (phase === "done")
      successRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [phase]);

  // After a failed submit, move focus to the error summary so screen-reader users hear it.
  const errorCount = Object.keys(errors).length;
  useEffect(() => {
    if (submitCount > 0 && errorCount > 0) summaryRef.current?.focus();
  }, [submitCount, errorCount]);

  async function onSubmit(values: PublicLeadFormValues) {
    setServerError("");
    if (turnstileSiteKey && !token) {
      void startCheck();
      setServerError("The spam check is still running. Wait a moment, then press send again.");
      return;
    }
    if (wrapRef.current) setLockedHeight(wrapRef.current.offsetHeight);
    setPhase("sending");
    try {
      const res = await fetch(`${apiUrl}/api/leads`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...values,
          attribution: readAttribution(),
          turnstileToken: token || undefined,
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      reset();
      setPhase("done");
      if (window.nlTrack) window.nlTrack("lead_submitted");
      else window.plausible?.("lead_submitted");
    } catch (e) {
      setPhase("idle");
      setLockedHeight(undefined);
      setServerError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
      // Tokens are single use.
      setToken("");
      if (widgetId.current) window.turnstile?.reset(widgetId.current);
    }
  }

  const fieldError = (name: keyof PublicLeadFormValues) => errors[name]?.message;
  const errList = Object.entries(errors) as [keyof PublicLeadFormValues, { message?: string }][];

  const field = (
    name: "business" | "contact" | "city" | "email" | "phone" | "website",
    label: string,
    opts: {
      required?: boolean;
      type?: string;
      autoComplete: string;
      hint?: string;
      placeholder?: string;
    },
  ) => {
    const id = `f_${name}`;
    const err = fieldError(name);
    return (
      <div className="field">
        <label htmlFor={id}>
          {label}
          {opts.required ? " (required)" : ""}
        </label>
        <input
          id={id}
          type={opts.type ?? "text"}
          autoComplete={opts.autoComplete}
          placeholder={opts.placeholder}
          aria-invalid={err ? "true" : "false"}
          aria-describedby={
            [err ? `${id}_err` : "", opts.hint ? `${id}_hint` : ""].filter(Boolean).join(" ") ||
            undefined
          }
          {...register(name)}
        />
        {opts.hint && (
          <p className="hint" id={`${id}_hint`}>
            {opts.hint}
          </p>
        )}
        {err && (
          <p className="err" id={`${id}_err`}>
            {err}
          </p>
        )}
      </div>
    );
  };

  if (phase === "done") {
    return (
      <div className="form-card" style={lockedHeight ? { minHeight: lockedHeight } : undefined}>
        <div className="success" role="status" data-testid="lead-success" ref={successRef}>
          <h3>Got it. Your request is in.</h3>
          <p>
            I will run your free check and email the screenshots within 1 business day. If you do
            not hear back, write to <a href={`mailto:${owner.email}`}>{owner.email}</a>.
          </p>
          <p className="small">Nothing was charged and nothing is needed from you now.</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="form-card"
      ref={wrapRef}
      style={lockedHeight ? { minHeight: lockedHeight } : undefined}
    >
      <form
        noValidate
        aria-label="Free AI check request"
        onFocus={startCheck}
        onPointerDown={startCheck}
        onSubmit={handleSubmit(onSubmit)}
      >
        {errList.length > 0 && (
          <div className="error-summary" ref={summaryRef} tabIndex={-1} role="alert">
            <h3>Please fix {errList.length === 1 ? "this" : "these"} before sending:</h3>
            <ul>
              {errList.map(([name, e]) => (
                <li key={name}>
                  <a href={`#f_${name}`}>{e.message}</a>
                </li>
              ))}
            </ul>
          </div>
        )}
        {field("business", "Business name", { required: true, autoComplete: "organization" })}
        <div className="field">
          <label htmlFor="f_trade">What kind of business is it?</label>
          <select id="f_trade" {...register("trade")}>
            {TRADE_KEYS.map((k) => (
              <option key={k} value={k}>
                {TRADES[k].label}
              </option>
            ))}
          </select>
        </div>
        {field("city", "City", { required: true, autoComplete: "address-level2" })}
        {field("email", "Email", { required: true, type: "email", autoComplete: "email" })}
        {field("contact", "Your name", { autoComplete: "name" })}
        {field("phone", "Phone", { type: "tel", autoComplete: "tel" })}
        {field("website", "Website, if you have one", {
          autoComplete: "url",
          placeholder: "yourbusiness.com",
        })}

        <div className="hp" aria-hidden="true">
          <label htmlFor="f__hp">Leave this empty</label>
          <input id="f__hp" type="text" tabIndex={-1} autoComplete="off" {...register("_hp")} />
        </div>

        <div className="spam-check">
          <div ref={boxRef} />
          <span role="status" className="small">
            {checkNote}
          </span>
        </div>

        <button
          className="btn"
          type="submit"
          disabled={phase === "sending"}
          style={{ width: "100%" }}
        >
          {phase === "sending" ? "Sending…" : SUBMIT_LABEL}
        </button>
        <p className="form-status err" role="alert">
          {serverError}
        </p>
        <p className="small">
          I use these details only to run your check and reply. No spam, no sign-up. See the{" "}
          <a href="/privacy/">privacy notice</a>.
        </p>
      </form>
    </div>
  );
}

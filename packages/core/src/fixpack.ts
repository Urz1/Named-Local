import { z } from "zod";
import { QUESTIONS } from "./constants";
import { factOr, hasPlaceholders } from "./placeholders";

/** Facts the owner confirms with the client. Empty means unconfirmed -> visible placeholder. */
export const FACT_KEYS = [
  "business",
  "city",
  "phone",
  "website",
  "address",
  "hours",
  "serviceArea",
  "yearsInBusiness",
  "licence",
  "priceFrom",
  "reviewLink",
] as const;
export type FactKey = (typeof FACT_KEYS)[number];

export const FACT_LABEL: Record<FactKey, string> = {
  business: "Business name",
  city: "City",
  phone: "Phone number",
  website: "Website address",
  address: "Street address",
  hours: "Opening hours",
  serviceArea: "Towns served",
  yearsInBusiness: "Years in business",
  licence: "Licence or insurance",
  priceFrom: "Typical price from",
  reviewLink: "Google review link",
};

export type FixPackFacts = Partial<Record<FactKey, string | null | undefined>>;

/** Services the owner may confirm. Only confirmed services are claimed in the copy. */
export const SERVICE_OPTIONS = [
  { key: "cleaning", label: "Weekly pool cleaning and maintenance" },
  { key: "repair", label: "Pool repair" },
  { key: "pump", label: "Pool pump repair and replacement" },
  { key: "heater", label: "Pool heater replacement" },
  { key: "tile_plaster", label: "Pool tile and plaster repair" },
  { key: "opening_closing", label: "Pool opening and closing" },
  { key: "green_pool", label: "Green pool cleanup" },
  { key: "weekend", label: "Weekend service" },
] as const;
export type ServiceKey = (typeof SERVICE_OPTIONS)[number]["key"];

export interface FixPackInput {
  facts: FixPackFacts;
  services: readonly ServiceKey[];
}

export interface FaqItem {
  q: string;
  a: string;
}
export interface PlanStep {
  step: number;
  /** Day range inside the 30-day plan, e.g. "Days 1–3". */
  when: string;
  title: string;
  detail: string;
}
export interface FixPack {
  gbpDescription: string;
  services: string[];
  faq: FaqItem[];
  jsonLd: string;
  reviewRequest: string;
  plan: PlanStep[];
}

const label = (k: ServiceKey) => SERVICE_OPTIONS.find((s) => s.key === k)?.label ?? k;

/** Which confirmed service answers each of the 10 questions (index = question number - 1). */
const QUESTION_SERVICE: readonly (ServiceKey | null)[] = [
  null,
  "repair",
  "weekend",
  "pump",
  null,
  "opening_closing",
  "heater",
  "cleaning",
  "tile_plaster",
  "green_pool",
];

function fact(f: FixPackFacts, k: FactKey): string {
  return factOr(f[k], FACT_LABEL[k]);
}

export function generateFixPack(input: FixPackInput): FixPack {
  const f = input.facts;
  const biz = fact(f, "business");
  const city = fact(f, "city");
  const phone = fact(f, "phone");
  const have = new Set(input.services);
  const serviceLabels = SERVICE_OPTIONS.filter((s) => have.has(s.key)).map((s) => s.label);

  const serviceSentence =
    serviceLabels.length > 0
      ? `Services: ${serviceLabels.map((s) => s.toLowerCase()).join("; ")}.`
      : "Services: [Confirmed services].";
  const gbpDescription = [
    `${biz} is a pool service company in ${city}, serving ${fact(f, "serviceArea")}.`,
    serviceSentence,
    `${fact(f, "yearsInBusiness")} in business. ${fact(f, "licence")}.`,
    `Open ${fact(f, "hours")}. Call ${phone} or visit ${fact(f, "website")}.`,
  ].join(" ");

  const faq: FaqItem[] = QUESTIONS.map((question, i) => {
    const svc = QUESTION_SERVICE[i] ?? null;
    const q = question.replace("{city}", city);
    let a: string;
    if (svc === null) {
      a = `${biz} is a pool service company in ${city}. [Add one or two verifiable facts for this answer]. Call ${phone}.`;
    } else if (have.has(svc)) {
      a = `Yes. ${biz} offers ${label(svc).toLowerCase()} in ${city}. Prices start from ${fact(f, "priceFrom")}. Call ${phone}.`;
    } else {
      a = `[Confirm that ${label(svc).toLowerCase()} is offered, then write the answer]`;
    }
    return { q, a };
  });

  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: biz,
    telephone: phone,
    url: fact(f, "website"),
    address: {
      "@type": "PostalAddress",
      streetAddress: fact(f, "address"),
      addressLocality: city,
    },
    areaServed: fact(f, "serviceArea"),
    openingHours: fact(f, "hours"),
    description: gbpDescription,
  };
  const jsonLd = JSON.stringify(ld, null, 2);

  const reviewRequest = `Hi {name}, thank you for choosing ${biz}! If we did a good job, could you leave a short Google review here: ${fact(f, "reviewLink")}? A sentence about what we fixed is enough. It really helps small local businesses. Thank you!`;

  const plan: PlanStep[] = [
    [
      "Days 1–3",
      "Google Business Profile",
      "Claim and verify it, set the exact category, list every service, add hours, phone and service area, the description above, 10+ photos and Q&A.",
    ],
    [
      "Days 3–5",
      "Listings",
      "Make name, address and phone match exactly on Google, Apple, Bing, Yelp, Facebook, Nextdoor and trade directories.",
    ],
    [
      "Days 5–8",
      "Website text",
      "Put answer-first service text and the FAQ above on the site, with plain-text facts.",
    ],
    [
      "Days 8–10",
      "Schema and crawlers",
      "Add the LocalBusiness JSON-LD, check robots.txt allows AI crawlers and Googlebot, and that pages are indexed.",
    ],
    [
      "Days 10–12",
      "Review requests",
      "Send the review request text to 3 recent happy customers. Never pay for reviews.",
    ],
    ["Day 12", "Review replies", "Reply to existing reviews."],
    ["Day 13", "Check the plan", "Confirm every item above is live before the re-test."],
    [
      "Days 13–14",
      "ChatGPT Business Hub",
      "Claim the profile at chatgpt.com/business-hub and verify it. Claiming does not guarantee higher placement (OpenAI's own words).",
    ],
    [
      "Day 14",
      "Re-test",
      "Re-run the 10 questions on 4 tools, 3 runs each, and report the change.",
    ],
    [
      "Day 30",
      "Final re-test",
      "Re-run the check, send the before and after report, and hand over the keep-it-up one-pager.",
    ],
  ].map(([when, title, detail], i) => ({
    step: i + 1,
    when: when as string,
    title: title as string,
    detail: detail as string,
  }));

  return {
    gbpDescription,
    services: serviceLabels.length > 0 ? serviceLabels : ["[Confirmed services]"],
    faq,
    jsonLd,
    reviewRequest,
    plan,
  };
}

/** Plain-text rendering of the 30-day plan (for copy). */
export function planToText(plan: readonly PlanStep[]): string {
  return plan.map((p) => `${p.step}. ${p.when} — ${p.title}: ${p.detail}`).join("\n");
}

export function faqToText(faq: readonly FaqItem[]): string {
  return faq.map((x) => `Q: ${x.q}\nA: ${x.a}`).join("\n\n");
}

// ---------- JSON-LD validation ----------

/** A real value: not empty and not an unfilled [placeholder]. */
const nonEmpty = z
  .string()
  .trim()
  .min(1)
  .refine((v) => !hasPlaceholders(v), "Still a [placeholder]: fill it in first");
/** Subset of schema.org LocalBusiness that Google documents as required or recommended. */
export const localBusinessJsonLdSchema = z.object({
  "@context": z.literal("https://schema.org"),
  "@type": z.enum(["LocalBusiness", "HomeAndConstructionBusiness", "ProfessionalService"]),
  name: nonEmpty.max(120),
  telephone: nonEmpty.max(60),
  url: nonEmpty.max(300),
  address: z.object({
    "@type": z.literal("PostalAddress"),
    streetAddress: nonEmpty.max(200),
    addressLocality: nonEmpty.max(100),
  }),
  areaServed: nonEmpty.max(300).optional(),
  openingHours: nonEmpty.max(300).optional(),
  description: nonEmpty.max(1000).optional(),
});

export type JsonLdCheck = { ok: true } | { ok: false; errors: string[] };

export function validateJsonLd(text: string): JsonLdCheck {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["Not valid JSON."] };
  }
  const r = localBusinessJsonLdSchema.safeParse(data);
  if (r.success) return { ok: true };
  return {
    ok: false,
    errors: r.error.issues.slice(0, 10).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
  };
}

import { PLANS, PRODUCT_NAME } from "@named-local/core";
import { owner, ownerIsPlaceholder, profiles, siteUrl } from "../config/site";
import { FAQ } from "../data/faq";

export const SITE_NAME = PRODUCT_NAME;
export const DEFAULT_DESCRIPTION =
  "For US local service businesses: we check whether ChatGPT, Google AI, Gemini and Perplexity name you, fix what they read, and check again. Free check. One fixed price.";

/** Absolute URL for a site path. */
export function abs(path: string): string {
  return `${siteUrl}${path.startsWith("/") ? path : `/${path}`}`;
}

export const organizationLd = () => ({
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": abs("/#org"),
  name: SITE_NAME,
  url: abs("/"),
  description:
    "A one-person service for US local service businesses: AI visibility checks, fixes and re-checks.",
  ...(ownerIsPlaceholder(owner.email) ? {} : { email: owner.email }),
  areaServed: { "@type": "Country", name: "United States" },
  knowsAbout: [
    "AI search visibility for local businesses",
    "Google Business Profile",
    "Local business listings and schema markup",
  ],
  founder: { "@id": abs("/#owner") },
  ...(profiles.length > 0 ? { sameAs: profiles } : {}),
  ...(ownerIsPlaceholder(owner.email)
    ? {}
    : {
        contactPoint: {
          "@type": "ContactPoint",
          contactType: "customer support",
          email: owner.email,
          availableLanguage: "English",
        },
      }),
});

/** The one person behind the service. Named authors and founders are easier for readers and AI tools to trust. */
export const ownerLd = () => ({
  "@context": "https://schema.org",
  "@type": "Person",
  "@id": abs("/#owner"),
  name: owner.name,
  jobTitle: "Founder",
  url: abs("/about/"),
  worksFor: { "@id": abs("/#org") },
  ...(profiles.length > 0 ? { sameAs: profiles } : {}),
});

export const faqLd = () => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a },
  })),
});

/** Prices come from packages/core, so the markup can never drift from the offer. */
export const serviceLd = () => ({
  "@context": "https://schema.org",
  "@type": "Service",
  "@id": abs("/#service"),
  name: "AI visibility check and fix for local businesses",
  serviceType: "AI visibility check, listing and website fixes, and re-checks",
  provider: { "@id": abs("/#org") },
  description:
    "Check whether AI tools name a local business, fix the information they read, and re-check on day 14 and day 30. No guarantee of any mention, ranking or number of customers.",
  offers: [
    offer("Free AI Check", 0),
    offer(PLANS.fix.label, PLANS.fix.priceCents),
    offer(PLANS.fixwatch.label, PLANS.fixwatch.priceCents),
  ],
});

function offer(name: string, cents: number) {
  return {
    "@type": "Offer",
    name,
    price: (cents / 100).toFixed(2),
    priceCurrency: "USD",
  };
}

export interface ArticleLdInput {
  title: string;
  description: string;
  path: string;
  published: Date;
  updated: Date;
}
export const articleLd = (a: ArticleLdInput) => ({
  "@context": "https://schema.org",
  "@type": "Article",
  headline: a.title,
  description: a.description,
  mainEntityOfPage: abs(a.path),
  image: abs(`/og${a.path.replace(/\/$/, "")}.png`),
  datePublished: a.published.toISOString().slice(0, 10),
  dateModified: a.updated.toISOString().slice(0, 10),
  author: { "@id": abs("/#owner") },
  publisher: { "@id": abs("/#org") },
});

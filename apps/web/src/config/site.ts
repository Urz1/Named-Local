import cfg from "../../site.config.json";
import { isPlaceholder, type SiteConfig } from "../lib/placeholders";

const raw: SiteConfig = cfg;

/** PUBLIC_SITE_URL (CI preview/prod) wins over the file so previews get correct canonicals. */
export const siteUrl: string = (import.meta.env.PUBLIC_SITE_URL || raw.siteUrl).replace(/\/$/, "");
export const owner = raw.owner;
export const legalReviewed = raw.legalReviewed;
/** Public profile URLs (LinkedIn, X, GitHub, Crunchbase...). Add each one here once the account exists. */
export const profiles: string[] = (raw as { profiles?: string[] }).profiles ?? [];
export const ownerIsPlaceholder = (v: string) => isPlaceholder(v);

export const apiUrl: string = (import.meta.env.PUBLIC_API_URL ?? "").replace(/\/$/, "");
export const turnstileSiteKey: string = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY ?? "";
export const plausibleDomain: string = import.meta.env.PUBLIC_PLAUSIBLE_DOMAIN ?? "";

/** Ad and analytics tags. Each loads only when its id is set AND the visitor accepted cookies. */
export const ga4Id: string = import.meta.env.PUBLIC_GA4_ID ?? "";
export const googleAdsId: string = import.meta.env.PUBLIC_GOOGLE_ADS_ID ?? "";
export const adsLeadLabel: string = import.meta.env.PUBLIC_GOOGLE_ADS_LEAD_LABEL ?? "";
export const metaPixelId: string = import.meta.env.PUBLIC_META_PIXEL_ID ?? "";

export const LAST_UPDATED = "23 December 2026";

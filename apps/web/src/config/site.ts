import cfg from "../../site.config.json";
import { isPlaceholder, type SiteConfig } from "../lib/placeholders";

const raw: SiteConfig = cfg;

/** PUBLIC_SITE_URL (CI preview/prod) wins over the file so previews get correct canonicals. */
export const siteUrl: string = (import.meta.env.PUBLIC_SITE_URL || raw.siteUrl).replace(/\/$/, "");
export const owner = raw.owner;
export const legalReviewed = raw.legalReviewed;
export const ownerIsPlaceholder = (v: string) => isPlaceholder(v);

export const apiUrl: string = (import.meta.env.PUBLIC_API_URL ?? "").replace(/\/$/, "");
export const turnstileSiteKey: string = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY ?? "";
export const plausibleDomain: string = import.meta.env.PUBLIC_PLAUSIBLE_DOMAIN ?? "";

export const LAST_UPDATED = "22 December 2026";

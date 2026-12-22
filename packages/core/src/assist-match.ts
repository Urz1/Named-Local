import { nameKey } from "./who";

/**
 * Name matching for assisted checks.
 *
 * Policy (deliberately conservative, because a false "named" inflates a client's score):
 *   - "match"     : exact name or alias (ignoring case, punctuation, "LLC"/"Inc"/"The"), the same phone
 *                   number, or the same website domain. Safe to pre-fill.
 *   - "ambiguous" : the names are similar but not identical ("Blue Wave Pool Service" vs "Blue Wave
 *                   Pools"). Never pre-filled: the owner must confirm.
 *   - "none"      : unrelated.
 */

export interface BusinessProfile {
  name: string;
  aliases?: readonly string[];
  phone?: string | null;
  website?: string | null;
}

export interface Candidate {
  name: string;
  phone?: string | null;
  website?: string | null;
}

export type MatchVerdict = "match" | "ambiguous" | "none";
export type MatchReason = "exact" | "alias" | "phone" | "domain" | "similar" | "none";

export interface MatchResult {
  verdict: MatchVerdict;
  /** 0..1. 1 for any "match"; token similarity for "ambiguous". */
  score: number;
  reason: MatchReason;
}

/** Words that describe the trade, not the brand. Two names that differ only here are "similar". */
export const GENERIC_WORDS: ReadonlySet<string> = new Set([
  "pool",
  "pools",
  "plumbing",
  "plumber",
  "plumbers",
  "roofing",
  "roofer",
  "roofers",
  "hvac",
  "heating",
  "cooling",
  "dental",
  "dentist",
  "dentists",
  "dentistry",
  "swimming",
  "spa",
  "spas",
  "service",
  "services",
  "company",
  "co",
  "care",
  "cleaning",
  "clean",
  "repair",
  "repairs",
  "maintenance",
  "construction",
  "builders",
  "builder",
  "contractors",
  "contractor",
  "supply",
  "supplies",
  "of",
  "and",
  "the",
  "a",
  "llc",
  "inc",
  "ltd",
  "corp",
  "corporation",
  "group",
  "pros",
  "pro",
  "professional",
  "professionals",
]);

const LEGAL_WORDS = new Set(["llc", "inc", "ltd", "corp", "corporation", "co", "company", "the"]);

/** Comparison key that also ignores legal suffixes and a leading "the". */
export function legalKey(name: string): string {
  return nameKey(name)
    .replace(/\bl l c\b/g, "llc") // "L.L.C." normalises to "l l c"
    .split(" ")
    .filter((t) => t !== "" && !LEGAL_WORDS.has(t))
    .join(" ");
}

/** Last 10 digits of a phone number, or null when there are fewer than 10 digits. */
export function phoneKey(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
}

/** Sites where many unrelated businesses live; for these the first path segment is part of the key. */
const PLATFORM_HOSTS = new Set([
  "facebook.com",
  "instagram.com",
  "yelp.com",
  "google.com",
  "linkedin.com",
  "nextdoor.com",
  "yellowpages.com",
  "bbb.org",
  "angi.com",
  "houzz.com",
  "thumbtack.com",
  "youtube.com",
  "tiktok.com",
  "x.com",
  "twitter.com",
  "business.site",
  "wixsite.com",
  "weebly.com",
  "godaddysites.com",
]);

/** "https://www.Blue-Wave.com/contact" -> "blue-wave.com"; null when it is not a usable address. */
export function domainKey(site: string | null | undefined): string | null {
  if (!site) return null;
  let s = site.trim().toLowerCase();
  if (s === "" || /\s/.test(s)) return null;
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  const [hostPort = "", ...pathParts] = s.split(/[/?#]/);
  const host = (hostPort.split("@").pop() ?? "").split(":")[0] ?? "";
  const bare = host.replace(/^www\./, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(bare)) return null;
  if (PLATFORM_HOSTS.has(bare)) {
    const seg = pathParts.find((p) => p !== "");
    return seg ? `${bare}/${seg}` : null; // a bare "facebook.com" identifies nobody
  }
  return bare;
}

export function distinctiveTokens(name: string): string[] {
  const all = nameKey(name).split(" ").filter(Boolean);
  const d = all.filter((t) => !GENERIC_WORDS.has(t));
  return d.length > 0 ? d : all;
}

function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.slice(i) === l.slice(i + 1);
}

/** Dice coefficient over distinctive tokens, tolerating one typo in longer words. */
export function nameSimilarity(a: string, b: string): number {
  const ta = distinctiveTokens(a);
  const tb = distinctiveTokens(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  const used = new Set<number>();
  let common = 0;
  for (const x of ta) {
    const j = tb.findIndex((y, idx) => !used.has(idx) && withinOneEdit(x, y));
    if (j >= 0) {
      used.add(j);
      common++;
    }
  }
  return (2 * common) / (ta.length + tb.length);
}

export const AMBIGUOUS_THRESHOLD = 0.6;

export function matchBusiness(profile: BusinessProfile, cand: Candidate): MatchResult {
  const names = [profile.name, ...(profile.aliases ?? [])].filter((n) => legalKey(n) !== "");
  const ck = legalKey(cand.name);

  if (ck !== "") {
    if (legalKey(profile.name) === ck) return { verdict: "match", score: 1, reason: "exact" };
    if (names.some((n) => legalKey(n) === ck))
      return { verdict: "match", score: 1, reason: "alias" };
  }

  const pk = phoneKey(profile.phone);
  if (pk && pk === phoneKey(cand.phone)) return { verdict: "match", score: 1, reason: "phone" };

  const dk = domainKey(profile.website);
  if (dk && dk === domainKey(cand.website)) return { verdict: "match", score: 1, reason: "domain" };

  if (ck === "") return { verdict: "none", score: 0, reason: "none" };
  let best = 0;
  for (const n of names) best = Math.max(best, nameSimilarity(n, cand.name));
  if (best >= AMBIGUOUS_THRESHOLD) {
    return { verdict: "ambiguous", score: Math.round(best * 100) / 100, reason: "similar" };
  }
  return { verdict: "none", score: Math.round(best * 100) / 100, reason: "none" };
}

/**
 * Every outside claim on the site cites an id from this file. Footnotes are rendered from here.
 * Rule: no figure without a source; no source we cannot name. `url` is null when we hold the
 * citation but not a verified link yet (tracked in docs/RUNBOOK.md); a test lists them.
 */
export interface Source {
  id: string;
  publisher: string;
  title: string;
  date: string;
  /** What exactly we take from it. */
  supports: string;
  url: string | null;
}

export const SOURCES: Record<string, Source> = {
  soci: {
    id: "soci",
    publisher: "SOCi",
    title: "Local Discovery Index 2026",
    date: "2026",
    supports:
      "52% of US consumers used an AI tool to research a local business in the past 30 days, up from about 9% a year earlier.",
    url: null,
  },
  localfalcon: {
    id: "localfalcon",
    publisher: "Local Falcon",
    title: "The State of Local AI Search Report",
    date: "November 2026",
    supports:
      "63.9% of businesses in the Google Maps top 20 are not named by any AI tool; pool services 75.3% not named, the highest share of the trades studied.",
    url: null,
  },
  "openai-businesses": {
    id: "openai-businesses",
    publisher: "OpenAI",
    title: "Businesses in ChatGPT (free profile claim, mentions and clicks)",
    date: "November 2026",
    supports:
      "OpenAI launched a free business profile you can claim; OpenAI says claiming does not guarantee higher placement or sales.",
    url: null,
  },
  "google-fake-engagement": {
    id: "google-fake-engagement",
    publisher: "Google",
    title: "Maps user-contributed content policy: fake engagement",
    date: "accessed December 2026",
    supports:
      "Google prohibits paying for or offering incentives for reviews and can remove reviews or suspend profiles.",
    url: "https://support.google.com/contributionpolicy/answer/7400114",
  },
  "google-business-guidelines": {
    id: "google-business-guidelines",
    publisher: "Google",
    title: "Guidelines for representing your business on Google",
    date: "accessed December 2026",
    supports:
      "Use your real-world business name (no added keywords), pick accurate categories, and list only areas you serve; Google can suspend profiles that break the guidelines.",
    url: "https://support.google.com/business/answer/3038177",
  },
  "competitor-prices": {
    id: "competitor-prices",
    publisher: "Each seller's own pricing page",
    title: "Competitor price comparison, collected by Named Local",
    date: "21 December 2026",
    supports:
      "The costs in the comparison table. Prices change; check the seller before you decide.",
    url: null,
  },
};

export function getSource(id: string): Source {
  const s = SOURCES[id];
  if (!s) throw new Error(`Unknown source id "${id}". Add it to src/data/sources.ts.`);
  return s;
}

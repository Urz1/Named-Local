/**
 * Real before/after results, shown on the home page. EMPTY ON PURPOSE: this site makes no result
 * claims it cannot back up. Add an entry only when ALL of these are true:
 *   - the client gave written permission to share it (`permission: true`, keep the email),
 *   - `before` and `after` come from the same questions and the same AI tool (report screenshots),
 *   - nothing is rounded up or rewritten.
 * With no entries the whole section is not rendered (no empty heading, no placeholder).
 */
export interface ProofSide {
  /** ISO date of the check. */
  date: string;
  /** Businesses the AI named, in order. Include the client's own name if it was named. */
  named: string[];
  /** Report score out of 100, if the report had one. */
  score?: number;
}
export interface ProofCase {
  id: string;
  /** "Plumber in Mesa, AZ" works if the client wants to stay private. */
  label: string;
  tool: "ChatGPT" | "Google AI" | "Gemini" | "Perplexity";
  question: string;
  /** What to highlight as the client. Must be an exact string from `named` in `after`. */
  client: string;
  before: ProofSide;
  after: ProofSide;
  permission: true;
}

export const PROOF: ProofCase[] = [];

/** Shown only by `astro dev`, so the layout can be reviewed. Never built into the site. */
export const DEMO_PROOF: ProofCase[] = [
  {
    id: "demo",
    label: "Demo layout, not a real client",
    tool: "ChatGPT",
    question: "Who is the best plumber in my city?",
    client: "Your Business",
    before: {
      date: "2026-01-05",
      named: ["Competitor A", "Competitor B", "Competitor C"],
    },
    after: {
      date: "2026-02-04",
      named: ["Competitor A", "Your Business", "Competitor B"],
    },
    permission: true,
  },
];

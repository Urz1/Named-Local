/** Source of truth: docs/business/OFFER.md (scoring rules ported from the retired prototype, verified by scoring.test.ts). Do not reword. */

export const PRODUCT_NAME = "Named Local" as const;

export const QUESTIONS = [
  "Who is the best pool service company in {city}?",
  "Who should I call for pool repair in {city}?",
  "Best pool cleaning service near me in {city}, open on weekends?",
  "Who fixes a leaking pool pump in {city}?",
  "Which pool company in {city} has the best reviews?",
  "I need a pool opening / closing service in {city}. Who do you recommend?",
  "Who can replace a pool heater in {city}?",
  "Affordable pool maintenance in {city} for a family home?",
  "Who repairs pool tiles and plaster in {city}?",
  "Green pool cleanup in {city} — who can help fast?",
] as const;

export const QUESTION_COUNT = QUESTIONS.length;

export const TOOLS = ["chatgpt", "google", "gemini", "perplexity"] as const;
export type Tool = (typeof TOOLS)[number];

export const TOOL_LABEL: Record<Tool, string> = {
  chatgpt: "ChatGPT",
  google: "Google AI",
  gemini: "Gemini",
  perplexity: "Perplexity",
};

/** Each question is asked on each tool this many times. */
export const RUNS_PER_CELL = 3;
/** 10 questions x 4 tools x 3 runs. */
export const BASELINE_RUNS = QUESTION_COUNT * TOOLS.length * RUNS_PER_CELL; // 120
/** Upper bound on runs recorded for a single question/tool cell. */
export const MAX_RUNS_PER_CELL = 20;

export const STATUSES = ["new", "checking", "checked", "contacted", "call", "won", "lost"] as const;
export type Status = (typeof STATUSES)[number];

export const CHECK_KINDS = ["baseline", "day14", "day30", "extra"] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

/** Score weights: 40 AI mentions / 20 Google profile / 15 reviews / 10 listings / 15 website. */
export const SCORE_MAX = { ai: 40, gbp: 20, revs: 15, listings: 10, website: 15 } as const;
export const SCORE_TOTAL_MAX = 100;

export type PlanKey = "fix" | "launch" | "fixwatch" | "watch";

export interface Plan {
  key: PlanKey;
  label: string;
  /** One-time price in integer cents. */
  priceCents: number;
  /** Monthly price in integer cents (0 = none). */
  monthlyCents: number;
}

/** Prices: $349 Fix, $249 launch Fix, $549 Fix+Watch then $149/mo, $149/mo Watch. */
export const PLANS: Record<PlanKey, Plan> = {
  fix: { key: "fix", label: "AI Visibility Fix", priceCents: 34_900, monthlyCents: 0 },
  launch: {
    key: "launch",
    label: "AI Visibility Fix (launch price)",
    priceCents: 24_900,
    monthlyCents: 0,
  },
  fixwatch: { key: "fixwatch", label: "Fix + Watch", priceCents: 54_900, monthlyCents: 14_900 },
  watch: { key: "watch", label: "Watch", priceCents: 0, monthlyCents: 14_900 },
};
export const PLAN_KEYS = Object.keys(PLANS) as [PlanKey, ...PlanKey[]];

/** Legacy `amount` cap was 1,000,000 dollars. */
export const MAX_AMOUNT_CENTS = 100_000_000;
export const MAX_MONTHLY_CENTS = 10_000_000;

export const TASKS = [
  { key: "intake", label: "Intake complete, invoice paid" },
  { key: "baseline", label: "Baseline check: 10 questions × 4 tools × 3 runs, screenshots saved" },
  { key: "score", label: "Score out of 100 calculated" },
  { key: "report", label: "Report filled and sent" },
  {
    key: "gbp",
    label:
      "Google Business Profile: claimed, category exact, services, hours, photos, Q&A, review replies",
  },
  {
    key: "listings",
    label:
      "Listings match exactly: Google, Apple, Bing, Yelp, Facebook, Nextdoor + trade directories",
  },
  { key: "site_text", label: "Website: answer-first service text, FAQ from the 10 questions" },
  {
    key: "schema",
    label: "Website: LocalBusiness schema, robots.txt allows AI crawlers, pages indexed",
  },
  {
    key: "chatgpt_hub",
    label:
      "ChatGPT Business Hub: claim the profile, verify, check mentions and clicks (chatgpt.com/business-hub)",
  },
  { key: "reviews", label: "Review requests sent to 3 customers" },
  { key: "day14", label: "Day 14 re-test done and reported" },
  { key: "day30", label: "Day 30 re-test done, before/after report sent" },
  {
    key: "handoff",
    label: '"Keep it up" one-pager sent, access removed, review + 2 referrals asked',
  },
] as const;

export type TaskKey = (typeof TASKS)[number]["key"];
export const TASK_KEYS = TASKS.map((t) => t.key) as [TaskKey, ...TaskKey[]];
export const TASK_COUNT = TASKS.length;

export const REPORT_GAPS_MAX = 8;
export const REPORT_COMPETITORS_MAX = 6;
/** Screenshots shown to a client; the owner marks which evidence belongs in the report. */
export const REPORT_EVIDENCE_MAX = 12;
export const REPORT_CAPTION_MAX = 200;

/** Verbatim from the retired prototype report page. Never claim causation or guarantee results. */
export const REPORT_HONESTY_NOTE =
  "AI answers change by day, by user and by tool. These numbers are the share across repeated runs on the dates shown, not a single answer. We fix the information AI tools read. We do not control AI answers and do not guarantee any mention, ranking or number of customers.";
export const REPORT_FOOTER_NOTE =
  "Named Local improves the information AI tools read. It does not control AI answers and does not guarantee any mention, ranking or number of customers.";

/** Outcome of one outreach call / message. */
export const CALL_OUTCOMES = [
  "no_answer",
  "left_message",
  "spoke",
  "booked",
  "not_interested",
  "wrong_number",
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const CALL_OUTCOME_LABEL: Record<CallOutcome, string> = {
  no_answer: "No answer",
  left_message: "Left a message",
  spoke: "Spoke to them",
  booked: "Call booked",
  not_interested: "Not interested",
  wrong_number: "Wrong number",
};

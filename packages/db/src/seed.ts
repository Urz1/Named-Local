/**
 * Clearly marked demo data, written ONLY through the domain functions in ./repo.
 * Every row it creates has leads.is_demo = 1, which is what `wipeDemo` matches on.
 * All people, businesses and contact details are invented (reserved .test domains, 555-01xx numbers).
 */
import {
  addDays,
  adminLeadCreateSchema,
  type CheckInput,
  checkInputSchema,
  type PlanKey,
  reportInputSchema,
  type Status,
  TASK_KEYS,
  TOOLS,
  toIsoDate,
} from "@named-local/core";
import { addCheck, createLead, type Db, publishReport, setTask, wipeDemo } from "./repo";

interface DemoLead {
  business: string;
  contact: string;
  city: string;
  email: string;
  phone: string;
  website: string;
  rating: number;
  reviews: number;
  status: Status;
  source: string;
  plan?: PlanKey;
  amountCents?: number;
  paid?: boolean;
  mgmtCents?: number;
  payDate?: string;
}

const NOTE = "DEMO DATA — invented. Remove with `pnpm db:wipe-demo`.";

const DEMO: DemoLead[] = [
  {
    business: "Sample: Aqua Test Pools",
    contact: "Pat Demo",
    city: "Phoenix",
    email: "pat@aquatest.test",
    phone: "602-555-0100",
    website: "aquatest.test",
    rating: 4.6,
    reviews: 62,
    status: "new",
    source: "web",
  },
  {
    business: "Sample: Blue Wave Test",
    contact: "Dana Demo",
    city: "Scottsdale",
    email: "dana@bluewavetest.test",
    phone: "480-555-0200",
    website: "bluewavetest.test",
    rating: 4.4,
    reviews: 54,
    status: "checked",
    source: "Google Maps",
  },
  {
    business: "Sample: Cactus Test Pool",
    contact: "Rosa Demo",
    city: "Tempe",
    email: "rosa@cactustest.test",
    phone: "480-555-0300",
    website: "cactustest.test",
    rating: 4.8,
    reviews: 110,
    status: "contacted",
    source: "partner",
  },
  {
    business: "Sample: Desert Test Service",
    contact: "Tom Demo",
    city: "Mesa",
    email: "tom@deserttest.test",
    phone: "480-555-0400",
    website: "deserttest.test",
    rating: 4.2,
    reviews: 41,
    status: "call",
    source: "Google Maps",
  },
  {
    business: "Sample: Saguaro Test Pool",
    contact: "Linda Demo",
    city: "Chandler",
    email: "linda@saguarotest.test",
    phone: "480-555-0500",
    website: "saguarotest.test",
    rating: 4.7,
    reviews: 88,
    status: "won",
    source: "web",
    plan: "launch",
    amountCents: 24_900,
    paid: true,
    payDate: "2026-12-15",
  },
  {
    business: "Sample: Copper Test Co",
    contact: "Mike Demo",
    city: "Gilbert",
    email: "mike@coppertest.test",
    phone: "480-555-0600",
    website: "coppertest.test",
    rating: 4.5,
    reviews: 73,
    status: "won",
    source: "partner",
    plan: "fixwatch",
    amountCents: 54_900,
    paid: true,
    mgmtCents: 14_900,
    payDate: "2026-12-10",
  },
  {
    business: "Sample: Sonoran Test Care",
    contact: "Rosa Demo2",
    city: "Glendale",
    email: "rosa2@sonorantest.test",
    phone: "623-555-0700",
    website: "sonorantest.test",
    rating: 4.1,
    reviews: 38,
    status: "lost",
    source: "Google Maps",
  },
];

/** 10 questions x 4 tools x 3 runs. `named(q, tool)` says how many of the 3 runs named the business. */
function grid(business: string, named: (q: number, tool: string) => number): CheckInput["results"] {
  const out: CheckInput["results"] = [];
  for (let q = 1; q <= 10; q++) {
    for (const tool of TOOLS) {
      const n = named(q, tool);
      out.push({
        q,
        tool,
        runs: 3,
        named: n,
        who: n >= 3 ? business : "Competitor A, Competitor B",
        sources: null,
      });
    }
  }
  return out;
}

const TASKS_DONE: Partial<Record<Status, number>> = {
  won: 13,
  call: 8,
  contacted: 5,
  checked: 3,
  new: 1,
  lost: 1,
};

export interface SeedResult {
  leads: number;
  checks: number;
}

/** Wipes previous demo rows first, so it is safe to run repeatedly. */
export async function seedDemo(db: Db, at: number): Promise<SeedResult> {
  await wipeDemo(db);
  let checkCount = 0;
  for (const d of DEMO) {
    const lead = await createLead(
      db,
      {
        ...adminLeadCreateSchema.parse({
          business: d.business,
          contact: d.contact,
          email: d.email,
          phone: d.phone,
          website: d.website,
          city: d.city,
          rating: d.rating,
          reviews: d.reviews,
          notes: NOTE,
          source: d.source,
        }),
        status: d.status,
        plan: d.plan ?? null,
        amountCents: d.amountCents ?? 0,
        paid: d.paid ?? false,
        mgmtCents: d.mgmtCents ?? 0,
        payDate: d.payDate ?? null,
        isDemo: true,
      },
      at,
    );

    const baselineDate = toIsoDate(at);
    if (d.status !== "new" && d.status !== "lost") {
      const base = checkInputSchema.parse({
        kind: "baseline",
        date: baselineDate,
        gbp: 14,
        revs: 9,
        listings: 6,
        website: 8,
        notes: "DEMO baseline check.",
        results: grid(d.business, (q, t) =>
          d.status === "won" && q % 4 === 0 && t === "chatgpt" ? 3 : 0,
        ),
      });
      await addCheck(db, lead.id, base, at);
      checkCount++;
      if (d.status === "won") {
        const day14 = checkInputSchema.parse({
          kind: "day14",
          date: addDays(baselineDate, 14),
          gbp: 18,
          revs: 11,
          listings: 9,
          website: 12,
          notes: "DEMO day 14 re-check.",
          results: grid(d.business, (q) => (q % 2 === 0 ? 3 : 0)),
        });
        await addCheck(db, lead.id, day14, at);
        checkCount++;
      }
    }

    const doneCount = TASKS_DONE[d.status] ?? 1;
    for (const key of TASK_KEYS.slice(0, doneCount)) await setTask(db, lead.id, key, true, at);

    if (d.status === "won" || d.status === "contacted") {
      await publishReport(
        db,
        lead.id,
        reportInputSchema.parse({
          summary: `DEMO REPORT (invented data). We asked ChatGPT, Google AI, Gemini and Perplexity 10 pool-customer questions about ${d.city}. ${d.business} was named in some of the 120 runs.`,
          gaps: [
            "Google profile lists only 2 services — list all of them one by one",
            "No FAQ on the website answering the real customer questions",
            `The business is named in few AI answers for ${d.city}`,
          ],
          next: `Day 14 re-check on ${addDays(baselineDate, 14)}.`,
        }),
        at,
      );
    }
  }
  return { leads: DEMO.length, checks: checkCount };
}

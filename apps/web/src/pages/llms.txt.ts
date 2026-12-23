import { getCollection } from "astro:content";
import { PLANS, PRODUCT_NAME, QUESTION_COUNT, RUNS_PER_CELL, TOOLS } from "@named-local/core";
import { dollars, monthly } from "../lib/money";
import { abs } from "../lib/seo";

/** Generated from the same content and constants as the pages, so it cannot drift. */
export async function GET() {
  const guides = (await getCollection("guides")).sort((a, b) => a.data.order - b.data.order);
  const body = `# ${PRODUCT_NAME}

> ${PRODUCT_NAME} is a one-person service for US local service businesses. It checks whether AI tools (ChatGPT, Google AI, Gemini, Perplexity) name a business when a customer asks for a local provider, fixes the information those tools read, and checks again on day 14 and day 30.

## What it does
- Free AI check: 5 customer questions across ChatGPT, Google AI and Gemini, screenshots sent to the owner within 1 business day.
- ${PLANS.fix.label}: ${dollars(PLANS.fix.priceCents)} once per location (launch price ${dollars(PLANS.launch.priceCents)} for the first 5). Full check of ${QUESTION_COUNT} questions x ${TOOLS.length} AI tools x ${RUNS_PER_CELL} runs, a score out of 100, Google Business Profile cleanup, matching listings, website text and FAQ, schema and crawler access, review requests, ChatGPT Business Hub claim, day 14 and day 30 re-checks.
- ${PLANS.fixwatch.label}: ${dollars(PLANS.fixwatch.priceCents)} once, then ${monthly("fixwatch")}.

## What it does not do
- It does not control AI answers and does not guarantee any mention, ranking or number of customers.
- It does not buy or fake reviews, manage ads, or build a new website from scratch.

## Pages
- [Home](${abs("/")})
- [About](${abs("/about/")})
- [How we check](${abs("/how-we-check/")}): the method and our own results
- [Guides](${abs("/guides/")})
${guides.map((g) => `- [${g.data.title}](${abs(`/guides/${g.id}/`)}): ${g.data.description}`).join("\n")}
- [Privacy](${abs("/privacy/")})
- [Terms](${abs("/terms/")})
- [Refunds](${abs("/refund/")})
- [Cookies](${abs("/cookies/")})

## Contact
Use the form on the home page: ${abs("/#start")}. Replies within 1 business day.
`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
}

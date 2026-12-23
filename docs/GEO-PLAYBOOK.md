# GEO / AEO / AI SEO playbook

GEO (generative engine optimization), AEO (answer engine optimization), AIO/LLMO and AISO are different names for one job: be the source an AI answer names and cites. Researched 2026-12-23. Evidence quality is stated for every technique, because most of what is written on this topic comes from vendors selling it.

## What the evidence says (read this first)
- Few techniques have solid proof. The famous "+40% citations" result (Princeton/IIT Delhi, 2024: add quotations, statistics, cited sources) was **much smaller in later replications**. Do not quote 40% to anyone.
- A large later study (252,000 trials across six models) found the biggest drivers of being cited are **topical relevance and position of the answer in the page**, and that **explicit prices and a recent date** help consistently. Formatting-only tweaks had little effect.
- A study of 18,012 ChatGPT citations found 44% pointed to the **first 30% of the page**. Put the answer first.
- Most-cited sources across engines are third-party: Reddit, YouTube, LinkedIn, Wikipedia, major publishers. For local businesses, Google Business Profile, reviews and directories drive the answer. **Being talked about elsewhere matters more than anything on our own site.**
- `llms.txt` is **not used by Google** and almost no AI crawler requests it (one study: 97% of files got zero requests). We keep ours because it is free, and we do not count it as a ranking lever.
- FAQ and other schema: no good causal proof that it raises AI citations, and Google says no special markup is needed. It still helps machines read who we are, so we keep it accurate, but we do not expect it to move results.

Sources: [Search Engine Land on GEO replication](https://searchengineland.com/original-geo-tactics-smaller-ai-visibility-gains-new-study-503843), [What Gets Cited (arXiv)](https://arxiv.org/abs/2605.25517), [llms.txt evidence, Optimizely](https://www.optimizely.com/field-notes/articles/does-llms-txt-work), [AEO overview, AirOps](https://www.airops.com/blog/aeo-answer-engine-optimization), [Contently citation sources](https://contently.com/2026/04/29/top-sources-llms-cite/).

## Techniques, ranked by evidence and value to us

### A. On our own pages (we control)
| # | Technique | Evidence | Status |
|---|---|---|---|
| 1 | **Answer first.** Direct answer in the first 2 sentences, self-contained, 40 to 60 words | Strong (position effect) | Guides already open with "The short answer". Apply to every new page and the home page |
| 2 | **Visible dates and "updated"**, refreshed on a schedule | Moderate (recency helps) | Done on guides; refresh each quarter |
| 3 | **Explicit facts: price, what is included, where, who** | Moderate (price info helps) | Done (prices, scope, refund, location). Keep in sync with `OFFER.md` |
| 4 | **Original numbers with sources**, our own dated data | Moderate; also the best link magnet | Not started; Phase 1 baseline and data pieces |
| 5 | **Question-style headings**, short paragraphs, lists/tables | Weak alone, useful for readers | Mostly in place |
| 6 | **Named author and entity signals** (Person, Organization, About, sameAs) | Moderate (trust cues) | Done; `profiles` list waits on the accounts |
| 7 | **Crawler access**: robots.txt names the AI crawlers; CDN does not block them | Strong (a block means zero chance) | Done in code. Owner checks Cloudflare "AI Crawl Control" is not blocking |
| 8 | **Fast, indexable HTML** (no content behind scripts) | Strong | Lighthouse SEO 100; speed on home page to improve |
| 9 | Schema (Organization, Person, Service, Article, FAQ) kept accurate | Weak for citations, useful for clarity | Done |
| 10 | `llms.txt` | Very weak | Exists; no more effort |

### B. Off our site (this is where most of the gain is)
| # | Technique | Why |
|---|---|---|
| 11 | **Same facts everywhere.** One approved description, name, URL and email on every profile (`docs/ENTITY-FACTS.md`) | AI tools lose confidence when sources disagree |
| 12 | **LinkedIn** (owner and company page), regular posts from real findings | LinkedIn is a top-3 cited source |
| 13 | **YouTube**: short screen recordings of the check with captions and transcripts | YouTube is the leading source in Google AI Overviews and strong in others |
| 14 | **Reddit and forums**: helpful, non-promotional answers in trade and local-marketing communities | Reddit is the most-cited domain across engines. Follow each community's rules; no hidden self-promotion |
| 15 | **Third-party mentions**: data pieces pitched to trade publications, newsletters, podcasts, associations | Independent pages naming us is the strongest signal |
| 16 | **Directories and "best of" lists** where they are real and relevant | Lists are often what AI answers are built from |
| 17 | **Claim the ChatGPT Business Hub profile**, check what it shows | Direct source for ChatGPT business answers |
| 18 | Wikipedia | Not realistic: we are not notable yet, and self-written pages get deleted. Do not attempt |

### C. For clients (what the paid Fix does for them)
Google Business Profile completeness and categories, consistent name/address/phone across 6+ listings, review volume and recency with owner replies, answer-first service pages and FAQ on their site, LocalBusiness schema, crawler access, a ChatGPT Business Hub claim, and a re-check. These match what independent sources list as the drivers of local AI recommendations.

## How we measure (no guessing)
1. **Prompt set.** 10 questions per trade (the same ones the Fix uses), repeated 3 times on each of ChatGPT, Gemini, Perplexity and Google AI, monthly. Record named / not named, position, who else is named, screenshot. Answers vary run to run, so we report a rate ("named in 4 of 36"), never a single answer.
2. **AI referrals.** Cloudflare Web Analytics shows referrers; look for chatgpt.com, perplexity.ai, gemini.google.com, copilot.microsoft.com, claude.ai.
3. **AI crawler visits.** Cloudflare dashboard (AI Crawl Control / bots) shows which AI crawlers fetch pages. If they never visit, fix access before writing more.
4. **Search Console** for Google impressions and queries; **Bing Webmaster Tools** because Bing feeds Copilot and some ChatGPT retrieval.
5. Log everything in `docs/SEO-SCORECARD.md` with dates.

## What we will not do
- Stuff keywords, hide text for bots, or generate piles of near-duplicate pages. Keyword stuffing lowered visibility in the original study, and thin pages hurt trust.
- Pay for fake reviews, fake mentions, or planted forum posts.
- Claim a ranking or an AI mention we cannot show with a dated screenshot.

## Order of work
1. Done in code: robots.txt AI crawlers, author byline, owner and organization schema, analytics.
2. Owner: verify Search Console and Bing, check Cloudflare AI Crawl Control, create profiles using `ENTITY-FACTS.md`, claim ChatGPT Business Hub.
3. Claude: baseline check on our own site (Phase 1), then publish "How we check" and the first data piece.
4. Both: monthly scorecard; refresh guides quarterly.

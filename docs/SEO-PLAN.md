# SEO and AI visibility plan for whenaiasks.com

Written 2026-12-23. Goal: whenaiasks.com passes its own check first. We only sell the Fix after the site itself is found by search, named by AI tools, and able to show the before and after numbers.

Companion docs: [GEO-PLAYBOOK.md](GEO-PLAYBOOK.md) (AI-search techniques ranked by evidence) and [ENTITY-FACTS.md](ENTITY-FACTS.md) (the one approved description for every profile).

## 1. Where we are (audited live, 2026-12-23)

**Already good (do not redo)**
- robots.txt allows everyone; GPTBot, OAI-SearchBot, PerplexityBot, ClaudeBot and Googlebot all get HTTP 200. Sitemap (12 URLs), `llms.txt` and RSS exist.
- Home page has a unique title, description, canonical, Open Graph tags, and Organization, Service and FAQPage JSON-LD.
- Claims on the site now cite sources; legal pages exist.

**Gaps found**
| # | Gap | Why it matters |
|---|---|---|
| 1 | No evidence the domain is indexed: searching for the brand and the domain returns nothing from the site | Nothing else works until Google and Bing know the site |
| 2 | `http://` and `www.` both answer 200 instead of redirecting to `https://whenaiasks.com` | Duplicate versions split signals |
| 3 | Only 12 URLs; the product covers 5 trades (pool, plumbing, roofing, HVAC, dental) and any other local service, but all 5 guides are about pool companies | Content does not match the service-agnostic positioning; plumbers, roofers, HVAC and dental owners find nothing for them |
| 4 | No named entity outside the site (no LinkedIn, Crunchbase, directories, sameAs links) | AI tools trust what several independent sources say |
| 5 | No backlinks (new domain) | Biggest ranking and citation factor |
| 6 | No measurement: Search Console, Bing Webmaster Tools and an AI mention log are not set up | Can't prove anything |
| 7 | No published proof from our own site | The promise is unproven |
| 8 | Cloudflare analytics script blocked by our content security policy | Console error; fix or remove |
| 9 | Alt text: 2 home page images need a check | Accessibility and image search |

## 2. Principles
1. Prove it on ourselves first, with real numbers, before selling the same thing.
2. Never invent results, rankings or testimonials. Every figure has a source or our own dated screenshots.
3. Honest timeline: a new domain with no links usually takes 3 to 6 months to rank for anything competitive. We measure leading indicators, not promises.
4. AI tools mostly repeat what several trusted pages say. So the job is not only our site; it is getting the same facts about us on other places.

## 3. Phases

### Phase 0: Foundation (days 1 to 7). Owner + Claude
Owner (needs your accounts)
- [ ] Verify the domain in Google Search Console and Bing Webmaster Tools (DNS method); submit `sitemap-index.xml`.
- [ ] Turn on IndexNow via Bing Webmaster so new pages are pushed.
- [ ] Cloudflare: "Always Use HTTPS" on, and a 301 from `www` to the apex.
- [ ] Claim the business in ChatGPT Business Hub (free at launch). We tell clients to do it, so we do it first.
- [ ] Create consistent profiles with the same name, one-line description, URL and email: LinkedIn (personal and company page), X, GitHub, Crunchbase, Product Hunt page (draft only).
- [ ] A Google Business Profile needs a real storefront or service area in a place you serve. Ethiopia-based and serving the US, we likely do not qualify. Do not fake an address. Skip it and say so.

Claude (code, committed after your approval)
- [ ] Add `sameAs` links, a `Person` for the owner, `founder`, `areaServed` and `contactPoint` to the schema.
- [ ] Fix or remove the blocked Cloudflare analytics script.
- [ ] Alt text pass; Lighthouse run for speed, accessibility and SEO; fix anything under 90.
- [ ] Add `lastmod` to the sitemap and visible "Updated" dates on guides.
- [ ] Add an About section with real owner details (who, where, why) and what we test.

Done when: Search Console shows the sitemap as read, with the home page and guides inspected as "indexed" or queued.

### Phase 1: Dogfood. Run our own check on ourselves (weeks 1 to 3)
This is the credibility asset.
- [ ] Define 10 customer questions about *our* service (for example "who checks whether ChatGPT recommends my plumbing business?", "AI visibility service for local businesses") plus a few brand queries ("WhenAIAsks").
- [ ] Run them: 4 tools × 3 runs, same method as the paid Fix. Store screenshots and the date. This is the **baseline** (expected to be near zero).
- [ ] Publish the method as a page, "How we check", with the questions and the date. Transparent method is a citation magnet and answers the trust question.
- [ ] Re-run on day 14 and day 30 and publish the before/after, whatever it shows. Honest results, including no change, are stronger than hidden ones.
- Tools: our own admin has the assisted check; use it and keep the exports.

### Phase 2: Content that earns citations (weeks 2 to 12)
WhenAIAsks is service-agnostic, so the content is too. Structure: one **method hub** that applies to every trade, plus one **section per trade** with the same set of guides, so nothing is pool-only.
- [ ] Keep the 5 pool guides as the first trade section, and clone the set for plumbing, roofing, HVAC and dental (each rewritten with that trade's questions, directories and sources; never a find-and-replace).
- [ ] Add trade landing pages under `/trades/<trade>/` that link to that trade's guides and the free check, and list them in the sitemap and `llms.txt`.
- [ ] A general section for any other local service ("AI visibility for local service businesses") so unlisted trades land somewhere.
- [ ] **Original data pieces** (the best link and AI-citation material): "We asked ChatGPT, Gemini and Perplexity who the best [trade] in [city] is. Here is who they named and why." Use real runs, dated, with screenshots and a method note. No business named negatively; describe patterns. Rotate across trades so each trade gets one, and add a cross-trade summary ("which trades AI names least").
- [ ] Answer-first pages for the exact questions owners type: "does ChatGPT recommend my business", "how to get my business named by ChatGPT", "how to claim your business in ChatGPT", "AI search vs Google Maps for contractors". Each: a direct answer in the first 2 sentences, a short numbered process, a sourced figure, an FAQ, a visible author and date.
- [ ] One free tool or checklist (a 10-question DIY check sheet) as a lead magnet and link target.
- [ ] Internal links: every guide links to the free check and to two sibling guides.
- Cadence: 1 strong page per week beats 5 thin pages. Stop at what we can source honestly.

### Phase 3: Authority and third-party mentions (weeks 3 to 16)
AI tools pick up businesses named on several independent pages.
- [ ] Submit to reputable AI-tool and startup directories (Product Hunt, BetaList-type lists, relevant "AI for local business" directories). Same name, description and URL everywhere.
- [ ] Share the data pieces in honest communities where owners and marketers are (local-SEO forums, relevant subreddits, LinkedIn). Contribute first, link second, follow each community's rules.
- [ ] Pitch journalists and newsletters with the original data (Connectively/Qwoted-type services for expert quotes).
- [ ] Trade associations and local business groups in the chosen wedge: offer a free talk or a free check for members.
- [ ] Guest posts only on real publications with real readers. No paid link schemes; they risk a penalty.
- [ ] Every client who agrees in writing gives a short review plus a before/after, published with their permission.

### Phase 4: Measure and iterate (monthly, from week 4)
Monthly scorecard in `docs/SEO-SCORECARD.md` (to create):
| Metric | Source | Target by month 3 | Target by month 6 |
|---|---|---|---|
| Pages indexed | Search Console | 12+ | 25+ |
| Impressions / clicks | Search Console | any growth | steady weekly growth |
| Branded searches ("WhenAIAsks") | Search Console | > 0 | growing |
| Referring domains | Bing WMT / free backlink checker | 5 | 20 |
| AI mention share on our 10 questions | our own check, 4 tools × 3 runs | first non-zero mention | named in a measurable share |
| Free-check requests from organic | admin lead source | 1 to 3 | 5 to 10 |
| Core Web Vitals / Lighthouse | Lighthouse | all green | all green |

Targets are goals, not promises. If a metric stalls for 6 weeks, change the tactic, not the number.

## 4. Risks and rules
- A brand-new domain, a one-person business and a crowded topic mean slow progress. Plan for months.
- Do not buy links, fake reviews, or AI-generated filler pages. Google can demote the site; it would also destroy the credibility we are selling.
- Do not say "#1" or "ranked" anywhere until Search Console or a dated screenshot shows it.
- Keep every claim sourced (`docs/business/CLAIMS.md`). Re-verify when figures update.
- Keep `/report/` and `/lp/` out of the index (already done).

## 5. Defaults chosen (change any of them by saying so)
1. **Trade order for guide sets:** pool (done), then plumbing, roofing, HVAC, dental, then a general "any local service" set. Same order as the form.
2. **Starting city for the first data piece:** Phoenix (the market notes already exist in `docs/business/files/09-phoenix-demand.md`). The site itself stays city-neutral; cities appear only in data pieces.
3. **Identity:** real name, LinkedIn and photo on About. Named people are cited far more than anonymous sites.
4. **Time:** about 5 hours a week from the owner for accounts, profiles and outreach; Claude does the building and drafting.

## 5a. Keyword targets and how to test them
The test is: search a keyword *without our name* and see whether we appear in the top 3. That is the right test. We start with the keywords we can win soonest, to build the authority that Tier C needs, and we pursue Tier C from the first week.

| Tier | Example searches | Chance of top 3 | When to expect it |
|---|---|---|---|
| A. Very specific questions | "does ChatGPT recommend my plumbing business", "how to claim your business in ChatGPT", "why doesn't ChatGPT mention my roofing company" | Realistic: few sites answer these well | months 2 to 4 |
| B. Service + audience | "AI visibility check for local service businesses", "AI search audit for plumbers" | Possible with strong pages and a few links | months 3 to 6 |
| C. Broad (the long game) | "AI visibility", "AI SEO", "GEO for local business", "AI search for contractors" | Hard, not impossible. Realistic window 12 to 24 months | months 12 to 24, built on A and B |

**How we go after Tier C (we do not skip it)**
Broad terms are won by topical authority: being the site that covers the whole subject best, and being cited by others for it. We build it in layers, and every Tier A and B page feeds it.
1. **Topic clusters.** One pillar page per broad term (for example "AI visibility for local businesses: the complete guide") that links to every specific guide, per trade, per question. The pillar gets the links; the cluster proves depth.
2. **Original data that others must cite.** Dated, repeatable studies across trades and cities (which trades AI names least; what the named businesses have in common). Outlets link to data, not opinions. This is the single biggest lever for broad terms.
3. **Digital PR.** Pitch each data piece to trade publications, local-marketing newsletters and journalists. One mention in a respected outlet is worth more than dozens of directory links.
4. **Brand demand.** Searches for "WhenAIAsks" and for the owner's name rise when people see the data, talks and posts. Google reads that as authority.
5. **Everywhere presence.** Each platform below is a separate way to be found and cited, not a vanity profile.
6. **Refresh.** Re-run and re-date every study and guide each quarter. Freshness and accuracy beat volume.

**Where we publish (visibility everywhere)**
| Surface | What we do |
|---|---|
| Google and Bing | Sitemap, Search Console, Bing Webmaster, IndexNow, schema |
| AI answers (ChatGPT, Gemini, Perplexity, Google AI Overviews, Copilot, Claude) | Answer-first pages, `llms.txt`, third-party mentions, ChatGPT Business Hub claim, crawler access |
| YouTube | Short explainers and screen recordings of our own check, with transcripts; YouTube is a major source for AI answers |
| LinkedIn | Owner profile and company page; weekly post from real findings |
| Reddit and forums | Useful, non-promotional answers in trade and local-SEO communities; follow each rule |
| Quora and Medium/Substack | Repurpose guides with a link back, never a copy-paste |
| X and short video | Clips of AI answers naming or missing businesses (with permission or generic) |
| Podcasts, newsletters, associations | Guest spots and free talks for owners |
| Directories and review sites | Consistent name, description and URL |
| Image search and Maps-style results | Original diagrams and screenshots with alt text |

Rules:
- Each target phrase gets one page that answers it in the first two sentences, with the phrase in the title, the headline and the URL.
- We validate real search demand with Search Console data once it exists (what people actually type), and drop phrases nobody searches.
- We do not promise a position for any phrase on the site or to clients.

**Your test protocol (so results are comparable)**
1. Use a private/incognito window, logged out, with a US location or a US VPN if you are testing for US customers.
2. Search the exact phrase; check the first two pages and the AI answer box; note the date.
3. Record: phrase, tool (Google, Bing, ChatGPT, Gemini, Perplexity), whether we appear, our position or "mentioned/not mentioned", and who appears instead. Keep a screenshot.
4. Repeat monthly with the same phrases. Do not judge on one day; results vary by place, device and time.
5. Searches that include our name are a different test (brand search). Count them separately.

## 5b. First live test, 2026-12-23 (day of launch)
Run with a web search tool (not Google's own results page, so confirm by hand in a private window). Site was deployed the same day.
| Search | Result |
|---|---|
| "WhenAIAsks" | Not found; results were unrelated (iAsk.ai, Wikipedia pages). Site not indexed yet. |
| "does ChatGPT recommend my plumbing business" | Not found. At least 9 vendor pages already answer it (pushleads, chatclick, pantora, aimention, mentioned-on, thepromptinsider, getvisus, competitorgap, recommendedpro). |
| "how to claim your business in ChatGPT Business Hub" | Not found. OpenAI's own help article ranks first, followed by 9 agency guides and Forbes. |
| "AI visibility check for local service businesses free" | Not found. BrightLocal, Lighthouse Local, 6Signal, Workbench SEO, Lead Local SEO, More Jobs Local, Pulse, Cheers all compete. |
| "why doesn't ChatGPT mention my pool company" | Not found. 9 general "why ChatGPT doesn't mention my company" pages; none pool-specific. |
| "AI visibility for local businesses" | Not found. BrightLocal, Localogy, Lighthouse Local, and many vendor guides. |

**What this changes**
- The market is crowded with vendors. My earlier estimate that Tier A questions were "few sites answer these" was wrong for the plumbing question. Treat Tier A as competitive too.
- The "pool company" phrasing has no dedicated page, which is an opening: trade-specific and city-specific phrases are where we can win first.
- We cannot out-rank BrightLocal or OpenAI on their own topics soon. We win by being specific (trade + city + a named question), by publishing original dated data nobody else has, and by being the only one that shows real before/after screenshots.
- Next test: repeat this list at day 14, day 30, then monthly.

## 6. First 10 actions (in order)
1. Verify Search Console and Bing Webmaster; submit the sitemap. (owner)
2. Cloudflare: HTTPS redirect and www redirect. (owner)
3. Merge and deploy the pending site changes. (Claude, on your go)
4. Schema upgrade, sameAs, Person, analytics fix, alt text, Lighthouse fixes. (Claude)
5. Create LinkedIn, X, GitHub, Crunchbase profiles with identical wording. (owner)
6. Claim the ChatGPT Business Hub profile. (owner)
7. Run the baseline check on ourselves and save screenshots. (Claude + owner)
8. Publish "How we check" with the method and baseline date. (Claude)
9. Publish the method hub and the first data piece, then the guide set for the next trade. (Claude drafts, owner checks)
10. Submit to the first five directories and share the data piece. (owner)

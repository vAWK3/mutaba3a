# MUT-2248 research

epic-ops planner, 2026-12-18. Detail: `research-aeo-geo.md` (crawlers, structured data, llms.txt, AI referrals, competitors, Arabic/Hebrew; every line sourced, V = verified on the live page) and `places-facts-pass1.md` (the 14 places; mostly unverified).

## Usage today (PostHog 304889, last 60 days, raw SQL, test traffic not removed)

- Landing page views: about 257. Referrers: direct 235, www.google.com 13, the Google app 2, mtb3a.com 6, brmajiyat.com 1. No AI assistant referrer at all.
- `landing_cta_clicked`: 10. `pricing_viewed`: 5. No tools, features or blog exist in production yet (built on `feature/mut-2020-site-tools`, unmerged).
- No sign-up attribution: the analytics clients keep no person profiles (`person_profiles: never`); `partner_signup_attributed` is the only sign-up event and it covers partner links only.
- So there is no baseline to optimise; v1 is about being readable, correct and measurable.

## The person's life

A freelancer or small-firm owner in Sakhnin, Umm al-Fahm, Nazareth or Beit Hanina: Arabic at home, Hebrew on forms and with the Tax Authority, English in apps. Searches on a phone in a mix: «فاتورة ضريبية», «عوسيك مورشيه», «معام», שוטף+60, often in Hebrew transliteration (research-aeo-geo §6). Increasingly asks an assistant instead. Today the answers come from Hebrew vendor blogs (Green Invoice, iCount, Invoice4U: hundreds of posts each), WhatsApp groups and their accountant. Local questions ("which tax office handles me", "where is the National Insurance branch") are answered by gov.il's office finder, which is hard to use and was even broken in July 2026 (places pass 1, secondary source).

## Similar sites (research-aeo-geo §5, verified by curl and sitemaps today)

| Site | What it does for this job | Steal | Avoid |
|---|---|---|---|
| Green Invoice / Morning | 5 calculators (incl. שוטף, net), ~440 guides/posts, llms.txt | Calculators as the entry, guides linked from them | Hebrew-only; volume over depth |
| iCount | VAT calculator, 212 posts, llms.txt | VAT calculator with the rate and date | Generic business posts |
| Invoice4U | calculators, 412 posts, 133 "why us" partner pages | – | Mass near-identical pages (doorway-adjacent) |
| Sumit | audience pages (/foryou/freelancer) | An audience page with real content | AggregateRating without visible reviews |
| Hashavshevet | robots.txt names AI bots explicitly | Explicit AI bot lines | – |
| EZcount, Rivhit | calculators as posts, knowledge base | – | Tools buried as blog posts |

None has Arabic pages, per-city pages or an Arabic answer set. The Arabic space for Arab citizens of Israel has no Israeli-vendor competitor (research-aeo-geo §5, medium confidence for "no Arabic competitor at all").

## What the vendors say (high confidence, official pages)

- Google: AI Overviews / AI Mode use normal indexing; "structured data isn't required"; no special files needed; original helpful content.
- Bing: depth, headings, tables, FAQ sections, evidence and sources, freshness, IndexNow; AI Performance report in Bing Webmaster Tools (citations, no clicks).
- OpenAI / Perplexity / Anthropic: allow OAI-SearchBot, PerplexityBot, Claude-SearchBot (and their IPs in any WAF); training bots (GPTBot, ClaudeBot, Google-Extended, Applebot-Extended) don't affect citation.
- FAQ rich results: gone from Google since 7 May 2026; HowTo gone earlier. SoftwareApplication rich result needs real ratings or reviews; the markup still describes the entity.
- Doorways: Google names "pages targeted at specific regions or cities that funnel users to one page" as doorway abuse.
- llms.txt: no vendor says it reads it for ranking; cheap, useful for agents (MUT-2019 already built).
- Measurement: Search Console "Generative AI performance" (impressions only, worldwide since 2026-08-31); Bing AI Performance; ChatGPT appends `utm_source=chatgpt.com`; AI Overview clicks look like Google organic.

## Places (pass 1)

Authorities and populations come via Wikipedia (citing CBS); National Insurance main branches are verified on btl.gov.il for Jerusalem (incl. a Jerusalem North / East Jerusalem branch), Haifa, Nazareth and Tel Aviv-Yafo; the assessing and VAT office for each town could not be verified (gov.il finder blocked to the agent). Sensitivities: East Jerusalem wording (say "in the Jerusalem municipality", no political labels), merged authorities (Tarshiha → Ma'alot-Tarshiha, Musmus → Ma'ale Iron, Jaffa → Tel Aviv-Yafo), no "Arab-majority" or "mixed city" without a source, both Arabic and Hebrew names shown.

**Conclusion:** the honest local value is a lookup of verified offices and authority pages, not a page per town. A browser pass on gov.il must verify every row before anything is published.

## Steal / avoid

1. Steal: the calculator as the entry, with the rate and its date (iCount, Green Invoice).
2. Steal: explicit AI bot lines in robots.txt (Hashavshevet).
3. Steal: visible Q&A with a dated source (Bing guidance).
4. Avoid: per-city near-identical pages (Google's doorway definition; Invoice4U's mass pages).
5. Avoid: rating markup without visible real reviews (Sumit).
6. Avoid: Hebrew-first content volume race; Arabic is the open field, Hebrew follows for the same answers.

## Decisions taken from this (technical, planner)

- FAQPage JSON-LD: emitted only over the visible answer blocks, generated from the same data (cheap; Bing/Copilot read schema generally). No Google rich result is expected. HowTo: not emitted (retired). SoftwareApplication: emitted without ratings, `offers` only for a price shown on the page. Recorded as ADR-660 (amends the MUT-693 rule in `jsonLd.ts`).
- robots.txt: explicit allow lines for search, user-fetch and training bots (training pending Basel, recommended allow).
- hreflang stays language-only (`ar` x-default, `he`, `en`): the content is Israel-specific in every language, and `ar-IL` would add nothing Google documents.
- No IP or Accept-Language redirects (already true, ADR-377).

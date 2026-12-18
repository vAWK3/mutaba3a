# MUT-2248 Shape: the website as the answer (tools, SEO, AI-ready, places), then the funnel

epic-ops planner, 2026-12-18. Brief: Basel's comment of 2026-12-18 on MUT-2248. Builds on MUT-2019 (llms.txt, In Review), MUT-2020/2021/2022 (tools, feature pages, blog: built on `feature/mut-2020-site-tools` 37016c07f, unmerged, no QA yet), MUT-2023 (topic plan), MUT-2247 (accountant meeting, Mon 21 / Tue 22 Dec).

## Problem

People who could use MTB3A ask Google, and more and more ask ChatGPT, Gemini, Perplexity or Claude, things like "how do I work out VAT", «متى يُدفع جاري+60», "which tax office handles my file in Sakhnin", "invoicing app in Arabic". Today mtb3a.com answers almost none of it: 60 days of landing traffic is about 257 page views, about 13 from Google search and none from an AI assistant (PostHog 304889, raw count, test traffic not removed). There is no tools hub on the home page, no direct-answer blocks an assistant can lift, the structured data is limited to Organization/WebSite/Article (ADR-377 / MUT-693 rule), there is no Bing Webmaster or Search Console report on AI traffic, and nothing ties a visit to a download or a sign-up. Before any campaign, the site needs a backbone that search engines and assistants can read, trust and quote, in Arabic first, then Hebrew and English.

## Who it's for

1. A freelancer or small-firm owner in an Arab town or a mixed city (the places Basel named: Jerusalem incl. Beit Hanina and Shuafat, Haifa, Nazareth, Akko, Jish, Jaffa, Sakhnin, Umm al-Fahm, Musmus, Arraba, Deir al-Asad, Tarshiha), on a phone, searching in Arabic or Hebrew, often mid-job.
2. The same person asking an AI assistant instead of searching.
3. Their accountant, who checks what the site says before recommending it.
4. Basel, who needs to see which page, language and source brings real users.

## Jobs

1. When I need a quick number (VAT, a due date), I want a free tool that answers in my language, so I can carry on with the job.
2. When I have a question about invoices, VAT or my tax office, I want a short, correct answer with its source, so I trust it.
3. When an AI assistant answers me, I want it to quote a page that is correct and current, so the answer is right (and the page is ours).
4. When I live in one of these towns, I want the facts that are actually local (my tax and VAT office, my National Insurance branch, my council's business-licence page) in one place, so I don't hunt gov.il.
5. When a tool or answer helped, I want one quiet way to get the app on my phone (or the web on a desktop).
6. As Basel, when someone signs up from the site, I want to know which page, language and source brought them, without cookies or forms.

## Success and how we see it

- Search: indexed URLs = sitemap URLs (Search Console + Bing Webmaster); impressions and non-brand clicks per language; the MUT-693 target queries plus the new answer queries.
- AI: visits whose referrer or `utm_source` is an assistant (`landing_page_viewed.ref_kind = ai`), per assistant; a monthly prompt audit (saved prompts in ar/en/he, with and without a town name), recorded as directional evidence only.
- Funnel (PostHog 304889): `landing_page_viewed` → `landing_tool_result_shown` / answer read → `landing_app_cta_seen` → `landing_store_tapped` or `landing_cta_clicked(cta=signup)` → portal `signup_completed` with `acquisition` → phone first open (Android install referrer). App Store Connect campaign (`ct`) and Play Console UTM reports for installs.
- Targets for the first 90 days after release (directional, no baseline to speak of): every sitemap URL indexed in both engines; 3x Google clicks; at least one AI-referred visit a week by day 60; 10 site-attributed sign-ups.

## v1 scope

1. **Home becomes the answer page** (pick): the tools on the home page, a direct-answer section (Q&A blocks in ar/en/he, each a 40 to 60 word answer, linked to its help page, tool or source), and the places module. Visible content first, schema second.
2. **Answers bank**: `src/content/answers/*.json`, one file per question with every language, `kind: product | tax | place`, source URL, reviewer, `lastReviewed`. Tax answers stay `draft` (not built, not in llms.txt) until the named accountant reviews them (MUT-2247).
3. **Places done honestly** (pick): one place module or page with only sourced facts per town (tax office, VAT office, National Insurance branch, local authority, its business-licence page), each fact with source and check date; a build check refuses an unsourced fact; no per-town doorway pages.
4. **Structured data amendment** (ADR-660, amends the MUT-693 rule by Basel's brief): FAQPage only over the visible answer blocks; SoftwareApplication (MobileApplication + WebApplication) with offers from the public plan catalog, VAT-exclusive, never a rating; Organization gains `areaServed` (the towns that have a verified entry), `knowsLanguage`, `sameAs` store listings; HowTo stays out (Google retired it, research.md), visible numbered steps instead.
5. **AI access**: robots.txt names the search and user-request bots explicitly and keeps them allowed; training bots allowed too (pending Basel, recommended allow); `llms-full.txt` with the answers' text; a WAF check that the Cloudflare front door (MUT-2096) does not block AI crawlers; consistent entity facts (one short description per language) in llms.txt, schema and store listings.
6. **Technical SEO pass**: hreflang (ar x-default, he, en) on the new pages; sitemap `lastmod` from content dates; prerendered HTML for every answer and place; performance budget (LCP under 2.5 s on a mid phone, tools hydrate after paint); RTL checks; an internal-link map (home → tools → answers → help → features).
7. **Measurement**: Search Console and Bing Webmaster verified (operator step in before-release.md); `ref_kind`/`ai_source` enums on `landing_page_viewed`; the PostHog funnel dashboard; the monthly prompt audit page in Confluence.
8. **Attribution to download and sign-up, cookieless**: store links carry campaign tokens; the sign-up link carries `from` + UTM into the portal's `signup_completed.acquisition`; Android first open reads the Play install referrer (mutaba3a-flutter ticket, after the mini-crm contract).
9. **Leads for Basel** (pending Basel): a lead = an account created with a site acquisition (recommended); counts and the list of site-attributed sign-ups (profile id, page, language, source; no name) in the weekly pulse and a PostHog dashboard.

## Later

Campaigns and ads (budget 0 until 2027-02-01); "send me the result" by email or WhatsApp (needs consent and storing contact data: not v1); per-town pages if a town earns real local content (a pilot customer story, a local accountant partner who agrees to be named); Wikidata entry; more towns; a Hebrew-first answers set beyond the core.

## Out of scope

Doorway pages, a page per town with swapped names, fake local presence (addresses, phone numbers, "office in Nazareth"), invented testimonials or ratings, paid links, cookie banners for marketing pixels, self-declaration forms ("what do you do?"), any AI-generated publishing without a reviewer.

## Risks

- **Doorway / scaled-content penalty** if places turn into near-identical pages: one module, sourced facts, build check, no per-town URLs in v1.
- **Wrong tax facts quoted by assistants**: tax answers held until reviewed; every answer carries `lastReviewed` and a source; the review date shows on the page.
- **Sensitive place naming** (East Jerusalem neighbourhoods, Arabic/Hebrew names): neutral official names from the authority's own pages, both names shown, no political framing.
- **Structured data that doesn't match visible text** (a manual action): schema generated from the same data as the visible block, tested.
- **AI crawlers blocked by the WAF** without anyone noticing: a gate check and a monthly log look.
- **Copy**: Arabic through arabic-copy-pass (never «شوطف», جاري), Hebrew native check, English /slopmonster.

## Open product questions (recommendation first, pending Basel)

1. **Home layout and place strategy**: the W pick (three alternatives). Recommended A.
2. **What a lead is**: a person who creates an account from a site visit (recommended); store taps are counted, not called leads. Alternative: anyone who taps a store link.
3. **Consent for attribution**: stay cookieless, no banner; attribution only from URL parameters, the stores' own campaign reports and the sign-up's own record (recommended). Alternative: a consent banner and cookies for cross-session attribution.
4. **AI training crawlers** (GPTBot, ClaudeBot, Google-Extended, CCBot): allow (recommended, the goal is to be known by assistants); alternative: allow search and user-request bots only.
5. **Leads where**: weekly pulse line + PostHog dashboard (recommended); alternative: one Epic Inbox item per sign-up.

# MUT-2248 research: SEO and AI answer engines for mtb3a.com (2026-12-18)

Legend: V = fetched from the vendor's own live page today. S = secondary source (search results, news). K = background knowledge, not re-verified today. Confidence: H/M/L.

## 1. AI answer engines: crawlers and what helps citation

| Vendor | Agent | Role | robots.txt effect | Source | Conf |
|---|---|---|---|---|---|
| OpenAI | OAI-SearchBot | ChatGPT search index | Block it and the site drops out of ChatGPT search answers (navigational links may remain). About 24 h to apply. OpenAI recommends allowing it plus its published IPs. | https://developers.openai.com/api/docs/bots (V) | H |
| OpenAI | ChatGPT-User | User-initiated fetch | robots.txt "may not apply". Does not decide search inclusion. | same (V) | H |
| OpenAI | GPTBot | Training | Disallow means no training use. No effect on search. | same (V) | H |
| OpenAI | site inclusion | "Websites can be included in results by allowing OAI-SearchBot. Placement isn't guaranteed." | | https://help.openai.com/en/articles/9237897-chatgpt-search (V) | H |
| Perplexity | PerplexityBot | Search index; "not used to crawl for AI foundation models" | Honors robots.txt. Allow it and its IP list (perplexity.ai/perplexitybot.json). | https://docs.perplexity.ai/guides/bots (V) | H |
| Perplexity | Perplexity-User | User-initiated fetch | "Generally ignores robots.txt" | same (V) | H |
| Anthropic | ClaudeBot | Training | Block = excluded from training | https://support.claude.com/en/articles/8896518 (V) | H |
| Anthropic | Claude-SearchBot | Search index; blocking "may reduce visibility" | Honors robots.txt | same (V) | H |
| Anthropic | Claude-User | Fetch when a user asks | Blocking stops user-directed retrieval | same (V) | H |
| Google | Googlebot | Search, AI Overviews, AI Mode | Always honors robots.txt | https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers (V) | H |
| Google | Google-Extended | robots.txt token only, not a separate crawler. Controls Gemini training/grounding use. Google's page does not say it affects Search or AI Overviews. | | https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers (V, thin) | M |
| Google | Preference signal | `user-agent: __usage_ai-training` planned for early 2027 | | same (V) | M |
| Microsoft | Bingbot | Bing index, feeds Copilot | | the Bing crawler help page returned no body (not verified) | L |
| Apple | Applebot | Spotlight, Siri, Safari. Its data may also feed AI answers. | | https://support.apple.com/en-us/119829 (V) | H |
| Apple | Applebot-Extended | Does not crawl. Opts out of generative model training. Pages still appear in search. | | same (V) | H |

**Recommended robots.txt:** allow OAI-SearchBot, PerplexityBot, Claude-SearchBot, Googlebot, Bingbot, Applebot. Training bots (GPTBot, ClaudeBot, Google-Extended, Applebot-Extended) are a business choice that does not affect citation. The user-fetch agents (ChatGPT-User, Claude-User, Perplexity-User) should not be blocked. Allow the vendors' published IPs in any WAF or Cloudflare bot rules. Perplexity and OpenAI say this explicitly.

**What each vendor officially says helps a page get cited**
- Google, https://developers.google.com/search/docs/appearance/ai-features (V, H):
  - Page must be indexed and snippet-eligible.
  - Standard SEO applies.
  - Quote: "Structured data isn't required for generative AI search."
  - No special machine-readable files are needed.
  - Chunking content is not required.
  - Original, helpful content.
- Bing, https://blogs.bing.com/webmaster/February-2026/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview (V, H):
  - Depth and expertise.
  - Headings, tables and FAQ sections.
  - Evidence and sources.
  - Freshness.
  - Text, images and video that describe the same entities.
  - IndexNow.
  - Bing Places for local businesses.
  - The post does not mention schema.
- OpenAI: allow OAI-SearchBot, no guarantee (V, H).
- Perplexity: allow PerplexityBot and its IPs (V, H).
- Anthropic: allow Claude-SearchBot (V, H).
- Microsoft, https://www.seroundtable.com/schema-llms-copilot-bing-microsoft-39093.html (S, M): Fabrice Canel said at SMX Munich in March 2025 that schema helps Microsoft's LLMs understand content. This is a spoken statement, not documentation, and it is not specific to FAQPage.
- Third-party studies on what gets cited were not reviewed (medium or low confidence at best).

## 2. Structured data status

- **FAQ rich result is gone (verified).** Google's FAQPage doc page has a May 8, 2026 entry: "This feature will no longer appear in Google Search starting May 7, 2026." A June 15, 2026 entry says it is "no longer shown". Source: https://developers.google.com/search/docs/appearance/structured-data/faqpage (V, H). The Search Console report, Rich Results Test support and API support were removed June to August 2026 (S: https://www.seroundtable.com/google-drops-faq-rich-results-41298.html, M). Mueller: "No need to change anything." He did not say whether the markup is still read.
- **HowTo:** reported removed (K, M), not re-verified today. The Search gallery page lists neither FAQ nor HowTo (V).
- **Still supported per the gallery (V, H):** Article, Breadcrumb, Dataset, Local business, Organization, Product, Profile page, Q&A, Review snippet, Software app, Speakable, Video and others. https://developers.google.com/search/docs/appearance/structured-data/search-gallery
- **SoftwareApplication (V, H):** https://developers.google.com/search/docs/appearance/structured-data/software-app
  - Required: `name`, `offers.price` (with `priceCurrency` if above 0), and one of `aggregateRating` or `review`.
  - Recommended: `applicationCategory` (for example BusinessApplication) and `operatingSystem`.
  - Do not add fabricated ratings. The rich result needs real reviews, so it may not be eligible yet. The markup is still useful as entity data.
- **Organization:** no required properties (S, M). For LocalBusiness, use the most specific subtype, one entity per location (S, M). `areaServed` has no Google-specific requirements that I found. The schema.org definition accepts AdministrativeArea, GeoShape, Place or Text. MTB3A has no physical premises, so Organization + `areaServed: IL` + `sameAs` is the honest choice, not LocalBusiness.
- **FAQPage and Bing / AI:**
  - No official statement found that Bing or AI systems read FAQPage specifically (L).
  - Microsoft says generic schema helps its LLMs (S, M).
  - Bing's own advice (V) recommends on-page FAQ sections.
  - Conclusion: keep visible Q&A sections on pages. FAQPage JSON-LD is optional and cheap, with no Google rich-result benefit.
- **Spam policies** (V, H): https://developers.google.com/search/docs/essentials/spam-policies
  - Scaled content abuse: "many pages are generated for the primary purpose of manipulating search rankings and not helping users", "typically focused on creating large amounts of unoriginal content that provides little to no value to users".
  - Doorway abuse: "sites or pages are created to rank for specific, similar search queries". It names "multiple domain names or pages targeted at specific regions or cities that funnel users to one page".
  - The scaled-content section has no city example. The city example sits under doorways.
  - Implication: per-city pages are risky unless each has unique local value. Competitors have none (see section 5).

## 3. llms.txt

- **Spec** (V, H): https://llmstxt.org/. Proposed by Jeremy Howard on 2024-09-03, now v2.1.
  - Format: a Markdown file at the root with an H1 name, a blockquote summary, and H2 sections of `[name](url): notes` links.
  - Optional `.md` twins of pages, advertised via `rel="alternate" type="text/markdown"`.
  - The site claims "thousands" of adopters. OpenAI, Anthropic and Google publish llms.txt for their own developer docs. Chrome Lighthouse has an experimental audit.
- **No major search or answer vendor says it reads llms.txt for ranking or citation.**
  - Google Search docs say it isn't needed for AI Overviews or AI Mode (V, via https://developers.google.com/search/docs/appearance/ai-features: "no new machine readable files").
  - Mueller: "no AI system currently uses llms.txt", and later that it can't help LLMs differentiate sites. https://www.seroundtable.com/google-llms-txt-39607.html (S, M)
  - Illyes: a secondhand LinkedIn report only (L).
  - OpenAI, Anthropic and Perplexity: I found no statement either way (L).
- **Israeli competitors:** Green Invoice, iCount and Hashavshevet serve one (Yoast-generated). EZcount, Rivhit, Invoice4U and Sumit return 404 (V, curl today).
- **mtb3a.com/llms.txt** returns 404 today (V).
- **Cost vs benefit:** it costs minutes, and the benefit is speculative. It is also useful for coding agents and the MCP story.

## 4. AI referral measurement

- **ChatGPT:**
  - Appends `utm_source=chatgpt.com` to citation links (S, M). `utm_medium` is missing, so GA4 may file the visit as Unassigned.
  - Reports conflict on whether the tag was dropped in some 2026 change (S, L). Tag stability is unclear.
  - Referrer hosts to match: `chatgpt.com`, legacy `chat.openai.com` (K).
- **Perplexity:** referrer `perplexity.ai` / `www.perplexity.ai` (K, M). Usually no UTM (S, M).
- **Gemini:** app visits can arrive with no referrer, so they show as Direct (S, L). `gemini.google.com` otherwise (K).
- **Copilot:** `copilot.microsoft.com`, `www.bing.com` (K, L). I found no source.
- **Claude:** `claude.ai` (K, L). I found no source.
- **Google AI Overviews and AI Mode:** the clicks arrive with a google.com referrer, so they look like organic search in analytics (K, H). In Search Console they count under the Web search type (S: https://www.seroundtable.com/google-search-console-counting-ai-mode-39599.html, M).
- **Search Console "Generative AI performance report"** (V, H): https://developers.google.com/search/blog/2026/06/gen-ai-performance-reports
  - Impressions only (no clicks) for AI Overviews, AI Mode and Discover. The two are not split.
  - Dimensions: page, country, device, date.
  - Rolled out to all sites worldwide as of 2026-08-31.
  - Google's AI-features doc also describes an "impression share" metric.
- **Bing Webmaster Tools "AI Performance"** (V, H): launched in public preview 2026-02-10. It reports citations in Copilot, Bing AI summaries and partners. The June 2026 update added intents, topics, citation share and compare (S, M). There are no clicks, and it does not cover ChatGPT. Sites can be imported from Search Console.
- **Setup:** Search Console and Bing Webmaster Tools are both free and first-party, so verify both. In analytics, group the referrer hosts above into one "AI assistants" channel. Log OAI-SearchBot, PerplexityBot, Claude-SearchBot and Bingbot hits server-side.

## 5. Israeli competitors (curl and sitemaps, 2026-12-18; V unless noted)

| Product | Arabic pages | Free tools | Blog / guide volume (sitemap URLs) | llms.txt | Home JSON-LD | City pages |
|---|---|---|---|---|---|---|
| Green Invoice / Morning (greeninvoice.co.il; morning.co redirects there) | None found (/ar/ and /en/ are 404) | Calculators: green, currencies, iron-swords, shotef, net | 197 posts, 244 "morning-guide" pages, 54 pages | Yes (Yoast) | Organization, WebSite, Person, NewsArticle | None |
| iCount | None found | /vat-calculator/, /iron-calc/ | 212 posts, 29 pages | Yes (Yoast) | Organization, WebSite, ImageObject | None |
| EZcount | None found | Posts titled vat-calculator and tax-calculator | 151 posts, 28 pages | 404 | Organization, WebSite | None |
| Rivhit | None found | Not seen | 57 posts, 408 knowledgebase articles | 404 | Organization, WebSite | None |
| Sumit | None found (/ar is 404) | Not seen | About 25 pages, no blog in the sitemap | 404 | Product + AggregateRating (the only one with a rating) | None. Has /foryou/freelancer and /foryou/nonprofit audience pages. |
| Invoice4U | None found (a /ar/ match was only a slug) | /calculator/, /new-calculator/ | 412 blog posts, 202 pages | 404 | Organization, WebSite | None. 133 "למה-כדאי" pages, each a customer or partner profile (networking / market). |
| Hashavshevet (h-erp.co.il) | None found | Not seen | 151 posts, 140 pages | Yes. robots.txt names GPTBot, ClaudeBot, PerplexityBot, OAI-SearchBot and Google-Extended (rules not read). | Organization, WebSite | None |

- None of the seven has an Arabic site or per-city pages. The Arabic invoicing space for Arab citizens of Israel is effectively empty among Israeli vendors.
- I did not check whether Hebrew pages carry Arabic content deeper in their sites, only the standard paths.
- Arabic search for an Arabic invoicing app for Israel returned only generic Gulf or Egyptian apps (Fatoorah, Dafatiri and others), with no Israeli tax compliance (S, M). I found no direct Arabic-language competitor.
- The competitors' content edge is in Hebrew calculators and guides (Israeli tax, VAT, Iron Swords compensation).

## 6. Arabic and Hebrew specifics

- **hreflang** (V, H): https://developers.google.com/search/docs/specialty/international/localized-versions
  - ISO 639-1 language plus an optional region. A region alone is invalid.
  - Annotations must be reciprocal and self-referencing, or they are ignored.
  - Google treats link tags, HTTP headers and sitemap annotations as equal.
  - `x-default` is for the fallback or a language selector.
  - Google ignores the HTML `lang` attribute and hreflang for detecting the page's own language.
  - The page does not cover `ar` vs `ar-IL`. By the general rule, `ar` targets all Arabic speakers and `ar-IL` Arabic speakers in Israel (inference, M).
- **Locale-adaptive pages** (V, H): https://developers.google.com/search/docs/specialty/international/locale-adaptive-pages. Google recommends separate URLs per locale with hreflang. It warns that Googlebot may not crawl or index all locale variants. Googlebot crawls from US IPs without Accept-Language, so never redirect by IP or Accept-Language.
- **mtb3a.com today** (V, curl): home is `lang=ar dir=rtl`. It has hreflang ar, en and x-default, with `/en/` for English. The sitemap carries reciprocal alternates, and robots.txt allows everything. **Hebrew is not present.** Homepage JSON-LD is only WebSite + Organization. There is no llms.txt. Unknown paths return a 404 SPA shell with `noindex`, which is fine as long as the status stays 404.
- **Arabic query variants (not volume-verified; no keyword tool was available):** these need Search Console data from mtb3a or a keyword tool.
  - Invoice: فاتورة ضريبية, فاتورة ضريبية إلكترونية, برنامج فواتير.
  - Business status: عوسيك مورشيه (the common transliteration of עוסק מורשה), مشتغل مرخص / "عاملة مرخصة" (the Arabic rendering used by official Arabic translations), عوسيك بتور (עוסק פטור) / مشتغل معفى.
  - VAT: ضريبة القيمة المضافة, معام (מע"מ, the colloquial spoken form).
  - Tax authority: مصلحة الضرائب, מס הכנסה as دخل.
  - The planner should use these as seed topics and let Search Console confirm which spellings people use. Cover both the official Arabic term and the Hebrew transliteration, since Arab citizens of Israel search in a mix.
- **Hebrew (he-IL):** the market's competition is entirely in Hebrew, with large content libraries. Hebrew pages would face the whole field, whereas Arabic pages face almost no Israeli-vendor competition.

## 10 recommendations, ranked by expected impact / cost

1. **Keep the crawl layer open and verify it.**
   - Allow OAI-SearchBot, PerplexityBot, Claude-SearchBot, Googlebot, Bingbot and Applebot in robots.txt.
   - Make sure any CDN or WAF does not challenge them, and allow their published IPs.
   - Check server logs for real hits. Cost is near zero and it is the precondition for everything else. (H)
2. **Verify mtb3a.com in Search Console and Bing Webmaster Tools** (the Generative AI report and AI Performance), and submit the sitemap. Enable IndexNow for Bing. Cost is low, and it gives the only first-party measurement available. (H)
3. **Build Arabic answer pages in server-rendered HTML**, one question per page (فاتورة ضريبية, عوسيك مورشيه, ضريبة القيمة المضافة / معام, عوسيك بتور).
   - Direct answer first, then steps, a table of thresholds and rates with a dated source, and a visible FAQ.
   - Cite Tax Authority pages. Show a "last updated" date.
   - This is the biggest lever: no Israeli competitor has Arabic content, and Bing and Google both reward depth and structure. Higher cost, high payoff. (M-H)
4. **Ship free Arabic tools**: a VAT calculator (including the current rate), a net/gross calculator, and a licensed-dealer vs exempt-dealer comparison. Competitors earn links and citations with Hebrew calculators. Tools earn citations as quotable facts. Moderate cost. (M)
5. **Keep the Arabic copy governed.** Run it through the repo's arabic-copy-pass process and `docs/i18n/glossary.md`. Terms must match the Tax Authority's own Arabic names. Wrong tax terms are a trust risk that AI assistants may amplify. (H)
6. **Fix the structured data baseline.**
   - Organization with `sameAs`, logo and `areaServed: IL`.
   - SoftwareApplication with `offers`, `applicationCategory: BusinessApplication` and `operatingSystem`. Do not add an `aggregateRating` or `review` without real ones, because without them the rich result is not eligible.
   - BreadcrumbList on content pages and Article with dates on guides.
   - Skip LocalBusiness unless there is a real premises.
   - Do not invest in FAQPage JSON-LD for Google, since FAQ rich results are gone. Keep the visible FAQ. (H)
7. **Add llms.txt (and `.md` twins later), low priority.** No vendor confirms use. It is minutes of work and useful for agent and MCP discovery. Do not count it as a ranking lever. (M)
8. **Wire the AI channel in analytics.** Group chatgpt.com, chat.openai.com, perplexity.ai, gemini.google.com, copilot.microsoft.com, claude.ai and the `utm_source=chatgpt.com` tag into one "AI assistants" channel. Log AI crawler hits server-side. Accept that AI Overview clicks look like organic Google, and read impressions from the Search Console generative AI report. (M)
9. **Hebrew: add it later, as separate URLs with reciprocal hreflang.**
   - Use `ar` (or `ar-IL`), `en`, `he`, plus `x-default`.
   - Never switch language by IP or Accept-Language.
   - Hebrew faces strong competitors, so Arabic first is the better ordering. (H on the technical rule, M on prioritization)
10. **No per-city pages.** Competitors have none, and Google's doorway definition names city and region pages. If local pages are ever wanted, make each one genuinely different (local tax office, local data, real service). A thin template across cities would be classed as doorway or scaled content. (H)

## Gaps
- No keyword-volume data (no tool access).
- Perplexity, Claude and Copilot referrer hosts and OpenAI/Anthropic llms.txt statements are not verified from official sources.
- HowTo removal and Google-Extended's exact effect not re-read on Google pages today.
- Study-based claims on AI citation factors were not reviewed.

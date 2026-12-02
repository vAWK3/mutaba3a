# MUT-690 research: a public help centre that is found, then shows how

Epic-ops planner, 2026-12-02. Marking: **V** read on a live page, **S** search-result snippet only (gov.il refuses automated fetches), **I** inference. No search-volume source was found, so this file contains no volume numbers.

## 1. Usage today

- Website, last 30 days (PostHog 304889, surface `landing`, raw SQL without the test filter): about 97 page views (66 direct to `/`, 23 `/privacy`, 5 from google.com), 3 `landing_cta_clicked`. Search brings almost nobody.
- In-app guides exist as content (`src/content/guides/`: tax-authority, issue-first-invoice, accountant-access; MUT-679, 785, 786 Done) with art for the help centre already delivered (`help-cluster-*`, `help-explainer-*`, `help-not-found`, merged 7b16331b).
- No Sentry signal applies (the website has no help pages yet).

## 2. The person's life

- **The owner at the moment an invoice is refused or questioned.** From 1 June 2026 an invoice above 5,000 ₪ before VAT needs an allocation number for the buyer to deduct input VAT (S, several sources; matches ADR-246). The buyer's bookkeeper rejects the invoice or the customer asks "where is the number?". The owner is on a phone between jobs, searches in Arabic or Hebrew, lands on gov.il (dense, Hebrew-first) or on a competitor's blog that sells its own product. What it costs: a delayed payment, a reissued invoice.
- **The office worker choosing a document.** A customer asks for a "חשבונית מס קבלה"; the worker is unsure whether a receipt is enough or which one closes the payment. Today: asks the accountant on WhatsApp, waits.
- **The owner at quarter end.** A drawer of receipts, bank texts, a deadline from the accountant. Today: photos in WhatsApp, a spreadsheet, or nothing.
- **The accountant.** Wants a link to send a client ("read this, then connect"), in the client's language. Today: writes the same WhatsApp explanation again.
- **Existing MTB3A users and support.** Need a URL for each how-to, in Arabic by default.

## 3. Similar help centres

| App | How it works | Take | Avoid |
|---|---|---|---|
| **Morning / Green Invoice** (greeninvoice.co.il/help-center/), V | Index of 12 category cards (icon, title, one line) plus 4 suggested searches; no search box. Flat English kebab slugs (`/help-center/num-request/`). Article: breadcrumb, numbered steps, 8 related guides, end CTA, links to gov.il. No last-updated date. Says the Tax Authority authorisation lasts 3 months. Landing `/israel-invoice/` has "connect in 3 steps" and about 10 troubleshooting answers (why no number was issued: under the threshold, a customer without a company number, wrong document type, missing customer id). Ranks for מספר הקצאה next to gov.il (S). Hebrew only. | Cluster cards, flat slugs, numbered steps, related guides, end CTA, troubleshooting answers | No dates on tax pages; a slug that does not match its label; Hebrew only |
| **iCount** (help.icount.co.il), V | Help on a subdomain, blog on the main site. Hebrew only. | — | Subdomain splits authority from the main site (I) |
| **gov.il Tax Authority**, S | Language in the path (`/he/`, `/ar/`, `/en/`) with identical slugs, e.g. `/service/request-assignment-number-for-tax-invoice`. Disclaimer: the law prevails over guidance; the Hebrew text prevails. Phone line on the page. | Path languages with identical slugs; the disclaimer pattern | Density; Arabic pages lag the Hebrew |
| **Kol Zchut (Arabic)**, V | One section per document type, a "notable points" block, legal references, last-updated date backed by `dateModified`. Its page predates allocation numbers. | Per-document sections, visible date = metadata date | Shows how fast a tax page goes stale without a review owner |
| **Stripe support**, V | "How can we help?" plus popular articles with excerpts; flat `/questions/{slug}`; titles are the person's question; audience named at the top. | Question-shaped titles, one-line audience | — |
| **Wave, FreshBooks (Zendesk)**, S | Locale in the path (`/hc/en-us/articles/{id}-{slug}`), topic FAQs, chatbot. | Locale in the path | Chatbot (out of scope); numeric ids in slugs |
| **Midrag Q and A**, S | Short "difference between X and Y" pages rank for the tax invoice vs invoice-receipt vs receipt query. | Short Q and A pages answer comparison queries | — |

Not found: EZcount, Rivhit, Invoice4U, Sumit have no allocation-number help pages that could be reached. **Every Israeli competitor checked is Hebrew only: Arabic help is open ground.**

## 4. Content and words

- **Arabic (official):** the Tax Authority's Arabic pages say **رقم التخصيص** (V, page title), مشتغل مرخص (licensed dealer), مشتغل معفى (exempt dealer). Product copy already says رقم تخصيص and سلطة الضرائب.
- **Arabic document names** (Kol Zchut, not official): فاتورة ضريبية / فاتورة ضريبة, فاتورة صفقة, إيصال, فاتورة ضريبية/إيصال, حساب الصفقة. **No official Arabic term found for a credit note**: MUT-694 must settle it with a native reviewer before MUT-696 publishes.
- **Hebrew:** מספר הקצאה, בקשה למספר הקצאה לחשבונית מס, אימות פרטי חשבונית הספק על סמך מספר הקצאה, חשבוניות ישראל, חשבונית מס קבלה, חשבונית זיכוי, חשבון עסקה. Terms come from MUT-683's glossary (`docs/i18n/he-glossary.md`).
- **English:** results are foreign compliance vendors (Avalara, Sovos, KPMG, Edicom) and gov.il English pages; English is the least contested for a local business but also the least searched by our people (I).
- **Facts to state only dated and attributed:** above 5,000 ₪ before VAT from 1 June 2026 (10,000 ₪ from 1 January 2026, 20,000 ₪ in 2025); strictly "exceeds"; a condition for the buyer's input-VAT deduction; 9 digits; free. Some vendor pages still show an old schedule. **The 90-day reconnect is ours** (our OAuth connection, MUT-571), not a rule of law: say it as MTB3A's behaviour, never cite it to the Tax Authority.

## 5. Search engine rules (V on developers.google.com)

- FAQ rich results no longer show (Google: from 7 May 2026). HowTo rich results were removed earlier. So: no FAQPage or HowTo markup expecting a result.
- Article: author, `datePublished`, `dateModified` (ISO 8601 with zone) recommended. BreadcrumbList: at least 2 items following the person's path. SoftwareApplication needs a price and ratings: not on help pages.
- hreflang: every version lists itself and every alternate, reciprocal, fully qualified, plus `x-default`; one method only (HTML tags here, matching MUT-691).

## 6. Steal and avoid

Take:
1. **Path languages with identical slugs** (gov.il, Zendesk): `/help/<slug>`, `/en/help/<slug>`, `/he/help/<slug>`.
2. **Cluster cards on the index** (Morning) — the three delivered `help-cluster-*` spots fit this.
3. **Question-shaped titles and a one-line "for whom"** (Stripe).
4. **One section per document plus "which one when"** (Kol Zchut, Midrag).
5. **Troubleshooting answers for "no number was issued"** (Morning landing) as Q and A under the allocation cluster.
6. **A visible last-reviewed date that equals `dateModified`** (Kol Zchut), set only by a recorded review.
7. **The authority link and the "the law prevails" line** (gov.il) on every page that cites a rule.

Avoid:
1. Undated tax pages (Morning) and stale thresholds (vendor pages): thresholds live in one dated block per page, reviewed on a schedule.
2. A help subdomain (iCount).
3. Vendor claims presented as law (the 90-day figure).
4. Markup for rich results that no longer exist.
5. Hebrew-only help.

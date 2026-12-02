## Shape (epic-ops planner, 2026-12-02)

**Problem.** People who have never heard of MTB3A search for the thing they need to understand or do: what an allocation number is, which invoice document to issue, how to keep receipts for the accountant. mtb3a.com is a client-rendered page with three routes and answers none of those searches. In the last 30 days the website had about 97 page views, 5 of them from Google, and 3 call-to-action clicks (PostHog project 304889, landing surface, raw count). The features are found only by people who already use the product.

**Who it is for.** Owners and office staff of established businesses who issue invoices to the Tax Authority's rules (from 5,000 ₪ before VAT, an allocation number per invoice, since 1 June 2026), searching in Arabic first, then Hebrew and English, on a phone between jobs or at a desk while an invoice is open. Second: their accountants, who send clients a link. Third: MTB3A's own users and support replies (the same pages answer "how do I ...").

**Jobs.**
- When an invoice needs an allocation number, I want to understand what it is and how to get one, so I can issue the invoice today.
- When a customer asks for a tax invoice or an invoice-receipt, I want to know which one to issue, so the document is right the first time.
- When I keep receipts in a drawer, I want a simple way to log them and send my accountant the period, so the quarter-end is not a scramble.
- When I already use MTB3A, I want the how-to as a link I can open or forward, so I don't need to ask support.

**Success, and how we see it.**
- Pages indexed per language (Search Console), impressions and clicks on the MUT-694 target queries per language (monthly report, MUT-693).
- Help visits (`$pageview` on /help paths, cookieless, surface `landing`) and help-to-signup clicks (`landing_cta_clicked` with a new `from` property = `help`, plus the page type and cluster as enums). Targets set by Basel after four weeks of data (his decision).

**v1 scope.** Real HTML for every website page (MUT-691); the help shell, index and three templates (MUT-692); structured data, cookieless events and the monthly Search Console report (MUT-693); the keyword and page plan (MUT-694); the three clusters (MUT-695, MUT-696, MUT-697); how-to pages from the in-app guides (MUT-678); the law-page review process (MUT-698).

**Later.** More clusters (VAT periods, accountant sharing, Claude connection); help search once there are more than about 40 pages; Hebrew landing and legal pages (MUT-689); English share card.

**Out of scope.** Blog, search inside help, chatbot, contact form, Hebrew outside help, any price, plan or limit, filing or legal advice.

**Risks.** A stale tax page (mitigated by MUT-698: a page's last-reviewed date comes only from a recorded review, and the build fails when a law page is overdue). Prerender flakiness on release (MUT-691 fails loudly). Thin pages that do not rank (MUT-694 keyword evidence first; one page per intent). Hebrew terms that disagree with the app (MUT-683 glossary is the source). The legacy Netlify host duplicating pages (canonical tags; noindex at the domain move).

**Product questions (recommendation, pending Basel; inbox item "Help centre: 4 small calls").**
1. Support email on every page: info@mtb3a.com (the portal's SUPPORT_EMAIL). *Pending Basel.*
2. Reviewer of tax-law pages: his accountant, every 6 months and on any Tax Authority rule change. *Pending Basel.*
3. No "Israel" in page copy (his marketing rule); pages say "the Tax Authority". English titles may use it only where the measured search term needs it. *Pending Basel.*
4. Help-to-signup clicks counted the way the landing counts today: cookieless, no personal data, no consent banner (the ticket said "opted-in", but the website has no opt-in). *Pending Basel.*
5. Help layout: three wireframe alternatives (inbox pick). *Pending Basel.*

**Coordination.** Hebrew with MUT-682 (comment 14035 there): one Hebrew font face shared with MUT-686, terms from the MUT-683 glossary, website Hebrew only under /he/help, Arabic first in every ticket.

# MUT-1667 screenshot story: research (2026-12-11)

Draft. English captions are plain-benefit drafts for /slopmonster and the Arabic copy pass. Arabic is primary; "translate?" notes flag lines that may not carry over.

## 1. Our own material

- **Store listing (release-prep, en-GB / ar-SA).** Subtitle "Income, expenses, invoices" / «دخلك ومصاريفك وفواتيرك معًا». Promo text leads with "Know who has paid and who is still waiting." Description order: client page and two-tap payment, keypad logging + widget + Siri + offline, receipt photo read, issue invoices (4 doc types, ar/he/en, email on issue), every document in its place (Without receipt, To review), profiles, per-currency totals (ILS/USD/EUR/JOD), accountant read access, web portal, Starter free.
- **Current screenshot deck** (`screenshots/src/app/page.tsx`, 8 slides): 1 Log it before you forget it · 2 Invoice the moment the work is done · 3 Snap the receipt. We read it. · 4 Know exactly where you stand · 5 Every business you run, in one app · 6 Your accountant sees what you see · 7 Phone and portal, the same numbers · 8 One tap, or just say it (widget + Siri, iOS only). Source comment: "Never freelancers, never starting, never a country" (Basel, 2026-11-22). Constraint for any new story.
- **Gaps in the current deck vs the listing's own promo line:** "who owes you" (the listing's lead) is not frame 1 and has no frame of its own; "Without receipt / To review" has none; per-currency totals appear only inside "where you stand"; the Arabic-first / Arabic-Hebrew-English invoice angle is only a sub-line.
- **Landing hero:** "Log it before you forget it"; chapters: Every client on one page · Received? Two taps · Every business you run · Snap the receipt, we read it · Just forward (receipts by email) · Books check · Issue the invoice where you are · Your accountant reads along.
- **Confluence (MTB3A space):** "Glossary and competitors" (33849346) already holds a dated 2026-12-02 sweep of 15 competitors, keywords, and gaps (summarised below). Vocabulary rules that bind captions: Owed = «المستحق» (not ديوني/ذمم); the business's own customer is «زبون» (accountant's is «عميل»); plan word «برنامج الاشتراك»; Settled/Received/Billed; avoid "ledger, budget, moments, AI" in marketing; Hebrew never names Israel in marketing copy; Malafat not typed in Arabic.
- **SYSTEM_OVERVIEW.md is stale** (describes the retired offline desktop app); I used the store listing, landing and Confluence instead.

## 2. Usage signal (PostHog project 304889, last 30 days, aggregate counts)

Tiny base (single-digit users per event, pilot): treat as direction only. Raw SQL did not apply the test-account filter, so numbers may include internal use.

| Event | Count | Users |
|---|---|---|
| portal_opened | 82 | 13 |
| expense_recorded | 68 | 6 |
| save_moment_closed (after-save sheet) | 58 | 6 |
| report_viewed | 44 | 7 |
| income_view_opened / expense_view_opened | 27 / 27 | 4 / 5 |
| receipt_email_sheet_opened (receipts by email) | 17 | 4 |
| statement_confirmed (bank statement import) | 16 | 3 |
| income_recorded | 12 | 6 |
| books_check_report_opened | 10 | 4 |
| pricing_viewed | 10 | 6 |
| expense_paid_answered | 8 | 3 |
| accountant_invited / accepted | 1 / 2 | 1 / 2 |

Read: pilot users log **expenses far more than income** (68 vs 12), read reports, and use the receipts-by-email and Books check features. Accountant and invoicing signals are thin (invoice issuing events did not surface at all in the top 60). So the proven daily habit is "log expenses fast and keep the receipt", not "chase who owes me". That conflicts with the listing's lead promise; see open questions.

## 3. Market research

Caveat: screenshot **caption sequences are baked into images and could not be read via the fetch tools**; what follows is store-text promises, site headlines and the Confluence sweep. A manual look at each store page (iPhone, the ar/he storefront) is needed to log real caption order.

| Competitor | Leads with | Speaks to | Notes |
|---|---|---|---|
| morning / Green Invoice (IL) | Issue invoices and receipts from the phone without a laptop; send by WhatsApp/email; photo expenses; reports to accountant; Tax Authority allocation numbers | Hebrew-speaking self-employed (עצמאים), exempt/licensed dealers by tax status | Reviews: slow receipt upload, no Face ID, disconnects. Debtors are a report, reminders on higher plans |
| iCount, Invoice4U, Rivhit, EZcount, Sumit (IL) | Document types by their legal names (חשבונית מס קבלה), card clearing, accountant reports | Hebrew only | Not individually verified beyond Confluence |
| Tijar (Egypt/Iraq/Palestine) | Debt book: "who owes me", WhatsApp balances, PDF statement | Arabic traders | Closest to who-owes-me; no invoicing, no multi-currency |
| Daftra, Qoyod, Wafeq (Gulf/Jordan) | Compliant e-invoicing (ZATCA/ETA), accounting, inventory | SMBs needing compliance, ERP-ish | Qoyod iOS rating about 3.0; priced in USD; no Israel tax documents |
| Wave | "Invoice, scan receipts & more"; get paid faster; run the business from anywhere | Small business / freelancers | Free-first |
| FreshBooks / Zoho Invoice / QuickBooks | Get paid faster, client statements, payment reminders, accountant access | English freelancers / SMB | Time saved and getting paid |

Patterns:
- Everyone leads with **issuing the invoice** (feature-first). Almost nobody leads with the owner's anxiety (who hasn't paid me).
- Israeli leaders lean on **compliance and tax status** (allocation number, עוסק פטור/מורשה). Gulf leaders lean on e-invoicing compliance.
- "Get paid faster" is the global emotional hook.
- Hebrew-only in Israel, Arabic+English in the Gulf: **no one is Arabic, Hebrew and English together**, and none handles ILS/USD/EUR/JOD side by side.
- Regional apps are rated low on the phone.

Gaps MTB3A can own: Arabic-first for Arabs in Israel; "who owes me" joined to invoicing; totals per currency without conversion; receipts read from a photo plus "Without receipt" tracking; accountant link (read-only, ends any time); Israeli tax documents in Arabic.

## 4. Audience hypotheses

| # | Segment | Pain | Trigger moment | What makes them download |
|---|---|---|---|---|
| A | Arab freelancer billing ILS/USD (designer, developer, translator) | Forgets who paid, mixed currencies, invoices only in Hebrew tools | Client goes quiet after delivery; month end | Per-client Owed page, totals per currency, invoice in Arabic from the phone |
| B | Small Arab business owner (עוסק פטור/מורשה) who hates paperwork | Receipts in a drawer, Hebrew-only systems, VAT dread | A shoebox of receipts before the accountant deadline | Snap the receipt, one place for every document, Without receipt list |
| C | Person chased by their accountant | Accountant keeps asking for receipts and statements | Accountant's monthly message | Give the accountant access; no more chasing |
| D | Accountants/bookkeepers serving Arab clients | Collecting records from clients in WhatsApp photos | Client onboarding, VAT period | Client desk, "send your clients this app" |
| E | Cross-border (Palestinians/Jordan adjacent), JOD/USD earners | Multi-currency, Arabic UI | Receiving transfers in JOD/USD | Per-currency, Arabic first |

Note D is a B2B2C channel: a store listing for D is probably the same screenshots as C.

## 5. Story variations (6 iPhone frames each; frame 1 is the hook)

All screens exist today. "translate?" flags are Arabic naturalness risks.

### Story 1: "Know who owes you" (targets A, E)
1. Know who owes you. (Owed / client page)
2. Paid? Two taps. (record payment)
3. Every currency on its own. (per-currency totals)
4. Invoices in Arabic, in seconds. (issue + send by email)
5. Log it before you forget it. (keypad)
6. Your accountant reads along. (accountant access)
- translate?: "who owes you" is natural in Arabic («من عليه لك»); "Two taps" fine («نقرتان»).

### Story 2: "Never chase a receipt again" (targets B)
1. Snap the receipt. We read it. (receipt scan)
2. Every receipt on its expense. (Expenses, Without receipt)
3. See what's missing at a glance. (Without receipt / To review)
4. Forward receipts by email. (receipts by email)
5. Totals by currency, no surprises. (per-currency)
6. Hand your books to your accountant. (accountant access)
- translate?: "chase" is fine («ملاحقة»); "We read it" works.

### Story 3: "Your accountant stops chasing you" (targets C, D)
1. Your accountant sees what you see. (accountant access)
2. No more month-end chasing. (To review / Without receipt)
3. Every document in its place. (documents list)
4. Snap it once, it's filed. (receipt scan)
5. Invoices your accountant can use. (issue invoice, tax invoice)
6. Same numbers on phone and web. (portal)
- translate?: weak "see what you see" repeats current deck; Arabic already shipped as «يرى ما تراه أنت».

### Story 4: "Invoices in Arabic in seconds" (targets A, B, E)
1. Tax invoices in Arabic. (issue invoice, Arabic)
2. Hebrew or English, same tap. (language choice at issue)
3. Email it the moment you issue. (send by email)
4. Find any document fast. (documents list, search by state)
5. Credit notes and receipts too. (document types)
6. See who has paid. (Owed)
- translate?: strongest for Arabic; "in seconds" is a claim to check against real speed. Needs mention of Tax Authority numbers if shipped (check MUT-566 state).

### Cross-story notes
- Keep "log it fast", Siri and widget as an optional frame 7 (iOS only) in any story.
- Honour the current rule: no "freelancer", no country, minimal copy.

## 6. Open questions for the founder

1. Lead promise: usage says expenses and receipts are the habit, the listing says "who owes you". Which do we lead with, and do we bet on the pilot signal (6 users) at all?
2. May frames name "Arabic"/"Hebrew" in captions, given the earlier "never a country" rule? (Language is not a country, but confirm.)
3. Can we show real Arabic invoices, including Tax Authority allocation numbers? State of MUT-566 on the shipped build?
4. Accountants: one shared story (C) or a separate listing/campaign for accountants?
5. Is "Without receipt / To review" in the shipped build the same on iOS and Android (screens must exist on both)?
6. Do we need a real screenshot pass over each competitor's ar/he/en store pages to record caption order? (Not possible with the tools used here.)
7. Hebrew captions: wait for MUT-689 (Hebrew UI Draft) before shipping the he storefront?

## Sources
Confluence "Glossary and competitors" (page 33849346); PostHog project 304889 (aggregates); store/web pages for Wave, morning, Qoyod, Wafeq, Daftra found via search.

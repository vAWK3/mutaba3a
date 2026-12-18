# MUT-2005 Shape (epic-ops planner, 2026-12-18)

Basel's epic text stays as written on the ticket; this is the Shape added below it.

## Problem

A freelancer or small firm in MTB3A can issue documents and see who owes them, but the last mile around those documents is still manual: they chase late payers on their own WhatsApp with no record, retype the same service lines on every document, rebuild the same monthly document by hand, retype customers and suppliers when switching from another tool and cannot take lists out, cannot let a customer say yes to a quote, keep standard business papers (books-management approval, withholding-tax certificate) in mail threads, and lose the reason and fee when a cheque comes back. On the website, people searching for the jobs MTB3A does find no calculator, feature page or article from us. iCount (studied 2026-12-14) covers these gaps; the epic closes the ones that fit MTB3A's rules.

## Who it's for

- Owners of business profiles (licensed and exempt dealers, small companies) who issue documents: the person chasing money, mostly on the phone between jobs, at the desk for bulk work (import, papers).
- Their customers, on the receiving side of a reminder, a quote link or a paper link: no account, on a phone, often in WhatsApp.
- Their accountant (client books): reads papers and imported lists through existing grants.
- People who have not found MTB3A yet: searching in Arabic or Hebrew for VAT, payment terms, receipts vs invoices.

## Jobs

1. When a customer is late, I want to remind them in two taps from the row that shows it, with their statement attached, so I get paid without writing the message or losing track of when I asked.
2. When I issue the same service again, I want to pick it from my saved items, so the line, price, currency and VAT are right without typing.
3. When a customer pays monthly for the same work, I want the document to come back to me ready on its date, so I issue it in one tap and never forget a month (and nothing is ever issued without me).
4. When I switch to MTB3A, I want to bring my customers and suppliers from a file, so I start with my real lists; and when my accountant or I need a list outside, I want to take it out as a file that matches the screen.
5. When I send a quote, I want my customer to accept it from the link, so I know it's a yes, and can convert it at once.
6. When a customer asks for my books-management approval or withholding-tax certificate, I want to send it in a tap, and to be told before one expires, so I'm never caught with an old one.
7. When a cheque bounces, I want to record the bank's reason, the fee and the date, so the Owed, the receipt and my expenses tell the true story.
8. When I check what the buyer's books will need, my issued document carries an iQR, and the receipts I get with an iQR fill themselves exactly.
9. When I search for "VAT calculator" or "שוטף+60", I want a free tool that answers, and from there, a way into MTB3A.

## Success and the PostHog events that will show it

Basel is the only real user today (no payers yet), so success is measured as adoption once users arrive; numbers below are targets for the first 3 months after each flag goes on.

- Reminders: `customer_reminder_sent` (channel, overdue_days bucket, is_repeat) per profile with overdue Owed; share of reminded Owed paid within 14 days vs not reminded (`payment_recorded` joined on customer). Target: 30% of profiles with overdue Owed send one a month.
- Saved items: `saved_item_created` (source: drawer_save_line / settings), `document_line_from_saved_item` share of lines. Target: 40% of lines on documents issued by profiles with 3+ items.
- Repeat: `document_repeat_set` (interval), `documents_due_issued` with origin REPEAT; zero repeats issued without a tap (structural, tested).
- Import/export: `contacts_import_finished` (kind, created/skipped/refused counts bucketed), `list_exported` (list, format). Target: import used by 50% of profiles created with 10+ customers in week one.
- Quote accept: `quote_link_shared`, `quote_accepted` (server event), time from accept to convert.
- Papers: `business_paper_saved` (kind, has_expiry), `business_paper_shared`, `business_paper_reminder_sent`.
- Cheques: `cheque_bounce_recorded` (reason_code, has_fee).
- iQR: `document_issued` gains `has_iqr`; receipts: `receipt_read` field source `qr` with `qr_kind=iqr`.
- Website: cookieless counter `from=tool|feature|blog` sign-up clicks; llms.txt 200 in the release gate.

## v1 scope

- MUT-2006 reminder: from an overdue row (portal Owed and the customer page; phone Owed and customer screen), one message per customer and currency listing the overdue documents, with the customer's existing statement link (StatementLink, MUT-665/1568), shared through the person's own WhatsApp, mail or copy. The reminder is recorded (who, when, channel, which Owed) and shows as «ذُكّر قبل ٣ أيام» on the row. A second reminder within 7 days asks first. No automatic sequences, no SMS, no sending from MTB3A's own number.
- MUT-2007 saved items: per profile, name per document language, price + currency, kind, VAT treatment, unit; pick on a line, "save this line", archive (never delete); a small list under the profile's invoicing settings.
- MUT-2056 customer's order number on quotes and issued documents, printed, carried by convert.
- MUT-2008 repeat: "Repeat" on an issued document or a new draft; each date makes a To issue item holding the lines; issuing it is one tap through the normal drawer (allocation number at issue). End date or count; pause; skip one.
- MUT-2009 import customers and suppliers (CSV/XLSX, preview, column matching, duplicate detection on tax ID then name, per-row result) and export of the Income, Expenses, Customers and Documents lists honouring the filters.
- MUT-2010 the quote's link shows Accept; the customer types a name; the owner is told; the quote shows Accepted; convert as today.
- MUT-2012 business papers under the profile's Business details: standard kinds, one file each, expiry date, reminder before expiry, share by an expiring, revocable link.
- MUT-2057 a bounced cheque records reason (Bank of Israel return-reason list), fee and date; the fee can become an expense.
- MUT-2017 iQR on issued PDFs; MUT-2018 read an iQR on received documents.
- MUT-1325 the document-types table (Basel's option A, 2026-12-15).
- Website: MUT-2019 llms.txt, MUT-2020 two calculators, MUT-2021 seven feature pages, MUT-2022 blog section, MUT-2023 topic plan.

## Later

- MUT-2059 Quotes in Reports: built only when profiles issue 5+ quotes a month for two months (its own gate).
- MUT-2058 refundable deposit receipt: waits for the accountant's answer.
- Reminder templates the person edits; reminders for not-yet-due amounts; scheduled reminders (only if usage shows people come back to remind on a cadence).
- Saved items bulk import; a price list page; items on the phone's quick entry.
- Repeat on card standing orders; auto-issue (never without a separate legal and product decision).
- Exports of reports beyond the four lists.

## Out of scope

Inventory, SKU and stock; SMS; MTB3A sending to a customer from its own WhatsApp number; e-signature on quotes; CRM pipelines and stages; filing papers with the Tax Authority; OCR of papers; segment pages; KPI totals on Home; status dots on every row.

## Risks

- **Reminders feel like spam or shame.** The person sends from their own account, the message is short and polite, nothing is automatic, and the 7-day re-ask is the only nudge. Lock screen: the reminder is the person's own WhatsApp message; MTB3A sends no push to the customer.
- **Statement link exposure.** StatementLink has no PIN and no expiry (MUT-665 design). A reminder re-uses the live link rather than minting new ones; the risk is unchanged, and the link stays revocable on the customer page.
- **Repeat creating tax events silently.** Structurally prevented: a repeat creates only a To issue item; the document, its number and allocation number exist only when the person issues.
- **Import creating duplicates or garbage.** Commit is per-row with preview; duplicates are never created silently; files go through the existing upload validation; customer data never in logs, Sentry or PostHog.
- **Quote acceptance read as a signed contract.** The page says Accept, records the typed name, date and IP-free metadata; no claim of a legal signature (no "e-signature" copy).
- **Papers are sensitive** (ID copies, bank approvals): owner-only by default, accountant per grant, links expire (default 7 days) and are revocable, no paper in logs.
- **Website claims.** Every feature-page claim is checked against the production flag table; nothing unbuilt is described.
- **Size.** 18 children plus new portal and phone tickets; the epic ships over several releases behind flags.

## Open product questions (each with the recommended answer, pending Basel)

1. Reminder unit: one message per customer and currency listing all their overdue documents (recommended) vs one per row. *Pending Basel via the wireframe pick.*
2. Import on the phone: phone gets export through the share sheet and import from a file in Files (recommended: both, same server preview) vs portal-only import. *Pending Basel.*
3. Repeat entry point: on an issued document's page ("Repeat monthly") and in the drawer's More (recommended), vs only from the customer page. *Pending Basel via the wireframe pick.*
4. Quote acceptance: the customer types a name and taps Accept (recommended), with no checkbox, no drawn signature. *Pending Basel via the wireframe pick.*
5. Business papers default link expiry: 7 days (recommended), options 1/7/30 like share links. *Pending Basel.*
6. Blog topic list (MUT-2023): Basel trims the 28 topics. *Pending Basel.*

## Tickets and build order (2026-12-18)

Server first (Planned now; no UI pick needed): MUT-2056 order number → MUT-2008 repeat (opus); MUT-2006 remind; MUT-2007 saved items; MUT-2010 quote accept (opus); MUT-2057 cheque reason; MUT-2009 import; MUT-2211 export; MUT-2012 papers (opus); MUT-2017 iQR on PDFs; MUT-2018 iQR reader; MUT-2019 llms.txt. Docs: MUT-1325 document types table; MUT-2023 blog topic plan.

Waiting for Basel's picks (Backlog): W1 "Get paid" → MUT-2212 portal remind, MUT-2213 phone remind, MUT-2214 portal quote page, MUT-2215 phone quote accepted, MUT-2216 portal cheque, MUT-2221 phone cheque. W2 "Issue faster" → MUT-2217 portal saved items + order number, MUT-2218 phone, MUT-2219 portal repeat, MUT-2220 phone repeat. W3 "Your data and papers" → MUT-2222 portal import/export, MUT-2223 phone, MUT-2224 portal papers, MUT-2225 phone papers. W4 "Found on the web" → MUT-2020 calculators, MUT-2021 feature pages, MUT-2022 blog. Copy deck MUT-2226 after the picks.

Stays in Backlog: MUT-2059 (demand gate), MUT-2058 (accountant's answer).

Flags: customer_reminders, saved_items, repeat_documents, quote_accept, contact_import, list_export, business_papers; ISSUED_IQR kill switch (default on). Migrations are additive, one per server ticket; the analytics contract version is bumped at merge time (parallel tickets rebase on mac-main).

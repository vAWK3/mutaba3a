# MUT-1585 Documents list: preview, status and bulk actions — research

Date 2026-12-10, epic-ops planner. Legend: **[V]** read on a live page this session; **[V\*]** official page seen only as a search snippet; **[S]** secondary source; **[K]** own knowledge, unverified. Web text was treated as data. Patterns only; no competitor text or art is copied.

Builds on `../mut-1584/research.md` (status words, actions per state, Stripe/morning/Zoho/QBO/Daftra/Qoyod on the single document). Nothing there is repeated here.

## 0. Usage today

- PostHog (project 304889, last 60 days, test accounts filtered by default): no list-specific event exists; one `pilot_first_invoice_issued`. The portal's `$pageview` on `/documents` returned nothing usable. **No usage data**: memory says Basel is the only real user (2026-11-29, no payers yet). The epic comes from one customer's iCount comparison (2026-12-09).
- Sentry: not checked for this list; no list-specific errors expected without traffic.
- So: every number in this plan is a design choice, not a measurement. The events below (§ Shape) are what will give us the first numbers.

## 1. The person's life

Hypotheses for Basel's customer calls [K], except where marked.

- **Who:** a freelancer or small business that issues a dozen to a few hundred documents a month (tax invoices, receipts, invoice-receipts, payment requests). An accountant reading a client's books (MUT-562 desk) is the second reader.
- **Moments the list is opened:**
  1. **End of week / month "who still owes me?"** At a desk. Wants every unpaid document, the late ones first, and to send them out (or again) in one go. This is the customer's iCount complaint and the epic's first acceptance criterion.
  2. **"Send me the invoice from March"** (customer or accountant on the phone or WhatsApp). Searches by customer name, number or amount, opens it, sends or shares it. Often on the phone.
  3. **Month end for the accountant / VAT report.** Downloads all of last month's documents as one file. Today: one by one.
  4. **Right after a busy day of issuing** on the phone: checks that everything issued today went out (Not sent filter).
- **What they do instead today:** open each document, Download, attach to Gmail or WhatsApp, one at a time. In iCount: filter, tick, act on up to 50 at once [V\* iCount help: print up to 50, select-all in results].
- **Interruptions:** a phone call mid-selection; the list must keep its filters, search and scroll when they come back from a document or from another tab (acceptance criterion 2).

## 2. Similar apps

### iCount (IL), the app the customer compared us to — [V\*] https://icount.net/help/invoicing/how-can-i-print-multiple-documents
- Bulk is "search filters → tick rows (header checkbox selects all results) → act". Bulk print capped at **50** per action.
- Archive with document search and restore. A ZIP export for a date range is reported by a competitor [S], not verified.
- Gap: columns, status filter UI, preview behaviour, bulk email and what happens to customers without email, phone app. Needs a trial account.

### morning / Green Invoice (IL) — [V] https://www.greeninvoice.co.il/help-center/documents-management/
- Help topics confirm: search for an issued document, bulk download (הורדה מרוכזת), bulk backup, mark as handled / reopen, cancel, send by email and WhatsApp (WhatsApp sends a link to a true copy).
- **Collection lives in a separate report** ("open charges" / debtors report, [V\*] https://www.greeninvoice.co.il/help-center/due-report/) with reminders, not in the documents list. Two places for one question.
- Gap: list columns, filter UI and caps (guide bodies not reached).

### SUMIT (IL) — [S] https://help.sumit.co.il/he/articles/5830638
- Bulk send = search by customer, tick, send: **one email per document**. A ZIP of all documents is emailed as a link that lives 2 weeks; a monthly quota on full exports.

### Stripe Invoicing — [V] https://docs.stripe.com/invoicing/dashboard/manage-invoices
- Status filter as **tabs or chips**; configurable columns; CSV export.
- Overdue is a display badge on an open invoice ("Past due"); hover explains the badge.
- Row ⋯ menu: Download PDF (receipt when paid, invoice otherwise), duplicate, view customer.
- Row click opens a **full details page**, not a panel; list state is the browser's back.
- Known trap [V]: a pending invoice reads "Pending" in the list and "Open" on its page.

### QuickBooks Online — [S] https://quickbooks.intuit.com/learn-support/en-us/help-article/invoicing/send-invoice-reminders-automatically-manually/L84cQjpxo_US_en_US
- A **money bar** above the list: Overdue / Open / Paid buckets with counts and amounts; clicking one filters the list. Count and filter in one control.
- Ticking rows shows **Batch actions**: Send, Send reminders, Print. Status column appends "(Reminded)" after a reminder.
- Automatic reminders only for invoices already emailed [V].

### Zoho Invoice / Books — [V] https://www.zoho.com/invoice/help/invoice/managing-invoices.html
- Bulk on web: email, download PDF, print, mark drafts as sent, send payment reminders, delete.
- Caps in the app: PDF download **100** at once, print **50**. Android selects by **tap-and-hold**; "Select all" covers only what is loaded (trap).
- Zoho Books' multi-invoice PDF puts one invoice per page [V\*].

### FreshBooks — [S] https://support.freshbooks.com/hc/en-us/articles/4404632032013
- Advanced search above the list: client, status, date, keywords. Bulk: print, send by email, mark as sent, download PDF, archive.

### Xero — [S] https://productideas.xero.com/forums/967115-invoices-quotes
- **Tabs** Draft / Awaiting approval / Awaiting payment / Paid / Repeating. Bulk email only from Awaiting payment, so a person must change tabs before acting; users have asked for years to approve-and-send in one step (open feature request). Trap to avoid.

### Daftra (Arabic, regional) — [V\*] https://docs.daftra.com/en/tutorial/actions-on-the-invoice-list/
- Bulk on the invoice list: send to client by email, mark paid in one payment, print PDF (all selected as one PDF). Docs title "Bulk Actions in System Lists" suggests one shared bulk pattern across lists.

### Gmail (selection pattern) — [S]
- Header checkbox selects the loaded page; a banner then offers "select all N that match this search". Mobile: tap the avatar to enter selection mode.

### Inside MTB3A (our own precedents)
- **MUT-1333 receipts zip**: the server already mints a zip of receipt files with a file cap and a size cap, and the portal fires `receipts_zip_refused { reason: too_many | too_large | other }`. Bulk download reuses this path, not a new one.
- **MUT-1584** (Done): one state derivation on the server for the document and the list (`stateOf`, `deliveryOf`), the status words (Unpaid, Partly paid, Paid, Overdue · n days, Cancelled, Cancelled by credit note; Sent / Shared / Not sent), the document-first page (layout B) and `issued_document_action`.
- **MUT-1411/1435** (Done): send one issued document by email behind `DOCUMENT_SEND`, with the consent rule (MUT-1184); `document_sent { channel }`.
- **MUT-1621** (merged 2026-12-10): customer kind, contact name, offer to email after issuing.

## 3. Content

- Hebrew words seen [V morning help titles]: הורדה מרוכזת (bulk download), שליחת מסמכים מרוכזת [S SUMIT] (bulk send), חיובים פתוחים (open charges), דוח חייבים (debtors report), מטופל (handled).
- Arabic: no vendor status words verified this session (Daftra's Arabic UI not reached). We reuse the MUT-1584 copy deck (لم يُدفع، دُفع جزئياً، دُفع بالكامل، تأخّر {n} يوماً، أُلغي، أُرسل، تمّت المشاركة، لم يُرسَل), already approved in shape by Basel; the final words go through `arabic-copy-pass`.
- Bulk action words to use: Send / إرسال / שליחה; Download / تنزيل / הורדה (the zip is a download, not a separate noun). Selection count: "{n} selected" / «{n} محدّد» / "{n} נבחרו". Skips are stated as a count with the reason ("3 without email").
- Search placeholder: none beyond "Search" (the field searches customer, number and amount; we do not explain that, per minimal copy).

## 4. Steal / avoid

1. **Steal QuickBooks' bucket bar as chips with counts.** The chip is both the count and the filter (Unpaid 12, Not sent 5, Overdue 3). Counts are per chip, never a money total across currencies (ADR-004); an amount, if ever shown, is per currency.
2. **Steal Stripe's overdue-as-badge on Unpaid** (already our MUT-1584 rule) and **avoid its list/details mismatch**: the list chip and the document page come from one server derivation.
3. **Steal iCount/Gmail's filter → select all matches → act**, and state the real count. **Avoid Zoho's "Select all" that silently covers only loaded rows.**
4. **Steal Zoho/iCount caps stated up front** (100 PDFs, 50 prints): our zip reuses MUT-1333's caps and says the cap when it is reached. **Avoid SUMIT's hidden monthly quotas.**
5. **Avoid Xero's forced tab change before bulk send.** Send works from any filter, and the result says how many were sent and how many skipped and why (no email, no consent, cancelled).
6. **Avoid morning's split** of the documents list and the "open charges" report: one list with an Unpaid / Not sent chip answers "who owes me and did it go out".
7. **Our own pattern beyond Stripe:** row opens a panel over the list (desktop) / a sheet (phone); closing returns to the same filters, search, sort and scroll. Filters live in the URL, so back, reload and a shared link keep them.

## Gaps
- iCount, EZcount, Rivhit list screens: need a trial account (iCount first, since the customer compared us to it).
- How any app reports customers skipped in a bulk send: not found; our design decides it.
- Arabic vendor words for bulk actions: not verified; `arabic-copy-pass` before build.
- No usage data (see §0).

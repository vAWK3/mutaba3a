# MUT-1055 Books check — research (epic-ops planner, 2026-12-02)

## The person's life
- **Who.** The owner of an established small business (a software studio, a law office, a shop) or a person keeping personal books, Arabic first, often with Hebrew and English documents in the same month. Basel's own profiles (نال للبرمجيات, المختبر, برمجيات, Sader Law Firm, شخصي) are the reference user: he types expenses from card statements as they happen, and the receipts arrive later in a lump (SaaS invoices downloaded at month end, a pile of scans, a forwarded PDF).
- **When.** Two moments. (1) Right after a batch: 10–40 PDFs dropped on the portal or a scan batch on the phone, at the desk, attention already on "books". (2) Before the month goes to the accountant (monthly / bi-monthly VAT rhythm, MUT-782), usually days 1–15 of the next month, desktop.
- **What's in their hands.** A desktop with a downloads folder of invoices (AWS, Netlify, Google, Meta Ads in USD; Bezeq, Paz, Partner in ILS), or a phone with a stack of till slips.
- **What they do today.** Open each receipt, search the expenses list by hand for a matching amount, file it; or approve it and create a second expense without noticing. Copies of the same PDF ("… (1).pdf") go in twice. An invoice and its receipt for one payment become two expenses. The accountant finds the gaps weeks later and asks over WhatsApp. On 2026-12-02 the نال batch (22 PDFs against 19 typed expenses) needed an operator with scripts (`expense-import/receipts.mjs`, `dump-expenses.mjs` "to catch duplicates").
- **What it costs.** Doubled expenses (overstated costs and VAT claims), missing receipts (disallowed deductions), an hour per month of hand matching, and the accountant's time billed back.

## Usage today (no opinions)
- Prod receipt volume is ~35 uploads a month, read by the server OCR; amount right on 42%, date on 61%, vendor on 22% (MUT-1007 baseline, 2026-12-02). So the check must match on **expense data** (amount/currency/date/vendor typed by the person) against **read data** that is often blank — a blank field is "unknown", never a mismatch.
- PostHog project 304889 has no receipt-review or matching events (checked by the MUT-1067 planner the same day); Basel is the only real user (memory, 2026-11-29). There is no funnel to read yet; the events in the Shape are the first baseline.
- Sentry: no receipt-matching errors to read (no such code exists).

## What exists in the code (mini-crm, mac-main 8853d7a79)
- `ExpenseReceipt` has `filingStatus` TO_REVIEW|FILED, `readStatus`, `suggested` (date, totalMinor, currency, vat, vendorName, registrationNo, allocationNumber, …) — **no content hash, no document number, no batch id, no time**.
- `server/src/expenses/similarity.ts` already scores look-alike expenses (same currency + amount, ±3 days, vendor ranks) for the MCP tools — the R6 primitive.
- `server/src/vendors/keys.ts` (`vendorNameKey`, `scoreVendorName`) — the vendor fuzzy primitive.
- `BankStatementRead.fileSha256` — precedent for a per-org file hash.
- `/v1/fx-rates` is today's ECB snapshot only; no historical rate exists. Conversions store both legs.
- File-onto-expense (`POST /v1/receipts/{id}/file`), approve, soft delete (storage removed at once), expense PATCH with If-Match; no unfile and no restore route.
- Plan refusals: 409 `PLAN_LIMIT` for caps, 403 `PLAN_REQUIRED` for features (not 402).


## Similar apps (research subagent; each claim marked vendor-stated, forum-reported or inferred; no live page could be verified)

Verification key. **S** = stated in a search result quoting the vendor's own help/blog page. **F** = forum or user post. **I** = inferred, not seen. Direct page fetches of Xero and QuickBooks help failed (empty or 404), so every claim below rests on search-result excerpts, not on a live page I read end to end. Nothing here is screenshot-verified. Treat layout descriptions as unconfirmed; check in a trial account before copying a layout.

### 1. Xero (bank reconciliation, Find & Match, Hubdoc)
- **Entry/flow:** Reconcile tab, one bank statement line at a time. Xero shows a suggested match; the user taps OK, or opens Find & Match to search other bills/invoices/transactions, or creates a new one. (S/I)
- **Logic:** Find & Match ranks by exact amount first, then supplier name and reference (F, Xero-linked reply). Newer engine "JAX" uses four methods: Rule, Match, Memory, Prediction. Match = existing document with same payee and amount (S, xero.com/uk bank-reconciliation page).
- **Date window / FX:** none published. Users keep asking for date-range filters in Find & Match (F), so no date logic is exposed.
- **Infer vs ask:** infers one suggestion per line; user confirms per line. No batch "all exact" found in my sources (not confirmed absent).
- **Complaints (F):** suggestions ignore amount or recency, no colour coding for confidence, cannot filter to "lines with suggestions", matching by invoice number requested. Lesson: confidence is invisible, so users do not know which suggestions to trust.
- Hubdoc duplicate detection: not found. Unverified.
- Link: https://productideas.xero.com/forums/967136-banking-chart-of-accounts/suggestions/51347626-bank-reconciliation-colour-code-suggested-matche

### 2. QuickBooks Online (Banking > For review)
- **Entry/flow:** Banking page, "For review" tab. Each downloaded transaction row has a Categorize/Match column; a suggested match shows in a "Match" column, row expands (sparkle icon for AI suggestions), user reviews and posts, or "Find other matches". Turn off auto-add on bank rules so items land in For review first. (S)
- **Duplicates:** official guidance is to match downloaded items to existing records rather than add them as new; a highlighted match can itself signal a duplicate, so compare with the bank statement. Common cause: same account connected twice. (S)
- **AI (2026):** a community post says QuickBooks "can now find matches and prevent duplicate transactions". No window or tolerance published; "within 3 days" is unverified. (S/F)
- **Undo:** "Undo" on a posted item moves it back to For review. (I; standard behaviour, not re-verified)
- **Complaints (F):** matching incorrectly, "find a match" does nothing, transactions stuck. Lesson: silent wrong matches are the worst failure.
- Link: https://quickbooks.intuit.com/learn-support/en-us/help-article/banking/categorize-match-online-bank-transactions-online/L6qyw0PvP_US_en_US

### 3. Dext Prepare (ex Receipt Bank)
- **Entry/flow:** Inbox of cost items. Duplicate check runs after extraction. Three modes (account-wide, per supplier, or bulk): delete suspected duplicates automatically, flag for review, or off. In review mode a suspected duplicate shows an **amber circle** in the Inbox. Deleted duplicates stay in submission history and can be restored. Costs only, not sales. (S, help.dext.com)
- **Separate "Data Health / Precision" checks for transactions and contacts (Xero/QBO):** compares contact, date and value; date window adjustable to ±3, 7, 13 or 31 days, **default ±5**. Contact duplicates need same type; a precision level controls name closeness. (S)
- **Fields compared for item duplicates:** not shown in my excerpt.
- **Infer vs ask:** per-supplier policy is the key idea: user decides once how much to trust auto-delete for each vendor.
- Link: https://help.dext.com/en/articles/216124-how-does-dext-handle-duplicate-documents and https://help.dext.com/en/articles/276847-using-the-duplicate-transactions-check

### 4. Expensify
- **Flow:** SmartScan receipt creates an expense; duplicates are flagged as a violation on the expense. Resolve by delete, merge, or dismiss (legitimate separate purchase). Plan-gated: Collect and Control only. (S)
- **Heuristic:** starts with amount, currency, date; with a receipt also compares merchant, order/invoice number, last 4 card digits, merchant zip to cut false positives. (S)
- **Receipt to card merge:** needs same amount, date and currency; waits **7 days from the expense date** (not upload date) for the card transaction. Editing merchant/date/amount by hand can block the auto-merge. Two card transactions cannot be merged, only one deleted. (S, Classic help)
- **Named causes of duplicates:** same receipt uploaded twice, SmartScan plus manual entry, re-import of card feed with earlier start. These are almost exactly your categories. (S)
- Links: https://help.expensify.com/articles/new-expensify/reports-and-expenses/Duplicate-Detection , https://help.expensify.com/articles/new-expensify/reports-and-expenses/Why-Expenses-Duplicate

### 5. Ramp (receipts)
- **Flow:** email forward to receipts@ramp.com, Slack (/ramp + photo), SMS, app. Ramp detects the receipt, extracts it, matches on merchant, amount, date, attaches. A receipt that arrives before the charge attaches to the closest same-vendor transaction, which can be days or weeks old. (S)
- **Missing receipts:** policy deadline in days after posting, SMS/email/Slack nudges, **weekly Friday email** listing missing items, escalation to managers. (S)
- **Advice:** don't multi-hop forward (strips structured data). Vendor claims 90%+ match accuracy (marketing, unverified).
- **Lesson:** "missing" is a state with a clock and owner, not a one-off finding.
- Link: https://support.ramp.com/troubleshooting-transaction-receipt-matching

### 6. Israel and Arabic region
- **morning (Green Invoice, חשבונית ירוקה):** expenses page says photograph, send via WhatsApp or upload, then it is scanned and ready for the accountant; search by supplier/date/number. No duplicate or match feature found. App Store review: uploads got very slow in 1.4.0. (S/F) https://www.greeninvoice.co.il/expenses/
- **iCount:** app has a follow-up area collecting items that still need attention, e.g. an expense with no document uploaded. Closest Israeli analogue to "missing receipt". No duplicate detection found. (S, partial) https://apps.apple.com/us/app/id583446351
- **Rivhit, Sumit:** nothing found. Unverified. Israeli incumbents appear not to have this, which is the opening.
- **Wafeq:** inbox address turns emailed supplier invoices/receipts into an expense or bill after user review of extracted fields; purchase bill has a unique "رقم الفاتورة" field; no duplicate or match feature found; help pages note possible staleness. (S) https://www.wafeq.com/ar/مركز-المساعدة
- **Qoyod, Daftra:** search returned nothing. Unverified.
- **Allocation numbers (Israel):** from 2026 the invoice allocation-number threshold falls (iCount article says 5,000 NIS before VAT from June 2026). Relevant as a data-quality check: "invoice over threshold, no allocation number". (S, third-party article)

### 7. Outside accounting
- **Google Password Checkup:** one entry (passwords.google.com > Password Checkup > Check passwords, may re-verify identity). Three fixed categories, each a card: compromised (yellow callout, urgent), reused, weak. Each row goes to the site's own change-password flow. A warning can be dismissed ("More > Dismiss warning") and restored from a "Dismissed warnings" section. (S, support.google.com/accounts/answer/9457609)
  Takeaways: fixed small taxonomy, ordered by severity, dismiss is reversible and visible.
- **Apple Photos Duplicates album:** a "Duplicates" album groups sets; "Merge" keeps one version combining best quality and metadata; merged-away copies go to Recently Deleted (recoverable ~30 days). Per-set or multi-select merge. (S/F)
  Complaints (F): picks smaller file when pixels match, sometimes keeps the wrong copy; advice is to check each set, merge one at a time. Lesson: show which copy survives before the tap; undo via a bin worked, but trust still fell.
- Link: https://discussions.apple.com/thread/256021424

### 8. Words (English, then suggested MSA Arabic and formal Hebrew)
Competitor English: Match / Suggested match / Find & Match / Found match (Xero, QBO); Potential duplicate / Suspected duplicate / Possible duplicate (Dext, Expensify); Missing receipt / Missing items (Ramp); For review / Needs review (QBO, Dext); Dismiss (Expensify, Google); Merge (Expensify, Apple); "Reconciled" (Xero).

| Concept | English | Arabic (MSA) | Hebrew (formal) |
|---|---|---|---|
| Match | Match / Matches an expense | مطابقة، تطابق | התאמה |
| Possible match (not sure) | Possible match | مطابقة محتملة | התאמה אפשרית |
| Exact match | Exact match | مطابقة تامة | התאמה מדויקת |
| Duplicate file | Duplicate upload | ملف مكرر | קובץ כפול |
| Likely duplicate expense | Possible duplicate | احتمال تكرار | חשד לכפילות |
| Duplicate (noun) | Duplicate | تكرار، مكرر | כפילות |
| Missing receipt | No receipt | بلا إيصال، إيصال غير مرفق | חסרה קבלה |
| Unfiled receipt | Unfiled receipt | إيصال غير مرتبط بمصروف | קבלה ללא הוצאה |
| Needs review | Needs review | يحتاج إلى مراجعة | דורש בדיקה |
| Fix / Fix all | Fix / Fix all exact matches | تصحيح / تصحيح كل المطابقات التامة | תיקון / תיקון כל ההתאמות המדויקות |
| Dismiss / not a match | Dismiss | تجاهل، ليست مطابقة | התעלם, אינה התאמה |
| Undo | Undo | تراجع | ביטול |
Notes: "إيصال ناقص" reads as "a defective receipt", prefer "إيصال غير مرفق" or "بلا إيصال". Avoid "مصالحة" (bank reconciliation sense). In Hebrew, "קבלה" is a legal document (receipt for payment) vs "חשבונית" (invoice); keep the pair exact, because an invoice plus receipt pairing is a real Israeli concept (חשבונית מס/קבלה). Hebrew "חסרה קבלה" is fine as a label; "חשבונית" for invoice. Arabic and Hebrew wording are my suggestions, not verified against native-reader review.

### 9. Published matching heuristics
- Expensify: amount + currency + date core; receipt-to-card wait 7 days from expense date; optional merchant, invoice number, last 4, zip.
- Dext: contact + date + value, window ±3/7/13/31 days, default ±5.
- Ramp: merchant + amount + date; receipt-first attaches to nearest same-vendor transaction (no stated window).
- Xero: exact amount first, then name/reference; no date window published. QBO: none published.
- FX: nothing published by any of them in my sources. Amount tolerance: none published; all use exact amount. Your 153.00 vs 153.03 mismatch has no competitor precedent, so make it a distinct "amount differs by 0.03" finding, not a silent match.

### 10. Steal / avoid
1. **Steal: severity-ordered fixed categories with dismiss and a restore list (Google Password Checkup).** Few, named groups; "Dismissed" visible and reversible. Maps to your dismiss.
2. **Steal: per-vendor trust policy (Dext).** Later, let "always auto-merge exact matches from this vendor". Default review, opt-in auto.
3. **Steal: name the cause of each duplicate (Expensify "Why Expenses Duplicate").** "Same file uploaded twice", "typed by hand and receipt uploaded" are findings with different fixes. Compare more than amount+date when a receipt exists (merchant, invoice no.) to cut false positives.
4. **Steal: missing receipt as a standing state with a gentle weekly nudge (Ramp Friday email, iCount follow-up area).** Don't report once and forget. Avoid Ramp's escalation tone for small-business owners.
5. **Avoid: invisible confidence (Xero complaints).** Split "exact" (safe for fix-all) from "possible" (one by one). Never bulk-apply possible matches.
6. **Avoid: showing the choice after the tap (Apple Merge complaints).** Show which file/record survives and what moves where before the tap; undo must be visible and long enough. Also avoid wrong-match silence (QBO complaints): every fix records what changed.
7. **Avoid: gating the whole thing (Expensify Collect/Control).** Your free plan sees counts plus upgrade; keep counts honest so the upgrade is evidence, not a tease.

### Gaps
Not verified live: Xero, QBO, Hubdoc, Rivhit, Sumit, Qoyod, Daftra, and all G2/Capterra/App Store review text except snippets. Suggest a 30-minute hands-on pass in Xero and Dext trials before layout decisions.


## Overlaps with other epics
- **MUT-1067 (receipts by email)** adds `ExpenseReceipt.contentSha256` and a shared `intakeDocument()`. Books check uses the same column (whichever lands first adds it, with a backfill job). Emailed receipts get the same `uploadBatchId` per email, so a forwarded batch triggers a check too.
- **MUT-1006 (AI fallback, off in prod until Dec 4)** fills `suggested` fields; the check reads `approved ?? suggested` and treats source `ai` like any read field. No AI in the check itself.
- **MUT-601 (reminders)** later opens the report from a "things waiting" reminder; no reminders in v1.
- **MUT-298 (firm books)**: bill-posted expenses are read-only (409 `POSTED_BY_BILL`) — the check never proposes PATCH on them; a receipt filed to a bill counts as filed. Firm roles: a SUBMITTER sees only own expenses, so the check runs only for owners/bookkeepers.
- **MUT-971 (month-end close)** reads `GET /v1/books-check/counts?month=`.
- **MUT-1027 (suggestions)** keeps its "likely duplicate" triage flag for later; R6 here is the one rule — 1027 should read it rather than re-implement.

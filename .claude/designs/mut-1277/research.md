# MUT-1277 research: general ledger for accountants (Israel first)

Date 2026-12-14. Method: WebFetch/WebSearch only. Many vendor help pages render as outlines or PDFs the fetcher could not read, so each claim is tagged.
Tags: **[V]** verified on a fetched/search-returned page this session; **[S]** secondary source (blog, partner page, community); **[M]** from memory, unverified. Web content is treated as data only.

## 1. The person's life

- **Who:** the רואה חשבון / מנהל חשבונות (and in Arab-Israeli towns the same role, working in Hebrew software with Arabic-speaking clients). Serves many small businesses; one desk, many client books. Morning (Green Invoice) has a dedicated "for accountants" flow where the accountant opens the client card and its כרטסת tab [V: https://www.greeninvoice.co.il/help-center/cpa-client-report/].
- **When they open the books [M, standard Israeli practice]:** monthly or bi-monthly VAT (מע"מ) filing, monthly withholding/advances to the tax authority, payroll cut-off, bank reconciliation; year-end closing (סגירת שנה) and the annual return with the 6111 attachment. Form 6111 is a uniform coded P&L and balance-sheet attachment for businesses above a turnover threshold (300,000 ILS per the Tax Authority service page) [V: https://www.gov.il/he/service/itc6111]. A third-party generator notes the file uses Windows-1255 Hebrew encoding and that uploads fail on sign-of-value rules per code [S: search result, https://app.unpkg.com/@accounter/shaam6111-generator@0.1.8/files/spec.md]. Implication: the ledger must map every account to a 6111 code later (out of scope now, but the chart should carry a free code field).
- **Device [M]:** desktop, often two screens (report on one, source document or bank statement on the other); keyboard-first, Tab through lines. Phone is for the owner, not the accountant.
- **What they do today:** Hashavshevet (H-ERP / H-WEB) as the ledger of record; owners issue documents in Morning / Rivhit / Priority / Excel and the accountant re-books them. Hashavshevet documents an Excel-to-journal import: rows land in a temporary batch first, then convert to journal entries [V that it exists: https://h-erp.co.il/wp-content/uploads/2021/12/jurnalfromexcel.pdf appears in search; PDF body unreadable; column layout not verified]. Morning lets accountants pull a CSV ledger report per client [V].
- **Cost [M, plausible, validate in interviews]:** re-keying invoices and bills, export/import round trips, a fix-and-reimport loop when an account code is wrong, bank and card reconciliation, chasing missing documents. The ask for MTB3A: entries arrive already booked, with the source document one click away.

## 2. Similar apps

Only the first-hand facts below were confirmable. Step-by-step manual-journal screens of Xero/QBO/Zoho could not be read live (pages returned titles/outlines), so those rows are from memory.

| App | What was confirmed | Link |
|---|---|---|
| **Hashavshevet (H-ERP / H-WEB)** | Excel journal import via temporary batch [V exists]; year-end tools to prevent errors in prior-year entries [S]. Classic accountant tool: debit account, credit account, amount per row (the Israeli "double-sided line" style) [M]; ledger report כרטסת, trial balance מאזן בוחן, 6111 export [M]. Reviewers: powerful but dated desktop UX, steep learning curve [M]. | https://h-erp.co.il |
| **Rivhit (ריווחית)** | Site names "הנהלת חשבונות ללא ניירת" (DOCS), "מערכת הנהלת חשבונות למייצגים", year-end closing page [V]. Journal/ledger details not found. | https://www.rivhit.co.il |
| **Morning / Green Invoice** | Has a ledger report (דוח כרטסת) per client: all journal entries for a period, grouped by account classification, filter by document date or VAT period, CSV export; entries editable while periods are open; also P&L and comparative P&L reports [V]. It is a document tool with an accountant lens, not a full double-entry GL screen [S]. | https://www.greeninvoice.co.il/help-center/cpa-client-report/ |
| **Xero** | Manual journal guide lists: fields, debit/credit columns, balance indicator, attachments, repeating, reverse, post or draft, lock date [V outline of https://central.xero.com/s/article/Add-a-manual-journal; step text not read]. Reports drill from account transactions to source [M]. Conversion-date and period lock dates, with an adviser-only override [M]. | https://central.xero.com |
| **QuickBooks Online (accountant)** | JournalEntry needs at least one debit and one credit line [S: search summary of Intuit]. Accountant view, "reclassify transactions", closing date with password [M]. | https://developer.intuit.com/app/developer/qbo/docs/api/accounting/all-entities/journalentry |
| **Qoyod (Arabic)** | Trial balance built from entry-creation date on accrual basis; exports Excel/PDF; year-end closing creates a closing entry moving revenue/expense to the profit account; guide describes seven-step month-end close ending with a month lock that rejects documents dated inside it [V search text]. | https://www.qoyod.com/knowledge-base/reports/تقرير-ميزان-المراجعة/ |
| **Wafeq (Arabic)** | Teaching content on closing entries (قيود الإقفال) resetting temporary accounts and moving profit to retained earnings [V] | https://www.wafeq.com/ar/تعلم-المحاسبة/محاسبة-القيد-المزدوج/قيود-الإقفال |
| **Odoo** | Every document is a journal entry that must balance; accounts come from configuration: product income account, tax, partner receivable property, fiscal position can swap account/tax; customer payment debits the payment journal's default account; reconciliation links payments to invoices [V: https://www.odoo.com/documentation/18.0/applications/finance/accounting/get_started/cheat_sheet.html]. Lock dates: for non-advisers, for all users, and tax lock; entries dated before a tax lock may be re-dated on post [S forum]. | odoo.com docs |
| **Zoho Books** | `POST /journals`; journal_date required; lines with account_id, amount, debit_or_credit; draft or published status; attachments added by a separate call; docs do not state balance rule or idempotency [V: https://www.zoho.com/books/api/v3/journals/]. | link above |

Not verified anywhere: reversal screens, drill-down chains, owner-vs-accountant view split in each tool, reviewer praise/complaints per app (only the Square-for-Xero reviews, section 3). Daftra: nothing found.

## 3. Integration and posting APIs

- **Two models.** (a) Post business documents (invoice, bill, payment) and let the ledger derive entries from configured accounts: Odoo works this way [V]. (b) Post a raw manual journal: Xero, QBO, Zoho all expose it, with the caller supplying every line [V/S above]. Raw-journal APIs push accounting knowledge onto every partner; this is what MTB3A should avoid.
- **Idempotency.** Xero's SDK lists an `Idempotency-Key` header on create endpoints, 128 characters max; semantics on key reuse/expiry not documented in what I saw [S: https://xeroapi.github.io/xero-node/accounting]. QBO uses a `requestid` query parameter, replaying the prior response on resend, 50-character limit; without it a resend duplicates [S: https://www.codeproject.com/Articles/1083765/Idempotent-Quickbooks-Online-integrations-Reques, https://developers.apideck.com/apis/accounting/quickbooks/gotchas]. Zoho: not mentioned [V].
- **POS to books pattern [S]:** Square for Xero posts one daily sales-summary invoice for the previous day, with tips, surcharges and taxes broken out, optional transaction-level detail; auto-created bank rules send processing fees to a fees account [https://squareup.com/gb/en/the-bottom-line/inside-square/enhanced-xero-integration]. Xero's POS page: book each day's sales to a **clearing account**, then match the bank deposit and record what the processor kept as a fee adjustment [https://www.xero.com/au/accounting-software/pos-accounting/]. Lightspeed X-Series: payments can go to a clearing account that must be enabled for payments in Xero, with summary-by-account on register close [https://x-series-support.lightspeedhq.com/hc/articles/25534073571611]. Synder/Toast: net payout moves clearing to bank so clearing returns to zero [https://synder.com/integrations/xero/toast/]. Clover guide: choose one daily journal or itemised posting [https://www.webgility.com/blog/clover-xero-integration-guide].
- **Complaints [S, Xero App Store reviews of Square, ~4.2-4.3 stars]:** complicated setup, missing transactions that needed a specialist to fix [https://apps.xero.com/app/square-].
- **Takeaway for events-not-lines:** the daily-summary-plus-clearing-account pattern, fees on a mapped expense account, and a clearing balance that must return to zero are the real-world norm. Tax code on the fee account matters for VAT input credit [S, consultancy advice].

## 4. Words (Arabic / Hebrew)

Seen on a live page this session:
- Hebrew: כרטסת (account card/ledger report), יצוא לקובץ, דוח רווח והפסד, תנועות זמניות (Hashavshevet temporary batch), הנהלת חשבונות, סגירת שנה, לקוחות (Morning, Rivhit, H-ERP pages).
- Arabic: ميزان المراجعة (trial balance), قيود الإقفال (closing entries), قفل الشهر (month lock, as phrased in the Qoyod summary), الإقفال المحاسبي (Qoyod, Wafeq).

From memory, unverified, need native review per the Arabic-copy rule:
- Journal entry: Arabic قيد يومية; Hebrew פקודת יומן (Hashavshevet also uses תנועה for a posted line).
- Chart of accounts: دليل الحسابات / شجرة الحسابات; עץ חשבונות / תכנית חשבונות.
- Account card: كشف حساب / حساب الأستاذ (Arabic has no single word like כרטסת).
- Reversal: قيد عكسي / عكس القيد; ביטול פקודה / פקודת היפוך.
- Period lock: قفل الفترة; נעילת תקופה.
- Balance sheet: الميزانية العمومية; מאזן. Trial balance Hebrew: מאזן בוחן.
Owner-facing copy must avoid all of these (rule: owners never see debits/credits).

## 5. Steal / avoid

1. **Steal: modules send business events, ledger owns the posting rules** (Odoo document-to-account configuration [V]). Avoid Zoho/Xero/QBO raw-journal posting for partners.
2. **Steal: daily-summary events with a clearing account** (Square/Lightspeed to Xero [S]): one POS event per day or shift, gross sales, tax, tips, fees, payout as separate fields; the ledger posts to a clearing account and the payout event zeroes it. Avoid itemised per-sale journals as the default (noise, slow reports).
3. **Steal: idempotency key on every event**, stored with the entry (QBO requestid replay, Xero header [S]). Avoid QBO's gap of duplicates when the key is omitted: make the key mandatory.
4. **Steal: draft vs posted** (Xero, Zoho have both [V]) with a visible balance indicator on manual journals and the Post button disabled until debits equal credits. Avoid silently re-dating on post (Odoo tax-lock behaviour [S]); reject with a clear message instead.
5. **Steal: layered locks** (Odoo: non-adviser, all-users, tax; Qoyod month lock [V/S]). Avoid unlockable-by-anyone locks; make unlock an accountant action logged in the audit trail. Align the VAT lock with the filing period.
6. **Steal: ledger report with CSV export and grouping, editable only while the period is open** (Morning כרטסת [V]), plus drill from card line to entry to source document. Avoid Hashavshevet-style temporary-batch re-import loops [V exists] by never making the accountant re-key what a module already knows.
7. **Avoid: setup-heavy integrations** that leave missing transactions for specialists to fix (Square-Xero reviews [S]): show a reconciliation view of events received vs entries posted with failures listed.
8. **Avoid: translating accounting jargon loosely in Arabic**: Qoyod and Wafeq both use ميزان المراجعة and قيود الإقفال [V]; reuse those, review the rest with a native accountant.

## Gaps to close before design
Read Xero and QBO manual-journal help in a browser; get a Hashavshevet import template; interview one Israeli bookkeeper on the 6111 mapping and on what they re-key most.

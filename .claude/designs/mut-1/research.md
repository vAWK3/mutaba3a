# MUT-1 research: settling several entries, applying received money, statement periods

Epic MUT-1 (Client accounting core). Planner: epic-ops plan-mut-1, 2026-12-02. Tickets: MUT-85 (portal lump sum, planned 2026-10-23), MUT-411, MUT-412, MUT-802, MUT-803.

## Usage today (PostHog project 304889, Sentry barmajiyat-ltd)

- Last 60 days, test traffic dropped per bug-ops `test_traffic`: 16 `income_recorded` events from 12 people (android 10, portal 3, ios 3). Overall 29 people on the portal, 14 on iOS, 17 on Android sent any custom event.
- No `payment_recorded`, settle, allocation or statement event exists in that window: these surfaces are either not instrumented or not used. **No data** on how often one transfer pays several entries; nothing here is a usage number.
- Sentry: no unresolved production issue matching settle / allocation / statement / payment in 90 days.

## The person's life

- **Who:** the owner of an established small business (an accounting office, a shop, an agency, a practice) or the person who keeps its books. Arabic first; Israel-based firms bill in shekels, some clients in USD/EUR.
- **When the need appears:** (1) at the desk, reading the bank statement or the bank app, one line "transfer from Al-Huda Trading ₪12,400" that pays the October retainer, a one-off job and part of November; (2) on the phone, a WhatsApp from the client "حوّلتلك المبلغ" right after the transfer, often while out; (3) earlier they tapped "Received ₪500" on the phone keypad without knowing what for, and the client page now shows it loose.
- **What they do today:** open each Owed and record a payment per entry, splitting the transfer by hand (calculator or the bank app open beside); or they record the whole transfer once as Received with no entry, so Owed now stays wrong; or they keep it in a spreadsheet / tell the accountant. Cost: arithmetic errors, double-counted money (a loose Received plus a second payment), and Owed now that nobody trusts.
- **Statement moment:** the client (or their accountant) asks "send me October" or "what's still open". Today the portal offers All / this month / this quarter / this year, and the phone (MUT-665) adds Last month; the phone can't produce a spreadsheet.

## Similar apps (summary; full notes with V/S/M tags below)

# Research: one payment -> several invoices, applying unapplied money, statement date range

Date: 2026-12-02. Method: WebSearch + WebFetch on help centres. Tags:
- [V] = read on the live help page this session (via fetch tool summary)
- [S] = from a search-result snippet only (page not read)
- [M] = from memory / not verified (treat as hypothesis)
Not reachable: Xero Central (pages render empty), Wave help (403), Daftra docs (page truncated), Rivhit/iCount (no help found). No review-site (G2/Capterra/App Store) pages were read; "praise/complaint" notes come from help-page limits, Xero Ideas forum and Intuit/Wave community threads [S], plus memory [M].

## Summary table

| App | One payment -> many invoices | Auto oldest-first? | Overpayment | Apply unapplied later | Statement range |
|---|---|---|---|---|---|
| QuickBooks Online | Yes, tick open invoices in Receive payment [V] | Desktop: yes, setting [V]; QBO: ticks + amount splits (community) [S] | Stays as credit [V/S] | Receive payment > pick invoice > Credits [V]; auto-apply credits setting [S] | not researched |
| Xero | Single payment per invoice; batch deposit; overpayment as credit [S/M] | no [M] | Overpayment record on contact [S] | "Allocate" from the overpayment [S] | Activity vs Outstanding + date range [S] |
| Zoho Books | Yes: type amount per invoice, Pay in Full per row [V] | No (manual) [V] | "Amount in excess" saved as overpayment, "Unused Amount" [V] | Apply credits to invoice (page not read) [S] | Date range + Filter By [V] |
| FreshBooks | Bulk add payments to up to 30 invoices, 1 payment per invoice [V]; no credit in bulk [V] | n/a | Credits: Overpayments type [V] | More Actions > Add a Payment, credit preselected [V] | Account statement shows credits [V] |
| Wave | Split the lump transaction across invoices [S] | no [S] | recorded separately [S] | overpayment can go to other invoices [S] | Outstanding vs Account activity + From/To [S] |
| Morning (Green Invoice, IL) | One document from many same-type docs: tax invoices -> one receipt [V] | no, all selected | total must equal sources [V] | not found | Ledger: by document date or VAT period + requested period [V] |
| SUMIT (IL) | not researched | | | | Date range or full history [V] |
| Wafeq (Arab region) | Yes, per-invoice "Payment to apply" [V] | no, manual | "+ Add overpayment" -> credit note [V] | credit note applied later / refunded [V] | not researched |
| Qoyod (KSA) | Yes, one receipt (سند) allocated to approved invoices [V] | no, "by priority" | leftover stays available [V] | allocate later [V] | not researched |
| Daftra (Egypt/KSA) | Auto distribution oldest to newest, or manual [S] | Yes, toggle [S] | client credit [S] | "Add Payment Credit" then distribute [S] | not researched |
| Stripe Invoicing | NO: a payment applies to one invoice only [V] | n/a | cash balance | Apply payment on invoice [V] | n/a |
| Square Invoices | Per invoice; partial and deposits [S] | n/a | n/a | n/a | n/a |

Invoice Simple: nothing found; omitted.

---

## 1. QuickBooks Online (US/UK help) - Receive payment
Sources: https://quickbooks.intuit.com/learn-support/en-uk/help-article/invoicing/record-invoice-payments-quickbooks-online/L4ZadDW7F_GB_en_GB [V]; Desktop article https://quickbooks.intuit.com/learn-support/en-us/help-article/accounting-bookkeeping/resolve-common-issues-applying-payment-towards/L2UMXN8tt_US_en_US [V]; community threads [S].

Flow (QBO) [V]:
1. + New > Receive payment.
2. Header: Customer, Payment method, Deposit to (Undeposited Funds to batch into one bank deposit), Reference no., Payment date.
3. "Outstanding Transactions" list: tick each open invoice the payment covers.
4. "Amount received": type the amount. Partial: invoice stays open with remaining balance; "partial payments apply to invoice line items in order".
5. "Credits" section: pick credit notes; if "Automatically apply credits" is on, QBO applies them itself. Setting is under Account and Settings > Advanced [S].
6. Save and close / Save and send (emails receipt).
After: edit saved payment to untick credits or change amounts; More > Delete removes the whole payment [V]. Customer Balance Summary report shows balance [V].

Asks vs infers: asks customer, amount, which invoices; infers nothing on QBO online beyond credits (auto) [V]. Community [S]: changing the Amount field can auto-split the amount across ticked invoices (thread "payment automatically splits across multiple invoices if the amount field is modified"); several threads about ticking the wrong invoice and ending with "unneeded credit" (thread "unable to split payment between invoices now have unneeded credit").
Desktop [V]: "Automatically apply payments" preference posts to the oldest open invoice; "Leave as Underpayment" option on save; leftover can be "left as a credit".
Unapplied/credit later [V desktop, S online]: open Receive payment for the customer, pick open invoice, "Discounts and Credits" (desktop) / "Credits" (online), tick credit, Done. Unapplied payments are described as customer credits applicable to any open invoice, which reduces customer balance [S].
Complaints [S]: wrong invoice hit when many checked; unapplied payments pile up as credits and confuse balances; QBO Payments (online card) does not let a customer pay several invoices at once (moderator reply).
Mobile: not verified.

## 2. Xero
Sources: Xero Central unreadable (empty render). Xero Ideas forum [S] https://productideas.xero.com/forums/967115-invoices-quotes/suggestions/46295548 ; https://productideas.xero.com/forums/967139/suggestions/46674505 ; Poolwerx guide https://evolutionplatform.poolwerx.com.au/support/solutions/articles/13000112160-sending-client-statements [S]. Article titles seen on central.xero.com: "Record an overpayment", "Record a prepayment", "Can't apply a customer credit", "View or send a customer statement" [S titles only].
Flow [M + S]:
- Single invoice: Add payment (amount, date, account). Anything over the invoice total becomes an overpayment/credit; the Add Payment screen forces the excess to be treated as overpayment (Ideas forum [S]).
- One bank transfer covering several invoices: [M] either reconcile the bank line and match several invoices at once ("Find & Match", create a "Batch deposit" from Account transactions), or the "Batch Deposit". Ideas forum [S]: batch deposit cannot include over/prepayment; batch payments cannot include credit notes (feature requests, with Xero reply that credit notes now show in Find & Match).
- Unapplied: overpayment lives on the contact; open it and click "Allocate" which lists invoices [S, user reports]. Users ask for bulk allocation and auto-allocation (several Ideas posts); third-party app Allocat matches exact amounts first, then oldest first [S].
Complaints [S]: allocation is one overpayment at a time; going to Contacts, finding the overpayment, allocating, then returning to bank rec is slow.
Statements [S]: two types, Activity (all activity in a date range) and Outstanding (what is owed as of a date). Run via "Send Statements", pick type, adjust date range, Update. Complaints: Outstanding statement dated in the past still lists invoices paid later (confusing); prepayments only on Activity statements; no auto-email of statements (long-standing request).

## 3. Zoho Books
Sources: https://www.zoho.com/en-de/books/help/payments-received/basic-functions.html [V]; https://www.zoho.com/en-ng/books/kb/payments/multi-payment.html [V]; statements https://www.zoho.com/books/kb/year-end-accounting/acc-st-multiple-cx.html [V].
Flow [V]:
1. Sales > Payments Received > + New.
2. Customer Name (unpaid invoices appear), Amount Received, Deposit To.
3. Per invoice: type the amount applied (full or partial) or "Pay in Full" button fills that invoice's balance. "Received Full Amount" checkbox pays everything. "Clear applied amount" resets allocations.
4. Total block shows Amount received / "Amount used for payments" / "Amount in excess".
5. Save. Invoices turn Paid or Partially Paid. Remainder saved as an over payment (a prompt on save per community tip [S]).
Infers: nothing. No auto oldest-first; user types per row (page states splitting is manual).
After: Payments Received list shows Amount and "Unused Amount" for payments with excess. Refund: More > Refund [V].
Apply later: "Apply Credits" on invoice (labels not confirmed for Books; the Available Credits > Apply Now text found belongs to Zoho FSM) [S]. A community custom function exists for auto-apply of unused credits [S].
Statements [V]: Sales > Customers, tick customers, "Send Statement", pop-up: date range + "Filter By" (Outstanding Transactions...). Presets not listed on the page [V]. Mobile [S]: customer > three dots > Statement > adjust date range > email; Android also filters all vs overdue.
Praise/complaint: [M] powerful but dense; page gives no error states.

## 4. FreshBooks
Sources: https://support.freshbooks.com/hc/en-us/articles/216631578 [V] (bulk payments); https://www.freshbooks.com/hub/feature-news/credits [V].
Bulk payments [V]: Invoices > tick up to 30 invoices (same currency) > Bulk Actions > Add a Payment > "Apply to All Payments" block for shared details, or edit each row > optional email notification > Save. Fields: Payment Date, Internal Notes, Payment Type, Amount. Limit: cannot apply a credit as payment in bulk.
This is one payment per invoice (many payments created at once), NOT one transfer split. There is no "one transfer, many invoices with a split" object [V by omission].
Credits [V]: types Prepayments, Overpayments ("for when a customer overpays an invoice, and you want to carry the amount forward"), Credit Note. Create New > Credit. Apply: invoice > More Actions > Add a Payment; available credit is automatically selected; finish "Add Payment". Option to auto-apply credit to the client's next invoice. Credits shown on Client Account Statements and Credit Balance Report.
Praise [M]: very simple. Complaint [M/S]: no true multi-invoice allocation of one transfer.

## 5. Wave
Source: https://support.waveapps.com/hc/en-us/articles/208621536 (403, snippet only) [S]; statements article https://support.waveapps.com/hc/en-us/articles/208621816 [S].
- Lump sum recorded via bank-imported transaction: open the transaction, split it, assign each part to an invoice (category "Payment received for an invoice"). Warning: do not first click "Record a payment" on each invoice (duplicates). Online-payments case: funds land on one invoice, which then shows a negative bracketed amount, and you apply the rest to the other invoices [S].
- Overpayment recorded separately; can be applied to other invoices [S]. Community complaints: the category lists only outstanding invoices not those in the deposit; "no results" when invoice currency differs from bank account [S].
- Statements [S]: Sales & Payments > Customer Statements; two types, Outstanding invoices and Account activity; From/To dates apply to Account activity. Forum: no total as of date, just running debits and credits.

## 6. Morning (Green Invoice, חשבונית ירוקה) - Israel
Sources: https://www.greeninvoice.co.il/help-center/multi-follow-up-invoice/ [V]; https://www.greeninvoice.co.il/help-center/receipt-checks/ [V]; https://www.greeninvoice.co.il/help-center/receipt-credit-card/ [S]; ledger https://www.greeninvoice.co.il/help-center/cpa-client-report/ [V].
Israeli model: tax invoice (חשבונית מס) is the debit, receipt (קבלה) is the money in. Allocation number rules shape this (invoice before receipt for VAT dealers).
Flow "one receipt for several tax invoices" [V]:
1. הכנסות > מסמכי הכנסות (Income > Income documents).
2. Tick the open documents (same type, same customer, same currency, same VAT rate, status open, max 50).
3. Floating panel: "הפקת מסמך" > choose קבלה.
4. Fill payment lines and issue. Total must equal exactly the combined total of the sources [V]. Customer details prefilled.
After: documents are linked; open > actions > "מסמכים מקושרים" (linked documents) [V].
So: ticks, no auto-propose, no partial and no overpayment on this path (exact total required) [V by rule]. Partial or credit is not supported by this flow.
Reverse model [V]: one receipt for installments or post-dated checks, then a tax invoice is issued per payment line on each maturity date via a plus icon on the line; receipt closes automatically when all invoices are issued.
Ledger (כרטסת) [V, accountants' view]: customer card > כרטסת tab > filter "לפי תאריך מסמך" (by document date) or "לפי תקופת דיווח מע״מ" (by VAT period) > "תקופה מבוקשת" (requested period) > "יצוא לקובץ" CSV.
Unapplied money: not found.

## 7. SUMIT (Israel) - ledger only
Source: https://intercom.help/sumit/he/articles/10410141 [V]. Customer card > "פעולות נוספות (...)" > "צפייה במידע מקושר" > "כרטסת". Period choice: "טווח תאריכים" or "ללא הגבלת תקופה" (full history). Presets not mentioned.
iCount and Rivhit: no help-centre content found; do not assume.

## 8. Wafeq (Arab region, KSA/UAE/Egypt)
Sources: https://www.wafeq.com/en-eg/wafeq-help/invoicing-and-receipts/paying-multiple-invoices-with-one-payment [V]; Arabic version [V].
Flow [V]:
1. Customer payments > Create payment > "Invoices payment/advance" (Arabic: سندات العملاء > إنشاء سند قبض > دفعة فواتير / دفعة مقدمة).
2. Pick customer; "Paid through" (bank account; currency follows it); "Amount paid"; date; Payment type = Invoices payment.
3. "+ Add unpaid invoice" (+ أضف فاتورة), multi-select, Add.
4. Per invoice "Payment to apply" (توزيع المبلغ المدفوع) in invoice currency; foreign currency converted under "In bank currency" (بعملة الدفع).
5. Footer "Amount to apply" (إجمالي المبالغ الموزعة) must match the money that hit the bank.
6. Gap: "+ Add overpayment" (أضف دفع زائد) creates a customer credit (a credit note) to apply to later invoices or refund; shortfall (bank fees): "+ Add adjustment" (أضف تعديل) to an account like Bank fees. Save is blocked until applied total equals amount received (must add adjustment or overpayment) [V].
Infers: none; strong "must balance" rule. Praise [M]: clear reconcile-to-bank frame; complaint [S, Wafeq pages themselves warn some help articles may be outdated].

## 9. Qoyod (KSA)
Source: https://www.qoyod.com/knowledge-base/ (article "إمكانية سداد فواتير العميل مرة واحدة") [V].
Flow [V]: المبيعات > سندات العملاء > create > pick customer > enter total amount > tick invoices by clicking invoice number and add the amount to allocate > حفظ. If the amount is less than the invoices: allocate partially "by priority" (user's choice). Unallocated invoices remain approved (معتمدة) until another receipt is allocated. "عرض" (view) on the receipt shows which invoices it was allocated to. Unallocated part of a receipt stays available for later use [S]. Journal entry is created with the receipt; allocating a receipt to an invoice later creates no new entry [S].

## 10. Daftra (Egypt/KSA)
Sources: https://docs.daftra.com/en/?p=6566 (page truncated) [S via search summary]. Article titles seen: "Manually distributing payments to invoices", "Settling Overpaid Invoices", "Auto Pay Invoices if the Client Has Available Credit" [titles only].
Model [S]: setting "automatic client credit distribution" pays oldest to newest; to do it by hand turn it off, Manage Clients > client > "Add Payment Credit" (leave amount empty if credit already exists), then distribute across invoices; credit visible on client profile. Daftra is the only app here with oldest-first as a toggle.

## 11. Stripe Invoicing (mobile-agnostic, API-first)
Source: https://docs.stripe.com/invoicing/apply-payments [V].
- Apply one whole payment to one invoice: payment must be <= unpaid balance, same customer. "You can't apply part of a payment... you can't use a single payment to pay multiple invoices." Workaround for bank-transfer payments: refund to cash balance, then apply across invoices.
- Unapply: on invoice, Payments section > Manage application > unapply, or unapply and re-apply to another open invoice. Invoice returns to Open/Partially Paid.
- "Any payment that isn't applied to an invoice is considered unapplied." Listing unapplied needs API/Sigma; dashboard has no view [V]. Reopening a paid invoice may break downstream sync [V].
Lesson: a hard "one payment, one invoice" constraint pushes users to workarounds.

## 12. Square Invoices
Source: https://square.com/help/us/en/article/6581-request-deposits-with-square-invoices [S].
Deposit and partial payments live on a single invoice (it tracks several payments); "Record Payment" in the Payments section was iOS-only at the time; in-person partial payments limited; invoice transaction appears only when fully paid. No multi-invoice flow. Invoice Simple: nothing found.

---

## Flow 1 patterns (one payment -> many invoices)
- Three models: (a) payment entry with an allocation grid (Zoho, Wafeq, Qoyod, QBO, Daftra) ; (b) many payments made at once (FreshBooks bulk) ; (c) document-driven: select invoices first, then issue a receipt for them (Morning, Xero bank-rec Find & Match [M]). Stripe forbids it.
- Proposal: only QBO Desktop (preference) and Daftra (toggle) auto-apply oldest first. Zoho, Wafeq, Qoyod, Morning are manual. Third-party apps for Xero add "exact match, then oldest" [S].
- Remainder: Zoho "Amount in excess", Wafeq "+ Add overpayment" (blocks save until balanced), QBO credit, FreshBooks Overpayments credit, Morning requires exact total.
- Shortfall: Wafeq "+ Add adjustment" with account (bank fees), QBO "Leave as Underpayment".
- After saving: Zoho list shows Amount vs "Unused Amount"; Qoyod "عرض" per receipt; Morning "מסמכים מקושרים"; Wave negative-bracket amount on the next invoice (confusing).
- Mobile: no research source showed a good mobile "one transfer, many invoices" moment. Zoho Books mobile statement flow exists [S]; Square record payment iOS [S]. This is an open gap; treat as unsolved space.

## Flow 2 patterns (apply unapplied money later)
- Credit lives on customer: QBO "Credits"; FreshBooks credit preselected when adding a payment on an invoice; Xero "Allocate" from overpayment; Wafeq credit note; Daftra client credit on profile; Stripe "Apply payment" by payment ID, whole only.
- Auto-apply options: QBO "Automatically apply credits" setting; FreshBooks apply credit automatically on next invoice; Zoho only via custom function.
- Failure modes (community): credits accumulate unseen; QBO payment hits wrong invoice and leaves stray credit; Xero bulk allocation missing; Stripe unapplied not visible in dashboard.

## Flow 3 patterns (statement date range)
- Two statement types appear repeatedly: Outstanding (open items, as of date) vs Activity (all movements between From and To): Xero [S], Wave [S], Sage [S]. Zoho: range plus Filter By Outstanding Transactions [V].
- Pickers: From/To fields (Wave), "date range" pop-up (Zoho), "requested period" with a choice of basis, document date vs VAT period (Morning ledger) [V], date range or full history (SUMIT) [V].
- No help page I read listed presets (This month / Last month). Treat presets as unverified in any of these apps.
- Complaint [S]: Outstanding dated in past includes later-paid invoices (Xero); no opening balance/total as of date on activity statements (Wave).

---

## Content: labels seen
English: Receive payment; Amount received; Outstanding Transactions; Deposit to / Undeposited Funds; Credits; Automatically apply credits; Leave as Underpayment (QBO). Payments Received; Amount Received; Pay in Full; Received Full Amount; Clear applied amount; Amount used for payments; Amount in excess; Unused Amount (Zoho). Create payment; Paid through; Amount paid; Payment to apply; Amount to apply; Add unpaid invoice; Add overpayment; Add adjustment (Wafeq). Add a Payment; Credits; Prepayments; Overpayments; Credit Note (FreshBooks). Apply payment; Manage application; unapplied (Stripe). Outstanding invoices / Account activity (Wave); Activity / Outstanding statement; Send Statement; Filter By (Xero, Zoho).
Arabic (Wafeq, Qoyod, verified on pages): سندات العملاء (customer vouchers); إنشاء سند قبض (create receipt voucher); دفعة فواتير / دفعة مقدمة (invoices payment / advance); تم الدفع من خلال (paid through); المبلغ المدفوع (amount paid); توزيع المبلغ المدفوع (payment to apply); إجمالي المبالغ الموزعة (total allocated); أضف دفع زائد (add overpayment); أضف تعديل (add adjustment); رصيد للعميل (customer balance/credit); معتمدة (approved invoice); تخصيص (allocation); عرض (view). Zoho Arabic UI exists but labels not read.
Hebrew (Morning, SUMIT, verified): קבלה; חשבונית מס; הפקת מסמך (issue document); מסמכים מקושרים (linked documents); פירוט התקבולים (payment details); תאריך פרעון (maturity date); כרטסת (ledger card); תקופה מבוקשת (requested period); לפי תאריך מסמך; טווח תאריכים (date range); ללא הגבלת תקופה (no period limit); יצוא לקובץ (export). Natural but NOT seen in any page: יתרת זכות (credit balance), תשלום לא משויך, שיוך (allocation) [M].

## Steal / avoid
1. Steal (Wafeq): payment form where the total applied must equal the amount received, with explicit "+ Add overpayment" (becomes customer credit) and "+ Add adjustment" (bank fee) lines; save is blocked until it balances. Removes silent stray credits.
2. Steal (Zoho): per-row "Pay in Full" shortcut plus a live footer (received / used / excess) and "Clear applied amount" reset; list shows Amount vs Unused Amount so leftover is visible later.
3. Steal (Daftra, QBO Desktop): oldest-first as a proposal the person can edit, off-by-default or a visible toggle, never silent. Pair with Xero third-party lesson: match exact amounts before oldest.
4. Steal (Morning): linked-documents view from either side ("مسمכים מקושרים") so a receipt shows its invoices and an invoice shows its receipt; and hard preconditions (same customer, currency) enforced by the selection UI.
5. Avoid (Stripe): one payment = one invoice. Forces refund-to-balance workarounds; unapplied payments invisible in the dashboard. Also avoid Wave's negative bracketed amount on the next invoice as the way to show remainder.
6. Avoid (QBO, Xero): hidden auto-behaviours that mis-apply: ticking an extra invoice or editing Amount re-splits silently and leaves a stray credit; Xero allocation is one overpayment at a time via the contact page. Show the credit on the client ledger card with an "apply to open invoices" action in place.
7. Avoid (Xero Outstanding statement): "as of date" statements that still show items paid later. If offering outstanding vs activity, label which date the balance is as of. Steal (Wave/Zoho): the two-type split, with From/To only for activity; consider Morning's "choose period basis" idea only if Israeli VAT periods matter.
8. Gap to own: none of the apps read had a good mobile one-transfer-many-invoices flow; a ticks-plus-single-amount list with a running "left to apply" counter is unclaimed ground (inference, not observed).

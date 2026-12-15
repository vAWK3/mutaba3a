# MUT-2025 UX: business terms on Income, Expenses, the capture drawer and the desk

ux-architect, 2026-12-14. Draft for Basel's pick (D4). Words come from `settlements.md` (S1-S11), overridden by `~/Work/tools/epic-ops/state/research/MUT-2025-official-names.md` where that file reads a more official source: Output VAT in Arabic is gov.il's **ضريبة الصفقات**, not ضريبة المخرجات. `docs/i18n/glossary.md` did not exist when this was written; when it lands, its words win and the copy deck below changes with it. Wireframes: `wireframes.html` (this folder).

Scope: business profiles only (licensed dealer, company, exempt dealer). Personal profiles keep today's screens and words (MUT-2031); the wireframe's Personal switch shows only that note.

---

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Where a person meets it |
|---|---|---|---|---|
| An amount of income | دخل | Income | הכנסה | Income page rows, client page, drawers |
| Its backing document | المستند | Document | מסמך | row's section (A), second line (B), the row itself (C) |
| Its state | للتحصيل / محصَّل جزئيًا / محصَّل | To collect / Partly collected / Collected | לגבייה / התקבל חלקית / התקבל | tab (A, B), quiet word (C), drawer line |
| A problem on it | متأخر | Overdue | באיחור | rose chip, only when true |
| Money whose document is still owed | للإصدار | To issue | להפקה | section (A), document cell (B), bucket row (C) |
| Money marked never to have a document | بلا مستند | Without document | ללא מסמך | bucket row, last in the list |
| A quote | عرض سعر | Quote | הצעת מחיר | Documents › Quotes only, never in To collect (MUT-1975) |
| A supplier document's state | للدفع / مدفوع جزئيًا / مدفوع | To pay / Partly paid / Paid | לתשלום / שולם חלקית / שולם | Expenses |
| VAT the owner may claim | ضريبة قابلة للخصم | Deductible VAT | מע״מ לקיזוז | Expenses, only beside a tax invoice or tax invoice/receipt |
| Paid with no proof | ينقصها إيصال | Needs receipt | חסרה קבלה | Expenses tab (A, B) or bucket (C) |
| Marked: no receipt will come | بلا إيصال | Without receipt | ללא קבלה | bucket row |
| Accountant register | ذمم مدينة / ذمم دائنة / ضريبة الصفقات / ضريبة المدخلات | Receivables / Payables / Output VAT / Input VAT | חייבים / זכאים / מע״מ עסקאות / מע״מ תשומות | /client-books desk and phone Client books only |

Document names (S1-S4): فاتورة ضريبية / Tax invoice / חשבונית מס; فاتورة صفقة / Transaction invoice / חשבונית עסקה; فاتورة ضريبية/إيصال / Tax invoice/receipt / חשבונית מס/קבלה; إيصال / Receipt / קבלה; إشعار دائن / Credit note / חשבונית מס זיכוי; قسيمة بطاقة / Card slip / שובר אשראי (supplier side).

### Where it lives (no new navigation)

- **Portal:** Income (`/p/$id/owed`, tabs via `?view=`), Expenses, Customers › client page, ✦ More is untouched. The pill stays Home · Income · Expenses · Customers (ADR-486). The desk keeps its own pill Client books · Messages · My books (MUT-1818).
- **Phone:** bar Income · Expenses · keypad · Customers · More for business profiles (ADR-487). Client books stays under More (MUT-1625).
- **Entry points:** the keypad and + Income (capture), the toast after save (ADR-268 offers the document), a row (detail drawer / sheet), bucket rows (bucket drawer), the client page, the accountant desk.
- **Home:** unchanged. No totals, no buckets' money (memory: no totals on home).

What links to what: a row opens its detail drawer (portal, from the inline end) or sheet (phone, from the bottom). The drawer's one primary button is the next step the server's `next` gives (ADR-558): Issue tax invoice / Issue transaction invoice / Issue tax invoice/receipt / Issue receipt / Record payment. Open document goes to the issued-document panel (MUT-1593).

---

## 2. The three alternatives

| | A · Grouped (recommended) | B · One list | C · Document-first |
|---|---|---|---|
| Thesis | Tabs are the states; inside a tab, sections are the documents. Rows stay bare. | One list per state with an All view; the document is each row's own column or second line; a chip only when something is wrong. | The list is the documents; each carries its state as a quiet word; money without a document gathers at the end in bucket rows. |
| Income tabs | To collect (count) · Collected · Documents | To collect · Collected · All · Documents | Documents · Quotes, with an All / To collect / Collected switch |
| Where the document shows | section heading (with count and per-currency subtotal) | Document column / phone second line | the row's title |
| Where the state shows | the tab; Partly collected under the amount | the tab; in All, Collected under the amount | a quiet word per row; Overdue as a chip |
| To issue / Without document | a section in each state tab / bucket row at the end of Collected | the Document cell reads «للإصدار»; Without document as a bucket | two bucket rows after the documents |
| Expenses | To pay · Paid · Needs receipt; sections by document; section heading carries Deductible VAT | To pay · Paid · All · Needs receipt; Deductible VAT column; Needs receipt chip in All | documents with state words; Needs receipt and Without receipt as bucket rows |
| Best at | calm scanning; Basel's grouped-over-chips pick | scanning by date across everything | matches the accountant's and the law's view |
| Costs | one tap to switch state; a row with two documents (tax invoice + receipt) sits under its first | more on every row; the document repeats per row | a state word on every row; "who owes me" is a filter away |
| Learns from | Morning's accounting / non-accounting grouping; Qoyod's status order (only Overdue is a problem); MUT-1360 pick C | Zoho / Qoyod invoice lists | Morning's document list; MUT-1650 bucket rows |
| Memory rules | fits no-clutter, status-only-when-wrong | per-row Needs receipt / Overdue chips lean against no-clutter | per-row state word leans against status-only-when-wrong |

**Recommendation: A.** It is the only one where every row stays bare and both facts are still always visible: the state is the tab you are on, the document is the section you are in. That is "grouped over per-row chips" (feedback-no-clutter, MUT-1360) and "status only when wrong" (only Overdue gets a chip) at once, and it puts the per-currency subtotals where they are allowed (the Income page, never Home). Its cost, one tap to the other state, is what Basel already accepted on MUT-1360.

---

## 3. Journey

- **First time on a business profile after the switch (flag `business_terms`):** Income opens on To collect. The words changed; the rows did not. No announcement banner (calm; minimal copy). The housekeeper updates guides and the help glossary.
- **Daily, owner at the desk (portal):** opens Income › To collect, reads sections top-down: tax invoices waiting, transaction invoices waiting, To issue. Overdue rows are the only coloured thing. Clicks a To issue row, Issue tax invoice, the row moves into the Tax invoice section with a flash (spatial consistency). A payment arrives: Record payment; full → the row leaves for Collected; part → stays with "Partly collected · of ₪5,900".
- **On the go (phone):** keypad → amount → details sheet with "VAT included" switch (hidden for exempt dealers) → Save → toast "Saved · Issue tax invoice". Income on the phone mirrors the chosen alternative.
- **Supplier bill in hand:** Expenses › To pay shows supplier documents not yet paid; Record payment moves it to Paid. Deductible VAT shows only in the tax invoice and tax invoice/receipt sections.
- **Month end:** Needs receipt tab (A, B) or bucket (C): Attach receipt or No receipt (with Undo).
- **The accountant (portal desk, phone Client books):** opens a client's book; the band shows Receivables, Payables, Output VAT, Input VAT per currency; tabs Receivables · Payables · VAT; read only.
- **Hundredth time:** the tab and the section order never move; the count on To collect tells whether to look at all.

---

## 4. Flows (happy path and edges)

### F1 Record what a client owes, with VAT (MUT-2028, MUT-2033)
1. + Income (portal) or keypad (phone). Drawer/sheet opens with To collect | Collected (the capture kind, in the new words).
2. Amount. Under it a checkbox **VAT included**, ticked the first time, then the profile's last choice (D2). The issue drawer's own control is a checkbox ("Prices include VAT"), so this reuses its pattern.
3. Unticked: one line under it, "+ VAT 18% ₪765 · Total ₪5,015". Ticked: "VAT ₪648.31". Figures, no sentence.
4. Customer, What for, Due date (To collect only). Save.
5. The row flashes in place (To issue section / To issue bucket); the toast offers the document: "Saved · Issue tax invoice" (exempt: "Issue transaction invoice"; Collected: "Issue tax invoice/receipt", exempt "Issue receipt").

Edges: exempt dealer (no VAT control, no VAT line anywhere); currency other than ₪ (the VAT line uses the row's currency; foreign currency VAT follows ADR-544 at issue); amount 0 or empty (Save stays, field error under the amount, as today); offline on the phone (the sheet saves to the outbox as today; the row shows with the existing waiting mark); the server refuses (banner at the top of the drawer body, DESIGN.md); a second device sees the row on next load; Undo is the toast's Delete-free path: the row can be edited or voided from its drawer as today.

### F2 Issue from a To issue row
Row → drawer: big amount, then one line "To issue · To collect" (two facts, one line), What for, Date, Due date. Primary: Issue tax invoice. The row moves into Tax invoice (A), its Document cell fills (B), it leaves the To issue bucket and joins the list (C). Toast "Issued · Tax invoice 0148 · Open document".
Edges: issuing not set up (the button opens the existing setup step; MUT-566 owns allocation); allocation pending (the existing hold, MUT-2004); plus-VAT Owed issues net + VAT, included issues gross (fixes the $4,250 bug).

### F3 Record a payment
Drawer → Record payment → pane swap (not a drawer on a drawer) with Amount received prefilled with what is left and a "Full amount ₪x" text button. Save.
- Full on a tax invoice → a receipt is issued; row → Collected, doc line "Tax invoice 0141 · Receipt 0093".
- Full on a transaction invoice → tax invoice/receipt (exempt: receipt); row → Collected.
- Part → stays in To collect, "Partly collected · of ₪5,900".
- Overpayment: capped at what is left (the rest is unapplied money, ADR-373, unchanged).

### F4 Quotes
Documents › Quotes (A, B) or the Quotes tab (C). Rows: Quote QT-0007, client, Valid until, amount; Expired as a neutral chip; Converted 50% as a quiet word. Never in To collect, never in a subtotal.

### F5 Expenses
- A supplier tax invoice with no payment is To pay (D3: the Bill model on every business profile, ADR-480). Record payment → Paid.
- Paid with no document → Needs receipt; Attach receipt (moves it into Paid › Receipt) or No receipt (moves it to the Without receipt bucket; toast with Undo).
- Deductible VAT: only beside tax invoice and tax invoice/receipt; a receipt, transaction invoice or card slip alone shows "—". Exempt dealers: no VAT column at all.

### F6 Client page
Header: name, "To collect ₪2,950" per currency, Overdue chip if any. Below, the chosen alternative's income list filtered to that client, plus Documents.

### F7 Accountant desk
Band (per currency, never summed): Receivables, Payables, Output VAT, Input VAT (exempt client: the VAT two are hidden). Tabs Receivables · Payables · VAT. Rows open read-only drawers that use the formal words. The desk still never shows Without receipt rows, only aggregates (ADR-258).

---

## 5. State inventory

| Screen | States |
|---|---|
| Income (each tab) | seeded; loading (skeleton rows); empty (scene `[D? still: income-empty]` + "No income yet" + "+ Income"; To collect empty: "Nothing to collect", no action); unreachable (error banner + Retry); offline phone (one quiet "Offline" line, last loaded list); exempt dealer (no tax invoice names, no VAT); one currency vs several (subtotals stacked per currency); a row just saved/issued/paid (flash) |
| Income row | To collect; Partly collected; Collected; + Overdue; To issue; Without document (bucket only); with receipt number; foreign currency |
| Documents / Quotes | all; quotes; credit note rows (negative, no state); expired quote; partly converted quote; empty |
| Expenses (each tab) | as Income; Needs receipt empty (scene `[D? still: expenses-empty]`); Without receipt bucket hidden when empty |
| Expense row | To pay; Partly paid; Paid; + Overdue; Needs receipt; Without receipt; Deductible VAT present / "—" / hidden (exempt) |
| Capture drawer / sheet | To collect / Collected; VAT included on / off (with the computed line); exempt (no control); amount empty; server error banner; saving (busy button) |
| Income detail drawer | To issue (Issue + Record payment); documented open (Record payment + Open document); Collected without document (Issue tax invoice/receipt); Collected (Open document only); payment pane; read-only (desk) |
| Bucket drawer | To issue; Without document; Needs receipt; Without receipt (rows only; the existing currency switch and CategoryBars for expenses stay) |
| Client page | with / without To collect; Overdue chip; tabs as Income |
| Desk | band with 2 or 4 stats; Receivables / Payables / VAT tabs; exempt client; error; loading |
| Toast | Saved · Issue …; Issued · … · Open document; Payment recorded · Open document; Saved · Undo (No receipt) |

---

## 6. Copy deck (ar / en / he)

Draft; all of it passes `arabic-copy-pass` and Basel's glossary approval (D1) before any string ships.

| Key (proposed) | ar | en | he |
|---|---|---|---|
| state.toCollect | للتحصيل | To collect | לגבייה |
| state.partly | محصَّل جزئيًا | Partly collected | התקבל חלקית |
| state.collected | محصَّل | Collected | התקבל |
| state.overdue | متأخر | Overdue | באיחור |
| state.toPay | للدفع | To pay | לתשלום |
| state.partlyPaid | مدفوع جزئيًا | Partly paid | שולם חלקית |
| state.paid | مدفوع | Paid | שולם |
| doc.TAX_INVOICE | فاتورة ضريبية | Tax invoice | חשבונית מס |
| doc.TRANSACTION_INVOICE | فاتورة صفقة | Transaction invoice | חשבונית עסקה |
| doc.TAX_INVOICE_RECEIPT | فاتورة ضريبية/إيصال | Tax invoice/receipt | חשבונית מס/קבלה |
| doc.RECEIPT | إيصال | Receipt | קבלה |
| doc.CREDIT_NOTE | إشعار دائن | Credit note | חשבונית מס זיכוי |
| doc.CARD_SLIP | قسيمة بطاقة | Card slip | שובר אשראי |
| doc.QUOTE | عرض سعر | Quote | הצעת מחיר |
| place.toIssue | للإصدار | To issue | להפקה |
| place.without | بلا مستند | Without document | ללא מסמך |
| exp.needsReceipt | ينقصها إيصال | Needs receipt | חסרה קבלה |
| exp.withoutReceipt | بلا إيصال | Without receipt | ללא קבלה |
| exp.dedVat | ضريبة قابلة للخصم | Deductible VAT | מע״מ לקיזוז |
| tabs.documents / quotes / all | المستندات / عروض الأسعار / الكل | Documents / Quotes / All | מסמכים / הצעות מחיר / הכל |
| row.left / row.of | باقي / من | Left / of | נותרו / מתוך |
| col.dueDate | تاريخ الاستحقاق | Due date | לתשלום עד |
| row.dueShort (phone) | حتى | Due | עד |
| capture.title | دخل جديد | New income | הכנסה חדשה |
| capture.vatIncluded | شامل الضريبة | VAT included | כולל מע״מ |
| capture.vatLine | + الضريبة 18% {vat} · المجموع {total} | + VAT 18% {vat} · Total {total} | + מע״מ 18% {vat} · סה״כ {total} |
| action.issueTI | إصدار فاتورة ضريبية | Issue tax invoice | הפקת חשבונית מס |
| action.issueTrI | إصدار فاتورة صفقة | Issue transaction invoice | הפקת חשבונית עסקה |
| action.issueTIR | إصدار فاتورة ضريبية/إيصال | Issue tax invoice/receipt | הפקת חשבונית מס/קבלה |
| action.issueReceipt | إصدار إيصال | Issue receipt | הפקת קבלה |
| action.recordPayment | تسجيل دفعة | Record payment | רישום תשלום |
| pay.amountIn / amountOut | المبلغ الذي وصل / المبلغ المدفوع | Amount received / Amount paid | הסכום שהתקבל / הסכום ששולם |
| pay.full | كامل المبلغ {amount} | Full amount {amount} | הסכום המלא {amount} |
| toast.saved / issued / paid | حُفظ / صدرت · {doc} {no} / سُجّلت الدفعة | Saved / Issued · {doc} {no} / Payment recorded | נשמר / הופקה · {doc} {no} / התשלום נרשם |
| empty.collect / pay | لا شيء للتحصيل / لا شيء للدفع | Nothing to collect / Nothing to pay | אין מה לגבות / אין מה לשלם |
| desk.receivables / payables | ذمم مدينة / ذمم دائنة | Receivables / Payables | חייבים / זכאים |
| desk.outputVat / inputVat | ضريبة الصفقات / ضريبة المدخلات | Output VAT / Input VAT | מע״מ עסקאות / מע״מ תשומות |
| quote.validUntil / expired / partConverted | ساري حتى / منتهي / حُوِّل {pct}% | Valid until / Expired / Converted {pct}% | בתוקף עד / פג תוקף / הומרו {pct}% |

Retired on business profiles (stay on personal): المستحق / Owed / חוב פתוח; المستلَم / Received / התקבל as a capture kind name is replaced by محصَّل; مسدّد / Settled / מסולק; لم يُدفع / Unpaid / לא שולם; تأخّر الدفع (→ متأخر); طلب دفع / Payment request / דרישת תשלום (→ Transaction invoice); phone להנפקה (→ להפקה).

---

## 7. Decisions (each with its principle and example)

1. **Two facts, two places** (A: tab + section). Principle 8 *Says only what's needed* and Apple *Simplicity*: a row never carries a compound word like "Invoiced-unpaid". Research: Morning keeps the document type and "open until receipts cover it" apart; Daftra separates quote statuses from invoice payment statuses.
2. **Only Overdue is coloured.** Principle 5 *Calm*; memory status-only-when-wrong. Research: Qoyod's order draft → approved → partly paid → paid → overdue, where only overdue is a problem.
3. **Quotes never in To collect, never in a subtotal.** Principle 3 *Fewest decisions* (no "is this real money?" question). Research: Morning classes quotes non-accounting; MUT-1975 decision.
4. **VAT included is a checkbox under the amount, remembered per profile, hidden for exempt dealers.** Principle 2 *Nothing to set up* (default = today's behaviour, then the last choice) and Apple *Familiarity* (same control as the issue drawer). Research: SUMIT's per-document toggle; Kol Zchut: an exempt dealer never adds VAT.
5. **The computed VAT line is figures only.** Principle 8; memory minimal-ui-copy and no-explainer-hints.
6. **The next step is one primary button the server decides** (ADR-558 `next`). Principle 3; Apple *Agency*.
7. **Rows move, they don't vanish** (flash in the new section/tab, toast with Open document). Principle 6 *Feels physical*, Apple *spatial consistency*; reduced motion = 150 ms fade.
8. **Payment is a pane inside the drawer, not a second drawer.** DESIGN.md "Panes inside a drawer"; Apple *spatial consistency*.
9. **Deductible VAT only beside a tax invoice or tax invoice/receipt; "—" otherwise; absent for exempt dealers.** Principle 8; VAT Law s.38 (input VAT needs a tax invoice).
10. **Formal register only on the desk and phone Client books.** Principle 7 *Arabic first, labels people use themselves*: owners never read ذمم مدينة / חייבים. Research: Morning's "חייבים" lives in its reports, not on its document list.
11. **Per-currency subtotals in section heads on Income/Expenses, never on Home, never summed across currencies.** ADR-004; memory no-totals-on-home.
12. **Undo instead of confirm for No receipt.** Principle 3; DESIGN.md toast with Undo.
13. **Phone mirrors the portal's grouping with the same order.** Principle 4 *Survives interruptions* (the same place on every device); memory design-desktop-and-phone.
14. **Accessibility:** rows ≥ 60 px, text buttons ≥ 44 px; the Overdue chip is a word, never colour alone; section headings are `h2` so VoiceOver can jump by section; amounts in `<bdi>`.

---

## 8. Placeholders for the moments-designer (after Basel's pick)

- `[D? still: income-empty scene]`, `[D? still: expenses-empty scene]`: existing empty-state scenes may already fit; check `assets/illustrations/source` first.
- `[D? icon]` on bucket rows: the existing receipt / tax-invoice icons from the set (DESIGN.md bucket rows), no new icon expected.
- Motion candidates: a row moving from To issue into its document section after Issue; a row leaving To collect on a full payment. Haptic candidate (phone): success on Issue and on a full payment, same frame as the flash.
- Labelled boxes in the wireframe (`[alert]`, `[offline]`, `keypad`, `[✦ icon]`, `[you]`, bar items) stand for icons that already exist in the set.

---

## 9. Conflicts with memory rules and product questions

- **C** puts a state word on every row: against feedback-status-only-when-wrong. **B** puts Needs receipt (and Without document, if kept on rows) chips on rows in All: against feedback-no-clutter. A breaks neither.
- **Output VAT in Arabic:** settlements S9 says ضريبة المخرجات; gov.il uses **ضريبة الصفقات** (official-names research). The wireframe uses gov.il's. Note the trap: «صفقة» also appears in «فاتورة صفقة». Glossary decision (D1).
- **Is money behind a transaction invoice "To collect" / a Receivable?** For the owner yes (they are chasing it). In the accountant's books a 300 posts nothing (ledger-plan: 300 = linked, no tax event). The wireframe counts it in the desk's Receivables; the accountant may expect it out. New product question (D5).
- **Needs receipt vs a paid tax invoice:** the needs-receipt SQL counts a TAX_INVOICE file as proof; Books check's PROOF_KINDS does not. Which one does the new Paid / Needs receipt follow? Product question (D6); the wireframe avoids the case.
- **Capture kind words:** the capture toggle Owed | Received becomes To collect | Collected on business profiles. Part of D1.
- **VAT included default:** D2 (ticked first time, then remembered) is used in the wireframe; the walkthrough unticks it to show the plus-VAT figures.
- **Company** is an entity, not a VAT status (official-names research); it behaves as a licensed dealer here. No third VAT type is offered.
- Technical (no Basel decision): the he-glossary lint must allow חייבים / זכאים on accountant surfaces only (S9).

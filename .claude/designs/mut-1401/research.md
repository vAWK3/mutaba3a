# MUT-1401 Money in: research (cheques)

Date 2026-12-08. Legend: **[V]** read on a live page this session; **[S]** secondary or search-snippet only; **[K]** my own knowledge, unverified. Gaps are stated, not filled.

## 1. The person's life

- **Post-dated cheques are mainstream.** Bank of Israel: cheque volume about NIS 640bn in 2025, roughly 5% of main payment instruments [S, Walla: https://finance.walla.co.il/item/3866218]. Bizportal reports the same 640bn figure [S].
- **New since 2026-09-02: banks take post-dated cheques by phone photo.** Up to NIS 100,000 per cheque, up to 13 months out; only payee-only and crossed cheques; the customer keeps the paper, the bank stores the image and presents it on the due date; MICR data and maturity date are shared between banks to stop double presentation [V, Mizrahi-Tefahot https://www.mizrahi-tefahot.co.il/online-banking/deferred-check-app/; V, Walla; S, Ynet https://www.ynetnews.com/article/f7x57uki4]. Mizrahi limit: NIS 100k/month private, 500k/month business [V]. Rollout gradual, full in October [V, Walla]. Before this only cheques due now could be photographed. Leumi app today: 100k per cheque, 150k/500k daily, 300k/1M monthly (private/business) [V, https://www.leumi.co.il/Lobby/mobile_check_deposit/38726/].
- **Implication for MTB3A:** a cheque can now be deposited weeks before maturity while the business still holds the paper. So "deposited" and "cleared" are far apart in time, and the bank (not the business) presents it on the due date. The "to clear" list is a real waiting list, not a same-week chore.
- **Bounce reality.** Bank can be asked to re-present; a returned cheque can go to Hozaa Lapoal (enforcement office) [S, Makor Rishon https://www.makorrishon.co.il/good-to-know/article/273918]. Advice to small sellers: take cheques only from the customer personally, no endorsed third-party cheques, photograph the customer's ID with the cheque [S, same]. Risk when you are paid with a post-dated cheque and the drawer endorses it onward [S, Ynet]. Account with 10 refused cheques in 12 months is restricted for a year [S, Bank of Israel https://boi.org.il/q-a/מידע-ושרות-לציבור/שיקים-ללא-כיסוי/]. A restricted drawer is a signal worth keeping per customer (idea, not a source claim).
- **Bank-side tracking exists but is per-bank.** Leumi business: pull deposited post-dated cheques (collection, security, MASAN types) and a returned-cheques report [S, https://www.leumi.co.il/he/Articles/43319]. It only shows what is already deposited, in that one bank, not the undeposited bundle in the drawer.
- **Palestine:** returned cheques were about 11.6% by count and 7% by value of cheques cleared in 2017 (PMA via Al Jazeera) [S, https://www.ajnet.me/ebusiness/2017/11/23/الشيكات-المرتجعة-أرق-الاقتصاد]; a Nablus trader had 80% of credit sales on cheques [S, same]. Old figure, directional only.
- **GAP:** I found no source on how small firms track cheques today (notebook, Excel, accountant) or what it costs. Search returned nothing usable. Do not state this as fact; it needs interviews (Basel's accountant contacts) or a PostHog/in-app question. Bank fees on a bounce were not found either.

## 2. Similar apps

### morning / Green Invoice (IL) [V, two help pages]
- App flow: Income, plus, Receipt; in "payment method" add **one line per cheque**; each line opens a dialog for cheque details and "the relevant date" [V https://www.greeninvoice.co.il/help-center/app-checks-receipt/]. Web: "פירוט התקבולים", one line per cheque with its maturity date "תאריך הפרעון" [V https://www.greeninvoice.co.il/help-center/receipt-checks/].
- One receipt for several cheques (and for several invoices): yes. Exempt dealers and non-profits stop at the receipt. Licensed dealers and companies issue a **tax invoice per cheque on its maturity date**, from that cheque's row; the receipt auto-closes once all invoices exist [V].
- States, list/filter of cheques to clear, bounce handling, scanning: **not documented** on those pages; the dialog's exact fields are not listed [V]. The document, not the cheque, is the unit; the date reminds you when to invoice, not when to deposit.
- Reviews: not gathered (no reachable review text on cheques).

### iCount, EZcount, Rivhit, Invoice4u (IL) [S, gap]
- No official help article on post-dated cheque reports found. Hasolidit forum: iCount recommended as cheap and simple, Rivhit for complex setups, EZcount well-reviewed [S https://www.hasolidit.com/kehila/threads/מחפש-ספק-לחשבונית-דיגיטלית.13584/]. Hashavshevet not reached. Treat all four as unknown; a next step is a trial account for iCount and Rivhit.

### Daftra (Arab market, Cheque Cycle) [V https://www.daftra.com/en/cheque-cycle]
- Payable cheques: register a chequebook linked to a bank account; fields issue date, due collection date, bank account, receiving account, cheque number per book.
- States (payable): Issued, Delivered, Collected, Rejected, Cancelled. Edit before delivery; after delivery only description. A deposited collection cannot be undone.
- Receivable: record incoming, document collection or rejection; reverse the entry if funds missing; **endorse** to another party. Reports split incoming/outgoing, group by book/year/month, summary or detail; filter by status; activity log (who, when). No alerts mentioned.

### Qoyod (KSA) cheque template [V https://www.qoyod.com/en/templates/cheque-tracking-log/]
- A template, not the product flow. Columns: cheque no., bank, last 4 of account, issue date, due date, amount, party, type, status, deposit-slip no., notes, plus suggested "return charges".
- States: Issued, Deposited, Collected, Returned (outgoing also "Cleared"). Post-dated incoming sits in a deferred-cheques account, moves to "under collection" on the due date; on return the receipt entry is reversed, the customer balance restored, bank charges booked. Advice: sort by due date daily; deposit cheques due today or tomorrow; for outgoing, check balance 7 days ahead.

### Wafeq (UAE) [S via search snippet; page blocked 403 https://help.wafeq.com/hc/en-ae/community/posts/26050416623132-PDC-Process]
- Staff forum answer: cheque recorded in an intermediate account when received, reconciled when the bank clears it, status kept in case it bounces. Informal, unverified.

### Zoho Books (global) [V bounce page; S for the rest]
- Receive: record payment with deposit-to **Undeposited Funds**; when it clears, transfer to the bank [S, https://www.zoho.com/books/kb/invoices/record-payments-made-via-cheque.html].
- Bounce is **manual and accounting-heavy**: make a liability account "Dishonored Payments", post a deposit-from-it and an expense for the bank fee, **delete the original payment**; invoice reverts to Overdue or Sent [V https://www.zoho.com/books/kb/banking/bounced-check.html]. Post-dated cheques: no official flow; a paid third-party extension exists [S https://marketplace.zoho.com/app/books/post-dated-cheque-for-zoho-books].

### QuickBooks [S, snippets]
- Desktop has a "Record Bounced Check" action: marks invoices unpaid, deducts bank fee, can create a fee invoice for the customer; requires the payment not be in Undeposited Funds and the method to be Check; else a manual journal entry [S https://quickbooks.intuit.com/learn-support/en-us/receive-payments/record-a-bounced-check-using-an-invoice/01/186349]. Online is a workaround with service items and new entries rather than reopening.

### Vyapar / Khatabook (India) [S, weak]
- Marketing pages only: "open cheques" to deposit or withdraw and close, plus cancel; mentions bounced and direct cheque transfer. No official screen-level doc found. Khatabook not found at all. Open/closed as a two-state model is [S]. Tally has a full cheque register with pending-printing report [S https://help.tallysolutions.com/docs/te9rel51/Banking/Cheque_Management.htm]; Chequebook Ledger app offers reminders before issued/received dates [S https://apps.apple.com/in/app/id1669159803].

### Cross-app answers
- **Inferred vs asked:** none of the reachable docs infer anything from a photo. Everything is typed.
- **OCR/MICR scan in invoicing apps:** none found. Banks do it (deposit photo); accounting apps do not [S, absence of results].
- **Multi-cheque receipt:** only morning documented (line per cheque).
- **Reviews:** not gathered for any app (no review text reached). State as an open gap.

## 3. Words

Arabic forms below are [K] (Levantine and Israeli-Arab usage) unless noted; Hebrew terms [V] where seen in morning/bank pages.

| Concept | Arabic (Levantine, natural) | Hebrew | English |
|---|---|---|---|
| cheque | شيك (pl. شيكات) | שיק / צ'ק (both used; morning writes צ'ק, banks שיק) [V] | cheque |
| post-dated | شيك مؤجَّل / شيك بعدين | שיק דחוי [V] | post-dated cheque |
| to clear | بانتظار الصرف | ממתין לפירעון | to clear |
| deposit | إيداع / "أودعته" | הפקדה [V] | deposited |
| cleared | انصرف / تم صرفه | נפרע | cleared |
| bounced | راجع (everyday) / مرتجع (formal) | חזר / שיק חוזר [V] | bounced / returned |
| drawer | الساحب (صاحب الشيك) | משלם / נמשך על חשבון (בעל החשבון) | drawer |
| payee | المستفيد | מוטב [V] | payee |
| maturity date | تاريخ الاستحقاق / "تاريخ الصرف" | תאריך פירעון [V] | maturity date |
| bank / branch / account | بنك / فرع / حساب | בנק / סניף / חשבון | bank / branch / account |
| cheque number | رقم الشيك | מספר שיק | cheque no. |

- "راجع" is what a shop owner says ("الشيك رجع"); recommend it as the visible state label, with «مرتجع» only in documents. Confirm with Basel.
- Payee-only crossed: למוטב בלבד + קרוס [V, Mizrahi]; Arabic [K] «للمستفيد فقط»; skip unless needed.
- Palestine/Gulf sources say "شيك مرتجع" and "شيك بدون رصيد"; Israeli Arabic banks use «شيكات بدون رصيد» (Bank of Israel Arabic page, https://boi.org.il/ar/أسئلة-وأجوبة-לא-סופי/خدمات-للجمهور/) [S].

## 4. Israeli cheque layout and MICR

- Standard cheque 501 (Bank of Israel): size 160x72 mm, 16 mm free strip at the bottom for the magnetic line [V, https://www.boi.org.il/media/ymdfb5qq/501.pdf, read with pdftotext].
- Line is **CMC-7** per ISO 1004-1:2013, up to **35 characters**, digits and symbols only, no letters [V]. The line is **duplicated in readable print** under the branch details [V]. Printed date is micro-print [V]. Lower-case reading: a phone photo has two chances (print and magnetic font), and CMC-7 glyphs are OCR-hard because they are tall barcode-like bars [K].
- Clearing-file field sizes (standard 513): bank 5, branch 3, account 10 digits, cheque number 10 digits [S, snippet; extraction was garbled, do not rely]. Cheque-number field of 10 digits is also from the 513 snippet [S].
- **Field order on the line: not verified.** The commonly seen layout, left-to-right, is cheque number, bank, branch, account, matching the brief [K]. Order and symbol separators must be checked against a real cheque photo before building the parser.
- Payee, amount, date, drawer name are printed or handwritten, not in the MICR. Handwriting (amount, date, payee) is the unreliable part; the MICR digits are the reliable part, with cross-check: bank code must be a known bank, branch 3 digits, amount in words versus digits [K, design suggestion].
- How reliably from a phone photo: **no source found**. Banks do it in their apps but publish no accuracy or tips [V, Leumi page lists none]. Plan: treat reading as a suggestion, every field editable (already decided), validate bank/branch against a list, test on at least 30 real cheques across banks and lighting before promising it.

## 5. Steal / avoid

1. **Steal: one receipt, a line per cheque, each with its own maturity date (morning).** Matches "one receipt with several cheques". Avoid its gap: no state or list for the cheques, only a nudge per row.
2. **Steal: "to clear" list sorted by due date, deposit-soon highlight (Qoyod template).** Plus a quiet "deposit today/tomorrow" cue, adapted to the new bank-app deposit (deposit may be earlier than maturity).
3. **Steal: the same record for received and issued cheques, split by direction, with an activity log of who did what and when (Daftra).** Avoid its chequebook-per-bank-account weight on the issuing side for a freelancer: ask number and date only, bank account optional.
4. **Avoid: bounce as accounting surgery (Zoho: liability account, delete the payment, expense entry; QuickBooks: journal or service items).** Our rule is better: the receipt stays, the bounce is a visible entry, the amount is owed again. Also take Qoyod/QuickBooks' optional "bounce fee" field, but only if Basel wants it.
5. **Avoid: Undeposited Funds as a user-visible concept (Zoho, QuickBooks).** Users must not learn it. Our "to clear" state replaces it. Note QuickBooks refuses its bounce feature once a payment has been moved into Undeposited Funds: state must not block the bounce action.
6. **Avoid: typed everything.** None of the reviewed invoicing apps infer from a photo; scanning is a differentiator, not a table-stake. Banks prove it can be done on a phone, but publish no accuracy, so keep review-before-save.
7. **Open product risk:** because banks now present a deposited post-dated cheque by themselves on the due date, the "deposited" step can be the user's last action. "Cleared" should be confirmable in one tap (or by a quiet prompt on the due date), not a form.

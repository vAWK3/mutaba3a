# MUT-2005 research: keep customers paying, saved items, repeat documents, data in and out

Date: 2026-12-18. Researcher: product research agent. Status: input for the planner, not a decision.

Evidence labels: **[verified]** = I fetched the live page in this session. **[secondary]** = seen in a search summary or a third-party page, not fetched. **[memory]** = from prior knowledge, not checked today. Competitor wording is described, never copied. Arabic and Hebrew phrases below are drafts for the `arabic-copy-pass` skill, not approved copy.

---

## 1. The person's life

Who: a freelancer, a small firm, or a one-person business in the Arab community in Israel or in Palestine, usually Arabic-speaking, with a Hebrew-reading accountant. They issue documents and chase money from their phone (WhatsApp is the office), and sit at a laptop at month end or before the accountant's deadline.

| Need | When and where | What they do today | What it costs |
|---|---|---|---|
| Remind a customer | Walking out of a meeting or at day end, phone. Sees the overdue row, hesitates, then types a WhatsApp from memory | Free-typed WhatsApp, sometimes a phone call, sometimes nothing because it feels rude. The amount and the document are re-typed or screenshotted | Late money. Awkwardness delays the first nudge by weeks. No record of who was reminded or when |
| Saved items | Every time a document is written. Phone or laptop | Copy an old document, retype the line, or keep prices in a Notes app or spreadsheet. Wrong VAT type or old price slips in | Slow issuing, inconsistent prices, VAT mistakes the accountant fixes |
| Repeat a document | Monthly or quarterly retainers, rent, subscriptions. Laptop on the 1st | Calendar alarm, duplicate last month's document, change the date. Forgetting means a month unbilled | Missed or late billing; a duplicate-and-edit error can repeat a wrong amount |
| Import and export | Switching tools, or sending lists to the accountant. Laptop | Retype customers, or send the accountant a screenshot or an Excel they build by hand | Hours of retyping; accountant asks for exports repeatedly |
| Customer accepts a quote | After a site visit or a call. Customer's phone, often in WhatsApp | Customer replies "ok" in WhatsApp or a voice note, or signs a paper | No clean proof of what was agreed; disputes about price and date |
| Business papers | When a new client (a company or public body) asks for them, or at renewal. Phone, in a hurry | Photos in the gallery, PDFs in email, asked from the accountant each time | Missed expiry means the client withholds 30 percent or more at source, or refuses to onboard. Hunting costs days |
| Returned cheque | When the bank notice or the depositor's statement arrives. Phone or laptop | Remembered or noted in WhatsApp to self. The cheque is still counted as received | Books overstate income; the reason (no funds, stopped, expired) is lost, so the follow-up is wrong; the fee is never booked |
| Free calculators | A person googling "VAT calculator" or "שוטף + 60 מתי משלמים" on a phone | Calculator app, manual month-end arithmetic | Wrong dates; these are the entry searches the website can own |

Two truths that shape everything: the person fears being rude to the customer more than they fear the cost of lateness, and they do not trust automation near tax documents.

---

## 2. Similar apps (what I actually found)

I could fetch only some help pages. Everything not fetched is labelled.

**Morning (Green Invoice), greeninvoice.co.il** (Israeli market leader)
- Payment reminders, email or WhatsApp, before and/or after the due date, set per document or as account defaults. [verified] <https://www.greeninvoice.co.il/help-center/set-payment-reminders/>
  - Defaults saved in settings, overridable per document at issue time; email text editable; a reminder is skipped if the document was closed manually or a receipt was issued; Shabbat or holiday sends move to the next day; recurring reminders need a higher plan.
- WhatsApp reminder specifics. [verified] <https://www.greeninvoice.co.il/help-center/whatsapp_pay_reminder/>
  - An "immediate reminder" button (clock icon) on an overdue document: choose WhatsApp, confirm the customer's mobile number, preview shows how many messages it will cost, send.
  - Fixed Meta-approved template in the document's language: attaches the document, names the business, the customer, the document number and due date, asks to settle soon, says to ignore if already paid; a pay button if a payment plugin exists. The customer cannot reply (sent from Morning's verified account). Up to 5 numbers for an immediate reminder. Sold as prepaid message packs (20 ILS for 100, before VAT, at fetch time). Owner account only.
- Quote flow ("Proposal Plus"). [verified] <https://www.greeninvoice.co.il/help-center/proposals-plus/>: the quote is a link (email, WhatsApp, copy); the customer approves and signs digitally; approver details appear on the quote; an approved quote is locked and cannot be deleted; a green plus on approved quotes issues the next document without retyping. Page is silent on expiry and on owner notification.
- Customer import. [verified] <https://www.greeninvoice.co.il/help-center/clients-import-other/> (CSV only, sample template download, map each column to one field, preview, "save and finish", list updates after a few minutes; opening balance in a balance column with minus for debit; name is the only mandatory field; several emails comma-separated, no spaces; foreign customers need a country code.)
- Items import and export. [verified] <https://www.greeninvoice.co.il/help-center/import-items/>: an item is name or SKU, description, price, ISO currency. VAT treatment and archiving are not on that page. A separate guide for adding saved items to a document exists; I did not fetch it.
- Recurring documents: I could not find a help article; treat as [unknown].
- Reviewers: general reputation for ease for the self-employed; complaints in Israeli forums about price increases and plan gating (memory, weak).

**iCount, icount.co.il / icount.net**
- iQR spec on documents. [verified] <https://help.icount.co.il/expenses/iqr> (full field list in section 9).
- Retainer (recurring) document. [verified] <https://icount.net/help/invoicing/retainer>: Documents, New, Retainer; type is tax invoice or pro-forma; pick the customer; start date; repeat "every N months"; days to pay; income type; currency; email and receipt options; optional payment link if a card gateway is linked; dynamic placeholders in the description (month text, year, previous month number). The system issues retainer invoices **automatically once a day at 3 pm** and sends them immediately; when paid it records the payment and issues receipts automatically. This is exactly the silent auto-issue the epic rejects.
- Reminders, quote acceptance, import: I found no iCount page. [unknown]; do not assert.

**Rivhit, EZcount, Sumit**: searches returned nothing usable for recurring, reminders or import. Everything I could say about them is [memory] and I will not state it as fact. Sumit and EZcount are positioned as low-cost or free tiers for small Israeli businesses (only a vendor-comparison page said so, [secondary]). Recommendation: the planner spends 30 minutes in a trial account of each if a feature decision depends on them.

**Zoho Invoice** (best-in-class for quotes)
- Estimate acceptance. [verified] <https://www.zoho.com/au/invoice/help/estimate/estimate-accept.md>: two routes. The customer accepts in a portal (can negotiate, comment, accept or decline) and the estimate status updates; or the owner marks it "Accepted" by hand after a verbal or email yes. The estimate must be sent (or marked sent) first. Accepted means ready to convert to an invoice. Page is silent on expiry and timestamps.
- Item tax preference: taxable or non-taxable per item with an exemption reason, overridable per line. [secondary]

**QuickBooks**
- Recurring templates have three modes: Scheduled (auto-create), Reminder (put it on a to-do and the person creates it), Unscheduled. Desktop equivalents: Remind Me / Automatically Enter / Do Not Remind. [secondary] <https://quickbooks.intuit.com/learn-support/en-us/help-article/memorize-transactions/schedule-recurring-transactions-created-template/L13EAlBk8_US_en_US> Community complaints: reminders do not clear, next date does not advance, you must reopen to create. That is the trap for our "To issue" list.

**Stripe Invoicing**
- Automatic reminders before, on or after the due date; for one-off invoices turn on under billing settings and "Add reminder", and per invoice a menu action turns automatic reminders on or off. A reminder is not sent if a payment is processing. Emails carry the business branding. [secondary] <https://docs.stripe.com/invoicing/send-email>

**FreshBooks**
- Reminders and late fees: reminders are opt-in, email only, fixed three-touch schedule (day 0, 7, 14, 30 appear in a freelancer blog), apply to the client's existing and future invoices once enabled. [secondary, partly contradictory] <https://support.freshbooks.com/hc/en-us/articles/227559727>. My fetch of the official page failed (504).

**Square**: estimates have a hidden expiry field on the last screen; if untouched the estimate reads "never expires" (user-reported); optional automatic estimate-to-invoice conversion on acceptance. [secondary] <https://squareup.com/help/us/en/article/7215-create-and-send-invoice-estimates>

**Wave**: customer CSV import needs at least one of company, first or last name per row, has no undo after proceeding, and duplicates are cleaned up afterwards by a separate article rather than prevented. [secondary] <https://support.waveapps.com/hc/en-us/articles/208623076>

Coverage note: 8 apps named; best evidence for Morning, iCount (retainer, iQR), Zoho. Nothing verified for Rivhit, EZcount, Sumit, Wave's duplicate handling, FreshBooks or QuickBooks.

---

## 3. Content

**Reminder message, structure (not text).** One short message in the customer's language, from the business: greeting with the customer's name; who the business is; what is owed (document number, amount with currency, original due date, days late); a single link to the customer's statement/document page; a pay-details line if the person has one; a closing that says to disregard it if already paid. Keep it neutral and polite; no threat, no interest or fee wording (not in scope). Morning's template covers the same elements [verified], and it cannot be edited. We should offer one editable default, not a template library.

- Arabic: Levantine-friendly MSA, warm and brief. Verbs people use in WhatsApp: «تذكير ودّي», «ما زال مستحقًا», «إذا سدّدتم المبلغ، تجاهلوا هذه الرسالة», «شكرًا لكم». Use glossary words only (ADR-567). Never «باقة» for plan; «زبون» is the business's customer in the glossary (feedback: زبون vs عميل).
- Hebrew: «תזכורת ידידותית», «טרם שולם», «אם שילמתם, אנא התעלמו». Use the Tax Authority's document names.
- English: "Friendly reminder", "still open", "ignore this if you have already paid".
- Marks and states: "Reminded on 12 Dec" (date only, 24-hour times if shown). Second reminder within 7 days asks first: confirmation dialog stating the date of the last reminder and the channel.

**Quote acceptance page, structure.** Business name and logo; quote number, date and **valid until**; the lines and total with currency and VAT; one primary action "Accept quote"; fields: full name (required), optional note; the date is recorded by the system and shown after acceptance as "Accepted by X on date"; an expired quote shows "This quote expired on date" with no action and a contact line; accepted state is read-only. No account, no password. Page language follows the quote's language.

**Saved items, wording.** "Items" (ar «أصناف», he «פריטים»); picker on the line; "Save this line"; states Active / Archived. Archive, never delete, so old documents keep their lines.

**Repeat document, wording.** Settings: every N months (or weekly), start date, end date or count; the date it appears on the "To issue" list. The item reads "To issue today: [customer, amount]" with one action "Issue". No phrase that suggests it issued itself.

**Import, wording.** Four steps in the drawer: choose file, match columns, preview, result. Result is per row: Added, Skipped (duplicate), Needs a fix with the cell and reason. A download of the failed rows.

**Papers vault, wording.** Names exactly as the Tax Authority uses them: אישור ניהול ספרים (books-management approval), אישור ניכוי מס במקור (withholding-tax certificate). Expiry reminders: "Expires in 30 days".

**Returned cheque, wording.** "Returned cheque": return reason (list below), date, bank fee, and the customer is shown owing again.

**Notifications.** To the owner: quote accepted (push plus in-app), paper expiring (30 days and 7 days), repeat item due today. To the customer: only what the owner sends. No automated customer messages.

---

## 4. Steal and avoid

**Reminders and customer messages**
- Steal: manual "remind now" on the document with a preview before sending (Morning). Steal: overridable defaults per document (Morning). Steal: skip the reminder if payment is in flight or the debt is closed (Morning, Stripe). Steal: name the channel and the last-sent date in the dialog.
- Avoid: fixed uneditable templates the person cannot see in advance (Morning WhatsApp) and prepaid message packs; MTB3A sends nothing itself, it opens the person's own WhatsApp or mail. Avoid sequences and "three touches" automation (FreshBooks); the epic bans them.
- Avoid: a "sent" state that proves nothing. The "reminded on" mark means the person pressed send in their own app; say so in the data model ("prepared on"), not "delivered".

**Saved items**
- Steal: item = name, description, price, ISO currency (Morning import) plus a VAT treatment per item with per-line override (Zoho). Steal: one-tap "save this line" from a finished document.
- Avoid: price edits that rewrite old documents; a list that grows with duplicates (offer to match an existing item on save). Avoid delete (breaks history); archive only.

**Repeat documents**
- Steal: QuickBooks' Reminder mode as the only mode, not one of three. Steal: dynamic placeholders such as month and year in the description (iCount).
- Avoid: iCount's 3 pm automatic issue [verified]. Avoid reminders that never clear or do not advance the next date (QuickBooks community reports): issuing, skipping or deleting an occurrence must each advance the schedule.
- Avoid: allowing "send automatically" as a hidden setting; an allocation number is requested at issue time (section 9).

**Import and export**
- Steal: sample template download, one field per column, preview before commit (Morning). Steal: tax ID as the primary duplicate key.
- Avoid: no-undo imports and cleaning duplicates afterwards (Wave). Avoid CSV-only: Israeli users live in Excel, with Hebrew and Arabic text that breaks in wrong encodings, so accept xlsx and CSV in UTF-8 and write the CSV export with a BOM.
- Avoid: silent merge. Duplicates are shown, never merged without a choice.

**Quote acceptance**
- Steal: link, no account, locked after approval, next-document button that keeps lines (Morning); manual "mark accepted" for a WhatsApp yes (Zoho).
- Avoid: no visible expiry (Square default "never expires"; Morning page silent). Always require valid-until; an expired quote cannot be accepted.
- Avoid: calling a click a legal signature (section 9).

**Papers vault**
- Steal: nothing verified in a competitor; this is a gap. Closest is Morning-style document storage. Treat it as original design.
- Avoid: an upload bucket with no expiry. The date is the feature.

**Website calculators**
- Steal: one page per calculator, answer first, an example, then the explanation (the pattern Morning's magazine uses, [secondary]). Avoid a signup wall before the result.

---

## 5. Feature notes

**1. Reminder.** Entry point: overdue row (phone and portal). Sheet: channel (WhatsApp, mail, copy link), preview, send. The link is the customer's statement link, so it must be a signed read-only page showing open items only; no account. Channel handoff means MTB3A cannot know it was delivered. "Reminded on" is set when the person confirms they sent it (a second tap or return to the app), stored per document with channel. The 7-day rule asks, never blocks.

**2. Saved items.** Per profile; fields: name, default price (minor units) and currency, VAT treatment from the glossary (taxable, zero-rated, exempt), optional description. Picker is a search field on the line. "Save this line" prefills from the line. Archive hides from the picker only. Personal profiles do not need it.

**3. Repeat.** Rule per customer: cadence, start, end, document template (lines copied). On the date, an item appears in "To issue" with a push. Issuing runs the normal issue flow, including the allocation number request. If the person misses it, it stays listed with "late"; it never issues itself. Missed occurrences must not pile up silently: show the count.

**4. Import and export.** Import customers and suppliers: .xlsx or .csv, UTF-8; sample template; column matching with auto-guess on Arabic, Hebrew and English headers; preview; duplicates by tax ID, then by normalised name (trim, collapse spaces, strip Arabic diacritics and tatweel, unify alef forms); per-row result; nothing is written until the person confirms. Export Income, Expenses, Customers, Documents honouring active filters, with the filter shown at the top of the file and a UTF-8 BOM for Excel.

**5. Quote acceptance.** Stored: accepted name, date and time server-side, IP and user agent for the record, the quote version hash. If the owner edits after sending, the link updates only before acceptance (Morning); after acceptance it is locked. Convert keeps lines and links back to the quote.

**6. Papers vault.** Types listed in the brief; each has an expiry date field and optional file. Share by link: expiring, revocable, shows only the chosen paper. Tax Authority validity patterns seen: a withholding certificate valid to 31 March of the next year in sample certificates [secondary], so the date is read from the paper, never assumed.

**7. Returned cheque.** Return reason from the Bank of Israel list below; date; fee (amount and currency); the original receipt is reversed or the cheque marked returned and the customer's balance reopens.

**8. Website.** VAT calculator: amount incl. or excl. VAT, rate from the current statutory rate; payment-due calculator: invoice date, term, base (end of month or invoice date); output the due date and a calendar weekday. Each page with a worked example, a link to the app, and structured data; plus a blog and `llms.txt` at the site root listing the pages and one-line descriptions (the file is a convention, no standard enforcement; keep it short).

---

## 6. Bank of Israel cheque return reasons

Source: Bank of Israel, Clearing House, appendix 305 "return reasons". [verified, PDF text extracted] <https://boi.org.il/media/142nymbi/305.pdf>. Section A applies to cheques (code = refusal code). Section B (codes 1 to 14) is for manual credit transfers, not cheques; leave it out.

| Code | Reason (Hebrew, as listed) |
|---|---|
| 2 | אין כיסוי מספיק |
| 3 | חשבון מוגבל |
| 4 | מי מהחותמים מוגבל |
| 5 | מי מבעלי החשבון נפטר |
| 6 | נתקבלה הוראת ביטול |
| 7 | טופס השיק בוטל |
| 8 | החשבון נסגר |
| 9 | החשבון לא קיים |
| 10 | חתימת המושך אינה תקינה |
| 11 | פנקס לא שופעל על ידי הלקוח |
| 12 | אין בחשבון פעילות בשיקים |
| 13 | שגיאה בהקלדת פרטי חשבון המושך או שגיאה בניתוב השיק |
| 15 | לא ניתן להעברה |
| 16 | חסרה חתימת המושך |
| 17 | אין התאמה בין הסכום במילים לסכום בספרות |
| 18 | עבר זמנו |
| 19 | הוצג לפני זמנו |
| 20 | חסר היסב |
| 21 | ההיסב אינו תקין |
| 22 | חסרה חתימה בצד התיקון |
| 23 | חסר שם המוטב |
| 26 | הסירוב הוצג באיחור |
| 27 | הסכום חורג מההגבלה שבשיק |
| 28 | סכום השיק שונה מהחיוב |
| 29 | חשבון מעוקל |
| 63 | סכום החזרה לא מתאים למקור |
| 66 | קוד הסירוב שגוי |
| 70 | צו שיפוטי |
| 71 | בוצע שינוי אסור בשיק |
| 72 | הפסקת מילוי התחייבויות בנק שעליו נמשך השיק |
| 73 | הופקד לחשבון שאינו מתנהל על שם הנחזה לנפרע בשיק |
| 74 | חסרים פרטי זיהוי בחשבון הנמשך |
| 75 | פעולה אסורה עפ"י דין |
| 76 | חוק המזומן, השיק הוסב יותר מפעם אחת |
| 77 | חוק המזומן, חסר שם מסב או ת.ז. מסב, חלקם או כולם |
| 78 | חוק המזומן, חסר שם נסב |
| 98 | חיוב כפול (הצגה נוספת לאחר שבוצע חיוב) |

Build advice: store the numeric code plus an "other" free-text option, show the 8 most common first (2, 3, 6, 8, 10, 16, 18, 29), group the rest under "More". Codes 63 and 66 are bank-to-bank technicalities; keep them in the data but hide from the primary list. The list is a bank-clearing document that can change; keep it as data with a version date. Arabic and Hebrew labels need the copy pass.

---

## 7. iCount iQR field list (exact)

Source: <https://help.icount.co.il/expenses/iqr> [verified]. The iQR is one flat JSON object with 16 keys, in this order:

1. `provider`: name of the issuing software (example "iCount").
2. `app_reg_id`: the software's registration certificate number.
3. `vat_id`: tax ID of the issuing business (ח.פ or ע.מ).
4. `name`: name of the issuing business.
5. `email`: issuing business's email, or null.
6. `to_vat_id`: recipient's tax ID, may be empty.
7. `doctype`: document type text (example "receipt"); the page lists no allowed values.
8. `docnum`: document number.
9. `date`: document date, yyyy-mm-dd.
10. `paydate`: payment date, yyyy-mm-dd, or null.
11. `cur`: ISO 4217 currency code.
12. `rate`: exchange rate; empty or "1" for ILS.
13. `sum`: total before VAT after discount; for no-VAT documents such as receipts, the total.
14. `vat`: VAT amount, only if the document has VAT, else null.
15. `wht`: withholding-tax amount, if any.
16. `url`: direct link to the digitally signed PDF, or empty.

Values are JSON strings (numbers as text). **Not specified on the page:** how the JSON is encoded into the QR, null versus empty handling, decimal separator, valid `doctype` values. The page's own bullet order differs from the JSON order; use the JSON order. Consequence for us: an expense scan can read an iCount QR and fill vendor tax ID, document number, date, currency, pre-VAT sum, VAT and withholding without OCR. `wht` is a field that maps to our withholding-tax data. Whether other Israeli tools use the same format is not verified; do not assume.

---

## 8. Facts that change the build

1. **Allocation numbers (מספר הקצאה).** A tax invoice needs one for the buyer to deduct input VAT above a threshold, measured before VAT. Secondary sources agree the threshold stepped down to 10,000 ILS on 1 Jan 2026 and 5,000 ILS on 1 June 2026 (Tax Authority schedule); one CPA article conflicts. gov.il service page [secondary]: <https://www.gov.il/he/service/request-assignment-number-for-tax-invoice>. Build: never pre-issue on the person's behalf; "To issue" must run the request at issue time and handle a refusal; the threshold is data, not a constant, and must be checked against the Tax Authority before release.
2. **iCount issues recurring documents automatically at 3 pm [verified]**; that is the market norm for Israeli tools and also why a "never silent" promise is a selling point, but only if the "To issue" list is impossible to ignore (push, count badge, home card).
3. **Reminders and the spam law.** Section 30A of the Communications Law bars unsolicited commercial advertising by SMS, email, auto-dialler or similar without prior consent, with statutory damages up to 1,000 ILS per message [secondary]. A debt reminder to an existing customer likely is not "advertising" (the test is a message meant to encourage buying), but I found no ruling or guidance on collection reminders; this is a legal question to put to counsel, not an assumption. Our design keeps the person as the sender through their own WhatsApp or mail, which reduces the exposure. Keep wording free of any promotion.
4. **Quote acceptance is not a "secure electronic signature."** The Electronic Signature Law, 2001 only gives a presumption to a secure signature from an approved authority [secondary]; a click is "ordinary" evidence: the law says an e-signature is not inadmissible just for being electronic. So record name, server time, IP, user agent, quote hash and show "accepted by", but do not call it a signature in any language. Tell the owner it is a record of acceptance. Counsel check recommended.
5. **Payment terms (שוטף + N).** "שוטף+30" (Arabic: جاري+30; English: end of month + 30) counts from the end of the month in which the invoice was issued, plus N days [secondary: Green Invoice magazine, a general explanation]. A search result said a 45-day statutory cap exists for some payers and that the Prompt Payment law (2017) covers public bodies; I could not verify the details or any later amendment, and one source claimed "+60 does not exist without exception", which is an unofficial forum view. Build: the calculator offers 30, 45, 60, 90, 120 and shows the date; no legal claim on the page except a link to the law text once verified. Example: invoice 10 March, +30 means 30 April; +60 means 30 May.
6. **Cheque return reasons** are the Bank of Israel appendix 305 above; the sections of the PDF for manual credits must not be used. A returned cheque that is "no funds" can also restrict the drawer's account; we should never display advice about it.
7. **Papers.** The books-management approval and the withholding-tax certificate are issued per tax year by the Tax Authority; sample certificates run to 31 March of the next year [secondary: e.g. <https://www.eran.org.il/wp-content/uploads/2026/01/>...]. Payers can verify them online (the Tax Authority "System 1000" information service, [secondary]); the gov.il page returned 403 to my fetch. Expiry is a printed date; read it from the person's input.
8. **Customer data in links.** A statement link and a quote link expose financial data to anyone holding the URL; use long random tokens, no indexing, expiry on statements, revocation, and a view log. The papers-share link is the same.
9. **Telemetry events ship with each ticket** (standing rule): reminder prepared, reminder confirmed sent, item saved, occurrence issued or skipped, import run with counts only, quote viewed and accepted, paper added, cheque returned. No customer names in events.
10. **Not found, so assume nothing:** a verified competitor page for recurring documents in Morning, Rivhit, EZcount or Sumit; for quote acceptance in iCount; Morning's quote expiry behaviour; the current wording of FreshBooks and QuickBooks reminder defaults (my fetches failed). The planner should have the Basel account spot-check Morning and iCount directly before wireframes.

Sources fetched and used: help.icount.co.il/expenses/iqr, icount.net/help/invoicing/retainer, greeninvoice.co.il help-center (set-payment-reminders, whatsapp_pay_reminder, proposals-plus, clients-import-other, import-items, magazine/shotef-plus), zoho.com estimate-accept, boi.org.il appendix 305 PDF.

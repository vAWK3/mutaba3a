# MUT-2321 Collections: research

Date: 2026-12-22. Status: draft for planning. Every legal fact is marked **to be confirmed by a lawyer (MUT-2326)**.
Verification key: **[V]** seen in a search result or page this session; **[M]** from general knowledge, not re-checked on a live page.

## 1. The person's life

**Who chases.** Three groups, in order of how often it hurts:
- **Freelancer** (designer, developer, translator, photographer, tutor): invoices a few clients a month, one late payer is a real share of the month's income.
- **Small service business owner** (contractor, clinic, workshop, agency, shop with trade credit): ten to a hundred open debts, mixed sizes, some customers are friends or relatives.
- **Solo lawyer or accountant**: chases their own fees, and is the one the others call. Knows the legal route, hates using it on a client.

**When.** The first chase is usually triggered by the person's own stress (rent, VAT payment, salary day), not by the due date. They chase in bursts at month end, and again after a payment promise is missed ("next week, inshallah"). Late evening and weekends are common. The chase is a mobile act: a WhatsApp message from the phone. Reviewing the whole list and exporting a file is a desk act on the portal.

**What they do today.**
1. Nothing, for weeks, because the next message feels awkward.
2. A casual WhatsApp ("how are you, any news on the payment?"), then a second, then a voice call.
3. A mutual contact or the accountant calls on their behalf.
4. A lawyer's letter (typically a flat fee, often a few hundred to a thousand-plus ILS; **to be confirmed by a lawyer (MUT-2326)**). Many stop here because the letter costs a noticeable share of a small debt.
5. Write off. Very few reach court.

**What it costs.** Money (stale debts are rarely recovered), the relationship (an angry message ends the client), and mental load (remembering who was chased when and what was said). The missing piece is the record: when the person finally wants a lawyer or court, the dates and wording of earlier attempts live in scattered WhatsApp threads, and no signed agreement or proof of delivery is at hand. That gap is the product's opening.

Fit with MTB3A: the owed record and due dates already exist, so the nagger can compute the stage with no extra data entry. The To-do is where the person already acts.

## 2. Similar apps

| App | Reminder sequence | Contact history | Escalation or legal step | Praised / criticised | Verified |
|---|---|---|---|---|---|
| **Xero** invoice reminders | Per-organisation schedule, each reminder set "N days before / after due date", up to about five, three ready-made stages shipped but off by default; automatic send at a fixed hour; email only. Secondary sources; exact default offsets not confirmed. | Per-invoice sent-email list | None | Praised: simple. Criticised: one schedule for everyone, no per-contact group (open user request) | [V partial] [Xero ideas: contact group](https://productideas.xero.com/forums/967130-contacts-documents/suggestions/45625966-invoice-reminders-set-up-for-a-contact-group), [Xero ideas: off by default](https://productideas.xero.com/forums/967115-invoices-quotes/suggestions/51739120-invoice-reminders-toggle-invoice-reminders-off-b) |
| **Chaser** | Multi-step schedules per customer group, channels email, SMS, automated call, paper letter. Example shown: friendly auto-call at 21 days overdue, letter at 28. Pause per invoice for disputes. Auto vs manual is configurable. | Full per-customer timeline | Letters are the last step, no court | Praised: pause on dispute, channel mix. Criticised: priced for mid-size finance teams (G2 reviews, not read in full) | [V partial] [schedules guide](https://chaserhq.com/blog/master-chasing-schedules-in-chaser-a-friendly-guide-chaser), [letters](https://www.chaserhq.com/features/letters) |
| **Upflow** | Workflows per customer segment (card/direct debit payers automated, bank-transfer payers manual), reminders escalate email, call, letter; send from your own domain; account manager copied. | Shared inbox of all collection messages | Letters after email and calls fail | Praised: sender identity, workflows by payer type. Criticised: B2B enterprise focus | [V partial] [docs: customize reminders](https://docs.upflow.io/en-us/collection-and-collaboration/workflows-customize-your-collection/customize-collection-reminders.md), [payment reminders](https://upflow.io/blog/ar-collections/payment-reminders) |
| **QuickBooks** | Reminders before and after due date, template tone options, per-customer exclusion. | Sent log on invoice | None | Not checked live | [M] [QuickBooks reminders](https://quickbooks.intuit.com/learn-support/en-us/help-article/invoicing/set-automatic-invoice-reminders/L9eVyZPc8_US_en_US) (unverified link) |
| **FreshBooks** late payment reminders | Reminders scheduled after due date, editable text, optional late fee. | Per-invoice activity | Late fee | Not checked live | [M] |
| **Stripe Invoicing** | Fixed pre-due and post-due reminder emails when collecting by email; failed-payment retry schedule ("smart retries"). | Event log | Dunning ends in marking uncollectible | Not checked live | [M] [Stripe: payment reminders](https://stripe.com/resources/more/what-is-a-payment-reminder-how-to-write-and-send-one-successfully) (page appeared in search) |
| **Morning / חשבונית ירוקה** (Israel) | Automatic reminders to customers past due date; manual one-click reminder. Whether automatic reminders are free or paid is unclear on the page. | Not confirmed | None found | Not checked | [V partial] [greeninvoice.co.il](https://www.greeninvoice.co.il/) |
| **iCount, EZcount, Rivhit** (Israel) | Reminder emails for open debts and customer statements ("כרטסת"); no staged tone. | Not confirmed | None | Not checked | [M], not verified. Treat the Israeli field as "single reminder, no escalation, no record for a case". Confirm by trial accounts before claiming it. |

InvoiceSherpa and Paidnice: search returned nothing; **not verified**. Pattern known from memory only: email sequences that sound like a person wrote them, no case file.

**Reading across the field.**
- Every app times reminders as signed offsets from the due date (before and after), and nearly all are email-only and auto-send.
- Escalation beyond letters is absent in small-business tools. None found offer a readiness checklist or a case file. That is the gap.
- The Israeli tools were not found to have staged tone.
- Disputes are handled by pausing the sequence (Chaser). We need the same: "paused" with a reason.

## 3. Content patterns (not copied text)

**Stage structure.** Each draft carries: greeting, the invoice reference and amount with currency, due date, one ask, one next step, thanks. One short paragraph for the first two stages.

| Stage | Purpose | Tone | Structure |
|---|---|---|---|
| Friendly | Assume oversight | Warm, no blame | "May have slipped past", invoice attached, ask to confirm a pay date |
| Firm | Ask for a date | Direct, courteous | State days overdue, ask for payment or a dated commitment by a named day |
| Final notice | Last chance before escalation | Formal, short | Reference earlier messages, deadline (7 days), say what happens next |
| Pre-legal | Warning letter (see section 4) | Formal, factual | Debt basis, amount, what was delivered, prior contact dates, deadline, stated intention to start proceedings |

**Default offsets (days after due date), recommended:** Friendly **+3**, Firm **+10**, Final **+21**, Pre-legal **+35**. Rationale: the field uses 7/14/21 or 3/7/14/30; a calm product with a hard cap should start later and space wider. An optional "before due" nudge is off by default (the person already knows the due date; fewer drafts). Offsets are editable per profile, and a missed promise date ("paid by Thursday") restarts the next stage from that date. No more than one draft per debt per stage, at most one open draft per customer at a time, and a weekly cap across all debts.

**Subject lines (patterns).** Friendly: "Invoice [no.] reminder". Firm: "Invoice [no.]: payment overdue [N] days". Final: "Final notice: invoice [no.]". Pre-legal: "Pre-legal notice: [matter]". No capitals, no exclamation marks, no threats of consequences not intended.

**Arabic first.**
- Register: plain MSA with Levantine warmth. Open with a greeting and a courtesy phrase («مرحباً، أتمنى أن تكون بخير»), never slang that reads as rude in writing.
- Friendly: soft opening, «ربما فات الأمر عليكم», a thanks line.
- Firm: «نرجو تسديد المبلغ أو تحديد موعد للدفع قبل [التاريخ]».
- Final: «هذا تذكير أخير قبل اتخاذ الإجراءات المناسبة».
- Pre-legal: «إنذار قبل اتخاذ إجراءات قانونية».
- Use «زبون» for the business's customer (house rule), word «برنامج» not «باقة» is unrelated here. Currency written with the amount, Levantine month names, 24-hour times. Address the person with the plural of respect («حضرتكم / لكم»).
- Avoid religious formulas as a lever (shame, "God will judge") and public-shaming wording. Arab-community norms favour mediation, so the first two stages should offer a call or a payment plan.
- All Arabic is draft until Basel or a native reviewer approves, through `docs/i18n/arabic-copy.md`.

**English.** Short, plain ("I'm following up on..."), the date and amount in the first line, one ask. Final notice states the deadline in a date, not "soon".

**Hebrew.** Friendly register "היי, רציתי לוודא ש..." through to formal "מכתב התראה" for pre-legal. The pre-legal letter in Hebrew follows the lawyer-letter convention: basis, amount, deadline, intention to file. Take the exact wording from a lawyer (MUT-2326), not from us.

All stages: the owner's name and business name in the sign-off, never the app's brand; no auto-translation of a stage into a customer's language without the owner's say.

## 4. Israel legal and practical notes (all: to be confirmed by a lawyer, MUT-2326)

1. **Small claims court.** Ceiling **39,900 ILS from 1 Jan 2026** [V] per the [gov.il service page](https://www.gov.il/he/service/filing_a_small_claim) and [Kol Zchut](https://www.kolzchut.org.il/he/הגשת_תביעה_קטנה). The ceiling is indexed yearly, so store it as data, not a constant. Filing fee about 1% [V, secondary, [Bizportal](https://www.bizportal.co.il/guides/news/article/20025353)]. Prior-year figure 38,900 given in the brief is superseded.
2. **Execution Office "תביעה על סכום קצוב".** Documented debt, up to **75,000 ILS**, opened directly at the Execution Office without a court ruling [V: [Kol Zchut](https://www.kolzchut.org.il/he/תביעה_על_סכום_קצוב_בהוצאה_לפועל), [gov.il](https://www.gov.il/he/service/claim_for_a_specified_amount_opening_file)]. Ground: an express contract or undertaking with written evidence, or a duty to pay a fixed sum. One source quoted 50,000 (likely outdated). The debtor gets a warning and can object within 30 days, which turns it into a court case [V, Kol Zchut].
3. **Pre-legal warning.** For the specified-sum route the creditor must first send the debtor a warning of intent to file, reported as by registered mail with filing possible only after **30 days** [V, Kol Zchut, secondary]. A missing warning is a ground for objection [V]. Treat "registered-mail proof" as a checklist item (a copy of the letter plus the postal receipt). Check whether e-mail or WhatsApp suffices: **open question for the lawyer**.
4. **Contact conduct.** A dedicated statute on contact hours was not found [V negative, consumer-rights page, date unclear]. Known adjacent rules: Israel Bar ethics guidance on SMS and voicemail messages by lawyers warns repeat messages can be harassment, and the Telecommunications Law is cited [V, [law.co.il](https://www.law.co.il/en/news/2011/01/13/debt-notifications-cannot-be-sent-via-text-messages/)]; Bank of Israel Directive 450 for bank debts [V]. Also the Privacy Protection Law and the Penal Law (harassment, threats), and Consumer Protection Law for consumer debtors: **all [M]**. Product stance regardless of the answer: quiet hours (no draft prompts 21:00 to 08:00 and none on Friday evening, Saturday, holidays), a hard cap on messages, no threats we cannot back, and an owner-visible "stop contacting" mark.
5. **Lawyer collection fees.** Bar Association rules on fees for collection: **[M]**, not verified; ask the lawyer whether the case-file export should say anything about this.
6. **Statute of limitations.** Generally 7 years for civil claims in Israel: **[M]**. Show the date-owed so the owner sees age; no advice.
7. **Evidence a case wants.** Signed agreement or quote with the price, proof the work or goods were delivered (message accepting delivery, signed delivery note, a tax invoice), the tax invoice itself, a statement of account, and dated contact attempts. Fits the brief's checklist. Tax invoice and allocation number data already live in MTB3A.
8. **Jurisdiction caveat.** Palestinian Authority users (West Bank) face different law. v1 is Israel only (matches MUT-1541 and the bank-feed epics); show the case surface only for Israeli profiles.
9. **Wording the app must not do.** No legal advice, no "you will win", no auto-filing. Say "readiness", not "eligibility". Disclaimer wording from the lawyer.

## 5. Steal and avoid

1. **Steal: staged sequences with offsets from due date (Xero, Chaser).** Same model, but a draft in the To-do, never a send. Avoid: Xero-style auto-send at a fixed hour.
2. **Steal: pause with a reason (Chaser).** "Disputed", "promised [date]", "payment plan". A promise date schedules the next draft. Avoid: a sequence that keeps firing during a dispute.
3. **Steal: segment by customer, not one global schedule (Upflow workflows, Xero user requests).** Per-customer "gentle track" for relatives and friends; "skip" a customer entirely.
4. **Steal: one shared timeline of every message (Upflow inbox, Chaser).** Our contact log: send via email, WhatsApp hand-off, copy, plus manual entries ("called, promised Thursday"). Hand-off channels cannot confirm delivery, so the log is the owner's "mark as sent", one tap after the share sheet returns.
5. **Steal: sender identity (Upflow own-domain sending).** Email goes from the owner's identity (reply-to the owner), not an MTB3A address, so replies land with them.
6. **Avoid: blast tools and shame (late fees in FreshBooks, aggressive final notices).** No automatic late fees, no threats. Cap: one draft per debt per stage, one open draft per customer, and a weekly ceiling; the To-do shows at most a few collection drafts per day; no counts or totals of "owed" on Home (house rule), the To-do row shows only the customer and the stage word.
7. **Avoid: pretending to be a lawyer.** None of the small-business tools has a legal step. Our "Can open a case" must say readiness only, link out to the Execution Office service, and carry the lawyer-approved text.
8. **Avoid: copy that explains itself.** Minimal copy: stage name, customer, amount, "Send". Everything else lives in the draft body.

## Open questions for the lawyer (MUT-2326)
- Does a WhatsApp or email warning satisfy the pre-legal requirement for the specified-sum route, or only registered mail?
- Exact current ceiling and filing rules for 2027 (indexed).
- Any contact-hour or frequency rules for non-lawyer creditors.
- Disclaimer text for the case-file export.
- Mandatory content of the pre-legal letter in Hebrew and Arabic.

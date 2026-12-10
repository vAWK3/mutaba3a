# MUT-1444 Triage inbox: research

Planner, 2026-12-08. Scope changed today (Basel, comment 16446): one neutral inbox for anything that
arrives and can't be sorted or filed with confidence: receipts, invoices, cheques, statements, money
in and money out.

## 1. The person's life

- **Who.** A freelancer or small-firm owner with one to three profiles (a business, often a personal one,
  sometimes a co-owned second business). Basel is today's only real user; the accountant meeting of
  2026-12-07 speaks for the bookkeeper who later reads the books.
- **When paper arrives.** At the till (phone, receipt in hand), in the inbox (an order confirmation, a
  supplier's PDF invoice, a photo of a cheque a customer sent on WhatsApp, forwarded to the profile's
  receipts address), at month end (a card or bank statement PDF), or through their own Claude on the
  laptop (a folder of receipts and a statement, MUT-432).
- **What interrupts them.** Customers, driving, a meeting. They throw paper at MTB3A in a second and come
  back to it later, often on the laptop, often in a batch of 10–40 items before the VAT period or a
  meeting with the accountant.
- **What they do today instead.** A WhatsApp chat with themselves or the accountant, a shoe box, a Gmail
  label; the accountant sorts it (and charges for it). In MTB3A today each source has its own waiting
  place: Out › To review (scans and email), the statement review, the "From Claude" review (planned),
  Books check (gaps after filing), and, planned by MUT-1401, Income › Received › To clear › To confirm
  for cheques. Five places to check is the cost this ticket removes.

## 2. Similar apps

| App | How the flow works | Learned | Verified |
|---|---|---|---|
| **Dext Prepare** | Everything submitted (app, email, upload, supplier fetch) lands in an **Inbox**, split into **Costs** and **Sales**; an item can be moved between the two with Convert. Optional **To review / Ready** tabs; items needing information are flagged. Published items leave for the **Archive**. | A neutral intake with a direction that can be corrected in one action; finished work leaves the queue. | help.dext.com "The Inbox page", "The Costs workspace" (search, 2026-12-08) |
| **Morning (Green Invoice), IL** | Expenses arrive by app, WhatsApp, email address, upload, Drive; a scan becomes an expense draft in **"awaiting approval"**, approved ones move to **approved expenses**. One file per email. | The Israeli norm is "awaiting approval" for anything read; approval is one action. | greeninvoice.co.il/help-center/expense-mail (search) |
| **QuickBooks Online** | Bank feed **For review · Categorized · Excluded**; each row suggests Match or Add; receipts emailed or snapped appear under Receipts **For review** with a suggested match to a bank line. | Suggest the match, accept in one tap; an Exclude for noise. | QuickBooks support pages (search, partial) |
| **Xero (Files inbox / Hubdoc)** | Emailed documents land in a Files inbox; matching to bank lines is by date and amount; uncertain matches wait for the person. Reviewers ask for richer matching. | A file inbox that is separate from reconciliation feels like two inboxes: avoid. | productideas.xero.com threads (search) |
| **Expensify** | SmartScan reads a receipt; the expense sits as "Scanning…", then **Unreported**; a violation badge names what is missing; bulk select → add to report. | Rows show what is missing, not a generic "review"; bulk actions on clean rows. | from product knowledge, not re-verified today |
| **Ramp / Brex** | Card swipe creates the transaction; "Missing receipt" tasks per transaction; receipts forwarded by email or SMS auto-match to the transaction. | Match first, create second; a task list per gap. | from product knowledge |
| **HEY (Screener)** | New senders wait in the Screener for one yes/no; then routed for good. | One decision per unknown sender/vendor, remembered ("always route vendor X to profile Y"). | from product knowledge |
| **Things / Todoist Inbox** | One inbox for anything captured; "process" moves each item to a place; empty inbox is the goal. | Inbox-zero calm: the inbox is empty most days; a count only when non-empty. | from product knowledge |

## 3. Content

- Arabic: «للفرز» (to sort) reads natural for "triage"; «وارد» (incoming) is used by Arabic mail clients
  for Inbox; «للمراجعة» already means To review in Expenses. Hebrew: «לסידור» / «תיבת דואר נכנס»;
  Morning uses «ממתינות לאישור» (awaiting approval). English: Inbox, To sort.
- Row phrasing in the best apps names the gap: "Missing date", "Which profile?", "Income or expense?",
  "Looks like one you already have". Never "Needs attention".
- Source marks: "By email · 8 Dec", "Scan", "From Claude", "Statement · Leumi •••• 5521".

## 4. Steal / avoid

Steal:
1. Dext: one inbox, direction is a correctable field (Costs ↔ Sales Convert), not a different inbox.
2. Morning: "awaiting approval" until one confirm; nothing counts as money before it.
3. QBO / Ramp: match before create (an emailed receipt finds its statement row or expense first).
4. Expensify: each row says exactly what is missing; clean rows can be confirmed in bulk.
5. HEY Screener: a decision about a vendor is offered once to be remembered for next time.

Avoid:
1. Xero: a files inbox beside a reconciliation inbox (two waiting places).
2. Section-specific queues that duplicate each other (today's five places).
3. Badge noise on every view (calm: one count, only when non-empty).
4. Auto-filing low-confidence reads silently (Basel's MUT-506 decision: review first).
5. A "Review" label that doesn't say what to do.

## 5. Usage

PostHog: MTB3A has one real user (Basel, memory 2026-11-29); usage of To review and Books check is too
thin to measure. No numbers are claimed here. Success events are defined in the plan instead.

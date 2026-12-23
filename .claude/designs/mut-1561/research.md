# MUT-1561 research: "Ask about this document" (accountant asks, client answers on one record)

Research date: 2026-12-23. Research only: no sign-ups, no contact with vendors.
"(verified on live page)" means I read that point on the vendor's own live page today. Everything else comes from search-result summaries, review sites or forum posts and is marked as such. I didn't invent any numbers. The few numbers below (votes, ratings, reminder caps) are quoted from the source named next to them.

---

## 1. Apps

### 1.1 QuickBooks Online Accountant: "Requests" on a bank transaction (closest match)
Link: https://quickbooks.intuit.com/learn-support/en-us/help-article/intuit-assist/request-information-transaction/L8ZXmgZYM_US_en_US

Flow (verified on live page):
1. The accountant opens the client's Bank transactions. Each row has a **Requests** column with a **+** (chat icon). For several rows, select checkboxes and use the **New message** banner (other regional pages call it **Ask client**).
2. QuickBooks can mark a row **"Suggested by AI"** when it thinks more info is needed to categorise it. This is an inferred nudge, and the accountant still decides.
3. In the request form the accountant picks an **assignee** (who on the client side answers) and a **response type**: "Ask for more info", "Ask for receipt", or a custom question. That makes two presets plus free text.
4. **Add request to list** saves it as a draft. **Add and post** posts the transaction and queues the question together.
5. Sending happens separately: from the Requests list, **Send requests** copies a magic link or emails it. Or go to Inbox → overflow → **Send Notification** (email, optional text).
6. **If the accountant doesn't send a notification, the client only gets a weekly reminder.**
7. The client opens the link (with email verification if secure requests are on), answers and uploads files such as a receipt. "Intuit Intelligence" reads the reply and can ask follow-ups. The accountant can turn this off.
8. Status: **New / In progress / Complete**. Row icon: open bubble = in progress, **bubble with red dot = client replied**, bubble with check = complete.
9. The accountant reviews the reply, uses the AI category suggestions, posts, then clicks **Mark complete**. Reopening the thread allows a follow-up.

Asked vs inferred: the assignee and question type are asked. Which rows need a question is inferred by AI. The category is inferred from the reply.
Praise and complaints: I found no first-hand review that answers this. One design point stands out from the doc itself: send is a separate step from creating the request, and the default is a weekly digest. A request can therefore sit unseen for days unless the accountant remembers to notify.

### 1.2 Double (formerly Keeper, keeper.app → doublehq.com): "Transaction questions" in a client portal
Links: https://help.doublehq.com/en/articles/6129141-messaging-the-client-automated-reminders , https://help.doublehq.com/en/articles/9436553-the-client-portal-for-clients , https://doublehq.canny.io/feature-requests/p/allow-client-to-pick-from-lists-and-classify-transactions-in-transaction-questio

Flow:
- The bookkeeper asks from the bank feed. The client answers in a branded portal (web plus iOS/Android). Edits sync back to QBO/Xero. This comes from the G2 listing summary and is not verified.
- Sign-in: **magic link** (single use, expires after 6 hours, and a new one cancels old ones), password or Google SSO. The magic-link details come from a search summary of Double's help. The portal **shows a count of open questions** on the dashboard and at the top (verified on live page). Transaction questions are kept separate from non-transaction questions (verified on live page). Questions can be **reassigned** to another contact (verified on live page).
- Reminders (verified on live page): **weekly by default, Mondays 8 AM ET**. Practice-wide schedule, and each client can have up to two custom schedules (weekly or monthly). Email and text reminders can be switched on per client. The text comes from a reminder-only number (no two-way texting) and links to the portal. Reminders only go out while items are "Waiting on client". **Resolved questions never trigger reminders.** Texts honour STOP.
- Status words seen: "Waiting on client", "resolved" (verified on live page).

Complaints (verified on live page, Canny request "planned", about 334 votes as shown):
- Clients have to type free-text answers ("rough account names"). Accountants want accountant-curated dropdowns instead of the full chart of accounts.
- One question per transaction, answered one at a time, is too slow for clients with many transactions. One accountant says a client went back to Excel after two months.
- **Several questions on one transaction (category + class + customer) overwhelm clients.**
- Accountants want a review step before client answers post, and per-transaction comment threads.
- Workaround mentioned: Uncat (see 1.5).

### 1.3 Dext (formerly Receipt Bank): item messaging on a receipt
Link: https://dext.com/blog/single/the-bookkeeping-app-as-a-client-communication-tool

Flow (verified on live page, high level only): the accountant sends a message **directly on a specific document** (a receipt or cost item). The client gets a **push notification**, opens **that receipt**, and replies. The whole exchange is **logged against the document** as an audit trail. Dext recommends asking soon after submission, while the client still remembers the purchase. The page doesn't cover attachments, statuses or reminders.
Dext Precision (the accountant-side health-check tool) flags duplicates, miscoded items and unusual transactions to "check, fix or dismiss". I found no live doc of it sending questions to the client (search summary of help.dext.com and the Xero App Store listing).
This is the closest model to Mutaba3a: phone app, one receipt, push, answer on the receipt itself.

### 1.4 Xero: Ask (Xero HQ / Partner Hub) and the older "Discuss" tab
Link: https://xero.com/uk/features-and-tools/practice-tools/xero-hq

- Ask (verified on live page): "a secure way to request information or documents from clients". Clients reply through **a secure login, whether or not they use Xero**. The accountant can "keep track of client replies and see queries which are outstanding". The live page says nothing about reminders or attachment details.
- Ask works as a **practice-level questionnaire tool, not tied to one bank line**. Ideas-forum posts (unverified, user-written) ask to send the Uncoded Statement Lines report through Ask and to attach documents to Ask questions. Both requests suggest Ask doesn't link to individual transactions well.
- Older Xero had a **"Discuss" tab on each unexplained bank line**. On a Clear Books community thread, accountants said it works for one-off comments but they still have to email the client to say new items are waiting. There is no push and no inbox. This comes from a search summary and may be dated.
- An ideas-forum proposal asks for an "Advisor query tag" on reconciled transactions, plus a report of queried items that the client answers. That is a request, not a shipped feature.
Lesson: a comment field on a record with no notification gets ignored.

### 1.5 Uncat: client categorises "uncategorised" transactions
Links: https://www.capterra.com/p/247759/Uncat/reviews/ , https://www.g2.com/products/uncat/reviews

- Model (from review snippets, unverified): uncategorised bank lines go to a holding account. The client sees the list in a simple portal and says what each one is, with no per-question setup by the accountant. Reminders are scheduled.
- Praise (review snippets): fewer manual follow-ups, easy month-end, and clients "directly answer what they believe" the category is.
- Complaints (review snippets): dated UI, few filters, sync delays, and "**limited options on scheduling when a client gets uncat requests**".
- Ratings shown in search results: Capterra 4.7 (264 reviews), G2 4.7 (44 reviews). Several snippets read like vendor-supplied copy.

### 1.6 Karbon: Client Requests / Client Tasks (practice management)
Link: https://karbonhq.com/client-portal/ (help article 1524439 returned 404 today)

- From search summaries (unverified): each request has a title, description and due date. The client can upload documents. The client portal opens with a **magic link generated each time requests are sent**. Automatic reminders can be scheduled, and **reminders stop after the fifth one** so the firm's emails aren't marked as spam. Not tied to a transaction.
- Useful pattern: a hard cap on reminders. Trap: generic tasks with no link to the record.

### 1.7 Ramp (and Mercury): "missing receipt" by text, answer with a photo (best in class outside accounting)
Link: https://support.ramp.com/hc/en-us/articles/360042588454-Submitting-receipts-memos-and-accounting-for-your-Ramp-transactions

Flow (verified on live page):
- After an in-person card purchase, Ramp **texts you that a receipt is needed**. You **reply with a photo** and Ramp **matches it to the transaction**. **Any text in the reply becomes the memo.** If no transaction matches, you can turn it into a reimbursement.
- Online purchases: SMS by default if a phone number is on file, otherwise email/Slack/Teams. Email reply: attach the receipt, write "memo: …" in the body.
- **Push is off by default.** When it's on, **tapping it opens the transaction**.
- Escape hatch: **"I don't have a receipt"** plus a reason.
- Recurring memo choices: "This transaction only" / "All future transactions for this merchant", and so on.
- Ramp's blog (search summary): reminders escalate to the manager if ignored, and the card can be locked until required items are done.
Mercury (search summary, help page returned 403): the same SMS-photo reply, STOP/START opt-out, in-person purchases only, and online purchases create a task.
Lesson: **the reply channel is the notification itself**. The person answers where they already are, in one step, and the photo lands on the right record.

### 1.8 Expensify (New Expensify): Hold with reason plus chat on the expense
Link: https://help.expensify.com/articles/new-expensify/reports-and-expenses/Approve-Expenses

- Verified on live page: the approver opens one expense → **More → Hold** → enters a reason. **Unhold** lifts it. When a report has held items, approving gives two options: approve the non-held amount or the full amount. **Held expenses move to a separate report**, so one question doesn't block the rest.
- Search summary of the "Coming from Expensify Classic" guide (unverified): chat sits directly inside expenses and reports, and people can be tagged. Older community posts say a comment shows as an in-app notification first and goes out by **email only if unread after a while**.
Lesson: one open question doesn't freeze everything else. Email is a fallback for unread in-app messages.

### 1.9 Regional: Israel and the Arab world (honest gap)
- **Morning / Green Invoice (חשבונית ירוקה)**: verified on live page (help-center/expenses-manage): expenses come in by **WhatsApp**, email, Google Drive or upload, and are auto-scanned. The expense report "can be sent easily to the accountant (רוה"ח)". The site has a "representatives system" (מערכת למייצגים) and a permissions page with a representative level that can manage expenses (search summary). **I found no per-document question or reply flow.** Accountant to client stays outside the product, almost certainly WhatsApp/phone (my inference, not sourced).
- **iCount**: an accountant portal with a built-in CRM of clients who joined via the accountant's code (search summary of icount.net/help/accountant-portal). No per-document query found.
- **Finbot** (Israeli accounting-office tool): the document-handling screen has a status for documents **waiting for missing information** (search summary, page 404 today). The client side wasn't documented.
- **Rivhit, Sumit**: nothing found.
- **Qoyod, Daftra, Wafeq (Arabic)**: searched in Arabic and found nothing on accountant-to-client queries on a document. Their content is about approvals and journal entries.
- Takeaway: **no Israeli or Arabic-market competitor I could find has an in-app "ask about this document" loop.** That is an opening, but also a sign that today's habit (WhatsApp) is the real competitor.

---

## 2. Content (patterns only, no copied text)

**Reason chips.** QBO uses only two presets ("more info", "receipt") plus custom. Double's users ask for accountant-curated choices. Keep the chips short, as noun phrases a client reads as a question about *their* record:
- Arabic first (natural register, MSA leaning toward simple, avoid bureaucratic nominal chains): patterns like «الإيصال ناقص» (receipt missing), «المبلغ غير واضح» (amount unclear), «التصنيف بحاجة لتأكيد» (category to confirm), «مَن هذا المورّد؟» (who is this vendor?). A direct question reads warmer in Arabic than a status noun. Avoid «يرجى التكرم» style formality in a two-line push. Avoid «فاتورة» when you mean a receipt. In 48 usage «إيصال/قسيمة» vs «فاتورة ضريبية» matter for VAT, so the receipt chip should ask for the document type the accountant needs.
- Hebrew: short nouns work well ("חסרה קבלה", "סכום לא ברור", "סיווג", "מי הספק?"). Hebrew push copy is usually terse. "מסמך" vs "קבלה" vs "חשבונית מס" carries the same VAT distinction.
- English: "Receipt missing", "Amount unclear", "Check category", "Who is this vendor?".
- Chips should be single-select plus an optional line. Double's complaint: several questions on one record overwhelm clients.

**Push / lock screen.** Pattern: who is asking + which record, never the amount or vendor details on the lock screen (the brief already requires no amounts). Ramp's push opens straight onto the transaction, and so should ours. Arabic pattern: "[accountant name] has a question about an expense", with the date as identifier if needed, never the amount. Keep it under about 40 characters for the Arabic title. Arabic strings run longer than English in some fonts and get truncated earlier on iOS lock screens (general localisation experience, not sourced).

**Email fallback.** Expensify's pattern: in-app first, email only if unread after a delay. Double/QBO pattern: a weekly digest of open items. Email subject pattern: count + accountant name ("2 questions from …"). Body: one card per open question with the reason chip and a single button that deep-links to that record. The amount can appear in the email body once inside the app/login, not in the subject.

**Reminders.** Default patterns seen: weekly Monday morning (Double), weekly (QBO), fifth reminder is the last (Karbon), stop when resolved (Double). For Israel the deadline is the 15th after each two-month VAT period for most bi-monthly filers (general knowledge; confirm with the product's tax notes). A reminder tied to *the accountant's deadline* makes more sense than a fixed weekday: "your accountant is closing [period]".

**Status words.** Open / Answered / Closed reads clearly. Arabic: «مفتوح / تمّ الرد / مُغلق». Hebrew: «פתוח / נענה / סגור». QBO's red dot on "client replied" is the signal accountants actually scan for.

---

## 3. Steal / avoid

**Steal**
1. **The question lives on the record, and the push opens that record** (Dext item messaging, Ramp push → transaction). No separate inbox hunt.
2. **Reply with a photo = attach to the record, and text = the note** (Ramp/Mercury SMS). One step from the client: tap, snap, send.
3. **"Client replied" dot on the row** plus a New / In progress / Complete filter (QBO Requests column). The accountant scans for dots, not text.
4. **"I don't have it" escape hatch with a reason** (Ramp "I don't have a receipt"). Without it, a missing receipt stays Open forever.
5. **Reminders only while something is waiting, stop on resolve, cap the count** (Double: none for resolved items; Karbon: stop after 5).
6. Bonus: **one open question doesn't block the rest** (Expensify moves held items to a separate report). The accountant can still close the period around one open item.

**Avoid**
1. **Create and send as separate steps, with a weekly digest as default** (QBO: no notification means weekly reminder only). The client waits days, and the accountant forgets to press send.
2. **A comment field with no notification** (old Xero "Discuss" tab: accountants still had to email clients).
3. **Several questions on one record, or free-text category answers** (Double/Keeper Canny: overwhelmed clients, "rough account names"). Use one chip and one reason, and never show the client the chart of accounts.
4. **Generic tasks not tied to a record** (Karbon client tasks, Xero Ask as a questionnaire). The client has to work out which charge is meant.
5. **Magic-link friction** (Double: single use, 6-hour expiry, a new link cancels old ones). In Mutaba3a the client already has the app. Email fallback should deep-link into the app, or into a login that survives a second tap.
6. **AI auto-follow-ups the client didn't expect** (QBO's Intuit Intelligence asks follow-ups on its own). That can feel like a bot interrogating the client in their second language. Keep any automation accountant-visible and optional.

---

## 4. The person's life

**The client** (small business owner or freelancer, 48, Arabic first, often Hebrew for official documents): lives on the phone. Receipts sit in WhatsApp chats with suppliers, in the car glovebox, or in a photo roll of hundreds of shots. They opened Mutaba3a to *record*, not to have conversations about bookkeeping. A question from the accountant lands between customer calls, and they'll answer only if it takes one tap and a photo, right now, and they can see exactly which expense it's about (date, vendor, their own note), not a ledger line. They may feel a question is an accusation, so the tone must read "need one thing" rather than "something is wrong". Lock-screen privacy matters: a phone shown to family or staff shouldn't reveal amounts. Many will still prefer to answer by WhatsApp voice note. Mutaba3a has to be quicker than that, or the accountant falls back to WhatsApp.

**The accountant** (desktop, dozens of clients, peaks before each bi-monthly VAT report and at year-end): today they send a WhatsApp like "what is this 340 shekel charge?". The answer arrives days later as a photo in a chat with 200 other messages. They then have to match it by hand to the line in their software and remember who still owes what. They need to ask in two clicks without leaving the review screen, see at a glance which records are still waiting and which have a reply (a dot), close a question without messaging back, and get the photo attached to the right document automatically. They don't want to manage reminders by hand. They do want to know the client saw it, and to be able to close the period with one item still open. What competitors show (QBO, Double, Karbon) is that accountants value **tracking what is outstanding** as much as the question itself.

---

## Sources
- QuickBooks request info on a transaction: https://quickbooks.intuit.com/learn-support/en-us/help-article/intuit-assist/request-information-transaction/L8ZXmgZYM_US_en_US
- Double reminders: https://help.doublehq.com/en/articles/6129141-messaging-the-client-automated-reminders
- Double client portal for clients: https://help.doublehq.com/en/articles/9436553-the-client-portal-for-clients
- Double Canny request (dropdowns in transaction questions): https://doublehq.canny.io/feature-requests/p/allow-client-to-pick-from-lists-and-classify-transactions-in-transaction-questio
- Double/Keeper on G2: https://www.g2.com/products/double-formerly-keeper
- Dext item messaging: https://dext.com/blog/single/the-bookkeeping-app-as-a-client-communication-tool
- Dext Precision: https://help.dext.com/en/s/article/what-does-dext-precision-do
- Xero HQ Ask: https://xero.com/uk/features-and-tools/practice-tools/xero-hq
- Xero "Advisor query tag" idea: https://productideas.xero.com/forums/940636-for-accountants-bookkeepers/suggestions/50123670--advisors-query-tag-for-reconciled-transactions
- Clear Books thread on Xero Discuss tab: https://secure.clearbooks.co.uk/community/ideas/6088
- Uncat reviews: https://www.capterra.com/p/247759/Uncat/reviews/ , https://www.g2.com/products/uncat/reviews
- Karbon client portal: https://karbonhq.com/client-portal/
- Ramp receipts and memos: https://support.ramp.com/hc/en-us/articles/360042588454-Submitting-receipts-memos-and-accounting-for-your-Ramp-transactions
- Ramp overdue receipt reminders: https://ramp.com/blog/receipt-compliance/send-automated-reminders-when-receipts-are-overdue
- Mercury SMS receipts: https://support.mercury.com/hc/en-us/articles/51662069481876-Using-SMS-for-receipt-reminders-and-uploads
- Expensify approve/hold: https://help.expensify.com/articles/new-expensify/reports-and-expenses/Approve-Expenses
- Green Invoice / Morning expenses: https://www.greeninvoice.co.il/help-center/expenses-manage/ ; permissions: https://www.greeninvoice.co.il/help-center/permissions/
- iCount accountant portal: https://www.icount.net/help/accountant-portal/
- Finbot document handling: https://finbot.helpjuice.com/he_IL/handling-documents

Gaps: no Reddit threads came up in search, so no first-hand r/Accounting or r/Bookkeeping quotes. FreeAgent, Sage, Botkeeper, Pilot and Figma weren't researched for lack of time. Figma's model (comment pinned on the object, reply in place, resolve) is well known, but I didn't verify it today.

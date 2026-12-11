# MUT-1427 research: two-way accountant <-> client messages

Date 2026-12-11. Research helper output for the MUT-1403 planner. Patterns only; nothing copied from competitors.

Evidence labels: **[V]** = stated on a vendor help or product page, seen through a web search result summary (page text itself was not fetched; TaxDome's help page returned 403 to fetch). **[R]** = from review sites (Capterra/G2). **[I]** = inferred or from general knowledge, not checked on a live page. Israeli/Palestinian market details are [I] unless noted.

---

## 1. The person's life

### The accountant (bookkeeper, רואה חשבון / מנהל חשבונות, محاسب)
- Small office, 1 to 5 people, 50 to 300 client businesses. Desktop at the office all day; phone in the evening and at the weekend. [I]
- The calendar rules the month: VAT and income-tax advances are due around the 15th (reports can run to the 20th with online filing in Israel). The two weeks before the deadline are chasing: missing invoices, bank statements, a receipt for an unclear expense. [I]
- Chasing is the same ten sentences to many people: "send me the March invoices", "what is this 4,200 transfer?", "is this expense for work?". Many are tied to one document or one transaction.
- Today: personal WhatsApp (one chat per client, mixed with family and friends), phone calls, email, sometimes a client portal of the invoicing tool. [I] The invoicing tools found (morning, formerly Green Invoice) give the accountant a permissioned view and automatic reports, but no in-app conversation that was found; their help routes questions to chat, email, WhatsApp with support. [V: greeninvoice.co.il contact page, App Store listing]
- Costs:
  - Documents arrive as WhatsApp photos, get lost in the scroll, no record tied to the business or the month.
  - Personal and work are mixed on the accountant's own phone; leaving the firm means the history goes with the person.
  - No answer to "who has not replied" without scrolling 200 chats.
  - Pinging clients at 22:00 gets quick replies but also complaints, and the accountant cannot tell a client "I read it at 08:30".

### The client (freelancer or small business owner)
- On the phone, between jobs, in a car, on site. Reads in a few seconds, answers with one tap or one photo. Not a bookkeeper; does not know the vocabulary.
- Has one or several businesses (MTB3A profiles), possibly more than one accountant over time. Wants the question next to the thing it is about (this payment, this receipt), not a general chat.
- Dislikes: being pinged at night or on the weekend, a new app to install and check, messages that mix business with the accountant's other clients, not knowing if the accountant saw the reply.
- Needs: see what was asked and what is still open; mute without offending; stop an accountant who is no longer theirs.

---

## 2. Similar apps

No app was found that does exactly "per (client business, accountant) conversation inside the bookkeeping app", so these are the nearest neighbours. Where a page could not be reached it says so.

### 2.1 Karbon (Triage) - accountant inbox, firm side
- Flow: one inbox called Triage holds email, @mentions, client requests, work assignments, notes, tasks. Views: All, Unread, Notifications (everything except email). [V: help.karbonhq.com 5574239]
- Unread: unread items bold; mark unread from the item menu; reading in Triage marks read in the mailbox and clearing archives it (synced). [V]
- Notifications: per-thread switch-off, then notified only on explicit @mention; global pause from profile, items still collect, a small "z" icon shows paused. [V: help article + 2021 release note]
- Client uploads arrive as one item per batch; unread batches for the same work item merge. [V: 2026-11-23 release note]
- Clients: Karbon is email-centred; no client mobile conversation UI was found in this search. [V, negative]
- Praise/complaints: not collected here.
- Links: https://help.karbonhq.com/en/articles/5574239-overview-of-triage , https://karbonhq.com/release-notes/nov-23-2026/ , https://karbonhq.com/release-notes/september-27-2021

### 2.2 TaxDome - chats in portal and mobile
- Flow: chats built in beside email and SMS, web and mobile; internal staff messages clients cannot see. Staff who start a thread are notified through an inbox, email or both when the client replies or uploads; others only if @mentioned. [V: help.taxdome.com/article/1487-chats-overview, via search summary]
- Client side: push on mobile for new messages; can upload documents into the thread; email notification always sent, with message text hidden by default (firm may show it). Client can start a chat from portal home or "Message firm" on mobile unless disabled. [V: academy.taxdome.com, help.taxdome.com article 38]
- Reminders: optional reminders for unread messages and open tasks, stop when read or done. [V]
- Reviews: praise secure messaging and everything in one place; complaints that messaging is "severely lacking" with no main messaging page in the left panel, and that the client portal scatters messages, to-dos, contracts and documents. [R: Capterra TaxDome pages 14 to 63]
- Mute/block: not found. [V, negative]
- Link: https://help.taxdome.com/article/1487-chats-overview (403 to fetch; summary only)

### 2.3 Liscio - secure messages, client app first
- Flow: Secure Messages is its own channel; each message lands on the client Timeline. Client uses a mobile app or web portal. Firm uses a separate app (FirmDash). [V: liscio.me/features/secure-messages, App Store listings]
- Notifications: email on every firm message or file, cannot be turned off for clients; push only if the app is installed (new message, reply, task, task comment); optional text message when the firm picks "Notify via text", client can opt out and the firm is told. [V: Liscio help centre]
- Reviews: small sample; praise for ease of use; complaints that the mobile app lacks some functions, cost, features for larger teams. Weak evidence. [R: G2/Capterra via comparison sites]
- Takeaway: they force email on the client; MTB3A wants the opposite (mute).
- Links: https://liscio.me/features/secure-messages , https://intercom.help/liscio-inc/en/articles/10574197-client-notifications

### 2.4 Canopy - client messaging thread per client
- Flow: two-way messaging channel; every contact invited to the client portal sees the same thread; unread thread shows a red bar by the client name, red dot on Inbox and Client Messaging tabs. [V: support.getcanopy.com 14712967]
- Takeaway: shared thread among all portal contacts is the opposite of MTB3A's privacy needs (thread is per business and accountant pair, and an employee of the client should not automatically see it).
- Link: https://support.getcanopy.com/en/articles/14712967-how-do-i-use-client-messaging

### 2.5 Xero HQ / Practice Manager Client Hub
- Flow: Client Hub ties messages, comments, files and action items to each client and job; clients view requests, send messages and exchange documents from web or mobile; firm can link its own email. [V: apps.xero.com Client Hub listing, via search]
- Ratings: G2 client portal score 9.6 (Xero PM, 19 reviews) vs 8.0 (QBO Accountant, 5 reviews); tiny samples. [R]
- Link: https://apps.xero.com/us/function/practice-manager/app/client-hub
- QuickBooks Online Accountant: no dedicated messaging feature found. [V, negative] Do not cite it as a model.

### 2.6 Front (shared inbox) - best-in-class inbox mechanics
- Assigning a conversation removes it from everyone else's unread queue; internal comments, @mentions, shared drafts, WhatsApp channel. [V: front.com/use-case/shared-inbox, via search]
- Takeaway for a 2-5 person office: assignment and internal notes matter once staff exist (see the accountant-office epic MUT-1540), not in v1 of a solo accountant.
- Link: https://front.com/use-case/shared-inbox

### 2.7 WhatsApp Business (labels, quick replies) and Intercom (conversation states)
- Not verified on a live page (search found nothing). From general knowledge [I]: WhatsApp Business has coloured labels on chats (e.g. "waiting for documents"), quick replies, away messages with hours. Intercom has Open / Snoozed / Closed states and "away" mode with reply expectations. Both teach the same: the accountant needs a state per thread, not only read/unread.

### 2.8 Israeli tools
- morning (ex Green Invoice): accountant access with permissions and automatic reports; no in-app accountant chat found. [V: greeninvoice.co.il, search summary]
- Rivhit, iCount, Sumit: no findable evidence of per-client in-app messaging; not verified. [I]
- Conclusion: the in-app thread is not a known feature of Israeli invoicing tools; the competitor is WhatsApp, not software.

---

## 3. Content

### 3.1 Words other apps use
| Thing | Words seen |
|---|---|
| Whole feature | Secure Messages (Liscio, TaxDome), Client messaging (Canopy), Chats (TaxDome) |
| Firm inbox | Triage (Karbon), Inbox (Canopy, Front) |
| Unread | bold item, red dot, red bar, "Unread" filter |
| Mute | "turn off notifications for a thread", "paused" with a z icon (Karbon), opt out of text (Liscio) |
| Closed state | Closed, Done, archive |

### 3.2 Proposed labels (draft, Arabic and Hebrew need Basel or a native reviewer; Arabic through `arabic-copy-pass`)
Arabic: MSA, common words only (memory: no rare words; "plan" is «برنامج»).

| Surface | English | Arabic | Hebrew |
|---|---|---|---|
| Feature name | Accountant messages | رسائل المحاسب | הודעות רואה החשבון |
| Per-client tab | Messages | الرسائل | הודעות |
| Accountant's cross-client page | Inbox | الوارد | תיבת הודעות |
| Mute | Mute | كتم | השתקה |
| Block | Block | حظر | חסימה |
| Quiet-hours line | Push and email go at 08:30 | الإشعارات والبريد يصلان الساعة 08:30 | התראות ומייל יישלחו ב-08:30 |
| Thread after access ended | Access ended | انتهى الوصول | הגישה הסתיימה |
| Read-only thread, under it | (no sentence; composer replaced by the label) | - | - |
| Unread filter | Unread | غير مقروءة | שלא נקראו |
| Who is waiting | Waiting for client | بانتظار العميل | ממתין ללקוח |

Notes:
- «الوارد» is the common Arabic app word for inbox; «صندوق الوارد» is longer and also common. Keep the short form.
- «رسائل» is plain; avoid «مراسلات» (formal) and «محادثة» only if "thread" needs a name (it is common and fine for a chat).
- English: "Accountant messages" alone; avoid "Secure messages" (security claim not needed).
- UI copy rule: no explainer sentences. The quiet-hours line is the only helper text, shown once under a message sent in quiet hours, because it tells the sender what happens next.
- «العميل» for client matches the app; Hebrew «לקוח».

---

## 4. Steal / avoid

Steal:
1. **Unread as a filter plus bold row, and a dot on the tab** (Karbon Triage, Canopy). Accountants with 200 clients live on "Unread", not on 200 threads. Add a count on the inbox tab only.
2. **Per-thread mute, global pause with a small marker** (Karbon). MTB3A's mute: items still arrive in-app, a small icon shows muted; this matches "in-app immediate, push/email held".
3. **Message text hidden in email by default** (TaxDome). Money data stays out of mail; push and email say "new message from X", open the app to read.
4. **Attach the question to the thing** (Karbon client requests as notifications; Xero Client Hub ties messages to jobs; TaxDome upload into a thread). A message can link a payment or document; the client's one-tap answer sits next to it.
5. **Opt-out by the client without telling the firm drama** (Liscio tells the firm when a client opts out of text; MTB3A should not show the accountant "muted" at all, only that delivery is in-app).

Avoid:
1. **Shared thread for every portal contact** (Canopy). In MTB3A the thread belongs to the (business, accountant) pair; adding an employee must be a separate decision.
2. **Messaging buried in the portal** (TaxDome reviews: no main messaging page, features scattered). The accountant Inbox must be a first-level page; the client has Messages per business, reachable from the business, plus an unread badge on the bar.
3. **Forced email with no off switch for clients** (Liscio). MTB3A has mute and block.
4. **One inbox for everything** (Karbon mixes email, mentions, tasks). Keep Inbox = conversations only; document inquiries (MUT-1561) link into a thread, not a second list.
5. **Reminders that nag unread** (TaxDome reminders for unread messages). Skip in v1: contradicts quiet hours and mute.
6. **Open or read receipts to shame the client** [I]. Show "read" only to the sender if at all; decide in the plan.

---

## Open points for the planner
- Is "Waiting for client" a derived state (last message is the accountant's) or a manual flag? Derived is cheaper and needs no extra UI.
- Staff on the accountant side (MUT-1540): assignment of threads is out of scope for v1.
- What happens to unread counts for a blocked sender: no count, no push, thread hidden from client's list or shown with "Blocked"? Needs a decision.
- Quiet hours 21:00-08:30 in whose time zone: the recipient's profile time zone (Israel and Palestine share Asia/Jerusalem; diaspora clients exist).
- Not verified: Rivhit, iCount, Sumit, Financial Cents, WhatsApp Business labels, Intercom behaviour. A second pass with live page fetches would be needed to cite them.

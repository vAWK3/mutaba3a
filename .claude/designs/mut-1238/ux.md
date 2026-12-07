# MUT-1238 Support desk: UX, IA and flows

ux-architect (epic-ops), 2026-12-07. Inputs: the epic's Decisions and Shape, `docs/designs/support-system.md` (approved), `research.md`, the housekeeper's terms (Confluence 36864001), `DESIGN.md`, the Flutter theme. Wireframes: `wireframes.html` in this folder (A/B/C switcher, ar/en/he, light/dark, state chips per surface).

Pending Basel (planning uses the recommendation): clock hours Mon-Fri 09:00-17:00 Asia/Jerusalem; first name on replies. The wireframes show "Reply by Tue 13:00" style times and the first name "Sara" (staff) for that reason.

## 1. Information architecture

### Objects and names

| Object | ar | en | he (draft) | Never |
|---|---|---|---|---|
| The action of asking a person | اطلب المساعدة | Ask for help | בקשת עזרה | ticket, case, request |
| A conversation (thread) | رسالة | Message | הודעה | ticket, case |
| The person's list | رسائلك | Your messages | ההודעות שלך | requests, cases, inbox |
| Reply-by time | الرد حتى ‹اليوم الساعة› | Reply by ‹day time› | מענה עד ‹יום שעה› | SLA, "soon", "within 24h" |
| Context line | ما يُرسل مع رسالتك | What we send with your message | מה נשלח עם ההודעה | diagnostics, logs |
| Per-screen help (S4) | مساعدة | Help | עזרה | FAQ |
| Step guide (exists) | الدليل | Guide | מדריך | |
| Staff (console only) | | queue, owner, note, saved reply | | agent (UI) |

Categories (server enum, person-facing labels): signin «الدخول» Sign-in · money «مبالغ لا تبدو صحيحة» Money looks wrong · tax_authority «سلطة الضرائب» Tax Authority · security «أمان الحساب» Account security · how_to «كيف أعمل…» How do I… · billing «الاشتراك والدفع» Plan and payment · idea «فكرة أو اقتراح» Idea · other «شيء آخر» Something else. P1 = the first four; the person never sees "P1".

Statuses, person side: open → «بانتظار ردّنا» Waiting for our reply (with reply-by) · waiting_on_person → «ردّينا» Replied · closed → «مغلقة» Closed. Console side: Open / Waiting on person / Closed; closing asks the outcome (product_fix «fixed in product», guide «guide written», answer «answered»).

### Where it lives

- **Portal (signed in):** the shell has no sidebar or header: floating glass chrome (Reports corner, pill nav, You island; `src/hosted/shell/HostedShell.tsx`). Account things live on the You page. One entry (where depends on the alternative, §4), Your messages reachable from the same entry, and an unread dot only when a staff reply is unseen. Deep link from the reply mail: `/messages/$threadId` opens the thread drawer over the page the person lands on (drawer-first; no new page in A and C; B uses the panel).
- **Portal (signed out):** same entry; the Ask drawer adds an email field and Turnstile, no category list beyond signin/other/how_to (signed-out people's real reasons), no Your messages (replies go by email only).
- **Phone:** Account › Help (row) and the "?" on a screen's app bar (S4 slot; in S2 it opens Ask with the screen attached). Push on reply opens the thread.
- **Console:** `/operator/support` (queue) inside `OperatorLayout`, a new SectionTabs tab «Messages» (after Signups, before Accounts) with a count of threads under 25% left + late; thread opens beside the queue. Account actions stay one click away (link from the context pack to the existing account lookup).

### Links

Ask → Received → (Your messages | back where you were). Reply mail → thread. Push → thread. Console thread → account lookup (existing), → incident procedure link when category = security. Guide drawer's existing «تحتاج مساعدة؟» link → Ask drawer with guide_id attached (replaces the mailto).

## 2. Journey

- **First time (signed in, portal, desktop):** a freelancer on Owed sees a client total she doesn't expect → Help → Ask → picks "Money looks wrong" → types two lines → sees the context line (screen, plan, app version) → Send → "Received · Reply by Tue 13:00" → closes, carries on. Acknowledgement mail arrives with the same time. Next morning: mail "Sara replied" + unread dot in the portal; phone push if she has the app (S2). She opens it, reads, answers "thanks" or nothing. Staff close as answer/guide/product_fix.
- **Locked out (signed out, phone or web):** on Sign-in, "Ask for help" under the form → email + message + Turnstile → "Received · Reply by …, by email". Reply by email only.
- **Hundredth time:** an accountant with several client books opens Your messages to see two open ones and their reply-by times; categories remembered? No: no remembered state, each ask starts at the category list (fewest decisions holds since the list is one tap).
- **Staff day (Tue/Thu assistant, Basel sweeps M/W/F):** open console → Messages (sorted by time left) → "Mine / Unassigned / P1" filter → take the top one (owner set by replying or by "Take") → read the message with the context pack beside it → insert a saved reply, edit, send (in app + email) → status moves to Waiting on person. A P1 arrival pushes Basel at once; a thread under 25% left nudges Basel.

## 3. Flows

### 3.1 Ask (portal, signed in)
1. Help entry → Ask drawer opens over the current page (the page stays; the route is the context).
2. Category: one list, eight rows, one tap. (Fewest decisions: no subcategories, no priority question; P1 is inferred from the category.)
3. Message: one text field, autofocus, the category shown as a chip above it (tap to change). Draft is kept per device until sent (survives interruptions).
4. Context line under the field: "Screen, plan and app version are attached · Remove". Tap the line to see the exact values (consent by visibility). Remove → the line reads "Nothing attached · Undo" (undo, no confirm).
5. Send (disabled until 1+ non-space characters). Sending state on the button; the drawer stays.
6. Received: one line with the reply-by time, two actions: "Your messages" and "Done". No reassurance sentence.
- Edges: offline → Send kept, button reads "Send when online" and the draft stays (no silent queue on web: the portal shows "Not sent. You're offline." with Retry); server error → inline error under Send with Retry, draft kept; rate limit (5/hour) → "Too many messages. Try again at 14:20."; P1 category → same flow, no extra copy (P1 is staff-side); security → same flow (incident hand-off is staff-side).

### 3.2 Ask (signed out)
Same drawer, plus Email (required, validated inline) before the message, Turnstile under the field, no context line beyond locale/platform/app version (no profile exists; shown the same way, removable). Received: "Received · Reply by Tue 13:00 · by email to dana@…". No Your messages link.

### 3.3 Your messages
List, newest activity first. Row: category label, first line of the last message, state («بانتظار ردّنا · الرد حتى الثلاثاء 13:00» / «ردّت سارة» + unread dot / «مغلقة»), date. Tap → thread.
Thread: bubbles (person on the reading-start side, staff on the other, staff bubble carries the first name), reply-by line while open, composer at the bottom while not closed. Closed: composer replaced by "Ask again" (opens Ask with the same category). Reply arrives while open: the bubble appears in place with a short highlight; no toast if the thread is on screen (calm); dot clears when seen (`support_reply_seen`).

### 3.4 Phone (S2)
Account › Help → screen "Help" with "Ask for help" (filled button) and Your messages below (one screen; A/C) or straight to the conversation (B). Screen "?" → Ask as a bottom sheet with that screen attached (sheet rises from the "?"; dismiss back to it). Received replaces the sheet content; swipe down closes. Push on reply → thread screen. Offline: the message is queued in the app's outbox (phone app already works offline for records), the bubble shows "Waiting to send"; sends on reconnect.

### 3.5 Console
Queue → thread with context pack beside → owner (Take / reassign) → status → category/priority (editable; P1 derived, overridable) → saved replies (insert into composer, then edit; never auto-send; per language, the thread's locale preselected) → internal note (toggle on the composer, tinted, lock label, "Note" button instead of "Send") → reply (sends in app + email) → close (asks outcome: Fixed in product / Guide written / Answered). Late threads stay on top in red with text ("Late by 1 h 20 m"). S5 "AI draft" button: in the composer toolbar beside Saved replies, disabled in S1 (placeholder only). S4 "Help for this feature": the console shows guide_id from the pack as a link, and the person-side "?" sits in page/drawer headers (see A/B/C).

## 4. The three alternatives

### A. Help in the shell (a place you go)
**Thesis:** Help is a fixed place: a «Help» group on the You page (Ask for help, Your messages) and a dot on the You island when a reply is unseen; on the phone, a Help row on Account. One drawer holds Ask on top and Your messages under it. Console: three columns (queue · thread · context pack).
- Best at: Familiarity (Apple §16.4: same place on every page, like Settings), predictable; the console's three columns show everything at once on a wide screen.
- Costs: one extra tap from a stuck moment (the person leaves their context mentally, though the route is attached); the drawer mixes two jobs (ask, read).
- Learns from: Help Scout Beacon (history + contact in one panel), Front/Missive (three-pane inbox).

### B. A conversation (a person you message)
**Thesis:** support looks like a chat with a named person: a fourth glass corner button (beside the Reports corner) opens a side panel (portal) / full screen (phone) that is one running conversation per topic; the Ask is the composer itself (category as chips after typing). Console: inbox list + chat, context pack as a collapsible rail.
- Best at: the WhatsApp expectation (research §1), Delight/Simplicity of a human tone; reply arrives in a familiar shape.
- Costs: implies live chat (a person expects an answer in minutes, we promise a working day: Responsibility conflict); a floating button sits over money tables on every page (Calm, and the no-badges rule); category picked after typing is easy to skip, weakening P1 routing.
- Learns from: Intercom Messenger, Crisp.

### C. Help where you are (contextual, grows into S4)
**Thesis:** every page and drawer header carries a "?" (the S4 slot, live in S1 as the Ask entry); it opens a Help drawer for that page: S4 topics from `src/content/guides` above, "Ask for help" below, with the screen already attached. Your messages lives on the You page (Help group) with a dot on the You island. Console: a dense queue table with a clock column; the thread opens in a wide drawer over the table with the context pack in its side column.
- Best at: "Starts where they already are" (principle 1) and Simplicity (Apple §16.6): asking from the stuck moment, context true by construction; the same "?" becomes per-feature help in S4 without moving anything; the console stays drawer-first like the portal.
- Costs: a "?" in every header is many touchpoints to build and QA (header component change once, though); Your messages is a step further away (You page) for the hundredth-time accountant; before S4 content exists, the topics area is empty for most pages (shows only "Ask for help").
- Learns from: Xero (page-aware "?" then contact, without hiding contact at the bottom), Linear (type chip feeding triage).

### Recommendation: C, with A's You-page entry as the second door
C wins on principle 1 (starts where they are), Simplicity and Purpose: the stuck moment is a screen, the context pack is a screen, and S4 is a "?" per screen, so one entry grows instead of two. Add from A the «Help» group on the You page (same drawer, route attached) so the place is also findable without a page (Familiarity) and Your messages has a stable home there; C already puts Your messages there, so this costs one row. Console: take C's table + drawer (drawer-first, scans 30+ rows, sorts by time left), with A's always-visible context column inside the drawer. B is rejected: its chat shape promises minutes (Responsibility) and the floating button breaks Calm over money tables.

## 5. State inventory

| Surface | States |
|---|---|
| Help entry | default; unread dot (staff reply unseen); signed-out (same entry, no dot) |
| Ask: category | default list; P1 rows look the same (no "urgent" label) |
| Ask: message | empty (Send disabled); typing; draft restored; context attached; context removed (Undo); sending; error (Retry, draft kept); offline (web: not sent + Retry; phone: queued); rate-limited (time to retry) |
| Ask: signed out | email empty/invalid (inline); Turnstile pending/failed ("Check failed. Try again."); sending; received (by email) |
| Received | reply-by today ("Reply by today 16:00"), next working day, after a weekend/holiday ("Reply by Mon 13:00") |
| Your messages | loading (3 skeleton rows); empty ("No messages yet." + Ask for help); list; load error (Retry); offline (phone: cached list + "Offline" line; web: error state) |
| Thread | open (reply-by line); replied (staff bubble + first name); reply arrives while open (bubble appears, no toast); waiting to send (phone); closed (composer replaced by "Ask again"); load error |
| Console queue | loading; empty per filter ("Nothing here."); rows on time / under 25% left (amber + "1 h 10 m left") / late (red + "Late by 40 m"); unassigned; P1 marker; filter Mine/Unassigned/P1/Closed |
| Console thread | context pack (all keys; "Removed by the person" when removed); owner none/mine/other; status; category/priority edit; composer reply/note; saved reply inserted; sending; send failed (Retry); close dialog (outcome required); security category: incident procedure link; AI draft (disabled, S5) |

## 6. Copy deck

Keys under `support.*` (portal i18n) and `support_*` (Flutter ARB). Hebrew strings are drafts for a Hebrew speaker's review. Times 24-hour, Levantine month/day names via getLocale.

| key | ar | en | he (draft) |
|---|---|---|---|
| support.entry | مساعدة | Help | עזרה |
| support.ask.title | اطلب المساعدة | Ask for help | בקשת עזרה |
| support.ask.categoryLabel | عن شو بدك تسأل؟ | What is it about? | במה מדובר? |
| support.cat.signin | الدخول للحساب | Sign-in | כניסה לחשבון |
| support.cat.money | مبالغ لا تبدو صحيحة | Money looks wrong | סכומים לא נראים נכון |
| support.cat.tax_authority | سلطة الضرائب | Tax Authority | רשות המסים |
| support.cat.security | أمان الحساب | Account security | אבטחת החשבון |
| support.cat.how_to | كيف أعمل… | How do I… | איך עושים… |
| support.cat.billing | الاشتراك والدفع | Plan and payment | מנוי ותשלום |
| support.cat.idea | فكرة أو اقتراح | Idea | רעיון |
| support.cat.other | شيء آخر | Something else | משהו אחר |
| support.ask.messagePlaceholder | اكتب رسالتك | Write your message | כתבו את ההודעה |
| support.ask.email | بريدك الإلكتروني | Your email | האימייל שלך |
| support.ask.emailInvalid | تحقّق من البريد | Check the email | בדקו את האימייל |
| support.context.line | مرفق: الشاشة والخطة ورقم الإصدار | Screen, plan and app version are attached | מצורפים: מסך, מנוי וגרסה |
| support.context.remove | إزالة | Remove | הסרה |
| support.context.removed | لا شيء مرفق | Nothing attached | לא מצורף דבר |
| support.context.undo | تراجع | Undo | ביטול |
| support.context.detailsTitle | ما يُرسل مع رسالتك | What we send with your message | מה נשלח עם ההודעה |
| support.send | إرسال | Send | שליחה |
| support.sending | جارٍ الإرسال | Sending | שולח |
| support.received.title | وصلتنا رسالتك | Received | ההודעה התקבלה |
| support.received.replyBy | الرد حتى {when} | Reply by {when} | מענה עד {when} |
| support.received.byEmail | بالبريد إلى {email} | by email to {email} | באימייל אל {email} |
| support.done | تم | Done | סיום |
| support.messages.title | رسائلك | Your messages | ההודעות שלך |
| support.messages.empty | لا رسائل بعد | No messages yet | אין הודעות עדיין |
| support.state.waiting | بانتظار ردّنا | Waiting for our reply | ממתין לתשובה שלנו |
| support.state.replied | ردّ/ردّت {name} | {name} replied | {name} השיב/ה |
| support.state.closed | مغلقة | Closed | סגורה |
| support.thread.reply | ردّ | Reply | תשובה |
| support.thread.askAgain | اسأل من جديد | Ask again | לשאול שוב |
| support.err.send | لم تُرسل. | Not sent. | לא נשלח. |
| support.err.offline | لم تُرسل. أنت غير متصل. | Not sent. You're offline. | לא נשלח. אין חיבור. |
| support.err.retry | أعد المحاولة | Retry | ניסיון חוזר |
| support.err.rate | رسائل كثيرة. حاول الساعة {time} | Too many messages. Try again at {time} | יותר מדי הודעות. נסו שוב ב-{time} |
| support.err.turnstile | فشل التحقق. حاول مرة أخرى | Check failed. Try again | הבדיקה נכשלה. נסו שוב |
| support.phone.queued | بانتظار الإرسال | Waiting to send | ממתין לשליחה |
| support.phone.offline | غير متصل | Offline | אין חיבור |
| when (examples) | اليوم 16:00 · بكرا 13:00 · الثلاثاء 13:00 | today 16:00 · tomorrow 13:00 · Tue 13:00 | היום 16:00 · מחר 13:00 · יום ג׳ 13:00 |

Console strings (English-first staff UI, still i18n keys `operator.support.*`): Messages, Mine, Unassigned, P1, Closed, Take, Owner, Status (Open / Waiting on person / Closed), Category, Priority, Saved replies, Note, Send, "Sent in app and by email", "{h} h {m} m left", "Late by {h} h {m} m", Close…, "How did it end?" Fixed in product / Guide written / Answered, Incident procedure, AI draft (S5), Account.

Acknowledgement mail (S1): subject «وصلتنا رسالتك · الرد حتى الثلاثاء 13:00» / "Received · reply by Tue 13:00"; body: the person's message quoted, one button "Open in MTB3A" (signed-in) or nothing (signed-out). Reply mail: subject "{name} replied", the reply text, button "Open in MTB3A".

Word rule kept: no "one working day" anywhere in UI or mail until S0 is live; the time itself is the promise.

## 7. Decisions (principle named)

1. Category before message, one tap, eight rows: Fewest decisions + Purpose (P1 routing is the reason; the person isn't asked "how urgent"). Linear's type chip.
2. Reply-by as a wall-clock time, never a duration or a promise sentence: Responsibility (honest, measurable), Simplicity. Intercom's vague buckets avoided; word rule on "one working day".
3. Context line visible, tappable for exact values, removable with Undo not confirm: Agency + Responsibility (privacy). Research §4.
4. Received is quiet: one line, two buttons, no toast elsewhere: Calm.
5. No unread badge counts in the portal, only a dot when a staff reply is unseen: Calm, no badges for their own sake.
6. Signed-out = email + Turnstile, three categories: Nothing to set up; research "sign-in trouble cannot reach the in-app form".
7. Drawer over the current page (portal), bottom sheet from its trigger (phone): Spatial consistency (Apple §7), drawer-first rule.
8. Console sorts by time left, colour always paired with text: Craft, Accessible (colour-blind, RTL).
9. Saved replies insert then edit, never auto-send; AI draft slot disabled in S1: Responsibility (Apple §16.3, AI).
10. No WhatsApp mention in UI: minimal copy rule; research suggested one line, dropped.

## 8. Conflicts and notes for the planner

- **B conflicts with the no-explainer/minimal-copy and Calm rules** only mildly, but its floating corner button on every page conflicts with the memory "no badges / calm" spirit and with "no totals on home" only if it overlapped the home (it does not show totals). Main conflict is the live-chat expectation vs. the working-day promise.
- **"Name on reply = first name" is pending Basel** (Open question 2). Wireframes show "Sara"; if he picks a team name, `support.state.replied` becomes «ردّ فريق MTB3A» / "MTB3A replied".
- **Pilot terms say 2 working days**: wireframes show only times, never the phrase.
- **S4 "?" topics** need guide content per screen; today only three guides exist (accountant-access, issue-first-invoice, tax-authority), so C's topic area is empty on most pages until S4 ships. That is acceptable (Ask still works) but the planner should not promise the topics in S1.
- Hebrew strings are drafts.

# MUT-1427 UX: two-way conversations between an accountant and a client

ux-architect for epic MUT-1403 (planner plan-mut-1403), 2026-12-11. Scope: MUT-1427 only (S2 portal, S3 phone). Templates (MUT-1453) and temporary access (MUT-1426) are parked. Inputs: `research.md`, `plan.md` §2, spike `mut-1446-accountant-threads.md` §4/§6/§8, ADR-508, the shipped support thread (`src/hosted/support/`, `support_thread_screen.dart`), the chip sheet (`shell/ProfileSheet.tsx`), the profile settings page (`profileSections.ts`), the desk (`ClientBooksPage.tsx`, `messages/MessagesTab.tsx`, `ClientDrawer.tsx`).

Wireframes: `wireframes.html` in this folder (A/B/C, Client/Accountant, a state picker, ar/en/he, light/dark, portal 1024×700 and phone 390×844, "Simulate push"). **Recommended: A.** Nothing below is built before Basel picks.

Already decided, not reopened here: no reply by email in v1; block stops messages only and the grant stays; mute stops push and email, never the thread; quiet hours 21:00–08:30 (in-app at once, the sender sees "Push and email go at 08:30"); one thread per (profile, accountant); an ended grant removes the thread for the accountant and leaves it read-only, labelled, for the client; no money in push; the accountant cannot block a client; broadcasts keep the 4-step send flow and land in each pair's thread.

---

## 1. Information architecture

### Objects and names

| Object | Arabic | English | Hebrew (draft) | Notes |
|---|---|---|---|---|
| The client's door and page | من محاسبك | From your accountant | מרואה החשבון | shipped `hosted.msg.client.title`, kept |
| One (profile, accountant) thread | المحادثة | Conversation | שיחה | glossary: محادثة for the whole |
| One entry in it | رسالة | message | הודעה | |
| The accountant's list of all clients' threads | المحادثات | Conversations | שיחות | not «الوارد»: glossary picks محادثة; "Inbox" invites Karbon-style mixing (research avoid #4) |
| Send a message (broadcast flow) | أرسل رسالة | Send a message | שליחת הודעה | shipped `hosted.msg.send.cta`, unchanged |
| Reply (composer button) | ردّ | Reply | תשובה | shipped `hosted.support.thread.reply` |
| Mute (per accountant) | البريد وواتساب | Email and WhatsApp | מייל ו-WhatsApp | shipped switch `hosted.msg.client.mute`; see conflict C1 |
| Block | حظر | Block | חסימה | glossary; stronger than mute, does not end access |
| End access | إيقاف الوصول (on «المشاركة») | Stop access (on Sharing) | הפסקת הגישה (בשיתוף) | shipped `hosted.sharing.accountants.*`, kept apart from Block |
| The accountant's client | عميل | client | לקוח | never «زبون» here |
| The other side's name | the accountant by name; support shows «فريق الدعم» | | | support stays under You › Help and never lists these |

### Where it lives (recommended A)

- **Client, portal and phone**: profile chip › sheet › second group: «من محاسبك» (with a count) above «إعدادات ‹profile›» and «+ ملف جديد». The row shows only where the open profile has an ACTIVE grant or any thread (never on Personal). One thread → it opens straight in the `?thread=` drawer (portal) or a pushed screen (phone). Two or more → the drawer/screen opens on the list first.
- **Second door, same thread**: the profile settings page › «المحاسب» section lists each accountant card with «المحادثة» (and Sharing). Secondary; most people come from the chip or a push.
- **Push and mail** open the thread directly (`?thread=<id>` deep link; phone push router).
- **Accountant, portal**: Client books › «الرسائل» tab (dot when unread) › subtabs «المحادثات · 3» (new, first) · مجدولة · مُرسلة · القوالب. Filters: الكل · غير مقروءة · بانتظار العميل. A row opens the thread in a drawer over the page. The client drawer (`?client=`) gets one «المحادثة» row at the top, opening the same thread.
- **Accountant, phone**: ✦ More › Client books › segmented «العملاء | المحادثات · 3» › thread. (Client books in More is "pending his confirm" in memory; see C4.)
- **Gone**: the You › «من محاسبك» row (MUT-984) and the phone Account row: the chip is the door (Model 2).

### What links to what
push / mail → thread · chip dot → sheet row count → thread (or list) · settings › Accountant card → thread · Sharing ↔ the accountant card (end access) · desk Messages dot → Conversations → thread · client drawer → thread · Send detail ← broadcast message («أُرسلت لعدّة عملاء», accountant side only).

---

## 2. Journey

**Amal (client, owner of «مخبز أمل», phone first).**
- First time: Rana's monthly VAT reminder (a broadcast) arrives. Lock screen: «متابعة · رسالة جديدة من محاسبك» (no name, no text). Tap → the thread, Rana by name, the message across from her. She types «بعثت الفواتير اليوم» and taps ردّ. Nothing to set up.
- On the portal that evening: the chip shows a dot; chip › «من محاسبك 1» › the drawer, over whatever page she was on.
- At 23:05 she finds the receipt and replies. Her bubble is in at once; under it, «يصل الإشعار والبريد الساعة 08:30».
- The hundredth time: push → thread → reply, a few seconds. If Rana writes too much she turns off «البريد وواتساب» in the thread's ⋯ (messages still arrive in-app). If the relationship goes bad: Block (undo in the toast); ending access stays on Sharing.
- After she stops Rana's access on Sharing: the conversation stays, read-only, chip «انتهى الوصول».

**Rana (accountant, desktop at the office, phone in the evening).**
- Morning before the 15th: Client books › الرسائل • › المحادثات · 3, unread first. She works top-down in the drawer, Esc, next. «بانتظار العميل» tells her who still owes her an answer; no column, no badge.
- From a client row: client drawer › «المحادثة» while looking at the client's facts.
- Evening on the phone: push «رسالة جديدة من عميل» › the thread. Replying at 22:14 shows her «يصل الإشعار والبريد الساعة 08:30».
- A client over her free reading cap: the row says «مقفل», no preview; opening it shows the plan prompt.

---

## 3. Flows

### F1 Client opens the conversation (A)
1. Chip (dot when any thread of the open profile is unread) → sheet.
2. «من محاسبك» with a count → one thread: the drawer/screen opens on it; 2+: on the list (accountant name, last line, time, unread dot and bold).
3. Opening marks it seen once (support's rule); the dot and count fade (shipped 150 ms dot-out).
Edges: no grant and no thread → no row. Personal profile → no row. Another profile has unread → a dot on that profile's row in the sheet (switching shows it). Signed-out (local) mode → no row (routes 404 there).

### F2 Reply
Type → ردّ → the bubble is in the thread at once (rise-in), the draft clears. Offline → «لم تُرسل. أنت غير متصل.» + «أعد المحاولة» under the bubble (phone: «بانتظار الإرسال» queue, shipped). Rate limit (20/h client, 30/h accountant) → shipped «رسائل كثيرة. حاول الساعة {time}». Quiet hours → the line under the sender's bubble until it is delivered, then nothing. The idempotency key keeps a retry from doubling.

### F3 Mute (client)
Thread ⋯ → switch «البريد وواتساب» off. No confirm, no toast; the switch is the state. The accountant sees nothing (research steal #5).

### F4 Block / unblock (client)
Thread ⋯ → «حظر» → done at once, toast «حُظرت الرسائل من رنا نصّار · تراجع» (undo instead of "are you sure", principle 3). The composer becomes «الرسائل من رنا نصّار محظورة» + «إلغاء الحظر». Rana's writes are refused. Her access on Sharing is untouched. The client cannot write while blocking (one state, nothing half-open).

### F5 Grant ends
Client: the row and the thread header carry «انتهى الوصول»; the composer and ⋯ go; the thread stays readable. Accountant: the thread leaves the list on the next load. If it is open when that happens, the next call is a 404 and the drawer closes with «لم يعد بإمكانك فتح «{profile}»».

### F6 Accountant inbox
Client books › الرسائل › المحادثات (first subtab, with a count) → filters → row → drawer → reply → Esc → next row. A broadcast message in a thread is labelled «أُرسلت لعدّة عملاء» on her side only. "Waiting on client" is derived (the last message is hers), shown only as a filter.

### F7 Accountant blocked
Composer replaced by a chip «لا تصل رسائلك إلى هذا العميل»; the row carries «لا تصل». It does not say "blocked" (see D9).

### F8 Readable cap
A client beyond `readableClientIds`: the row shows «مقفل», no preview, an unread dot if a message is waiting; the thread shows the shipped plan prompt and Subscribe instead of messages. The client can still write (plan §2 point 5).

### F9 Push and mail
Client: shipped push body; tap → thread. Accountant: «رسالة جديدة من عميل»; one buzz per thread per 15 minutes; tap → the thread in Client books.

### F10 Second device / co-owner
Seen state is per person (`support_thread_reads`): a co-owner's reading does not clear Amal's dot. Two tabs: the open thread polls every minute and on focus (shipped).

---

## 4. State inventory

| Screen | States and what each shows |
|---|---|
| Chip (portal + phone) | no unread: nothing · unread in open profile: dot (A, B) · C: the dot moves to the new top-bar button |
| Chip sheet | row hidden (no grant/thread, Personal) · row, no count · row + count · other profile's row with a dot · 2 accountants: same single row |
| Thread list (2+ only) | rows: name, last line, time; unread = dot + bold; ended = chip; loading = skeleton rows; load failed = shipped «تعذّر التحميل» + retry |
| Thread (client) | loading · empty (grant active): «لا رسائل من محاسبك» + composer · normal · new message while open: rise-in, no toast · quiet line on own message · send failed/offline · rate-limited · muted: switch off in ⋯, nothing else · blocked: composer → blocked line + Unblock · ended: chip, no composer, no ⋯ · not found/no longer yours: drawer closes (support's onNotFound) |
| Thread (accountant) | same, plus: «أُرسلت لعدّة عملاء» under broadcast messages · blocked: «لا تصل» chip instead of composer · locked: plan prompt instead of messages · grant ended while open: closes with the line in F5 |
| Conversations list (accountant) | empty: «لا محادثات بعد» · filters with counts · filter with no rows: empty list · row chips only for problems (مقفل, لا تصل) |
| Client drawer (accountant) | «المحادثة» row with last line and a dot; hidden for a locked client? No: shown, opens the plan prompt |
| Phone, offline | composer queues («بانتظار الإرسال», shipped); list shows the cached rows |
| Reduce motion | rise-in becomes the colour fill only (shipped rule) |

---

## 5. Copy deck (draft; Arabic through `arabic-copy-pass`, English through /slopmonster, Hebrew draft)

"shipped" = an existing key, reused as is. Times always 24-hour. Dates Levantine (كانون الأول).

### UI

| Key (proposed) | Arabic | English | Hebrew |
|---|---|---|---|
| door / page title | من محاسبك (shipped `hosted.msg.client.title`) | From your accountant | מרואה החשבון |
| thread (one) | المحادثة | Conversation | שיחה |
| accountant list / subtab | المحادثات | Conversations | שיחות |
| composer placeholder | اكتب رسالة | Write a message | כתבו הודעה |
| composer button | ردّ (shipped) | Reply | תשובה |
| sender | أنت (shipped) | You | את/ה |
| quiet-hours line | يصل الإشعار والبريد الساعة 08:30 | Push and email go at 08:30 | ההתראה והמייל יישלחו ב-08:30 |
| mute switch | البريد وواتساب (shipped) | Email and WhatsApp | מייל ו-WhatsApp |
| block | حظر | Block | חסימה |
| block toast | حُظرت الرسائل من {name} · تراجع | Messages from {name} blocked · Undo | הודעות מ-{name} נחסמו · ביטול |
| blocked footer | الرسائل من {name} محظورة | Messages from {name} are blocked | הודעות מ-{name} חסומות |
| unblock | إلغاء الحظر | Unblock | ביטול החסימה |
| ended chip | انتهى الوصول | Access ended | הגישה הסתיימה |
| empty (client) | لا رسائل من محاسبك (shipped) | No messages from your accountant | אין הודעות מרואה החשבון |
| empty (accountant) | لا محادثات بعد | No conversations yet | אין עדיין שיחות |
| filters | الكل (shipped) · غير مقروءة (shipped) · بانتظار العميل | All · Unread · Waiting on client | הכול · לא נקראו · ממתין ללקוח |
| broadcast label (accountant only) | أُرسلت لعدّة عملاء | Sent to several clients | נשלחה לכמה לקוחות |
| locked chip | مقفل (shipped) | Locked | נעול |
| locked body | shipped `hosted.clientBooks.planPrompt` + اشترك | | |
| client drawer row | المحادثة | Conversation | שיחה |
| Sharing link on the card | المشاركة | Sharing | שיתוף |

### Errors

| Case | Arabic | English | Hebrew |
|---|---|---|---|
| Blocked (accountant's composer / row chip) | لا تصل رسائلك إلى هذا العميل / لا تصل | Your messages don't reach this client / Not reaching | ההודעות שלך לא מגיעות ללקוח הזה / לא מגיעות |
| Ended (client) | انتهى الوصول (chip; no sentence) | Access ended | הגישה הסתיימה |
| Ended (accountant, thread open) | لم يعد بإمكانك فتح «{profile}» | You can no longer open {profile} | כבר אין לך גישה ל«{profile}» |
| Rate-limited | رسائل كثيرة. حاول الساعة {time} (shipped `hosted.support.err.rate`) | Too many messages. Try again at {time} | יותר מדי הודעות. נסו שוב ב-{time} |
| Offline | لم تُرسل. أنت غير متصل. (shipped) + أعد المحاولة | Not sent. You're offline. + Retry | לא נשלח. אין חיבור. + ניסיון חוזר |
| Other send failure | لم تُرسل. (shipped) + أعد المحاولة | Not sent. + Retry | לא נשלח. + ניסיון חוזר |

### Notifications (never the message text, never an amount, never a name on the lock screen)

**(b) Accountant → client: shipped, kept.**
- Push `accountant_message` (`server/src/push/messages.ts`): title «متابعة» / MTB3A / MTB3A; body «رسالة جديدة من محاسبك» / "New message from your accountant" / «הודעה חדשה מרואה החשבון».
- Mail `accountant-message` (`server/src/email/templates/copy.ts`): subject and headline «رسالة من {accountantName}» / "A message from {accountantName}" / «הודעה מ{accountantName}»; action «افتح الرسالة» / "Open the message" / «פתיחת ההודעה»; the category opt-out line. Its intro today carries the message lines; see C2.

**(a) Client → accountant: new.**
- Push (kind `accountant_thread_reply`, or `accountant_message` with a direction var): title «متابعة» / MTB3A / MTB3A; body «رسالة جديدة من عميل» / "New message from a client" / «הודעה חדשה מלקוח». At most one per thread per 15 minutes; quiet hours apply.
- Mail: subject and headline «رسالة من «{profileName}»» / "A message from {profileName}" / «הודעה מ«{profileName}»»; no intro (no message text: a client's words may carry amounts); action «افتح المحادثة» / "Open the conversation" / «פתיחת השיחה»; the accountant's own mail opt-out line (mail preferences, accountant notices). `Reply-To` is no-reply (no reply by mail in v1).

---

## 6. Alternatives

| | A · The chip is the door (recommended) | B · It lives in profile settings | C · A messages button |
|---|---|---|---|
| Thesis | The chip sheet carries «من محاسبك» with a count; one thread opens straight in the drawer. Accountant: «المحادثات» is the first subtab of the desk's Messages, plus a row in the client drawer. | chip › إعدادات ‹profile› › المحاسب holds each accountant's card (mute, block, Sharing) and the conversation itself. Accountant: a top-level «المحادثات» tab, list and thread side by side. | A new top-bar button with an unread dot (portal and phone) opens this profile's conversations. Accountant: dots on client rows, an Unread filter, the conversation as a tab in the client drawer; no inbox page. |
| Best at | Fewest new places; Model 2 exactly; a push opens the thread; every surface is shipped (sheet, `?thread=`, Messages tab). | One place for everything about an accountant; a real work inbox for the accountant. | Most visible; one tap from anywhere; talk beside the client's facts. |
| Costs | The door sits one tap behind the chip; the chip dot carries the signal. | Talking is three taps deep in a settings page; reading a reply feels like changing a setting (TaxDome's complaint). A new split layout to build. | A new top-bar control and a new icon to order; no cross-client triage view; an extra tap when there is one thread. |
| Learns from | Karbon Triage (Unread inside the work inbox), WhatsApp (person → chat in one tap). | Front / Karbon split inbox; iOS contact pages. | Canopy (red bar by the client name), Intercom launcher. |

**Why A.** (1) *Starts where they already are*: most opens come from a push or mail and go straight to the thread; in-app, the chip is already where a person goes for "this business". (2) *Fewest decisions*: one accountant (the usual case) → no list. (3) *Calm*: one dot on the chip, a count only inside the sheet; nothing new in the top bar. (4) Model 2 (account-vs-profile-navigation): the conversation is a profile thing, so it hangs off the chip, and the person's You area stays the person's. (5) The accountant keeps one Messages home for both broadcasts and replies (Karbon's Triage keeps work in one inbox with an Unread view; TaxDome is criticised for scattering messages). B's strong part, an accountant split view, can come later as the wide-screen layout of A's Conversations subtab without moving any door.

---

## 7. Decisions (each with its principle)

| # | Decision | Principle · example |
|---|---|---|
| D1 | One thread opens straight; the list appears only with 2+ accountants. | 3 Fewest decisions · WhatsApp |
| D2 | Push and mail deep-link to the thread (`?thread=`, phone router). | 1 Starts where they are · TaxDome mobile push |
| D3 | Unread: a dot on the chip, a count in the sheet row, a dot on other profiles' rows. No app-icon number beyond what push already does. | 5 Calm · research steal #1 |
| D4 | Mute is the shipped switch inside the thread's ⋯ (A, C) or on the accountant card (B); the accountant never sees it. | 5 Calm, 8 Says only what's needed · Liscio (avoid telling the firm) |
| D5 | Block acts at once with Undo in a toast; no confirm. | 3 Undo over "are you sure" |
| D6 | No read receipts in v1. | 5 Calm · research avoid #6 |
| D7 | "Waiting on client" is derived and is only a filter; no status column or chip. | status-only-when-wrong |
| D8 | Problem chips only: انتهى الوصول, مقفل, لا تصل. Muted shows nothing on rows. | status-only-when-wrong |
| D9 | The accountant's blocked state says "Your messages don't reach this client", not "blocked" (no drama; the server code is still `THREAD_BLOCKED`). **Basel to confirm** (copy that changes UX). | 5 Calm · Liscio opt-out handling |
| D10 | The quiet-hours line shows under the sender's own bubble only while push/mail wait; it goes once sent. | 8 Says only what's needed · MUT-1405 rule |
| D11 | A broadcast is labelled «أُرسلت لعدّة عملاء» on the accountant's side only; the client sees a normal message. | 8 · Karbon |
| D12 | Bubbles follow support: you at the reading start, the other side across, named; rise-in for new; seen once per opening; poll on focus and every minute. | 7 Arabic first (RTL designed with the shipped look) |
| D13 | While blocking, the client cannot write either; Unblock is in the same spot. | 3 One obvious state |
| D14 | The You › «من محاسبك» row (MUT-984) and the phone Account row are removed. | Model 2 |

---

## 8. Placeholders for the moments-designer (after Basel's pick)

- `[D? icon: conversation]`: needed only by C (top-bar button) and, optionally, A's client-drawer row (A can use `accountant.svg` there instead, so no order).
- No mute or block icon: both are text controls.
- Motion: reuse shipped `hp-support-rise` and the dot in/out; no new motion proposed. Haptic on send (phone) matches the support composer.

---

## 9. Memory-rule conflicts and open points

- **C1 Mute label vs. the decided rule.** Decided: mute stops push **and** email. The shipped switch reads «البريد وواتساب» (Email and WhatsApp) and does not name push. Either the switch also covers push (label change, e.g. «الإشعارات والبريد وواتساب»), or push stays on when muted. Needs Basel's word (copy that changes UX). The wireframe keeps the shipped label.
- **C2 Shipped mail carries the message text.** `accountant-message` mail puts the message lines in its intro; the spike (§4) says the first line only when the client's setting allows, else "New message". S1 should keep that rule; the client→accountant mail above has no text at all.
- **C3 Spike/ADR-508 §10 path is stale.** It says "chip › This profile › Accountant messages"; «This profile» left the sheet in MUT-1657/1658. A, B and C each place the door differently; ADR-508 d10 needs the picked path at merge.
- **C4 Phone Client books in ✦ More** is "pending his confirm" (account-vs-profile-navigation). The phone accountant screens assume it is there.
- **C5 Research labels differ from the glossary.** research.md proposes «رسائل المحاسب» / «الوارد»; this deck follows the docs agent's glossary (محادثة, «من محاسبك»).
- **C6 Push naming.** research.md and an early wireframe draft named the sender in push; the shipped rule (MUT-981) is no name and no text on the lock screen. This deck keeps the shipped rule both ways.
- **C7 Icons.** C needs a new icon (icons-only-from-custom-set): that is a cost of C, not a stand-in.
- Hebrew strings are drafts; Arabic needs the `arabic-copy-pass` before any key is written (Basel's rule: no UI or copy code before his pick).

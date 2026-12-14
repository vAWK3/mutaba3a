# MUT-1425 UX: the accountant invites any client; one invitations list on the desk

ux-architect for epic MUT-1403 (planner plan-mut-1403-566), 2026-12-14. Ticket MUT-1425 (Highest, Backlog). Inputs: `mut-1425-research.md`, the ticket's Shape, `plan.md`, `ux.md` (MUT-1427, picked A), the code on this branch: desk `src/hosted/pages/client-books/ClientBooksPage.tsx` + `AddCustomerDrawer.tsx` + `deskRules.ts`; owner side `src/hosted/pages/sharing/{SharingPage,AccountantsColumn,InviteAccountantDrawer}.tsx`; the accountant's accept page `src/hosted/pages/accountant-invite/`; server `server/src/routes/accountants.ts`, `accountant-customers.ts`; phone `lib/presentation/screens/client_books/*`, `settings/accountant/*`.

Wireframes: `mut-1425-wireframes.html` in this folder (A/B/C, ar/en, light/dark, a state picker per surface, "Simulate push"). **Recommended: B.** Nothing below is built before Basel picks.

Already decided by the planner (not reopened): email only in v1; an existing account gets an in-app request plus push and mail (quiet hours 21:00–08:30); no duplicate account; the client accepts by choosing profiles (one ACTIVE grant per profile, origin `ACCOUNTANT_REQUEST`), declines or ignores; revoke later on Sharing; one desk list of both directions (pending / accepted / declined / expired); same "sent" whether or not the address has an account; 30 requests/day per accountant, 5 per address per week, 7-day cool-off after a decline; audit `accountant.request.*`; flag `ACCOUNTANT_REQUESTS`.

---

## 0. What the code says today (findings the plan must carry)

1. **The phone does have an accountant desk.** Client books is in ✦ More (MUT-564, MUT-1661), with the desk list, Add customer (`desk_customers.dart`, MUT-773) and Conversations (MUT-1713). Basel, 2026-12-11: the accountant "should mainly be on web for now". So v1 phone = **the client's side only**; the phone desk keeps working unchanged and shows an accepted client as it shows any client. The phone desk's invitations list is "later".
2. **Today's Add client already leaks account existence.** `POST /v1/accountant/customers` answers `{ status: "exists" }` and the drawer shows «يوجد حساب بهذا البريد. اطلب من العميل المشاركة معك.» (rate-limited to 100 lookups/day, audited). MUT-1425 must change this answer, or the anti-enumeration rule means nothing.
3. **Today's Add client cannot be made silent as it is.** For a new address it makes the account, the business profile and an *active* grant at once, then shows a 6-digit claim code and Take card (ADR-295, MUT-1353). An existing address can show none of these. So "the same sent either way" holds only for a path that **does not provision**. See D2 and Q1.
4. **Client-started invites are `AccountantGrant` PENDING rows with `inviteEmail`** (14-day token). Listing those whose `inviteEmail` = the accountant's verified address is what puts them on the desk. Accept on the desk = today's `/v1/accountant-invites/accept` with the same plan checks («استنفدت دفاتر العملاء المجانية», ceiling).
5. **A profile holds at most N accountants and invites** (`ACCOUNTANT_LIMIT`). At accept a full profile is shown but can't be ticked.
6. **Personal profiles can be shared** (the route says "your personal one included"). They appear in the picker, last.
7. Strings to reuse as shipped: `hosted.accountantInvite.mismatch.*` (wrong account), `hosted.sharing.accountants.chip.*`, `hosted.desk.states.ended` «لم يعد مشاركًا», `hosted.accountantInvite.fourth.*`.

---

## 1. Information architecture

### Objects and names

| Object | Arabic | English | Hebrew (draft) | Notes |
|---|---|---|---|---|
| What the accountant sends | دعوة | Invite | הזמנה | one word for both directions on the desk; the client never needs to know which mechanism ran |
| What an existing account receives | طلب ربط | Connection request | בקשת חיבור | research: «طلب ربط من [الاسم]» |
| The desk's list of both directions | الدعوات | Invites | הזמנות | B's tab name; A's drawer title |
| Incoming (client started) | تنتظرك | Waiting for you | ממתינות לך | filter / group label |
| Outgoing (accountant started) | أرسلتها | Sent | נשלחו | filter / group label |
| The accountant's client | عميل | client | לקוח | never «زبون» on the accountant side |
| The client's businesses | الملفات | Profiles | פרופילים | the product word; the picker heading |
| Accept / Decline | قبول / رفض | Accept / Decline | אישור / דחייה | |
| Cancel outgoing | إلغاء الدعوة | Cancel invite | ביטול ההזמנה | shipped `hosted.sharing.accountants.cancelAction` |
| Resend | أرسل مجدداً | Send again | שליחה חוזרת | |
| Block (client) | حظر | Block | חסימה | same word as MUT-1427's block; stops requests and messages from this accountant |
| End access later | إيقاف الوصول (on «المشاركة») | Stop access (on Sharing) | הפסקת הגישה | shipped |

States are words, not workflow jargon (feedback "no states a person can't read"): بانتظار الرد · قُبلت · رُفضت · انتهت. Chip only for رُفضت and انتهت (status-only-when-wrong); pending and accepted are plain muted text.

### Where it lives (B, recommended)

- **Accountant, portal** (`/client-books`): a new tab **«الدعوات · n»** beside «العملاء» (and Fees/Partner where they show). n = items that need someone: incoming pending + outgoing pending. One table of both directions: who, their email, which way, when, state, the row's one action. Filters: الكل · تنتظرك · أرسلتها. History stays 90 days (accepted, declined, expired, cancelled ones drop off at once).
  - **«دعوة عميل»** is the tab's primary button and also the desk's header button, replacing nothing: «إضافة عميل» (the sit-together provisioning drawer) stays for approved accountants (Q1).
  - An accepted invite also becomes a normal row on «العملاء» at once (that's where work happens).
- **Accountant, phone**: unchanged in v1 (finding 1). Push on accept opens the client in Client books.
- **Accountant, mail**: a client-started invite still mails a link; the link now lands on the desk's «الدعوات» tab with the row open (`/client-books?view=invites&invite=<id>`), signed in, instead of the stand-alone page (the page stays for signed-out and wrong-account cases).
- **Client, portal**: push / mail → `?request=<id>` opens the **accept drawer** over whatever page is open. In-app: one **card at the top of Home** (Receipts & to-dos, any profile; the request belongs to the person) until it is answered or expires. Answered → the card goes; the grant then lives on each chosen profile's Sharing as today.
- **Client, phone**: push → the **accept sheet** over the current screen. In-app: the same card at the top of Home. Sharing (profile › Accountant access) shows the result as today.

### What links to what
desk «دعوة عميل» → send drawer → row on «الدعوات» · incoming mail → «الدعوات» row · accept → row on «العملاء» + MUT-1427 conversation (note as first message) · client push/mail/home card → accept drawer/sheet → Sharing rows on the chosen profiles · Sharing «إيقاف» → desk row «لم يعد مشاركًا» (shipped).

---

## 2. Journey

**Rana Nassar (accountant, «مكتب نصّار للمحاسبة», desktop at the office).**
- Monday 08:10, Amal Haddad is on the phone: "I already use MTB3A." Rana: Client books › «دعوة عميل» › email, name, a one-line note › «إرسال». Pane: «أُرسلت إلى amal.haddad@gmail.com», with «إلغاء الدعوة» right there in case of a typo. Under 30 seconds; she never learns or needs to know that Amal had an account.
- 08:30 Amal accepts on her phone. Rana gets a push «قبلت أمل حدّاد دعوتك» and the conversation opens with her own note on top. «مخبز أمل» is on «العملاء».
- Mid-week: «الدعوات · 3» says Noa Levi invited her (from Sharing) and Rami Jebran too. She accepts both from the tab; a third, Yousef, hasn't answered in 4 days; «أرسل مجدداً» is there but she waits (the end date is on the row).
- A month on: Mahmoud declined; his row says «رُفضت · ١٢ كانون الأول» and «أرسل مجدداً» stays off until 19 كانون الأول.

**Amal Haddad (client, three profiles: «مخبز أمل», «تصميم أمل» co-owned with Sami, her Personal one; phone first).**
- Lock screen: «متابعة · طلب ربط من مكتب نصّار للمحاسبة». Tap → the sheet: who (Rana, the office, the address), Rana's note, «الملفات» with her three profiles, none ticked. She ticks «مخبز أمل» → «قبول». Done; the sheet goes back down; a quiet «تشارك «مخبز أمل» مع رنا نصّار».
- If she ignores it: the card waits at the top of Home on phone and portal until 28 كانون الأول, then goes. No reminders in v1 (Later: one before expiry).
- If it's not her accountant: «رفض» → toast with «تراجع». If someone keeps asking: ⋯ › «حظر».
- Later: Sharing on «مخبز أمل» › Rana › «إيقاف» (shipped). Rana's row turns «لم يعد مشاركًا».

**Yousef (no account).** Mail «طلب ربط من مكتب نصّار للمحاسبة» › «إنشاء حساب» › today's sign-up (Q1) › after sign-up the accept sheet is waiting, his only profile ticked. The mail also has «ليس محاسبي» (decline) so a stranger's address can say no.

---

## 3. Flows

### F1 Accountant sends (all alternatives share the drawer)
1. «دعوة عميل» → drawer: البريد الإلكتروني · اسم العميل · رسالة (اختياري, 280 chars).
2. «إرسال» → pane «أُرسلت إلى {email}» + «إلغاء الدعوة» (undo, principle 3) + «تم». Same pane whether or not the address has an account (D2).
3. The row appears in «الدعوات» as «بانتظار الرد · ينتهي {date}».
Edges:
- **Already a client of this office** (the accountant's own desk has this address, no leak): inline under the field ««مخبز أمل» عندك بالفعل» and Send stays on (the person may have more profiles).
- **Already invited by me, pending**: «لديك دعوة لهذا البريد بانتظار الرد» + «أرسل مجدداً» (counts against 5/week).
- **Declined ≤ 7 days ago**: «رفض هذا البريد دعوتك. أرسل مجدداً بعد {date}.» (D5: the "not me" link on the sign-up mail makes "declined" possible without an account, so it leaks nothing).
- **Own address**: «هذا بريدك أنت.» **Throwaway domain**: shipped `refused` line.
- **30/day**: «بلغت ٣٠ دعوة اليوم. حاول غداً.» **5/address/week**: «أرسلت ٥ دعوات لهذا البريد هذا الأسبوع. حاول بعد {date}.»
- **Offline / failed**: shipped «تعذّر الوصول إلى متابعة. تحقّق من الاتصال وأرسل مجدداً.»; the drawer keeps what was typed (principle 4).
- **Wrong email (typo)**: the pane shows the address back; «إلغاء الدعوة» there or on the row; then send to the right one. No edit-in-place (a new address is a new invite).

### F2 Client accepts (portal drawer / phone sheet)
1. Entry: push, mail link, or the Home card (B).
2. Who is asking: name, office, the address it came from (Gusto/Drive: show the requester's identity). The note as a quote, if any.
3. «الملفات»: the person's owned and co-owned profiles, businesses first, Personal last. One profile → ticked. Two or more → none ticked (research steal 2). A profile already shared with this accountant: ticked, greyed, «مشارك». A full profile: greyed, «ممتلئ».
4. «قبول» (on once ≥1 is ticked; reads «قبول» not a count) → one ACTIVE grant per ticked profile, origin `ACCOUNTANT_REQUEST`, same read/write default as an owner invite (Q5). The MUT-1427 conversation opens with the note as its first message (Q4).
5. Success: the drawer/sheet closes back to its trigger; toast «تشارك «مخبز أمل» مع رنا نصّار» (two or more: «تشارك ٢ ملفات مع رنا نصّار»). No celebration (calm).
Edges:
- **Signed into another account** (mail link): shipped mismatch screen «أُرسلت هذه الدعوة إلى بريد آخر» / «أُرسلت إلى {invited}، وأنت مسجّل باسم {email}.» + «تسجيل الخروج والدخول بحساب آخر». In-app, a request shows only to the account that owns the address, so the other account never sees it.
- **Expired**: «انتهى الطلب» + «إغلاق». The accountant's row says «انتهت»; nothing to do for the client.
- **Cancelled by the accountant while open**: same as expired, on the next tap.
- **All the person's profiles already shared with this office**: the server delivers nothing (no card, no push) and marks the invite accepted with no new grant, so the desk shows «قُبلت» instead of a pending row that can never move. No leak: the accountant already has every one of those books on the desk.
- **Offline**: «أنت غير متصل» in the drawer; Accept and Decline off; nothing queued (consent is never queued; principle 4 says plainly what waits).
- **The accountant's plan can't read one more book**: the grant is still made; the accountant's desk shows «مقفل» as today. The client sees nothing different.

### F3 Client declines / blocks
«رفض» → closes; toast «رُفض الطلب · تراجع» (undo 5 s, then the accountant's row says «رُفضت»). The accountant gets no push for a decline (calm, D7). ⋯ › «حظر» → no more requests or messages from this accountant (same block as MUT-1427), toast with «تراجع».

### F4 Accountant answers an incoming invite (client started)
Row «نوعا ليفي · «סטודיו נועה» · ١٣ كانون الأول 09:40» → «قبول» / «رفض». Accept = today's accept (plan checks apply; the «استنفدت…» prompt opens in place when the plan can't read one more). Decline = new: the owner's Sharing row shows «رُفضت» (new chip in `hosted.sharing.accountants.chip.*`), with «ادعُ مجدداً» as today for expired.

### F5 Outgoing actions
«إلغاء الدعوة» (no confirm; toast with «تراجع»). «أرسل مجدداً» on expired (fresh 14 days; counts against 5/week) and on pending after 3 days. Declined: off until the cool-off date, the date on the row.

### F6 Revoke later
Client: Sharing › the accountant › «إيقاف» (shipped, confirms in place). Desk: the client row turns «لم يعد مشاركًا»; the invites row keeps «قُبلت» (history).

---

## 4. State inventory

| Surface | States |
|---|---|
| Desk «الدعوات» tab (B) | loading (skeleton rows) · empty «لا دعوات» + «دعوة عميل» · rows by recency, incoming pending first · filter with no rows: empty line · load failed: shipped retry · offline: shipped banner, actions off |
| Desk row | incoming pending (Accept/Decline) · incoming accepted · incoming declined · outgoing pending (Cancel; Send again after 3 days) · outgoing accepted · outgoing declined + cool-off date · expired (chip) + Send again · accepting (button busy) · plan prompt (accept beyond the cap) |
| Send drawer | empty form · field errors (invalid, own address, refused domain) · already a client (inline note) · pending already · cool-off · daily limit · address-week limit · sending · sent pane · offline/failed (form kept) |
| Client Home card (B) | none · one request · two or more («طلبا ربط» stacked, one card per accountant) · expired → gone |
| Accept drawer / sheet | one profile (ticked) · several (none ticked) · one already shared (greyed «مشارك») · one full (greyed «ممتلئ») · no note · note · accepting · accepted (closes + toast) · declined (closes + toast + undo) · expired · wrong account · offline · blocked menu open |
| Phone push | quiet hours: held to 08:30 · tap → sheet · app already open: in-app banner, same tap |
| Sharing (owner, shipped) | + chip «رُفضت» for an owner invite the accountant declined |
| Reduce motion | the sheet cross-fades instead of rising; no other motion |

---

## 5. Copy deck (draft: Arabic through `arabic-copy-pass`, English through /slopmonster, Hebrew draft; Levantine months, 24-hour times)

### Accountant (portal)

| Key (proposed) | Arabic | English | Hebrew |
|---|---|---|---|
| tab / drawer title | الدعوات | Invites | הזמנות |
| send button | دعوة عميل | Invite a client | הזמנת לקוח |
| field: email | البريد الإلكتروني (shipped) | Email | דוא״ל |
| field: name | اسم العميل (shipped) | Client name | שם הלקוח |
| field: note | رسالة (اختياري) | Message (optional) | הודעה (אופציונלי) |
| submit | إرسال | Send | שליחה |
| sent pane | أُرسلت إلى {email} | Sent to {email} | נשלחה אל {email} |
| filters | الكل · تنتظرك · أرسلتها | All · Waiting for you · Sent | הכול · ממתינות לך · נשלחו |
| direction (incoming) | دعاك | Invited you | הזמין/ה אותך |
| state pending | بانتظار الرد | Waiting for reply | ממתינה לתשובה |
| ends | ينتهي {date} | Ends {date} | בתוקף עד {date} |
| accepted | قُبلت {date} | Accepted {date} | אושרה {date} |
| declined chip | رُفضت | Declined | נדחתה |
| expired chip | انتهت (shipped) | Expired | פג תוקף |
| cool-off | أرسل مجدداً بعد {date} | Send again after {date} | שליחה חוזרת אחרי {date} |
| actions | قبول · رفض · إلغاء الدعوة · أرسل مجدداً | Accept · Decline · Cancel invite · Send again | אישור · דחייה · ביטול ההזמנה · שליחה חוזרת |
| cancelled toast | أُلغيت الدعوة · تراجع | Invite cancelled · Undo | ההזמנה בוטלה · ביטול |
| empty | لا دعوات | No invites | אין הזמנות |
| already a client | «{profile}» عندك بالفعل | {profile} is already on your desk | «{profile}» כבר אצלך |
| pending already | لديك دعوة لهذا البريد بانتظار الرد | You have an invite waiting for this address | יש לך הזמנה ממתינה לכתובת הזו |
| err cool-off | رفض هذا البريد دعوتك. أرسل مجدداً بعد {date}. | This address declined. Send again after {date}. | הכתובת הזו דחתה. אפשר לשלוח שוב אחרי {date}. |
| err daily | بلغت ٣٠ دعوة اليوم. حاول غداً. | You've sent 30 invites today. Try tomorrow. | שלחת 30 הזמנות היום. נסו מחר. |
| err address week | أرسلت ٥ دعوات لهذا البريد هذا الأسبوع. حاول بعد {date}. | 5 invites to this address this week. Try after {date}. | 5 הזמנות לכתובת הזו השבוע. נסו אחרי {date}. |
| err self / refused / offline | shipped `hosted.sharing.invite.errors.self|refused|unreachable` (reworded for the client: «استخدم بريد العميل نفسه») | | |

### Client (portal and phone)

| Key | Arabic | English | Hebrew |
|---|---|---|---|
| card / sheet title | طلب ربط من {name} | Connection request from {name} | בקשת חיבור מ{name} |
| office line | {office} · {email} | | |
| picker heading | الملفات | Profiles | פרופילים |
| profile already shared | مشارك | Shared | משותף |
| profile full | ممتلئ | Full | מלא |
| accept / decline | قبول · رفض | Accept · Decline | אישור · דחייה |
| open (Home card) | عرض | View | הצגה |
| ends | ينتهي {date} | Ends {date} | בתוקף עד {date} |
| accepted toast (1) | تشارك «{profile}» مع {name} | {profile} is shared with {name} | «{profile}» משותף עם {name} |
| accepted toast (n) | تشارك {count} ملفات مع {name} | {count} profiles shared with {name} | {count} פרופילים משותפים עם {name} |
| declined toast | رُفض الطلب · تراجع | Request declined · Undo | הבקשה נדחתה · ביטול |
| block | حظر | Block | חסימה |
| block toast | حُظر {name} · تراجع | {name} blocked · Undo | {name} נחסם/ה · ביטול |
| expired | انتهى الطلب | This request has ended | הבקשה הסתיימה |
| offline | أنت غير متصل | You're offline | אין חיבור |
| wrong account | shipped `hosted.accountantInvite.mismatch.*` | | |
| info icon label (what they see) | يطّلع على الدخل والمصروفات والإيصالات والفواتير | Sees income, expenses, receipts and invoices | רואה הכנסות, הוצאות, קבלות וחשבוניות |

The info line is behind `[set: info]` (status and source notes go behind an icon, 2026-12-06); it is the icon's accessible label, not a sentence on the screen.

### Notifications (quiet hours 21:00–08:30; names per ADR-548's reasoning, Q6; never a note's text on the lock screen)

| Moment | Push (title · body) | Mail subject · button |
|---|---|---|
| Request to an existing account | متابعة · طلب ربط من {office} / MTB3A · Connection request from {office} / MTB3A · בקשת חיבור מ{office} | طلب ربط من {office} · افتح الطلب / Connection request from {office} · Open the request / בקשת חיבור מ{office} · פתיחת הבקשה |
| Invite to an address with no account | (none) | طلب ربط من {office} · إنشاء حساب, and the small link «ليس محاسبي» / … · Create an account, "Not my accountant" / … · יצירת חשבון, «זה לא רואה החשבון שלי» |
| Client accepted (to accountant) | متابعة · قبلت {client} دعوتك / {client} accepted your invite / {client} אישר/ה את ההזמנה | mail only if the accountant's notices are on: same line · افتح العميل / Open the client / פתיחת הלקוח |
| Client invited the accountant (to accountant) | متابعة · دعاك {client} / {client} invited you / {client} הזמין/ה אותך | shipped invite mail; link → desk row |
| Decline, cancel, expiry | none (the row says it; calm) | none |

---

## 6. Alternatives

| | A · Quiet door | B · One invitations list (recommended) | C · Inline where the work is |
|---|---|---|---|
| Thesis | Nothing new on the page: «إضافة عميل» is the one door and branches silently; waiting items sit behind a count beside it («بانتظار · 3») that opens a drawer. The client's door is the profile chip (dot) › a row in the sheet. | The desk gets one place for invitations both ways, a tab «الدعوات · n» with filters and history. The client's request comes to them: push/mail, and a card at the top of Home until answered. | No new place on either side: invites are rows in the client table itself (incoming on top with Accept/Decline, outgoing with their state), plus a filter chip. The client meets it on the profile's Sharing page, the place access already lives. |
| Best at | Zero new chrome; fits the desk's one-button rows; Model 2 (the chip carries profile things). | Seeing at a glance who hasn't answered, both ways, with history (research steal 3, Slack Connect, TaxDome); the client table stays bare; a one-off request is in front of the client without hunting. | Fewest concepts: the desk already shows Awaiting claim / Link expired rows (MUT-768), so pending invites look like what's there; the client sees it beside who already has access. |
| Costs | The list is a drawer away, so the accountant doesn't see who's waiting at a glance (the job in the ticket). On the client side the chip is a profile handle, but the request is for the person and covers several profiles; a dot on one profile's chip misleads. | A new tab; the Home card is one more card (it goes once answered). | Mixes people who aren't clients into the client table (filters, counts, VAT columns must skip them); declined/expired history clutters the table (Basel: group, keep rows bare). Sharing is per profile, so a request covering three profiles shows on three pages; it's three taps deep (TaxDome complaint). |
| Learns from | Gusto (one action, the system decides), Karbon (counts beside the action). | Slack Connect invitations list, TaxDome "Pending activation", Google Drive request (comes to the owner by mail with one button). | Canopy and TaxDome (state on the client row with Resend), Xero Users (access where access lives). |

**Why B.**
1. *The ticket's job* is "nobody waits on me unseen". Only B shows both directions and their history in one glance without touching the client table.
2. *No clutter* (Basel picked grouped tabs over per-row chips, MUT-1360). B groups; C puts non-clients and finished invites among clients; A hides the list.
3. *Starts where they are* for the client: most answers come from the push or mail; the Home card covers the person who opens the app without it. A request for the person (who then picks profiles) doesn't belong on one profile's chip (A) or one profile's Sharing (C).
4. *Calm*: one tab count, one Home card that goes away on answer or expiry; no dots on chips, no app-icon badge.
5. The send drawer is the same in all three, so the pick is about places, not the form.

What B takes from the others: from A, the invite and «إضافة عميل» sit side by side in the header (one place to start); from C, an accepted invite becomes a client row at once.

---

## 7. Decisions

| # | Decision | Principle · example |
|---|---|---|
| D1 | One send drawer: email, name, optional note. Nothing about plans, country or trial: an existing person brings their own. | 3 Fewest decisions · Gusto |
| D2 | The default path never provisions: no account → the sign-up mail; existing → the in-app request. The pane, the row and every later state look the same for both. «إضافة عميل» (provision with code and card, sitting with the client) stays separate (Q1). | Responsibility (anti-enumeration) · research avoid 3 |
| D3 | The sent pane shows the address back with «إلغاء الدعوة»: undo, not "are you sure". | 3 · Slack Connect revoke |
| D4 | Several profiles → none ticked; one → ticked; shared/full → greyed with one word. | 2 Nothing to set up · Karbon per-entity, research steal 2 |
| D5 | The sign-up mail carries «ليس محاسبي», so "declined" exists for new addresses too and the cool-off leaks nothing. | Responsibility · research avoid 5 |
| D6 | Accepting is the whole job: no second "link" step on either side. | 3 · Xero avoid 2 |
| D7 | Push the accountant on accept and on an incoming invite only; never on decline, cancel or expiry. The client: push on a request, nothing else. | 5 Calm · Drive notifies on decision |
| D8 | Expiry **14 days** (the planner's Q1): the same number as owner invites and setup links, so both directions in one list end the same way; the row shows the end and Send again covers the slow client. 30 (QuickBooks) leaves a stale pending row for a month; 7 (Karbon) is too short for a client away for a week. | 8 Says only what's needed (one rule) · research §2 |
| D9 | Consent is never queued offline: Accept/Decline are off with «أنت غير متصل». | 4 Survives interruptions (says what waits) |
| D10 | Chips only for رُفضت and انتهت; pending and accepted are muted text. | status-only-when-wrong |
| D11 | What the accountant sees sits behind `[set: info]` on the picker heading, not as a list on the sheet. | minimal copy; notes behind an icon (2026-12-06) · research avoid 4 |
| D12 | Who is asking shows the office, the person and the address it came from. | Responsibility · Google Drive request names the account |
| D13 | Block is in ⋯ on the request (not a button beside Accept/Decline): rare, and it reuses MUT-1427's block. | 3 Progressive disclosure |
| D14 | Phone: the client's side only in v1; the phone desk gets no invites list. | Basel 2026-12-11 (accountant mainly on web) |
| D15 | The accept sheet comes from and goes back to its trigger (push banner, Home card); damping 1.0 spring, cross-fade under reduce motion; one light haptic on Accept. | 6 Feels physical (/apple-design §4, §7, §13) |

---

## 8. Placeholders for the moments-designer (after the pick)

- `[set: info]` on «الملفات» (exists in the set: check `assets/icons/source/` for `info`).
- `[set: accountant]` on the Home card and the desk's incoming rows (`accountant.svg` is in the set per MUT-1427's ux.md).
- `[D? still: invites-empty]` the «لا دعوات» empty state on the tab (the desk's `client-books-empty` scene could be reused; the moments-designer decides).
- Motion: none new proposed; the sheet uses the shipped spring. Haptic on Accept (phone), as the composer's send.

---

## 9. Product questions for Basel (beyond the pick), each with my recommendation

1. **Q1 Add client on an address that has an account.** Today it says "an account exists" (finding 2). Options: (a) the provisioning drawer sends a request instead and shows the same «أُرسلت» pane, but without the code and Take card, which still tells the accountant the address had an account (approved accountants only, 100/day, audited, as today); (b) remove the existence answer entirely by retiring provisioning for addresses typed in the invite drawer. **Recommend (a)**: the sit-together path needs the code and card; the strict rule holds for «دعوة عميل», which is what most invites will use.
2. **Q2 Who may send invites?** Recommend: approved accountants only in v1 (the same gate as Add client), because spam is the main risk and the pilot has one or two accountants.
3. **Q3 Push naming.** Recommend: name the office on the client's push («طلب ربط من مكتب نصّار للمحاسبة») and the client's name on the accountant's, extending ADR-548's reason (each side is the recipient). The note's text never goes in the push.
4. **Q4 The note opens the conversation (MUT-1427).** Recommend yes: on accept, the note is the thread's first message from the accountant; no note → no message.
5. **Q5 Read or write on accept.** MUT-1428 lets accountants write for clients. Recommend: an accepted request gets the same default as an owner invite today, and writing stays the owner's switch on Sharing; the request never asks for more.
6. **Q6 Decline on the accountant's side.** New: the accountant can decline a client-started invite; the owner then sees «رُفضت» on Sharing. Recommend yes (one list, both directions, same verbs).
7. **Q7 The Home card on every profile's Home.** The request is for the person, so the card shows on Home whatever profile is open. Recommend yes, until answered or expired; no dot on the chip.

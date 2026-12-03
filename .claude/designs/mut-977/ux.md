# MUT-977 Accountant messages: IA, flows, states and copy deck

The planner did the ux-architect work here, because the dispatch said not to start subagents. This doc is judged against `/apple-design`;
the principle behind each call is in brackets. Wireframes: `wireframes.html` (A, B and C).

## 1. Information architecture

**Accountant, on the portal (desktop first).** Sending from the phone is out of scope.

```
Client books (desk)
 ├─ [Send a message]  primary button in the desk header → Send (4 steps)
 ├─ Messages         second desk tab, beside Clients
 │   ├─ Scheduled    the next one first; Cancel
 │   ├─ Sent         newest first → one send: each client, channel and status; Retry one client
 │   └─ Templates    My templates · Ready-made → editor
 └─ Desk settings   Office name (variable), WhatsApp (MUT-987, later)
```
Wireframe alternatives B and C move these entries around (§4).

**Client, on the portal and the phone.**
```
Phone:  You tab → "From your accountant" row (unread count) → list → message
        Settings › Accountant (existing accountant_access_screen) → per-accountant switch "Email and WhatsApp"
Portal: You → From your accountant (list) ; You › Notifications → the same per-accountant switch
Push / email → straight to the message (sign-in first if needed)
```
No reply box anywhere [Clarity: a one-way channel must look one-way].

## 2. Flows

**F1 Send now (accountant).**
1. *Message.* Pick a template (My or Ready-made) or "Write a message". The editor opens prefilled: language tabs
   ar/en/he, variable chips under the field, and a live preview for one client (the first client with all
   variables filled).
2. *Who.* Four choices, one tap each: All clients · Choose clients · By VAT period (monthly / two-monthly / yearly) ·
   Haven't sent receipts (current period, MUT-782). Shows the live count.
3. *Check.* Count. A preview you can step through client by client (‹ ›). "Missing details" lists the clients
   with an unfilled variable, each with **Leave out** (default) or **Send anyway**. Clients skipped by the
   cadence rule ("already messaged today") are listed and can't be changed. Plan use: "40 of 300 this month". Channels:
   App 40 · Notification 31 · Email 9 (· WhatsApp n).
4. *Send.* "Send now" or "Schedule" (date, then time on the half hour, 08:30–20:30). WhatsApp tick, only when connected
   and the template is approved (MUT-988). The button names the count: «أرسل إلى 40 عميلًا».
   → toast «أُرسلت» → the send's page in Sent.

Back and Next on every step. Nothing goes out before step 4 [Feedback/Forgiveness]. The first send of the day
uses the same path; there's no shortcut.

**F2 Schedule, then cancel.** Same as F1. Step 4 → Schedule → Scheduled list → Cancel → confirm sheet («إلغاء
الإرسال؟» Cancel send / Keep) → the send leaves the list. It can be cancelled until it is SENDING.

**F3 Templates.** Messages › Templates → My templates or Ready-made. A Ready-made template has **Use** (straight into Send) or
**Copy to mine** (into the editor). The editor: name, language tabs, body, chips, preview client picker, «أرسل لي
تجربة» (test to me: in-app, plus push or email to the accountant), Save. Archive from the row menu. Each save adds a
version, and "Edited 3 Dec" shows under the name. Sent messages keep their own text.

**F4 Retry one client.** Sent › a send → a client row with FAILED → Retry → the row goes to PENDING, then SENT.

**F5 Client reads (phone).** Push «رسالة جديدة من محاسبك» → tap → the message (marked read) → back to the list.
Without push: the You tab row shows the unread count.

**F6 Client mutes email and WhatsApp.** Settings › Accountant → the accountant's row → switch «البريد وواتساب» off.
Or one click on the email's footer link or the `List-Unsubscribe` header (a one-click link, no sign-in, ADR-384 machinery).
Messages in the app keep arriving.

## 3. Journey (period end, two-monthly filer)

| Day | Accountant | Client |
|---|---|---|
| 1 Nov 09:15 | Desk → Send → Ready-made "Send me the receipts" → Who: two-monthly → Check 38 (2 missing VAT date, left out) → Send now | 09:15 push → message → reads it, opens Receipts from the app (v1 messages carry no links) |
| 8 Nov 10:00 | Who: Haven't sent receipts (12) → scheduled for 10 Nov 09:00 | — |
| 10 Nov 09:00 | Scheduled send goes out. Sent shows 12 rows, 1 FAILED email → Retry | Unclaimed client gets the email (reply-to is the accountant) |

## 4. Three alternatives (wireframes.html)

- **A · Desk drawer** (recommended). Everything starts from Client books: «أرسل رسالة» opens a right-side drawer
  with the 4 numbered steps. Messages is a second desk tab (Scheduled · Sent · Templates). Phone client: a
  "From your accountant" row on You, then a list. It has the fewest new places and matches Basel's 30 Nov decision ("on
  Client books, in a drawer") [Consistency, Deference].
- **B · Messages page.** A new sidebar destination, «الرسائل», for the accountant. Compose is a full page with a
  steps rail on the side and a phone-shaped live preview fixed on the other. Phone client: a bell in the header opens
  the list. It has the most room for preview, but it adds a destination for accountants only, and the bell is a new pattern on the phone.
- **C · One-page composer.** The four steps as numbered sections on one page, each opening in turn (an accordion), with
  a preview column. Phone client: messages as cards at the top of Home until read. It's fast for power users, but
  it is busier, and cards on Home compete with the home rules (no totals; one card at a time).

## 5. States

| Surface | Empty | Loading | Error | Edge |
|---|---|---|---|---|
| Templates | My: «لا رسائل بعد» + «انسخ رسالة جاهزة» | skeleton rows | «تعذّر التحميل» + Retry | archived templates hidden; a template used by a scheduled send can be edited (the send keeps its version) |
| Send · Who | 0 clients: «لا عملاء هنا» and Next disabled | count spinner | — | the count changes between Check and Send → 409 → back to Check with the new count |
| Send · Check | — | — | over cap: MUT-733 copy (gift first time, then hard) | all clients missing a variable → only «أرسل على أي حال» or Back |
| Send · Send | — | button spinner | «لم يُرسل. حاول مجددًا» | 21:00–08:30 times not offered; send-now in quiet hours: app now, notification and email at 08:30 |
| Sent | «لم ترسل رسائل بعد» | — | — | a row with FAILED shows Retry; SKIPPED shows its reason (muted, no email, already messaged today, no WhatsApp opt-in) |
| Client list | «لا رسائل من محاسبك» | skeleton | offline: cached list + «غير متصل» | accountant removed: old messages stay, the mute row is gone |

RTL in every view, and light and dark. Dates use Levantine months (ADR-354). Telemetry is in `plan.md` §5.

## 6. Copy deck (ar first; en; he)

UI (minimal, labels only):

| id | ar | en | he |
|---|---|---|---|
| send.cta | أرسل رسالة | Send a message | שליחת הודעה |
| step.1 / 2 / 3 / 4 | الرسالة · لمن · تحقّق · إرسال | Message · Who · Check · Send | הודעה · למי · בדיקה · שליחה |
| who.all / pick / period / noReceipts | كل العملاء · اختر عملاء · حسب فترة الضريبة · لم يرسلوا الفواتير | All clients · Choose clients · By VAT period · Haven't sent receipts | כל הלקוחות · בחירת לקוחות · לפי תקופת מע״מ · לא שלחו קבלות |
| check.missing | ينقصهم تفاصيل | Missing details | חסרים פרטים |
| check.leaveOut / sendAnyway | استثنِ · أرسل على أي حال | Leave out · Send anyway | להשמיט · לשלוח בכל זאת |
| check.capUse | {n} من {cap} هذا الشهر | {n} of {cap} this month | {n} מתוך {cap} החודש |
| check.today | أُرسلت لهم رسالة اليوم | Already messaged today | כבר קיבלו הודעה היום |
| send.now / schedule | أرسل الآن · جدول | Send now · Schedule | שליחה עכשיו · תזמון |
| send.button | أرسل إلى {n} عميلًا | Send to {n} clients | שליחה ל-{n} לקוחות |
| tabs | مجدولة · مُرسلة · القوالب | Scheduled · Sent · Templates | מתוזמנות · נשלחו · תבניות |
| tpl.mine / ready | رسائلي · جاهزة | My templates · Ready-made | שלי · מוכנות |
| tpl.test | أرسل لي تجربة | Send me a test | שליחת בדיקה אליי |
| status | بالانتظار · أُرسلت · فشلت · تُخطّيت | Pending · Sent · Failed · Skipped | ממתין · נשלח · נכשל · דולג |
| client.list | من محاسبك | From your accountant | מרואה החשבון |
| client.mute | البريد وواتساب | Email and WhatsApp | מייל ו-WhatsApp |
| push.body | رسالة جديدة من محاسبك | New message from your accountant | הודעה חדשה מרואה החשבון |
| email.subject | رسالة من {accountantName} | A message from {accountantName} | הודעה מ{accountantName} |
| email.off | لا أريد هذه الرسائل | Stop these emails | הפסקת המיילים האלה |

Variable chips: اسم العميل · اسم المصلحة · اسم المحاسب · اسم المكتب · فترة الضريبة · موعد تقديم الضريبة.
En: Client name · Business name · Accountant name · Office name · VAT period · VAT due date.

**Starters (MUT-979, drafts for Basel's sign-off).** Variables show as chips:

1. **receipts** · ar: «مرحبا {اسم العميل}، أرسل لي فواتير ومصاريف فترة {فترة الضريبة} من التطبيق، حتى {موعد تقديم الضريبة}.» · en: "Hi {Client name}, please send me the receipts for {VAT period} in the app by {VAT due date}."
2. **vatDue** · ar: «تذكير: موعد تقديم تقرير الضريبة لفترة {فترة الضريبة} هو {موعد تقديم الضريبة}.» · en: "Reminder: the VAT report for {VAT period} is due on {VAT due date}."
3. **missingDocs** · ar: «مرحبا {اسم العميل}، تنقصني بعض المستندات لـ{اسم المصلحة}. افتح التطبيق وأرسلها لي.» · en: "Hi {Client name}, I'm missing a few documents for {Business name}. Please send them in the app."
4. **officeClosed** · ar: «{اسم المكتب} مغلق يوم … . نعود في اليوم التالي.» · en: "{Office name} is closed on … . We're back the next day." (The accountant types the date. There is no date variable, by design.)
5. **newRule** · ar: «تغيير جديد في قواعد الضريبة قد يخصّك. سأشرحه لك في لقائنا القادم.» · en: "A new tax rule may affect you. I'll go over it at our next meeting."
6. **holiday** · ar: «كل عام وأنتم بخير، من {اسم المحاسب}.» · en: "Happy holidays from {Accountant name}."

The Hebrew lines are written natively at build time, under MUT-979, and signed off with the rest of the deck.

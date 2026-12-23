# MUT-1561 Questions on a record: UX (epic-ops ux-architect, 2026-12-23)

Companion to `shape.md`, `research.md`, `code-today.md` and `wireframes.html` in this folder, and to ADR-747 (`.claude/DECISIONS.md`). The wireframes are the source for the flows and copy below: seed, strings and step numbers match them (A acc 1–7 + e1–e5, A cli 1–5 + e1–e5, A phone 1–7). Where this file departs from a wireframe string, it says so and why (glossary or shipped string). Nothing here changes the wireframes.

Seed used throughout: client book «منجرة أبو سالم» / Abu Salem Carpentry (owners Salem and Salma Masarwa), accountant Rana Haddad at «مكتب حنا خوري للمحاسبة» (a writing office, ADR-512). The question goes Wed 23 Dec at 21:40 on the Delek station expense of 12 Dec (no receipt).

## Waiting on Basel

| # | Question | Recommendation | Status |
|---|---|---|---|
| Q1 | Wireframe pick | **A, on the record** | *pending Basel* |
| Q2 | A photo sent in answer to a "receipt missing" question is also filed as the record's receipt | Yes: «إرفاق كإيصال» / Add as receipt in the client's reply, **on by default**. The client files it, the accountant stays read-only | *pending Basel* |
| Q3 | Automatic reminders | None in v1. The accountant sees how long a question has waited and can write again | *pending Basel* |
| Q4 | One open question per record | Yes: a second question on the same record joins the open thread and reopens it | *pending Basel* |
| Q5 | Client quick answer "I don't have it" on a missing-receipt question | Yes, one tap, optional line after it | *pending Basel* |

Everything below is written as if Q2–Q5 go the recommended way. Each place that depends on one is tagged *(Q2)* … *(Q5)*. If Basel says no, the tagged element is removed and nothing else moves.

---

## 1. Information architecture

### Objects and names

Glossary: Confluence 33849346 (mirror of `docs/i18n/glossary.md`, approved 2026-12-15). Accountant surfaces say «عميل» / לקוח / Client; owner surfaces never name the client side. Arabic buttons use the verbal noun (إرسال، إرفاق), Hebrew action nouns and plural address (D15), English the bare verb. Hebrew stays draft until MUT-689.

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| The inquiry (one thread on one record) | سؤال | Question | שאלה | Never "inquiry", "request" or "ticket" on screen. `document_inquiry` is internal only. **New glossary row needed** (see open questions). |
| Its record: expense | مصروف | Expense | הוצאה | Glossary `expense`. |
| Its record: income | دخل | Income | הכנסה | Label uses the document's own name when there is one: «فاتورة ضريبية 1043» / Tax invoice 1043 / חשבונית מס 1043. |
| Reason (one chip) | سبب | Reason | סיבה | The word itself never shows; only the chip text. |
| Reply / answer | ردّ | Reply | תשובה | Glossary `reply`. |
| Asker | محاسب (owner side: «محاسبك») | Accountant / your accountant | רואה חשבון / רואה החשבון | Push names the office (ADR-548 order: grant office → message-settings office name → accountant). |
| Answerer | عميل (accountant side only) | Client | לקוח | Push to the accountant names the business. |
| Supplier on a record | مورّد | Supplier | ספק | Glossary G2. On income the counterparty is a **زبون** / Customer / לקוח (business side word). |
| Category | تصنيف | Category | קטגוריה | Glossary G11. |
| Receipt (proof of payment) | إيصال | Receipt | קבלה | A file of unknown kind is «مستند» / Document / מסמך. |
| Cross-client list | المحادثات (subtab of الرسائل) | Conversations (in Messages) | שיחות (בהודעות) | Existing place, MUT-1818 pick B. |
| Client's list | من محاسبك | From your accountant | מרואה החשבון | Existing `hosted.msg.client.title`. |

### States (derived, ADR-747 d4) and how each side sees them

| State | Accountant sees | Client sees |
|---|---|---|
| Open (last word is the accountant's) | Row bare. In Conversations: «بانتظار العميل» / Waiting on client / ממתין ללקוח (existing `hosted.conv.waiting`) | Row icon `[asks you]` + profile-chip dot + Home "Needs you" card + bell row |
| Answered (last word is the client's) | Row icon `[replied]`; Conversations row icon `[replied]`; **Close question** is the primary action | Row bare; the exchange stays on the record |
| Closed | Collapsed line «سؤال · مغلق · 24 كانون الأول»; row bare | Same collapsed line; no push |

A state never gets a column, chip or word on a row (feedback-status-only-when-wrong, feedback-no-clutter). One small icon, only on the side that has to act; its text is the icon's tooltip / accessible label.

### Where it lives (A, recommended)

The record is the home (feedback-entity-home-nudge-rule). The question is a section of the record's existing pane or drawer; no new page, tab or nav entry.

- **Portal, accountant**: client-books expense read pane (`ClientReceiptPane`, `?entry=`), income preview and gallery (`ClientDocumentPreview`, `?doc=`), and the Books check side pane. Cross-client: Messages › Conversations, a question row tagged with its record that opens **the record pane**, not the conversation drawer.
- **Portal, client**: owner `ExpenseDrawer` and the income drawer; «من محاسبك» lists the question with its record label and opens the record drawer.
- **Phone, client**: `expense_documents_pane` / `income_documents_pane` with the question pinned on top; push, Home "Needs you" card, bell row and the Messages list all open the record.
- **Phone, accountant** (lower priority): «سؤال للعميل» on the read-only `client_entry_sheet` opens a small sheet.

### Entry points per surface and alternative

| Surface | A · on the record | B · in the conversation | C · a Questions place |
|---|---|---|---|
| Portal acc: ask | «سؤال للعميل» at the foot of the record pane → composer in place | Same button → conversation drawer with record card pinned | Same button → popover with chips |
| Portal acc: ask from Books check | «سؤال للعميل» section under the finding, reason prefilled | Same, opens the drawer | Same, joins the Questions tab |
| Portal acc: see answers | Row icon in the book; Conversations row | Row mark; Conversations row (one per question) | «الأسئلة» tab per book, grouped Answered / Waiting / Closed |
| Portal client: open | Row icon → record drawer; «من محاسبك» row → record drawer | «من محاسبك» row → thread drawer; card → record | Home card «محاسبك يسأل» → stack drawer |
| Phone client: open | Push / Home card / bell / Messages → record pane | Push / Messages → thread screen | Push / Home card → stack |
| Phone acc: ask | Sheet on the client entry sheet | Thread screen | Not drawn |

---

## 2. Journey

**First time.** Wednesday 23 Dec, 21:40. Rana goes through Abu Salem's Nov–Dec books before the VAT report. Delek station, 340.00 on the 12th, has no receipt. She clicks **Ask the client** at the foot of the pane, the «الإيصال ناقص» chip is already the obvious one, types «الفاتورة الضريبية لو سمحت», **Send**. Under her bubble: «يصل الإشعار والبريد الساعة 08:30». She moves to the next record; the row stays bare because nothing is hers to do.

Thursday 08:30. Salem's lock screen: «مكتب حنا خوري للمحاسبة · سؤال عن مصروف 12 كانون الأول». No amount, no supplier, no text. Tap → the expense opens with the question pinned on top. The tax invoice is in a WhatsApp chat from the station; he saves it, taps **Photo**, writes «هذه هي», **Add as receipt** is already on, **Send**. The question collapses to «سؤال · تم الرد · 08:47»; the expense now has its receipt. (If he had no invoice: one tap «ليس عندي إيصال», optional line «دفعت نقدًا بالمحطة».)

Thursday 09:10. Rana's Conversations shows the `[replied]` icon on the Delek row; she opens the record pane, sees the receipt filed by the client, clicks **Close question**. The row is bare again. Salem gets nothing: closing is silent.

**The hundredth time.** Month-end. Rana asks about six records across three clients in one sitting (no starter cadence, ADR-747 d5; each new question costs 1 of the monthly message cap). Salem gets **one** push for the three questions sent within 15 minutes («3 أسئلة من …»), his Home "Needs you" card counts them, and each opens its own record. Rana tracks everything from Messages › Conversations: Waiting on client vs `[replied]`. Old closed questions stay as a collapsed line on each record, which is the audit trail an accountant wants.

---

## 3. Flows

### F1 Accountant asks (portal, A acc 1 → 3)

1. Client book › Expenses › click a row → read pane (record facts, receipt box). Foot: **سؤال للعميل** / Ask the client.
2. Click → composer opens in place, above the foot: title «سؤال للعميل», four reason chips (single choice, none preselected unless from Books check), optional line «سطر إضافي». Foot: **إرسال** / Send + **إلغاء** / Cancel. Send is enabled once a chip is chosen or the line has text (ADR-747 d4 check).
3. Send → the bubble appears at once («أنت · 21:40», reason in bold, line). If it is inside the client's quiet hours: «يصل الإشعار والبريد الساعة 08:30» under the bubble, the only status. Foot becomes a reply field. Row stays bare.
4. Cancel or Esc closes the composer with nothing sent; the draft is dropped (one chip and one line, not worth keeping).

Chip set depends on the record:
- expense with no file: الإيصال ناقص · المبلغ غير واضح · التصنيف صحيح؟ · مَن هذا المورّد؟
- expense with a file: first chip reads «الإيصال غير واضح» (same reason `missing_receipt`)
- income: المستند ناقص · المبلغ غير واضح · مَن هذا الزبون؟ (no category chip; see open questions)

### F2 Client answers (portal A cli 1 → 3, phone A ph 1 → 5)

1. Entry: row icon, «من محاسبك» row, push, Home card or bell row. All land on the record with the question on top, **above** the record facts.
2. Question block: accountant's avatar, name and office; the bubble; under it the quick chip **ليس عندي إيصال** *(Q5)* (only for `missing_receipt`).
3. Reply bar: «ردّ» field, **إرفاق** / Attach (portal), **صورة** / Photo and **ملف** / File (phone). One file per reply (pdf, jpeg, png, ≤ 10 MB).
4. With a file attached on a `missing_receipt` question on an expense: toggle **إرفاق كإيصال** / Add as receipt, on by default *(Q2)*. Off → the file stays only in the thread. Not shown on income records, or when the question is another reason.
5. Send → bubble appears; state Answered; row icon and profile dot go; Home card goes. If the toggle was on: the receipt box shows the photo with the `[filed-from-answer]` source icon; the client's bubble carries «أُرفقت كإيصال» with a small icon.
6. Quick answer: tap «ليس عندي إيصال» → sends at once as a reply with that text in bold; the field stays open for an optional line (e.g. «دفعت نقدًا بالمحطة») sent as a second message. No confirm step.

### F3 Accountant reads and closes (A acc 4 → 5)

1. Answered: row icon `[replied]` in the book and in Conversations; profile list unchanged.
2. Pane: receipt box shows the client's photo (if filed) with the source icon; thread section shows both bubbles. Foot: **إغلاق السؤال** / Close question (primary) + reply field.
3. Close → section collapses to «سؤال · مغلق · 24 كانون الأول» with **عرض** / Show; row bare; foot back to **سؤال للعميل** (a new question after a close opens a new thread, ADR-747 d3).
4. Reply instead of closing → state back to Open; the client gets the usual push.

### F4 Ask from Books check (A acc 7)

Books check side pane (MUT-2086 pick B): finding title, record card (kind · supplier · date · amount; the accountant's own screen, so the amount shows), section «سؤال للعميل» with the chip prefilled from the rule (no receipt → «الإيصال ناقص»), optional line, **إرسال** + **تجاهل** / Ignore. After Send the section becomes the thread, exactly as on the record pane.

### F5 Accountant on the phone (A ph 7, lower priority)

Read-only client entry sheet → **سؤال للعميل** → bottom sheet: title, record label (supplier · date), chips, «سطر إضافي», **إرسال** full width. Answers are read on the web.

### Edges

| # | Edge | What happens | Seen as |
|---|---|---|---|
| E1 | First question to this client ever | Same as F1; nothing extra (no onboarding line, no explainer) | — |
| E2 | Second question on the same record while one is open *(Q4)* | Goes into the same thread as a new bubble with its own reason; state back to Open; no new cap charge (ADR-747 d5) | A acc e3. After a close, a new thread: the old one stays collapsed above it («مغلق · 20 كانون الأول») |
| E3 | Record deleted while open | Thread keeps the snapshot label (kind, date, supplier; never the amount). Opens from Conversations / «من محاسبك» into a pane whose receipt box reads «حُذف المصروف»; Conversations row label ends «· حُذف». Still answerable; accountant can **Close question** | A acc e4 |
| E4 | Record edited while open | Pane shows the record as it is now; the thread label keeps the snapshot | — |
| E5 | Grant ended | Accountant: the book and its questions are gone (404), Conversations drops the rows. Client: thread stays readable, no reply bar, line «انتهى الوصول» (existing `hosted.conv.ended`) | A cli e2 |
| E6 | Flag off | No button, no section, no row icons, no list rows; nothing else changes | A acc e5 |
| E7 | Read-only accountant, expense without a receipt | They can't see that expense (ADR-258), so there is no row and no button. Server 404s an ask by id. Writing offices see all (ADR-512) | A acc e5 |
| E8 | Phone offline when replying | Bubble shows with `[waiting-to-send]` icon + «بانتظار الاتصال»; sends by itself when back online; the file is kept | A ph 4 |
| E9 | Send failed (online) | Draft and file stay; inline «لم يُرسل» + **حاول مجددًا** (existing `hosted.msg.send.failed`) | A cli e3 |
| E10 | File too large / wrong type | Refused before upload; the line stays. Existing strings (see copy deck) | A cli e4 |
| E11 | Monthly cap reached (402 `PLAN_LIMIT`) | Composer stays filled, Send disabled, error line with plan data «بلغت حد الرسائل لهذا الشهر: 300 من 300» (existing `hosted.msg.send.limit`). No upsell sentence. A reply inside an existing question is never capped | A acc e1 |
| E12 | Client muted the accountant | In-app still arrives: Home card, bell row, row icon, «من محاسبك». No push, no email (ADR-394). Accountant sees nothing different | A ph 6 |
| E13 | Client blocked the accountant | Accountant: the ask button is replaced by one line. Client: nothing arrives | A acc e2 (string, see deck) |
| E14 | Quiet hours | App message at once; push and email at the next sendable time; the line «يصل الإشعار والبريد الساعة 08:30» under the accountant's bubble until delivered, then it goes | A acc 3 |
| E15 | Co-owner answers | Salma answers on her phone; Salem sees the answer with her name, no row icon, no Home card; his push for that question is not withdrawn but opens an answered record | A cli e1 |
| E16 | Accountant closes without an answer | No push to the client; client's row icon, dot and Home card go; drawer keeps the collapsed line | A cli e5 |
| E17 | Client replies just as the accountant closes | Server 409 `INQUIRY_CLOSED`; client's draft stays; line «السؤال مغلق»; the accountant can ask again | — |
| E18 | Several questions to one client within 15 min | One push «3 أسئلة» (collapse key per client); Home card counts them; each list row opens its record | — |
| E19 | Rate limits (60 new questions/h, 30 msgs/h) | 429: Send disabled briefly, existing rate-limit line | — |
| E20 | Accountant reopens by writing again after an answer | State back to Open; client push as usual | F3 step 4 |
| E21 | Old phone build (no inquiry support) | Must not show an inquiry as a plain conversation it can't place. See open questions | — |

---

## 4. State inventory per screen (A)

**Portal, accountant: client-book expense table**
- Row bare (no question, open question, closed question).
- Row `[replied]` icon (answered; tooltip «وصل ردّ العميل» / Client replied / הלקוח ענה).

**Portal, accountant: record pane, question section**
- Hidden: flag off, record not readable, grant read-only on a no-receipt expense.
- Idle: foot button **سؤال للعميل**.
- Composing: chips + line; Send disabled until chip or text.
- Composing, cap reached: Send disabled + limit line.
- Sending: Send shows progress; chips locked.
- Rate limited.
- Open: own bubble(s) + quiet-hours line (only while push/email wait) + reply field.
- Answered: client bubble (file, «أُرفقت كإيصال» if filed) + **إغلاق السؤال** + reply field; receipt box shows the filed photo with source icon.
- Closed: collapsed line + Show; foot **سؤال للعميل**.
- Closed + new open below (E2 after a close).
- Blocked: foot replaced by the blocked line.
- Record deleted (via Conversations): receipt box «حُذف المصروف», thread, **إغلاق السؤال**.

**Portal, accountant: Messages › Conversations row (question)**
- Waiting on client · time; `[replied]` icon · time; label «مصروف · محطة دلك · 12 كانون الأول»; «· حُذف» suffix; closed questions drop out of the default list (shown with the client's other threads when filtered).

**Portal, accountant: Books check pane**
- Finding with composer (chip prefilled); sent (thread); cap reached; record already has an open question (shows that thread instead of a composer).

**Portal, client: expense / income list**
- Row bare; row `[asks you]` icon (tooltip «سؤال من محاسبك»). Profile chip dot while any question waits.

**Portal, client: record drawer**
- Waiting: question block first (avatar, name, office, bubble, quick chip) above facts; reply bar.
- Composing: line + one file + Add as receipt toggle *(Q2)*.
- File too large / wrong type.
- Send failed.
- Answered: receipt box (filed), facts, section «سؤال من محاسبك» with the exchange; reply bar stays (the client can add more).
- Answered by co-owner.
- Closed: collapsed line, no reply bar.
- Access ended: thread, «انتهى الوصول», no reply bar.
- Closed during reply (409).

**Portal, client: «من محاسبك» drawer**
- Question row: accountant, record label, reason, unread dot, time. Conversation row as today. Empty: existing `hosted.msg.client.empty`.

**Phone, client**
- Lock screen push (single; collapsed count).
- Record pane: question pinned + composer (quick chip, Photo, File, field); photo attached + toggle + Send; offline waiting; send failed; answered (collapsed «سؤال · تم الرد · 08:47», receipt on the record); closed; access ended.
- Home "Needs you" card «سؤال من رنا حداد · مصروف · 12 كانون الأول» (count when several); bell row; Messages list row tagged with the record. Muted: all of these, no push.

**Phone, accountant**: entry sheet button; ask sheet; cap reached; blocked line; sent (sheet closes, button turns into «سؤال · بانتظار العميل» line on the sheet).

Placeholders for the moments-designer: `[replied]`, `[asks you]`, `[filed-from-answer source icon]`, `[receipt-filed icon]`, `[waiting-to-send icon]`, `[question icon]` (Home), `[camera icon]`, `[file icon]`, bell row icon. No motion in A; C's `[done moment]` only if C is picked.

---

## 5. Copy deck

Arabic first. Hebrew is a draft for MUT-689 review. All Arabic goes through `/arabic-copy-pass` before the build. Times are 24-hour in every language (`CLOCK_24H` / `HH:mm`). Arabic months are Levantine (كانون الأول). `{date}` = day + month, no year unless older than this year.

### Reason chips (accountant picks one)

| Key | ar | en | he |
|---|---|---|---|
| missing_receipt (expense, no file) | الإيصال ناقص | Receipt missing | חסרה קבלה |
| missing_receipt (expense, has a file) | الإيصال غير واضح | Receipt unclear | הקבלה לא ברורה |
| missing_receipt (income) | المستند ناقص | Document missing | חסר מסמך |
| unclear_amount | المبلغ غير واضح | Amount unclear | הסכום לא ברור |
| wrong_category (expense only) | التصنيف صحيح؟ | Is the category right? | הקטגוריה נכונה? |
| unknown_vendor (expense) | مَن هذا المورّد؟ | Who is this supplier? | מי הספק הזה? |
| unknown_vendor (income) | مَن هذا الزبون؟ | Who is this customer? | מי הלקוח הזה? |

### Accountant

| Key | ar | en | he |
|---|---|---|---|
| ask button / composer title | سؤال للعميل | Ask the client | שאלה ללקוח |
| line placeholder | سطر إضافي | Add a line | הוספת שורה |
| send / cancel | إرسال / إلغاء | Send / Cancel | שליחה / ביטול |
| section title (after send) | سؤال للعميل | Question to the client | שאלה ללקוח |
| own name on bubble | أنت | You | את/ה (existing `support.thread.you`) |
| quiet hours (existing `hosted.conv.quiet`) | يصل الإشعار والبريد الساعة {time} | Push and email go at {time} | ההתראה והמייל יישלחו ב-{time} |
| reply field | ردّ | Reply | תשובה |
| close question | إغلاق السؤال | Close question | סגירת השאלה |
| collapsed closed | سؤال · مغلق · {date} | Question · closed · {date} | שאלה · נסגרה · {date} |
| show | عرض | Show | הצגה |
| waiting (existing `hosted.conv.waiting`) | بانتظار العميل | Waiting on client | ממתין ללקוח |
| replied icon label | وصل ردّ العميل | Client replied | הלקוח ענה |
| record label | {kind} · {counterparty} · {date} | same | same |
| deleted suffix / receipt box | حُذف / حُذف المصروف | Deleted / Expense deleted | נמחקה / ההוצאה נמחקה |
| filed receipt box | صورة الإيصال (أضافها العميل) | Receipt photo (added by the client) | צילום הקבלה (הלקוח צירף) |
| cap (existing `hosted.msg.send.limit`) | بلغت حد الرسائل لهذا الشهر: {n} من {cap} | This month's message limit reached: {n} of {cap} | הגעתם למכסת ההודעות החודשית: {n} מתוך {cap} |
| blocked (existing `hosted.conv.notReaching`, replaces the wireframe's «العميل أوقف رسائلك») | لا تصل رسائلك إلى هذا العميل | Your messages don't reach this client | ההודעות שלך לא מגיעות ללקוח הזה |
| Books check ignore | تجاهل | Ignore | התעלמות |

### Client

| Key | ar | en | he |
|---|---|---|---|
| section title | سؤال من محاسبك | From your accountant | שאלה מרואה החשבון |
| list title (existing) | من محاسبك | From your accountant | מרואה החשבון |
| quick answer, receipt *(Q5)* | ليس عندي إيصال | I don't have it | אין לי קבלה |
| quick answer, document (income) *(Q5)* | ليس عندي مستند | I don't have it | אין לי מסמך |
| reply field | ردّ | Reply | תשובה |
| attach / photo / file | إرفاق / صورة / ملف | Attach / Photo / File | צירוף / צילום / קובץ |
| remove file | إزالة | Remove | הסרה |
| Add as receipt toggle *(Q2)* | إرفاق كإيصال | Add as receipt | צירוף כקבלה |
| filed note on bubble *(Q2)* | أُرفقت كإيصال | Added as receipt | צורפה כקבלה |
| answered collapsed (phone) | سؤال · تم الرد · {time} | Question · answered · {time} | שאלה · נענתה · {time} |
| asks-you icon label | سؤال من محاسبك | Your accountant asks | שאלה מרואה החשבון |
| offline | بانتظار الاتصال | Waiting for connection | ממתין לחיבור |
| send failed (existing) | لم يُرسل. حاول مجددًا | Not sent. Try again | לא נשלחה. נסו שוב |
| file too large (existing phone `conversationAttachTooBig`; replaces the wireframe's «الملف أكبر من 10 م.ب») | {name}: حجم المستند أكبر من 10 ميغابايت. | {name}: the file is larger than 10 MB. | {name}: הקובץ גדול מ-10 מ״ב. |
| wrong type (existing `conversationAttachWrongType`) | {name}: اختر مستندًا بصيغة PDF أو JPEG أو PNG. | {name}: choose a PDF, JPEG or PNG file. | {name}: יש לבחור קובץ PDF, JPEG או PNG. |
| closed while replying | السؤال مغلق | This question is closed | השאלה נסגרה |
| access ended (existing) | انتهى الوصول | Access ended | הגישה הסתיימה |
| Home card | سؤال من {accountant} | Question from {accountant} | שאלה מ־{accountant} |
| Home card sub | {kind} · {date} | same | same |
| Home card, several | {n} أسئلة من {accountant} (ICU: سؤالان / {n} أسئلة / {n} سؤالًا) | {n} questions from {accountant} | {n} שאלות מ־{accountant} |
| bell row (widen existing `notifRowInquiry` «عن مستند» to the kind) | سؤال من {accountant} عن {kind} | {accountant} asked about {kind_lower} | שאלה מ־{accountant} על {kind} |

### Push and email (names the sender; never an amount, supplier or message text)

| Moment | ar | en | he |
|---|---|---|---|
| To client, one question | title: {office} · body: سؤال عن {kind} {date} | {office} · A question about an expense, {date} | {office} · שאלה על הוצאה, {date} |
| To client, collapsed (15 min) | {office} · سؤالان / {n} أسئلة عن دفاترك | {office} · {n} questions about your books | {office} · {n} שאלות על הספרים שלכם |
| To client, accountant replied in an open question | {office} · ردّ جديد على سؤال عن {kind} | {office} · New reply about an expense | {office} · תשובה חדשה על הוצאה |
| To accountant, client replied (also «ليس عندي») | {business} · ردّ على سؤال: {kind} {date} | {business} · Reply about an expense, {date} | {business} · תשובה על הוצאה, {date} |
| Close | no push | — | — |
| Email subject to client | سؤال من {office} عن {kind} | A question from {office} about an expense | שאלה מ־{office} על הוצאה |
| Email body | record label + reason chip + one button «فتح المصروف» / Open expense / פתיחת ההוצאה; first line of text only where the client's setting allows (MUT-984) | | |

`{kind}` in pushes: مصروف / دخل (or the document name: فاتورة ضريبية 1043). Document numbers are allowed; amounts never.

---

## 6. Decisions

| # | Decision | Principle | Research |
|---|---|---|---|
| D1 | The question is a section of the record's own pane/drawer; every entry opens the record | Entity home: the record is the home, the question is part of it; no new place to learn | Dext item messaging (on the receipt, push opens it), Ramp push opens the transaction |
| D2 | One reason chip, single choice, plus an optional line; chips phrased as short questions about *their* record | Minimal copy; a question reads as "need one thing", not an accusation | Double/Keeper Canny: several questions on one transaction overwhelm clients; QBO's two presets + custom |
| D3 | One small icon, only on the side that must act; no status column or chip | Status only when something needs you; no clutter | QBO "client replied" red-dot bubble is what accountants scan for |
| D4 | Send delivers at once (app now, push/email after quiet hours); no draft-then-send | Fewer steps; nothing waits on the accountant remembering | Avoid QBO: requests sit as drafts and fall back to a weekly digest |
| D5 | Photo reply on a missing-receipt question can become the receipt, default on *(Q2)* | One step for the client; the answer lands in the books | Ramp/Mercury: reply with a photo, it's matched to the transaction |
| D6 | «ليس عندي إيصال» quick answer *(Q5)* | Every question needs a way to end | Ramp "I don't have a receipt" |
| D7 | No automatic reminders in v1 *(Q3)*; the accountant sees the wait and can write again | Calm; reminders only by a person | Karbon stops after 5, Double never reminds on resolved items; QBO's AI follow-ups feel like a bot |
| D8 | One open question per record; another joins it *(Q4)*; after a close a new thread | Short, readable history; one thing at a time per record | Double complaint about parallel questions |
| D9 | Push names the sender and the record kind + date; never amount, supplier or text | Lock-screen privacy with names on both sides (ADR-548) | Research §2 push pattern; phone shown to family or staff |
| D10 | Cross-client tracking stays in Messages › Conversations; rows open the record | No new nav entry; reuse the MUT-1818 place | Avoid Karbon/Xero Ask generic tasks not tied to a record |
| D11 | The quiet-hours line is the only status under a sent question | Status only when it tells the accountant something | Shipped conversation pattern (`hosted.conv.quiet`) |
| D12 | Closing is silent to the client; close works with or without an answer | One open item doesn't block the period; no notification noise | Expensify: held items move aside, the rest goes on |
| D13 | A deleted record keeps the snapshot label; the thread stays answerable | Nothing a person wrote disappears | Dext logs the exchange against the document as an audit trail |
| D14 | Email is the fallback, with a button straight to the record | In-app first; one tap from mail | Expensify (email only if unread); avoid Double's 6-hour single-use magic link |
| D15 | Muted still shows in-app (Home, bell, row, list); only push and email stop | Mute is about interruptions, not about hiding work | ADR-394 / MUT-1427 as shipped |
| D16 | Shipped strings win over wireframe drafts where they cover the same state (cap, blocked, file too large, send failed, ended) | One wording per concept (glossary rule 1) | — |

---

## 7. Per alternative

- **A · on the record (recommended).** As above. Cost: the section lives in every record host (portal `ClientReceiptPane`, `ClientDocumentPreview`, owner `ExpenseDrawer`, income drawer; phone expense and income panes), built once as a shared component per platform.
- **B · in the conversation.** Ask opens the existing conversation drawer (`?talk=` / `?thread=`) with a pinned record card «مصروف · محطة دلك · 12 كانون الأول · 340.00» and **فتح المصروف**; chips sit above the composer; Close question in the drawer header. Each question is its own row in Conversations and «من محاسبك». Changes: the record rows need a mark while the thread is open (the accountant side too, since the drawer is off the record); Add as receipt lives in the attach sheet; push opens the thread screen, not the record; Home/bell open the thread. Edges are the same minus E3's pane (the card reads «حُذف»). Cheapest to build, answer one step from the books.
- **C · a Questions place.** Accountant: a «الأسئلة» tab per client book with a count, grouped «وصل ردّها» / «بانتظار العميل» / «مغلقة» (folded), record and thread side by side; ask starts from a popover on the record; an empty tab reads «لا أسئلة»; «شوهد 08:31» under a waiting question. Client: a Home card «محاسبك يسأل 2» opening a stack: «1 من 2», record card, question, big actions «صورة الإيصال» / «ليس عندي إيصال» / «اكتب ردًّا», **لاحقًا**, then «تم» (a `[done moment]` brief). Rows bare on both sides. Changes: new place on three surfaces; the answer happens on a card, not on the record; the tab name collides with the glossary's «أسئلتك» (Your questions) and needs its own row.

---

## 8. New questions this file raises (for the planner / Basel)

1. **Chip labels beyond the ADR enum.** «الإيصال غير واضح» (expense with a file) and «المستند ناقص» (income) map to `missing_receipt`; income uses «مَن هذا الزبون؟» and has no category chip. Recommend label-by-record on one enum; confirm, or add enum values.
2. **Push title.** The wireframe lock screen puts the office name as the title and «سؤال عن مصروف 12 كانون الأول» as the body; shipped accountant pushes use the app name as title and «رسالة جديدة من …» as body. Recommend the wireframe form for inquiries (the record is the point); Basel to confirm.
3. **Old phone builds.** ADR-747 widens `GET /v1/threads` to return inquiries; an old phone would list them as plain conversations it can't place. Recommend: return inquiries only to clients that declare support (contract version), and point old builds to the record through the bell/Home rows only.
4. **Glossary rows** for سؤال / Question / שאלה (record question), «إرفاق كإيصال», «ليس عندي إيصال», and the two wireframe strings replaced by shipped ones (blocked line, file too large: «الملف» means a profile per glossary G22).
5. **"Seen" for the accountant** appears only in C. Leave it out of A (minimal) unless Basel wants it; per-owner reads already exist.

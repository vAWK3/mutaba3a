# MUT-1561 Questions on a record: UX (epic-ops ux-architect, 2026-12-23)

Companion to `shape.md`, `research.md`, `code-today.md` and `wireframes.html` in this folder, and to ADR-747 (`.claude/DECISIONS.md`). Basel picked **A** on 2026-12-23 at 16:13 and said yes to all four product rules. `wireframes.html` now shows A refined (B and C kept as he saw them, not refined). The wireframes are the source for the flows and copy below: seed, strings and step ids match them (A acc 1, 2, 2f, 2i, 3, 4, 5, 5s, 6, 7 + e1–e7; A cli 1, 2, 3, 3s, 4, 5, i + e1–e5; A phone 1–5, n, c, h3, 6, 7, 7s). What changed from what Basel saw is listed in §0.

Seed used throughout: client book «منجرة أبو سالم» / Abu Salem Carpentry (owners Salem and Salma Masarwa), accountant Rana Haddad at «مكتب حنا خوري للمحاسبة» (a writing office, ADR-512). The question goes Wed 23 Dec at 21:40 on the Delek station expense of 12 Dec (no receipt).

## Basel's answers (Epic Inbox, 2026-12-23 16:13)

| # | Question | Answer |
|---|---|---|
| Q1 | Wireframe pick | **A, on the record (rows stay bare)** |
| Q2 | A photo sent in answer to a "receipt missing" question is also filed as the record's receipt | Yes: «إرفاق كإيصال» / Add as receipt in the client's reply, **on by default**. The client files it, the accountant stays read-only |
| Q3 | Automatic reminders | None in v1. The accountant sees how long a question has waited and can write again |
| Q4 | One open question per record | Yes: a second question on the same record joins the open thread and reopens it |
| Q5 | Client quick answer on a missing-receipt question | Yes: one tap «ليس عندي إيصال», optional line after it |

Places that carry one of these rules are tagged *(Q2)* … *(Q5)* below.

## 0. After the pick (what changed from what Basel saw)

Nothing here changes the layout he picked: the question is still a section of the record, rows stay bare, one icon only on the side that has to act, the same entry points. The changes:

1. **Chip labels follow the record kind** (ADR-747 d4). New steps *acc 2f* (expense with a file: «الإيصال غير واضح») and *acc 2i* (income: «المستند ناقص» · «المبلغ غير واضح» · «مَن هذا الزبون؟», no category chip). Basel saw only the expense-without-receipt chips.
2. **A second question joins the open one** (Q4). Basel's *acc e3* showed a closed marker between two questions, which mixed two cases. Now *acc e3* = a second reason added to the open thread (state back to Open, no cap charge) and *acc e6* = a new question after a close (old one stays as one line above). The second reason is added with a quiet **«سبب» / Reason** button beside the reply field (it opens the chips); Basel saw no way to add one.
3. **Portal client: the answered question collapses in place at the top** (*cli 3*, «سؤال · تم الرد · 08:47», click to show, *cli 3s*). Basel saw it move below the record facts, while the phone collapsed it at the top. Now both surfaces work the same way.
4. **«ليس عندي إيصال» sends at once, then leaves the line open** (Q5, *cli 5*, *ph n*). Basel saw one bubble with the quick answer and the line together. Now there are two messages: the one-tap answer, then an optional line. On income it reads «ليس عندي مستند» (*cli i*).
5. **Add as receipt is a working switch, on by default** (Q2). Turning it off in *cli 2* or *ph 3* changes *cli 3*, *acc 4* and *ph 5* (the file stays in the thread only). It's shown only on a missing-receipt question on an expense.
6. **No reminders anywhere** (Q3): there is no remind control. The time on each question (pane bubble, Conversations row «بانتظار العميل · 21:40 / الاثنين») shows the wait.
7. **Shipped strings replace drafts:** blocked line «لا تصل رسائلك إلى هذا العميل» (`hosted.conv.notReaching`, *acc e2*); file too large «IMG_2231.jpg: حجم المستند أكبر من 10 ميغابايت.» (`conversationAttachTooBig`, *cli e4*); answered line «سؤال · تم الرد · 08:47» (no shadda, time in the line; was «سؤال · تمّ الرد» with the time apart).
8. **New states drawn** (all in the inventory before, now on the page): *acc 5s* closed and shown (read-only, no reply field), *acc e7* Books check on a record that already has an open question, *cli i* income question, *ph c* + *ph h3* three questions in one push and the Home card with a count, *ph 7s* accountant phone after Send. The Zaytouna income row in Conversations is now under Abu Salem's book (it was shown as its own client).
9. **Every control in A works:** chips are selectable, Cancel returns to the pane, Remove drops the file, Try again sends, Show/Hide expand and collapse, the offline bubble sends when tapped.
10. **Apple-design pass** (below): press feedback on chips, rows and the switch; 44 pt targets on the phone; the quick answer styled as an action; reduced-motion fallback.

### Apple-design pass on A

| # | Finding | Principle | Change |
|---|---|---|---|
| AD1 | Chips, list rows, the collapsed line and the switch had no press state; only buttons did | Response: feedback on press, not on release | `:active` scale 0.98 within 100 ms on all of them; none under `prefers-reduced-motion` |
| AD2 | On the portal, the client's answered question jumped from the top to below the facts; on the phone it collapsed in place | Spatial consistency: things leave and return by the same path; Familiarity: looks the same, behaves the same | It collapses in place at the top on both surfaces; Show expands it there, Hide folds it back (*cli 3/3s*, *acc 5/5s*) |
| AD3 | The composer must read as coming from its button | Spatial consistency: anchor to the source | Composer opens directly above «سؤال للعميل» at the pane foot and Cancel returns to that button; the phone ask sheet rises from its button on the entry sheet and goes back to it as a line (*ph 7s*). Motion left to the moments-designer (`[D? motion: composer opens from the button]`) |
| AD4 | Phone chips and small buttons were 32 pt | Accessible: 44 pt targets, one-handed reach | All phone buttons, chips, the switch and the collapsed line are at least 44 pt |
| AD5 | «ليس عندي إيصال» looked like a filter chip, not an answer | Grouping & mapping; direct, specific labels | Styled as an action (outlined in the primary colour), placed right under the question it answers |
| AD6 | Close question needs a safety net? | Agency: confirm only what is destructive and irreversible | Kept with no confirm and no undo: closing is silent to the client, keeps the exchange, and asking again is one click. Recorded as D19 |
| AD7 | A second question had no entry once the thread was open | Simplicity: common path first, the rest one level deeper | A quiet «سبب» button beside the reply field opens the chips; plain replies stay one step |
| AD8 | Status lines | Feedback kinds: status only when it tells something | Kept only the quiet-hours line, «بانتظار الاتصال» offline and the error lines. No "sent" toast, no "seen" |
| AD9 | Numbers and file names in RTL | Craft: type and numbers as people read them | Amounts, times and `IMG_2231.jpg` are isolated LTR tabular runs inside Arabic lines |
| AD10 | Motion, haptics and sound | Multimodal feedback: causality, harmony, utility | None decided here; each candidate is a `[D? …]` placeholder on the cause frame (see Moments candidates) |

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
| Answered (last word is the client's) | Row icon `[replied]`; Conversations row icon `[replied]`; **Close question** is the primary action | Row bare; the question folds in place at the top to «سؤال · تم الرد · 08:47», Show expands it |
| Closed | Collapsed line «سؤال · مغلق · 24 كانون الأول»; row bare | Same collapsed line; no push |

A state never gets a column, chip or word on a row (feedback-status-only-when-wrong, feedback-no-clutter). One small icon, only on the side that has to act; its text is the icon's tooltip / accessible label.

### Where it lives (A, picked)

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
5. Send → bubble appears; state Answered; the question collapses in place at the top to «سؤال · تم الرد · 08:47» (portal and phone alike; Show expands it); row icon and profile dot go; Home card goes. If the toggle was on: the receipt box shows the photo with the `[filed-from-answer]` source icon; the client's bubble carries «أُرفقت كإيصال» with a small icon.
6. Quick answer: tap «ليس عندي إيصال» → sends at once as a reply with that text in bold; the field stays open for an optional line (e.g. «دفعت نقدًا بالمحطة») sent as a second message. No confirm step.

### F3 Accountant reads and closes (A acc 4 → 5)

1. Answered: row icon `[replied]` in the book and in Conversations; profile list unchanged.
2. Pane: receipt box shows the client's photo (if filed) with the source icon; thread section shows both bubbles. Foot: **إغلاق السؤال** / Close question (primary) + reply field.
3. Close → section collapses to «سؤال · مغلق · 24 كانون الأول» with **عرض** / Show; row bare; foot back to **سؤال للعميل** (a new question after a close opens a new thread, ADR-747 d3).
4. Reply instead of closing → state back to Open; the client gets the usual push.
5. **سبب** / Reason beside the reply field opens the chips to add another reason to this same question *(Q4)*; Send adds it as a new bubble (no cap charge).

### F4 Ask from Books check (A acc 7)

Books check side pane (MUT-2086 pick B): finding title, record card (kind · supplier · date · amount; the accountant's own screen, so the amount shows), section «سؤال للعميل» with the chip prefilled from the rule (no receipt → «الإيصال ناقص»), optional line, **إرسال** + **تجاهل** / Ignore. After Send the section becomes the thread, exactly as on the record pane.

### F5 Accountant on the phone (A ph 7, lower priority)

Read-only client entry sheet → **سؤال للعميل** → bottom sheet: title, record label (supplier · date), chips, «سطر إضافي», **إرسال** full width. Answers are read on the web.

### Edges

| # | Edge | What happens | Seen as |
|---|---|---|---|
| E1 | First question to this client ever | Same as F1; nothing extra (no onboarding line, no explainer) | — |
| E2 | Second question on the same record while one is open *(Q4)* | Through «سبب» beside the reply field: a new bubble with its own reason in the same thread; state back to Open; no new cap charge (ADR-747 d5) | A acc e3. After a close: a new thread, the old one stays collapsed above it (A acc e6) |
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

## 4. State inventory per screen (A, refined)

State is derived (ADR-747 d4): **Open** = last non-system message is the accountant's; **Answered** = the client's; **Closed** = `closedAt` set. Wireframe step in brackets.

**Portal, accountant: client-book expense table and income table**
- Row bare: no question, Open, Closed. [acc 1, 3, 5]
- Row `[replied]` icon: Answered; tooltip and accessible label «وصل ردّ العميل». [acc 4]
- Income rows: same two states; «بلا مستند» in the Document column is record data, not a question mark. [acc 2i]

**Portal, accountant: record pane, question section** (`ClientReceiptPane`, `ClientDocumentPreview`)
- Hidden: flag off; record not readable (read-only grant, expense without a receipt). [acc e5]
- Idle: foot **سؤال للعميل**. [acc 1]
- Composing, expense without a file: chips الإيصال ناقص · المبلغ غير واضح · التصنيف صحيح؟ · مَن هذا المورّد؟; optional line; Send enabled once a chip or text; Cancel back to Idle, draft dropped. [acc 2]
- Composing, expense with a file: first chip «الإيصال غير واضح». [acc 2f]
- Composing, income: المستند ناقص · المبلغ غير واضح · مَن هذا الزبون؟ (no category). [acc 2i]
- Composing, cap reached: Send disabled + plan-data line. [acc e1]
- Sending: Send shows progress, chips locked (not drawn).
- Rate limited: Send disabled briefly + existing rate-limit line (not drawn).
- Open: own bubble(s); quiet-hours line only while push/email wait; foot = reply field + «سبب» + Send. [acc 3]
- Open again after a second reason: three bubbles, row bare. [acc e3]
- Answered: client bubble (file; «أُرفقت كإيصال» when filed); receipt box shows the filed photo with the source icon (or no change when the client switched it off); foot = **إغلاق السؤال** (primary) + reply field + «سبب». [acc 4]
- Closed: one line «سؤال · مغلق · 24 كانون الأول» + عرض; foot **سؤال للعميل** (secondary). [acc 5]
- Closed, shown: the exchange read-only + إخفاء; no reply field. [acc 5s]
- Closed + new open below. [acc e6]
- Blocked: foot replaced by «لا تصل رسائلك إلى هذا العميل». [acc e2]
- Record deleted (from Conversations): receipt box «حُذف المصروف», thread, **إغلاق السؤال** + reply field. [acc e4]

**Portal, accountant: Messages › Conversations row (question)**
- Waiting: «بانتظار العميل» + time or day (the wait is visible; no reminder). [acc 6]
- Answered: `[replied]` icon + time. [acc 6]
- Label `{kind} · {counterparty} · {date}`; deleted: «· حُذف». [acc e4]
- Closed: drops out of the default list. Click opens the record pane.

**Portal, accountant: Books check pane**
- Finding with composer, chip prefilled from the rule. [acc 7]
- Already asked: shows the open question and a reply field instead of a composer. [acc e7]
- Cap reached: as the record pane.

**Portal, client: expense / income list**
- Row bare: no question, Answered, Closed. Row `[asks you]` icon while Open (label «سؤال من محاسبك»); profile-chip dot while any question is Open. [cli 1, 3, i]

**Portal, client: record drawer** (owner `ExpenseDrawer`, income drawer)
- Open: question block first (avatar, name, office, bubble, quick answer) above the facts; reply bar (field + إرفاق). [cli 1]
- Open, income: quick answer «ليس عندي مستند»; no Add as receipt. [cli i]
- Composing: line + one file + إزالة; Add as receipt switch on by default (missing-receipt question on an expense only) *(Q2)*. [cli 2]
- File too large / wrong type: refused before upload, Send disabled until removed. [cli e4]
- Send failed: draft and file stay, حاول مجددًا. [cli e3]
- Quick answer sent: bold bubble «ليس عندي إيصال»; the line stays open for an optional second message *(Q5)*. [cli 5]
- Answered: one line at the top «سؤال · تم الرد · 08:47» + عرض; receipt box filed (if the switch was on); no reply bar. [cli 3]
- Answered, shown: exchange + reply bar (the client can add more) + إخفاء. [cli 3s]
- Answered by the co-owner: same, with her name. [cli e1]
- Closed: one line «سؤال · مغلق · {date}», no reply bar. [cli e5]
- Access ended: thread, «انتهى الوصول», no reply bar. [cli e2]
- Closed during reply (409): draft stays, «السؤال مغلق» (not drawn).

**Portal, client: «من محاسبك» drawer**
- Question rows (record label, reason, unread dot, time) for expense and income; conversation row as today; empty: `hosted.msg.client.empty`. Each row opens its record drawer. [cli 4]

**Phone, client**
- Lock screen: one question [ph 1]; three within 15 minutes collapse into one push «3 أسئلة عن دفاترك» that opens Home [ph c].
- Record pane: question pinned on top; composer with «ليس عندي إيصال», صورة, ملف, field. [ph 2]
- Photo attached: thumbnail, line, إزالة, Add as receipt switch, Send. [ph 3]
- Offline: bubble with `[waiting-to-send]` + «بانتظار الاتصال», sends by itself. [ph 4]
- Quick answer sent: bubble + optional line. [ph n]
- Answered: «سؤال · تم الرد · 08:47» in place; receipt on the record if filed. [ph 5]
- Send failed, closed, access ended: as the portal (not drawn).
- Home «يحتاجك» card: one «سؤال من رنا حداد · مصروف · 12 كانون الأول» [ph 6], or a count «3 أسئلة من رنا حداد» [ph h3]; bell row; Messages list row tagged with the record. Muted: all of these, no push. [ph 6]

**Phone, accountant** (lower priority)
- Entry sheet button «سؤال للعميل»; ask sheet with chips (by record kind), line, Send [ph 7]; cap reached and blocked as the portal (not drawn); sent: the sheet goes down and the button becomes the line «سؤال · بانتظار العميل · 16:05» [ph 7s].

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
| wrong_category (expense only; never on income) | التصنيف صحيح؟ | Is the category right? | הקטגוריה נכונה? |
| unknown_counterparty (expense) | مَن هذا المورّد؟ | Who is this supplier? | מי הספק הזה? |
| unknown_counterparty (income) | مَن هذا الزبون؟ | Who is this customer? | מי הלקוח הזה? |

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
| add a reason to an open question *(Q4)* | سبب | Reason | סיבה |
| hide (expanded closed/answered question) | إخفاء | Hide | הסתרה |
| phone, after send (entry sheet line) | سؤال · بانتظار العميل · {time} | Question · waiting on client · {time} | שאלה · ממתינה ללקוח · {time} |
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
| answered collapsed (portal and phone; «تم» without shadda, time inside the line) | سؤال · تم الرد · {time} | Question · answered · {time} | שאלה · נענתה · {time} |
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
| D17 | A second reason on an open question goes through «سبب» beside the reply field | Fewest decisions: replying stays one step, the rare case is one level deeper | — |
| D18 | An answered question collapses in place at the top on portal and phone | Spatial consistency; same thing, same behaviour on every surface | iOS Mail/Messages fold read threads in place |
| D19 | Close has no confirm and no undo | Agency: confirm only what is destructive; close is silent, keeps the exchange and asking again is one click | — |
| D20 | Chip labels follow the record kind on one reason enum | ADR-747 d4; labels people use for that record | — |

---

## 7. Per alternative

- **A · on the record (picked by Basel 2026-12-23).** As above. Cost: the section lives in every record host (portal `ClientReceiptPane`, `ClientDocumentPreview`, owner `ExpenseDrawer`, income drawer; phone expense and income panes), built once as a shared component per platform.
- **B · in the conversation (not picked).** Ask opens the existing conversation drawer (`?talk=` / `?thread=`) with a pinned record card «مصروف · محطة دلك · 12 كانون الأول · 340.00» and **فتح المصروف**; chips sit above the composer; Close question in the drawer header. Each question is its own row in Conversations and «من محاسبك». Changes: the record rows need a mark while the thread is open (the accountant side too, since the drawer is off the record); Add as receipt lives in the attach sheet; push opens the thread screen, not the record; Home/bell open the thread. Edges are the same minus E3's pane (the card reads «حُذف»). Cheapest to build, answer one step from the books.
- **C · a Questions place (not picked).** Accountant: a «الأسئلة» tab per client book with a count, grouped «وصل ردّها» / «بانتظار العميل» / «مغلقة» (folded), record and thread side by side; ask starts from a popover on the record; an empty tab reads «لا أسئلة»; «شوهد 08:31» under a waiting question. Client: a Home card «محاسبك يسأل 2» opening a stack: «1 من 2», record card, question, big actions «صورة الإيصال» / «ليس عندي إيصال» / «اكتب ردًّا», **لاحقًا**, then «تم» (a `[done moment]` brief). Rows bare on both sides. Changes: new place on three surfaces; the answer happens on a card, not on the record; the tab name collides with the glossary's «أسئلتك» (Your questions) and needs its own row.

---



## 8. Open questions

Settled since the first draft, not asked again:
- Chip labels beyond the enum: label by record on one enum (ADR-747 d4).
- Old phone builds: inquiries are listed only when the caller asks with `kinds=accountant,document_inquiry` (ADR-747 d8).
- "Seen" for the accountant: not in A (it was only in C).

Still open:
1. **Push title, for the Review Desk copy sign-off.** The office name as the title with «سؤال عن مصروف 12 كانون الأول» as the body (as drawn in *ph 1*), or the app name as the title, as shipped accountant pushes do («متابعة» · «رسالة جديدة من …»). Recommend the office name (the record is the point; ADR-548 names on push). Not a layout question; it goes with the copy sign-off.
2. **Glossary rows** for سؤال / Question / שאלה (record question), «إرفاق كإيصال», «ليس عندي إيصال» / «ليس عندي مستند», «سبب» as a button, and the two shipped strings now in the wireframe (blocked line; file too large, since «الملف» means a profile per glossary G22).

---

## 9. Moments candidates (for the moments-designer; not decided here)

Every placeholder in A, by where it sits in `wireframes.html`. The moments-designer decides whether each one gets a still, motion, haptic, sound or nothing.

| Placeholder in the page | Where (step) | Moment |
|---|---|---|
| `[D? still: replied]` | acc 4, acc 6 (row + Conversations) | Client replied: the one mark on the accountant's side |
| `[D? still: asks you]` | cli 1, cli i (row) | Question waiting for the client |
| `[D? still: filed-from-answer source icon]` | acc 4, cli 3, ph 5 (receipt box) | A receipt that came from an answer |
| `[D? still: receipt-filed icon]` | acc 4, cli 3s (on the client's bubble, «أُرفقت كإيصال») | The answer was filed as the receipt |
| `[D? still: waiting-to-send icon]` | ph 4 | Reply waiting for a connection |
| `[D? still: question icon]` | ph 6, ph h3 (Home «يحتاجك» card) | Question on Home |
| `[D? still: bell row icon]`, `[D? still: bell icon]` | ph 6, portal top bar | Bell row for a question |
| `[D? still: camera icon]`, `[D? still: file icon]` | ph 2 | Reply with a photo or a file |
| `[D? still: app icon]`, `[D? still: tab icon]`, `[D? still: status icons]`, `[D? still: cheque icon]` | lock screen, tab bar, Home | Existing app assets, nothing new expected |
| `[D? motion: composer opens from the button]` | acc 2 | Composer opens in place above «سؤال للعميل» and folds back on Cancel |
| `[D? motion: question collapses into the line]` | acc 5 | Close folds the exchange into one line |
| `[D? motion: question collapses in place]` | cli 3, ph 5 | Answered question folds at the top |
| `[D? motion: photo lands in the receipt box]` | acc 4, cli 3 | The answered photo becomes the record's receipt (the epic's one "it's done" moment) |
| `[D? haptic: switch]` | cli 2, ph 3 (Add as receipt) | Switch flip |
| `[D? haptic: sent]` | ph 3 (Send) | Reply sent |
| `[D? haptic: quick answer sent]` | ph n | «ليس عندي إيصال» sent with one tap |
| `[D? sound: push]` | ph 1 | Push sound: system default or our own |

Not drawn as a placeholder, but worth a look: the phone accountant's ask sheet rising from and returning to its button (*ph 7 → 7s*), and the «سبب» chips appearing beside the reply field (*acc e3*). C's `[done moment]` is gone with C.

# MUT-2250 UX: Accountant review desk

epic-ops ux-architect, 2026-12-18. Inputs: `research.md` (same folder), the planner's shape (option A pending Basel), DESIGN.md, the desk (`src/hosted/pages/client-books/`, `messages/`), the operator console (`src/hosted/pages/operator/`), MUT-2247's nine questions, and memory (minimal copy, no explainer hints, icons from our set only, common Arabic words, 24-hour times, Levantine months, status chip only for problem states, no clutter).

Wireframes: `wireframes.html` (same folder). Use the toolbar to switch alternative (A/B/C), who (reviewer or operator), language (he/ar/en), theme and state (after the meeting, first mail, empty, can't load, offline, send fails, newer version, closed by MTB3A, not a reviewer). It shows the desktop portal, the 375 px phone browser, the mail, and an events log. It was checked in jsdom: all 162 combinations of language, theme, alternative and state render with no console errors, and the main flows click through (confirm, undo, answer with an option, first approval with the name, ask for changes, correct a meeting answer, the operator's new item with its checks, recording a meeting answer, opening from the mail).

**Recommendation: B, a place of its own.** It's the one that puts the list beside the item. For a reviewer at a desktop all day, that means he sees what's left while he answers and nothing else gets in the way. The pane moves to the next open item after each answer, which gives most of C's pace without hiding the overview. On a phone, B is simply the list, then the item. A comes second: it costs the least, but it puts MTB3A's questions among his clients' conversations. More in §8.

---

## 1. Information architecture

### Objects and names (draft; ar and he go through arabic-copy-pass and a Hebrew review)

| Object | en | ar | he | Notes |
|---|---|---|---|---|
| The place | Reviews | المراجعات | בדיקות | Named after his task, not "tickets". he: "בדיקות" needs a Hebrew reviewer (alternatives: "לבדיקה", "אישורים"). |
| An item: question | Question | سؤال | שאלה | Free answer, or one of the options offered plus a note. |
| An item: content | Help page / Post / Calculator | صفحة مساعدة / مقال / حاسبة | דף עזרה / פוסט / מחשבון | The content's own kind, not "content item". |
| Version | Version 2 | النسخة 2 | גרסה 2 | Content only. Once sent, a version can't change; an approved version is locked. |
| Note | Notes | ملاحظات | הערות | A short thread under the item, on the conversation UI. |
| Groups in Open | To confirm · To answer · To approve | للتأكيد · للإجابة · للاعتماد | לאימות · למענה · לאישור | Group headings with counts, not a chip on each row (no-clutter rule). |
| Tabs | Open · History | مفتوحة · السجل | פתוחים · היסטוריה | «السجل» is already approved wording (memory: copy marks). |
| Byline (public) | Reviewed by {name}, {date} | راجعه {name}، {date} | נבדק על ידי {name}, {date} | Shown only from an approval record. |
| Status (operator) | Open · To confirm · Answered · Approved · Changes asked · Closed | مفتوح · للتأكيد · تمّت الإجابة · مُعتمَد · مطلوب تعديل · مغلق | פתוח · לאימות · נענה · אושר · נדרשים שינויים · סגור | On the reviewer's side the state shows as plain words in History. Only the operator sees a chip, and only on Changes asked, because that one needs Basel to act. |

### Where it lives

| | Reviewer (accountant with the `reviewer` flag) | Operator |
|---|---|---|
| **A** | `/client-books?view=messages&tab=reviews`: a subtab on the desk's Messages page, after Conversations. The item opens in a drawer by URL key `review=<id>`. | `/operator/reviews` (same in all three) |
| **B** (rec.) | `/client-books/reviews`: a pill entry, Client books · Messages · **Reviews** · My books, shown to reviewers only. Two columns: the list on the start side, the item in the pane (the `.hp-settings` grid, mirrored by logical properties). The open item is in the URL (`?item=<id>`), so Back and refresh keep it. On a phone it's the list page, then the item page. | |
| **C** | `/client-books/reviews` as a queue: one card, a counter («1 من 8»), List opens a sheet (side sheet on a desktop, bottom sheet on a phone). No pill entry. When something is open, the Client books page shows one line at the top: "8 to review · Open". | |

The operator's side is a new tab, **Reviews**, in `OperatorLayout`'s `SectionTabs` (after Support). Its count is the number of items at Changes asked, which is Basel's to act on.

### Entry points (principle 1: starts where he already is)
1. **The mail** (main entry): one button. It opens the portal with his usual sign-in (passkey) and lands on the first open item. B and C open the item; A opens the list with the first item's drawer open. If he isn't signed in, sign-in returns him to the same URL.
2. **The desk pill** (B), the Messages subtab count (A), or the Client books line (C).
3. **A direct link** to one item from a note or a mail (`?item=<id>`).
4. **Never** a push or a WhatsApp message in v1: there's no Flutter part in v1, and the mail is enough.

What links to what: an item links out to its public page (`mtb3a.com` only, new tab). Its notes are the conversation UI. The operator's item drawer shows the public byline preview once the item is approved. Internal Jira keys never reach the reviewer. The server takes them in a separate `refs` field that only operators and agents can read.

---

## 2. Journey

**First time (18 Dec).** Basel files the nine MUT-2247 questions (agents file them through the API, or Basel through New review) and the allocation-number page v1. That day at 16:30 the server queues one mail for the next 08:00. On 19 Dec at 08:00 the reviewer gets "10 to review from MTB3A", taps Open between meetings on his phone, answers two questions with one tap each (q8, q9), asks for one change on the help page, and closes the browser. The other items wait; his drafts stay on the device.

**The meeting (21 Dec).** They talk through the rest. That evening Basel opens each item in the operator console and chooses **Record meeting answer** with what was said. Each item moves to **To confirm**. No new mail goes out the same evening (quiet hours).

**After the meeting (22 Dec, 08:00).** The mail says "3 to review". He opens it at his desk. B puts the first **To confirm** item in the pane, with the meeting answer quoted, **Confirm** and **Correct** below it. Confirm, and the next item slides in. Three taps for three items. Then the four questions still to answer, then page v2 of the help page with "Changed in version 2" and **Approve version 2**. On his first approval he checks the name that will appear on the page, once. History now holds everything, read-only.

**The hundredth time.** A mail arrives at most once a day, only when something new is open. He opens it, deals with 1 to 3 items, and is done in under two minutes. The record in our database has who, when and which version. A help page shows "Reviewed by Samer Khoury, 22 Dec 2026" because, and only because, that record exists.

**Basel's side, every time.** He works in the operator console: filter by status, see answers, add a version after Changes asked, close what's done. Agents read the answers through the API and put them on the tickets.

---

## 3. Flows

### R1. Open from the mail
1. Mail → Open → `/client-books/reviews?item=<first open>` (B). Event: `review_list_opened {via:'email'}`.
2. Not signed in → sign-in (passkey) → back to that URL.
3. Signed in on another account, or not a reviewer → **404** (the route doesn't exist for him; no "ask for access"). QA: `non-reviewer-gets-404`.
4. The item was closed or answered meanwhile (on another device) → the pane shows the next open item; the list says what's left. Nothing open → "Nothing left" plus [D? still: reviews-empty].

### R2. Answer a question
1. Options are offered → radio rows (48 px), plus **Other**. Picking Other opens "Your answer". **Add a note** is a text button that opens an optional note (progressive disclosure, principle 3).
2. No options → "Your answer" box.
3. **Send answer** is disabled until there's a pick or some text. Event: `review_answered {kind:'question', via:'options'|'text'}`.
4. After sending: toast "Answer sent · Undo" (6 s, drain bar). B and C move to the next open item; A closes the drawer.
5. Edges: offline → the banner "Offline. Your answer is kept." and the draft stays on this device (local, per item); it isn't sent automatically, he sends it again when he's back. A failed send → "Not sent. Your answer is kept." plus Try again. If the item was changed or closed meanwhile → 409 → the pane reloads with the item's banner (R6). Undo within 6 s → the answer is withdrawn. Both events stay in the audit log; the item goes back to Open.

### R3. Confirm a meeting answer (the fast first batch)
1. The item sits under **To confirm**. The pane shows "From the meeting, 21 Dec" with Basel's recorded answer quoted.
2. **Confirm** → the answer is recorded as his (`answeredBy = reviewer`, `source = meeting`, `recordedBy = Basel`, `confirmedAt`). Event: `review_confirmed {corrected:false}`. Next item.
3. **Correct** → the box opens with the recorded text in it; he edits it and taps **Send correction**. His text replaces Basel's as the answer, and the recorded text stays in the item's history. Event: `review_confirmed {corrected:true}`.
4. Edges: the same as R2. An item at To confirm never counts as answered until he taps one of the two, and the operator sees "To confirm" until then.

### R4. Approve content
1. The pane shows the version's text in a "page" box, **Open the page** (the public link) and any files. For v2 and later, "Changed in version 2: …" and **Show version 1** (with his own note on v1).
2. **Approve version 2** → on his **first approval ever**, the pane changes to "Your name on the page" (prefilled from his account, editable) with a live preview of the byline ("Reviewed by Samer Khoury, 22 Dec 2026") and **Approve and show this name**. After that, one tap. Events: `review_approved {version, first}`.
3. The approved version is locked. The record binds to the version's content hash: a v3 never inherits v2's approval (GitHub and Filestage rule).
4. Undo within 6 s withdraws the approval before the byline is published. The server publishes the byline only after the Undo window, so Undo never touches a public page.
5. Later name change: You › Account shows a row "Name on reviewed pages" to reviewers only. A change applies to future approvals only; a byline never changes after the fact.

### R5. Ask for changes, then approve v2
1. **Ask for changes** → the pane changes to "What should change?" (required) → **Send**. The item goes to History as "You asked for changes · 19 Dec", with his note. Event: `review_changes_asked {version}`.
2. Basel (O3) sends v2 with "What changed". The item comes back to Open under **To approve**, and the next daily mail includes it.
3. He approves v2 (R4). QA: `reviewer-asks-changes-then-approves-v2`.

### R6. The item changes while he has it open
- A newer version arrives → a warning banner "Version 3 came in · Show". Approve stays bound to the version on screen, and the server refuses an approval of an old version (409), so he can't approve v2 once v3 exists.
- Basel closes it → an info banner "Closed by MTB3A", the actions disappear, and the notes stay readable.

### R7. Notes
A compose line under every item (the conversation UI's input). Author and 24-hour time on each note. The notes are the only free conversation; they never change the item's state.

### R8. History
Read-only, newest first, one line per item: state in plain words plus the date. Opening one shows his answer, or "Approved version 2 · 22 Dec · 08:44 · Locked" with the byline.

### O1. Operator files an item (`operator-files-item`)
New review (drawer, `?newReview=1`): Kind (Question · Page), Title (required), Text, Options (question only, 2 to 6), Page link (only `mtb3a.com`, otherwise "Only mtb3a.com links"), Attach, Reviewer (the reviewers on the roster). **Send** → server `review_item_created` and a mail queued for 08:00 (`review_notice_sent` when it goes). The drawer has no client-data field, and the server refuses attachments over 10 MB and anything that isn't PDF or an image.

### O2. Record a meeting answer
On an open question: **Record meeting answer** → the drawer swaps to a pane: Answer, Said on (date) → **Send to confirm** → status To confirm. It's mailed in the next morning's mail.

### O3. New version
On Changes asked: **New version** → a pane with the text (prefilled), What changed (one line) → **Send**. The version number goes up and the item goes back to Open.

### O4. Close
**Close** (a text button, start of the footer). Undo comes as a toast, not an "are you sure?".

### Agents (no UI)
`POST /api/reviews` (kind, title, body, options, link, refs, reviewerId), `POST /api/reviews/:id/versions`, `GET /api/reviews?status=`. Operator or service token only. Agents read `answer`, `answeredBy`, `source`, `version`, `approvedAt`. Errors: 422 on a link outside mtb3a.com, 409 on a version of a closed item.

---

## 4. State inventory

| Screen | States |
|---|---|
| Reviewer list (A tab / B column / C sheet) | loading (Skeleton rows) · open with groups and counts · open, empty ("Nothing to review", [D? still: reviews-empty]) · open, all done ("Nothing left") · history · history empty ("Nothing here yet") · can't load (Couldn't load + Retry) · offline (top banner, cached list) · unread (bold titles, first mail) |
| Reviewer item | question, options, nothing picked (Send disabled) · option picked · Other with text · note open · to confirm · correcting · content v1 · content v2 with Changed in / Show version 1 · first approve, name pane · ask-for-changes pane · sending (button busy) · sent + toast with Undo · offline banner · send-failed banner · newer version banner · closed by MTB3A · history: answered / confirmed / approved (locked + byline) / changes asked |
| C queue card | card with counter and progress · sliding in (reduced motion: 150 ms fade) · all done · can't load · sheet open |
| 404 | non-reviewer, or the flag removed: Page not found; no pill entry, no subtab |
| Operator list | chips with counts (only non-zero shown) · table (desktop) / rows (phone) · Changes asked chip · empty filter |
| Operator item drawer | facts · options · To confirm with the recorded answer · answer with who and when · versions · byline preview (approved) · notes · panes: meeting answer, new version |
| Operator new drawer | question / page · title missing error · link error · up to 6 options |
| Mail | n items listed; subject by count; nothing when nothing new |

## 5. Copy deck (DRAFT: ar needs arabic-copy-pass, he needs a Hebrew native review; en needs /slopmonster)

Keys go under `hosted.reviews.*` (reviewer) and `hosted.operator.reviews.*` (operator) in `src/hosted/i18n/{ar,en,he}.json`, the same style as `hosted.msg.*`.

| Key | en | ar | he |
|---|---|---|---|
| reviews.title | Reviews | المراجعات | בדיקות |
| reviews.tabs.open | Open | مفتوحة | פתוחים |
| reviews.tabs.history | History | السجل | היסטוריה |
| reviews.group.confirm | To confirm | للتأكيد | לאימות |
| reviews.group.answer | To answer | للإجابة | למענה |
| reviews.group.approve | To approve | للاعتماد | לאישור |
| reviews.kind.question | Question | سؤال | שאלה |
| reviews.kind.helpPage | Help page | صفحة مساعدة | דף עזרה |
| reviews.kind.post | Post | مقال | פוסט |
| reviews.kind.calculator | Calculator | حاسبة | מחשבון |
| reviews.version | Version {n} | النسخة {n} | גרסה {n} |
| reviews.sentOn | Sent {date} | أُرسل {date} | נשלח {date} |
| reviews.other | Other | غير ذلك | אחר |
| reviews.yourAnswer | Your answer | إجابتك | התשובה שלך |
| reviews.addNote | Add a note | أضف ملاحظة | הוספת הערה |
| reviews.sendAnswer | Send answer | أرسل الإجابة | שליחת התשובה |
| reviews.fromMeeting | From the meeting, {date} | من الاجتماع، {date} | מהפגישה, {date} |
| reviews.confirm | Confirm | تأكيد | אימות |
| reviews.correct | Correct | تصحيح | תיקון |
| reviews.sendCorrection | Send correction | أرسل التصحيح | שליחת התיקון |
| reviews.approveVersion | Approve version {n} | اعتمد النسخة {n} | אישור גרסה {n} |
| reviews.askChanges | Ask for changes | اطلب تعديلًا | בקשת שינויים |
| reviews.whatChange | What should change? | ما المطلوب تعديله؟ | מה לשנות? |
| reviews.changedIn | Changed in version {n} | ما تغيّر في النسخة {n} | מה השתנה בגרסה {n} |
| reviews.showVersion / hideVersion | Show version {n} / Hide version {n} | اعرض النسخة {n} / أخفِ النسخة {n} | הצגת גרסה {n} / הסתרת גרסה {n} |
| reviews.yourNoteOn | Your note on version {n} | ملاحظتك على النسخة {n} | ההערה שלך על גרסה {n} |
| reviews.openPage | Open the page | افتح الصفحة | פתיחת הדף |
| reviews.notes | Notes | ملاحظات | הערות |
| reviews.writeNote | Write a note | اكتب ملاحظة | כתיבת הערה |
| reviews.toast.answered | Answer sent | أُرسلت الإجابة | התשובה נשלחה |
| reviews.toast.confirmed | Confirmed | تم التأكيد | אומת |
| reviews.toast.approved | Approved | تم الاعتماد | אושר |
| reviews.toast.changes | Sent | أُرسل | נשלח |
| reviews.nameTitle | Your name on the page | اسمك على الصفحة | השם שלך בדף |
| reviews.approveName | Approve and show this name | اعتمد واعرض هذا الاسم | אישור והצגת השם |
| reviews.byline (public, also web) | Reviewed by {name}, {date} | المراجعة: {name}، {date} | נבדק על ידי {name}, {date} |
| reviews.answeredOn | Your answer · {date} | إجابتك · {date} | התשובה שלך · {date} |
| reviews.confirmedOn | Confirmed · {date} | تم التأكيد · {date} | אומת · {date} |
| reviews.approvedOn | Approved version {n} · {date} | تم اعتماد النسخة {n} · {date} | אישרת גרסה {n} · {date} |
| reviews.locked | Locked | مقفل | נעול |
| reviews.changesOn | You asked for changes · {date} | طُلب تعديل · {date} | ביקשת שינויים · {date} |
| reviews.closedBy | Closed by MTB3A | أُغلق من متابعة | נסגר על ידי MTB3A |
| reviews.newer | New version {n} | نسخة جديدة {n} | הגיעה גרסה {n} |
| reviews.show | Show | اعرض | הצגה |
| reviews.empty | Nothing to review | لا شيء للمراجعة | אין מה לבדוק |
| reviews.allDone | Nothing left | لم يبقَ شيء | לא נשאר כלום |
| reviews.historyEmpty | Nothing here yet | لا شيء بعد | אין כאן עדיין כלום |
| reviews.offline | You're offline. Your answer is saved. | لا اتصال. إجابتك محفوظة. | אין חיבור. התשובה נשמרה. |
| reviews.sendFailed | Not sent. Your answer is saved. | لم تُرسَل. إجابتك محفوظة. | לא נשלח. התשובה נשמרה. |
| reviews.nOfM (C) | {i} of {n} | {i} من {n} | {i} מתוך {n} |
| reviews.list (C) | List | القائمة | רשימה |
| reviews.deskLine (C) | {n} to review · Open | {n} للمراجعة · افتح | {n} לבדיקה · פתיחה |
| account.reviewerName | Name on reviewed pages | الاسم على الصفحات المراجعة | השם בדפים שנבדקו |
| operator.tabs.reviews | Reviews | المراجعات | בדיקות |
| operator.reviews.new | New review | مراجعة جديدة | בדיקה חדשה |
| operator.reviews.status.* | Open · To confirm · Answered · Approved · Changes asked · Closed | مفتوح · للتأكيد · تمت الإجابة · معتمد · مطلوب تعديل · مغلق | פתוח · לאימות · נענה · אושר · נדרשים שינויים · סגור |
| operator.reviews.kind | Question · Page | سؤال · صفحة | שאלה · דף |
| operator.reviews.fields | Title · Text · Options · Add option · Page link · Attach · Reviewer | العنوان · النص · الخيارات · أضف خيارًا · رابط الصفحة · أرفق · المراجِع | כותרת · טקסט · אפשרויות · הוספת אפשרות · קישור לדף · צירוף · בודק |
| operator.reviews.errors | Add a title · Only mtb3a.com links | أضف عنوانًا · روابط mtb3a.com فقط | חסרה כותרת · רק קישורים ל-mtb3a.com |
| operator.reviews.recordMeeting | Record meeting answer | سجّل إجابة الاجتماع | רישום תשובה מהפגישה |
| operator.reviews.saidOn | Said on | بتاريخ | נאמר ב |
| operator.reviews.sendToConfirm | Send to confirm | أرسل للتأكيد | שליחה לאימות |
| operator.reviews.newVersion | New version | نسخة جديدة | גרסה חדשה |
| operator.reviews.whatChanged | What changed | ما الذي تغيّر | מה השתנה |
| operator.reviews.close | Close | أغلق | סגירה |
| operator.reviews.onPage | On the page | على الصفحة | בדף |
| operator.reviews.sent / closed toasts | Sent to the reviewer · Closed | أُرسلت للمراجِع · أُغلقت | נשלח לבודק · נסגר |
| mail.subject | {n} to review from MTB3A | {n} للمراجعة من متابعة | {n} לבדיקה מ-MTB3A |
| mail.subject (all questions) | {n} questions from MTB3A | {n} أسئلة من متابعة (plural template: 1 سؤال، 2 سؤالان، 3–10 أسئلة، 11+ سؤالًا) | {n} שאלות מ-MTB3A |
| mail.button | Open | افتح | פתיחה |

Points for the copy passes: «راجعه» puts the reviewer's name as the subject of a past verb, so check that it reads naturally with any name. In Hebrew, "בודק" is male and generic; check what the pilot prefers for the reviewer role. Each Hebrew button uses the noun form, like the existing he.json. All Arabic stays common words (memory: «تابع» not «تتمة»).

### Copy pass 2026-12-18 (DRAFT until Basel approves; he needs a native Hebrew review)

Arabic (arabic-copy-pass, MSA, common words, product rules from the glossary). No text from the English was translated; each cell was read as Arabic.
- Gender-neutral status lines: «اعتمدتَ / طلبتَ / أكّدتها» addressed a masculine reader or an unknown noun. Now «تم اعتماد النسخة {n}», «طُلب تعديل», «تم التأكيد». «مقفلة» became «مقفل» (it follows no fixed noun).
- Byline «راجعه {name}» put the item as a masculine object (pages are feminine). Now «المراجعة: {name}، {date}», which works with any name and any item.
- «اللقاء» became «الاجتماع» (the common word); «قيلت في» became «بتاريخ» (field label next to a date); «اعرضها» became «اعرض» (no pronoun); «ما الذي يجب تعديله؟» became «ما المطلوب تعديله؟».
- «وصلت النسخة {n}» became «نسخة جديدة {n}» (matches the English and the operator's «نسخة جديدة»).
- Tashkeel dropped where not needed (تمت، معتمد، المراجعة); «تمّ» spelled «تم».
- «المحاسب»-side words stay common; «زبون» and «عميل» do not appear in this deck. Dates go through getLocale (Levantine month names). Western digits.
- Kept on purpose: imperative buttons (match shipped «أكّد» / «افتح»; the glossary rule 6 prefers verbal nouns, so Basel decides), «متابعة» as the product name (the portal ar.json already uses it; CLAUDE.md says "MTB3A" in Latin, so Basel decides), «المراجِع» for the reviewer role.
- Checker `arabic_deslop.py`: not run on the markdown table (it reads string values, not table cells); read by hand. Second-model pass not completed (no rival-family CLI on this Mac).

English (slopmonster, read by hand; strings are too short for the checker): «kept» became «saved» in the two offline lines («Offline.» became «You're offline.»); «Version {n} came in» became «New version {n}». Nothing else needed a change.

Hebrew (not changed, needs a native review). Recommended name for the page: **בדיקות** (title and tab). It is the plural of the glossary's «לבדיקה» root and reads as a list of things sent for checking. Not «לבדיקה» (that is Home's To review group and the {n} line, MUT-2092), not «אישורים» (reads as certificates and collides with the Tax Authority approvals, epic MUT-1884). Flags: «בודק» for the reviewer reads as inspector or tester, check «סוקר» or «מאשר» with the pilot; «אימות» (Confirm) carries a login-verification sense, consider «אישור» for Confirm and a distinct verb for Approve; «נאמר ב» needs the date glued with a hyphen in the UI.

## 6. The mail (server, `review_notice_sent`)
- At most one a day, at 08:00 Israel time. Never between 20:00 and 08:00, and never from Friday 14:00 to Saturday 20:00. Sent only when an item became open (new, new version, meeting answer) since the last mail. Skipped if he already opened Reviews after the item arrived.
- Subject: count only, at most 60 characters. Body: the titles (at most 8, then "+ n"), one button, the usual footer with mail settings and unsubscribe (same service-mail system). The mail never carries an item's text, only titles.
- Mail language: the reviewer's portal language (Hebrew for the pilot).

## 7. Analytics (propose in `docs/analytics/events.json`, the portal and server emitters)
| Event | Where | Props |
|---|---|---|
| `review_list_opened` | portal | `via`: email \| pill \| messages_tab \| desk_line \| sheet |
| `review_item_opened` | portal | `kind`: question \| content, `state` |
| `review_answered` | portal | `kind`: question, `via`: options \| text |
| `review_approved` | portal | `version`, `first` (bool: first approval, the name step) |
| `review_changes_asked` | portal | `version` |
| `review_confirmed` | portal | `corrected` (bool) |
| `review_item_created` | server | `kind`, `version`, `source`: operator \| agent |
| `review_notice_sent` | server | `items` (count), `reason`: new_item \| new_version \| meeting_answer |

No titles, answers or names in any event. These are fired by the wireframe's events log, which shows the exact shape.

## 8. Alternatives

| | Thesis | Best at | Costs | Learns from |
|---|---|---|---|---|
| **A · Beside his client conversations** | Reviews is a subtab of the desk's Messages page; each item opens in a drawer. | No new place; drawer-first as written; the Messages count carries it. | MTB3A's asks mixed with his clients' conversations (two different relationships in one page); a 480 px drawer is tight for a page version; every answer closes the drawer, so the next item is another tap. | Desk Messages (MUT-1818), JSM's request list. |
| **B · A place of its own** (recommended) | Reviews joins the desk pill for reviewers; the list sits beside the open item; the mail opens the first one and each answer moves to the next. | His all-day desktop; the overview stays visible; History one tab away; on the phone, the list then the item. | A fourth pill entry (reviewers only); a list-and-pane page (the `.hp-settings` grid), a known pattern on a new page. | Filestage and GitHub review (approve per version), our Settings grid. |
| **C · One at a time** | The mail opens a focused queue; answer, the next slides in; the list is a sheet. | The nine-question batch, one-tap confirms, the phone between meetings. | No overview while answering; History and skipped items behind a sheet; without the mail there's no clear way in (it needs a Client books line); a new page pattern. | Epic Inbox, Filestage mail-to-item. |

**Why B over the planner's A.** The planner leaned A for "no new nav". But the Messages page is where he talks to *his clients*, while Reviews is *MTB3A asking him*. Putting the two together makes him read the wrong context (principle 8: labels people use themselves). A's drawer also either costs a tap per item or has to auto-advance inside a drawer, which DESIGN.md's drawer has no pattern for. B gets C's pace (auto-advance, mail straight to the item) and keeps A's calm (a visible list, no new interaction model). If Basel wants zero new nav, A is the fallback, and the item view itself is the same component in all three, so the build cost barely changes.

## 9. Decisions (each with its principle)

| # | Decision | Principle | From |
|---|---|---|---|
| D1 | The mail opens the first open item itself, not a list or a home page. | 1 Starts where he is | JSM mail links, Filestage |
| D2 | Open is grouped To confirm → To answer → To approve, fastest first. | 3 Fewest decisions; momentum | Epic Inbox |
| D3 | Options as big radio rows plus Other; the note behind a text button. | 3, 9 (48 px targets) | Epic Inbox options |
| D4 | Undo toast (6 s, drain) instead of "are you sure?"; for an approval, the byline is published only after the window. | 3 Undo, not confirm | DESIGN.md Toasts |
| D5 | The meeting answer is quoted with Confirm / Correct; the record says the reviewer, not Basel. | 2 Nothing to set up; honest record | GitHub review |
| D6 | The name step comes once, at the first approval, with a live byline preview; no setup form before. | 2 Ask only at the moment it matters | memory: no self-declaration forms |
| D7 | Approval binds to the version on screen; a newer version shows a banner and the server refuses stale approvals. | Integrity; 5 Calm (banner, not modal) | GitHub, Filestage |
| D8 | A state chip only on the operator's Changes asked; the reviewer sees plain words. | 5, 8; memory: status chip only for problem states | DESIGN.md |
| D9 | No explainer lines anywhere (no "your answer is recorded with your name", no "approval is public"); the byline preview *is* the explanation. | 8 Says only what's needed | memory |
| D10 | Drafts per item kept on the device; offline sends nothing automatically and says so in one line. | 4 Survives interruptions | |
| D11 | A non-reviewer gets 404 and sees no entry; no "request access". | 5 Calm; security | MUT-1428 roles |
| D12 | Context link only to mtb3a.com; Jira keys only in `refs`, never shown to him; no client-data fields at all. | Privacy | research §4 avoid 5 |
| D13 | Mail at most once a day at 08:00, quiet hours and Shabbat; the count in the subject, titles only in the body. | 5 Calm | DESIGN.md reminder voice |
| D14 | Hebrew is the first language for the pilot reviewer, from his account language; Arabic stays the product default for everyone else. | 7 | ADR-077, ADR-354 |
| D15 | One item component for A/B/C and the phone; only the container changes. | Build cost; DRY | |
| D16 | Motion: the next item slides from the inline end (mirrors in RTL), interruptible; 150 ms fade under reduced motion. | 6 Feels physical | /apple-design |

## 10. Release-QA scenarios (`qa/features/portal/review-desk.yaml`, specs in `qa/specs/portal/review-desk.spec.ts`)

| id | tier | Steps (as the user says them) | Expect |
|---|---|---|---|
| `reviewer-answers-question` | core | Sign in as the reviewer; open Reviews from the mail link; pick an option on "Refundable deposit"; send. | The item leaves Open, History shows "Your answer" with the option and time; the next item opens; the operator sees Answered with the reviewer's name. |
| `reviewer-approves-content` | core | Open "Allocation number" v2; Approve version 2; confirm the name on the first approval. | The item is Approved and locked; the byline record has the name, date and version; the public help page shows "Reviewed by …, date". |
| `reviewer-asks-changes-then-approves-v2` | | Ask for changes on v1 with a note; as the operator, send v2 with What changed; as the reviewer, approve v2. | v1 shows Changes asked with the note; v2 opens under To approve with "Changed in version 2"; after approval, v1 is never marked approved. |
| `reviewer-confirms-meeting-answer` | | As the operator, record a meeting answer on a question; as the reviewer, Confirm it; on a second item, Correct it. | The first: answered by the reviewer, source meeting; the second: his corrected text is the answer, the recorded text is kept in history; `review_confirmed` with `corrected` false then true. |
| `non-reviewer-gets-404` | | Sign in as an accountant without the reviewer flag; go to `/client-books/reviews` and `?item=<id>`. | 404; no Reviews entry in the pill; the API answers 404 for the list and the item. |
| `operator-files-item` | | In the operator console, New review: a question with two options and an mtb3a.com link; try a non-mtb3a link first. | "Only mtb3a.com links" under the field; after fixing, the item is listed as Open; a mail is queued for 08:00. |

Paths to cover: `src/hosted/pages/client-books/reviews/**`, `src/hosted/pages/operator/OperatorReviews*.tsx`, `server/src/routes/reviews*`, the mail template.

## 11. Placeholders for the moments-designer (after Basel's pick)
- `[D? still: reviews-empty 160×160]`: nothing to review (and C's all-done). Probably the existing `empty-state` scene is enough; decide.
- `[icon: link]`, `[icon: file]`, `[icon: attach]`, `[icon: lock]`, `[icon: offline]`, `[icon: alert]`, `[icon: info]`: check each against the custom set (`assets/icons/source`). Order the missing ones (link, lock and offline are likely missing); the builder leaves out a slot whose icon is missing.
- Motion: next-item slide (B pane, C card), from the inline end. A spec, not art.
- Haptics: none (the web has none).

## 12. What waits on Basel
One `pick`: A, B or C (recommended B). Nothing else in this doc needs him. The copy goes through arabic-copy-pass and a Hebrew native review before build, and the byline wording ("Reviewed by") goes to the pilot accountant himself, since it's his name on it.

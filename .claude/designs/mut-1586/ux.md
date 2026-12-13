# MUT-1586 Document history: log and internal notes — UX

ux-architect (epic-ops), 2026-12-13. Inputs: `research.md`, `shape.md`, `plan.md` (MUT-1598 log API, MUT-1599 notes API), MUT-1584 `ux.md` §11–14 and its wireframes (layout B, picked 2026-12-09), portal `IssuedDocumentPage` (`src/hosted/pages/views/IssuedDocuments.tsx`, also in the list's 760 px panel, MUT-1593), phone `issued_document_page.dart` / `issued_document_screen.dart`, `DESIGN.md`, MColors, and the memory rules named in the brief. Wireframes: `wireframes.html` (three alternatives; portal page, list panel and phone; en/ar, light/dark, owner/accountant, eight states).

**Status: Basel picked A, Quiet sections, and notes rule A (2026-12-13).** Refined in §13, `/apple-design` pass in §14, moments in §15; where §13–15 differ from §1–12, §13–15 win. The ar and he strings are drafts for `arabic-copy-pass`, and the en strings are drafts for `/slopmonster`. Hebrew stays a draft until MUT-689.

Already decided, not asked again: every copy after the original carries «نسخة» / Copy / «העתק», and no copy count is shown. «السجل» = the log, «الأصل» = the original. Times are 24-hour, with Levantine month names in Arabic. Accountants never see recipient addresses.
Built to the recommendation while Basel decides: Q1 notes for everyone who can open the document, accountant included; Q2 the author edits or deletes their own note, marked "edited"; Q3 downloads and shares appear, marked Original or Copy. Section 8 shows what each alternative answer would change.

---

## 1. Information architecture

### Objects and names

| Object | en | ar | he (draft) | Source |
|---|---|---|---|---|
| The log | History | السجل *(confirmed)* | היסטוריה | `GET …/events` (MUT-1641 + MUT-1598) |
| One entry | (no noun on screen; the row says what happened) | | | `IssuedDocumentEvent` |
| Internal notes (section) | Internal notes | ملاحظات داخلية | הערות פנימיות | `GET …/notes` (MUT-1599) |
| One note | Internal note (field label, VoiceOver) | ملاحظة داخلية | הערה פנימית | `issued_document_notes` row |
| Paper's mark on an entry | Original · Copy | الأصل · نسخة *(confirmed)* | מקור · העתק | `copyMark` (MUT-1598 AC3) |
| Former member | Former member | عضو سابق | חבר/ת צוות לשעבר | `actor.name === null` |
| The printed note (unchanged) | Notes (on the PDF) | ملاحظات | הערות | `IssuedDocument.notes`. It keeps its name and its place in the issue drawer. The internal one is always called **Internal notes**, so the two never share a name (research avoid 3). |

### Where it lives

The routes and the page don't change. History and notes are part of the issued document's page wherever that page appears:

| Surface | A (recommended) | B | C |
|---|---|---|---|
| Portal page, ≥ 760 px (rail 320 px at the end, PDF at the start) | Rail, under the facts and the payment-request block: Internal notes (list), then the History row (opens in place, the rail scrolls on its own) | Main column, under the PDF pages: one stream with the note field at its end. Rail: a "History" fact links to it | Main column: a Document / History switch above the PDF. History replaces the PDF in that column |
| Portal list panel (760 px, one column, rail first) | Same as the rail, before the PDF | Under the PDF | Switch above the PDF, under the facts |
| Portal < 760 px | As the panel | As the panel | As the panel |
| Phone (iPhone) | Under the facts card: the Internal notes group, then a History row that **pushes a History screen**; the PDF follows | Under the PDF: the stream and its note field; the facts card gains a History row that scrolls there | Under the status strip: a segmented control, Document / History |
| iPad split (detail pane) | As the phone, but History opens in place (the pane is wide enough) | As the phone | As the phone |

### Entry points

1. **The Delivery fact** (shipped in MUT-1589) becomes a link in every alternative: it is where the "did you send it?" question starts (principle 1, *starts where they already are*). It opens the history: A expands it (phone: pushes the screen), B scrolls to the stream, C switches to History.
2. A: the **History row** (count of entries). B: the **History fact** ("2 notes ›", or the entry count when there are no notes). C: the **History tab**, which carries a count badge when there are notes.
3. **Add an internal note**: a row in the notes group. Phone A and C open a bottom sheet. Phone B and every portal layout open the field in place.
4. Not in v1: a deep link to a note, push notifications about notes, or search by note text (Shape: Later).

### What links to what

- History entries are plain text. A credit-note entry names the credit note's number (`CREDITED {number}`) and links to its page, which the existing "Credits Tax invoice 1047" pattern already does. A payment on a payment request names the receipt and links to it. No other entry links anywhere.
- No entry carries an action. **Send again** stays in the bottom bar's main button (MUT-1584 rule §5: nothing delivered or last send bounced → Send again), and the history shows *why*. One place for actions (MUT-1584 D1).

---

## 2. Journey

| Moment | Where | What they do | Alternative A, step by step |
|---|---|---|---|
| A customer calls: "I never got the invoice" | Phone, mid-job | Opens the document from Income › Documents or the customer | Delivery reads **Bounced** with the error icon → tap → History: "Bounced · rami@galil-buld.co.il 09:16" (the typo is visible) → back → main button **Send again** → the drawer prefills the address to fix |
| "Who recorded this ₪5,000?" | Portal, at the desk | Opens the document | Rail › History (7) → "Payment ₪5,000.00 · Sami · 10:30" under 8 Dec |
| Something is agreed about the document | Either | Writes it down so it is there next time | Internal notes › Add a note → type → Save. Done in two taps, with nothing to choose |
| The accountant reviews a month of documents | Portal, the client's books | One document after another in the list panel (Previous / Next) | Notes sit right under the facts, so they are read without opening anything; history opens when needed. No addresses |
| A co-owner takes over a customer | Phone | Reads what happened before | Notes first, then History |
| First time ever | Any | A just-issued document | History holds one entry, "Issued 14:02". Internal notes shows only the row "Add an internal note". Nothing to explain |
| Hundredth time | Any | Glances, moves on | Collapsed history costs one row; notes are as short as people write them |

Across devices: notes and history come from the server, so a note added on the phone shows on the portal at the next focus refetch, as the payment state does today. The note **draft** is per device (portal: kept in memory for the page's life; phone: kept while the sheet is dismissed and reopened on the same document, until the app is killed).

---

## 3. Flows

### F1 Read the history
1. Open the entry point (§1). Analytics: `document_history_opened {doc_type, from: page|panel, surface}`. It fires once per page view: A on the first expand or push, B the first time the stream scrolls into view or the link is used, C on the first switch to History.
2. Entries newest first, grouped by day: Today, Yesterday, then "8 Dec" / «8 كانون الأول». Each row shows what happened, then the time (24-hour, at the row's end), and **who did it, only when it wasn't you** (D3). (B runs oldest first, see the alternatives.)
3. A on the portal shows 6 entries and then **Show all (n)**. The phone History screen and C show everything, because the list is virtualised (`ListView.builder` / a windowed list over 100 rows).

**Row grammar** (one line of what happened, plus one muted line for the person when it wasn't you):

| Kind | Owner sees | Accountant sees |
|---|---|---|
| ISSUED | Issued | Issued |
| SENT (email) | Sent to rami@galil-build.co.il · Original / Copy | Sent by email · Original / Copy |
| SENT (SMS) | Sent to 052-814-2290 · Copy | Sent by text message · Copy |
| SEND_FAILED | [error] Not sent · rami@… | [error] Not sent |
| BOUNCED | [error] Bounced · rami@galil-buld.co.il | [error] Email bounced |
| SHARED | Shared · Original / Copy | same |
| DOWNLOADED | Downloaded · Original / Copy | same |
| PAYMENT | Payment ₪5,000.00 (on a payment request: Payment ₪5,000.00 · Receipt 2051, linked) | same |
| PAYMENT_REVERSED | Payment reversed ₪2,000.00 | same |
| WRITTEN_OFF | Written off $400.00 | same |
| WRITE_OFF_UNDONE | Write-off undone $400.00 (source `payment`: "… · by a payment") | same |
| CREDITED | Credit note 1060 · ₪1,200.00 (linked) | same |
| CANCELLED | Cancelled | same |

- Amounts are always in the document's own currency (ADR-004), using `formatDecimal` with the document's exponent (MUT-1868).
- **Problem rows only** get the error icon and the error ink: BOUNCED and SEND_FAILED (memory: status only when wrong). Everything else is plain text. Mint for payments would turn the list into a rainbow, so payments get no colour.
- An entry with `actor === null` (e.g. a Malafat-fed payment) shows no person line. `actor.name === null` shows **Former member**.

### F2 Bounced send, then resend (the epic's core job)
1. Delivery fact reads «ارتدّ» / Bounced with `[icon: error]` (shipped MUT-1605 delivery state). In A, the History row also carries the error icon while the last send stays bounced, so the problem is visible even when the section is closed.
2. Open History: "Bounced · rami@galil-buld.co.il 09:16" right under "Sent to rami@galil-buld.co.il · Original 09:15".
3. Main button **Send again** (MUT-1584 §5) → the MUT-1411 Send drawer, To prefilled with the last address, editable.
4. On success the history gains "Sent to rami@galil-build.co.il · Copy" (the second paper is a copy: the rule Basel confirmed), Delivery changes on the same frame with the shipped tint flash, and the History row's error icon goes away.
5. Analytics already in place: `issued_document_action {action: send_again}`. The success metric (Shape) is history opened → send again in the same session.

### F3 Write-off and undo (document 1052 in the wireframes)
- Writing off (Owed's shipped flow) adds "Written off $400.00", with Rana's name for anyone but Rana.
- Undoing, by hand or because a payment arrived (`source: payment`), adds "Write-off undone $400.00 · by a payment" next to "Payment $400.00" at the same minute. The written-off amount never disappears from the history, because the history is append-only (research steal 4).
- Only documents that own their Owed (305, 320) get these entries. A payment request's Owed write-off shows on the document that owns it (Shape T1). Nothing is shown on the payment request.

### F4 Add a note
1. "Add an internal note" (no notes yet) or "Add a note" (under existing notes).
2. Portal and phone B: the row turns into a field in place (autofocus, grows with the text, `dir="auto"`), with Cancel and **Save**. Phone A and C: a bottom sheet rises from the row (MMotion.sheetOpen), titled "Internal note", with the same field. The keyboard lifts the sheet, and Save sits above the keyboard.
3. Save is disabled while the field is empty or over the limit. There is no placeholder text (minimal copy; the section title already says "Internal").
4. **Save** → the note appears at the end of the list (oldest first, as the API returns them). Its meta reads "You · Today 14:30", the field closes, and there is no toast: the row itself is the feedback (DESIGN.md: no second "saved" toast; the row tints with `.row-flash`). `document_note_added {doc_type, length_bucket, by, surface}`.
5. Idempotency: the client sends an `Idempotency-Key` per attempt, so a retry after a network drop never makes two notes.

### F5 Edit or delete your own note
- Only your own notes carry `[icon: overflow]`. Other people's notes have no control at all (Q2). Overflow → **Edit** / **Delete**.
- **Edit**: the note becomes the field prefilled with its text; Save / Cancel. Saved → meta gains "· edited" («عُدّلت»). `document_note_edited`.
- **Delete**: the note goes at once, with the toast "Note deleted · **Undo**" (6 s, with the drain bar from DESIGN.md toasts). No "are you sure?" (principle 3: undo, not confirm). `document_note_deleted`. *For the planner:* MUT-1599's DELETE is a soft delete with no restore route. Undo needs either `POST …/notes/{id}/restore` (clears `deletedAt`, author only) or a delete the client holds back until the toast ends. The restore route is the robust one (a closed tab can't lose the delete), so add it to MUT-1599 AC2.
- Escape closes the menu (portal), and focus returns to the overflow button.

### F6 Note too long
- The limit is 2,000 characters (MUT-1599 T4). The counter stays hidden until 200 remain ("200 left" / «باقي 200»). Past the limit it reads "30 too many" / «زيادة 30» in error ink and Save is disabled. Pasted text is never cut: the person decides what to remove.
- The server's 422 for over 2,000 (a race or an old client) shows the same failed-save line (F7).

### F7 Failed save (add or edit)
- The text stays in the field. Under it, in error ink with `[icon: error]`: "Not saved. Try again." (`role="alert"`). Save stays enabled, and pressing it again retries with the same idempotency key. There is no toast, because the failure belongs to the field (DESIGN.md banner rule).
- 403 `NOT_NOTE_AUTHOR` (someone else's note, e.g. a stale screen) shows the same line, and the list refetches.
- 404 (the document left the profile) → the shipped not-found page.

### F8 Offline
- The page shows the last loaded history and notes (query cache, and the phone's in-memory cache). Portal: the shell's offline state; phone: the shipped offline bar. No extra copy.
- Add a note: the field opens and the draft is kept, but Save is disabled. Edit / Delete are disabled in the menu. Nothing is queued (v1). *Survives interruptions*: the draft is still there when the connection returns.
- If history was never loaded: one muted line "History didn't load." with **Retry** (the MUT-1584 `pdf.failed` pattern).

### F9 Loading
- Notes and History show skeleton lines of their real height (one row group with two lines). Nothing is guessed. The facts and bar don't wait on them (separate queries).

### F10 Accountant view
- Same page, same sections. No addresses anywhere: the Delivery fact reads "Sent · 2 Dec 11:40", and entries read "Sent by email" / "Email bounced". This is enforced by the API (`to: null`), not by the client.
- Notes: reads all, adds, edits and deletes **their own** (Q1, Q2). Their notes show their name to the business ("Lina"). Owner notes show "Rana" to them.
- The bar's main button stays Download (MUT-1584 D10). No Send again.

### Edges

| Edge | What the person sees |
|---|---|
| Just issued | History: one entry "Issued 14:02" (never an empty state). Notes: one row "Add an internal note". The issued moment line stays as shipped |
| Long history (16+ entries) | A portal: 6 then "Show all (16)"; the rail scrolls inside itself and stays sticky. Phone A: full screen, virtualised. B: "Earlier (n)" at the top of the stream, last 7 shown. C: all, full column |
| Bounced, not yet resent | F2. The error icon on Delivery and on A's History row |
| Many downloads | Each is its own row, marked Original or Copy. No count is ever shown (Basel, 2026-12-13). With Q3's alternative, these rows disappear (§8) |
| Former member | "Former member" on their entries and notes. Their notes can't be edited by anyone |
| Two people adding notes at once | Each POST is independent; the list refetches after each save. No conflict state |
| Someone else edits or deletes a note you're reading | It updates at the next refetch (focus or after your own save). No live sync in v1 |
| Payment request (300) | Its own events (payments link to the receipt). No write-off entries |
| Credit note (330) | Issued, sends, shares, downloads. Notes work the same |
| Cancelled document | History ends with "Cancelled". Notes still work (the record is kept 7 years) |
| Signed-out portal (local mode) | Notes and history work over IndexedDB (memory store); every entry is "you", so no names show. Notes go into the data download and come back on restore (MUT-1599 AC6) |
| Malafat firm documents | Same UI (Shape: out of scope only for Malafat's own UI) |
| Second device | Server state; a refetch on focus |
| Share link, PDF, email, SMS, zip, uniform file | Notes never appear. This is guaranteed structurally by MUT-1599 AC4, and the UI has nothing to toggle |

---

## 4. State inventory

| Element | States |
|---|---|
| Delivery fact (link) | Sent · {when} · {to} / Sent · {when} (accountant) / Shared · {when} / Not sent / [error] Bounced; always enabled (history reads from cache offline) |
| History row (A) | closed with count · open (portal) · has-problem (error icon) · loading (skeleton) · offline-not-loaded (line + Retry) |
| History list | loading · loaded (1 entry … n) · truncated + Show all · failed (line + Retry) · offline cached |
| History screen (phone A) | loaded · loading · failed · offline cached; back returns to the document at the same scroll position |
| Stream (B) | as History list + "Earlier (n)" collapsed / expanded; note field closed / open |
| Switch (C) | Document selected · History selected (with / without notes badge); the choice is remembered per session (portal `sessionStorage` in try/catch, phone in memory), never per document |
| Notes group | empty (one "Add an internal note" row) · with notes + "Add a note" row · field open · field open with counter · over limit · saving (Save busy, label kept) · failed (line under the field) · offline (Save disabled) · loading |
| Note row | someone else's (bare) · own (overflow) · menu open · editing · edited ("· edited") · former member's · just added (row flash) · deleted (gone, toast with Undo) |
| Composer sheet (phone A, C) | open · keyboard up · dismissed by swipe or scrim (draft kept) · saving · failed |
| Toast | Note deleted · Undo (6 s, drain bar) / Sent (shipped) |

---

## 5. Copy deck (minimal)

Rows marked *(shipped)* already exist; the rest are new keys under `hosted.issue.history.*` and `hosted.issue.notes.*` (phone: `issuedHistory*`, `issuedNote*`).

| Key | en | ar | he (draft) |
|---|---|---|---|
| history.title | History | السجل | היסטוריה |
| history.showAll | Show all ({n}) | عرض الكل ({n}) | הצגת הכול ({n}) |
| history.earlier (B) | Earlier ({n}) | الأقدم ({n}) | קודמים ({n}) |
| history.failed | History didn't load. | لم يُحمَّل السجل. | ההיסטוריה לא נטענה. |
| (shipped) Retry | Retry | إعادة المحاولة | ניסיון חוזר |
| day.today / yesterday | Today / Yesterday | اليوم / أمس | היום / אתמול |
| ev.issued | Issued | صدر | הופק |
| ev.sent | Sent to {to} | أُرسل إلى {to} | נשלח אל {to} |
| ev.sentEmail (accountant) | Sent by email | أُرسل بالبريد | נשלח בדוא״ל |
| ev.sentSms (accountant) | Sent by text message | أُرسل برسالة نصية | נשלח בהודעת SMS |
| ev.sendFailed | Not sent · {to} | لم يُرسَل · {to} | לא נשלח · {to} |
| ev.sendFailedNoTo | Not sent | لم يُرسَل | לא נשלח |
| ev.bounced | Bounced · {to} | ارتدّ · {to} | חזר · {to} |
| ev.bouncedNoTo | Email bounced | ارتدّ البريد | הדוא״ל חזר |
| ev.shared | Shared | تمّت المشاركة | שותף |
| ev.downloaded | Downloaded | نُزّل | הורד |
| ev.payment | Payment {amount} | دفعة {amount} | תשלום {amount} |
| ev.paymentVia | Payment {amount} · {document} | دفعة {amount} · {document} | תשלום {amount} · {document} |
| ev.paymentReversed | Payment reversed {amount} | أُلغيت دفعة {amount} | תשלום בוטל {amount} |
| ev.writtenOff | Written off {amount} | شُطب {amount} | נמחק {amount} |
| ev.writeOffUndone | Write-off undone {amount} | تراجع عن الشطب {amount} | ביטול המחיקה {amount} |
| ev.writeOffUndoneByPayment | Write-off undone {amount} · by a payment | تراجع عن الشطب {amount} · بدفعة | ביטול המחיקה {amount} · בתשלום |
| ev.credited | Credit note {number} · {amount} | إشعار دائن {number} · {amount} | חשבונית זיכוי {number} · {amount} |
| ev.cancelled | Cancelled | أُلغي | בוטל |
| mark.original | Original | الأصل | מקור |
| mark.copy | Copy | نسخة | העתק |
| actor.former | Former member | عضو سابق | חבר/ת צוות לשעבר |
| notes.title | Internal notes | ملاحظات داخلية | הערות פנימיות |
| notes.addFirst | Add an internal note | إضافة ملاحظة داخلية | הוספת הערה פנימית |
| notes.add | Add a note | إضافة ملاحظة | הוספת הערה |
| notes.field (label, sheet title) | Internal note | ملاحظة داخلية | הערה פנימית |
| actor.you (history and notes) | You | أنت | את/ה |
| notes.edited | edited | عُدّلت | נערכה |
| notes.actions (VoiceOver) | Note actions | إجراءات الملاحظة | פעולות להערה |
| (shipped) Edit / Delete / Save / Cancel | Edit / Delete / Save / Cancel | تعديل / حذف / حفظ / إلغاء | עריכה / מחיקה / שמירה / ביטול |
| notes.deleted | Note deleted | حُذفت الملاحظة | ההערה נמחקה |
| (shipped) Undo | Undo | تراجع | ביטול |
| notes.failed | Not saved. Try again. | لم تُحفظ. حاول مرة أخرى. | לא נשמר. אפשר לנסות שוב. |
| notes.left | {n} left | باقي {n} | נשארו {n} |
| notes.over | {n} too many | زيادة {n} | {n} תווים מעבר |
| B: facts.history value | {n} notes › / 1 note › | {n} ملاحظات › / ملاحظة واحدة › | {n} הערות › / הערה אחת › |
| C: tab.document / tab.history | Document / History | المستند / السجل | מסמך / היסטוריה |

Formats: meta "Lina · 9 Dec 18:05 · edited" / «لينا · 9 كانون الأول 18:05 · عُدّلت». Plurals go through ICU (`{n, plural, …}`; Arabic needs the six forms, as `overdueMany/Few` do). Addresses and phone numbers sit in `<bdi dir="ltr">`. Names and note bodies get `dir="auto"`. Nothing on these screens explains what a copy, a bounce or an internal note is.

---

## 6. Decisions

| # | Decision | Principle | Research / precedent |
|---|---|---|---|
| D1 | The Delivery fact is the way into the history on every surface | Starts where they already are (1): "did you send it?" begins at Delivery | Morning's send log sits behind the document's delivery action |
| D2 | No actions on history rows; Send again stays the bar's main button | Fewest decisions (3); one place for actions (MUT-1584 D1) | Xero's duplicated actions are the trap |
| D3 | ~~The person shows only when it isn't you~~ **Overridden by Basel 2026-12-13: your own entries read "You" (`isSelf`, MUT-1598 AC2); see §13 R2** | Calm (5) / Says only what's needed (8): on a one-person profile every row would read "Rana" | QuickBooks shows the user on every audit row; that list is an audit screen, not a page people read daily |
| D4 | Only BOUNCED and SEND_FAILED get an icon and colour | Memory: status only when wrong | Morning alerts on failure only |
| D5 | Notes are called **Internal notes** everywhere and never share a name with the printed «ملاحظات» | Trust: the one failure that matters is a leak (Shape risk 1) | QuickBooks message vs memo confusion (research avoid 3) |
| D6 | No "visible to customer" option, no explanation line | Nothing to set up (2); no explainer hints (memory) | iCount's internal log is internal by construction; Zoho's per-comment flag is the risk |
| D7 | Your own note has an overflow menu; others' notes have nothing | Rows bare (memory: no clutter); Agency | Zoho: comments editable, history not |
| D8 | Delete is undone, not confirmed | Fewest decisions (3) | DESIGN.md toasts with drain bar (MUT-665) |
| D9 | Counter appears only near the limit; never cut pasted text | Calm (5); Agency | — |
| D10 | History newest first (A, C); grouped by day; 24-hour times at the row's end | Wayfinding; times rule (memory) | Xero, Zoho |
| D11 | Notes oldest first (a conversation reads down) | Familiarity | Every comment thread |
| D12 | Downloads and shares carry Original / Copy, no counts | Basel 2026-12-13; makes the copy rule visible | Morning's original/copy column |
| D13 | The PDF preview opening never adds a history entry (it is the uncounted view copy, MUT-1584 §11a) | Honest log | ADR-261 |
| D14 | Notes on the phone in A/C open in a sheet; in place on the portal | Spatial consistency (apple-design): the sheet rises from the row at the bottom of the thumb zone; the portal has room in place | DESIGN.md: drawer-first, no pages for adding |

---

## 7. The three alternatives (wireframes.html)

| | **A — Quiet sections** (recommended) | B — One stream | C — Document \| History |
|---|---|---|---|
| Thesis | Internal notes sit under the facts as a short bare list; History is one closed row with its count that opens in place (phone: its own screen) | History and notes are one conversation under the PDF, oldest to newest, note field at the end | A switch above the PDF: Document or History; History holds notes pinned on top, then events by day |
| Best at | Notes are read before acting; nothing to read until asked; rows bare; mirrors the server (two things, two places) | The story in order; one place for the accountant | A long history gets the full column; the picked page is untouched until switched |
| Costs | History one tap away; in the 320 px rail a long open history scrolls inside the rail | Notes below the paper are easily missed; two row kinds mixed; page grows with every entry | Hidden tab (eased by the notes badge); switching hides the PDF; one more control on every document |
| Fits Basel's rules | Groups content, keeps rows bare (no-clutter memory) | Least grouped | Grouped, tabs (he picked tabs for MUT-1360) |
| Learns from | iCount internal log; Morning send log; Settings rows | Xero History & Notes; Zoho Comments & History | Daftra Activity Log tab; QuickBooks Activity |
| Build cost | Low: RowGroup, a disclosure, a phone screen | Medium: a merged, sorted stream, scroll-into-view analytics | Medium: segmented control on both surfaces, remembered choice |

**Recommendation: A.** The jobs are "answer the call" (one tap from Delivery) and "the note is there next time anyone opens it". A puts notes where they are seen before anyone acts. It also keeps the bounce problem visible on a closed row and adds no control to the page Basel picked. C is the close second if he would rather keep the rail exactly as it is.

---

## 8. Effect of the pending answers (Q1–Q3)

| Question | Recommended (built) | Alternative's effect on the screens |
|---|---|---|
| Q1 Who sees notes | Accountant reads and writes | Team only: for an accountant the Internal notes group is **absent** (not empty). Nothing else changes. MUT-1599 drops the accountant allow-list (Build could go Sonnet) |
| Q2 Editing | Author edits / deletes own; "edited" | Permanent: no overflow menu on any note, no "edited", no Undo toast. MUT-1599 drops PATCH and DELETE |
| Q3 Downloads in history | Shown with Original / Copy | Hidden: the history loses Downloaded and Shared rows (Sent stays, with its mark). A shorter list; "was this printed before?" no longer answerable |

---

## 9. Challenges to the Shape (for the planner)

1. **Undo for delete needs a restore route.** MUT-1599 soft-deletes but has no restore. Add `POST …/notes/{noteId}/restore` (author only, within the document's life) to AC2, or decide on a client-held delete. Recommended: the route.
2. **Print vs download.** The event kinds have DOWNLOADED only, while the portal's Print goes through the copy endpoint. If Basel wants "Printed" to read differently from "Downloaded", MUT-1598 needs `via: DOWNLOAD | PRINT` on the copy row. Recommended: not in v1, so both read "Downloaded · Copy". Flag it to Basel with Q3.
3. **Names on your own entries.** The epic says "with time and user". D3 hides your own name to keep a one-person profile calm; the user is still there for everyone else and for VoiceOver. If Basel reads AC literally, showing "You" is a one-line change.
4. **SEND_FAILED wording.** The shipped list uses «لم يُرسَل» for "Not sent" (nothing went out). A failed attempt reads the same in the history. Kept for consistency, and the error icon tells the two apart.
5. **History count in A.** The count is of entries, which grows with downloads. If Q3 goes "hide downloads", the count drops with it. No change needed.
6. **Analytics `from`.** Shape lists `from: page|panel`. Add `via: delivery|row|tab|link` so we learn whether the Delivery link (D1) is the entry people use. It's a small, safe change in MUT-1598 AC7.
7. **Phone A pushes a screen.** It's a new route on the phone (`/documents/issued/:id/history`), so Back works and the screen is deep-linkable for QA. Say so in the phone ticket.

---

## 10. Accessibility and motion (applies to the picked alternative; details refined after the pick)

- **Reading order** (extends MUT-1584 §11d): title → status → facts (Delivery link) → Internal notes (heading, list, Add) → History row → PDF → bar. In B, the stream follows the PDF. In C, the switch comes before the PDF and the History panel is its `tabpanel`.
- Each history row is one VoiceOver element: "Bounced, rami@galil-buld.co.il, 2 December, 09:16, by you". Day headers are headings. A note reads "Lina, 9 December 18:05, edited: Don't issue…", and the overflow is labelled "Note actions".
- Targets are 44 pt and above: rows, overflow, Show all. At AX sizes on the phone, the time moves under the text rather than beside it.
- Motion: A's disclosure uses `--duration-toggle` with the spring, height and opacity, and becomes a 150 ms fade under reduced motion. The phone sheet uses MMotion.sheetOpen/Close, rising from the row. A new note gets the row flash. Haptic: a light impact on note saved and on undo. Both go to the moments pass, which decides.

## 11. Memory-rule check

| Rule | How it's met |
|---|---|
| No clutter / group, keep rows bare | Notes and history are grouped; rows carry no chips; actions only on your own notes, behind one icon |
| Status only when wrong | Error icon only on bounced or failed sends (and on A's closed History row while that holds) |
| Minimal copy / no explainer hints | No placeholders, no "only your team sees this", no explanation of copies |
| Icons only from our set | Used from the set: `error`, `overflow`, `add`, `expand`, `collapse`, `chevron`, `back`, `offline`, `close`. No new icon needed. A note icon is deliberately not used |
| 24-hour, Levantine months | All times `HH:mm`; Arabic dates via `getLocale` |
| Desktop and phone | Portal page, list panel and phone at 390 × 844 in every alternative |
| Arabic common words | السجل، ملاحظات داخلية، نُزّل، ارتدّ، شُطب، تراجع عن الشطب, all already in the app |
| زبون vs عميل | Customer fact «الزبون»; no عميل on these screens |

## 12. Placeholders for the moments pass

- `[D? still: doc issued]`: the existing just-issued art, unchanged.
- No new art. Icons are labelled placeholders from the existing set. Candidate moments for the moments-designer: note saved (row flash + light haptic), delete-undo, A's disclosure spring, phone sheet rise.

---

## 13. Refinement of A after the pick (ux-architect, 2026-12-13)

Basel picked **A, Quiet sections** and notes rule **A** (everyone who opens the document reads and adds notes; only the author edits or deletes; downloads and prints show Original or Copy). Q1–Q3 therefore stay as built; §8's alternatives are void. Changes from what he saw in the wireframes:

| # | Refinement | Why | Changed from the wireframe? |
|---|---|---|---|
| R1 | Layout A only: B and C rows in §1, §3, §4 and §5 (`history.earlier`, B facts value, C tabs) are dropped from the build | Picked | Removes |
| R2 | **"You" on your own entries.** Every history entry with an actor gets the muted person line: «أنت» / You / «את/ה» when `isSelf`, the name otherwise, "Former member" when `name === null`, no line when `actor === null` (system, Malafat). Notes use the same `actor.you` key in their meta ("You · Today 14:30"). VoiceOver reads "…, by you" / "…, by Sami" | Basel 2026-12-13 overrides D3 | **Yes**: the wireframe hid your own name |
| R3 | **Phone: History pushes its own screen** (`/documents/issued/:id/history`), as wireframe A drew it. The inbox label "History row opens in place" holds on the portal (rail and panel) and on the iPad detail pane; the phone pushes because an open history of 16+ entries would push the PDF a screen away, and Back / edge-swipe is the phone's way out (Wayfinding) | Familiarity: iOS Settings rows that push | No (as drawn); named here because the label reads otherwise |
| R4 | The History row: `History` at the start, the count at the end in `--muted`, tabular figures, then `[icon: expand]`/`[icon: collapse]` on the portal, `[icon: chevron]` (mirrored in RTL) on the phone. While the last send is bounced or failed, `[icon: error]` sits before the count in error ink; nothing else on the row is coloured | Status only when wrong | No |
| R5 | Delivery fact → History: on the portal it opens the row in place **and** scrolls the rail so the History row's top sits at the rail's top (only if the first entry would otherwise be below the fold); on the phone it pushes the History screen. `document_history_opened` gets `via: delivery|row` (ux §9 challenge 6; the contract field is MUT-1598's, add it in the portal ticket's analytics change if 1598 shipped without it) | Starts where they already are; Hint toward the outcome | Adds `via` |
| R6 | **Show all (n)** (portal, after 6 entries) reveals the rest in place; focus moves to the first revealed entry; the button goes away (no "Show fewer": closing the History row does that) | Fewest decisions; Wayfinding | Removes "Show fewer" |
| R7 | Notes are always visible under the facts (never collapsed). With no notes the group is one row, "Add an internal note". The notes group comes **before** the History row in reading order | Notes are read before acting (A's thesis) | No |
| R8 | Portal composer keys: Enter = new line, **Ctrl/⌘+Enter = Save**, Escape = close and **keep the draft** for the page's life (reopening restores it). Cancel discards the draft. Same on the phone sheet: swipe-down or scrim keeps the draft, Cancel discards | Survives interruptions; Agency | Escape behaviour is new |
| R9 | Save responds on press (pressed state); the busy indicator appears only if the request runs past 300 ms, so a quick save never flickers. The field stays editable-looking but read-only while saving | Response | Adds the 300 ms rule |
| R10 | A deleted note collapses out of the list (height + opacity); Undo puts it back **in the same place** (oldest-first order is by `createdAt`, so the restored row lands where it was) and flashes it | Spatial consistency; Undo, not confirm | No |
| R11 | When Send again succeeds while History is open, the new top entry appears with the row flash; nothing else in the open list moves except the push-down by one row. When History is closed, only the count changes (no animation on the number) | Nothing moves while a person reads | No |
| R12 | At AX text sizes (phone) and under 360 px, an entry's time drops under the text, beside the person ("You · 09:16") | Accessibility | No |
| R13 | Addresses and phone numbers in `<bdi dir="ltr">` (Flutter: `TextDirection.ltr` span); times `HH:mm` in tabular figures; note bodies `dir="auto"` | Arabic first | No |

## 14. `/apple-design` pass on A

| # | Finding | Principle | What changed |
|---|---|---|---|
| AD1 | The portal disclosure must be interruptible: clicking the row again mid-open reverses from where it is | Interruptibility (§3) | Build it as a `grid-template-rows: 0fr → 1fr` + opacity transition on `--duration-toggle` / `--ease-spring` (CSS transitions reverse from the current value), never a JS height tween that finishes first. The `expand`→`collapse` icon swaps on the same frame the motion starts |
| AD2 | Feedback on press, not on release, for the History row, Add a note, Save and the overflow button | Response (§1) | Uses the shipped `:active` row/press styles; no new style |
| AD3 | The phone composer sheet must come from the row and go back to it | Spatial consistency (§7) | `MMotion.sheetOpen`/`sheetClose` springs, drag-to-dismiss tracks the finger 1:1 and hands its velocity to the close spring (the shipped sheet does this; the builder uses it, not a custom route) |
| AD4 | The phone History screen is a standard push: the edge-swipe back is interactive and can be abandoned halfway | Direct manipulation; Interruptibility | Uses the app's router push (no custom transition); scroll position of the document page restored on return |
| AD5 | Haptic, visual and screen-reader announcement on **the same frame** for a saved note: the frame the new row appears, not the frame Save is tapped (a failed save must not have buzzed "success" first) | Multimodal harmony (§13) | §15 M1 fires on the server's 201, with the row |
| AD6 | Too much feedback would make the page loud: no haptics on opening History, on Show all, on the count, on reading a bounced row | Utility (§13); Calm | §15 lists what gets nothing |
| AD7 | Reduced motion: disclosure = 150 ms opacity fade, no height animation (snap); row collapse on delete = fade; row flash stays (it is a colour, not a movement) but holds its end state shorter; the sheet = fade (Flutter `MediaQuery.disableAnimations`) | Reduced motion (§14) | Explicit per element |
| AD8 | Undo for delete instead of a confirm dialog, drain bar on the 6 s toast | Agency: forgiveness, confirm only for irreversible | Confirmed; restore route is in MUT-1599 |
| AD9 | The note field's counter appears with 200 left in `--muted`, past the limit in error ink, and the field gets `aria-invalid`; validation is inline, never on submit | Feedback kinds: validate inline | No change |
| AD10 | Wayfinding on the phone History screen: title "History" «السجل», the document number as the large-title's subtitle so the person knows which document's history this is | Wayfinding (Where am I?) | **Adds** the document number under the title (it is data, not copy) |
| AD11 | Typography: day headers `--text-label` `--muted`, weight 600, no uppercase transforms (Arabic has none; English matches); the entry text `--text-body`; person line `--text-label` `--muted` | Typography hierarchy by weight + size | No new tokens |
| AD12 | Dark mode: the error ink on the History row and bounced entries uses the `--danger` text token checked for AA on `--bg` and `--surface-2` (rail ground) in both themes | Craft | Builder adds the pair to the contrast test if missing |

## 15. Moments (moments-designer, 2026-12-13)

Went through every state in §4. Almost everything here is reading; calm is the default. A moment earns feedback only when it is a commit, a first time, a visible wait or a real problem.

| # | Moment | Kind | What it gets | Portal | Phone |
|---|---|---|---|---|---|
| M1 | **Note saved** (commit) | row flash + haptic + announcement | The new note appears at the list's end with the shipped row flash. No toast (DESIGN.md). Screen reader: the shipped "Saved" in a polite live region | `.row-flash` (`useSavedFlashRows` pattern) | Sheet closes back to the row (sheetClose); on the frame the row appears: `HapticFeedback.lightImpact()` (the app's save convention, `capture_save.dart`) + `SemanticsService.sendAnnouncement` |
| M2 | **Note edited** (commit) | row flash + haptic | The row's text updates in place with the row flash; meta gains "· edited" | `.row-flash` | `lightImpact` on the frame the row updates |
| M3 | **Note save failed** (real problem) | inline error + haptic | Error line under the field with `[icon: error]`, `role="alert"`; text kept | — | `HapticFeedback.mediumImpact()` on the frame the error line appears (the app's error convention); silent mode: haptics are system-gated, nothing extra |
| M4 | **Note deleted** (commit, undoable) | collapse + toast | Row collapses (`--duration-toggle`), toast "Note deleted · Undo" with the drain bar (6 s) | Shipped toast + drain | Shipped undo snackbar; **no haptic** (the toast is the feedback; a delete buzz plus an undo buzz is noise) |
| M5 | **Undo** (commit) | row returns + haptic | Row reappears in its old place with the row flash | `.row-flash` | `HapticFeedback.selectionClick()` on the frame the row is back |
| M6 | History opened | none beyond the disclosure / push | AD1 / AD4 | — | — |
| M7 | Bounced / failed send visible (real problem) | icon + ink only | `[icon: error]` on the entry and on the closed History row (R4). **No motion, no haptic**: the person is reading | — | — |
| M8 | Send again succeeds | shipped | The shipped Delivery tint flash and "Sent" toast; R11 for the open list. Nothing new | — | shipped haptic of the send flow, unchanged |
| M9 | Just issued (first time) | shipped | The shipped issued moment line and `[D? still: doc issued]` art stay as they are; History shows one entry; notes one row. No new art | — | — |
| M10 | Loading | skeleton | Skeleton lines of real height (F9), no shimmer beyond the shipped skeleton | — | — |
| M11 | Offline | shipped | Shell offline state / offline bar; Save disabled; no extra moment | — | — |

**Reduced motion:** M1, M2, M5 keep the flash (colour) with no movement; M4 collapse becomes a fade; disclosure and sheet as AD7. **Haptics** never fire under reduced motion differently (they are not motion), and never on the portal. **Sound:** none. MTB3A has no sound anywhere (no audio player or `SystemSound` in the phone app), and Basel asked for none.

**Claude Design: nothing for this epic.** Every visual here is an existing token, the shipped row flash, the shipped toast, or an existing icon from our set (`error`, `overflow`, `add`, `expand`, `collapse`, `chevron`, `back`, `offline`, `close`, `edit`, `delete`; all present in `assets/icons/source/`). There is no empty state (history always has "Issued"; notes have their add row), no store or landing surface, and no new scene or motion spec (the disclosure and sheet are tokens, not a choreographed motion). The brief folder `~/Work/tools/epic-ops/state/claude-design/MUT-1586-document-history/README.md` records this; no `design` inbox item.

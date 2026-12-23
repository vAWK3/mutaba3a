# MUT-1371 Receipts and documents library follow-ups: UX (epic-ops ux-architect, 2026-12-23)

**Picked: A, "In place"** (Basel, 2026-12-23, at the epic board). This document is the refined A; B and C are kept
short under "Not chosen". Wireframes: `wireframes.html` in this folder (A only; ar / en / he, light / dark, full /
reduced motion; desktop portal 1280 wide beside the phone at 393 × 852).

Inputs: `shape.md`, `research.md`, the portal code on `mac-main` (`ReceiptReview.tsx`, `ReceiptsGallery.tsx`,
`ReceiptSelectionBar.tsx`, `receiptSelection.ts`, `DownloadPeriodRow.tsx`, `PeriodDownloads.tsx`, `ShareLinkView.tsx`),
the phone (`receipt_delete.dart`, period download strings in `app_*.arb`), `server/src/routes/documents-zip-job.ts`,
`DESIGN.md`, MColors, the Mutaba3a memory rules (Arabic first, minimal copy, no explainer hints, icons only from our set).

Still open with Basel (designed around, not blocking): **replace vs both** for the portal receipts zip (drawn as
replace; "both" adds one `الإيصالات (zip)` button to the same row and nothing else), and **the phone's confirm**
(the phone is shown as it is).

---

## 0. What the refinement changed from what Basel saw

1. **Bulk Delete only for explicit picks.** With "Select all matching" on, Delete is off and the bar says
   `حدّد مستندات بعينها للحذف` beside it (planner: no 200-cap delete endpoint). New state `All matching: Delete off`.
2. **Phone notification only in the foreground.** A local notification appears only when the app sees the job ready
   while the person is on another screen of the app. No background fetch, no push. On the period screen the row
   just turns Ready. Back from the background: the poll resumes and the row shows Ready (within 15 min) or is back to
   normal. The lock-screen frame Basel saw is replaced by an in-app banner frame and a "back from background" frame.
3. **A second delete inside the Undo window** sends the first DELETE at once and the toast shows the latest
   (phone parity), instead of stacking.
4. **Focus after a delete** lands on the next file's heading; Undo returns focus to the restored file's Delete.
5. **Motion direction fixed:** the deleted file leaves toward Next and Undo brings it back the same way; bulk cards
   collapse in place and grow back in place. Reduced motion: cross-fade; the drain bar and the moving progress
   stripe are hidden (static "Preparing…" text). A Motion toggle in the wireframes shows both.
6. **Progress line craft:** the number is tabular (no jitter), the bar never moves backward, and the bar is
   indeterminate only before the first batch.
7. **Refusal line on glass:** the refusal text in the selection bar is semibold error ink for legibility over the
   glass bar; with reduced transparency the bar is solid.
8. **Haptic once:** the phone's ready haptic fires once, either with the in-app notification or with the row turning
   Ready on screen, never both.
9. **Copy fixes:** `جارٍ التحضير…` everywhere (the owner row's `جارٍ التجهيز…` key retires); Hebrew failed line
   `הכנת הקובץ נכשלה.`; portal toast `حُذف المستند`.
10. **"Both" marker** on the owner row (wireframe note only) so Basel sees what "both" would add.
11. Placeholders P8–P11 (B and C only) are dropped; the final list is in §7.

---

## 1. Information architecture

| Object | ar | en | he | Where |
|---|---|---|---|---|
| A file in the library | مستند (portal), إيصال (phone) | document / receipt | מסמך / קבלה | Portal: Expenses › المستندات (tabs للمراجعة · مُدرجة · الكل). Phone: Receipts |
| Review page | مراجعة المستند | Review document | בדיקת מסמך | `/p/:id/receipts/:receiptId` |
| Documents zip | المستندات (zip) | Documents (zip) | מסמכים (zip) | Sharing › تحميل فترة (owner), client book › تحميل (accountant), share-link page, phone › تحميل فترة |
| Selection | المستندات المحدّدة | Selected documents | מסמכים שנבחרו | existing floating bar |

No new nav item, section or noun. Everything lives in parts that exist today.

**Entry points.** Delete one: review page header tools (portal, new); phone viewer (as today). Delete several: the
selection bar on the To review tab, explicit picks only (new). Documents zip: the owner row, the client book panel,
the share-link page (stream only), the phone period screen. Ready zip: the row itself; on the phone also an in-app
notification when elsewhere in the app. Refused zip: the gallery reopens with the selection kept.

**Links.** Review page → next To-review file after a delete → empty To review after the last. Filed receipts are never
deleted from the gallery (managed from their expense), so bulk Delete is To review only and a selection never mixes.

---

## 2. Journey

- **Owner at the desk, end of month (portal).** To review 23. Files one, Next. A WhatsApp screenshot: Delete; the
  page moves to the next file; `حُذف المستند · تراجع` drains over 6 s. Later in the gallery: ticks the blurred photo,
  the menu and a duplicate, Delete, one toast `حُذفت 3 مستندات · تراجع`. The hundredth time: Delete is where Move and
  Link to… already are.
- **Hand-off around the 10th (portal).** Sharing › تحميل فترة, تشرين الثاني 2026, المستندات (zip): the estimate says 46
  receipts · 12 issued documents · about 84 MB; Download; the browser saves it. **A half-year:** Download turns the row
  into `جارٍ التحضير… 120 من 480`. They answer email; back on Sharing (or after a reload) the row shows where it is,
  then `جاهز` · Download. Back more than 15 minutes after it was ready: the row is normal again and Download prepares
  a fresh zip with what the period holds now.
- **Accountant (client book).** Same row in the client's panel; their own job. **Share-link visitor:** the Documents
  zip by direct stream only; a very big period says it's too large (existing line).
- **Phone.** Period screen, big period, Download → Preparing… n of N. They go to Customers; the app sees it ready and
  shows `ملف كانون الثاني–حزيران 2026 جاهز`; tap → the period screen, row Ready → Share → WhatsApp. If they had put the
  app in the background instead, there is no notification; opening the app again shows the row Ready (or normal).
  Second device: same person, months and language find the same job on portal and phone.
- **Trimmer (portal).** 180 selected, Download, the stream refuses (over 500 MB), the page comes back with the 180
  still selected and `أكبر من 500 ميغابايت. حدّد أقل.`; they untick a few big PDFs; Download turns back on.

---

## 3. Flows

### F1 Delete one To-review file (portal review page)
1. Header tools: Move to profile… · Link to… · **Delete** (danger text button, last). Shown when the profile takes
   writes; never on a Filed file; offered while Reading….
2. Press → the file leaves at once toward Next; the next To-review file arrives; the tab count drops; toast
   `حُذف المستند` · `تراجع` with the 6 s drain; focus on the new file's heading; polite announcement.
3. Undo → the file comes back the same way, the page returns to it, focus on its Delete.
4. Window closes → `DELETE` (delayed, ADR-461). Tab closed or navigated away inside the window → `fetch(…, {keepalive:true})`.
5. A second Delete inside the window → the first DELETE is sent at once; the toast shows the new one.
6. Edges: last file → To review empty state with Back; DELETE fails → the file returns to To review, error toast
   `تعذّر الحذف. عاد إلى للمراجعة.`; filed meanwhile (409) → shown as Filed, toast `لم يُحذف. أُدرج في مصروف.`;
   read-only → no Delete (lock note exists).
7. Phone: as today (MUT-1327): menu Delete → confirm `حذف هذا الإيصال؟` → snackbar `حُذف الإيصال · تراجع` 5 s.

### F2 Delete several (portal gallery, To review tab)
1. Select (click, Shift-range, Select on touch). Bar: `{n} محدّد` · **Delete** · Download zip · Clear.
2. Delete → the cards collapse in place, count drops, selection clears, one toast `حُذفت 3 مستندات · تراجع`. Undo:
   cards grow back in place and are re-selected.
3. Window closes → one DELETE per file (planner may batch). Failures come back: `{n} لم تُحذف. عادت إلى للمراجعة.`
4. **Select all matching on** → Delete off (`disabled`), with `حدّد مستندات بعينها للحذف` beside it (also its
   accessible description). Unpicking any card leaves all-matching (existing reducer) and Delete comes back on.
5. Filed and All tabs → no Delete in the bar.
6. List re-polls inside the window (MUT-934) → the deleted cards stay hidden; Undo re-inserts from the kept rows.

### F3 Documents zip, small period
1. Row: Excel report · **المستندات (zip)** [· Detailed VAT report where offered]. Replace drawn; "both" would add
   `الإيصالات (zip)` here.
2. Press → ticket → estimate `المستندات لـتشرين الثاني 2026: 46 إيصالًا · 12 مستندًا صادرًا · نحو 84 ميغابايت` · Cancel ·
   Download (owner); beside the button in the client book and share-link rows (as today).
3. Download → browser download, `بدأ التحميل.`
4. Edges: no documents → `لا توجد مستندات في هذه الفترة`, button off; share-link too large → existing line; rate
   limited / unreachable → existing lines.

### F4 Documents zip, big period (ticket `background: true`; owner and client book, never the share link)
1. Download → `POST /v1/period-downloads/documents-job`.
2. `جارٍ التحضير…` with an indeterminate line until the first batch; then `جارٍ التحضير… 120 من 480` with a
   determinate line (issued documents). Poll `GET` every 3 s for a minute, then every 10 s.
3. Leave / reload / second device: `{months, lang, startedAt}` per profile in localStorage (try/catch); on return `GET`
   finds the same job.
4. Ready: `جاهز` + the estimate + Download. Download asks `GET` again for a fresh 15-minute link, then the browser
   download, `بدأ التحميل.` No toast (calm); polite announcement.
5. Ready job older than 15 minutes: `GET` answers nothing; the row is back to normal; Download prepares a fresh one.
   No expiry date is ever shown.
6. Failed (server) or client cap reached (`max(30 min, 2 × the ticket's estimated seconds)` from `startedAt`) →
   `تعذّر تحضير الملف.` + `حاول مجددًا` (new POST).
7. `GET` unreachable → `يحتاج إلى اتصال.` under the progress, backoff; still under the same cap.
8. **Phone:** same row states. Poll only while the app is in the foreground. Job seen ready while on another screen →
   one local notification (title only) + haptic; tap → the period screen. On the period screen → the row turns Ready +
   haptic, no notification. Backgrounded → nothing; on return the poll resumes. Ready → **Share** → share sheet.

### F5 A refused receipts zip keeps the selection (portal)
1. The stream refuses (500 MB, or 200 for an all-matching set the server counts) → page back with `#download-error=…`.
2. Before the gallery renders, the selection (key = tab + filters + sort; `ids` or `allMatching`) is read back from
   sessionStorage (try/catch) if the key matches; the bar rises with it.
3. Bar: `180 مستندًا محدّدًا` + `أكبر من 500 ميغابايت. حدّد أقل.` (or `260 من 200` · `200 مستند على الأكثر في الملف`),
   Download off until the selection changes.
4. Key mismatch → selection dropped, refusal still shown (`noteOnly`, existing). No sessionStorage → today's behaviour.

### F6 Live gallery (MUT-934, no new UI)
Poll while any card is Reading… (4 s, stop when none). A card reading longer than 3 minutes shows the existing
failed / read-by-hand state.

---

## 4. State inventory (final, for the moments-designer and the builders)

| Surface | State | Shows | Placeholder |
|---|---|---|---|
| Portal review page | Default | tools Move · Link to… · Delete; preview; form; Save · Next | |
| | Reading | `جارٍ القراءة…` (existing); Delete available | |
| | Just deleted | next file; toast + drain; focus on heading | P1, P12 |
| | Undone | the file back; focus on its Delete | P1 (reverse) |
| | Second delete in window | first DELETE sent; toast shows latest | P12 |
| | Last deleted | To review empty state, Back | P3 |
| | DELETE failed | file back in To review; error toast | |
| | Filed elsewhere (409) | file as Filed; info toast | |
| | Read-only | no Delete; lock note | |
| Portal gallery, To review | Selected n (explicit) | bar: n · Delete · Download zip · Clear | |
| | All matching | Delete off + `حدّد مستندات بعينها للحذف` | |
| | Deleted n | cards collapse; count down; toast + drain | P2, P12 |
| | Undo | cards back, re-selected | P2 (reverse) |
| | Partial failure | failed ones back; toast | |
| Portal gallery, Filed / All | Selected | bar without Delete | |
| Portal gallery after refusal | Size refused | count kept; refusal line; Download off | |
| | Count refused | `n من 200` · cap line; Download off | |
| | Trimmed | Download on | |
| | Key mismatch | refusal line only | |
| Owner row / client book | Idle | Excel report · Documents (zip) [· VAT] | |
| | Minting | button busy | |
| | Estimate (small or big) | estimate · Cancel · Download | |
| | Started | `بدأ التحميل.` | |
| | Preparing, no number | `جارٍ التحضير…` + indeterminate line | P4 |
| | Preparing n of N | + number + determinate line | P4 |
| | Preparing, unreachable | + `يحتاج إلى اتصال.` | |
| | Ready | `جاهز` · estimate · Download | P5 |
| | Ready > 15 min | back to Idle | |
| | Failed / cap reached | `تعذّر تحضير الملف.` · `حاول مجددًا` | |
| | No documents / rate limited / unavailable | existing lines | |
| Share-link page | Idle · estimate · started · too large · no documents | no Preparing | |
| Phone period screen | Idle · estimate · downloading n% · done | existing | |
| | Preparing / n of N | row progress | P7 |
| | Ready (on screen) | `جاهز` · Share; haptic | P7 |
| | Elsewhere in app: notification | banner `ملف {period} جاهز`; haptic | P6 |
| | Back from background | Ready (≤ 15 min) or Idle | |
| | Share sheet | system | |
| | Failed · offline | `تعذّر تحضير الملف.` · `حاول مجددًا`; `يحتاج إلى اتصال.` | |
| Phone viewer (unchanged) | Viewer · confirm · snackbar Undo · refused | as today | |

---

## 5. Copy deck (final)

Existing keys reused where marked. Digits Western; months Levantine.

| Key (proposed) | ar | en | he |
|---|---|---|---|
| common.delete *existing* | حذف | Delete | מחיקה |
| receipts.review.deleted | حُذف المستند | Document deleted | המסמך נמחק |
| receipts.library.deleted (plural) | حُذف مستند واحد · حُذف مستندان · حُذفت {n} مستندات · حُذف {n} مستندًا · حُذف {n} مستند | {n} deleted | נמחק מסמך אחד · נמחקו {n} מסמכים |
| booksCheck.undo *existing* | تراجع | Undo | ביטול פעולה |
| receipts.review.deleteFailed | تعذّر الحذف. عاد إلى للمراجعة. | Couldn't delete. It's back in To review. | המחיקה נכשלה. המסמך חזר לבדיקה. |
| receipts.library.deleteFailedSome (plural) | {n} لم تُحذف. عادت إلى للمراجعة. | {n} not deleted. Back in To review. | {n} לא נמחקו. חזרו לבדיקה. |
| receipts.review.deleteFiled | لم يُحذف. أُدرج في مصروف. | Not deleted. It was filed. | לא נמחק. המסמך נרשם. |
| receipts.library.pickToDelete | حدّد مستندات بعينها للحذف | Pick documents to delete | בחרו מסמכים למחיקה |
| sharing.download.documents | المستندات (zip) | Documents (zip) | מסמכים (zip) |
| sharing.download.documentsEstimate | المستندات لـ{months}: {receipts} · {issued} · نحو {size} | Documents for {months}: {receipts} · {issued} · about {size} | מסמכים לתקופה {months}: {receipts} · {issued} · בערך {size} |
| (plural) receipts | إيصال واحد · إيصالان · {n} إيصالات · {n} إيصالًا · {n} إيصال | {n} receipt(s) | קבלה אחת · {n} קבלות |
| (plural) issued *phone existing* | مستند واحد صادر · مستندان صادران · {n} مستندات صادرة · {n} مستندًا صادرًا | {n} issued document(s) | מסמך מונפק אחד · {n} מסמכים מונפקים |
| preparing (one key, portal + phone) | جارٍ التحضير… | Preparing… | בהכנה… |
| download.progress | {done} من {total} | {done} of {total} | {done} מתוך {total} |
| download.ready | جاهز | Ready | מוכן |
| sharing.download.download *existing* | تحميل | Download | הורדה |
| sharing.download.started *existing* | بدأ التحميل. | Your download has started. | ההורדה החלה. |
| library.zip.failed *existing, he fixed* | تعذّر تحضير الملف. | Couldn't prepare the zip. | הכנת הקובץ נכשלה. |
| library.zip.retry *existing* | حاول مجددًا | Try again | נסו שוב |
| periodDownloadOffline *phone existing* | يحتاج إلى اتصال. | Needs a connection. | נדרש חיבור. |
| phone: periodDownloadShare | مشاركة | Share | שיתוף |
| phone: notification title | ملف {period} جاهز | {period} documents ready | המסמכים של {period} מוכנים |
| library.zip.overSize *existing* | أكبر من 500 ميغابايت. حدّد أقل. | Over 500 MB. Select fewer. | מעל 500MB. בחרו פחות. |
| library.zip.overCount *existing* | 200 مستند على الأكثر في الملف | Up to 200 per zip | עד 200 מסמכים בקובץ |
| library.zip.ofCap | {n} من 200 | {n} of 200 | {n} מתוך 200 |
| *only if Basel picks "both"* sharing.download.receipts *existing* | الإيصالات (zip) | Receipts (zip) | קבלות (zip) |

Retire: `hosted.sharing.download.preparing` = `جارٍ التجهيز…` (use the one Preparing key).

---

## 6. /apple-design pass on A (each finding names its principle)

| # | Finding | Principle | Applied |
|---|---|---|---|
| 1 | Undo, not a confirm, for a slip noticed in the next second; confirm stays for nothing here | Agency (forgiveness) | kept |
| 2 | The file leaves on press (optimistic); no spinner between press and result | Response | kept, stated in F1 |
| 3 | The deleted file must leave toward Next and return the same way on Undo; cards collapse and regrow in place | Spatial consistency | changed (was unspecified) |
| 4 | Undo pressed mid-exit reverses from the current position, not after the exit finishes | Interruptibility | added to P1/P2 brief |
| 5 | Two deletes inside one window stacked two toasts and two undo scopes | Simplicity; Familiarity (phone parity) | changed: first commits, toast shows latest |
| 6 | Focus had nowhere to go after the file vanished | Wayfinding; Flexibility (keyboard, VoiceOver) | changed: heading of next file / Delete on Undo |
| 7 | Delete disabled with no reason under "select all matching" leaves the person stuck | Wayfinding; Feedback (status) | changed: short action line beside it |
| 8 | Preparing shows status, Ready shows completion, failed shows error: all four feedback kinds have a state | Feedback kinds | kept; every Preparing ends (cap) |
| 9 | The progress number jittered in proportional digits; the bar could step back between polls | Craft; Frame-level smoothness | changed: tabular digits, bar never backward |
| 10 | Ready in the row is quiet (no toast); loud only for failure | Purpose; Delight (calm) | kept |
| 11 | Refusal text over the glass selection bar must stay legible | Materials (vibrancy); reduced transparency | changed: semibold error ink; solid bar under reduced transparency |
| 12 | Haptic and visual on the same frame, once per ready | Multimodal (harmony, utility) | changed: haptic with the notification or the row, never both |
| 13 | A notification the phone can't deliver reliably in the background would be a false promise | Responsibility; Purpose | changed: foreground only (planner decision 2) |
| 14 | Reduced motion: cross-fade instead of travel; drain bar and moving stripe hidden | Reduced motion | changed: Motion toggle in the wireframes |
| 15 | Delete sits with Move and Link to…, last, in danger ink: same place, same look as other destructive text actions | Familiarity; Grouping & mapping | kept |

---

## 7. Placeholders (final, for the moments-designer)

| Id | Where | Kind | Notes |
|---|---|---|---|
| P1 | Portal review page: deleted file leaves toward Next, next file arrives; Undo reverses | motion | interruptible from current position; reduced motion = cross-fade |
| P2 | Portal gallery: cards collapse in place on bulk delete, regrow on Undo | motion | same rules as P1 |
| P3 | Portal To review empty state after the last delete | still | reuse an existing Scene if one fits |
| P4 | Download row Preparing line: indeterminate before the first batch, determinate after | motion | never backward; reduced motion = static text, no stripe |
| P5 | Download row Ready moment (portal) | motion | subtle; no toast, no sound |
| P6 | Phone in-app ready notification (foreground only) | still (app icon, existing) + haptic | sound: designer decides (system default likely) |
| P7 | Phone row Preparing → Ready on screen | motion + haptic | haptic only when P6 did not fire |
| P12 | Undo toast drain bar | existing motion | confirm reuse of `drain`; hidden under reduced motion |

Dropped with B and C: P8 (tray icon), P9 (portal ready toast icon), P10 (caps meter), P11 (nothing-read marker).

---

## 8. Not chosen

- **B · A dedicated place:** Delete in the review page's action row, a bar docked under the To review tabs, a
  Downloads tray (Sharing, client book, phone) with a portal-wide ready toast, and "Keep newest 200" on a count
  refusal. Not chosen: a new section and noun for something most months never need.
- **C · Proactive:** a "Nothing read" group with Delete n, preparing a big period as soon as its months are chosen,
  the share sheet straight from the notification, a caps meter while selecting. Not chosen: server work on periods
  nobody downloads, a nudge toward deleting real receipts, and an API change for row sizes.

## 9. Decisions (unchanged from the pick, plus the planner's)

1. Undo, never a confirm, on the portal (Agency; Google Photos, phone ADR-461).
2. Bulk Delete: To review tab, explicit picks only (Simplicity; planner decision 1).
3. After a delete the review page opens the next file (survives interruptions).
4. One toast per batch with the count (calm).
5. Documents zip replaces the receipts zip on the portal (drawn; Basel still to confirm vs both).
6. Small periods never see Preparing; switch only on `background: true`.
7. The row survives leaving, reloading and a second device (Expensify; per-person job).
8. No expiry date; a ready zip quietly returns to normal after 15 minutes (server facts).
9. Every Preparing ends: client cap and a visible failed state.
10. Share-link page streams only.
11. Refusal keeps the selection; Download re-enables when the selection changes.
12. Phone delete shown as it is (confirm + Undo); Basel's call whether a phone ticket drops the confirm.
13. Phone ready notification foreground only (planner decision 2).
14. No icons or art drawn; placeholders only.

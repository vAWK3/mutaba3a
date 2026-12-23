# MUT-1371 Receipts and documents library follow-ups: UX (epic-ops ux-architect, 2026-12-23)

Inputs: `shape.md`, `research.md`, the portal code on `mac-main` (`ReceiptReview.tsx`, `ReceiptsGallery.tsx`,
`ReceiptSelectionBar.tsx`, `receiptSelection.ts`, `DownloadPeriodRow.tsx`, `PeriodDownloads.tsx`, `ShareLinkView.tsx`),
the phone code (`receipt_delete.dart`, period download strings in `app_*.arb`), the job route
`server/src/routes/documents-zip-job.ts`, `DESIGN.md`, MColors, and the Mutaba3a memory rules (Arabic first, minimal
copy, no explainer hints, no totals on home, icons only from our set).

Wireframes: `wireframes.html` in this folder. Three whole alternatives (A, B, C), each covering the three moments,
on the desktop portal and the phone at real size (393 × 852), with ar / en / he and light / dark.

**Recommendation: A, "In place".** Reasons are under Decisions.

---

## 1. Information architecture

### Objects and their names

| Object | ar | en | he | Where it lives |
|---|---|---|---|---|
| A file waiting in the library | مستند (portal library), إيصال (phone) | document / receipt | מסמך / קבלה | Portal: Expenses › المستندات, tabs للمراجعة · مُدرجة · الكل. Phone: Receipts |
| The To review tab | للمراجعة | To review | לבדיקה | existing tab |
| The review page | مراجعة المستند | Review document | בדיקת מסמך | `/p/:id/receipts/:receiptId` |
| The Documents zip | المستندات (zip) | Documents (zip) | מסמכים (zip) | Sharing › تحميل فترة (owner), client book › تحميل (accountant), share-link page (visitor), phone › تحميل فترة |
| A prepared (background) zip | no own noun in A and C; B calls the place التحميلات / Downloads / הורדות | | | In the row (A, C) or the Downloads tray (B) |
| The selection | المستندات المحدّدة | Selected documents | מסמכים שנבחרו | existing floating bar |

No new nav item in any alternative. B adds one section (Downloads) inside pages that already exist; it adds nothing
to the shell.

### Entry points

- **Delete one:** the review page of a To-review file (portal, new); the phone receipt viewer (as today, MUT-1327).
- **Delete several:** the gallery's selection bar, **To review tab only** (portal, new). C adds a group on the To review
  tab that offers Delete for files the reader found nothing on.
- **Documents zip:** the owner's Sharing page (DownloadPeriodRow); the accountant's client book (PeriodDownloads);
  the share-link page (PeriodDownloads with the link's mint: stream only, no job); the phone's period download screen.
- **Ready zip:** the row itself (A); the Downloads tray plus a portal toast (B); the row plus a portal toast and the
  tab title (C). Phone, all three: the row, and a local notification.
- **Refused zip:** the stream sends the page back with `#download-error=…`; the gallery reopens with the selection.

### What links to what

- Review page → Next file (after a delete, automatically) → empty To review when it was the last.
- Filed receipts are never deleted from the gallery: they are managed from their expense (Open expense on the review
  page). This is why bulk Delete exists only on the To review tab: a selection there can't hold a Filed receipt, so
  there is no mixed case to explain.
- Period download row → (small) the browser download, or (big) Preparing → Ready → the browser download.
- Phone notification → the period download screen with the ready row (A, B) or straight to the share sheet (C).

---

## 2. Journey

**The owner at the desk, end of the month (portal).** Opens Expenses › المستندات, To review shows 23. Opens the first,
files it, Next. The third is a WhatsApp screenshot: Delete, the page moves to the fourth, a toast says حُذف المستند ·
تراجع for 6 s. Ten minutes later, back in the gallery, they tick the blurred photo, the menu and a duplicate, Delete,
one toast: حُذفت 3 مستندات · تراجع. To review now counts real work only.
*The hundredth time:* Delete is where Move and Link to… already are; nothing new to learn.

**The hand-off around the 10th (portal).** Sharing › تحميل فترة, تشرين الثاني 2026, المستندات (zip): the row says 46
receipts · 12 issued documents · about 84 MB, Download, the browser saves it, attach to email. Same file the phone gives.
*A big one (half a year for the annual report):* Download → the row turns into جارٍ التحضير… 120 من 480. They go
answer email. Coming back to Sharing (or reloading), the row shows where it is, then جاهز · تحميل. If they come back
more than 15 minutes after it was ready, the row is simply back to normal and Download prepares a fresh one with what
the period holds now (no stale file, no date to remember).

**The accountant (portal client book).** Same row in the client's download panel; the job is per person, so the
accountant's own job, not the owner's. **A share-link visitor** gets المستندات (zip) by the direct stream only (the
job is person-or-Malafat only); a very big period there says it's too large and to pick a shorter one (existing line).

**On the phone.** Period download screen, the Documents row as today. Big → the same Preparing… n of N; they lock the
phone; a local notification ملف كانون الثاني–حزيران 2026 جاهز; tap → the row is ready → Share → WhatsApp.
*Second device:* starting on the portal and opening the phone with the same months and language finds the same job
(the server keys it by person, months and language), so the phone shows its progress too.

**The trimmer (portal).** Selected the year's 260 documents… the count cap is known before asking, so that one never
leaves the page. The one that comes back is the size refusal: 180 selected, Download, the stream refuses (over 500 MB)
and the page reloads. The bar returns with the 180 still selected and the line أكبر من 500 ميغابايت. حدّد أقل.;
Download stays off until the selection changes. They untick a few big PDFs, Download.

---

## 3. Flows

### F1 Delete one To-review file (portal, review page)

1. Review page of a To-review file. Header tools: Move to profile… · Link to… · **Delete** (danger text button).
   Shown when the profile takes writes (same rule as the phone's `canOfferReceiptDelete` for To review). Not shown on a
   Filed file.
2. Press Delete → the file leaves at once: the page opens the **next** To-review file (same order as Next), the tab
   count drops, toast `حُذف المستند` · `تراجع` with the drain bar (6 s, `drain`). Focus goes to the new file's heading.
3. Undo → the file comes back in its place and the page returns to it. Toast closes.
4. Window closes → `DELETE` is sent (delayed DELETE, as the phone, ADR-461). A tab closed or navigated away inside the
   window sends it with `fetch(…, { keepalive: true })`.
5. Edges:
   - **Last file** → To review empty state (existing empty To review; Back to the library).
   - **DELETE fails** (offline, 5xx) → the file returns to To review; error toast `تعذّر الحذف. عاد إلى للمراجعة.`
     No retry loop: it is back where it was, which is safe.
   - **Filed meanwhile on another device** → 409 → the file returns as Filed; toast `لم يُحذف. أُدرج في مصروف.`
   - **Read-only profile / billing gate** → no Delete (the page already shows the lock note).
   - **File still Reading…** → Delete is offered (junk is recognised from the thumbnail before the reader finishes).
   - **Keyboard:** Delete reachable by Tab in header order; Undo reachable in the toast (toast holds while focused).
   - **Phone:** unchanged (MUT-1327): menu → confirm dialog `حذف هذا الإيصال؟` → snackbar `حُذف الإيصال · تراجع` (5 s).
     Shown in the wireframes as it is. Note for Basel: the phone asks *and* offers Undo; the portal offers Undo only.
     Bringing the phone to Undo-only is a separate phone ticket if he wants parity the other way.

### F2 Delete several (portal, gallery selection, To review tab)

1. To review tab, select (click / Shift-range / Select on touch). The bar: `{n} محدّد` · Select all n · **Delete** ·
   Download zip · Clear.
2. Delete → the cards leave the grid at once, the tab count drops, the selection clears, one toast `حُذفت 3 مستندات`
   · `تراجع` (drain). Undo puts all of them back in place and **re-selects them**.
3. Window closes → one DELETE per file (or a bulk endpoint, planner's call). Any that fail come back; toast
   `{n} لم تُحذف. عادت إلى للمراجعة.`
4. Edges:
   - **Filed / All tabs** → no Delete in the bar. No mixed selection exists, so nothing to skip or explain.
   - **Select all matching (allMatching)** → Delete takes the matching set by the same filter as the zip, capped at
     200 per press like the zip (over 200: Delete off with `200 مستند على الأكثر`), so one press never deletes an
     unbounded set. The planner settles the endpoint shape.
   - **Undo after the list re-polled (MUT-934)** → the returning cards are re-inserted from the kept rows, not from the
     server, until the window closes.

### F3 Documents zip, small period (all surfaces)

1. Row offers Excel report · **المستندات (zip)** (· Detailed VAT report where offered). The receipts zip is **replaced**
   by the Documents zip on the portal (open question 3, recommended: one file, phone parity).
2. Press → ticket → estimate line `المستندات لـتشرين الثاني 2026: 46 إيصالًا · 12 مستندًا صادرًا · نحو 84 ميغابايت`
   + Cancel · Download (owner row); the client book and share-link rows show the estimate beside the button (as today).
3. Download → browser download, `بدأ التحميل.` (existing).
4. Edges: no documents → `لا توجد مستندات في هذه الفترة` and the button off; too large for the stream on the
   share-link page → existing `أكبر من أن يُنزَّل دفعة واحدة. اختر فترة أقصر.`; rate limit / unreachable → existing lines.

### F4 Documents zip, big period (ticket says `background: true`)

1. Download (A, B) — or on choosing the months (C) — `POST /v1/period-downloads/documents-job`.
2. **Preparing:** `جارٍ التحضير…`, then once the first batch is done `جارٍ التحضير… 120 من 480` with a determinate
   line (progress counts issued documents). Polling `GET` every 3 s for the first minute, then every 10 s.
3. **Leave and return:** the portal keeps `{months, lang, startedAt}` per profile in localStorage (wrapped in try/catch);
   on return it asks `GET`; the server answers with the same job (keyed by person + months + language). A reload or a
   second device shows the same state. Phone: same, and the app polls while open.
4. **Ready:** `جاهز` + Download (portal) / Share (phone). Download asks `GET` again for a fresh signed link (the link
   lives 15 min), then the browser download; `بدأ التحميل.`
5. **Ready but old:** the server hands a ready job out again for 15 minutes. After that `GET` answers nothing and the
   row is back to normal; pressing Download prepares a fresh zip with what the period holds now. **No expiry date is
   ever shown** (the file is gone within a day, and a date would promise more than the server keeps).
6. **Failed:** `تعذّر تحضير الملف.` + `حاول مجددًا` (existing words). The server reports a failed job for its
   FINISHED_TTL; Try again POSTs a new one.
7. **Timeouts (every Preparing… ends):**
   - The client gives up after `max(30 min, 2 × the ticket's estimated seconds)` from `startedAt` → the failed state.
   - `GET` unreachable → `يحتاج إلى اتصال.` under the progress, polling continues with backoff; after 2 min of
     unreachable the line stays and the row offers Try again.
   - Before the first batch there is no number: the bar is indeterminate, still under the same cap.
8. **Phone notification:** a local notification when the app sees `ready` (title only:
   `ملف كانون الثاني–حزيران 2026 جاهز`). Technical note for the planner: iOS does not let an app poll in the
   background reliably, so a notification while the app is closed needs either background fetch (best effort) or a
   server push; the row shows Ready on return whatever happens. Basel decides only whether the notification is wanted;
   the mechanism is the planner's.
9. **Share-link page:** stream only; no job, no Preparing; big → the existing too-large line.

### F5 A refused receipts zip keeps the selection (portal)

1. Download zip from the selection bar → the stream refuses (500 MB, or 200 when the server counts an allMatching set
   the client couldn't) → the page comes back with `#download-error=…`.
2. The selection (key = tab + filters + sort, `ids` or `allMatching`) is read back from sessionStorage, if the key
   still matches, before the gallery renders. The bar rises with it.
3. The bar: `180 مستندًا محدّدًا` and the refusal line `أكبر من 500 ميغابايت. حدّد أقل.` (or `260 من 200` +
   `200 مستند على الأكثر في الملف`). Download stays off until the selection changes, then turns back on.
4. Edges: key no longer matches (filters changed) → the selection is dropped, the refusal line still shows
   (`noteOnly`, existing). sessionStorage unavailable (sandbox) → today's behaviour. A new tab never inherits it.

### F6 Live gallery (MUT-934, no new UI)

Poll the page while any card is Reading… (every 4 s, stop when none is). A card reading for more than 3 minutes shows
the existing failed/read-by-hand state. Listed for the state inventory only.

---

## 4. State inventory

### Portal review page (To-review file)
| State | Shows |
|---|---|
| Default | header tools Move · Link to… · Delete; preview; form; File · Next |
| Reading | `جارٍ القراءة…` line (existing); Delete available |
| Just deleted | next file; toast حُذف المستند · تراجع with drain |
| Undone | the deleted file again; toast gone |
| Last deleted | To review empty state |
| Delete failed after window | the file back in To review; error toast |
| Filed elsewhere (409) | the file as Filed; info toast |
| Read-only | no Delete, lock note (existing) |

### Portal gallery (To review tab)
| State | Shows |
|---|---|
| Nothing selected | grid; C: a "nothing read" group on top when there are such files |
| Selected n | bar: n selected · Delete · Download zip · Clear (B: bar docked under the tabs) |
| Deleted n | cards gone, count down, toast حُذفت n · تراجع |
| Undo | cards back, re-selected |
| Partial failure | the failed ones back; toast n لم تُحذف |
| Filed / All tab selected | bar without Delete |

### Period download row (owner, client book)
| State | Shows |
|---|---|
| Idle | Excel report · Documents (zip) [· VAT] |
| Minting | button busy (existing) |
| Estimate small | estimate line · Cancel · Download |
| Started | بدأ التحميل. |
| Preparing (no number yet) | جارٍ التحضير… + indeterminate line |
| Preparing n of N | جارٍ التحضير… n من N + determinate line |
| Preparing, unreachable | + يحتاج إلى اتصال. |
| Ready | جاهز · estimate · Download |
| Ready, older than 15 min | back to Idle |
| Failed / timed out | تعذّر تحضير الملف. · حاول مجددًا |
| No documents | لا توجد مستندات في هذه الفترة, button off |
| Rate limited / unavailable | existing lines |
| B: tray | the same states as tray items; tray hidden when empty |

### Share-link page
Idle · estimate · started · too large (existing) · no documents. No Preparing.

### Phone period download screen
Idle · estimate · downloading n% (existing) · done (existing) · preparing / n of N · ready (Share) · failed · offline
(existing `يحتاج إلى اتصال.`) · notification (lock screen) · C: share sheet opened from the notification.

### Phone receipt viewer (unchanged)
Viewer · confirm dialog · snackbar with Undo · refused (`لم يُحذف. المصروف مقفل.`).

### Portal selection bar after a refusal
Size refusal (count kept, Download off) · count refusal (n من 200, off) · trimmed (on again) · key mismatch (note only).

---

## 5. Copy deck

Existing keys are reused where they exist (marked *existing*). New strings are minimal. Digits are Western; months
Levantine (`getLocale`).

| Key (proposed) | ar | en | he |
|---|---|---|---|
| common.delete *existing* | حذف | Delete | מחיקה |
| receipts.review.deleted | حُذف المستند | Document deleted | המסמך נמחק |
| receipts.library.deleted (plural) | حُذف مستند واحد · حُذف مستندان · حُذفت {n} مستندات · حُذف {n} مستندًا · حُذف {n} مستند | {n} deleted | נמחק מסמך אחד · נמחקו {n} מסמכים |
| booksCheck.undo *existing* | تراجع | Undo | ביטול פעולה |
| receipts.review.deleteFailed | تعذّر الحذف. عاد إلى للمراجعة. | Couldn't delete. It's back in To review. | המחיקה נכשלה. המסמך חזר לבדיקה. |
| receipts.library.deleteFailedSome (plural) | {n} لم تُحذف. عادت إلى للمراجعة. | {n} not deleted. Back in To review. | {n} לא נמחקו. חזרו לבדיקה. |
| receipts.review.deleteFiled | لم يُحذف. أُدرج في مصروف. | Not deleted. It was filed. | לא נמחק. המסמך נרשם. |
| sharing.download.documents | المستندات (zip) | Documents (zip) | מסמכים (zip) |
| sharing.download.documentsEstimate | المستندات لـ{months}: {receipts} · {issued} · نحو {size} | Documents for {months}: {receipts} · {issued} · about {size} | מסמכים לתקופה {months}: {receipts} · {issued} · בערך {size} |
| (plural) receipts | إيصال واحد · إيصالان · {n} إيصالات · {n} إيصالًا · {n} إيصال | {n} receipt(s) | קבלה אחת · {n} קבלות |
| (plural) issued *phone existing* | مستند واحد صادر · مستندان صادران · {n} مستندات صادرة · {n} مستندًا صادرًا | {n} issued document(s) | מסמך מונפק אחד · {n} מסמכים מונפקים |
| library.zip.preparing *existing* | جارٍ التحضير… | Preparing… | בהכנה… |
| download.progress | {done} من {total} | {done} of {total} | {done} מתוך {total} |
| download.ready | جاهز | Ready | מוכן |
| sharing.download.download *existing* | تحميل | Download | הורדה |
| sharing.download.started *existing* | بدأ التحميل. | Your download has started. | ההורדה החלה. |
| library.zip.failed *existing* | تعذّر تحضير الملف. | Couldn't prepare the zip. | הכנת הקובץ נכשלה. (fix: existing reads נכשל) |
| library.zip.retry *existing* | حاول مجددًا | Try again | נסו שוב |
| periodDownloadOffline *phone existing* | يحتاج إلى اتصال. | Needs a connection. | נדרש חיבור. |
| phone: periodDownloadShare | مشاركة | Share | שיתוף |
| phone: notification title | ملف {period} جاهز | {period} documents ready | המסמכים של {period} מוכנים |
| B: downloads tray title | التحميلات | Downloads | הורדות |
| B/C: ready toast | مستندات {period} جاهزة | {period} documents ready | המסמכים של {period} מוכנים |
| B/C: toast action | تحميل | Download | הורדה |
| C: tab title prefix | جاهز · | Ready · | מוכן · |
| C: nothing-read group | لم يُقرأ شيء · {n} | Nothing read · {n} | לא נקרא דבר · {n} |
| C: delete group | حذف {n} | Delete {n} | מחיקת {n} |
| library.zip.overSize *existing* | أكبر من 500 ميغابايت. حدّد أقل. | Over 500 MB. Select fewer. | מעל 500MB. בחרו פחות. |
| library.zip.overCount *existing* | 200 مستند على الأكثر في الملف | Up to 200 per zip | עד 200 מסמכים בקובץ |
| library.zip.ofCap | {n} من 200 | {n} of 200 | {n} מתוך 200 |
| B: trim | أبقِ أحدث 200 | Keep newest 200 | להשאיר את 200 החדשים |

Wording notes:
- The portal library calls a file مستند; the phone says إيصال. The portal toast follows the portal (حُذف المستند).
- The owner row says `جارٍ التجهيز…` today; the library and the phone say `جارٍ التحضير…`. Use التحضير everywhere
  (one word for one thing); the planner retires the التجهيز key.
- Hebrew Undo stays the portal's existing `ביטול פעולה` for consistency (research preferred `ביטול`; a global change
  is out of scope).
- Zip file name (accountant's Downloads folder): server's `downloadFilename`, unchanged here.

---

## 6. The three alternatives

### A. In place (recommended)
*Thesis:* every moment happens where the person already is: Delete beside Move and Link to…, the Download row turns
into Preparing and then Download, the refusal line sits in the bar that already holds the count.
- **Best at:** nothing new to find or learn; uses only existing parts (header tools, toast with drain, the row, the
  selection bar); cheapest to build and to QA.
- **Costs:** if the person leaves the Sharing page they only learn it's ready when they come back there (no portal-wide
  notice); the phone notification carries the "it's ready" signal on the phone.
- **Learns from:** Google Photos (delete + Undo snackbar), Expensify (in-place status that survives a refresh),
  QuickBooks (Delete beside the other batch verbs).

### B. A dedicated place
*Thesis:* actions and files have their own place: Delete sits in the review page's own action row beside File and
Next, the To review tab gets a bar docked under its tabs, and big zips go to a **Downloads** tray (top of Sharing,
the client book's panel, the phone's period screen) with a portal-wide toast when ready.
- **Best at:** several big zips at once (two half-years for two clients) are visible together; a ready file is
  announced wherever the person is in the portal; trimming has a shortcut (Keep newest 200).
- **Costs:** a new section and a new noun (Downloads) for something most months never need; a docked bar takes room
  from the grid; the toast needs a portal-level poller; "Keep newest 200" picks for the person, which may be wrong.
- **Learns from:** Google Takeout (a page listing archives), Dext (Actions in one place), Drive (corner panel, minus
  its tab-bound zipping).

### C. Proactive
*Thesis:* the app does the next step before being asked: the To review tab gathers files the reader found nothing on
into one group with Delete n; a big period starts preparing as soon as its months are chosen; the phone opens the
share sheet from the notification; the selection bar shows how close the selection is to the caps while selecting.
- **Best at:** fewest presses; the big zip is often ready by the time the person reaches for it; refusals rarely
  happen because the meter warns first.
- **Costs:** server work on periods nobody downloads (each month change can start a job); the "nothing read" group may
  catch a real receipt the reader failed on (Undo saves it, but it nudges toward deleting); the size meter needs each
  row's bytes in the gallery list (API change); a toast and a tab title change appear without the person asking.
- **Learns from:** Dext (Processing kept apart), Google Takeout (notify when ready), Expensify ("send me the file when
  it's ready").

---

## 7. Decisions (with principle and research)

1. **Undo, never a confirm, for deleting a To-review file on the portal** — *Fewest decisions* (Undo instead of are you
   sure); Google Photos, MTB3A phone's Undo window (ADR-461). The cost of a wrong delete is noticed in the next second.
2. **Bulk Delete only on the To review tab** — *Fewest decisions*: no mixed selection, nothing to skip or explain;
   Filed receipts are managed from their expense (MUT-430 AC; QuickBooks/Zoho delete only unconfirmed items).
3. **After a delete the review page opens the next file** — *Survives interruptions / starts where they are*: the batch
   keeps its rhythm (Gmail/Photos norm noted in research §3).
4. **One toast for a batch, with the count** — *Calm*; research §3 Moment 1.
5. **Replace the receipts zip with the Documents zip on the portal** — *Says only what's needed*: one file for the
   accountant, phone parity (MUT-1173). Open question 3, recommended *replace*.
6. **Small periods never see Preparing** — *Calm*; switch only when the ticket says `background: true` (research §3
   Moment 2).
7. **The row survives leaving, reloading and a second device** — *Survives interruptions*; Expensify's status window,
   and the server's per-person job.
8. **No expiry date; a ready zip quietly returns to normal after 15 minutes** — *Says only what's needed*; the server
   keeps the link 15 min and the file under a day, so a date would be a false promise (coordinator's server facts).
9. **Every Preparing… ends** — *Calm, loud only for real problems*: a hard client cap and a visible failed state with
   Try again (research avoid 5: Wave, Drive).
10. **The share-link page streams only** — the job is person-or-Malafat only; the visitor gets the Documents zip
    choice and nothing new.
11. **Refusal keeps the selection, line beside the count, Download re-enables on change** — *Fewest decisions*;
    research steal 6 (the opposite of Dropbox).
12. **Phone delete shown as it is** — parity, not a redesign (brief). The confirm + Undo difference is flagged to Basel.
13. **No icons or art drawn** — placeholders only, listed below for the moments-designer.

### Why A
A meets every job with parts people already use and adds no new place or noun (*fewest decisions*, *says only what's
needed*). The one thing B and C do better, telling a person who wandered off that the zip is ready, matters only for
the rare half-year zip, and the phone notification covers the phone. If Basel wants the portal-wide notice, B's ready
toast can be added to A without its tray (a small add-on, not a different alternative).

---

## 8. Placeholders for the moments-designer

| Id | Where | Kind |
|---|---|---|
| P1 | Portal review page: the deleted file leaving and the next one arriving | motion |
| P2 | Portal gallery: cards leaving the grid on bulk delete, and returning on Undo | motion |
| P3 | Portal To review empty state after the last delete (reuse an existing Scene if one fits) | still |
| P4 | Download row: Preparing line (indeterminate → determinate) | motion |
| P5 | Download row / tray: Ready moment | motion (and haptic on phone) |
| P6 | Phone: local notification ready (uses the app icon; no new art unless the designer wants one) | still / haptic / sound |
| P7 | Phone: row Preparing → Ready | motion + haptic |
| P8 | B only: Downloads tray item icon (a zip/document from our set; order from Claude Design if missing) | still (icon) |
| P9 | B/C: portal ready toast icon (existing `SaveFeedbackIcon`? designer decides) | still (icon) |
| P10 | C only: the caps meter filling and going over | motion |
| P11 | C only: "Nothing read" group marker | still (icon) |
| P12 | Toast drain bar for Undo (existing `drain`, reduced-motion hidden) | existing motion, confirm reuse |

## 9. Open for Basel (in the pick)

1. Pick A, B or C (recommended A).
2. Portal period download: replace the receipts zip with the Documents zip (recommended) or offer both.
3. Phone ready notification: wanted (recommended yes; mechanism is the planner's).
4. Phone delete asks *and* offers Undo; the portal will offer Undo only. Leave the phone as it is (recommended for this
   epic) or file a phone ticket to drop its confirm.

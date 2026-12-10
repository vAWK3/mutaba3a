# MUT-1585 Documents list: preview, status and bulk actions — UX

ux-architect (epic-ops), 2026-12-10. Inputs: `research.md`, `shape.md`, `code-survey.md`, MUT-1584's `ux.md` and `wireframes.html` (decisions binding: state words, main-button rule, layout B with the bottom action bar), `DESIGN.md`, MColors (`mutaba3a_theme.dart`), the shipped receipts selection (`ReceiptSelectionBar.tsx`, `receiptSelection.ts`) and its ar/en/he strings. Wireframes: `wireframes.html` (three alternatives, portal 1280 px + iPhone 16 393 × 852). Arabic and Hebrew strings are drafts for `arabic-copy-pass`; English for `/slopmonster`. **Basel picked A on 2026-12-10** (chips + table; a row opens the document in a panel over the list, a sheet on the phone) and answered Q1–Q8; see §10. Where §3–§5 and §10 differ, §10 wins.

**Recommendation: A (chips above the table, the document opens in a panel over the list), with B's ↑/↓ inside the panel.** Reasons in §8.

---

## 1. Information architecture

### Objects and names

| Object | en | ar (draft) | he (draft) | Source |
|---|---|---|---|---|
| The list | Documents (Income's tab; the client page's tab) | المستندات | מסמכים | shipped tab names |
| A row | the document's title, e.g. Tax invoice 1047 | فاتورة ضريبية 1047 | חשבונית מס 1047 | `docTitle` |
| Payment state (row chip) | Unpaid · Partly paid · Paid · Overdue · {n} days · Cancelled · Cancelled by credit note · Credit note | MUT-1584 §6 | MUT-1584 §6 | MUT-1605 `settlement`, `overdue` |
| Delivery (row) | Sent · Shared · Not sent | أُرسل · تمّت المشاركة · لم يُرسَل | נשלח · שותף · לא נשלח | MUT-1605 `delivery` |
| Filter chip (state) | All · Unpaid · Overdue · Paid · Cancelled, each with its count | الكل · لم يُدفع · تأخّر الدفع · دُفع بالكامل · أُلغي | הכל · לא שולם · באיחור · שולם · בוטל | new (server per-chip counts) |
| Filter chip (delivery) | Not sent, with its count | لم يُرسَل | לא נשלח | new |
| Month | All months · {month year} | كل الأشهر · كانون الأول 2026 | כל החודשים · דצמבר 2026 | new (API `from`/`to` exist) |
| Selection | {n} selected · Select all {n} · All {n} selected · Clear | shipped receipts strings, noun swapped | shipped, noun swapped | `ReceiptSelectionBar` |
| Bulk send | Send {n} | إرسال {n} | שליחת {n} | new endpoint |
| Bulk download | Download (portal) / Share (phone) | تنزيل / مشاركة | הורדה / שיתוף | zip via period-downloads stream |
| Preview | the MUT-1584 document page B, unchanged, shown in a panel (A), a split pane (B) or an overlay (C) | — | — | `IssuedDocumentPage` |

There is no new noun for "preview": the panel is the document itself. No "batch", "bulk" or "zip" word in the UI except the shipped "zip" in the receipts button (see conflict C2).

### Entry points (unchanged routes, new URL keys)

| Surface | Where | New |
|---|---|---|
| Portal | Income › Documents, `/p/$profileId/owed?view=documents` | URL keys `state` (all, unpaid, overdue, paid, cancelled), `notSent=1`, `q`, `sort` (date-desc default, date-asc, amount-desc, amount-asc), `month` (YYYY-MM), `doc` (the open document; A and C), `skipped` (ids of the last bulk send's skips, session only). Back, reload and a pasted link keep them. |
| Portal | A client's page, Documents tab (`ClientDetailPage`, `customerId` fixed) | same keys; the client column hides |
| Portal | Deep link `/p/$profileId/documents/issued/$id` (after issuing, from a payment request, from search elsewhere) | stays the full page; its back link returns to the list **with the list's last URL keys** (kept in session storage), not a fixed `view=documents` |
| Phone | Income › Documents tab (`income_pane.dart`), This client's documents, the invoicing documents screen | the same filter set held in a list-state provider per entry (survives push/pop, tab switches and app backgrounding for the session) |
| iPad (≥ 700 pt) | `ListDetailSplit` already | the list column gets the chips, search and selection; the detail shows page B. iPad is a split in every alternative. |
| Signed-out portal | not reachable (Income falls back to Files) | nothing |

### What links to what
- Row → the document (panel / split / overlay) → its client (name links to the client page, as shipped).
- Bulk-send result → "Show them" → the list filtered to the skipped documents (`skipped` key, chip "Left out · n" with ✕).
- Not sent chip ↔ MUT-1584's delivery row: one derivation (`deliveryOf`) for both.

---

## 2. Journey

| Moment (research §1) | Surface | Today | After (A) | Taps / clicks |
|---|---|---|---|---|
| 1. End of week: "who still owes me, and did it go out?" | portal at a desk | open each document | Unpaid chip + Not sent chip → header checkbox → Select all 12 → Send 12 → confirm → result "10 sent · 2 left out · Show them" | 5 |
| 2. "Send me the March invoice" (customer on the line) | phone, portal | scroll 50 rows, open, download, attach | search "النور" or "1047" or "4680" → row → page B's main button (Send / Send again / Share) | 3 |
| 3. Month end for the accountant | portal | download one by one | Month: تشرين الثاني 2026 → header checkbox → Select all 38 → Download | 4 |
| 4. After a day of issuing on the phone | phone | open each | Not sent chip → long-press a row → Select all → Send | 4 |
| Accountant reads a client's books | portal desk | open one by one | chips, search, preview, Download (zip); no Send, no Not sent | — |

**First time:** the list opens on All, newest first, with chips showing counts; nothing to set up, no tip, no tour. Counts are the only invitation (Unpaid 13 is itself the reason to tap it).
**The hundredth time:** the URL (portal) or provider (phone) remembers nothing across sessions on purpose: each visit starts at All so counts are fresh; within a session, coming back from anywhere restores the exact list. A bookmark of `?state=unpaid&notSent=1` is the person's own "saved view" until saved views exist (Later).

---

## 3. Flows

### F1 Open the list
1. Chips render with counts from the server (`GET …/issued-documents/counts`, MUT-1635, fetched beside the rows). Default: All, newest first, all months.
2. Rows: [checkbox] · type icon + title · client · date · state chip · delivery · amount in its own currency. 50 rows, then **Show more** (cursor). Phone: same data in two-line rows (title + chip / client · date · amount).
3. Loading: chip-shaped skeletons (counts unknown, never "0") and 8 row skeletons of the real row height.
4. Edges: empty profile → Empty: "No documents yet" + **Issue a document** (opens the issue drawer). Error → `Unreachable`: "Couldn't load documents." + Retry. Offline → shell's Offline bar; last loaded rows stay readable; chips, search, sort, month, selection and actions are disabled (they need the server); the open document works from cache as MUT-1584 §11a.

### F2 Filter with chips
1. State chips are single-choice (All · Unpaid · Overdue · Paid · Cancelled). **Not sent** is a separate toggle after a thin divider and combines with any state chip (Unpaid + Not sent = acceptance 1).
2. Counts are honest for the combination: with Not sent on, every state chip counts only not-sent documents; Not sent's own count follows the chosen state chip. Counts are numbers only, never money (ADR-004).
3. Unpaid includes Partly paid and Overdue. Overdue is a subset (late ones). Paid includes receipts and invoice-receipts. Cancelled includes payment requests cancelled and documents cancelled by a credit note. Credit notes themselves appear only under All.
4. Choosing a chip keeps search, sort and month, keeps the selection only for rows still visible (others drop, the bar's count updates live), scrolls to top.
5. Flag `DOCUMENT_SEND` off, or accountant: no Not sent chip, no Delivery "Not sent" text (MUT-1584 Q8).
6. A chip with count 0 stays visible and tappable (it leads to No matches), so the row of chips never jumps.
7. Analytics: `documents_list_filtered { state, not_sent: bool, search: bool, sort, month: bool, from: income|client }` (`surface` is shared) once per settled change (debounced 800 ms).

### F3 Search
1. One field, placeholder "Search" only. Matches customer name (snapshot), document number and amount (as typed: "4680", "4,680", "4680.00" all match ₪4,680.00; no currency conversion).
2. Debounced 300 ms; the URL's `q` updates by replace (no history entry per letter). Clear (✕ in the field) and Escape empty it.
3. No matches → "No documents match" + **Clear filters** (clears chips, search and month; keeps sort).
4. Phone: the field sits under the chips; tapping it does not hide the chips.

### F4 Sort and month
1. Sort menu: Newest first (default) · Oldest first · Highest amount · Lowest amount. Portal table headers Date and Amount also sort (`aria-sort`).
2. **Amount sort never mixes currencies:** rows group by currency (the profile's base currency first, then others A–Z), largest first within each; a thin currency caption row starts each group ("$ · 2", "€ · 1"). ADR-004: no conversion to rank them.
3. Month: All months (default) · this month · last month · the earlier months that have documents (a short list, newest first). Uses the existing `from`/`to`.

### F5 Open a document and come back (acceptance 2)
- **A (rec.)** Row click / Enter → the panel slides in from the inline end (760 px, light scrim; the list stays visible at the inline start), showing MUT-1584 page B in its one-column layout (rail first, then the PDF, then its bottom bar inside the panel). URL gains `doc=<id>`. ↑/↓ (and the panel's ‹ › buttons) move to the previous/next row of the current filter without closing. ✕, Escape, the scrim or the browser's Back closes it; the list never unmounted, so filters, search, sort, scroll and selection are exactly as left; the row just closed carries the open-row tint for 1.2 s. Actions inside the panel (Send, Record payment) update that row's chip and delivery in place on the same frame (MUT-1584 AD7) and the chip counts refetch.
- **B** Row → the list narrows to a 420 px column of two-line rows and page B fills the rest; ↑/↓ walk rows; ✕ returns to the full table. Same URL key `doc`.
- **C** Row → an overlay (Quick Look-like, 760 px centred) with page B; Space or ✕ closes.
- **Phone A** Row → a large sheet (detent at 92 %) with page B and its own bottom bar; swipe down returns. **Phone B** pushes the full page; back pops to the same list (provider keeps filter + `ScrollController` offset). **Phone C** same sheet as A.
- **Deep links from elsewhere** still open the full page; its back link returns to the last list URL (session storage), so "back" is never a blank list.
- Analytics: `document_preview_opened { surface: portal_panel | portal_split | portal_overlay | phone_sheet | phone_page | ipad_split, doc_type, state }`.

### F6 Select
1. **Portal:** a checkbox column (always visible, 44 px hit area). Shift-click selects a range (shipped reducer). Header checkbox selects the loaded rows; when more match than are loaded, the bar offers **Select all {n}** (every match on the server, not just loaded rows: avoid Zoho's trap). Then it reads **All {n} selected**.
2. **Phone A/C:** long-press a row (light haptic) enters selection; the app bar becomes "{n} selected" with ✕ and **Select all {n}**; tapping rows toggles. **Phone B:** a **Select** text button in the app bar enters the same mode (long-press works too).
3. The floating selection bar (receipts' `hp-selbar`, glass, rises from the bottom; phone: pinned above the home indicator) shows: count · Select all {n} · Clear · **Download** (Share on the phone) · **Send {n}** (filled, last; flag on and owner only). The main button rule carries over: the filled one is the likely next step; in an Unpaid or Not sent filter that is Send, in Paid or a month filter it is Download.
4. Selection survives opening a document, a chip change (drops only rows no longer matching), Show more, and a phone call; it is cleared by Clear, Escape (portal), ✕ (phone), or leaving the list.

### F7 Bulk send (flag on, owner) — Basel's rules, 2026-12-10
1. **Send {n}** → `POST …/send-batch` with `dryRun: true` → a **confirmation dialog** (portal: a centred dialog, `ConfirmDialog`; phone: an alert-style dialog). The body says only:
   - when any are skipped: "{y} skipped: {n} no email · {n} no consent · {n} cancelled";
   - when exactly one selected document was sent before: "{document} already sent to {address} on {date}, send again?";
   - when several were sent before: "{n} of them already sent, send again?" and then one line per document, "{document} · {address} · {date}", up to 5, then "and {m} more";
   - over the cap: "Up to 50 per send · {n} stay selected";
   - over the hourly limit: "{n} can go now · the rest after {time}".
   Buttons: **Send {x}, skip {y}** (filled; just **Send {x}** when nothing is skipped) and **Cancel**. Already-sent documents are inside {x} (sent again). When every selected document is skipped: the body is the skip line and the buttons are **Show them** and Cancel.
2. Confirm → the dialog shows "Sending {i} of {n}" with a determinate bar; closing it moves the progress to the selection bar; sending carries on server-side (one request).
3. Result (in the dialog, or the selection bar when it was closed): "{n} sent" · "{n} skipped" with **Show them** · "{n} not sent" with **Try again** when some failed. Rows that went out flip to Sent in place. Sent ones leave the selection; failed and over-cap ones stay selected.
4. **Show them** filters the list to the skipped documents (chip "Skipped · {n}", ✕ returns to the previous filter); each row shows its reason under the client. Opening one shows page B, whose Send drawer captures the email or the consent per document (MUT-1184).
5. Partial failure, rate limit: as before (Try again resends only the not-sent, same Idempotency-Key per document).
6. Analytics: `documents_bulk_sent { sent_bucket, skipped: [no_email|no_consent|cancelled], resent: bool, failed: bool, capped: bool }`.

### F8 Download zip (portal) / Share zip (phone)
1. **Download** → button busy "Preparing…" → the browser's downloader is the confirmation (no toast, receipts precedent). File `مستندات 2026-12-10.zip` / `Documents 2026-12-10.zip`; inside, each file "{type} {number}.pdf" in the profile's language (Q5); kept original, else a signed copy; never a counted copy.
2. Over 200 selected: Download is off and the bar says "Up to 200 per zip" before anything is asked (shipped receipts behaviour). Over 500 MB after the mint: "Over 500 MB. Select fewer." Failure: "Couldn't prepare the zip." + Try again.
3. Phone: **Share** prepares the zip and opens the system share sheet anchored to the button (Files, Mail, WhatsApp).
4. Analytics: `documents_zip_downloaded { count_bucket, all_matching: bool }`, `documents_zip_refused { reason: too_many | too_large | other }`.

### F9 Accountant (read grant, MUT-562 desk → client books)
- Same list, chips without Not sent, search, sort, month, preview (page B's accountant bar: Actions › View the PDF, main Download / Share).
- Selection allowed; the bar holds **Download** only (filled). No Send anywhere, no delivery column (delivery is not their business; MUT-1584 D10).

### Edges

| Edge | What the person sees |
|---|---|
| Empty profile | "No documents yet" + Issue a document; no chips, search or toolbar (nothing to filter) |
| No matches | chips stay with their counts; "No documents match" + Clear filters |
| Loading | chip skeletons + 8 row skeletons; selection bar hidden |
| Error | `Unreachable`: "Couldn't load documents." + Retry; chips hidden |
| Offline | shell Offline bar; rows readable; chips, search, selection, Send, Download disabled (not hidden, so nothing jumps); an open document per MUT-1584 §3 |
| Rate-limited | confirm: "8 can go now · the rest after 15:40"; result as F7.6 |
| Over the cap | send: "Up to 50 per send · 23 stay selected"; zip: "Up to 200 per zip" with Download off |
| Partial failure | result: "9 sent · 1 not sent · Try again · 2 left out · Show them" |
| Flag off | no Not sent chip, no Send in the bar or panel, delivery column shows only Shared (phone) |
| Signed-out local mode | not reachable (Income falls to Files); new URL keys ignored |
| Foreign currency rows | amount in its own currency (`$1,250.00`, `€980.00`, `750.000 د.أ`); amount sort groups by currency; no totals anywhere; phone bug fixed (today it formats every row as ₪) |
| Credit note | chip "Credit note" (neutral), amount with its minus sign; Send skips nothing special |
| Selection then filter change | rows no longer visible drop out; bar count updates (`aria-live`) |
| Second device | counts and rows refetch on focus; a document paid on the phone leaves Unpaid on the portal at the next focus |
| Deep link with `doc=` to a document not in the filter | the panel opens; ‹ › are hidden (it has no neighbours in this list) |
| Document deleted/not found in panel | page B's shipped not-found inside the panel |

---

## 4. State inventory

**List (portal and phone):** loading · loaded (≤ 50 rows) · loaded + Show more · Show more loading · empty profile · no matches · error · offline (stale rows) · selection mode · all-matching selected · a document open (A panel / B split / C overlay) · filtered to left-out.

**Chips:** skeleton · counts · one selected · Not sent on/off · Left out chip (replaces the selection, removable) · disabled (offline) · hidden (Not sent when flag off / accountant).

**Row:** default · hover (portal) · focused (keyboard, ↑/↓ in B) · open (accent-subtle tint while its document is open; 1.2 s after closing) · selected (checkbox + surface-2) · just changed (row flash after Send / payment) · left out (reason line) · cancelled (muted chip).

**Selection bar:** hidden · count · count + Select all {n} · All {n} selected · Download busy · Download off (over 200 / over 500 MB) · zip failed + Try again · sending {i} of {n} (drawer closed) · flag off (Download only) · accountant (Download only).

**Send drawer / sheet:** confirm (to send · sent before · left out) · confirm over cap · confirm rate-limited · nothing to send (every selected one left out: Send off, "Show them") · sending (progress) · result (sent · left out · not sent) · error (whole request failed: "Not sent. Try again.", reuse MUT-1411 F9 line).

**Preview:** page B states as MUT-1584 §4/§13, inside the panel / split / overlay / sheet; plus ‹ › present / hidden.

---

## 5. Copy deck (minimal; ar/he drafts → `arabic-copy-pass`, en → `/slopmonster`)

Reused unchanged from MUT-1584 §6: every state word (Unpaid لم يُدفع לא שולם, Partly paid, Paid, Overdue · {n} days, Cancelled, Cancelled by credit note, Credit note), Sent / Shared / Not sent, Send, Share, Download, Actions, Retry. Reused from receipts (noun swapped): Clear, Preparing…, Over 500 MB, Couldn't prepare the zip, Try again.

| Key | en | ar | he |
|---|---|---|---|
| chip.all | All | الكل | הכל |
| chip.unpaid | Unpaid | لم يُدفع | לא שולם |
| chip.overdue | Overdue | تأخّر الدفع | באיחור |
| chip.paid | Paid | دُفع بالكامل | שולם |
| chip.cancelled | Cancelled | أُلغي | בוטל |
| chip.notSent | Not sent | لم يُرسَل | לא נשלח |
| chip.leftOut | Left out · {n} | المستثناة · {n} | לא נכללו · {n} |
| search | Search | بحث | חיפוש |
| sort.newest | Newest first | الأحدث أولاً | החדשים קודם |
| sort.oldest | Oldest first | الأقدم أولاً | הישנים קודם |
| sort.high | Highest amount | الأعلى مبلغاً | הסכום הגבוה קודם |
| sort.low | Lowest amount | الأقل مبلغاً | הסכום הנמוך קודם |
| month.all | All months | كل الأشهر | כל החודשים |
| col.document / client / date / state / delivery / amount | Document · Client · Date · State · Delivery · Amount | المستند · العميل · التاريخ · الحالة · الإرسال · المبلغ | מסמך · לקוח · תאריך · מצב · שליחה · סכום |
| sel.count | {n} selected | {n} محدّد | נבחרו {n} |
| sel.all | Select all {n} | تحديد الكل · {n} | בחירת כל ה־{n} |
| sel.allDone | All {n} selected | الكل محدّد · {n} | כל ה־{n} נבחרו |
| sel.clear | Clear | إلغاء التحديد | ביטול הבחירה |
| sel.select (phone B) | Select | تحديد | בחירה |
| bulk.send | Send {n} | إرسال {n} | שליחת {n} |
| bulk.title | Send {n} documents | إرسال المستندات · {n} | שליחת {n} מסמכים |
| bulk.toSend | {n} to send | {n} للإرسال | {n} יישלחו |
| bulk.before | {n} of them sent before | {n} منها أُرسل من قبل | {n} מהם נשלחו בעבר |
| bulk.leftOut | {n} left out | {n} مستثنى | {n} לא נכללו |
| reason.noEmail | {n} no email | {n} بلا بريد إلكتروني | {n} בלי אימייל |
| reason.noConsent | {n} no consent | {n} بلا موافقة | {n} בלי הסכמה |
| reason.cancelled | {n} cancelled | {n} ملغى | {n} מבוטלים |
| row.noEmail / row.noConsent | No email / No consent | بلا بريد إلكتروني / بلا موافقة | בלי אימייל / בלי הסכמה |
| bulk.cap | Up to 50 per send · {n} stay selected | 50 على الأكثر في كل إرسال · يبقى {n} محدّداً | עד 50 בכל שליחה · {n} נשארים בבחירה |
| bulk.rate | {n} can go now · the rest after {time} | {n} يُرسَل الآن · الباقي بعد {time} | {n} יישלחו עכשיו · השאר אחרי {time} |
| bulk.sending | Sending {i} of {n} | يُرسَل {i} من {n} | נשלחים {i} מתוך {n} |
| bulk.sent | {n} sent | أُرسل {n} | נשלחו {n} |
| bulk.failed | {n} not sent | لم يُرسَل {n} | {n} לא נשלחו |
| bulk.show | Show them | عرضها | הצגה |
| bulk.none | Nothing to send | لا شيء للإرسال | אין מה לשלוח |
| done | Done | تمّ | סיום |
| cancel | Cancel | إلغاء | ביטול |
| zip.cap | Up to 200 per zip | 200 مستند على الأكثر في الملف | עד 200 מסמכים בקובץ |
| zip.file | Documents {date}.zip | مستندات {date}.zip | מסמכים {date}.zip |
| empty.title | No documents yet | لا مستندات بعد | אין עדיין מסמכים |
| empty.action | Issue a document | إصدار مستند | הפקת מסמך |
| noMatch.title | No documents match | لا مستندات مطابقة | אין מסמכים תואמים |
| noMatch.action | Clear filters | مسح الفلاتر | ניקוי הסינון |
| error | Couldn't load documents. | تعذّر تحميل المستندات. | טעינת המסמכים נכשלה. |
| more | Show more (shipped) | عرض المزيد | הצגת עוד |
| panel.prev / next (labels only) | Previous document / Next document | المستند السابق / المستند التالي | המסמך הקודם / המסמך הבא |

Dates: `getLocale` Levantine months (10 كانون الأول 2026), 24-hour times (15:40), Western digits, `<bdi>` around numbers and names. No line explains chips, caps, consent or why something was left out beyond its two-word reason.

---

## 6. Decisions

| # | Decision | Principle | Research behind it |
|---|---|---|---|
| D1 | Chips are the count and the filter at once; counts only, never money | Says only what's needed (8); ADR-004 | QuickBooks money bar [S] → counts only |
| D2 | Not sent is a toggle that combines with any state chip | Fewest decisions (3): "unpaid and not sent" is one question, two taps | avoid Xero's tab-before-send [S] |
| D3 | Same state words and one server derivation for row, chip and page | one status everywhere | Stripe list/details mismatch [V] |
| D4 | Select all {n} = every match on the server, stated with its number | honest state; Fewest decisions | iCount/Gmail [V\*][S]; avoid Zoho loaded-only [V] |
| D5 | The confirm shows counts and reasons, not names; the result offers Show them | Calm (5); Says only what's needed (8) | SUMIT/iCount send blind [S]; no app found that reports skips (research gap) |
| D6 | Left-out customers are fixed one by one through page B's Send drawer | Nothing to set up (2) without a bulk consent form; MUT-1184 | — (Q2) |
| D7 | Caps stated before asking: 50 per send, 200 per zip; the rest stay selected | Survives interruptions (4): one more tap sends the rest | Zoho/iCount caps [V][V\*]; avoid SUMIT's hidden quota [S] |
| D8 | The document opens over / beside the list, never replacing it; URL `doc=` | Survives interruptions (4); drawer-first | research steal 7; Stripe loses the list [V] |
| D9 | The preview is MUT-1584 page B, not a second document view | one place for a document's actions (MUT-1584) | — |
| D10 | Amount sort groups by currency | Money keeps its currency (ADR-004) | — |
| D11 | Month filter (API `from`/`to` exist) | Starts where they are (1): month-end is moment 3 | iCount date range [V\*] |
| D12 | Phone long-press to select (A/C), Select button too (B) | Feels physical (6) + discoverable (9) | Zoho Android hold [V]; Gmail avatar [S] |
| D13 | Filled button in the selection bar follows the filter (Send in Unpaid/Not sent, Download otherwise) | MUT-1584 main-button rule (D1 there) | — |
| D14 | Offline: controls disabled, not hidden | Calm; nothing jumps | — |
| D15 | Each visit starts at All; within a session the list is restored exactly | Fresh counts; Survives interruptions (4) | — |
| D16 | Analytics: `documents_list_filtered`, `document_preview_opened`, `documents_bulk_sent`, `documents_zip_downloaded`, `documents_zip_refused` in `events.json` first (planner: no `document_sent.bulk`, the server sends no events) | Never skip analytics | Shape |

---

## 7. The three alternatives (`wireframes.html`)

| | A — Chips + table, document in a panel | B — Master–detail split | C — Smart views with their own action |
|---|---|---|---|
| Thesis | The list is the home; chips filter it; a row opens page B in a 760 px panel over the list; select with checkboxes and a floating bar | Like Mail: the list narrows to a column and page B fills the rest; ↑/↓ walk documents; the list never leaves | A few task views with counts (Not sent · Overdue · Unpaid · Last month · All) are the navigation; each view carries its one action ("Send 9", "Download 38"); preview as an overlay |
| Phone | horizontal chips, two-line rows, row → large sheet; long-press selects; bar at the bottom | push to the full page B and back restores the list; Select button in the app bar | view cards scroll sideways; the view's action is a pinned button; row → sheet |
| Best at | Every moment equally; familiar (Stripe/QBO/receipts); cheapest: `Drawer`, `ReceiptSelectionBar`, `hp-chip`, `HostedTable` exist | Going through 15 unpaid documents one after another (moment 1 review); keyboard people | Moment 1 and 3 in one tap; the fewest decisions for the common cases |
| Costs | Panel covers most of the table at 1280 px (list still visible at the start); a new 760 px drawer size (DESIGN.md says wide = review only) | At 1280 px both panes are cramped (page B drops to its narrow layout, 5 columns become 2-line rows); new split layout inside the Income tab; phone differs from desktop (push) | A fixed set of views is a product decision of its own; "Send 9" one tap from the list is a big action (still confirmed); selecting a subset is secondary; the month view is a 6th concept; overlay is a third container |
| Learns from | QuickBooks bucket bar, Stripe chips, our receipts library | Apple Mail, Gmail split, iPad `ListDetailSplit` | Xero tabs (without the trap), Things/Apple Reminders smart lists |

**Recommend A**, with two borrowings: B's ↑/↓ (and ‹ ›) inside the panel, and C's insight as defaults (the selection bar's filled button follows the filter; the month filter serves moment 3). A meets all three acceptance criteria with the parts we already have, keeps drawer-first, and is the same pattern on desktop (panel) and phone (sheet), so a person learns it once. B is the better reading tool but fights the 1280 px width and splits the phone/desktop models. C is the fastest for its two moments and the weakest for moment 2 (search and one document) and for anything off its fixed views.

---

## 8. Product questions (shape.md Q1–Q6 confirmed or challenged; Q7–Q8 new)

- **Q1 — Which chips? Confirm, with one change.** All · Unpaid · Overdue · Paid · Cancelled (single choice) + **Not sent** as a separate toggle that combines with any of them (not only with Unpaid: "Paid but never sent" is a real question for a receipt). Credit notes only under All. Hidden Not sent when Send isn't available.
- **Q2 — No consent on record? Confirm.** Left out, counted with the reason, Show them filters to them; consent per document in page B's Send drawer. No bulk consent box.
- **Q3 — Already sent inside a selection? Confirm**, sent again; the confirm says "2 of them sent before". **Add:** cancelled documents are left out ("1 cancelled") unless they are credit notes.
- **Q4 — Caps? Confirm** 50 per send, 200 per zip. **Add:** what is over the cap or over the hourly limit stays selected, so the next tap sends the rest.
- **Q5 — Zip file names? Confirm** "{type} {number}.pdf" in the profile's language, no index. **Add** the zip's own name: "Documents {date}.zip" / «مستندات 10-12-2026.zip».
- **Q6 — Layout: A recommended** (see §7).
- **Q7 (new) — Month filter in v1?** *Rec: yes.* Moment 3 (month end for the accountant) has no path in v1 scope without it; the API already takes `from`/`to`, so the cost is a control. Alternative: link to the existing period download (Your data), which is two places for one job.
- **Q8 (new) — One email per document or one per customer?** *Rec: one per document in v1* (same email, metering and log as single Send; the result counts match the list). One email per customer with all their documents is calmer for the customer and is a Later item with its own template.

## 9. Conflicts and checks

- **C1 (DESIGN.md):** A's 760 px panel is a new drawer size; DESIGN.md reserves `size="wide"` (1040) for "a review beside an original". Either add a `size="document"` (760) or extend the wide rule; needs a DESIGN.md line. Not a memory conflict.
- **C2 (copy):** receipts' shipped Arabic button is «تحميل (zip)», MUT-1584 decided «تنزيل» for Download. This list uses تنزيل; `arabic-copy-pass` should align the receipts string (or confirm both).
- **C3 (code):** the phone list formats every amount as shekels (code-survey); must be fixed here (ADR-004).
- **C4 (MUT-1584):** none against its decisions: the preview is page B, the state words and the main-button rule are reused; the panel shows page B's one-column (< 760 px) layout, which MUT-1584 §11b already defines.
- Memory rules: Arabic first RTL (page opens in Arabic), Levantine months and 24 h, minimal copy, icons only as `[icon: …]` placeholders, no money totals (counts only), drawer-first (panel, drawers, sheets), desktop + phone in every alternative, accountant read-only: all held. Icons the builder needs (from our set or Claude Design via the moments pass): doc-type icons (exist, `DocTypeIcon`), search, sort, checkbox, close, previous/next, send, share, download. `[D? still: no documents yet]` for the empty state.

---

## 10. Basel's answers (2026-12-10, 21:30, via the dispatcher; applied)

- **Layout A**: chips + table; a row opens the document (MUT-1584 page B) in a panel over the list; phone: a sheet. B and C are dropped.
- **Q1** Not sent is a toggle on any chip: yes.
- **Q2/Q3** Skips and already-sent: one confirmation dialog before sending (F7.1): the skip count with reasons, and "{document} already sent to {address} on {date}, send again?"; buttons "Send X, skip Y" and "Cancel". This replaces D5's counts-only drawer: already-sent documents are named with their address and date.
- **Q4** 50 per send, 200 per zip: yes. Bigger zips (over 200) go through MUT-1640's background runner when it exists; until then the 200 cap holds (MUT-1636).
- **Q5** "{type} {number}.pdf": yes. **Q7** month filter in v1: yes. **Q8** one email per document: yes.
- "Left out" is renamed "Skipped" everywhere (Basel's word).
- The status model, filters and counts now come from MUT-1641 (`status-model.md`).

### Copy deck changes (replace the §5 rows of the same key; Arabic passed `arabic-copy-pass` 2026-12-10: checker clean, second model (gpt) agreed; draft until Basel approves)

| Key | en | ar | he |
|---|---|---|---|
| bulk.title | Send {n} documents | إرسال المستندات · {n} | שליחת {n} מסמכים |
| bulk.confirmSkip | Send {x}, skip {y} | إرسال {x} وتخطّي {y} | שליחת {x}, דילוג על {y} |
| bulk.confirm | Send {x} | إرسال {x} | שליחת {x} |
| cancel | Cancel | إلغاء | ביטול |
| bulk.skipLine | {y} skipped: {reasons} | المتخطّاة · {y}: {reasons} | דילוג על {y}: {reasons} |
| reason.noEmail | {n} no email | بلا بريد إلكتروني · {n} | {n} בלי אימייל |
| reason.noConsent | {n} no consent | بلا موافقة · {n} | {n} בלי הסכמה |
| reason.cancelled | {n} cancelled | ملغاة · {n} | {n} מבוטלים |
| bulk.sentOne | {document} already sent to {address} on {date}, send again? | سبق إرسال {document} إلى {address} في {date}. إعادة الإرسال؟ | המסמך {document} כבר נשלח אל {address} ב־{date}. לשלוח שוב? |
| bulk.sentMany | {n} of them already sent, send again? | سبق إرسال {n} منها. إعادة الإرسال؟ | {n} מהם כבר נשלחו. לשלוח שוב? |
| bulk.sentLine | {document} · {address} · {date} | {document} · {address} · {date} | {document} · {address} · {date} |
| bulk.more | and {m} more | و{m} غيرها | ועוד {m} |
| bulk.sent | {n} sent | أُرسل {n} | נשלחו {n} |
| bulk.skipped | {n} skipped | المتخطّاة · {n} | דולגו {n} |
| chip.skipped | Skipped · {n} | المتخطّاة · {n} | דולגו · {n} |
| bulk.cap | Up to 50 per send · {n} stay selected | حدّ الإرسال 50 · يبقى {n} في التحديد | עד 50 בכל שליחה · {n} נשארים בבחירה |

Removed keys: `bulk.toSend`, `bulk.before`, `bulk.leftOut`, `chip.leftOut`, `bulk.none` (the all-skipped case shows the skip line). Arabic plurals: every count sits in a noun phrase or after "·", so no verb or adjective agrees with {n} (no ICU plural forms needed); the passive «أُرسل {n}» keeps the verb first (singular). Hebrew: draft for native review. English: /slopmonster at build time.

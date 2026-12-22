# MUT-1288 · The accountant's ledger views: IA, flows, states, words

Epic MUT-1277 (General ledger). Inputs: `../general-ledger.md` §2-4, §6 T3-T13, §10, §11, §13 Q1; `research.md`; `DESIGN.md`; `src/hosted/pages/client-books/`. Wireframes: `wireframes.html` (A, B, C; ar/en/he; light/dark; states). Status: Basel picked **B** on 2026-12-15; `ux-refined.md` settles it and wins where the two differ. Desktop portal only (P6): accountants get no phone view, so there are no phone frames.

Who: the **accountant** (active grant, Accountant plan) in a client's book, and the firm's **Bookkeeper** inside the profile. **Owners, co-owners, Submitters: nothing.** No tab, no menu row, no word; the routes answer 403 `LEDGER_ACCOUNTANT_ONLY` and the portal renders its usual not-found (G3, QA `ledger.owner-absent`). The portal shows the entry point only when `/v1/me` says `generalLedger: true`.

---

## 1. Information architecture

### Objects and names (from brief §10; [kn] terms wait on the pilot accountant, Hebrew waits on MUT-689)

| Object | ar | en | he |
|---|---|---|---|
| The whole thing (tab name) | دفتر الأستاذ | Ledger | ספר ראשי |
| Chart of accounts | دليل الحسابات | Chart of accounts | מפתח חשבונות [kn] |
| Account | حساب | Account | חשבון |
| Mapping ("posts to") | يُرحَّل إلى | Posts to | נרשם לחשבון |
| Journal (the list) | دفتر اليومية | Journal | יומן כללי (never bare יומן: the audit log) |
| Journal entry | قيد يومية | Journal entry (never bare "Entry") | פקודת יומן |
| Line | سطر | Line | שורה |
| Debit / Credit | مدين / دائن | Debit / Credit | חובה / זכות |
| Trial balance | ميزان المراجعة | Trial balance | מאזן בוחן |
| Account card | كشف حساب الأستاذ | Account card (never "Ledger card": that is the customer statement) | כרטסת חשבון [kn] |
| Profit and loss | الأرباح والخسائر | Profit and loss | רווח והפסד |
| Balance sheet | الميزانية العمومية | Balance sheet | מאזן |
| Customers control account | الزبائن (never عملاء: عميل is the accountant's client) | Customers | לקוחות |
| Reversal | قيد عكسي | Reversal | פקודת היפוך |
| Held partner events | أحداث معلّقة | Held events | אירועים ממתינים |
| Open books | فتح الدفاتر | Open books | פתיחת ספרים |
| Year close | إقفال السنة | Close year | סגירת שנה |

### Where it lives
- **Accountant:** the client book `/client-books/$profileId`. Today its main area has a view switch (Entries · Invoices · Payroll · Customers, `SegmentedControl`) and a side pane (period, type, totals, downloads). The ledger enters there in A and B; in C it is its own route under the same band.
- **Bookkeeper:** inside the profile, a row in the ✦ corner menu (`SpecialCorner`, under Reports), shown only with `generalLedger: true`, opening `/p/$profileId/ledger` with the same views as the accountant's alternative. Owners never see the row.
- **Every URL is a key** (drawer-first, shareable, Back closes): `?view=ledger&lv=tb|journal|pl|bs|accounts|close`, `&account=1300`, `&gl=<entryId>`, `&newEntry=1`, `&period=2026-11`, `&basis=accrual|cash`.
- **Links between objects:** trial balance row → account card → journal entry → source record (the existing income, money in, expense, bill drawer) and back by the same path. Journal row → entry. Entry ↔ its reversal. Held-event count → the mapping that frees it. Chart row → its account card.

### Entry points (principle 1: starts where they already are)
1. The client book they already open for VAT (the band, ‹ 4 of 12 ›, stays; stepping to the next client keeps `view=ledger` and the period).
2. A books-check finding (R16-R19, MUT-1284) links straight to the account card or the held events.
3. A desk row for a client whose books aren't open: nothing new on the desk (calm); the Ledger tab shows the Open books state.

---

## 2. Journey

- **First time:** the accountant opens a client, picks the Ledger tab, sees "Books aren't open" with one button. Open books runs a dry run first (counts: records, months, first date), then the replay as a job with a progress line; they may leave and come back (the job runs on the server; the tab shows progress on return). Done → the trial balance for the latest closed month.
- **Every VAT month (the hundredth time):** client book → Ledger → the period is already the month being filed (default: the last open month) → trial balance balanced → Download CSV/PDF. A number looks off → click the row → account card → click a line → the journal entry → its source → fix the source in its own drawer (that posts a reversal and a new entry by itself) → back.
- **Month end:** depreciation, accruals, a loan → New journal entry (drawer) → two or more lines, the difference reaches zero, Post → found at the top of the journal.
- **Year end:** every month closed → Close year → retained earnings carries the result; Reopen needs a reason.
- **Partner apps (Sondok, HR):** nothing to do unless an event is held; then one butter line says how many and links to the mapping. Mapping it posts the held events.

---

## 3. Flows (happy path, then the edges)

**F1 Trial balance** (QA `ledger.trial-balance`). Period (month or range, whole months, Levantine names), Accrual (default) / Cash, rows grouped Assets · Liabilities · Equity · Income · Expenses with Opening · Debit · Credit · Closing, totals row. Balanced shows nothing extra (status only when wrong); a difference shows a rose chip with the amount. Download CSV / PDF follow the period and basis. Edges: empty period (rows with opening only, or "No journal entries in تشرين الثاني 2026"); loading skeleton; unreachable with Retry; books not open → F8.

**F2 Drill down** (QA `ledger.drill-down`). TB row → Account card (opening row, lines with date, entry number, memo, source, debit, credit, running balance; foreign lines show original amount and rate as a second muted line) → click a line → Journal entry (lines, kind, actor, posted time 24-hour, source link, reversal link) → source link opens the existing record drawer. Back returns one level each time, to the row it came from (spatial consistency).

**F3 Manual journal entry** (QA `ledger.manual-entry`). New journal entry → drawer (document width, 760 px): date (default: the period's last open day), memo, lines (account picker searches code and name; debit or credit, typing in one clears the other; line memo; dimensions behind "More"), Add line, attachments (`AttachIcon`). Footer shows Debit total · Credit total · Difference; **Post is disabled until the difference is zero and there are two lines**. Post → drawer closes back to the New button, the journal shows the entry tinted (`row-flash`), toast "Journal entry 444 posted · Open". Edges: the draft keeps itself in the URL+session (survives interruptions); a closed month → field error under the date "Month closed"; network error → banner at the top of the drawer body, lines kept; double click → one entry (`Idempotency-Key`).

**F4 Refused line** (QA `ledger.manual-entry-refused`). Picking a control account (Customers, Suppliers, VAT, Cheques…) shows the field error "Control account: posts from the records only" under the line, and Post stays disabled. Picker lists them last with a lock mark (`LockIcon`, a symbol, not mirrored).

**F5 Reverse.** Only manual journal entries show Reverse (source entries change by editing the source). Reverse → in-place confirm in the drawer footer (date: today if open, else pick an open date) → posts the reversal, the entry shows "Reversed by 445". Not undoable (P4); the confirm names the entry and amount.

**F6 Mappings** (QA `ledger.mapping`). Chart of accounts · Posts to. Groups: Expense categories, Payment accounts, Income by VAT rate, Payment methods, Partner apps (by provider → event → role). Each row: what → account picker. Change saves on pick (quiet flash, Undo toast); applies from now on (no re-post). A role with no account and held events shows the butter count on that row only.

**F7 Held events.** One butter line in the banner slot when count > 0 ("1 held event · Map"), else nothing. List: app, event, date, total, the unmapped role → Map (jumps to F6 row). Month close is blocked while any are held for that month (server 409 `LEDGER_FINDINGS_OPEN`; the Close row says why in one line).

**F8 Open books** (Q3). States: not open → dry run → confirm with counts → replaying (progress n / total, "You can leave this page") → ready. Error: the job failed → rose line with Retry (resumes from cursor). Only accountants with a writing grant and Bookkeepers see the button; a read-only grant sees "Books aren't open" without it.

**F9 Year close** (QA `ledger.year-close`). Years list: 2026 (open months listed by name → Close disabled), 2025 closed on date with Reopen. Close → in-place confirm "Income and expense accounts open at zero in 2027; ₪ X to retained earnings" → closed. Reopen → reason required (CorrectionPane pattern).

**Permissions in every flow:** read-only grant (owner turned writing off, `readOnly` chip in the band) → every view readable, no New journal entry, no mapping pickers (plain text), no Close/Reopen/Open books.

---

## 4. State inventory

| Screen | States |
|---|---|
| Ledger tab / route | books not open (writer: button; reader: line only) · replaying (progress) · replay failed (Retry) · ready · flag off (tab absent) · owner (absent, 403) |
| Trial balance | loading · ready balanced · ready with difference (rose chip, never expected) · empty period · cash basis · unreachable · read-only |
| Account card | loading · lines · no lines in period (opening and closing only) · foreign-currency lines · archived account (neutral "Archived" chip; it is a fact the reader needs) |
| Journal | loading · rows · filtered empty ("No journal entries match") · new row flash |
| Journal entry | source (link) · manual (Reverse) · reversal (link to original) · reversed (link to reversal) · opening · year close · partner (app name, event id) · stale rate (butter line: "Rate from 27/11") |
| Manual entry drawer | empty draft (2 blank lines) · unbalanced (difference shown, Post disabled) · balanced · control-account line error · closed month error · posting (busy) · failed (banner) · posted (closes) |
| Chart · Posts to | list · editing a pick (saving) · saved (flash + Undo) · held role (butter count) · read-only |
| Held events | none (nothing shown) · n held |
| P&L / Balance sheet | loading · ready · empty · cash basis; the balance sheet shows "Result for the year" under Equity until year close |
| Close | months open (named) · all closed (Close year) · closed (Reopen) · blocked by findings / held events (one line) |

Placeholders the moments pass may fill (none required): `[D1 icon: ledger mark for the tab/✦ row]` (no ledger icon in the custom set; `StatementIcon` is the customer statement and must not be reused), `[D2 still: Books aren't open empty state]`, `[D3 motion: replay progress]`.

---

## 5. Copy deck (minimal; ar is the source; all ar goes through `arabic-copy-pass`, en through /slopmonster; he draft until MUT-689)

| Key | ar | en | he |
|---|---|---|---|
| tab | دفتر الأستاذ | Ledger | ספר ראשי |
| tb | ميزان المراجعة | Trial balance | מאזן בוחן |
| journal | دفتر اليومية | Journal | יומן כללי |
| pl | الأرباح والخسائر | Profit and loss | רווח והפסד |
| bs | الميزانية العمومية | Balance sheet | מאזן |
| accounts | دليل الحسابات | Chart of accounts | מפתח חשבונות |
| postsTo | يُرحَّل إلى | Posts to | נרשם לחשבון |
| close | الإقفال | Close | סגירה |
| card | كشف حساب الأستاذ | Account card | כרטסת חשבון |
| code / account | الرمز / الحساب | Code / Account | קוד / חשבון |
| opening / closing | افتتاحي / ختامي | Opening / Closing | פתיחה / סגירה |
| debit / credit | مدين / دائن | Debit / Credit | חובה / זכות |
| balance | الرصيد | Balance | יתרה |
| total | المجموع | Total | סה״כ |
| accrual / cash | استحقاق / نقدي | Accrual / Cash | מצטבר / מזומן |
| difference | الفرق {amount} | Difference {amount} | הפרש {amount} |
| download | تنزيل CSV · PDF | Download CSV · PDF | הורדה CSV · PDF |
| newEntry | قيد يومية جديد | New journal entry | פקודת יומן חדשה |
| entryTitle | قيد يومية {n} | Journal entry {n} | פקודת יומן {n} |
| date / memo | التاريخ / البيان | Date / Memo | תאריך / פרטים |
| addLine | إضافة سطر | Add line | הוספת שורה |
| attach | إرفاق ملف | Attach file | צירוף קובץ |
| post | ترحيل | Post | רישום |
| posted | رُحّل القيد {n} · فتح | Journal entry {n} posted · Open | פקודה {n} נרשמה · פתיחה |
| controlErr | حساب مراقبة: يُرحَّل من السجلات فقط | Control account: posts from the records only | חשבון בקרה: נרשם מהרשומות בלבד |
| monthClosed | الشهر مقفل | Month closed | החודש נעול |
| reverse | عكس القيد | Reverse | היפוך |
| reverseConfirm | عكس القيد {n} ({amount}) بتاريخ {date}؟ | Reverse journal entry {n} ({amount}) on {date}? | להפוך את פקודה {n} ({amount}) בתאריך {date}? |
| reversedBy / reverses | عُكس بالقيد {n} / يعكس القيد {n} | Reversed by {n} / Reverses {n} | הופכה בפקודה {n} / הופכת את {n} |
| source | المصدر | Source | מקור |
| kinds | من سجل · يدوي · عكسي · افتتاحي · إقفال السنة · تطبيق شريك | From a record · Manual · Reversal · Opening · Year close · Partner app | מרשומה · ידנית · היפוך · פתיחה · סגירת שנה · אפליקציה שותפה |
| held | {n} حدث معلّق · ربط | {n} held event(s) · Map | {n} אירועים ממתינים · שיוך |
| notOpen | الدفاتر غير مفتوحة | Books aren't open | הספרים לא נפתחו |
| openBooks | فتح الدفاتر | Open books | פתיחת ספרים |
| dryRun | {records} سجلًا منذ {month} | {records} records since {month} | {records} רשומות מאז {month} |
| replaying | {a} من {b} | {a} of {b} | {a} מתוך {b} |
| canLeave | يمكنك مغادرة الصفحة | You can leave this page | אפשר לעזוב את הדף |
| closeYear | إقفال السنة {y} | Close {y} | סגירת שנת {y} |
| openMonths | أشهر مفتوحة: {months} | Open months: {months} | חודשים פתוחים: {months} |
| yearConfirm | {amount} إلى الأرباح المحتجزة | {amount} to retained earnings | {amount} לעודפים |
| reopen | إعادة فتح | Reopen | פתיחה מחדש |
| resultForYear | نتيجة السنة | Result for the year | תוצאת השנה |
| empty | لا قيود في {period} | No journal entries in {period} | אין פקודות ב{period} |
| search (C) | ابحث عن حساب أو قيد | Search accounts or journal entries | חיפוש חשבון או פקודה |

No sentence explains double entry, the replay or why a line is refused beyond the one line; a guide (`?guide=ledger`) can come later if the pilot asks.

---

## 6. The three alternatives

| | A · Ledger tab with a report menu | B · Trial balance first, everything drills | C · Ledger workspace with search |
|---|---|---|---|
| Thesis | One more view in the client book; the side pane becomes a menu of nine ledger pages. | The trial balance is the home; account card, journal entry and source open as panes of one drawer; the rest are a four-way switch and drawers. | A route of its own per client, full width, a search bar for accounts and entries (`/`), tabs Journal · Accounts · Reports · Close, master-detail journal. |
| Best at | Familiar module menu (Hashavshevet, Rivhit); every page one click away. | The three-click drill (job 2) and VAT-month TB (job 1) with the source next to the number; nothing new to learn in the book. | Keyboard-first power use, two screens, jump to "1300" or "437" directly. |
| Costs | Nine menu items for a reader who mostly needs one; the side pane loses the period/downloads it has today; a page change per drill step loses the row. | Chart of accounts and mappings in a wide drawer (rare setup task, acceptable); the journal is one switch away rather than the home. | A second place to learn, a new route family and command bar to build and QA; leaves the book's side pane; search is less discoverable for an occasional reader. |
| Learns from | Hashavshevet menus, Xero's Accounting menu | Morning כרטסת per client, Qoyod TB, Xero drill to source | Hashavshevet keyboard entry, Odoo search |

### Recommendation: **B**
- **Purpose / Simplicity (WWDC 2026 #1, #6):** the jobs are "TB for the VAT month" and "find the cause in three clicks"; B makes the first the home and the second a straight line, and keeps everything else one level deeper (progressive disclosure).
- **Spatial consistency (§7) and Wayfinding:** each drill step is a pane in one drawer that slides in from the row and returns to it; Back walks the same path; the TB stays visible behind it, so "where am I" is never lost. A loses the row on every page change; C splits context between list and route.
- **Familiarity / Consistency (#4):** B reuses what the book already has: the view switch, the side pane (period, basis, downloads), the document-width drawer with ↑↓ through rows (MUT-1593), existing record drawers for the source. Nothing on the desk changes (Calm).
- **Agency with forgiveness (#2):** mapping changes save on pick with Undo; posting and reversing are the only confirms, because they cannot be undone (P4).
- **Feels physical (§1, §3, §4):** rows press on pointer-down; the drawer is the existing interruptible spring (damping 1.0, no bounce: nothing was flicked); reduced motion → 150 ms fade.
- Take from C into B, cheaply: `/` focuses an account picker in the TB header that jumps to an account card (no new route).

## 7. apple-design notes (apply to whichever is picked)
- **Response:** TB and card rows highlight on press; the drawer opens on the same frame; amounts are tabular Plex so columns don't jump when the period changes.
- **Feedback kinds:** status (replay progress, held count), completion (posted toast with Open), warning (stale rate, held events: butter), error (control account, closed month: inline under the field; network: banner). Validate inline: the difference updates on every keystroke.
- **Grouping and mapping:** the difference sits beside Post, the thing it gates; Debit and Credit totals align under their columns.
- **Craft:** debit and credit columns in the reading direction's order (Debit first at the start side in every language: in RTL the Debit column is the rightmost amount column, as Arabic ledgers print); amounts in `<bdi>`, never `dir="ltr"`; negative closing shown in the Credit sense rather than a minus.
- **Wayfinding:** the band keeps the client name and ‹ › stepping; the drawer title names the account or entry number; Escape closes one level.
- **Accessibility:** tables are real `<table>`s with `scope` headers; the difference is announced (`aria-live="polite"`); Post's disabled state has the reason as its description; 44 px rows; contrast per the tokens.

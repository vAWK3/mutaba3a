# MUT-790 UX: income and expenses from an uploaded statement

ux-architect, 2026-12-03. Inputs: `shape.md`, `research.md`, MUT-791 (reader), MUT-437 (matcher), MUT-657 (Home), MUT-660 (To issue), phone Recent strips (MUT-660 D3). Wireframes: `wireframes.html` (A/B/C). **Recommended: A, with B's "decide first" ordering inside it.** Pending Basel's pick; everything below is written for A, with notes where B or C differ.

## 1. Information architecture

### Objects and names

| Object | ar | en | he (portal, MUT-686, pending Basel) | What it is |
|---|---|---|---|---|
| Statement | كشف حساب | Statement | דף חשבון | One uploaded PDF and its read (MUT-791 `bank_statement_reads`) |
| Statements (place) | كشوفات الحساب | Statements | דפי חשבון | Spent › Statements tab |
| Row | سطر | Row | שורה | One line of the statement (date, description, signed amount, currency, rowKey) |
| Choice (per row) | مصروف · دخل · ربط بقيد موجود · تخطٍّ | Expense · Income · Link to existing · Skip | הוצאה · הכנסה · קישור לרשומה קיימת · דילוג | The decision stored per rowKey (MUT-792) |
| Unreadable row | تعذّرت قراءته | Couldn't read | לא נקרא | MUT-791 unreadable row with its raw text |
| Needs receipt | ينقصها إيصال | Needs receipt | חסרה קבלה | Expenses added from a statement with no receipt yet |
| Needs invoice | ينقصها فاتورة | Needs invoice | חסרה חשבונית | Income from a statement on a profile **without** invoicing; with invoicing it lands in the existing **To issue** (MUT-660) instead |
| From statement (mark) | من الكشف | From statement | מדף החשבון | Entry source, shown as a small chip |

No new word for "reconcile", "import" or "bank feed" anywhere in the UI.

### Where it lives

**Portal** (destination Spent, which already has Expenses · Groups · Receipts · Bills):
- `Spent › Statements` `/p/:id/expenses/statements`: drop zone + the list of statements (status, rows, deletion date).
- `/p/:id/expenses/statements/:readId`: reading → review → summary (one address; state from the read).
- `Spent › Needs receipt` `/p/:id/expenses/needs-receipt`: the list (shown only when it has items or the flag is on and a statement was ever confirmed).
- Home › Waiting for you: **Needs receipt · N** group (count, up to 3 rows, no amounts) and **Statement to review · N rows** while a read is DONE and unconfirmed. Hidden at 0, like every Home group.
- Home › Add lane: **Add statement** link under Add receipt.

**Phone** (Flutter):
- Receipts tab `+` menu: **Statement** (Files picker, PDF).
- Share sheet: a PDF shared to MTB3A asks once **Receipt · Statement** (only for PDFs; images stay receipts).
- Recent: strips under the month card, same `_Strip`: **Statement · N to review** and **N need a receipt**, beside To file / To issue / Bills.
- Statement review screen and Needs receipt screen pushed from those strips.

### Links
Statement row → existing entry (Link) opens that entry. Summary → Needs receipt list. Needs receipt row → the expense (drawer on portal, detail on phone). Income added with a client on an invoicing profile → appears in To issue (existing). Statements list row → its review or summary.

## 2. Journey

**First time (portal, end of month).** Basel-like freelancer gets the Isracard PDF by mail on the laptop → Home shows Add statement under Add receipt (flag on) → drops the PDF → "Reading… 2 of 6 pages" (can leave; Home shows the read when done) → review opens with *To decide* on top (1 row "In or out?"), then *To add* (expenses with categories, income with suggested client), *Already in your books* (linked to the receipts they scanned), *Skipped* (own transfers, card total), *Couldn't read* (1 row with its text) → corrects two categories → **Confirm** → summary counts, file deleted → **6 need a receipt** → attaches two PDFs from Downloads; the rest wait.

**Same week (phone).** Recent shows **4 need a receipt** → taps → camera on the fuel receipt in the car → attached, strip says 3.

**Hundredth time.** Next month's card statement: rows already added from last month's file are recognised by rowKey and preselected Skip ("Added from October's statement"); the person checks *To decide*, presses Confirm. Under a minute.

**Interrupted.** Closes the tab mid-review → choices are saved per row → Home shows "Statement to review" → reopens where they were. Not confirmed in 7 days → the read and file are deleted by the sweep; the statements list shows the date it will be deleted from the start.

## 3. Flows

### F1 Upload
1. Entry: Spent › Statements drop zone, Home Add statement, phone Receipts `+` › Statement, phone share sheet (PDF → Receipt · Statement).
2. Client checks type (PDF only) and size before sending; a non-PDF is refused with its name (`STATEMENT_FILE_TYPE`).
3. Starter at the scans cap → `PlanLimitNotice` (existing `planLimit.scans.*`), nothing stored. One read = one scan; no meter shown otherwise.
4. Same file again → opens the earlier read (server returns it); no new scan, no message needed.
5. More than one PDF dropped → each becomes its own statement in the list; the first opens.

### F2 Reading
- Shows statement kind once known (card ••4821 / bank ••6127), `pagesDone of pagesTotal`, a progress bar (brand loader, MUT-206; no new motion).
- Leaving is fine: the statements list row says Reading; Home's group appears when DONE. Phone: a local notification is **not** sent (calm); the strip appears on next open.
- FAILED → error state with the reason in words and two ways on: **Another file**, **Add by hand** (opens the expense drawer).

### F3 Review (A: a table page using the width)
Sections, in this order, each with a count, empty ones hidden:
1. **To decide** (لتقرّر): `sign_unknown` rows. Preselected **Skip**, highlighted, chip "In or out?". The person sets Expense or Income or leaves Skip. Never guessed.
2. **To add**: suggested Expense (category from vendor defaults/past choices, MUT-775) or Income (client suggested from past payments with the same description; none → **No client**, allowed, see Q1).
3. **Already in your books**: MUT-437 matches, preselected **Link to existing**, showing the entry ("Printing paper · 9 Nov · receipt"). Several candidates → the closest preselected; the cell lists the others.
4. **Skipped**: transfers between own accounts, the card's monthly total on a bank statement, rows added from an earlier statement (rowKey seen). (Refunds are not skipped: they go to To add as a negative expense, linked to the original when the matcher finds it.)
5. **Couldn't read**: raw text and page; **Add by hand** opens the drawer prefilled with what was read; otherwise ignored. If a card section's printed total doesn't match the rows read, one line above the table: "Rows read: ₪1,047.10 · Statement says ₪1,123.06" (a check, not a home total).

Per row: date, description as printed (`dir=auto`), amount with currency (`<bdi>`, original currency under it for foreign purchases: "$59.99 → ₪224.36"), the choice (menu: Expense / Income / Link to existing / Skip), then the field that choice needs (category for Expense, client for Income, the entry for Link). Editing: description and date are editable inline on Expense/Income rows (click the cell); amount is not editable (it's the bank's), currency follows the row.

Bulk: select rows → set choice / category for all selected. Keyboard: ↑↓ move, E I L S set choice.

Footer (sticky): counts "6 expenses · 2 income · 2 linked · 5 skipped" and **Confirm**. Disabled only while a row in To decide has a choice that's incomplete (Income chosen but no client is *not* incomplete).

Undo instead of "are you sure": after Confirm the summary offers **Undo** for 10 s (server reverses the transaction; file already deleted, choices kept). After that, each entry is edited or deleted as usual.

### F4 Confirm (one action)
One transaction (MUT-792 Confirm ticket): creates expenses and income marked From statement, links the matched rows (attaching nothing; the existing entry gets the statement source), stores skips, deletes the file. Offline → button reads "Offline · Confirms when you're back online" and queues (idempotent per read). Partial failure is impossible by design (one transaction); a failure says "Nothing was added. Try again."

### F5 Summary
Counts only: Added 6 expenses · 2 income · Linked 2 · Skipped 5. "The statement file is deleted." Primary: **6 need a receipt** (if any) → Needs receipt list. Secondary: Back to Statements. No sums.

### F6 Needs receipt / invoice
- List of entries From statement with no ready receipt, newest first, grouped by statement month. Row: description, date, amount, category; **Attach** (portal: file picker or drop on the row; phone: Camera · Files), **No receipt** (marks it; row leaves the list, Undo toast; filter "No receipt" to bring back).
- Attaching uploads into the existing receipts library with `target: {kind:'expense', expenseId}` (MUT-436 path) — it **updates the existing entry**, never creates one. A receipt scanned elsewhere that the matcher ties to one of these expenses removes it from the list too.
- Income: invoicing profiles → To issue (existing, reason RECORDED_ELSEWHERE / no client). Non-invoicing profiles → a *Needs invoice* section in the same list with Attach / No invoice.
- Empty: "Nothing needs a receipt." with no art (calm).
- Phone: Recent strip "N need a receipt" → list; row → sheet with Camera (primary) and Files.

### F7 Edges
| Case | What the person sees |
|---|---|
| Second device | Choices are server-side per rowKey; the other device opens the same state. Confirm on one → the other shows the summary on refresh |
| Shared account / accountant | Accountant reads statements list and reviews read-only (store guard `expenses` read); no Confirm |
| Another profile | Upload goes to the profile in the pill; the review header names it |
| 7-day expiry | List row shows "Deleted on 10 Dec"; after it, the row is gone, no message |
| Flag off / local mode | No Statements tab, no Add statement link, no strips |
| A duplicate across two statements of different kinds (bank card-total line vs card statement rows) | Card total on the bank statement is preselected Skip, chip "Card total" |
| USD purchase on an ILS card | Row shows both; the expense is recorded in the charged ILS with the original USD noted (matcher R7 already handles cross-currency) |
| Refund | Negative expense; linked to the original expense when the matcher finds it (chip "Refund · Zara · 3 Nov") |

## 4. State inventory

| Screen | States |
|---|---|
| Statements (portal tab / phone list) | empty (drop zone + art slot S1), list (Reading / To review N rows / Confirmed / Couldn't read), uploading (per-file progress), refused type, plan limit, offline (drop zone disabled, "Offline"), flag off (absent) |
| Reading | page n of t, kind known/unknown, failed (unreadable · too large · too many rows · extract failed · timed out), offline (last known progress, "Offline") |
| Review | normal, has To decide, nothing to decide (section hidden), all already in books (Confirm still marks the statement done), unreadable rows, total mismatch, read-only (accountant), offline (choices queue; Confirm queues), confirming (button spinner), confirm failed |
| Summary | with needs-receipt, without, undo window, undone |
| Needs receipt | list, attaching (row progress), attached (row leaves, toast), no receipt (row leaves, Undo), empty, offline (Attach disabled on portal; phone queues the photo in the existing outbox) |
| Home groups | Statement to review (hidden at 0), Needs receipt (hidden at 0), both hidden in local mode |
| Phone strips | same two, hidden at 0 |

## 5. Copy deck (minimal; he pending Basel per MUT-686)

| key | ar | en | he |
|---|---|---|---|
| statements | كشوفات الحساب | Statements | דפי חשבון |
| addStatement | إضافة كشف | Add statement | הוספת דף חשבון |
| drop | أفلت كشف الحساب هنا | Drop a statement here | שחררו כאן דף חשבון |
| dropHint | PDF، حتى 20 صفحة | PDF, up to 20 pages | PDF, עד 20 עמודים |
| chooseFile | اختيار ملف | Choose file | בחירת קובץ |
| reading | جارٍ القراءة… | Reading… | קורא… |
| pages | {done} من {total} صفحات | {done} of {total} pages | {done} מתוך {total} עמודים |
| kindCard / kindBank | بطاقة ••{last4} / حساب ••{last4} | Card ••{last4} / Account ••{last4} | כרטיס ••{last4} / חשבון ••{last4} |
| deletesOn | يُحذف في {date} | Deleted on {date} | יימחק ב-{date} |
| toReviewRows | {n} سطر للمراجعة | {n} rows to review | {n} שורות לבדיקה |
| confirmed | مؤكَّد | Confirmed | אושר |
| secDecide | لتقرّر | To decide | להחלטה |
| secAdd | للإضافة | To add | להוספה |
| secInBooks | موجودة في دفاترك | Already in your books | כבר בספרים |
| secSkipped | متروكة | Skipped | מדולגות |
| secUnreadable | تعذّرت قراءتها | Couldn't read | לא נקראו |
| chExpense / chIncome / chLink / chSkip | مصروف / دخل / ربط بقيد موجود / تخطٍّ | Expense / Income / Link to existing / Skip | הוצאה / הכנסה / קישור לרשומה קיימת / דילוג |
| why.sign | داخل أم خارج؟ | In or out? | נכנס או יצא? |
| why.own | بين حساباتك | Between your accounts | בין החשבונות שלך |
| why.cardTotal | مجموع البطاقة | Card total | סך הכרטיס |
| why.dup | أُضيف من كشف {month} | Added from {month}'s statement | נוסף מדף {month} |
| why.refund | استرجاع · {entry} | Refund · {entry} | זיכוי · {entry} |
| noClient | بلا عميل | No client | ללא לקוח |
| addByHand | إضافة يدويًا | Add by hand | הוספה ידנית |
| totalMismatch | الأسطر المقروءة: {read} · في الكشف: {printed} | Rows read: {read} · Statement says {printed} | שורות שנקראו: {read} · בדף: {printed} |
| counts | {e} مصاريف · {i} دخل · {l} مربوطة · {s} متروكة | {e} expenses · {i} income · {l} linked · {s} skipped | {e} הוצאות · {i} הכנסות · {l} מקושרות · {s} מדולגות |
| confirm | تأكيد | Confirm | אישור |
| offlineConfirm | غير متصل · يُؤكَّد عند عودة الاتصال | Offline · Confirms when you're back online | לא מחובר · יאושר כשהחיבור יחזור |
| confirmFailed | لم يُضف شيء. حاول مجددًا. | Nothing was added. Try again. | לא נוסף דבר. נסו שוב. |
| doneTitle | تمّ | Done | בוצע |
| fileDeleted | حُذف ملف الكشف. | The statement file is deleted. | קובץ הדף נמחק. |
| undo | تراجع | Undo | ביטול |
| needsReceipt | ينقصها إيصال | Needs receipt | חסרה קבלה |
| needsReceiptN | {n} ينقصها إيصال (plural via tp) | {n} need a receipt | ל-{n} חסרה קבלה |
| needsInvoice | ينقصها فاتورة | Needs invoice | חסרה חשבונית |
| attach | إرفاق | Attach | צירוף |
| camera / files | تصوير / ملفات | Camera / Files | מצלמה / קבצים |
| noReceipt | لا إيصال لها | No receipt | אין קבלה |
| attached | أُرفق الإيصال | Receipt attached | הקבלה צורפה |
| needsEmpty | لا شيء ينقصه إيصال. | Nothing needs a receipt. | אין מה להשלים. |
| fromStatement | من الكشف | From statement | מדף החשבון |
| err.title | تعذّرت قراءة هذا الكشف | Couldn't read this statement | לא ניתן לקרוא את הדף |
| err.unreadable | الملف غير واضح | The file isn't clear | הקובץ לא ברור |
| err.too_large | أكثر من 20 صفحة | More than 20 pages | יותר מ-20 עמודים |
| err.too_many_rows | أكثر من 2000 سطر | More than 2,000 rows | יותר מ-2,000 שורות |
| anotherFile | ملف آخر | Another file | קובץ אחר |
| typeRefused | {name} ليس PDF | {name} isn't a PDF | {name} אינו PDF |
| statementToReview (Home/strip) | كشف للمراجعة · {n} سطر | Statement · {n} rows to review | דף לבדיקה · {n} שורות |
| shareChoice (phone) | إيصال · كشف حساب | Receipt · Statement | — (phone has no he) |

Plurals through `tp()` (Arabic six forms) and ARB plural on the phone. Month names Levantine (تشرين الثاني). Statement text stays as printed (`dir=auto`).

## 6. Decisions

| # | Decision | Principle | Research |
|---|---|---|---|
| U1 | Everything preselected; one **Confirm** for the statement | 3 Fewest decisions | QBO Add on suggestion; Xero "OK ×5381" thread |
| U2 | *To decide* first, only for `sign_unknown`; never guess a sign | 3 + 5 Calm (loud only for real problems) | Xero wrong auto-match complaints |
| U3 | Own transfers, card totals, earlier-statement rows preselected Skip with a reason chip | 2 Nothing to set up | Xero transfer pain |
| U4 | Income without a client is allowed ("No client"), not blocking | 3; existing model (MUT-660 N1) | — |
| U5 | Undo after Confirm, no confirm dialog | 3 Undo instead of "are you sure" | QBO undo from posted |
| U6 | Needs receipt is a list with Attach / No receipt; no push per item | 5 Calm; 1 Starts where they are (phone camera) | Dext paperwork, Wave filter |
| U7 | Income on invoicing profiles flows into To issue, no second list | 8 Says only what's needed; one place per job | — |
| U8 | Choices saved per row; Home and the phone strip bring the person back | 4 Survives interruptions | — |
| U9 | Deletion date shown from the first moment | 8 (a date is what they need to act) | — |
| U10 | No sums on Home or the summary; amounts only per row | Product rule (no totals on home) | — |
| U11 | PDF shared to the phone asks Receipt · Statement once | 1 Starts where they are | Morning WhatsApp intake |
| U12 | Statement text kept as printed (Hebrew rows in an Arabic UI) | 7 Arabic first, honest data | — |

## 7. Answers to shape.md's open questions

1. **Income without client**: suggest from past payments with the same description; with no match, add it with **No client** (already a valid state: MUT-660 N1, `documentsDue.noClient`). Requiring a client would block the one-action Confirm. Pushback on the Shape's recommendation.
2. **sign_unknown / own transfers**: agree: Skip preselected. sign_unknown at the top under *To decide*; own transfers and the card's total go to *Skipped* with a reason chip (they're confident, not questions).
3. **Needs receipt list**: Spent › Needs receipt (portal) + Home "Waiting for you" group with a count + phone Recent strip. Income → To issue on invoicing profiles.
4. **Portal language**: ar + en + he; he strings drafted above, pending Basel.
5. **Phone review in v1**: yes, the same sections and Confirm, choices edited in a sheet. Statements reach people on the phone (mail, WhatsApp). Ship after the portal (MUT-795).

## 8. Product rules this design pushes on

- Shape Q1 (client required) conflicts with the existing "No client" income and with Confirm in one action → U4.
- Alternative C splits Confirm into per-group actions on Home; that breaks "Confirm in one action". C keeps a single "Confirm statement" button to respect it, which makes the Home group large.
- "No totals on home": the total-mismatch check line is on the statement page only, never on Home.
- 7-day retention: an unconfirmed review disappears silently on day 7. Showing the date (U9) is the minimum; a reminder on day 6 would need a reminder-cap decision (not proposed).

## 9. Assets

One: **S1 empty-state illustration** for Statements (portal tab and phone list), brief in `claude-design-brief.md`. Reading progress uses the existing brand loader (MUT-206). No new icons beyond the generated set (statement icon: use the existing document icon until Claude Design adds one in S1's pass, optional).

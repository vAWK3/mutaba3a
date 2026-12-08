# MUT-1402 wave 3 UX: "How was it paid?" (MUT-1420) and Bills / Needs receipt (MUT-1423)

epic-ops ux-architect, 2026-12-08. Inputs: `plan.md` (D1-D13), `research.md`, nav-shell plan (§10 model A,
§11 words option 1, §13 picks), portal code on `feature/mut-1418-expenses-one-page`, phone code on
`origin/mac-main`. Wireframes: `wireframes.html` (A, B, C; desktop 1120 wide + phone 375 pt; ar/en; light/dark;
seven moments; four people; four states). **Recommendation: A.** Waits for Basel's pick; the refinement and the
`/apple-design` pass come after it.

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Where |
|---|---|---|---|---|
| The question | كيف دفعت؟ | How was it paid? | איך שולם? | review form, Log expense drawer, keypad (A); a step after saving (B); the list (C) |
| Answer: cash | نقداً | Cash | מזומן | |
| Answer: card | بطاقة | Card | כרטיס אשראי | |
| Answer: cheque | شيك | Cheque | צ'ק | records the method only until MUT-1443 / MUT-1424 |
| Answer: bank transfer | تحويل بنكي | Bank transfer | העברה בנקאית | |
| Answer: not paid yet | لم تُدفع بعد | Not paid yet | טרם שולם | makes a **Bill** due on bill date + profile days |
| No answer | لاحقاً | Later | אחר כך | a button only in B; in A and C, no choice = Later |
| Bill (payable) | فاتورة | Bill | חשבון | Expenses › Bills |
| Supplier receipt (proof of payment) | إيصال | Receipt | קבלה | attached to the paid expense |
| Paid, no proof | ينقصها إيصال | Needs receipt | חסרה קבלה | Expenses › Needs receipt |
| Due-days setting | تستحق الفواتير بعد | Bills due after | חשבונות לתשלום אחרי | This profile (owner) |

Expenses views (Basel, §13): للمراجعة · فواتير · إيصالات · ينقصها إيصال / To review · Bills · Receipts · Needs receipt /
לבדיקה · חשבונות · קבלות · חסרה קבלה. Bills and Needs receipt are views of `/p/:id/expenses?view=bills|needs`
(MUT-1418), never pages.

### Entry points

- **Phone, at the counter:** Capture scan → To review → Checklist sheet (A: the question is the top row).
- **Phone, quick log:** Capture keypad, kind Expense (A: one row of answers above the keys).
- **Portal, batch:** Expenses › To review › review page; Expenses › "Log expense" drawer.
- **Paying:** Bills row "Pay" (portal and phone) → Record payment (drawer pane `?bill=&billPane=pay` / phone sheet).
- **Later:** Books check group "How was it paid? · n" (MUT-1422); Needs receipt view; Home's existing Needs receipt
  line (count only, no totals on Home).
- **Setting:** profile chip › This profile › "Bills due after [30] days".

### Links

Answer Not paid yet → the new bill (toast "Now a bill · due 7 Jan", Open). Pay → the bill's payment → its posted
expense → Needs receipt until a receipt or No receipt. Needs receipt row "Bill" → the bill drawer.

## 2. Journey

- **Rana, designer, first time (phone):** buys paper at Al-Quds Stationery, scans. The checklist opens with "How was
  it paid?" on top, nothing chosen. She taps Cash, Add. The next time at the same shop Cash is already chosen
  ("As last time"): zero taps.
- **Rana, the hundredth time:** a Ramallah Print House חשבון עסקה. The reading (MUT-1421) pre-selects Not paid yet;
  the button already says Save bill, the due line says "Due 7 Jan". She taps Save bill. Three weeks later Home's
  Bills due shows it; she opens Bills, Pay, Bank transfer, uploads the קבלה the printer emailed in the same form (A)
  or leaves the slot empty and it waits in Needs receipt.
- **Month end, desktop:** 20 PDFs. Batch approve never asks (D7). Afterwards Books check shows "How was it paid? · 14";
  one tap each, statement rows pre-answered. Needs receipt filtered by Supplier = Bezeq, Date = Last month.
- **The accountant** sees `paidWith` on the expense read and the Needs receipt list per client; nothing new to learn.

## 3. Flows (recommended A; B and C differences noted)

### F1 Scan review (phone Checklist sheet, portal review page)
1. Opens on the receipt. Top rows: the ones needing the person (D1 of MUT-537); "How was it paid?" is one of them when
   nothing is pre-selected; when pre-selected it sits with the read rows, chosen, marked "As last time" / "From the receipt".
2. Paid answer → Approve and file (portal) / Add (phone) records the expense with `paidWith`.
3. Not paid yet → Category and Customer rows fold away (a bill has neither), the due line appears
   ("Due · On the bill date · 30 days · 60 days · Due 7 Jan"), the button reads **Save bill**. Save creates the bill and
   files the receipt to it (existing `createBill` with receipt). This replaces the Expense · Bill switch (ADR-361 D1).
4. No answer → saves as today, `paidWith` null (Later).
5. Next receipt, as today.
- B: Approve as today, then the same page/sheet shows the question as big rows + Later; Not paid yet → Save bill via make-bill.
- C: Approve as today, nothing asked.

### F2 Typed expense (Log expense drawer)
Same row under the fields; Not paid yet → Save bill, due line, Category/Customer fold. If a Customer was set, choosing
Not paid yet keeps the customer field shown with a field error "A bill has no customer" only on Save (never silently drop).
B: the drawer swaps to the question pane after Save (DESIGN.md "panes inside a drawer"). C: Save only.

### F3 Quick log (phone keypad)
One horizontally scrolling row of answers between the kind toggle and the keys; nothing pre-selected (no vendor
yet); last answer on this phone is **not** pre-selected (it would guess silently). Not paid yet → the due line and
Save bill. B: after the save moment closes, a quiet offer for 8 s (IssueOffer timing, MUT-648) with the answers; gone = Later.

### F4 Answering later
Books check group "How was it paid? · n" (MUT-1422), one row per expense with the answer buttons; a statement row
is pre-selected Bank transfer (Card for a card statement); a tap answers and removes the row with Undo. Not paid yet
here calls make-bill (toast "Now a bill · due …", Undo). C: the Receipts view gets a Paid with column with a dotted
suggestion (vendor's last answer) to confirm in one tap, Other… for the rest, and selection → "Paid with…" bulk.

### F5 Pay a bill → the receipt
1. Bills row Pay → Record payment: amount (what is left), date (today), Method: Bank transfer · Cash · Card · Cheque
   (default the vendor's last, else Bank transfer, as the phone already remembers), Reference (portal).
2. A: an optional **Receipt** slot in the same form (Upload; phone Scan · Upload). Record payment posts the payment,
   then files the file onto `receiptAsk.expenseIds[0]`. Empty slot → the posted expense appears in Needs receipt.
3. B: Record payment, then the drawer/sheet moves to "Add the receipt" (Upload / Scan) with Later (plan D10).
4. C: Record payment only; the paid row carries "Needs receipt".
5. Cheque: records the method only (D5); MUT-1424 adds its step after it later.

### F6 Bills view
Opens on Open; per-currency We owe · Overdue strip and aging (never summed, ADR-004); filters Open · Overdue · Paid,
currency tabs, **Supplier** (combobox of the profile's vendors) and **Date** (presets This month · Last month ·
VAT period · This year + custom, reusing `receiptDatePresets`), all in the URL (`supplier=`, `date=`/`from=`/`to=`).
Row: supplier (+ title), due date, tone (rose late, butter ≤ 7 days, none later, mint paid), amount, left, **Pay**
(sticky end on narrow widths). Paid filter shows a butter "Needs receipt" chip on a paid bill without proof, whose
action goes to Needs receipt filtered to it.

### F7 Needs receipt view
Every paid expense without proof of payment and not waived (MUT-1448 rule), newest first, grouped by month;
row: supplier, date, method, source (Bill / From statement), amount; Attach (portal) / Camera · Files (phone) and
No receipt with Undo. Same Supplier and Date filters. C adds selection → No receipt in bulk.

### F8 Due days setting
This profile › "Bills due after [30] days" stepper (0-365; ±15 steps, typing allowed). The bill form's chips become
On the bill date · N days · 60 days (N = the setting; when N is 60, the third chip is 90).

## 4. Edges

| Edge | Behaviour |
|---|---|
| Personal profile | No question anywhere, no Bills view (recommended, D6). `paidWith` stays null; Books check never lists them. |
| Firm submitter without bills write (and accountant) | The four paid answers only; no Bills view. A חשבון עסקה they scan: they leave it unanswered; the owner sees it in To approve and answers Not paid yet there. |
| Signed-out local mode | The four paid answers only; no Bills, no Needs receipt (server views). `paidWith` lives in the local store and goes in the file export. |
| Offline (phone) | Paid answers queue with the expense. Not paid yet is disabled with "Offline" on the button (make-bill/createBill need a connection) unless the builder confirms the phone's bill queue can create offline; Pay works offline as today (`billSavedOffline`), the receipt slot queues the file. |
| Batch approve | Never asks (D7); those stay unanswered → Books check. C answers them in bulk. |
| Posted expense (from a bill payment) | No question: its method is the payment's, shown read-only "Bank transfer · Bill". It can take a receipt or No receipt (MUT-1448). |
| Statement-made expense | Pre-selected Bank transfer (Card when the statement is a card statement); Not paid yet not offered (make-bill refuses FROM_STATEMENT). |
| Closed month | A closed-month banner; Not paid yet disabled (make-bill refuses); paid answers: see question Q3. Record payment into a closed month refused as today (ClosedMonthNotice). |
| Partial payment | Each payment posts its own expense and asks for its own receipt (A: slot per payment). |
| Bill with a customer | make-bill refuses; A/B show the field error before saving. |
| Two devices | `paidWith` answered on the phone shows on the portal at next read; Books check row disappears. |
| Undo | Every list answer and No receipt has Undo in the toast; Save bill toast has Open; make-bill from a list has Undo (reverses within the window). |

## 5. State inventory

| Screen | States |
|---|---|
| Review (portal/phone) | loading reading; read, no pre-selection (question needs you); pre-selected (marker); Not paid yet (due line, Save bill); offline (Not paid yet off); closed month (banner, Not paid yet off); filed (read-only, method shown); error banner (existing) |
| Log expense drawer | create; Not paid yet; customer conflict error; edit (question shows the saved answer; changing to Not paid yet = make-bill); posted (read-only method); read-only lapse |
| Keypad | no answer; answer chosen; Not paid yet + due; offline; B: offer shown / timed out |
| Record payment | form; receipt slot empty / file chosen / file failed (A); B receipt step; paid in full beat; partial; closed month; refused (banner); offline queued (phone) |
| Bills view | loading; Open / Overdue / Paid; one or more currencies; Supplier/Date filtered; empty (bills-empty scene, exists); filtered empty ("—"); not available (role/personal/local: view hidden) |
| Needs receipt view | loading; rows by month; filtered; empty ("Nothing needs a receipt."); offline (no actions); waived with Undo; attach failed |
| Books check group | n rows; answering (Undo); none (group hidden) |
| Due days setting | value; saving; refused (out of range) |

## 6. Copy deck (minimal)

| Key | ar | en | he |
|---|---|---|---|
| question | كيف دفعت؟ | How was it paid? | איך שולם? |
| cash / card / cheque / bank | نقداً / بطاقة / شيك / تحويل بنكي | Cash / Card / Cheque / Bank transfer | מזומן / כרטיס אשראי / צ'ק / העברה בנקאית |
| unpaid | لم تُدفع بعد | Not paid yet | טרם שולם |
| later (B only) | لاحقاً | Later | אחר כך |
| asLast | مثل المرة الماضية | As last time | כמו בפעם הקודמת |
| fromReceipt (exists) | من الإيصال | From the receipt | מהקבלה |
| due chips (exist) | في تاريخ الفاتورة · {n} يومًا | On the bill date · {n} days | בתאריך החשבון · {n} ימים |
| dueOn (exists) | تستحق في {date} | Due {date} | לתשלום ב-{date} |
| saveBill | حفظ الفاتورة | Save bill | שמירת חשבון (today "שמירת חשבונית": change) |
| nowBill toast | صارت فاتورة · تستحق في {date} | Now a bill · due {date} | נוצר חשבון · לתשלום ב-{date} |
| receipt slot (A) | الإيصال | Receipt | קבלה |
| upload / scan | ارفع / صوّر | Upload / Scan | העלאה / סריקה |
| addReceipt (B) | أضف الإيصال | Add the receipt | הוספת הקבלה |
| paidDone (exists) | سُجّلت الدفعة | Payment recorded | התשלום נרשם |
| receiptFiled | أُرفق الإيصال | Receipt attached | הקבלה צורפה |
| pay (row) | ادفع | Pay | תשלום |
| supplier filter | المورّد · كل الموردين | Supplier · All suppliers | ספק · כל הספקים |
| date filter | التاريخ · هذا الشهر · الشهر الماضي · فترة الضريبة · هذه السنة | Date · This month · Last month · VAT period · This year | תאריך · החודש · החודש הקודם · תקופת מע״מ · השנה |
| paidWith (C column) | دُفعت بـ | Paid with | שולם ב |
| booksCheck group | كيف دُفعت؟ · {n} | How was it paid? · {n} | איך שולם? · {n} |
| needs chip | ينقصها إيصال | Needs receipt | חסרה קבלה |
| offline | بلا اتصال | Offline | אין חיבור |
| noCustomer error | ليس للفاتورة زبون | A bill has no customer | לחשבון אין לקוח |
| billDays setting | تستحق الفواتير بعد {n} يوم | Bills due after {n} days | חשבונות לתשלום אחרי {n} ימים |

Hebrew bills strings to fix in the same ticket (research: never call an unpaid bill חשבונית): `hosted.bills.add`
"הוספת חשבונית ספק" → "הוספת חשבון", `hosted.bills.save` "שמירת חשבונית" → "שמירת חשבון". Final wording on the Review Desk.

## 7. Decisions and principles

1. **Ask where the facts are (A).** The receipt is in hand at the review; the answer costs one tap or none. *Starts where they already are; fewest decisions.* (QuickBooks/Wave split bill vs expense first; Dext asks inside the item.)
2. **The route shows before saving.** Not paid yet turns the button into Save bill with the due date; nothing becomes a bill unseen. *Fewest decisions, undo over confirm.*
3. **No answer is an answer.** No Later button in A (nothing chosen = Later); never blocks Save. *Calm; survives interruptions.* (Ramp's honest exit.)
4. **Pre-select only from evidence:** the vendor's last answer, the document's reading, the statement. Never the phone's last-used method on the keypad. Marked with its source like any prefilled field. *Nothing to set up.*
5. **Receipt in the payment form, optional (A).** The קבלה often arrives with or right after the transfer; a slot costs nothing when empty, and Needs receipt is the only chase surface. *Calm; one place to catch up.*
6. **One chase list.** Needs receipt and Books check, no new pushes. *Calm* (Ramp's push is off by default).
7. **Methods are words.** No icon exists in our sets; text choices are clearer anyway. *Says only what's needed;* RULES §4.
8. **Arabic first.** Answers read right to left in the order people say them (نقداً first); amounts in `<bdi>`, Levantine months, 24-hour.
9. **44 pt targets** for every answer; the keypad row scrolls rather than shrinks. *Accessible.*

## 8. Alternatives (wireframes)

- **A · Ask in the form (recommended).** Best: fewest steps, route visible before save, highest answer rate. Costs: one more row on review and keypad. Learns from QuickBooks/Wave, Dext, MUT-1027.
- **B · Ask right after saving.** Best: forms untouched, mirrors IssueOffer. Costs: always an extra screen; Not paid yet needs make-bill on a saved expense. Learns from IssueOffer, Ramp.
- **C · Never ask, answer in the list.** Best: calmest, bulk on desktop. Costs: lowest answer rate, the counter moment lost. Learns from Dext inbox, Ramp Missing items, Xero.

Refinement candidate if A is picked: take C's bulk "Paid with…" into the Receipts selection bar (it already exists, MUT-1331) for the batch-approved rows.

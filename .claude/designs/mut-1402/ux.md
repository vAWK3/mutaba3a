# MUT-1402 wave 3 UX: "How was it paid?" (MUT-1420) and Bills / Needs receipt (MUT-1423)

epic-ops ux-architect, 2026-12-08. Inputs: `plan.md` (D1-D13), `research.md`, nav-shell plan (§10 model A,
§11 words option 1, §13 picks), portal code on `feature/mut-1418-expenses-one-page`, phone code on
`origin/mac-main`. Wireframes: `wireframes.html` (A, B, C as Basel saw them; kept unchanged). **Basel picked A (2026-12-08)** and said yes to
the four rules (§0). The refined A is `wireframes-a.html` (A only, same toggles). Payment accounts (MUT-1472) are a new
pick: `accounts-wireframes.html` and §9.

## 0. Basel's answers (2026-12-08), these win over anything below

1. One answer "Not paid yet", with its due date shown and changeable.
2. Personal profiles: no question at all, no Bills view.
3. Closed month: the four paid answers are allowed (they change no money; they show in the history). Not paid yet stays off there (make-bill refuses).
4. Hebrew: an unpaid bill is חשבון, never חשבונית, in every string.
5. New: which card (last 4 digits) and which bank account; statements link to their card or account (§9, MUT-1472/1473/1474).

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
3. Not paid yet → the Customer row folds away (a bill has no customer; it does have a category, so Category stays), the due line appears
   ("Due · On the bill date · 30 days · 60 days · Due 7 Jan"), the button reads **Save bill**. Save creates the bill and
   files the receipt to it (existing `createBill` with receipt). This replaces the Expense · Bill switch (ADR-361 D1).
4. No answer → saves as today, `paidWith` null (Later).
5. Next receipt, as today.
- B: Approve as today, then the same page/sheet shows the question as big rows + Later; Not paid yet → Save bill via make-bill.
- C: Approve as today, nothing asked.

### F2 Typed expense (Log expense drawer)
Same row, placed right under amount and date; Not paid yet → Save bill, due line, Customer folds (Category stays). If a
Customer was already set, the field stays shown with the error "A bill has no customer" on Save (never silently dropped).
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
| Closed month | A closed-month banner; Not paid yet disabled (make-bill refuses); the four paid answers allowed (Basel, yes). Record payment into a closed month refused as today (ClosedMonthNotice). |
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

## 8b. Refined A (after Basel's pick)

### What changed from what Basel saw

| Change | Why | Principle |
|---|---|---|
| Customer hides on Not paid yet; Category stays | A bill has `categoryId` (schema); what he saw hid Category too | Grouping & mapping |
| The question sits right under amount and date | Next to the money it describes, before Category (it was below the fields) | Grouping & mapping |
| Tapping the chosen answer again clears it (back to Later) | A pre-selected answer is undone without a Later button | Agency (forgiveness) |
| Phone answers 44 pt tall, 14 pt text | They were 36 pt in the keypad row and checklist | Flexibility (accessibility) |
| Answers and buttons react on press (scale .97 on `:active`, 100 ms) | Feedback on pointer-down, not release | Response |
| Due chips follow the profile setting: On the bill date · N · 60 (90 when N ≥ 60) | Was a fixed 0 · 30 · 60 | Familiarity (consistency) |
| An account line appears after Card or Bank transfer | Basel's new requirement; its shape is the accounts pick (§9) | Purpose |
| Closed month: paid answers stay on, only Not paid yet off | Basel: yes | Agency |
| Hebrew bill strings use חשבון | Basel: yes | Familiarity |

### apple-design pass (A)

1. **Response.** Answers highlight on press; the button label changes to Save bill on the same frame as the Not paid yet tap (no transition lag).
2. **Spatial consistency.** The due line grows down from the answer row and folds back into it when another answer is chosen; the Customer row folds the same way (one path in, same path out). For the moments-designer: critically damped spring, response 0.3; reduced motion = 150 ms cross-fade.
3. **Agency.** No confirm on Save bill; the toast "Now a bill · due 7 Jan" carries Open, and make-bill from a list carries Undo. Tap again to clear an answer.
4. **Simplicity.** One question, five words, no helper line; the source marker ("As last time", "From the receipt") is the only extra text, as for every prefilled field.
5. **Familiarity.** The same answer order everywhere (Cash · Card · Cheque · Bank transfer · Not paid yet), the Record payment method row included; the default there stays the vendor's last, else Bank transfer.
6. **Grouping & mapping.** Question under the amount; the account line (§9) directly under the answer it qualifies; the due line under Not paid yet.
7. **Feedback (status, completion, warning, error).** Completion: Save bill toast. Warning: closed-month banner and Offline on the disabled answer, inline, before submit. Error: "A bill has no customer" inline at the field.
8. **Flexibility.** 44 pt targets; the keypad row scrolls rather than shrinks at the largest text size; VoiceOver reads the group as "How was it paid?, radio group, Cash, selected, as last time".
9. **Multimodal (phone).** A selection haptic on the answer tap, on the same frame as the highlight; a success haptic only on Save bill (a real commit). No sound.
10. **Materials.** The Checklist sheet stays one solid surface; no glass on glass for the answer chips.

## 9. Accounts: which card, which bank account (MUT-1472 server, MUT-1473 portal, MUT-1474 phone)

**Basel picked B (2026-12-08)** and said yes to the five rules (§9b). The refined page is `accounts-b.html`;
`accounts-wireframes.html` keeps the three alternatives as he saw them. §9b wins over anything earlier in §9.

Basel, 2026-12-08: a card is known by its last 4 digits and a bank transfer by its account, since a business can hold
several of each; uploaded bank and card statements link to their card or account. Server model (MUT-1472): per profile
`PaymentAccount {kind CARD|BANK, label?, tail (4 digits), bankCode? (BANK), currency?, isDefault per kind, archived}`;
`paymentAccountId` on expenses, bill payments and income payments; statements auto-link by the reader's kind + tail,
else a one-tap suggestion. Only the last 4 digits, ever: no full number, expiry or CVV; a label with 5+ digits is refused.

### Names

| Object | ar | en | he |
|---|---|---|---|
| Card row | بطاقة •••• 4417 | Card •••• 4417 | כרטיס •••• 4417 |
| Bank account row | حساب •••• 5521 | Account •••• 5521 | חשבון •••• 5521 |
| With a name | Isracard •••• 4417 / بنك لئومي •••• 5521 | Isracard •••• 4417 / Leumi •••• 5521 | ישראכרט •••• 4417 / לאומי •••• 5521 |
| Add | إضافة بطاقة / إضافة حساب | Add card / Add bank account | הוספת כרטיס / הוספת חשבון בנק |
| Last 4 digits | آخر 4 أرقام | Last 4 digits | 4 ספרות אחרונות |
| Refusal | آخر 4 أرقام فقط | Only the last 4 digits | רק 4 הספרות האחרונות |
| Change | تغيير | Change | שינוי |
| Default | الافتراضية | Default | ברירת מחדל |
| Statement suggestion | بطاقة •••• 1234 · إضافة | Card •••• 1234 · Add | כרטיס •••• 1234 · הוספה |
| Income | إلى بنك لئومي •••• 5521 | Into Leumi •••• 5521 | אל לאומי •••• 5521 |

The tail is always `<bdi dir="ltr">`, mono, so "•••• 4417" never flips in RTL. Card brand names stay in Latin script in
Arabic (as Malafat does); bank names are translated.

### Common to all three

- The account choice sits inside pick A's form, right under the answer, only after Card or Bank transfer; the same block
  in the review, Log expense, keypad, Record payment and income Received ("Into …").
- Pre-chosen: the vendor's last account, else the kind's default, else none. Saving without an account is allowed.
- 0 accounts: nothing extra is asked; an owner sees "+ Add card" / "+ Add bank account". A firm submitter picks from the
  list and never sees Add (accounts belong to the profile owner).
- Add is a pane in the same drawer / sheet (drawer-first, no page): kind, the last 4 digits (four boxes), bank (bank
  only), name (optional), currency (optional, bank only), default for this kind. Returns to the form with it chosen.
- Statements: the reader's kind + tail links automatically; no match → "Card •••• 1234 · Add" (creates and links) or
  "One of mine" (links to an existing account). Linked statement rows show the account in Paid with.
- Rows show "Card •••• 4417" / "Account •••• 5521" (the name when the list is narrow is dropped first); Cash as Cash.
- Offline (phone): picking works from the cached list; Add waits for a connection ("Offline" on the button).
- Archive, never delete: old expenses keep showing their account.

### The three alternatives (`accounts-wireframes.html`)

- **A · Account chips, managed in This profile.** A second row of chips (the kind's accounts, default chosen, + Add).
  This profile › Cards and accounts lists them (make default, archive). Statement header: an account chip.
  Best: everything visible, one tap between cards. Costs: two rows of chips even with one card. Learns from Dext's managed payment methods.
- **B · One default line, added inline (recommended).** One quiet line "Isracard •••• 4417 · Change"; Change opens a
  short list (radio rows, Edit per row, + Add). No settings page. Statement header: the same line.
  Best: zero extra taps for one card and one account, the form barely grows, nothing to set up. Costs: two taps for a
  non-default card; managing lives inside the list. Learns from Apple Wallet's default card + change, and the phone's remembered bill method.
- **C · One merged row, learned from statements.** The answers become the accounts ("Isracard •••• 4417 · Leumi •••• 5521
  · Cash · Cheque · Not paid yet"; plain Card / Bank transfer while none is known; Other… for the rest). Accounts come
  mostly from statements; This profile confirms them. Best: one tap answers both. Costs: reshapes the row Basel just
  picked; eight answers with four accounts. Learns from Dext (method from the card's last 4) and statement imports.

### Why B

*Nothing to set up* and *fewest decisions*: most freelancers have one card and one account, so the line is right
without a tap, and the first card is added where it is first needed. It keeps pick A's answer row unchanged
(*familiarity*), stays short on the 375 pt keypad (*flexibility*), and statements fill the list without typing (the
suggestion is the same in all three). Its gap, no overview of accounts, is small; if Basel wants one, A's This-profile
list can be added to B later without changing the form.

### State inventory (accounts)

Form: method without account (cash, cheque, not paid yet); card/bank with 0 / 1 / many accounts; the list open;
the Add pane (empty, refused name, saving, offline); submitter (no Add). Statement: linked; suggestion (owner / submitter);
linking; linked with Undo. Rows: with account, without. Manage (A, C): list, default, archived with Undo, empty.

## 9b. Accounts, B refined (after Basel's pick)

### Basel's rules (2026-12-08)

1. A firm submitter picks from the profile's accounts and never adds, edits or archives one.
2. Accounts belong to the profile (not the person).
3. Pre-chosen order: the account this vendor was last paid with, then the kind's default, then none.
4. Card income lands in the bank account it settles into: the income Received form always shows a bank account, "Into Leumi •••• 5521", whether the answer is Bank transfer or Card.
5. A statement whose reader found no last 4 digits asks "Which card?" (or "Which account?" for a bank statement) with the list and + Add.

### The flow

- **Answer Card or Bank transfer** → one line under the answers: "Isracard •••• 4417 · Change" (plus "· As last time" when it came from the vendor). Change opens the list in place, under the line: radio rows (name, last 4, Default tag), Edit on each row (owner), "+ Add card" last. Picking a row closes the list and the line shows the choice.
- **0 accounts:** owner sees "+ Add card" / "+ Add bank account" as a text button where the line would be; a submitter sees nothing. Saving without an account is allowed.
- **Add** (owner, online): a pane in the same drawer or sheet. Kind, the last 4 digits (four boxes, numeric keypad, auto-advance), bank (bank only), name (optional), currency (bank only, optional), "Default for this kind" (on for the first of its kind). Save is enabled once 4 digits are typed; a name with 5+ digits is refused at the field. Save returns to the form with the new account on the line.
- **Edit** (owner): a pane in the same drawer: name, default, Archive. Archive closes the pane with a toast "Archived · Undo". Old records keep showing the archived account.
- **Statement review:** the reader's kind + last 4 digits match an account → the header line "Isracard •••• 4417 · Change", linked. No match → "Card •••• 1234 · Add · One of mine". No last 4 digits read → "Which card?" with the list and + Add. Linking fills Paid with on every row of the statement.
- **Record payment (bill):** the same line; the vendor's last account first (Ramallah Print House → Leumi •••• 5521).
- **Rows:** "Card •••• 4417", "Account •••• 5521", "Cash"; no account → the method word alone.
- **Offline (phone):** the line and the list work from the cached accounts; Add and Edit show "Offline" and are off; the expense saves with its account and syncs later.

### State inventory (B)

| Surface | States |
|---|---|
| Account line | hidden (method without account); no accounts + owner (Add link); no accounts + submitter (nothing); one account (line, Change opens the list with Add for an owner; for a submitter with one account, no Change); many (line + Change); vendor's last ("As last time"); default; list open; offline (Add/Edit off) |
| Add pane | empty; digits partly typed (Save off); 4 digits (Save on); name refused (5+ digits); saving; failed (banner); offline (not reachable) |
| Edit pane | name, default; Archive → toast with Undo; last account of its kind archived (line falls back to Add link) |
| Statement header | linked; suggestion "Card •••• 1234 · Add · One of mine" (owner) / "One of mine" only (submitter); "Which card?"; linking; linked toast |
| Income Received | "Into Leumi •••• 5521" for Bank transfer and Card; none for Cash and Cheque; no bank account yet → "+ Add bank account" |
| Rows | with account; without; archived account (still shown) |

### apple-design pass (B)

1. **Simplicity.** One line names the account; the list exists only after Change. Nothing appears for Cash, Cheque or Not paid yet.
2. **Spatial consistency.** The list opens under the line that triggered it and closes back into it; Add and Edit are panes in the same drawer or sheet and return to the same line (no drawer on a drawer).
3. **Response.** The line updates on the same frame as the tap on a row; Change and rows highlight on press.
4. **Agency (forgiveness).** Archive has Undo in the toast, never a confirm; the archived account still names old records.
5. **Feedback (status).** The line is `aria-live="polite"`, so a choice from the list is announced; the linked statement says "Statement linked".
6. **Feedback (error, inline).** A name with 5+ digits is refused at the field as it is typed, before Save; Save stays off until 4 digits.
7. **Flexibility (accessibility).** The last 4 digits read as "ending 4417", not "dot dot dot dot"; Change carries `aria-expanded`; rows are 48 pt; the numeric keypad opens for the digits.
8. **Familiarity.** "•••• 4417" is how banks and wallets write a card; Default is the same tag on the line and in the list.
9. **Responsibility (privacy).** Only the last 4 digits are asked, kept or shown; the digit boxes cannot take more than 4, and the name field refuses long numbers.
10. **Craft (RTL).** The tail is always an LTR isolate in mono, so "•••• 4417" never reverses in Arabic or Hebrew; card brands stay in Latin script, banks are translated.

### What the refinement changed from what Basel saw

| Change | Principle |
|---|---|
| The vendor's last account comes before the default, marked "As last time" | Simplicity |
| Card income shows "Into Leumi •••• 5521" (it was a card) | Familiarity |
| A statement with no last 4 digits asks "Which card?" with the list and Add | Agency |
| Edit on a list row opens a pane (name, default, Archive); before, Edit had nowhere to go | Spatial consistency |
| Archive has Undo in the toast, no confirm | Agency (forgiveness) |
| A submitter with no accounts sees nothing (was "No account") | Simplicity |
| VoiceOver reads "ending 4417"; Change says whether its list is open | Flexibility |
| The line announces a change (aria-live) | Feedback |

### Copy deck (accounts)

| Key | ar | en | he |
|---|---|---|---|
| cardRow | بطاقة •••• {tail} | Card •••• {tail} | כרטיס •••• {tail} |
| bankRow | حساب •••• {tail} | Account •••• {tail} | חשבון •••• {tail} |
| named | {name} •••• {tail} | {name} •••• {tail} | {name} •••• {tail} |
| change | تغيير | Change | שינוי |
| asLast | مثل المرة الماضية | As last time | כמו בפעם הקודמת |
| default | الافتراضية | Default | ברירת מחדל |
| addCard | إضافة بطاقة | Add card | הוספת כרטיס |
| addBank | إضافة حساب بنكي | Add bank account | הוספת חשבון בנק |
| kindCard / kindBank | بطاقة / حساب بنكي | Card / Bank account | כרטיס / חשבון בנק |
| last4 | آخر 4 أرقام | Last 4 digits | 4 ספרות אחרונות |
| bank | البنك | Bank | בנק |
| name | الاسم (اختياري) | Name (optional) | שם (לא חובה) |
| currency | العملة | Currency | מטבע |
| makeDefault | افتراضية لهذا النوع | Default for this kind | ברירת מחדל לסוג הזה |
| only4 (error) | آخر 4 أرقام فقط | Only the last 4 digits | רק 4 הספרות האחרונות |
| edit | تعديل | Edit | עריכה |
| archive | أرشفة | Archive | העברה לארכיון |
| archived (toast) | أُرشفت · تراجع | Archived · Undo | הועבר לארכיון · ביטול |
| into | إلى {account} | Into {account} | אל {account} |
| whichCard | أي بطاقة؟ | Which card? | איזה כרטיס? |
| whichAccount | أي حساب؟ | Which account? | איזה חשבון? |
| stmtSuggest | بطاقة •••• {tail} · إضافة | Card •••• {tail} · Add | כרטיס •••• {tail} · הוספה |
| oneOfMine | إحدى بطاقاتي | One of mine | אחד שלי |
| linked (toast) | رُبط الكشف | Statement linked | דף החשבון קושר |
| addedLinked (toast) | أُضيفت · رُبط الكشف | Added · statement linked | נוסף · דף החשבון קושר |
| offline | بلا اتصال | Offline | אין חיבור |
| ending (screen reader) | تنتهي بـ {tail} | ending {tail} | מסתיים ב-{tail} |

Hebrew חשבון means both a bill and a bank account. On the account line it always comes with its last 4 digits and in the list under "Bank account", and a bill row never shows four digits, so the two don't meet on one screen. Confirm on the Review Desk.

### Product question left

- **Should the last 4 digits of a card on a receipt (a card slip) pick the account?** Recommended: **yes**, once MUT-1421 reads them: the receipt's last 4 digits match an account → that account, ahead of the vendor's last. Without a match: the same "Card •••• 1234 · Add" suggestion as statements. This is the same rule as statements, so it needs no new UI.

# MUT-1402 gaps UX: cheques I pay with (MUT-1424), plus the kind chip (MUT-1421) and new Books check rules (MUT-1422)

epic-ops ux-architect, 2026-12-09. Read-only against mini-crm mac-main `bf6b7ba8a` and mutaba3a-flutter `f4e237a7`.
Inputs: MUT-1424 and its 4 comments, MUT-1443 (model, `plan/mut-1401` `cheques.md` C1–C10), MUT-1415/MUT-1480
(cheques received, refined A, camera first), MUT-1478 (reader), MUT-1421, MUT-1422, MUT-1402 `plan.md` /
`ux.md` (pick A "How was it paid?" in the form; receipt slot in Record payment; accounts pick B), MUT-1401 `ux.md` §13
(the shared cheque fields sheet; reused here, not redesigned), triage-inbox `plan.md` "The line with Books check",
`mut-1417/directives.md` D2, D3, D5, DESIGN.md, portal `BillPayPane.tsx`, `paidHow.ts`, `server/src/books-check/*`,
phone `paid_how_row.dart`, `bill_payment_sheet.dart`. Research: `research.md`. Wireframes: `wireframes.html` (**A refined
only**; the A/B/C page as Basel saw it is kept as `wireframes-abc-as-seen.html`).

**Basel picked A on 2026-12-09 ("take all recommendations"):** the settled points and the recommended answers to Q1–Q7
in §13 stand. §14 is the refined A and wins over §1–§13 where they differ.

## 0. Decided (not reopened)

- Paying a bill or an expense by cheque marks it **paid on the hand-over date** and asks for the supplier's receipt
  (Record payment's optional Receipt slot, pick A of MUT-1423).
- The cheque runs **issued → cleared | returned**. Returned reverses the payment and **reopens the bill**; a direct
  expense paid by cheque becomes a bill (C4, ADR-481 make-bill). A returned cheque is an **entry only**, no document.
- Uncleared issued cheques show in the shared **"Cheques to clear"** filter, by maturity date (both directions,
  directives D3). Issued cheques get **no reminder** (C7).
- The cheque image is the **payment's proof**, never the receipt.
- One record, one reader, one fields sheet with cheques received (MUT-1443, MUT-1478, MUT-1401 §13). Camera first,
  typing last (Basel). Direction is read from the cheque: the business's own account → Out (C10).
- Methods are words, not icons (MUT-1402 D13). Answer order Cash · Card · Cheque · Bank transfer · Not paid yet.

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Where |
|---|---|---|---|---|
| Cheque I pay with | شيك صادر | Cheque issued | צ'ק שנמסר | the cheque line under the Cheque answer; a tag on the payment row |
| State: issued (in the supplier's hands) | مُسلَّم | Handed over | נמסר | tag "To clear · Handed over" |
| State: cleared | صُرف | Cleared | נפרע | mint tag; leaves To clear |
| State: returned | راجع | Returned | חזר | rose tag; the bill reopens |
| Return entry | شيك راجع | Cheque returned | צ'ק חזר | bill history line, Bills row tag |
| Hand-over date | تاريخ التسليم | Handed over | תאריך מסירה | = the payment date ("Paid on") |
| Due date (maturity) | تاريخ الاستحقاق | Due date | תאריך פירעון | field; sort key |
| Post-dated | مؤجّل | Post-dated | דחוי | tag when due date > hand-over date |
| From account | من حساب | From | מחשבון | "Leumi •••• 5521" (accounts pick B line, read from the cheque) |
| To clear (shared filter) | بانتظار الصرف | To clear | ממתין לפירעון | Out view chip, same word as In |
| Fields (shared sheet) | رقم الشيك · البنك · الفرع · الحساب · تاريخ الاستحقاق · المبلغ · الساحب · المستفيد | Cheque no. · Bank · Branch · Account · Due date · Amount · Drawer · Payee | מספר צ'ק · בנק · סניף · חשבון · תאריך פירעון · סכום · מושך · מוטב | MUT-1401 §6 keys, unchanged |

"Handed over" not "Issued": the server enum is ISSUED, but people say they *gave* the cheque. In Arabic «صُرف» (cleared)
and not «مصروف» (which reads as "expense" in this app). «راجع» for the issued side keeps «مرتد» for received cheques;
the action verb is the same «رجع» on both (MUT-1401 §13.4).

### Where it lives

| Surface | Place |
|---|---|
| Portal | Bill drawer › Record payment (`?bill=&billPane=pay`), Method Cheque; Log expense drawer and the review page, "How was it paid?" Cheque; Out view chip **To clear · n** (`/p/:id/expenses?view=to-clear`, A); bill drawer payments list shows the cheque and its photo |
| Phone | Bill payment sheet, Cheque; Checklist sheet and keypad, Cheque; Out view chip To clear; the camera's own-cheque card (MUT-1480 AC4) hands over here |
| Books check | R12 "Cheque without a photo" (MUT-1422) |
| Accountant's desk | the same To clear filter, read only (ACCOUNTANT_DOMAINS read) |
| Home | nothing (no totals on Home) |

### Entry points

1. **Paying a bill** (most common): Bills row Pay → Record payment → Cheque.
2. **An expense paid on the spot by cheque**: "How was it paid?" → Cheque (review page, Log expense, Checklist, keypad).
3. **Own cheque in the camera or by email** (C10): "Your own cheque · Leumi •••• 5521" → Record as a payment → "What
   does it pay?" (that payee's open bills, oldest first, or "An expense").
4. **Books check R12** → Add photo; and "Add cheque details" on an older CHEQUE payment with no cheque record (C1).
5. **Clearing**: Out › To clear, or the bill's payment row; (product question Q1) a confirmed statement row with the
   cheque number suggests Cleared.

## 2. Journey

- **Rana, the printer's bill (portal, the usual case).** Ramallah Print House bill ₪4,680, due 7 Jan. She pays with a
  cheque dated 15 Jan. Bills › Pay › Cheque. The cheque line asks for a photo first; she drops the photo she took
  before handing it over. The reader fills number 004812, Leumi 10-912-…5521 ("From the photo"), payee "Ramallah Print
  House", due 15 Jan, ₪4,680. Branch is unsure: "Check this". She fixes nothing, taps Record payment. The bill is Paid
  (handed over today, 9 Dec). The Receipt slot stays empty → Needs receipt until the printer sends the קבלה.
- **Three monthly cheques for one bill.** "+ Next cheque" copies bank, branch, account, payee; number +1; due +1 month;
  each amount prefilled with what is still left, changed per line (F1.6).
- **15 Jan.** Out › To clear shows 004812 under "Due · past due" with **Cleared?**. One tap, mint, it leaves.
- **A returned cheque.** Leumi texts that 004811 (Al-Amal rent, ₪3,500) came back. Out › To clear › Returned. Row turns
  rose, toast "Cheque returned · Bill open again · ₪3,500 · Undo · Open". Bills › Open shows the rent bill with
  "Cheque returned · 2 Jan". She pays it again by transfer, as usual.
- **The hundredth time, phone.** At the supplier's counter: Bills › Pay › Cheque → the scanner opens at once (1 tap) →
  one shot → read → Record payment. The receipt slot: she scans the קבלה the supplier hands back in the same sheet.

## 3. Flows (recommended A; B and C noted after each)

### F1 Pay a bill by cheque (portal Record payment pane; phone bill payment sheet)
1. Method **Cheque** (the vendor's last method is the default as today). The cheque block opens right under the method
   row (accounts pick B puts the account line there for Card / Bank; Cheque takes no account, its "From" comes from the
   cheque itself).
2. **Camera first:** phone opens the scanner immediately (as MUT-1480's Cheque answer). Portal shows a drop zone
   "Drop the cheque photo · Upload", then "Or forward to receipts@mtb3a.com" is **not** shown here (the payment is being
   recorded now), then **Type it** as a quiet link.
3. Reading: the line shows "Reading…" in place; the person may keep editing the amount and date meanwhile.
4. **Confirm** (the shared fields sheet, MUT-1401 §13): read fields marked "From the photo"; unsure ones butter with
   "Check this", open; the rest fold under **Details**. Prefill for the issued side:
   - Payee: the bill's supplier when the reader's payee is empty or fuzzy-equal; a clear mismatch shows butter
     "The cheque says: {name}" (never blocks; suppliers trade under other names).
   - From: bank + branch + account from the CMC-7 line, shown as the accounts line "Leumi •••• 5521" when it matches a
     payment account; else "New account · Leumi •••• 5521", added on save for owners (accounts B rule: submitters pick, can't add).
   - Drawer: the business (folded; never asked).
   - Amount: the cheque's amount. If it differs from the payment amount: butter "The cheque says ₪4,860" with **Use
     ₪4,860** (sets the payment amount) — the server invariant is cheque amount = payment amount (C1).
   - Due date: from the cheque; "Post-dated" tag when after the hand-over date.
   - Hand-over date = the pane's "Paid on" (today by default). One date, not two fields.
5. **Record payment** → BillPayment (method CHEQUE + `cheque {…, imageFileId, readId}`) → the bill shows Paid / left;
   toast "Payment recorded · Cheque 004812 · due 15 Jan". The Receipt slot below (pick A) is the supplier's קבלה, a
   separate slot titled **Receipt**; if empty, the posted expense joins Needs receipt.
6. **Several cheques:** "+ Next cheque" adds a line: same bank, branch, account, payee; number +1; due +1 month;
   amount prefilled with what is still left on the bill, else the last line's amount. Each line becomes its own
   BillPayment (partial payments exist); the Receipt slot is asked once. Total over what is left: field error as today.
7. **Not a cheque:** the reader finds no CMC-7 line and reads a receipt → banner "This looks like a receipt · Use it as
   the receipt" (moves the file to the Receipt slot). Never filed as the cheque.
- **B:** Cheque records the method; after Record payment the pane moves to a second step **The cheque** (photo | fields),
  then the Receipt step. Skip = "Later" → Books check R12.
- **C:** the cheque line is prefilled from the last cheque on that account (number +1, same account, due = hand-over +
  the supplier's usual delay); **Add photo** is optional and secondary. No scan is required to save.

### F2 An expense paid by cheque ("How was it paid?" Cheque)
Same cheque block under the answer row in the Log expense drawer, review page and phone Checklist sheet (pick A puts the
question under amount and date). One cheque only (C1: `expenseId` unique). Save → expense `paidWith CHEQUE` + cheque.
The expense's own document (the scan being reviewed) stays its receipt; the cheque photo is a second file, the proof.
Keypad quick log: Cheque shows "Scan cheque" in the answers row; skipping it saves the method only (R12 later).
- **B:** saved as the method; an IssueOffer-style offer "Add the cheque · Scan" for 8 s. **C:** line prefilled from
  the last cheque; photo optional.

### F3 Own cheque found by the camera or email (C10, MUT-1480 AC4)
"Your own cheque · Leumi •••• 5521" → **Record as a payment** → sheet **What does it pay?**: open bills of the payee
(matched name, oldest first, each "Bill 7 Jan · ₪4,680 left"), then **An expense**. A bill → F1 with the photo already
read (step 4). An expense → Log expense prefilled (amount, date = today as hand-over, Cheque, payee as vendor) → F2.

### F4 Cheques to clear (Out)
- **A:** Out view chip **To clear · n** (after Needs receipt; hidden at 0). Rows sorted by due date, groups **Due ·
  past due** and **Later**; per-currency sum line (quiet, Out is not Home; ADR-004). Row: supplier · cheque no. · From
  Leumi •••• 5521 · due · state tag · amount · actions **Cleared** ("Cleared?" once the due date has passed) and
  **Returned**. One tap, Undo in the toast, no confirm. Row opens the bill (or expense) drawer at its payment.
  In's Received › To clear is the same component with direction RECEIVED.
- **B:** one **Cheques** place shared by In and Out (`/p/:id/cheques`, chips In · Out, states To clear · Cleared ·
  Returned/Bounced), reached from a line on both sections.
- **C:** no list. The Bills view carries one line "3 cheques to clear · ₪9,420" (per currency), opening a short
  sheet; clearing is suggested from the bank statement (statement review: "Cheque 004812 · Cleared?").

### F5 Mark cleared
One tap → tag mint "Cleared · 15 Jan" (stateOn = today, editable in the payment's history); toast "Cheque cleared ·
Undo"; the row leaves after the toast. No money moves (cash basis: paid at hand-over).

### F6 Returned → the bill reopens
1. Returned → row rose, toast **"Cheque returned · Bill open again · ₪3,500 · Undo · Open"** (direct expense: "Cheque
   returned · Now a bill · due {today}").
2. Server `/return`: BillPayment reversed; the bill is Open (overdue tone if past its due date) with tag "Cheque returned
   · 2 Jan"; the supplier's receipt, if one was attached, stays on the reversed payment (history), not deleted.
3. Undo: toast, and the row's "Undo" the same day (`/undo-return`).
4. Closed month: refused with ClosedMonthNotice and "Open the month" for the owner (same as a bounce, MUT-1401 Q10).

## 4. Edges

| Edge | Behaviour |
|---|---|
| Offline (phone) | Scan works; photos queue and read when back online ("Reads when online"); typed lines save. Record payment queues as today (`billSavedOffline`) with the cheque payload if the outbox takes it (builder confirms; else the button says Offline and the cheque line keeps its draft). Cleared queues. **Returned needs a connection** (it reverses money): button disabled with "Offline". |
| Signed out (local mode) | No reader, no email: Type it only; bills are hidden there (ADR-360 d8), so F2 only (paid answers). Filter works over IndexedDB. |
| Flag `CHEQUES` off | Cheque is a method-only answer as MUT-1448/1420 left it. No block, no filter, no R12. |
| Older CHEQUE payments (no record) | Payment row "Add cheque details" opens the same block. R12 lists them. |
| Personal profile | Not asked "How was it paid?" (Basel), no bills → nothing here. |
| Firm submitter | Pays no bills (no bills write); F2 with Cheque allowed; may not add a new account (accounts B). |
| Accountant | Reads To clear and the payment's cheque; no actions. |
| Amount differs | "The cheque says ₪x · Use ₪x"; save refused only by the server invariant if ignored (field error). |
| Payee differs | Butter note, never a block. |
| Cheque from another business's account | Reader says not own (C10) → In flow; here, typed From that matches no account → "New account" line. |
| Duplicate (same account + number) | "Already recorded · 2 Dec · Open", warn only (MUT-1401 rule). |
| Cleared before its due date | Allowed (Cleared not "Cleared?"); no warning. |
| Second device / stale | If-Match conflict → "Changed on another device · Reload" in the drawer banner. |
| Partial payment of a bill, one cheque | As today: what is left stays open; the cheque line amount = payment amount. |
| Returned after the bill was paid again another way | The return reverses only that payment; if the other payments still cover the bill, it stays Paid and the reversed payment shows in its history (Q5; server test). |

## 5. State inventory

| Screen | States |
|---|---|
| Method row | Cheque not chosen; chosen (block); flag off (method only); signed out (Type it only) |
| Cheque block | empty (drop zone / scanner opening); reading; read clean (folded under Details); n to check; read failed ("Couldn't read it · type the fields"); not a cheque (use as receipt); amount differs; payee differs; new account; duplicate; typed; n lines; offline (queued photo) |
| Record payment | form; saving; saved (toast + Paid / left); refused (banner); closed month; offline queued |
| Out › To clear (A) | loading (Skeleton); grouped rows; empty ("Nothing to clear."); filtered empty; row: handed over / due today (butter) / past due "Cleared?" (butter) / cleared (leaves) / returned (rose, Undo today); action busy; refused; offline (Returned off); read only |
| Bill drawer | payment row with cheque (tag + photo thumb); "Add cheque details"; reopened by return (tag) |
| Toasts | Payment recorded · Cheque {n} · due {d}; Cheque cleared · Undo; Cheque returned · Bill open again · {a} · Undo · Open; Cheque returned · Now a bill · due {d} |

Placeholders for the moments-designer (after the pick): **D2** camera icon on "Scan cheque" (shared with MUT-1401); **D3**
read fields light on the photo (shared); **D9 (new)** the bill row folding to Paid on Record payment; no new art for To clear.

## 6. Copy deck (new keys only; cheque fields, Check this, From the photo, Type it, + Next cheque, offline, duplicate come from MUT-1401 §6)

| Key | ar | en | he |
|---|---|---|---|
| scanOne | صوّر الشيك | Scan cheque | סריקת הצ'ק |
| dropOne | اسحب صورة الشيك هنا · ارفع | Drop the cheque photo · Upload | גררו את תמונת הצ'ק · העלאה |
| typeIt | اكتبه | Type it | הקלדה |
| issuedObj | شيك صادر | Cheque issued | צ'ק שנמסר |
| stHanded / stCleared / stReturned | مُسلَّم / صُرف / راجع | Handed over / Cleared / Returned | נמסר / נפרע / חזר |
| actCleared / actClearedQ / actReturned | صُرف / صُرف؟ / رجع | Cleared / Cleared? / Returned | נפרע / נפרע? / חזר |
| toClear (shared) | بانتظار الصرف | To clear | ממתין לפירעון |
| groupDue / groupLater | مستحقة · متأخرة / لاحقاً | Due · past due / Later | לפירעון · באיחור / בהמשך |
| from | من {account} | From {account} | מ{account} |
| newAccount | حساب جديد · {account} | New account · {account} | חשבון חדש · {account} |
| amountDiff | الشيك مكتوب بـ {a} · اعتمد {a} | The cheque says {a} · Use {a} | בצ'ק כתוב {a} · להשתמש ב-{a} |
| payeeDiff | المستفيد على الشيك: {name} | The cheque says: {name} | על הצ'ק: {name} |
| notCheque | يبدو إيصالاً · استعمله كإيصال | This looks like a receipt · Use it as the receipt | נראה כמו קבלה · לצרף כקבלה |
| paidCheque toast | سُجّلت الدفعة · شيك {n} · يُصرف {d} | Payment recorded · Cheque {n} · due {d} | התשלום נרשם · צ'ק {n} · לפירעון {d} |
| tCleared | صُرف الشيك · تراجع | Cheque cleared · Undo | הצ'ק נפרע · ביטול |
| tReturned | رجع الشيك · الفاتورة مفتوحة من جديد · {a} | Cheque returned · Bill open again · {a} | הצ'ק חזר · החשבון פתוח שוב · {a} |
| tReturnedExp | رجع الشيك · صار فاتورة · تستحق {d} | Cheque returned · Now a bill · due {d} | הצ'ק חזר · נוצר חשבון · לתשלום {d} |
| returnedTag | شيك راجع · {d} | Cheque returned · {d} | צ'ק חזר · {d} |
| whatPays | ماذا يدفع؟ | What does it pay? | על מה התשלום? |
| anExpense | مصروف | An expense | הוצאה |
| ownCheque (MUT-1480) | شيكك أنت · {account} | Your own cheque · {account} | הצ'ק שלך · {account} |
| recordAsPayment | سجّله كدفعة | Record as a payment | לרשום כתשלום |
| empty | لا شيكات بانتظار الصرف. | Nothing to clear. | אין צ'קים לפירעון. |
| returnOffline | بلا اتصال | Offline | אין חיבור |

Arabic plurals via ICU; amounts, cheque numbers and bank-branch-account are LTR `<bdi>` in mono; Levantine months,
Latin digits. All Arabic strings are drafts for `arabic-copy-pass` and the Review Desk (CLAUDE.md).

## 7. Analytics (contract entries from MUT-1443 C9; `direction: issued`)

- `cheque_recorded {direction: issued, source: scan|upload|manual|email, count, post_dated, surface, on: bill_payment|expense}`
  — `on` is a new property (minor bump at build).
- `cheque_read {fields_read, fields_edited}` (counts only), plus `amount_differed: bool`, `not_a_cheque: bool` (new props).
- `cheque_state_changed {direction: issued, to: cleared|returned|issued}` (`issued` = an Undo).
- `cheques_to_clear_opened {direction: issued, surface}` on the chip (or B's Out chip, or C's Bills line).
- `expense_paid_answered {answer: cheque, …}` unchanged (MUT-1402).
Never amounts, names, numbers or account digits.

## 8. QA scenarios (web `qa/features/portal/cheques.yaml` shared with MUT-1415; phone `qa/features/ios/cheques.yaml`)

1. `portal.cheques.pay-bill-by-cheque`: Bills › Pay › Cheque › upload fixture photo › one Check this › Record payment → bill Paid, payment row "Cheque 004812 · due 15 Jan · To clear", Needs receipt lists it.
2. `portal.cheques.pay-bill-three-cheques`: + Next cheque ×2 → three payments, numbers +1, dues +1 month, bill Paid.
3. `portal.cheques.expense-by-cheque`: Log expense › How was it paid? Cheque › Type it › Save → expense paidWith Cheque, in To clear.
4. `portal.cheques.out-to-clear`: Out › To clear · 3 → order by due → Cleared → Undo → Cleared → leaves.
5. `portal.cheques.issued-returned`: To clear › Returned → toast → Bills › Open shows "Cheque returned"; Undo restores Paid.
6. `portal.cheques.not-a-cheque`: drop a receipt in the cheque zone → "Use it as the receipt" → Receipt slot filled.
7. `portal.cheques.accountant-to-clear-read-only`.
8. `ios.cheques.pay-bill-scan`, `ios.cheques.own-cheque-to-bill` (camera own-cheque → What does it pay? → bill), `ios.cheques.out-to-clear`, `ios.cheques.issued-returned`, `ios.cheques.offline-pay` (queued photo, Returned off).
Re-record `portal.bills.pay*` and `ios.bills.pay*` only (Record payment pane changes); the other bills flows don't touch it.

## 9. Decisions and principles (A)

1. **The cheque grows under the Cheque answer, in the form Basel picked** (MUT-1402 A; MUT-1401 A). *Familiarity; starts where they already are.* (morning/Rivhit: a cheque line in the payment.)
2. **Camera first, Type it last** (Basel). *Fewest decisions.*
3. **One date for "paid" and "handed over"**: the payment's date. *Simplicity.*
4. **The cheque photo and the receipt are two labelled slots**; the reader refuses to file a receipt as a cheque. *Responsibility.* (research avoid 4)
5. **The same To clear chip and row as In**, direction-aware. *Familiarity; one habit.*
6. **Cleared? only after the due date; Returned any time; Undo, no confirm.** *Agency; calm.*
7. **No reminder for issued cheques** (C7). *Calm.* The owner's balance check is a later idea (Q3).
8. **Amount and payee differences warn at the field, never block** (the cheque is evidence; the person decides). *Feedback; agency.*

## 10. The three alternatives (`wireframes.html`)

- **A · Inline cheque line + To clear chip (recommended).** Cheque grows the shared cheque line in Record payment and the
  expense form (scan / drop first, Type it last); Out gets the same To clear chip as In. Best: zero new places, identical
  to In's picked A, the photo is taken when the cheque is in hand. Costs: a longer payment pane for 3+ cheques (lines
  fold). Learns from morning/Rivhit (lines), BILL (state on the payment), Qoyod (sort by due).
- **B · Cheque as a step after paying + one Cheques place.** Record payment stays short; a second step "The cheque"
  follows, then Receipt; one Cheques register shared by In and Out. Best: forms untouched, a full overview for heavy
  cheque users and accountants. Costs: always an extra step (two steps after the money, the receipt and the cheque);
  a new place that changes the In/Out map Basel already picked; skips pile up in R12. Learns from Daftra's cheque
  cycle, BILL's payment record.
- **C · Chequebook memory + the statement clears it.** No scan needed: the line is prefilled from the last cheque on the
  account (number +1); photo optional; no To clear list, a single line on Bills; clearing is suggested by the bank
  statement row. Best: fewest taps for someone writing many cheques; clearing almost automatic. Costs: the photo (the
  ticket's proof AC) becomes optional, so R12 grows; depends on statements being uploaded; no overview for the
  accountant; differs from In. Learns from Daftra's chequebook, Hashavshevet/QuickBooks reconciliation.

**Why A:** it is the shape Basel already picked twice (How was it paid? in the form; cheques received camera-first with
a To clear filter), so issued cheques add one block and one chip and nothing new to learn; it keeps the photo (the
ticket's proof AC) at the moment the cheque is in hand; and it gives the accountant the same To clear view on both
sides. C's two good ideas (number +1 from the last cheque; the statement suggests Cleared) fit inside A as
refinements: the first is already A's "+ Next cheque" and Type it prefill, the second is Q1.

## 11. MUT-1421: the document-kind chip on the To review row

Row anatomy from triage-inbox §4: `[mark] Name · [Kind chip] · [missing chip] · [action]`. The chip shows what the
reader classified; one tap opens the kinds (portal: a menu at the chip; phone: a small sheet, 44 pt rows); choosing one
re-routes (triage decision 5) and the row's action follows.

| Kind | ar | en | he | Confirm files it as |
|---|---|---|---|---|
| Receipt | إيصال | Receipt | קבלה | paid expense, proof attached |
| Tax invoice-receipt | فاتورة ضريبية/إيصال | Tax invoice-receipt | חשבונית מס קבלה | paid expense, proof + VAT document |
| Tax invoice | فاتورة ضريبية | Tax invoice | חשבונית מס | expense with VAT document; asks How was it paid? (paid → Needs receipt; Not paid yet → bill) |
| Bill (supplier's demand) | فاتورة مورد | Bill | חשבון עסקה | Bills (Save bill, due line) |
| Cheque | شيك | Cheque | צ'ק | own → MUT-1424 F3; else Income (MUT-1415) |
| Other | غير ذلك | Other | אחר | expense, no proof (Needs receipt if paid) |

| Chip state | Shows | Behaviour |
|---|---|---|
| reading | no chip, row "Reading…" | — |
| read, confident | plain chip "Bill" | tap → kinds |
| read, unsure | dotted chip "Bill?" | the row's missing chip becomes "Which document?" only when nothing else is missing; Confirm still allowed |
| couldn't classify | chip "Document?" (dotted) | Confirm files as Other unless changed |
| changed by the person | solid chip, no "?" | `review_item_rerouted {from_kind, to_kind}` or a field edit |
| changed to/from Cheque or across direction | row moves (slide) to its new group | Undo in the toast |
| offline (phone) | chip tappable, change queued | "Waiting to send" mark |
| read only (submitter's own items only) | chip without menu | — |

Copy: menu title «نوع المستند» / Document type / סוג המסמך; toast «صار {kind}» / "Now {kind}" / "סומן כ{kind}" with Undo.
Analytics: `review_item_rerouted {from_kind, to_kind, changed_profile:false}` (triage contract) and a new
`document_kind_corrected {from, to, confidence}` only if the triage event isn't sent for in-direction changes (builder picks one; never both).
QA: `portal.review.kind-chip-correct` (Bill? → Receipt → Confirm files as paid expense), `ios.review.kind-chip-correct`.

## 12. MUT-1422: new Books check rules over expenses

R8 is reserved (MUT-1362), R9 is taken (MUT-1409). Existing **R4** (expense with no receipt) already covers "paid
expense with no document"; MUT-1422 widens it (posted bill payments included, waived excluded) instead of adding a
rule (one chase list: Needs receipt and R4 agree). New:

| Id | Finds | Group label ar / en / he | Row | One-tap fix → target |
|---|---|---|---|---|
| R10 | Business-profile expense created after the release with `paidWith` null and not a bill payment or statement row | كيف دُفعت؟ · {n} / How was it paid? · {n} / איך שולם? · {n} | vendor · date · amount | the answers inline (Cash · Card · Cheque · Bank transfer · Not paid yet). Cheque → expense drawer with the cheque block (MUT-1424 F2); Not paid yet → make-bill (toast "Now a bill", Undo) |
| R11 | Open bill past its due date | فواتير تجاوزت موعدها · {n} / Bills past due · {n} / חשבונות שעבר מועדם · {n} | supplier · "was due {d}" · left | **Pay** → bill drawer `billPane=pay` |
| R12 | Issued cheque (or a CHEQUE payment) with no photo / no cheque record | شيكات بلا صورة · {n} / Cheques without a photo · {n} / צ'קים בלי תמונה · {n} | supplier · cheque no. or "No details" · due · amount | **Add photo** → the payment's cheque block with the scanner / drop zone (phone opens the camera at once) |
| R13 | Expense whose only document is a Bill (חשבון עסקה) — a demand, not proof (directives D5, MUT-1421 kind) | فاتورة مورد بلا إيصال · {n} / Bill, no receipt · {n} / חשבון עסקה בלי קבלה · {n} | vendor · date · amount · kind chip | **Add the receipt** (upload / scan into the expense); second button **Not paid yet** → make-bill |
| R4 (widened) | Paid expense, no proof of payment, not waived | ينقصها إيصال · {n} (existing) | — | Add receipt (exists) · No receipt (exists) |

Rules for all: a fixed item leaves at once (Undo in the toast); a dismissed one stays dismissed until its fingerprint
changes (existing engine); no push (Moments budget, MUT-1222); R10 and R13 only on business profiles; R11 lists
closed-month bills too (overdue is overdue; Pay itself follows the closed-month rule). Directives D5's
"VAT claimed with no VAT document" (licensed dealers) is a separate R14 the planner may keep in MUT-1422 or split;
not designed here.
QA: `portal.check.paid-how-later`, `portal.check.bill-overdue-pay`, `portal.check.cheque-no-photo`,
`portal.check.bill-doc-no-receipt`; phone `ios.check.*` same ids.

## 13. Open product questions (recommended answers)

1. **Q1 Statement clears the cheque?** A confirmed bank-statement row with the same cheque number and amount suggests
   "Cleared" on the issued cheque (one tap, never automatic). *Recommended: yes, as a follow-up ticket after MUT-1424
   (needs MUT-791's row reading the number).*
2. **Q2 Several cheques for one bill in v1?** *Recommended: yes* (each its own bill payment, one Receipt ask). A direct
   expense takes one cheque only.
3. **Q3 A "cheques leaving this week" nudge for the owner's balance?** *Recommended: no for v1* (C7: issued cheques get
   no reminder; To clear is sorted by due date). Revisit with the Moments budget.
4. **Q4 Due date of the bill a returned direct-expense cheque creates?** *Recommended: today* (the supplier is owed now), changeable.
5. **Q5 Returned after the bill was paid again another way?** *Recommended: the return reverses only that payment; if the
   bill is still fully paid, it stays Paid and the history shows the return* (no automatic credit).
6. **Q6 What do people photograph: the cheque, the stub, or nothing?** *Recommended: ask the accountant in the same
   samples request (MUT-1478 AC5); design assumes the cheque; a stub reads the same fields minus the CMC-7 line, so
   more "Check this".*
7. **Q7 Words:** issued state «مُسلَّم» / Handed over / נמסר; cleared «صُرف»; returned «راجع» (received keeps «مرتد»).
   *Recommended as written; to the Review Desk with the MUT-1401 words.*

## 14. A refined (after Basel's pick, 2026-12-09)

### 14.1 Basel's answers applied
Q1 yes (statement suggests Cleared: a follow-up ticket, §14.5 T4). Q2 yes (several cheques per bill, each its own bill
payment, one Receipt ask). Q3 no nudge in v1. Q4 a returned direct-expense cheque makes a bill due today. Q5 a return
reverses only its own payment. Q6 asked in the accountant's samples request. Q7 words as written («مُسلَّم», «صُرف»,
«راجع»; Handed over, Cleared, Returned; נמסר, נפרע, חזר), to the Review Desk with the MUT-1401 words.

### 14.2 Changes since the pick (★ = changes what Basel saw)

| # | Change | Why (principle) |
|---|---|---|
| 1 ★ | The phone camera is the **system document scanner** (VisionKit / ML Kit, `document_scanner.dart`). No custom viewfinder, no live Cheque chip, no edge-snap motion. Detection runs after capture: the shot lands in our tray and its Receipt · Cheque segment cross-fades to Cheque. | Same as the MUT-1401 moments decision (D5 dropped, D7 moved after capture); one scanner for all paper (*familiarity*) |
| 2 ★ | Step 3: **a clean read collapses to one summary line** "Cheque 004812 · Leumi •••• 5521 · due 15 Jan · ₪4,680 · From the photo". Only unsure fields open (Check this); payee and the rest sit under Details. It used to list every field. | *Simplicity*; MUT-1401 §13.2 rule |
| 3 ★ | **New step 8, own cheque from Capture**: Record as a payment → What does it pay? (the payee's open bills, oldest first, then An expense) → step 3 with the photo already read. It was in ux.md F3, not drawn. | *Starts where they already are* |
| 4 ★ | The **To clear chip hides at 0**. "Nothing to clear." shows only when the last cheque leaves while the view is open. It used to show "To clear · 0". | *Calm* (no badge for its own sake) |
| 5 | New state **3 cheques**: lines fold to summary lines ("As the last one"); Amount reads "From the cheques"; a total against what is left on the bill. | Q2 yes |
| 6 | **Cleared?** is the primary button once the due date has passed; Cleared before it stays secondary. After a tap the row keeps an Undo until the toast ends, then leaves. | *Feedback (status)*; *agency* |
| 7 | **Icons**: Scan cheque uses `camera` (MUT-1444 pick camera-B). The drop zone and Receipt slot use the existing `upload`. Methods stay words; no cheque icon on the method row. | RULES §4; MUT-1402 D13 |
| 8 | Phone targets are 44 pt on Pay, Cleared?, Returned and Type it. Method answers are 44 pt as in MUT-1402 refined A. | *Flexibility (accessibility)* |
| 9 | Switching to another method folds the cheque block away but **keeps its draft** while the pane is open. Switching back restores it. | *Survives interruptions* |
| 10 | B and C are gone from the page. The A/B/C page as Basel saw it is kept as `wireframes-abc-as-seen.html`. | — |

★1, ★2 and ★4 are refinements inside A. ★3 draws a flow already in ux.md. None reverses a decision. One line to Basel
covers them, and builders follow them unless he objects.

### 14.3 apple-design pass (refined A)

1. **Response.** Method answers, Cleared? and Returned react on press (scale .97, 100 ms). The tag colour changes on the press frame, not after the request returns. A failure rolls it back with an error toast.
2. **Spatial consistency.** The cheque block grows down from the method row and folds back into it on another answer: critically damped spring, response 0.3, the same as MUT-1402's due line. Reduced motion uses a 150 ms cross-fade. The phone's system scanner presents and dismisses itself, and its photo lands in the tray inside the same sheet.
3. **Feedback, status.** The tray thumbnail shows Reading…, then read (or Reads when online). Fields arrive with a 150 ms fade and a 30 ms stagger. This is D3 as UI motion, with no highlight drawn on the photo. Butter is used only for Check this, due today and past due.
4. **Feedback, warning.** Amount differs and payee differs show at the field before Record payment, with a one-tap Use. Duplicate shows "Already recorded · Open". None of them blocks.
5. **Agency.** Undo replaces every confirm (Cleared, Returned, the same-day undo-return). Tap the chosen method again to clear it, as in MUT-1402.
6. **Simplicity.** One summary line per clean cheque, and one unsure field at a time. Type it is a text link, never a button beside Scan or Upload.
7. **Responsibility.** The cheque photo and the supplier's receipt are two labelled slots, and a receipt dropped as a cheque is offered back as the receipt. The full account number never reaches logs or analytics (C1). Returned is disabled offline because it reverses money.
8. **Grouping & mapping.** The cheque block sits directly under the answer it qualifies; the Receipt slot sits under the cheque. On the bill, each cheque is its own payment row with its due date and photo.
9. **Familiarity.** To clear in Out is the In component with the direction flipped: same row, same sort, same verbs.
10. **Multimodal (phone).** `selectionClick` on the Cheque answer and on a manual Receipt/Cheque switch. `lightImpact` when a shot lands in the tray and on Cleared. `mediumImpact` on Returned. On Record payment, only the existing save-moment haptics. No sound. Reduced motion does not change haptics.
11. **Flexibility.** Largest Dynamic Type: summary lines wrap and amounts never truncate. VoiceOver reads a row as "Ramallah Print House, cheque 004812, due 15 January, handed over, 4,680 shekels, Cleared, Returned". Amounts, numbers and account digits are LTR isolates inside RTL.

### 14.4 What MUT-1443 already gives the server, and the gaps

| Need (MUT-1424) | MUT-1443 AC | Gap |
|---|---|---|
| Cheque object on a bill payment and on a direct expense | AC2: `POST /v1/bill-payments` and an expense's `paidWith = CHEQUE` accept `cheque {number, bankCode, branch, account, maturityOn, drawerName?, imageFileId?, readId?}` | `payeeName` isn't in AC2's object (C1 has the column). **G1:** accept `payeeName` on the issued side. |
| Several cheques for one bill (Q2), atomic | none: one cheque per request | **G2:** `POST /v1/bill-payments` takes `cheques[]` (n ≥ 1). It creates n BillPayments in one transaction under one Idempotency-Key and answers one `receiptAsk` for all the posted expenses. The sum of the cheques must equal the amount, else 422 `CHEQUES_SUM_MISMATCH`. |
| To clear list (Out) | AC3: `GET /v1/cheques?direction=ISSUED&toClear=true`, sorted by maturity | **G3:** each row embeds the counterparty (vendor name, or the customer for RECEIVED) and what it opens (`billId` / `expenseId` / `paymentId`). The list must not need one read per row. |
| Cleared | AC4: `/clear` (ISSUED) | none |
| Returned → bill reopens / direct expense → bill | AC4: `/return` reverses the BillPayment or clears `paidWith` and makes a bill; `/undo-return` the same day | **G4:** the bill made from a direct expense is due **today** (Q4). Refuse in a closed month with 422 `MONTH_CLOSED` (as bounce, MUT-1401 Q10). The receipt on a reversed payment stays in its history. |
| Add a photo later (R12) | AC5: `PATCH` edits fields while not cleared/returned | **G5:** `imageFileId` / `readId` may be patched in any state, cleared included: the photo is proof, not a money field. |
| "Add cheque details" on an older CHEQUE payment | none (cheque only on create) | **G6:** `POST /v1/cheques {billPaymentId \| expenseId \| paymentId, …}` attaches a cheque to an existing CHEQUE payment that has none, If-Match on the payment. |
| Duplicate warning | none | **G7:** `GET /v1/cheques?bankCode=&branch=&account=&number=`, or a `duplicateOf` in the create answer, so the client can warn before saving (it never blocks). |
| Own cheque from the reader (step 8) | MUT-1478 returns fields only; C10 is in `cheques.md`, not in MUT-1478's ACs | **G8:** MUT-1478 returns `direction: ISSUED \| RECEIVED \| UNSORTED` with the matched payment account (C10), and the thresholds as config. |
| Analytics | AC10 contract entries | **G9:** add `on: bill_payment \| expense`, `amount_differed`, `not_a_cheque` and `direction: issued` values in the same contract bump. |
| Local mode | AC8 | none: bills are hidden there; the expense path works |

**Recommendation:** fold G1–G7 and G9 into MUT-1443 as AC 11–14. It is Planned and not started, and they are small
additions to the same routes, so its size stays L. G8 becomes an AC on MUT-1478. If MUT-1443 has started by then, they
become one new server ticket, T3 below.

### 14.5 Ticket split

| # | Ticket | Repo | Size | Build | Depends on |
|---|---|---|---|---|---|
| T1 | **MUT-1424 → Portal: cheques I pay with** | mini-crm | M (L if MUT-1415 has not built the shared cheque block) | sonnet | MUT-1443 (+G), MUT-1478 (+G8), MUT-1423, MUT-1420; shares the block with MUT-1415 |
| T2 | **New: Phone: cheques I pay with** | mutaba3a-flutter | M (after MUT-1480; L before) | sonnet | MUT-1443, MUT-1478, MUT-1480 (scanner routing, own-cheque card), phone bills/Paid-how tickets (MUT-1469/1470) |
| T3 | (only if MUT-1443 has started) **New: Server: issued-cheque additions G1–G7, G9** | mini-crm | S–M | sonnet | MUT-1443 |
| T4 | **New (Q1): Statement row suggests Cleared** | mini-crm + flutter | M | sonnet | MUT-791 statement rows with the cheque number, T1/T2 |
| — | Books check R10–R13 | — | — | — | stay in MUT-1422 (§12); R12's fix opens T1/T2's block |

**T1 · Portal (mini-crm).** Files:
- `src/hosted/components/bills/BillPayPane.tsx`: Cheque grows the block; `cheques[]` body (G2).
- New `src/hosted/components/cheques/ChequeBlock.tsx`, `ChequeLine.tsx`, `ChequeDropZone.tsx`. These are shared with MUT-1415: if 1415 lands first, extend its block instead of duplicating it. Registered in COMPONENT_REGISTRY.
- `src/hosted/data/chequeRules.ts` (prefill, next number +1, due +1 month, amount and payee diff, own-account match by bank + last 4 against the payment accounts) and `chequeQueries.ts`.
- `src/hosted/components/expenseForm/PaidHowRow.tsx` and `HostedExpenseFields.tsx`: the block under Cheque, with the draft kept on method switch.
- `src/hosted/pages/expenses/expensesViews.ts` and `ExpensesPage.tsx`: the `to-clear` view, its chip hidden at 0.
- New `src/hosted/components/cheques/ToClearList.tsx`, shared with In: direction prop, Cleared/Cleared?/Returned, toasts with Undo.
- The bill drawer's payments list: a cheque row with tag and photo, and "Add cheque details".
- i18n `ar` / `en` / `he` keys from §6.
- `portalAnalytics` and `docs/analytics/events.json` (G9).
- `qa/features/portal/cheques.yaml` and `qa/specs/portal/cheques.spec.ts`, with a fixture cheque photo.

ACs:
1. Cheque on Record payment and on How was it paid? shows the drop zone first, Type it last. One drop is read through `POST /v1/cheques/read`. A clean read is one summary line; unsure fields open with Check this.
2. Prefill: payee from the bill, From from the CMC-7 line (shown as the account line when it matches a payment account, else "New account"), amount and due from the photo, Post-dated tag, hand-over date = Paid on.
3. Amount differs shows "Use ₪x"; payee differs shows a note; a duplicate warns with Open. None of them blocks.
4. + Next cheque: number +1, due +1 month, same account and payee, amount = what is left. Several cheques save as n payments in one request (G2) with one receipt ask.
5. A drop with no CMC-7 line that reads as a receipt offers "Use it as the receipt".
6. Saved bill: Paid, one payment row per cheque (number, due, To clear, photo), Needs receipt when the receipt slot is empty.
7. Out › To clear: sorted by due date, groups Due · past due and Later, a quiet per-currency sum. Cleared (Cleared? once past due), Returned, Undo. The chip is hidden at 0. Accountants get it read only.
8. Returned: the bill reopens with "Cheque returned · {d}"; a direct expense becomes a bill due today. Refused in a closed month with ClosedMonthNotice.
9. "Add cheque details" on an older CHEQUE payment (G6). Flag `CHEQUES` off → method only, as today.
10. ar / en / he, RTL, light / dark, keyboard and screen-reader labels.
11. Analytics per §7 plus G9.

QA ids:
- New: `portal.cheques.pay-bill-by-cheque`, `portal.cheques.pay-bill-three-cheques`, `portal.cheques.expense-by-cheque`, `portal.cheques.out-to-clear`, `portal.cheques.issued-returned`, `portal.cheques.not-a-cheque`, `portal.cheques.accountant-to-clear-read-only`.
- Re-record: `portal.bills.pay-in-two-parts` and `portal.bills.reverse-reopens`, because the Record payment pane changes. Other bills flows: not affected (they don't open the pane).

**T2 · Phone (mutaba3a-flutter).** Files:
- `lib/presentation/screens/bills/bill_payment_sheet.dart` (`chequeKey` exists): the block under Cheque.
- `lib/presentation/widgets/paid_how_row.dart`, `receipts/receipt_review_sheet.dart` (Checklist) and the keypad row in `capture/`: the block under Cheque.
- New `lib/presentation/widgets/cheque_block.dart`, shared with MUT-1480.
- `lib/domain/services/document_scanner.dart` and `scan_flow.dart`: Scan cheque opens the scanner set to Cheque.
- The Out views (`receipts/receipts_tab.dart` / `expenses_places_block.dart`): the To clear chip and list, sharing MUT-1480's list widget.
- The own-cheque card's "Record as a payment" opens a new `what_it_pays_sheet.dart`.
- `lib/domain/services/outbox_uploader.dart`: cheque payload and queued photo.
- l10n ARB files (ar / en / he), analytics.
- `mutaba3a-qa/qa/features/ios/cheques.yaml`.

ACs: as T1 1–9 on the phone, plus:
- Scan cheque opens the system scanner directly (1 tap from Cheque). The shot lands in the tray, and its Receipt · Cheque segment follows detection.
- Offline: photos queue ("Reads when online"), typed lines save, Record payment queues as `billSavedOffline` does (else Offline on the button), Cleared queues, Returned is disabled.
- Haptics and motion per §14.3; 44 pt; largest Dynamic Type; VoiceOver row label.
- Own cheque → What does it pay? → bill (step 3, photo read) or An expense (Log expense prefilled).
- iPad: the sheet becomes a form sheet (MUT-966 pattern).

QA ids:
- New: `ios.cheques.pay-bill-scan`, `ios.cheques.pay-bill-three-cheques`, `ios.cheques.own-cheque-to-bill`, `ios.cheques.out-to-clear`, `ios.cheques.issued-returned`, `ios.cheques.offline-pay`. Run on QA iPhone and QA iPhone Small, with a fixture cheque image.
- Re-record `ios.bills.pay*` only.

### 14.6 Moments pass: D2, D3, D5 against existing assets

| Id | What | Covered by | Status |
|---|---|---|---|
| D2 | camera icon on "Scan cheque" (phone); drop art on the portal | **`camera`**, picked by Basel 2026-12-08 for MUT-1444 (camera-B, `claude-design/MUT-1444-to-review/results/camera*.svg`, light/dark, @2x/@3x). The portal drop zone uses the existing **`upload`** icon (as MUT-1401 decided). | **Covered.** `camera` is not yet in either codegen set: MUT-1491/MUT-1492 add it. Whichever ticket lands first adds it, and T1/T2 must not duplicate it. Until then the button is text only (RULES §4, no stand-in). |
| D3 | read fields light on the photo | **No asset.** UI motion, as MUT-1401 resolved: fields fade in 150 ms, 30 ms stagger, with their source markers; no boxes on the photo (the reader returns fields, not coordinates). | Covered (UI motion in the ticket) |
| D5 | camera edge snap + capture | **Dropped.** The system scanner owns the viewfinder and its feedback (MUT-1401). | Not needed |
| (cheque icon) | not used in MUT-1424 | `cheque` (cheque-A, with `cheque-rtl.svg`) exists from MUT-1444 for the To review kind chip. MUT-1424's method row stays words (MUT-1402 D13). If a cheque mark is wanted on To clear rows later, reuse cheque-A. | Available, not wired |
| D9 | bill row folds to Paid on Record payment | Reuse the existing bills "paid in full" beat (`BillPayPane` / `bill_settled.dart`). | Covered (existing) |

**Result:** MUT-1424 needs nothing new from Claude Design. The moments-designer can record it as "not needed" (no
prompt.md, no inbox item), with a pointer to the MUT-1444 `camera` icon.

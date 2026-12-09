# MUT-1401 Money in: cheques received (MUT-1415 portal + phone ticket), UX

epic-ops ux-architect, 2026-12-08. Inputs: `research.md`, `cheques.md` (model C1–C9, decided), `plan/mut-1417` `.claude/designs/mut-1417/directives.md`
(D3, D4, G1, G2), MUT-1402 `ux.md` (pick A "How was it paid?", accounts pick B, "Into …" line), nav-shell `plan.md`
(Income views Owed · Received · To issue · Documents, words option 1), `DESIGN.md`, the glossary input (Confluence
MTB3A glossary 33849346 v10, "Money in"). Wireframes: `wireframes.html`, now **A refined only** (ar/en/he; light/dark;
desktop, portal at 375, phone). **Basel picked A (2026-12-08) with "camera first, automatic as much as possible, typing
last". §13 is the refined A and wins over §1–§12 where they differ.** §8 keeps B and C as he saw them, for the record.

Decided before this document and not reopened: a cheque received is money **Received on the handover day**, method
Cheque, marked **to clear** until it clears; states not deposited → deposited → cleared | bounced; a bounce has no
document, only a visible entry, the receipt stays and the amount is owed again; scanning reads every field, all
editable before saving; one cheque record and fields sheet for both directions; 7-year retention; no "Owed until it
clears" alternative.

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Where |
|---|---|---|---|---|
| Method answer | شيك | Cheque | צ'ק | the "How was it paid?" row (MUT-1402), Record income, Record payment |
| Cheque (the record) | شيك | Cheque | צ'ק | a line under the method row; a tag on the Received row |
| Several handed over at once | دفعة شيكات | Cheque bundle | צרור צ'קים | only as a title (B) and on the receipt; the person never manages a "bundle" |
| Post-dated | مؤجّل | Post-dated | דחוי | a tag on the due-date field when the date is after the handover day |
| To clear (derived, C2) | بانتظار الصرف | To clear | ממתין לפירעון | Received row tag, filter chip, accountant view |
| State: not deposited | لم يُودَع | Not deposited | לא הופקד | tag suffix "To clear · Not deposited" |
| State: deposited | مودَع | Deposited | הופקד | tag suffix |
| State: cleared | مُحصّل | Cleared | נפרע | mint tag; the row leaves To clear |
| State: bounced | مرتد | Bounced | חזר | rose tag; the Received row stays, struck by the entry |
| Bounce entry | شيك مرتد | Cheque bounced | צ'ק חוזר | statement line, Owed tag "Cheque bounced · 8 Dec" |
| Due date (maturity) | تاريخ الاستحقاق | Due date | תאריך פירעון | field, sort key |
| Fields | رقم الشيك · البنك · الفرع · الحساب · الساحب · المستفيد | Cheque no. · Bank · Branch · Account · Drawer · Payee | מספר צ'ק · בנק · סניף · חשבון · מושך · מוטב | the fields sheet (shared with MUT-1424) |

Why "Not deposited" for IN_HAND and not the glossary's «مستلم»: Received (المستلَم) is already the view's name, so a
state "received" inside Received says nothing. The other three state words follow the glossary (مودَع، مُحصّل، مرتد /
הופקד، נפרע، חזר). The row **actions** are first-person verbs people say at the counter: أودعته · انصرف · رجع /
Deposited · Cleared · Bounced / הפקדתי · נפרע · חזר (research §3: «الشيك رجع» is what a shop owner says).

### Where it lives

- **Income › Received** holds every cheque received (they are payments). A: a filter chip **To clear · n** next to
  All methods, sorted by due date, grouped "Today · past due" then "Later". B: a fifth view **Cheques** (register by
  state). C: no filter; a line above Received appears only on a day something is due and opens the day's stack.
- **Income › Owed**: a bounced cheque reopens its invoice's Owed row, or creates a new Owed row tagged "Cheque bounced ·
  date" (C4). Record payment from an Owed row can take cheques.
- **Customer › Statement**: the receipt line names its cheques with due date and state; a bounce is its own debit line.
- **Accountant's desk** (client books): the same Received filter and statement, read only.
- **Home**: nothing. No count, no total (memory: no totals on Home; the reminder carries the day's cheques).

### Entry points

1. **At the handover** (phone, the usual moment): keypad › Received › Cheque → Scan cheques; or Income › Record income.
2. **Against an invoice**: Income › Owed row › Record payment → Cheque (portal and phone).
3. **On the due date**: the deposit reminder (push / email / web notification) → Received › To clear (A, B) or the stack (C).
4. **After depositing in the bank app**: Received › To clear row › Deposited (one tap).
5. **When the bank says it bounced**: the row › Bounced → the toast's Open → Owed.

## 2. Journey

- **Rana, first cheque (phone):** Haddad Pharmacy pays ₪1,800 by cheque due 8 Dec. Keypad › Received › Cheque; the
  method row grows "Scan cheques"; one photo, the fields come back with the branch marked "Check this"; she fixes nothing,
  taps Save. The Received row says "To clear · Not deposited · Due 8 Dec".
- **The bundle (the hundredth time, desktop or phone):** Al-Bader hands six post-dated cheques for invoice 1042
  (₪27,000), 15 Dec to 15 May. From Owed › 1042 › Record payment › Cheque › Scan cheques, she shoots six in a row; the
  review walks 1 of 6 … 6 of 6; Amount fills itself from the cheques; Save 6 cheques. The save offer says
  "Issue one receipt · 6 cheques" (Basel's answer: one receipt per bundle).
- **8 Dec, 09:00:** one push "Deposit 2 cheques · Both due today". She photographs them in the Leumi app, then taps
  Deposited on each row in MTB3A (or nothing: the reminder doesn't nag twice).
- **A week after a deposit's due date:** the row says "Cleared?"; one tap.
- **A bounce:** Leumi texts that 004811 came back. Row › Bounced: the row turns rose, toast "Cheque bounced · ₪4,500 owed
  again · Undo · Open". Owed shows Al-Bader ₪4,500 tagged "Cheque bounced · 8 Dec". She calls them; the new payment is
  recorded against that row as usual.
- **The accountant (Simaan & Co.)** opens Rana's books: To clear shows what has not reached the bank; the statement
  shows the receipt with six cheques and the bounce line. He changes nothing.

## 3. Flows (A; B and C differences after each)

### F1 Record income with a cheque (Income › Record income, drawer `?newIncome=`; phone sheet)
1. Customer, Handed over (today), "How was it paid?" → **Cheque**.
2. A block **Cheques** appears under the method row: "Scan cheques" (not signed out, not offline) and "+ Next cheque".
3. Each cheque is a line: number · bank branch-account · due date · amount; one line open at a time for its fields.
4. Amount becomes the sum of the lines, read-only, marked "From the cheques". With one typed cheque and no lines yet,
   Amount is typed as today and copied into the first line.
5. "+ Next cheque" copies bank, branch, account and drawer, number +1, due date +1 month, marked "As the last one"
   (a bundle typed by hand costs one edit per cheque, the amount).
6. Save N cheques → N payments in one bundle (C3); rows tint in Received (saved-row flash), then the IssueOffer
   (MUT-648) offers one receipt for the whole bundle.
- B: Cheque hands over to the **cheque sheet** (wide drawer, photo | fields, the bundle as tabs). The income form keeps a
  summary line "6 cheques · ₪27,000 ›".
- C: the block is only "Scan cheques" (primary) and "+ Cheque"; lines show number, date, amount; fields open only by Edit
  or when the reader is unsure.

### F2 Scan and confirm (C6)
1. Phone: the camera opens with a cheque-shaped frame and keeps shooting ("3 of 6", Done · 2); portal: upload photos
   (drop several), or a phone handoff later.
2. Review, one cheque at a time ("2 of 6"): photo beside the fields (portal wide drawer grid, DESIGN.md; phone: photo
   on top, checklist rows like MUT-537). Read fields carry "From the photo"; low-confidence ones are butter with
   "Check this" and come first.
3. Next … Done returns to the lines in F1 (A, C) or saves (B). Nothing is saved until the person saves.
- Reader failure: banner "Couldn't read it · type the fields", the photo stays, empty fields.
- Unknown bank code: inline at the field before Save. Same cheque already recorded (bank + branch + account + number):
  a butter warning "Already recorded · 2 Dec · Open", never a block (question 5).

### F3 A bundle of post-dated cheques
Same as F1/F2, all lines in one save. Basel decided (2026-12-08): one receipt for the bundle. The offer is "Issue one receipt · 6 cheques" and
the receipt lists one line per cheque with its own due date (morning's pattern).

### F4 Record payment from an Owed row
Customer and invoice prefilled; Amount = what is left; Cheque → the same block. Cheques allocate oldest first to the
named invoice(s); a sum above the debt shows "₪x over what is owed" under Amount and the rest stays unallocated (existing
rule). A sum below shows "₪x left" and the invoice stays in Owed with the rest.

### F5 To clear (A: Received filter)
- Received › **To clear · n**: rows with state Not deposited or Deposited, sorted by due date, groups "Today · past due"
  then "Later"; per currency a quiet sum (Income is not Home; ADR-004 per currency).
- Row: customer · cheque number, bank, branch-account · due · state tag · amount · actions.
- Actions: Not deposited → **Deposited · Bounced**; Deposited → **Cleared** (reads "Cleared?" once the due date has
  passed) **· Bounced**. One tap each, the tag changes on the same frame, toast with Undo, no confirm.
- Cleared rows leave the filter after the toast; All methods still shows them with a mint "Cleared" tag.
- Opening a row opens the payment drawer with a **Cheque details** section (fields editable while Not deposited; the
  photo; a state history "Deposited 9 Dec · Rana").
- B: the Cheques view is a board by state with the same actions on cards. C: no filter; the day's stack (F7).

### F6 Bounced
1. Bounced → row rose, tag "Bounced"; toast "Cheque bounced · ₪4,500 owed again" · Undo · Open.
2. Undo: within the toast, and on the row the same day ("Undo" text button), via `undo-bounce` (C4).
3. Owed: the invoice row reopens, or a new Owed row "Cheque bounced · 8 Dec" with the cheque number. Record payment on it
   as usual.
4. The receipt stays as issued; the statement shows a "Cheque bounced" debit line. No document is created.

### F7 Deposit reminder (C7)
One reminder per profile per day on a due date with any cheque Not deposited (existing engine, MUT-601 caps): "Deposit
the cheque · Haddad Pharmacy · ₪1,800 · due today", or "Deposit 2 cheques · Both due today". Push on the phone, the
notification inbox and email on the web. A and B open Received › To clear (today group on top). C opens a stack of the
day's cheques (Deposited / Not yet / Bounced), and needs a second kind "Cleared?" a few days after the due date.

### F8 Client statement
The receipt line "Receipt 0318 · cheques 004811–004816" with each cheque's due date and state under it; a bounce is a
separate debit line "Cheque bounced 004811 · Arab Israel Bank 34-182-220471" that brings the balance back up.

### F9 Accountant (read only)
Same Received filter, statement and details; no actions, no Record; "Read only" tag (ACCOUNTANT_DOMAINS read, C8).

## 4. Edges

| Edge | Behaviour |
|---|---|
| Signed out (local mode) | No reader: no Scan button anywhere. Manual lines with "+ Next cheque". States, filter, bounce and statement work over IndexedDB (C8). |
| Offline (phone) | Scan off, "Scan cheques · Offline". Manual cheques save and queue ("Waiting to send · 1"); state taps queue the same way. Builder confirms the phone's income queue takes the cheque payload; if not, Save shows Offline. |
| Flag `CHEQUES` off | Cheque stays a method-only answer as MUT-1448 left it; no lines, no filter. |
| Older cheque payments (no record) | Row shows "Add cheque details" (C1); the same block opens in the payment drawer. |
| Personal profile | Same as a business: cheques received are money in. (No receipt offer if the profile issues none.) |
| Firm submitter | Income is hidden for submitters (nav-shell edge); nothing new. |
| Closed month | Recording into a closed month is refused as today. State taps are allowed (no money moves: cash basis, C4) except Bounced, which reverses a payment: refused with the closed-month notice and "Open the month" for the owner. |
| Third-party (endorsed) cheque | Drawer differs from the customer; allowed, no warning (question 3). |
| Foreign-currency cheque | Currency follows the payment (₪ by default); the line shows the currency code; per-currency sums. |
| Cheque from a Palestinian bank | Bank field accepts "Other bank" with a typed name (question 6). |
| Second device | State changes show on the next read; the If-Match conflict (C1 version) shows "Changed on another device · Reload" in the drawer banner. |
| Two people tap Deposited | Second tap is a no-op with the current state shown. |
| Undo after the toast | Deposited/Cleared: the row's state history allows "Back to Not deposited" from the details (rare, progressive disclosure). Bounced: the row's Undo the same day. |

## 5. State inventory

| Screen | States |
|---|---|
| Method row | Cheque not chosen; chosen (block shown); offline (Scan off); signed out (no Scan); flag off (method only) |
| Cheque lines | none; 1..n folded; one open; "As the last one" prefill; read ("From the photo"); low confidence ("Check this"); field error (unknown bank, branch not 3 digits, number not digits); duplicate warning; sum vs Owed: exact / over / under |
| Scan (camera) | permission not asked (system prompt on first Scan); denied (row "Camera off · Settings", manual still works); shooting n of N; reading (per cheque); read; failed |
| Scan review | n of N; all good; some to check; failed reading; back to lines |
| Save | busy (button keeps label); saved (row flash + IssueOffer); refused (banner at top of the drawer); offline queued |
| Received · To clear | loading (Skeleton); rows grouped; empty ("Nothing to clear."); filtered empty; row: not deposited / due today (butter) / past due not deposited (butter) / deposited / past due deposited ("Cleared?") / cleared (leaves) / bounced (rose, Undo today); action busy; action refused (toast, error tone); read only |
| Toasts | Marked deposited · Undo; Cheque cleared · Undo; Cheque bounced · ₪x owed again · Undo · Open |
| Owed | reopened invoice; new row "Cheque bounced · date"; Record payment |
| Reminder | one cheque; several; capped (not sent; the filter still shows them); opened |
| Statement | receipt with cheque lines and states; bounce line; read only |
| Details (payment drawer) | editable fields (Not deposited); read-only fields after Deposited except the photo; state history; "Add cheque details" for older payments |

## 6. Copy deck

| Key | ar | en | he |
|---|---|---|---|
| method | شيك | Cheque | צ'ק |
| cheques (block) | الشيكات | Cheques | צ'קים |
| scan | صوّر الشيكات | Scan cheques | סריקת צ'קים |
| upload (portal) | ارفع صور الشيكات | Upload cheque photos | העלאת תמונות צ'קים |
| nextCheque | + الشيك التالي | + Next cheque | + הצ'ק הבא |
| fields | رقم الشيك · البنك · الفرع · الحساب · تاريخ الاستحقاق · المبلغ · الساحب · المستفيد | Cheque no. · Bank · Branch · Account · Due date · Amount · Drawer · Payee | מספר צ'ק · בנק · סניף · חשבון · תאריך פירעון · סכום · מושך · מוטב |
| handover | تاريخ الاستلام | Handed over | תאריך קבלה |
| postDated | مؤجّل | Post-dated | דחוי |
| fromCheques | من الشيكات | From the cheques | מהצ'קים |
| fromPhoto | من الصورة | From the photo | מהתמונה |
| asLast | مثل السابق | As the last one | כמו הקודם |
| check | تأكّد منه | Check this | לבדוק |
| ofN | {i} من {n} | {i} of {n} | {i} מתוך {n} |
| saveN | حفظ {n} شيكات | Save {n} cheques | שמירת {n} צ'קים |
| savedN | سُجّلت {n} شيكات · {a} | {n} cheques recorded · {a} | נרשמו {n} צ'קים · {a} |
| issueOne | إصدار إيصال واحد · {n} شيكات | Issue one receipt · {n} cheques | הפקת קבלה אחת · {n} צ'קים |
| toClear | بانتظار الصرف | To clear | ממתין לפירעון |
| inHand / deposited / cleared / bounced | لم يُودَع / مودَع / مُحصّل / مرتد | Not deposited / Deposited / Cleared / Bounced | לא הופקד / הופקד / נפרע / חזר |
| actions | أودعته · انصرف · رجع | Deposited · Cleared · Bounced | הפקדתי · נפרע · חזר |
| clearedQ | انصرف؟ | Cleared? | נפרע? |
| dueOn / dueToday / dueWas | يُصرف {d} / يُصرف اليوم / استُحق {d} | Due {d} / Due today / Was due {d} | לפירעון {d} / לפירעון היום / היה לפירעון {d} |
| tDeposited | صار مودَعاً · تراجع | Marked deposited · Undo | סומן כהופקד · ביטול |
| tCleared | انصرف الشيك · تراجع | Cheque cleared · Undo | הצ'ק נפרע · ביטול |
| tBounced | رجع الشيك · {a} مستحق من جديد | Cheque bounced · {a} owed again | הצ'ק חזר · {a} שוב בחוב |
| bounceEntry | شيك مرتد | Cheque bounced | צ'ק חוזר |
| fromBounce (Owed tag) | شيك مرتد · {d} | Cheque bounced · {d} | צ'ק חוזר · {d} |
| over / left | {a} زيادة عن المستحق / يبقى {a} | {a} over what is owed / {a} left | {a} יותר מהחוב / נותרו {a} |
| reminderT / B | أودِع الشيك / {c} · {a} · يُصرف اليوم | Deposit the cheque / {c} · {a} · due today | להפקיד את הצ'ק / {c} · {a} · לפירעון היום |
| reminder2T / B | أودِع {n} شيكات / تُصرف اليوم | Deposit {n} cheques / Due today | להפקיד {n} צ'קים / לפירעון היום |
| readFail | ما انقرأ الشيك · اكتب الحقول | Couldn't read it · type the fields | לא הצלחנו לקרוא · יש להקליד |
| unknownBank | رمز بنك غير معروف | Unknown bank code | קוד בנק לא מוכר |
| dup | مسجّل من قبل · {d} | Already recorded · {d} | כבר נרשם · {d} |
| addDetails | أضف تفاصيل الشيك | Add cheque details | הוספת פרטי הצ'ק |
| empty | لا شيكات بانتظار الصرف. | Nothing to clear. | אין צ'קים לפירעון. |
| offline / waiting | بلا اتصال / بانتظار الإرسال | Offline / Waiting to send | אין חיבור / ממתין לשליחה |

Arabic plural agreement (شيكان، 3–10 شيكات، 11+ شيكًا) goes through ICU plural rules; the deck shows the 3–10 form.
Dates use Levantine months and Latin digits (كانون الثاني), times 24-hour (the reminder at 09:00). Numbers, cheque
numbers and bank-branch-account are LTR isolates in mono.

## 7. Decisions (A) and the principle behind each

1. **Cheque is an answer in the row Basel already picked, not a new place.** *Familiarity; starts where they already
   are.* (MUT-1402 pick A; morning adds cheques inside the receipt's payment lines.)
2. **One line per cheque; the amount is their sum.** No double typing, a bundle is just more lines. *Fewest decisions.*
   (morning: one receipt, a line per cheque with its own date.)
3. **"+ Next cheque" infers the rest of a bundle** (same bank and account, number +1, a month later). *Nothing to set
   up.* (Post-dated bundles are monthly in practice; research §1.)
4. **The reader suggests, the person confirms; unsure fields come first.** *Responsibility; agency.* (No invoicing app
   reads cheques; banks read them but publish no accuracy: research §4, §5.6.)
5. **To clear is a filter of Received, sorted by due date, today first.** *Simplicity; wayfinding.* (Qoyod: sort by due
   date daily, deposit what is due today or tomorrow.)
6. **One tap per state, Undo instead of a confirm** — including Bounced, whose Undo lasts the day. *Agency
   (forgiveness).* (Zoho and QuickBooks make bounce accounting surgery: research §5.4.)
7. **A bounce is visible where the money is:** the row turns rose, Owed reopens, the statement gets a line; no document.
   *Feedback (status); calm.* (Decided D4; Qoyod/QuickBooks reverse and restore the customer balance.)
8. **No "Undeposited funds" concept.** People see To clear, never an account. *Simplicity.* (research §5.5.)
9. **"Cleared?" asks only after the due date**, because the bank presents a photo-deposited cheque by itself and
   "deposited" may be the last thing the person does. *Calm.* (research §1, the Sept 2026 deposit-by-photo change.)
10. **One deposit reminder per day, through the existing engine and its caps.** *Calm.* (MUT-601; C7.)
11. **Words people say at the counter** for actions (أودعته، رجع), the glossary's words for states. *Arabic first.*
12. **Nothing on Home.** *Calm;* Basel's rule.
13. **Methods and states are words, not icons**; the camera and Reports icons are Claude Design placeholders [D1, D2].
    *RULES §4: icons only from our set.*

## 8. The three alternatives

- **A · Cheque lines in the form (recommended).** Picking Cheque grows cheque lines in Record income / Record payment;
  Received rows carry To clear tags; a To clear filter by due date with one-tap actions. Best: one place, no new view,
  reuses the picked method row, bundle = short lines, identical signed out. Costs: a long drawer for big bundles (lines
  fold); the lifecycle sits in a filter (the reminder opens it). Learns from morning and Qoyod.
- **B · A cheque sheet and a Cheques view.** Cheque hands over to a dedicated wide cheque sheet; Income gets a fifth
  view, Cheques, a board by state. Best: the clearest overview of the cycle, good for heavy cheque users and
  accountants. Costs: changes the picked Income map (five views), the same payment in two places, more to learn. Learns
  from Daftra's Cheque Cycle, Qoyod's register, Tally.
- **C · Record fast, the app walks the cheque.** Recording is a camera with one line per cheque; no filter or register;
  each due date's reminder opens a stack (Deposited / Not yet), and a later "Cleared?" stack. Best: fewest screens,
  strongest on the phone, the lifecycle comes to you. Costs: depends on reminders (caps can drop one), no overview of
  all cheques to clear, needs a second reminder kind, weak on desktop and for the accountant. Learns from bank
  deposit-by-photo apps, Qoyod's daily advice, MUT-1002 daily check-in.

**Why A:** it adds one block to a form Basel already picked and one filter chip to a view that already exists, so
nothing new is learned and the Income map stays Owed · Received · To issue · Documents; it works the same signed out
(where C's camera-first idea fails) and gives the accountant the overview B offers without a fifth view. If Basel likes
C's stack, it can be added later as what the A reminder opens on the phone, without changing anything else.

Shared by all three (in the page once): statement, accountant view, bounce and Owed, edges, and the shared fields sheet
reused for a cheque the business pays with (MUT-1424; its Out flows are not designed here: payee = supplier, drawer =
the business's own account, chosen from its bank accounts, ADR-482).

## 9. Placeholders for the moments-designer (after the pick)

| Id | Kind | Where |
|---|---|---|
| D1 | icon | Reports corner (exists) |
| D2 | icon | camera on "Scan cheques" (check the generated set first) |
| D3 | motion | read fields light up on the cheque photo as they fill |
| D4 | motion | C only: a card leaves the stack toward its answer |
| D5 | motion | phone camera: edge snap and capture |
| D6 | still/motion | the save moment for a bundle (existing IssueOffer moment, maybe reused) |

## 10. Analytics (C9, ships with the tickets)

`cheque_recorded {direction: received, source: scan|manual, count, post_dated, surface}` on save;
`cheque_read {fields_read, fields_edited}` on review Done; `cheque_state_changed {direction, to}` on each tap and Undo
(`to` = the restored state); `cheques_to_clear_opened {direction, surface}` on the filter chip and on opening from the
reminder.

## 11. QA scenarios (for the plan; web specs in `qa/features/portal/income.yaml`, phone `ios.income.*`)

1. `cheque-record-manual`: Record income › Cheque › type one cheque › Save → Received row "To clear · Not deposited".
2. `cheque-bundle-from-owed`: Owed › invoice › Record payment › Cheque › + Next cheque ×5 › Save 6 → six rows, invoice settled, offer "Issue one receipt · 6 cheques".
3. `cheque-scan-confirm` (signed in): upload two photos › review 1 of 2, 2 of 2 › edit a field › Done › Save → fields as edited.
4. `cheques-to-clear`: To clear filter › order by due date › Deposited › Undo › Deposited › Cleared → leaves the filter.
5. `cheque-bounce`: Bounced → toast, Owed shows "Cheque bounced", statement shows the line; Undo restores.
6. `cheque-signed-out`: local mode: no Scan button, manual cheque saves, filter works.
7. `cheque-accountant-read-only`: desk › client › Received › To clear: no actions.
Reminder: covered by the reminder engine's own test with a seeded due-today cheque (manual on the phone push).

## 12. Product questions for Basel (beyond the pick), one line each with the recommendation

1. ~~One receipt for a bundle, or one per cheque?~~ **Decided by Basel (2026-12-08): one receipt listing every cheque, each with its own date.** The bundle flow shows it.
2. **Should "Deposited" and "Cleared" be one step?** Banks now present a photo-deposited cheque themselves, so many will never come back to tap Cleared. Recommended: keep both, but ask "Cleared?" only once the due date has passed, and never auto-clear.
3. **Endorsed (third-party) cheques: allowed silently?** Recommended: yes, the drawer field shows who signed; no warning.
4. **(C only) a second reminder kind "Cleared?"** a few days after the due date. Recommended: not needed under A.
5. **Duplicate cheque (same bank, branch, account, number): warn or block?** Recommended: warn with Open, never block.
6. **Cheques drawn on Palestinian banks** (not in the Bank of Israel code list): Recommended: allow "Other bank" with a typed name; the uniform file gets the code only for Israeli banks (accountant to confirm).
7. **A bounce fee** (the bank's charge, or one billed to the customer): Recommended: not in v1.
8. **Re-presenting a bounced cheque** (the bank tries again): Recommended: not in v1; the new payment is recorded against the reopened Owed. Add "Deposited again" later if people ask.
9. **Words:** English "cheque" (house spelling) vs "check"; Hebrew צ'ק (the method row already says צ'ק) vs the glossary's שיק; Arabic bounced «مرتد» (glossary) vs «راجع» (everyday, research). Recommended: cheque, צ'ק, «مرتد» for the state with «رجع» as the action verb. To the Review Desk.
10. **Bounced in a closed month** (reverses a payment): Recommended: refused with the closed-month notice, the owner reopens the month, as every money change there.


## 13. A refined (after Basel's pick, 2026-12-08)

Basel: "A is nice, but camera must come first in any case, we want speed of logging and automatic always as much as
possible, just like receipts/invoices/etc.. statements, cheques also need to be read and scanned correctly whether
through camera, sending to an email, or manually (keep that option, but last option)." Plus C10 (cheques.md): the reader
decides In or Out.

### 13.1 Entry point: Capture › Scan, one camera for receipts and cheques

- **Phone, cheque in hand: Capture (home) › Scan = 1 tap.** The camera reads receipts and cheques. It knows a cheque by
  its CMC-7 line and lights the **Cheque** chip on the same frame. Then the photo goes to Income, not to Out › To review.
  The chips Receipt · Cheque under the viewfinder let the person correct it.
- **Second door: keypad › Received › Cheque = 2 taps.** It opens the same camera, already set to Cheque. Income ›
  Record income › Cheque and Owed row › Record payment › Cheque also open the camera straight away.
- **Why Capture's Scan, and not the floating bar or the Income header:** Capture is home (nav-shell D7). Its Scan is
  where a person already goes with paper in hand (*starts where they already are*). The floating bar's slots are
  navigation, and a sixth button would crowd it at 375 pt (*simplicity*). The Income header is a screen deeper. One camera
  for all paper means one habit (*familiarity*). It costs no decision: detection picks the kind, the chip corrects it
  (*fewest decisions; agency*).
- **Portal:** the Cheque answer shows a **drop zone first** (drop or Upload, several at once), then one line "Or forward to
  receipts@mtb3a.com", and **Type it** last, as a quiet text link. There is no "send from phone" step. The portal has no
  such pattern for the owner (`/u` upload links are for employees, MUT-998), and the phone app already scans into the
  same books (*purpose*).
- **Signed out (local mode):** no reader and no email, so Type it is the only way in.

### 13.2 Automatic as much as possible (prefill rules)

| Field | Filled from, in this order | Marker |
|---|---|---|
| Customer | 1. past cheques with the same bank + branch + account; 2. drawer name matches a customer; 3. otherwise "New customer: {drawer}" one tap (Q-N2) | From past cheques / From the drawer |
| Pays (the Owed) | the invoice the flow started from (Owed row); else that customer's oldest open Owed in the cheque's currency; else none (unallocated) | Oldest open |
| Amount | the sum of the cheques | From the cheques |
| Handed over | today (camera, portal); the email's date (by email, Q-N3) | — |
| Every cheque field | the reader (C6) | From the photo; unsure → **Check this** (butter, opened) |

Only fields marked Check this, and a missing customer, are open. Everything else is folded under the cheque line's
Details. A clean read is reviewed in one glance and saved in one tap.

### 13.3 Flows that changed

- **F1/F2 (phone):** Scan → multi-shot camera, one cheque per shot, a counter "Cheque · 3", **Done · n** → the review
  sheet, prefilled per 13.2 → **Save n cheques** → saved rows + "Issue one receipt · n cheques".
- **F1/F2 (portal):** Cheque → drop zone → wide reading drawer (photo | only the unsure fields; the rest under Details) →
  Done → the Record income drawer prefilled with the lines → Save.
- **By email (new, F10):** a photo or PDF forwarded to receipts@mtb3a.com from a verified sender is read the same way.
  - Cheque from someone else: **Income › Received › To clear**, group **To confirm** at the top. The row shows the
    customer guess, "By email · 8 Dec" and the due date, with **Confirm**. Confirm opens the same review prefilled.
    Nothing counts as received until it is confirmed (working assumption, Q-N1).
  - Own cheque (C10: bank + account match a payment account, or the drawer matches the legal or trade name): Out, MUT-1424.
  - Unclear: stays in To confirm as **"Income or expense?"** with two buttons. Income opens the review; Expense hands it
    to MUT-1424. This lasts until MUT-1444's triage inbox takes it.
- **Own cheque in the camera (C10):** a card "Your own cheque · Leumi •••• 5521" with **Record as a payment** (Out) and
  **It's received**. On the portal it is the same card as a banner in the reading drawer.
- **Type it (last):** one cheque open; "+ Next cheque" copies bank, branch, account and drawer, sets the number +1 and
  the due date +1 month. **Other bank** takes a typed name.

### 13.4 Basel's small calls, applied (planner's defaults)

Two steps: Deposited, then "Cleared?" only after the due date, never automatic. Endorsed cheques are allowed with no
warning. Duplicates warn with Open and never block. "Other bank" takes a typed name. Words: "cheque", צ'ק, «مرتد» as the
state, «رجع» as the action. No bounce fee and no re-deposit in v1.

### 13.5 What changed from what Basel saw

| Change | Principle |
|---|---|
| Cheque opens the camera (phone) or a drop zone (portal) first; Type it is a quiet last link | Simplicity; starts where they already are |
| New 1-tap door: Capture › Scan detects a cheque and routes it to Income | Familiarity; fewest decisions |
| Customer, Owed and amount prefilled with source markers; only unsure fields open | Nothing to set up; simplicity |
| Review shows one unsure field, the rest folded (it was one cheque's full fields open) | Simplicity |
| By email: To confirm group on top of To clear, including "Income or expense?" items | Wayfinding; responsibility |
| Own cheque detected → "Record as a payment" offer | Agency |
| Other bank with a typed name; duplicates warn only | Flexibility; agency |
| B and C removed from the page | — |

### 13.6 apple-design pass (refined A)

1. **Response.** The Cheque chip lights on the same frame the CMC-7 line is found. The shutter reacts on press. A thumbnail
   lands in the tray when the shot is taken, before the read finishes.
2. **Feedback, status.** The counter "Cheque · 3" and each tray thumbnail show reading, then read or unsure. On the
   portal the drop zone becomes "Reading 6 cheques" in place.
3. **Simplicity.** One field open per unsure cheque. Details stay folded. Type it is a text link, never a button beside
   Upload.
4. **Agency.** Detection can be corrected (Receipt · Cheque chips), and the own-cheque offer has "It's received". Every
   prefilled value is one tap to change. State taps have Undo, never a confirm.
5. **Spatial consistency.** The camera rises from the Scan button and settles into the review sheet. Closing returns to
   Capture along the same path. On the portal the drop zone widens into the reading drawer, and Done folds it back into
   the cheque lines of the same drawer.
6. **Feedback, warning inline.** Check this and Already recorded sit at the field and on the cheque line, before Save.
7. **Responsibility.** Email items wait for Confirm and come only from verified senders. The full account number never
   goes to logs or analytics (C1). The own-cheque check stops a cheque the business wrote from being recorded as income.
8. **Familiarity.** It is the same Scan, the same source markers ("From the photo", "From past cheques") and the same
   To confirm idea as receipts in Out › To review.
9. **Flexibility.** The shutter sits in the thumb zone and multi-shot works one-handed. VoiceOver says "Cheque detected,
   3 so far". Targets are 44 pt. Under reduced motion, the edge snap becomes a static frame highlight.
10. **Multimodal.** A light haptic on capture, a selection haptic when a cheque is detected (same frame as the chip), and
    a success haptic only on Save. No sound.

### 13.7 State inventory for the moments pass

| Surface | States | Placeholder |
|---|---|---|
| Capture Scan button | idle; pressed | D2 icon (camera; check the generated set first) |
| Camera | permission not asked; denied (manual still works); looking; cheque detected (chip lit); receipt detected; captured n; reading; own cheque card; offline (photos queue, read later) | D5 motion: edge snap + capture; **D7 (new)** motion: Cheque chip lights on detection; **D8 (new)** motion: own-cheque card rises from the tray |
| Portal drop zone | empty; drag over; reading n; read; failed; signed out (hidden) | D2 still: drop art; D3 motion: read fields light up on the photo |
| Review (sheet / drawer) | all clean (folded); n to check; customer guessed / new customer; Owed guessed / none; over / under the debt; duplicate; saving; offline queued | — |
| Save | n cheques recorded + one-receipt offer | D6 save moment (reuse IssueOffer's) |
| To clear | To confirm (email); Income or expense?; not deposited; due today; past due; deposited; "Cleared?"; bounced with same-day Undo | — |
| Reminder | one; several; capped | — |
| Retired | D4 (C's stack) | — |

### 13.8 New product questions (for Basel; not decided)

- **Q-N1** Should an emailed cheque with a confident read and a known customer save itself as Received, or always wait in To confirm? (The page assumes it waits.)
- **Q-N2** When the drawer is not a known customer, should MTB3A create the customer from the drawer name automatically, or offer "New customer: {name}" for one tap?
- **Q-N3** For an emailed cheque, is the handover date the email's date or the day it is confirmed?
- **Q-N4** Do cheque reads count toward the plan's scan limit like receipts, or are they free?

# MUT-1444 UX: one To review for everything that arrives untyped (in and out)

epic-ops ux-architect, 2026-12-08. Inputs: `shape.md` and `research.md` (this folder), nav-shell plan (revision 3:
bar Home · Income · Expenses · Customers; Expenses views To review · Bills · Receipts · Needs receipt; Income views
Owed · Received · To issue · Documents; phone Capture home, top bar Account · Out · In, floating bar), MUT-1401 ux §13 and
cheques C10, MUT-1402 ux (How was it paid?, Bills, payment accounts), MUT-1067 (email-in; the word To review), MUT-507/509
(invoice copies), portal and phone `DESIGN.md`, Confluence "Intake and triage terms (MUT-1444)", memory rules.
Wireframes: `wireframes.html` now shows **refined A only** (desktop portal and phone side by side; en/ar/he;
light/dark; states). B and C as Basel saw them are in git at 44dca4dd7.

**Status: Basel picked A (2026-12-08, inbox item mut-1444-1208194149).** His answers: the name stays To review,
widened to in and out; an item with no profile shows in each of the person's profiles with "Which profile?", and
co-owners never see each other's items; Income's invoice-copy To review (MUT-509) is absorbed; Later answers stay in
Books check. **§11 (A refined) wins over anything above it.** §1–§10 are kept as the record of what he chose from.

---

## 0. Challenges to the Shape and to the planner's candidates

The Shape's decisions stand. Five points need a word, two of them against the planner's candidate A as written:

1. **No fifth item in the bar (against candidate A's "To review chip in the bar").** Basel picked shell B with a
   *four*-item pill on 2026-12-08 so the bar stays calm and legible at 375 px. A To review item in the pill reopens that
   pick. In the wireframe A, the list has its own route (`/p/:id/review`) but is entered from **Home's waiting lane**
   (Home is already receipts-first, MUT-657, and its To review group exists: `ToReviewGroup.tsx`), from **Expenses › To
   review** (the same list, filtered), and from a quiet **To review · n** line on Income's header. Home's pill item
   carries a small count dot only when something waits. *Familiarity; calm.*
2. **The phone badge cannot stay on Out (shell change for MUT-1441).** Basel's shell puts the To review badge on the
   Capture top bar's Out. Once the list holds income too (a customer's cheque, a POS invoice copy), a badge on Out lies
   about where things are. In A the count moves to its own top-bar button (the Inbox icon from our set + the number),
   **shown only when something waits** and gone at inbox zero. Out and In carry no badge. This is a shell change Basel
   must see: it is in the wireframe and in his inbox item. In B the badge stays on Out (Basel's shell as picked) and In
   gains one. In C the badge becomes a "Review · n" button on Capture.
3. **B adds a view Basel didn't pick.** B needs Income › To review, but Basel's Income views are Owed · Received · To
   issue · Documents (revision 3). B either adds a fifth Income view or hides income items in Received › To clear ›
   To confirm (MUT-1401 §13.3), which fits cheques but not invoice copies. That is B's real cost and the main reason it
   is not recommended.
4. **No amounts on Home's lane.** The Shape doesn't say it; memory does (no totals on home, and today's
   `ToReviewGroup` passes `showAmount={false}`). The waiting lane shows source, name and day per card, never ₪. The list
   itself and the drawer show each item's own amount (single-record detail is allowed).
5. **Unsorted items in every profile's list.** Shape Q3 (show the person's no-profile items with "Which profile?" in the
   current profile's list) is kept. Consequence, accepted: the same Unsorted item appears in each of the person's
   profiles until routed; the count counts it once per profile view. Model 2 is respected because the item has no
   profile yet and the question *is* the profile choice. Co-owned profiles never show another owner's Unsorted items
   (Shape risk; QA scenario 14).

Not challenged: the name **To review / للمراجعة / לבדיקה** widened to both directions (MUT-1067 decision 1 and the
Confluence terms page both rule out a second name; no memory rule against it); To review = before the books, Books check
= in the books; Later answers go to Books check; one row per statement and per Claude batch; invoice copies absorbed.

---

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| The place | للمراجعة | To review | לבדיקה | one list per profile, in and out |
| An item | (no word on screen) | (no word) | (no word) | rows are named by what they are: vendor, customer, file name |
| Direction | دخل · مصروف | Income · Expense | הכנסה · הוצאה | a field on the item, correctable |
| Direction unknown (row's question) | دخل أم مصروف؟ | Income or expense? | הכנסה או הוצאה? | primary action = two buttons |
| Profile unknown (row's question) | أي ملف؟ | Which profile? | איזה פרופיל? | person's Unsorted (ADR-048) |
| Kind (chip, correctable) | إيصال · فاتورة · فاتورة ضريبية · شيك · نسخة فاتورة · كشف حساب | Receipt · Bill · Tax invoice · Cheque · Invoice copy · Statement | קבלה · חשבון · חשבונית מס · צ'ק · העתק חשבונית · דף חשבון | decides where Confirm files it (MUT-1421) |
| Batch from Claude | من Claude · {n} | From Claude · {n} | מ-Claude · {n} | one row; opens the batch review (MUT-1391) |
| Statement | كشف لئومي •••• 5521 · {n} سطرًا | Leumi •••• 5521 statement · {n} rows | דף חשבון לאומי •••• 5521 · {n} שורות | one row; opens its review (MUT-791) |
| Confirm (one) | تأكيد | Confirm | אישור | files it; becomes money |
| Confirm (bulk) | تأكيد {n} | Confirm {n} | אישור {n} | clean rows only |
| Remove | إزالة | Remove | הסרה | dismiss; Undo in the toast |
| Missing-field chips | ينقصه التاريخ · ينقصه المبلغ · لم تُقرأ · موجود أيضًا في {profile} | Missing date · Missing amount · Couldn't read · Also in {profile} | חסר תאריך · חסר סכום · לא נקרא · קיים גם ב{profile} | one chip per row, the most blocking one |
| Source marks | مسح · من البريد · رُفع · من Claude · من كشف · كُتب على الهاتف | Scan · By email · Upload · From Claude · From a statement · Typed on phone | סריקה · במייל · הועלה · מ-Claude · מדף חשבון · הוקלד בטלפון | icon + word, both |
| Reading | تُقرأ… | Reading… | בקריאה… | the row is there at once |
| Inbox zero | لا شيء للمراجعة. | Nothing to review. | אין מה לבדוק. | reuses the released string |

Names held back on purpose: no "Inbox", "Unsorted", "Pending", "Drafts", "To sort" on screen (MUT-1067 decision 1;
Confluence: "Unsorted" collides with ADR-048). Unknown rows are grouped under **the question itself** as a heading
("Income or expense? · 2"), so the question is the label and no new place name is needed. *Says only what's needed.*

### What is not in To review
- Books check items (Later answers, Needs receipt, missing קבלה, R8 duplicates after filing): in the books, not before.
- Expenses › To approve (an employee's submitted expense waiting for the owner, ApprovalQueue): typed by a person, a
  permission step, not triage.
- Bills to pay: Expenses › Bills.

### Where it lives

| Surface | A · One place (recommended) | B · Two doors and a sorter | C · Process mode |
|---|---|---|---|
| Portal route | `/p/:id/review` (new), `?view=all|income|expenses` | `/p/:id/expenses?view=review` (today) + `/p/:id/owed?view=review` (new Income view) | `/p/:id/review` split view |
| Portal entry | Home lane "To review · n" (See all); Expenses › To review = list filtered to Expenses; Income header line "To review · n" | Expenses › To review; Income › To review; Home lane shows "Which one? · n" tray + both counts | Home lane "Start · n"; Expenses › To review opens the same split at the first expense |
| Phone entry | Capture top bar: Inbox icon + count (only when > 0) | Out badge (expenses) + In badge (income); tray on top of both | Capture: "Review · n" button over the keypad → full-screen cards |
| Phone screen | one list, chips All · Income · Expenses | Receipts tab To review (today) + Income To review (new) | card stack, one decision per card |
| iPad | list + detail split (MUT-966 pattern) | same per section | split, same as portal |

### Entry points (all alternatives; where each new item appears)

| Source | Lands | First thing the person sees |
|---|---|---|
| Capture › Scan (receipt) | To review, Expense, `Scan` | row "Reading…" at once; read in seconds |
| Capture › Scan (cheque detected, MUT-1401 §13.1) | not here when C10 is confident (goes to the cheque review); here only when C10 is unsure | row "Income or expense?" |
| Email to receipts@ (MUT-1067) | To review, `By email`, one per attachment | row with "By email · 8 Dec" |
| Portal upload / drop | To review, `Upload` | rows "Reading…", one per file |
| Invoice copy (MUT-507 email or upload) | To review, Income, kind Invoice copy | row with the customer |
| Statement upload (MUT-791) | one row, `From a statement` | "Leumi •••• 5521 statement · 42 rows", action Review 42 rows |
| From Claude (MUT-1391) | one row per batch, `From Claude` | "From Claude · 12", action Review 12 |
| Unsorted capture (ADR-048, phone keypad with no profile) | every profile's To review, `Typed on phone` | "Which profile?" |
| Share sheet (phone) | as Upload | |
| Home's waiting lane (portal) | entry, not a source | cards without amounts, See all |
| Push | none new. To review never pushes (calm); the email-in and statement flows keep their own notices |

---

## 2. Journey

- **Rana, the counter moment (phone, 20 seconds).** At Al-Quds Stationery she scans the receipt from Capture. The
  camera folds back into Capture; the top bar shows the Inbox mark with **1** *(A)*. She pockets the phone. Nothing to
  decide now: the row is read in the background. If she taps the count, the list shows "Al-Quds Stationery · ₪86.40 ·
  3 Dec · Receipt" and **Confirm**; one tap and it's filed, toast "Filed · Undo".
- **Month end, desktop (the batch).** 1 January, before the VAT period. Home's lane says To review · 16. See all opens
  `/p/:id/review`. Top group: **Income or expense? · 2** (the Nasser Trading cheque, the Ramallah Print House PDF),
  **Which profile? · 1** (a taxi typed on the phone with no profile). Then the rest, newest first. She ticks "Select
  clean" → 9 rows → **Confirm 9**. Toast "9 filed · Undo". She answers the two questions with one click each, picks
  Business for the taxi, opens the Leumi statement row (its own review, 42 rows), and the Claude batch (its own review).
  The list ends at "Nothing to review." *(Fewest decisions; calm.)*
- **An unclear cheque by email.** A customer photographs a cheque and WhatsApps it; Rana forwards it to receipts@. C10
  can't tell whose account it is. The row reads "Cheque · Nasser Trading · ₪3,200.00 · due 15 Jan" under **Income or
  expense?** with two buttons. Income opens the cheque review (MUT-1483) prefilled; Expense hands it to the issued-cheque
  flow (MUT-1424). Nothing is money until that review is saved.
- **A statement.** She drops the Leumi PDF on the list. One row, "Reading…", then "Leumi •••• 5521 statement · 42 rows ·
  Review 42 rows". It opens the existing statement review (wide drawer on the portal; `statement_screen` on the phone).
  When she confirms there, the row leaves To review.
- **A Claude batch.** On the laptop her Claude logs 12 receipts. One row "From Claude · 12", action **Review 12**, opens the
  batch review (MUT-1391 wireframe B). Confirmed items leave; the row's number falls.
- **A copy already in another profile.** A Shufersal receipt she uploaded to Business is also in Personal (MUT-1362).
  The row carries "Also in Personal". Its action becomes **Open** (not Confirm): the drawer shows both, with **Keep here**
  (confirms it) or **Remove** (with Undo). Bulk confirm skips it.
- **The hundredth time.** She forwards bills without opening MTB3A; Bezeq arrives every month and is read as a Bill
  with "As last time". At month end most rows are clean and Confirm 14 is the whole job.
- **Her accountant** never sees To review (MUT-1415 AC7). After Confirm the records appear in the books as today.

---

## 3. Flows (A; B and C noted)

### F1 Arrival
1. The source creates its item (adapter per source, Shape §v1); the list row appears immediately with its source mark
   and "Reading…" (no amount yet).
2. The read lands: name, amount, date and kind fill in; the row gets one missing chip or none.
3. Direction is set by the reader (kind, C10 for cheques, invoice copies always Income). Unknown → the row moves to the
   **Income or expense?** group.
4. Count +1 on the Inbox mark (phone) / Home lane and dot (portal). No push.

### F2 Confirm one (clean row)
Row **Confirm** → filed by kind (receipt/bill → expense or bill with How was it paid? from the read or "As last time";
invoice copy → MUT-507 approve; cheque → its review). The row slides out; toast "Filed · Undo" (6 s, drain bar).
Undo puts the row back where it was. *Undo over confirm.*

### F3 Open one (the one review drawer rule)
Clicking a row's name opens **the review that kind already has**, never a new one:

| Kind | Portal | Phone |
|---|---|---|
| Receipt, Bill, Tax invoice (expense) | `ReceiptReview` wide drawer (original | form, How was it paid?) | `receipt_review_sheet` |
| Invoice copy (income) | `InvoiceReviewDrawer` wide (MUT-509) | `RecentInvoicesStrip` review sheet (MUT-510) |
| Cheque | cheque reading drawer (MUT-1401 §13.3) | cheque review sheet |
| Statement | statement review (`/expenses/statements/$readId`) as a wide drawer over the list | `statement_screen` |
| From Claude batch | batch review (MUT-1392) | batch sheet (MUT-1393) |
| Unsorted entry (no file) | the 480 expense/income drawer prefilled | the keypad entry sheet |

Every drawer gets the same **route strip** at the top of its form: Kind chip · Income | Expense · Profile. Changing one
**re-routes in place**: the drawer swaps its form to the other kind's form with the file and the read kept (same
original on the left, no re-upload, no second read, meter counted once; Shape risk 1). The URL key changes
(`?review=<id>&kind=`). Footer: Remove (start) · **Confirm** (end); `Next ›` and `‹` in the header walk the list without
closing (*C's strength folded into A*). Keyboard: J/K next/previous, Enter confirm, Escape close.

### F4 Answer the question (unknown rows)
- **Income or expense?** Two buttons on the row. The choice sets the direction and opens the kind's review prefilled
  (cheque: received vs issued; a PDF: Invoice copy vs Tax invoice/Bill). Undo in the toast.
- **Which profile?** A profile picker on the row (the person's profiles, dots and names). Choosing one moves the item there
  and, if the current profile was picked, opens its review. The row leaves the other profiles' lists.

### F5 Bulk
Select mode (checkbox column; "Select clean" picks rows with no missing chip and no question):
- **Confirm {n}**: clean rows only; rows with a chip or a question stay and are counted out ("7 of 9: 2 need you" in the
  toast). Toast "{n} filed · Undo" undoes all.
- **Move to…**: profile (several rows), or direction (several unknown rows to Expense at once).
- **Remove {n}**: dismiss; toast Undo. No confirm dialog (undo exists; *agency*). Statement and batch rows can't be
  bulk-confirmed (they have their own review); they can be removed.
- Zip download stays (today's gallery action), for expenses only.

### F6 Re-route kind/direction/profile from the row "⋯"
Row menu: Open · Income/Expense · Move to profile · Remove. Same as the drawer's route strip. Refile today's way stays.

### Edges

| Edge | What happens |
|---|---|
| Empty (inbox zero) | "Nothing to review." with the illustration slot [T4]; Home lane hides the group; phone mark disappears |
| Reading | row present, name = file name or "Scan", "Reading…", no Confirm yet; Open works (shows the original) |
| Read failed | chip "Couldn't read"; action Open; the drawer opens with empty fields and the original; Try again in the drawer |
| Offline (phone) | list cached; Confirm and answers queue with a "Waiting to send" mark on the row; scans queue as today. Portal: banner "Offline", actions off |
| Signed out / local mode | no reader, no email, no Claude: the list shows only uploads (files kept locally as today) and typed entries; no "Reading…"; Confirm = save as typed |
| Accountant | no To review (route 404 as other owner-only routes); unchanged books after confirm |
| Bookkeeper / co-owner | sees the profile's items; never another owner's Unsorted entries; confirmer recorded on the item |
| Firm submitter | not offered (their path is To approve) |
| Closed month | an item dated in a closed month can be confirmed only as today's refile rule allows; the row shows chip "Closed month" and action Open, where the drawer offers the open date (existing CorrectionPane rule) |
| Duplicate in the same profile | chip "Already here", action Open (Keep both · Remove) |
| Also in another profile | chip "Also in {profile}", action Open (Keep here · Remove) |
| Plan over cap (email held) | held items don't enter until they file (MUT-1067); no change |
| Undo | every Confirm, Remove, answer and move has a 6 s Undo toast; after it, refile/delete from the record as today |
| Two devices | the list is server state; an item confirmed on the phone leaves the portal list on refetch; opening a confirmed item shows "Already filed" and Open record |
| Very long list (200+) | paged (50), newest first, the question groups always on top; filters by source and date in a Filter popover |

---

## 4. Row anatomy (per source)

One row, four parts, left to right in LTR (mirrored in RTL): **source mark · what was read · one missing chip · one action**.

```
[mark] Name (or file)                       [Kind]  [missing chip]      [Primary action]
       ₪86.40 · 3 Dec · Expense                                         ⋯
```

| Source | Mark (icon from our set + word) | What was read | Missing chip (one, most blocking first) | Primary action |
|---|---|---|---|---|
| Scan | [T1 icon: camera/scan] Scan | vendor · amount · date · kind | Missing amount / Missing date / Couldn't read / Also in {p} / Closed month | Confirm (clean) or Open |
| Email | `EmailIn` By email · 8 Dec | same + sender on hover/second line | same | Confirm / Open |
| Upload | `Upload` Upload | same | same | Confirm / Open |
| Invoice copy (POS) | `EmailIn` or `Upload` + kind chip Invoice copy | customer · number · amount · date | Couldn't read / Already here | Confirm (approve as income) |
| Cheque | source mark + kind chip Cheque [T3 icon: cheque] | drawer name · amount · due date | Income or expense? (question group) | Income · Expense |
| Unclear PDF | `Upload`/`EmailIn` | name · amount · date | Income or expense? | Income · Expense |
| Statement | [T2 icon: statement] From a statement | bank •••• last4 · {n} rows · month | none | Review {n} rows |
| Claude batch | `Special` (✦) From Claude | {n} items · day | none | Review {n} |
| Unsorted entry | `Keypad` Typed on phone | what was typed · amount | Which profile? (question group) | profile picker |

Amount: Plex Mono, `<bdi>`, currency as stored. Direction word (Income/Expense with `Income`/`Expense` icons) on the
second line, `--muted`; never colour alone (mint ink for Income is allowed as text tint, rose never: an expense isn't an
error).

---

## 5. State inventory

| Screen | States |
|---|---|
| Portal list (A) | loading (Skeleton rows) · loaded · filtered (All/Income/Expenses) · question groups present/absent · select mode (n selected, clean n) · empty (inbox zero) · unreachable (Retry) · offline banner · signed out (no reading, local note none) · row flashing after Undo |
| Portal row | reading · read clean · missing chip · question (direction) · question (profile) · statement · batch · confirming (busy) · queued offline · leaving (slide) |
| Review drawer | loading · original + fields · read failed · re-routing (form swap) · duplicate / also-in banner · closed month · saving · saved → Next item · last item → "Nothing to review." |
| Home lane | hidden at 0 · cards (no amounts) · n > 6 → See all · contains questions → the first card is the question |
| Phone Capture top bar (A) | no mark (0) · mark + n · mark + n + offline dot |
| Phone list | as portal list; pull to refresh; swipe end → Confirm (clean only), swipe start → Remove (both with Undo) |
| Phone review sheet | as drawer; medium/large detents |
| B extras | tray on top of Expenses › To review and Income › To review; badge on Out and on In |
| C extras | split view current item · next preview · progress "3 of 16" · done screen; phone card stack: card, swipe confirm/skip, question card, done |

### Placeholders for the moments-designer
- **T1 icon: camera / scan** (missing from both sets; also MUT-1401 D2).
- **T2 icon: statement** (missing).
- **T3 icon: cheque** (missing; shared with MUT-1443).
- **T4 still: inbox zero** ("Nothing to review."), portal and phone. Optional; the moments pass decides.
- **T5 motion: a confirmed row leaves** (slide toward the Income/Expenses side it went to, then the list closes up;
  reduced motion: fade).
- **T6 motion: re-route in place** (the form cross-fades while the original stays still).
- **T7 haptic/sound: bulk confirm** (one success haptic on the phone; no sound).
- **T8 motion (C only): card stack advance.**

---

## 6. Copy deck (minimal; ar / en / he)

| Key | ar | en | he |
|---|---|---|---|
| review.title | للمراجعة | To review | לבדיקה |
| review.filter.all / income / expenses | الكل · الدخل · المصاريف | All · Income · Expenses | הכל · הכנסות · הוצאות |
| review.q.direction | دخل أم مصروف؟ | Income or expense? | הכנסה או הוצאה? |
| review.q.profile | أي ملف؟ | Which profile? | איזה פרופיל? |
| review.dir.income / expense | دخل · مصروف | Income · Expense | הכנסה · הוצאה |
| review.confirm | تأكيد | Confirm | אישור |
| review.confirmN | تأكيد {n} | Confirm {n} | אישור {n} |
| review.open | افتح | Open | פתיחה |
| review.remove / removeN | إزالة · إزالة {n} | Remove · Remove {n} | הסרה · הסרת {n} |
| review.moveTo | نقل إلى… | Move to… | העברה אל… |
| review.selectClean | اختر الجاهزة | Select ready | בחירת המוכנים |
| review.reviewRows | راجع {n} سطرًا | Review {n} rows | בדיקת {n} שורות |
| review.reviewBatch | راجع {n} | Review {n} | בדיקת {n} |
| review.reading | تُقرأ… | Reading… | בקריאה… |
| chip.missingDate / Amount | ينقصه التاريخ · ينقصه المبلغ | Missing date · Missing amount | חסר תאריך · חסר סכום |
| chip.unread | لم تُقرأ | Couldn't read | לא נקרא |
| chip.alsoIn | موجود أيضًا في {profile} | Also in {profile} | קיים גם ב{profile} |
| chip.alreadyHere (exists) | موجود مسبقًا | Already here | כבר קיימת |
| chip.closedMonth | شهر مُغلق | Closed month | חודש סגור |
| src.scan / email / upload / claude / statement / typed | مسح · من البريد · رُفع · من Claude · من كشف · كُتب على الهاتف | Scan · By email · Upload · From Claude · From a statement · Typed on phone | סריקה · במייל · הועלה · מ-Claude · מדף חשבון · הוקלד בטלפון |
| kind.* | إيصال · فاتورة · فاتورة ضريبية · شيك · نسخة فاتورة · كشف حساب | Receipt · Bill · Tax invoice · Cheque · Invoice copy · Statement | קבלה · חשבון · חשבונית מס · צ'ק · העתק חשבונית · דף חשבון |
| statement.row | كشف {bank} •••• {last4} · {n} سطرًا | {bank} •••• {last4} statement · {n} rows | דף חשבון {bank} •••• {last4} · {n} שורות |
| claude.row | من Claude · {n} | From Claude · {n} | מ-Claude · {n} |
| toast.filed / filedN | سُجّل · تراجع / سُجّل {n} · تراجع | Filed · Undo / {n} filed · Undo | נרשם · ביטול / נרשמו {n} · ביטול |
| toast.skipped | {n} تحتاجك | {n} need you | {n} דורשים אותך |
| toast.removed | أُزيل · تراجع | Removed · Undo | הוסר · ביטול |
| toast.moved | نُقل إلى {profile} · تراجع | Moved to {profile} · Undo | הועבר ל{profile} · ביטול |
| drawer.keepHere | أبقِه هنا | Keep here | להשאיר כאן |
| drawer.next / prev | التالي · السابق | Next · Previous | הבא · הקודם |
| empty | لا شيء للمراجعة. (exists) | Nothing to review. | אין מה לבדוק. |
| offline | بلا اتصال | Offline | אין חיבור |
| queued | بانتظار الإرسال | Waiting to send | ממתין לשליחה |
| alreadyFiled | سُجّل من قبل · افتح السجل | Already filed · Open record | כבר נרשם · פתיחת הרשומה |
| income.headerLine | للمراجعة · {n} | To review · {n} | לבדיקה · {n} |
| C: progress / start | {i} من {n} · ابدأ · {n} | {i} of {n} · Start · {n} | {i} מתוך {n} · התחלה · {n} |
| B: tray | أي اتجاه؟ · {n} | Which way? · {n} | לאיזה כיוון? · {n} |

Dates: Levantine months via `getLocale` (3 كانون الأول), 24-hour times, Latin digits. Hebrew is Draft until MUT-689;
final wording on the Review Desk.

---

## 7. Analytics (Shape's names; through the telemetry gate)

- `review_opened {surface: portal|phone|ipad, entry: home_lane|expenses_view|income_line|phone_mark|deep_link, count, unknown_count}`
- `review_item_confirmed {source, kind, direction, changed_kind, changed_direction, changed_profile, bulk, from: row|drawer|swipe}`
- `review_item_rerouted {from_kind, to_kind, from_direction, to_direction, moved_profile}`
- `review_item_dismissed {source, kind, bulk}`
- *Proposed addition (planner to accept):* `review_undo {action: confirm|remove|answer|move}`. Undo share tells whether
  bulk confirm or the direction guess is wrong.
No amounts, names, account numbers or file names in any property (C1).

---

## 8. QA scenarios

Portal (`qa/features/portal/review.yaml`):
1. `review.list-all` I open To review from Home's lane → rows from scan, email, upload, invoice copy, statement, Claude; question groups on top.
2. `review.filter-direction` I pick Expenses → only expense rows and the question groups; Income → income rows and the questions.
3. `review.expenses-view-entry` Expenses › To review shows the same list filtered to Expenses.
4. `review.confirm-clean` I confirm Al-Quds Stationery → it leaves; it is in Expenses › Receipts with ₪86.40.
5. `review.bulk-confirm` Select ready → Confirm 9 → 9 filed; rows with chips stay; toast says how many need me.
6. `review.undo-confirm` Undo after bulk → all 9 back.
7. `review.direction-cheque` The Nasser Trading cheque → Income → the cheque review opens prefilled; saving it removes the row.
8. `review.reroute-kind` The Ramallah Print House PDF opened as Tax invoice → I change it to Invoice copy → the income form shows the same original and read.
9. `review.which-profile` The typed taxi → Business → it leaves the Personal list too.
10. `review.also-in-profile` Shufersal row says Also in Personal → Open → Keep here → filed once in this profile.
11. `review.statement-row` The Leumi row → Review 42 rows → the statement review opens; confirming it removes the row.
12. `review.claude-batch` From Claude · 12 → Review 12 → the batch review; confirming all removes the row.
13. `review.read-failed` A file that can't be read shows Couldn't read; Open shows empty fields and the original.
14. `review.co-owner-unsorted` A co-owner never sees my Unsorted taxi.
15. `review.empty` After the last item: Nothing to review.; Home lane hidden.
16. `review.remove-undo` Remove a row → Undo → back.
17. `review.local-mode` Signed out: uploads and typed entries only; Confirm saves.
18. `review.closed-month` An item in a closed month shows Closed month and opens with the open date offered.
19. `review.keyboard` J/K/Enter walk and confirm in the drawer; Next opens the following row.

Phone (`ios.review.*`):
1. `ios.review.mark-opens` After a scan, the Capture top bar shows the mark with 1; tapping opens To review.
2. `ios.review.counter-confirm` Confirm from the row; toast Undo.
3. `ios.review.swipe-confirm` Swipe a clean row to confirm; a row with a chip can't be swiped to confirm.
4. `ios.review.income-or-expense` Answer the cheque question → the cheque review.
5. `ios.review.which-profile` The typed entry → profile picker.
6. `ios.review.empty` At zero the mark is gone; the list says Nothing to review.
7. `ios.review.offline-queued` Offline confirm shows Waiting to send; it files on reconnect.
8. `ios.review.ipad-split` iPad: list and review side by side.

Re-records when built: portal `receipts.gallery`, `filters-url`, `select-*`, `zip` (the To review view changes);
`invoices.*` To review (absorbed); `ios.capture.top-bar-and-target` (the mark); `ios.receipts.receipts-tab`.
Skipped: Books check flows (engine unchanged), Bills/Needs receipt views (they don't read To review).

---

## 9. Decisions (principle + research example)

1. **One place, filtered doors (A).** One list per profile; Expenses › To review and Income's line are filters into it.
   *Familiarity, wayfinding* (Apple: things that look the same live in the same place). Dext: one inbox, Costs/Sales as
   a correctable field; Things: one inbox. Avoids Xero's two inboxes.
2. **The question is the heading.** Unknown rows are grouped under "Income or expense?" / "Which profile?", not a named
   tray. *Says only what's needed.* Expensify names what's missing; HEY asks one yes/no.
3. **One chip, one action per row.** The most blocking gap only. *Fewest decisions.* Expensify violations; Ramp tasks.
4. **Reuse each kind's review; re-route in place.** No new review screen; the route strip swaps the form, keeping the
   file and read. *Simplicity, familiarity.* Dext Convert; Morning's single approval.
5. **Bulk confirm only what is clean.** *Responsibility* (MUT-506 review-first: nothing unread becomes money) and
   *fewest decisions* for the rest. QBO batch accept; Expensify bulk.
6. **Undo, never "are you sure?".** *Agency.* Apple principle 2.
7. **Calm count.** One number per surface, hidden at zero, no push. *Calm.* Things' empty inbox; research avoid #3.
8. **No bar item, no amounts on Home.** Basel's four-item pill; memory "no totals on home". *Purpose; restraint.*
9. **Next inside the drawer.** C's walk without C's mode: month-end batches move item to item without closing.
   *Survives interruptions* (closing returns to the list where you were). Email triage (Superhuman's next).
10. **Marks are icon + word.** Missing icons are placeholders (T1–T3), never stand-ins. Memory: icons only from our set.
11. **Arabic first.** Questions read as people ask them («دخل أم مصروف؟»), amounts in `<bdi>`, Levantine months.

---

## 10. The three alternatives

- **A · One place, filtered doors (recommended).** Thesis: everything waits in one list; sections are filters into it.
  Best at: one count, one habit, cheques and PDFs that are neither in nor out have a natural home; the month-end batch is
  one screen. Costs: a new route and a phone top-bar change (the mark replaces the Out badge); Expenses › To review
  becomes a filter rather than its own gallery (cards view stays as a toggle). Learns from Dext Inbox, Things.
- **B · Two doors and a sorter.** Thesis: each section keeps its own To review; only items MTB3A can't place wait in a
  small tray shown on top of both and on Home. Best at: smallest change for expenses; each section stays self-contained.
  Costs: two counts and a tray counted in both; needs Income › To review, a view Basel didn't pick; invoice copies and
  cheques split across two places. Learns from HEY Screener, Morning.
- **C · Process mode.** Thesis: To review is a task you walk, not a list you browse. Desktop split (list | original +
  fields, keyboard), phone full-screen cards, one decision each. Best at: speed through a 30-item month end; every
  decision has full context. Costs: bulk is weaker (you walk 30 cards instead of confirming 20 at once); a new
  interaction pattern for the phone; the "Review · n" button sits over the keypad. Learns from Expensify/Ramp task lists,
  email triage.

**Recommendation: A**, with C's Next/Previous inside the review drawer (decision 9). It is the only one that gives the
unclear cheque and PDF a place without a new name, keeps Basel's four-item bar and Income views, and keeps one count.
The one thing Basel must see in A is the phone mark replacing the Out badge (challenge 2).

---

## 11. A refined (after Basel's pick)

### 11.1 Changes that alter what Basel picked (send back together)

1. **Phone: the To review count is its own mark on Capture's top bar; Out no longer carries a badge** (changes MUT-1441's
   shell as picked: "Account · Out (To review badge) · In" becomes "Account · [Inbox mark + n] · Out · In"). The mark
   is the Inbox icon from our set with the count and shows only when something waits. He saw this in A; it is listed
   here because it changes his earlier shell pick.
2. **Income › Invoices goes away** (the MUT-509 chip on Income today: Owed · Invoices · Received · To issue · Documents).
   - Copies waiting → To review, filter Income. `/p/:id/owed/invoices` redirects to `/p/:id/review?view=income`.
   - Registered copies (today's Invoices › Registered / All) → **Income › Documents**, filter "Issued elsewhere"
     (the MUT-647 links already list there).
   - The copies address drawer (`?copies=1`, MUT-1297) → the profile chip › **This profile** (it belongs to the
     profile, Model 2), plus the To review page's upload menu.
   - The matching suggestion (attach to an Owed / new income / settle) stays in the invoice copy's own review drawer.
     On the row it shows as what was read ("Haddad Café · 1043 · ₪540.00"), not as a chip.
   - Income keeps Basel's four views, Owed · Received · To issue · Documents, with one quiet line above them,
     "To review · n ›", shown only when income items wait.
3. **Expenses › To review becomes a filtered door**, `/p/:id/review?view=expenses`. It is the same list and the same
   drawer, with the questions on top. Its All / Income / Expenses chips are the door: All or Income leave for
   `/p/:id/review`. The gallery's cards layout and zip stay as a layout toggle and an action on the same list.
   Today's `/p/:id/expenses?view=review` and `/expenses/receipts` redirect there.
4. **The review drawer walks the list** (C's strength, as proposed in decision 9): ‹ · "3 of 16" · › in the header,
   J/K, Enter confirms a clean item, and after Confirm the drawer moves to the next item instead of closing. Order =
   the list's order (questions first).
5. **Home pill dot.** A small accent dot on the Home pill item while anything waits, shown on every page except Home
   and To review itself (where the count is already in view). Hidden at zero.
6. **Phone question rows put their two answers under the row, full width, 44 pt** (Income · Expense; Business ·
   Personal). In the wireframe Basel saw they sat at the row's end at 34 px.

Not a change, stated for the record: while the drawer is open the toast moves to the inline start (DESIGN.md toast
rule), so Undo never covers Confirm.

### 11.2 Refined A, surface by surface

| Surface | Refined A |
|---|---|
| Portal route | `/p/:id/review?view=all\|income\|expenses`; `?review=<id>` opens the drawer (URL key, drawer-first) |
| Portal entries | Home lane (cards without amounts, See all); Home pill dot; Expenses › To review (filtered door); Income line "To review · n ›" |
| Portal list | chips All · Income · Expenses with counts; Select ready; Upload; Filter (source, date); groups "Income or expense? · n", "Which profile? · n", then the rest, newest first |
| Drawer | wide (1040) for a file beside its original; 480 for a typed Unsorted entry. Header ‹ "i of n" ›, source mark; route strip Kind · Direction · Profile; footer Remove · Confirm (Keep here for Also in) |
| Phone | Capture top bar: Account · [Inbox mark + n] · Out · In. Mark → To review list (same chips and groups); row → review sheet; swipe end = Confirm (clean only), swipe start = Remove |
| iPad | list + detail split (MUT-966): the list pane is the phone list, the detail pane the review sheet's content; J/K/Enter on a hardware keyboard |

### 11.3 apple-design pass (refined A)

| # | Finding → what refined A does | Principle |
|---|---|---|
| 1 | Confirm, the two answers and the profile choice react on press (scale .97, 100 ms). The row starts leaving on the same frame as the tap, not after the server answers (the list is optimistic; failure brings the row back with the error chip). | Response: feedback on pointer-down |
| 2 | After Confirm in the drawer, the next item slides in from the same side the drawer came from. The list behind closes up. Closing returns the drawer to the inline end it came from, and focus goes back to the row that opened it. | Spatial consistency: enter and exit along the same path |
| 3 | The walk inside the drawer (‹ i of n ›, J/K, Enter) means 30 items take 30 decisions, not 30 open-close cycles. | Simplicity: fewer steps; flexibility: desktop = deep workflows |
| 4 | No "are you sure?" anywhere. Confirm, Remove, bulk and answers all have a 6 s Undo toast with a drain bar. The toast sits at the inline start while the drawer is open so it never covers Confirm. | Agency: forgiveness over confirmation |
| 5 | One count per surface, hidden at zero: the phone mark, the Home dot, the lane. No push. "Nothing to review." is quiet and has no celebration (the T4 still is optional). | Purpose; delight comes from the other seven, not confetti |
| 6 | Each row names exactly one gap ("Missing date", "Couldn't read", "Also in Personal") or asks one question. Never "Needs attention". | Wayfinding; direct, specific labels |
| 7 | The question is the group heading, so the most important rows are on top and need no new word. | Hierarchy (simplicity, not minimalism) |
| 8 | Phone question rows get full-width 44 pt answers under the row (they sat at the row's end at 34 px). Every row action is 44 pt on both surfaces. | Accessibility: targets; one-handed reach |
| 9 | Swipe to confirm on the phone tracks the finger 1:1, commits on release velocity (not position), rubber-bands on rows that can't be confirmed (a chip or a question), and Undo comes back along the same path. | Direct manipulation; interruptibility; rubber-banding |
| 10 | The re-route (kind/direction/profile) cross-fades the form while the original stays still. The person's eye stays on the paper, and the file and the read are visibly kept. | Hint in the direction of the change; craft |
| 11 | "Reading…" rows appear on the frame the file lands and fill in place when the read arrives. There is no spinner over the list. | Feedback: status, continuous |
| 12 | Haptics on the phone: light on swipe commit, success once on bulk confirm, none on Remove. No sound. | Multimodal: causality, utility |
| 13 | Reduced motion: row leave, form swap and drawer advance become 150 ms cross-fades. Reduced transparency: the glass chrome becomes solid `--surface`. Increased contrast: chips get a 1 px `--border-strong`. | Reduced motion and accessibility |
| 14 | RTL is designed, not mirrored: the swipe directions follow the reading direction (end = Confirm), the ‹ › walk mirrors, the source marks and amounts stay `<bdi>`, and questions read as people ask them («دخل أم مصروف؟»). | Familiarity; Arabic first |
| 15 | VoiceOver: a row reads "Al-Quds Stationery, 86 shekels 40, 3 December, receipt, scan. Confirm." A question row reads its question first. The drawer announces "3 of 16". The phone mark reads "To review, 16". | Accessibility; wayfinding |

### 11.4 State inventory for the moments pass

| Surface | States | Placeholder |
|---|---|---|
| Phone Capture top bar | no mark (0); mark + n; mark + n + offline | — |
| Home lane (portal) | hidden (0); 1–6 cards; > 6 → See all; first card is a question | — |
| Home pill dot | off (0, or on Home / To review); on | — |
| To review list | loading; loaded; filtered; question groups; select mode; reading row; error chip row; queued (offline) row; empty; unreachable; signed out | **T4** still: inbox zero |
| Row | reading; clean; missing chip; question (direction); question (profile); statement; batch; confirming; leaving; restored by Undo (flash) | **T1** icon: camera (Scan); **T2** icon: statement; **T3** icon: cheque (kind chip); **T5** motion: row leaves |
| Review drawer / sheet | loading; ready; read failed; Also in / Already here banner; closed month; re-routing; saving; advancing to next; last item → empty | **T6** motion: re-route form swap |
| Bulk | n selected; m clean; confirmed (toast with "k need you") | **T7** haptic: bulk confirm (phone) |
| Toast | filed / n filed / removed / moved / answered, each with Undo | — |

### 11.5 Final placeholders (T1–T7)

- **T1 icon: camera / scan.** Missing from both sets; shared with MUT-1401 D2. Used for the Scan source mark and Capture's Scan.
- **T2 icon: statement.** Missing; the source mark for statement rows.
- **T3 icon: cheque.** Missing; the cheque kind chip, shared with MUT-1443.
- **T4 still: inbox zero.** Optional, quiet; the moments pass decides whether it earns its place.
- **T5 motion: a confirmed row leaves** (the slide toward its direction's side, the list closes up; reduced motion: fade).
- **T6 motion: re-route in place** (the form cross-fades and the original stays still).
- **T7 haptic: bulk confirm and swipe commit** (phone).
- C's T8 (card stack) is dropped.

### 11.6 QA additions for the refinement

- `portal.review.drawer-walk`: from Al-Quds Stationery, › shows the next item, "4 of 16" → "5 of 16"; Enter confirms
  and the drawer shows the next item.
- `portal.review.income-invoices-redirect`: `/owed/invoices` opens To review filtered to Income. Registered copies are
  in Documents › Issued elsewhere.
- `portal.review.home-dot`: on Expenses the Home pill has the dot while items wait; at zero it is gone.
- `ios.review.question-answers`: the cheque row's Income and Expense buttons are full width under the row.
Re-records added: `invoices.*` (page removed, redirect), `ios.capture.top-bar-and-target` (mark replaces the Out badge).

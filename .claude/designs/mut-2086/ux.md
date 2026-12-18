# MUT-2086 Books check: every finding can be acted on from the page (UX, IA, flows)

Stories: MUT-2091 (portal), MUT-2094 (phone, after 2091). Related bugs: MUT-2089 (rows of "— — —", empty expenses) and MUT-2093 (R2 groups receipts with different amounts or dates).
Decided before this brief: edit and delete go through the **existing** expense drawer, and receipts through the existing receipt review, opened **over the page**. Drawer-first: no new pages.
Status: wireframes for Basel's pick (`wireframes.html`, A / B / C). **No UI code until he picks.** Arabic strings are **draft** until Basel or a native reviewer approves them (arabic-copy-pass).

---

## 1. The problem in Basel's words, and the principle that answers it

| He said | What happens today (code) | Principle |
|---|---|---|
| "I see findings but can't tell what to do next" | The pane shows the sides, a chip, a cause label and one button whose words are per rule. Group headers name the problem, not the ask. | 3 Fewest decisions: one obvious next step per row, and the header says what the group asks |
| "Can't open the expense or receipt a finding names" | `SideCard` is not pressable. Next steps such as `expense` / `review` **navigate away** (`/expenses?expense=`, `/expenses/receipts/{id}`). | 4 Survives interruptions + Apple spatial consistency: the record opens over the row and closes back onto it |
| "Can't fix a misfiled amount or currency" | `ExpenseDrawer` already edits amount and currency together (`updateExpenseMoney`). The Check page never opens it. | Reuse: no new form |
| "Can't delete a wrong or empty expense" | `ExpenseDrawer` has Delete with an in-place confirm (`InPlaceConfirm`). It isn't reachable from the Check page. | Reuse. Delete keeps its confirm, because a plain delete has no undo (see §8, blocker B3) |

## 2. Information architecture

**Objects** (glossary words; one wording per term):

| Object | en | ar | he | Notes |
|---|---|---|---|---|
| The page | Books check | فحص الدفاتر | בדיקת הספרים | glossary `books-check` |
| A row of the report | finding (internal); the UI never names it | – | – | rows are named by their supplier and amount |
| A thing a row names | the **record**: Expense, Receipt, Invoice, Copy, Original | مصروف، إيصال، فاتورة، النسخة، الأصل | הוצאה, קבלה, חשבונית, עותק, מקור | existing `sides.*` strings |
| The ask | the **next step** (one button) | – | – | existing `act.*` labels, kept |
| Set aside | **Ignore** (today's code says Dismiss) | تجاهل | התעלמות | the phone strip already says Ignore (`onItem.ignore`); open question Q1 |
| Supplier | Supplier | مورّد | ספק | glossary G2: the portal's "vendor" becomes Supplier |

**Where it lives** (unchanged): portal `Spent › Books check` (`/p/$profileId/check`) and the accountant's `/client-books/$profileId/check`. Phone: Receipts tab › Books check screen. Entry points stay the same (nav count, Home strip, the phone strip).

**What links to what (new):**
- Each record in a row → its own drawer over the page. An expense opens `ExpenseDrawer` in edit mode. A receipt opens the receipt review **as a drawer** (wide drawer, original beside the form, as `InvoiceReviewDrawer`; see B2). Both mount from a URL key on the Check route (`?expense=<id>`, `?receipt=<id>`), so Back closes them and a reload reopens them.
- The next step → the existing action (apply, add receipt, answer how it was paid, add payslip). Where the next step *is* "edit this record" (R7c, R7v, R10), it opens the same drawer with focus on that field.
- R8's other side stays name-only and cannot be opened (ADR-502: the other profile's amount, supplier and date are never shown).
- Phone: each record → its own bottom sheet (`showEditSavedExpense` for an expense, the receipt viewer for a receipt). The sheet slides up from the record's row and goes back down onto it.

## 3. Pane anatomy (every row has the same three parts)

```
┌ records ───────────────────────────────────────────┐
│ [kind]  Supplier            amount CUR    day   ›   │  ← each line opens its drawer / sheet
│ [kind]  Supplier            amount CUR    day   ›   │    (R2: a Remove on each receipt line)
├ next step ──────────────────────────────────────────┤
│ [ Primary button: act.* ]                           │  ← one, or none (read-only, posted by bill)
├ ignore ─────────────────────────────────────────────┤
│ Ignore (text button)                                │
└─────────────────────────────────────────────────────┘
```

The cause label (`cause.*`) sits once, as the row's secondary text, not again in the pane. The chip shows only for a problem state: **Changed since the check** or **No longer applies**. Exact / Possible stay as today's chip only in the group's exact fold (open question Q4: drop them).

### Per rule

| Rule | Records (each opens) | Next step | Ignore | Notes |
|---|---|---|---|---|
| **R4** expense, no receipt | Expense → `ExpenseDrawer` | **Add receipt** (file picker on the portal; camera / Files / Photos on the phone) | Ignore | The drawer also has the receipt uploader, so the receipt can be added there too |
| **R2** same number, one payment | Receipt × n (+ the expense when there is one) → receipt drawer / `ExpenseDrawer` | **Record as one expense** (or **File onto expense** when an expense is named) | Ignore | Each receipt line has **Remove** (off the group, the receipt stays). Down to one receipt and no expense: nothing to group, so the row resolves |
| **R5** receipt ↔ expense | Receipt → receipt drawer; Expense (the chosen candidate) → `ExpenseDrawer` | **File onto expense** | Ignore | Several candidates: today's radio list stays, and each candidate is also openable |
| **R6** duplicate expenses | Expense (the extra one) + Expense (kept) → `ExpenseDrawer` each | **Delete the extra one** (apply; undoable for 30 days) | Ignore | Opening one and deleting it in the drawer also settles the row (re-check) |
| **R8** two profiles | This profile's record → its drawer; the other profile: name and kind only | **Keep in {profile}** × the sides the server lists | **Both are right** (its Ignore) | Today's pair card. Only the "here" record becomes openable |
| **R10** how was it paid | Expense → `ExpenseDrawer` | **Answer** → the same drawer, focused on Paid how | Ignore | Record and next step open the same drawer |
| **R16** salary, no payslip | Expense → `ExpenseDrawer` | **Add payslip** → the profile's Employees (leaves the page; see B6) | Ignore | |
| R1 copies | Copy, Original → receipt drawer | Delete copy | Ignore | |
| R3 unfiled receipt | Receipt → receipt drawer | Approve (inside the same drawer) | Ignore | |
| R7 details | Expense (+ receipt) | Use {b} / Choose category / Choose supplier / Add VAT | Ignore | |
| R9, R13, R14, R17–R21 (profile level) | none, or the bill / statement row | today's action | Ignore | Unchanged; out of scope except the Ignore wording |

### Group headers say what the group asks

`{group name} · {n}`, then the ask in secondary text on the same line. Draft deck in §6. Example: «مصروف بلا إيصال · 3 — إضافة الإيصال».

## 4. Flows

### F1 Open a record, edit, save (happy path)
1. Press a record line. It responds on press (`:active` tint), and the drawer springs in from the inline end (portal) or the sheet rises from the row (phone).
2. Change the amount, currency, date or supplier, then **Save**.
3. The drawer closes back onto the row. The row shows **Checking…** (spinner in the chip slot) while it re-checks itself:
   - resolved → the row collapses out (350 ms spring; a fade under reduced motion). Toast «Saved · Undo».
   - still open → it stays, with the new values drawn.
   - the re-check can't run (offline, or no per-row check, B1) → chip **Changed since the check** and the next step becomes **Check again**. Never blank sides.
4. **Undo** in the toast puts the previous values back (PATCH with the version the save returned). Then the row re-checks again.

### F2 Delete a record
1. In the drawer: **Delete**. The footer turns into the existing in-place confirm naming the expense, then **Delete**.
2. The drawer closes. Toast «Expense deleted» (no Undo; B3). The row re-checks: R4, R10 and R16 resolve; on R6, deleting either copy resolves it; on R2, the expense side drops off.
3. Deleted elsewhere (another tab, the phone): the record line shows **Deleted**, the row's chip shows **No longer applies**, and the next step is **Check again**. This replaces today's "— — —" rows (MUT-2089).

### F3 Remove a record from a same-number group (R2)
1. On a receipt line, press **Remove**. The line slides out of the group at once (no confirm). Toast «Removed from the group · Undo».
2. Two or more receipts left: **Record as one expense** applies to the ones left. One left: the row resolves (nothing to group).
3. Undo puts the line back in its place.
4. The removed receipt is not deleted. It stays in Receipts and may come back as its own R3 or R5 finding at the next check.

### F4 Ignore
Ignore → the row collapses out. Toast «Ignored · Undo». The **Ignored · n** fold at the foot of the page has Restore (today's Dismissed list, renamed).

### F5 Read-only profile (lapsed) and accountant
- The same rows, groups and records. Records open **read-only** (`ExpenseDrawer readOnly`, so no Save or Delete). No next step, no Ignore, no Remove. No sentence explains why (no explainer hints). The page header has no Check again (today's behaviour).
- Posted by a bill (`postedByBill`): the record opens locked, with its existing `PostedByBillNote`, and the row has no next step.

### F6 Offline
The strip says «You're offline.» (existing). Records still open from the cached report. Save, Delete, Remove, Ignore and the next step are disabled. Nothing is queued on the portal. On the phone, an expense edit goes through the outbox as it does everywhere else, and the row shows **Changed since the check** until a check runs online.

### F7 Second device / stale report
A save on the phone, then the portal row: apply gets a 409 STALE → **Changed since the check · Check again** (today's mechanism, now also after a drawer save).

## 5. State inventory

| Surface | State | Shows |
|---|---|---|
| Page | first run / running / empty / error / teaser (counts) | unchanged (scenes D2/D3/D5, «Nothing to fix», «Couldn't check. Try again») |
| Page | offline | strip «You're offline.»; actions disabled; records open |
| Row | open | supplier, amount, day, cause; no chip |
| Row | busy (applying) | the next-step button is busy (label kept) |
| Row | checking (after a save) | chip slot spinner + «Checking…» |
| Row | changed since the check | chip «Changed since the check», next step «Check again», Ignore disabled |
| Row | no longer applies (record gone) | chip «No longer applies», record line «Deleted», next step «Check again» |
| Row | resolved | collapses out; toast with Undo (edit, apply) or without (drawer delete) |
| Row | ignored | collapses out; toast «Ignored · Undo»; listed under «Ignored · n» |
| Row | read-only / accountant | records open read-only; no next step, no Ignore, no Remove |
| Row | posted by bill | record opens locked; no next step |
| Record line | normal / pressed / opened (lavender, while its drawer is open) / deleted / removed (R2, sliding out) | |
| Drawer / sheet | edit, saving, delete confirm, read-only, closed month (existing `ClosedMonthNotice`), conflict 409 (existing banner) | all existing |

## 6. Copy deck (new or changed strings only; everything else stays)

Arabic first. **ar = draft for Basel.** The glossary prefers the verbal-noun form for buttons (إضافة، حذف); today's `act.*` Arabic is imperative (أضف إيصالًا). See Q2.

| key | ar (draft) | en | he |
|---|---|---|---|
| `booksCheck.ignore` (replaces `dismiss` on the portal) | تجاهل | Ignore | התעלמות |
| `booksCheck.ignoredH` (replaces `dismissedH`) | المتجاهَلة · {n} | Ignored · {n} | התעלמת · {n} |
| `booksCheck.toast.ignored` | تم التجاهل | Ignored | ההצעה הוסרה |
| `booksCheck.remove` (R2 line) | إزالة | Remove | הסרה |
| `booksCheck.removeLabel` (aria) | إزالة {supplier} من المجموعة | Remove {supplier} from the group | הסרת {supplier} מהקבוצה |
| `booksCheck.toast.removed` | أُزيل من المجموعة | Removed from the group | הוסר מהקבוצה |
| `booksCheck.checking` | جارٍ الفحص… | Checking… | בבדיקה… |
| `booksCheck.deleted` (record line) | محذوف | Deleted | נמחק |
| `booksCheck.gone` (= `r8.stale`, now every rule) | لم يعد قائمًا | No longer applies | כבר לא רלוונטי |
| `booksCheck.toast.saved` | تم الحفظ | Saved | נשמר |
| `booksCheck.toast.expenseDeleted` | حُذف المصروف | Expense deleted | ההוצאה נמחקה |
| `booksCheck.openRecord` (aria) | فتح {kind}: {supplier}، {amount}، {date} | Open {kind}: {supplier}, {amount}, {date} | פתיחת {kind}: {supplier}, {amount}, {date} |
| `booksCheck.ask.copy` | إبقاء واحدة | Keep one | להשאיר אחת |
| `booksCheck.ask.match` | إرفاق كل إيصال بمصروفه | File each receipt onto its expense | צירוף כל קבלה להוצאה שלה |
| `booksCheck.ask.unfiled` | تسجيل أو إرفاق | Record or attach | רישום או צירוף |
| `booksCheck.ask.noreceipt` | إضافة الناقص | Add what's missing | הוספת מה שחסר |
| `booksCheck.ask.profiles` | إبقاؤه في ملف واحد | Keep it in one profile | להשאיר בפרופיל אחד |
| `booksCheck.ask.paywith` | تحديد طريقة الدفع | Say how it was paid | לציין איך שולם |
| `booksCheck.ask.detail` | تصحيح البيانات | Fix the details | תיקון הפרטים |
| `booksCheck.sides.extra` (R6, the copy the fix deletes) | الزائد | Extra | כפולה |
| `booksCheck.noVendor` (was "—") | بلا مورّد | No supplier | ללא ספק |

Kept as they are: `changed`, `again`, `act.*`, `cause.*`, `sides.*`, `r8.*`, `undo`, `offline`, `failed`, `retry`, the drawers' own strings.

## 7. PostHog events (contract bump; phone and portal share names)

Properties never carry amounts, suppliers, dates, record ids or notes.

| Event | When | Properties |
|---|---|---|
| `books_check_record_opened` | a record line opens its drawer or sheet | `rule` (r1…r21), `record_kind` (expense, receipt), `read_only` (bool), `surface` (portal, phone) |
| `books_check_record_edited` | Save in a drawer opened from the Check page | `rule`, `record_kind`, `fields` (array of names: amount, currency, date, supplier, category, paid_how, other), `outcome` (resolved, still_open, changed) |
| `books_check_record_deleted` | Delete confirmed in a drawer opened from the Check page | `rule`, `record_kind` |
| `books_check_record_removed` | Remove on an R2 group line | `rule` (r2), `left` (one, two, three_plus) |
| `books_check_edit_undone` | Undo in the Saved toast | `rule`, `record_kind` |
| `books_check_next_step_tapped` | the row's primary button (any type, not only apply) | `rule`, `step` (the `act` key, e.g. r4, r10) |
| `books_check_finding_dismissed` | Ignore (name kept for the existing funnel) | `rule` |

## 8. What today's code blocks (for the planner)

- **B1 No per-row re-check.** The API has only `POST /v1/books-check/runs` (the whole window). "The row re-checks itself" needs a server call that re-runs one finding's rule on its records, e.g. `POST /findings/{id}/recheck` → resolved / open / changed / gone. Until then, a save marks the row **Changed since the check** and **Check again** runs the whole check.
- **B2 There is no receipt drawer.** The receipt review is a page (`/expenses/receipts/$receiptId`, `ReceiptReview.tsx`). "Opens its own drawer" needs `ReceiptReview`'s body in `Drawer size="wide"` (the `InvoiceReviewDrawer` pattern), keyed `?receipt=`. The review page also has **no Delete** for a library receipt. `api.deleteLibraryReceipt` exists and is used by the review queue (`reviewQueries.ts`).
- **B3 Expense delete has no Undo.** `DELETE /v1/expenses/{id}` is permanent. Undo exists only for books-check applies (30-day soft delete in `apply.ts`). So a drawer delete keeps the confirm and has no Undo, unless the server gets a restore (Q3).
- **B4 No "remove from group".** No endpoint or apply argument takes a receipt out of an R2 finding. It needs `actionArgs`/apply input such as `excludeReceiptIds`, and the run must remember the exclusion so the next check doesn't regroup them. MUT-2093 (wrong R2 grouping) should land first or together.
- **B5 The expense drawer mounts per page.** `ExpenseDrawer` is mounted by `ExpensesList`, `NeedsReceiptPage`, `ClientBookPage` and `ExpenseDocumentsList`, not by the shell. The Check page must mount it itself (`?expense=` on the check route) and pass `onDeleted`, `readOnly`, `firm`, `defaultCurrency` and `timezone`. Today `onOpen` navigates to `/expenses?expense=`.
- **B6 R16 still leaves the page** (Employees is a profile settings page). Acceptable: the next step goes to where the payslip is filed. Records stay over the page.
- **B7 Currency:** the portal drawer changes currency with the amount (`updateExpenseMoney`, ADR-096). It is not blocked. The phone form sheet has a currency row (`currencies:`). Not blocked either.
- **B8 Phone: no Delete in the expense sheet.** `showEditSavedExpense` → `showExpenseFormSheet` has no Delete. Delete lives in Recent's action list (`recent_actions.dart`, `confirm_delete_dialog`). MUT-2094 must add Delete to the sheet's foot, or show Edit / Delete first as Recent does.
- **B9 Accountant guard.** The Check page is read-only for an accountant (`ClientBooksCheckPage` passes `readOnly accountant`), yet `ClientBookPage` lets an office write (`officeReopen`). Keeping Check read-only for accountants is the brief's rule. Q5 asks whether an office with write rights should edit from Check too.
- **B10 Empty rows (MUT-2089).** `subjects` omits a deleted record, so `Side` gets nulls and the row draws "— — —". The new **Deleted / No longer applies** state needs the client to tell "record gone" from "no supplier". When a subject id is absent from `subjects`, treat it as gone.

## 9. Open questions for Basel (copy and UX)

- **Q1** Ignore, everywhere? Today the portal says Dismiss / تجاهل, and R1/R2/R5/R6 say «ليست مطابقة» Not a match. Proposal: **Ignore** on every rule, with R8 keeping «الاثنان صحيحان» Both are right.
- **Q2** Button form in Arabic: switch the Check page's `act.*` to the glossary's verbal nouns (إضافة إيصال، حذف الزائد، تسجيلهما مصروفًا واحدًا), or keep the imperatives that ship today?
- **Q3** Expense delete from the Check page: keep the confirm with no Undo (today's drawer), or add a server restore so delete becomes Undo-only (Apple "Undo instead of are you sure")?
- **Q4** Drop the Exact / Possible chip from rows (status only when wrong)? Fix all would still count the exact ones.
- **Q5** Accountant offices that may write in a client's book: should they edit and delete from Books check too, or stay read-only there?
- **Q6** Group asks (§6 `ask.*`): keep them, or show only the group name?

## 10. Alternatives (wireframes.html)

| | Thesis | Best at | Costs | Learns from |
|---|---|---|---|---|
| **A Inline** | The row opens in place into the three parts; records open drawers | One column, calm, the list and the fix together | A long page when several rows are open; the desktop width goes unused | QBO For review |
| **B Side pane** | Today's list + pane, the pane rebuilt as the three parts; the drawer slides over the pane, never the list | Familiar (today's layout), the list stays in view, keyboard-friendly | Two columns plus a drawer on 1280 is busy for a moment | Xero, Ramp |
| **C Record chips** | No pane: each row shows its records as chips that open drawers, and the next step is the row's one button | Fewest taps: one tap to the record, one to fix | Busier rows (against no-clutter); R2 with 3 receipts wraps | Expensify, Dext |

**Recommendation: B.** It keeps the report's place on screen while a record is open, and the drawer comes from and returns to the pane it replaced (Apple: *spatial consistency*). It changes the least that Basel already knows (foundation: *Familiarity*). The phone keeps today's finding sheet and swaps its body to the record (DESIGN.md: panes inside a drawer swap, never stack).

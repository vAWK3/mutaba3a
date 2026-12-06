# Receipt delete guard and refile (MUT-1327 server, MUT-1328 server + portal) — ADR-461

Basel approved both tickets on 2026-12-06. The phone side (Flutter) is built in parallel against the contract below.

## Problem
- A receipt on a locked expense can be deleted through the API: only the portal hides Delete. The two DELETE routes
  (`/v1/receipts/{id}`, `/v1/expenses/{id}/receipts/{id}`) check nothing about the expense.
- A receipt filed on the wrong expense can only be deleted and uploaded again: `/file` and `/move` refuse filed receipts.

## Acceptance criteria
1. Both DELETE routes refuse a receipt whose expense is locked, with the codes an expense edit already uses:
   - closed month: 409 `PERIOD_CLOSED` (details `month`, `closedThrough`);
   - posted by a bill payment: 409 `CONFLICT`, details `reason: POSTED_BY_BILL`, `billId`;
   - a firm SUBMITTER on an approved expense where approval is on: 403 `ROLE_NOT_PERMITTED` (`action: expenses:edit_approved`).
   A To-review receipt (no expense) is never refused for this.
2. `POST /v1/receipts/{receiptId}/refile`, body `{ "expenseId": uuid | null }`, scope `expenses:write`, session or Malafat
   (as `/file`). A uuid files the receipt (filed or To review) onto that expense of the same profile; null unfiles it back
   to To review. 200 answers the receipt in the shape of `GET /v1/receipts/{id}` (`ReceiptDetail`).
   - 404 `NOT_FOUND` with `reason: RECEIPT_NOT_FOUND` or `EXPENSE_NOT_FOUND` (an expense of another profile is not found
     in this one: 404, never a cross-profile lookup);
   - the lock refusals of AC1 for the source and the target expense;
   - 422 `ATTACHMENT_NOT_READY` before the upload completes; 422 `TOO_MANY_RECEIPTS` once the target holds the cap;
   - the same target again (or null on a To-review receipt) changes nothing and answers 200 (no Idempotency-Key needed).
   - Audit `expense_receipt.refiled` with `fromExpenseId`, `toExpenseId` (either null).
   - The receipt keeps its id, file, suggestion and approval (the edit-rate pair stays as approved).
3. Portal expense drawer: each receipt row gets "Move" next to Delete, opening a drawer that lists the profile's
   expenses (search by text) plus "Back to To review". Hidden on a locked expense (`readOnly`), and in signed-out mode.
4. Arabic, English, Hebrew; minimal copy.

No restore endpoint (main session, 2026-12-06: the phone's Undo delays the DELETE instead).

## Solution
- `server/src/expenses/receipt-lock.ts`: `assertReceiptExpenseWritable(store, organization, role, expenseId)` runs
  `assertNotPostedByBill`, `assertSubmitterMayChange` and `assertOpenPeriod` on the receipt's expense. Both DELETE routes
  and refile call it.
- Store: `expenseReceipts.refile({ organizationId, receiptId, expenseId | null, maxReceipts })` →
  `refiled { receipt, fromExpenseId } | not_found | not_ready | expense_not_found | too_many_receipts`.
  Prisma: one transaction; the org row (`lockOpenPeriod` with both expense dates: a close racing the refile waits), the
  expenses in id order (`lockLiveExpense`), then the receipt (`FOR UPDATE`), re-checking it still sits where it was read.
  Memory: the same checks with `assertOpenMonths`. Store guard `{ write: 'expenses' }`; submitter own-writes.
- The route lives in `receiptRoutes` (hosted only, as the whole library: signed-out mode has no To review, ADR P1).
  The portal therefore hides Move in signed-out mode, where the delete guard still runs on the expense route.
- Portal: `RefileReceiptDrawer` (Drawer + search field + list of expenses, `useExpenses`), a `useRefileReceipt`
  mutation that invalidates both expenses and the receipts library; `ReceiptUploader` gets `onRefile`.

## Reuse
`assertNotPostedByBill`, `assertSubmitterMayChange`, `assertOpenPeriod`, `lockOpenPeriod`, `lockLiveExpense`,
`countReadyOnExpense`, `tooManyReceipts`, `Drawer`, the expenses list query.

## i18n
`hosted.expenses.drawer.receipts.move`, `.refile.title`, `.refile.toReview`, `.refile.search`, `.refile.empty`,
`.refile.failed`, `.refile.locked`, `.refile.moved` in ar/en/he.

## QA scenarios
- `portal.expenses.receipt-refile`: open an expense with a receipt › Move › pick another expense › the receipt leaves
  this expense and shows on the other one.
- Back to To review is covered by the server tests; the flow above records the move.

## Cost / infra
None: no migration, no new service.

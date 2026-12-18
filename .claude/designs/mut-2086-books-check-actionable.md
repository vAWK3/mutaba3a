# MUT-2086 Books check: every finding can be acted on from the page

Epic MUT-2086 (2026-12-16, Basel's report on `/p/{profile}/check`). Sprint mode (2026-12-18): plan, build, merge; QA in one pass before a release.

## Problem
A person sees findings but cannot open the expense or receipt a finding names, fix a misfiled amount or currency, or delete a wrong or empty expense. Some rows show "— — —" with nothing behind them. Same-number groups can merge different purchases.

## Tickets and order
| Ticket | Repo | What | Waits on |
|---|---|---|---|
| MUT-2089 | mini-crm (server + portal guard) | Findings whose record went are left out; no write path makes an empty expense | — |
| MUT-2093 | mini-crm (server) | R2 groups only receipts that agree in amount; a vendor constant is no document number | — |
| MUT-2091 | mini-crm (portal) | The pane: records open their drawers (edit, delete), one next step, Ignore | Basel's wireframe pick |
| MUT-2094 | mutaba3a-flutter | The same on the phone | MUT-2091's pick |

## MUT-2089 decisions (ADR-645)
- **Cause of the empty row.** The row's sides read the report's `subjects`; a subject is missing only when its record is deleted (or outside the caller's view: an accountant sees only expenses with a receipt). An expense row can't hold a null amount or date, so "— — —" with Add receipt and Ignore is an R4 finding whose expense was deleted after the run. Not checked against profile `91a696b0…`'s production rows (production data is Basel's call).
- **Read-time filter, not a write on delete.** `GET /v1/books-check/latest` and a receipt's `checks` leave out a finding unless every record in `refs.receiptIds` / `refs.expenseIds` is in the caller's `subjects` (`liveFindings`); a gone candidate is dropped from the list; counts are counted again when anything was left out. One rule covers every delete path (the drawer, Undo, R6/R8 apply, the phone, local mode) with no write on a GET; the next run stales them for good.
- **Portal guard.** `rowOf` marks a row `gone` when the server named records and one is missing; the page shows it as Changed since the check with Check again (the existing changed state), never blanks.
- **One guard at the store** (`expenses/row-guard.ts`), called by both stores' expense insert (`createExpenseRow` in Postgres, `expenses.create`, the bill posting and the statement Confirm in the memory store) and by `expenses.update`: amount present and not zero, never negative except a statement row's money back (`captureSource = statement`, the existing refund path), a three-letter currency (not the supported list: rows in a removed currency stay editable, MUT-388), a valid date. 422 `VALIDATION_FAILED` with `reason` AMOUNT_INVALID / CURRENCY_INVALID / DATE_INVALID. Each path keeps its own parse; this is the backstop.
- **Statements.** A row of zero chosen as an expense or income is refused at Confirm (`AMOUNT_INVALID`, 422) instead of written.
- No migration: a Postgres CHECK would have to allow the statement refunds and would need a NOT VALID step on live rows; the store guard does the job.

## MUT-2093 decisions
- **Cause of 4600.** Namecheap's receipts all print the company address, 4600 East Washington Street, Phoenix. The document-number reader takes a bare number beside an invoice or receipt word (`receipts/extract/docno.ts`, the bare rule), so every Namecheap receipt carried "4600", and R2 linked every pair with an equal number and the same vendor, whatever the amount or date.
- **R2's number path needs the same total.** Two receipts link by number only when both have a total, in the same currency, and it is equal; a receipt with no amount never links by number (the payment path already needed a total).
- **A vendor constant is no document number.** A number this vendor prints on receipts of different totals is the vendor's (an address, a phone), not one document's, and links nothing.
- **Portal backstop.** An R2 row whose receipts' totals differ, or where one has none, offers no Record as one expense (action none, Ignore stays).
- Open groups of this kind: the next run stales the old findings and does not make them again.

## MUT-2091 decisions (pick B, ADR-646)
Basel picked wireframe **B (side pane)** on 2026-12-18 ("Go with B", Epic Inbox `mut-2091-1218100749`). The open questions of `mut-2086/ux.md` §9 took the brief's proposals (sprint "continue means defaults"):
- **Q1 Ignore on every rule.** The pane's second button is Ignore (تجاهل / התעלמות) for every rule; R8 keeps Both are right on its card. Dismissed reads Ignored.
- **Q2** `act.*` Arabic unchanged here (the glossary's verbal-noun pass is the terminology epic's).
- **Q3 Delete keeps its confirm** (expense: the drawer's `InPlaceConfirm`; receipt: the same in the receipt drawer). No Undo: `DELETE /v1/expenses/{id}` has no restore.
- **Q4** Exact / Possible chips stay (unchanged).
- **Q5 Accountants stay read-only** on Books check: records open to be read.
- **Q6 Group asks shown** (`ask.*`) on copy, match, unfiled, noreceipt, profiles, paywith, detail.

What was built:
- **Records open over the page.** Each record line in the pane (and each R5 candidate, and R8's "This profile" panel) is one button that opens its drawer: an expense opens `ExpenseDrawer` (edit amount, currency, date, supplier…; Delete with its confirm); a receipt opens `ReceiptReviewDrawer`, the receipt review's body in a wide drawer (approve, move, link, bill close the drawer instead of moving to the next receipt, through `receiptReviewHost`) with Delete behind a confirm. A next step that is the record itself (R3 Approve, R2 Record as one expense, R7 / R10 edit) opens the same drawers instead of leaving the page. A record deleted since the check reads Deleted and opens nothing.
- **The row re-checks itself.** A save, delete or approve from a drawer starts a new run at once (`POST /v1/books-check/runs`); the row shows Checking… meanwhile; offline or a failed run marks it Changed since the check with Check again. There is no per-finding re-check endpoint (ux B1): a whole run is fast enough at this size and keeps one code path.
- **R2 Remove.** A receipt line of a same-number group has Remove while two or more receipts are left (with no expense to file onto, only when two are left: one left means nothing to group, so the row is ignored with Undo). The line leaves at once with «Removed from the group · Undo». Applying the group sends `excludeReceiptIds` (new apply argument, server 1.474.0-mut2091; 422 NOT_A_GROUP / NOT_IN_GROUP / NOTHING_LEFT). The exclusion is not stored: the next check groups them again only if they still agree in number and amount (MUT-2093).
- **Events** (contract 2.195.0, portal and phone): `books_check_record_opened` (rule, record_kind, read_only), `books_check_record_edited` (rule, record_kind, changed), `books_check_record_deleted` (rule, record_kind), `books_check_record_removed` (rule, left). Never an amount, a supplier or an id.
- **Not built:** a per-finding re-check endpoint; Undo for an edit; `?expense=` / `?receipt=` URL keys (the drawers are page state; Back does not close them).

## MUT-2094 decisions (phone, pick B)
- **The finding sheet stays;** each record in it is one button. An expense opens a sheet with Edit (the saved-expense form) and Delete (after the confirm), the "Edit / Delete first, as Recent does" option of ux B8, so the shared expense form is unchanged. A receipt opens its viewer.
- **A receipt's Delete keeps its Undo** (MUT-257 discards: the receipt is hidden at once and deleted when the Undo closes), so its row reads Changed since the check instead of running a check that would still see it.
- Remove, Ignore, read-only and the four events match the portal; `changed` comes from reading the expense again after Save.

## MUT-2206, MUT-2207 decisions (ADR-647)
- No new visual: the toasts are the existing undo toast (Saved · Undo, Expense deleted · Undo, Undone); layout B unchanged.
- Delete is held until the toast goes (nothing sent on Undo); an edit's Undo PATCHes the previous values with If-Match. The confirm stays.
- The open record is `?record=expense:<id>|receipt:<id>&finding=<id>`; Back closes, reload reopens, Close/Esc leave no entry, a gone record clears it.

## QA scenarios
- **portal.books-check.record-address** (MUT-2207): open an expense from a row, reload (same drawer), Back (drawer closes, findings as they were), open again and Close (no entry left), load a record id that does not exist (nothing opens, the param goes).
- **portal.books-check.undo-record** (MUT-2206): edit the amount, Save, Undo (Undone, old amount, the row comes back); Delete, confirm, Undo (row back, receipt and links kept); without Undo the delete goes when the toast goes; a lapsed profile has no Undo.
- **portal.books-check.gone-record** (MUT-2089): open Books check with an Expense-without-a-receipt row; delete that expense elsewhere; come back. The row is gone and the count is one lower; no row shows "— — —"; a row still open on the page reads Changed since the check with Check again.
- **portal.books-check.same-number-amounts** (MUT-2093): a same-number group whose amounts differ shows no Record as one expense; the Namecheap receipts make no group.
- **portal.books-check.open-record** (MUT-2091): open Books check, pick an "Expense with no receipt" row, press the expense in the pane, change its amount and Save. The drawer opens over the page with the list still in view; after Save the toast says Saved and the row re-checks (Checking…, then it leaves or shows the new amount).
- **portal.books-check.delete-record** (MUT-2091): open the same expense, press Delete, then Delete in the confirm. The toast says Expense deleted and the row leaves after the re-check. A receipt in a same-number group: open it, Delete, confirm: Receipt deleted.
- **portal.books-check.remove-from-group** (MUT-2091): a same-number group of three receipts with an expense: press Remove on one; it leaves the pane with «Removed from the group · Undo»; File onto expense files the other two; the removed receipt stays in Receipts To review.
- **portal.books-check.read-only-records** (MUT-2091): on a lapsed profile, a record opens to be read with no Save, Delete, Remove, next step or Ignore.
- **ios.receipts.books-check-records** (MUT-2094, phone repo): two equal expenses in Personal, run the check, open the duplicate row, tap the first expense, Delete and confirm. The expense opens in its own sheet with Edit and Delete; the toast says Expense deleted and a check runs. Remove on a same-number group of three with an expense files the other two only. Flow written, not run.

## Not done here
- Recorded QA (sprint): owed in the pre-release pass.

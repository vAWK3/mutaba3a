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

## QA scenarios
- **portal.books-check.gone-record** (MUT-2089): open Books check with an Expense-without-a-receipt row; delete that expense elsewhere; come back. The row is gone and the count is one lower; no row shows "— — —"; a row still open on the page reads Changed since the check with Check again.
- **portal.books-check.same-number-amounts** (MUT-2093): a same-number group whose amounts differ shows no Record as one expense; the Namecheap receipts make no group.
- MUT-2091/2094 scenarios are added after Basel's pick.

## Not done here
- Recorded QA (sprint): owed in the pre-release pass.

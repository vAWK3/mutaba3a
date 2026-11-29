# MUT-308 — Hosted API: vendor bills, bill payments and allocation

Status: built on `claude/sweet-austin-a1fa4a`, 2026-11-29, **not verified** (no tests, typecheck, lint or build run in the building session; a separate session verifies). Epic MUT-298. Parent brief: `.claude/designs/firm-books.md` §7, §8, §12.2 (approved 2026-10-19, ADR-099). ADR: **ADR-360**. Tests: `.claude/designs/mut-308-bills-api-tests.md`. Serves MUT-309 (portal Bills) and MUT-310 (phone bills).

## 1. Problem and acceptance criteria

A firm can't record a bill that's due later, pay it in parts, or see what it owes.

- AC1: a bill paid in two parts reads PARTIAL, then SETTLED; a reversed payment reopens it.
- AC2: aging totals match per currency; nothing is summed across currencies.
- AC3: totals never count the same money as both a bill payment and an expense.
- AC4: OpenAPI bump, `openapi:check`, `test:db`.

## 2. What this ticket decides on top of firm-books §8

| # | Decision | Why |
|---|---|---|
| B308-1 | **Firm only.** Every `/v1/bills*`, `/v1/bill-payments*` and `/v1/summaries/payables` call on a profile without `firmEnabledAt` answers 409 `CONFLICT`, `details.reason: NOT_A_FIRM`. | ADR-099 d1: firm features key off the flag. The portal shows Bills on firm profiles only (MUT-309, DR1). An existing code with a reason, not a new code. |
| B308-2 | **Session only, `PERSON` security** (no Malafat key, no delegated token). New writability row `bills` (`bills:read`, `bills:write`; apiKey none, session read-write, writer of record USER). Accountants: none for now (not in `ACCOUNTANT_DOMAINS`). | firm-books §13: Malafat keys get none on bills. Accountant reading of payables is the pack's decision (MUT-314). |
| B308-3 | **VENDOR bills only.** `kind`/`memberUserId` (STAFF bills) are MUT-311's columns. | Scope. |
| B308-4 | **A bill payment is fully allocated.** `Σ allocations = amount`; a vendor prepayment with nothing to pay is out of scope. 422 `PAYMENT_NOT_FULLY_ALLOCATED` otherwise. | A payment's money must land on a bill to post an expense; unallocated money would be spend nobody counts. |
| B308-5 | **One payee per payment.** Every bill a payment pays has the same vendor (422 `BILL_VENDOR_MISMATCH`). | Same as a receivable payment's one customer; allocate.ts checks it for free. |
| B308-6 | **Allocation:** explicit `allocations`, or `vendorId` for oldest-due-first across that vendor's open bills in the payment currency (allocate.ts `OLDEST_FIRST`, reused through an adapter). No preview token: the allocation is checked again under the profile's row lock. | Ticket scope; the phone (MUT-310) pays one bill, the portal may pay several. |
| B308-7 | **Posting rule (B5, D7).** Each allocation posts one expense: `occurredOn = paidOn`, the allocated amount and currency, the bill's vendor (typed and linked), category and title, the VAT share. The expense carries `billPaymentId` and `billId`. The bill itself never counts as spend. | firm-books §8.2. One expense per allocation, so "From bill …" names one bill. |
| B308-8 | **VAT share (D9), cumulative rounding.** The share of an allocation is `round½↑(vat × paidAfter / gross) − vatPostedBefore`, clamped to `[0, min(amount, vat − vatPostedBefore)]`; the allocation that settles the bill takes exactly `vat − vatPostedBefore`. The live shares of a settled bill add up to its VAT exactly. | D9 "largest remainder, the last payment absorbs the remainder", computed against the running total so rounding never accumulates. |
| B308-9 | **Posted expenses are read-only.** PATCH, DELETE and move (MUT-589) of a posted expense answer 409 `CONFLICT`, `details: { reason: POSTED_BY_BILL, billId }`. | D7. |
| B308-10 | **Reversal** is whole: payment REVERSED, every bill it paid loses that money (OPEN again), every posted expense soft-deleted, in one transaction. Allocation rows stay as history; readers count allocations of POSTED payments only. | §8.2. |
| B308-11 | **Editing a bill.** `title`, `reference`, `notes`, `categoryId`, `dueDate` always; `vendor`, `currency`, `amount`, `vat`, `issueDate` only while nothing is paid (409 `CONFLICT` `BILL_HAS_PAYMENTS`). A posted expense keeps the category it was posted with. | Money already paid against a bill can't change under it. |
| B308-12 | **Deleting a bill** (soft) only while nothing is paid (409 `BILL_HAS_PAYMENTS`); its receipt goes back to To review. | D8: "Deleting the record frees the receipt". |
| B308-13 | **Receipt link (D8).** `receiptId` on create files a READY To-review receipt to the bill in the same transaction: `billId` set, FILED. A receipt already filed: 409 `CONFLICT` `RECEIPT_ALREADY_FILED`; not READY: 409 `RECEIPT_NOT_READY`; unknown: 404. DB CHECK: at most one of `expenseId`, `billId`; FILED exactly when one is set. | D8. |
| B308-14 | **Month close is MUT-312's.** No `PERIOD_CLOSED` check here; MUT-312 adds it to bill create/edit/delete, payment and reversal (firm-books §9.2). | Not built yet. |
| B308-15 | **Roles are MUT-305's.** The `bills` row is in the firm role matrix (OWNER/BOOKKEEPER read-write, SUBMITTER none). Until MUT-305 lands every member of a firm can use bills. | MUT-305 runs in parallel. |
| B308-16 | **No local-mode change, no snapshot bump.** Bills are firm-only and a device never has a firm (firm-books §11, B11), so the bill maps live outside the snapshot (like issuing). `ExpenseRecord.billPaymentId`/`billId` and `ExpenseReceiptRecord.billId` are **optional** fields the memory store only sets on posted rows, so a device's records keep their shape (format stays 23). | ADR-097: a snapshot shape change needs a format bump; none happens. |
| B308-17 | Numbers: `BILLPAY-YYYY-NNNN`, gap-free per profile and year of `paidOn` (`bill_payment_counters`). | Mirrors PAY-. |

## 3. Data model (migration `20261129100000_mut308_bills`)

```
enum BillStatus { OPEN SETTLED }

Bill (bills)
  id uuid, organizationId uuid → organizations
  vendorId uuid → vendors (RESTRICT), vendor text (as typed)
  currency varchar(3)
  grossMinor bigint (> 0), vatTreatment?, vatRateBasisPoints?, netMinor?, vatMinor?   -- MUT-302's four, all or none
  issueDate varchar(10), dueDate varchar(10)  (dueDate ≥ issueDate, CHECK)
  status BillStatus default OPEN, paidMinor bigint default 0  (0 ≤ paid ≤ gross; SETTLED ⇔ paid = gross, CHECKs)
  title?, reference? (the vendor's invoice number), notes?, categoryId? → expense_categories (SET NULL)
  createdByUserId? → users (SET NULL), version int, createdAt, updatedAt, deletedAt?
  @@index (organizationId, status, dueDate)   -- firm-books §8.1
  @@index (organizationId, vendorId, currency, status)
  @@index (organizationId, dueDate, id)       -- the list's order and cursor

BillPayment (bill_payments)
  id, organizationId, number (unique per org), currency, amountMinor (> 0), allocatedMinor (= amount while POSTED, 0 once REVERSED)
  paidOn varchar(10), method PaymentMethod, reference?, notes?
  status PaymentStatus default POSTED, reversedAt?, reversalReason?
  requestId?, clientRequestKey? (unique per org, MUT-709's retry rule), createdByUserId? → users (SET NULL)
  version, createdAt, updatedAt
  @@index (organizationId, paidOn desc, createdAt desc, id desc)

BillAllocation (bill_allocations)
  id, organizationId, billPaymentId → bill_payments, billId → bills, amountMinor (> 0), vatMinor bigint? (the D9 share; null when the bill has no VAT)
  expenseId uuid? → expenses (the posted expense), createdAt
  @@index (organizationId, billId), (organizationId, billPaymentId)

BillPaymentCounter (bill_payment_counters) (organizationId, year) → next

Expense  + billPaymentId? → bill_payments (RESTRICT), billId? → bills (RESTRICT); CHECK both or neither; @@index (organizationId, billPaymentId)
ExpenseReceipt + billId? → bills (RESTRICT); CHECK NOT (expenseId AND billId); filed CHECK widened to "FILED ⇔ expenseId or billId"
```

Purge: `bill_allocations`, `bill_payments`, `bills`, `bill_payment_counters` after `expenses` in `PURGE_PROFILE_TABLES`; `bills.createdByUserId` and `bill_payments.createdByUserId` anonymize. A vendor with a bill is never removed (`vendors.removeIfUnused` also checks bills).

## 4. Endpoints (all: `PERSON`, scope `bills:read` / `bills:write`, firm only)

Money is a canonical decimal string in the row's currency, as everywhere (ADR-004). Dates are the profile's calendar dates.

| Method & path | Request | Success | Errors |
|---|---|---|---|
| `GET /v1/bills` | `?status=OPEN\|SETTLED&vendorId&currency&dueOnOrBefore=YYYY-MM-DD&overdue=true&limit&cursor` | 200 `{ items: Bill[], nextCursor }`, soonest due first | 409 `NOT_A_FIRM`; 422 bad cursor |
| `POST /v1/bills` | `Idempotency-Key`; `{ vendor, vendorDetails?, currency, amount, vat?, issueDate, dueDate, title?, reference?, categoryId?, notes?, receiptId? }` | 201 `Bill` | 422 `AMOUNT_INVALID`, `DATE_INVALID`, `DUE_BEFORE_ISSUE`, `VENDOR_REQUIRED`, `VAT_RATE_INVALID`, `CATEGORY_*`; 404 receipt; 409 `RECEIPT_ALREADY_FILED`, `RECEIPT_NOT_READY` |
| `GET /v1/bills/{billId}` | | 200 `BillDetail` = `Bill` + `payments[]` (each allocation of this bill: payment id, number, paidOn, amount, vat share, status, postedExpenseId) + `receipts[]` | 404 |
| `PATCH /v1/bills/{billId}` | `If-Match`; any create field but `receiptId`; null clears an optional one | 200 `Bill` | 409 `VERSION_MISMATCH`, `BILL_HAS_PAYMENTS`; 422 as create |
| `DELETE /v1/bills/{billId}` | | 204 (again 204 once deleted) | 404; 409 `BILL_HAS_PAYMENTS` |
| `GET /v1/bill-payments` | `?billId&vendorId&status&limit&cursor` | 200 `{ items: BillPayment[], nextCursor }`, newest paid first | |
| `POST /v1/bill-payments` | `Idempotency-Key`; `{ currency, amount, paidOn, method, reference?, notes?, allocations?: [{ billId, amount }] \| vendorId? }` (exactly one of the two) | 201 `BillPayment` (with `allocations[]` each naming its `postedExpenseId`) | 422 `ALLOCATIONS_OR_VENDOR`, `PAYMENT_NOT_FULLY_ALLOCATED`, `ALLOCATION_EXCEEDS_OUTSTANDING` (`billId`, `outstanding`), `ALLOCATION_DUPLICATE`, `BILL_NOT_FOUND`, `BILL_NOT_OPEN`, `BILL_VENDOR_MISMATCH`, `CURRENCY_MISMATCH`, `DATE_INVALID` (future or past bound) |
| `GET /v1/bill-payments/{billPaymentId}` | | 200 `BillPayment` | 404 |
| `POST /v1/bill-payments/{billPaymentId}/reverse` | `Idempotency-Key`; `{ reason }` | 200 `BillPayment` (REVERSED) | 404; 409 `ALREADY_REVERSED` |
| `GET /v1/summaries/payables` | `?asOf=YYYY-MM-DD` (default the profile's today) | 200 `{ asOf, currencies: [{ currency, outstanding, overdue, openBills, overdueBills, aging: { notDue, days1To30, days31To60, days60Plus } }] }`, one block per currency with open bills | 409 `NOT_A_FIRM` |

`Bill`: `{ id, vendorId, vendor, currency, amount (gross), vat: ExpenseVat | null, issueDate, dueDate, status OPEN|SETTLED, paymentState UNPAID|PARTIAL|SETTLED, paid, outstanding, overdue (boolean, as of today), daysOverdue, title, reference, notes, categoryId, receiptIds, createdBy, version, createdAt, updatedAt }`.

`BillPayment`: `{ id, number, vendorId, currency, amount, paidOn, method, reference, notes, status POSTED|REVERSED, reversedAt, reversalReason, allocations: [{ id, billId, amount, vat, postedExpenseId }], createdBy, version, createdAt, updatedAt }`.

Changed responses (additive):
- `Expense` gains `postedBy: { billId, billPaymentId } | null`.
- `ExpenseReceipt` gains `billId: uuid | null`.
- `GET /v1/me` `access` gains `bills`.

Aging (B308 §8.3): `notDue` = due on or after `asOf`; `days1To30`, `days31To60`, `days60Plus` = days past due. `overdue` = the three overdue buckets. Per currency, never summed across.

Audit: `bill.created`, `bill.updated`, `bill.deleted`, `bill_payment.recorded`, `bill_payment.reversed` (USER), in the write's transaction.

## 5. Why nothing is double-counted (AC3)

- Spend is expenses only. A bill is a liability, read by `/v1/summaries/payables`, never by `/v1/summaries/expenses`, the entries feed or group totals.
- Paying a bill creates the spend (posted expenses, one per allocation) and lowers the liability by the same amount, in one transaction.
- Reversing removes both: the posted expenses are soft-deleted and the bill is owed again.
- A posted expense can't be edited or deleted on its own (B308-9), so the two sides can't drift.
- MUT-313's VAT summary counts bill VAT by issue date and leaves out expenses with `billPaymentId` (D9).

## 6. Error states

`VALIDATION_FAILED` reasons listed above; `CONFLICT` reasons `NOT_A_FIRM`, `BILL_HAS_PAYMENTS`, `VERSION_MISMATCH`, `ALREADY_REVERSED`, `RECEIPT_ALREADY_FILED`, `RECEIPT_NOT_READY`, `POSTED_BY_BILL`. No new error code (B308-1). `PERIOD_CLOSED` arrives with MUT-312.

## 7. Reuse

`payments/allocate.ts` (validate, eligible, oldest-first) through `bills/allocate.ts`; `expenses/vat.ts` (`expenseVat`) for the bill's split; `vat.ts` `roundHalfUpDiv` for the share; `expenses/compose.ts` (`withResolvedVendor`, `assertCategoryChoosable`, `expenseOccurredOn`, `parseExpenseAmount`); `payments/numbering.ts` (`ledgerNumber`); idempotency (`idempotent`, `paymentRequestKey`), `ifMatch`, `ledgerPageStart`.

New pure modules (`server/src/bills/`): `vat-share.ts`, `allocate.ts`, `state.ts` (payment state, overdue), `aging.ts`, `posting.ts`, `compose.ts` (request → input), `cursor.ts`.

## 8. i18n and cost

API only; the portal and phone own the copy (MUT-309/310). Three small tables and an index each; no new infra, no new job.

## 9. QA scenarios (release-QA, `portal` app, run with MUT-309's UI)

API-only ticket: the user-visible flows are MUT-309's and MUT-310's. These are the scenarios their specs must cover, listed so this contract is tested end to end.

1. `bills.pay-in-two-parts` — Add a bill of ₪1,170 (VAT 17 %) due in 30 days; pay ₪500; the bill reads Partial with ₪670 left; pay ₪670; it reads Paid. Expenses shows two expenses from the bill, ₪1,170 in all, VAT ₪170 exactly.
2. `bills.reverse-reopens` — Reverse the second payment; the bill reads Partial again with ₪670 left; its expense is gone from Expenses.
3. `bills.we-owe-aging` — Two open bills in ILS (one 10 days overdue, one not due) and one in USD; Overview "We owe" shows ILS and USD separately; aging puts each in its bucket.
4. `bills.from-receipt` — A To-review receipt becomes a bill; the receipt leaves To review and opens from the bill.
5. `bills.posted-expense-read-only` — Editing an expense that came from a bill is refused with "From bill …".

QA features land in `qa/features/portal/bills.yaml` with MUT-309 (no portal code here).

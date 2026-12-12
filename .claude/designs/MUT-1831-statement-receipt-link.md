# MUT-1831: statement rows link to a To-review receipt (epic MUT-1369)

Follow-up of MUT-1361 (ADR-536 named it under rejected alternatives: "Confirm has no receipt link kind").

## Problem
A statement row could link only to an expense already in the books. A receipt still in To review is often the same
purchase, so the person had to approve the receipt first and come back to the statement.

## Acceptance criteria (ticket)
1. A row with a To-review receipt of the same amount within 3 days suggests a link to it. Confirm leaves one expense with
   that receipt attached, and the receipt leaves To review.
2. Undoing Confirm puts the receipt back in To review.
3. The AI may suggest such a link only from the row's own candidates.

## Solution
- **Link kinds.** `link.kind` is `expense | receipt` on the suggestion, the match, the stored choice and `linkTo`.
- **Candidates** (`bank-statements/context.ts`): the profile's READY, live To-review receipts whose invoice date is in the
  statement's window (±7 days), as read: a total, a currency MTB3A takes and a date (`receiptCandidate`). Credit notes and
  receipts missing any of the three are left out.
- **Rules** (`suggest.ts`): the MUT-437 matcher ranks expenses first, then receipts no earlier row took. An expense wins
  (a receipt that is also an expense must not become a second one); a receipt goes to one row only; money in is never a
  refund of a receipt.
- **AI** (`ai.ts`, ADR-536): receipts join the wider candidates, named "receipt not yet recorded" in the prompt, never by
  id. A pick applies only if it is that row's own candidate and no other row has the receipt.
- **Confirm** (`confirm.ts`, stores): a receipt link becomes an `expense` entry with `receipt: { id, approved }`. The
  expense takes the receipt's date, vendor and AI category (live only), the bank's amount and currency, and the statement's
  account. In the same transaction the store locks the receipt as approval does, refuses (`link_gone`) one no longer To
  review, writes the expense, and files the receipt on it (approved, `statementConfirmId`). Counted as `linked`, plus
  `linkedReceipts`. It is an expense write, so the closed-month check applies.
- **Undo**: the receipts with this Confirm's `statementConfirmId` must still be live and on their expense; any other
  receipt on a Confirm-made expense is a touch (`too_late`). They go back To review, unapproved, before their expenses go.
- **Clients**: the Entry list shows a receipt as "Receipt · date" (portal and phone); choosing it sends `kind: receipt`.

## API / errors
API 1.414.0-mut1831: `StatementEntryLink.kind` and `StatementRowMatch.kind` gain `receipt`; counts gain optional
`linkedReceipts`. Choices: `LINK_TARGET_NOT_FOUND` for a receipt that is not To review on the row's profile (or a credit
note). Confirm: `LINK_TARGET_NOT_FOUND` when a linked receipt was filed since.

## Data
Migration `20261212210000_mut1831_receipt_statement_confirm` (additive): `expense_receipts.statementConfirmId` (uuid,
nullable, indexed, no foreign key). Server-only; not exported in the records file.

## Reuse
The MUT-437 matcher, `lockToReviewReceipt` and `markReceiptFiled` (approval's own lock and write), `planConfirm`'s expense
shape (`expenseOf`), the review's Entry select.

## i18n
One word per locale: en "Receipt", ar «إيصال» (the term the books check already uses, «الإيصال»), he "קבלה".

## Analytics
2.134.0: `statement_confirmed.linked_receipts` (portal and phone), absent when none.

## QA scenarios
- `portal.statements.receipt-link`: open a statement whose PAPER SHOP row matches an expense and a To-review receipt; the
  Entry list shows "Receipt · 1 Nov 2026"; picking it saves a receipt link; Confirm goes through once.

## Cost / infra
No new call: AI candidates grow by the receipts in the window; one more indexed list read per profile when a review is built.

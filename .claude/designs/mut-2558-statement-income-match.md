# MUT-2558: a statement never adds the same income twice

ADR-760, API 1.590.0. One additive migration. Not behind a switch.

## What goes wrong today
Reproduced by three failing tests in `server/src/__tests__/routes-bank-statement-income-match.test.ts`:
1. Income already recorded: the deposit is suggested Income, and Confirm writes a second one.
2. A card refund whose purchase was recorded under another vendor name falls through to Income.
3. Two overlapping statements print the same row differently: the row key contains the description, so both are added.
   The key also contains the account's last digits and the row's place among identical rows, so equal text can still
   give another key (one copy prints the account number, the other doesn't).

## Rules for money in (`bank-statements/suggest.ts`, in order)
1. Same row key as an earlier statement: Skip `dup` (unchanged).
2. Own transfer, sign not read: unchanged.
3. **Probable duplicate** (money in and out): same profile, day, amount, currency and direction as a row of another
   confirmed statement: Skip `dup` with `probable: true` and that statement's month. Counted: a statement that had one such
   row covers one row here, so two equal purchases in one statement stay two. Not run on an agent's lines.
4. **Card statement**: always a refund (negative expense), never Income. `refundOf` names the expense when exactly one
   fits: a similar vendor on any earlier date, else the same amount and currency within 3 days whatever the vendor. Its
   category is taken; the vendor stays as the bank printed it. None or several: a refund with no expense, under To decide.
   A statement whose kind was not read uses the kind of the account the person linked it to; if there is none, only
   the words for a refund make it one.
5. Bank statement refund by vendor and amount (unchanged).
6. Malafat-fed profile: Skip `malafat` (unchanged, before any payment is looked at).
7. **Recorded payments**: POSTED, same currency, `amount - withheld` equal to the row, not claimed by a statement.
   Dates: within 7 days; a cheque from 3 days before to 10 days after the later of its date and the day it was handed over.
   - Clear: the only payment that fits, and within 3 days, or the row names its client, or a cheque deposited or cleared.
     Among several, the only one whose client the row names. Suggest Link.
   - Several, or one that is not clear: Skip `choose`, payments listed, under To decide.
   - The row names another client than the only payment's: Income for that client, payment listed.
   - None: Income (unchanged).
   Two rows wanting one payment: the named one, then the nearest date, then the earlier row takes it. A row the person
   already decided does not compete, and a payment they linked is taken.

The payment method is not evidence: capture saves CASH when none is chosen.

## Stored
- `payments.statementLinkConfirmId UUID NULL` (no foreign key, as on expenses), plus an index. No money, date or version change.
- The row key keeps `entryKind` `link` with the payment's id. A choice's link kind gains `payment`.
- A correction carries the mark to the replacement payment.
- A refund with no expense: a negative expense, as rule 5 does today. Nothing stores which expense a refund is for.

## Confirm
Works the suggestions out again, then in its one transaction marks each linked payment in one conditional write that checks it is POSTED, the same
money and unclaimed. Otherwise nothing is written: 422 `LINK_TARGET_NOT_FOUND`. It does not fall back to Income.
- Payment recorded after review: the recompute links it. An Income choice made before that payment existed no longer counts,
  so the row asks again (compared by the choice's and the payment's times).
- Payment deleted after review: a suggested link becomes Income; a chosen one is refused.
- Two people on one statement: the second gets 409. Two statements on one payment: the second gets 422.
- Links are never locked by a closed month. Undo clears the mark.
- Left open: a payment recorded in the milliseconds between the recompute and the transaction.

## Who sees payments
Matches are loaded only when the caller holds `payments:read`. Submitters have no statements at all. The confirmed view
reads only profiles the caller can open here.

## Callers
- Portal: Link on money in, `choose` and unmatched refunds under To decide, the confirmed statement lists each money-in row's payment.
- Phone, published versions: an unknown match kind is sent back as `expense`; on money in the server reads that as the
  payment. `choose` shows as a skipped row with no reason. `dup` and `refund` are known words already.
- MCP agent review: credits are always Skip `refund` and never become income by themselves; unchanged.

## Not in this ticket
One deposit covering several payments. No single match is suggested (the amount must be exact), so the row is still
suggested Income. Recommendation in the report.

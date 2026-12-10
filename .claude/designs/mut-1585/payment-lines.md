# MUT-1481 Payment lines on a document — the plan (re-planned 2026-12-10)

Planner: epic-ops, planned in the MUT-1585 pass because the status model (MUT-1641) reads it.
- **Epic:** MUT-1401.
- **Basel's widening (2026-12-10):**
  - payment lines on any receipt (400) or invoice-receipt (320), each with its own method;
  - change given on cash;
  - a cash-limit warning;
  - Sondok walk-in sales;
  - paid status derived from the lines.
- **Absorbs:** MUT-1178 (closed as duplicate). MUT-1273 (card as a method) uses this model.
- **Earlier plan:** `.claude/designs/mut-1401/cheques.md` C3 (a bundle is N payments) and C5 (issuing a cheque line).

**Status:** Planned. Builds are paused on Basel's word (the cheques pause). The builder `build-cheques-opus` holds the claim and must re-read this plan.

## What exists (mac-main cff63be32)

- `IssuedDocument.paymentDetails` (JSON, one line): `{method, reference, receivedOn, cheque?}`. MUT-1443 merged the cheque fields (ADR-493 area).
- `PaymentMethod` = CASH | BANK | CARD | CHEQUE (Prisma enum).
- D120 1306 codes come from `PAYMENT_CODES` (`jurisdictions/il/uniform-file/export.ts:47`); the D120 row is built around line 398.
- Issuing `fromEntry` (`routes/issuing.ts` ~417) attaches an existing Received or Owed.
- `assertIssuablePaymentMethod` (`issuing/payment-method.ts`) refuses a CHEQUE line without the cheque details.

## Decisions (planner, RULES §3)

**L1. Lines are rows.** A new table `issued_document_payment_lines`:

| Column | Type | Notes |
|---|---|---|
| `documentId` | | |
| `index` | | |
| `organizationId` | | |
| `method` | CASH \| BANK \| CARD \| CHEQUE \| OTHER | new enum value OTHER |
| `amountMinor` | | |
| `receivedOn` | | |
| `reference` | varchar 64, optional | OTHER requires it, e.g. "Bit" |
| `paymentId` | uuid, optional | the Payment the line created or took over |
| `chequeId` | uuid, optional | MUT-1443 row |
| `cardLast4` | optional | MUT-1273; never the full number |
| `cardIssuer` | optional | MUT-1273 |
| `tenderedMinor` | optional | CASH only |

- Primary key `(documentId, index)`. Insert-only (a trigger, like the copies).
- Kept 7 years with the document, deleted with it, and listed in the purge catalog.
- `paymentDetails` stays written as the first line's mirror for old clients, and is marked deprecated in OpenAPI.
- A backfill migration writes one line for every existing document that has `paymentDetails`, then a test checks the counts match.

**L2. Request.**
- The issue request takes `payments[]` (1–24 lines) XOR `payment`; the route normalises both to an array.
- The lines must sum to the document's gross: 422 `PAYMENT_LINES_TOTAL` otherwise. Every line is in the document's currency (ADR-004).
- VAT stays on the document; lines only split how it was paid (a test pins a 320 with 3 lines).
- Line rules:
  - CHEQUE requires its cheque (`CHEQUE_DETAILS_REQUIRED` per line, field `payments[i].cheque`).
  - OTHER requires `reference`.
  - CARD takes an optional last-4 and issuer.
- `fromEntry` gains `{kind: 'bundle', bundleId}` (C3). The receipt takes over every Payment of the bundle and adds no new Received (ADR-260 d9). It writes one line per cheque, filled from the cheque rows.

**L3. Each line is a Payment** with the line's method. Issuing without `fromEntry` creates one Payment per line in the same transaction, under the issue's idempotency key, so a retry returns the same document and Payments.
- A walk-in sale with no customer is a Received with no client (MUT-65), as Sondok needs.
- Allocation follows today's rules: oldest Owed first for the customer, otherwise the referenced request or invoice.
- So the paid state comes from the lines through their Payments (MUT-1641 M1), and MUT-1481 adds no state rule of its own.

**L4. Change on cash.** A CASH line may carry `tenderedMinor` ≥ `amountMinor`.
- Change = tendered − amount. It is printed on the document ("Cash {tendered} · Change {change}") and returned in the response.
- Change is never money in and never in totals, D120 or the ledger. Only `amountMinor` is received.
- 422 `TENDERED_BELOW_AMOUNT` when tendered < amount.

**L5. Cash-limit warning (warn, never block).**
- The jurisdiction pack gets `cashLimits`, a value per payer kind (business; private person), sourced from Israel's law on reducing cash use.
  - The builder copies the current figures and the source link into the pack, marked `[verify on official source]` until Basel or the accountant confirms.
  - It stays a warning because accountant question ב12 (block or warn) is still open; Basel asked for a warning.
- When the CASH lines of one document pass the limit for the customer's kind (a walk-in counts as a private person), the issue response carries `warnings: [{code: 'CASH_OVER_LIMIT', limitMinor, currency}]`. The issue still goes through.
- The issue drawers' "check before issuing" call returns the same warning, so the person sees it before confirming.
- Non-IL packs have no limit and give no warning.

**L6. Uniform file:** one D120 row per line.
- 1306 code by method: CASH 1, CHEQUE 2, CARD 3, BANK 4, OTHER 9.
- 1307–1311 are filled for cheques (MUT-1443). The card fields follow the spec version the exporter targets; the builder checks the field numbers against it.
- 1312 is the line amount. BKMVDATA totals are unchanged. A test exports a 6-cheque receipt and a split cash + card 320.

**L7. PDF:** a payments table with one row per line (method, cheque number / bank / branch / account / date, card ••••1234, amount) and the change line.
- Arabic, Hebrew and English.
- MUT-1611's look-v2 payment block renders the same rows; whichever of the two lands second adapts to the other.

**L8. Local mode** issues the same document (store contract). The cheque reader isn't involved.

**L9. Flags:**
- `PAYMENT_LINES` (Terraform `payment_lines`, default false). While off, `payments[]` longer than one line is refused with 422 `PAYMENT_LINES_OFF` and single-line `payment` works as today.
- Bundles also need `CHEQUES`.
- `me.features` gains `payment_lines`.

**L10. Analytics** (`docs/analytics/events.json` first, contract minor bump): `document_issued` gains three properties:
- `payment_lines`: 1 | 2-3 | 4+ (bucket);
- `methods`: a sorted unique list of method names;
- `cash_change`: bool, plus `cash_limit_warned`: bool.

Clients fill them when they ship their drawers (MUT-1415, MUT-1480, Sondok 1179/1180). The server sends no events (ADR-024).

## Not in this ticket (clients)

- The portal and phone issue drawers that add or edit several lines, enter tendered cash and show the cash warning. Today only the cheque bundle has a client ticket (MUT-1415 portal, MUT-1480 phone); Sondok sends `payments[]` from its own app (MUT-1179/1180).
- A general "split payment" in MTB3A's own issue drawer has no ticket yet. Flagged to the dispatcher.

## ADR draft (number at merge)

> **ADR-xxx: A receipt or invoice-receipt records how it was paid as lines (one Payment each, own method; cash may carry tendered and change; a cash-limit warning from the jurisdiction pack), replacing the single `paymentDetails` (kept as a mirror) (MUT-1481, epics MUT-1401 / MUT-1175), 2026-12-xx.**
> Rejected: extending the JSON column (no Payment link, no per-line D120, no constraint).

## Acceptance criteria (for the ticket)

1. `payments[]` (1–24) XOR `payment`; the old single `payment` is unchanged; OpenAPI minor bump.
2. The sum must equal gross (422 `PAYMENT_LINES_TOTAL`); every line is in the document's currency.
3. Per-line rules: CHEQUE needs its cheque (422 per line), OTHER needs a reference, CARD takes last-4 and issuer only.
4. Each line creates or takes over one Payment with its method, in one transaction under the issue key; a retry returns the same document and Payments.
5. `fromEntry` bundle: one line per cheque, and no new Received.
6. Cash change: tendered ≥ amount, change printed, never in money totals, D120 or the ledger.
7. Cash-limit warning: returned on check and on issue above the pack's limit for the payer kind; never blocks; no warning outside IL.
8. D120: one row per line with the right 1306 code and the cheque and card fields; uniform-file tests for a 6-cheque receipt and a cash + card 320.
9. PDF in Arabic, Hebrew and English: one payment row per line plus the change line (snapshot tests).
10. Backfill: every existing document with `paymentDetails` has exactly one line, and the counts match.
11. The paid state (MUT-1641) of a tax invoice paid by a 3-line receipt equals the sum of its Payments' allocations. A bounced cheque line reopens it, and the receipt stays as issued.
12. Local-mode store contract; `PAYMENT_LINES` off refuses more than one line; `events.json` updated.
13. Checks: server typecheck, lint and test; `test:db`; `openapi:check`; root `test:run`.

**QA:** no screen of its own; recorded through `portal.cheques.bundle` (MUT-1415) and `ios.cheques.bundle` (MUT-1480), plus an API spec in `qa/specs/portal/issuing-api.spec.ts` for a split cash + card 320 with change. **Size:** L. **Build:** opus (issuing core, money correctness, uniform file, migration with backfill on live data). **Depends on:** MUT-1443 (merged). It relates to MUT-1641 and builds in either order: whichever lands second runs the parity test with payment lines in its fixtures.

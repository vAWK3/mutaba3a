# MUT-1443: one cheque model, cheques received and cheques I pay with

Planner: epic-ops, 2026-12-08. Epic MUT-1401 (Money in). Serves MUT-1415 (received, this epic)
and MUT-1424 (issued, MUT-1402, planned by that epic's session). Inputs: MUT-1417 findings
(`plan/mut-1417` `.claude/designs/mut-1417/directives.md`, D3, D4, G1, G2), Basel's calls of
2026-12-08 (comments on MUT-1417 and MUT-1443), ADR-480 (CARD and CHEQUE methods), ADR-481
(`paidWith`), ADR-482 (payment accounts).

## Decided before this plan (not asked again)

- A cheque received is **money Received on the day it is handed over**, method CHEQUE, marked
  **to clear** until it clears (§19א; Basel). It is not an Owed row.
- Its receipt is issued then and carries number, bank, branch, account and maturity date (§5(ב)).
- A **bounced** cheque (שיק חוזר) has no document of its own, only an entry, and it is
  **visible** to the owner and the accountant. The receipt it settled stays; the amount is owed again.
- Scanning reads everything on it: number, bank, branch, account, payee, amount, date
  (post-dated too), drawer. Everything is editable before saving. Same for issued cheques.
- Retention: 7 full tax years after the issue year (MUT-1450).

## Model (technical choices, taken by the planner, RULES §3)

**C1. A cheque is a record on a payment, 1:1.** New table `cheques`:

| column | type | notes |
|---|---|---|
| id, organizationId | uuid | profile-scoped like every money row |
| direction | `ChequeDirection` RECEIVED \| ISSUED | |
| paymentId | uuid? unique | income `Payment` (RECEIVED) |
| billPaymentId | uuid? unique | `BillPayment` (ISSUED, MUT-1424) |
| expenseId | uuid? unique | a direct expense with `paidWith = CHEQUE` (ISSUED, MUT-1424) |
| number | varchar(12) | digits only |
| bankCode | varchar(3) | Bank of Israel code (same list as ADR-482 `bankCode`) |
| branch | varchar(5) | |
| account | varchar(20) | full number: the receipt and D120 1309 require it (differs from ADR-482's last-4 rule for the business's own accounts; never in logs, analytics or audit metadata) |
| amountMinor, currency | | equals its payment's amount and currency (invariant test) |
| maturityOn | date | the date written on the cheque; post-dated when after the handover day |
| drawerName | varchar(80)? | who signed (RECEIVED: the customer or a third party) |
| payeeName | varchar(80)? | written "pay to" (ISSUED: the supplier) |
| state | `ChequeState` | RECEIVED: IN_HAND → DEPOSITED → CLEARED \| BOUNCED. ISSUED: ISSUED → CLEARED \| RETURNED |
| stateOn | date | when the last state change happened |
| bundleId | uuid? | cheques handed over together (C3) |
| imageFileId | uuid? | the photo, stored as the payment's proof (existing file store, same retention as the payment) |
| readId | uuid? | the reader run that filled it (C6), for accuracy stats |
| version, createdAt, updatedAt, createdByUserId | | If-Match on every write |

Exactly one of `paymentId`, `billPaymentId`, `expenseId` is set (check constraint). A payment
with method CHEQUE and no cheque row stays valid (older data, and MUT-1448's method-only path);
the client shows "Add cheque details".

**C2. "To clear" is derived, never stored:** RECEIVED in IN_HAND or DEPOSITED, ISSUED in ISSUED.
`GET /v1/cheques?direction=&toClear=true&maturityBefore=` lists them by maturity date. In
(Received view) and Out (To pay, MUT-1424) each show a "To clear" filter over it.

**C3. A bundle is N payments.** A customer hands over several post-dated cheques at once. Each
cheque is its own `Payment` (own maturity, own bounce), sharing `bundleId`. `POST
/v1/cheque-bundles` creates them in one transaction under one Idempotency-Key, allocating
to the named receivable(s) oldest first, the rest unallocated (existing allocation rules).
The bundle gets **one receipt listing every cheque**, each with its own date (Basel, 2026-12-08), through C5's multi-line request.

**C4. Bounce and return reverse the payment.** `POST /v1/cheques/{id}/bounce` (RECEIVED):
the `Payment` is reversed (`reversalReasonCode = CHEQUE_BOUNCED`), its allocations are undone so
the Owed reopens; a Received with no Owed gets a new Owed (receivable) for the same amount,
client and currency, linked to the cheque (`receivables.bouncedChequeId`), so "the amount is owed
again" holds in both cases. The issued receipt stays as issued (issuing core never credits a
receipt); the entry is the reversal, shown as "Cheque bounced" on the row, the client statement
and the accountant's desk. `POST …/return` (ISSUED) reverses the `BillPayment` (the bill reopens);
for a direct expense it clears `paidWith` and calls make-bill (ADR-481) so it becomes owed. Undo:
`POST …/undo-bounce` within the same day restores the payment (posting rules unchanged).
`…/deposit`, `…/clear` move state only; no money moves (cash basis: the money was received at
handover, ADR-422).

**C5. Issuing.** The issue request's `payment` line accepts `cheque {number, bankCode, branch,
account, maturityOn}`; with it, CHEQUE is issuable (lifts MUT-1448's `CHEQUE_DETAILS_REQUIRED`
for that case). Issuing `fromEntry` a cheque payment fills it from the `cheques` row. D120 writes
1307 bank, 1308 branch, 1309 account, 1310 cheque number, 1311 maturity date (for CHEQUE; other
methods unchanged). The PDF prints the cheque line. For a bundle (Basel's pick) the
request gains `payments[]` (each line linked to its Payment, one D120 row each); that is its own
ticket in MUT-566's issuing core, not part of the first server ticket.

**C6. Reader.** `POST /v1/cheques/read` (image) reuses the receipt OCR sidecar (`ocr-client.ts`,
X-Capture-Hint) and adds a cheque extractor: the CMC-7 MICR line (Bank of Israel standard 501; cheque number, bank, branch, account, field order to confirm on the samples)
first, then amount, date, payee and drawer from the text; each field with a confidence. The AI
fallback follows the receipt rules (MUT-1006 decisions: only when OCR misses a required field,
opt-in, paid plans). Returns fields only; nothing is saved until the person confirms. Signed out
(local mode) has no reader: manual fields only. Accuracy target is set on the accountant's
samples (AC 2 of MUT-1443 waits for them; `ocr-bench` gets a cheque set).

**C7. Reminder.** On the maturity date of a RECEIVED cheque IN_HAND: one reminder "Deposit
the cheque" through the existing reminder engine and its caps (MUT-601). Issued cheques: none.

**C8. Everywhere else.** Local mode: the routes run over IndexedDB like every server route (store
contract tests). Accountants read cheques (`ACCOUNTANT_DOMAINS` read), never write. Purge catalog
and anonymised `createdByUserId`. Audit `cheque.state_changed` with ids and states only. Flag
`CHEQUES` (Terraform `cheques`, default false): off → new routes 404 and the issue line keeps
refusing CHEQUE without details. OpenAPI minor bump.

**C9. Analytics** (contract bump at build time; MUT-1402 is at 2.55.0 and bumps next):
`cheque_recorded {direction, source: scan|manual, count, post_dated, surface}`,
`cheque_read {fields_read, fields_edited}` (counts only), `cheque_state_changed {direction, to}`,
`cheques_to_clear_opened {direction, surface}`.

## Tickets

| Key | What | Repo | Size | Build |
|---|---|---|---|---|
| MUT-1443 | Server: the cheque model C1–C5, C7–C9 (one receipt per cheque until Basel picks) | mini-crm | L | opus |
| new | Server: read a cheque from a photo (C6) | mini-crm | M | sonnet |
| MUT-1481 | Issuing: one receipt for a bundle (C3/C5 `payments[]`) | mini-crm | M | opus |
| MUT-1415 | Portal: cheques received | mini-crm | M | sonnet |
| new | Phone: cheques received | mutaba3a-flutter | L | sonnet |
| MUT-1424 | (MUT-1402) cheques I pay with, on this model | both | | planned by MUT-1402 |

## C10. Direction, from the cheque itself (Basel, 2026-12-08)

"If it's any cheque, it should be income, but if it's [the user's own] cheque (bears his information),
then it's an out … if unclear or don't know, [a] triage inbox."

- The reader (MUT-1478) matches the drawer's bank, branch and account against the profile's own payment
  accounts (bank code + last 4, ADR-482) and the drawer name against its tax identity (legal and trade name).
- Match at or above the threshold → ISSUED (Out: MUT-1424). No match → RECEIVED (In: To confirm, MUT-1483 /
  the camera flow). Below the threshold either way → UNSORTED → the general triage inbox (MUT-1444, MUT-1402,
  widened to both directions). Until MUT-1444 ships, UNSORTED shows in In › To confirm with an In / Out choice.
- The camera flow applies the same rule: a scan from Income that reads as the user's own cheque offers
  "This is your cheque: record it as a payment?" instead of saving it as Received.
- Thresholds are config (data), set from the bench run on the accountant's samples.

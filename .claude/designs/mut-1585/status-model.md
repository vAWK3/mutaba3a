# MUT-1641 Issued documents: one status model — spec and ADR draft

Planner: epic-ops, 2026-12-10 (re-plan after Basel's epic cross-reference). Builds first in MUT-1585. Consumers:
- MUT-1585: list chips and counts (1594, 1597), bulk send (1636, 1595, 1637).
- MUT-1598: document log.
- Sending: MUT-1435 email, MUT-1436 SMS, MUT-1439 / 1582 / 1621 / 1622 send after issuing.
- MUT-1481: payment lines.
- MUT-1324: pay online.

## What exists (code, mac-main cff63be32)

- `server/src/issuing/settlement.ts`:
  - `settlementOf` / `stateOf` (MUT-664, MUT-1605) give OPEN | PARTLY_PAID | PAID | CANCELLED | null.
  - They also give `outstandingMinor`, `dueDate` and `overdue`.
  - Pure; computed per document in memory on every read.
- `server/src/issuing/delivery.ts`:
  - `deliveryOf` gives NOT_SENT | SENT | SHARED, plus `at`, channel (EMAIL | SMS | SHARE), `to` and `emailState`.
  - Pure, from `issued_document_copies` (SEND / SHARE / EMAIL) and `issued_document_deliveries`.
- `POST /v1/issued-documents/{id}/send` (`routes/issuing.ts` ~1398–1540) handles EMAIL and SMS in one route.
  - It writes one SEND copy with its recipient and consent row, plus a delivery row.
  - It writes the audit event `issued_document.sent`.
- Every input to the state is already an insert-only or attributed row, each with a time and a user:
  - documents (`issuedAt`, `createdByUserId`);
  - copies (`producedAt`, `producedByUserId`, `channel`, `recipient`);
  - deliveries (`state`, `updatedAt`);
  - cancellations (`cancelledAt`, `createdByUserId`);
  - credit notes (documents with `originalId`);
  - payment allocations (`createdAt`, the payment's `createdByUserId`);
  - Owed (`paidMinor`, `creditedMinor`, `dueDate`).

## Decisions (planner, RULES §3: the recommended option on every technical choice)

**M1. States** (unchanged words, MUT-1584 §6):

| State | How it is known | Stored? |
|---|---|---|
| Issued | the document exists (`issuedAt`) | yes, already |
| Payment | Unpaid (OPEN) / Partly paid / Paid / Cancelled, the `settlementOf` table; credit notes have none | derived |
| Overdue | Unpaid or Partly paid and the Owed's `dueDate` < today in the profile's timezone | derived at query time, never stored (no clock job) |
| Delivery | Not sent / Sent / Shared, by `deliveryOf`; Sent carries channel (EMAIL, SMS), `to` and the time of the latest send; a FAILED or BOUNCED send does not count | derived |
| Send count | number of SEND copies that did not fail | derived |

Paid and Partly paid come from money:
- A receipt or an invoice-receipt is Paid when issued. With MUT-1481 its payment lines are what it records.
- A tax invoice is settled by what its Owed received or credited. That includes payments that came in on payment lines of 320s or 400s issued against it, through their Payments' allocations.
- A payment request follows MUT-662: what its 320s and 400s still cover.
- So MUT-1481 changes no state rule. A payment line is a Payment, and a Payment settles an Owed as it does today (ADR-004: everything in the document's own currency).

**M2. One derivation, two runtimes.** The pure functions stay the definition.
- Postgres gets one SQL view, `issued_document_states`, that mirrors them column for column:
  - settlement, `settled_minor`, `outstanding_minor`, `due_date`;
  - delivery, `last_sent_at`, `last_sent_channel`, `last_sent_to`, `send_count`, `last_shared_at`.
- It joins documents, Owed, credit notes, payment-request coverage, copies and deliveries.
- Overdue is `due_date < $today` in the query, never stored.
- A **parity test** runs `stateOf` / `deliveryOf` against the view on a fixture set and fails on any difference. The fixture covers every row of the settlement table, partial payments, bounced cheques, credit notes, payment requests with 320s and 400s, and FAILED / BOUNCED / SMS / share copies.
- Local mode (IndexedDB) uses the pure functions directly (small data). Store contract tests hold both stores to the same answers.
- Rejected:
  - Stored state columns maintained on every write: Owed changes through about 20 store paths (allocations, corrections, bounces, credits, undo), each a missed-update risk.
  - The current in-memory scan with a cap: list and counts disagree past the cap.

**M3. List API on the view** (moved here from MUT-1635):
- `GET /v1/issued-documents` gains `state=unpaid|overdue|paid|cancelled` (unpaid includes partly paid) and `notSent=true`. They combine freely, and credit notes appear only under no state.
- The list and the single read return the state from the same derivation (`state` and `delivery` blocks, the shapes shipped in MUT-1605, plus `delivery.sendCount`).
- `GET /v1/issued-documents/counts` takes the same filters minus `state` and returns `{all, unpaid, overdue, paid, cancelled, notSent}`. These are counts only, never sums (ADR-004).
- `notSent` is accepted only while `document_send` is on for the profile; otherwise it is ignored and the count is absent.
- Indexes, verified by `EXPLAIN` in `test:db`:
  - `issued_document_copies (organization_id, document_id, channel, produced_at)`;
  - `issued_documents (organization_id, issued_at DESC, id)` for cursor paging;
  - the existing `(organization_id, receivable_id)`.

**M4. One send action.** Extract `sendIssuedDocument(deps, {organization, user, documentId, channel, to?, consent?, idempotencyKey, now})` from `routes/issuing.ts` into `server/src/issuing/send-action.ts`.
- It is the only code that writes a SEND copy. It handles consent, the 60/hour/profile limit, the email/SMS provider and the delivery row.
- It also writes the audit event `issued_document.sent` with `{channel, contactKind, copyIndex}`.
- It records Sent once per attempt; a replay of the same key returns the first result.
- Callers:
  - the single send route (EMAIL, SMS);
  - bulk send (MUT-1636);
  - the send-after-issuing offer (MUT-1621 / 1622 / 1439 / 1582);
  - Pay online (MUT-1324) later.
- The phone's share sheet keeps recording SHARE through the existing copy endpoint. That endpoint is not a send.

**M5. Document log is a read, not a new table.** The store gets `documentEvents(organizationId, documentId)`, which returns time-ordered entries. Each entry is `{at, kind, actorUserId|null, channel?, to?, amountMinor?, currency?, number?}`, built from the rows above:

| Kind | Source row |
|---|---|
| ISSUED | the document |
| SENT | each SEND copy (channel, to) |
| SEND_FAILED / BOUNCED | its delivery row |
| SHARED | a SHARE / EMAIL copy |
| DOWNLOADED | counted copies, original vs copy |
| PAYMENT | an allocation to its Owed, or a line of a 320/400 that refers to it |
| PAYMENT_REVERSED | e.g. a bounced cheque |
| CREDITED | a credit note on it (number) |
| CANCELLED | a cancellation record |

- PAID / PARTLY_PAID are not separate entries; the page computes the state after each payment entry.
- MUT-1598 renders the log; MUT-1641 ships the port, the route `GET /v1/issued-documents/{id}/events` (owner and read-grant accountants; the accountant sees no recipients) and tests.
- Every row it reads is insert-only and kept for 7 years with the document, so the log cannot drift from the state.

**M6. Accountants (read grant):** they see the state, filters and counts. Delivery recipients (`to`) are hidden from them, as MUT-1584 D10 already does.

**M7. Not in this ticket:**
- MUT-1638 (materialise the view as a table): kept as tech debt, relinked to MUT-1641, triggered only if list p95 passes 300 ms at 5,000 documents per profile.
- Saved views; reminders.

## ADR draft (number assigned at merge, after the highest on mac-main)

> **ADR-xxx: An issued document's state is derived from its insert-only rows: one definition (the pure `stateOf`/`deliveryOf`), mirrored by one SQL view and held to it by a parity test; the document log is a read over the same rows; one send action writes every SEND (MUT-1641, epic MUT-1585), 2026-12-xx.**
> Context: the list, chips and counts, bulk send, sending by any channel, payment lines (MUT-1481) and the document log (MUT-1598) all read the same states.
> Decision: M1–M5 above.
> Rejected:
> - stored state columns: missed updates across about 20 write paths;
> - the in-memory scan with a cap: counts that lie past the cap;
> - a log table of its own: a second record of the same facts that can drift.
> Consequences:
> - Two runtimes of one rule (SQL, TS) are held together by the parity test.
> - Overdue never needs a job.
> - MUT-1638 stays the escape hatch if the view gets slow.

## Tests (first)

- Parity: view vs `stateOf` / `deliveryOf` on the fixture set above (`test:db`).
- List filters: each state; `notSent` with every state; unpaid includes partly paid; credit notes only under none; overdue at the day boundary in the profile's timezone (Asia/Jerusalem, a date on each side).
- Counts equal the list totals for every filter combination, with no amounts anywhere.
- Send action:
  - one SEND copy per attempt, and a replay returns the first;
  - consent missing → refused, nothing written;
  - over the hourly limit → 429 with `retryAt`;
  - SMS and email through the same function.
  - A source-scan test: no other `channel: 'SEND'` write exists in `server/src`.
- Events: one document through issue → send → bounce → resend → part payment → credit note → cancel gives the right ordered kinds, with time, user and channel; an accountant gets no `to`.
- Local-mode store contract for list filters, counts and events.
- `openapi:check` (minor bump); server typecheck, lint and test; `test:db`; root `test:run` (local mode imports server code).

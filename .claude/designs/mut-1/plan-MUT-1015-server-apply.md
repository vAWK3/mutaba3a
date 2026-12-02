## Plan (epic-ops planner)

**Where:** mini-crm `server/src/routes/payments.ts` (new route beside `/v1/payments/{paymentId}/allocations`), shared rules in `server/src/payments/allocate.ts` and the MUT-85 helper in `server/src/routes/receivables.ts`. Portal client regen only (`src/hosted/api/schema.d.ts`, `client.ts`); no UI in this ticket.

**Route:** `POST /v1/payments/{paymentId}/apply` — security session + deviceSession; `requireScope('payments:write')`; `idempotent(store, 'payments.apply')`.
- Body `ApplyPaymentRequestSchema`: `{ allocations: [{ receivableId, amount }] }` (1..100, unique ids, decimal strings in the payment's currency, parsed with `parseAllocations`).
- 200 `{ payment: Payment, receivables: Receivable[] }` (the touched rows after the write).

**Rules (in order):**
1. Payment: `getById`; must be `status POSTED`, `origin CAPTURE`, and `isOwnCapture(payment, user.id)` on a profile the person owns (same gate as income redate on an owned profile). Anything else, including a Malafat firm's payment, answers 404 (non-leaking; Malafat keeps the API-key preview/allocate flow).
2. Payment must have a client: no `customerId` → 422 `CUSTOMER_REQUIRED` (link the client first, `PUT /v1/payments/{id}/client`).
3. Money with its own document (`moneyDocumentOn`) may be applied; documents-due must ask for no second document for it (test). Only when a target Owed has an issued payment request and the money already has its document → 409 `HAS_DOCUMENT` (amended in the eng-review pass).
4. Receivables: `getByIds`; any missing, other customer, or `origin !== 'ADJUSTMENT'` → 404 (same as single settle; tax-invoice Owed are paid only by a receipt, ADR-280.4).
5. `validateAllocations({ customerId, currency, amountMinor: payment.unallocatedMinor, allocations, receivables })`. Unlike MUT-85 the sum may be **below** what is left: the rest stays unallocated. Errors → 422 with the existing reasons (`ALLOCATION_EXCEEDS_OUTSTANDING` with receivableId + outstanding, `ALLOCATION_EXCEEDS_PAYMENT`, `CURRENCY_MISMATCH`, `RECEIVABLE_NOT_OPEN`).
6. Write: `store.payments.allocate(org, paymentId, allocations, now)` (one transaction, row locks, both stores). `InsufficientCapacity` / `LockConflict` → 409 `VERSION_MISMATCH` reason `CHANGED`. paidAt of each allocation is the payment's receivedOn (ADR-038/039 unchanged). A future-dated Owed may take it (MUT-392 D2: it counts from that payment).
7. Audit (USER): `payment.applied` with `{ allocations, unallocatedAfter }`; `receivable.settled` for each newly SETTLED, through MUT-85's private helper.

**Invariant this breaks, fixed here:** `routes/income.ts` (redate and undo of a Received) says "allocatedMinor cannot change under us" because only settle allocated. After this route it can. Make the check part of the write: `redateOwnCapture` and the income undo pass the read version, and `payments.allocate` bumps `payment.version` (verify in both stores; add it if missing), so a redate/undo racing an apply answers 409 instead of moving an applied payment. Update the comment.

**Reads (no change, asserted by tests):** `GET /v1/payments?customerId&origin=capture&allocationState=unallocated` lists what can be applied; `GET /v1/receivables?customerId&currency&status=OPEN&origin=ADJUSTMENT` (MUT-85 D6) lists targets; the entries feed's `settlesOwedIds` (MUT-85 D4) now includes applied entries; customer summary `unallocated` and `outstanding` both drop.

**Signed-out local mode:** the route is in `PORTAL_ROUTES` over `MemoryLedgerStore`; nothing extra.

**Contract:** OpenAPI registration; API minor bump to the next free version at build time (`-mut412s`); `npm --prefix server run openapi:check`; regenerate `src/hosted/api/schema.d.ts`; add `applyPayment` to `src/hosted/api/client.ts`. ADR (next free number in `.claude/DECISIONS.md`): "Applying received money is an allocation of the existing payment, never a second payment; recorded Owed only; partial use leaves the rest unallocated".

**Tests (red first):**
- `server/src/routes/__tests__/payments-apply.test.ts` (memory store through the app): applies to two entries, statuses PAID/PARTIAL, summary unallocated and outstanding drop by the sum; partial use leaves the rest unallocated; over the unallocated → 422 and nothing written; other customer / non-ADJUSTMENT / tax-invoice Owed → 404 and nothing written; someone else's capture → 404; payment with no client → 422; payment with a money document → 409; idempotent replay returns the same result; concurrent single settle on the same Owed → one wins, the other 409; redate of the Received after apply with the old version → 409; undo after apply → 409 `ALREADY_ALLOCATED`; entries feed shows the ids in `settlesOwedIds`.
- Store contract (`store-contract-m4.ts` or the payments contract): `allocate` bumps payment version in memory and Prisma.
- `test:db` runs in CI (manual `make ci`); no local DATABASE_URL.

**Gates:** server typecheck, lint, openapi:check, unit tests (`heavy --light`), portal typecheck after the client regen.

**Risks / judgement:** money correctness (exact minor-unit sums, all or nothing) → Build opus. DRY: no new validation code, `validateAllocations` and `store.payments.allocate` already exist; the only new logic is the gate and the version bump. Cost: one request per apply, row locks on named receivables only.

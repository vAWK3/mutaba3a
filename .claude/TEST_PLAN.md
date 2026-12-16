# TEST_PLAN.md — Testing Strategy & Coverage

> **Purpose**: Document testing approach, coverage targets, and test organization.
> **Current Coverage**: web lines 91.69%, statements 91.01%, functions 88.74%, branches 84.12% (MUT-24 §C, 2026-10-16; enforced by `vitest.config.ts` thresholds in Web CI)
> **Last Updated**: 2026-10-16

---

- **MUT-1278 (2026-12-15):** output VAT of a tax document with no Owed: `summaries/__tests__/output-vat.test.ts` (`hasNoOwed`: own, shared and paid-through Owed; only 305/320; the row's figures and printed title) and `__tests__/routes-output-vat.test.ts` (walk-in 320 counted on its date in the summary, rows and books band; a 320 with an Owed counted once; a credit note refused on it; output VAT = the uniform file's C100 305/320 less 330 VAT). QA `@portal.vat.walk-in-sale`.
- **MUT-1935 (2026-12-15):** ✦ Add tiles: `shell/__tests__/quickEntries.test.ts` (rules table per role and switch, targets, open predicates), `analytics/__tests__/quickEntryAnalytics.test.ts` (saved / cancelled once; no tile, no event; allocation hand-over), `shell/__tests__/SpecialCorner.test.tsx` (tiles above rows, hidden not greyed, keyboard, each tile's address, Issue over the page). QA `@portal.shell.special-quick-entries`.
- **MUT-1957 (2026-12-14):** next step after money (server): `issuing/__tests__/next-step.test.ts` (every state of `nextStepAfterMoney`: NONE, ISSUED, OFFER, LATER, HELD/FAILED/SETUP_INCOMPLETE, NOT_ISSUABLE, tax invoice first, Without document, no customer with and without Skip, `customerSkipAllowed`, Issue all items) and `routes-next-step.test.ts` (settle-and-issue per preference, plain settle, offer off, a USD settle issued in USD with the gate on and NOT_ISSUABLE with it off, a profile without invoicing, direct Received with and without a customer and with Skip, the issue request's Skip, settle several, apply, Issue all, the cheque bundle, an Idempotency-Key replay). MUT-660 N1 tests in `documents-due.test.ts` and `routes-documents-due.test.ts` are marked superseded by ADR-558. Analytics contract 2.154.0 pinned in `analytics-taxonomy.test.ts`. Portal, phone and QA specs (T2-T4) not yet written.

- **MUT-1952 part 2, server (2026-12-14):** `routes-client-allocation-holds.test.ts` (the held refusal carries heldKey, the owner's cancel-only choice, the accountant's choices and the Tax Authority's text, which is not logged; the owner is refused a hearing and an issue without a number and the Tax Authority hears nothing; the owner cancels; the accountant lists the holds with the summary, asks for a review under their name, approves and the owner's re-sent issue goes through, tells the Tax Authority CONTINUE and closes the hold; cancel after approval; no double approval; a Tax Authority refusal leaves the hold as it was; a read-only grant and ACCOUNTANT_WRITE off decide nothing; a stranger, the owner, a signed-out caller and a revoked accountant are refused), `store-contract-issuing.ts` on memory and Prisma (one hold per key, guarded transitions, the decision kept when closed as issued), `routes-tax-authority.test.ts` (owner choices), `routes-issuing-foreign-currency.test.ts` (CURRENCY_MISMATCH both ways), `support/__tests__/context-pack.test.ts` (errorCode, requestId), route-security, accountant-route-matrix, purge catalog. Not run: a sandbox check, the portal, phone and desk screens, QA recording (sprint mode).
- **MUT-1984 (2026-12-14):** accountant push timing: `routes-accountant-threads-client.test.ts` (every client message pushes at once; one collapse key per conversation; mail still one per 15 minutes; night messages push together at 08:30 with one mail; an Ask for help pushes at once at 21:05 with `deferredUntil` null while its mail waits; the help code shape is validated; the audit carries the code and request id, not the text; the pure notice plan: push never covered, urgent push at once, mail waits), `push/__tests__/push.test.ts` (FCM collapse fields only with a key). Not run: a real FCM send, the phone's handling of `collapse_key`, QA recording (sprint mode).
- **MUT-1953 (2026-12-14):** kept allocation grant: the issuing store contract on memory and Prisma (a failure after the approval then the same key: first number, one Tax Authority call, clearance row; a grant with a document is no orphan and one without is, after the cut-off; a retry for another document number is refused `grant_number_moved`; one grant per key and never another profile's; manual, held and refused answers keep nothing), `routes-tax-authority.test.ts` (the same through the route with the issue failing after the approval: 500 then 201, one approval), `routes-operator-allocation-orphans.test.ts` (404 for a non-operator, oldest first, grace), store-guard, route-security and billing-gate lists. Not run: a sandbox check, the portal and phone (no change), QA recording (sprint mode).
- **MUT-1967 (2026-12-13):** issue drawer second view: `IssueAddClient.test.tsx` (Add «name» creates nothing and opens New client on Business with the full fields; save sends the full body and returns with the client and its number, the draft intact; nine digits → Business + number; a payment request starts on Person; back keeps the draft and creates nothing; `tax_details_required` stops a business without a number; the no-allocation line, Issue enabled, Add number PATCHes the client with focus on the number; 409 CUSTOMER_TAX_ID_REQUIRED opens the fix), `issueClientInitial.test.ts`; `document_issued` expectations gain `allocation_skipped`. QA specs `@portal.issue-add-client.*` written, not run.
- **MUT-1966 (2026-12-13):** preview `allocationSkipped`: `service.test.ts` (`allocationAmountsQualify` type, threshold by date, zero-rated; `needsAllocation` = it + an Israeli number), `issuing/__tests__/allocation-skipped.test.ts` (CUSTOMER_NO_NUMBER, NO_CUSTOMER, any number → null, abroad, under threshold, other types, zero-rated, no clearance), `routes-issuing-allocation-skipped.test.ts` (person/business with no number, 320, business and person with a number → allocation set, receipt, abroad, threshold boundary by date, issuing unchanged), local-mode `allocationSkipped.test.ts` (signed-out parity), analytics taxonomy 2.152.0.
- **MUT-924 (2026-12-13):** clearance record: `clearance.test.ts` (kind from the pack, source default, no number or no pack writes nothing, the migration is additive and its INSERT equals post-roll's derive), the issuing store contract on memory and Prisma (manual, API and given numbers write a row; none writes none; held and refused write none and take no number; another profile reads none), Prisma derive (source kept or DERIVED, re-run adds nothing) and INSERT-only (UPDATE, DELETE, TRUNCATE refused), `prisma-purge-tables` (swept before the document, kept by a purge), `rollback-check` (hazard row = DEPLOYMENT row).
- **MUT-1909 (2026-12-13):** portal History and internal notes: `DocumentHistoryNotes.test.tsx` (closed row, error mark, order, every kind, accountant without addresses, Show all and focus, Retry, `via` once, row flash on a resend, Arabic; notes add, Ctrl+Enter, Escape keeps the draft, counter, failed save with the same key, edit, delete and Undo, accountant); `analytics-taxonomy.test.ts` pins 2.147.0; QA `portal.document-history.history|notes`.
- **MUT-1827 (2026-12-12):** cheques I pay with, the unbuilt part: server `routes-cheque-read` (notCheque), `routes-payment-account-links` and `rules` (a cheque names a BANK account); portal `WhatPaysSheet`, `useRecordAsPayment`, `ExpenseDrawerCheques`, `BillPaymentRowCheque`, new account and hand-over cases in `BillPayCheques`. QA specs `portal.cheques.{own-cheque-record-as-payment,new-account,payment-photo,details-on-expense}` written, not recorded.

## Testing Pyramid

```
                    ┌─────────┐
                   /   E2E    \           10%
                  /  (Planned) \          Critical flows
                 /───────────────\
                /   Integration   \       20%
               /   (In Progress)   \      Component + hook tests
              /─────────────────────\
             /        Unit           \    70%
            /     (Repository +       \   Repository, utilities,
           /       Utilities)          \  pure functions
          /─────────────────────────────\
```

---

## Hosted API (`server/`) — Money v1 M1 (added 2026-10-08)

Separate vitest project (`cd server && npm test`; `npm run test:db` adds the
Postgres contract suite against the docker container in `server/README.md`).
CI: `.github/workflows/server-ci.yml` runs the whole set, plus the Docker
build and `terraform validate`, on every change under `server/`.
304 unit tests + 7 skipped Postgres runners (43 files) at M8 (counted by `vitest run` without a database; 342 with `MUTABA3A_TEST_DATABASE_URL` set):

| Area | File | What is pinned |
|------|------|----------------|
| Money | `src/__tests__/money.test.ts` | canonical decimal parse/format, rejection of locale separators/exponents/over-precision, bigint precision, no cross-currency arithmetic |
| Keys & scopes | `src/auth/__tests__/api-key.test.ts` | key format, sha256 storage, constant-time compare, masking never leaks the secret, unknown scope fails the whole list, non-hierarchical scopes |
| Rate limit | `src/__tests__/rate-limit.test.ts` | sliding window, Retry-After, per-key isolation, prune |
| Storage contract | `src/repositories/__tests__/store-contract.ts` run by `store-memory.test.ts` always and `store-prisma.test.ts` when `MUTABA3A_TEST_DATABASE_URL` is set | unique slug/prefix/hash, revoke-once, one tenant ↔ one organization, reconnect keeps id, audit ordering, idempotency new/in_progress/replay/mismatch/fail |
| Smoke | `src/__tests__/smoke.test.ts` | `runSmoke` against the in-memory app: every unauthenticated check passes on a healthy deployment, version mismatch is the only failure when the tag differs, the admin round trip (provision → key → validate → revoke → `API_KEY_REVOKED`) passes and never logs a secret, a non-JSON 502 is reported not thrown, a wrong admin token stops the round trip after one step; `parseBaseUrl` accepts absolute http(s) and strips trailing slashes, rejects empty (the `terraform output` failure mode), relative and non-http values |
| Payment account issuer (MUT-1639) | `payment-accounts/__tests__/rules.test.ts`, `routes-payment-accounts.test.ts`, `store-contract-payment-accounts.ts` | `checkedIssuer` (trim, empty, bank refused, number refused, 40 max); add/PATCH/clear on a card, absent on a bank account, no echo of a pasted number; memory + Prisma store contract |
| Dates | `src/__tests__/dates.test.ts` | organization-timezone today, ISO validation, day/month arithmetic across boundaries, payment-terms due dates |
| VAT | `src/__tests__/vat.test.ts` | half-up symmetric rounding; table of exclusive/inclusive × treatments × 16/17/18 % with net + vat = gross on every row; rate bounds |
| Schedule | `src/agreements/__tests__/schedule.test.ts` | exact sums, difference reporting, percent split with last-absorbs, mixed/empty/too-many/non-positive, per-installment treatment, inclusive reconciliation over 7 uneven items |
| Status | `src/agreements/__tests__/status.test.ts` | every (voided, posted, due vs today, paid) cell |
| Retainer schedule | `src/retainers/__tests__/schedule.test.ts` | validation, clamped charge dates, chargeable months with end/cancel FULL/WAIVE, 120-month bound |
| Preview token | `src/__tests__/preview-token.test.ts` | canonical JSON (key order, bigint), changes per part, constant-time verify |
| Storage contract (M3) | `store-contract-m3.ts` via memory + Postgres runners | VAT rates append-only + effectiveOn; atomic agreement + installments with BigInt > 2^53; post-once with receivable; due-unposted listing; supplement with version check; cancel voids unposted, idempotent; posted charges unique per month; receivable filters + outstanding count + isolation |
| Books check R8 (MUT-1364) | `server/src/books-check/__tests__/r8-cross-profile.test.ts`, `server/src/__tests__/routes-books-check-r8.test.ts`, store contract `siblingRows`, portal `booksCheckRules.test.ts` | file pair EXACT and purchase pair SUGGESTED; same key and fingerprint from both profiles' runs; a change on either side re-opens a dismissal; no sibling / other file / unhashed / bill-filed / bill-posted / both receipted / other currency / > 3 days; R1 first; three profiles; covered purchase pair dropped; determinism; report names the other profile only to its owner, no other-side vendor/amount; free plan count only; another owner, accountant grant (no name, no side, apply refused); apply here/other and Undo (receipt and expense), audit in both; KEEP_IN_REQUIRED / NOT_A_PAIR; stale other side; closed month on the other side; co-owner of one side (NOT_OWNER on the side they don't own); never in Fix all; dismiss in both and Restore both |
| To review "Also in" (MUT-1363) | `server/src/__tests__/routes-review-also-in.test.ts`, store contracts (`listOwnedBy`, `profilesHoldingHashes`) | same file in a sibling profile (oldest holder, id + name only), null while unhashed / no sibling / other file, never itself, a deleted or PENDING receipt, another owner's profile, an accountant grant, a co-owner of one profile (names withheld), one batched read per page, other row kinds null |
| Routes (M3) | `src/__tests__/routes-m3.test.ts` | VAT rate scopes/conflict/current; preview totals + due dates; create + receivable; PREVIEW_STALE on body or rate change; VAT_RATE_MISSING vs foreign client vs per-installment override; validation reasons; idempotent create + audit; lazy DATE posting across Jerusalem midnight; manual trigger 201/200/NOT_MANUAL/AGREEMENT_CANCELLED; DUE vs OVERDUE by timezone, PARTIALLY_PAID/PAID via a real payment; receivable filters + scope; supplements LAST_UNPOSTED / PRORATE / NEW_INSTALLMENT / exceeds-unposted with requiresAdjustment; cancel rules; CURRENCY_LOCKED + PROJECT_HAS_OUTSTANDING; retainers preview/create/lazy charge/reconcile counts/cancel FULL vs WAIVE/NOT_FIXED/NOT_RECURRING; OpenAPI paths + reasons + version |
| Allocation math (M4) | `src/payments/__tests__/allocate.test.ts` | outstanding honours paid + credited; eligibility (customer, currency, OPEN, > 0, oldest first); explicit-set validation with every reason and its details; OLDEST_FIRST order + tie-breaks + stop-at-amount; SETTLE_MATTERS whole-projects-first, smallest first, ties by due date, nothing-fits fallback; resulting balances per receivable/project/customer with statuses; grep guard: no `Number()` on minor units |
| Credits (M4) | `src/payments/__tests__/credit.test.ts` | VAT split table at 16/17/18 %, treatments, rate 0; `net + vat = credit` over a grid; capacity check reasons |
| Numbering + token (M4) | `src/payments/__tests__/numbering.test.ts` | `PAY-YYYY-NNNN` incl. > 4 digits; year from receivedOn; token stable across snapshot order, changes with body / organization / any eligible version |
| Status (M4) | `status.test.ts` "credits" | credited-but-unpaid is DUE/OVERDUE, credited to zero is PAID, partial payment with credits is PARTIALLY_PAID |
| Storage contract (M4) | `store-contract-m4.ts` via memory + Postgres runners | atomic payment + allocations + sums + number; rollback on insufficient capacity (no number consumed); gap-free numbers per organization/year under 12 concurrent creates; allocate later within the remainder, refused when reversed; reverse restores/reopens, idempotent, history kept, replacedBy; credits append-only with capacity and status; sums equal rows after create/allocate/reverse/credit; eligibility + payment filters/paging/isolation; BigInt > 2^53; idempotency.get PENDING/COMPLETED/absent |
| Routes (M4) | `src/__tests__/routes-m4.test.ts` | preview scope, eligible list, strategies, explicit wins, writes nothing; SETTLE_MATTERS and NO_ELIGIBLE_RECEIVABLES; every allocation reason incl. cross-customer/currency/archived/settled; create 201 with number, receivable + installment statuses, SETTLED filter, same-key-different-body 422, true replay, audit incl. `receivable.settled`; PREVIEW_STALE on changed set / credit in between / payment in between; body validation (date, method, replacesPaymentId rules, scope, key required); allocate later from `{ paymentId }` preview, EXCEEDS_PAYMENT, NO_UNALLOCATED_FUNDS, PAYMENT_NOT_POSTED, 404; reversal reopens receivable + installment, replay vs ALREADY_REVERSED, cross-organization 404, unallocated reversal; credits VAT split, settle at zero, CREDIT_EXCEEDS_OUTSTANDING with outstanding, RECEIVABLE_NOT_OPEN, list newest first, archive after credits, reversal after credit; operations COMPLETED (201 and stored 422) / PENDING / 404 / isolation / scope; PARTIALLY_PAID vs OVERDUE vs PAID by clock; payment list filters + pages; OpenAPI paths, reasons, version, `credited` |
| Retainer terms (M5) | `src/retainers/__tests__/terms.test.ts`, `proration.test.ts`, `schedule.test.ts` | v1 synthesized from the agreement; timeline / termsFor / latest; validateChange every reason in order; diffTerms; applyChange; chargesKept; calendar-day inclusive proration half-up; cancelOutcome FULL / PRORATE / WAIVE with posted charge, credit capped at outstanding, earlier credits not double-credited |
| Storage contract (M5) | `store-contract-m5.ts` via memory + Postgres runners | versions append-only per agreement, unique per effective month; charges stamped with version; cancelEffectiveDate; organizations.list ordering |
| Routes (M5) | `src/__tests__/routes-m5.test.ts` | change preview / apply (token, kept months, VAT at effective month, billing day per version), CHANGE_EFFECTIVE_INVALID / CHANGE_NOTHING_CHANGED / BILLING_DAY_INVALID / END_*; cancel preview FULL / PRORATE / WAIVE incl. posted month with payments (`limitedByPayments`); cancel requires the token only when a credit is created (PREVIEW_TOKEN_REQUIRED, PREVIEW_STALE); OpenAPI paths + reasons + version |
| Summaries (M6) | `src/summaries/__tests__/compute.test.ts` | bucketize by due date vs today; unallocated; last payment; customer and project statuses for every cell; project figures |
| Attachment rules (M6) | `src/attachments/__tests__/rules.test.ts` | MIME allow-list, size bounds, filename rules (path separators, control chars, length), exactly one target, storage key, Content-Disposition |
| Storage contract (M6) | `store-contract-m6.ts` via memory + Postgres runners | attachments create / complete / list (READY only, by target) / soft delete / isolation; audit.list keyset filters and paging |
| Routes (M6) | `src/__tests__/routes-m6.test.ts` | summaries invariants and statuses; audit list scope / filters / cursor; attachments create (503 without storage, reasons, 404 target, cross-org), complete (UPLOAD_INCOMPLETE / UPLOAD_MISMATCH / idempotent), list, download (ATTACHMENT_NOT_READY, TTL), delete (204, 404 after); scopes |
| Transitions (M8) | `src/proposals/__tests__/transitions.test.ts` | the three-state table (approve / withdraw from PROPOSED only; APPROVED and WITHDRAWN terminal), `currentProposal` (open wins, else latest approved, never withdrawn) |
| Storage contract (M8) | `store-contract-m8.ts` via memory + Postgres runners | create PROPOSED, second open proposal refused (`UniqueViolation`), `open=true` = PROPOSED, isolation; conditional `transition` + version bump, terminal states; agreement create with `approveProposal` moves PROPOSED → APPROVED atomically (amount, date, note, link) and refuses APPROVED / WITHDRAWN / other-project proposals; `listUnpostedDue` returns due DATE and unposted IMMEDIATE installments, never MANUAL / posted / future / other organizations |
| Routes (M7, kept) | `src/__tests__/routes-m7.test.ts` | create (currency, defaults, audit, idempotent replay, validation reasons, scope), 409 `PROPOSAL_OPEN` + currency lock, withdraw idempotency and refusal once approved, lists / pagination / isolation, project + customer summaries carry `proposal` |
| Routes (M8) | `src/__tests__/routes-m8.test.ts` | approve ONCE (final amount, `agreementDate = approvedOn`, IMMEDIATE installment posted with the due date, receivable, audit, project summary, project free again) and INSTALLMENTS (equal shares with the remainder first, #1 IMMEDIATE, #2..n DATE monthly clamped, lazy posting of #2 on its date); 409 `PROPOSAL_NOT_OPEN` from APPROVED / WITHDRAWN, idempotent replay, `AMOUNT_INVALID` / `DATE_INVALID` / zod bounds, scope, cross-org 404; `422 VAT_RATE_MISSING` by approval date; organization summary `proposed`, `counts.openProposals`, per-row `proposals[]`, proposals-only currency block, `?currency=`; archive 409 `PROPOSAL_OPEN`; healed unposted IMMEDIATE installment with `trigger: IMMEDIATE` audit; contract version, paths, schemas |
| **End-to-end (HTTP)** | `server/e2e/money-v1.e2e.mts` | Malafat's client against a running server on Postgres: every milestone's flows and states plus the security edges, and since M8 the approval flow (propose → PROPOSAL_OPEN → archive refused → VAT_RATE_MISSING by date → approve ONCE creates the agreement and posts the receivable → replay → NOT_OPEN → summary proposed/outstanding move → INSTALLMENTS split and clamp → cross-org / narrow key); 103 checks (run 2026-10-10 against `mutaba3a_test_m8`, all passing). Needs `MUTABA3A_ADMIN_TOKEN`, `E2E_BASE_URL`, `MALAFAT_WEB_DIR`; creates throwaway organizations, so dev/staging only |
| **End-to-end (attachments)** | `server/e2e/attachments.e2e.mts` | the real app on Postgres with `MemoryAttachmentStorage`; 34 checks (run 2026-10-08, all passing). Needs `E2E_DATABASE_URL` |
| Pagination | `src/__tests__/pagination.test.ts` | cursor round trip with ms precision, tampered/foreign cursors → VALIDATION_FAILED, limit default/cap |
| Import planner | `src/import/__tests__/plan.test.ts`, `preview-token.test.ts` | every row of the brief's preview/commit table, batch customer resolution, first-occurrence-wins on duplicates, 500-row cap, input order; token stable/changes on rows, order, organization; constant-time verify |
| Storage contract (M2) | `src/repositories/__tests__/store-contract-m2.ts` run by `store-memory-m2.test.ts` and `store-prisma-m2.test.ts` | organization scoping of get/list, external-reference uniqueness (by entity type, by entity), atomic create+reference (no orphan on failure), optimistic update updated/stale/not_found, idempotent archive, active-project count, filters, keyset pagination over 23 rows with equal timestamps |
| Routes (M2) | `src/__tests__/routes-m2.test.ts` | scope matrix incl. import's two write scopes, Idempotency-Key required/replay, external-reference idempotency (200, no audit, no duplicate), INTEGRATION_NOT_CONNECTED, body validation, 404 cross-organization, list filters + cursor pages + limit cap + bad cursor, PATCH If-Match / VERSION_MISMATCH / audit fields, archive HAS_ACTIVE_PROJECTS then idempotent, project customer checks (not found / archived / foreign), CUSTOMER_MISMATCH, CURRENCY_LOCKED via `markProjectPosted`, immutable customerId, import preview (no writes, totals, token), 501 rows, commit order + idempotent re-run + replay + partial failure + audit, isolation with identical external ids, OpenAPI paths + reason vocabulary + version |
| Routes | `src/__tests__/routes.test.ts` | health/ready, request ids, OpenAPI document, admin auth, provisioning + audit trail, every 401 code (UNAUTHENTICATED, INVALID_API_KEY, API_KEY_ENVIRONMENT_MISMATCH, API_KEY_REVOKED, API_KEY_EXPIRED), forged suffix with a real prefix, INSUFFICIENT_SCOPE details, missingScopes, 429 headers, Idempotency-Key required/replay/reuse, ORGANIZATION_MISMATCH both directions, disconnect revokes + reconnect keeps id, cross-organization isolation |
| Conversions (MUT-161) | `src/conversions/__tests__/cursor.test.ts`, `compose.test.ts` | cursor round-trip + rejects a foreign-collection cursor; `conversionDate`/`parseConversionAmount` (positive, currency-aware precision, per-leg field name) / `assertDifferentCurrencies` (SAME_CURRENCY on `toCurrency`) |
| Storage contract (conversions) | `store-contract-conversions.ts` via memory + Postgres runners | create + read inside one organization, newest-first (occurredOn, id) pagination without gaps/repeats, every filter incl. currency matching either leg |
| Routes (conversions) | `src/__tests__/routes-conversions.test.ts` | 201 full shape incl. JOD 3-decimal; device-session create (MUT-64); AMOUNT_INVALID per leg with field name; SAME_CURRENCY; future-dated refused / backdated and today accepted (ADR-038); Idempotency-Key replay + reuse-refused; writability (API key 403 `PRINCIPAL_NOT_ACCEPTED` on every operation); list pagination + filters + cross-org isolation; get-by-id 404 cross-org/unknown; regression — a conversion leaves `/v1/summaries/organization` and `/v1/summaries/expenses` byte-identical |
| Expense groups (MUT-267) | `src/expenses/__tests__/groups.test.ts`, `summary.test.ts` (`summarizeGroup`) | window end (open = start+365, R6), `isGroupMember` table (in/out of range × no mark/excluded/included), series bounds incl. future-start open group (C2), create/patch validation on the merged range (END_BEFORE_START, GROUP_RANGE_TOO_LONG 366/367, floor, unchanged date not re-checked); day buckets zero-filled + sparse before/after, buckets sum to the total per currency |
| Storage contract (expense groups) | `store-contract-expense-groups.ts` via memory + Postgres runners; `migration-mut267.test.ts` | group CRUD + versioned update + soft delete per organization; one mark per (group, expense), last write wins, clear, per-expense lookup; member filter == `isGroupMember` on a 10-case fixture with cursor paging; excluded = in-window only; group filter AND other filters + inclusive anchor cursor; open group stops at a year; `totalsByCurrency` incl. overlapping groups and deleted expenses; migration from empty matches the schema, mode CHECK |
| Routes (expense groups) | `src/__tests__/routes-expense-groups.test.ts` | AC1–AC9 one test each; Idempotency-Key replay + If-Match 409; list totals == summary; 6A after bucket; R6; 22A excluded moved out; `?expenseId=`; C4 anchor; cross-profile 404s (A1); API key 403 on all 8 operations |

Malafat's contract test (`features/money/contract/__tests__/mutaba3a-contract.test.ts`)
pins its client to the vendored `openapi.yaml` (TD-019 resolved). Not covered
by automation: the Terraform plan against a real project, the local image
push, the proxy-run migration and the GCS signed-URL path with a real bucket —
exercised by the operator runbook (`server/DEPLOYMENT.md` §2–3) and the
handover checklist (`.claude/designs/money-v1-handover.md`); the smoke step is
the M1 exit criterion, the e2e scripts above are the Money v1 one.

---

## Suite-green pass before the 2026-12 release (2026-12-12)
- Server `npm test`, root `npm run test:run`, server `test:db` on a scratch database, both typechecks, both lints and `openapi:check` run green on mac-main plus `fix/suite-green`.
- `prisma-account-purge-catalog.test.ts` now seeds `cheque_intakes`, `office_entries` and `office_member_scopes` before the purge, and the table query reads base tables only (a view with an `organizationId` column is not a table to purge).
- Route lists to extend when a route is added: `route-security.test.ts` (session lists), `accountant-route-matrix.test.ts` (`ALLOWED_GETS`, a seeded record and `QUERIES` for it), `writability-routes.test.ts` (the session-read count and its `okOn`), `billing-gate-routes.test.ts` (via `PERSON_LEVEL_GATE`). A dark route's flag must be set in those harnesses (`cheques`, `supplierCredits`).
- `test:db` needs a database nobody else used: `expireDue`, `listPendingForSweep`, the vendor backfill and `prune` act on the whole database. Create one (`CREATE DATABASE`, `prisma migrate deploy`), run, drop it.

## Cheques received and paid with (MUT-1443, ADR-493, 2026-12-10)
- MUT-1825: `routes-cheques.test.ts` (undo-deposit/undo-clear, bank name, bounced Owed and statement line), `states.test.ts`, store contract (clear remembers its state, bankName), local format 40 (`cheques.test.ts`), portal `toClear`, `ToClearList` (Undo on Deposited), `IncomeCapture`/`RecordPayment` bundle toast (plural).
- `server/src/cheques/__tests__/states.test.ts`: every (direction, state, action) of the table; derived to-clear and editable; field rules (digits, widths, dates, post-dated).
- MUT-2043 (ADR-630): `server/src/home/rank.test.ts` (urgency order, days late, soonest, type ties, per-type cap and overflow, the 8 cap, nudges only alone, determinism); `server/src/home/payload.test.ts` (a source past its budget is dropped and named, no nudges while partial); `server/src/__tests__/routes-profile-home.test.ts` (flag off 404 and `/v1/me` feature, owner/co-owner/staff 200 and staff with no Accountant, submitter and accountant 403, personal 409, stranger 404, nudges, overdue cards and no money keys, Remind hides 3 days, Remind 404/403, bill card, one source failing gives partial, Accountant counts and its own error, VAT card due/open, received and issued cheque cards, cheques off); `repositories/__tests__/store-contract-business-home.ts` (memory + Postgres: `unreadThreadsOf`, `customerReminders`).
- MUT-2083 (ADR-631): `server/src/notifications/merge.test.ts` (newest first, ties, cap 50, dedupe, no money keys); `server/src/__tests__/routes-notifications.test.ts` (404 off with no `notificationsUnread`; empty and no-store; messages for owner and co-owner, Messages' own read clears the bell for that person only, staff see none and cannot open a thread; request by the accountant's name, read on open, a resend is unread again, another person's is 404, left out while ACCOUNTANT_REQUESTS is off; reminders per person with profile and period, hidden for a profile the person cannot see and past 30 days, the dot never lights on a hidden item, bad ids 404; merge cap and no money/text keys); `push/__tests__/event-push.test.ts` (the four kinds stored once per key with profile and period, also when skipped or push is off; the others not); store contract `store-contract-notifications.ts` (memory + Postgres: once per key, window, own events, first read wins, request receipts); the route-security and purge-catalog lists. `qa/` flows are recorded by `portal.shell.bell` (MUT-2084) and `ios.home.bell` (MUT-2061).
- `server/src/__tests__/routes-cheques.test.ts`: record with income, reasons per field, Add cheque details once, deposit/clear/stale If-Match/CHEQUE_STATE, PATCH, bounce reopens the Owed and undo restores, bounce raises an Owed and undo removes it, same-day only, bundle oldest first and idempotent, all-or-nothing bundle, bill payment return/undo, direct expense return makes a bill, flag off (404, FEATURE_OFF), account number never in logs or audits, deposit counts, period-status feed.
- `server/src/__tests__/routes-issuing-cheque.test.ts`: CHEQUE_DETAILS_REQUIRED kept without a cheque; with one the document carries it and the posted payment records it; from a Received; reasons; FEATURE_OFF.
- Store contract `store-contract-cheques.ts` (memory and Postgres): one write with the payment, attach rules, list/cursor/filters, conditional setState, bounce/undo money, undo refused when capacity is gone, refused bounce writes nothing, bundle all or nothing, deposit counts. Export parity covers the `cheques` field.
- Uniform file: D120 1307–1311 for a cheque, unchanged for other methods. Local mode `src/hosted/local/__tests__/cheques.test.ts` (routes, flag, snapshot + records file round trip, 32 → 33). Inventories: route security, writability, accountant matrix.

## The business's printed receiving account and "customers pay by transfer" (MUT-1606, ADR-488, 2026-12-09)

- `server/src/banking/__tests__/transfer-details.test.ts`: IBAN mod-97 (IL, PS, GB, DE; wrong check digits, wrong length, no country, too long), IL IBAN parts, Israeli branch/account formats and padding, bank by name abroad, IBAN_MISMATCH per part, FIELD_TOO_LONG, no value echoed, `printable`, `tailOf`, the bank list (codes unique, three languages).
- `server/src/__tests__/routes-business-details.test.ts`: printed account CRUD (tail from the number, moving the mark clears the old details, unmark/archive clears, mark again), every 422 reason, bookkeeper (reads full, 403 on details/mark/removing the printed account, keeps label and cards), submitter and accountant summaries, profile create with `transferAccount` in one write (a refusal makes no profile), `customersPayByTransfer` true/false/null and PERSONAL, /v1/me feature and field, flag off (FEATURE_OFF, nothing returned), nothing in logs/audits/Sentry scrub.
- `store-contract-payment-accounts.ts` (memory + Prisma `test:db`): one printed per profile, clearing on move/unmark/archive, CHECKs refuse details off the printed account, on a card, or a number not ending with the tail.
- `migration-mut1606.test.ts`: columns, CHECKs, the partial index, nothing dropped or rewritten, Prisma models.
- `src/hosted/local/__tests__/paymentAccounts.test.ts` L5/L6: signed out with `businessDetails`, snapshot and records file round trip, 31 → 32 migration; `format-fingerprint.test.ts` format 32.
- Release QA: none (server only; MUT-1578/1580 and the phone twins carry the flows).

## Payment accounts: cards and bank accounts, which paid, which a statement is from (MUT-1472, 2026-12-08)

- `server/src/payment-accounts/__tests__/rules.test.ts`: 5+ digits in a row (spaces, dashes, dots ignored); tail exactly 4 digits (a pasted number is LOOKS_LIKE_ACCOUNT_NUMBER, else TAIL_INVALID, never echoed); label trim, empty, 40 max, pasted number; bank code BANK only and 1 to 3 digits; the kind each method takes per use (income CARD → BANK); fits, mismatch, archived; statement kind.
- `server/src/__tests__/routes-payment-accounts.test.ts`: CRUD, kind's first is default, cards first; every validation incl. a pasted 16-digit number in tail and label and no expiry/CVV field; DUPLICATE_ACCOUNT and archived twins; one default per kind (switch, new default, archive clears, archived can't be default); PATCH stale, kind and tail fixed; DELETE archives (204 twice), GET reads archived; another profile 404; bookkeeper writes, submitter reads only (403), accountant reads, can't write; nothing in logs or audit metadata.
- `server/src/__tests__/routes-payment-account-links.test.ts`: expense round trip with summary, default when absent, none for cash; kind mismatch, archived, another profile's; PATCH method change moves to the default or none, account alone must fit; closed month answer + account; move drops it; bill payment default and posted expense carries it; income capture BANK default for CARD, card refused, PATCH /v1/income account-only, PATCH /v1/payments date + account; vendor last payment (newest answered, archived account → null, unknown vendor 404); statement auto-link + Confirm writes BANK and the account on expense and income rows; suggestion, createAccount, twin linked once, ALREADY_CONFIRMED; PATCH link kind mismatch, unlink, body rules; Confirm finds an account added since; an account's tail makes a row an own transfer.
- `server/src/repositories/__tests__/store-contract-payment-accounts.ts` (memory + Prisma, `test:db`): create/list/getById across profiles; UniqueViolation on a live twin, archived frees it, restore onto a twin refused; defaults (clear, versions move, archive clears, defaultFor); stale/not_found; findByTail unambiguous only; expense account, setPaidWith keep/clear, lastPaymentForVendor.
- `migration-mut1472.test.ts`: enum, table with no number/expiry/CVV column, both CHECKs, both partial unique indexes, five nullable RESTRICT FKs, nothing dropped or rewritten, purge order and anonymized creator.
- `src/hosted/local/__tests__/paymentAccounts.test.ts`: signed out CRUD, default on an expense, last payment, snapshot format 31 and records file round trip, 30 → 31 migration; `format-fingerprint.test.ts` has the `paymentAccounts` row.
- Release QA: none new (server only; MUT-1473 and MUT-1474 carry the flows).
- MUT-1476: `routes-income-payment-account.test.ts` covers the account on settle, lump-sum settle and apply (kinds, default, null, archived, stranger, nothing written on a refusal); the store contract covers a captured payment with an account on memory and Postgres.

## How an expense was paid, make-bill, bill due days (MUT-1468, 2026-12-08)

- `server/src/__tests__/routes-expenses-paid-with.test.ts`: `paidWith` round trip for CASH, BANK, CARD, CHEQUE on create, GET and the list; an old client gets null and its edits keep the answer; PATCH sets, changes, clears, 422 on an unknown method, 409 stale; in a closed month only a paidWith-only PATCH passes; a bill payment's expense stays `POSTED_BY_BILL`.
- `server/src/__tests__/routes-expense-make-bill.test.ts`: make-bill carries vendor, money, VAT, allocation number, title, notes, the date, and moves the receipt; the money counts once (spent totals, payables, VAT summary before, after and after paying; the posted expense reads `paidWith` CARD and the allocation number); idempotent retry; every refusal (NOT_A_BUSINESS, LINKED_TO_CUSTOMER, LINKED_TO_PROJECT, NOT_APPROVED, VERSION_MISMATCH, FROM_STATEMENT, RECEIPT_NOT_READY, VENDOR_REQUIRED, DUE_BEFORE_ISSUE, POSTED_BY_BILL, PERIOD_CLOSED); `billTermDays` reads 30, sets 0..365, 422 out of range, 409 `NOT_BUSINESS` on a Personal profile.
- `server/src/repositories/__tests__/store-contract-bills-from-expense.ts` (memory + Prisma, `test:db`): `createFromExpense` all or nothing (stale, refused, unfinished upload, not found), the posting's method and allocation number, `setPaidWith`.
- `migration-mut1468.test.ts`: three columns, two CHECKs, one backfill UPDATE of the new column only.
- `src/hosted/local/__tests__/paidWith.test.ts`: signed out, `paidWith` on create and PATCH, snapshot round trip at the same format version, records file, make-bill not mounted, `billTermDays` 30.
- Release QA: none new (server only; MUT-1420 and MUT-1470 carry the flows).

## Bills on every business profile, CARD/CHEQUE, Needs receipt widened (MUT-1448, 2026-12-08)

- `server/src/__tests__/routes-bills-business.test.ts`: a Business profile adds, pays and reads bills; a Personal profile is 409 `NOT_A_BUSINESS` on every bills route and `/v1/me` says `bills: none`; CARD and CHEQUE bill payments record, an unknown method is 422; a CHEQUE payment line on an issued receipt is `CHEQUE_DETAILS_REQUIRED`; a payment's `receiptAsk` names its posted expense, which lists on Needs receipt and leaves once a receipt is attached (upload or refile) or it is marked No receipt; taking a receipt off it stays `POSTED_BY_BILL`; the bill's own document never counts; a reversal takes it off; a direct expense lists only when entered since `NEEDS_RECEIPT_SINCE`, without `BANK_STATEMENTS`, paged.
- `server/src/repositories/__tests__/store-contract-statement-confirm.ts` (memory + Prisma, `test:db` in CI): direct expenses and the switch, the month of the date, a rejected expense never, paging across months.
- `migration-mut1448.test.ts`: the migration only adds the two enum values.
- Release QA: none new (server only; the portal and phone flows come with MUT-1420/MUT-1423).
## A business profile's tax identity (MUT-1406, ADR-474, 2026-12-08)

- `server/src/tax-identity/__tests__/plan-write.test.ts`: the validators (company/VAT file check digit, padding, dashes, all-zero; ID check digit, no passport; withholding 9 digits with the unusual warning), absent keeps / null clears, the changed registration fields (trade name not one), the business-type rules (COMPANY track forced, nonprofit none, FIELD_NOT_FOR_TYPE), ISSUER_FIELD_REQUIRED.
- `server/src/pii/__tests__/sealed-id.test.ts`: payroll's digest and seals byte-compatible after the move; the profile's contexts apart from payroll's.
- `server/src/__tests__/routes-tax-identity.test.ts`: who may (owner, co-owner, bookkeeper 403, accountant/stranger/personal 404, API key), If-Match and version 0, 422 reasons, the sealed ID (last 4, audited full read, nothing in audit rows or log lines), fieldChanges and the owner's changedByAccountant marker with `seen`, /v1/me MISSING → LATER → ANSWERED, setup's business type, issuer ↔ identity equal on every write path (issuer PUT, defaults, identity PUT; a partnership kept), VAT periods reading the identity, the backfill job, the flag off.
- `server/src/repositories/__tests__/store-contract-tax-identities.ts` (memory and Postgres): versions, the mirror and the sync in one write, Later/seen without a version, the backfill list and guarded write, VAT views, the profile purge; Postgres also re-runs the migration's backfill statement over fixture issuer rows of each dealer type (idempotent).
- Follow-up: `server/src/tax-identity/__tests__/state.test.ts` (ANSWERED needs the track for LICENSED/EXEMPT; company, partnership, nonprofit by type alone), routes: setup with a track, refused tracks make no profile.
- No screen: the portal and phone flows are MUT-1409, MUT-1412, MUT-1437, MUT-1438.

---

## Drawer field names and the several-entries read (MUT-895, MUT-1032, 2026-12-06)

- `src/hosted/__tests__/a11yNames.ts` `unnamedControls(root)`: every reachable input, select and textarea under `root` with an empty accessible name (`dom-accessibility-api`). Use it in any new drawer's test: `expect(unnamedControls()).toEqual([])`, then find fields with `getByLabelText`.
- Covered: Expense (create), Income (received), Record payment, Record payment for several entries, Exchange drawers; `SearchInput` (named, clear button named); the receipts section is a named group (`ReceiptPickButton`, `ReceiptUploader`).
- MUT-1032: `SettleClientDrawer.test.tsx` pages a 250-entry list in pages of 200 (cursor = next offset) and checks both reads, the order by due date and that the oldest entry from the second page is listed.
- Release-QA: specs use `getByLabel` for drawer fields; `qa/specs` has no `getByPlaceholder`.

---

## Website prerender and real 404 (MUT-691, 2026-12-02, written, not run)

Built under a disk hold: only `npm run seo:test` ran. Needs `npm ci`, then through heavy: `npm run lint`, `npm run typecheck`, `npx vitest run scripts/__tests__/prerender-guard.test.ts scripts/__tests__/check-bundles.test.ts scripts/__tests__/vite-config.test.ts scripts/__tests__/i18n-keys.test.ts src/pages/landing src/lib/i18n --maxWorkers=3`, `npm run build:web`, `npx tsx scripts/check-bundles.ts --dist dist-web`.
- Pure: `scripts/prerender/__tests__/seo.test.mjs` (registry, hreflang per page languages, head, sitemap, robots, 404, plan, serve-dist resolver, netlify.toml has no fallback).
- Guard: `scripts/__tests__/prerender-guard.test.ts`. Routing and language: `marketingPath.test.ts`, `LandingProviders.test.tsx`.
- MUT-1043 (2026-12-11, ADR-507): `src/pages/landing/__tests__/hydration.test.tsx` (`hydratesCleanly` per visit; six pages hydrate their server render with no recoverable error and keep their element), `scripts/prerender/__tests__/hydration.test.mjs` (`missingLocalUrls`, the mount attribute; run with `npx tsx --test`), `scripts/__tests__/legacy-noindex.test.ts` (noindex on the legacy host only). `npm run build:web` fails a page that does not hydrate in Chromium.
- Release-QA app `web-built` (builds, then serves dist-web on :5189): `web-built.seo.{rendered-without-js,english-url,sitemap-and-robots,unknown-404}`, never run.

---

## Release-QA specs written, not yet run (2026-11-29, web v0.5.0 → main)

Written under the "build only, no tests today" rule; one QA session runs them. Order of risk: the live ones need the
`portal-selfservice` env (Docker `mutaba3a-test-pg`, Tesseract, and an OCR venv with zxing-cpp).
- Never run before: `portal-selfservice.signup-path.*` (six flows), `portal.account-roles.*`, `portal.you.{account-end,account-end-arabic,profile-logos,get-started-tab}`, `portal.sharing.viewer-timezone`, `portal-selfservice.operator.{accountant-approval,accountant-role,times-24h,times-24h-arabic}`, `portal-selfservice.receipts.qr-einvoice`, `portal-selfservice.statement.live-csv`, `portal-selfservice.two-factor.enrol-resume`, `portal.get-started.*`, `portal.client-statement.*`, `portal.expenses.edit-currency`.
- Edited so they still hold after MUT-787/788 and the You second screen (re-run these too): `portal-selfservice.{signup.create,signup.375,mail.mail-frame,mail.mail-directional-art,passkeys.suggest-first-sign-in}`, `portal-live.*` (they sign up through `finishSignupInPage`), and every desk spec (`client-books`, `accountant-desk`, `accountant-invite`, `vat-period`, `direction`, `share-link`: the stub is an approved accountant now).
- Not covered by a flow: VAT yearly due date 31 March (server unit tests only), "Add a business" (no such entry exists on main).

## MUT-665 — statement PDFs and live links (2026-11-29, written, not run)

Build-only session; a test session runs these first (Node 22, `--maxWorkers=3`).
- Server unit: `server/src/statements/pdf/__tests__/{model,layout}.test.ts` (fixtures in `fixtures.ts`): figures equal `buildStatement`, client in credit, logo or name as type, note only on the client layout, rtl/ltr per language, header repeated and page x of y, A4 landscape for the accountant, QR only with a live link.
- Server routes: `server/src/__tests__/routes-statements.test.ts` (PDF totals, accountant 403 on links, 422 over 3000 lines, one live link per client and currency, turn off → 410, unknown → 404, restore window and 409s, open count, noindex, IP limit); `route-security.test.ts` (`STATEMENT_LINK_OPERATIONS`); the version pins at 1.222.0-mut665.
- Portal: `src/hosted/components/ledger/__tests__/StatementDrawerPdf.test.tsx` (formats, defaults, PDF body and file name, accountant layout, 422 and failure banners, empty period, owner-only link: create, copy, confirm + turn off + Undo, follows currency, hidden on Spreadsheet, signed out CSV only); `StatementDrawer.test.tsx` and `LedgerCard.test.tsx` updated (Statement button, pick Spreadsheet); `src/hosted/pages/statement-link/__tests__/StatementLinkPage.test.tsx`; `scripts/validate_illustrations.test.mjs` (8 more glyph files).
- Release-QA: `portal.client-statement.{pdf-client,pdf-accountant,live-link}` new; `portal.client-statement.export-*` re-run (one extra step).
- Also run `server/src/issuing/pdf/__tests__` (the Kit became generic) and `test:db` (the new migration).
- **Round 2 (Basel's decisions, 2026-11-29), written, not run:**
  - `src/hosted/data/__tests__/statementFormat.test.ts`: key per person and profile, round trip, unknown value and throwing storage read nothing, `initialStatementFormat` (signed out CSV; owner/other defaults; kept format wins when offered).
  - `src/hosted/components/ledger/__tests__/useStatementMaking.test.ts` (fake timers): nothing before 400 ms, making at 400, slow at 3 s, ready holds 140 ms, ready before 400 ms animates nothing, stop and unmount clear timers.
  - `src/hosted/components/__tests__/Toast.test.tsx` › drain bar: present and `aria-hidden` with `drain`, restarts per show, absent without; held while focused then runs out only the time left; 6 s without a hold.
  - `StatementDrawerPdf.test.tsx`: opening balance alone enables Open PDF; the wait at 400 ms in an always-present status region; quick PDF shows no wait; a failure clears it; the remembered format (pick, use, reload-equivalent, other profile, non-owner, unknown value, signed out); the Undo toast's drain bar.
  - `server/src/__tests__/routes-statements.test.ts`: no movements with an opening balance prints both layouts with "Opening balance"; no movements and no opening still 200.
  - Release-QA: `portal.client-statement.{pdf-opening-only,pdf-empty-period,pdf-remember-format,pdf-making-wait,live-link-undo}`.

## Vendor bills and payables (MUT-308, 2026-11-29)

Written first (TDD), **not run yet**: the building session ran nothing; a separate session verifies.

- Pure: `server/src/bills/__tests__/vat-share.test.ts` (D9 running-total split, exact sum, never above the part), `allocate.test.ts` (full allocation, one vendor, one currency, oldest due first, every refusal), `aging.test.ts` (bucket edges at 0/1/30/31/60/61 days, per currency, payment state, days overdue).
- Store contract on memory and Postgres: `server/src/repositories/__tests__/store-contract-bills.ts` (`store-memory-bills.test.ts`, `store-prisma-bills.test.ts` under `test:db`): PARTIAL then SETTLED, posted expenses and VAT shares, spend totals, reversal, refusals write nothing and use no number, oldest-first, client request key, list order and filters, money lock, delete and receipt freeing, vendor kept, payment list, audit in the same write.
- Routes: `server/src/__tests__/routes-bills.test.ts`: NOT_A_FIRM on every route, no API key, `/v1/me` access; create/validate/edit/delete; AC1 (two parts, reversal reopens), AC3 (spend totals = payments only), D7 (posted expense PATCH/DELETE/move 409), oldest-first and the 422s, idempotent retry, ALREADY_REVERSED; AC2 aging per currency; due-by and overdue lists; D8 receipt filing.
- Updated: `route-security.test.ts` (BILL_OPERATIONS session and device only), `routes-expenses.test.ts` (`postedBy: null` in the full shape), the API version pins.

## Account roles (MUT-787, ADR-363, 2026-11-29)

Written first (TDD), **not run yet**: the building session ran nothing; a separate session verifies.

- Server `server/src/__tests__/account-roles.test.ts`: approval sets and clears `accountantAt`; neither role at first; `/v1/me` `roles`; a client-book grant holder is not an accountant; a BUSINESS profile (create, or retype from PERSONAL) sets `business` and a second one keeps the first time; a PERSONAL profile and a rename don't; clearing the approval keeps grants and `business`.
- Portal `clientBooksRules.test.ts`: `isAccountantRole`.
- Store contract `store-contract-signup.ts` (memory and Postgres): `markBusiness` keeps the first time, null for an unknown person; redeem with `privateChosenAt`; `recordSignupChoice` keeps each side's first time and private never clears business.
- Signup choice: `account-roles.test.ts` › "the signup choice" (private, business, business after private, repeat, accountant untouched, 422/401, a business profile makes the choice); `routes-signup-review.test.ts` (redeem `business: false` → `choiceMade: true`, absent → false).
- Local mode: `migrations.test.ts` 25 → 26 (`addPrivateChosenAt`; 24 → 25 is MUT-788's), `format-fingerprint.test.ts` people row (`accountantAt`, `businessAt`, `privateChosenAt`), `helpers/everyRecord.ts` fills them.
- API version pins moved to 1.225.0-mut787 (`routes-m6.test.ts`, `payments-correct.test.ts`).
- Release QA: `qa/features/portal/account-roles.yaml` (three features) and `qa/specs/portal/account-roles.spec.ts`.
- `route-security.test.ts`: `POST /v1/me/signup-choice` in SESSION_OPERATIONS and both identity lists (session and device, never an API key).

## Signup choice and paths (MUT-788, 2026-11-29)

- `src/hosted/pages/auth/__tests__/SignupPath.test.tsx`: the choice before the password (A), the business path and its full address (B), the private path's three screens and capture (C), a used signup link.
- `src/hosted/data/__tests__/getStarted.test.ts`: the `client` and `expense` steps open their drawers on the person's own business, and are inert without one. Server: `server/src/get-started/__tests__/steps.test.ts` and `routes-get-started.test.ts` (the business steps, ordered first, ticked by a real client).
- `src/hosted/pages/views/__tests__/AddClientDrawer.test.tsx`: the add-client drawer (E).
- `src/hosted/pages/auth/__tests__/SetupPage.test.tsx`: the signup block, with the choice first and the redeem defaults.
- Server: `routes-signup-review.test.ts` ("MUT-788 business role at signup") and `store-contract-signup.ts`.
- Release QA: `qa/features/portal/signup-path.yaml` (three features) and `qa/specs/portal/signup-path.spec.ts`.

## VAT period in the portal (MUT-783, 2026-11-28)

- **Rules** (`client-books/__tests__/vatPeriodRules.test.ts`): period words (Levantine months in Arabic, the year for a yearly period), the filing day, when home shows a period (a confirmed one for a month), who may say Done and who may review, the filter counts.
- **Home** (`pages/__tests__/HomeVatPeriod.test.tsx`): the open period with its day and Done inside the Waiting lane; Done once (one POST, the button gone); yearly names no day; confirmed shows quietly then goes after a month; more needed shows the note and Done again; a failed Done keeps the button; no period, switch off (404) and not-an-owner (403) draw nothing; Arabic; no money.
- **Desk** (`client-books/__tests__/DeskVatPeriod.test.tsx`): the column with period, day and state word; "VAT period" when none and nothing for an ended client; chip counts and filtering; All confirmed; no column while the switch is off; Arabic; the drawer opens on `?vat=`; Confirm posts and the row moves; Ask for more has its own pane and note (200) and Cancel sends nothing; a confirmed period offers no review; the period select posts the kind and a failed save shows a banner.
- After review: the drawer does not open from the URL while the switch is off; Confirm cannot be sent twice (the list updates at once); a Done that meets 409 re-reads and shows the truth; a filter does not outlive its chips.
- **Release-QA:** `portal.vat-period.client-done`, `.desk-confirm`, `.desk-ask-more`, `.client-result` (recorded).
- Not covered: the motions (TD-377), the phone (MUT-784).

## VAT period reminders (MUT-782, 2026-11-28)

- **Pack** (`jurisdictions/il/__tests__/vat-periods.test.ts`): defaults by business type; the latest ended period across month, year and leap edges for each kind; keys round-trip and malformed keys are refused; the filing day (none for yearly).
- **Store contract** (`repositories/__tests__/store-contract-vat-periods.ts`, Memory and Postgres): announce once even raced; transitions and their refusals; Ask for more re-arms the follow-up; `viewsOf` in one call; `sweepTargets` pages by profile id.
- **Sweep** (`vat-periods/__tests__/run.test.ts`): one ping per period, none mid-period, none for a stale one; monthly, 2-monthly, yearly (no day) and NONE; the accountant's choice beats the dealer type; unclaimed owners skipped; one digest for forty clients; follow-up once, stops at Done or Confirm, re-armed by Ask for more.
- **Routes** (`__tests__/routes-vat-periods.test.ts`): the dark flag 404s everything (the job after its token); owner-only Done and read; an accountant credential on the profile reaches nothing; accountant routes need an ACTIVE grant (stranger, owner and revoked accountant get 404); confirm is final (409); the note limit; the desk read; the job through the app.
- After review: the plan lock (402 on the period and review of a client past the free books; the desk list leaves it out), a kind change after an announcement mails nothing twice, an early scheduler still sends the follow-up, and a purged person's id is forgotten on the profile's records (Memory and Postgres).
- Not covered: the sweep honouring the plan lock (TD-376), the portal and phone screens (MUT-783, MUT-784) and release QA (the desk has no screen yet).

## Unclaimed-account sweep (MUT-767, 2026-11-27)

`routes-accountant-sweep.test.ts` (clock-injected): `reminderDayDue` rules; day-3 reminder once, the fresh link claims with the same code, one digest with counts only, a claimed customer drops out; one digest for several customers and none on a quiet day; day 59 digest says one goes within a week; day 60 removes the unpaid one (closure, audit, then the hourly purge deletes the user and the grant) and keeps and flags the paid one, idempotent on a rerun; a claimed account is never removed; job token and 404 with the flag off. Store contract: keep-code reissue, `sweepRows` paging and filters, `remindedStages`, `expireUnclaimed` refusals and effect. `routes-operator-provisioning.test.ts`: `flagged` for a paid account past 60 days.

---

## Checkout's email on an unclaimed account (TD-361, 2026-11-28)

`billing/stripe/__tests__/sync.test.ts` (TD-361 block): a completed Checkout for an account with no password and a provisioned origin clears the customer's email; a claimed or self-made account, and a Checkout that collected no email, write nothing; a failed clear is an error and the redelivery succeeds. `checkout-gateway.test.ts`: the clear sends an empty `email`. Not in a QA flow (Stripe's own page is outside the specs): checked once against the sandbox by replaying the event.

---

## Activation Checkout (MUT-766, 2026-11-27)

`routes-accountant-activation.test.ts`: payer is the customer, Stripe customer with no email, address saved, audit actor accountant with `payerUserId`; golden test (same params and Stripe call order and one expiry from both doors for the same payer, the claim sets the verified email); IDOR (another accountant, unknown id, claimed) 404 and unapproved 403; paid plans only and the address country; the limiter counts the accountant; a duplicated and a late webhook make one subscription and the desk shows `paid`; 404 with the flag off. `checkout-gateway.test.ts`: metadata search, create with no email and a per-person key, set email. Unchanged and green: billing-routes, billing-core, billing-gate-routes, routes-accountant-plan.

---

## Claim code and setup actions (MUT-765, 2026-11-27)

`routes-accountant-claim.test.ts`: check names accountant and business; mail names them and never carries the code; right code with spaces; redeem without code 422; claim sets password, verifies address, audits, closes setup actions (403 CUSTOMER_CLAIMED) and keeps the read grant; four wrong tries count down, the fifth locks even the right code; 14-day expiry; operator links need no code; recovery mails nothing for an unclaimed provisioned account; reissue kills the old link and code, replay omits the code; a fresh code unlocks; 5 reissues a day then 429 until the next UTC day; change of address (old link dead, old address told, new link claims); EMAIL_TAKEN and throwaway refusals; another accountant 404; approval withdrawn 403; the desk list with states and paging; 404 with the flag off. Store contract: reissue, change of address, refusals, wrong-try counter and `claimOf`, mail status, `customersOf`.

---

## Accountant provisioning route and operator console (MUT-764, 2026-11-27)

`routes-accountant-customers.test.ts`: 404 with the flag off, 403 unapproved and withdrawn, 401, Idempotency-Key required, 201 with rows and mail, no link or token in any response, replay without the code (one create, one mail), key reuse 422, both daily limits per UTC day with operator overrides and the defaults, existing-address answer audited and counted, throwaway refused uncounted, customer cannot sign in before claiming, the grant is read-only, OpenAPI. `routes-operator-provisioning.test.ts`: non-operator 404, step-up on writes (a password session is refused), approve/withdraw with audit rows, limit validation, today's counts, the unclaimed list with `paid`. Store contract adds the counts, the list and audited `setApproval`. Pinned in `route-security.test.ts` and `billing-gate-routes.test.ts`.

---

## Accountant provisioning store (MUT-763, 2026-11-27)

`server/src/repositories/__tests__/store-contract-accountant-provision.ts` runs on the memory store and on Postgres (`MUTABA3A_TEST_DATABASE_URL`): all rows created, `not_approved`, approval re-checked after withdrawal, `account_exists`, rollback on a duplicate digest, concurrent creates for one address, approval and limits storage. `auth/__tests__/store-guard-provision.test.ts` pins the `provision` guard class. Route, claim code and QA flows are MUT-764, 765 and 771.

---

## Coverage thresholds and the risk files (MUT-24 §C, 2026-10-16)

Measured with `npx vitest run --coverage --coverage.reportOnFailure` (v8, Node 22, TZ Asia/Jerusalem) over all 385 files under `src/`. `npm run test:coverage` fails below the floors in `vitest.config.ts`, and Web CI (`.github/workflows/web-ci.yml`) runs it on every PR and every push to main. To raise a floor, edit `COVERAGE_THRESHOLDS` after a gain. Never lower one to land a change.

| | Lines | Statements | Functions | Branches |
|---|---|---|---|---|
| Baseline (main 9866f0f) | 89.48 | 88.55 | 87.24 | 81.07 |
| After MUT-24 §C | 91.69 | 91.01 | 88.74 | 84.12 |
| Enforced floor | 91 | 91 | 88 | 84 |

Risk files (lines / branches, baseline → final), floors 100 = pure, 95 = risk:

| File | Area | Baseline | Final | Floor |
|---|---|---|---|---|
| `src/db/database.ts` | every Dexie `upgrade()` | 42.6 / 26.9 | 100 / 98.9 | 95 |
| `src/db/migration-safety.ts` | backup, validate, auto-fix | 72.9 / 61.7 | 100 / 98.3 | 95 |
| `src/db/csvImport.ts` | CSV import (MUT-60 writer) | 68.2 / 51.9 | 100 / 98.7 | 95 |
| `src/db/expenseRepository.ts` | expense money, recurring | 74.6 / 61.5 | 99.4 / 99.4 | 95 |
| `src/db/repository.ts` | payment records (MUT-18/60) | 98.9 / 92.7 | 99.3 / 95.5 | 95 |
| `src/db/aggregations.ts` | totals, owed, ageing filters | 99.4 / 92.6 | 100 / 100 | 100 |
| `src/components/clients/clientIndexRows.ts` | overdue days, owed-now order | 100 / 84.4 | 100 / 100 | 100 |
| `src/hosted/format/dates.ts` | MUT-227 `moneyDateFloor` | 100 / 83.3 | 100 / 100 | 100 |
| `src/hosted/components/incomeApiErrors.ts` | MUT-227 past/future bound | 95.1 / 83.9 | 100 / 98.2 | 95 |
| `src/hosted/components/conversionApiErrors.ts` | MUT-227 bound, conversion | 66.7 / 68.8 | 100 / 100 | 100 |
| `src/db/profileDefault.ts` | one default business | 100 / 83.3 | 100 / 100 | 100 |
| `src/lib/utils.ts`, `currencyAmounts.ts`, `paymentEntry.ts`, `incomeEntry.ts`, `fx/fxService.ts`, `dates.ts`, `attention.ts`, `pages/income/incomeRows.ts`, `clients/clientProfileRows.ts`, `expenses/recurringAttention.ts`, `ui/AmountWithConversion.tsx`, `hosted/format/DecimalAmount.tsx` | money, minor units, FX, overdue | 100 / 100 | 100 / 100 | 100 |
| `src/components/ui/CurrencySummaryPopup.tsx` (not floored) | unified ILS total | 53.0 / 44.1 | 100 / 94.9 | — |

New harness: `src/test/legacyDexie.ts` (`schemaAt(n)`, `createDatabaseAt(name, n, rows)`) builds a database as version n left it, so an upgrade test opens the current `MiniCrmDatabase` over it. Use it for every new Dexie version. `src/test/timeouts.ts` `SLOW_UNDER_COVERAGE` is the per-test timeout for a test that crosses 5 s only under instrumentation (TD-155).

Unreachable branches left uncovered on purpose: `if (table)` in migration-safety's two loops over a hand-kept list of existing tables (TD-074), and v14's `amountMinor || 0` (v18 rewrites it).

## Firm books (epic MUT-298, planned 2026-10-19)

The test plan for MUT-300..314 is `.claude/designs/firm-books-tests.md`. It covers:
- the cross-cutting contract tests: role matrix drift, the role refusal table, approval in totals, the period lock and close race, no double count, the VAT split and the compliance copy guard;
- the minimum tests for each child.

Every money rule runs on both stores (memory and `test:db`).

**MUT-300 (built 2026-10-20):**
| File | Type | Covers |
|------|------|--------|
| `server/src/repositories/__tests__/store-contract-firm.ts` (+ `store-memory-firm`, `store-prisma-firm`) | contract, both stores | request (idempotent, no version bump, audited once, concurrent requests on Postgres), enable in place / operator firm roles, refusals (owners required, not a member, personal, not business), disable keeps roles, no-op writes nothing, decline, listing order and cursor, BOOKKEEPER on later grants |
| `server/src/repositories/__tests__/migration-mut300.test.ts` | test:db | OWNER backfill, pair CHECK, not-personal CHECK, RESTRICT FK, no schema drift |
| `server/src/__tests__/routes-profiles-firm.test.ts` | routes | firm-request matrix (202, replay and new key, O3 save after request, PERSONAL_PROFILE, NOT_BUSINESS, NOT_OWNER, 404, ALREADY_FIRM, API key); `/v1/me` `firm`/`role`/`firmRequestedAt`; POST/PATCH profile carry them |
| `server/src/__tests__/routes-admin-firm.test.ts` | routes | enable/disable/decline/listing, members with roles, 401/404/409/422 |
| `server/src/scripts/__tests__/users-cli.test.ts` | CLI | `firm-requests`, `firm-enable` (owned and `--owner`), `firm-disable`, `firm-decline` |
| `src/hosted/data/__tests__/profileRules.test.ts` | unit | `'OPERATOR'` reason, `firmRequestState` incl. older servers |
| `src/hosted/components/__tests__/ProfileEditForm.firm.test.tsx`, `FirmOnBanner.test.tsx` | portal | offer → Requested with Idempotency-Key, error, visibility, Arabic; banner shown/hidden, dismissal persists, blocked storage, Arabic |
| `scripts/__tests__/firm-copy-guard.test.ts` | unit | banned compliance phrases in every `hosted.firm.*` / `hosted.profiles.firm.*` string, ar and en |
| `qa/specs/portal/profiles.spec.ts` `@portal.profiles.firm-request`, `shell.spec.ts` `@portal.shell.firm-enabled-banner` | release-QA | the two user flows, RTL |
| `src/hosted/local/__tests__/migrations.test.ts`, `format-fingerprint.test.ts` (orgs, members) | unit | local snapshot 1 → 2: firm off, nothing requested, OWNER; the input snapshot untouched; restores into a store |
| `server/src/records-file/__tests__/export.test.ts` | unit | the export writes firm off and the exporter as OWNER, even as a firm's BOOKKEEPER |
| `src/hosted/session/__tests__/local-mode.test.tsx` | portal | signed out on this device, an owned Business profile's pane has no firm request |

## Signed-in records export (MUT-325, added 2026-10-20)

| Layer | Where | Covers |
|---|---|---|
| Unit | `server/src/records-file/__tests__/codec.test.ts`, `export.test.ts` | streamed JSON equals the one-shot encoder at any page size; every field once and in order; re-homing (one person, no foreign email, no integrations or documents, firms owned, extra columns dropped); page bound |
| Route | `server/src/__tests__/routes-records-export.test.ts` | auth (member only, header required, key refused), audit, gzip, lazy posting first, paging, mid-stream abort; receipt route bytes/headers/404s/503 |
| Schema | `server/src/repositories/__tests__/prisma-records-export-columns.test.ts` | every selected column exists in the Prisma schema (no DB) |
| Postgres (`test:db`) | `store-records-export-parity.test.ts` | Prisma export reads every field and the inbox exactly as the memory store does; key cursors over 2-row pages; receipt lookup |
| Parity (AC1) | `src/hosted/local/__tests__/hosted-export-parity.test.ts` | hosted export → local restore: every portal read equal field for field (personal + Malafat-fed firm), inbox rows, receipt bytes; documented re-homing differences |
| Scale (AC2) | `hosted-export-large.test.ts` | 10k entries + 200 receipts through the real routes; progress to 200/200; cancel partway |
| Component | `HostedYourDataDrawer.test.tsx`, `local-mode.test.tsx` | menu/URL, checklist, progress, cancel, missing files, too-new reload, Arabic RTL; Restore confirm names an account export |
| Release-QA | `qa/specs/portal/your-data.spec.ts` | `portal.your-data.download-signed-in`, `portal.your-data.download-cancel` |

## Correcting money (MUT-453, added 2026-10-26)
- Server `src/__tests__/owner-corrections.test.ts` (20; owner-only, allocation guard, credit date bounds and summaries-after-correction added at qa-reconcile): session + device reverse/credit on an owned profile, co-owner on a partner's payment, idempotent replay + ALREADY_REVERSED, REASON_RESERVED, Malafat-fed 403 before lookup, disconnected Malafat firm → 404 on its own rows (D5) while the key still reverses (API_KEY audit), CREDIT_EXCEEDS_OUTSTANDING / RECEIVABLE_NOT_OPEN / Cancel settles, `/v1/me` access ⇔ allowed (D1), Undo truth by audit actor (D6).
- Store contract `store-contract-entries.ts`: a reversed settle payment no longer settles its Owed (D3; Postgres on CI via test:db). `routes-entries.test.ts`: `credited` / `reversalReason` in the feed. `billing-gate-routes.test.ts`: both writes 402 when lapsed. `route-security.test.ts`: both routes accept sessions.
- Portal: `incomeAffordances.test.ts` (corrections), `incomeApiErrors.test.ts` (`mapCorrectionError`), `RedateDrawer.test.tsx` (reverse, reduce, cancel, over-the-limit refused before sending, server's new maximum, Back, history lines, Malafat).
- Release-QA (web): `qa/features/portal/income.yaml` + `qa/specs/portal/income.spec.ts` — `reverse-payment`, `credit-owed`, `credit-over-outstanding`, `cancel-owed`, `correct-malafat-readonly`.

## Operator console (epic MUT-458, added 2026-10-27)

MUT-459 (server):
- `server/src/__tests__/routes-operator.test.ts` covers the following, through the real app, soft-authenticator passkeys and the memory store:
  - **Mark:** needs a passkey; refused for pending and unknown accounts; audited; revoking works on the next request.
  - **Gate:** 404 for a signed-in non-operator and 401 when signed out, on every route; a lapsed operator is let in; cross-site requests get 403.
  - **Passkey-only step-up:** a password sign-in never passes; the 10-minute window; a step-up never moves `credentialsVerifiedAt`; a stranger's passkey, a sign-in challenge or a reused challenge is refused.
  - **Parity with `/admin`:** list, approve, decline (409 ALREADY_DECIDED) and resend; `decidedBy operator:<id>`; audit `actorId`.
- `store-contract-operator.ts` (memory + Prisma): `setOperator` changes once and audits once; `markStepUp` only on a live session; the `step_up` challenge is bound to its person.
- `users-cli.test.ts`: `operator-grant` / `operator-revoke`.
- Regression proof: `routes-signup-review.test.ts` is unchanged and green.
- QA (release-qa): no user-visible surface yet. MUT-460's `portal-selfservice/operator.yaml` specs cover it end to end.

MUT-460 (portal + digest link):
- `src/hosted/operator/__tests__/stepUp.test.ts` (12): freshness margin; the step-up's outcomes (ok, cancelled, refused by the platform or the server, no passkey, failed); fresh acts with no prompt; stale steps up first and reports the window; a failed step-up never runs the action; a 403 on a direct action asks without prompting; a second 403 is refused.
- `src/hosted/data/__tests__/signupReviews.test.ts` (7): reason chips and tones, domain age, unknown codes raw, classification fallback; waiting units and the day mark; which mail outcomes went out.
- `src/hosted/pages/operator/__tests__/OperatorSignupsPage.test.tsx` (21): non-operator redirect and no list read; the You row for operators only; `/operator` → Signups; rows oldest first with chips, wait and the 1-day chip; empty and loading states; Arabic RTL with Western digits; approve/decline confirms, Escape and focus return, toast, focus to the next row or heading; already decided; NOT_EMPTY; mail-failed approve (Send again) and decline (no resend); stale "with passkey" one-tap step-up, the remembered step-up, cancel, refused, no passkey (link), and the 403 "Confirm with passkey" fallback.
- `SignInPasskey.test.tsx`: passkey first for `?next=/operator…`, password first elsewhere.
- Server `review-digest.test.ts`: the link with `PORTAL_ORIGIN`, none without; `templates.test.ts` renders the button.
- Release-QA: `qa/features/portal-selfservice/operator.yaml` + `qa/specs/portal-selfservice/operator.spec.ts`.

MUT-461 (accounts, server + portal):
- `server/src/__tests__/routes-operator-accounts.test.ts` (16): exact normalised search, no match 200 `{account:null}`, 422 without an email; the account view (status, last sign-in, passkeys, flags, live devices, agents, profiles with billing, no credential or link in it); an operator shown as one; 404 `ACCOUNT_NOT_FOUND`; every action needs a passkey step-up; disable ends sessions, blocks sign-in, says how many, audited with the operator, idempotent, enable audited; pending signup 409; sign out everywhere ends live sessions, the password still works, `user.sessions_revoked` audited; the setup link once, valid, audited, never in the view; lock signs out and stops the password; disabled 409; unknown 404 on every action; E10 `OWN_ACCOUNT` on all four, acting on another operator is fine; parity with `/admin` answers and audit trails row for row.
- The gate sweeps in `routes-operator.test.ts` pick the new routes up from `OPERATOR_ORGANIZATION_INDEPENDENT_ROUTES` (404 non-operator, 401 signed out, 404 device session); `route-security.test.ts` pins them session-only.
- `store-contract-operator.ts` (memory + Prisma): `countLiveForUser` counts only unrevoked, unexpired sessions of that person.
- Regression proof: `routes-users.test.ts` and the other admin-route suites are unchanged and green.
- `src/hosted/pages/operator/__tests__/OperatorAccountPage.test.tsx` (18): search keeps `?email=` and opens the match; no match with the address; non-operator → Home with no read; the page's header, Access rows with counts, profiles with billing; disabled → only Enable; pending → link to Signups; not found; skeleton; own account inert; Arabic RTL; confirm text, Cancel/Escape focus return; fresh disable with toast and Enable; stale "with passkey" one tap; enable; a 409 explained in the row; the reset link with lock (body `{lock:true, validHours:24}`), not in the cache, URL or text; without lock; gone after leaving.
- `InPlaceConfirm.test.tsx` (+2): rich message, slot, primary, row look, label kept; `cancelWhileBusy={false}`.
- Release-QA: `portal-selfservice.operator` `account-find`, `account-revoke-sessions`, `account-disable-enable`, `account-setup-link`.

MUT-462 (billing grants, feature flags, firm requests, server + portal):
- `server/src/__tests__/routes-operator-billing-firms.test.ts` (20): grant with reason and expiry, listed, `grantedBy operator:<id>`, the profile's billing becomes OPERATOR, audited with the operator; revoke kept with `revokedAt`, twice changes nothing; another person's grant 404; past expiry 422, unknown account 404 `ACCOUNT_NOT_FOUND`; flags on/off idempotent, audited, `availableFeatures`; unknown flag 422, pending signup 409; firm requests listed oldest first with `stepUpUntil`; detail with members; 404 `FIRM_REQUEST_NOT_FOUND` on read, enable, decline; enable an operator firm with owners (others BOOKKEEPER), 422 without owners, 409 `NOT_A_MEMBER`; owned profile enabled in place; decline audited; every write needs the step-up; non-operator 404 / signed out 401; `OWN_ACCOUNT` on grants and flags; a lapsed operator still acts; parity with `/admin` answers and audit rows for grants, flags, firm enable and decline.
- The gate sweeps in `routes-operator.test.ts` and `route-security.test.ts` pick up the nine new routes; `billing-gate-routes` checks each is in `PERSON_LEVEL_GATE` ('open').
- Regression proof: `billing-routes`, `user-features`, `routes-admin-firm` and `routes-profiles-firm` are unchanged and green.
- `src/hosted/operator/__tests__/grants.test.ts` (6): a grant's state (active, ended, revoked); the expiry a day sends (end of the local day), none for empty, null for a day that doesn't exist; 30/90-day presets; only a day after today.
- `OperatorAccountPage.test.tsx` (+10): Billing after Access and before Features and Profiles; grant rows with where each stands, Revoke only on an active one; the drawer at `?grant=new` sends tier, reason and expiry, toasts and lists it; reason and future-day validation, no end sends no expiry; stale "Grant with passkey" on one tap; revoke confirm, Cancel, revoke; own account inert, no drawer; a flag on at once; off confirms first; a 409 explained, the switch stays off; Arabic labels.
- `OperatorFirmsPage.test.tsx` (9): list oldest first with asker, age and kind, "Firms · 2"; empty state; operator firm owners (requester ticked, disabled member inert with reason), body `ownerUserIds`; none ticked refused; owned profile keeps its owners, sends `[]`; stale "Enable with passkey"; a 404 leaves the list; decline confirm, Cancel focus, decline; Arabic RTL.
- Release-QA: `portal-selfservice.operator` `billing-grant-revoke`, `feature-grant-revoke`, `firm-request-enable`, `firm-request-decline` (Arabic, 375 px).

## MUT-487 + MUT-511 — the project move and the new project's sizing (ADR-232, ADR-233)

| Level | File | What it proves |
|---|---|---|
| Script | `server/src/scripts/__tests__/project-move.test.ts` | T1–T9: the five generated secrets move into the new state only and the new plan must keep them; no secret value in output or argv; images copied by tag, never over one, a missing tag stops; a live or unlabelled target refused; copy refuses an open or still-written source; a count, checksum or object mismatch stops with the source closed; freeze/secrets/secret-values are safe re-runs; open verifies first; forward only legacy → live; the rollback needs `--rollback` and only reaches the forwarder |
| Unit | `server/src/__tests__/forwarder.test.ts` | T10/T11: method, path, body, headers and status relayed unchanged; no redirect followed; the caller's IP and the token set (a forged one overwritten); Worker requests unchanged; own health check; 502 when unreachable; env validation |
| Unit | `server/src/auth/__tests__/front-door.test.ts`, `server/src/__tests__/legacy-redirect.test.ts` | R5/D9: a relayed throttle key is the caller's IP; the forwarder token never passes `isViaFrontDoor`; a relayed legacy page visit still goes through the carry-over |
| Script | `server/src/scripts/__tests__/release-guard.test.ts` | T15: `guard_project_release` (config project, the old one only with `LEGACY_STACK=1`, a third refused); `guard_ingress_release`; deploy.sh checks the project before a rollback and init, keeps `.terraform-<project>`, reads `legacy.tfvars` with `LEGACY_STACK=1` |
| Terraform | `server/infrastructure/terraform/tests/project_move.tftest.hcl` | T12–T14: `scheduler_paused`, `api_public`, `live_label`, the forwarder token, `legacy_forwarder` (no DB, only its env, own SA, jobs paused, preconditions); MUT-511 sizing and connection budget, min 0, registry cleanup, budget |
| Terraform | `tests/monitoring.tftest.hcl`, `tests/database_pool.tftest.hcl`, `frontdoor/tests/frontdoor.tftest.hcl` | CPU 80% and memory 90% alerts; backups stay in the stack's own region, var.region (moved from cmek.tftest; MUT-523: no longer pinned to me-west1); the Worker follows `legacy.portalUpstream` |
| Manual | DEPLOYMENT.md §6d C2/C3, pilot runbook §10 | the rehearsal, the cutover, the downtime, the IAM policy, MUT-511 AC2/AC3 timings (Basel, real GCP) |

**MUT-523 (2026-10-30): two regions, one owner account, a GBP budget.** `mtb3a-production` in europe-west1, `malafat-production` in me-west1 (config/gcp.json).

| Level | File | What it proves |
|---|---|---|
| Script | `server/src/scripts/__tests__/project-move.test.ts` | AC1: the fake gcloud refuses any Cloud Run, Scheduler or SQL call in the wrong region for its project, and registries and connection names carry each project's region, so every existing step (both directions) runs region-checked; plus the rollback's freeze and image copy, forward's two describes, `--from-region`/`--to-region` restating only, a tfvars region mismatch refused before any call, a project with no region refused |
| Script | `server/src/scripts/__tests__/legacy-stack.test.ts` | AC2: `gcp_region_of`; legacy.tfvars gets `region = "me-west1"`; deploy.sh to the old project while pending targets me-west1, to the new one after the cutover europe-west1; a wrong GCP_REGION or tfvars region refused; the identity line |
| Script | `server/src/scripts/__tests__/release-guard.test.ts` | `guard_region_release`: both projects in their regions, mismatches either way, a tfvars without `region`, a config without one; deploy.sh calls it before a rollback and init |
| Script | `server/src/scripts/__tests__/gcp-identity.test.ts` | GCP_ACCOUNT → CLOUDSDK_CORE_ACCOUNT, GCP_ADC_FILE → GOOGLE_APPLICATION_CREDENTIALS (exported to children, `~/` expanded); neither = the machine's defaults, no calls; one without the other refused; a missing file refused; the file's account read through tokeninfo with the token never on argv; preflight's mismatch message; deploy.sh, project-move.sh and restore-drill.sh call it before their first gcloud |
| Script | `server/src/scripts/__tests__/infra-region.test.ts` | AC3: no `.tf` in either stack names a GCP region; `var.region` has no default in either; the tfvars examples (europe-west1, `01E433-999491-75ECBD`, 25, GBP; legacy me-west1) |
| Script | `scripts/__tests__/makefile-gcp.test.ts` | the Makefile's GCP_REGION per project, an explicit one passed on, the identity mapping, nothing set without deploy.env's pair |
| Unit | `scripts/__tests__/hosts.test.ts` | run.app hosts in any region (`-zf`, `-ew`, `<n>.<region>.run.app`) as legacy.portal and portalUpstream |
| Terraform | `tests/project_move.tftest.hcl` | AC3: £25 GBP on `01E433-…`; the currency and amount follow the variables; a budget without its currency refused; every location (SQL, backups, Cloud Run, registry, bucket, jobs, secret replicas) follows var.region; the old stack stays in me-west1 |
| Terraform | `frontdoor/tests/frontdoor.tftest.hcl` | the Worker forwards to a run.app host in another region; the token secret's replica is var.region |
| Manual | DEPLOYMENT.md §6d C0, C2 | AC4: C0 runs with `--account=` and a throwaway `CLOUDSDK_CONFIG`, no machine-wide change; AC5: the cross-region restore (me-west1 → europe-west1) in the rehearsal, its time in pilot runbook §10 (Basel, real GCP) |

**MUT-1119 (2026-12-04, ADR-433): the Tel Aviv stack and the legacy list.** Offline, no credentials (providers mocked).

| Kind | File | What |
|---|---|---|
| Terraform | `tests/region_me_west1.tftest.hcl` | With `production-il.tfvars.example`'s values and every switch that adds a located resource: the database and `backup_configuration.location`, every bucket, every secret's one replica, every Scheduler job, the API/OCR/scanner services and bindings, the OCR subnet, the Cloud Tasks queue, Artifact Registry, the auth-log bucket and the KMS key ring are all me-west1; the only other location is receipt AI's Vertex `eu`; a new HSM signing key with no signer env; closed and paused |
| Terraform | `frontdoor/tests/frontdoor.tftest.hcl` | The Worker proxies to the me-west1 service (`-zf`, another hash than the old forwarder's); the token secret in `mtb3a-production-il`, replica me-west1 |
| Script | `server/src/scripts/__tests__/legacy-stack.test.ts` | `gcp_stacks` (list, MUT-487 keys read as the forwarder, refuses a role or project named twice), `gcp_role_of`, `gcp_legacy_of`, `gcp_region_of` per entry; while pending the source is the previous project (`PREVIOUS_STACK=1`); `resolve_stack_flags`; `previous.tfvars` made from `production.tfvars`; deploy.sh pending → previous in europe-west1, done → `mtb3a-production-il` in me-west1 |
| Script | `server/src/scripts/__tests__/release-guard.test.ts` | Two legacy entries: each flag reaches its own project only, neither the live one, both refused; each entry's region; the repo's config is the list |
| Script | `server/src/scripts/__tests__/project-move.test.ts`, `restore-drill.test.ts` | `previous.tfvars` and its region per entry; no move between two old projects; the previous project keeps its own forwarder token and `forward` from it is refused (MUT-1212); drills need `PREVIOUS_STACK=1` once done |
| Script | `server/src/scripts/__tests__/infra-region.test.ts` | The example and the tftest carry the same values; no Cloud Run domain mapping; no `google_vertex_ai_*` resource (no request-response logging); `ai_location = "eu"` cites ADR-433 |
| Unit | `scripts/__tests__/makefile-gcp.test.ts`, `hosts.test.ts` | make: each entry's region, pending → `PREVIOUS_STACK=1`, either flag turns the default off; two `-zf` hosts kept apart |

**MUT-1212 (2026-12-04, ADR-433): the me-west1 move's tooling.** Offline: every CLI faked, providers mocked.

| Kind | File | What |
|---|---|---|
| Script | `server/src/scripts/__tests__/project-move-il.test.ts` | `mtb3a-production` → `mtb3a-production-il` and back, each call in its project's region: pre-check read-only with the counts table (AC3); `secrets` carries 8 generated secrets + the previous project's `forwarder_token[0]`, stops on a replaced seal key (AC2); rehearse: cross-region restore, both object buckets, carried keys compared by digest (AC5); verify stops on a differing pepper or a missing object; freeze stamps and open records the window (AC8); open refuses to switch signing off; `signing` writes the interim cert for the me-west1 HSM key, refuses a disabled key and the rollback direction (AC4); `auth-log` archives 365 days; `forward` from the previous project (full stack, `previous_stack`) and the forwarder project's repoint, both refused on differing tokens; `malafat-url` no-op / set through a pipe (AC6); rollback freeze, copy `--rollback`, open `--rollback` |
| Script | `server/src/scripts/__tests__/project-move.test.ts`, `legacy-stack.test.ts` | MUT-487's pair with the 8 secrets; `previous.tfvars` gets `previous_stack = true` |
| Script | `server/src/scripts/__tests__/move-config.test.ts` | `move-config.sh` c0 / c3 (+ hosts `portalUpstream`) / rollback / cleanup, refusing the wrong stage; where releases go at each stage (AC6, AC8) |
| Unit | `server/src/scripts/__tests__/move-notice.test.ts`, `src/email/__tests__/templates*.test.ts` | The move email: dry run by default, refuses unapproved words and a send without `--yes`, one key per person, stops at the day's cap; the draft in ar/en/he (AC7) |
| Unit | `server/src/scripts/__tests__/signing-check.test.ts` | `signing:check`: a signed PDF intact with its signer; a changed or unsigned one not (AC4) |
| Terraform | `tests/project_move.tftest.hcl`, `tests/region_me_west1.tftest.hcl` | `previous_stack` + `legacy_forwarder`: forwarder entrypoint, own account, the generated token and the database kept; both old roles refused; the auth-log archive bucket in me-west1 |
| Manual | DEPLOYMENT.md §6i C2–C5 | Basel, real GCP: rehearsal timing, cutover, evidence (not run by the build) |

## Current Test Coverage

### MTB3A name (MUT-402, added 2026-10-23)
| File | Type | Covers |
|------|------|--------|
| `src/components/brand/__tests__/Logotype.test.tsx` | Unit (jsdom + postcss) | Logotype is one image named MTB3A (`lang="en"`); BrandName per language; the mask names the pinned file; `currentColor`; the pinned box; H never on `:root`; no undefined custom property; 0.60 H gap; the Arabic name's own type; the separator's 3px floor; forced colours per context (CanvasText / LinkText / VisitedText) and the square mark ring; whole-lockup print ink; the `hosted.html` preload names the same file in CORS mode; the retired lockup CSS and the 480px `.wordmark-other` rule |
| `src/components/brand/__tests__/Wordmark.test.tsx` | Unit | `--wordmark-mark` is the markSize in px, default 30; no lockup in source under 30px; no stylesheet sets `--wordmark-mark` |
| `src/styles/__tests__/brand.test.ts` › drift | Unit (node) | `--m-wordmark-*` equal the JSON both ways; the print ink is the light ink in both themes; the aspect equals the SVG viewBox |
| `src/lib/i18n/__tests__/brandName.test.ts` | Unit (node) | No English leaf says Mutaba3a, no Arabic leaf has Latin (privacy exempt); both HTML titles are متابعة; `client_name` is MTB3A; the guard catches its fixtures |
| `src/pages/landing/__tests__/LandingHeader.test.tsx`, `src/hosted/components/__tests__/Brand.test.tsx` | Unit | The link's name follows `dir`; the phone pieces are marked; the portal's 40/32px marks; `PortalTitle` follows the switch |
| Server route tests (`routes-m*`, `routes-sessions`, `routes-account-setup`) | Unit | `1.52.1-mut402`, "MTB3A Financial API", the three CROSS_SITE_REQUEST messages |
| `backupDownload`, `ImportExportModals`, `ImportDataPage`, `migration-safety-paths`, `HostedYourDataDrawer`, `local-mode` | Unit | Downloads are `mtb3a-…`; old `mutaba3a-…` files still restore (`dataFiles`, `YourDataSection`, `recordsArchive`) |
| `qa/specs/web/brand.spec.ts` › `@web.brand.mtb3a-name` | E2E (Chromium) | The landing lockup in both directions at 1280, 360 and 320px, painted in the link's colour; forced colours one colour with a ring; the download page's title |
| `qa/specs/portal/shell.spec.ts` › `@portal.shell.mtb3a-name` | E2E (Chromium) | Sign-in at 40px, one logotype fetch on a cold load, forced colours, Arabic text and tab title, the 32px sidebar |

Baseline on main (2026-10-23, preview builds): `web.landing.375`, `web.brand.contrast-landing` (`.hosted-notice` links), the `/hosted` landing specs and `portal.signin.boot-slow-session` fail on main too; this branch fixes `web.landing.title`.

### MTB3A logotype (MUT-401, added 2026-10-23)
| File | Type | Covers |
|------|------|--------|
| `src/styles/__tests__/wordmark.test.ts` › pathPoints | Unit (node) | Absolute and relative M/L/H/V/Z, end points vs. the control-point hull, S/T reflection, implicit lines after a move, upper-case exponents; throws on a leading number, an unknown command, a number after Z, a truncated command and arcs |
| `src/styles/__tests__/wordmark.test.ts` › wordmark.svg | Unit (node, jsdom) | One file with a viewBox and no dark variant (eng D7); elements and attributes from an allowlist only (eng D4); `<metadata>` holds only the C2PA manifest as base64 text; every path has one opaque fill; the outline touches all four viewBox edges within 1% and no end or control point leaves it (eng D8); no copy of its bytes, and no SVG named wordmark or MTB3A, under docs/brand, public or src/hosted/public (eng D3) |
| `src/styles/__tests__/wordmark.test.ts` › feature graphic | Unit (node) | `store/feature-graphic-en-1024x500.png` is 1024 × 500, 8-bit RGB (colour type 2), no tRNS chunk |
| `src/styles/__tests__/wordmark.test.ts` › the checks fail on what they guard against | Unit (node, jsdom fixtures) | Allowlist rejects `<constructor>`/`<toString>` (Object.prototype names), a nested svg, `<set>`, a path in another namespace, metadata outside the root, a manifest outside metadata; metadata rejects loose text, CDATA and non-base64; the PNG check rejects RGBA, 16-bit, grey and palette; the copy scan reports symlinks, dangling ones included. S/T reflect only C/S and Q/T controls; unreadable characters in path data throw |
| `src/styles/__tests__/wordmark.test.ts` › pins | Unit (node) | `brand.sha256.json` lists exactly the mark, nine web icons and the logotype, and each matches (eng D5, D9) |

Checked by mutation on 2026-10-23:
- a padded viewBox with a `style` attribute failed the viewBox, attribute, frame and pin tests;
- a path with no fill failed the fill and pin tests;
- a control point at y = −50 plus a `<set>` element failed the frame, allowlist and pin tests;
- a renamed copy in `public/` failed the one-copy test;
- the RGBA feature graphic failed the alpha test.

No release-QA spec: nothing renders the file until MUT-402, whose spec covers the landing header and portal.

### Landing header and motion (MUT-77, added 2026-10-14)
| File | Type | Covers |
|------|------|--------|
| `src/hooks/__tests__/useLatestRelease.test.ts` | Unit (hook) | R6 contract: cache hit → no fetch; concurrent mounts → one fetch; shared failure → error to both, then the next call retries; `useCheckForUpdates` still fetches after a settle; a stalled call times out at 10s and the next call asks again; a failed cache write keeps the release |
| `src/hooks/__tests__/useInView.test.ts` | Unit (hook) | null until the first report or without IntersectionObserver; in/out; options passed through; once → disconnect and stay true; disconnect on unmount |
| `src/hooks/__tests__/useDocumentTitle.test.ts` | Unit (hook) | Sets and follows the title |
| `src/components/brand/__tests__/Wordmark.test.tsx` | Component | Name + decorative mark at size; caller classes |
| `src/pages/landing/__tests__/LandingHeader.test.tsx` | Component | Wordmark link to `#top` (full + phone names); switch named in EN/AR with its letters; switches language; `data-visible` contract; same href as the hero for mac/windows/iPhone; short label + full accessible name, AR too; shown by default; scroll-edge fade from the sentinel |
| `src/pages/landing/__tests__/LandingPage.test.tsx` › header button, title | Integration | Hidden while unknown, shown only when the hero button is out of view, hidden again; hidden without IntersectionObserver; title EN → AR |
| `src/pages/landing/__tests__/ChapterSection.test.tsx` | Component | Below the fold → pending → done once; never pending in view, under reduced motion, or without IntersectionObserver; `extra` renders in the copy column after the body, nothing by default (MUT-173) |
| `src/pages/landing/__tests__/landingCss.test.ts` | Unit (node, CSS) | No `transition: all` (landing + theme); no `[data-theme` in landing CSS; press tokens on 6 buttons (incl. `a.landing-phone-store`), no literal scale; the store link keeps its colour and no underline on hover; text links dim (incl. `.landing-phone-hint a`, `.landing-band-link`); the band link's focus ring is `2px solid currentColor`; sticky 85% frost with the -webkit- prefix; solid under reduced transparency and `@supports not`; hidden button uses visibility; AR tracking 0; reveal uses `--stagger-rise`, zeroed under reduced motion |
| `src/content/__tests__/download-config.test.ts` | Unit | `storeLinkUrl`: https listing of an available app → URL; unset → null; unavailable with a URL → null; placeholders (`TBD`, `#`, http, bare host, empty) → null (MUT-173) |
| `src/lib/i18n/__tests__/core.test.tsx` › defaultLanguage (MUT-202) | Component | The default beats an `en-US` system and stores nothing; a marked stored `en` wins; a detected (unmarked) `en` does not; an invalid value is ignored; the switch stores the language and the mark; storage that throws still renders; the app's two "as before" cases unchanged |
| `src/pages/landing/__tests__/LandingProviders.test.tsx` | Component | `LANDING_DEFAULT_LANGUAGE` is `ar`; an `en-US` browser with nothing stored gets `ar`/`rtl` and no stored key; a stored `en` wins (MUT-202) |
| `src/content/__tests__/malafatLinks.test.ts` | Unit | Landing link to the localized home with the landing tags; MUT-189's in-app contract (contact page, topic first); exactly five query keys (MUT-174) |
| `src/pages/landing/__tests__/LandingPage.test.tsx` › Malafat (MUT-174) | Integration | Nine parts with `malafat` after `phone`; title, one link from `malafatUrl` (new tab, noopener); capture claim names the hosted account and the phone app; AR; shared banned claims (automatic/sync/reports/price/MUT-25/inside) EN+AR |
| `src/pages/landing/__tests__/LandingPage.test.tsx` › phone and portal (MUT-173) | Integration | Eight parts with `phone` after `get-it`; title/body/one `/hosted` link; store link only when a `url` is set (new tab, noopener); an available app with no `url` is named with "with your hosted account" and no link (icons `aria-hidden`); a placeholder or an unavailable app's URL never links; "coming soon" while unavailable, gone once available with a url; AR; honesty (no reports/analytics/price words, mock stripped first) |
| `PrivacyPolicyPage.test.tsx` | Component | Tab title EN/AR |
| `src/pages/download/__tests__/DownloadPage.test.tsx` | Component | Renders under `LandingProviders` with no app mocks (only the GitHub release is stubbed); landing chrome (skip link, bar home to `/`, `main#main-content`, footer); no `.topbar`; AR/RTL with no raw keys; tab title EN/AR |
| `src/pages/download/__tests__/downloadCss.test.ts` | Unit (node, CSS) | One top-level `.download-title` rule |
| `qa/specs/web/landing.spec.ts` | E2E (Playwright, preview build) | `@web.landing.header-cta`, `.transparency` (CDP), `.press` (buttons scale, FAQ dims, + reduced motion), `.hover-light` (contrast + colour held), `.375` at 375/320 EN/AR (no overlap, wordmark not clipped, fits, 44px target, `#get-it` jump lands below the bar), `.title`, `.reveal` (+ reduced motion), `.privacy-bar` (no button, no GitHub call, home link), `.download` (renders: h1, a platform button, bar home to `/` with no button, footer, no `.topbar`, no page errors; red on a main build), `.phone` EN/AR (MUT-173: chapter after Get it with laptop, phone and caption visible, also at 375 with `dir` asserted; at 1024 no amount under the phone frame; each platform's state from `MOBILE_APP_LINKS`, a store link pressing and keeping its colour when one exists; the underlined hint link opens `/hosted`), `.arabic-default` (MUT-202: in an `en-US` browser, `/`, `/hosted`, `/privacy`, `/download` are `ar`/`rtl` with nothing stored, `/app` stays `en` and stores it, the landing stays Arabic over that detected `en`, EN sticks after a reload; `.download`, `.hosted`, `.hosted-slash` now set English first), `.malafat` EN/AR (MUT-174: href from `malafatUrl`, ≥4.5:1 on the ink band, colour kept on hover and keyboard ring in its own colour in light and dark, 375 fit, axe) |
| `qa/specs/web/brand.spec.ts` › contrast-landing | E2E | Axe light/dark also with the bar and its button over a chapter |
| Manual (TD-121) | — | Safari with Reduce Transparency |

### Classed-link hover (TD-122, added 2026-10-14)
| File | Type | Covers |
|------|------|--------|
| `src/styles/__tests__/brand.test.ts` › tokens | Unit (node, CSS) | No stylesheet in `src/` has a bare `a:hover`; `theme.css` and `index.css` each have exactly `a:not([class]):hover` |
| `src/styles/__tests__/brand.test.ts` › classed text links | Unit (node, CSS) | Each audited text link's `:hover` declares a `var(--…)` colour and `text-decoration: underline` (8 classes, portal `.hp-back` included) |
| `qa/specs/web/link-hover.spec.ts` (`@web.brand.link-hover`) | E2E (Playwright, preview build), light + dark | Controls keep their label colour with no underline: hero button, Get it card, sidebar mark, Needs attention client link, About `.btn-secondary`, and `.btn-ghost` (goes to its own `--text`). Text links underline: hero alt, privacy back, Clients name, breadcrumb. An injected unclassed link still takes `--link-hover` and an underline. On /download (since the crash fix): the platform button keeps its colours and the back link underlines |

### Edit a payment from the ledger (MUT-169, added 2026-10-14)
| File | Type | Covers |
|------|------|--------|
| `src/components/drawers/__tests__/PartialPaymentDrawer.test.tsx` › edit intent | Component | One payment opens on its edit (date focused, local-day prefill of a UTC instant); Update closes; Cancel closes; future date refused; several → picker, pencil edits, Update returns to the list with the intent; none → empty state; loading → nothing; failed read → notice + Retry |
| `src/lib/__tests__/stores.test.ts` › intent | Unit | Intent travels with open, kept for the same entry's record edit, dropped for another entry, cleared on close |
| `src/pages/income/__tests__/incomeRows.test.ts`, `IncomePage.test.tsx` › Edit Payment | Unit + Component | `canEditPayment` on paid/part-paid only; the row menu opens the drawer with the intent on paid and part-paid rows, not unpaid |
| `src/components/__tests__/IncomeDrawer.test.tsx` › Edit payment | Component (Dexie) | "Last payment {date}" + Edit Payment up front; hand-over closes the income drawer and opens the payment drawer with the intent; disabled with the hint while dirty; absent on new/unpaid entries; status hint copy |
| `src/lib/__tests__/dates.test.ts` › paymentLocalDay, `utils.test.ts` › formatPaymentDate | Unit | Local day of a UTC instant (Jerusalem, New York); date-only passthrough; date-only shown on its own day west of UTC |
| `src/pages/clients/__tests__/ClientDetailPage.test.tsx` | Component | Client Payments row on its own day west of UTC |
| `src/db/__tests__/paymentRecords.test.ts` › update | Integration (Dexie) | Moving a payment's date re-dates a fully paid entry (stays paid, same received); a part-paid entry stays part-paid |
| `qa/specs/web/record-payment.spec.ts` | E2E (release-qa) | `@web.record-payment.edit-payment-date` (row menu → date focused → Enter updates, never a second payment) and `-rtl` |

### Compact date width (MUT-250, added 2026-10-19)
| File | Type | Covers |
|------|------|--------|
| `src/components/ui/__tests__/CompactDate.test.tsx` (new) | Component | `dd/mm/yyyy` inside `.num` (the tabular figure face) |
| `src/pages/income/__tests__/IncomePage.test.tsx` › compact date | Component | Every compact row's date cell holds a `.num` `dd/mm/yyyy` |
| QA `@web.brand.date-width` (new) | Browser (Playwright, mocked clock) | Income at 375px in Arabic is one width on 11/11, 08/08 and 01/10 |
| QA `@web.brand.layout` | Browser | `Income@375` / `Income drawer@375` caps re-measured to 735px; all 8 cells pass |

**Run (2026-10-19, preview build, Node 22):** a throwaway probe measured 9 dates across the year: 735px on each (it was 718–736px before). Brand, Expenses, Conversions and Income specs: 39/39.

### Plural counts (MUT-179, added 2026-10-19)
| File | Type | Covers |
|------|------|--------|
| `src/lib/i18n/__tests__/pluralCountKeys.test.ts` (new) | Unit | All 18 counted strings are plural objects (en one/other, ar six forms, `{count}` in every numeric form, `{total}`/`{version}` kept); the 14 retired Singular/Plural/One keys are gone; `orphanedRecords.groups` stays; `tp` gives "1 project", "Due in 1d", "متأخر 3 أيام", "متأخر 11 يومًا", "الأقدم 227 يومًا", and words 1 and 2 in Arabic |
| `src/components/home/__tests__/HomeAttentionRow.plurals.test.tsx` (new) | Component (real dictionaries) | "Due in 1d" in EN; 3 and 11 days overdue in the AR few/many forms |
| `src/pages/landing/__tests__/landingMockPlurals.test.tsx` (new) | Component (real dictionaries) | AR Clients mock 3/227/158 days and profile badge 34 days in their forms; no "{n} يوم" past 2; EN stays "oldest 3d" |
| `src/components/expenses/__tests__/RecurringAttentionList.test.tsx` › MUT-179 | Component | AR lateness −3, −11, +3 in few/many forms (/expenses) |
| `src/components/ui/__tests__/RecurringOccurrenceCard.test.tsx` (new, qa-reconcile) | Component (real dictionaries) | Due/overdue in EN one form and AR few/many/two; these branches are unreachable from the ledger today (it passes only projected occurrences) |
| `src/pages/projects/__tests__/ProjectsPage.searchEmpty.test.tsx` › summary strip | Component (real dictionaries) | One project reads "1 project" |
| `YourDataSection`, `OrphanedRecordsBanner`, `OrphanedRecordsDrawer`, `ClientsPage`, `ClientDetailPage`, `ProjectDetailPage`, `IncomePage` tests | Updated | Pick the CLDR form via `pluralKey` instead of the Singular/Plural keys; the "label: {count}" Arabic workaround test now asserts few ≠ many; i18n mocks also mock `plural` |
| QA `@web.home.attention-day-plurals`, `@web.clients.count-plurals`, `@web.landing.arabic-day-counts` | Browser (Playwright) | EN and AR on Home, Clients and the landing page with real day counts |
| QA `@web.businesses.shared-client`, `@web.data.older-backup` | Updated | They asserted the old wording ("D1 entries", "1 uploaded receipt files", "1 receipts exported"); now the singular |

**Run (2026-10-19, preview build, Node 22):** full web QA suite, 133/135 passed. The 2 failures are `@web.brand.layout` at 375px in Arabic, light and dark: Income measures 727px against the 726px `KNOWN_OVERFLOW` cap. That is MUT-250, already measured on main on 2026-10-16. What's New needs `MUTABA3A_APP_VERSION` set to a version with notes (0.1.10 used here).

### Craft-fix bundle (MUT-92, added 2026-10-14)
| File | Type | Covers |
|------|------|--------|
| `src/components/__tests__/IncomeDrawer.test.tsx` › currency follows the client (MUT-92) | Integration (real Dexie) | Opens in the client's newest income currency and saves it; profile currency for a client with no income; switches on a typeahead pick; a user-picked currency sticks; newest by `occurredAt`, deleted + expense ignored, archived counts; edit and duplicate keep their own currency |
| `src/styles/__tests__/layering.test.ts` | Unit (node, CSS) | Drawer above its overlay; `.demo-banner` above content (100) and below `.drawer-overlay` |
| `src/components/ui/__tests__/RecordPaymentButton.test.tsx` | Component | Text is "Record Payment ₪3,550" with the accessible name unchanged |
| `src/components/filters/__tests__/DateRangeControl.test.tsx` | Component | All Time shows no range (no 2000/2100); This month keeps its range |
| `src/pages/clients/__tests__/ClientDetailPage.test.tsx` › Payments | Component | Entry-saved row has empty notes and opens the entry; migration note hidden; user note shown under Notes; no Notes column without notes |
| `src/pages/expenses/__tests__/ExpensesLedgerPage.test.tsx` | Component | Row amounts have no minus sign, flat and by-category |
| `src/lib/__tests__/utils.test.ts` › formatRelativeDate | Unit | Today/Yesterday keys; EN one/other across day/week/month/year; AR one/two/few/many forms match `Intl.RelativeTimeFormat('ar')` and differ |
| `src/lib/i18n/__tests__/craftFixKeys.test.ts` | Unit | EN + AR: no "Mini CRM", About name, Today/Yesterday kept, retired keys gone |

### Brand chrome (MUT-104, added 2026-10-13)
| File | Type | Covers |
|------|------|--------|
| `scripts/__tests__/brand-head.test.ts` | Unit (node) | Both heads' icon links resolve at their sizes; theme-color = token canvases; no manual manifest; portal links `./public/` copies; every `favicon.svg` class styled, dark rule, no C2PA; desktop icons present at their sizes, `icons:desktop` source, no mobile leftovers |
| `scripts/__tests__/vite-config.test.ts` › PWA manifest, social preview | Unit (node) | Manifest colours = tokens; icons/include assets exist at size; OG/Twitter tags from the Arabic hero, absolute https card at its real size, origin validation, web-only plugin, cards not precached |
| `src/components/brand/__tests__/BrandMark.test.tsx` | Component | Light/Dark/System (live OS change), toggle press, decorative + sized |
| `src/lib/theme/__tests__/themeColorMeta.test.tsx` | Component | theme-color follows explicit Light/Dark, System restores, no-meta page |
| `SidebarNav.brand.test.tsx`, `src/hosted/components/__tests__/Brand.test.tsx` | Component (regression, R6) | Home link + accessible name, collapsed keeps the mark, theme-aware mark; portal name in EN/AR with a decorative mark |
| Manual (TD-118) | — | macOS Dock (Tahoe), Windows taskbar + MSI/NSIS, OG debugger after deploy, iOS Add to Home Screen |

### Existing Test Files (Updated 2026-03-14)

#### Repository & Unit Tests
| File | Type | Tests | Coverage |
|------|------|-------|----------|
| `src/db/__tests__/transactionRepo.test.ts` | Unit | 37 | **Full** - CRUD, filters, totals, attention |
| `src/db/__tests__/clientRepo.test.ts` | Unit | 22 | **Full** - CRUD, summaries |
| `src/db/__tests__/projectRepo.test.ts` | Unit | 24 | **Full** - CRUD, summaries |
| `src/db/__tests__/businessProfileRepo.test.ts` | Unit | 16 | Full - CRUD, defaults |
| `src/db/__tests__/documentRepo.test.ts` | Unit | 35 | Full - CRUD, sequences, locking |
| `src/db/__tests__/settingsRepo.test.ts` | Unit | 16 | Full - settings, FX rates, categories |
| `src/db/__tests__/aggregations.test.ts` | Unit | 27 | **Full** - pure aggregation functions |
| `src/features/documents/__tests__/totals.test.ts` | Unit | 20 | Full - calculations |
| `src/features/documents/__tests__/pdf.test.ts` | Unit | 24 | Full - PDF text utilities |

#### Optional areas / Advanced features (MUT-12, added 2026-10-10)
| File | Type | Tests | Coverage |
|------|------|-------|----------|
| `src/lib/features/__tests__/features.test.ts` | Unit | 9 | **Full** - vocabulary snapshot, defaults, tolerant resolver, `withFeature`, probe map |
| `src/lib/features/__tests__/featureDataProbes.test.ts` | Unit | 8 | **Full** - per-table probes, soft-deleted vs archived rows, vendors → expenses, insights never, db vs transaction |
| `src/lib/features/__tests__/reconcile.test.ts` | Unit | 9 | **Full** - enabling-only, no-op when nothing new, notice merge, row creation, swallowing wrapper |
| `src/lib/features/__tests__/useFeatures.test.tsx` | Hook | 8 | **Full** - loading → off, stored flags, full-map write + immediate effect, notice dismiss, `readFeatureFlags` |
| `src/lib/features/__tests__/i18nParity.test.ts` | Unit | 2 | en + ar carry every `settings.features.*` key |
| `src/db/__tests__/migration-v20.test.ts` | Migration | 5 | **Full** - real v19 → v20 open on a named DB: data → flags + notice, no row → created, nothing → untouched, fresh → all off |
| `src/db/__tests__/settingsRepo.test.ts` (extended) | Unit | +5 | resolved defaults, pre-v20 row, persistence, notice clear, seed = defaults |
| `src/db/__tests__/migration-safety.test.ts` (extended) | Unit | +1 | restore of a pre-v20 backup switches the area on |
| `src/components/modals/__tests__/ImportExportModals.test.tsx` (extended) | Component | +0 (assertions) | legacy import enables projects + notice |
| `src/components/ui/__tests__/Switch.test.tsx` | Component | 5 | **Full** - role/aria, click/Space/Enter, other keys, disabled |
| `src/pages/settings/__tests__/AdvancedFeaturesSection.test.tsx` | Component | 4 | **Full** - six switches in order, stored flags, on, off |
| `src/components/layout/__tests__/FeatureNoticeBanner.test.tsx` | Component | 2 | **Full** - names areas, link, clears only on dismiss (StrictMode), nothing without notice |

Still manual: RTL check of the `Switch` knob direction and the banner layout at 375px; the real upgrade on a long-lived database (v16 → v20 chain).

#### Orphaned-records banner copy (added 2026-10-11)
| File | Type | Tests | Coverage |
|------|------|-------|----------|
| `src/components/layout/__tests__/OrphanedRecordsBanner.test.tsx` | Component | 5 | en + ar × 1 and 8 records: message from `integrity.*` with `{count}` filled, no raw key or `{count}` left, translated link and dismiss label, no "Translation missing" warning; exact English sentences for 1 and 8 |

`tsc -b` also guards the section: `integrity` is required in `Translations`, so
removing it from either locale file fails the `as Translations` cast in
`context.tsx`. Not run on this change: the full `npx vitest run` (stopped on
request; only this file was run). Still manual: the banner in RTL.

#### Unassigned records: Review now opens a drawer in place (added 2026-10-11)
| File | Type | Tests | Coverage |
|------|------|-------|----------|
| `src/db/__tests__/orphanedRecords.test.ts` | Unit (real Dexie) | 16 | **Full** - `findOrphanedRecords`: empty, one of each kind vs assigned, archived/soft-deleted skipped, profile maps hold assigned rows only, client names; same ids as `runIntegrityCheck`. `startingProfileId`: client none, project → client, income/expense → client then project, no links, non-selectable profile skipped |
| `src/components/drawers/__tests__/OrphanedRecordsDrawer.test.tsx` | Component (real Dexie) | 14 | store open/close; groups with counts, empty groups hidden, untitled income named after its client with date and amount; one profile: no pickers, assign all writes four kinds + toast + close; several: rows start on linked client's profile, per-row Save, quick action ignores pickers; locked income fails, others saved, row stays with alert; no profiles; nothing left; Cancel writes nothing; Arabic copy; en/ar key parity and placeholders |
| `src/components/layout/__tests__/OrphanedRecordsBanner.test.tsx` (extended) | Component | 7 (+2) | Review now is a `type="button"`, no `<a href>` in the banner; click opens the drawer store, URL unchanged |
| `src/pages/clients/__tests__/ClientsPage.test.tsx`, `src/pages/projects/__tests__/ProjectsPage.test.tsx` (extended) | Page | +1 each | an unassigned client/project no longer opens a dialog |
| `src/db/__tests__/integrityCheck.test.ts` | Unit | 6 (unchanged) | still green on the shared `isOrphaned` predicates |

Removed: `src/components/modals/__tests__/OrphanedRecordsModal.test.tsx` (10),
with the modal. Full suite after merging main (with MUT-8, f210b31): 139 files,
2,306 passed, 5 skipped. Checked by hand in the web dev build: no URL change or reload on
Review now, Arabic/RTL drawer, Save clears the banner. Not covered:
`AppShell` mounting the drawer (no AppShell test exists; covered by the manual run).

#### Settings › Data Tools copy (added 2026-10-11)
| File | Type | Tests | Coverage |
|------|------|-------|----------|
| `src/pages/settings/__tests__/DataToolsSection.test.tsx` | Component | 24 | en + ar: heading, row and button labels; clean run (result line + success toast); 1, 3 and 12 issues mixing orphaned and broken references (singular/plural line + toast); a failed check, both returned `error` and thrown, shows the failure toast, not "0 issues"; backup toast, success and failure; restore toast for 1 and 57 records with the backup version; failed restore wrapped in `settings.data.importFailed`. Each test also checks for no raw key or `{placeholder}` left and no "Translation missing" warning. Plus exact English sentences, and a check that Arabic plural templates are "label: {count}" |

`tsc -b` guards the keys (`integrity.*` and the Data Tools keys under
`settings` are required in `Translations`). The full suite passed on the
branch as first written on `d2a050d` (135 files, 2230 passed, 5 skipped). It
was not re-run, on request, after an `eslint-disable-next-line` comment was
added to the new test or after the rebase onto main with MUT-7 and MUT-15
(no overlap in `src/pages/settings` or the i18n keys; lint and `tsc -b` pass). The restore tests print jsdom's
"Not implemented: navigation" because `Location.reload` can't be stubbed.
Still manual: the Data Tools row in RTL.

#### Release tooling (added 2026-10-11)
| File | Type | Tests | Coverage |
|------|------|-------|----------|
| `server/src/scripts/__tests__/deploy-bootstrap.test.ts` | Unit (bash via fake `terraform`) | 4 | **Full** - deploy.sh step 0 helper (ADR-161): skip when all four bootstrap addresses are in state; apply exactly the four targets when one is missing; apply with no state at all; exact-address match (`api` vs `api_readonly`) |
| `scripts/__tests__/release-files.test.ts` | Unit + contract | 7 | **Full** - each manifest staged with its lockfile; `RELEASE_COMMIT_FILES` equals deploy.sh `tag_and_push`'s `git add` (parsed from the script); porcelain partition: unstaged/staged/both columns, untracked, rename destination, leading-space first line, clean tree |
| `scripts/__tests__/before-release.test.ts` | Unit (bash) | 13 | **Full** - target items only, none/no section, never blocks; restore drill (MUT-327): never run, ≤ 60 days quiet, > 60 days names the date, newest of several, only the Drill results section counts, counted with the listed steps, server only, no runbook; the real runbook has the `Drill date (UTC)` row |

`vitest.config.ts` includes `scripts/**/*.{test,spec}.ts` for this. Still manual
(no unit seam): `update_version` / `writeVersionFiles` bumping
`package-lock.json`, and the release commit's contents. Both were dry-run on
2026-10-11 in a local clone with `origin` removed, so `tag_and_push` committed
and then failed at the push.

#### Expenses collapse (MUT-14, added 2026-10-10)
| File | Type | Tests | Coverage |
|------|------|-------|----------|
| `src/pages/expenses/__tests__/ExpensesLedgerPage.test.tsx` (fixed, +1) | Page | 19 | MUT-20 green; no-profile branch pinned |
| `src/lib/__tests__/zipExport.test.ts` | Unit | 3 | **Full** - folders per profile/month, duplicate names, empty refusal |
| `src/lib/features/__tests__/legacyRedirects.test.ts` | Structural | 8 | every deleted path redirects to `/expenses` with no component |
| `src/__tests__/noDeadExpenseModules.test.ts` | Guard | 15 | deleted pages/modules stay deleted; barrels trimmed |
| `src/db/__tests__/retainedMonthCloseSchema.test.ts` | Retention | 3 | table kept, rows round-trip backup/restore |
| `src/lib/features/__tests__/expensesGatingDataSafety.test.ts` | Data safety | 2 | switch inert; receipts/vendors/rules/month-close survive backup → clear → restore |
| removed with their pages | — | — | `ExpensesPage`, `ProfileExpensesPage`, `ExpensesOverviewPage` tests; `forecastCalculations`, `matchingAlgorithm` tests; vendor-match and rule-history cases |

Still manual: RTL on the surviving ledger; the receipts ZIP opened in Finder; a real `/expenses/overview` bookmark landing on the ledger.

#### Gated areas (MUT-13, added 2026-10-10)
| File | Type | Tests | Coverage |
|------|------|-------|----------|
| `src/lib/features/__tests__/routeGuard.test.ts` | Unit | 5 | **Full** - redirect when off, pass when on, custom target, pre-v20 row, re-read per navigation |
| `src/__tests__/router.gates.test.ts` | Structural | 10 | gated routes carry `beforeLoad`, core routes do not |
| `src/components/layout/__tests__/SidebarNav.features.test.tsx` | Component | 4 | **Full** - no section when off, Documents only, both in order, appears on toggle |
| `src/pages/clients/__tests__/ClientDetailPage.test.tsx` (extended) | Page | +5 | invoice actions off/on (generate, view), retainers card off/on |
| `src/components/drawers/__tests__/IncomeDrawer.locked.test.tsx` | Component | 5 | **Full** - lock notice off/on, unlocked, forced submit writes nothing, repository refuses update and delete |
| `src/db/__tests__/transactionRepo.test.ts` (extended) | Unit | +1 | `softDelete` refuses a locked transaction |
| `src/components/home/__tests__/AttentionFeed.features.test.tsx` | Component | 2 | guidance asked without/with projected retainers |
| `src/lib/features/__tests__/gatingDataSafety.test.ts` | Unit | 2 | toggling leaves documents/sequences/retainers intact; auto-enable → guard admits |

Still manual: RTL check of the "More" section and the locked notice; a real navigation to `/documents` while off (redirect with no flash) in the browser.

#### Gated areas, part 2 (MUT-16, added 2026-10-10)
| File | Type | Tests | Coverage |
|------|------|-------|----------|
| `src/__tests__/router.gates.test.ts` (extended) | Structural | +4 gated | `/insights`, `/planning`, `/projects`, `/projects/$projectId` carry `beforeLoad` |
| `src/lib/features/__tests__/legacyRedirectsCore.test.ts` | Structural | 2 | `/reports` → `/insights` with every area off, then the insights gate bounces home; `/transactions` → `/income` forwards search |
| `src/components/layout/__tests__/SidebarNav.features.test.tsx` (extended) | Component | +3 | none of the three while off and no `+ Add → Project`; Projects in "More" + `+ Add` while on; Insights then Planning after Retainers |
| `src/pages/clients/__tests__/ClientDetailPage.test.tsx` (extended) | Page | +2 | projects off: no Projects tab, no + Project, project name on the work list as text; on: tab present |
| `src/components/__tests__/IncomeDrawer.test.tsx` (extended) | Component | +3 | no project field off; field on; edit keeps `projectId` while hidden (real Dexie round-trip) |
| `src/components/onboarding/__tests__/OnboardingOverlay.projects.test.tsx` | Component | 6 | **Full** - step auto-completes without an entity while off (from the project step and from client → project), untouched while on, untouched while flags load, `onComplete` not called by the skip, income step opens without a stale `defaultProjectId` |
| `src/__tests__/router.gateKeys.test.ts` | Structural | 30 | each of the ten gated routes reads its own key: redirects with all off, admits with only its key, redirects with every key but its own |
| `src/components/__tests__/ExpenseDrawer.projectField.test.tsx` | Component | 3 | no field off; field on; edit keeps `projectId` and `categoryId` while hidden |
| `src/components/__tests__/RetainerDrawer.projectField.test.tsx` | Component | 2 | picker off / on |

Still manual: a real navigation to `/projects` while off in the browser (redirect with no flash); the onboarding card on a fresh install showing step 2 as done (TD-027); RTL check of the longer "More" section.

#### Hook & Component Tests
| File | Type | Tests | Coverage |
|------|------|-------|----------|
| `src/hooks/__tests__/useQueries.test.tsx` | Integration | 29 | Partial - business profile + document + payment-record hooks; fresh-install `null` case for the default profile; missing-row `null` case for the seven by-id hooks |
| `src/hooks/__tests__/useExpenseQueries.test.tsx` | Unit (mocked repos) | 6 | `useExpense`, `useRecurringRule`: found row, empty id, missing row → `null` |
| `src/hooks/__tests__/useRetainerQueries.test.tsx` | Unit (mocked repos) | 3 | `useRetainer`: found row, empty id, missing row → `null` |
| `src/hooks/__tests__/usePlanQueries.test.tsx` | Unit (mocked repos) | 12 | `usePlan`, `usePlanAssumption`, `usePlanScenario`, `usePlanDefaultScenario`: found row, empty id, missing row → `null` |
| `src/components/__tests__/BusinessProfileDrawer.test.tsx` | Component | 8 | Basic - form rendering |
| `src/components/__tests__/ClientDrawer.test.tsx` | Component | 10 | Full - Client drawer with profile selector |
| `src/components/__tests__/ProjectDrawer.test.tsx` | Component | 13 | **Full** - Project drawer with profile selector |
| `src/components/__tests__/UpdateBanner.test.tsx` | Component | 11 | **Full** - Update banner states |
| `src/hooks/__tests__/useTauriUpdater.test.ts` | Unit | 8 | **Full** - Tauri updater hook |
| `src/lib/__tests__/updater-config.test.ts` | Contract | 2 | **Full** - compiled-in updater pubkey equals the canonical BEDF931CA1D6C777 key, asserted from the key bytes (MUT-49, ADR-031) |
| `src/lib/__tests__/updater-capabilities.test.ts` | Contract | 2 | **Full** - `capabilities/default.json` grants `updater:default` and `process:allow-restart` (MUT-99) |

#### Page Component Tests (Added 2026-03-14)
| File | Type | Tests | Coverage |
|------|------|-------|----------|
| `src/pages/clients/__tests__/ClientsPage.test.tsx` | Page | 33 | **70.08%** - Sorting, search, multi-currency |
| `src/pages/clients/__tests__/ClientDetailPage.test.tsx` | Page | 34 | Rewritten for MUT-3: three sections, empty states, MUT-6/13/16 gates |
| `src/pages/projects/__tests__/ProjectsPage.test.tsx` | Page | ~40 | **73.03%** - Projects list |
| `src/pages/projects/__tests__/ProjectDetailPage.test.tsx` | Page | ~30 | Partial - Project detail |
| `src/pages/income/__tests__/IncomePage.test.tsx` | Page | 30 | **~90%** - Income ledger, filters, interactions |
| `src/pages/expenses/__tests__/ExpensesPage.test.tsx` | Page | ~40 | **95.65%** - Expense profiles overview |
| `src/pages/expenses/__tests__/ExpensesOverviewPage.test.tsx` | Page | 29 | **100%** - Monthly breakdown |
| `src/pages/expenses/__tests__/ProfileExpensesPage.test.tsx` | Page | 26 | **65.13%** - Profile-specific expenses |
| `src/pages/expenses/__tests__/ExpensesLedgerPage.test.tsx` | Page | ~60 | **67.24%** - Expense ledger |

**Total: 1,771 tests passing (7 skipped, 1 failing in IncomeDrawer - unrelated)**

### Coverage by Module (Updated 2026-03-14)

| Module | Current | Target | Status | Notes |
|--------|---------|--------|--------|-------|
| `src/db/` | **~85%** | 90% | ✅ Excellent | Core repos fully tested |
| `src/pages/clients/` | **70.08%** | 70% | ✅ **TARGET MET** | 33 tests, sorting, search, multi-currency |
| `src/pages/projects/` | **73.03%** | 70% | ✅ **EXCEEDED** | Projects list & detail |
| `src/pages/income/` | **~90%** | 90% | ✅ **TARGET MET** | 30 tests, ledger, filters, interactions |
| `src/pages/expenses/` | **~80%** | 70% | ✅ **EXCEEDED** | 4 expense pages tested (67-100% each) |
| `src/hooks/` | ~25% | 80% | 🔄 In Progress | Business profile + document hooks tested |
| `src/components/` | ~15% | 70% | 🔄 In Progress | UpdateBanner, BusinessProfileDrawer tested |
| `src/lib/` | ~10% | 90% | ⏳ Pending | Needs utils tests |
| `src/features/` | ~40% | 80% | 🔄 In Progress | Document calculations tested |
| **Overall** | **~65%** | **80%** | 🔄 **Good Progress** | Core pages meet targets |

---

## Test Categories

### 1. Unit Tests

**Scope**: Pure functions, utilities, repository methods.

**Files**:
```
src/
├── db/__tests__/
│   ├── repository.test.ts       # CRUD operations
│   ├── clientRepo.test.ts       # Client-specific
│   ├── transactionRepo.test.ts  # Transaction-specific
│   └── aggregations.test.ts     # Aggregation functions
├── lib/__tests__/
│   ├── utils.test.ts            # Format, parse utilities
│   └── matchingAlgorithm.test.ts # Retainer matching
└── services/oauth/__tests__/    # Malafat OAuth client (moved from sync/ by MUT-73)
```

**Example**:
```typescript
// src/lib/__tests__/utils.test.ts
import { formatAmount, parseAmountToMinor, todayISO } from '../utils';

describe('formatAmount', () => {
  it('formats USD correctly', () => {
    expect(formatAmount(1999, 'USD')).toBe('$19.99');
  });

  it('formats ILS correctly', () => {
    expect(formatAmount(1999, 'ILS')).toBe('₪19.99');
  });

  it('handles zero', () => {
    expect(formatAmount(0, 'USD')).toBe('$0.00');
  });

  it('handles negative amounts', () => {
    expect(formatAmount(-1999, 'USD')).toBe('-$19.99');
  });
});

describe('parseAmountToMinor', () => {
  it('converts decimal to cents', () => {
    expect(parseAmountToMinor('19.99')).toBe(1999);
  });

  it('handles integers', () => {
    expect(parseAmountToMinor('20')).toBe(2000);
  });

  it('returns 0 for invalid input', () => {
    expect(parseAmountToMinor('abc')).toBe(0);
  });
});
```

---

### 2. Integration Tests

**Scope**: Hooks with repository, component interactions.

**Files**:
```
src/
├── hooks/__tests__/
│   ├── useQueries.test.tsx      # Query hooks
│   ├── useTransactions.test.tsx # Transaction hooks
│   └── useFilters.test.tsx      # Filter state
└── components/__tests__/
    ├── drawers/
    │   ├── TransactionDrawer.test.tsx
    │   └── ClientDrawer.test.tsx
    └── filters/
        ├── DateRangeControl.test.tsx
        └── SearchInput.test.tsx
```

**Test Setup**:
```typescript
// src/test/setup.ts
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LanguageProvider } from '@/lib/i18n/context';

export function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <LanguageProvider>
          {children}
        </LanguageProvider>
      </QueryClientProvider>
    );
  };
}
```

**Example**:
```typescript
// src/hooks/__tests__/useTransactions.test.tsx
import { renderHook, waitFor } from '@testing-library/react';
import { useTransactions, useCreateTransaction } from '../useQueries';
import { createWrapper } from '@/test/setup';
import { db } from '@/db/database';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('useTransactions', () => {
  it('returns empty array initially', async () => {
    const { result } = renderHook(() => useTransactions({}), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(result.current.data).toEqual([]);
  });

  it('returns transactions after creation', async () => {
    const wrapper = createWrapper();

    // Create a transaction
    const { result: createResult } = renderHook(
      () => useCreateTransaction(),
      { wrapper }
    );

    await act(async () => {
      await createResult.current.mutateAsync({
        kind: 'income',
        amountMinor: 1999,
        currency: 'USD',
        status: 'paid',
        occurredAt: '2024-01-15',
      });
    });

    // Query transactions
    const { result: queryResult } = renderHook(
      () => useTransactions({}),
      { wrapper }
    );

    await waitFor(() => {
      expect(queryResult.current.data?.length).toBe(1);
    });
  });
});
```

---

### 3. Component Tests

**Scope**: UI components in isolation with mocked data.

**Files**:
```
src/components/__tests__/
├── ui/
│   ├── Button.test.tsx
│   ├── Input.test.tsx
│   ├── Badge.test.tsx
│   └── Modal.test.tsx
├── tables/
│   ├── DataTable.test.tsx
│   ├── CellAmount.test.tsx
│   └── CellStatus.test.tsx
└── layout/
    ├── SidebarNav.test.tsx
    └── TopBar.test.tsx
```

**Example**:
```typescript
// src/components/__tests__/ui/Button.test.tsx
import { render, screen, fireEvent } from '@testing-library/react';
import { Button } from '../../ui/Button';

describe('Button', () => {
  it('renders children', () => {
    render(<Button>Click me</Button>);
    expect(screen.getByText('Click me')).toBeInTheDocument();
  });

  it('calls onClick when clicked', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Click</Button>);
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('disables when disabled prop is true', () => {
    render(<Button disabled>Submit</Button>);
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('shows loading spinner when isLoading', () => {
    render(<Button isLoading>Submit</Button>);
    expect(screen.getByRole('button')).toBeDisabled();
    expect(screen.getByTestId('spinner')).toBeInTheDocument();
  });

  it('applies variant classes', () => {
    render(<Button variant="danger">Delete</Button>);
    expect(screen.getByRole('button')).toHaveClass('btn-danger');
  });
});
```

---

### 4. E2E Tests (Planned)

> The live suite is `qa/specs/web/*.spec.ts`, run via `release-qa` (`make check-e2e`; MUT-97, 2026-10-12). It replaced `e2e/*.spec.ts`, listed under "E2E port-over" below — that section is now history, not the current location. This section (the examples that follow) was always the original aspirational plan, never implemented as written.

**Scope**: Full user flows from UI to database.

**Tool**: Playwright (recommended for cross-browser)

**Files**:
```
e2e/
├── flows/
│   ├── transaction.spec.ts      # CRUD transactions
│   ├── invoice.spec.ts          # Generate invoice
│   ├── demo-mode.spec.ts        # Demo mode toggle
│   └── export-import.spec.ts    # Data backup
├── pages/
│   ├── overview.spec.ts
│   ├── transactions.spec.ts
│   └── documents.spec.ts
└── playwright.config.ts
```

**Example**:
```typescript
// e2e/flows/transaction.spec.ts
import { test, expect } from '@playwright/test';

test.describe('Transaction Management', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/app/');
  });

  test('creates a new income transaction', async ({ page }) => {
    // Open create drawer
    await page.click('text=+ Add');
    await page.click('text=Income');

    // Fill form
    await page.fill('[name="amountMinor"]', '100');
    await page.selectOption('[name="currency"]', 'USD');
    await page.fill('[name="occurredAt"]', '2024-01-15');

    // Submit
    await page.click('text=Save');

    // Verify toast
    await expect(page.locator('.toast-success')).toBeVisible();

    // Verify in list
    await page.goto('/app/transactions');
    await expect(page.locator('text=$100.00')).toBeVisible();
  });

  test('marks transaction as paid', async ({ page }) => {
    // Navigate to transactions
    await page.goto('/app/transactions');

    // Click row menu
    await page.click('[data-testid="row-actions"]');
    await page.click('text=Mark as Paid');

    // Verify status change
    await expect(page.locator('.status-badge-paid')).toBeVisible();
  });
});
```

---

## MUT-91 — portal press feedback and after-save (added 2026-10-14)

| Area | Tests | Proves |
|---|---|---|
| Press CSS | `src/styles/__tests__/pressFeedback.test.ts` | one `:is(.btn,.press):active` rule on `scale: var(--press-scale)`; `.btn` transitions `scale`; no `transform: scale(var(--press-scale))` anywhere; reduced motion zeroes the tokens |
| Portal buttons | `src/hosted/pages/__tests__/pressFeedback.test.tsx` | every button in the signed-in shell (open menus, a payments row) and on sign-in carries `btn` or `press` (tabs exempt) |
| Row tint CSS | `src/styles/__tests__/rowFlash.test.ts` | `tr.row-flash > td` (any table), rail mirrored under `[dir="rtl"]`, reduced motion holds the tint |
| Store | `src/lib/__tests__/savedFlashStore.test.ts` (+5) | backstop waits for a fetching list; a late row still claims; a late no-match resolves then; a quiet settled list doesn't hold resolution after the backstop; `settleMessage` is identity-guarded |
| Portal after-save | `src/hosted/pages/__tests__/afterSave.test.tsx`, `src/hosted/components/__tests__/SavedNotice.test.tsx` | visible save tints + "Saved"; hidden save → notice → Show anchors (`anchor=`, no cursor) → tint → "Show latest"; edit tints; delete nothing; conversions both ways; other profile/kind ignored; notice settles on timeout/unmount/Show |
| Drawer reuse (AC1) | `src/hosted/components/__tests__/Drawer.test.tsx` (+2) | the portal Drawer is `DrawerFrame`; no portal source builds its own dialog; close presses |
| Lint boundary | `scripts/__tests__/hosted-lint.test.ts` (+1) | portal may import `lib/useSavedFlash`, not `hooks/useSavedFlash` |
| Bundles (AC2) | `scripts/__tests__/check-bundles.test.ts` (+2), `npm run test:bundles` | no app profile store / Show route in dist-hosted; no `hp-toast` in dist-web/desktop |
| Server anchor | `server/src/repositories/__tests__/store-contract-{expenses,conversions}.ts` (+1 each, memory + Prisma), `server/src/__tests__/routes-{expenses,conversions}.test.ts` (+2 each) | inclusive start with a same-day tie, exclusive continuation, filters apply, 422 with cursor, 404 unknown/deleted/other org, 422 non-uuid |
| MUT-43 (AC3) | `src/hosted/session/__tests__/auth-states.test.tsx` | unchanged byte-for-byte, green |
| Browser | throwaway Playwright on preview builds | toggle 0.96 with translate kept; app Button 0.96; AR hidden save (1.6s refetch) → notice → Show → anchored, tinted, rail on the right |

## MUT-109 — direction from `<html dir>` and the `dir` attribute (added 2026-10-19)

| Area | Tests | Proves |
|---|---|---|
| CSS guard | `src/styles/__tests__/direction.test.ts` | no rule in any `src/**/*.css` declares `direction` on a `:lang()` selector |
| Site ratchet | same file | every `dir="ltr|rtl|auto"` in `src/**/*.tsx` matches `DIR_SITES` (45 on 2026-10-19, by file and count); no `dir={…}`; the seven amount files wrap the amount in a plain `<bdi>` |
| Amount markup | `OwedNowSummary`, `format` (DecimalAmount), `ClientsPage`, `ClientDetailPage`, `HomeAttentionRow.plurals`, `OrphanedRecordsDrawer` tests | the amount is a `<bdi>` with no `dir`; the Arabic string starts with RLM |
| Field markup | `ConversionDrawer`, `PartialPaymentDrawer`, `RecordPaymentDrawer` tests (+ existing pins in `IncomeDrawer`, `ExpenseFormFields`, hosted `ExpenseDrawer`, `ConversionDrawer`, `IncomeCaptureDrawer`, `SetupPage`, `HostedOfferPage`) | amount and LTR inputs carry `dir="ltr"` |
| Browser | `qa/specs/web/direction.spec.ts` (`@web.direction.*`), `qa/specs/portal/direction.spec.ts` (`@portal.direction.*`) | Arabic amounts read `$US 1,300` / `₪ 1,500.00` on screen with no `dir`; the FX formula, emails, payment and invoice numbers compute `ltr`; LTR fields sit on the right in Arabic; English unchanged; the Arabic business name is `rtl` in English. Red on main, green on the branch (preview builds) |
| Before/after | throwaway capture on preview builds of main and the branch | 0 changed pixels on the income and payment drawers, the local and portal expense forms, portal sign-in, Home, Clients and the client profile (a 3 px Add-button edge also differs between two runs of main) |

## Critical Test Scenarios

### Must-Have Coverage (Updated 2026-02-09)

| Scenario | Type | Priority | Status |
|----------|------|----------|--------|
| Create transaction | Unit | P0 | ✅ Done |
| Mark transaction paid | Unit | P0 | ✅ Done |
| Create client | Unit | P0 | ✅ Done |
| Create project | Unit | P0 | ✅ Done |
| Generate invoice PDF | E2E | P0 | ⏳ Pending |
| Lock document on export | Unit | P0 | ✅ Done |
| Demo mode toggle | E2E | P1 | ⏳ Pending |
| Data export | E2E | P1 | ⏳ Pending |
| Data import | E2E | P1 | ⏳ Pending |
| Filter transactions | Unit | P1 | ✅ Done |
| Multi-currency totals | Unit | P1 | ✅ Done |
| Overdue calculation | Unit | P1 | ✅ Done |
| Client summaries | Unit | P1 | ✅ Done |
| Project summaries | Unit | P1 | ✅ Done |
| Aggregation functions | Unit | P1 | ✅ Done |
| Settings CRUD | Unit | P2 | ✅ Done |
| Category CRUD | Unit | P2 | ✅ Done |
| Retained tables survive a UI removal (ADR-029) | Unit | P0 | ✅ Done |

### Edge Cases

| Case | Test Type |
|------|-----------|
| Empty state (no data) | Component |
| Large dataset (1000+ rows) | Performance |
| Invalid form input | Component |
| Network offline | E2E |
| Browser back/forward | E2E |
| RTL layout (Arabic) | Visual |

---

## Running Tests

### Commands

```bash
# Watch mode (development)
npm run test

# Single run
npm run test:run

# With coverage
npm run test:coverage

# Specific file
npm run test -- src/db/__tests__/repository.test.ts

# Pattern match
npm run test -- -t "creates a transaction"

# E2E (release-qa kit; MUT-97)
release-qa run --attach   # against a dev server you already started
release-qa release        # isolated worktree + its own dev server + recorded review page
make check-e2e            # the latter, wired for local/CI use

# Timezone matrix -- runs the suite west of UTC (America/New_York)
npm run test:tz
```

### Timezone discipline (ADR-022)

`vitest.config.ts` pins `TZ`, defaulting to `Asia/Jerusalem` (the primary user
timezone, and it observes DST). Before this was pinned, results depended on the
developer's machine: the suite showed 22 failures in `Asia/Jerusalem` and 29 in
`America/New_York`, hiding 7 latent timezone bugs including 3 in
`getDaysUntil`'s own tests.

Rules for any date-sensitive test:

- Pin the clock. `vi.useFakeTimers({ shouldAdvanceTime: true })` plus
  `vi.setSystemTime(...)`. `shouldAdvanceTime` is required or Testing Library's
  `waitFor` deadlocks.
- Express fixture dates relative to the pinned clock, not as literals with an
  explanatory comment. `IncomePage.test.tsx` hardcoded March 2026 dates and
  rotted silently as the calendar advanced (MUT-21).
- Assert the boundaries explicitly: due yesterday, due today, due tomorrow, no
  due date, paid-but-past-due.
- Run `npm run test:tz` before landing anything that touches dates.

### CI Configuration

```yaml
# .github/workflows/ci.yml
test:
  runs-on: ubuntu-latest
  steps:
    - uses: actions/checkout@v4
    - uses: actions/setup-node@v4
    - run: npm ci
    - run: npm run test:coverage
    - uses: codecov/codecov-action@v3
```

---

## Coverage Goals by Phase

### Phase 1 (Immediate) - ✅ COMPLETED 2026-02-09
- [x] Repository tests: 85% coverage
- [x] Core page tests: 70% coverage ✅ Achieved
- Target: 50% overall ✅ Achieved ~65%

### Phase 2 (Short-term) - ✅ COMPLETED 2026-03-14
- [x] Page component tests: 70%+ coverage for core pages
  - [x] ClientsPage: 70.08% (33 tests)
  - [x] ProjectsPage: 73.03% (40+ tests)
  - [x] IncomePage: ~90% (30 tests)
  - [x] ExpensesPage: 95.65% (40+ tests)
  - [x] ExpensesOverviewPage: 100% (29 tests)
- [x] All page tests passing
- Target: 65% overall ✅ **ACHIEVED**

### Phase 3 (Next Priority)
- [ ] Hook tests: 80% coverage
- [ ] Core component tests (drawers, tables)
- [ ] Utility tests: 90% coverage
- Target: 75% overall

### Phase 4 (Medium-term)
- [ ] E2E setup with Playwright
- [ ] Critical flow tests
- Target: 80% overall

### Phase 5 (Ongoing)
- [ ] Visual regression tests
- [ ] Performance benchmarks
- Target: Maintain 80%+

---

## Test Data Fixtures

### Location
```
src/test/
├── fixtures/
│   ├── clients.ts       # Sample clients
│   ├── projects.ts      # Sample projects
│   ├── transactions.ts  # Sample transactions
│   └── documents.ts     # Sample documents
└── factories/
    ├── clientFactory.ts
    ├── transactionFactory.ts
    └── documentFactory.ts
```

### Example Factory
```typescript
// src/test/factories/transactionFactory.ts
import type { Transaction } from '@/types';

let idCounter = 0;

export function createTransaction(
  overrides: Partial<Transaction> = {}
): Transaction {
  const now = new Date().toISOString();
  return {
    id: `test-tx-${++idCounter}`,
    kind: 'income',
    status: 'paid',
    amountMinor: 10000,
    currency: 'USD',
    occurredAt: now.split('T')[0],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function createTransactions(count: number): Transaction[] {
  return Array.from({ length: count }, () => createTransaction());
}
```

---

## Best Practices

### Do
- Use `fake-indexeddb` for database tests
- Mock external dependencies (PDF generation)
- Test error states and edge cases
- Use factories for test data
- Keep tests focused and fast

### Don't
- Don't test implementation details
- Don't mock React Query internals
- Don't write flaky async tests
- Don't depend on test order
- Don't pick a record by list position when the list sorts by a random id (`findings.find(...)` on the first R7); select it by the id you mean (MUT-1292)
- Don't assert the order of events an async pipeline emits (Sentry processors run per event); compare them as a set (MUT-1254)
- Don't tamper with a fixed replacement that may equal what is there; change a value to one it can never already have (MUT-955)
- Don't test third-party libraries

### MUT-28 — OAuth client for Malafat workspaces

| Area | File | Coverage |
|---|---|---|
| PKCE S256 | `src/services/oauth/__tests__/oauth-pkce.test.ts` (moved from `src/sync/transport/` by MUT-73) | RFC 7636 Appendix B vector, charset/length bounds, no `plain` |
| Authorization-code client | `__tests__/oauth-client.test.ts` | discovery, authorize URL, state/error handling, exchange, rotation |
| Flow orchestration | `__tests__/oauth-flow.test.ts` | bind-before-open ordering, revocation clears tokens only, transient failure keeps them |
| Published CIMD document | `__tests__/cimd-document.test.ts` | mirrors Malafat's validation; ports match the code |
| Loopback listener (Rust) | `src-tauri/src/oauth/callback.rs` (moved from `src-tauri/src/sync/oauth_callback.rs` by MUT-73) | loopback-only bind, port fallback, single-shot, timeout releases port |

Not covered by automated tests (requires a provisioned staging tenant, see the
findings doc): live CIMD fetch, consent screen, grant appearing and revoking in
Malafat Settings, and the firm-level MCP gate.

### MUT-10 / MUT-11 — removals keep their data

`src/db/__tests__/retainedSchema.test.ts` (4 tests) is the standing guard for
ADR-029. It asserts that the `engagements` and `engagementVersions` tables stay
in the Dexie schema after the engagements UI was deleted, that rows written to
them read back unchanged, that `serializeAllTables()` includes them, and that a
backup/restore round-trip returns the opaque version snapshot intact.

Add a case here whenever another feature's UI is deleted while its tables are
retained — the test is what stops the next reader from treating the leftover
table as dead weight.

**Baseline when written (2026-10-10)**: 2,033 unit tests passing, 7 skipped.
The 18 failures in `src/pages/expenses/__tests__/ExpensesLedgerPage.test.tsx`
pre-date these tickets and are untouched by them.

### MUT-6 — "Record payment" as a primary row action

| Area | File | What is pinned |
|---|---|---|
| Affordance gate | `src/components/ui/__tests__/RecordPaymentButton.test.tsx` (10) | renders for unpaid and partial income; nothing for paid, expense, zero or unknown remaining; renders on a locked row; remaining amount in the row currency; one click fires once; the click does not reach a row-level handler |
| Overpayment policy (ADR-030) | `src/db/__tests__/paymentRecords.test.ts` | reject over the total on `create` with nothing written; reject when the accumulated sum would pass it; accept the exact remaining balance; reject on `update`; allow an update that stays within; deleted records free the balance again |
| Lock exemption (ADR-030) | `src/db/__tests__/paymentRecords.test.ts` | a payment on a `lockedAt` transaction succeeds, flips status to `paid` and leaves `lockedAt` intact; overpayment is still rejected there |
| One guard, both doors | `src/db/__tests__/partialPayment.test.ts` | `recordPartialPayment` inherits the rejection through its delegation to `paymentRecordRepo.create` |
| Refresh after save (AC #5) | `src/hooks/__tests__/useQueries.test.tsx` | `useCreatePaymentRecord` invalidates `income`, `receivables`, `incomeOverviewTotals`, `incomeAttentionReceivables` alongside the payment-record and transaction keys. Uses real Dexie, no `vi.mock`, so a stubbed barrel cannot fake a pass |
| Drawer contract (AC #3, #4, #6) | `src/components/drawers/__tests__/PartialPaymentDrawer.test.tsx` (9; rewritten by MUT-86) | amount prefilled to the remaining balance and overwritable; the backdated date is what reaches the mutation; overpayment and zero rejected inline without calling the mutation; a repository rejection renders inline; ~~empty prefill when settled~~ (MUT-86: a settled entry shows no form); edit mode prefills the record's own amount |
| Local-date default (ADR-022) | `src/components/drawers/__tests__/PartialPaymentDrawer.test.tsx` | the date field defaults to `todayISO()`, asserted at two faked instants straddling midnight in opposite directions so it holds in both `Asia/Jerusalem` and `npm run test:tz` |
| Derived money views refresh | `src/hooks/__tests__/invalidateMoneyEventQueries.test.ts` (10), `useQueries.test.tsx`, `useIncomeQueries.test.tsx` | all nine money-event keys are invalidated and no others; the payment path and `markPaid` both trigger them. The expense and retainer paths are wired but uncovered — those modules have no mutation-test harness. **Superseded by MUT-58:** the keys lost their last reader, the helper and its test file are deleted, and the two hook cases now assert that no `money*` key is invalidated |
| Per-surface gate | `IncomePage.test.tsx`, `ClientDetailPage.test.tsx`, `ProjectDetailPage.test.tsx` | the button appears on exactly the rows each surface showed the kebab entry on, never on paid rows or expenses, opens the drawer with the row's id, and does not trigger the row's own click |

The four IncomePage "Record Payment" tests that existed before this ticket
asserted nothing about the action — three carried a comment saying the
behaviour was covered elsewhere, and it was not. They assert the button now.

**Baseline after MUT-6 (2026-10-10)**: 2,078 unit tests passing, 7 skipped.
The same 18 `ExpensesLedgerPage` failures still pre-date the ticket and are
untouched by it.

### Fresh install — `useDefaultBusinessProfile` resolves to `null`

| Area | File | What is pinned |
|---|---|---|
| No-row singleton query (PATTERNS: Query Hooks rule) | `src/hooks/__tests__/useQueries.test.tsx` | With an empty `businessProfiles` table the hook reaches `isSuccess`, `data` is `null`, `isError` is false and `console.error` is never called (spied, restored in `finally`). With profiles present but none default, `data` is `null`. Both run against real Dexie through `getRepositories()`, no `vi.mock` |

The case this replaced ("returns undefined when no default exists") waited on
`isFetching === false`, which a failed query also satisfies; it was green while
the query was in `error` state and logging on every fresh install. Assert
`isSuccess` + `toBeNull()` for any no-row case, never `isFetching`.

**Baseline after this fix (2026-10-10)**: 2,079 unit tests passing, 7 skipped.
The same 18 `ExpensesLedgerPage` failures still pre-date it and are untouched.

### TD-028 — every by-id hook resolves `null` for a missing row

| Area | File | What is pinned |
|---|---|---|
| By-id query against real Dexie (PATTERNS: Query Hooks rule) | `src/hooks/__tests__/useQueries.test.tsx` | `useTransaction`, `useClient`, `useClientSummary`, `useProject`, `useProjectSummary`, `useDocument`, `useBusinessProfile` with an id that was never written reach `isSuccess`, `data` is `null`, `isError` is false, `console.error` never called (spied, restored in `finally`). One shared `expectResolvesNull` helper, no `vi.mock` |
| By-id query with a mocked `get` resolving `undefined` | `useIncomeQueries.test.tsx` (`useIncomeById`), `useRecurringExpenseQueries.test.tsx` (`useRecurringRule`) | same four assertions; the mock is the repository's documented "not found" value |
| New hook files | `useExpenseQueries.test.tsx`, `useRetainerQueries.test.tsx`, `usePlanQueries.test.tsx` | `describe.each` over the hook table: found row round-trips and calls `get(id)`, empty id never calls `get`, missing row → `null` with no `console.error`. `usePlanDefaultScenario` is driven through `planScenarioRepo.getDefault` |

All 16 missing-row cases were red before the `?? null` change (the query sat in
`error` state with the TanStack "Query data cannot be undefined" log) and
green after it, with no other test touched. The consumer-side change
(`!!existingDoc` in the two document forms' `isReadOnly`) is covered by the
existing `DocumentDrawer` and document page tests, which still pass.

**Baseline after TD-028 (2026-10-10)**: 2,149 unit tests passing, 5 skipped,
0 failing. The 18 `ExpensesLedgerPage` failures noted above no longer exist on
`main`; the page was removed by the MUT-2 strip.

### MUT-3 — one-page client profile (with the MUT-4 Payments UI)

| Area | File | What is pinned |
|---|---|---|
| Owed Now definition (ADR-033 §1–2) | `src/db/__tests__/aggregations.test.ts` (8) | empty → `[]`; unpaid in full; partial counts remaining only; paid, expense, soft-deleted and archived ignored; overdue = due before today only (due today is not); currencies apart in USD → ILS → EUR order; fully covered currency omitted; over-received clamps to 0 |
| Payment history (ADR-033 §3) | `src/db/__tests__/paymentRecords.test.ts` (+8) | record rows carry `source: 'record'`; income saved as paid with no records → one `entry` row (`entry:<id>`, full amount, `paidAt`); `occurredAt` fallback; no double count when records cover it; partial cover → only the gap; unpaid with nothing received → no row; soft-deleted entry → nothing; currency/date/limit apply to entry rows and sort with records; a timestamped `paidAt` on the `dateTo` day is included |
| Refresh after any income write | `useQueries.test.tsx` (real Dexie), `useIncomeQueries.test.tsx` (3) | Mark paid → `usePaymentsByClient` refetches and shows the new record with no manual invalidation; `useMarkIncomePaid`, `useUpdateIncome`, `useDeleteIncome` invalidate `['paymentRecords']` |
| Row shaping | `src/components/clients/__tests__/clientProfileRows.test.ts` (7) | fields copied; remaining only when partial; overdue vs due-in vs due-today; paid has neither; missing title stays undefined; status derived when absent |
| Hero | `src/components/clients/__tests__/OwedNowSummary.test.tsx` (5) | one amount per currency; overdue line in the overdue style; "Nothing overdue"; "Nothing owed"; `dir="ltr"` and U+2066/U+2069 around the sentence amount |
| Page | `src/pages/clients/__tests__/ClientDetailPage.test.tsx` (34, rewritten) | no tab buttons, three regions at once, contact details; Owed Now per currency from unfiltered receivables and unchanged by work filters; row content incl. remaining and due lines; project tag link/text/absent; untitled label; row click → income drawer; filters as one object; no-work empty state with exactly one Add income → `openIncomeDrawer({ mode: 'create', defaultClientId })`; filtered-empty with Clear filters; Record payment gate and remaining amount (MUT-6); Mark paid only on receivables; Payments rows, record → `editPaymentRecord`, entry → income drawer, row menu "Open income entry", migrated note translated, empty text; invoice actions off/on, retainers card off/on, + Project on/off (MUT-13/16); `useProjects` never called (MUT-23) |

Dates are pinned with `vi.useFakeTimers({ shouldAdvanceTime: true })` at
2026-10-11 and date strings are asserted through `formatDate` itself, so the
page suite also passes under `npm run test:tz`.

Manual (browser, 2026-10-11, seeded data, 1024 px and 1280 px, English and
Arabic): no horizontal scroll on page or either table; Owed Now is the largest
text (30px vs an 18px title); amounts stay LTR in Arabic; Mark paid from the
row menu updates Owed Now, the row and Payments without a reload; the no-work
client shows one Add income that opens the drawer with the client filled in;
a payment row opens the drawer in edit mode on the right record.

**Baseline after MUT-3 (2026-10-11)**: 2,194 unit tests passing, 5 skipped,
0 failing. `npm run test:tz`: 4 failures, all pre-existing on `main` (TD-014).

### MUT-15 — the sidebar is Home / Clients / Income / Settings

| Area | File | What is pinned |
|---|---|---|
| Core shape (AC 1, 2, 8) | `src/components/layout/__tests__/SidebarNav.features.test.tsx` | fresh install: exactly Home, Clients, Income, Settings in DOM (Tab) order, no Main/Workspace/More header; every area on: the core three first, More holds the six in order, Settings last; switching an area on then off adds and removes it below the core with the core link **nodes** identical throughout; Settings is inside `.sidebar-footer`, never `.sidebar-nav`, with all areas off and on |
| Active state (AC 6) | same file | parametrised over `/`, `/clients`, `/clients/c1`, `/income`, `/expenses`, `/documents/d1/edit`, `/retainers`, `/insights`, `/planning`, `/projects/p1`, `/settings/profiles/p1`, `/settings/import`: exactly one link has `active` + `aria-current="page"` and it is the expected entry; nothing active on `/theme-demo` |
| Collapsed mode (AC 7) | same file | four icon links titled with their labels, no labels or headers rendered; the toggle collapses/expands and writes `localStorage.sidebarCollapsed` |
| `+ Add` actions (AC 5) | `layout/__tests__/addMenuActions.test.ts`, `SidebarNav.features.test.tsx`, `TopBar.addMenu.test.tsx` | Income, Client always; Expense / Project appended only while on; all 64 flag combinations keep Income, Client first; both menus render the same order |
| Menu keyboard (D5) | `src/hooks/__tests__/useMenuButton.test.tsx` (11), plus one case in each menu's test | `aria-haspopup`/`aria-expanded`/`aria-controls`; opening focuses the first item (ArrowUp on the button: last); arrows wrap; Home/End; Escape closes and refocuses the button (also when the button has focus); Tab and outside mousedown close, inside mousedown does not; a picked item runs and the menu closes without pulling focus back |
| Redirect on disable (AC 4) | `src/lib/features/__tests__/leaveDisabledArea.test.tsx` (6), `features.test.ts` (`featuresTurnedOff`, 5) | real memory-history router + real `requireFeature`: switching the open page's area off lands on `/` with history length 1 (replace); a core page stays; another area off re-runs the guard and stays; switching on, a non-feature settings change and the first load never call `router.invalidate` (spied before the first render) |
| Onboarding (TD-027) | `src/components/onboarding/__tests__/OnboardingOverlay.projects.test.tsx` (+3) | projects off: two circles numbered 1, 2, none ticked, first current; after the client step, 1 ticked and 2 current; projects on: three circles |
| E2E | `e2e/navigation.spec.ts` (run locally against a worktree dev server) | `/app/` shows the four links in order with no optional or legacy link; each navigates and gets `aria-current="page"` |

Browser check (2026-10-11, dev server): English and Arabic × expanded and
collapsed × no areas and two areas on — core order, More below, Settings in
the footer, active rail on the inline-start edge, collapse chevron direction
in all four direction × state combinations, collapsed toggles in flow with no
overlap. Two-tab check: tab A on `/app/expenses`, tab B switches Expenses off,
tab A's settings query refetches → More loses Expenses and the tab lands on
`/app/` with history length unchanged.

**Baseline after MUT-15 (2026-10-11)**: 134 files, 2,207 passed, 5 skipped,
0 failed (was 130 / 2,149).

### MUT-7 — clients index: who owes me, and who is late

| Area | File | What is pinned |
|---|---|---|
| Payment derivation, extracted (ADR-033) | `src/db/__tests__/aggregations.test.ts` (+9) | `paymentRowsForIncome`: record rows; one entry row for the uncovered received amount; `occurredAt` fallback; nothing for unpaid. `latestPayment`: none → undefined; newest wins; same-day tie → larger amount, then id, whatever the input order. `combineOwed`: sums within a currency only, `[]` when settled. `listByClient`'s 15 existing tests guard the refactor |
| Summary collection fields | `src/db/__tests__/clientRepo.test.ts` (+9) | owed per currency without paid or archived income; settled → `[]` and no overdue age; oldest overdue age, with due-today not overdue; last payment from a partial record; a backdated record beats an older paid entry; deleted records ignored; income saved as paid counts; never paid → undefined; archived clients excluded; `get()` follows payments too. Dates are relative to the real today (no fake timers around Dexie) |
| Row shaping and ordering | `src/components/clients/__tests__/clientIndexRows.test.ts` (14) | settled flag; overdue lists only late currencies; `owedRank` converts rated currencies, keeps unrated ones in their own slot, all zeros when settled; owed desc/asc by rate with settled last; unrated amounts rank after rated; overdue by days; last payment newest first with never-paid last; activity; name; ties name then id in both directions |
| Header | `src/components/ui/__tests__/SortableHeader.test.tsx` (4) | `aria-sort` none, descending, ascending; click reports the field; end alignment and title |
| Page | `src/pages/clients/__tests__/ClientsPage.test.tsx` (18, rewritten from 33) | exact column set; per-currency lines in Owed Now; Overdue amounts plus "oldest Nd"; Settled and dash; last payment date and amount, or Never paid; order hint on the header; default order and `aria-sort`; order flips when the USD rate changes; toggle; each column's order; sort in the URL; ties by name; strip count and per-currency total owed; row click → profile; name is a link; empty, search-empty (translated keys, debounce awaited) and loading states |

The old page suite asserted the name-ascending default and cross-currency
sums, both of which this ticket removes. Its search and empty-state cases were
kept in spirit. Archived-client exclusion is pinned at the repository, where
it happens.

Manual (browser, 2026-10-11, seeded data, 1280px and 1024px, English and
Arabic): order Gamma ₪12,000 > Acme $1,300 + ₪4,200 > Beta $900 > the
settled clients, at a live rate of ₪3.06/$. The strip read $2,200 and
₪16,200 with the overdue parts. The archived client and archived-only debt
were left out. Header clicks and the URL matched. A row opened a profile
that agrees with its index row. No horizontal scroll, and RTL amount columns
sit at the end edge.

**Baseline after MUT-7 (2026-10-11)**: 2,222 unit tests passing, 5 skipped,
0 failing.

### MUT-8 — Home: owed now, needs attention, recent payments

| Area | File | What is pinned |
|---|---|---|
| Needs attention data | `src/db/__tests__/transactionRepo.test.ts` (+5, "as Home's Needs attention") | due today and day 7 in, day 8 out; only before-today is overdue (`daysOverdue` 1 vs undefined); every currency incl. EUR without a filter; oldest first, equal dates by client name; archived entries left out. Dates are relative to the real today via `formatLocalDate` |
| Recent payments data | `src/db/__tests__/paymentRecords.test.ts` (+6, `listRecent`) | empty → `[]`; across clients, newest first, client and what-for named, record and entry rows; client-less income kept unnamed; default limit 10 and a smaller limit; profile scoping; deleted entries and records out, archived entries' payments in |
| Refresh | `src/hooks/__tests__/useQueries.test.tsx` (+1, real Dexie) | Mark paid → `useRecentPayments` shows the payment with no manual invalidation (inherits MUT-3's `['paymentRecords']` prefix, so it passed on first run as a regression guard) |
| Page | `src/pages/overview/__tests__/OverviewPage.test.tsx` (15, new — Home had no test) | block order; Owed now per currency with overdue part; profile-scoped queries; old blocks absent; attention rows in repo order with client, what for, remaining; bucketing (3d overdue, Due today not overdue); day-7 label; row → client or entry drawer; attention empty state; payments rows and navigation; payments empty state; new install → one page action, Add income, no tables; loading → spinner, no onboarding or empty-state flash; onboarding still shown when not skipped |
| Deletion guard | `src/__tests__/noDeadHomeModules.test.ts` (5) | the four deleted component files stay gone; the home barrel exports only the two MUT-8 sections |

Removed with the deleted components: `PredictiveKpiStrip.test.tsx`,
`MonthActualsRow.test.tsx`, `AttentionFeed.test.tsx`,
`AttentionFeed.features.test.tsx` and `src/components/__tests__/KpiCard.test.tsx`
(59 tests).

Manual (browser, 2026-10-11, seeded data, 1280px English, 1024px Arabic):
- Owed now read $3,434 and ₪16,200. The $1,234 above the clients index belongs
  to the archived client (ADR-036 §5), and the archived EUR entry was left out.
- Needs attention listed Gamma 31d, Acme 3d and Beta due in 5d. The 9- and
  10-day items were left out.
- Recent payments listed three rows, newest first.
- A row opened Gamma's profile. No horizontal scroll, RTL stacked to one
  column, and amounts stayed LTR.
- No onboarding flash after the loading fix.

**Baseline after MUT-8 (2026-10-11)**: 2,258 unit tests passing, 5 skipped,
0 failing.

### MUT-37 — operator-only user accounts (`server/`)

Plan: `.claude/designs/mut-37-operator-accounts-tests.md`. Written red first.

| Area | File | What is pinned |
|---|---|---|
| Pure helpers | `src/auth/__tests__/users.test.ts` | email normalisation (trim, NFKC, lower-case, idempotent); 24-char base64url one-time passwords, no repeats in 1,000; argon2id PHC string with the configured m/t/p; verify true/false; salted; malformed stored hash → false |
| Config | `src/__tests__/config.test.ts` | argon2 defaults = OWASP profile 1; anything below is a `ConfigError` naming the variable |
| Storage contract (memory + Postgres) | `src/repositories/__tests__/store-contract-users.ts` | user + first membership in one transaction; unique email; unknown organization → `ForeignKeyViolation` and no user; `setPassword` clears lockout counters; `setStatus`; idempotent `grant` keeps `createdAt`; `revoke` once; organization isolation |
| Routes | `src/__tests__/routes-users.test.ts` | the seven admin routes: 201/200/404/409/422; email normalised on create and lookup; hash never returned; reset invalidates the old password; idempotent disable/enable; audit per member organization; 401 without or with a wrong admin token on all eight route forms; **no password or `$argon2id$` in any log line** at `trace` |
| No self-registration | `src/__tests__/no-self-registration.test.ts` | router and published contract: no path outside `/admin/` matches signup / register / invite / forgot / reset (non-vacuous: >50 paths inspected) |
| CLI | `src/scripts/__tests__/users-cli.test.ts` | create / grant / revoke / rotate / disable / enable against the in-process app; password printed exactly once; no token → non-zero, no secret; server error codes surfaced; unknown subcommand → usage |

**Baseline after MUT-37 (2026-10-11)**: server 363 passed, 8 skipped without a
database; **410 passed, 0 skipped** with `npm run test:db` against an isolated
`mutaba3a_test_mut34` database (users contract green on Postgres). Root app
unchanged: 2,149 passed, 5 skipped. One pre-existing flake seen
under full-suite load: `routes-m6` "lists the organization's events by entity"
(TD-040), never reproduced in isolation (0/20).

### MUT-38 — session auth beside API keys (`server/`)

Plan: `.claude/designs/mut-38-session-auth-tests.md`. Written red first (57 failing before implementation).

| Area | File | What is pinned |
|---|---|---|
| Pure helpers | `src/auth/__tests__/sessions.test.ts` | 43-char tokens; HMAC digest per pepper; `__Host-` name only when Secure; trusted-hop client IP (forged leftmost ignored); same-origin rule; throttle locks on the 5th failure, unlocks at 15:00, forgets old failures |
| Config | `src/__tests__/config.test.ts` | pepper required ≥ 32; idle/absolute/hops bounds and defaults; optional portal origin |
| Storage contract (memory + Postgres) | `store-contract-sessions.ts` | create/find by digest; unique digest; FK user; touch; revoke wins once; `revokeAllForUser` counts only live ones; failed/success sign-in bookkeeping; audit actor `USER` |
| Routes | `src/__tests__/routes-sessions.test.ts` | cookie attributes; Me body without the token; four refusals identical with exactly one argon2 verify each; dummy hash parameters; lockout + one `user.locked_out` + unlock after 15 min; unknown emails lock identically; per-IP 429; cross-site sign-in and sign-out refused; `/v1/me` writer of record and access; idle and absolute expiry; sign-out revokes server-side; reset/disable/explicit revoke end sessions; both credentials refused; profile header 422/200/404s incl. removed membership; lazy posting attributed to `SYSTEM`; session rate limit; token, digest and password never logged |
| Route security | `src/__tests__/route-security.test.ts` | generated from the published document: every `/v1` operation declares principals (only sign-in is public); exactly 22 operations accept sessions; a session is refused on every key-only operation and let through on every session operation; a key is refused on both identity routes; every key-reachable operation enforces a scope |
| Logger | `src/__tests__/logger.test.ts` | 10 sensitive keys × depths 0–3, request cookie, response Set-Cookie |

**Baseline after MUT-38 (2026-10-11)**: server `npm test` 466 passed, 9 skipped; `npm run test:db` 520 passed.

### MUT-39 — server-enforced writability (`server/`)

Plan: `.claude/designs/mut-39-writability-tests.md`. The guard and drift tests were written red first (in the WIP commit); the route tests are derived from the matrix and mutation-checked.

| Area | File | What is pinned |
|---|---|---|
| Store guard | `src/auth/__tests__/store-guard.test.ts` | `STORE_ACCESS` = the runtime store's methods exactly; every write names a matrix row; the operator set by name; each method × {session/Malafat, session/personal, key} decided from the matrix; expenses: session yes, key no; the proxy refuses before the store, `unguarded` reaches the base, provisioning refused under a guard, pass-through without a guard or outside a request |
| Matrix drift | `src/__tests__/writability-drift.test.ts` | brief §5 block ↔ `WRITABILITY_MATRIX`, cell by cell, 10 rows, local column `device` |
| Routes from the matrix | `src/__tests__/writability-routes.test.ts` | every scoped operation: scopes are matrix rows, granted by each declared principal's column; every key-only operation × session naming a Malafat-fed / personal / non-member profile → READ_ONLY_PROFILE `{domain, MALAFAT \| null}` or PRINCIPAL_NOT_ACCEPTED, nothing written; session list reads 200; AC writes (agreement, installment trigger, credit, payment, customer); `unguarded(`/`lazyPostingOf(` call sites; 7 lazy-posting reads post once as SYSTEM, no other read writes; no cross-profile id reaches any store call |
| Route security | `src/__tests__/route-security.test.ts` | key-only operations: READ_ONLY_PROFILE on Malafat writes (>20), PRINCIPAL_NOT_ACCEPTED elsewhere; every key-reachable operation has tagged scopes |

### MUT-42 — expenses on the hosted ledger (`server/`)

Plan: `.claude/designs/mut-42-hosted-expenses-tests.md`. The tests were written red first; the closures were mutation-checked.

| Area | File | What is pinned |
|---|---|---|
| Storage contract (memory + Postgres) | `store-contract-expenses.ts` | full-field round trip (bigint); organization scoping; newest-first `(occurredOn, id)` paging with same-date rows; every filter; optimistic update with null/absent semantics; soft delete twice; category name unique case-insensitively; archive and restore; seeding once under a race; receipts pending → READY → soft delete (one or all) |
| Pure units | `expenses/__tests__/{summary,presets,cursor}.test.ts`, `rules.test.ts`, `api-key.test.ts` | per-currency blocks with ordered breakdowns; preset parity with the offline source; cursor round-trip and refusals; `checkFile`/`receiptStorageKey`; key vocabulary unchanged; expense scopes session-only |
| Guard | `store-guard.test.ts` | `{ read }` decided per column; all 17 expense methods in `expenses`, refused to the key, allowed to a session |
| Routes | `routes-expenses.test.ts` | MUT-39's carried criteria (session write on a Malafat-fed profile; key refused on all 13 operations); exact wire shape; idempotent replay/reuse; 9 validations; links and mismatch; archived links; PATCH (If-Match, null, currency immutable, archived category); delete; paging and filters on a personal profile; receipt flow, TTL, incomplete/mismatch, cap, M6 rules, 503; seeding (locale, preset per writer, once, SYSTEM); category CRUD and conflict; summary default month, inclusive range, `END_BEFORE_START`; USER audit |
| Invisible to Malafat | `expenses-invisible.test.ts` | canary sweep over every key-readable operation × every canary id; `/v1/audit` excludes expense types; idempotency namespaced (lookup 404, no collision, digest ≤ 128) |
| Inventory | `route-security.test.ts`, `writability-routes.test.ts` | 13 expense operations session-only; 25 session GETs; the category list is the one read that writes (seed) |

### MAL-1118 — personal expense-category preset (`server/`)

Tests written red first (ADR-066).

| Area | File | What is pinned |
|---|---|---|
| Pure unit | `expenses/__tests__/presets.test.ts` | `presetFor` for Malafat-fed (law-firm), personal (personal, en and ar) and other firms (general); Malafat beats the personal mark; `PERSONAL_PRESET` order, Other last, every Arabic name present, hex colours; every preset's names distinct under `categoryNameKey` in both languages (a clash would be dropped silently by the Postgres seed's `skipDuplicates`). Parity with the offline source still covers general and law-firm only; the law-firm list is the general list, then the six firm costs, Other last (ADR-066 amendment, 2026-10-22) |
| Routes | `routes-expenses.test.ts` | a real personal profile (`/admin/v1/users` → `personalProfile.id`) seeds the personal preset in English and in Arabic, once, as SYSTEM, audit `{ preset: 'personal', count: 10, locale }`; a firm with no Malafat link keeps general (renamed from the mislabeled "personal profile" test) |

### MUT-59 — repair of a database that applied the original M7 (`server/`)

`src/repositories/__tests__/migration-mut59.test.ts`, Postgres only (`npm run test:db`), on scratch databases built with `prisma db execute` from every migration, with M7 replaced by its original (`fixtures/m7_fee_proposals.acb1144.sql`):

- **Repair:** every M7 status mapped (`CONVERTED` dated and priced from its agreement); version bumped; one `SYSTEM` `fee_proposal.repaired` row per touched proposal, with the exact old values; columns dropped; no drift against `schema.prisma`; the M8 store lists every row and approves a formerly client-approved one.
- **Idempotent:** a second run changes nothing.
- **Refusals:** both cases abort with `MUT-59 repair refused`, leaving the enum, columns, rows and audit untouched.
- **Fresh database:** a no-op.

Rehearsed once by hand, the way production deploys: `migrate deploy` of the acb1144 history, then of `main`. That included a refusal and the `migrate resolve --rolled-back` recovery.

### MUT-43 — the hosted portal (root package)

Plan: `.claude/designs/mut-43-hosted-portal-tests.md`. Tests were written before the code they pin, except the shell's CSS.

| Area | File | What is pinned |
|---|---|---|
| Build target | `scripts/__tests__/vite-config.test.ts` | web and desktop configs equal a snapshot taken before the hosted branch existed; hosted: `dist-hosted`, own public dir, no PWA plugin, entry emitted as `index.html`, `/v1` proxied |
| Bundle rules | `scripts/__tests__/check-bundles.test.ts` | each portal marker in a local bundle; IndexedDB / Dexie / service worker and each en/ar self-service string in the portal; "sign in" and `تسجيل الدخول` not mistaken; origins extracted and diffed |
| Lint guards | `scripts/__tests__/hosted-lint.test.ts` | every forbidden import and `Number`/`parseFloat`/`parseInt`/unary `+` fire under `src/hosted`; the i18n core and UI kit are allowed; the app is unaffected |
| i18n | `src/lib/i18n/__tests__/{core,plural}.test.*`, `src/hosted/i18n/__tests__/*` | the app provider behaves as before the split; CLDR forms en/ar; full-tree en/ar parity with plural rules; `common.*` pinned to the app; E4 precedence |
| Client | `src/hosted/api/__tests__/client.test.ts` | credentials, no `Authorization`, profile header only on scoped calls, query encoding, envelope → `ApiError`, `Retry-After`, `UNKNOWN`/`NETWORK`, one 401 handler, never on sign-in |
| Auth states | `src/hosted/session/__tests__/{auth-states,safeNext}.test.*` | S1–S13 and E1–E4 of the addendum, including the cache cleared before sign-in renders, the broadcast, and the sign-in form surviving a late announcement |
| Views | `src/hosted/pages/__tests__/views.test.tsx` | each view's states; the stale-figure AC; strip, sort and the D13 currency rule; filters as one URL object with `replace`; cursor "show more"; allocations; signed-URL download and no preview; read-only reasons for both writers; switcher chips, sources, footer and no cross-profile figures |
| Formatting | `src/hosted/format/__tests__/format.test.tsx` | exact decimal formatting (no float), zero spellings, LTR isolation, calendar dates never shifted, instants in the organization zone |

Also run once by hand against the real API on a scratch database (2026-10-11): wrong then right password, every view, allocations, the switcher to an expenses-only profile, Arabic, phone width, sign-out, and an operator `revoke-sessions` landing on the expired note with `next` kept. Two bugs found there are now covered (see CHANGELOG).

**Baseline after MUT-43 (2026-10-11)**: root `npx vitest run` 151 files, 2462 passed, 5 skipped; `npm run test:bundles`, `npm run hosted:types:check`, `npm run typecheck` (both programs), `npm run lint` (0 errors) and `npm run build` pass. The server package is unchanged.

### MUT-44: hosted expense capture

Plan: `.claude/designs/mut-44-expense-capture-tests.md`.

| Area | File | What is pinned |
|---|---|---|
| Shared schema | `src/components/expenses/__tests__/expenseFormSchema.test.ts` | the base schema's validation matches local's pre-extraction behaviour exactly (no regex on amount); `DECIMAL_AMOUNT` accepted/rejected shapes |
| Shared form | `src/components/expenses/__tests__/ExpenseFormFields.test.tsx` | field order; currency options given, not hardcoded; `amountInputMode` swaps `type`/`dir`/`inputMode`; required-category error; an omitted `projectField` renders nothing |
| Local extraction regression | `src/components/__tests__/ExpenseDrawer.projectField.test.tsx` (unmodified), `ExpenseDrawer.oneTimeFields.test.tsx` (new) | the pre-existing test passes byte-for-byte; amount persists as `amountMinor`, currency/date/title/category-required/notes round-trip through the real drawer and Dexie |
| Hosted client | `src/hosted/api/__tests__/client.test.ts` | `idempotency-key` on create, `if-match: <version>` on update, every expense/category/receipt operation hits the right path/method |
| Pickers | `src/hosted/components/__tests__/{ClientPicker,ProjectPicker}.test.tsx` | options from the directory query; no "create new" branch ever renders |
| Error mapping | `src/hosted/components/__tests__/expenseApiErrors.test.ts` | every MUT-42 `VALIDATION_FAILED` reason → its field with `type: 'manual'`; `CONFLICT`/network/non-`ApiError` → toast |
| Hosted drawer | `src/hosted/components/__tests__/ExpenseDrawer.test.tsx` | decimal-text amount input (`dir="ltr"`); Idempotency-Key on create; the loading gate blocks partial data in edit mode; a field error renders and does not close the drawer; Escape and overlay-click close; receipts section only in edit mode |
| Receipts | `src/hosted/components/__tests__/ReceiptUploader.test.tsx` | start → PUT (with the server's own headers, `credentials: 'omit'`) → complete; type/size rejected client-side before any call; the 10-cap counts only `READY` |
| Expenses list | `src/hosted/pages/__tests__/ExpensesList.test.tsx` | populated row shape; empty state with a "Record expense" action; row click and the header button open the drawer with the right search params; sidebar nav entry |

**Baseline after MUT-44 (2026-10-11)**: root `npx vitest run` 160 files, 2537 passed, 5 skipped; `npm run test:bundles` (after adding `json-schema.org` to the hosted allowlist), `npm run typecheck` (both programs), `npm run lint` (0 errors, 17 pre-existing warnings unrelated to this ticket) and `npm run build` pass. The server package is unchanged.

### MUT-18/19/20/21: payment dates, and closing out three already-fixed test tickets

MUT-19, MUT-20 and most of MUT-21 were found already fixed on `main` before any
code changed — see ADR-038 and the CHANGELOG entry for what was verified
rather than rebuilt. Only MUT-18 (payment dates) and MUT-21's missing
due-tomorrow boundary case needed new code/tests.

| Area | File | What is pinned |
|---|---|---|
| Repository | `src/db/__tests__/transactionRepo.test.ts` (`markPaid`) | backdated `paidAt` stored verbatim; defaults to today when omitted; a payment near a month boundary buckets under the month it was received; a future-dated `paidAt` is rejected |
| Repository | `src/db/__tests__/partialPayment.test.ts` (`recordPartialPayment`) | same four cases for partial payments, plus: a transaction's `paidAt` after two payment records reflects the *later* record's date, not the instant the recalculation ran |
| Repository | `src/db/__tests__/paymentRecords.test.ts` | `paymentRecordRepo.create`/`.update` reject a future `paidAt`; a same-day timestamp with a time component is accepted (date-only comparison, not a full-timestamp one) |
| Hook | ~~`src/hooks/__tests__/useIncomeQueries.test.tsx` (`useMarkIncomePaid`)~~ | ~~`{ id, paidAt }` forwards both fields to the repository; omitting `paidAt` forwards `undefined` (repository default applies)~~ (hook and test deleted, MUT-98 — no app caller outside tests; `transactionRepo.markPaid` itself stays covered by the Repository row above) |
| Drawer | `src/components/drawers/__tests__/PartialPaymentDrawer.test.tsx` | ~~"Mark fully paid" records under today by default and under a backdated date when the field was changed first~~ (button removed by MUT-86, ADR-047; the backdated-date case now runs through Record Payment); a future-dated "Record Payment" is rejected inline with no mutation call |
| Client profile | `src/pages/clients/__tests__/ClientDetailPage.test.tsx` | the work-section "Mark Paid" row action opens the payment drawer and does **not** call the mark-paid mutation directly |
| Income page | `src/pages/income/__tests__/IncomePage.test.tsx` | due-tomorrow is asserted not-overdue (the boundary case MUT-21's acceptance criteria named but the existing fix had not added) |

No test file exists for `TransactionsPage` or `ClientWorkSection` as a whole
(their Mark Paid wiring is exercised only indirectly, via `ClientDetailPage`'s
test of the shared section and via reading the source for `TransactionsPage`)
— a pre-existing coverage gap, not introduced by this ticket.

**Baseline after MUT-18/19/20/21 (2026-10-11)**: root `npx vitest run` 160
files, 2555 passed, 5 skipped; `npm run typecheck`, `npm run lint` (0 errors,
20 pre-existing warnings unrelated to this ticket) and `npm run build` pass.

### MUT-45: serve the hosted portal

No separate test-plan artifact — scope is server-only (static serving, SPA fallback, CSP, config), not a new feature surface.

| Area | File | What is pinned |
|---|---|---|
| Portal serving | `server/src/__tests__/portal.test.ts` | `/assets/*` immutable caching **only on an actual hit**; a stale/nonexistent hashed asset falls back to the SPA shell with `no-store`, never a year-long cache of a broken response; a root-level public file (favicon) served as itself, never immutable-cached; client-side routes fall back to `index.html` without immutable caching; `/health`, `/ready`, `/openapi.json`, unknown `/v1/*` and unknown `/admin/*` paths are never caught by the fallback; CSP header on both API and portal responses; disabled (`portal` omitted) leaves every other test file's behavior unchanged |
| Config | `server/src/__tests__/config.test.ts` | `PORTAL_DIST_DIR` optional, defaults to unset, rejects an empty string |
| Smoke | `server/src/__tests__/smoke.test.ts` | `GET /` (hosted portal) check: 200, `text/html`, CSP present; fails cleanly (not a crash) when no portal is configured, matching a pre-MUT-45 deployment shape |

Verified against the real built artifact, not only the fixture: built `dist-hosted/` with `npm run build:hosted`, built the Docker image, booted it, and curled `/`, `/assets/<real hashed file>` (immutable), `/assets/<fake-stale-hash>.js` (falls back to the shell, `no-store`), `/favicon.svg` (`no-store`), a client-side route, `/v1/bogus` (401, unauthenticated) and `/admin/bogus` (404, valid token) — all matched the unit-test expectations exactly, both before and after the `/qa-reconcile` fix below.

**Found and fixed during `/qa-reconcile` (2026-10-11)**: the original immutable-caching middleware keyed on the URL prefix (`/assets/*`) alone, before checking the file existed — a stale/rotated hashed asset fell through to the SPA shell but kept the immutable header, so a browser or CDN would cache that broken response for a year. Caught by directly probing the running app (not just reading the fixture tests), confirmed against the real Docker image, fixed, and re-verified both ways. Also surfaced along the way: `serveStatic`'s `onFound` callback fires after it has already built its `Response`, so `c.header()` inside it is silently dropped — see `.claude/PATTERNS.md`.

**Baseline after MUT-45 (2026-10-11)**: server `npm test` 1071 passed, 11 skipped; `npm run typecheck` and `npm run lint` pass. Root `npm run build:hosted` and a local `docker build`/`docker run` round-trip verified by hand twice (see above). No Terraform changes (`terraform validate` passes; `terraform plan` is a no-op for this ticket).

**Baseline after MUT-59 (2026-10-11)**: server `npm test` 1056 passed, 11 skipped; `npm run test:db` 1122 passed.

**Baseline after MUT-42 (2026-10-11)**: server `npm test` 1056 passed, 10 skipped; `npm run test:db` 1117 passed; the migration applies from an empty database with no drift.

**Baseline after MUT-39 (2026-10-11)**: server `npm test` 924 passed, 9 skipped; `npm run test:db` 978 passed (after re-migrating the local test database).

### MUT-5 — the income entry is the work record (2026-10-11)

Brief: `.claude/designs/mut-5-income-fast-path.md`; plan: `.claude/designs/mut-5-income-fast-path-tests.md`. Written test-first, apart from the drawer. Its 41 tests were written after the restructure, then run against the old drawer: 35 failed there and 6, the preserved behaviours, passed.

| File | Type | Tests | Covers |
|---|---|---|---|
| `src/lib/__tests__/utils.test.ts` (extended) | Unit | +27 | `parseAmountInput`: ASCII, grouped thousands, decimals, Arabic-Indic and Extended digits, Arabic separators, currency symbol/code, bidi marks, NBSP. Ambiguous input → null. Arabic digits in the lenient wrappers and `formatCurrencyInput` |
| `src/lib/__tests__/incomeEntry.test.ts` (new) | Unit | 27 | `buildIncomeCreate`/`buildIncomeUpdate` for every status transition, with keys asserted absent rather than undefined, and record-backed edits writing no payment fields; `isBelowRecordedTotal`; `shouldExpandDetails`; `resolveDefaultCurrency` |
| `src/db/__tests__/paymentRecords.test.ts` (extended) | Integration (Dexie) | +6 | `transactionRepo.update`: an amount below the recorded total is rejected and nothing is written; a cut to the total → paid; raised → unpaid with the difference; an unchanged amount → no recalc; no records → no guard; deleted records ignored |
| `src/components/ui/__tests__/EntityTypeahead.test.tsx` (extended) | Component | +9 | Keyboard contract: highlight on typing, clear drops it, Enter picks the first match or a lone create option, Enter on a closed or empty list submits the form, Escape stays inside the list, Tab closes without picking |
| `src/components/ui/__tests__/ClientTypeahead.test.tsx` (extended) | Component | +4 | Exact name picked on blur; a partial name is reported as pending; a create pick counts as picked at once, with `onCreatingChange` true → false; pending is cleared after a pick and after clearing |
| `src/lib/i18n/__tests__/incomeDrawerKeys.test.ts` (new) | Unit | 3 | The ten new keys exist and aren't empty in en and ar; `{amount}` survives in both |
| `src/hooks/__tests__/useQueries.test.tsx` (extended) | Hook (real Dexie) | +2 | A drawer create/update refreshes `useIncome` and `useReceivables` |
| `src/components/__tests__/IncomeDrawer.test.tsx` (rewritten) | Component | 41 | Every MUT-5 criterion: fast path; More details contents; the 3-field save with defaults; the defaults line; profile currency and following it; EUR; LTR amount group; client prefill or none; amount required/invalid/zero/Arabic digits; unpicked client; Escape; focus order; status inside More details; reopening on an invalid hidden field; profile up front when unresolved; edit load and expansion rules; paid → invoiced; lock regression; payment data on edit, both record-less and record-backed; the MUT-16 project switch |
| `e2e/income-fast-path.spec.ts` (new) | E2E (Playwright, Chromium) | 2 | title, Tab, amount, Tab, new client, Enter, Enter saves (the entry shows on the client page); Escape keeps the drawer. Passed 10/10 and 6/6 with `--repeat-each` against the worktree dev server |

**Manual (in-app browser, port 5191, English and Arabic):**
- keyboard-only create, which found the Enter-Enter race (fixed);
- the RTL amount group and the defaults line, which found the `:lang(ar)` override and a bidi reorder (both fixed);
- payment-drawer prefix styling, with Arabic digits accepted;
- a record-backed edit: status read-only, the hint, and the below-recorded error in Arabic;
- the client page refreshing after a save.

**Gate (2026-10-11):**
- `npm run lint`: 0 errors, 16 warnings (main has 20).
- `npx tsc -b`: clean.
- `npx vitest run`: 162 files, 2,642 passed, 4 skipped. The baseline was 2,539 passed and 5 skipped; the edit-mode drawer test is un-skipped.
- `npm run test:tz`: only the 3 TD-014 failures, identical on main.
- `npm run build`: OK. Its `@media` warning comes from the existing `.print-header` rule.

**Pre-landing review fixes (2026-10-11):** each new test was shown failing first, except the regression pins noted.

| File | Added | Covers |
|---|---|---|
| `src/lib/__tests__/utils.test.ts` | +22 | Refused: letter suffixes ("2k", "50%", "5 ألف", "10O", "1e3"), "0,500", "100 50", "1 2 3", more than 2 decimals, unsafe integers. Accepted: currency codes either side, NBSP / narrow-NBSP grouping. Half-up string rounding for the lenient wrappers. |
| `src/lib/__tests__/incomeEntry.test.ts` | +4 | A Received save leaves `dueDate` out of the write on create, paid → paid and record-backed edits; an unpaid save that empties the field still clears it. |
| `src/db/__tests__/paymentRecords.test.ts` | +4 | `transactionRepo.update` strips and re-derives payment state on a record-backed entry; rejects a currency change with records and allows one without; lets a legacy overpaid entry be retitled. |
| `src/components/ui/__tests__/EntityTypeahead.test.tsx` | +7 (1 rewritten) | Prefix-first highlight; select-only single option; Enter held on unmatched text and after Escape; Enter held with `aria-busy` while an async pick runs; Enter submits after tab-in with nothing typed; `aria-controls` / `aria-activedescendant`. "Selects the only option with nothing typed" was rewritten to "Enter goes through". |
| `src/components/ui/__tests__/ClientTypeahead.test.tsx` | +1 | A failed create keeps the typed name unpicked, with `onCreatingChange` going true then false. |
| `src/components/__tests__/IncomeDrawer.test.tsx` | +9 | A queued save during a client create and its failure path (regression pins, green on the typeahead fix); the records-loading gate; the currency lock; currency kept on edit and duplicate (pins); the refused-save toast; the legacy retitle; a missing entry never created. The 30ms sleeps are replaced by settle signals. |
| `src/hooks/__tests__/useQueries.test.tsx` | +2 | Each money key is invalidated once per payment save; an edit invalidates `['transactionDisplay']`. |
| `e2e/income-fast-path.spec.ts` | +1 (1 updated) | Arabic: the amount group's computed direction is LTR and the prefix sits left of the input. This fails without the CSS fix. The keyboard spec waits for `aria-busy` to clear before the saving Enter. |

**Adversarial re-review fixes (2026-10-11):** every new test was shown failing first; the `£`/one-token and "types again" cases are guards.

| File | Added | Covers |
|---|---|---|
| `src/services/__tests__/paymentRequestService.test.ts` (new) | 4 | Record Payment pays a fresh and a part-paid receivable (status, `paidAt`, received); an update reaches the receivable; a refused currency change leaves the document untouched. |
| `src/components/ui/__tests__/EntityTypeahead.test.tsx` | +5 | A held Enter submits once the pick is saved; typing again drops it; a pick resolving `false` drops it and makes Enter retry; Enter after Escape picks on the next Enter; a consumer `autoHighlight`. |
| `src/components/ui/__tests__/{Client,Project,Vendor}Typeahead.test.tsx` | +1 each | A failed create over a picked client keeps the typed name; a failed project create empties the box (final pass); the vendor alias match is highlighted over a prefix match. |
| `src/lib/__tests__/utils.test.ts` | +22 | Bidi embeddings/isolates stripped; two tokens, `£`, `GBP` and over-long input refused; a 50k-space paste parses in linear time (3.4 s before); `amountInputCurrency` for every token form and for no token. |
| `src/components/__tests__/IncomeDrawer.test.tsx` | +4 (1 updated) | A mismatched currency symbol is refused and opens More details; switching the currency clears it and saves; a matching symbol saves; a failed records load shows the notice and Try again recovers. The recorded-total message now expects FSI. |
| `src/lib/i18n/__tests__/incomeDrawerKeys.test.ts` | +1 | Three new keys in both locales; `{typed}`/`{currency}` survive. |
| `src/sync/core/__tests__/synced-transaction-update.test.ts` (new; deleted with device sync by MUT-73) | 3 | Requested fields logged on a record-less entry; refused payment fields not logged; a derived status change logged. |
| `src/lib/__tests__/queryClient.test.ts` (new) | 2 | A local query and a mutation settle while `onlineManager` is offline. |
| `src/hooks/__tests__/useFxRate.test.tsx` | +1 | Offline, the FX query waits instead of fetching or erroring, and loads once online. |
| `e2e/income-fast-path.spec.ts` | +1 | Enter, Enter straight away creates the client and saves the entry; it fails with the replay disabled. |

**Final verification pass (2026-10-12):** each test was shown failing first, apart from the "still rejects tomorrow" guard.

| File | Added | Covers |
|---|---|---|
| `src/db/__tests__/paymentRecords.test.ts` | +3 | In New York at 21:30 (already tomorrow in UTC) `create` and `update` accept `new Date().toISOString()`; a timestamp whose local day is tomorrow is still rejected. The clock and `process.env.TZ` are set per test (`atInstantIn`). |
| `src/services/__tests__/paymentRequestService.test.ts` | +1 | Record Payment as the document page calls it (`new Date().toISOString()`) pays the receivable in the evening west of UTC. |
| `src/components/ui/__tests__/EntityTypeahead.test.tsx` | +1 | A box a failed pick emptied highlights nothing and lets Enter through. The `renderTypeahead` helper is now controlled, like every real picker. |
| `src/components/ui/__tests__/ProjectTypeahead.test.tsx` | 1 changed | A failed project create empties the box. |

### MUT-75 — the landing page story (epic MUT-74)

Test plan: `.claude/designs/mut-75-landing-story-tests.md`.

| Area | File | What is pinned |
|---|---|---|
| Structure | `src/pages/landing/__tests__/LandingPage.test.tsx` | `main` holds exactly hero, three chapters, privacy, get-it, faq in order, then the footer; the two-beat h1; each chapter's h2 |
| Honesty | same | no Buy / $49 / Universal / Intel in `main` (EN), no شراء / 49 (AR); "Free during early access"; Windows link only when `hasWindowsBuild`, otherwise a plain "isn't in this release" note; Mac says Apple Silicon; downloads still offered while the release is unknown |
| FAQ | same | exactly six disclosure buttons with `aria-expanded`/`aria-controls`/`hidden`; the data-loss warning appears once, inside the backup answer; the currency answer names all three currencies |
| Language | same | Arabic sets `dir="rtl"` and renders the Arabic h1; no raw `landing.` key in EN or AR; the payment chapter shows the app's own Record Payment label |
| Copy | `src/pages/landing/__tests__/landingCopy.test.ts` | `landing.*` key sets identical in en/ar; `CURRENCY_NAME_KEYS` covers USD/ILS/EUR (and `Record<Currency, …>` makes a missing one a compile error) |

Checked by hand in the browser pane (2026-10-11): 1440/1024/375 widths in EN and AR, live release v0.0.65 (no Windows build) showing the unavailable note, no horizontal scroll at 375.

**Baseline after MUT-75 (2026-10-11)**: root `npx vitest run` 162 files, 2574 passed, 5 skipped; `npm run typecheck`, `npm run lint` (0 errors, 17 pre-existing warnings in untouched files) and `npm run test:bundles` (web, desktop, hosted builds + bundle check) pass.

### MUT-76 — the landing hero (epic MUT-74)

Test plan: `.claude/designs/mut-76-landing-hero-tests.md`.

| Area | File | What is pinned |
|---|---|---|
| Device | `src/lib/__tests__/platform.test.ts` › `detectDevice` | Mac, Windows, iPhone, iPad-as-Mac (touch), Android-with-Linux-UA, desktop Linux, ChromeOS, empty signals |
| CTA rule | `src/pages/landing/__tests__/heroCta.test.ts` | mac/windows(+build)/everything-else → web; the alternative link; the sample list adds up per currency and is ranked |
| Hero | `src/pages/landing/__tests__/HeroSection.test.tsx` | exactly one `.hero-cta-primary` per device with the right href/label; Windows without an installer → web app; no `<img>`; Owed Now + sample clients present; animating digits `aria-hidden` with an `.sr-only` final value each |
| Count-up | `src/pages/landing/__tests__/useCountUp.test.ts` | reduced motion → target immediately; 0 → target over the duration with a stepped frame clock; a re-render doesn't restart it |
| Motion pref | `src/hooks/__tests__/usePrefersReducedMotion.test.ts` | reads the query, follows change events, unsubscribes on unmount, false without `matchMedia` |

Checked by hand (2026-10-12): Mac pane → Mac button; mobile emulation (Android UA) → web app + desktop link; 1280 EN/AR light/dark; 375 no horizontal scroll.

**Baseline after MUT-76 (2026-10-12)**: root `npx vitest run` 166 files, 2607 passed, 5 skipped; `npm run typecheck`, `npm run lint` (0 errors, 17 pre-existing warnings) and `npm run test:bundles` pass. Incidental: `utils.test.ts` › `todayISO` no longer fails between local midnight and the UTC rollover.

### MUT-78 — the visitor sample entry (epic MUT-74)

Test plan: `.claude/designs/mut-78-sample-entry-tests.md`.

| Area | File | What is pinned |
|---|---|---|
| Entry and exit (fake-indexeddb) | `src/demo/__tests__/visitorSample.test.ts` | empty database → sample on the business with clients owing, session recorded; second entry doesn't re-seed; own data → nothing written; areas switched on quietly (no notice) and remembered; a session without its rows re-seeds; leaving removes `demo_` rows and session additions (client, entry, payment record), switches the areas off, clears the session; older (restored) rows survive; `countSessionAdditions` counts only session rows |
| Seed | `src/demo/__tests__/seedDates.test.ts` | `notAfter`; no payment after now, no expense after today; one default, never a second next to an existing one |
| Hook | `src/demo/__tests__/useVisitorSample.test.tsx` | under `<StrictMode>`: enters once, ends `active`, selects the sample business, strips `?sample=1`; no parameter → nothing |
| Bar | `src/components/ui/__tests__/SampleDataBar.test.tsx` | message; hidden outside a session; leaves at once with no additions and navigates home; asks with the count when there are additions; "Keep looking" cancels; confirming leaves |
| Welcome | `src/components/modals/__tests__/WelcomeModal.sample.test.tsx` | opens on a first run; stays closed while the sample is prepared |

Checked by hand in the browser (2026-10-12) from a cleared origin: landing → "Or use it in your browser" → Clients of the sample business, no dialog, only the sample bar; "Start with your own" → Home with the Welcome dialog, database empty, all six areas off, session cleared. The StrictMode bug (stuck on "Setting up the sample…") was found this way and is now pinned.

**Baseline after MUT-78 (2026-10-12)**: root `npx vitest run` 171 files, 2630 passed, 5 skipped; `npm run typecheck`, `npm run lint` (0 errors, 17 pre-existing warnings) and `npm run test:bundles` pass.

### MUT-80 — drawers on springs (epic MUT-74, ADR-044)

Test plan: `.claude/designs/mut-80-drawer-springs-tests.md`. The tests were written before the code. Five deliberate mutations were each caught: no interrupt, no snapshot, no StrictMode guard, no focus return, and no dismissed flag. The StrictMode test had to be tightened to catch its mutation.

| Area | File | What is pinned |
|---|---|---|
| Physics | `src/lib/motion/__tests__/physics.test.ts` | Projection (1000 px/s → 499 px); rubber band (0.55 near the edge, bounded, signed, inverse round-trips); response 0.3 / ζ 1 → k ≈ 438.65, c ≈ 41.89; velocity over the last 100ms, zero for a pause or shared timestamps |
| Gesture rules | `src/components/ui/drawer/__tests__/drawerGesture.test.ts` | 10px hysteresis, with ties going to scroll; RTL closing axis; the display offset is capped at the exit distance and rubber-banded past open; release by projected momentum (half stays open, a flick from 60px closes); overlay opacity; no-drag targets |
| Snapshot | `src/components/ui/drawer/__tests__/exitSnapshot.test.ts` | Values, selection and checks copied; `aria-hidden` + `inert` + no pointer events; attached where the original was (or appended); scroll restored; removed |
| Frame | `src/components/ui/drawer/__tests__/DrawerFrame.test.tsx` | Named dialog; synchronous `onClose`; enter from the edge to rest with no inline transform; a snapshot exit in LTR and RTL; none under StrictMode or without layout; reduced-motion fades; drag past half → `onClose` after the exit; short drag → spring back; 1:1 tracking and overlay at 0.5; vertical and field presses ignored; caught mid-exit → stays open; focus in, autofocus kept, Tab wrap, return to trigger, not stolen back |
| Focusables | `src/lib/dom/__tests__/focusable.test.ts` | Order; disabled, `tabindex=-1`, hidden inputs and `[hidden]` skipped |
| Real browser | `e2e/drawer-motion.spec.ts` | Escape: the dialog is gone at once, and the snapshot slides right past 400px and is removed. A 120px drag springs back; a 320px drag closes. In Arabic the panel is at x = 0 and a drag left closes it. |

Not covered: touch on a real device (Playwright drove a mouse), and trackpad swipes (out of scope). The hidden preview pane pauses `requestAnimationFrame`, so motion was checked in Playwright, not in the pane.

**Baseline after MUT-80 (2026-10-12, before merging main)**: root `npx vitest run` under Node 22: 187 files, 2923 passed, 4 skipped. `npm run typecheck` and `npm run lint` (0 errors) pass, the 3 new Playwright specs pass, and `npm run test:bundles` passes.

**After merging main** (TD-009's drawer naming and the release front door): the two `Drawer.tsx` conflicts resolved to the `DrawerFrame` wrappers, whose shell carries TD-009's `aria-labelledby`, `common.close` and `aria-hidden` icon. Typecheck passed, and lint reported 0 errors. All 22 Playwright specs pass, including axe on every surface and main's new `Drawer.test.tsx` files. A full vitest run at load average ~45 (other sessions) timed out 4 heavy tests, each at about 5s. Every file that timed out passed when re-run alone (2,941 tests across both runs; no assertion failed).

### MUT-79 — app frame: nothing floats over content (epic MUT-74)

Test plan: `.claude/designs/mut-79-app-frame-tests.md`.

| Area | File | What is pinned |
|---|---|---|
| Dialog mode | `src/hooks/__tests__/useMenuButton.test.tsx` | `aria-haspopup="dialog"`, `role="dialog"`, `aria-controls`. Opening focuses the first enabled control, or the panel when there is none. Tab between controls stays open; Tab past the last, or Shift+Tab past the first, closes. Arrows don't move focus. Escape refocuses the button. An outside press closes, an inside one doesn't. The menu-mode tests are unchanged. |
| FX readout | `src/components/layout/__tests__/FxRateReadout.test.tsx` | `$1 = ₪3.06`, named "Exchange rate: …", a dash with no rate. Dialog "Exchange rate": both rates at 4 decimals, their sources, the rate date and the update time; no date lines when unavailable. Refresh is focused on open, refetches both, and is disabled while loading. Escape refocuses the readout. |
| Popover placement | `src/components/layout/__tests__/popoverPosition.test.ts` | `nudgeInside`: fits → 0; past the right or left edge → back inside with the margin; wider than the bounds → pinned left |
| Theme | `src/lib/theme/__tests__/themeModes.test.ts`, `src/components/layout/__tests__/ThemeToggle.test.tsx` | `THEME_MODES` order; `nextThemeMode` cycles. The toggle names the current mode, and each press sets `data-theme` (none for System) and saves `mutaba3a-theme`, the state Settings reads. |
| Frame placement | `SidebarNav.features.test.tsx`, `TopBar.addMenu.test.tsx` | The toggle shares Settings' footer row, expanded and collapsed. The readout is in the top bar, with or without Add. |
| Mac bar | `src/components/ui/__tests__/MacDownloadBanner.test.tsx` | Shows on a Mac browser. Hidden on an iPad (MacIntel + touch), on Windows, in Tauri, and after dismissal (also after a remount). Throwing storage doesn't break it. |
| Retired keys | `src/lib/__tests__/retiredStorage.test.ts` | Removes `mutaba3a_fx_banner_state` and keeps other keys; survives throwing storage |

Checked by hand in the browser (2026-10-12, sample data):
- **Overlap sweep:** no `fixed`/`sticky`/outside-`absolute` element intersects `<main>` at 1440, 1024, 768 or 375 px.
- **Popover:** opens by mouse, Escape returns focus.
- **Theme:** the toggle cycles System → Light → Dark, and Settings → Theme agrees both ways.
- **Arabic:** the formula reads `$1 = ₪3.06`. At 575 px the popover was being clipped by `<main>`, which led to `nudgeInside` (it now shifts −83 px and fits). Amounts are unchanged.
- **Mac bar:** in flow (`position: static`); dismissed, it stays gone after a reload.

**E2E (after merging main, which ported the stale specs):** all 19 Playwright specs pass, run through a throwaway config on port 5194. Axe no longer reports `landmark-no-duplicate-banner` on any of the six surfaces, so it was removed from `KNOWN_AXE_VIOLATIONS`, and no new rule fires.

**Baseline after MUT-79 (2026-10-12)**: root `npx vitest run` **under Node 22** 182 files, 2857 passed, 4 skipped; `npm run typecheck`, `npm run lint` (0 errors, 16 pre-existing warnings) and `npm run test:bundles` pass. Under Node 26, files that touch `localStorage` fail even on main (TD-054).

### MUT-64 — device sessions, native app sign-in for hosted accounts (`server/`, epic MUT-63)

Plan: `.claude/designs/mut-64-device-sessions-tests.md`. Written red first per file; each new file confirmed failing for the right reason (missing export/route) before implementation.

| Area | File | What is pinned |
|---|---|---|
| Token shape | `src/auth/__tests__/sessions.test.ts` | `mds_` + 43 base64url chars, no repeats; same `sessionDigest` under the same pepper as a cookie token; `isDeviceSessionToken` true/false table incl. an API-key-shaped string |
| Shared sign-in core | `src/auth/__tests__/sign-in.test.ts` | success threads `sessionKind`/lifetime into the session row; wrong password / unknown email / disabled user all `INVALID_CREDENTIALS`; lockout refuses the right password without a verify; throttle clears and `recordSignIn` fires on success; audit row carries `metadata.sessionKind` |
| Middleware dispatch | `src/auth/__tests__/middleware.test.ts` (new) | a device bearer reaches `GET /v1/me` with full session access; refused on an apiKey-only route (`/v1/audit`); unknown/expired/revoked device session → `SESSION_EXPIRED`; device bearer + cookie together → ambiguous; a device token never parses as an API key and vice versa; missing/non-member `X-Mutaba3a-Profile` with a device bearer → 422/404, same as a cookie session |
| Device-session routes | `src/__tests__/routes-device-sessions.test.ts` (new) | sign-in returns a token with no `Set-Cookie`; succeeds with no `Origin` header at all (the CSRF exemption is real, not accidentally-passing); unknown email / wrong password identical; lockout matches the portal's window; per-IP 429; validation 422; sign-out revokes, reuse afterward refused; no credential / an API key on sign-out → `UNAUTHENTICATED` / `PRINCIPAL_NOT_ACCEPTED` |
| Route security (extended) | `src/__tests__/route-security.test.ts` | `deviceSession` accepts exactly the cookie-session surface minus cookie sign-out plus device sign-out; a device bearer is refused on every key-only operation (READ_ONLY_PROFILE / PRINCIPAL_NOT_ACCEPTED, same as a cookie session); an API key is refused on every device-session-only operation; a device bearer is let through on every operation that declares it |
| Expense CRUD via device token | `src/__tests__/routes-expenses.test.ts` | one focused case: create, edit (`PATCH`) and delete an expense authenticated with a device bearer instead of a cookie — the ticket's named acceptance example |
| Admin revocation | `src/__tests__/routes-sessions.test.ts` (extended) | password reset, disable, and explicit "revoke all" each hold a cookie session and a device session for the same user and prove both are revoked; the explicit revoke-all count reflects both (`2`, not `1`) |
| Storage contract (memory + Postgres) | `store-contract-sessions.ts` (extended) | `kind` round-trips through `create`/`findByDigest`; `revokeAllForUser` revokes a cookie and a device session together in one call |
| Config | `src/__tests__/config.test.ts` (extended) | `DEVICE_SESSION_IDLE_DAYS`/`DEVICE_SESSION_ABSOLUTE_DAYS` default to 30/180, bounds enforced |
| ADR-037 invariant (regression) | `src/__tests__/no-self-registration.test.ts` | unchanged; confirmed the new route names don't trip the forbidden-word regex |

**Baseline after MUT-64 (2026-10-12)**: server `npm test` 1110 passed, 11 skipped; server `npm run typecheck`/`npm run lint` clean; `store-contract-sessions.ts` also run against a local Postgres (`mutaba3a_dev_mut64`) via the Prisma-backed store; root `npm run typecheck` (app + hosted programs), `npm run openapi:check` and `npm run hosted:types:check` all clean.

### E2E port-over — the stale Playwright specs on the current UI (TD-004, 2026-10-12)

> **Superseded 2026-10-12 (MUT-97)**: `e2e/` was retired in favor of `qa/` (the
> release-qa kit, companion to Malafat's MAL-1007). Every file and path named
> below was ported to `qa/specs/web/*.spec.ts` with the same coverage, tagged
> `@web.<area>.<id>` and described in `qa/features/web/*.yaml`. This section
> stays as the historical record of the 2026-10-12 port-over itself.

The 13 cases that failed on main (stale paths without `/app`, pages that no longer exist, the pre-MUT-5 drawer) are each updated or removed. Helpers live in `e2e/support/`:
- `openFreshApp(page, path)` waits for the Welcome dialog and skips it, which creates the default USD profile;
- `openNewIncomeDrawer(page)` opens the drawer from the top bar's "+ Add" › Income;
- `logIncome(page, …)` logs an entry for a new client;
- `expectOnlyKnownAxeViolations(page, surface)` fails on any axe rule not listed for that surface in `KNOWN_AXE_VIOLATIONS` (TD-009).

| File | Was | Now |
|---|---|---|
| `e2e/accessibility.spec.ts` | 7 cases: Overview, Transactions, Projects, Clients, Reports, Settings, transaction drawer. None reached its page | 7 cases. On a fresh install: Home first run (Get Started), Settings, the income drawer with More details open. With one entry logged: Home, Clients, the client profile, Income. Projects and Reports were removed: optional areas, off by default, whose routes send you home. Transactions was removed: `/transactions` redirects to Income |
| `e2e/settings.spec.ts` | 4 cases: language, theme, data management, theme toggle. The theme case passed without reaching Settings: `/settings` is outside the `/app` basepath, and its loose text matches hit whatever rendered there | 3 cases: switching to Arabic sets `lang="ar"` and `dir="rtl"`, and English restores them; Dark, Light and System set and clear `html[data-theme]`; Data Management › Export JSON › Export downloads `mutaba3a-Default-Profile-<date>.csv`. The "show theme" case is folded into the theme switch |
| `e2e/income-drawer.spec.ts` (was `transaction.spec.ts`) | 3 cases: create income, empty-amount error, Income/Expense/Receivable type switch | 3 cases: an amount alone saves an entry that shows as Unpaid, with No client, in the Income list; Save with no amount shows "Amount is required" and keeps the drawer open; under More details, Due Date shows for Earned and Invoiced and hides for Received. The type switch no longer exists: a receivable is unpaid income, and expenses are an optional area |
| `e2e/navigation.spec.ts` | passed alone, failed once under parallel load | Uses `openFreshApp`. The old one-off `isVisible()` check could run before the Welcome dialog mounted, and the dialog then swallowed the first sidebar click |

**Verified:**
- 19/19 pass with `income-fast-path.spec.ts`, which is unchanged.
- The suite also passes `--repeat-each 3` (57/57) and `--repeat-each 2` (38/38, after the rebase onto MUT-64/MUT-78), and on a cold dev server started by Playwright. The slowest test took 12 s.
- Mutation check: taking `heading-order` off the Settings allowlist fails that case. The failure names the rule, its help text and the element.
- `eslint e2e` and `tsc --strict` over `e2e/` are clean. `e2e/` is in no tsconfig program, so `npm run typecheck` doesn't cover it.

**How it was run:** the committed `playwright.config.ts` pins 5173 (TD-004). The runs used a throwaway config with `webServer: npx vite --port 5193 --strictPort` and `reuseExistingServer`, deleted afterwards along with `test-results/`.

**Gate (2026-10-12, on main 89a0adb plus this branch):** `npm run lint` shows 0 errors and 16 warnings, none in `e2e/`. `npm run typecheck` is clean. `npx vitest run`: 176 files, 2,832 passed, 4 skipped. `npm run build` is OK.

### MUT-65 — personal hosted profiles accept income, clients and matters (`server/`)

Plan: `.claude/designs/mut-65-personal-profile-income-tests.md`. Four mutation checks were manually applied, confirmed failing, and reverted (noted inline below); the `deletedAt` exclusion check is pinned permanently.

| Area | File | What is pinned |
|---|---|---|
| Per-profile writability (unit) | `auth/__tests__/writability.test.ts` (new) | `sessionAccessFor`/`sessionScopesFor`/`mayWriteFor` on the three profile-dependent domains; non-regression guards that `agreements`/`attachments`/`expenses` are unaffected; `PROFILE_DEPENDENT_DOMAINS` is exactly the three named |
| Drift | `__tests__/writability-drift.test.ts` | the brief's literal `read; read-write on a personal profile` suffix on exactly the three rows, backed directly by `sessionAccessFor` |
| Store guard | `auth/__tests__/store-guard.test.ts` | the generic per-method `describe.each` corrected for per-profile reality (mutation-checked: reverting `mayWriteFor` to the static `mayWrite` fails 15 of its cases); a real proxy positive-path test (`session`, `writer: null` now allowed where `MALAFAT` is refused); the two new receivables methods classified `{ write: 'payments' }` |
| Sessions | `__tests__/routes-sessions.test.ts` | `GET /v1/me`'s `access` map differs by organization (a personal profile's three rows read `read-write`, a Malafat-fed one's read `read`) |
| Pure compose | `income/__tests__/compose.test.ts` (new) | `resolveIncomeLinks` (Owed requires a customer; a project resolves/validates its customer; archived links allowed); `dueDateForOwed` (EOM_15 default incl. last-day-of-month and leap-February boundaries); `owedVatFields` (always OUT_OF_SCOPE/zero, regardless of any configured rate); `assertNotFuture` (same day accepted, backdated accepted, future rejected) |
| Repository contract | `repositories/__tests__/store-contract-m4.ts` (extended) | `createAdjustment` (with/without a matter, FK violations); `softDeleteAdjustment` (idempotent, excluded from every read, cross-organization null) **and the deletedAt mutation check**: a voided Owed entry is absent from `listEligible` and doesn't count in `countOutstandingByProject`; a clientless/matter-carrying Received payment; `getByIdIncludingDeleted` (sees a voided row, still organization-scoped) |
| Routes: income | `__tests__/income-routes.test.ts` (new) | Received (no client / with client / with client+matter) and Owed (with/without a matter; no client → 422 `CUSTOMER_REQUIRED_FOR_OWED`) on a personal profile; future/backdated `occurredOn`; `dueDate` default; missing/replayed/mismatched Idempotency-Key; `captureSource` present/absent on the audit row; every write audited `actorType: USER`; refused `READ_ONLY_PROFILE`/`PRINCIPAL_NOT_ACCEPTED` on a Malafat-fed profile with nothing written; undo (Received reversed, Owed voided, both idempotent on repeat, 409 on settled/allocated, 404 across users/organizations and on an unknown id); the read-surface agreement (`GET /v1/receivables?customerId=`, `GET /v1/summaries/organization`'s Owed→Overdue bucketing, two independent currency blocks, a partial settle's outstanding delta) |
| Routes: settle | `__tests__/receivables-settle.test.ts` (new) | full and partial settle; `amount` over outstanding → 422; future/backdated/defaulted `paidAt` (lands on `Payment.receivedOn`); idempotent replay; Malafat refusal; cross-organization 404; an already-settled receivable → 422 `RECEIVABLE_NOT_OPEN`; method default/override; `captureSource` on the audit row; `payment.recorded`/`receivable.settled` audited `actorType: USER` |
| Inventory (generic, route-derived) | `__tests__/writability-routes.test.ts`, `__tests__/route-security.test.ts` | the three new/changed routes fold into the existing matrix-driven and principal-driven sweeps with no hand-kept list drifting out of sync; `POST /v1/customers`/`/v1/projects` move out of the key-only set; `INCOME_OPERATIONS` is the new session-only trio |
| Mutation checks (manual, reverted) | — | undo's ownership check (another user's entry wrongly succeeds without it); the `paidMinor`/`creditedMinor` guard (an already-settled entry wrongly deletes without it); `selectProfile`'s `sessionScopesFor` wiring (every positive case fails without it); `store-guard.ts`'s `mayWriteFor` (15 store-guard cases fail without it, independently of the scope layer) |

**Not run in this environment**: `npm run test:db` (the Prisma contract against Postgres, and the migration applying from an empty/pre-existing database) — no `MUTABA3A_TEST_DATABASE_URL`/`DATABASE_URL` configured here. The Prisma repository code and the migration SQL were written and reviewed against the schema and the existing M4 migration's conventions, but not executed.

**Post-review pass (2026-10-12)** — four approved fixes, each written test-first and watched fail for the right reason before the fix:

| Fix | Test | Red looked like |
|---|---|---|
| Settle refuses a non-ADJUSTMENT receivable (404) | `__tests__/receivables-settle.test.ts` — seeds a real installment-origin receivable through `agreements.create` + `postInstallment`, then settles it | 201: a Malafat installment settled from a session, bypassing the allocation engine |
| Settle maps `InsufficientCapacity` → 409 `VERSION_MISMATCH` | same file — a store proxy arms the next `payments.create` to throw it (the `FOR UPDATE` re-read losing the race) | 500, and `idempotency.ts` releasing the key on a 5xx |
| `softDeleteAdjustment` re-asserts the money guard in its `WHERE` | `repositories/__tests__/store-contract-m4.ts` (runs against **both** stores): paid and credited rows come back undeleted, a clean one still voids. Route level: `__tests__/income-routes.test.ts` stages the race with a one-shot `interleave` hook that fires a real settle between the undo's guard read and its write | contract: the paid row voided anyway; route: 204, with a POSTED payment allocated to a now-hidden receivable |
| The customer summary counts matterless Owed | `__tests__/income-routes.test.ts` — the AC 3 test (title corrected; it had baked the gap in as expected behaviour) now asserts the client block's buckets and status before/after the due date, plus a second test for an Owed whose currency nothing else touches | buckets `0.00`/`SETTLED`; the second test: no USD block at all |

New harness affordances, both minimal and local to their test file: `harness(wrap)` in `receivables-settle.test.ts` lets one test hand the app a stubbed store while assertions keep reading the real one; `h.interleave` in `income-routes.test.ts` registers a one-shot side effect to run immediately before a named store call.

**Baseline after MUT-65 (2026-10-12)**: server `npm test` 1159 passed, 11 skipped. lint, typecheck, build and `openapi:check` pass.
**Baseline after the MUT-65 post-review pass (2026-10-12)**: server `npm test` 1171 passed, 11 skipped (72 files). lint, typecheck, build and `openapi:check` pass. `npm run test:db` still not runnable here (no `MUTABA3A_TEST_DATABASE_URL`), so the new `softDeleteAdjustment` contract case has been executed against the memory store only; the Prisma `WHERE` clause change is unexecuted.

### TD-009 — the structural axe violations on the core surfaces (2026-10-12)

Plan: `.claude/designs/td-009-axe-structural-tests.md`. Each new assertion was written first and failed on the old code (16 of them; the English "Close" case already passed, because the label was hard-coded English).

| File | Covers |
|---|---|
| `src/components/drawers/__tests__/Drawer.test.tsx` (new) | The drawer is a dialog named by its title, and the name follows a title change; two open drawers each have their own name; the close button is "Close" in English and "إغلاق" in Arabic |
| `src/hosted/components/__tests__/Drawer.test.tsx` (new) | The portal's drawer is a dialog named by its title |
| `src/components/filters/__tests__/DateRangeControl.test.tsx` | The preset select is a combobox named "Period"; with a custom range, the date inputs are labelled "From" and "To" |
| `src/components/ui/__tests__/RowActionsHeader.test.tsx` (new) | It is a column header named "Actions", and the text is `.sr-only` |
| `src/pages/income/__tests__/IncomePage.test.tsx` | The Income table has an "Actions" column header, and the period select is named |
| `src/pages/clients/__tests__/ClientDetailPage.test.tsx` | The work table and the payments table each have an "Actions" column header, and the work list's period select is named |
| `src/pages/settings/__tests__/SettingsPage.a11y.test.tsx` (new) | The default-currency select is named by its `<label>` and described by its row's description; each profile's ⋯ button is "Actions for <name>", and `aria-expanded` follows it open; the eight section titles are `h2` under the `h1`, with no `h3` |
| `src/pages/settings/__tests__/AdvancedFeaturesSection.test.tsx` | The section title is a level-2 heading |
| `src/lib/i18n/__tests__/a11yKeys.test.ts` (new) | `common.actions`, `common.close`, `filters.period`, `filters.periodFrom`, `filters.periodTo` and `settings.profile.actionsFor` are non-empty in en and ar; `{name}` is kept in both |
| `e2e/support/axe.ts` | `KNOWN_AXE_VIOLATIONS` is only `color-contrast`, so any of the five fixed rules coming back fails `accessibility.spec.ts` |

**Found by the e2e run, not by jsdom:** the first Settings fix named the select with `aria-labelledby`. That passed `select-name`, but axe's best-practice `label-title-only` fired. Axe's `labelVirtual` takes a labelledby target's *on-screen* visible text, and the label sat at y = 890, outside the 720 px `overflow: hidden` `.main-content`/`.app-shell`. A `<label for>` is checked for screen-reader visibility only, so it passes wherever it is scrolled. The unit test now asserts the label is a `LABEL`.

**Verified in the browser** (dev server, 800×600 and 1024×768, English and Arabic):
- The Settings section titles and the currency row look unchanged. `.settings-label` is `display: block`, so the `<label>` lays out like the `<div>`s: 20 px tall, with the select still 440 px wide.
- In Arabic, the period select is "الفترة", the new-income drawer is labelled "إيراد جديد", and its close button is "إغلاق".

**How e2e was run:** a throwaway config on port 5193 (`webServer: npx vite --port 5193 --strictPort`, TD-004), deleted afterwards along with `test-results/`.

**Gate (2026-10-12, branch head 976093d on main 4eaa583):**
- `npx playwright test`: 19/19. `accessibility.spec.ts` passed 7/7 again after the CSS change.
- `npx vitest run` (Node 22, TD-054): 187 files, 2,875 passed, 4 skipped.
- `npm run lint`: 0 errors, 16 warnings, none in changed files.
- `npm run typecheck`: clean.
- `npm run build` and `npm run test:bundles`: OK.

Main 8ef2df0 (MUT-65: `server/` and docs only) was merged in afterwards. Only lint and typecheck were re-run on the merged tree.

### Release tooling — `make release web` / `make release server` (ADR-043, 2026-10-12)

No automated tests. These scripts deploy; a test suite for them would either mock away the only thing they do or actually push and roll. They are verified by running the non-destructive halves and by reading the destructive half's dry run. What was verified on 2026-10-12, on `main` at `4eaa583`:

| Checked | How | Result |
|---|---|---|
| `make help`, target dispatch | `make help`; `make --dry-run release web`; `make --dry-run release server` | pass |
| An unknown target is rejected | `make release desktop` | exits 2, "unknown release target" |
| Shell/Makefile syntax | `bash -n` on all three scripts; `make --dry-run` | pass |
| Preflight catches a real dirty tree | `make preflight-web` with 8 uncommitted files | fails, lists them |
| Preflight catches parked worktrees | same run, 2 epic worktrees checked out | fails, names both |
| Preflight catches stale deps | `scripts/preflight.sh web` before `npm ci` | fails ("package-lock.json is newer than node_modules") — this is what the missing `openapi-typescript` binary looked like before the check existed |
| …and passes once fixed | after `npm ci` | passes |
| Server tools/credentials/config | `make preflight-server` | gcloud, ADC, docker, terraform, cloud-sql-proxy, tfvars all detected; `GCP_PROJECT_ID` and `TF_STATE_BUCKET` derived and cross-checked; `gs://…` confirmed readable |
| The version prompt | `scripts/bump-version.sh server` with `9` then `2` | re-prompts on `9`, bumps minor `0.1.0 → 0.2.0` on `2`; reverted |
| Non-interactive bumps | `BUMP=patch make bump-web`; `BUMP=keep`; `BUMP=custom BUMP_VERSION=9.9` | `0.0.65 → 0.0.66` across all five manifests **including `Cargo.lock`**; keep is a no-op; `9.9` rejected; reverted |
| No terminal, no release | piped stdin, `/dev/tty` unopenable | bump and confirm both refuse with "set BUMP=…" / "re-run with AUTO=1" rather than hanging or defaulting to yes |
| Server gates | `make check-server` | pass — lint, typecheck, **1210 tests**, `openapi:check` up to date, build |
| Web gates | `make check-web` | lint (0 errors, 19 warnings), typecheck, **2857 tests**, and `test:bundles` (3 builds + the leak guard) all pass; **`hosted:types:check` fails** — pre-existing drift on `main`, logged as TD-058 |

Not exercised, by nature: the push, `server/scripts/deploy.sh`, and the Netlify build. The confirmation in front of each is the tested part.

### MUT-58 — prune the money-event read side (2026-10-12)

Plan: `.claude/designs/mut-58-prune-money-events-tests.md`. A deletion with zero behaviour change. The guard and the two flipped assertions were written first and failed (7 red) before anything was deleted.

| File | Covers |
|---|---|
| `src/__tests__/noDeadMoneyEventModules.test.ts` (new, 6) | `useMoneyEventQueries.ts`, `moneyEventRepository.ts` and `lib/monthDetection.ts` stay gone; no file under `src/` (tests included, since they are outside `tsc`) names them or `invalidateMoneyEventQueries`; `src/types/index.ts` declares none of the twelve money-event and guidance types; `moneyEventVersions` is still a Dexie table (ADR-029) |
| `src/hooks/__tests__/useQueries.test.tsx` | `useCreatePaymentRecord` still invalidates the income, receivable, payment and transaction keys, and no `money*` key (was: asserted three money-event keys) |
| `src/hooks/__tests__/useIncomeQueries.test.tsx` | ~~`useMarkIncomePaid` invalidates `income` and `transactions`, and no `money*` key (was: "should invalidate the derived money-event views")~~ (hook and test deleted, MUT-98 2026-10-13 — see the Hook row earlier in this file) |

Removed with their subjects: `src/db/__tests__/moneyEvent.test.ts` (5), `src/hooks/__tests__/invalidateMoneyEventQueries.test.ts` (10) and `src/lib/__tests__/monthDetection.test.ts` (23), 38 tests in all.

**How e2e was run:** a throwaway config on port 5198 (`webServer: npm run dev -- --port 5198 --strictPort`, output in the session scratchpad, TD-004), deleted afterwards and never committed.

**Verified in the browser** (`web-mut58`, `/app/`, a fresh install): saved an unpaid $500 income for a new client, and Home's Owed now read $500. Marked it fully paid; Income moved it to Received, Home read "Nothing owed" with the payment under Recent payments, and Clients showed the client settled with the payment as the last one. Turned on Expenses and saved a $42 expense, which the ledger listed. No console errors. The ledger's Total expenses strip read ₪0 before and after a reload. That is not this change: the strip reads `useOverviewTotalsByCurrency` (expense *transactions*), and the rows come from the `expenses` table.

**Gate (2026-10-12, branch `feature/mut-58-prune-money-events` on main 5674515, Node 22):**
- `npx vitest run`: 185 files, 2,843 passed, 4 skipped. Before: 187 files, 2,875 passed, 4 skipped; the difference is the 38 deleted tests and the 6 new ones.
- `npx playwright test` (port 5198): 19/19.
- `npm run lint`: 0 errors, 16 warnings, none in changed files.
- `npm run typecheck` and `npx tsc -b`: clean.
- `npm run build` and `npm run test:bundles`: OK.

### MUT-86 — the Record payment drawer leads with what's left (epic MUT-74, 2026-10-12)

Plan: `.claude/designs/mut-86-payment-drawer-tests.md` (T1–T22). Written first: 38 of the new tests failed against the old drawer before the code changed.

| Acceptance criterion | How it is met | Covered by |
|---|---|---|
| Open, then Record payment, records the full remaining amount for today ("Paid? Two taps.") | Amount prefilled with the balance and selected, date today, one primary button that records and closes | `PartialPaymentDrawer.test.tsx` "two taps"; `e2e/record-payment.spec.ts` (click, and Enter in the amount) |
| The live line updates on every keystroke and reads Arabic-Indic digits | `describePaymentAmount` on every render, with MUT-5's `parseAmountInput` | `PartialPaymentDrawer.test.tsx` "the live line" (1 → 10 → 100, "١٠٠"); `paymentEntry.test.ts`; e2e partial payment |
| Overpayment still rejected inline (MUT-6 D1); future dates rejected (ADR-038) | Over shows live, and Record refuses it with no mutation call; `isFuturePaymentDate` (now in `lib/dates.ts`) refuses a future date; an emptied date is refused too | `PartialPaymentDrawer.test.tsx` "refused inline" and "the date"; `dates.test.ts` `isFuturePaymentDate` |
| Edit mode still works | Record's amount, date and notes prefilled; allowed includes its own amount; Update sends the record and returns to the entry; waits for the records to load | `PartialPaymentDrawer.test.tsx` "edit mode" (4) |
| The removed strings' i18n keys are deleted | `markFullyPaid` is gone from en and ar; new keys exist in both | `paymentDrawerKeys.test.ts` |
| Tests cover two taps, partial, notes kept, overpayment | All four | `PartialPaymentDrawer.test.tsx` "two taps", "a partial payment", "notes", "refused inline" |

| File | Tests | Covers |
|---|---|---|
| `src/components/drawers/__tests__/PartialPaymentDrawer.test.tsx` (rewritten) | 33 | Title with the balance; prefill (whole and with cents) and selection; exactly Cancel + Record Payment; no chips, box or empty history; two taps; the live line by keystroke, Arabic-Indic digits, quiet while "1,2" is half typed, overpayment live; partial; notes behind "+ Add note" and kept; refused inline (over, "1,2", "0", "€100"), errors clearing on change; date row, backdate, future, empty; ADR-022 at two instants; edit mode (prefill, allowed, update, waits for records); history below the form and its edit button; settled entry; repository rejection keeps the drawer open |
| `src/lib/__tests__/paymentEntry.test.ts` (new) | 19 | `describePaymentAmount` (all kinds, symbols and codes, Arabic-Indic and Extended digits, separators, grouping); `minorToAmountInput` and its round trip |
| `src/lib/__tests__/dates.test.ts` | +5 | `isFuturePaymentDate`: date-only, local-evening timestamp, tomorrow's timestamp, unreadable timestamp, clock default |
| `src/lib/i18n/__tests__/paymentDrawerKeys.test.ts` (new) | 5 | New keys in en and ar with `{amount}`; `markFullyPaid` gone |
| `e2e/record-payment.spec.ts` (new) | 4 | Two taps by click; Enter records; a partial leaves the rest owed; axe on the open drawer with date and note revealed (`paymentDrawer`: `color-contrast` only) |

The repository's own future-date and overpayment tests (`paymentRecords.test.ts`, `partialPayment.test.ts`) pass unchanged against the moved helper.

**Verified in the browser** (web-mut86 preview, `/app/clients?sample=1`):
- English light and dark, and Arabic dark, at 800×600. Title, prefill, "Paid in full", "Today ›", "+ Add note" and one primary button; a partial amount with a note recorded and closed; Enter recorded; edit from the client's Payments list; overpayment live.
- In Arabic: "تسجيل دفعة · المتبقي ₪ 4,300", the chevron points left, the amount stays LTR, and "١٠٠٠" gives "يبقى ₪ 3,300 مستحقًا".
- At 375 px: every drawer is a fixed 480 px, so it is wider than the screen there. That comes from the shared `Drawer` (MUT-80 is reworking it). With the drawer forced to 375 px, nothing inside it overflows.
- Found and fixed: global `.payment-row` and `.payment-amount` in `index.css` squeezed the field to 120 px, so the classes are now `pay-drawer-`. The history rows' fallback colours were light in dark mode, so they now use theme tokens.
- Found and logged: TD-062 (`formatAmount` prints "$887.5"), TD-063 (sample part-paid entries lose their seeded received amount on the first payment).

**How e2e was run:** a throwaway config on port 5195 (`webServer: npx vite --port 5195 --strictPort`, TD-004), deleted afterwards along with `test-results/`. All 23 specs passed.

**Gate (2026-10-12, branch head dad50d2 on main 5674515, Node 22 per TD-054):**
- `npx vitest run`: 189 files, 2,923 passed, 4 skipped. An earlier full run on the same code had 3 tests and 2 suites time out under the load of four parallel lanes. They were `ExpenseDrawer.oneTimeFields`, `RetainerDrawer.projectField`, `CurrencyTabs`, `router.gates` and `legacyRedirects`. Rerun alone, those 5 files passed (35 tests), and the full rerun was clean.
- `npx playwright test` (throwaway config, port 5195): 23/23, including the 4 new specs.

### MUT-87 — Expenses Needs attention, one row per recurring rule (epic MUT-74, 2026-10-12)

Plan: `.claude/designs/mut-87-recurring-rows-tests.md` (T1–T30). ADR-052.

| File | Covers |
|---|---|
| `src/components/expenses/__tests__/recurringAttention.test.ts` (new, 15) | Grouping: one payment, several out of order (oldest first), several rules (ordered by oldest payment, title, id; never mixed), the row's fields, empty input; per-currency totals (no zero, USD → ILS → EUR, never combined); month lists in English and Arabic, the year only across two years, date-only values read as local dates; snooze dates across month and year ends |
| `src/lib/__tests__/currencyAmounts.test.ts` (new, 2) | `orderCurrencyAmounts` order and zero handling |
| `src/services/__tests__/recurringExpenseService.batch.test.ts` (new, 12, fake-indexeddb) | `confirmPayments` writes one expense per payment on its own expected date and links each occurrence; a partial selection leaves the rest due; **a failure on the second write leaves no expense and no occurrence**; an unknown rule writes nothing; an edited amount is the expense amount and `actualAmountMinor`, an unedited one leaves it unset; `skipOccurrences` (one, all, all or nothing); `snoozeOccurrences` (a date, a past date rejects the batch); `frequency` on virtual occurrences |
| `src/hooks/__tests__/useRecurringExpenseQueries.test.tsx` (3 replaced) | The batch hooks call their service function once and invalidate occurrences, due occurrences, the rule's history, and expenses only on confirm |
| `src/hooks/__tests__/useExpenseQueries.test.tsx` (+1) | Editing a rule invalidates `dueOccurrences` and `virtualOccurrences` |
| `src/components/expenses/__tests__/RecurringAttentionList.test.tsx` (new, 5, real dictionaries) | One row per rule with months, period amount, total and lateness; a one-payment rule ("Oct not marked", "Skip", "Snooze…"); the header's count and side-by-side totals in `<bdi dir="ltr">`; Mark Paid and the ⋯ menu by keyboard (focus on open, arrows, Escape back to the button) and each item's handler; Arabic month names, LTR amounts and the `few` plural form |
| `src/components/drawers/__tests__/RecurringMarkPaidDrawer.test.tsx` (new, 10, real dictionaries) | All payments checked with their dates; Mark 3 paid sends each expected date; partial selection and the counted button; none checked disables it; an edited amount is sent, an unreadable, zero or other-currency amount blocks saving with the field error; per-payment Skip asks first; per-payment Snooze through the snooze view and back; Snooze all with a quick pick; a date not after today is refused; Cancel closes; Arabic |
| `src/pages/expenses/__tests__/ExpensesLedgerPage.test.tsx` (+4) | The grouped section replaces the cards; Mark Paid opens the drawer on the rule; ⋯ › Skip all asks and skips every payment; ⋯ › Edit rule opens the expense drawer on the rule |
| `src/lib/i18n/__tests__/recurringAttentionKeys.test.ts` (new, 5) | Every new string in en and ar with its placeholders; every counted string has `one`/`other` in English and all six forms in Arabic |
| `src/__tests__/noDeadExpenseModules.test.ts` (+1) | The two recurring modals stay deleted and unexported |

**Verified in the browser** (dev server `web-mut87`, Expenses switched on, two monthly rules started in July and September): the grouped rows, the header totals ($240 and ₪7,000 side by side), the ⋯ menu by keyboard, Mark 2 of 3 paid (IndexedDB holds expenses dated 2026-08-05 and 2026-10-05, the row then reads "Sep not marked"), a per-payment snooze and back, and Snooze all, in English and Arabic (RTL), light and dark, at 1024 px and 375 px. At 375 px every drawer is wider than the screen (TD-070, the shared `Drawer`). The "Total expenses" strip stayed ₪0 after marking expenses paid: it sums the wrong table (reported, not changed).

**e2e:** not run. No Playwright spec covers the Expenses page (it is an optional area, off on a fresh install); `navigation.spec.ts` only asserts it is absent from the sidebar by default, which this ticket doesn't change.

**Gate (2026-10-12, Node 22, branch on main 5674515):**
- `npx vitest run`: 193 files, 2,930 passed, 4 skipped. A first run under load timed out 6 tests in four untouched files (IncomeDrawer, hosted views, ClientDetailPage, OverviewPage, 5 s timeouts); those four files pass alone, and the second full run passed.
- `npm run lint`: 0 errors, 16 warnings, none in changed files.
- `npm run typecheck`: clean.
- `npm run test:bundles`: OK.

---

## MUT-66 — the unsorted inbox (2026-10-12)

Plan: `.claude/designs/mut-66-unsorted-inbox-tests.md`. Server-only; the portal and offline app are untouched, so nothing here is a component or e2e test.

| AC | Proven by |
|---|---|
| A device session can create, list, edit and delete its own entries; another user can never see them | `store-contract-inbox.ts` (per-user scoping on every method; another person's rows absent from every page) + `inbox-routes.test.ts` (404 — never 403 — on a foreign entry; a second person's list never shows the first's, however many pages are walked) |
| Filing as an expense onto any profile creates the expense and removes the entry in one transaction | `store-contract-inbox.ts` (both effects from one call; a refused filing writes no expense, asserted by counting the ledger rather than trusting the return value) + `inbox-filing.test.ts` (201 on personal and Malafat-fed profiles alike) |
| Filing as income follows MUT-65 on a personal profile; `READ_ONLY_PROFILE` on a Malafat-fed one, entry stays | `inbox-filing.test.ts` (Received clientless, Owed with a client, `CUSTOMER_REQUIRED_FOR_OWED` byte-identical to `POST /v1/income`'s own refusal; on M every shape is 403 with `{ domain: 'payments', writerOfRecord: 'MALAFAT' }`, the entry still listed, and a spy proves zero `payments.create`/`receivables.createAdjustment`/`inboxEntries.file*` calls) |
| Replaying with the same `Idempotency-Key` creates no second record | `inbox-filing.test.ts` (identical response, one expense/payment by direct count; a different body with the same key → `IDEMPOTENCY_KEY_REUSED`; a missing key → 422 with the entry untouched) |
| Unsorted entries never change any `/v1/summaries/*` result | `inbox-isolation.test.ts` (50 entries leave both summaries byte-identical; filing one moves exactly one currency block by exactly that amount; and the summary sources, enumerated from the directory, contain no reference to the inbox) |
| Losing the last membership does not delete the inbox; the operator can see a per-user count | `store-contract-inbox.ts` (revoke, then list and count unchanged), `inbox-ownership.test.ts` (the DMMF carries no organization/membership FK — the structural reason), `inbox-routes.test.ts` (end-to-end after revocation), `inbox-isolation.test.ts` (`inboxEntryCount` for 0/1/many, falling on delete and on filing, never another person's) |

**Beyond the ACs.** The transaction boundary itself is tested where it lives: a concurrent double-filing of one entry yields exactly one `filed` and one `not_found` with one ledger row, and a financial insert made to throw after the entry was claimed leaves the entry byte-identical. Both run against the **memory store and real Postgres** through the same contract file, so the in-memory simulation cannot drift from the database's behaviour unnoticed.

`inbox/__tests__/compose.test.ts` pins the deliberate asymmetry that a future-dated capture is accepted and a future-dated *filing* is refused — a regression guard, since "fixing" it by reflex is the obvious wrong move.

`store-guard.test.ts` exercises both branches of the new `'sessionOnly'` case, asserts `inboxEntries`' full classification, and asserts that filing-as-income's `READ_ONLY_PROFILE` falls straight out of `STORE_ACCESS` — if that assertion needed anything inbox-specific, the design's central claim would be false. It also pins the matrix at ten domains, so reaching for an `inbox` domain fails immediately.

**Counts:** 15 store-contract cases × 2 stores, 4 DMMF, 9 compose/cursor, 16 CRUD route, 18 filing route, 6 isolation. Server suite 1310 (memory) / 1397 (`test:db`, all 82 files) green.

### MUT-83 — Owed now on Home and Clients always match (2026-10-12)

Plan: `.claude/designs/mut-83-owed-parity-tests.md`. ADR-049. Every new assertion was written first and failed on the old code (checkpoint `5623e7e`, 32 failures plus 5 files that did not load).

| File | Covers |
|---|---|
| `src/db/__tests__/aggregations.test.ts` | `clientScopeOf` (none / gone row / archived / live); `owedNowRemaining`; `partitionOwedNow`: the No client and Archived clients buckets and their counts, every live entry of a live client grouped, total = `summarizeOwedByCurrency` of the same entries, parts add up to the total, empty input |
| `src/db/__tests__/clientOwedIndex.test.ts` (new, fake-indexeddb) | **AC1 parity:** two businesses, USD/ILS/EUR, unassigned, deleted-client, archived-client, archived-entry and shared-client (D3/D4) debts. `listOwedIndex(P).total` equals Home's `summarizeOwedByCurrency(transactionRepo.list(Home's filters))` in each business, the rows add up to it, and it stays equal after archiving a client. Also covers listing (own clients even with no entries, plus other businesses' clients with an entry here), per-business row columns (owed, overdue age, last payment, activity), search, and `transactionRepo.list({ clientScope })` returning exactly the entries behind each muted row |
| `src/components/clients/__tests__/clientIndexRows.test.ts` | `toOwedBucketRows` (non-zero only, fixed order, overdue split); **AC2:** `orderClientIndex` puts the muted rows last for all 5 fields × 2 directions |
| `src/pages/clients/__tests__/ClientsPage.test.tsx` | Mocks `useClientOwedIndex`. Muted rows are absent when zero, after the clients, muted, labelled with counts, amounts per currency, and last under any sort. The strip includes them. Clicking a row navigates to `/income` with `owedEntriesSearch`, and the label is a link. A search hides them and sums only the matches. No clients but a No-client debt shows the strip and the row |
| `src/lib/__tests__/incomeSearch.test.ts` (new) | Parsing, merging, defaults and the muted-row link of `/income`'s URL model |
| `src/hooks/__tests__/useIncomeFilters.test.tsx` (new) | On a real memory router: reads the URL; a write keeps the other filters and adds no history entry; a cleared filter leaves the URL |
| `src/pages/income/__tests__/IncomePage.test.tsx` | `useIncomeFilters` is replaced by an in-memory stand-in. No params = old defaults; a link's scope, status and period apply; the chip names the scope and clears it; tabs write to the URL; an empty scoped list says nothing matched |
| `src/lib/i18n/__tests__/owedIndexKeys.test.ts` (new) | Chip keys in en/ar with `{name}`; row labels have every plural form (en one/other, ar six) |
| `e2e/owed-parity.spec.ts` (new) | Logs a client entry and a no-client entry, then checks: Home's and Clients' Owed now are equal (`$1,500`); the No client row opens `/income?client=none` with one row and a chip that clears it; axe adds no rule on either page; the muted row and the chip pass `color-contrast` |

**Verified in the browser** (`web-mut83`, sample data):
- **Setup through the UI:** an income with no client, an archived client, and an income in Creative Design Studio for a client created in Advanced Tech.
- **Parity:** Home and Clients showed the same Owed now in both businesses: `$2,400 / ₪36,051.28`, and `$1,600 / ₪46,834.41`.
- **Shared client:** it was listed in the second business with only its `$700`. Its row in its own business was unchanged.
- **The No client row** opened `/income` filtered, with the chip.
- **Languages and themes:** English and Arabic (RTL labels and plural forms), light and dark.
- **375 px:** the strip used to run past its card. It now wraps (CSS fix), with no page-level horizontal scroll.

**How e2e was run:** a throwaway config on port 5196, deleted afterwards along with `test-results/`.

**Gate (2026-10-12, branch `feature/mut-83-owed-parity` on main 5674515, Node 22):**
- `npx vitest run`: 191 files, 2,949 passed, 4 skipped, 0 failed. An earlier full run under four-agent load timed out 2 unrelated tests (`IncomeDrawer.locked`, `DataToolsSection`), which pass on their own.
- `npm run typecheck`: clean.
- `npm run lint`: 0 errors, 16 warnings, none in changed files.
- `npm run test:bundles`: passed.
- `npx playwright test`: 21/21.

### MUT-62 — the What column on /income (epic MUT-1, 2026-10-12)

Plan: `.claude/designs/mut-62-income-work-column-tests.md`. **At the owner's request, lint, typecheck and tests were not run as a gate; they wait for the combined run on main after every lane merges.** The owner also stopped new test writing midway. The tests below were written first, against the planned code (red checkpoint `a43852b`). The e2e test (plan T14) was never written.

| File | Covers | Run? |
|---|---|---|
| `src/pages/income/__tests__/incomeRows.test.ts` (new) | T1–T2: `toIncomeRow` (title trimmed, blank → none, Arabic kept, overdue only > 0, part-paid received, `canMarkPaid`); `incomeColumns` order, compact drops only Project, What's header key, same array on every call | Green once, before the stop-testing instruction |
| `src/components/ui/__tests__/TruncatedTitle.test.tsx` (new) | T3–T7: a button named by the full title with `dir="auto"`; click/Enter opens once and doesn't bubble to the row; when cut, hover shows the tooltip, it survives moving onto it, focus shows it, Escape/blur/scroll hide it; placement left in LTR, right in RTL; no tooltip when the title fits | Green once, before the stop-testing instruction |
| `src/pages/income/__tests__/IncomePage.test.tsx` | T8–T11: "What" right after Date; titles (Arabic too); dash for untitled and blank; dash for a missing project; the title button opens the entry once by click and Enter; compact keeps What, drops Project, cells line up; rows shaped once per result (`toIncomeRow` spied) | **Never run** |
| `src/pages/income/__tests__/IncomePage.titleSearch.test.tsx` (new, fake-indexeddb) | T12, AC3: real Dexie and the real `useIncome`, with only the router stood in for. A URL `q` holding a title word lists just that entry; typing writes `q` and narrows; matching ignores case; Arabic finds Arabic; client-name search still finds untitled entries | **Never run** |
| `src/pages/projects/__tests__/ProjectDetailPage.test.tsx` | T13: What after Date on the Transactions tab; title or dash; the title opens the income or expense drawer once | **Never run** |

**Acceptance criteria with no passing test on the final tree** (none of the suites ran after the code was finished):
- **AC1, column and dash:** IncomePage tests written, never run.
- **AC2, truncation and the full title on hover and focus:** `TruncatedTitle` passed once; that the row stays one line is checked only in the browser.
- **AC3, search by a title word:** an integration test written, never run.
- **AC4, RTL mirror and Arabic titles:** no automated test; checked only in the browser.
- **AC5, shaped rows and stable columns:** `incomeRows` passed once; the page-level `useMemo` test was never run.

**Verified in the browser** (`web-mut62`, entries added in the dev database and removed afterwards):
- **Titles:** a short title, a 100-character title, an untitled entry, a blank title, a long Arabic title and a mixed Arabic/Latin title, in both EN and AR (RTL) and in light and dark.
- **Column:** What sits after Date, mirrored in RTL. The dash shows for untitled and blank titles.
- **Truncation:** long titles cut to one line. Hover and Tab focus show the full title; Escape hides it, and Enter opens the drawer once. A title that fits shows no tooltip. Near the window's bottom the tooltip flips above the title.
- **Search:** "stationery" and "بصرية" each narrowed the list to their entry via `?q=`.
- **Project tab:** the Transactions tab shows the column, and clicking a title opens the income drawer once.
- **375 px (AR, dark):** see the CHANGELOG for how the column behaves.

---

## MUT-120 — every user gets exactly one personal profile (2026-10-12)

Plan: `.claude/designs/mut-120-personal-profile-tests.md`. ADR-037 amendment (MUT-120).

| Area | File | What it proves |
|---|---|---|
| Store contract (memory and Postgres) | `repositories/__tests__/store-contract-users.ts` | user, personal org (marked, named, settings) and memberships created together; personal-only user; a second personal org for the same user is a `UniqueViolation`; a duplicate email or unknown firm leaves no user and no personal org behind; firms carry `personalOwnerUserId: null` |
| Admin users | `__tests__/routes-users.test.ts` (`personal profile (MUT-120)`) | firm inherits currency/timezone; `شخصي` for `ar`; personal-only from currency+timezone; 422 for each incomplete combination with nobody created; request overrides firm; retry → 409 with exactly one personal org; ADMIN audit rows per org; grant to another user → 409 (owner re-grant → 200 `created:false`); create inside another's personal profile → 409, nobody created |
| Admin orgs / bind | `__tests__/routes.test.ts` (`personal profiles are never bound, keyed or shown as firms`) | API key refused on a personal org (firms unaffected); `personalOwnerUserId` on the org detail; bind refused even with a key planted through the store |
| `/v1/me`, device sessions | `routes-sessions.test.ts`, `routes-device-sessions.test.ts` | `isPersonalDefault` only on the caller's own personal profile; customers/projects/payments `read-write` there; firm `false` |
| CLI | `scripts/__tests__/users-cli.test.ts` | `create` with no `--organization-id`, from `--currency`/`--timezone`, makes exactly one membership and prints `personal <id> Personal` |
| Review fixes | `routes-sessions.test.ts`, `routes-users.test.ts`, `routes.test.ts`, `store-contract-users.ts` | `/v1/me` order is firms then personal, compared without sorting; another user's personal profile is never marked; an unknown IANA timezone gets 422 with nobody created; revoking one's own personal profile gets 409 and the membership stays; a key planted on a personal profile gets 409 on bind and on `GET /v1/customers`; unknown owner gives ForeignKeyViolation; a personal-slug clash rolls back |

Run: server lint 0, typecheck clean, `npm test` 1,333 passed (12 Postgres files skipped), `npm run test:db` on a dedicated database 1,423 passed (82 files), `openapi:check` up to date, build ok; root typecheck clean, `hosted:types:check` matches, `npx vitest run src/hosted` 145 passed.

**Backfill (2026-10-13):** `scripts/__tests__/post-roll.test.ts` (`backfillPersonalProfiles`, DB only): a legacy `ar` user with a USD/Asia/Gaza firm gets `شخصي` with the firm's currency and zone, a membership and two `SYSTEM` audit rows, then nothing on the second run. A user created with a personal profile is untouched. A firmless legacy user is skipped `NO_FIRM`. Not covered: `INVALID_TIMEZONE` (the reason exists only for TD-091), and the concurrent-create `P2002` path.

## MUT-73 — device sync retired (2026-10-12)

Plan: `.claude/designs/mut-73-retire-sync-tests.md`. ADR-053.

**What was run, and what was not.**
- **Before the owner's instructions to skip gates arrived**, the gates ran once on this branch at `eaedf2f`: the code state after the last code commit, merged with main at `6ec7c56`. Results:
  - `npx vitest run`: 190 files, 2,857 passed, 4 skipped;
  - Playwright, full suite on a throwaway config on port 5198: 26/26, on the old `e2e/` suite that MUT-97 has since retired. From here it is replaced by the combined `qa/` run on main;
  - `npm run test:bundles`: passed;
  - `npm run lint`: 0 errors, 13 warnings, none in changed files;
  - `npm run typecheck` and `npx tsc -b`: clean;
  - `cargo test`: 15 passed, 0 warnings;
  - `cargo clippy --all-targets -- -D warnings`: clean.
- **After the instructions**, at the owner's request, **lint, typecheck, clippy and tests were not run again**, pending one combined run on main after every lane merges. That covers the knowledge commits (docs only) and the final merge of main into this branch.
- **The one compile check left in this lane** was the desktop debug build. It was green at `eaedf2f` and was not rebuilt after the final merge.

**Acceptance criteria → evidence.** "Written, not re-run after the final merge" means the test passed at `eaedf2f` but has not run against the merged tree.

| AC | Evidence | Status |
|---|---|---|
| No pairing, bundle, chip or conflict banner in either language | `src/__tests__/noSyncModules.test.ts` (paths, imports and `vi.mock` paths, names, Tauri commands, crates, `qrcode.react`); `scripts/bundle-rules.ts` markers (`.msync`, `start_sync_server`, `Export Sync Bundle`) plus 4 unit cases; browser check in English and Arabic | Browser: done. Tests: written, not re-run after the final merge |
| No module outside OAuth imports a sync path; `tsc -b`, lint, unit suite and Tauri build green | `noSyncModules` import scan; the gates listed above; the debug Tauri build | Green at `eaedf2f`; not re-run after the final merge |
| A v20 database with op-log rows and a paired device opens cleanly, with no sync tables left | `src/db/__tests__/migration-v21.test.ts`: opens without `console.error`, stores gone, every user row unchanged, fresh install at v21; `completeMigrationSafety` v20→v21 writes a snapshot with no sync tables. Browser: a real v20 database (op-log rows, a paired peer, an open conflict, a version snapshot) upgraded to native 210; all 24 user tables byte-identical; no sync stores | Browser: done. Test: written, not re-run after the final merge |
| Rerouted mutations behave the same | `provider.test.ts` (registry is `{ base }`); `useIncomeQueries.test.tsx` (Mark paid and partial payment call `base`, +1 case); `useQueries.test.tsx` (+3 cases: partial payment, payment update, payment delete, on real Dexie); the repository suites unchanged. Browser: a partial payment, a payment edit, a payment delete and Mark paid each updated Income and Home, with no console warnings | Browser: done. Tests: written, not re-run after the final merge |
| Malafat OAuth sign-in still works | 74 moved TS cases plus 10 Rust listener tests. **Desktop IPC smoke** on the debug build under `<desktop-app-id>.mut73`: `bind_oauth_callback` bound 14100; a redirect returned exactly `code=abc&state=xyz` through `await_oauth_callback`; a replayed redirect was refused (listener gone); `cancel_oauth_callback` released the port | Smoke: done. Tests: not re-run after the final merge |
| JSON backup and restore round-trip | `migration-v21.test.ts`: a v20 backup carrying all eight sync tables restores into v21, user rows only. Browser: the real pre-upgrade backup restored 24 rows and recreated no sync store | Browser: done. Test: written, not re-run after the final merge |
| ADR-013 marked Superseded | `DECISIONS.md`: index, status lines and the Superseded table | Done |
| `paired_devices.json` removed on launch | `src-tauri/src/retired_sync.rs` (5 tests). Desktop smoke: `paired_devices.json` and `.tmp` in the isolated config dir were gone after launch, and a neighbouring file survived | Smoke: done. Tests: not re-run after the final merge |

**Desktop smoke, as run.** The method is in PATTERNS, "Smoke a desktop debug build without touching the owner's data".
- **Isolation:** the identifier was overridden, the binary was copied under a unique name, and the owner's `~/Library/WebKit/app` and `~/Library/WebKit/<desktop-app-id>` mtimes were unchanged afterwards. The isolated directories were deleted.
- **Updater, with the shipped capabilities:** `plugin:updater|check` was rejected with "not allowed". `capabilities/default.json` grants no updater permission, so the in-app update check cannot run in any shipped build. This predates MUT-73 and is unrelated to it; it was reported for a ticket. **Fixed 2026-10-13 (MUT-99):** `updater:default` and `process:allow-restart` are now granted; see `updater-capabilities.test.ts`.
- **Updater, with the permission added inline for the smoke only:** the check reached GitHub over TLS and resolved "no newer version". There was nothing on stderr. This is the `ring`-only `rustls` path; `tauri-plugin-updater` installs that provider itself when none is set.

**Browser note.** While files were being deleted under a running dev server, Vite's hot reload logged `removeChild` and `createRoot` errors. That was a dev-only artefact; clean page loads afterwards logged nothing.

**Counts at `eaedf2f`.**
- Deleted: 131 TS cases (with `src/sync`) and 14 Rust tests (pairing, persistence, crypto).
- Added: 17 guard cases, 7 migration-v21 cases, 4 hook cases and 4 bundle-rule cases (2 new `it` blocks, one of them `it.each` over 3 markers), plus 5 Rust cleanup tests.
- Moved: 74 OAuth cases and 10 Rust tests.

### MUT-89 — "All businesses" on Home and Clients (epic MUT-74, 2026-10-12)
Plan: `.claude/designs/mut-89-all-businesses-lens-tests.md`. ADR-051. Tests were written first and failed for the right reason before each unit's code.

| File | Covers |
|---|---|
| `src/lib/__tests__/profileStore.test.ts` (rewritten) | A pick turns the lens off; a repair keeps it; `setAllBusinesses`; `reset`; persisted at v1 without `onOwedScreen`; legacy `'all'` → lens on |
| `src/hooks/__tests__/useActiveProfile.test.tsx` | **AC1:** the option needs an owed screen and 2+ businesses; `isAllProfiles` needs the lens too. **AC3:** `activeProfileId` / `useProfileFilter` stay the working business. **D5:** the auto-correct uses `setWorkingProfile`. **D6:** `setAllBusinesses`, refused with one business. **useOwedLens:** undefined while loading (D2), `''` with no business (D4), every business in All, ignores the route flag (D3). Strict-mode `:114`/`:124` rewritten, `:173` deleted |
| `src/hooks/__tests__/allBusinessesLens.test.tsx` (new, memory router, real stores and fake-indexeddb) | **AC3 / O1:** Home reads every business; `/income` reads the working one with no All option; back on `/`, All returns; a client under the Clients layout is an owed screen |
| `src/__tests__/router.owedLens.test.ts` (new) | `/`, `/clients` and `/clients/$clientId` are tagged on the real route tree; eight other areas are not |
| `src/components/layout/__tests__/AppShell.gate.test.tsx` (new) | **D8:** the page is held until the businesses load; it mounts with no business at all |
| `src/db/__tests__/baseQuery.test.ts` | A list scope: members match; others, unassigned records and `[]` don't |
| `src/db/__tests__/clientOwedIndex.test.ts` | **AC2 / O3 / O4** over two businesses: the total equals the sum of each business's Home; rows plus per-business muted rows add up; a shared client counts both and is tagged with both; a no-entry client carries its own business; unassigned and archived-business records stay out; `byProfile` in scope order; one business unchanged |
| `src/db/__tests__/paymentRecords.test.ts` | `listRecent` over a list carries each row's business and leaves out unassigned and archived-business payments |
| `src/components/clients/__tests__/clientIndexRows.test.ts`, `src/components/ui/__tests__/ProfileBadge.test.tsx` | `profileIds` on rows; `toBusinessBucketRows` order; `BusinessTags` order, `<bdi>`, unknown ids skipped |
| `src/pages/overview/__tests__/OverviewPage.test.tsx` | Mock moved to `useOwedLens` (D7). No tags in one business. In All: one receivables query (ADR-055), per currency across businesses, tags on both sections. Waits for the scope (D2). Reads All on its first render (D3, real lens) |
| `src/components/home/__tests__/HomeNeedsAttention.test.tsx` | Mock moved to `useOwedLens` (D7). In All: both businesses listed and tagged; **the same-frame payment test passes with a list scope** (ADR-055) |
| `src/pages/clients/__tests__/ClientsPage.test.tsx` | In All: reads every business; tags (two on a shared client); no cross-profile badges or their query; one No client row per business; a click sets the working business with All kept on and opens Income; the badges stay in one business |
| `src/components/layout/__tests__/ProfileSwitcher.test.tsx` (new), `TopBar.profileIndicator.test.tsx` (new) | **AC1 / O1 / O2:** All is listed first only on owed screens with 2+ businesses; picking it labels the switcher; picking a business turns it off; off the owed screens the working business is shown. The top bar says All businesses |
| `src/components/__tests__/IncomeDrawer.test.tsx` | **AC4:** from All the business field is up front, empty and required; the Add menu's pick prefills it; off the owed screens it works in the working business |
| `src/components/ui/__tests__/ProfileQuickPicker.test.tsx` (new) | The picker stays inside the window (found in the browser check) |

**What was run (Node 22), on this branch:**
- `npx vitest run`: 219 files, 3,218 passed, 4 skipped;
- `npm run typecheck` and `npx tsc -b`: clean;
- `npm run lint`: 0 errors (12 pre-existing warnings);
- `npm run test:bundles`: passed.

**Browser check** (preview on port 5187, visitor sample, three businesses):
- **Switcher on Clients:** it listed All first; picking it showed 10 clients with tags under each name, and the top bar read All businesses.
- **A shared client from the app:** income added through Add → (picker) → the consulting office for a client created in the tech business. The row showed both tags, and Owed now covered both (₪18,100 + ₪500).
- **An entry with no client in the design studio:** one tagged "No client · 1 entry" row. Its click opened Income in the design studio, listing exactly that entry, with All still on.
- **Income:** the switcher listed only the businesses.
- **Home in All:** Owed now matched Clients' strip, and the rows were tagged.
- **Client profile in All:** Add income showed "Business Profile *" up front and empty (AC4).
- **Arabic RTL** read correctly, and there were no console errors.
- **Two bugs found and fixed:** the tags ran on the name's line (CSS specificity), and the picker overflowed the window.

**Not run:** the `qa/` release-QA kit (no qa spec covers this flow yet).

**Pre-landing review round (tests written first):**
- `SavedFlashAnnouncer.test.tsx`: Show keeps All on.
- `ClientDrawer.test.tsx` and `ProjectDrawer.test.tsx`: each prefills the picker's business.
- `SidebarNav.features.test.tsx`: New → Income/Expense sets the working business before navigating.
- `ProfileQuickPicker.test.tsx`: placed from the saved rectangle, focuses its first business, Escape returns focus, arrows/Home/End move, leaving closes it.
- `IncomeDrawer.test.tsx`: "Create new" client only once a business is chosen.
- `useProfileAwareAction.test.tsx`: the real All state, with a concrete working id.
- `IncomeDrawer.test.tsx`: business before client; from a client; duplicating keeps the business.
- `profileStore.test.ts`: the route flag never writes the saved key.
- `AppShell.gate.test.tsx`: AppShell routes pages through the gate (mutation-checked).
- Third pass: `IncomeDrawer.test.tsx` (the client error says choose the business first; the project field is closed until then), `ProfileQuickPicker.test.tsx` (one Tab stop; focus going nowhere keeps it open), `incomeDrawerKeys.test.ts` (the hint key).

### MUT-84 — Clients split view on wide windows (epic MUT-74, 2026-10-12)

Plan: `.claude/designs/mut-84-clients-split-view-tests.md`. ADR-050. TD-067.

**Not run, at the owner's request.** The owner asked every lane of the epic to skip lint, typecheck and tests until all lanes have merged, then run them once on main. The tests below were written first and failed on the old code (checkpoint `6401562`: 8 files red). The targeted suites passed once mid-build (11 files, 178 tests), before the stop order. They have not run since the breakpoint moved from 1200 to 1280 px and main (MUT-97) was merged in. The full suite, `test:bundles` and any `qa/` run were never run. The split view's browser-level spec (T19: the keyboard walk, Enter/Escape and ←/→ between the panes, the status line, Back after a walk, a deep link with a sort, a resize that keeps the profile, Arabic, axe) was never written and nothing was added under `e2e/`. It is **to port to `qa/` (MUT-97 kit)** as a `split-view` entry in `qa/features/web/clients.yaml` with its spec in `qa/specs/web/clients.spec.ts` (TD-067).

**Update 2026-10-12: the unit tests ran and the browser spec is in `qa/` (TD-067 resolved).** The combined check on main (`eeacd57`) ran the vitest files below green. T19 is now four `qa/` features in `qa/features/web/clients.yaml`, with their tests in `qa/specs/web/clients.spec.ts`, run at 1280 × 720 (exactly `BREAKPOINTS.clientsSplit`):

| Feature | Tier | Covers |
|---|---|---|
| `web.clients.split-view` | secondary | A click opens the profile beside the list; ↓/↑ walk with the URL, focus and `aria-current` following; "Showing Beta Labs" on the status line; Enter/Escape and →/← move focus between the panes; axe on both panes (`clientsSplit` surface, only the known `color-contrast`); Back after the walk returns to the full list |
| `web.clients.split-view-deep-link` | secondary | `/clients/<id>?sort=name&dir=asc` opens both panes sorted by name, with nothing announced; ↓ walks in name order and the URL keeps the sort |
| `web.clients.split-view-resize` | tertiary | A Work search typed in the profile survives 1280 → 375 → 1280 px (the profile never remounts); at 375 px the list is hidden |
| `web.clients.split-view-rtl` | tertiary | In Arabic the list column is right of the profile; ← moves focus into the profile and → back |

All four passed on the first run (`release-qa pw --record`, retries off). Each was also checked against a deliberately broken build: with the walk disabled and the profile keyed by layout, all four failed on the assertion that guards the broken behaviour. Still covered only in jsdom: Alt+← left alone, keys typed in a field, ↓ from the list's search box, and the ends of the walk.

| File | Covers |
|---|---|
| `src/components/clients/__tests__/clientsSearch.test.ts` (new) | `parseClientsSearch` (unknown values dropped, numeric `q` as text, every sort column), `mergeClientsSearch` (cleared search and defaults removed), `resolveClientsSearch` (owed / desc / '') |
| `src/components/clients/__tests__/useClientsSearch.test.tsx` (new) | On a real memory router: reads the URL; writes with `replace` on `/clients` and on `/clients/:id` (path kept, no history entry); defaults leave the URL |
| `src/components/clients/__tests__/clientsSplitView.test.ts` (new) | Key mapping in LTR and RTL; `adjacentClientId` skipping muted rows and stopping at the ends; `keyBelongsToControl` (fields, menu/listbox/dialog/tablist/radiogroup/combobox, open popup button); `hasModifier`; `splitLayout`; `clientProfileRemountDeps` |
| `src/hooks/__tests__/useMediaQuery.test.ts` | `useIsSplitView` asks for `(min-width: BREAKPOINTS.clientsSplit px)` |
| `src/pages/clients/__tests__/ClientsLayout.test.tsx` (new) | On a real memory router with the app's route shape and a profile stub that counts mounts: narrow vs wide arrangements; top bar (name, breadcrumb, Edit, not found); **resize with a profile open does not remount it** (typed value kept); ↑/↓ walk with focus and URL following; muted rows skipped; ends stop without scrolling; first open pushes, walking replaces, Back returns to the list; search and sort kept through walks and clicks, list pane and scroller the same nodes; a fresh profile per client; ↓ from the search box; Enter/→ into the profile, Escape/← back; RTL mirrored; keys in a field and Alt+← left alone; announcement after a walk, silence on a deep-link load |
| `src/pages/clients/__tests__/ClientsPage.test.tsx` | `useClientsSearch` stood in by an in-memory model. MUT-7/MUT-83 behaviour unchanged; sort and search written through the model and read from it; a row click keeps the list's search (`search: true`); rows carry `data-client-id` (muted rows don't); the open row is marked with `aria-current="page"`; ↑/↓ do nothing without `onWalk` |
| `src/pages/clients/__tests__/ClientDetailPage.test.tsx` | Renders no top bar of its own (the layout owns it); the existing sections unchanged |
| `src/lib/i18n/__tests__/clientsSplitKeys.test.ts` (new) | `clients.split.profile` and `clients.split.showing` (with `{name}`) in en and ar |

**Acceptance criteria and their coverage:**

| AC | Covered by | Status |
|---|---|---|
| Named breakpoint; the layout switches without remounting the profile on resize | `useMediaQuery.test.ts`, `ClientsLayout.test.tsx` "resizing across the breakpoint" | Written, not run. Verified in the browser |
| ↑/↓ move the selection, Enter/→ focus the profile, Escape/← return; the selection is announced | `clientsSplitView.test.ts`, `ClientsLayout.test.tsx` "walking" / "moving between" / "announcing" | Written, not run. Verified in the browser |
| Selection, scroll position and filters survive switching clients | `ClientsLayout.test.tsx` "keeps the list, its search and its sort", `useClientsSearch.test.tsx` | Written, not run. Verified in the browser |
| RTL mirrors the columns | `ClientsLayout.test.tsx` "follows the screen in Arabic" (keys only; jsdom has no layout) | Keys written, not run. Columns verified in the browser only |
| An ADR records the navigation change | ADR-050 | Done |
| Tests cover wide vs narrow rendering and keyboard navigation | All of the above | Written, not run. No browser-level spec (TD-067) |

**Verified in the browser** (`web-mut84`, sample data):
- **Widths:** split at 1440 and 1280 px, full page at 1279 and 375 px. At 1200 px with the sidebar expanded, the profile's Work and Payments tables needed 604 px but had 528, so the token moved to 1280, where they fit (608/608).
- **Resize:** 1440 → 375 → 1440 with a Work search typed in the profile kept the same DOM node and the value.
- **Keyboard walk:** URL, focus, `aria-current` and status line follow. ↓ at the last client stays. The history length doesn't change while walking, and Back returns to `/clients`. Enter, → and Tab, ←, and Escape move focus between the panes. Narrow ↓ does nothing.
- **URL model:** search typed in the list stays in the URL through walks; sorting while a client is open keeps the path; the scroll container is the same node.
- **Languages and themes:** Arabic in dark mode, with the list on the right, the profile on the left, ← in and → out.

### MUT-82 — Record payment from Home's Needs attention, with Undo (epic MUT-74, 2026-10-12)
Plan: `.claude/designs/mut-82-home-inline-payment-tests.md`. ADR-055, TD-064. Every new assertion was written first and failed on the old code (a red checkpoint, since folded into the feature commit: 31 failures plus 3 files that did not load).

| File | Covers |
|---|---|
| `src/lib/__tests__/attention.test.ts` (new) | `selectAttentionReceivables`: overdue and due within 7 days (today and day 7 in, day 8 out), undated / paid / expense out, order by due date then client then id, input untouched |
| `src/lib/motion/__tests__/rowExit.test.ts` (new) | No layout → nothing captured; the copy is inert, `aria-hidden`, placed over the row, cells pinned, ids stripped; slides toward the inline end (LTR +x, RTL −x) while fading, then goes; following rows start one row lower and glide to rest; reduced motion fades only; nothing plays while the row is still in the document or after the list has gone |
| `src/hooks/__tests__/usePaymentUndo.test.tsx` (new, fake-indexeddb) | **AC3:** status, remaining and paidAt after Undo equal their values before the payment for an unpaid entry paid in full, a part-paid entry paid in full, and a second partial payment; the toast's message and group; a second payment replaces the first Undo and the first stays recorded; Undo after the offering component unmounts; a failed delete shows the error toast |
| `src/components/home/__tests__/HomeNeedsAttention.test.tsx` (new, fake-indexeddb, real translations, drawer mounted from the store, `ToastContainer`) | **AC1:** the button's name "Record Payment — Remaining: ₪3,550", Tab reaches it after the row's link, Enter opens the drawer and does not navigate; the client link and a click elsewhere on the row open the client; a no-client row's button opens the entry. **AC2:** a partial payment keeps the row with ₪2,550 left and Owed now updated. **AC5:** a full payment removes the row, lowers Owed now and shows the Undo toast; a `MutationObserver` proves no DOM batch shows the row gone with the old Owed now, or the reverse; focus moves to the next row's button; Undo brings back the row, Owed now and the entry exactly, with focus on the row |
| `src/pages/overview/__tests__/OverviewPage.test.tsx` | Owed now and Needs attention read one `useReceivables({ profileId })`; `useAttentionReceivables` is not called; the list is selected and ordered from the receivables |
| `src/components/drawers/__tests__/PartialPaymentDrawer.test.tsx` | `onRecorded` gets the created record before `onClose`; nothing reported on a refusal or an update; returning to the entry passes the callback along |
| `src/lib/__tests__/stores.test.ts` | `onRecorded` travels with the open options, clears on close, survives an edit of the same entry and not of another |
| `src/lib/__tests__/toastStore.test.ts`, `src/components/ui/__tests__/ToastContainer.test.tsx` (new) | A `group` replaces its toast; others stack; a toast waits while hovered or focused and resumes with the time left; the action runs once and removes it |
| `src/components/ui/__tests__/RecordPaymentButton.test.tsx` | `compact`: label alone, amount still in the accessible name |
| `src/lib/i18n/__tests__/homePaymentKeys.test.ts` (new) | `overview.paymentRecorded`, `paymentRecordedNoClient`, `undoFailed` in en and ar, with their placeholders |
| `qa/specs/web/home.spec.ts` (`web.home.attention-pay-*`, ported 2026-10-12) | See below |

**Browser spec, ported to `qa/` on 2026-10-12 (TD-064 item 7).** The dropped spec was recovered from the pre-rebase checkpoint `660ba96` and ported as four features in `qa/features/web/home.yaml`, with their tests in `qa/specs/web/home.spec.ts`. The axe check now runs inside the full-payment flow, as every `qa/` axe check does since MUT-97:

| Feature | Tier | Covers |
|---|---|---|
| `web.home.attention-pay-full` | secondary | Axe on Home with the buttons (`home` surface); the drawer prefilled with $1,200, the amount focused; the copy slides more than 100 px toward the inline end, fading below 0.5, then goes; Owed now $1,500 → $300; focus on Beta Labs' Record Payment; the toast "Recorded $1,200 from Acme Studio"; Undo brings back the row and Owed now, with focus on the row's button |
| `web.home.attention-pay-partial` | secondary | $200 of $1,200: the row stays, named "Remaining: $1,000"; Owed now $1,300 |
| `web.home.attention-pay-reduced-motion` | tertiary | The copy only fades: x stays 0, opacity drops below 1 |
| `web.home.attention-pay-rtl` | tertiary | In Arabic (switched from Settings) the copy slides more than 100 px to the left |

All four passed on the first run (`release-qa pw --record`, retries off), and each failed against a deliberately broken build: ignoring reduced motion, dropping the focus hand-off, and forcing the slide to the right failed the full, reduced-motion and Arabic features; the partial feature rightly kept passing. This closes AC4's real-browser proof.

**Original note.** `e2e/home-record-payment.spec.ts` (5 Playwright tests, written for this ticket, passed 5/5 before main was merged in) was dropped when main retired `e2e/` (MUT-97): **to port to `qa/` (MUT-97 kit)**. It covered, in a real browser: a full payment from a Needs attention row (the row's copy slides toward the inline end, more than 100 px, fading below 0.5, then goes; Owed now drops; focus moves to the next row's Record Payment; the toast reads "Recorded $1,200 from Acme Studio"; Undo brings the row and Owed now back with focus on the row's button); a partial payment (the row stays, named "Remaining: $1,000", Owed now $1,300); reduced motion (the copy only fades, x stays 0); Arabic (the copy slides left, below −100 px); and axe on Home with the buttons (the `home` surface). It needed `logIncome` to take a `dueDate` and a `localDateFromToday(days)` helper, which go with the port.

**What was run, and what was not.** At the owner's request, lint, typecheck and tests are **not** part of this lane's finish: they run once on main after every lane has merged. Before that instruction arrived, on this branch before merging main (Node 22): `npx vitest run` 198 files, 3,006 passed, 4 skipped; `npm run typecheck` clean; `npm run lint` 0 errors (15 warnings, none in changed files); the five browser specs, then in `e2e/`, 5/5 on a throwaway config (port 5195, deleted). **Not run at all:** the full browser suite and `npm run test:bundles`. **Not re-run after:** the exit-snapshot id fix and bringing in main (MUT-83, MUT-87, MUT-66, MUT-97, MUT-62, MUT-73, MUT-84; the branch is rebased on `eba9676`). After MUT-73 retired the `synced` repositories, `usePaymentUndo.test.tsx` reads `getRepositories().base` instead (a mechanical change). The merged tree has never run, so every acceptance criterion rests on the combined run on main. **Covered only by written-but-unrun tests on this tree:** AC1–AC3 and AC5 (vitest files above). **AC4 (reduced motion swaps the slide for a fade)** is covered on this tree only by `rowExit.test.ts`; its real-browser proof was in the dropped spec.

**Verified in the browser** (`web-mut82`, entries created for the check; the pane was hidden, so actions were driven from the page and read back from the DOM):
- English: a full payment on ₪3,550 took the row off and Owed now from ₪5,637.5 to ₪2,087.5 in the same read, toast "Recorded ₪3,550 from Acme Studio · Undo", focus on the next row's button; Undo restored both. A partial ₪1,000 kept the row with ₪2,550 left and Owed now ₪4,637.5; Undo restored it.
- Arabic (RTL): the same full and partial flows, the amount typed in Arabic-Indic digits ("١٠٠٠" → "يبقى ‏2,550 ₪ مستحقًا"), the toast "تم تسجيل ‏3,550 ₪ من Acme Studio · تراجع".
- Found and fixed there: a payment drawer opened while another drawer's exit snapshot was still in the page submitted the snapshot's form (duplicate `id="partial-payment-form"`); snapshots now strip ids.
- Light/dark, EN/AR, 1280 and 375 px, the slide-out mid-frame and the drawer were checked from Playwright screenshots (headless, so the motion runs). At 375 px the Record Payment button moves to its own line (container query); there is no page-level horizontal scroll.

### MUT-81 — After saving, show where the entry or payment landed (epic MUT-74, 2026-10-12)
Plan: `.claude/designs/mut-81-after-save-feedback.md` (two `/plan-eng-review` passes, one `/plan-design-review` pass). ADR-057, TD-077, TD-078.

| File | Covers |
|---|---|
| `src/lib/__tests__/savedFlashStore.test.ts` (new) | `flashTarget`/`matchesFlash` pure; `markSaved` sets/resets state, a second save replaces the first; claim on a settled matching report, not on an unsettled one; unclaimed only once every registered list has reported settled with no match; one claim is enough even if another list never has the row; deregistering the only unsettled list lets resolution proceed; the backstop fires unclaimed with zero registered lists, and a claim before it cancels it; the tint clock starts at the claiming report, not at `markSaved`; `rearm` restarts the clock and sets `messaged`; `clear` resets everything; never written to `localStorage` |
| `src/hooks/__tests__/useSavedFlash.test.tsx` (new) | `useSavedFlashRows` claims a visible row once settled; does not report settled while loading; deregisters on unmount, letting resolution proceed without it; `useSavedFlashResolution` exposes `pending`/`claimed`/`flashIds` |
| `src/components/layout/__tests__/SavedFlashAnnouncer.test.tsx` (new) | Renders nothing while unresolved; announces "Saved" politely once claimed and raises no message; raises the message with Show when nothing claims the row; Show switches the active profile, navigates, and re-arms so the original message can't fire twice; never shows the same message twice for one save |
| `src/lib/i18n/__tests__/savedFlashKeys.test.ts` (new) | `savedFlash.*` keys non-empty in en and ar, with `{client}` kept |
| `src/lib/__tests__/utils.test.ts` | `isolate()`: wraps in FSI (U+2068…U+2069); does not force a strong right-to-left string to render left-to-right (the case the LRI it replaces got wrong) |
| `src/components/clients/__tests__/OwedNowSummary.test.tsx` | `:65` (renamed from "keeps amounts left-to-right…") now expects the shared `isolate()`'s FSI codepoint — a deliberate tripwire against a silent revert to the old LRI |
| `src/components/__tests__/IncomeDrawer.test.tsx` | Captures the saved entry for the flash with the client's name resolved at save time (create); captures an edit too |
| `src/components/drawers/__tests__/PartialPaymentDrawer.test.tsx` | Captures a recorded payment (`ids: [record.id, transactionId]`) and an updated one; skips the flash when the transaction has no `profileId` (defensive, legacy data) |
| `src/components/home/__tests__/HomeNeedsAttention.test.tsx` | A full payment raises **no** flash (the drawer's unconditional `markSaved` is undone by `clear()` in the branch `captureRowExit` already fires); a partial payment tints the row it keeps (`tr.row-flash`) |

**Scope note.** The design review (`/plan-design-review`) approved eleven refinements beyond the ticket's five literal acceptance criteria; this build implements the mechanism and all five criteria, and discloses the rest as TD-077 (anchored-strip presentation, kept as the existing Toast instead) and TD-078 (pagination, the Owed-now tick, currency-block collapse, and a focus chain outside Home) rather than silently dropping them.

**What was run.** `npm run lint`: 0 errors (12 pre-existing warnings, none in changed files). `npm run typecheck`: clean (both `tsconfig.app.json` and `tsconfig.hosted.json`). `npx vitest run`: 218 files, 3,186 passed, 4 skipped (pre-existing). `npm run build`: clean (the one chunk-size warning is pre-existing, unrelated to this change). **Not run:** `npm run test:e2e` / `release-qa` — no browser spec was written for this ticket in this session.

## Hosted API — MUT-61: Received on Malafat profiles (2026-10-12)

Plan: `.claude/designs/mut-61-malafat-received-capture-tests.md`; regression contract D3 in the brief. Run (Node 22, `server/`): `npm test` 1,354 passed / 14 skipped; `npm run test:db` 1,450 passed (twice in a row).

| Area | File | What is pinned |
|---|---|---|
| Matrix | `auth/__tests__/writability.test.ts`, `api-key.test.ts`, `store-guard.test.ts`, `__tests__/writability-drift.test.ts` | `capture` is session read-write on both profile kinds, invisible to a key; `sessionScopesFor('MALAFAT')` holds `capture:write`, not `payments:write`; `capture:write` is never issuable; the domain list is pinned exactly; the brief row matches; the generic per-method table covers `capture`/`undoCapture` for every principal × profile |
| Repository contract | `repositories/__tests__/store-contract-capture.ts` (new; memory + Postgres) | capture writes POSTED/CAPTURE/source/person with no allocations; create writes INTEGRATION; undo reversed → already-reversed; refused on full or partial allocation with nothing changed; not-found for another person, organization, a Malafat payment or an unknown id; `origin`/`allocationState` filters; D2 (a matter is a hint until allocated); the project filter on page 2 |
| Migration | `repositories/__tests__/migration-mut61.test.ts` (new) | backfill CAPTURE exactly where `createdByUserId` is set; schema has no drift afterwards |
| Rules | `income/__tests__/compose.test.ts` | `incomeCaptureRulesFor` both ways; `linked-required`: no client, unlinked client, PROJECT-only reference, derived client from a matter |
| Routes | `__tests__/income-routes.test.ts` | AC 1–6 on profile M: 201 unallocated capture; matter kept; matter alone → client derived and checked; 422 CUSTOMER_REQUIRED / CUSTOMER_NOT_LINKED / PROJECT_CUSTOMER_MISMATCH with nothing written; Owed 403 with nothing written; idempotent replay writes one payment; key → PRINCIPAL_NOT_ACCEPTED; undo 204 → 204, 409 after full/partial allocation, staged race (allocation before the write) → 409 with the allocation intact, Malafat payment → 404; payment view fields + filters via the key; summaries count it once and drop it after allocation; `/v1/me` income rules |
| Regression (D3) | `__tests__/writability-routes.test.ts`, `inbox-filing.test.ts` | every other READ_ONLY row unchanged (403, zero writes); the one intended change (Received, no client → 422) is its own named test; inbox file-as-income on M still 403 |

## Hosted API — MUT-100: Contingency fee agreements (2026-10-13)

Plan: `.claude/designs/mut-100-contingency-agreements-tests.md`; regression contract R5/D7 in the brief. Run (Node 22, `server/`): `npm test` 1,490 passed / 17 skipped; full suite on Postgres 1,613 passed (after both pre-landing review cycles). `repositories/__tests__/prisma-lock-conflict.test.ts` pins which Postgres failures count as a retryable lock conflict.

| Area | File | What is pinned |
|---|---|---|
| Pure maths | `agreements/__tests__/contingency.test.ts` (new) | AC 1–4 figures; half-up rounding (33.33 %, 20.5 %, exact half); rate bounds; counted upfront: posted or not, voided/commission lines excluded, stored nets vs grosses by pricing basis, stored splits beat a re-split (R4/D6), never below 0 |
| Summaries | `summaries/__tests__/compute.test.ts` (rows added) | contingency is fixed-like; PENDING while awaiting even with the upfront paid; OUTSTANDING / PARTIALLY_PAID after the award; PAID_IN_FULL once decided and paid; hearing FIXED + contingency sum in `agreed`; latest ACTIVE contingency shown; FIXED + RETAINER mix regression row |
| Repository contract | `repositories/__tests__/store-contract-mut100.ts` (new; memory + Postgres) | terms persist; `updateContingencyTerms` / `recordOutcome` / `correctOutcome` all-or-nothing under the version; record stale once an outcome exists; correction credits in full, voids, writes new terms; `has_payments` with nothing written; unposted commission returned by `listUnpostedDue` |
| Migrations | `repositories/__tests__/migration-mut100.test.ts` (new) | the two files apply in order, one transaction each, after a pre-existing agreement; the CHECK refuses a CONTINGENCY row without a valid rate or a treatment; no schema drift |
| Routes | `__tests__/routes-mut100.test.ts` (new, 29 tests) | create both treatments and ₪0 upfront; FIXED `[]` → `NO_INSTALLMENTS`; PATCH terms (If-Match, nothing-changed, frozen after outcome); AC 1–5 end to end (23,600 / 21,830 / nothing / NO_RECOVERY / 17 % → 18 %); due-date default and override; credit between preview and record → `PREVIEW_STALE`; FIXED hearing agreement; second record, race, idempotent replay; crash heal; audit metadata pinned; validation rows; `VAT_RATE_MISSING`; correction (full credit + void + new line, terms fix, matrix), `OUTCOME_HAS_PAYMENTS` from the route and from the store; project summary block |
| Review fixes | `routes-mut100.test.ts` › "review fixes (D1–D4)", `store-contract-mut100.ts` (7 rows added) | voided line never posts; cancel refuses after an outcome (store + racing route); upfront moved after compose → stale / `PREVIEW_STALE`; reason outside the token; credited-not-paid commission refused; correcting a never-posted line; VAT-included CREDITED; read-only key 403; two corrections racing on Postgres (one `updated`, one `stale`, one credit). Mutation-checked: each fails with its fix reverted |
| Regression | every existing server suite | unchanged assertions; edits limited to the API version pins (`1.16.0-mut100`), record fixtures gaining the new fields, and the MUT-59/MUT-61 migration harnesses applying history one transaction per file |

## Hosted API — MUT-131: Idempotency for POST /v1/inbox (2026-10-13)

Found while planning MUT-125 (the phone app's offline outbox). ADR-061. Run (Node 22, `server/`): `npm run lint` clean; `npm run typecheck` clean; `npm test` 1,523 passed / 18 skipped; `npm run test:db` (Postgres, scratch databases) 1,650 passed; `npm run build` clean.

| Area | File | What is pinned |
|---|---|---|
| Repository contract | `store-contract-inbox.ts` (2 cases added; memory + Postgres) | `userIdempotency`: new → in_progress → replay; mismatch on a different fingerprint or a different operation; `fail` releases the key; a stranger presenting the identical literal key string gets a fresh claim, never the owner's replay; `get` returns the stored claim, null after fail, nothing for another person |
| Routes | `__tests__/inbox-routes.test.ts` (4 new cases) | missing `Idempotency-Key` → 422; replay (same key + body) → identical entry, `Idempotent-Replayed: true`, confirmed via a follow-up list call that only one entry exists; same key + different body → 422 `IDEMPOTENCY_KEY_REUSED`; two different people using the identical literal key each get their own entry |
| Regression | `inbox-routes.test.ts`, `inbox-filing.test.ts`, `inbox-isolation.test.ts` | every direct `POST /v1/inbox` call updated to send an `idempotency-key` header — these pre-dated the requirement and would otherwise 422 |
| Migration | no dedicated migration test — plain additive `CREATE TABLE`, no CHECK constraint, no backfill, nothing a replay-the-history test would catch that `npm run test:db`'s scratch-database setup doesn't already exercise | `migration-mut107.test.ts` now applies the rest of the migration history before its final schema diff (matching `migration-mut61.test.ts`'s and `migration-mut100.test.ts`'s existing pattern) — it previously stopped right after its own file, which broke the first time a later migration (this one) was added |

Session writes to `POST /v1/inbox` with no identity (an API key) are covered by the existing `refuses an API key outright` case in `inbox-routes.test.ts` — refused before the idempotency middleware ever runs, so it needed no new test.

## Hosted API — MUT-107: Contingency fee proposals (2026-10-13)

Plan: `.claude/designs/mut-107-contingency-fee-proposals.md` (MUT-100 plan §11, D9/D10 already locked). Run (Node 22, `server/`): `npm test` 1,505 passed / 18 skipped; `npm run test:db` (Postgres, scratch databases) 1,630 passed.

| Area | File | What is pinned |
|---|---|---|
| Routes | `__tests__/routes-mut107.test.ts` (new, 14 tests) | propose contingency at ₪1,500 and ₪0; out-of-range rate → `COMMISSION_RATE_INVALID`; negative upfront → `AMOUNT_INVALID`; FIXED propose at ₪0 still refused (regression); one open proposal per project across types; approve with and without a terms override (agreement carries the override, the proposal keeps the originally proposed terms — ADR-060); ₪0 upfront approve with no schedule → 201, no installments; upfront > 0 with no schedule → `SCHEDULE_REQUIRED`; a ₪0 approve with a schedule sent anyway → `NON_POSITIVE_INSTALLMENT` (the pre-existing schedule guard already covers it, confirmed rather than reimplemented); FIXED approve with no schedule → `SCHEDULE_REQUIRED` (the reviewed D10 regression); FIXED approve with a `contingency` override → `NOT_CONTINGENCY`; negative agreed amount → `AMOUNT_INVALID` |
| Summaries | `routes-mut107.test.ts` (organization summary describe block) | one FIXED (10,000) + one CONTINGENCY (1,500 upfront) proposal sum to 11,500 in `proposed`; the customer row's proposal entry carries `contingency` |
| Repository contract | `store-contract-m8.ts` (1 row added; memory + Postgres) | `feeProposals.create` persists and round-trips `commissionRateBasisPoints`/`upfrontTreatment`; a FIXED proposal carries neither |
| Migration | `repositories/__tests__/migration-mut107.test.ts` (new) | applies cleanly on top of the full history (including MUT-100's two-file enum split, sequenced correctly); the CHECK rejects one-set-one-null on a raw insert; a both-or-neither row round-trips; no schema drift |
| Regression | every existing server suite | unchanged assertions; edits limited to the API version pin (`1.17.0-mut107`), one `routes-m8.test.ts` assertion gaining the new `contingency: null` field, and `migration-mut100.test.ts` gaining the same "apply the rest of history before the schema diff" step `migration-mut61.test.ts` already had (it previously stopped right after its own files, which only broke once a later migration — this one — was added) |

Session writes to the new routes (403 `READ_ONLY_PROFILE`) are covered by `writability-routes.test.ts`, which derives its cases from every route's declared security.

### MUT-102 — Brand v2 foundation (epic MUT-101, 2026-10-12)
Plan: `.claude/designs/mut-102-brand-v2-foundation-tests.md`. ADR-058. Each unit's tests were written first and failed for the right reason (missing font files; the evaluator refusing the old four-copy `theme.css`; the missing plugin, cache rule and font checks; 41 `color: var(--accent)` sites; axe and the browser for the rest).

| File | Covers |
|---|---|
| `src/test/css/brandCss.ts` (new support) | postcss-based `:root` evaluator for OS light/dark × `data-theme` × reduced motion; `var()` resolution; OKLCH ↔ sRGB, `color-mix(in oklch)`, compositing, WCAG contrast; src scans for custom-property definitions and bare `var()` references |
| `src/styles/__tests__/brand.test.ts` (new, node) | **harness:** every JSON hex within ±1 of its OKLCH; mix/contrast edge cases; cascade, the six state combinations, refusals. **fonts:** sha256 pins, `@font-face` set, Plex Mono via @fontsource, retired packages gone from `package.json` and the entries. **drift:** `--m-*` = JSON. **tokens:** every var resolves in 4 states, no colour literal, colour tokens only over `--m-*`, radii on the brand scale, body 16 and the type roles, faces, motion + reduced motion, TD-048 font half, no Inter features. **contrast:** light ≥ 7, dark ≥ 4.5 over the plan's pair list; purple text = primary-hover; placeholder ≥ 4.5 and below muted. **names:** the 132 pre-rewrite names stay defined. **references:** no new dead `var()`; the allowlist (48) shrinks only. **accent-text guard** |
| `scripts/__tests__/vite-config.test.ts` | Snapshot updated on purpose (plugin; version masked). Preload plugin in all three builds; font runtime cache CacheFirst/12, `font` only; no `otf` in precache; `findEmittedAsset` hit/miss; `fontPreloadTag` with the base |
| `scripts/__tests__/check-bundles.test.ts` | `cssUrls`, `unresolvedUrls` (missing file, escaping the dist), `fontProblems` (retired face, missing/altered Thmanyah, preload missing/without crossorigin/wrong file) |
| `qa/specs/web/brand.spec.ts` (new) | axe incl. contrast, light and dark: Home, payment drawer, Income, income drawer, Clients split, Settings, landing. EN/AR: Thmanyah Sans body 16px and loaded; Serif Display headings (landing headline inner lines too); Plex Mono tabular on Home, Income and Clients amounts; no off-origin font/stylesheet. ThemeToggle 4 states (`--bg`) + focus ring. 375/1280 × EN/AR fit, screenshots attached; TD-083's two overflows annotated |
| `qa/specs/portal/signin.spec.ts` (new; `portal` app in `qa.config.mjs`) | `/v1` stubbed 401: Thmanyah Sans body, heading Serif Display 700 in EN/AR, no off-origin font; axe light and dark (`region` known, TD-082) |
| existing `qa/specs/web/*` | Now enforce `color-contrast` (empty `KNOWN_AXE_VIOLATIONS` for the app); axe waits for drawers and animations to settle |

**What was run (Node 22):** `npx vitest run` 225 files, 3,390 passed, 4 skipped · `npm run typecheck` clean · `npm run lint` 0 errors (12 pre-existing warnings) · `npm run test:bundles` passed · `npm run build:desktop` built · `npm --prefix server test` 70 passed, 12 skipped · QA web + portal on `vite preview` builds (a gitignored throwaway config, ports 5192–5194; dev servers broke lazy chunks under parallel workers while optimising deps): 45/45, 90/90 with `--repeat-each=2` · PWA offline after one visit: Thmanyah still renders · landing LCP (Fast 3G, 4× CPU, median of 5): 4116 ms on main → 4744 ms (TD-081). **Not run:** `npm run tauri dev` with the network off; `check-bundles`' url() resolution in `dist-desktop` stands in for it.

**Review round (qa-reconcile, 2026-10-12).** New and changed tests. Each new guard was red before its fix.

| File | Covers |
|---|---|
| `brand.test.ts` › `rendered pairs` | Every `src` rule that sets a colour and an opaque background clears 7:1 light / 4.5:1 dark in 4 states. Every stylesheet parses. `KNOWN_LITERAL_PAIRS` (6 CSV literals) is shrink-only |
| `brand.test.ts` › `contrast` | Token pairs composited over `--bg` and `--surface`. New grounds: `--bg-subtle`, `--surface-hover/2`, row and nav tints; `--on-accent-subtle`; `--on-status` on the status inks and their hovers; `--text` on `--surface-3` and lavender. `--focus` on `--bg` ≥ 3:1 |
| `brand.test.ts` › `tokens` | oklch hue-drift guard (> 30°). Mono stack falls back to Thmanyah Sans. `a:not([class]):visited` |
| `brand.test.ts` › `fonts` | `src/assets/fonts` holds exactly the pinned files, and the pins live in one JSON. Only theme.css sets the page face. No mono rule asks for 600+. `html` disables bold synthesis |
| `brand.test.ts` › `focus` | No `inset var(--focus-ring)`. Primary/danger/success/warning take `--focus-ring-on-fill`, including a hovered primary. No literal colour in a focus rule |
| `brand.test.ts` › `accent-text guard` | Also `var(--accent, fallback)`, multi-line declarations, and `.ts` files |
| `scripts/__tests__/check-bundles.test.ts` | `fontProblems` flags a font preload (it used to require one) |
| `scripts/__tests__/vite-config.test.ts` | No build preloads a font. Snapshot back to main's plugin list (version masked) |
| `profileAvatarStyle.test.ts` (new), `ProfileBadge.test.tsx`, `ProfileSwitcher.test.tsx` | No inline style without a readable colour; white initials on a chosen one |
| `qa/specs/web/brand.spec.ts`, `qa/specs/portal/signin.spec.ts` | Enter moves focus into the Clients profile pane and shows a ring. Known overflows fail past their measured width (Income 726px, drawer 480px). Theme toggling is bounded. The portal heading is read from its translations |

**What was run (Node 22):**
- `npx vitest run`: 226 files, 3,418 passed, 4 skipped;
- typecheck clean; lint 0 errors (12 pre-existing warnings);
- `test:bundles` passed;
- QA web + portal on `vite preview`: 90/90 with `--repeat-each=2`, after setting the Arabic Income ceiling to its measured 726px.

**Perf runs:** landing LCP medians: preload high 4664 ms, low 4356 ms, none **3964 ms**; main 4116 ms; CLS 0.009 throughout.

**Still not run:** `npm run tauri dev` with the network off. The AAA axe rule in the browser is TD-086.

### MUT-103 — Brand v2 app sweep: no literal outside a token (epic MUT-101, 2026-10-13)

Plan: `.claude/designs/mut-103-brand-sweep.md`. ADR-058 (amendment). TD-079 (narrowed). Nine commits on `feature/mut-103-brand-sweep`: the guard and baseline first (TDD — detector fixtures were red before the matching code), then the alias codemod, then one surface group per commit, then density, then knowledge files.

| File | Covers |
|---|---|
| `src/test/css/brandCss.ts` › `cssLiterals`/`scriptLiterals`/`tabularWithoutMono` (new) | A colour (hex, `rgb/hsl/hwb/lab/lch/oklab/oklch/color()`, `white`/`black`), a px/rem font-size, or a px `*radius` in a CSS declaration; a whole-string colour or a numeric `fontSize`/`borderRadius` in TS/TSX; any `<style>` element in TSX; a `tabular-nums` rule with no `--font-mono` in the same rule. Each has `it.each` fixtures for what it catches and what it leaves alone (`transparent`, `currentColor`, `0`, `%`, `em`, `calc(var(--radius-*) - 1px)`, an href fragment, prose containing `rgb(`) |
| `brand.test.ts` › `literals` › `the repo` | Every file outside `src/styles/` and the D4 user-data allowlist (`ALLOWED_LITERAL_FILES`) has zero literals; `KNOWN_LITERALS` (shrink-only, now `{}`) and `KNOWN_TABULAR_WITHOUT_MONO` (now `[]`) fail on a new file, a higher count, or a stale (too-low) count — so a fixed file must be removed from the list, not just left at a smaller number |
| `brand.test.ts` › `tokens` | `--radius-xs`/`--text-micro` resolve and match the JSON (D1); `FROZEN_THEME_NAMES` no longer lists the deleted aliases; the mono-weight check (`asks Plex Mono only for the weights it ships`) fails a rule that sets `font-family: var(--font-mono)` and `font-weight: var(--weight-semibold|bold)` (or a literal 600+) in the same declaration block |
| `brand.test.ts` › `references` | No new dead `var()` — the 48-name allowlist the foundation left is gone entirely, so this is now a plain "zero dead references" check, not a shrink-only one |
| `qa/specs/web/brand.spec.ts` › `@web.brand.layout` | The Clients row is ≥ 48px tall at 1280px (D5, new); the existing 8-surface × 2 scheme × 2 viewport × 2 language matrix (Home, Clients, Income + both drawers, Settings, Import, Expenses, Planning) still fits, with `KNOWN_OVERFLOW` unchanged from its MUT-102 baseline |

**What was run (Node 22, this session):** `npx vitest run src/styles/__tests__/brand.test.ts` 168/168 · `npx vitest run src/styles` and `src/pages/landing` (217 tests total) · `npm run lint` 0 errors (6 pre-existing warnings) · `npm run typecheck` clean · `npm run build` (web) succeeded · `npm run test:bundles` passed · `npx playwright test qa/specs/web/brand.spec.ts` against a local `vite dev` server (QA_CONTEXT override, no QA engine): 16/16, including the new row-height assertion at all 8 layout-matrix combinations. **Not run this session:** the full `npm run test:run` Vitest suite (explicitly skipped per instruction) and the desktop/hosted builds.

## MUT-111 — App-association files and the /capture web fallback (2026-10-13)

Epic MUT-63. Serves `/.well-known/apple-app-site-association` and
`/.well-known/assetlinks.json` from the API origin, generated from config
(all-or-nothing: `config.ts` fails fast at boot on a partial set, a
Terraform `lifecycle.precondition` catches it earlier at `plan` time), plus
a `/capture` route on the hosted portal that redirects to the first
profile's expenses page (signed-in) or through sign-in first (signed-out),
never a 404. Unblocks MUT-113 (iOS) and MUT-114 (Android, already partially
built against this ticket's config shape).

| Area | File | What is pinned |
|---|---|---|
| Config | `server/src/__tests__/config.test.ts` | all four app-association vars default absent; all four set parses; each of the four set alone throws `ConfigError` naming the missing ones; an empty string on any one is refused by the existing schema validation |
| Routes | `server/src/__tests__/well-known-routes.test.ts` (new) | both routes 200 + `application/json`, no redirect; AASA carries exactly `['/p/*/expenses*', '/p/*/payments*', '/capture*']` and the `teamId.bundleId` appID; assetlinks grants `handle_all_urls` + `get_login_creds` for the Android package with every fingerprint; a blank entry from a trailing/doubled comma is dropped |
| App wiring | `server/src/__tests__/portal.test.ts` (rows added) | `appAssociation` absent → both well-known paths still get the JSON 404, not the SPA shell, even with the portal build mounted; `appAssociation` present → answers directly with no portal build; both mounted → well-known paths win over the SPA shell, `/health`/`/ready`/CSP unaffected |
| Route security | `server/src/__tests__/route-security.test.ts` | unchanged — confirms the new routes (outside `/v1/*`) need no `security` declaration |
| Hosted portal | `src/hosted/session/__tests__/auth-states.test.tsx` (new "MUT-111" block) | signed-out `/capture` → `/sign-in?next=%2Fcapture`; signed-in with a profile → lands on `/p/<id>/expenses` and it actually renders ("No expenses recorded…"); signed-in with zero profiles → S11's existing "no profiles" screen |

**What was run (Node 22):**
- `server/`: `npm run lint` clean; `npm run typecheck` clean; `npm test` 1,538 passed / 18 skipped; `npm run build` clean; `openapi:check` up to date (the two new routes are behind the same off-by-default `appAssociation` dependency as the portal routes, so the committed spec — generated with every optional dependency disabled — is unaffected, matching precedent).
- root: `npm run lint` 0 errors (12 pre-existing warnings, none in touched files); `npm run typecheck` clean; `npm run test:run` 3,432 passed / 4 skipped, one unrelated flake (`ExpenseDrawer.oneTimeFields.test.tsx`, times out only under full-suite parallel load, passes in isolation — not touched by this ticket); `build:web`, `build:hosted`, `build:desktop` all clean.
- Terraform: `terraform fmt` clean; `terraform validate` not run (no cached provider plugins in this environment) — the `dynamic "env"` block and `lifecycle.precondition` are standard HCL already used elsewhere in GCP modules, but a real `terraform plan` against a scratch project is the first opportunity to catch anything this review missed.

**Still not run (inherently manual, see `server/DEPLOYMENT.md` §4d):** Apple's AASA validator and Google's Digital Asset Links tester against a live deploy — no test harness in this repo calls either service's live infrastructure.

## MUT-94 — Expenses "Total expenses" strip stale-source fix (2026-10-13)

Root cause: since MUT-14, real expenses live in `db.expenses`, but
`aggregateTransactionTotals*` only ever summed `expensesMinor` from
`db.transactions`, which has held no real expense rows since. Fixed at the
repository layer (`transactionRepo.getOverviewTotals(ByCurrency)`,
`projectSummaryRepo.list`/`get`) and in `InsightsPage`'s monthly trend chart
(a 4th reader with its own independent copy of the same bug), additively —
`db.expenses` is summed alongside the legacy `db.transactions` `kind:'expense'`
path (ADR-062), not instead of it, since demo seed data and CSV import still
write that legacy shape (TD-105, follow-up MUT-138).

| Area | File | What is pinned |
|---|---|---|
| New helpers | `src/db/__tests__/aggregations.test.ts` | `filterExpensesByDateAndCurrency`/`filterExpensesByEntity`/`filterExpensesByEntityAndDate`/`sumExpensesMinor`/`sumExpensesByCurrency` — empty input, date-range filter, currency filter, project/client entity filter, `deletedAt` exclusion |
| Repository | `src/db/__tests__/transactionRepo.test.ts`, `src/db/__tests__/projectRepo.test.ts` | 5 existing tests that seeded `kind:'expense'` **transactions** (impossible via real app usage since MUT-14) switched to seed real `db.expenses` rows via `expenseRepo.create` — this is exactly the gap that let the bug ship; new `projectSummaryRepo.get` case covers the same for the single-project read path |
| Expenses ledger | `src/pages/expenses/__tests__/ExpensesLedgerPage.test.tsx` | strip sums the `mockExpenses` fixture ($900, all USD), not a stale ₪0; a dedicated $42 case matches the ticket's literal acceptance criterion |
| Insights | `src/pages/insights/__tests__/InsightsPage.test.tsx` | monthly trend's expense figure includes a `db.expenses`-sourced row on top of the legacy transaction-side one ($1,000 + $500 = $1,500) |

**Scope note:** `clientSummaryRepo`/clients pages were checked and confirmed to
never read `expensesMinor` (receivables/owed only) — not affected, no fix
needed. `IncomePage` reads `useOverviewTotalsByCurrency` but only destructures
`paidIncomeMinor`/`unpaidIncomeMinor` — unaffected visually, though the
underlying totals it reads are now also correct. `getOverviewTotals`
(singular-currency variant) has zero current UI callers; fixed anyway for
consistency since it shares the same code path as `getOverviewTotalsByCurrency`.

**What was run (Node 22):** `npx vitest run`: 228 files, 3,449 passed, 4
skipped; `npm run lint` 0 errors (12 pre-existing warnings, none in touched
files); `npm run typecheck` clean; `npm run build` (web) clean.

**Out of scope, filed separately:** MUT-138 — Import Data writes expense rows
as `kind:'expense'` transactions instead of `db.expenses`, so imported
expenses never appear on `/expenses`; `TransactionsPage`'s row-click handler
for such a legacy row also looks up the wrong table for editing. Found while
tracing this bug's full reader graph, not built here.

## MUT-138 — Import writes expenses into db.expenses; legacy row edit routing fixed (2026-10-13, ADR-069)

Follow-up to MUT-94/TD-106. Two independent fixes: (1) CSV import
(`ImportDataPage.tsx`) now writes expense rows via a shared
`importExpenseRow()` helper into `db.expenses`, with a `profileId` resolved
once per import run and threaded through every entity created, not just
expenses; (2) `ProjectDetailPage.tsx`'s row click for a legacy
`kind:'expense'` transaction now opens a new `LegacyExpenseEditDrawer`
instead of `ExpenseDrawer`, which was looking the row up in the wrong table.
`TransactionsPage.tsx`/`ImportDataModal.tsx` had the identical bugs but were
confirmed dead code (unrouted/unrendered — confirmed against `src/router.tsx`,
where `/transactions` redirects to `/income`) and were intentionally left
unfixed here; MUT-145 (merged to main the same day) deleted both outright,
porting `ImportDataModal`'s tests onto `ImportDataPage.test.tsx`. Merging
this branch with MUT-140/MUT-141/MUT-145 (all landed the same day) also
surfaced and fixed two real pre-existing JOD gaps in shared code: the
drawer's amount prefill hardcoded `/100` (now `currencyExponent`-aware), and
`ExpenseFormFields.tsx`'s amount input hardcoded `step="0.01"`, which
silently blocked saving any 3-decimal JOD amount in the real `ExpenseDrawer`
too (a step mismatch fails the browser's native constraint check before the
submit event fires at all — no visible error).

| Area | File | What is pinned |
|---|---|---|
| New helpers | `src/utils/__tests__/csvImport.test.ts` | `importExpenseRow` writes `db.expenses` not `db.transactions`, category resolves against `db.expenseCategories` (creates once, reuses on a repeat name), client/project id resolution from the import's name maps, skips a row missing amount/currency/date, defaults title; `resolveImportProfileId` returns an already-selected profile unchanged, auto-creates a default profile (English and Arabic name) via `businessProfileRepo.create`, matching `WelcomeModal`'s skip shape, when none exists |
| CSV import, page | `src/pages/settings/__tests__/ImportDataPage.test.tsx` | a CSV expense row lands in `db.expenses` (via `expenseRepo.list()`) and not `db.transactions`, with the category in `db.expenseCategories` not the legacy global `db.categories` (AC1, AC3) — merged into MUT-145's ported suite for the one live import page |
| Legacy edit drawer | `src/components/drawers/__tests__/LegacyExpenseEditDrawer.test.tsx` | loads an existing `db.transactions` row by id (not `db.expenses`); a save preserves `kind:'expense'`/`status:'paid'` and never writes `db.expenses`; delete asks for confirmation and soft-deletes (`deletedAt`) only when confirmed; saving with no category selected doesn't fail; a stale `clientId`/`projectId` pointing at a deleted record renders without crashing; a JOD row loads and saves at 3-decimal precision |
| Store | `src/lib/__tests__/stores.test.ts` | `openLegacyExpenseDrawer`/`closeLegacyExpenseDrawer` state transitions |
| Edit routing | `src/pages/projects/__tests__/ProjectDetailPage.test.tsx` | both the row-click and the title-click paths for a `kind:'expense'` transaction now call `openLegacyExpenseDrawer`, and explicitly assert `openExpenseDrawer` is NOT called (the exact regression this ticket fixes) |

**Scope note:** `src/demo/seedData/transactions.ts` is unchanged — explicitly
out of scope per the ticket (dev/demo-only), so the two-table split isn't
fully eliminated, only the import and edit-routing consequences MUT-138's
acceptance criteria named. `ImportDataPage.tsx`'s own income/expense CSV
loops still hardcode base-100 amount parsing (wrong for JOD) — pre-existing,
tracked separately as TD-112 (filed during MUT-141's build), not fixed here.

**What was run (Node 22, on the fully merged tree with MUT-140/141/145):**
see this merge's own verification note for exact counts — full `npx vitest run`,
`npm run lint`, `npm run typecheck` (both tsconfigs), `npm run build` and
`npm run build:hosted` all green before landing.

### MUT-139 — Settings IA reorg (2026-10-13)
Plan: `.claude/designs/settings-ia-reorg.md`. IA/placement only, no visual redesign. Two gaps from the original review corrected during planning/build after reading the actual code and tests: the Theme control is an intentional shared-state pattern (MUT-79), not a duplicate — dropped from scope; `/settings/import` already has a working "back to Settings" button (just not the shared `TopBar` breadcrumb pattern) — logged as TD-108 instead of forcing a header-component swap.

| File | Covers |
|---|---|
| `src/pages/settings/__tests__/SettingsPage.a11y.test.tsx` | Updated heading-presence list (profile/language/theme/currency/data — About, Advanced Features and Data Tools are mocked out, each covered by its own test). New DOM-order assertion locks in Business Profiles first. New `describe('enabled currencies')`: toggling a currency off calls `updateSettings` with the new array, toggling a disabled one back on, and refusing to disable the last remaining currency (no mutate call) |
| `src/pages/settings/__tests__/AboutSection.test.tsx` (new) | One h2, zero h3s. App name/description shown once; current version shown exactly once (in the update-status row, not duplicated in the About blurb — a pre-existing duplication the merge made glaring, fixed as part of it). Checking/error/up-to-date/has-update states each show the version. Support links, desktop download links and the all-versions link |
| `src/components/__tests__/BusinessProfileDrawer.test.tsx` | Field labels updated to "Document Currency"/"Document Language" (same collision as `ProfileDetailPage`'s Document Defaults tab, found in a second file while fixing the first) |

**What was run (Node 22):** `npm run lint` 0 errors (12 pre-existing warnings, none in touched files); `npm run typecheck` clean; `npx vitest run` 229 files, 3,461 passed, 4 skipped; `npm run build` (web) clean.

**Logged, not fixed here:** TD-107 (enabled-currencies toggle has no control for a currency outside USD/ILS, e.g. one that reached `enabledCurrencies` via JSON import — never shipped live before this ticket restored the toggle, so not a regression); TD-108 (`/settings/import`'s custom header vs. the shared `TopBar` breadcrumb pattern used everywhere else in Settings).

### MUT-139 follow-up — Settings visual redesign (2026-10-13, ADR-064)
Wireframe: `.claude/designs/mut-139-settings-visual-redesign-wireframe.html`, built from real Brand v2 tokens, reviewed and refined twice before implementation.

| File | Covers |
|---|---|
| `src/components/ui/__tests__/SegmentedControl.test.tsx` (new) | Radiogroup renders one radio per option with the current value checked; click calls `onChange` with the new value and does nothing when clicking the already-selected option; arrow keys move selection and wrap at the ends; roving tabindex (only the selected option is tab-reachable); accepts `labelledBy` |
| `src/pages/settings/__tests__/SettingsPage.a11y.test.tsx` | Heading list updated: Language/Theme/Currency titles replaced by one `preferences.title`; DOM-order assertion updated to 3 inline headings (Profile, Preferences, Data); new test confirms Language/Theme/Currency render as plain text inside the merged card, not headings; new tests exercise the segmented controls end to end — Theme via the mocked `setTheme`, Language via the real `LanguageProvider` (with a `beforeEach` `localStorage.removeItem` so the real provider's persistence can't leak state into later tests) |
| `src/components/ui/__tests__/ProfileBadge.test.tsx`, `BusinessProfileDrawer.test.tsx` | Unchanged — `ProfileBadge` reused as-is for the Business Profiles no-logo fallback, no new test needed since its existing contract already covers this use |

**What was run (Node 22):** `npm run lint` 0 errors; `npm run typecheck` clean; `npx vitest run` on the settings + SegmentedControl suites green throughout; full-suite run (3,470/3,474) was clean immediately before the final two CSS/JSX tweaks (family-wrapper margins, currency-pill colour), which touched only class names and a CSS rule, not test-observable behavior. Verified live via Playwright against the dev server, light and dark themes — this caught two defects the wireframe couldn't show: Data Tools still read as a separate full-width section (tint alone wasn't enough; fixed by moving it inside the width cap, confirmed with Basel first) and the enabled-currencies pills' solid fill read as visually loud next to the new segmented controls (fixed with a softer tint).

---

## MUT-140 — JOD currency support (2026-10-13)

JOD is a 3-decimal (fils) currency, unlike USD/ILS/EUR (all 2-decimal) — the risk this ticket guards against is the exact one the sister Flutter app hit (MUT-72 → MUT-119): a 2-decimal assumption baked into shared formatting code, discovered only after shipping.

| File | Added | Covers |
|---|---|---|
| `server/src/__tests__/money.test.ts` | +5 | JOD parses/formats/round-trips at 3 decimals; rejects a 4th fractional digit; `isSupportedCurrency('JOD')` and `currencyExponent` for all four currencies |
| `src/lib/__tests__/utils.test.ts` | +9 | `formatAmount`/`parseAmountInput`/`parseAmountToMinor`/`parseCurrencyInput` at JOD's 3 decimals, including the `maxDecimals: Infinity` half-up rounding path; the regression case proving USD still caps at 2 decimals after the arithmetic generalized from hardcoded base-100 to exponent-driven; `amountInputCurrency` reads a JOD token; new `currencyExponent()` unit |
| `src/components/drawers/__tests__/IncomeDrawer.schema.test.ts` (new) | 5 | The amount/currency `superRefine` cross-field check directly against the exported zod schema (cheaper and more precise than a full component render): JOD accepts 3 decimals, rejects a 4th; USD still rejects a 3rd after the schema restructuring; non-positive amounts rejected for any currency |
| `src/components/drawers/__tests__/IncomeDrawer.locked.test.tsx` | 0 (regression) | Full suite re-run green after the schema `superRefine` restructuring and the `incomeFormSchema.ts` extraction — no behavior change to the locked-transaction flow |
| `src/utils/__tests__/csv.test.ts` | +2 (new `exportDataToCSV` describe block) | A JOD transaction exports at 3 decimals (not rounded to 2 — this was a real bug: the hardcoded `/100` divisor produced a 10x-too-large amount); a USD transaction is unaffected |
| `src/utils/__tests__/csvValidation.test.ts` | +1 (1 updated) | JOD accepted as a valid CSV currency; the "invalid currency" error message updated to list JOD among the valid options |
| `src/features/documents/__tests__/pdf.test.ts` | +1 | `DocumentPdf.tsx`'s independent local `formatAmount` (a second, separate implementation from `utils.ts`'s) also made currency-aware — found mid-ticket: the PDF renderer doesn't use `Intl.NumberFormat` the same way, so it carries its own exponent table that had the identical hardcoded-2-decimal bug |
| `src/pages/landing/__tests__/landingCopy.test.ts` | 1 updated | The public FAQ's currency list now includes JOD (`CURRENCY_NAME_KEYS` is an exhaustive `Record<Currency, string>` — the type widening forced this as a real decision, not a type-check formality) |
| `src/components/drawers/__tests__/ExpenseDrawer.schema.test.ts` (new — this drawer's first test file) | 6 | qa-reconcile gap found and closed same-session: ExpenseDrawer's amount field never validated decimal precision for any currency (only non-empty) — a USD expense typed with a 3rd decimal silently rounded instead of being rejected. Added the same amount/currency `superRefine` cross-field check as `IncomeDrawer` (schema extracted to `expenseDrawerFormSchema.ts`): JOD accepts 3 decimals, rejects a 4th; USD rejects a 3rd; non-positive rejected; the pre-existing recurring-type cross-field checks still enforced (regression) |

**What was run (Node 22):** `npm run typecheck` clean · `npm run lint` 0 errors (12 pre-existing warnings, unrelated) · `npm run build` succeeded. Targeted `vitest run` on every file listed above: 256 tests passed. **The full suite (`vitest run` with no path filter) was not re-run this session** (explicit instruction mid-session) — run it before merge to confirm no regression outside the files touched here.

**Scope note:** document/invoice generation (`DocumentFormPage.tsx`, `DocumentDrawer.tsx`, `LineItemsTable.tsx`) was briefly widened to accept JOD, then reverted — that whole feature is being removed (MUT-145, product direction is digital-ledger-only). `DocumentPdf.tsx`'s fix above stayed, since it's the same defensive type-completeness category as the aggregation fixes, not new JOD feature investment in a surface that's going away.

## MUT-145 — Retire document generation; MUT-158 — profile import (2026-10-13)

Each acceptance criterion maps to a test (plan: `.claude/designs/mut-145-remove-documents.md`).

| File | Added / changed | Covers |
|---|---|---|
| `src/__tests__/noDeadDocumentModules.test.ts` (new) | 15 | AC1/AC7 guard: deleted paths stay gone (documents module and pages, DocumentDrawer, TransactionsPage, ProfileDetailPage, ImportDataModal, PDF services, DocumentIcon, `public/fonts`); `@react-pdf/renderer` not a dependency; no app source names a deleted module or an absolute `/fonts/` path; barrels clean |
| `src/db/__tests__/retainedDocumentSchema.test.ts` (new) | 3 | AC3: both tables stay at v21; rows read back unchanged and round-trip through backup/restore |
| `src/db/__tests__/transactionRepo.test.ts` | 2 rewritten, isLocked block removed | AC2: a row seeded with `lockedAt`/`lockedByDocumentId` updates and soft-deletes |
| `src/components/drawers/__tests__/IncomeDrawer.legacyLock.test.tsx` (replaces `.locked`) | 2 | AC2: a legacy-locked entry opens editable with no notice and saves an edit |
| `src/components/layout/__tests__/FeatureNoticeBanner.test.tsx` | +2 | A stored retired key (`invoices`) never renders a raw i18n key; a notice of only retired keys shows no banner |
| `src/__tests__/router.gateKeys.test.ts`, `router.gates.test.ts` | +4, lists trimmed | `/documents`, `/documents/$`, `/settings/profiles/$profileId` redirect; document routes no longer exist |
| `src/lib/features/__tests__/*` | updated | AC4: five areas; a stored `invoices` switch is dropped; retained documents enable nothing and survive gating |
| `src/components/__tests__/BusinessProfileDrawer.test.tsx` | +5, 2 removed | IA: Identity/Money/Contact order; no letterhead fields; name-only create with no email; a malformed email is still rejected; edit keeps stale letterhead fields |
| `src/db/__tests__/profileImport.test.ts` (new) | 11 | MUT-158: create/merge remap every ID and link (incl. retained documents); profile-scoped duplicates; email-less profiles never match; FX dedupe; existing sequence kept |
| `src/pages/settings/__tests__/ImportDataPage.test.tsx` (new, ported from the modal) | 18 | The live import page: drop zone, errors, legacy replace, v2 create/merge choice, duplicates, stats without documents, and a real Settings → Export → Import round trip with links intact |
| `ClientDetailPage`, `SidebarNav.features`, `OrphanedRecordsDrawer`, `migration-v20`, `migration-safety`, `settingsRepo`, `paymentRecords`, `RecordPaymentButton`, `brand` | updated | No invoice actions or Documents nav; partial-failure assign via a failing write instead of a lock; v20/restore enable nothing from documents; legacy-lock payment tests reframed |

| qa-reconcile review regressions | +4 | F1 `profileImport.test.ts` (same-name project under another client stays separate); F5 `ImportDataPage.test.tsx` x2 (a full backup is refused and data kept; a file with nothing to import is refused); F3 round trip (an archived client and project keep their entries linked). Each was proven red before its fix. |

**Retired:** `documentRepo.test.ts`, `features/documents/__tests__/{pdf,totals}.test.ts`, `paymentRequestService.test.ts`, `IncomeDrawer.locked.test.tsx`, and the ImportDataModal block of `ImportExportModals.test.tsx` (ported).

**Gate (Node 22):** `npm run typecheck` clean, `npm run lint` 0 errors (5 pre-existing warnings), `npx vitest run` 233/233 files (3420 tests) green, `npm run build` succeeds; `dist-web` has 0 `react-pdf` hits and no `fonts/` (3.2 MB).

## MUT-141 — Currency conversion logging (2026-10-13)

New `kind: 'conversion'` on `Transaction`, excluded from P&L totals, on a new dedicated `/conversions` page gated by a 7th feature flag — see ADR-067 for the two findings that reshaped this ticket mid-build (the "excluded by construction" premise was false until the aggregation branches were tightened; the "Transactions ledger" the ticket assumed exists is dead code).

| File | Added | Covers |
|---|---|---|
| `src/db/__tests__/aggregations.test.ts` | +3 | A conversion row contributes 0 to `paidIncomeMinor`/`unpaidIncomeMinor`/`expensesMinor` in `aggregateTransactionTotals`, `aggregateTransactionTotalsByCurrency` (per-currency), `aggregateTransactionTotalsWithActivity` (also confirms `lastActivityAt` still tracks it); mixed-batch case alongside real income/expense rows |
| `src/lib/__tests__/aggregations.test.ts` | +2 | `calculateForecastKPIs`: a past AND a future conversion in the same batch touch neither `cashOnHand` nor `leaving` (the exact two branches that would have miscounted it as an expense); `calculateMonthActuals`: a conversion contributes 0 to `expenses`/`received`/`unpaid` |
| `src/lib/features/__tests__/features.test.ts` | 1 updated, +1 | "six areas" → "seven areas" assertion updated for the new `conversions` key; new assertion that `FEATURE_DATA_PROBES.conversions` is `[]` (never auto-enabled by data, same as `insights`, for a stronger reason — see ADR-067 point 5) |
| `src/components/drawers/__tests__/conversionFormSchema.test.ts` (new) | 10 | Valid two-currency conversion parses; JOD's 3rd decimal accepted independently on either side; a 4th decimal / wrong-precision rejected independently on either side (proves the two `superRefine` checks don't leak into each other); non-positive amount rejected on either side; same-currency conversion rejected; date required; note optional |
| `src/components/__tests__/ConversionDrawer.test.tsx` (new) | 4 | Create flow writes `kind:'conversion'`, `status:'paid'`, both currency legs, and the selected profile to `db.transactions`; the implied-rate readout renders and matches hand-computed expectation; same-currency conversion blocked before any write; edit flow loads an existing row's both amounts/currencies/notes correctly and re-saves |
| `src/pages/conversions/__tests__/ConversionsPage.test.tsx` (new) | 5 | Empty state; a row renders both currency amounts (exact `Intl.NumberFormat` output, not an assumption) and the correct implied rate; the default this-month date range excludes an out-of-range conversion; search filters by note text; row click opens the edit drawer with the right `transactionId` |
| `src/utils/__tests__/csv.test.ts` | +2 | A conversion row exports both legs at each currency's own precision (JOD's 3 decimals preserved, not rounded); `toCurrency`/`toAmount` are blank for income/expense rows (no cross-contamination) |
| `src/utils/__tests__/csvValidation.test.ts` | +6 (1 updated) | Valid conversion row passes; missing `toAmount`/`toCurrency` each rejected with their own message; invalid `toCurrency` rejected; same currency on both sides rejected; missing date rejected; the "invalid type" error message updated to list `conversion` among valid types |
| `src/lib/features/__tests__/routeGuard.test.ts` | 0 (no change needed) | Already generic over `FeatureKey` — `requireFeature('conversions')` is covered by the existing key-agnostic suite with no new test required |
| `src/pages/insights/__tests__/InsightsPage.test.tsx` | +1 | **`/qa-reconcile` finding, fixed same session:** this page's own `summaryTotals` doesn't route through the shared `aggregations.ts` module — it had the identical bare-`else` bug, duplicated inline, missed by the first pass. Test proves a conversion row no longer inflates the Expenses KPI ($1,000 → would have been $1,500 uncaught). `ReportsPage.tsx` has the same duplicate logic but is confirmed-unreachable dead code (`/reports` redirects to `/insights`) — not fixed, not tested, consistent with how this ticket's other dead-code discoveries were handled |

**Known gap (not closed this session):** `ImportDataPage.tsx`'s new conversion-import branch has no render/integration test — the whole page has none (TD-111), a pre-existing gap this ticket's branch inherited rather than fixed. Covered indirectly (row-shape validation + export round-trip), not end-to-end.

**What was run (Node 22):** `npm run lint` 0 errors (13 pre-existing warnings, unrelated — the `react-hooks/incompatible-library` `watch()` warning already exists on every other React Hook Form drawer) · `npm run typecheck` clean · `npm run build` succeeded (new `ConversionsPage` chunk code-split as expected) · full `vitest run` (no path filter): 3,536 passed / 4 skipped, after the `/qa-reconcile` fix above.

## MUT-47 — The storage seam made complete and linted (2026-10-13, ADR-071)

Every storage call outside `src/db` now goes through `getRepositories()`; moves were characterized before they were made (D8).

| File | Added | Covers |
|---|---|---|
| `src/db/__tests__/provider.test.ts` | +2 | The `plans`, `planAssumptions`, `planScenarios`, `dataset` and `demoData` slots resolve to the Dexie objects |
| `src/hooks/__tests__/usePlanQueries.test.tsx` | rewritten mock, +1 | Mocks the `db` barrel instead of `planRepository`; `usePlanCategorySummary` summarises through the injected `planAssumptions` in the plan's currency |
| `src/db/__tests__/retainerRepo.test.ts` | +4, 4 re-pointed | Characterization (run green against the old helpers first): `refreshDueStates` flips only upcoming rows dated today or earlier; `markMissed`; `getAllMatchSuggestions` skips unpaid, linked and deleted income; regenerating keeps received rows and drops upcoming ones. Match/unmatch/suggestions/summary tests now call the repository methods |
| `src/hooks/__tests__/useRetainerQueries.test.tsx` | +3 | Every retainer hook (summary, suggestions, mark missed, due states, match, unmatch) calls `getRepositories()` |
| `src/db/__tests__/dataset.test.ts` (new) | 5 | `importLegacyV1` replaces the six tables; **a failing write leaves the database unchanged** (D8, proven red without the transaction); `exportCoreTables` returns archived and deleted rows; `wipeCoreData` clears exactly five tables and keeps profiles, expenses and settings; `csvValidationContext` lists names across businesses |
| `src/db/__tests__/csvImport.test.ts` | moved from `src/utils/__tests__/` | Unchanged assertions; module moved into `src/db` |
| `src/db/__tests__/transactionsNeedsReview.test.ts` (new) | 2 | `listNeedsReview`; `resolveNeedsReview` writes exactly `{ profileId, needsReview: undefined }` (no `updatedAt`, TODOS #11) |
| `src/db/__tests__/demoData.test.ts` (new) | 1 | `removeDemoData` deletes `demo_` rows and keeps the person's own clients, entries and business |
| `src/db/__tests__/expenseCategoriesSeedDefaults.test.ts` (new) | 2 | `seedDefaults` creates the preset in the chosen language; it is not de-duplicated |
| `src/__tests__/seamLint.test.ts` (new) | 14 | The ESLint seam rule rejects 8 bypass shapes outside `src/db` and allows `getRepositories`, constants, pure helpers, types and aggregations; it does not apply inside `src/db` or to tests |
| `src/pages/settings/__tests__/DataToolsSection.test.tsx` | updated | Mocks `serializeAllTables` + `downloadBackup` instead of the removed `exportBackup`; asserts the download gets the serialized backup |

Regression net kept unchanged and green: `ImportDataPage.test`, `ImportExportModals.test`, `OrphanedRecordsBanner.test`, `ClientsPage.test` (its spy on `getCrossProfileClientStats` still applies through the slot), `visitorSample.test`, `crossProfileBadges.test`.

**Gate (Node 22, worktree, 2026-10-13):** `npm run lint` 0 errors (6 pre-existing warnings) · `npm run typecheck` clean · `npm run test:run` 246/246 files, 3536 passed, 4 skipped · `npm run build` succeeds. The IncomeDrawer load failure seen on main (TD-073) did not recur in two full runs.

## MUT-88 — Settings in five groups, one home per action (2026-10-13, ADR-072)

| AC | Tests |
|---|---|
| Each action exactly once; duplicates removed | `SettingsPage.structure.test.tsx` (real sections: six buttons once each; the old Export JSON / Export Backup / Import Data / Import Backup and the Data Tools heading are gone), `YourDataSection.test.tsx` (row order, once each) |
| Last backup date stored and shown | `backup.test.ts` (stamp on success only; restore sets the backup's timestamp; newer-version refusal keeps data), `YourDataSection.test.tsx` ("Last backed up" / "Not backed up yet", EN + AR) |
| One scroll area | `SettingsPage.a11y.test.tsx` (every section inside `.settings-column`; `.page-content` uncapped). Browser check: one scroller, at full width |
| Exactly one default | `profileDefault.test.ts` (pick rules + enforce), `businessProfileRepo.test.ts` (two creates, archive hands the default to the earliest real profile, unset moves it, repair on next write), `profileImport.test.ts` (makeDefault), `seedDefault.test.ts` (the welcome-modal race), `backup.test.ts` (restore with two defaults), `migration-v22.test.ts` |
| No Sync row | `SettingsPage.a11y.test.tsx` |
| Order + typed confirmation | `SettingsPage.a11y.test.tsx` (Businesses, General, Features, About, Your data; Delete last and outside every card), `DeleteAllDataModal.test.tsx` (locked until backup + word; case and space tolerant; Arabic حذف; backup failure keeps step 2 locked; real backup, not CSV) |
| Restore routing | `dataFiles.test.ts`, `RestoreBackupModal.test.tsx` (date, count, plural, cancel, failure inline), `YourDataSection.test.tsx` (full → confirm → restore; CSV / business export → import page; unknown → toast), `ImportDataPage.test.tsx` (hand-off preview, profile match after load, taken once) |

Regression contract (review D3): all 6 DataToolsSection cases are ported to `YourDataSection.test.tsx`, and all 9 SettingsPage.a11y cases are kept (the order case is rewritten on purpose).
QA: `qa/specs/web/settings.spec.ts` `@web.settings.export` follows "Export a business". It was not run here; run it on a preview build. The language and theme specs are already broken by MUT-139's radios (MUT-160). Fixed in MUT-160 (below).

**Merged onto MUT-47 (qa-reconcile, 2026-10-13):** `DataToolsSection.test.tsx` (the version MUT-47 updated, line above) is deleted along with the component; its cases are the ones ported into `YourDataSection.test.tsx`. `YourDataSection`, `RestoreBackupModal` and `demoData.seed` were adjusted to call `getRepositories().base.dataset.*` instead of the direct `db/*` imports MUT-88 was built against, per ADR-071's seam; `backUpNow`'s test moved to `src/utils/__tests__/backupDownload.test.ts` alongside its new home. Gate re-run post-merge (Node 22, per Basel no full suite): `lint` 0 errors, `typecheck` clean, targeted suite (profileDefault, migration-v22, businessProfileRepo, profileImport, backup, dataFiles, RestoreBackupModal, ImportDataPage, SettingsPage, DeleteAllDataModal, YourDataSection, seedDefault) 155/155 passed.

## MUT-60 — Every Received income entry is record-backed (2026-10-13, TD-029)

| AC | Tests |
|---|---|
| Saving a new income as Received creates exactly one PaymentRecord for the full amount, dated the payment date | `transactionRepo.test.ts` (`createReceivedIncome`: one record, full amount, dated `paidAt`; atomic rollback on a rejected date; the `hasRecords` edit branch applies afterward), `IncomeDrawer.test.tsx` (strengthened "creates a paid entry when Received is chosen" to also assert the record), `useQueries.test.tsx` (`useCreateReceivedIncome` wiring + invalidation) |
| `listByTransaction` returns that record, and the client's Payments section shows it once | `paymentRecords.test.ts` ("adds no entry row for a fast-added Received entry -- it is record-backed from creation") |
| The upgrade backfills every uncovered paid entry exactly once; running it twice creates no duplicates | `database.test.ts` (`uncoveredPaymentAmount`, every branch, pure), `migration-v23.test.ts` (fully-paid, part-paid, already-covered, top-up-partial-coverage, soft-deleted, archived, expense-skip, future-date clamp, empty DB, fresh install) |
| Owed Now, Recent payments and Last payment unchanged before/after the backfill | `aggregations.test.ts` (`paymentRowsForIncome` reports identical amount/paidAt whether covered by the ADR-033 entry fallback or a backfilled record -- only `source` flips; `summarizeOwedByCurrency` needs no test, it reads only `Transaction[]`, which the backfill never writes to) |
| A migration-safety test covers the new version | `migration-v23.test.ts` ("Migration safety after v22 → v23", mirroring v21's precedent) |

**Found in eng review, folded into scope:** CSV import (`csvImport.ts`) wrote paid income rows the same record-less way, through a third door nothing else in this ticket touches -- `csvImport.test.ts` gained three cases (paid creates a record, blank paidAt falls back to the row date, unpaid creates none).

**Regression sweep for the version bump (v22 → v23):** every test hardcoding the app's current top schema version was re-verified and bumped: `migration-v20/v21/v22.test.ts`, `retainedDocumentSchema.test.ts`, `retainedMonthCloseSchema.test.ts`, and one in `expensesGatingDataSafety.test.ts` that was already stale since MUT-88's v22 bump and had gone uncaught until this ticket's full-suite run.

Full suite (Node 22): 3693/3697 pass (4 pre-existing skips), 262/262 files -- no regressions. `lint` 0 errors (6 pre-existing warnings, none in touched files), `typecheck` clean, `build` clean.

## MUT-160 — The Settings QA specs find Language and Theme as radiogroups (2026-10-14)

| AC | Tests |
|---|---|
| `@web.income.rtl-amount` passes | Already fixed in MUT-103 (`5bd1b09`); passes again in this run |
| No QA spec targets the Language/Theme controls as buttons | `settings.spec.ts` `@web.settings.language` and `@web.settings.theme` now wait for the named `radiogroup`, click `radio`s and assert `aria-checked`. Both failed on main and pass here. `grep` for `getByRole('button'` with العربية/English/Dark/Light/System in `qa/specs` and `qa/support` finds nothing |

Test-only change: no app code, so no unit run. Full `web` suite against the branch (dev server on :5173, `--retries 0`): 42 passed, 3 failed. All 3 fail the same way on main, and this change can't touch them: `@web.brand.type` ×2 (Home loads no IBM Plex Mono face) and `@web.clients.owed-now-parity` (Home's Owed now amount is empty).

## TD-014 (partial) — retainer projections use the local "today" (2026-10-14)

Every case runs at 01:30 on 2026-10-14 in Asia/Jerusalem (`2026-10-13T22:30:00.000Z`, `atInstantIn` from `src/test/atInstantIn.ts`), where the UTC date is a day behind. All six failed on the old UTC helper.

| Path | Test (`src/db/__tests__/retainerRepo.test.ts`) |
|---|---|
| `refreshDueStates` flips a row due today | "refreshes due states: only upcoming rows dated today or earlier become due" (was flaky between 00:00 and 03:00; now deterministic) |
| `end` stamps the local date | "end() stamps the local date as the end date" |
| `generateSchedule` initial state | "a generated row expected today is born due" |
| `generateSchedule` 12-month horizon | "the schedule horizon is twelve months from the local date" |
| `unmatch` restores due | "unmatching the only payment of a row expected today puts it back to due" |
| `list` `daysOverdue` and `getSummary` overdue totals | "a due row expected yesterday is overdue by one day and counts as overdue" |

`paymentRecords.test.ts` now imports the shared `atInstantIn` instead of its own copy. Both files pass with host `TZ` = Asia/Jerusalem, America/New_York, UTC and Pacific/Kiritimati.

Full suite (Node 22): 3751 passed, 4 skipped, 262/262 files. `lint` 0 errors (6 pre-existing warnings, none in touched files), `typecheck` clean, `build` clean.

## TD-120 — a retainer's schedule gets every month and quarter (2026-10-14)

`src/db/__tests__/retainerRepo.test.ts` › `scheduleGenerator` › `generateSchedule` › "every month and quarter gets a row (TD-120)". Each case runs at a fixed instant with `atInstantIn`, so the 12-month horizon is fixed and the full list of period starts can be asserted. All four failed on the old `Date` cursor.

| Case | Instant / zone | Asserts |
|---|---|---|
| Monthly, starts 2026-01-31, pays on the 31st | 2026-01-20, Asia/Jerusalem | 13 consecutive months Jan 2026 – Jan 2027; February ends and is paid 2026-02-28; April paid 2026-04-30 |
| Monthly, starts 2028-01-31 (leap year) | 2028-01-20, Asia/Jerusalem | 13 consecutive months; February ends and is paid 2028-02-29 |
| Quarterly, starts 2026-03-31, pays on the 31st | 2026-03-20, Asia/Jerusalem | Q1 2026 – Q1 2027, five rows, each paid on the last day of the quarter's last month (Jun 30, Sep 30, …) |
| Monthly, starts 2026-01-01 | 2026-01-10, America/New_York | 13 consecutive months, first paid 2026-01-15 |

`retainerRepo.test.ts` (39) passes with host `TZ` = Asia/Jerusalem, America/New_York, UTC, Pacific/Kiritimati and Pacific/Honolulu. Related suites (RetainerDrawer, useRetainerQueries, gating/reconcile/probes, provider, migration-safety): 55/55. Full suite not run at the user's request; `lint` 0 errors (6 pre-existing warnings, none in touched files), `typecheck` clean, `openapi:check` up to date.

## MUT-133 — portal income writes on a personal profile (2026-10-14)

| Suite | Cases |
|---|---|
| `src/hosted/format/__tests__/format.test.tsx` › todayInZone | zone ahead of UTC, behind UTC, exact local midnight, unknown zone → browser calendar |
| `src/hosted/data/__tests__/attemptKey.test.ts` | same body → same key; changed body → new key; after success → new key; stable across renders |
| `src/hosted/data/__tests__/incomeAffordances.test.ts` | personal → both kinds + settle; **Malafat-fed (received: true) → nothing**; writer-null non-personal → nothing; capture vs payments access; rules without Owed; `isSettleable` origin × status |
| `src/hosted/data/__tests__/filters.test.ts` | `newIncome` received/owed only; `settle` uuid only; page parsers; `splitIncomeDrawer` keeps drawer state out of filters |
| `src/hosted/components/__tests__/incomeForm.test.ts` | lenient amounts (commas, ₪, Arabic-Indic, JOD 3 decimals) → canonical; currency mismatch; invalid/zero/negative/blank; schema (Owed needs client, Received rules, future date); request builder isolates kind fields; live line |
| `src/hosted/components/__tests__/incomeApiErrors.test.ts` | every reason → field or toast; READ_ONLY_PROFILE uses the §7.4 sentence; settle race → inline + re-read; NOT_FOUND / RECEIVABLE_NOT_OPEN / VERSION_MISMATCH → toast + re-read |
| `src/hosted/components/__tests__/Toast.test.tsx` | empty polite region exists with no status role; info fills it; message-only keeps the alert |
| `src/hosted/components/__tests__/IncomeCaptureDrawer.test.tsx` | Owed POST with profile header, key and canonical body + Saved status; Owed needs client; Received with method, no Owed fields; defaults summary and auto-open on server DATE_INVALID; profile-zone date cap; retry reuses key, edit mints new; double-click → one POST; kinds follow rules; currency mismatch; Arabic |
| `src/hosted/components/__tests__/RecordPaymentDrawer.test.tsx` | skeleton + disabled Save then title with what's left and context line; full settle sends amount + zone date; partial line + body; over blocks Save; race → new figure + re-read; inline race error; PAID / 404 → nothing left; 500 → unreachable; 409 → toast + re-read; Method radiogroup |
| `src/hosted/pages/__tests__/views.test.tsx` › MUT-133 | personal: no notice, Add, Record payment only on open ADJUSTMENT rows, sticky Actions column; opening/closing the drawer doesn't refetch the list; full settle → row gone, status, focus on next row's button; partial → Partly paid, focus kept; Add Owed → list re-reads, status; Payments defaults to Received + empty-state action; Client detail prefill + tab settle. **Regression**: Malafat-fed and writer-null non-personal → no button, no column, deep links inert, Malafat notice unchanged |
| `ExpenseDrawer.test.tsx`, `ConversionDrawer.test.tsx` (D5) | retry after a network failure resends the same key; default date in the profile's zone |
| Review fixes (qa-reconcile) | race re-read with a **new version** keeps the typed amount, the inline error and the Save block; an untouched full payment keeps the sent amount after a race; empty Paid on → "Choose a date"; collapsed More details reopens on a hidden error; pending Save is `aria-disabled` and still sends one POST; after Add from the empty state focus is on the header Add button; an identical second info toast re-renders; row button names the client |

Run: `npx vitest run src/hosted src/components/ui/__tests__` — 55 files / 704 tests green after the review fixes. Full suite not run at the user's request; `lint`, `typecheck` and `openapi:check` run.

## MUT-186 — /hosted offer page and request form (2026-10-14)

| Suite | Cases |
|---|---|
| `src/pages/landing/__tests__/hostedRequest.test.ts` | validate: required name/email, whitespace-only, 5 bad emails, trimmed email; encode: form-name + exact field order, trimming, joined devices, language (D4), honeypot as typed, profession code; submit: POST url-encoded to `/__forms.html`, 500 → error, thrown → error, **15 s timeout aborts → error (D5)** |
| `src/pages/landing/__tests__/HostedOfferPage.test.tsx` | structure (4 parts in landing chrome), hero names the trade (3A), CTA → `#request`, no-price line, mock aria-hidden with equal balances (5A), tab title; comparison headers and 7 row headers (1A), "Not included" for screen readers, Android coming soon on/off, **no store anchors even with URLs (9A)**; honesty EN/AR (no checkout, price, reports, backup, automatic, sync, sign-up, profiles); form: required vs optional, LTR email/phone in Arabic, hidden honeypot, notice + /privacy (D3), empty submit → errors + focus, email-only focus, error clears on edit, Sending… disabled + one POST, full Arabic body incl. language, success with name/email/2-day promise/focus/free-app link (2A/4A), edit-and-resend keeps answers, failure keeps answers + retry; Arabic RTL with no raw keys |
| `src/pages/landing/__tests__/hostedOfferKeys.test.ts` | `landing.hostedOffer` EN/AR key parity, non-empty, matching placeholders; privacy section in both; 2-working-day promise in lead and success |
| `src/pages/landing/__tests__/PrivacyPolicyPage.test.tsx` | the request-form section names Netlify, its purpose and the contact address |
| `scripts/__tests__/vite-config.test.ts` | twin declares form/netlify/honeypot/hidden; names exactly the posted fields; noindex (D2); emitted as `__forms.html`; web only; out of the SW precache (D2); dev route `/hosted` → `/index.html` (query kept), `/hosted.html` and `/app/hosted` untouched, web only |
| `qa/specs/web/landing.spec.ts` | `@web.landing.hosted`: landing chrome, axe light + dark, empty → errors + focus, 500 → alert in view beside Try again, retry → focused confirmation with the email, body has form-name + language; `@web.landing.hosted-375`: Arabic at 375 fits, laptop hidden, phone shown, thead hidden, full-width row headers, pills ≥ 44px |

| /qa-reconcile fixes | contract: `bot-field` carries no autofill meaning; `request-id` encoded; limits 200/254/40/4000 at the boundary; error codes `required` / `invalid` / `tooLong`. Page: honeypot inside `[hidden]`; `maxLength` on every field; over-long → "Keep this under N characters."; language switched after load → sent as `ar`; a form submit while sending → one POST; retry and edit-resend reuse one `request-id`. `marketingPath.test.ts`: trailing slash dropped once, `/` kept. Privacy: Akismet, IP address, 12 months; Netlify in Sharing; the form named in Scope and Network. `vite-config.test.ts`: the `/hosted` card (og:url `/hosted`, Arabic hero), `withPageMeta` swaps the tags and title, escapes them and keeps the scripts, the plugin emits `hosted-offer.html` (web only), and `netlify.toml` serves it ahead of `/*`, outside the precache. QA `@web.landing.hosted-slash` |

Run: `npx vitest run src/pages/landing scripts/__tests__/vite-config.test.ts`; QA on a dev or preview server with `QA_CONTEXT` pointing `web` at it. **Not testable locally:** Netlify registering the form and emailing it (INFRA §1, post-deploy check).

## MUT-182 — profile management API (2026-10-14)

| Suite | Cases |
|---|---|
| `server/src/repositories/__tests__/store-contract-profiles.ts` (memory + Postgres) | MUT-120 profile owned + PERSONAL at v1; firms unowned; createOwned + membership; cap counts personal, refuses past it writing nothing; granted firm not counted; **C4** two concurrent creates at cap−1 → one created (PG); **C10** type change racing the first seed → one preset (PG, D3); updateOwned versioned, stale; not_found for another owner and a firm; type change uncategorizes live + deleted expenses (version bump), deletes custom + archived categories, seeds preset; same type keeps categories; name + type one bump (D4); stale changes nothing; built-in personal can't become BUSINESS (D2); expense with missing category → FK |
| `server/src/repositories/__tests__/migration-mut182.test.ts` (PG) | backfill: personal → owned + PERSONAL, firm untouched; both CHECKs fire; rest of history ends at the schema (`migrate diff --exit-code`) |
| `server/src/__tests__/routes-profiles.test.ts` | R1 shape + ownership; R2 replay / key reuse / missing key; R3 seven invalid bodies; R4 audit; R5 cap 409 PROFILE_LIMIT (firm member); device session creates; R6/R7 rename + currency, project keeps its currency; R8 stale/garbage If-Match; empty body; R9 type change: preset in Arabic, expense uncategorized, audit rows; R16 name + type together; R11 404 stranger/unknown, 403 NOT_OWNER on a firm; R15 personal: 409 retype, rename OK; R10 preview == result, same type zeros, 404/422; R13 `/v1/me` owned/type/version/order/limits; R14 owned BUSINESS takes customer, project, received, owed, settle, expense |
| `server/src/__tests__/routes-owned-profiles-standalone.test.ts` | BUSINESS and extra PERSONAL: no API key (S1), planted key refused at bind and on a ledger route (S2/S3), no grant to another user (S4), not a provisioning target (S5), owner's membership not revocable (S5); built-in profile still PERSONAL_PROFILE |
| `server/src/__tests__/routes-expenses.test.ts` › R17 | category deleted between check and write → 422 CATEGORY_NOT_FOUND on create and PATCH |
| `server/src/scripts/__tests__/post-roll.test.ts` (PG) | backfilled personal profile owned + PERSONAL; settings taken from an operator firm, never an owned profile |
| `server/src/expenses/__tests__/presets.test.ts` | selector by type: PERSONAL → personal, BUSINESS / null → general, Malafat wins |
| `src/hosted/data/__tests__/incomeAffordances.test.ts`, `src/hosted/pages/__tests__/views.test.tsx` | created BUSINESS profile → both kinds + settle, no lock notice, Add income; writer-null firm (not owned) → nothing |

Run: `npm --prefix server test` (88 files / 1697 tests), `MUTABA3A_TEST_DATABASE_URL=… npx vitest run` on a fresh migrated DB for the Postgres suites, `npx vitest run src/hosted` (30 files / 286 tests). Regression contract: MUT-120's existing tests (routes-users, routes, routes-sessions, store-contract-users) pass unchanged.

### MUT-182 qa-reconcile additions (2026-10-14)
| Suite | Cases |
|---|---|
| `store-contract-profiles.ts` | create writes `organization.created` + `membership.granted` as the person; type change records `removedCategories` + `uncategorized` pairs, `organization.updated` fields, SYSTEM seed; stale writes no audit; D2 refusal leaves categories, expense and audit untouched; **C11** category create racing a retype (PG); **C12** expense moving between categories racing a retype (PG, 5 rounds) |
| `routes-owned-profiles-standalone.test.ts` | an unstamped personal profile is still refused a key and a grant (PERSONAL_PROFILE) and still counts — proven red on the old single-column guard |
| `routes-profiles.test.ts` | `/me` order = membership order; unstamped personal shows owned + PERSONAL and its rename stamps it; its first category list seeds the personal preset (proven red on the old line); preview refuses the built-in profile (409) and a firm (403 NOT_OWNER) |
| `inbox-filing.test.ts` | filing whose category a type change deleted → 422 CATEGORY_NOT_FOUND, entry kept, no expense |
| `post-roll.test.ts` | `repairPersonalOwnership` stamps an unstamped personal profile, idempotent; `updateOwned` stamps it too |
| `migration-mut182.test.ts` | an old-shape personal insert after the migration is accepted and stays unstamped |

Run: targeted suites only (owner's request) — 23 files / 984 tests, then 12 files / 358 tests after cycle 2, on a freshly migrated `mutaba3a_test_mut182`; portal 30 files / 286.

## MUT-194 — edit and delete a logged currency conversion (2026-10-14, ADR-075)

| Suite | Cases |
|---|---|
| `server/src/repositories/__tests__/store-contract-conversions.ts` (memory + Postgres) | new row at version 1, updatedAt = createdAt, not deleted; update at the expected version bumps it and stamps updatedAt, absent keys unchanged, stale returns the current record; not_found for unknown id, other org, deleted row; softDelete changed → unchanged → null (unknown id, other org); get and list hide deleted rows |
| `server/src/repositories/__tests__/migration-mut194.test.ts` (Postgres) | pre-migration rows get version 1, updatedAt = createdAt, deletedAt null; the history ends at the schema (`migrate diff --exit-code`) |
| `server/src/conversions/__tests__/compose.test.ts` › conversionPatch | only sent fields; `notes:null` clears; currency/toCurrency without its amount → AMOUNT_REQUIRED on that field (G1); amount-only on a JOD leg uses 3 digits (G1); amount re-parsed in a new currency; merged same-currency and lone `toCurrency` collision → SAME_CURRENCY; leg swap accepted; bad date / zero amount |
| `server/src/__tests__/routes-conversions.test.ts` | PATCH 200 version+1 with audit `{fields, version}`; device session; stale If-Match → 409 + currentVersion, nothing changed; missing If-Match → 422; AMOUNT_REQUIRED ×2, SAME_CURRENCY, AMOUNT_INVALID, future date → 422; notes-only edit of a 2020 row OK; 404 unknown / other profile / after DELETE. DELETE 204 + 204, audited once, gone from get/list, anchor → 404 ANCHOR_NOT_FOUND; device session; 404 unknown / other profile (G2). Summaries byte-identical after an edit and a delete. API-key sweep covers PATCH and DELETE; full shape includes version/updatedAt |
| `server/src/__tests__/route-security.test.ts` | `CONVERSION_OPERATIONS` includes PATCH and DELETE |
| `server/src/__tests__/conversions-invisible.test.ts` | after create, update and delete, Malafat's `/v1/audit` lists none, also by `entityType`, `entityId` and `action`; the store recorded all three |
| `src/hosted/components/__tests__/HostedTable.test.tsx` | row button in the first cell, Tab-reachable, `.press`; Enter and Space fire once each; mouse click fires once (no double fire); rows unchanged with no role/tabindex; no button without `onRowClick`; `.row-link` CSS has the focus ring |
| `src/hosted/components/__tests__/conversionFormSchema.test.ts` | JOD on either leg; JOD 3 decimals valid, 4 invalid; USD 3 decimals invalid beside a JOD leg; JOD→JOD refused; implied rate across JOD |
| `src/hosted/components/__tests__/ConversionDrawer.test.tsx` › edit mode | prefill + edit title; Save/Delete hidden while loading; load error → Unreachable; PATCH both legs at the loaded version, `notes:null`; 409 → toast, stays open, refetch, refill, next Save at the new version (D6); Delete confirm names both legs (D7) then DELETE + `onDeleted`; cancelled confirm sends nothing; JOD edit; Arabic title and confirm (AC9) |
| `src/hosted/pages/__tests__/ConversionsList.test.tsx` | row click and Enter on the row button open `?conversion=`; close clears it; deleting the anchored conversion drops `anchor`; the currency filter offers JOD |
| `src/hosted/data/__tests__/filters.test.ts` | `?conversion=` uuid kept, malformed dropped; `newConversion` kept; JOD kept, unknown currency dropped |
| Regression | `ExpensesList.test.tsx` row-click test unchanged and green |

Run so far: server `typecheck`, `lint`, `openapi:check`, `npm test` (86 files, 1675 passed, 21 skipped) and `test:db` against a scratch Postgres database (107 files, 1819 passed); `npx vitest run src/hosted` (31 files, 311 passed). The root `lint`/`typecheck`/`test:run`/`build`/`hosted:types:check` set was not run on the final tree in this pass.

## MUT-187 — "Go hosted" in the free web app (2026-10-14, ADR-076)

| Suite | Cases |
|---|---|
| `src/lib/__tests__/goHosted.test.ts` | due when never dismissed; hidden at 0 and at 30 d minus 1 h; due at exactly 30 d and later; future → due; storage round-trip; 5 garbage values → never dismissed; read and write survive a throwing storage; `goHostedEnabled()` off when undefined/desktop, on for web; `hostedPortalUrl()` "" or the stubbed URL |
| `src/components/layout/__tests__/GoHostedCard.test.tsx` | EN and AR: group label, text, Go hosted → `/hosted`, `_blank`, `noopener noreferrer`, sr-only new-tab text, × named and titled "Hide for 30 days"; Tab reaches link then ×, Enter dismisses and calls `onDismissed`; dismissal stored, hidden at 29 d, back at 30 d (fake Date); blocked storage still hides for the tab; hidden while a sample is `preparing` or `active`; no fetch, XHR or sendBeacon across show/click/dismiss |
| `src/components/layout/__tests__/SidebarNav.goHosted.test.tsx` | web: card after Home/Clients/Income and before Settings; desktop: none; collapsed: none; dismiss focuses Settings |
| `src/pages/settings/__tests__/HostedAccountEntry.test.tsx` | EN and AR: title, sentence, prompt, "See hosted accounts" → `/hosted` and "Sign in" → portal URL, both new tab; no sign-in line when the build set no portal URL |
| `src/pages/settings/__tests__/SettingsPage.goHosted.test.tsx` | web: the row is inside the Businesses section; desktop: no row |
| `scripts/__tests__/vite-config.test.ts` | web define = default portal URL, desktop ""; default is a run.app origin; override with trailing slash dropped; 5 bad values throw naming `MUTABA3A_PORTAL_URL`; web/desktop snapshots updated for the new define |
| Browser check (dev server, 2026-10-14) | 1440×800: card 111 px, nav 388 px; 1440×700: card shown, nav 288 px; 1440×640: card `display: none`; × 44×44; Arabic RTL with × at the inline end; dismiss stores the timestamp, focuses Settings, no network entries; Settings row in Arabic with `/hosted` and the run.app sign-in link, both `_blank` |

Run: `npx vitest run src/lib/__tests__/goHosted.test.ts src/components/layout src/pages/settings scripts/__tests__/vite-config.test.ts`; `npm run test:bundles` for the origin allowlist.

## MUT-183 — Hosted portal: profile management, new/rename/currency/type (2026-10-14, ADR-037 amendment)

| Suite | Cases |
|---|---|
| `src/hosted/data/__tests__/profileRules.test.ts` | RU1 `canCreateProfile` false at cap (fixture max 3, so a hard-coded 6 fails), true below; RU2 `profileEditability` per kind (Malafat/firm/owned/built-in `typeLocked`); RU3 `profileKindKey` for all five kinds; RU4 `changedFields` diff-only, empty when nothing changed |
| `src/hosted/format/__tests__/timezones.test.ts` | browser zone prefilled; a zone missing from `supportedValuesOf` still offered; falls back to `[zone]` with no `supportedValuesOf` |
| `src/hosted/components/__tests__/profileFormSchema.test.ts` | FS1 name trimmed/empty rejected/81 chars rejected, currency+type enums enforced; FS2 (R5) missing type → "Choose Personal or Business" |
| `src/hosted/components/__tests__/profileApiErrors.test.ts` | ER1–ER8 one per error-mapping row; AR1 (R3) `apiErrorReason` string/undefined cases, and the pre-existing expense/income/conversion mapper suites pass unmodified |
| `src/hosted/components/__tests__/ProfileCreateDrawer.test.tsx` | CR1 opens over the page, URL unchanged; CR2/CR2b timezone prefill + fact row + Change reveal + 422 auto-reveal; CR3/CR3b create → lands on new profile, `/v1/me` refetched in background, a replayed 201 doesn't duplicate; CR4/CR4b/CR5 Idempotency-Key same on retry, new after an edited body or after success; CR6/CR7 409 PROFILE_LIMIT cap banner, deep state at cap opens disabled; CR8 (R5) type starts unselected; CR9 double-click sends one POST |
| `src/hosted/components/__tests__/ProfilesManageDrawer.test.tsx` | MG1 lists in `me` order; MG2 Malafat/firm rows not buttons, show reason; MG3 rename PATCHes `{name}` with `If-Match`; MG4 a version bump mid-edit still sends the opened version, 409 shows conflict + Reload; MG5 built-in profile has no type control; MG6 `dir="rtl"` + Arabic strings; MG7 403 NOT_OWNER refetches `me`, pane returns to a now-read-only row |
| `src/hosted/components/__tests__/ProfilesManageDrawer.test.tsx` (type change, inline, part of the same suite as MG1–MG7) | TC1 Save GETs the preview, renders the count; TC2 Back sends no PATCH; TC3 Confirm sends one PATCH; TC4/TC4b categories refetched, banner text from the response count, "Open Expenses" closes the drawer; TC5 zero-count copy; TC6 preview failure shows no confirm; TC7 focus to the confirm heading, Back returns it to Save |
| `src/hosted/session/__tests__/auth-states.test.tsx` (edited in place, EM1/EM1b/EM2) | empty state keeps "no Sections nav" + "Sign out offered", changes the copy, adds "+ New profile" opening the create drawer; `/capture` with no profiles unchanged otherwise; the no-profiles-left fallback keeps its copy and button |
| `src/hosted/data/__tests__/filters.test.ts` (RT3 + router merge fix) | `omitShellOverlay` drops the three shell keys, keeps every other; `pickShellOverlay` keeps only the shell keys; a page search rewrite carries an open drawer forward (qa-reconcile regression test for `useReplaceSearch`) |
| `src/hosted/pages/__tests__/views.test.tsx` (Profile switcher block, RT1/RT2/RT4/RT5) | SW1–SW4 switcher entries and sub-lines; RT1 route-inventory snapshot unchanged (no `/profiles/new`); RT2 (critical) opening "+ New profile" on `/receivables` or `/payments` fires no second list GET and keeps the unfiltered empty state; RT4 Back closes the drawer, a deep link opens it over an empty state; RT5 an `editProfile` id that isn't in `me` or isn't owned renders the list, never an edit form |

Run: `npx vitest run src/hosted` — 304 files, 4312 passed, 4 skipped (post qa-reconcile fix). Root gate (`lint`, `typecheck`, `test:run`, `build`, `build:hosted`) all green. **Gap (plan §5, not built):** no `qa/` catalog entry yet for the new profile-management surface — see TECH_DEBT.

## MUT-188 — portal sign-in links out to /hosted (2026-10-14)

| Suite | Cases |
|---|---|
| `scripts/__tests__/vite-config.test.ts` → "portal request link (MUT-188)" | hosted define = `DEFAULT_PUBLIC_ORIGIN + /hosted`; web and desktop define none; default pinned to a `.netlify.app` origin until MUT-112; override trims a trailing slash; `http://`, bare host, empty, `https://` and a path all throw naming `MUTABA3A_PUBLIC_ORIGIN`; the `/hosted` link-preview test reads the default instead of a literal |
| `src/hosted/session/__tests__/auth-states.test.tsx` → S3b | EN: link "Request one" with the stubbed href, no `target`, the only link, "No account?" present, `BANNED` absent; AR: "اطلب حسابًا" / "ليس لديك حساب؟", `dir="rtl"`. S3's zero-links case is untouched (no global in Vitest) |
| `scripts/__tests__/brand-head.test.ts` | `hosted.html` keeps `<meta name="referrer" content="same-origin">` |
| `src/hosted/i18n/__tests__/parity.test.ts` | covers `hosted.auth.request.*` automatically |
| `npm run test:bundles` | `dist-hosted` references only allowlisted origins (Netlify added) and no forbidden phrase; `dist-web` still carries the OAuth client id host |
| QA `qa/specs/portal/signin.spec.ts` `@portal.signin.request-link` | EN and AR on the hosted dev/preview build: link visible, href matches `^https://[^/]+/hosted$`, no `target`, lead text visible, exactly one link, axe clean |

Run: `npx vitest run scripts/__tests__/vite-config.test.ts src/hosted/session/__tests__/auth-states.test.tsx scripts/__tests__/brand-head.test.ts src/hosted/i18n`; `npm run test:bundles`.

## MUT-172 — landing free vs. paid split (2026-10-14)

| Suite | Cases |
|---|---|
| `src/pages/landing/__tests__/LandingPage.test.tsx` → "Get it, free vs paid" | EN: `get-it-paid` says "Unlike the apps above" and "paid plan", its only link is "See hosted accounts" → `/hosted` with no `target`, and the block matches no banned word (price, /month, checkout, sign up, $, android, ios); the free line "Free during early access" is still in `get-it` and "stay free" never appears; AR: "خطة مدفوعة", link "اطّلع على الحسابات المستضافة" → `/hosted`, no سعر/اشترك/إنشاء حساب. The seven-part structure test and the earlier Get it cases are untouched |
| `src/pages/landing/__tests__/landingCopy.test.ts`, `landingCss.test.ts` | unchanged; parity covers `landing.getIt.paid.*`; the CSS contract bans literal scale/opacity (the CTA uses tokens) |
| `release-qa lint` | 0 errors with `qa/features/web/landing.yaml` (13 features) |
| QA `qa/specs/web/landing.spec.ts` `@web.landing.get-it-paid` | EN and AR on a built web preview: lead visible, one link, height ≥ 44 px, press scale 0.96, hover keeps colour and no underline, click → `/hosted` with `#hosted-title` visible |

Run: `npx vitest run src/pages/landing`; `release-qa lint`.

### MUT-190 — Malafat suggestions in the web app (2026-10-14)
| File | Type | Covers |
|------|------|--------|
| `src/lib/__tests__/malafatSuggestions.test.ts` | Unit | resolve (missing → on; junk dropped; deduped); dismiss (switch kept; business-profile retires second-business); `pickClientsMoment` (9/10 boundary, C2 over C3, dismissed skipped, off); `showBusinessAddedNote`; `shouldMarkBusinessAdded` (first business, sample, demo); `malafatSuggestionsEnabled` web/desktop/undefined |
| `src/lib/__tests__/useMalafatSuggestions.test.tsx` | Hook | null until loaded; dismiss keeps the switch and the switch keeps dismissals (nested replace); a moment recorded once; other settings untouched |
| `src/lib/__tests__/malafatMomentStore.test.ts` | Unit | business-added flag; slot counting with idempotent release |
| `src/components/malafat/__tests__/MalafatSuggestionCard.test.tsx` | Component | labelled group, new-tab link, named dismiss; holds/releases the slot; hides at once on dismiss and on link click, retires, hands focus |
| `src/pages/clients/__tests__/MalafatClientsSuggestion.test.tsx` | Component | C2 at ten clients of the working business only, tags; C3 for a second business; nothing while loading, without a working business, off, sample, demo; AR |
| `src/pages/settings/__tests__/MalafatEntry.test.tsx` | Component | one link tagged settings; row stays when off; switch writes; the business-added note replaces the line with one link tagged business-profile; dismiss retires, clears and focuses the row link; no note for one business / off / dismissed; AR |
| `src/components/layout/__tests__/GoHostedCard.test.tsx` | Component | + steps aside while a Malafat suggestion holds the slot |
| `qa/specs/web/settings.spec.ts` | E2E | `@web.settings.malafat`: row link tags; second business → note (business-profile) and Go hosted card hidden; dismiss → row back, link focused, gone after reload; switch off persists, row stays |
| `qa/specs/web/clients.spec.ts` | E2E | `@web.clients.malafat`: two businesses + a client → one card (second-business tags), hidden while searching, dismiss → search focused, gone after reload |

### MUT-191 — Malafat suggestions in the hosted portal (2026-10-15)
| File | Type | Covers |
|------|------|--------|
| `server/src/__tests__/routes-sessions.test.ts` | Integration | `/v1/me` resolves `malafatSuggestions`; PATCH sets `off`, unions dismissals, rejects an empty, unknown, duplicate or oversized body (422), works with a device session, refuses an API key, leaves other users untouched; version pin 1.25.0-mut191 |
| `server/src/__tests__/store-contract-users.ts` (memory + Postgres) | Contract | `updateMalafatSuggestions` unions, keeps `off` when absent, stamps `updatedAt` |
| `server/src/__tests__/route-security.test.ts` | Integration | the route is session, identity and device-identity scoped |
| `src/hosted/data/__tests__/malafatSuggestions.test.ts` | Unit | eligibility (owned business only; firms, personal and Malafat-fed never), Malafat customer, business count, `retireChange`, the hook's PATCH and `ME_KEY` write |
| `src/hosted/components/__tests__/MalafatPortal.test.tsx` | Component | menu items (link href, switch PATCH, nothing on personal or for Malafat customers); Clients card C2 at 10 active (archived not counted), C3 at two businesses, hidden while searching, suppressed while C1 is due, dismiss → PATCH + `onGone` + nothing more this visit, Arabic; created note on the marked profile only, not when dismissed, survives StrictMode and is gone after leaving |
| `src/hosted/shell/__tests__/UserMenu.malafat.test.tsx`, `components/__tests__/ProfileCreateDrawer.test.tsx` (CR3c/CR3d), `session/__tests__/endSession.test.ts` | Integration | through the real router: menu order and in-place toggle; a new Business profile lands with the note, a Personal one without; sign-out resets the moment store |
| `qa/specs/portal/malafat.spec.ts` | E2E | `@portal.malafat.menu` (axe on the menu), `@portal.malafat.clients` (EN two offices + search + dismiss + reload, axe on the card; AR ten clients RTL), `@portal.malafat.created`, `@portal.malafat.none` |

### MUT-209 — Arabic by default in the web app and the portal (2026-10-15)
| File | Type | Covers |
|------|------|--------|
| `src/lib/i18n/__tests__/core.test.tsx` | Unit | `DEFAULT_LANGUAGE` is `ar` |
| `src/hosted/i18n/__tests__/HostedLanguageProvider.test.tsx` | Component | Arabic in an `en-US` browser with nothing stored, nothing stored; adopting the account's `en`; a stored choice beats the account; an explicit switch persists, the default never does |
| `server/src/__tests__/routes-users.test.ts`, `routes-sessions.test.ts`, `scripts/__tests__/users-cli.test.ts` | Integration | a user created without `locale` is `ar` with a personal profile named شخصي; `--locale en` still honoured; `/v1/me` reports `ar`; API version pins 1.24.0-mut209 |
| `qa/specs/web/settings.spec.ts` | E2E | `@web.settings.arabic-default`: `en-US` browser, nothing chosen → `/app` Arabic RTL with the Arabic welcome; English chosen in Settings sticks after reload |
| `qa/specs/web/landing.spec.ts` | E2E | `@web.landing.arabic-default` now asserts `/app` opens in Arabic and stores nothing |
| `qa/specs/portal/signin.spec.ts` | E2E | `@portal.signin.arabic-default`: `en-US` browser, nothing chosen → Arabic sign-in, nothing stored |
| `qa/support/app.ts` | QA helper | `openFreshApp` chooses English once (only when no choice exists), so English specs keep their labels and `switchToArabic` still wins |

### Settings at 375 px — Hosted account row fits its column (2026-10-15, MUT-187 follow-up)
| File | Type | Covers |
|------|------|--------|
| `src/pages/settings/__tests__/HostedAccountEntry.css.test.ts` | Unit (stylesheet) | the row is `position: relative` with a `minmax(0, 1fr)` track; its button wraps (`white-space: normal`, `block-size: auto`, `min-block-size: var(--space-8)`, `max-inline-size: 100%`); no physical properties in the file |
| `qa/specs/web/brand.spec.ts` | E2E | `@web.brand.layout` (now maps `HostedAccountEntry.tsx/.css`): Settings fits 375 px in light/dark × English/Arabic |

### MUT-206 — the bloom loader (2026-10-15, ADR-079)
| File | Type | Covers |
|------|------|--------|
| `src/components/brand/__tests__/bloomLoaderData.test.ts` | Unit (parity) | duration and box from the Lottie file; layer order; per piece `keyTimes` = t/270, every keyframe path = the Lottie bezier (absolute control points), `keySplines` = the easing handles; seamless loop; dark file moves like light; one turn about (50, 50) with the rotation keys; each class's token hex = the JSON fill, light and dark |
| `src/components/brand/__tests__/BrandLoader.test.tsx` | Component | empty status with the same footprint for 400 ms, then "Loading"/"جارٍ التحميل" as text (no aria-label); fresh SVG on show; `delay={0}` shows at once without the fade; the fade after a delay; reduced motion: no animate children, `d` = frame 0, the word shown once; 4 animate + 1 animateTransform at 4.5 s; slow caption at 3 s with the SVG unchanged; chained waits (50 ms chains, 150 ms waits, a placeholder doesn't chain); no timer left on unmount; no `style` attribute; old spinner selectors and keyframes gone from every stylesheet |
| `src/styles/__tests__/brand.test.ts` | Unit (stylesheet) | `--mark-*` equal the token hexes in all four theme states; `--duration-fade` 150 ms, 0 under reduced motion; `.loading` 50vh centred, `.loading--section` top-aligned, `.content-enter` on the fade token; drift/harness cover the new `--m-mark-*` |
| `src/lib/i18n/__tests__/loaderKeys.test.ts` | Unit | loader label and slow caption in the app and portal dictionaries; the Import page's keys in Arabic with the same vars; the row plural forms |
| `src/pages/settings/__tests__/ImportDataPage.copy.test.tsx` | Component + static | the idle step in Arabic; no Latin JSX text in the page (file extensions exempt) |
| `ClientsPage.test.tsx`, `ProjectsPage.test.tsx`, `OverviewPage.test.tsx` | Component | the loader's status says Loading (real timers, `findByRole` + text); DR8: a background refetch keeps the rows and shows no loader |
| `src/hosted/session/__tests__/auth-states.test.tsx` | Integration | S1: no status before 400 ms, then "Checking your session" as the status text |
| `qa/specs/web/brand.spec.ts` | E2E | `@web.brand.loader-slow-route`: Insights' code held 2 s, light and dark (empty status, then the bloom named Loading in the theme's dot colour, axe, then the page); reduced motion (still mark + word); 1440×900 English and Arabic (centred in the page column ±1 px, not mirrored) |
| `qa/specs/portal/signin.spec.ts` | E2E | `@portal.signin.boot-slow-session`: `/v1/me` held 3 s → wordmark, then the loader's status "Checking your session", then sign-in, no CSP console error |

### MUT-207 — the boot splash (2026-10-15, ADR-080)
| File | Type | Covers |
|------|------|--------|
| `scripts/__tests__/brand-head.test.ts` | Unit (HTML, node) | both heads link `boot-splash.css`; `#root` holds exactly one hidden `.boot-splash` with the dark `<source>` and the 80 px `<img>`, files present; no `style` attribute or inline `<style>`/`<script>` in the body; `BootSplash`'s first render ≡ the HTML splash; the splash and page backgrounds equal the token canvas in four theme states (OS × `data-theme`), and no other colour is written |
| `scripts/__tests__/check-bundles.test.ts` | Unit | the boot-splash rule: passes absolute and relative (desktop) URLs and `data:` marks; flags an empty `#root`, a missing mark or stylesheet, a URL outside the dist, no `.boot-splash` rule in any linked sheet, no stylesheet |
| `scripts/__tests__/vite-config.test.ts` | Unit | the /hosted copy of index.html keeps the splash and its stylesheet |
| `src/components/brand/__tests__/BootSplash.test.tsx` | Component | `bootDelayMs` (0→400, 100→300, 400→0, 2500→0, default reads the clock); the hidden still mark, then the loader in place with no fade and no aria-hidden; blooms on first render on a slow load; no slow caption; Arabic |
| `src/hosted/pages/auth/__tests__/BootScreens.test.tsx` | Component + integration | the mark (decorative, 80, `.boot-splash`, not under aria-hidden), no status, no wordmark; at 400 ms the status "Checking your session" (Arabic too), no fade, same container; slow page load blooms at once; reduced motion: no animation, the words visible; "Still connecting…" at 3 s with the mark in place; DR6 through the real portal: still checking at 14.9 s, BootUnreachable at 15 s, Retry calls `/v1/me` again, no unhandled rejection |
| `src/hosted/session/__tests__/auth-states.test.tsx` | Integration | S1 updated to D4: the mark first, no wordmark text, the status only after 400 ms |
| `src/lib/i18n/__tests__/loaderKeys.test.ts` | Unit | `hosted.auth.connectingSlow` in both languages |
| `qa/specs/web/brand.spec.ts` | E2E | `@web.brand.boot-splash`: scripts off, OS light/dark, `/app/` and `/`: canvas background, the right mark loaded, 80 px, centred ±1 px |
| `qa/specs/portal/signin.spec.ts` | E2E | `@portal.signin.boot-splash`: scripts off light/dark; the hand-off (React's mark or loader keeps the static centre and size ±1 px, then the status); axe on the boot screen light/dark. `@portal.signin.boot-slow-session` (updated): mark first, no wordmark, the bloom in place without a fade, "Still connecting…" at 3 s, sign-in, no CSP error; reduced motion writes the words under a still mark |

## Release-QA catalog covers the whole app; release tags (2026-10-15, ADR-081)

| Where | Kind | What it proves |
|---|---|---|
| `scripts/__tests__/tag-release.test.ts` | Unit (temp git repos) | `tag-release.sh` writes annotated `web-v<x>`/`api-v<x>` on HEAD, is idempotent, never moves a tag, rejects bad args; `--backfill` tags every `release:` commit dated like it, newest first by `creatordate`; `make release web/server` call it (server only after `deploy.sh`); qa config reads `web-v*` / `api-v*` |
| `qa/specs/web/foundation.spec.ts` | E2E (release-qa, **core**) | `.persists`: an unpaid and a paid entry survive a reload (Dexie + repository + UI kit); `.row-actions-duplicate` |
| `qa/specs/web/{expenses,retainers,conversions,projects,reports,insights,planning,data,onboarding,businesses}.spec.ts` | E2E (release-qa) | One test per feature in the matching `qa/features/web/*.yaml`; each optional area is switched on through Settings → Advanced features |
| `qa/specs/portal/{shell,session,ledger,income,expenses,conversions,profiles}.spec.ts` | E2E (release-qa, stubbed `/v1` via `qa/support/portalApi.ts`) | `shell.navigate` and `session.return-to-next` are core; income/expense writes assert POST bodies and Idempotency-Key reuse on retry; 409 handling per drawer |

- Catalog: 146 features in 29 areas (25 core). Mapped: web 92% (31 left, all TD-143), portal 100%.
- `manual: true` until their bugs are fixed (specs already assert the right behaviour): `web.conversions.log`, `.edit-delete`, `web.data.csv-new-client`, `web.planning.export-confidence`, `web.onboarding.demo-summary`, `portal.expenses.edit-conflict`. Unmark each when its fix lands.
- On `vite preview` builds, `web.brand.loader-slow-route` (delays `/src/...`, dev-server only by design), `web.landing.375` (the known 375 px header regression) and `portal.signin.boot-slow-session` fail; `release-qa release` uses dev servers. The other 165 pass with 4 workers.

## Dead web code deleted (2026-10-15, TD-143)

- Removed 7 test files with the code they covered: `CurrencyTabs`, `TypeSegment`, `StepperInput`, `InlineStats`, `useTransactionFilters`, `useTransactionActions`, `lib/aggregations` (`db/aggregations` keeps its own tests). No live behaviour lost coverage.
- Removed `MacDownloadBanner.test.tsx` with the banner (product decision: desktop retired until v2), and its mock in `AppShell.gate.test.tsx`.
- Node 22: lint (0 errors, 6 old warnings), typecheck, `test:run` (317 files, 4,394 passed, 4 skipped) and build all pass.
- `release-qa lint`: the 6 web files left are the two intentional `db/` files and the OAuth client + `tokenStore` (ADR-053 / TD-075).

## MUT-226 — Planning and local Retainers retired; Dexie v24 drops their tables (2026-10-15, ADR-082)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `src/db/__tests__/migration-v24.test.ts` | Integration (fake IndexedDB) | 8 | A seeded v23 database (plans, assumptions, scenarios, a retainer, projected income, a matched transaction, both switches on) opens at v24 without an error; the five stores are gone on disk and in the schema; `linkedProjectedIncomeId` is stripped and its index dropped; `planning`/`retainers` leave `features` and `featureNotice` while the rest of settings stays; every other row is unchanged; a fresh install has none of the five; a pre-v24 backup restores its other tables and skips the five; the migration-safety snapshot omits them |
| `src/__tests__/noDeadPlanningRetainerModules.test.ts` | Structural | 18 | 14 deleted paths stay gone; no app source names a deleted module (outside `db/database.ts`'s historical versions and `src/hosted`); `FEATURE_KEYS` is exactly expenses, insights, projects, conversions; neither locale carries a retired key |
| `src/__tests__/router.gateKeys.test.ts` (extended) | Structural | +4 | `/planning` and `/retainers` redirect home with every switch on; they render no component and drop a bookmarked search |
| `src/lib/features/__tests__/features.test.ts` (extended) | Unit | +1 | Stored `planning`/`retainers` switches resolve to nothing |
| `src/components/layout/__tests__/SidebarNav.features.test.tsx` (rewritten examples) | Component | +1 | No Planning or Retainers entry even with their stored switches; "More" order is Expenses, Conversions, Insights, Projects |
| `src/pages/clients/__tests__/ClientDetailPage.test.tsx` | Page | 1 (was 2) | No retainers card, even with a stored retainers switch |
| `src/db/__tests__/provider.test.ts` | Unit | 1 (rewritten) | The registry has no plan or retainer slots |
| `src/components/layout/__tests__/FeatureNoticeBanner.test.tsx` (extended, qa-reconcile) | Component | +1 | A notice restored from a pre-v24 backup (`retainers`, `expenses`, `planning`) names only Expenses and never a raw key. It fails when `useFeatureNotice` stops filtering through `FEATURE_KEYS` (mutation-checked) |
| `qa/specs/web/navigation.spec.ts` › `@web.navigation.retired-areas` | E2E (release-qa) | 1 | Bookmarked `/app/planning?plan=p1` and `/app/retainers?status=active` land on Home; the sidebar has no entry; Settings › Features shows exactly four switches |

Re-pointed (same assertions, a live area as the example): `featureDataProbes`, `reconcile`, `routeGuard`, `useFeatures`, `leaveDisabledArea`, `gatingDataSafety`, `settingsRepo`, `migration-safety`, `migration-v20` (the no-settings-row case now seeds a project), `migration-v21` (its kept-table list excludes the five v24 drops), and every `verno` 23 → 24.

Deleted with their code: `planCalculationService.test.ts`, `usePlanQueries.test.tsx`, `retainerRepo.test.ts`, `useRetainerQueries.test.tsx`, `RetainerDrawer.projectField.test.tsx`, the stores' retainer blocks, `qa/specs/web/{planning,retainers}.spec.ts`.

Run (Node 22): `npm run typecheck` clean; `npm run lint` 0 errors (4 warnings, all in untouched files); `npx vitest run`: 314 files, 4,310 passed, 4 skipped; `npm run build` OK; `release-qa lint` no errors, and the same 6 unmapped web files as `main`.

Web QA on `vite preview` builds (throwaway `QA_CONTEXT`, 2 workers): 111 passed and 12 failed. The same 12 also fail on a `main` (a093306) build with `--last-failed`, so none is a regression:
- the Brand loader's three slow-route checks;
- Brand English and Arabic at 1440px;
- Conversions log and edit/delete (`manual: true`, known bugs);
- `web.data.csv-new-client` (`manual: true`);
- the landing bar at 320 and 375px in EN and AR.

`web.navigation.retired-areas` and all 8 `web.brand.layout` cells pass.

## MUT-218 — CSV import duplicates (2026-10-15)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `src/utils/__tests__/csvValidation.test.ts` › `validateCSVImport (MUT-218)` | Unit | +4 | New client and project rows are New with no warning; names already in the app are still Duplicate; a name repeated in the file is Duplicate on the repeat only (trimmed); an income row referencing a client from the same file stays New. The first and third failed before the fix |
| `qa/specs/web/data.spec.ts` › `@web.data.csv-new-client` | E2E (release-qa) | 1 | No longer manual: a new client reads New, and the summary shows New 2, Duplicates 0, with no duplicate notice. Passes on a `vite preview` build with the other 5 data specs |

## MUT-223 — hosted re-dating: change the date of a saved income entry or payment (2026-10-15, ADR-083)

| Suite | Cases |
|---|---|
| `server/src/repositories/__tests__/store-contract-capture.ts` › re-date (memory + Postgres) | `redateAdjustment`: posting date moves, due date kept, version +1; stale → current row, nothing changed; not_found for another person, an INSTALLMENT receivable, a voided entry. `redateCapture`: receivedOn moves, version +1, updatedAt stamped, number kept; stale; not_found for INTEGRATION, an undone capture, another person; a settle payment moves with its allocations and the receivable byte-for-byte unchanged |
| `server/src/repositories/__tests__/store-contract-m6.ts` (memory + Postgres) | `excludeActions` alone, with `excludeEntityTypes`, and with `action` (asserted sorted, never by position: TODOS #8) |
| `server/src/income/__tests__/compose.test.ts` | `isOwnProfile` (owner, unstamped personal via `personalOwnerUserId`, someone else's, firm); `isOwnCapture` (INTEGRATION, other person, person gone, REVERSED); `redateTo` (org's today ok when UTC is a day behind; the day after and 2026-02-30 → DATE_INVALID naming the field) |
| `server/src/__tests__/income-redate.test.ts` | AC1 Owed 200 + dueDate kept + version in the response; AC2 Received moves receivedOn; D3 settle payment via /v1/income → 409 ALREADY_ALLOCATED; AC3 settle payment via /v1/payments, allocations + receivable unchanged; AC4 stale → 409 + currentVersion, pre-settle version → 409, org-timezone future → 422, malformed / missing If-Match / extra field → 422; AC5 other person, unowned firm, Malafat-fed (404 via income, 403 READ_ONLY_PROFILE via payments, D2), INTEGRATION + INSTALLMENT, voided + undone → 404, nothing changed; AC6 device session 200, API key 403 PRINCIPAL_NOT_ACCEPTED; AC7 audit rows `{from,to,version}`, Malafat's `/v1/audit` hides both actions but lists `payment.recorded`; AC8 payment window filter follows, `lastPaymentOn` and `postingDate` follow |
| `server/src/__tests__/route-security.test.ts` | `INCOME_OPERATIONS` lists both PATCHes (session + device session surfaces, API key refused) |
| Regression | `income-routes`, `receivables-settle`, `routes-m6` audit tests unchanged and green; version pins in routes-m2..m8 moved to 1.26.0-mut223 |

Pre-landing review additions: firm-profile capture → 404 via PATCH /v1/payments (mutation-checked: removing the owner check fails only this test); stale version on the payment branch via both routes, one audit row; PATCH /v1/payments 422s (missing If-Match, future receivedOn). Known gap, no automated guard: the Postgres write-and-re-read race the review closed by wrapping both statements in one `$transaction` (an undo between them used to give a 404 with no audit row) — proven by construction, not reproduced by a test.

Release-QA: server-only; the user-visible scenarios (plan §7) are automated by MUT-224's portal spec. `release-qa lint`: no errors, portal 100% mapped.

Run (Node 22, 2026-10-15): server `typecheck`, `lint`, `openapi:check` clean; `npm test` 90 files, 1806 passed, 23 skipped; `test:db` (Postgres :54329) 1982 passed, 1 failed: `routes-m6` audit listing returned two same-millisecond rows swapped (`payment.reversed` before `payment.recorded`), the known TODOS #8 ordering flake. Re-run alone 3/3 green. Root `lint`, `typecheck`, `test:run` (317 files, 4394 passed, 4 skipped) and `build` clean.

## MUT-164 — Delete all data (2026-10-15, ADR-084)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `src/db/__tests__/dataset.test.ts` | Integration (fake IndexedDB) | 2 (replaces the five-table test) | With a row in every table of `db.tables`, `wipeAllData` leaves only settings, so a new table can't be missed silently; settings keep currencies, `lastBackupAt` and `malafatSuggestions` while `features` and `featureNotice` are emptied |
| `src/components/modals/__tests__/DeleteAllDataModal.test.tsx` | Component | +2 | After the delete, `invalidateQueries()` is called with no key, the active business is cleared, demo mode is off and the walkthrough is reset; the "kept" line exists in both locales and is shown |
| `qa/specs/web/data.spec.ts` › `@web.data.delete-and-restore` (extended) | E2E (release-qa) | 1 | The dialog says what is kept; after deleting, the welcome comes back (no business left), Income is empty, and the backup restores the entry |

## MUT-221 — Portal expense drawer after a 409 (2026-10-15)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `src/hosted/components/__tests__/ExpenseDrawer.test.tsx` › `a stale version (MUT-221)` | Component | +2 | On 409 the drawer shows the conflict toast, stays open, refills with the other device's values, and the next Save sends `If-Match: 4` after `3` (it failed before the fix); a background refetch of the same version keeps what was typed |
| `qa/specs/portal/expenses.spec.ts` › `@portal.expenses.edit-conflict` | E2E (release-qa) | 1 | No longer manual; passes on a `vite preview --mode hosted` build with the other 4 portal expense specs |

## MUT-217 — Conversions list refresh (2026-10-15)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `src/hooks/__tests__/useConversionQueries.test.tsx` (new) | Integration (hooks + fake IndexedDB) | 1 | With the list mounted, a created conversion appears, an update shows its new `toAmountMinor`, and a delete empties the list, all without a remount. It failed before the fix |
| `qa/specs/web/conversions.spec.ts` › `@web.conversions.log`, `@web.conversions.edit-delete` | E2E (release-qa) | 2 | No longer manual; pass with no reload on a `vite preview` build, with the other 2 conversion specs |

## MUT-126 — Amount upper bound (2026-10-15, TD-100)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `server/src/__tests__/money.test.ts` | Unit | +2 (1 rewritten) | The bound parses, either sign, in USD/ILS and JOD; one minor unit above it, and a 20-digit amount, throw `MoneyParseError` |
| `server/src/__tests__/routes-m3.test.ts` › validates … amounts | Route (memory store) | +1 assertion | An agreement preview with a 20-digit amount is 422 `AMOUNT_INVALID`, `field: 'amount'` |
| `server/src/__tests__/routes-mut100.test.ts` › outcome validation | Route (memory store) | +1 assertion | A 20-digit `awardedAmount` is 422 `AMOUNT_INVALID`, `field: 'awardedAmount'` |

## MUT-130 — Payment lock order and lock conflicts (2026-10-15, TD-104)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `server/src/repositories/__tests__/store-prisma-lock-order.test.ts` (new, `test:db`) | Integration (Postgres) | 3 | While another connection holds the lower receivable's row lock, a payment create (allocations high→low) and a reversal leave the higher row lockable (`FOR UPDATE NOWAIT`), so they lock in id order; both failed before the fix. A deadlock the write loses rejects with `LockConflict` (not a raw Prisma error) and writes no payment. Allocation rows keep the request order |
| `server/src/__tests__/routes-m4.test.ts` › a write that loses a lock conflict | Route (memory store, `LockConflict` stubbed) | 1 | Record and allocate answer 409 `PREVIEW_STALE`; reverse answers 409 `VERSION_MISMATCH`, and a new request then reverses |

The ticket's "drive a deadlock between an allocation and an outcome write" can no longer be produced: both now lock in id order. The third DB test drives a real deadlock with a raw connection that locks against the order, instead.

## MUT-199 — Canonical idempotency fingerprint (2026-10-15, ADR-085)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `server/src/__tests__/idempotency-fingerprint.test.ts` (new) | Unit + route (memory store) | 6 | The widget's body and the app's body for one capture fingerprint identically. Nested keys, whitespace and `\u` escapes don't count; a value, array order, method and path do; a non-JSON body counts byte for byte. A replay with reordered keys and `\/` gets the stored 201 with `Idempotent-Replayed` and the same id, while a changed value is 422 `IDEMPOTENCY_KEY_REUSED`. A key stored under the old byte fingerprint still replays |

The phone-side AC ("the row shows saved") follows from the server returning the stored 2xx. It is not exercised end to end from the Flutter app here.

## MUT-178 — QA specs wait for Owed now (2026-10-15)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `qa/specs/web/clients.spec.ts`, `home.spec.ts`, `brand.spec.ts` (changed) | E2E (release-qa) | 0 new | Owed now is read with waiting assertions; `@web.clients.owed-now-parity`, `@web.home` and both `@web.brand.type` pass 45/45 with `--repeat-each 5 --retries 0` |

Full web suite on 2026-10-15 (after MUT-218/164/217/178): 114 passed, 9 failed, all on the main baseline (5× `loader-slow-route`, 4× `landing.375`). `csv-new-client`, `conversions.log` and `conversions.edit-delete` now pass unattended.

## MUT-224 — hosted portal: change the date of a saved income entry and a recorded payment (2026-10-15, ADR-083 amendment)

| Suite | Cases |
|---|---|
| `src/hosted/data/__tests__/incomeAffordances.test.ts` | `redateAffordancesFor` (owned + capture/payments write; Malafat-fed and unowned: neither); `canRedateOwed` (ADJUSTMENT, open or settled; not VOID, INSTALLMENT, no capture write, unowned); `canRedatePayment` (own POSTED capture incl. allocated; not REVERSED, integration, someone else's, no payments write, Malafat-fed) |
| `src/hosted/data/__tests__/filters.test.ts` | `?income=` / `?payment=` keep a uuid, drop a malformed id, survive page parsers, and split out of list filters |
| `src/hosted/components/__tests__/HostedTable.test.tsx` | `linkColumn` moves the row-link; `canOpen` false gives no link, no `clickable`, no handler; existing row-link tests unchanged |
| `src/hosted/components/__tests__/RedateDrawer.test.tsx` | Owed: read-only summary, `max` = profile today, "Due … stays as it is"; save → PATCH /v1/income with If-Match 3 and `{occurredOn}`; unchanged date closes with no request; 409 → re-read, refill, conflict toast, next save If-Match 4; 422 inline; 404 gone; no payments request for an unpaid entry; settled entry lists only its payment lines (one opens `?payment=`); incomplete page → See payments. Payment: PATCH /v1/payments with `{receivedOn}` and If-Match. Arabic labels. Review fixes: a background re-read keeps a typed date and saves at the new version, refills an untouched one; a save answering after unmount doesn't close; an INSTALLMENT entry, a REVERSED payment and someone else's capture show "no longer available" with no Save; a 404 on save says so |
| `src/hosted/components/__tests__/RecordPaymentDrawer.test.tsx` | the reworded note |
| `src/hosted/pages/__tests__/views.test.tsx` › MUT-224 | Receivables Date column; Record payment opens only `?settle=`; Enter on the row-link opens `?income=`; Payments: own capture links from Received (3rd cell), expander doesn't open, REVERSED row inert; Malafat-fed: no row-link, deep links render nothing |
| Release-QA (portal, preview build) | `portal.income.redate-owed`, `-received`, `-payment`, `-no-future`, `-conflict`, `-malafat-readonly`, `portal.expenses.redate-expense` |

## MUT-220 — Demo mode summary and active business (2026-10-15)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `src/components/modals/__tests__/DemoSeedModal.test.tsx` (new) | Component + fake IndexedDB (seed stubbed) | 3 | In an AppShell-like shell, Show Demo leads to the summary with "3 Businesses" (it unmounted before the fix); the first demo business stays active through `useActiveProfile`'s repair (it switched back to the person's own before the fix); the preview names the count from the seed list, and both locales take `{count}` |
| `qa/specs/web/onboarding.spec.ts` › `@web.onboarding.demo-summary`, `@web.onboarding.demo-mode` | E2E (release-qa) | 2 | demo-summary is automated; demo-mode follows the summary flow. All 6 onboarding specs pass 18/18 with `--repeat-each 3 --retries 0` |

## MUT-95 — Sample payment records (2026-10-15, TD-063)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `src/demo/__tests__/seedPayments.test.ts` (new) | Integration (fake IndexedDB, real seed) | 3 | Every sample income entry's records add up to what it has received (paid: its amount; part-paid: `receivedAmountMinor`), none future-dated, all `demo_`. A 1,000 payment on a part-paid entry raises its received amount by exactly 1,000 (before the fix it reset to 1,000), and the guard refuses one minor unit over the true remainder. `removeDemoData` leaves no payment on a sample entry |
| `qa/specs/web/record-payment.spec.ts` › `@web.record-payment.sample-part-paid` (new) | E2E (release-qa) | 1 | On `/?sample=1`, Income for All Time: paying 1,000 on the part-paid entry leaves exactly 1,000 less owed. 3/3 with `--repeat-each 3`; fails on the old seed |

## MUT-96 — Recurring lookback (2026-10-15, TD-069)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `src/services/__tests__/recurringExpenseService.dueWindow.test.ts` (new) | Integration (fake IndexedDB, clock fixed at 15 Oct 2026) | 3 | A rule started six months ago lists all seven months, where it showed 3 before the fix. A paid June, then a skipped August, move the start to the month after. A rule started three years ago lists 37 months |
| `src/components/expenses/__tests__/RecurringAttentionList.test.tsx` › a long-running rule | Component | +3 | 37 payments read "37 payments since Oct 2023 not marked" with a $2,960 total; three still read "Aug, Sep, Oct"; Arabic uses the many form ("37 دفعة منذ") |
| `qa/specs/web/expenses.spec.ts` › `@web.expenses.recurring-long-missed` (new) | E2E (release-qa) | 1 | A rule from eight months ago: "9 payments since <month> not marked", $720, nine months in Mark Paid. Passes with the other recurring specs |

## MUT-231 — The web QA baseline (2026-10-15)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `src/pages/landing/__tests__/LandingHeader.test.tsx` › one slot | Component | +1 | The sign-in link and the bar's button sit in `.landing-header-slot`, which carries `data-cta-visible` false at the top and true once the button shows. The phone CSS keys off it. Failed before the fix (no slot) |
| `qa/specs/web/landing.spec.ts` › `@web.landing.375` | E2E (release-qa) | 4 (extended) | 320 and 375, EN and AR: the wordmark is not clipped, Sign in shows at the top and is hidden once scrolled, the button fits. Failed on main ("wordmark clipped: 110px in 47px") |
| `qa/specs/web/brand.spec.ts` › `@web.brand.loader-slow-route` | E2E (release-qa) | 5 (fixed) | Now holds Insights in a build too, with service workers blocked, and accepts `page-has-heading-one` on the loader screen. 5/5 on a dev server; 27/27 with the landing cells, `--repeat-each 3 --retries 0`, on a preview build |

This retires the nine-cell baseline from the MUT-226 and MUT-178 notes above. On preview builds `loader-slow-route` now passes as well, so it is no longer dev-server-only.

## MUT-227 — a ten-year floor on hosted money dates (2026-10-15, ADR-086)

| Suite | Cases |
|---|---|
| `server/src/agreements/__tests__/date-bounds.test.ts` (new) | `DAYS_IN_PAST_LIMIT` is 3660 and equals the ceiling; the floor day and today pass; floor − 1 → `{ reason: DATE_INVALID, field, bound: past }`; `0001-01-01`; the message; the ceiling now says `bound: future` |
| `server/src/income/__tests__/compose.test.ts` | `assertNotFuture` carries `bound: future`; `pastMoneyDate` (today and the floor day pass; impossible date, tomorrow, floor − 1, `0001-01-01`); `redateTo` refuses below the org-timezone floor |
| `server/src/inbox/__tests__/compose.test.ts` | lenient capture floor from UTC yesterday; at four instants, capture accepts every timezone's exact floor (Etc/GMT+12, Kiritimati, UTC, Jerusalem) |
| Route suites | `income-routes` (received + owed), `receivables-settle` (nothing recorded), `income-redate` (both PATCHes, nothing moved), `routes-m4` (API-key `POST /v1/payments`), `routes-expenses` (create + patch; a seeded 2001 row is editable without its date and listed by `from=2001-01-01`, and its summary range works), `routes-conversions` (create + patch), `inbox-routes` (capture + patch), `inbox-filing` (both filings refuse below the profile's floor and keep the entry, matching the direct create's details) |
| `src/hosted/components/__tests__/incomeApiErrors.test.ts` | `bound: past` → `dateTooOld`; `future` or no bound → `dateFuture`, for income and settle |
| Release-QA | `portal.income.date-too-old` (`qa/specs/portal/income.spec.ts`): passing, recorded |
| Regression | version pins in routes-m2..m8 moved to 1.27.0-mut227; every other date test unchanged and green |
| qa-reconcile additions | per endpoint group: `0001-01-01` on settle and both re-dates, the floor day accepted on expense, conversion and inbox PATCH, and on both filings |
| MUT-224 integration (merged second) | `RedateDrawer.test.tsx`: `min` is today − 3660; a date before it is refused with no request; a server `bound: past` reads "more than ten years ago"; an unchanged pre-floor entry closes with no request. `incomeApiErrors.test.ts`: `mapRedateError` past / future / no bound |
| pre-landing review fixes | an unchanged pre-floor date resent with another edit → 200 on expense, conversion and inbox PATCH (written failing first); `routes-m4` replacement keeps the reversed payment's 2015 date (201), an earlier date or a fresh payment there → 422 bound past; `expenseApiErrors` + new `conversionApiErrors.test.ts` map bound past to `dateTooOld`; the floor message test asserts with `toThrow` |

## MUT-228 — GET /v1/fx-rates (2026-10-15, ADR-087)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `server/src/__tests__/fx-rates.test.ts` (new) | Unit | 40 | `crossRates`: every base lists the four currencies in order with itself at 1; EUR reads the snapshot; crosses round to 6 dp; USD→JOD is 0.709 and JOD→USD 1.410437; `derived` exactly when one side is JOD. `FrankfurterSource`: asks base=EUR&symbols=USD,ILS; refuses a non-2xx, a missing/zero/negative/non-numeric rate, a bad date (including 2026-02-30 and month 13), another base, and a hang past the timeout; never follows a redirect. `CachedFxRates`: 100 concurrent cold calls make 1 provider call; no refetch inside the window, one after; a failed refresh serves the old snapshot as stale; nothing cached + failure is 503 `FX_RATES_UNAVAILABLE`; no provider call inside the 60 s backoff, which is the default when none is passed; a failing cold burst makes 1 call, refuses every request and retries after the backoff; a provider snapshot more than 7 days old is refused and a cached one stops being served as stale past 7 days, and a live one inside its window ages out too; a rate date more than a day ahead or not on the calendar is unusable, up to a day ahead is fine; `warm()` fills the cache, and a failed `warm()` does not start the backoff (a request that joins a failing warm-up is refused, the next one retries); a provider answer too old or in the future does not replace good cached rates, which stay stale; recovery is live again |
| `server/src/__tests__/routes-fx-rates.test.ts` (new) | Route (memory store, fake provider) | 11 | A device session gets the full ILS-base shape with no profile header; a cookie session gets USD-base rates with or without one; five requests make one provider call; `GBP`, `ils` and no base are 422 `VALIDATION_FAILED` without touching the provider; no auth 401, an API key 403 `PRINCIPAL_NOT_ACCEPTED`; provider down with nothing cached, or no rate source configured, is 503 `FX_RATES_UNAVAILABLE`; after the window with the provider down, 200 `stale` with the original `rateDate` and `fetchedAt`; the published `FxRate.derived` description names the peg the code uses |
| `server/src/__tests__/config.test.ts` › reference exchange rates | Unit | +4 (10 cases) | Defaults (Frankfurter URL, 240 min, 3000 ms); values at the bounds are accepted; plain http only for localhost/127.0.0.1; a bad URL, a non-local http URL, an ftp URL, TTL 14/1441 and timeout 499/10001 refuse boot naming the variable |
| `server/src/__tests__/route-security.test.ts` (changed) | Contract | 0 new | `GET /v1/fx-rates` is in the session and device-session surfaces and in both session-only lists (`FX_OPERATIONS`), so an API key is refused |

The phone flows that use it (MUT-229) and a live call to Frankfurter are not exercised here; the provider is faked.

## MUT-165 — Brand v2 spacing guard (2026-10-16, ADR-089)

Plan: `.claude/designs/mut-165-spacing-guard.md` (Section 3 test review). Each new guard was written first and failed for the right reason (the drift tests on the missing `--m-space-*`; the literal fixtures on the missing `spacing` kind).

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `src/styles/__tests__/brand.test.ts` › `drift` | Unit (node, CSS) | +1 | JSON `space` and `--m-space-*` agree both ways, each `--m-space-<n>` is n px |
| `src/styles/__tests__/brand.test.ts` › `tokens` | Unit (node, CSS) | +1 | every `--space-N` (bar 0/px) reads exactly `var(--m-space-<N×4>)`, so a typo can't move a step |
| `src/styles/__tests__/brand.test.ts` › `literals › in CSS` | Unit (fixtures) | +11 catches, +13 leaves alone, +2 | px and rem, negative margins, `var()` fallbacks, `calc()` terms, logical sides, row/column gap; one `var()` hop (in-file and across files); `0`/`auto`/`%`/`em`/token/`calc(token * -1)`, `inset`, a custom-property definition and print rules pass; `lengthCustomProperties` collects only raw-length definitions. `padding: 12px` moved from "leaves alone" to "catches" |
| `src/styles/__tests__/brand.test.ts` › `literals › in TS and TSX` | Unit (fixtures) | +8 catches, +8 leaves alone, +1 | `gap: 8`, `marginTop: 16`, `'24px 0'`, `'0.5rem'`, negatives; token strings, `0`, `'auto'`, `'5%'`, `const gap = 8`, `gap={2}`, a type annotation pass; `SCRIPT_SIZE` and `SCRIPT_SPACING` are key-disjoint |
| `src/styles/__tests__/brand.test.ts` › `literals › the repo` | Repo scan | 0 new (reused) | `KNOWN_LITERALS` froze 175 spacing literals, shrank per sweep commit (175 → 130 → 64 → 13 → 0) and is `{}` |
| `qa/specs/web/brand.spec.ts` `@web.brand.layout` | Release-QA (Playwright) | 8 cells, 2 steps more | the landing page and `/privacy` fit 375/1280 × EN/AR × light/dark with screenshots (D9); each Settings segmented highlight's insets equal its track padding (D11) |
| `qa/specs/portal/shell.spec.ts` `@portal.shell.navigate` | Release-QA (Playwright) | +1 step | shell screenshots in English and Arabic (D9) |

**What was run (Node 22, preview builds):** `npm run lint` 0 errors (4 pre-existing warnings in untouched files) · `npm run typecheck` clean · `npm run test:run` 323 files, 4,462 passed, 4 skipped · `npm run build` passed · `release-qa lint` no errors (6 pre-existing unmapped web files) · full Playwright suite (web + portal, 2 workers, no retries) 188 passed, 2 failed (the pre-existing cells below). Matrix before (T1+T2 tree, pixel-identical to main) vs after: 82 screenshots, 59 identical; every other difference also appears between two runs of the same tree (drawers captured mid-fade, two same-day Income rows swapping order, the portal's loader), plus 7 anti-aliased pixels on one Clients edge. The D4 3px → 2px snap sits below the fold in the Settings screenshot; the D11 assertion passed in every cell. `KNOWN_OVERFLOW`/`KNOWN_AXE_VIOLATIONS` unchanged.

**Pre-existing, not MUT-165 (MUT-250):** `@web.brand.layout` at 375px in Arabic, light and dark, fails on unchanged main 1150d40 too, reproduced before any MUT-165 change: Income and the income drawer measure 727px against the 726px `KNOWN_OVERFLOW` cap (TD-083). The cap is left at 726 by decision; MUT-250 fixes or re-measures it.

## MUT-270 — GET /v1/entries (2026-10-18, ADR-093)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `server/src/entries/__tests__/merge.test.ts` (new) | Unit | 6 | branches interleave newest first with the id tie-break; a cursor only when rows exceed the limit, at the last row; empty input; `isBeforeCursor` strictness |
| `server/src/payments/__tests__/allocation-state.test.ts` (new) | Unit | 2 | `incomeStatusOf`: unallocated / partial / allocated by applied amount; reversed wins |
| `server/src/__tests__/routes-entries.test.ts` (new) | Route (memory store) | 14 | every kind across profiles newest logged first with its envelope; stable paging while a row lands between pages; no filter = every membership, named / repeated / duplicated `profileId`; 404 alike for another person's, unknown and malformed ids; the profile header ignored; deleted / undone entries out, a Malafat reversal in as `reversed`; `partial` / `allocated` / `origin`; installments out; READY live receipts counted; API key 403, anonymous 401; bad cursor / limit 422; 20 per page by default; a settle links `settlesOwedId` to its Owed and a Malafat correction `replacesPaymentId`; a partial settle links while the Owed reads open; the installment case posts a real installment |
| `server/src/repositories/__tests__/store-contract-entries.ts` (new; memory + Postgres) | Contract | 5 each | merge across organizations and nothing from others; paging without gaps or repeats across equal instants; exclusions incl. a posted INSTALLMENT; receipt counts scoped to the organizations given; `settledOwedIds` links a one-allocation settle to its Owed, never a split, a bare capture or a payment to a scheduled installment |
| `server/src/repositories/__tests__/store-prisma-entries-fanout.test.ts` (new) | Unit (fake Prisma) | 1 | at most 4 queries in flight over 10 organizations, all 40 branches still read |
| `server/src/auth/__tests__/store-guard.test.ts` (changed) | Unit | +1 | `entries.list` is `sessionOnly`: a session on any profile writer, never an API key |
| `server/src/repositories/__tests__/store-prisma-entries-plan.test.ts` (new; test:db) | Query plan | 2 | on a firm with 2,000 installments, every per-kind query is an ordered index scan on its MUT-270 index (no Seq Scan, Bitmap or Sort), and past a cursor the index range starts at `createdAt <=`; fails with the indexes dropped |
| `server/src/__tests__/route-security.test.ts` (changed) | Contract | 0 new | `GET /v1/entries` in the session and device surfaces, organization-independent, API key refused |
| `server/infrastructure/terraform/tests/database_pool.tftest.hcl` (new; `terraform test`, mocked Google + random) | Terraform | 3 | the DATABASE_URL ends `&connection_limit=10` and Cloud SQL has `max_connections` 50; a pool of 20 (2 × 20 + 10 = 50) is accepted and 21 refused by the precondition. CI now runs `terraform test` for this module too |

Unchanged and green: `income-routes.test.ts`, `inbox-filing.test.ts` (fresh payments still `unallocated`), `store-guard.test.ts` (receipt count classified `{ read: 'expenses' }`), `routes-m2/m3/m4/m5/m6/m8.test.ts` (pinned `API_VERSION` bumped to 1.32.0-mut270).

## MUT-237 — change your own password (2026-10-16, ADR-037 amendment)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `server/src/repositories/__tests__/store-contract-change-password.ts` (new; memory + Postgres) | Contract | 5 each | sets the hash, stamps `passwordChangedAt`, clears a lockout; revokes every other session (cookie and device), keeps the caller's own; writes its audit rows; unknown user → null, nothing written; a session tied to the old verified hash is refused once the row-lock has committed |
| `server/src/__tests__/routes-sessions.test.ts` (changed) | Route (memory store) | +6 | sets the password, revokes other web and device sessions, keeps this one, audits `user.password_changed`; works from a device session too; a wrong current password is 403 `CURRENT_PASSWORD_WRONG` (never 401) and counts toward the shared sign-in lockout, which a subsequent sign-in also trips (D1); new password outside 12–128 is 422 and changes nothing; cross-site/API-key/no-session refused; the current and new passwords never appear in a log line |
| `server/src/__tests__/route-security.test.ts` (changed) | Contract | 0 new (exhaustive snapshot updated) | `POST /v1/me/password` is in the session and device-session surfaces, organization-independent, and an API key is refused on it |
| `src/hosted/components/__tests__/ChangePasswordDrawer.test.tsx` (new) | Component (real router + query client, stubbed fetch) | 7 | opens from the account menu and from the URL, not a page; current/new-password `autocomplete`; success closes with a toast; under-12 refused inline with nothing sent; a wrong current password banners and keeps focus on the field; the button holds while saving, a second click sends one request; Cancel sends nothing |
| `src/hosted/data/__tests__/filters.test.ts` (changed) | Unit | +1 | `changePassword` is carried by the same `omitShellOverlay`/`pickShellOverlay` the profile drawers use |
| `qa/specs/portal/account.spec.ts` (new) | Release-QA (Playwright, in-place env) | 3 | `@portal.account.change-password`, `wrong-current-password`, `password-rule` |

Unchanged and green: `routes-m2/m3/m4/m5/m6/m8.test.ts` (pinned `API_VERSION` string bumped to 1.31.0-mut237, no behaviour change); `no-self-registration.test.ts` (the path carries no forbidden word).

Fix (2026-10-16, kept session signed out on a real clock): the route tests now move the clock between sign-in and the change, which is what exposed the bug. The first test asserts the kept cookie session answers 200 and keeps its `createdAt` and absolute deadline. The device test asserts a second device session is 401, the kept one is still 200 five minutes later, and the old password no longer signs in. The lockout test's success after the lock is followed by a 200 `/v1/me`. A new route test shows a session that signed in with the new password is live, and a second change from the first session ends it. Store contract +2 each: the kept session's `credentialsVerifiedAt` is the change's instant with its start and deadlines unchanged, and the other session keeps its sign-in stamp; a different person's session named as `exceptSessionId` is neither re-stamped nor revoked. Not caught by `qa/specs/portal/account.spec.ts`: it runs on the in-memory `FakeApi`, not the real session middleware.

Review fixes (2026-10-16, MUT-238's pre-landing review), each red before its fix: route +4. (1) A `findByDigest` spy commits the session's own change between the middleware's session read and its user read; `/v1/me` stays 200 twice and the session unrevoked, while the device session the change ended stays 401. (2) The same interleave with another session's change: the reader is still 401. (3) A `changePassword` spy lets the portal's change land while the phone's is between verify and lock: the phone gets 403 `CURRENT_PASSWORD_WRONG`, the portal stays 200, only the portal's password signs in, `failedSignIns` is 0, one audit row. (4) A 1025-character current password is a 422 with no `verify` call; 1024 reaches the hasher. Store contract (memory + Prisma) +3: a moved hash is refused and writes nothing (hash, sessions, stamp, audit); a revoked caller session is refused; the second of two changes loses and the first's session stays live. One changed: another person's session named as `exceptSessionId` is now refused, and neither person is touched.

## MUT-236 — portal /setup page (2026-10-16, ADR-088 §8)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `src/hosted/pages/auth/__tests__/setupLink.test.ts` (new) | Unit | 8 | 11/12/128/129 and emoji (UTF-16, as zod) boundaries; the policy equals the OpenAPI `NewPassword` minLength/maxLength (drift); token from the router hash; 410 × each state, unknown/missing state → invalid, `used` after a lost answer → try sign-in, 422/429 (whole minutes)/0/5xx/non-API errors; which failures count as a lost answer |
| `src/hosted/pages/auth/__tests__/SetupPage.test.tsx` (new) | Component (real router + query client, stubbed fetch) | 26 | check body is `{ token }` and the location loses its hash; EN/AR (RTL) from the check's locale, a stored choice wins; RESET wording; one visible read-only username input, new-password field, rule as accessible description, autofocus; no re-check on focus (A1); short/long refused inline with nothing sent; redeem → sign-in bodies → Home; button held while saving, second click sends nothing; 410 expired mid-form; plain used without sign-in; lost answer then used → signed in (D3), or "probably saved" when that sign-in fails; 429 minutes; sign-in failure after redeem → "saved"; each refused state's heading with no input and no banned self-service wording; Arabic refusal; 422 → invalid; no fragment → incomplete with no request; check unreachable → Try again → form; check 429; a second link pasted into the same tab is checked; another tab's sign-out leaves `/setup` |
| `server/src/__tests__/well-known-routes.test.ts` (changed) | Route | +1 | no AASA `applinks` pattern claims `/setup` |
| `qa/specs/portal/setup.spec.ts` (new) | Release-QA (Playwright, preview build) | 5 | `@portal.setup.set-password` EN + AR (URL `/setup` with no `#`, read-only email, axe), `refused-links`, `password-rule`, `answer-lost` |

Unchanged and green: `auth-states.test.tsx` (sign-in's rate-limit minutes after the `retryMinutes` move), `BootScreens.test.tsx` (default label), `parity.test.ts`, `check-bundles` in `npm run build`. Known pre-existing release-QA failures: `@portal.signin.boot-slow-session` ×2 (TD-150).

## MUT-235 — setup links replace printed passwords (2026-10-16, ADR-088)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `server/src/__tests__/account-setup.test.ts` (new) | Unit | 11 | 43-char base64url tokens, no repeats in 1,000; `setupLinkState`: valid, expired at and after the instant, used beats expired, superseded, invalid for unknown / no person / DISABLED; `setupUrl` puts the token in the fragment only; link policy 72 h in 1–720; new password 11/12/128/129 boundaries, emoji allowed |
| `server/src/repositories/__tests__/store-contract-account-setup.ts` (new; memory + Postgres) | Contract | 16 each | null password round-trips; issue/find; unknown user FK; a new link cancels only that person's open links; a used link stays used; issue audits and, without lock, leaves password and sessions alone; lock clears the password and revokes cookie and device sessions (`setup_link_lock`); redeem sets the hash, clears the lockout, revokes sessions (`password_set`), audits; a refused redeem (second use, at expiry, superseded, unknown, disabled) writes nothing; just before expiry redeems; concurrent redeems → one winner; concurrent issues → one open link |
| `server/src/__tests__/routes-account-setup.test.ts` (new) | Route (memory store) | 11 | check: valid names email/locale/purpose/expiry only, each refusal says only its state, disabled reads invalid, malformed token 422; redeem: sets the password and both sign-ins work with no cookie set, 410 + state for used/expired/superseded/unknown, 422 outside 12–128 with the link still usable, every cookie and device session signed out (AC 5), cross-site 403 on both routes, 21st call from one address 429 with Retry-After and sign-in's budget untouched; AC 2: an unredeemed account and a wrong password give the same code and message after exactly one argon2 verify, on both sign-ins |
| `server/src/__tests__/routes-users.test.ts` (changed) | Route | +6 | create returns a SETUP link (72 h) and stores no hash; `setupLinkValidHours` 1/720 ok, 0/721 422; a reset keeps the old password and session until the link is used, then only the new one signs in (AC 4); a reset before any password is SETUP and supersedes the first link; `lock` kills the password, cookie and device sessions at once; disabled 409 `USER_DISABLED`; the old `/password` route is 404; audit sequences include `user.setup_link_issued`; logs never contain a token, a password or an argon2 hash across create, check, redeem, a failed redeem and a locked reset (AC 6) |
| `server/src/__tests__/no-self-registration.test.ts` (changed) | Contract | +1 | the public `/v1` operations are exactly sign-in, device sign-in and the setup-link pair (AC 7) |
| `server/src/scripts/__tests__/users-cli.test.ts` (changed) | CLI | +3 | create prints one link and no password, `--valid-hours` reaches the stored expiry and a non-number fails; rotate prints a link and the keeps-working note; `rotate --lock` prints the signed-out note and clears the password |
| `server/src/scripts/seed-demo-account/__tests__/*` (changed) | CLI | 0 new | the seed still returns a fresh password that signs in, now set through a setup link |
| ~20 route suites (changed) | Route | 0 new | provision through `helpers/provision.ts`; behaviour unchanged |

qa-reconcile additions (2026-10-16): `account-setup.test.ts` +3 (`setupLinkOrigin`: PORTAL_ORIGIN wins, plain-http real host → https, loopback keeps http); store contract +3 (disable cancels open links and re-enable does not revive; create writes the first link in its transaction; a create whose link cannot be stored leaves no user) and the lock test asserts `passwordChangedAt`; `routes-account-setup.test.ts` +8 (concurrent redeems → 200 + 410 `used`; `user.password_set` metadata; the redeem route's own 429; re-enable → 410 `superseded`; a lockout lifted by redeem; a session inserted after `--lock` but started before it is 401; an http request yields an https link; PORTAL_ORIGIN is where links point and the only origin that may redeem); `routes-users.test.ts` +1 (no body 200, empty JSON body 422, `{}` 200) and the lock test asserts the `lock` echo and audit metadata. Fix-review round: store contract +2 (a session tied to the verified hash is refused after a lock, after a redeem and for a disabled person; issue refuses a non-ACTIVE person and writes nothing) and `routes-account-setup.test.ts` +1 (a device sign-in whose password check overlaps a `--lock` is 401 `INVALID_CREDENTIALS`, the lock injected from inside the hasher's verify).

Not exercised here: the portal `/setup` page (MUT-236, which carries the UI release-QA scenarios) and the phone, which only signs in.

## MUT-24 — locale split, key check, What's new (2026-10-16, ADR-151)

- `src/lib/i18n/__tests__/translations.test.ts`: `composeDictionary` merges and throws on a namespace in two files, every JSON file on disk is in `PARTS` (`import.meta.glob`), en/ar have the same files and namespaces, and the dictionaries are in parity (shared `parityProblems`).
- `scripts/__tests__/i18n-keys.test.ts`: unit cases for literal, data-held, template, concatenation, namespace-constant and property-access references, plus the whole app having no missing and no orphaned key.
- `src/pages/projects/__tests__/ProjectsPage.searchEmpty.test.tsx`: real dictionaries; no-match copy, en singular/plural, Clear search, and Arabic with the dual.
- `ExpensesLedgerPage.test.tsx`: an uncategorized expense groups under "Uncategorized".
- `src/lib/whatsNew/__tests__/releaseNotes.test.ts`: `compareVersions`, `notesSince` (range ends, newest first, both languages), `latestNotesUpTo`, `releaseNotesProblems` (shape, line counts, blanks, required version) and the shipped `release-notes.json`.
- `src/lib/whatsNew/__tests__/whatsNewState.test.ts`: fresh-install and upgrade seeding, never moving a stored seen version, showing until dismissed across starts, and storage throwing on read or write.
- `src/components/modals/__tests__/WhatsNewModal.test.tsx`: upgrade shows the versions newest first; Got it persists across a remount; Escape dismisses; nothing when already seen; it waits for the welcome flow; Arabic RTL with an LTR version.
- `platform.test.ts`: `handleVersionChange` returns the previous version (null fresh or on unreadable storage). `AboutSection.test.tsx`: the What's new row opens the newest included notes, and is absent when there are none (`appVersion` mocked with a getter).
- `tag-release.test.ts`: web tags carry the English lines from the tagged commit, there is no notes block without an entry or a file, API tags never carry notes, `release-web` runs `release:notes` after the bump and before the build and stages `release-notes.json` in the release commit, and a dirty tree never reaches deploy.sh (server preflight fails without asking; `release-server` re-checks the tree before its commit and push). `vite-config.test.ts`: `appVersion()` default, override and refusals.
- Release-QA: `web.whats-new.after-update`, `.fresh-install`, `.reopen-arabic`, 3/3 on a `MUTABA3A_APP_VERSION=0.1.7` web preview build (throwaway config, `serviceWorkers: 'block'`).
- **Coverage (MUT-24 C)**: this item runs on its own branch (`claude/mut-24-coverage-*`); its baseline and final numbers land with it.

## MUT-153 — analytics event contract (2026-10-17, ADR-090)

- After the pre-landing review it has 118 cases. Added:
  - the contract's top-level `currencies` list, checked against `server/src/money.ts` `SUPPORTED_CURRENCIES`, with malformed lists rejected;
  - a sha256 pin per contract version (append-only), and the portal emitters;
  - one row per banned token, plus integer money names (`cost`, `fee`, `amounts`, `minor_units`, `ids`, `cents`);
  - failed/failure/crashed/exceptions events, and the SDK's `$pageleave` / `$opt_in` / `$screen`;
  - unknown keys, a fourth shared property, `semver` outside app_version, and `iso4217` (replaced by `currency`, the app's four codes).
- `scripts/__tests__/analytics-taxonomy.test.ts` (first version: 53 cases, node environment):
  - The real `docs/analytics/events.json` passes every rule.
  - Its events and emitters match the MUT-152 funnels exactly.
  - Table-driven bad fixtures prove each rule rejects:
    - a bad version, and a missing shared property;
    - a `surface` enum other than the four surfaces;
    - non-snake_case and non-allowlisted `$` event names, and error/exception/crash events (Sentry owns them);
    - missing, unknown, duplicate and server/web/desktop emitters;
    - missing descriptions;
    - banned property tokens matched whole (`client_id`, `amount_minor`, `user_id`, `page_url`), while `paid`, `currency`, `prompt` and `cta` pass;
    - free-form types;
    - bad or duplicate enum values, values on a non-enum, and an event property that repeats a shared one.
- Release-QA: not applicable (docs and contract only; no user-visible flow). MUT-154, MUT-155 and MUT-157 carry the QA scenarios and the "what we send is a subset of the contract" tests. The Flutter parity test against a vendored copy is MUT-157's.

## MUT-154 — landing visit counts (2026-10-17, ADR-090)

- **`src/lib/analytics/__tests__/guard.test.ts`** (14 cases):
  - unknown events and wrong emitters dropped;
  - enum, currency and boolean values validated; undeclared properties dropped;
  - shared properties stamped over the caller's;
  - routing and control fields kept;
  - `$set` / `$set_once` / `$unset` stripped;
  - session, window, screen, timezone, language and ad-click fields dropped everywhere;
  - the landing allowance kept (URL, UTM, referrer, cookieless hash inputs);
  - an `/app` referrer dropped;
  - the portal allowance (no URL, path, host or referrer).
- **`posthogConfig.test.ts`** (6 cases):
  - EU host;
  - every feature off on both surfaces;
  - landing cookieless;
  - portal `localStorage`, unbatched;
  - `before_send` reads the live context.
- **`src/pages/landing/analytics/__tests__/landingAnalytics.test.ts`** (25 cases):
  - the `ctaForHref` table;
  - no key → no SDK and no listener;
  - one init with the cookieless config;
  - the visible language stamped;
  - a CTA click sends `landing_cta_clicked` at once;
  - SDK load failure swallowed;
  - the hook waits for idle (key mocked through `posthogKey.ts`).
- **`scripts/__tests__/vite-config.test.ts`**: `posthogKey()` takes unset or a `phc_` key and
  refuses `phx_`, short or malformed values; web and hosted get the key, desktop `""`.
- **`scripts/__tests__/analytics-lint.test.ts`**: posthog-js is forbidden in `main.tsx`,
  `LandingProviders`, the landing pages, app code and the portal shell; allowed in the two
  analytics modules; type-only allowed in `src/lib/analytics`.
- **`scripts/__tests__/check-bundles.test.ts`**: static-import parsing (minified, spaced, never
  `import()`); the entry graph from the module script plus modulepreloads; PostHog in a reachable
  chunk fails; marker table.
- **`download-config.test.ts`**: the campaign on App Store (`ct`, `pt` once set) and Play
  (UTM referrer) links.
- **`PrivacyPolicyPage.test.tsx`**: the "Anonymous usage counts" section right after "No ads,
  no tracking", in en and ar; PostHog named in sharing and network; the crash-reporting clause
  kept.
- **Release-QA `qa/specs/web/landing-analytics.spec.ts`** (4 features). On a preview build with
  the dummy key:
  - `pageview-cookieless` (no `ph_*` cookie or storage);
  - `cta` (`hosted_offer`);
  - `local-app-referrer`;
  - `local-app-silent` (core: zero PostHog requests from `/app`).
- **`landing.spec.ts` phone test** now expects the campaign on store links.
- **Review fixes (qa-reconcile F1–F8):**
  - `check-bundles.test.ts`: `precachedUrls` reads both quoting styles; `posthogPrecached` names
    every precached file that mentions PostHog.
  - `vite-config.test.ts`: the SDK and `posthogConfig-*` chunks are in `globIgnores`;
    `vendor-posthog` is named in the web build only.
  - `analytics-lint.test.ts` (20 cases): `lib/analytics` may not load the SDK but keeps the storage
    seam; local-app pages may not import `landing/analytics`; nothing outside the analytics modules
    imports the guard; landing and download pages may call the counter.
  - `guard.test.ts`: the landing drops `$os` and `$browser`.
  - `landingAnalytics.test.ts` (27): waits for `load` before scheduling; leaving first cancels.
  - The landing QA spec asserts only event posts leave and catches `__ph_*` keys. The spy answers
    every `*.posthog.com` host.

## MUT-155 — portal opt-in usage counts (2026-10-17, ADR-090)

- **`src/hosted/analytics/__tests__/portalAnalytics.test.ts`** (14 cases):
  - no key → `unavailable`, nothing loaded;
  - no SDK before a choice;
  - on → init with the portal config, then `analytics_opted_in`;
  - off → `analytics_opted_out`, `reset(true)`, `opt_out_capturing`, `ph_*` keys removed;
  - sign-out → nothing sent, the record cleared;
  - another account → reset and asked again;
  - `trackPortal` is a no-op unless on;
  - `portal_opened` once per page load;
  - on again after off → `opt_in_capturing` with no `$opt_in`.
- **MUT-778** (2026-12-12): flutter `test/presentation/providers/usage_recheck_test.dart` (3: an off from another device stops counting on resume; once per 10 minutes; nothing while off or offline) and the QA scenario `consent_usage_off_elsewhere_scenario.dart` in `ios.consent.usage`; portal `portalAnalytics.test.ts` retitled (the no-server-answer path only; the real sign-in path is UsageConsent's). Basel's calls: server `rules.test.ts` (shared table v2: 89 days not yet, 90 days asked, Settings off and yes final, no `declinedPromptAfterDays` final), `view.test.ts` (`consentStatesOf` with `now`), `catalog.test.ts` (the optional key's validation), `consent-catalog.test.ts` (catalog 1.4.0 and table v2 pinned); portal `portalAnalytics.test.ts` (sign-out drops the ID and keeps the yes; the same person's next sign-in counts under a fresh ID unasked) and `UsageConsent.test.tsx` (sign-out through the shell resets the ID); flutter `consent_catalog_test.dart` (catalog 1.4.0 pinned, 90 days parsed, the Dart twin on table v2).
- **`src/hosted/shell/__tests__/UsageConsent.test.tsx`** (8, through the real shell):
  - the prompt with two equal buttons and no SDK;
  - on from the prompt (`first_run`);
  - "Not now" not asked again;
  - no key → no prompt and no switch;
  - Arabic copy;
  - the menu switch reflects and turns off (one last note) and on (`settings`);
  - sign-out forgets the choice and the `ph_*` keys, sending nothing.
- **The drawer tests:**
  - `IncomeCaptureDrawer`: `{currency, paid}` after a confirmed save, nothing on a failed one;
  - `RecordPaymentDrawer`: `{currency}`, nothing on a 409;
  - `ExpenseDrawer`: `{currency}` on create; nothing on edit or a 422; once across a retried save.
- **Other unit tests:**
  - `endSession.test.ts`: `endPortalUsage` on `signed_out`, not on `expired`;
  - `AppDownloadMenuItems.test.tsx`: `ct=mutaba3a-portal`;
  - `PrivacyPolicyPage.test.tsx`: the portal sentence before the closing, the network sentence, Arabic.
- **Server:** `portal.test.ts` pins the CSP with `https://eu.i.posthog.com`.
- **Release-QA `qa/specs/portal/usage-analytics.spec.ts`** (5). On a keyed preview build, PostHog answered locally:
  - `prompt-silent-until-chosen` (core: zero requests before an answer);
  - `opt-in-counts` (no URL, path, host, referrer or profile ID; no cookie; event posts only);
  - `save-income-counts` (ILS, paid, no amount or client);
  - `opt-out-last-note`;
  - `sign-out-resets`.
- **`@portal.account.get-the-app`**: the iPhone link carries `ct=mutaba3a-portal`; Android is the last, inert row.
- **Review fixes (F1–F6):**
  - `portalAnalytics.test.ts` (23):
    - opt-out order capture → opt out → reset, sweeping both storages;
    - opting out or signing out while the SDK loads sends nothing;
    - a save right after a reload waits for the SDK;
    - another tab's opt-out (a `storage` event, or a record re-read at save time) silences this tab and clears its sessionStorage.
  - `portalAnalytics.sdk.test.ts` (4, real posthog-js):
    - opted out and nothing stored before a yes;
    - after opt-out, no `ph_` key in either storage, and a stale capture neither sends nor writes;
    - a fresh `$device_id` on re-opt-in;
    - a new page after an opt-out starts opted out.
  - `posthogConfig.test.ts`: the portal's `opt_out_*_by_default`.
  - QA `other-tab-silenced`: a save in a second tab after an opt-out in the first sends nothing, and its switch reads off.
- **Known:** on preview builds, `portal.signin.boot-slow-session` (2 tests) still fails, as listed above. The other 72 portal and landing specs pass.

## MUT-157 — phone opt-in usage counts (2026-10-17, ADR-090, ADR-092; Flutter repo)

- **`test/domain/services/analytics/analytics_contract_test.dart`** (5): the fixture's sha256 and README row; the phone event set equals the contract's ios+android emitters; property types and values; shared properties; currencies equal `Currency.values`.
- **`analytics_guard_test.dart`** (6):
  - the exact property set;
  - undeclared and invalid values dropped, including `$screen_name`, `$set`, `$set_once`, `$initial_*`, `$timezone`;
  - shared properties can't be overwritten;
  - `$geoip_disable` on every event;
  - non-semver, locale and surface refusals;
  - prompt values.
- **`product_analytics_test.dart`** (17):
  - nothing and no ID before a yes;
  - unavailable without a transport;
  - opted_in + first open once per person;
  - every note guarded, with uuid and timestamp;
  - `trackEntrySaved` mapping, conversions not counted;
  - opt-out order with the last note under the old ID, offline-queued then delivered, and ID rotation;
  - declining sends nothing;
  - sign-out and account switch forget everything and send nothing;
  - expiry keeps the choice;
  - queue cap and serialised flush;
  - a throwing transport never escapes.
- **Widget tests:**
  - `usage_prompt_test.dart` (6): equal buttons, on/decline, waits for the App Lock nudge, never without a key, Arabic RTL;
  - `settings_usage_test.dart` (4): Privacy row off then on (settings) then off (last note), absent without a key, sign-out forgets and sends nothing.
- **Hooks:**
  - `capture_usage_test.dart` (4): received → paid true, expense, blocked Save, sharing off;
  - `target_picker_sheet_test.dart` (+2): client_created on the server's ok only, no name;
  - `widget_capture_inbox_test.dart` (+1): new widget/Siri entries reported once.
- **Release-QA `qa/features/ios/analytics.yaml`** (5 flows, recorder transport):
  - `prompt-silent-until-chosen` (core);
  - `opt-in-counts`;
  - `save-income-counts`;
  - `opt-out-last-note`;
  - `sign-out-resets`.
- **Known, already on main:** `test/core/capture_amount_contract_test.dart` "1000 EUR → 1000.00" fails the same way on main (849b3243): number grouping.

## MUT-147 — Sentry foundation (2026-10-17, ADR-091)

- `scripts/__tests__/sentry-rules.test.ts` (37 cases, node environment). Contract-level, with no scrubber code (the surfaces own theirs). It checks:
  - **Tokenizer.** Whole-token splitting (snake, kebab, dot, camelCase, acronyms).
  - **Shape.** Known keys only; the same semver version in both files; the sha256 of both files pinned per version; the fixture marker only in the fixtures file.
  - **Surfaces and options.** Surfaces are exactly api, portal, landing and capture-app. The SDK options are exact, the server status floor is 500, and every org privacy switch is on.
  - **Lists.** The deny lists hold the ADR minimum, lowercase, with no duplicates. Allowed tags and user keys hold no deny token. Safe and always-dropped context keys are disjoint, with `device.name` dropped.
  - **Ignored errors.** Every surface has some, each compiles, each is in the portable regex subset, and the portability check itself rejects five non-portable forms.
  - **Fixtures, per fixture.** The expected event has nothing forbidden; the input has something to strip; frames, release and environment pass through.
  - **Fixtures, across the set.** A frame `filename`, `os.name` and `browser.name` survive; `device.name`, `client_name` and `clientName` are dropped; and a labelled message value becomes `[Filtered]`.
  - **Mutation check (manual, 2026-10-17).** Putting `device.name` and `clientName` back into two expected events fails 4 cases.
- `scripts/__tests__/sentry-org-settings.test.ts` (15 cases), with `fetch` mocked at the boundary. It checks:
  - **Desired settings.** Derived from the rules.
  - **Drift.** None when the org matches. A switch that is off or missing is flagged. Missing sensitive fields are flagged, ignoring case and extra fields.
  - **Arguments.** The mode, org and token, the default EU host, and normalising `/api/` and a trailing slash. Missing or double modes, a missing `--org` value, a missing token or org, and a plain-http host are rejected.
  - **Apply and check.** `--apply` PUTs then GETs with a Bearer token. `--check` only GETs and reports drift. An apply that didn't stick is reported. An error status shows the method and status, never the token.
- `server/infrastructure/sentry/tests/sentry.tftest.hcl` (6 runs, mocked provider, server-ci):
  - four projects with `default_key = false` and `default_rules = false`, and one key each, rate-limited per hour;
  - `allowed_domains` exact on portal and landing, and `*` on api and capture-app;
  - browser inbound filters on portal and landing only;
  - spike protection enabled across all four;
  - three email alerts per project, to issue owners falling through to all members, with the spike alert at 50 per hour;
  - a wildcard browser origin and an incomplete rate-limit map are both rejected.
  - **Mutation check (manual, 2026-10-17).** `default_key = true` plus a wildcard portal origin fails two runs.
- Release-QA: not applicable (no user-visible flow). MUT-148..151 carry the QA scenarios, for example "landing sends zero Sentry requests on `/app`".
- **Pre-landing review additions (2026-10-17, D1–D13):**
  - `sentry-rules.test.ts` is now 62 cases.
    - **Fixtures.** Allowed content survives in every fixture. Three new fixtures: the portal `/setup#token` navigation, an api Prisma validation error with frame vars and compound keys, and a landing JSON plus `key: value` message.
    - **Contract rows.** Curated `orgSensitiveFields`, never a substring of kept text. Exact `urlFields`. Compound deny tokens. The shared `labelledValuePattern`, finding all three forms and not URLs or times (superseded by D15, then the cycle-3 changes). Prisma first-line-only. `includeLocalVariables: false`. The six org switches.
  - `sentry-org-settings.test.ts` is now 30 cases.
    - **Org settings.** The six switches, `safeFields` drift and the region refusal before any write.
    - **Apply.** The merge keeps hand-added fields. An empty PUT body passes. Every request has a timeout signal.
    - **Arguments and tokens.** Only `--apply`/`--check`. `SENTRY_ADMIN_TOKEN` is read, never `SENTRY_AUTH_TOKEN`. The `sentry.io` host allowlist, with four rejected and three accepted hosts.
    - **CLI.** A run from `server/infrastructure/sentry` doesn't hit ENOENT. It was red first, on the old code.
  - **Terraform.** 13 runs.
    - Daily caps (`rate_limit_window` 86400).
    - Rejections: wildcard landing origin, http origin, origin with a path, empty list, zero cap, and caps overrunning the monthly quota.
    - `eu_region.tftest.hcl`: a US ingest DSN fails the `sentry_key` postcondition. It's in its own file because runs in one file share state.
  - **CI.** `contracts-ci.yml` runs the Sentry and analytics contract tests on contract-only changes.
- **Re-review additions (fix cycle 2, D15–D17):** `sentry-rules.test.ts` has 75 cases, `sentry-org-settings.test.ts` 36.
  - **Pattern-independent leak cases.** Each of these must lose its secret substrings after the reference scrub: compact JSON, spaced JSON, Bearer, `name=Acme Legal`, a Dart map, a single-quoted value, a comma amount, `email = x` and a harmless label in front.
  - **Untouched texts.** URLs and times, and an ordinary TypeError message, stay exactly as they were.
  - **Other contract rows.** A bounded-cost check: 150k- and 200k-character worst cases, truncated to `maxMessageLength`, scrub within a 2 s budget (the scan itself is quadratic; the cap bounds it), `requestDropFields`, and `referer` in the deny headers.
  - **Settings script.**
    - It refuses an org holding a foreign project, before any write.
    - An empty org passes.
    - It refuses an org with an unknown region.
    - A trailing slash on the region URL is accepted.
    - Every request has `redirect: 'error'`.
    - A failing first GET reports the method and status without the token.
- **Final re-review additions (fix cycle 3, D18–D19):** `sentry-rules.test.ts` has 99 cases, `sentry-org-settings.test.ts` 37.
  - **Leak cases.** Nested objects and arrays, compact and spaced, including an array of objects. A cut-off quoted value. Parentheses inside a bare value. The domain labels: `client`, `vendor`, `title`, `E-mail` and `withdrawnReason`. URLs inside text with a fragment or a query.
  - **Untouched texts.** The Prisma unique-constraint message is left alone.
  - **Reproduction.** For every fixture, the contract's reference scrub must reproduce each expected exception value exactly, so a fixture can't drift from the algorithm.
  - **Fixtures.** The portal fixture now carries `request.fragment`, `request.env` and a URL with a token inside its exception text.
  - **Pattern.** `urlInTextPattern` is in the portable subset.
  - **Script.** It refuses a paginated project list (Link `rel="next"; results="true"`). The admin-token error names a personal token.
- **Convergence review additions (contract 1.1.0, 2026-10-18):** `sentry-rules.test.ts` has 156 cases, `sentry-org-settings.test.ts` 38, Terraform 14 runs.
  - **Pins.** 1.0.0 stays pinned; 1.1.0 is a new row.
  - **Leak cases.** `grossMinor`/`netMinor`, `reference`, `label`, `metadata`; pretty-printed JSON (`JSON.stringify(x, null, 2)`) and `util.inspect` output; `email2`, `phone2`, `address2Line`; plural keys.
  - **Messages.** The top-level message (string, `message.formatted`, `logentry.formatted`) and breadcrumb messages get the labelled-value and URL checks, and the reference scrub must reproduce them in every fixture. `params` in `message`/`logentry` is forbidden in expected output.
  - **Rows.** `firstLineOnly('FormatException')`, `messageDropFields` equals `['params']`, the tokenizer splits at digits.
  - **Script.** A single page with Sentry's always-present `rel="next"; results="false"` link passes.
  - **Terraform.** The spike alert is 10 an hour; a threshold of 50 (above the 20-a-day portal and landing caps) is rejected.
  - **Second pass.**
    - Leak cases: one-line nesting under a bare key (Dart `Map.toString`, `util.inspect`), and `Set(n) {`, `Map(n) {`, `Client {` and `[Object: null prototype] {` containers.
    - Untouched: Flutter and JS assertion text with `==` / `===`.
    - `firstLineOnly` matches an obfuscated type by its value; a Prisma message without the prefix doesn't.
    - `flutter_error_details.context` and `.information` are always dropped.
    - Every message shape (`message`, `message.formatted`, `logentry.formatted`) and `params` under both `message` and `logentry` appear in the fixtures.
    - Mutation evidence: the 8 new leak cases all leak under the previous rules (7 through the pattern, 1 through missing deny tokens), and a 4,000-object fuzz of Dart and `util.inspect` output finds 0 leaks under the new one (685 under the old).
  - **Third pass.** Leak cases: a quoted key over a `Set(2) {` container, `util.inspect` Map and URLSearchParams `=>` entries, Dart `Invalid argument (key):` and `RangeError (key):`, compound plurals. Untouched: `Invalid argument(s): …`. Each leak case leaks under the second-pass rules (scratch probe, 7 of 7).

## MUT-268 — Portal expense groups (2026-10-18)

| Area | Tests | Covers |
|---|---|---|
| Rules | `src/hosted/data/__tests__/expenseGroups.test.ts` (34) | calendar helpers, status/nudges/reached a year, window + action table + inverses, default currency, per day rounding, daily/weekly bars (locale week start, sum = total), other-currency days, category order, picker window, ≈ conversion (exponents, derived, missing rate, stale), optimistic marks (summary + rows, net zero), member filter, day grouping, sequential saves |
| Queries | `src/hosted/data/__tests__/expenseGroupQueries.test.tsx` | every-page loop at 200 sorted oldest first; per-expense mark order incl. failure; overlay never double-counts when the summary reloads first; refused mark goes back; batch moves at once, saves in order, refetches once; expense edits invalidate groups; FX key outside the root |
| URL | `filters.test.ts` | `?newGroup`, `?currency`, `?category=uuid|none`, `?editGroup`, `?addToGroup` |
| Components | `DayBars.test.tsx`, `CategoryBars.test.tsx`, `Toast.test.tsx`, `src/lib/motion/__tests__/rowEnter.test.ts` | keyboard + RTL arrows, tab stop, dot/zero classes; toggles; toast action in both tones; row return LTR/RTL/reduced/no layout |
| Pages | `src/hosted/pages/__tests__/ExpenseGroups.test.tsx` (23) | tabs aria-current, list order/totals/+N/nudges/error, create defaults + validation + POST/key + landing, GROUP_LIMIT fresh key, headline/≈/tab/chart/per day, members by day + Kept + verbs, optimistic leave out + Undo, category leave-out-all, Uncategorized, every 8A detail state, Arabic default, edit If-Match + delete confirm, picker pool/partial, In groups line |
| Release-QA | `qa/specs/portal/expense-groups.spec.ts` (9, tagged `@portal.expense-groups.*`) | create, leave-out-undo, add-from-outside, currencies-converted, category-prune, states, in-groups-line, edit-delete, arabic-375 (no sideways scroll) |

### MUT-280 — Gulf currencies on the server (2026-10-18)

| Test | Covers |
|---|---|
| `server/src/__tests__/money.test.ts` › currency support, Gulf currencies | nine codes in order, exponents, KWD/GBP/lower-case unsupported, AED/SAR/QAR 2 dp, BHD/OMR 3 dp, over-precision refused, BHD ceiling = `MAX_AMOUNT_MINOR` |
| `server/src/__tests__/fx-rates.test.ts` › crossRates, peg fixture | 9×9 equals a hand-built per-USD table with literal pegs; AED→SAR 1.021103, BHD→OMR 1.022606, ratio independent of the ECB snapshot; `derived` matrix (AED base: 8, USD base: the 6 pegged); `USD_PEGS` literal; `docs/fx/pegs.json` equals `USD_PEGS` |
| `server/src/__tests__/routes-fx-rates.test.ts` | ILS base lists nine rows with the Gulf rates; base AED/BHD: nine rows, 8 derived; KWD 422; pegged base 503 with the provider down and nothing cached; every peg in the `derived` description |
| `server/src/__tests__/routes-sessions.test.ts`, `routes-device-sessions.test.ts` › MUT-280 | `currencies` = `SUPPORTED_CURRENCIES` on POST /v1/sessions, GET /v1/me and POST /v1/device-sessions; bodies parse with `MeSchema` / `DeviceSessionSchema` |
| `income-routes`, `routes-expenses`, `routes-conversions`, `routes-profiles` › MUT-280 | AED 1250.50 and BHD 12.345 income; BHD 4th / AED 3rd decimal / KWD → 422; OMR 0.385 expense, 4th decimal 422; AED→BHD conversion; SAR profile moved to QAR |
| `server/src/import/__tests__/plan.test.ts` › MUT-280 | AED project planned as create; KWD → `UNSUPPORTED_CURRENCY` |
| `server/src/repositories/__tests__/store-contract-expenses.ts` › MUT-280 | BHD 12_345n round-trips in both stores (Postgres via `test:db`) |
| `scripts/__tests__/analytics-taxonomy.test.ts` | contract 1.2.0 pinned by sha256; its currencies equal the server list |

### MUT-277 — expense currency edit (portal, 2026-11-29)

| Test | Layer | Covers |
|---|---|---|
| `hostedExpenseSchema.test.ts` › digits, `updateExpenseMoney` | Unit | 12.345 passes in JOD and fails in USD on `amount`; amount + currency sent together when either changed, neither when both unchanged |
| `ExpenseDrawer.test.tsx` › `ExpenseDrawer currency on edit (MUT-277)` | Component | AC1 ILS → USD sends `86.40` + `USD` with `If-Match: 3`; a new amount alone carries its currency; AC2 JOD 12.345 → USD shows the amount error and sends nothing; AC3 409 shows the changed-elsewhere toast and stays open. The older edit test now asserts the select is enabled and an untouched amount is not sent |
| `qa/specs/portal/expenses.spec.ts` › `@portal.expenses.edit-currency` | Release-QA | The three ACs in the portal against the fake API (written; not yet run, QA runs in a separate session) |

### MUT-272 — expense currency edit (server half, 2026-10-18)

| Test | Covers |
|---|---|
| `server/src/expenses/__tests__/compose.test.ts` › expensePatch currency | currency alone → AMOUNT_REQUIRED (changed or not); amount + currency → both set, read in the new currency's digits (JOD 3, JOD→USD 2); too many digits for the new currency → refused on amount; amount-only keeps the row's currency |
| `server/src/__tests__/routes-expenses.test.ts` › MUT-272 ×5 | 422 AMOUNT_REQUIRED alone (USD and ILS), row unchanged; USD "1.234" → 422 amount; JOD 1.234 → 200 v2; stale If-Match → 409; USD → 200 v3; exact audit per version (`currency` + `amount` {from,to}), none on an amount-only edit; month summary under USD only; same currency resent → plain edit, no move audited; another profile's expense → 404, unchanged; JOD→USD move then stale JOD-shaped amount → 409 VERSION_MISMATCH (not 422) |
| `server/src/__tests__/inbox-routes.test.ts` › MUT-272 ×2 | stale edit after a JOD→USD move → 409 before the amount is read; a write landing between read and update → store 409, that write survives |
| `server/src/__tests__/routes-expenses.test.ts` › MUT-272 race | a write landing between read and update → store 409 with currentVersion 2, the other device's notes survive (fails with the stale mapping removed) |
| `src/hosted/components/__tests__/ExpenseDrawer.test.tsx` › PATCHes on edit | the currency select is disabled on edit (MUT-272 review; MUT-277 enables it) |
| `server/src/__tests__/routes-expense-groups.test.ts` › MUT-272 | a moved member sums under JOD only, day buckets add up to the total, `?currency=JOD` lists it and `?currency=ILS` doesn't |
| `server/src/repositories/__tests__/store-contract-expenses.ts` › MUT-272 | both stores write `currency` with `amountMinor` |

## MUT-286 — Use the portal without an account (2026-10-19, ADR-097, ADR-100)

| Test | Covers |
|---|---|
| existing server suite, unmodified | `createApiShell` / `routes/me.ts` / `PORTAL_ROUTES` extraction changed no behavior |
| `server/src/__tests__/portal-routes-coverage.test.ts` | every one of the portal's 49 client calls is answered by `PORTAL_ROUTES` |
| `server/src/repositories/__tests__/store-contract-snapshot.test.ts` | snapshot → fresh store → restore answers identically |
| `store-contract-expenses.ts` › unlinked + customerId | memory lets `unlinked` win, like Prisma |
| `server/src/__tests__/platform-shim.test.ts` (8) | SHA-256, HMAC, base64url/hex/utf8 and the three cursor formats byte-identical to Node across 10,000 seeded inputs |
| `src/hosted/local/__tests__/createLocalApp.test.ts` (3) | `/v1/me` answers for the minted person; no token → 401; a fresh session every boot, same person, old token dead after restore |
| `src/hosted/local/__tests__/format-fingerprint.test.ts` (3) | organization/customer/receivable shapes pinned (D1; the other 24 maps are TD-171) |
| `src/hosted/local/__tests__/locks.test.ts` (3) | two and three tabs racing a write: the later one sees stale, reloads, and no write is lost |
| `src/hosted/local/__tests__/transport.test.ts` (5) | a 2xx write persists and bumps stateVersion; a read and a refused write write nothing; a restored store answers with what was saved; a newer stored format refuses the request and is never written over |
| `src/hosted/local/__tests__/parity.test.ts` (2) | AC3: the same records through `createApp` and `createLocalApp` give identical answers (ids normalized, per-side ticking clock); the script hits a part-paid OVERDUE receivable and a 422 |
| `src/hosted/local/__tests__/no-network.test.ts` | AC4: a whole signed-out session through the portal's `api` with `fetch` booby-trapped: never called |
| `src/hosted/local/__tests__/boot.test.ts` (9) | first boot answers /v1/me; same person and profile across reloads with nothing entered; records across reloads (AC2); two empty tabs become one person; a write in one tab is in the other's next answer; restore replaces and persists; a tab whose person was replaced re-mints; a non-records file changes nothing; a newer stored format refuses to boot and retries next time |
| `src/hosted/local/__tests__/recordsFile.test.ts` (6) | Maps/Dates/bigints round-trip; restored store answers; record count; refuses non-JSON, missing maps, newer format |
| `src/hosted/local/__tests__/createLocalApp.test.ts` › console | a route failure goes to `console.error` |
| `src/hosted/session/__tests__/mode.test.ts` (5) | no hint → probe; stored modes; junk hint ignored; blocked storage keeps the mode for the page; readers re-render |
| `src/hosted/api/__tests__/client-mode.test.ts` (11) | remote → fetch only; local → backend with a page-origin Request; sign-in/setup always remote; probe 401 → local saved, 200 → remote saved, 503/offline → nothing saved; a local 401 never ends a session; newer format → `LOCAL_FORMAT_TOO_NEW`; a failed boot retries |
| `src/hosted/session/__tests__/local-mode.test.tsx` (21) | through the real router: first visit (one request, Arabic, pre-existing session kept); account menu, nav, switcher, Malafat hidden (AC5); cross-tab refresh; reload screen; sign-in "Continue on this device", expired choice, sign-in → remote + local cache dropped, sign-out → local; Your data download, restore lands on the restored profile, cancel, refusals, absent signed in |
| `scripts/__tests__/hosted-lint.test.ts` › local mode | portal ⊄ server/src; no static `@mut/local-backend`; allowlist admits route list + store, refuses sessions routes, app.ts, prisma; portal bans hold in the local backend |
| `scripts/__tests__/check-bundles.test.ts` › local backend stays lazy | IndexedDB allowed lazily, flagged in a statically loaded file |
| `src/hosted/components/__tests__/ClientPicker.test.tsx` › Add «name» (4) | offered only for a name no client has (any case) and only with `canCreate`; picking POSTs `{ name }` with Idempotency-Key and profile header and picks the new client; a refusal keeps the name unpicked with a toast; directory and summaries refetch |
| `incomeAffordances.test.ts` › canAddClient (3) | owned personal/business yes; Malafat-fed and writer-null firm no |
| `ExpenseDrawer.test.tsx` › client label | the Client label names the picker; no Add row without `canAddClient` |
| `no-network.test.ts` › client + owed + part paid | createCustomer → Owed 900 → settle 400 → PARTIALLY_PAID, 500.00 outstanding, no fetch |
| `portal-routes-coverage.test.ts` | 50 portal calls (MUT-286 adds `POST /v1/customers`) |
| Review fixes (ADR-100 §9) | `boot.test.ts`: Download includes another tab's save; a refused save rejects and stops the page, reload shows disk; a refused Restore keeps memory; local profiles to the cap of 6. `createLocalApp.test.ts`: clock moved back still signs in. `client-mode.test.ts`: LOCAL_SAVE_FAILED / LOCAL_FORMAT_TOO_NEW call the stop handler; LOCAL_UNAVAILABLE for a backend that can't run; server failures stay NETWORK. `local-mode.test.tsx`: another tab's sign-in / continue-on-device reopens this tab; sign-in page left alone; refused save replaces the route with the reload screen; blocked-storage screen with Sign in; slow earlier Restore pick; post-apply hiccup still says restored. `ClientPicker.test.tsx`: failed add clears the earlier client. `check-bundles.test.ts`: IndexedDB outside the `mut-local` chunk flagged |
| Release-QA `qa/specs/portal/local-mode.spec.ts` (`@portal.local.*`) | first-visit, received-persists, owed-part-paid (Add client in the picker), two-tabs, download-restore, session-expired — all pass on a preview build |
| Release-QA `qa/specs/portal/income.spec.ts` › `@portal.income.add-client` | signed in: Add client creates and picks the client, the income goes to it; no Add row on a Malafat-fed profile |

## MUT-318 — Add a matter from the portal's matter picker (2026-10-19, ADR-100 decision 10)

| Test | Covers |
|---|---|
| `src/hosted/components/__tests__/ProjectPicker.test.tsx` (12) | Add row only with `canCreate` + a client + an unknown name (any case; another client's name is new here); POST `{customerId, name, currency}` with Idempotency-Key and profile header, then picked; no client → no Add row, polite hint in the input's `aria-describedby`; no hint without `canCreate`; client chips only with no client chosen; refused create keeps the name unpicked, value `''`, toast; enabled + read-only + focused while saving; directory and summaries refetch |
| `src/components/ui/__tests__/EntityTypeahead.test.tsx` › saving and cues (4) | read-only not disabled while a pick saves, focus kept (A1); `create-success` after a resolved create, not after a refused one (A2); cascade flash on a new `flashSignal`, never on mount (A3); `describedBy` → `aria-describedby` (5A) |
| `src/lib/forms/__tests__/useClientProjectCascade.test.tsx` (moved, +3) | hosted `ownerOf` fills the client and reports the fill; a client change clears a matter of another client without a fill; a matter not yet in the list is left alone |
| `ClientPicker.test.tsx` › enabled while adding | A1 for the client picker |
| `ClientTypeahead.test.tsx` › flash | the local client field flashes on a new `flashSignal` |
| `IncomeCaptureDrawer.test.tsx` › matters (4) | Add matter in the drawer currency, then Owed carries `projectId`; picking a matter with no client fills it and Owed saves; clearing the client clears its matter; no Add row on a Malafat-fed profile |
| `ExpenseDrawer.test.tsx` › add matter | Matter label names the field; hint with no client; Add matter in the expense currency once a client is picked |
| `no-network.test.ts` › client → matter → owed | createCustomer → createProject → Owed on the matter: receivable names both, no fetch |
| `portal-routes-coverage.test.ts` | 51 portal calls (MUT-318 adds `POST /v1/projects`) |
| Release-QA `@portal.local.matter-owed` | signed out: Add client, Add matter by Enter (focus kept), save, reload: listed under both; only the first-visit request |
| Release-QA `@portal.income.add-matter` | signed in: hint with no client; Add matter POST body + headers; income names it; nothing offered on a Malafat-fed profile |
| Release-QA `@portal.income.matter-fills-client` | client chips; picking Client 2's Retainer fills Client 2; switching to Client 1 empties Matter |
| Reconcile additions (2026-10-19) | `EntityTypeahead.test.tsx`: no second pick while one saves (list shut on ArrowDown/refocus); cascade flash comes off after its span and replays. `useClientProjectCascade.test.tsx`: `onAutoFill` with the default owner, not when the client already owns it. `IncomeCaptureDrawer.test.tsx`: Save held while a matter is added; Enter held still saves once it lands; CURRENCY_MISMATCH under Matter; Malafat no-Add check now waits for the open list (was vacuous). `ExpenseDrawer.test.tsx`: Save held while a matter is added; picking a matter fills the client, changing the client empties it. `incomeApiErrors.test.ts`: CURRENCY_MISMATCH → `matterCurrency` with the matter's currency. Release-QA `@portal.income.add-matter`: the Malafat step waits for the open list before asserting no Add row |

## MUT-356 — /privacy honours ?lang, like /terms (2026-10-20)

- **Landing:** `src/content/legal/__tests__/language.test.ts` (`legalLanguageOf`: en, ar, among other params; absent, empty, unknown, upper case and other names ignored). `PrivacyPolicyPage.test.tsx` `?lang` (English text on an Arabic site and the reverse, `lang`/`dir` on the text, `<html dir>` and the stored language unchanged; an unknown value falls back to the page language).
- **Release-QA:** `@web.legal.privacy-linked-language` (new); `@web.legal.links` now reads the hosted-accounts heading from the translation files (it had gone stale when the heading became "Where your records live").
- **Phone (mutaba3a-flutter):** `legal_links_test.dart` (`privacyUri` `?lang=en|ar`); `ios.settings.terms-link` taps Privacy in English and in Arabic.

## MUT-354 — The client release on each terms acceptance (2026-10-20)

- **Server:**
  - `server/src/__tests__/terms.test.ts` "the client release on each acceptance":
    - the redeem and the accept route record it; the audit and the admin report show it, with the release of the latest version;
    - an old client that sends none succeeds and records null;
    - a repeat keeps the first release;
    - an empty, 65-character, spaced, control-character or non-ASCII value gets 422 on both routes, with nothing written;
    - a 64-character value and a phone-style `phone-1.4.0+52` are accepted;
    - the OpenAPI document states the optional field with its limits.
  - `store-contract-account-setup.ts` (memory + Postgres): the release is kept on a repeat; `listLatestTermsVersions` returns `latestClientRelease`; a redeem records it, or null.
  - `users-cli.test.ts`: `terms` prints the release, or `-`.
  - The migration has no drift against `schema.prisma` (`prisma migrate diff --exit-code` on a fresh database).
- **Portal:** `src/hosted/__tests__/terms.test.ts` (`TERMS_CLIENT_RELEASE` = `web-v0.0.0` under tests); the `SetupPage.test.tsx` and `TermsUpdatePage.test.tsx` request bodies carry it.
- **Release-QA:** the bodies in `@portal.terms.setup-requires-accept`, `.language-switch-clears-tick`, `.updated-terms-step`, `.changed-mid-step` and `@portal.setup.set-password` carry `clientRelease` matching `web-v<x.y.z>` (`QA_CLIENT_RELEASE`). 11/11 `@portal.terms.*` + `@portal.setup.*` pass on a hosted preview build (Node 22, 2026-10-20).

## MUT-324 — Terms of service, accepted at setup (2026-10-19, ADR-102)

- **Server:**
  - `server/src/__tests__/terms.test.ts`: the version in the check; a missing or stale version is refused before hashing; a dead link says why first; version, locale, sha256 and surface are recorded; audit on owned profiles only; a reset after acceptance; `Me.terms` on every sign-in surface; a bump asks again; null signed out; the accept route is idempotent, phone surface, stale, 401.
  - `store-contract-account-setup.ts` (memory + Postgres): idempotent accept, the latest by version, FK, redeem + reset keep one row, and a refused redeem records nothing.
  - `check-terms-live.test.ts`, the `users-cli` terms report, route-security lists, the store-guard operator list.
- **Landing:** `TermsPage.test.tsx` (EN/AR, versions, unknown version, English prevails); `PrivacyPolicyPage.test.tsx` (hosted-accounts section, footer link); `HostedOfferPage.test.tsx` (terms link); `termsManifest.test.ts`; `scripts/__tests__/legal-terms.test.ts` (server pin = files = landing latest; deploy-check origin = Vite's).
- **Portal:**
  - `SetupPage.test.tsx`: the tick is required, sends the version and the language, links the exact version, terms changed. The existing setup behaviours are kept (R5); `save()` ticks.
  - `setupLink.test.ts` (termsChanged), `TermsUpdatePage.test.tsx`, `UserMenu.terms.test.tsx`.
- **Release-QA:** `qa/features/web/legal.yaml` (terms-page, links, terms-manifest) and `qa/features/portal/terms.yaml` (setup-requires-accept, updated-terms-step, links); specs in `qa/specs/{web/legal,portal/terms}.spec.ts`. `setup.spec.ts` now ticks the terms.
- **Review fixes (2026-10-19, `fix/mut-324-review-fixes`):**
  - Fix 1, the link language: `src/hosted/__tests__/terms.test.ts` (termsHref `?lang`); `TermsPage.test.tsx` `?lang` (wins over the page language, lang/dir on the text, never stored, unknown language ignored, kept on the current-terms link); the portal link hrefs in `SetupPage`/`TermsUpdatePage`/`UserMenu.terms` tests, both languages.
  - Fixes 2–3, release order: `legal-terms.test.ts` (release-full is web then server; the server preflight runs `terms:check-live` before bump-version; deploy.sh checks only when run alone). `check-terms-live.test.ts` `checkTermsLive` (HTTP status, fetch error, not JSON, missing version).
  - Fix 4: `TermsUpdatePage.test.tsx` (a 409 refetches Me, and the retry sends the new version; Sign out on the step).
  - Fix 5: `legal-terms.test.ts` privacy promise = terraform (14 backups, 7 PITR).
  - Should-fix: a `RELEASED_TERMS` frozen table; `termsManifest` skips non-JSON; the Arabic governing law; Arabic setup (`?lang=ar`, `termsLocale: 'ar'`); a setup 409 without `details.current` asks the check again; `aria-busy` while loading only. Server: accept-route cross-site 403 and 422; a contract test (memory + Postgres) for `listLatestTermsVersions`.
  - Release-QA: `@web.legal.terms-linked-language`, `@portal.terms.changed-mid-step`, `@portal.terms.step-sign-out`; `?lang` assertions in `portal/terms` and `portal/signin`; the privacy facts list includes "the last 7 days".
- **Review pass 2 (2026-10-19):** `legal-terms.test.ts` (no TERMS_CHECKED_BY_PREFLIGHT; only SKIP_TERMS_CHECK skips the preflight check); `TermsUpdatePage.test.tsx` (a refetch naming newer terms shows "changed"; an in-flight /v1/me can't bring the step back, which fails without cancelQueries; a 409 uses details.current when the refetch fails); `SetupPage.test.tsx` (a language switch clears the tick; after a 409 with no version, a dead re-check shows the refusal and a failed one the unreachable banner); `server terms.test.ts` (TermsStatus non-null, Me.terms an inline nullable object) plus a compile-time `MeTermsMayBeNull` in `client.ts`; `termsManifest.test.ts` (misnamed files refused, dotfiles skipped); `store-contract-account-setup.ts` (`acceptTerms` → `{ created }`). Release-QA `@portal.terms.language-switch-clears-tick`.
## MUT-287 — Signed out: expenses, groups, conversions, receipts and documents on this device (2026-10-19, ADR-100 decision 11)

| Test | Covers |
|---|---|
| `server/src/__tests__/routes-fx-rates.test.ts` › public (5) | 200 with no session or profile header, the raw snapshot; same cache as `/v1/fx-rates` (one provider call); 503 with no source / provider down; 429 + Retry-After past the per-address limit, other addresses unaffected |
| `route-security.test.ts`, `no-self-registration.test.ts` | `GET /v1/public/fx-rates` is the one new public operation |
| `src/hosted/local/__tests__/blobStore.test.ts` (4) | type and size kept; keys/delete; survives a new connection; its own `mut-local-blobs` database, never `mut-local` |
| `attachments.test.ts` (7) | `local-blob:` upload/download URLs; head size/type (untyped → null); removal staged until flush, forgotten on discard; sweep deletes only unnamed files |
| `receipts.test.ts` (8) | start → putBlob → complete READY → reload → same bytes; UPLOAD_INCOMPLETE / UPLOAD_MISMATCH; deleting the expense removes the file after the save; non-local URLs refused; boot sweep keeps a pending upload; Documents lists an empty page (AC3); export zip → cleared device → restore → receipt downloads |
| `transport.test.ts` › staged removals (3) | flush after a saved write; discard on a refused write; discard and no flush when the save fails |
| `fxSource.test.ts` (8) | no credentials, no redirects; non-2xx / bad body / offline fail; local `/v1/fx-rates` runs `crossRates`; offline → 503; one fetch per cache window; the local app never serves the public route |
| `no-network.test.ts` (+3) | expense + receipt + documents + categories, and group + mark + conversion, with no fetch (AC1, AC4); reference rates: exactly one fetch, to `/v1/public/fx-rates`, `credentials: 'omit'` (D3) |
| `recordsArchive.test.ts` (6) | zip of `records.json` + binary receipt entries; round trip typed from the receipt; MUT-286 `.json` restores; missing receipt entry named, records restored; unnamed entries ignored; refusals |
| `restore.test.ts` (2) | backup replaces records and files and sweeps the old; a refused save leaves this device's records and files intact (R1) |
| `format-fingerprint.test.ts` (29) | every snapshot map has a case and a record; per-map field kinds (TD-171) |
| `src/hosted/data/__tests__/download.test.ts` (2) | local-blob download via object URL + `<a download>` named after the file, released later; missing file rejects |
| `ReceiptUploader.test.tsx` (+2, 1 changed) | local-blob upload goes to `localFiles.put`, never fetched; a refused store shows the upload-failed toast; download passes the filename |
| `local-mode.test.tsx`, `views.test.tsx` | nav shows Expenses and Conversions signed out; Your data downloads a `.zip`; Documents download passes the filename |
| `scripts/__tests__/check-bundles.test.ts` (+2) | jszip only in a lazy chunk |
| Release-QA `@portal.local.expense-receipt` (core) | record, attach a PDF, reload, download by name, same bytes; only the first-visit request |
| Release-QA `@portal.local.fx-line` | USD + ILS group shows the ≈ line with the ECB date; offline it hides; only `/v1/me` and `/v1/public/fx-rates` |
| Release-QA `@portal.local.conversion`, `@portal.local.documents-empty` | log, reload, edit a conversion; Documents empty state with no error |
| Release-QA `@portal.local.download-restore` (extended) | zip with `records.json` and the receipt as its own file; after Restore the receipt downloads again byte for byte |
| Review (2026-10-19) | `routes-fx-rates.test.ts` default limiter at 120/min; `fx-rates.test.ts` relayed upstream staleness; `fx-outside-lock.test.ts` a save never waits on a stuck FX fetch; `fxSource.test.ts` relay + device memory (1 h) + unreadable storage; `idb.test.ts` superseded and blocked upgrades; `blobStore.test.ts` `stat`; `attachments.test.ts` live vs backed-up keys (pending expiry); `recordsArchive.test.ts` damaged zip, Safari-folder zip, two folders refused, upload-rule refusal, `.json` missing count; `restore.test.ts` refused save leaves no backup files; `parity.test.ts` expense/receipt/group/conversion script; `format-fingerprint.test.ts` no null-only field; `vite-config.test.ts` Buffer plugin; `local-mode.test.tsx` missing-receipts confirm line; release-QA `@portal.local.restore-missing-receipts`, `fx-line` remembered rates |

## MUT-336 — SVG → React icon codegen pipeline (2026-10-19)

| Test | Covers |
|---|---|
| `scripts/__tests__/icon-set.test.ts` (21) | `kebabToComponentName` (single-word, hyphenated, 3-part); `parseSvg` (simple path children, nested `<g>` groups, throws on unrecognized element/attribute naming the file, throws on unclosed tag); `generateComponent` (imports shared `IconProps`, injects `size`/`className`/drops `xmlns`, numeric `strokeWidth`, `id` → `data-part` never raw `id`, nested groups preserved, a quote/backslash in an attribute value round-trips as a safe JS expression); `generateBarrel` (sorted, one line per name); `ICON_PROPS_MODULE`; `findIconSetProblems` (clean, missing, stale, orphaned, ignores `index.ts`/`types.ts`) |
| `src/pages/settings/__tests__/SettingsPage.icons.test.tsx` | Pilot (AC #3): the generated `LanguageIcon` renders next to the language setting, asserted via its `data-part="nuqta"` sub-element |
| Existing `src/pages/settings/__tests__/*` (116 tests) | Re-run unchanged after the pilot edit — no regression |
| Manual: `npm run icons:generate` then `npm run icons:check` | 61/61 source icons generate; validator reports clean |

## MUT-337 — Icon save-feedback animation runtime decision + web prototype (2026-10-19, ADR-152)

| Test | Covers |
|---|---|
| `src/lib/motion/__tests__/iconMotion.test.ts` (7) | `ICON_OVERSHOOT_EASE`/`ICON_RESTRAINED_EASE` match `MMotion.overshoot`/`.spring` exactly; playful and restrained both settle at scale(1); the playful preset's live value exceeds 1 mid-flight (the actual "bounce," not just which constant was selected); reduced motion jumps straight to scale(1) on either preset; every target in a list animates; re-triggering mid-flight doesn't throw and still settles cleanly |
| Manual | No dev-server CSP check performed — the mechanism writes `element.style.transform` directly via JS, the same pattern `playRowEnter`/`playRowExit` already use under the portal's CSP (ADR-044), so it's CSP-safe by construction, not by inspection |

## MUT-328 — Uptime checks and alerts (2026-10-20, ADR-154)

| Test | Covers |
|---|---|
| `server/infrastructure/terraform/tests/monitoring.tftest.hcl` (14 runs, mocked Google + random, server-ci `terraform test`) | Defaults: `health`/`ready`/`portal` on the Cloud Run host, every 300 s over validated HTTPS, all regions, no channel or policy, `/health` keeps its display name; the portal matcher `id="root"`; `uptime_host` moves every check; a host with a scheme, path or port is refused; email + SMS create 2 channels and 5 policies, each notifying both plus existing ids; uptime policy > 1 region for 360 s at 300 s `ALIGN_NEXT_OLDER` + `REDUCE_COUNT_FALSE`, its own check id, CRITICAL; Cloud SQL disk > 0.8 / CPU > 0.9 for 900 s on `<project>:mutaba3a-pg`, WARNING; non-E.164 SMS refused; existing channel ids alone still alert; the drill adds a check + policy, and a path without `/` is refused; `enable_uptime_check = false` keeps the SQL alerts |
| `tests/database_pool.tftest.hcl` (3) | Unchanged, still green after the monitoring section moved out of `main.tf` |
| Not automatable here | The real plan against production (expected: 9 to add, the `/health` check moved) and the drill (fire, then close) are Basel's steps in `server/DEPLOYMENT.md` §6b |

## MUT-326 — The custom domain is one input (2026-10-20, ADR-155)

| Test | Covers |
|---|---|
| `scripts/__tests__/hosts.test.ts` (24) | `parseHostsConfig` refuses each bad field by name (domain shape, subdomain label, unknown stage, stage/domain mismatch, http or pathful legacy origins, a domain the legacy hosts live under); `resolveHosts` per stage: legacy (legacy hosts, no front door), proxy (front door built, builds unchanged), live (apex + `app.` subdomain, both hosts for the phone), redirect; the fixtures shared with Terraform |
| `scripts/__tests__/hosts-cli.test.ts` (18) | `get` per key and an unknown key; `withDomain` previews without touching the file; `domain:plan` names every consumer, shows before → after, keeps both hosts in the phone lines, the Netlify rules per stage, the proxy stage leaving builds alone; `main` exit codes and usage |
| `scripts/__tests__/no-hardcoded-hosts.test.ts` (3) | AC1: no legacy host, `mutaba3a*.a.run.app` / `*.netlify.app` or chosen domain outside `config/hosts.json` (prose and the CIMD files exempt); the pattern catches a planted literal; a rehearsal with `mutaba3a.app` as the domain stays green |
| `scripts/__tests__/front-door-worker.test.ts` (7) | The Worker forwards path and query, sends the token and the edge-read client IP, overwrites forged copies, passes `X-Mutaba3a-Profile`/cookies/`Sec-Fetch-Site`/`Origin` through but not Host, never gives GET/HEAD a body, keeps the server's 302 and both `Set-Cookie`s (`redirect: manual`), fails closed when unconfigured |
| `scripts/__tests__/vite-config.test.ts` (+5) | Defaults equal `HOSTS`; the Netlify rules: none before live, `<apex>/app*` back to netlify.app from live, the old landing pages (and only those) to the apex at redirect, never `/app` or assets on the old host; web build only. The web snapshot masks the config-derived portal URL |
| `scripts/__tests__/legal-terms.test.ts` | The terms guard's npm script reads the landing origin from the config, the same value vite builds for |
| `server/src/auth/__tests__/front-door.test.ts` (10) | Token match exact, absent without a configured token; client IP from the front door only with the token, `unknown` for a missing/odd/listed value, `X-Forwarded-For` with the configured hops on the direct path (forged headers ignored); same-origin per path; no token = today's rules |
| `server/src/__tests__/config.test.ts` (+9) | `FRONT_DOOR_TOKEN` length and its need for `PORTAL_ORIGIN`; `PORTAL_LEGACY_REDIRECT` reads only "true"/"false" ("false" is off) and needs the token |
| `server/src/__tests__/legacy-redirect.test.ts` (17) | Old-host page visits 302 to `/carry-over?next=…` with no-store; the carry-over page itself, the API, admin, health, readiness, assets, static files, association files and writes are never redirected; through the front door never; off unless the stage says so and without a front door |
| `server/src/__tests__/check-terms-live.test.ts` (+4) | `publicOrigin` takes the env value without a trailing slash and refuses to guess when it's unset |
| `server/infrastructure/terraform/tests/domain.tftest.hcl` (4) | No domain: no front-door env or IAM, today's plan unchanged; the checked-in config; a live domain: `PORTAL_ORIGIN`, `FRONT_DOOR_TOKEN` as a secret ref, no redirect env, the IAM grant, `public_portal_origin`; an unnamed environment |
| `server/infrastructure/frontdoor/tests/frontdoor.tftest.hcl` (5) | No domain: zero resources; the checked-in config; a domain: zone, apex/www DNS-only to Netlify, proxied portal host, Worker route, upstream and secret bindings, strict TLS and no edge challenge, token secret name, Netlify domain, output; staging names; missing account ids flagged |
| `server/infrastructure/sentry/tests/sentry.tftest.hcl` (+2) | DSN origins come from the config (no extras still allows them); a chosen domain adds its origins and keeps the legacy ones |
| Manual (offline) | `terraform plan` of the frontdoor stack with the placeholder fixture, a local backend and dummy tokens: **16 to add, 0 to change, 0 to destroy**, all `create` |
| Manual (operator, MUT-112) | DEPLOYMENT.md §5a's checks per stage (curl of `/health`, `/ready`, both association files and a sign-in through `app.<apex>`; the redirect check at stage redirect) |
| Release-QA | None added: nothing is user-visible while `domain` is null (builds byte-identical, pinned by the snapshot and the guard). The carry-over's `web.bridge`, `portal.carry-over` and `portal.carry-over-fallback` belong to MUT-112/MUT-291 (design §7) |

## MUT-327 — Restore drill and pilot operator runbook (2026-10-20, ADR-157)

| Test | Covers |
|---|---|
| `server/src/scripts/__tests__/restore-drill.test.ts` (8, no database, fake `gcloud`/`cloud-sql-proxy`/`psql` that fail if called) | Usage without `--project`; the dry run prints backup list, create, backup restore, PITR clone, receipt checks and teardown, and calls nothing; every create/clone/patch/restore/set-password/delete targets only a `mutaba3a-pg-drill-<stamp>-b\|p` name; `--only pitr`; teardown refuses `mutaba3a-pg` and non-drill names; a drill name as the source is refused; `--pitr-minutes` outside 1 to 7 days is refused; no alpha/beta-only flag (`--labels`, found on the first production run 2026-10-23); teardown skips a never-created instance and deletes an existing one; MUT-487/523: deploy.env's GCP_ACCOUNT used when the shell sets none, the shell wins, none = machine defaults; TF_STATE_BUCKET from deploy.env, else the checkout's `.terraform-<project>` state; another project's state bucket refused before terraform runs; the old project refused after the cutover, allowed with LEGACY_STACK=1 and for teardown; 2026-10-31: create/restore/clone/patch start with `--async` and are waited for with `--timeout=unlimited`; teardown waits out a running operation before the delete, and waits for the delete; 2026-11-01: the clone is patched in two calls, PITR off first, then `--no-backup` |
| `server/src/scripts/__tests__/profile-rows.test.ts` (7, `MUTABA3A_TEST_DATABASE_URL` + `psql`, two databases built from the migrations) | export: one CSV per table, no `api_keys`/`idempotency_keys`, other profiles excluded, receipt copy lines; restore refuses the same database and a schema mismatch; restore puts back a renamed customer, a deleted expense and receipt, removes a later customer, leaves another profile, memberships and later audit rows, adds `organization.restored`, and a dry run changes nothing; purge-user refuses a shared membership and a reference from someone else's profile, then deletes the user, owned profiles and their rows, terms rows and `user.terms_accepted` everywhere, and nothing else |
| Shellcheck | Both scripts clean |
| Local walk (runbook §9) | Every locally walkable step against the local API and copies of `mutaba3a_dev` |
| Not automatable here | The drill against production backups (AC1), in-place restore, ingress close and reopen, bucket soft-delete restore: Basel's steps |

## MUT-357 — Drawers fit a phone (2026-10-20, TD-070)

| Test | Covers |
|---|---|
| `src/styles/__tests__/drawerFit.test.ts` (2) | `.drawer` in `src/index.css` declares `max-width: 100%`; its only `width` is `var(--drawer-width)`, and no `.drawer` rule (plain, `[dir="rtl"]`, dark) sets another `width` or a `min-width` |
| `qa/specs/portal/direction.spec.ts` (`@portal.direction.drawer-phone-ar`, `-en`) | At 375×812, Change password in Arabic and English: once its spring settles the dialog's box is 0..375 (fills the screen) and `scrollWidth` does not exceed `clientWidth`. Both red on main (Arabic 0..480, English −105..375), green on the branch (preview build) |
| `qa/specs/web/brand.spec.ts` (`@web.brand.layout`) | The payment drawer at 375px now has to fit outright (its `KNOWN_OVERFLOW` entry is gone), English and Arabic, light and dark |
| Re-run, unchanged | `@portal.account.*`, `@portal.your-data.*`, `@web.drawer-motion.*` (incl. `rtl-mirror`): desktop drawers, drag-to-dismiss and the RTL mirror still pass |

## MUT-358 — Billing core (2026-10-21, ADR-162)

| Test | Covers |
|---|---|
| `server/src/billing/__tests__/entitlement.test.ts` (22, pure) | Every rule in order: Malafat first; live, expired, revoked and someone else's grants; Freelancer covers the owner's profiles but not a firm they belong to; Firm covers its organization and the payer's own; trialing = active; past_due = GRACE; ranking ACTIVE > GRACE then FIRM; lapsed paid = READ_ONLY for good; incomplete ignored; trial ACTIVE to day 14, READ_ONLY to day 30, LOCKED from day 30; a payer is never LOCKED (AC2); incomplete_expired isn't paying; running trial beats a lapsed subscription; operator firm and no-trial accounts are READ_ONLY/NONE |
| `server/src/billing/__tests__/gate.test.ts` (15, pure) + `server/src/__tests__/billing-gate-routes.test.ts` (20, memory, gate on) | MUT-361: standing per state; READ_ONLY reads only, LOCKED only the export; every state × list read, expense/income/conversion writes, receipts upload, records export (+ receipt) of a LOCKED profile with nothing deleted; /v1/me, trial prompt, billing and sign-out open; person-level inbox/entries/New profile on the best standing, the feed leaving a LOCKED profile out; profile PATCH on the path's profile; a device session; a Malafat API key never gated; an unmatched route's 404; every organization-independent endpoint classified; `billingStanding` null with the gate off. Plus `users-cli` `billing-uncovered`, `config` BILLING_GATE default and `trialTimelineOf` |
| `src/hosted/components/__tests__/LapseGate.test.tsx` (13) + `src/hosted/__tests__/queryClient.test.ts` (3) | MUT-361 portal: read-only banner (trial lock date, paid lapse, not-yours), no Record/Add income, view-only expense drawer with receipt Download, `?newExpense` refused, gate-off unchanged, GRACE banner, locked screen (no list read, Download → Your data, Subscribe → step, switcher kept, Arabic RTL), a late 402 re-reading /v1/me; mapper tests for SUBSCRIPTION_LAPSED |
| `server/src/__tests__/billing-core.test.ts` (13, memory) | `/v1/me` `billing` per profile through a trial, past_due and a grant (ISO `until`); Malafat-covered firm; `null` in signed-out mode; one `factsFor` read per call; the snapshot carries no billing; admin grant by email (audited on owned profiles only) and on a profile with expiry; 422 two targets / past expiry, 404 unknown, 401 no token; revoke once + idempotent + `active=true` listing; link needs a currency for a new customer, is idempotent and audited; unlinked listing; 409 `CUSTOMER_LINKED_ELSEWHERE` / `USER_HAS_ANOTHER_ACCOUNT`; 422 bad customer id |
| `server/src/repositories/__tests__/store-contract-billing.ts` via `store-memory-billing.test.ts` and `store-prisma-billing.test.ts` (6 each) | `factsFor` (payer on each subscription, grants, trial starts), grant write + audit, revoke once, `activeAt`, one-target + FK refusals, link idempotency/conflicts/currency, unlinked listing, subscription upsert needs a known customer |
| `server/src/repositories/__tests__/migration-mut358.test.ts` (1, scratch DB) | The backfill grants every existing user (FREELANCER) and operator firm (FIRM), none for owned profiles, no trials; the one-target CHECK; schema parity after later migrations |
| `server/src/scripts/__tests__/users-cli.test.ts` (+3) | `billing-grant/grants/revoke` (idempotent), exactly one target, `billing-link`, `billing-unlinked` |
| `server/src/scripts/__tests__/profile-rows.test.ts` (extended) | Export leaves out `entitlement_grants` / `billing_subscriptions`; a grant made after the backup survives a restore |
| Release-QA | None: no user-visible flow. MUT-361/362 carry the portal billing scenarios |

## MUT-373 — Co-owners (2026-10-21, ADR-163)

| Layer | Where | Covers |
|---|---|---|
| Unit (server) | `server/src/__tests__/owns-profile.test.ts` | R1 truth table: creator, co-owner, firm/Malafat/personal OWNER-role members never own, no membership |
| Route (server) | `server/src/__tests__/routes-profile-owners.test.ts` | grant role OWNER (refusals, limit, D7), co-owner rights (PATCH, CO_OWNED, income, re-date own vs other's, firm request, firm enable keeps OWNER), firm member never owned (OV2), leave/remove/creator/NOT_CREATOR/404/idempotent replay, terms audit |
| Store contract | `store-contract-co-owners.ts` (memory + Prisma) | grantOwner incl. concurrent limit (Prisma), listOwnersOf, updateOwned co-owner vs firm member, CO_OWNED, removeOwner + audit, setFirm keeps OWNER, role conflict |
| Scripts | `pre-roll.test.ts`, `profile-rows.test.ts`, `users-cli.test.ts` | stray membership found, operator co-owner not; purge refuses a creator with co-owners; `--role owner` + partner note |
| Portal unit | `profileRules.test.ts`, `profileApiErrors.test.ts`, `useProfileKind.test.ts`, `malafatSuggestions.test.ts` | shared cue, actions, cap hint, created-by, error maps, ListFormat en/ar, requested-by line, OV9 |
| Portal component | `ProfileOwnersSection.test.tsx` | order, remove/leave confirms, network retry same key, 404 done, footer steps aside, type card lock, mailto, cue + cap hint, lost-access banner |
| Route (server, review) | `routes-profile-owners.test.ts` | USER_DISABLED (D2), operator revoke audits the role, Owed re-date own vs partner's + `capturedByUserId` (D1), NOT_OWNER for firm staff, refusals keep memberships and write no audit, `firmRequestedBy` name null after the requester leaves |
| Store contract (review) | `store-contract-co-owners.ts` | grant audit in the transaction and once on confirm, none on refusal; staff never removed or promoted; firm off keeps roles; retype vs grant race (Prisma) |
| Scripts (review) | `pre-roll.test.ts` | BOOKKEEPER rows pass; built-in personal profile strays; confirm clears a flagged row |
| Portal (review) | `ProfileOwnersSection.test.tsx`, `endSession.test.ts`, `RedateDrawer.test.tsx`, `incomeAffordances.test.ts` | focus to next Remove (fails on the old code), cancel, NOT_CREATOR, close while pending, leave errors/404/not-open, lost-access dismiss/deep link/sign-out reset, partner's Owed entry not re-datable |
| Release-QA | `portal.profiles.co-owner-write|remove|leave|removed|full-rights` | recorded flows |

## MUT-1098 — Co-owner invites, server (2026-12-03, ADR-387) — written, not yet run

| Layer | Where | Covers |
|---|---|---|
| Unit (server) | `server/src/__tests__/co-owner-invites.test.ts` | refusal matrix (AC1–AC3); seats at cap − 1, cap, cap + 1 with 0/1/2 pending; expired, declined, cancelled hold no seat; listed states; unusable reasons; URL; audit rows |
| Store contract | `store-contract-owner-invites.ts` (memory + Prisma; concurrent on Prisma) | lifecycle (invite, accept, decline, cancel, dismiss), expired re-invite, wrong address, accept after cancel/decline/expiry → reason, owner grant counts held seats, accountant grant ends, closure cancels, signup; races: two invites at the last seat, one invite accepted twice, two accepts on an over-subscribed table, invite vs operator grant |
| Route (server) | `server/src/__tests__/routes-owner-invites.test.ts` | OWNER_INVITES off → 404 on all six; NOT_CREATOR / NOT_OWNER / 404; refusals; 429; Idempotency replay; mails in ar/en/he, only to the invitee, accepted note to the main owner; check states; mismatch; decline signed out; signup (trial, terms, ACCOUNT_EXISTS); `/v1/me` ownerInvites for owner and co-owner; closure cancels |
| Existing (updated) | `route-security`, `no-self-registration`, `billing-gate-routes`, `well-known-routes`, `smoke`, mail template tests, purge catalog | the new routes classified, AASA path, the two mails |

## API error reports to Sentry (MUT-148, added 2026-10-22)

| Layer | File | Covers |
|---|---|---|
| Contract (root, contracts-ci) | `scripts/__tests__/sentry-server-scrub.test.ts` | embedded rules equal `sentry-rules.json` field by field; every surface's fixtures exact; AC4 body/cookie/Authorization/API key gone; ignored errors per surface; SDK-shaped breadcrumbs; input not mutated |
| Boundary (root) | `scripts/__tests__/sentry-local-boundary.test.ts` | nothing reachable from `createLocalApp.ts` or `app-shell.ts` imports `@sentry/` or `sentry-node.ts`; walker sanity |
| Unit (server) | `sentry-reporter.test.ts` | no DSN = no-op; event tags/release/environment/server_name; scrubber runs; AbortError dropped; integration list; script reporter EU check; `shutdownAndFlush` order and failed disconnect; `runScript` crash/success |
| Route (server) | `error-reporting.test.ts` | unknown error and ApiError ≥ 500 reported with request id and route template; 4xx and unparseable body never; createApp wiring; `/health` errorReporting |
| Config / smoke | `config.test.ts`, `smoke.test.ts` | EU DSN only, SENTRY_ENVIRONMENT default; `--expect-error-reporting` pass/fail |
| Deploy | `release-guard.test.ts` | `guard_sentry_release` refuse/allow/fail-closed/skip; deploy.sh wiring (smoke flag, script DSN) |
| Terraform | `tests/sentry_dsn.tftest.hcl` | off by default; on mounts the secret from remote state; US DSN refused |
| UI / Release-QA | `PrivacyPolicyPage.test.tsx`, `web.legal.privacy-error-reports` | Error reports section en + ar, server-only wording |
| Manual | `npm run sentry:smoke` (DEPLOYMENT.md §1.5 step 8) | one real event lands in `mutaba3a-api` |

### MUT-388 — the Gulf currencies go (2026-10-22)

| Test | Covers |
|---|---|
| `money.test.ts` | the four codes and exponents; AED…OMR unsupported; `parseMoney` refuses a removed code instead of rescaling |
| `fx-rates.test.ts`, `routes-fx-rates.test.ts` | 4 × 4 grid through USD; only JOD pairs derived; `?base=JOD` 3 derived; `?base=AED` 422; peg fixture parity |
| `income-routes`, `routes-expenses`, `routes-conversions`, `routes-profiles`, `import/plan.test.ts` | a Gulf write, leg, profile currency or import row → 422 / `UNSUPPORTED_CURRENCY`; JOD 3-decimal expense |
| `routes-expenses.test.ts` › MUT-388 | a stored BHD expense reads back as 12.345 (single and list); PATCH amount → 422 `AMOUNT_INVALID`, row unchanged; moving it to JOD with its amount → 200 |
| `inbox-filing.test.ts` › MUT-388 | an AED inbox entry: filing as expense, received or owed → 422 `UNSUPPORTED_CURRENCY`, entry kept |
| `store-contract-expenses.ts` › MUT-280 | a row in a removed currency still round-trips untouched (VarChar(3)) |
| `src/scripts/__tests__/currency-rows.test.ts` (test:db, macOS `/bin/bash`) | count ignores soft-deleted rows, lists table, column, code and owner (`user:` for the inbox), exits 3; dry run previews and changes nothing; a referenced matter stops the run with blockers listed; soft-delete keeps a receipt valid; inbox cleared by `--user-id`; others untouched; bad or unknown id refused |
| Portal unit tests | pickers offer exactly USD, ILS, EUR, JOD; Gulf filters dropped; per-line derived flag with JOD + EUR |
| Release-QA | `portal.income.currency-jod`, `portal.expense-groups.currencies-converted` |

### MUT-389 — file a To-review receipt onto an existing expense; the library behind RECEIPTS_LIBRARY (2026-10-22)

| Test | Covers |
|---|---|
| `store-contract-receipts.ts` › fileOntoExpense (memory + Prisma) | filed onto the expense, version + 1, no expense created, nothing approved; a sent suggestion replaces the stored one; already filed (another expense or this one); unfinished upload; deleted, other-profile receipt; deleted, other-profile or missing expense; 10 READY refuse, a pending upload doesn't count; an earlier approval survives a re-file |
| `store-prisma-receipt-file-lock.test.ts` (test:db) | forced overlap under the expense row lock: a rival 10th receipt → `too_many_receipts`; an expense delete → `expense_not_found`. Both fail ("never waited") without the lock |
| `routes-receipts.test.ts` › POST /v1/receipts/{id}/file | AC1–AC4: 200 with `expense.receipts`, replay identical, 409 with `details.expenseId`, 404s, strict body 422, `ATTACHMENT_NOT_READY`, `TOO_MANY_RECEIPTS` equal to the MUT-44 answer, one `expense_receipt.filed` audit with `mode: 'existing'` and no `expense.created`, edit rate unchanged; 503 with no bucket; 404 for the whole library while `RECEIPTS_LIBRARY` is off |
| `routes-expenses.test.ts` | with the library off, deleting an expense takes its receipts and files (pre-MUT-255) |
| `config.test.ts` | `RECEIPTS_LIBRARY` off unless exactly `"true"`; `"false"` off; `1`/`yes`/`TRUE`/empty refused |
| `route-security`, `writability-routes`, `store-guard` | the new route is session-only and in the expenses domain (store-guard walks every `expenseReceipts` method) |
| Terraform `tests/receipts_library.tftest.hcl` | off by default with no `RECEIPTS_LIBRARY` env; on sets it to `"true"` exactly once |
| qa-reconcile additions (2026-10-22) | `store-contract-receipts.ts`: re-file keeps the earlier reading (D1, red before the fix); filed-onto receipt unlinked by delete; library receipts removed with the flag off; re-approval replaces an approval; concurrent file/file and file/approve (Prisma). `store-prisma-receipt-file-lock.test.ts`: filing commits before a waiting delete → unlinked; probe tied to the holder via `pg_blocking_pids`. `routes-receipts.test.ts`: 404 `details.reason`; flag-off covers all 11 library routes with real ids and `/openapi.json` |

## MUT-390 — GET /v1/entries by money date (2026-10-22, ADR-168)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `server/src/entries/__tests__/merge.test.ts` (changed) | Unit | +8 | money-date order by day, logged instant, id (future day on top); the cursor carries the day; `isBeforeMoneyDateCursor` at each tie level; `moneyDateOf` per kind; cursor codec round-trips, the default cursor unchanged, the other order's cursor and malformed ones 422 `cursor` |
| `server/src/repositories/__tests__/store-contract-entries.ts` (changed; memory + Postgres) | Contract | +4, +1 assertion | limit-2 walk across two profiles and four kinds equals the full list; `occurredFrom`/`occurredBefore` and `loggedSince`+`occurredBefore` walked with cursors; an edited-older expense shows again later (D3); exclusions hold under the money-date order |
| `server/src/__tests__/routes-entries.test.ts` (changed) | Route (memory store) | +7 | every kind by money day with a future expense on top, paged once each; profile narrowing; the filters; `loggedSince` with an offset; each refused combination 422 naming its field; bad order/day/instant 422; each order pages only with its own cursor |
| `server/src/repositories/__tests__/store-prisma-entries-plan.test.ts` (changed; test:db) | Query plan | +5 | each kind's money-date query uses its new index (first page, past a cursor, from a day, all bounds together in `Index Cond`); `loggedSince`+`occurredBefore` stays a `createdAt >=` range |
| `server/src/repositories/__tests__/store-prisma-entries-fanout.test.ts` (changed) | Unit (fake Prisma) | +1 | at most 4 queries in flight under both orders |
| review fixes (/qa-reconcile, 2026-10-22) | Unit + route + contract | +7 | the default order's malformed-cursor error is byte-identical to `pagination.ts`; a cursor instant past ±8.64e15 is 422; each store refuses the other order's cursor; `loggedSince` older than 31 days is 422 (31 accepted); offsets read as the instant they name; `loggedSince` alone filters and pages; the day filters apply to every kind by its own money date (memory + Postgres) |

## MUT-392 — future-dated Owed income and expenses (2026-10-22, ADR-169)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `server/src/income/__tests__/compose.test.ts` (changed) | Unit | +9 | `incomeMoneyDate` per kind at today, +1, the ceiling and one past it, the floor; `redateTo` by kind in the org's day; `dueDateAfterRedate` keeps or moves |
| `server/src/__tests__/income-routes.test.ts` (changed) | Route | +1 (split) | Received tomorrow 422 bound future; Owed +30 saves with EOM_15 due date; Owed ceiling day 201, day after 422 |
| `server/src/__tests__/income-redate.test.ts` (changed) | Route | +5 | Owed moves ahead and keeps a due date still after it; past the due date it moves (audit `dueFrom`/`dueTo`); no due change recorded otherwise; past the ceiling 422; unknown id with a future date 404, malformed 422 |
| `server/src/__tests__/inbox-filing.test.ts` (changed) | Route | +2 | filing a future entry as Owed works; as Received 422 bound future; an expense past the ceiling 422 like a direct create |
| `server/src/__tests__/routes-expenses.test.ts` (changed) | Route | +1 | create and PATCH refuse past the ceiling, accept the ceiling day |
| `server/src/repositories/__tests__/store-contract-capture.ts` (changed; memory + Postgres) | Contract | +1 | `redateAdjustment` with a dueDate moves both in one write |
| `server/src/summaries/__tests__/compute.test.ts` (changed) | Unit | +3 | a future Owed is out of buckets and project totals until its day, then by its due date; `countsOn` boundary |
| `src/hosted/components/__tests__/{incomeForm,incomeApiErrors,expenseApiErrors}.test.ts`, `format/__tests__/format.test.tsx` (changed) | Unit | +6 | the form rule by kind; future bound → "too far ahead" for Owed and expenses, "later than today" for Received/payments; ceiling and EOM_15 helpers |
| `src/hosted/components/__tests__/{RedateDrawer,IncomeCaptureDrawer,ExpenseDrawer}.test.tsx` (changed) | Component | +7 | date `max` per kind; due note moves; ceiling refused before a request; Received tomorrow refused; an expense date past the max reaches the server (noValidate) |
| `qa/specs/portal/{income,expenses}.spec.ts` | Release-QA | +3, 1 changed | `add-owed-future`, `redate-owed-future`, `redate-no-future` (payment), `date-too-far`; 30/30 income + expenses pass |
| `server/src/summaries/__tests__/compute.test.ts` (review) | Unit | 1 replaced, +1 | an Owed counts on its own day; an INSTALLMENT and a RETAINER_CHARGE posted ahead still count (bucketize and projectFigures); a future Owed with a payment, a credit or settled counts at once in posted, paid, credited and the buckets (D2) |
| `server/src/__tests__/income-redate.test.ts` (review) | Route | +6 | a settled Owed moves past today and keeps its payment; a part-paid Owed moved ahead still counts what is left; a future Owed is never PENDING, settles before its day and counts from that payment (D2); dueDate before occurredOn / past the ceiling 422; summaries: no row or block until its day, then it joins; audit test asserts its row |
| `server/src/__tests__/inbox-{routes,filing}.test.ts`, `inbox/__tests__/compose.test.ts` (review) | Route + unit | +3 | capture refuses past the lenient ceiling (UTC tomorrow + 3660), accepts the ceiling day; file-as-Owed refuses a dueDate before the entry date |
| `src/hosted/data/__tests__/incomeAffordances.test.ts`, `components/__tests__/{RedateDrawer,incomeApiErrors}.test.*` (review) | Unit + component | +1 | a part-paid Owed moves ahead in the re-date drawer (no cap at today, D2); `kind` required in the error mappers |

## MUT-387 — The Malafat OAuth client identity moves to mtb3a.com (2026-10-22, ADR-155 amendment)

| File | Kind | Tests | What it proves |
|---|---|---|---|
| `scripts/__tests__/no-hardcoded-hosts.test.ts` (changed) | Unit (node, repo scan) | +2, −1 | `RETIRED_HOSTS` (`mutaba3a.app`) appears in no code, test, script, Terraform or CI file, own-value files included (red on the old tree: 6 hits). The rehearsal that could not fail is deleted. Tripwire: `config/hosts.json` production domain equals `CIMD_CLIENT_ID`'s host, so a domain move must decide the identity's fate (review fix). One shared `findings(patternsFor)` scan |
| `scripts/__tests__/vite-config.test.ts` (changed) | Unit (node) | +4 | No `_redirects` rule at stages proxy/live/redirect covers `CIMD_CLIENT_ID`'s path, with the identity host as apex or as the legacy landing after a move; no forced `netlify.toml` rule covers it. A planted `/.well-known/*` legacy path fails it. The matcher reads a `from` as a site path or a full URL, `*` as a splat and `:name` as one segment; planted shapes (`/*`, an apex `/*` 301, `/.well-known/:file`) match and unrelated ones do not (review fix, red first) |
| `src/services/oauth/__tests__/cimd-document.test.ts` (changed) | Unit | +1 | `client_uri` and `logo_uri` share the `client_id` origin. The existing byte-equality case pins the fixed literal. |
| `scripts/__tests__/oauth-client-live.test.ts` (new) | Unit (node, fake fetch + clock) | 11 | The live check accepts the published document (charset and whitespace tolerated). It refuses a 3xx with its location, a non-200, a non-JSON content type, a non-JSON body, a mismatched `client_id`, and a stale copy. It waits through network errors until the deadline and checks once at 0 |
| `scripts/__tests__/check-bundles.test.ts` (changed) | Unit (node) | +3 | `originsNeedingReview` drops an origin only in its scoped file. `FILE_SCOPED_ORIGINS` scopes the identity origin to `.well-known/oauth-client.json`, which `public/` ships. `bundle-origins.json` does not list it bundle-wide |
| `src/services/oauth/__tests__/oauth-client.test.ts` (changed) | Unit | 0 | `CONFIG.clientId` is `CIMD_CLIENT_ID` (was a stale literal without `.json`) |

Run: `npx vitest run scripts/__tests__/no-hardcoded-hosts.test.ts scripts/__tests__/vite-config.test.ts src/services/oauth`; `npm run test:bundles` for the allowlist. **Not testable locally:** the live fetch. After `make release web`, run `curl -s https://mtb3a.com/.well-known/oauth-client.json | jq -r .client_id`.

## MUT-408 — portal Add income saves after a kind switch with More details open (2026-10-22)

| Test | Covers |
|---|---|
| `src/hosted/components/__tests__/IncomeCaptureDrawer.test.tsx` › MUT-408 (3) | Owed → More details → Received → Save posts Received with `method: CASH` and no Owed fields; Owed (what for + due date) → Received (Bank) → Owed posts the title and due date; Received (Bank) → Owed → Received posts `method: BANK`. Red before the keyed Due date / Method groups (`dueDate` or `method` dropped by the Controller rename) |
| Release-QA `@portal.income.switch-kind` | Receivables → + Add income (Owed) → 500, Client 1, More details → Received, Bank transfer → Save: drawer closes, "Saved · ₪500.00 received from Client 1", POST body `{kind received, 500.00, ILS, today, C1, BANK}` |

## MUT-362 — Self-service billing (2026-10-22, ADR-170)

| Layer | Where | Covers |
|---|---|---|
| Unit (server) | `server/src/billing/__tests__/checkout.test.ts` | every refusal in order (live statuses, unpaid D6, paused, no owned profile, Malafat, no-expiry grant D5, expiring grant allowed, consumer countries AC2, prices, malformed country); params (ILS/USD, three tax-ID variants, custom field optional/required, return URLs, `expires_at`, metadata), copy limits, `catalogFrom`, the shipped country file, `consumerCountryCheck`, return paths |
| Adapter (server) | `server/src/billing/stripe/__tests__/checkout-gateway.test.ts` | real SDK over a fake fetch: customer lookup order and idempotency key, Checkout and portal bodies, no-URL session, `resource_missing` not transient, one retry with the same idempotency key, price lookup + 10-minute cache (failures not cached), non-recurring prices skipped, tax-ID count |
| Route (server) | `server/src/__tests__/billing-routes.test.ts` | GET shapes (trial, subscription, unconfigured, Stripe failing on prices); POST checkout (customer made with the person's id and audited, linked customer reused, 409 reasons, 422 country/return path/body, 503 prices/not configured, 502, `BILLING_ACCOUNT_NEEDS_HELP` warn, 10/min); POST portal (redirect + audit, `NO_BILLING_ACCOUNT`, deleted customer, 502); admin `countryCheck` |
| Store contract | `store-contract-billing.ts` (memory + Prisma) | `summaryOf`: trial start, linked account, subscriptions latest first; never an unlinked or another person's account |
| Sync / CLI / security | `sync.test.ts`, `users-cli.test.ts`, `route-security.test.ts` | a Checkout-made subscription on our customer links and covers; `billing-status` CHECK line; the three routes session-only and refused to API keys |
| Portal unit | `data/__tests__/billingView.test.ts`, `countries.test.ts`, `filters.test.ts` | every panel and action, open soon, DR3 list, checkout route, currency, computed saving, days left; country order and the Palestine name; the `billing`/`step`/`checkout` URL keys |
| Portal component | `components/__tests__/BillingDrawer.test.tsx` | menu → URL, status first with focus, both prices, open soon, covered by grant, load error + retry, Arabic; Subscribe step (no default country, ILS, saving label, POST body, redirect), contact us vs business, Palestine + back, session failure keeps choices; return confirming → subscribed, cancelled; Manage billing, ending, unpaid, deleted customer |
| Release-QA | `portal.billing.open-soon` (stubbed); `portal-live.billing.subscribe`, `subscribe-usd`, `business-only`, `manage`, `manage-ended`, `rtl-375` (Stripe sandbox, D8 B) | all seven pass 2026-10-23 (the six live ones in one recorded run at ad1d5d97); Checkout pays through the API behind Stripe's hCaptcha (TD-201) |
| Mirror (server) | `server/src/billing/stripe/__tests__/mirror.test.ts` | a Customer Portal cancel (`cancel_at` on or before the period end) reads as ending; past the period it renews; none is not ending |

### MUT-362 — the /qa-reconcile review fixes (2026-10-23)

| Layer | Where | Covers |
|---|---|---|
| Unit (server) | `checkout.test.ts` | `currentSubscription` (live first, stale live rows never shown); stale rows don't refuse, unpaid always does; `trial_end` carried at ≥ 48 h only; `adaptive_pricing` off |
| Adapter (server) | `checkout-gateway.test.ts` | Stripe's own subscriptions; expiring open Checkouts; sellable prices only (tier, VAT-exclusive, interval count 1); failure cache and one call in flight; idempotency key follows email and name; tax IDs + invoice tax number; writing it |
| Route (server) | `billing-routes.test.ts` | live subscription over a later cancelled one (proven red on the old route); `coveredProfileIds` for a creator and a co-owner; Stripe's live subscription refuses; a second Checkout expires the first; trial carried; Malafat refusal before Stripe; stale row; permanent errors → NEEDS_HELP at error level; non-customer `resource_missing`; best-effort audit; cross-site 403 on both POSTs; portal shares the limit; the IL/JO tax number clears D9 |
| Sync (server) | `sync.test.ts` | the Checkout tax number is copied to the customer's invoices; a failed copy is an error |
| Portal | `billingView.test.ts`, `billingQueries.test.ts`, `BillingDrawer.test.tsx`, `Button.test.tsx` | pending panel; paid-entitlement manage; `isConfirmed`; `firstChargeOf`; return paths and the Stripe-only redirect; focus and one live region per phase; slow hides Subscribe and stops at 30 s (fake timers); portal return stops at 30 s; DR6 note under Manage billing; failures under their button; refusal copy and refresh; co-owner note; step Back replaces history; busy button keeps label and focus |

## MUT-150 — landing error reports (2026-10-24, ADR-091 am.12)
- Unit: `src/pages/landing/observability/__tests__/landingErrorReporting.test.ts` (no DSN, non-website routes never start, load only after load + idle, queue cap and order, rejections, "Script error." ignored, boundary hold and direct, no forwarding after handover, path guard drops held errors, chunk failure silent, start once); `landingSentry.test.ts` (real SDK + recording transport: surface, route template, locale, release, no user, path-only URL, component stack, scrubbed form values, path guard at send, cap of 5, ignored errors don't count); `LandingCrashScreen.test.tsx` (Arabic default, English, reload, reports once); `marketingPath.test.ts` (`landingRoute`); `afterLoadIdle.test.ts`.
- Build and guards: `vite-config.test.ts` (no DSN → off, no chunk, no plugin; DSN → on + named chunk + dev pre-bundle; desktop always off; EU host only; release from `COMMIT_REF`; environment from `CONTEXT`; production without token fails; precache ignores; portal cases unchanged); `check-bundles.test.ts` (landing chunk names, SDK outside them fails, precached Sentry fails, origins scoped to the chunks). Real builds: with a QA DSN `check-bundles --dist dist-web` passes; without one dist-web has no Sentry file.
- Privacy: `PrivacyPolicyPage.test.tsx` (website sentences en/ar; "fails to load" absent).
- Release-QA: `web.error-reports.{landing-crash-reported, landing-crash-reported-ar, download-and-terms-covered, app-routes-silent, landing-crash-screen}` and `web.legal.privacy-error-reports`, all passing 2026-10-24.
- Manual: the Netlify production build (upload + guard with the real DSN) and the live console smoke, in `server/DEPLOYMENT.md` §1.5 step 9.

## MUT-149 — portal crash reports (2026-10-23, ADR-091 am.11)
- Unit: `src/lib/observability/__tests__/browserSentry.test.ts` (contract options, `dataCollection`, scrub on send and breadcrumb, lazy tags, drop hook); `src/hosted/observability/__tests__/errorReporting.test.ts` (no DSN, local never loads, remote loads once, queue cap and order, signed-out discard, SDK owns window errors after load, stop and restart, chunk failure swallowed); `portalSentry.test.ts` (the real SDK with a recording transport: ApiError via window dropped, via boundary kept with `request_id`, user id only, locale at send time, route template, setup token never sent, nothing after stop); `crashScreens.test.tsx` (inline card with the nav, frame crash full page, reported once, focus, Tab, ar/en); `LastResortBoundary.test.tsx`; `endSession.test.ts` (user cleared).
- Build and guards: `scripts/__tests__/vite-config.test.ts` (DSN only on the org host, release and environment, hosted-only defines, maps only with DSN + token); `check-bundles.test.ts` (markers, entry graph, fixtures and tokens, `.map`, DSN origin); `hosted-lint.test.ts` (SDK only in `portalSentry.ts`, shared module imports only the contract and scrubber). `npm run test:bundles` with a DSN passes; a build without one emits no Sentry chunk (checked 2026-10-23).
- Server: `portal.test.ts` (CSP pins with the ingest host, `.map` 404 even when the file exists).
- Privacy: `PrivacyPolicyPage.test.tsx` (portal sentence en/ar; phone and PostHog sentences kept).
- Release-QA: `portal.error-reports.{crash-reported, crash-reported-ar, handled-api-error-not-reported, signed-out-silent, crash-screen}` and `web.legal.privacy-error-reports`, all passing 2026-10-23.
- Manual: deploy.sh's DSN-without-token stop and the Makefile's Keychain fallback (no shell harness; `make -n release-server` shows the token never printed). The first release's console smoke is in `docs/operations/before-release.md`.

## MUT-359 — transactional mail through Resend (2026-10-23, ADR-174)

| Layer | Where | Covers |
|---|---|---|
| Unit (server) | `server/src/email/__tests__/templates.test.ts` | every template in en and ar; RTL/LTR html; no image, style, script or foreign link; links in text and in `<bdi dir="ltr">`; no amount, currency or date; escaping; non-http link refused; first-set vs changed wording; Arabic hour agreement |
| Unit (server) | `svix.test.ts` | Svix's published vector; wrong secret, body, id, timestamp; ±5 min; rotation lists; other versions; missing headers; malformed secret |
| Adapter (server) | `resend-transport.test.ts` | exact body keys (no tracking, tags or headers), reply_to optional, headers incl. Idempotency-Key; 429/4xx/5xx mapping; timeout; network; 2xx without id |
| Unit (server) | `mailer.test.ts`, `password-notice.test.ts` | each template × language through the memory outbox; duplicate key; suppression spends no cap; unowned domain and non-plain addresses refused; the 501st mail capped with an error log and a day later allowed; security reserve; per-recipient cap (warn); provider failure logged and retryable; 429 logged apart; noop warns once; caller bug throws; the notice never throws |
| Store contract | `store-contract-email.ts` (memory + Prisma) | suppression first-wins; claim/duplicate; FAILED and stale PENDING re-claimed; global and recipient caps; FAILED not counted; concurrent claims → one; prune |
| Route (server) | `routes-email-webhook.test.ts` | signed hard bounce suppresses (normalized) and the mailer then refuses; complaint; transient, other events and other domains ignored; unsigned, mis-signed and replayed → 401, nothing written; redelivery; non-event body; 503 unconfigured; failed-signature rate limit; published as public |
| Route (server) | `routes-password-notice.test.ts`, `dev-outbox.test.ts` | redeem (first, Arabic), reset link and `POST /v1/me/password` each mail one notice; a failing provider changes neither answer; no mailer = unchanged behaviour; outbox admin-only, filtered, unpublished, absent without memory |
| Config / scripts | `config.test.ts`, `email-check.test.ts`, `release-guard.test.ts` | defaults and every refusal; DNS and API modes of email:check (stubbed); `guard_mailer_release` paths and deploy.sh wiring |
| Pins | `no-self-registration.test.ts`, `route-security.test.ts` | the public operations now include `POST /v1/email/resend/webhook` |
| Terraform | `terraform/tests/email.tftest.hcl`, `frontdoor/tests/frontdoor.tftest.hcl` | noop default mounts nothing; resend mounts secrets, sender from hosts, reply-to, cap, alerts; resend without a domain or cap fails; `log` not offered; DNS records only with a DKIM value, DNS only, rua optional, region moves the MX |
| Release-QA | none: server-only, no user-visible flow (`server/src/**` is outside every app's watch). MUT-368's `signup.*`/`recover.*` specs will read `GET /admin/v1/dev-outbox` | — |
| Live (deferred) | DEPLOYMENT.md §6f step 8 | a real mail reaches Gmail and Outlook inboxes in both languages: at Basel's end-of-run go-live |

## MUT-366 — signup and recovery routes (2026-10-23, ADR-176)

| Layer | Where | Covers |
|---|---|---|
| Unit (server) | `server/src/auth/__tests__/self-service.test.ts` | the policy numbers; `signupLinkState` (held address → used; used/superseded/expired order); `recoveryPurposeOf` (disabled, RESET, never-set SETUP, locked RESET); `signupAccountOutcome`; display-name default; the floor waits and reports overshoot |
| Unit (server) | `turnstile.test.ts`, `rate-limit.test.ts` | test secrets answered locally (pass/fail/spent, no fetch); siteverify body (secret, response, remoteip, idempotency key), timeout signal; fails closed on success:false, other action, non-200, bad JSON, network error, timeout, empty token; hour and day windows and pruning |
| Store contract | `store-contract-signup.ts` (memory + Prisma) | issue binds to the address and supersedes; duplicate digest; redeem creates one user + personal profile + membership + trial + verified address + terms + audit; no-trial variant; refusals write nothing (second use, expiry instant, cancelled, unknown, person link, operator create meanwhile); concurrent redeems of one link and of two links → one account; a later link can't make a second; mailed person link verifies, operator link doesn't; prune only stale unredeemed SIGNUP links |
| Migration | `migration-mut366.test.ts` (test:db) | applies in one transaction (enum value + CHECKs), keeps existing links, refuses each bad shape, matches the schema |
| Route (server) | `routes-self-service.test.ts` | A1 new/existing/suppressed: same status, body, ≥ floor, outbox differs; A2 check + redeem creates exactly one account with trial, terms and audit, no session, no notice, sign-in works, second use 410 used; 422 without currency; stale terms 409 before creating; concurrent redeems and superseded link; operator create meanwhile → 410 used; disabled address no mail; A3 recovery changes nothing until used, then revokes sessions, clears the lockout, verifies the address, notice sent; never-set account gets SETUP; disabled/unknown/suppressed same answer and no mail; A4 missing (422) / empty / failed check (403) sends nothing; IP 429 shared; address 429 with or without an account, not spent by a failed check; day limit; A5 switch off 404 and recovery works; cross-site 403; malformed 422 at once; failing provider still 202 |
| Config | `config.test.ts` | floor defaults and bounds; test secret default outside production; production refuses a test secret and a missing one with mail on |
| Pins | `no-self-registration.test.ts`, `route-security.test.ts`, `store-guard.test.ts`, `routes-m*.test.ts` | the two public operations as reviewed exceptions; signup 404 while off; the new store methods operator-only; API 1.55.0-mut366 |
| Terraform | `terraform/tests/email.tftest.hcl` | Turnstile secret and grant exist empty; `SELF_SIGNUP_ENABLED=false` by default; mounted with resend; signup on needs resend |
| Code review fixes | `routes-self-service.test.ts` "code review fixes", `store-contract-signup.ts`, `turnstile.test.ts`, `config.test.ts` | #1 the Turnstile key is never the client's `X-Request-Id`; #2 recovery leaves the operator link valid, redeeming one supersedes the other (store: mailed cancels mailed only, operator cancels all); #3 a 600 ms provider doesn't hold the answer past the floor; #4 a store failure on either branch answers 202 after the floor; #5 no or empty action fails; #6 staging with resend needs a secret |
| Local snapshot | `src/hosted/local/__tests__/{format-fingerprint,migrations}.test.ts` | `people.emailVerifiedAt` in the fingerprint (fixture verifies an address through a mailed link); 3 → 4 adds it as null |
| Release-QA | none: server-only. MUT-368's `signup.*`/`recover.*` portal specs drive these routes through `GET /admin/v1/dev-outbox` | — |
## MUT-340 — receivedCount on Received captures (2026-10-23, ADR-176)
- Route: `src/__tests__/income-routes.test.ts`: counts 1, 2, 3; an undone capture drops out; Owed has no count; an Idempotency-Key replay answers the stored count; Malafat's own payments count; the entries feed never carries it.
- Store contract (memory and Postgres): `src/repositories/__tests__/store-contract-capture.ts`: count after each capture, after an undo, per organization; four parallel captures get four different counts (proved on Postgres on a scratch database).
- OpenAPI: `npm run openapi:check` with `IncomeCaptureResponse`.
- Release-QA: the phone's `ios.capture.milestone-*` flows (mutaba3a-flutter) cover it end to end.

## MUT-339 — logging streak and capturedAt (2026-10-23, ADR-177)
- Unit: `src/expenses/__tests__/streak.test.ts`: runs and gaps, alive through yesterday, previous (3+ days, within 7), DST midnight, the 48 h clamp.
- Route: `src/__tests__/streak-routes.test.ts`: any entry counts (S1); deleted and undone don't; the 23:50-offline case counts on its day (S4); an old capturedAt is clamped; 409 NOT_PERSONAL on business and firm; no API key.
- Store contract (memory and Postgres): `store-contract-entries.ts` loggedDays: zone shift, live rows only, conversions out, the since bound, Owed counted.
- Inventories: `route-security`, `writability-routes`, `routes-expenses`.
- Release-QA: the phone's `ios.capture.streak-*` flows (mutaba3a-flutter).

## MUT-367 — business-email screen and the signup review queue (2026-10-23, ADR-178)

| Layer | Where | Covers |
|---|---|---|
| Unit (server) | `email/domains/__tests__/lists.test.ts` | each list parses, is sorted, has no duplicates and names source/commit/fetched/licence; no domain on two lists; gmail/outlook/mailinator/privaterelay pinned; a bad line throws; parent matching on a label boundary |
| Unit (server) | `email/domains/__tests__/screen.test.ts` | the business rule (MX + apex or www + ≥ 90 days, exactly 90); `rdap-age-12d`; no-mail only on null MX or none+none, A-record fallback; DNS failure never refuses; every reason once; the screen's fixture outcomes (disposable incl. subdomain, no-mail, business, webmail, young, relay, timeout, unlisted); lists never reach the checker; a throwing checker means review; cache 24 h / 10 min / size bound |
| Unit (server) | `email/domains/__tests__/dns-checker.test.ts` | fake resolver + fetch: MX/apex/www/RDAP date, RDAP straight to the registry with `redirect: 'error'`; null MX; ENODATA = none; SERVFAIL/REFUSED/ECONNREFUSED/ETIMEOUT = unknown; unsupported TLD, registry 503, no date; the budget stops everything and cancels the resolver; the bootstrap is read once |
| Unit (server) | `scripts/__tests__/email-domains-update.test.ts` | the same commit gives the same bytes; sorted, de-duplicated, lower-cased, webmail/relay excluded, header names the commit; a branch name or no commit is refused; fetches the pinned URL and writes |
| Unit (server) | `auth/__tests__/self-service.test.ts` | `signupAccountOutcome` BUSINESS → ACTIVE + trial; WEBMAIL/UNVERIFIED → PENDING_REVIEW, no trial, review; unclassified link → review; `recoveryPurposeOf` PENDING_REVIEW → RESET |
| Unit (server) | `email/__tests__/review-digest.test.ts` | idle with nothing waiting; one per UTC hour (same-hour duplicate, next hour counts both); outside the per-recipient cap; no operator address = idle; the sweep timer offsets |
| Store contract | `store-contract-signup-reviews.ts` (memory + Prisma) | the pending redeem writes its review; the list is oldest first with the person, and pages; approve opens, starts the trial and audits, then `already_decided`; not_found; decline after a used recovery link deletes user, profile, every link and the SIGNUP rows, keeps the review without a person, and the address can sign up again; a grant makes it `not_empty` with nothing deleted; concurrent approve and decline decide once; digest facts and `markNotified` |
| Store contract | `store-contract-signup.ts` | the token round-trips `domainClass` / `domainReasons` |
| Migration | `migration-mut367.test.ts` (test:db) | the two migrations are consecutive and each applies in one transaction; an old SIGNUP link keeps a null verdict; CHECKs refuse a person link with a verdict, a decision without its time, and an open review without a person; one review per user; matches the schema |
| Route (server) | `routes-signup-review.test.ts` | S1 disposable / S2 no-mail → 400, no mail; S3 business → ACTIVE + trial + sign-in; S4 gmail → PENDING_REVIEW, under-review mail, a digest; S5 young (`rdap-age-12d`) and relay; D8 account-exists for a pending holder; S6 403 on cookie and device, no session, no failure counted; S7 wrong password = unknown (status, body, one verify each, both wait on it); S8 locked → 401; S9 recovery works and still 403; the queue lists with reasons, needs the admin token; S10 approve (trial, ready mail with sign-in link, audit, sign-in 201); S11 409 ALREADY_DECIDED, 404 unknown; S12 decline (account and profile gone, declined mail with support address, sign-in 401, 404 after); S13 sign up again; D11 enable/disable 409; D16 Me.user.status |
| CLI | `scripts/__tests__/users-cli.test.ts` | `signup-reviews` lists, approves and declines by address, refuses both flags and a second decision |
| Config | `config.test.ts` | `EMAIL_DOMAIN_CHECKER` defaults (fixture / dns in production) and refuses the fixture in production |
| Pins | `store-guard.test.ts`, `routes-m*.test.ts`, `routes-account-setup.test.ts`, `routes-self-service.test.ts` | the six new store methods operator-only; API 1.57.0-mut367; the redeem's `status` |
| Release-QA | none: server and operator only. MUT-368's `signup.review-webmail` (core), `signup.review-declined`, `signup.business-instant`, `signup.disposable` and `signup.no-mail-domain` drive these through the dev outbox and the admin routes (design §6) | — |

## MUT-368 — the portal's signup, recovery and under-review screens (2026-10-24, ADR-179)

| Layer | Where | Covers |
|---|---|---|
| Unit (portal) | `pages/auth/__tests__/selfService.test.ts` | every refusal row: 404 closed; EMAIL_NOT_ACCEPTED disposable / no-mail / other; CHECK_FAILED; 422 email vs other fields; 429 minutes; unreachable; `waitFor` minutes then hours |
| Unit (portal) | `components/turnstile/__tests__/{loadTurnstile,useTurnstile}.test.ts(x)` | one script, explicit render with `onload`; a failed or silent load rejects and retries; render gets action, language, site key, theme; token/expired/timeout/error map to statuses; reset spends the token; a language switch renders again; unmount removes |
| Component (portal) | `pages/auth/__tests__/SignupPage.test.tsx` | the form (focus, ltr email, terms line), the body sent (trimmed email, locale, token); Arabic by default; Send again after 60 s with the email kept; disposable / no-mail inline with a fresh check; a refused check; a limit in minutes and hours; malformed email; a press before the token waits (D15); a widget that can't run; a 404 POST; closed doors; a doors outage with Try again; a signed-in visitor goes Home |
| Component (portal) | `pages/auth/__tests__/RecoverPage.test.tsx` | the body and action; the one answer; a limit; mail off says who can help (D14); Arabic RTL with the address in `<bdi>` |
| Component (portal) | `pages/auth/__tests__/SignInPage.test.tsx` | the doors by what the server says (both, recovery only, none, no answer); 403 under review and its Sign out; a wrong password is still the usual refusal |
| Component (portal) | `pages/auth/__tests__/SetupPage.test.tsx` (+11) | SIGNUP copy and fields; currency/timezone sent, blank name left out, typed name trimmed; lands on the personal profile; PENDING_REVIEW without sign-in; sign-in 403; Sign out ends another person's session; a refused timezone; dead links offer /signup or /recover only when open; a 410 keeps the form's purpose |
| Unit (portal) | `session/__tests__/firstRun.test.ts`, `local/__tests__/argon2Stub.test.ts`, `api/__tests__/client-mode.test.ts` | the personal profile's path; the stub throws; signup/recovery/doors always go to the server, with no probe |
| Build | `scripts/__tests__/check-bundles.test.ts`, `vite-config.test.ts`, `src/styles/__tests__/direction.test.ts` | the self-service words are allowed and invite/دعوة still caught; the site key's default and shape (a secret fails the build); argon2 aliased in the hosted build only; the new `dir` sites |
| Route (server) | `routes-self-service.test.ts`, `routes-account-setup.test.ts`, `routes-users.test.ts`, `portal.test.ts`, `no-self-registration.test.ts`, `route-security.test.ts` | `GET /v1/self-service` for every switch/mail combination, public, no-store; a dead link's purpose (and none for an unknown token); the CSP; the public-operation pins |
| Release guard | `server/src/scripts/__tests__/release-guard.test.ts` | `guard_turnstile_site_key`: any key with mail off; a real key with resend; refuses unset/empty/test keys with resend; refuses rather than guess; wired before the bootstrap and the portal build |
| Release-QA | `qa/specs/portal-selfservice/{signup,recover}.spec.ts` (live API, built portal, real CSP) | signup.create (core, ar + en), existing-email, expired-link, check-refused, disposable, no-mail-domain, rate-limited, closed, business-instant, review-webmail (core, en + ar), review-declined, 375; recover.reset (core), unknown, pending-account: 17 tests, all passing recorded |

## MUT-369 — Landing signup CTA, portal `?lang`, privacy-policy draft (2026-10-24, ADR-186)

| Layer | Tests | Command |
|---|---|---|
| Landing unit | `pages/landing/__tests__/signupDoor.test.ts` (10): open only on `signup: true`; closed on 5xx, bad JSON, wrong shape, network error, 3 s timeout; CORS-simple request (no credentials, no headers, no-store); one request per page; `?lang` on the href; hook null without a portal URL | `npm run test:run` |
| Landing pages | `LandingPage.test.tsx` MUT-369 block (8): open → hero, bar, Get it first option, phone link, FAQ a1, Arabic `?lang=ar`, no price/checkout/banned words; closed, unreachable, 503 → today's page | same |
| Privacy | `PrivacyPolicyPage.test.tsx` MUT-369 block (7): section order, Turnstile/DNS/RDAP/Resend facts, sharing and network lines, TD-219 sentence, MTB3A in English, Arabic; `hostedOfferKeys.test.ts` (2): same privacy keys in en/ar, open-state keys filled; `brandName.test.ts`: no privacy exemption | same |
| Portal | `lib/i18n/__tests__/linkLanguage.test.ts` (4), `hosted/i18n/__tests__/HostedLanguageProvider.test.tsx` (+3): link language beats default and stored choice, never stored, switch still stored; `?lang` stripped, other params and hash kept | same |
| Server | `routes-self-service.test.ts` (+2): doors GET has ACAO `*` and no allow-credentials; signup and recovery have none | `npm --prefix server test` |
| Release-QA | `web.landing.signup-open`, `web.landing.signup-closed`, `web.legal.privacy-signup` (recorded, passing; `qa/runs/MUT-369/`) | `release-qa run --app web --only …` |

## MUT-175 — Portal Reports (2026-10-24, ADR-189)

| Layer | Tests | Command |
|---|---|---|
| Server unit | `summaries/__tests__/activity.test.ts` (13): day/month buckets zero-filled, REVERSED excluded, currencies apart (JOD 3 digits), categories and clients order, 12-month history with a partial month, dataSince; days to paid: median vs outlier, n=2 → null, partial-then-full counts once from the last payment, open and reversed skipped, clamp at 0, per-client n ≥ 3 | `npm --prefix server test` |
| Server routes | `__tests__/routes-activity.test.ts` (7): per day and currency, days to paid through real settles, month buckets + earlierData, empty profile, org-timezone today, 422s, key refused; route-security, writability and portal-routes-coverage inventories | same |
| Store contract | `store-contract-m4.ts` `listAllocationsFor` (IN read, other org's ids, empty list), memory + Prisma | `npm --prefix server run test:db` |
| Local parity | `src/hosted/local/__tests__/parity.test.ts` Reports script (day + month + 422) | `npm run test:run` |
| Portal unit | `data/__tests__/reports.test.ts` (18): week starts en/ar, month/year ranges, stepping across year ends and bounds, 7th/8th-day stages, unlock month, combine (per currency, aligned buckets, categories by name, clients per profile, weighted days), chart bars and shares, D3 units; `reportInsights.test.ts` (12): every threshold above/below, recap, ranking, cap, rotation; `filters.test.ts` parseReports; `analytics/__tests__/reportViewed.test.ts` (debounce, signed out sends nothing) | `npm run test:run` |
| Components | `DayBars.test.tsx` D5 contract (one bar per day, describe text, dot, gaps, selection, fills, jump vs spring) + second series and future days; `CategoryBars.test.tsx` contract + plain rows; `components/reports/__tests__/reportsComponents.test.tsx` (CountUp reduced motion, controls RTL arrows, Year lock, steps, switch); `pages/__tests__/Reports.test.tsx` (15): nav, first run, stage 1/3, Year lock, chart, insights stay while stepping, ≈ breakdown, missing rate, All profiles, failed profile + Retry, DS5 teaser, 403, error card, Arabic | same |
| Analytics contract | `scripts/__tests__/analytics-taxonomy.test.ts` (v2.2.0 pinned) | same |
| Release-QA | `@portal.reports.*` (10): first-run, first-month, third-month, converted-breakdown, period-step, all-profiles-switch, profile-fails, teaser-suggests-switch, arabic (375 px), signed-out; plus `@portal.expense-groups.*` before and after the DayBars change (D5) | `release-qa release --only portal.reports` |

## MUT-419 — Trial reminder mails (2026-10-24, ADR-184)

| Layer | Tests | Command |
|---|---|---|
| Server unit | `billing/__tests__/trial-mail.test.ts` (22): stage table + daily-run rounding (R3); a 33-day daily walk sends exactly three mails in order (A1); same day twice → duplicate (A2); skips paying (trialing, active, lapsed), covered (user grant, own profile's org grant, Malafat), suppressed, other-profiles (operator firm, covered firm); PENDING_REVIEW/DISABLED/no trial absent; en/ar (A3); dry run; mail off then on; gate off; time budget on its own clock | `npm --prefix server test` |
| Templates | `email/__tests__/templates.test.ts`: the three new ids in the per-template table (en/ar, RTL, only passed links, no amount/currency/date), "within N days" + Arabic day agreement, links per mail (A3) | same |
| Server routes | `__tests__/routes-trial-mail.test.ts` (9): job counts only, A2 over HTTP, token checks, 503 without Stripe, gate off, PORTAL_ORIGIN links; admin dry run/real run, loopback refusal; `scripts/__tests__/users-cli.test.ts` (2): `billing-trial-mail [--dry-run]` | same |
| Store contract | `store-contract-billing.ts` `trialMailCandidates` (window bounds, ACTIVE only, order), memory + Prisma | `npm --prefix server run test:db` |
| Terraform | `tests/trial_mail.tftest.hcl` (4): no job by default, without Stripe, with the gate off; one daily job with the token when all on | `terraform init -backend=false && terraform test` |
| Release-QA | None: server only, no screen. The acceptance criteria are proven by the tests above (brief §8) | — |

## MUT-418 — Trial start step, Home trial banner, consumers everywhere (2026-10-24, ADR-180)

| Layer | Tests | Command |
|---|---|---|
| Server unit | `billing/__tests__/trial-prompt.test.ts` (resolve, first answer wins, snooze); `billing/__tests__/checkout.test.ts` (`"*"`, business always proves it is one, D9 flag under `"*"`) | `npm --prefix server test` |
| Server routes | `routes-sessions.test.ts` (PATCH /v1/me/trial-prompt: both sessions, device, 422s, CSRF/key/401, no audit); `billing-routes.test.ts` (`consumerEverywhere`, a person in JO gets Checkout); `users-cli.test.ts` (no D9 flag under `"*"`); `route-security`, `portal-routes-coverage` | same |
| Store contract | `store-contract-users.ts` (memory + Prisma via test:db): `updateTrialPrompt`, concurrent answers keep one | `npm --prefix server run test:db` |
| Portal unit | `data/__tests__/trialPrompt.test.ts`, `session/__tests__/firstRun.test.ts`, `data/__tests__/billingView.test.ts` (activeTrial, `isSellable`, consumers everywhere), local `migrations.test.ts` (4 → 5) + fingerprint | `npm run test:run` |
| Portal integration | `components/__tests__/TrialWelcome.test.tsx`: step (open, Not now, close, Add a card → Subscribe by replace, open-soon, never for answered/paid/<48 h, Arabic, no reopen after /setup's link), banner (Add a card, hide, last 3 days, gone when paid, no card when unsellable), `/` keeps drawer keys | same |
| Release-QA | `portal-live.billing.trial-start` (core), `.trial-banner`, `.consumer-everywhere`, and the amount updates in `.subscribe`, `.subscribe-usd`, `.rtl-375`; `portal-selfservice.signup.*` pass through the step's open-soon variant | `release-qa run --attach --only portal-live.billing` (env: `node qa/support/billing-live.mjs`) |

## MUT-291 — the carry-over from the old web app and the old address (2026-10-24, ADR-185)
- **2026-10-27 (TD-262):** the old web app is no source any more. `protocol.test.ts` and `carryOverPages.test.tsx` now cover only the old portal and prove `?from=web` and a free-app message go unanswered; `vite-config.test.ts` proves no build or override trusts the old landing host; `backend.test.ts` reads the free app's backup through `readRecordsFile`.
- Unit: `src/lib/carryOver/__tests__/protocol.test.ts` (23); `src/hosted/local/carryOver/__tests__/mapFreeAppBackup.test.ts` (34); `replay.test.ts` (rate limit, refusals, progress, gate); `src/hosted/local/__tests__/createLocalApp.test.ts` (rate-limit option); `scripts/__tests__/vite-config.test.ts` (carry-over origins); `src/hosted/local/carryOver/__tests__/money.test.ts` (retired currencies), `totalsGate.test.ts` (E4 refuses through `prepareFromBackup`); `src/hosted/pages/carry-over/__tests__/carryOverCopy.test.ts` (every report code has copy in both languages); `src/db/__tests__/backup.test.ts` (strict read); `src/db/__tests__/carryOverBackupVersion.test.ts`, `datasetCountRecords.test.ts`.
- Integration: `src/db/__tests__/carryOver.integration.test.ts` (T-I1 the free app's own demo + CSV data, T-I5 twice); `src/hosted/local/carryOver/__tests__/backend.test.ts` (T-I3, T-I4 through the real local backend).
- UI: `src/hosted/pages/carry-over/__tests__/carryOverPages.test.tsx` (11); `src/pages/carryOver/__tests__/CarryOverScreen.test.tsx` (7); `local-mode.test.tsx` (Restore reads the old backup).
- Guards: `server/src/__tests__/legacy-redirect.test.ts` (no COOP on either page); `scripts/__tests__/netlify-no-coop.test.ts`; `scripts/__tests__/check-bundles.test.ts` (the carry-over code under HOSTED_RULES and LOCAL_RULES); `npm run test:bundles` passes.
- Perf (off by default): `replay.perf.test.ts`, `CARRY_OVER_PERF=1`: 20,000 records, 4.3 s, heap +149 MB.
- Release QA: app `carry-over`, `qa/features/carry-over/carry-over.yaml`, 7 features, `qa/specs/carry-over/carry-over.spec.ts` 7/7 passing (2026-10-24).
- Not covered: a real cross-host run (run.app or netlify.app to app.mtb3a.com) on a real browser: the operator's day-7 check (plan §6). Real iOS standalone: stubbed in QA.

## MUT-396 — local-disk attachment storage for the dev server (2026-10-24)

| Layer | Tests | Command |
|---|---|---|
| Server unit | `attachments/__tests__/local-storage.test.ts`: round trip, signed download, expiry on the injected clock, tampered/foreign-secret tokens, action binding, Content-Type, Content-Length and streamed size caps, aborted upload, concurrent PUTs, key traversal, idempotent remove, missing download | `npm --prefix server test` |
| Server routes | `__tests__/routes-dev-attachments.test.ts`: expense receipt and library receipt start → PUT → complete → download same bytes on a frozen clock; complete before bytes and an oversized PUT; expiry on the app clock; the probe; not mounted without the driver; never the portal fallback | same |
| Config | `__tests__/config.test.ts`: default dir under server/, local in development/test, refused in production and staging, local + bucket, gcs without bucket | same |
| Release-QA (phone) | `ios.privacy.receipt-cleanup` without its stand-in, asserting READY and the downloaded bytes (lands after MUT-124); Flutter `qa.config.mjs` checks `GET /dev/attachments` | `release-qa release --only ios.privacy.receipt-cleanup --wait` (mutaba3a-flutter) |

## MUT-397 — receipt completion under the expense lock (2026-10-24)

| Layer | Tests | Command |
|---|---|---|
| Store contract | `store-contract-receipts.ts` `completeOnExpense`: completes, already_ready, receipt_not_found (other expense, deleted), expense_not_found (other profile, missing, deleted with unlink and remove), cap with pending uploads not counted, two concurrent completions (Prisma) | `npm --prefix server test` + `test:db` |
| Prisma lock | `store-prisma-receipt-complete-lock.test.ts`: completion queued behind a filing's 10th place, two completions queued with one place, completion queued behind a delete; mutation without the lock fails all three | `test:db` (private DB) |
| Routes | `routes-expenses.test.ts`: the eleventh refused at completion though its start had room, idempotent at the cap, 404 after a delete | `npm --prefix server test` |

## MUT-254 — vendors (2026-10-24, ADR-183)

| Layer | Tests | Command |
|---|---|---|
| Unit | `vendors/__tests__/keys.test.ts`: case, spacing, ASCII and Arabic punctuation, Arabic letter forms, tashkeel/tatweel, legal suffixes (Latin, Hebrew, Arabic), leading "the" only, never empty, registration digits (Arabic-Indic, Extended), scorer order | `npm --prefix server test` |
| Store contract | `store-contract-vendors.ts` (memory + Prisma): one vendor per name however written, per profile; Arabic folding; blank → none; number first with alias; no merge; fill never overwrites; concurrent first sightings → one; touch (Other, other profile's category, null, no version bump); type change clears defaults; search ranking and recent; expense link through update | `test` + `test:db` |
| Prisma | `store-prisma-vendor-lock-order.test.ts` (touch waits on the category before the vendor row); `store-records-export-parity.test.ts` (vendors, vendorNames) | `test:db` (private DB) |
| Routes | `routes-vendors.test.ts`: four writers link, alias via vendorDetails, PATCH re-link/unlink/leave, refused writes move no default, Other skipped, typeahead in ar/he/Latin, recent, isolation, limit, Malafat's key 403 | `npm --prefix server test` |
| Backfill | `scripts/__tests__/backfill-vendors.test.ts`: --dry writes nothing; oldest-first canonical name, last-used, default not Other, no version bump, idempotent; re-link and unlink of old-revision rows | `test:db` |
| Local mode | `migrations.test.ts` 5 → 6, `format-fingerprint.test.ts` (vendors, vendorNames, exps.vendorId) | `npx vitest run src/hosted/local` |
| Portal | `VendorPicker.test.tsx` (recent, free text kept on Enter, alias hint, Arabic q); `ExpenseDrawer.test.tsx` (prefill only into an empty category) | `npx vitest run src/hosted` |
| Release-QA | `portal.expenses.vendor-typeahead` (new vendor kept, suggestion, prefill, POST body); `portal.expenses.create`, `.edit-receipts` still green | `release-qa release --only portal.expenses` |
## MUT-425 — the You page replaces the switcher and the account menu (2026-10-24, ADR-187)

| Layer | Tests | Command |
|---|---|---|
| Unit | `shell/__tests__/youRoutes.test.ts` (sectionOf, youPath, isYouPath, parseYouSearch, switchTarget); `data/__tests__/trialPrompt.test.ts` › billingRowOf (trial while snoozed, grace/read-only/locked, payer, no profile) | `npx vitest run src/hosted` |
| Component (real router) | `pages/you/__tests__/YouPage.test.tsx` (parts, rows → drawer keys, cap and lapse New profile, `?from=` across tabs and drawers, open profile never history Back, locked banner, profile-less `/you`); `YouApp.terms`, `YouApp.malafat`, `AppDownloadRows`; local-mode signed-out You › Account and You › App | same |
| Regression contract (eng D5) | menu tests migrated: views (switcher entries), local-mode, auth-states sign-out, UsageConsent, LapseGate, pressFeedback, the four account/profile drawers, MalafatPortal | same |
| Release-QA | `portal.you.{drawers,signed-out,phone-rtl,locked}`; `portal.shell.switch-profile` and the 10 migrated areas | `release-qa run --attach --app portal --only portal.you` |

## MUT-258 — receipt library rows carry their expense (2026-10-24)

| Layer | Tests | Command |
|---|---|---|
| Store contract | `store-contract-receipts.ts`: a FILED row's expense summary, none To review, none after the expense is deleted (memory + Prisma) | `npm --prefix server test` + `test:db` |
| Routes | `routes-receipts.test.ts`: the serialized `expense` (formatted amount) on a filed row, null on a To-review one | `npm --prefix server test` |

## MUT-333 — Close my account, web half (2026-10-24, ADR-188)

| Layer | Tests | Command |
|---|---|---|
| Unit | `accounts/__tests__/closure.test.ts` (deadline, open endpoints, gone, due, subscription actions, deletion day), `purge-plan.test.ts` (transfer target, decisions, tombstones), `purge-run.test.ts` (dry run, Stripe customers, not due, Stripe failure keeps the claim, Stripe unconfigured, storage queue, cap and budget, one failure), `billing/stripe/__tests__/account-gateway.test.ts` (real SDK, fake fetch) | `npm --prefix server test` |
| Store contract | `store-contract-account-closure.ts` (memory + Prisma): close/keep, revoked sessions, deadline and claim refuse a keep, listDue order, purge without claim, full purge (transfer, anonymize, scrub, tombstone, own rows, SIGNUP link, billing), storage queue | `test` + `test:db` |
| Catalog | `prisma-account-purge-catalog.test.ts`: every org table and user FK classified; no value names a purged person anywhere but the audit tombstone | `test:db` (private DB) |
| Routes | `routes-account-closure.test.ts`: close, mail en/ar, wrong password + lockout, other sessions revoked, the grace session's 403s, sign-in during grace, Stripe end/cancel/compensate, 503 without Stripe, a locked person, keep (+ billing attention), after the deadline, job/admin doors | `npm --prefix server test` |
| Mail / CLI / infra | `templates.test.ts` (`account-closing`, the date exemption), `users-cli.test.ts` (`accounts-purge`), `tests/account_purge.tftest.hcl` | `test`, `terraform test` |
| Portal | `CloseAccountDrawer.test.tsx` (impact, menu → drawer, download, wrong password, Stripe down, close → closing page, keep, Arabic, before the terms step), `queryClient.test.ts` (ACCOUNT_CLOSING re-reads me), local `migrations.test.ts` 6 → 7 | `npm run test:run` |
| Release-QA | `portal.account.close`, `.close-cancel`, `.close-locked`, `.close-arabic-phone` | `release-qa run --only portal.account.close` |

## MUT-115 — passkeys, web half (2026-10-25, ADR-190)

| Layer | Tests | Command |
|---|---|---|
| Unit | `auth/__tests__/webauthn.test.ts` (config cross-check, options, creation/assertion verify, A1 cross-origin pair, refusals, counter regression, names), `sign-in-audit.test.ts` (R1 audit actors + `method`), `scripts/__tests__/passkey-providers-update.test.ts`, `config.test.ts` | `npm --prefix server test` |
| Store contract | `store-contract-passkeys.ts` (memory + Prisma): cap, duplicate, rename, remove revokes its sessions but the caller's, atomic single-use challenge, concurrent consume, prune | `test` / `test:db` |
| Catalog | `prisma-account-purge-catalog.test.ts`: passkeys and challenges are deleted with the person | `test:db` |
| Routes | `routes-passkeys.test.ts` (19: auth, 404 unconfigured, step-up, wrong password counts, cap, refused creations, rename/remove ownership, closing, cookie + device sign-in, A1, A2, A3 shared lockout, operator lock / disabled / pending / closed, counter, unknown credential, replay, purpose crossing, IP budget, A4), `front-door-sign-in.test.ts` (passkey sign-in through the front door), `no-self-registration`, `route-security`, `billing-gate-routes`, `store-guard` | `test` |
| Infra / build | `tests/domain.tftest.hcl` (`WEBAUTHN_RP_ID` from stage live), `scripts/__tests__/vite-config.test.ts` (apex AASA 200 rewrite), `hosts.test.ts` | `terraform test`, `test:run` |
| Portal | `PasskeysDrawer.test.tsx` (12), `SignInPasskey.test.tsx` (8), `passkeys/__tests__/webauthn.test.ts` | `npm run test:run` |
| Release-QA | `portal-selfservice.passkeys.add` (core), `.sign-in` (core), `.remove`, `.password-change-keeps`, `.autofill`, `.arabic-phone` | `release-qa run --attach --only portal-selfservice.passkeys` |

## MUT-619 — the passkey step at the end of /setup (2026-11-14, ADR-257)

| Layer | Tests | Command |
|---|---|---|
| Unit | `data/__tests__/passkeyPrompt.test.ts` › passkeyOfferable (2: offered even with the trial step open; never unsupported, local, not due, null, closing, no own sign-in) | `npx vitest run src/hosted/data` |
| Portal | `pages/auth/__tests__/SetupPasskeyStep.test.tsx` (16: offered on /setup with focus and the offered event; Create adds with no password, toast, Home, no card, Me cache not due; step-up past 10 min sends the password once; Not now spends one offer; a failed Not now save still lands; cancelled and failed notes keep both choices, retry works; buttons held while the sheet is open; Arabic RTL; lost-answer retry offers it; unsupported, not due and passkey-holding recovery skip it; signup goes on to the personal profile) | `npx vitest run src/hosted/pages/auth` |
| Contract | `scripts/__tests__/analytics-taxonomy.test.ts` (events 2.9.0 pin) | `npx vitest run scripts/__tests__/analytics-taxonomy.test.ts` |
| Release-QA | `portal-selfservice.setup.passkey-create` (core), `.passkey-not-now`, `.passkey-cancelled`, `.passkey-arabic-phone`; changed: `passkeys.suggest-first-sign-in`, `passkeys.review-after-recovery`, `signup.create`, `signup.business-instant`, `recover.reset`, `recover.pending-account`; `portal.setup.set-password` is the no-passkey device | `release-qa run --attach --only portal-selfservice.setup` |

## MUT-370 — passkey suggestion, portal half (2026-10-25, ADR-191)

| Layer | Tests | Command |
|---|---|---|
| Unit | `server/src/auth/__tests__/passkey-prompt.test.ts` (12: resolve, Not now counts/hides/caps/no-op while hidden, view due/not due, D11) | `npm --prefix server test` |
| Store contract | `store-contract-passkeys.ts` › suggestion (memory + Prisma): default, stored with the passkey count, concurrent Not nows spend one offer, per person | `test`, `test:db` |
| Routes | `routes-passkeys.test.ts` › suggestion (6): due on sign-in and /v1/me, not due with a passkey and back after removal, 30 days × 3 across devices, 422/401/403 and no audit, null + 404 without passkeys, closing refused; `route-security`, `portal-routes-coverage` | `npm --prefix server test` |
| Portal | `data/__tests__/passkeyPrompt.test.ts` (8), `components/__tests__/PasskeySuggestion.test.tsx` (10: shown, Arabic, hidden cases, D4 after the trial step, Not now, added, cancelled, stepUp hand-off, failure, drawer add takes it away) | `npm run test:run` |
| Release-QA | `portal-selfservice.passkeys.suggest-first-sign-in` (core), `.suggest-not-now`, `.suggest-add`, `.suggest-has-passkey`, `.suggest-arabic-phone` | `release-qa run --attach --only portal-selfservice.passkeys.suggest` |

## MUT-346 — terms that change mid-session ask in a dialog; an open drawer keeps its draft (2026-10-25)

| Layer | Tests | Command |
|---|---|---|
| Unit | `components/ui/__tests__/BlockingDialog.test.tsx` (10: labelled modal outside the app, app inert + aria-hidden; focus in and Tab wrap; Escape swallowed before document listeners; on close the app is given back and focus returns; focus returns even after the browser dropped it to `<body>`; earlier attribute values restored; review: page scroll locked and given back; `<body>` children added while open go inert and come back; two dialogs, only the newest reachable, either closes first; without native inert, focus behind is brought back) | `npx vitest run src/components/ui/__tests__/BlockingDialog.test.tsx` |
| Portal | `session/__tests__/AuthGate.terms.test.tsx` (6: bump mid-session → dialog, drawer keeps its draft through I agree; app inert/aria-hidden while open and given back; Escape doesn't close the drawer; review: /v1/me answering for someone else asks on the full page; a failed Sign out is said inside the dialog; boot keeps the full page). `TermsUpdatePage.test.tsx` unchanged (boot path) | `npx vitest run src/hosted/session/__tests__/AuthGate.terms.test.tsx` |
| Release-QA | `portal.terms.bumped-mid-session-keeps-draft` (core, new: real browser proves inert, Escape/Tab/Save blocked, focus back in the drawer field, the draft saves); the other 6 `portal.terms.*` still pass | `release-qa release --only portal.terms` |

## MUT-414 / MUT-415 — passkey added mail, passkey review after a password change or recovery (2026-10-25)

| Layer | Tests | Command |
|---|---|---|
| Unit | `email/__tests__/passkey-notice.test.ts` (template, locale, vars, key `passkey-added:<id>`; never throws), `templates.test.ts` / `mailer.test.ts` (the new `passkey-added` sample: en/ar, links, no amount/date) | `npm --prefix server test` |
| Routes | `routes-passkey-notice.test.ts` (4: one mail per add in the account's language naming the passkey, one per passkey, suppressed address gets none and the add succeeds, a failing provider never fails the add) | `npm --prefix server test` |
| Portal | `components/__tests__/PasskeyReview.test.tsx` (7: review after a change with remove in place and Done; no passkeys / unreadable list / host without passkeys = no step; Arabic; recovery lands on the review, or Home with none) | `npx vitest run src/hosted/components/__tests__/PasskeyReview.test.tsx` |
| Release-QA | `portal-selfservice.passkeys.added-mail`, `.review-after-password`, `.review-after-recovery` (new); `.password-change-keeps` presses Done on the review | `release-qa release --only portal-selfservice.passkeys` |

## MUT-426 — the floating pill, the You island and Reports (2026-10-25, ADR-195)

| Layer | Tests | Command |
|---|---|---|
| Unit | `shell/__tests__/pageMotion.test.ts` (`depthOf` for every page; every `pageMotionOf` row, first match wins; `viewTransitionOption` unset without types, `false` on a search-only change; both support checks), `ringColor.test.ts` (stable, in palette, spread, 3:1 on every surface light and dark), `youRoutes.test.ts` (`reports` section, `back` keeps and drops: You, unknown section, absolute, `//host`, query, hash, `..`, backslash; `islandTarget`) | `npx vitest run src/hosted/shell` |
| Component (real router) | `shell/__tests__/HostedShell.test.tsx` (no aside or header bar, one chrome, Reports → tabs → island order, one lit tab, Reports lit, island name/label/ring, `from`+`back` in, exact page out, other-profile `back` → section, part tabs keep both, a tab leaves, locked: island only, no profile: island only with neutral ring and `/`, Arabic label); `TrialWelcome.test` (one line); `YouPage.test` (island + tabs carry the section; wordmark on App) | `npx vitest run src/hosted` |
| Regression contract (C3) | every test that opened You through `YouLinks` now goes through the island (`openYou`): UsageConsent, ChangePassword/YourData/Billing drawers, auth-states, local-mode, views, ProfileCreateDrawer | `npm run test:run` |
| Release-QA | `portal.shell.floating-chrome` (core), `.island`, `.page-motion`, `.reduced-transparency`, `.keyboard`, `portal.billing.trial-line` (new); `shell.navigate`, `.mtb3a-name`, `.switch-profile`, `you.*`, `profiles.*`, `session`, `local-mode` updated | `release-qa run --attach --app portal --all` |
| Manual | an iPhone keyboard over Clients' search (TD-252) | — |

## MUT-424 — four destinations, the rest one level in (2026-10-25, ADR-192)

| Layer | Tests | Command |
|---|---|---|
| Unit | `shell/__tests__/destinations.test.ts` (every route segment → its destination, search stripped, exceptions and unknowns → null, the four in order at their URLs) | `npx vitest run src/hosted/shell` |
| Route coverage (eng R3) | `shell/__tests__/destinations.routes.test.ts`: walks `createPortalRouter().routesByPath`; every `/p/$profileId` route maps to a destination or is in `NO_DESTINATION` | same |
| Component (real router) | `pages/__tests__/destinations.test.tsx` (exactly four links, the lit one for pages one level in, Reports beside them lighting none, Arabic names, destination titles, `DeeperLinks` rows, back links, All clients via `PageHeader back`) | `npx vitest run src/hosted/pages` |
| Regression contract | renamed only: local-mode (four destinations, Conversions under Paid), ExpensesList / ConversionsList nav entries, crashScreens, TrialWelcome, FirmOnBanner headings | `npm run test:run` |
| Release-QA | `portal.shell.navigate` (four destinations), `portal.shell.one-level-in` (new); heading and nav names across portal, carry-over, portal-selfservice and portal-live specs | `release-qa run --attach --app portal --all` |

## Landing Get it redesign (2026-10-25)

| Layer | Coverage | Run |
|---|---|---|
| Landing unit | `LandingPage.test.tsx`: the request card comes before sign-in and the apps while signup is closed; the note comes before the card while it is open | `npm run test:run` |
| Release-QA | `web.landing.get-it-form` (card first, two fields a row, no fieldset box, axe light+dark, empty → errors, failure → alert beside Try again, retry → success focused) and `web.landing.get-it-375` (Arabic 375: no overflow, fields stack, 44px pills, full-width send, stacked app tiles). Both passing 2026-10-25 against this checkout's dev server (`QA_CONTEXT` → :5180) | `release-qa run --app web --only get-it-form,get-it-375` |

## MUT-260 — portal receipts gallery, review and approve (2026-10-25, ADR-193)

| Layer | Tests | Command |
|---|---|---|
| Server | `attachments/__tests__/rules.test.ts` (inline disposition), `local-storage.test.ts` (the `d` claim; absent = attachment), `routes-receipts.test.ts` (`?disposition=inline` signs inline; unknown → 422), `routes-dev-attachments.test.ts` (inline PDF: no sandbox, no portal CSP, nosniff; attachment keeps sandbox), `portal.test.ts` (CSP string) | `npm --prefix server test` |
| Portal unit | `lib/__tests__/receiptSuggestion.test.ts` (JOD 3dp, ILS 2dp, unsupported currency, missing fields, date only, ignored fields), `data/__tests__/receiptQueries.test.ts` (file rules, filter mapping, next receipt, 404/503 off, the two 429s, upload sequence + cleanup) | `npm run test:run` |
| Portal pages | `pages/__tests__/Receipts.test.tsx` (21: tab + count, 404/503 hide, gallery filter/counts/PDF tile/lazy image, upload + refusals + 429, read-only, prefill + hints, unsupported currency, inline image/PDF, approve body without `suggested` + next, last → gallery, 409 → Filed view, 422 banner, network keeps the key, filed by link, not found); the drawer's own tests guard the extraction | `npm run test:run` |
| Release-QA | `portal.receipts.gallery`, `.upload`, `.review-approve`, `.filed`, `.unavailable`, `portal.direction.receipts-review-ar`; `portal.expenses` re-run for the extraction | `release-qa release --only portal.receipts,portal.direction.receipts-review-ar,portal.expenses` |

## MUT-262 — a password change rotates the caller's session (2026-10-25, ADR-194)

Every new test advances the clock between sign-in and the change (AC6). Each was seen failing before its code.

| File | Kind | Count | What it proves |
|---|---|---|---|
| `server/src/repositories/__tests__/store-contract-change-password.ts` (memory + Postgres) | Contract | +5 each | rotation revokes the kept session `password_rotated` and opens a live one under the new digest with the same kind, agent, passkey and absolute deadline; idle clamped to the absolute deadline; a duplicate digest fails the whole change with nothing written (AC5); the passkey carries over; a second change loses to a rotating first and a rotated-out session can't be kept. The MUT-237 cases stay unedited (no `rotation`) |
| `server/src/__tests__/routes-sessions.test.ts` | Route | +7, 5 changed | cookie Max-Age = time left to the absolute deadline; cookie rotates with or without `rotateToken`, never a body; device + `rotateToken` → 200 `{token}` (`mds_`), old bearer 401 on `/v1/me` and a profile route, new 200, audit `tokenRotated: true`; device without it → 204 and kept (`tokenRotated: false`); `rotateToken: false` → 422; an old-token request whose session read precedes the commit gets 401 and the new session stays live (D2); a failed change rotates nothing. The five MUT-237 cookie cases now continue on the new cookie |
| `server/src/__tests__/routes-passkeys.test.ts` | Route | +1, 1 changed | a passkey-opened session rotates and removing that passkey still revokes the new one |
| `server/src/__tests__/routes-m{2,3,4,5,6,8}.test.ts` | Contract | changed | API version `1.72.0-mut262` |
| `src/hosted/api/__tests__/client.test.ts` | Unit | +5 | a 401 on a request sent before the change answered is ignored; one landing mid-change is held and ignored on success, passed on if the change fails; a 401 after the change ends the session; the change's own 401 doesn't wait on itself |
| `src/hosted/components/__tests__/ChangePasswordDrawer.test.tsx` | Component | +1 | a successful change re-reads queries (`GET /v1/me` again) |
| `qa/specs/portal-selfservice/account.spec.ts` | Release-QA (live API) | 1 | `@portal-selfservice.account.rotate-on-change`: still signed in after the change under a new cookie; the old value gets 401 |
| Flutter `feature/mut-262-rotate-token` | Unit/widget + iOS QA flow | see that repo | repository (`rotateToken`, 200 → token, 204 → null), `AuthService.changePassword`/`adoptRotatedToken`, `ApiClient.rotating` guard, screen copy; `ios.settings.change-password` expects a rotated token (run owed until a 1.71.0-mut262 server is deployed) |

## MUT-433 — per-user feature flags (2026-10-25, ADR-196)

Tests written before the code (not run red first: the worktree was still installing).

| File | Kind | Count | What it proves |
|---|---|---|---|
| `server/src/__tests__/user-features.test.ts` | Route | 12 | the closed feature list; off until granted (AC1); grant shows on `/v1/me` and audits once, a second grant changes nothing (AC2); audited on a firm the person only belongs to (D4); a pending signup 409 `USER_PENDING_REVIEW`, a disabled account both ways (D5); unknown feature 422 `{field}`, unknown user 404, no token 401; revoke seen on the next read and idempotent (AC3 seam); a grant after a revoke re-opens from the new instant; holders oldest first without revoked; a grant never reaches the memory snapshot (C5) |
| `server/src/repositories/__tests__/store-contract-features.ts` (memory + Postgres) | Contract | 5 each | grant/no-op/audit once; revoke and re-open; revoke of nothing audits nothing; two racing grants and two racing revokes change it once (C3, real only on Postgres); holders with email, oldest first |
| `server/src/__tests__/routes-account-closure.test.ts` | Route | 1 changed | a flagged person's feature rows go with the purge (C1) |
| `server/src/scripts/__tests__/users-cli.test.ts` | CLI | +2 | `feature-grant`/`feature-revoke` by email print granted / already on / revoked / already off; `feature-list` prints the holder; `--feature` required; an unknown name fails |
| `server/src/__tests__/routes-m{3,4,5,6,8}.test.ts` | Contract | changed | API version `1.73.0-mut433` |
| Pre-landing review (regression-first, each seen failing) | Route + contract + CLI | +6 | a delete racing a grant or revoke answers 404, not 500 (D1); a retired name is off and nobody holds it, on both stores (D2); an API key's `/v1/audit` never lists feature grants while the admin audit does (D3); `feature-list` says `no one holds <feature>` (D5); the disabled-account case asserts the disable; both stores refuse a grant for an unknown person |

## MUT-436 — MCP write tools (2026-10-26, ADR-201)

The refactor's boundary tests were written with the extraction (the existing suites, unchanged, were the before/after proof); the write-tool route tests were written after the tools (disclosed).

| File | Kind | Count | What it proves |
|---|---|---|---|
| `server/src/__tests__/run-idempotent.test.ts` | Unit | 6 | new/replay; key reuse refused; legacy fingerprint replays; in-progress; 4xx stored and replayed, 5xx/429 release; a throw releases and rethrows |
| `server/src/expenses/__tests__/receipts-compose.test.ts` | Unit | 4 | expense receipt start/complete with extra audit metadata, idempotent once READY; no storage, bad type, unknown expense, full expense (READY only); library start/complete, an expense's receipt refused there; per-person 429 with retryAfter |
| `server/src/__tests__/expense-capture-source.test.ts` | Route | 3 | a phone source kept and returned, null when none; 'mcp' refused from a client (422); inbox filing carries the entry's source (R6) |
| `server/src/__tests__/mcp-write-tools.test.ts` | Route (real /mcp + OAuth) | 12 | AC1 refusal text and nothing written; inbox absent while off and refused; inbox on: entry marked mcp, links refused; profile write through compose, mcp + vendor as typed and linked + audit with grant; date floor/ceiling and archived category refused; lapse gate per profile and per person; AC3 same key replays (also after reconnect), different request refused, a refusal replays as itself; read-only grant gets no write tool and can't call one; receipts start → UPLOAD_INCOMPLETE → complete READY FILED audited mcp; bad type and To review only with the library; no bucket → ATTACHMENTS_NOT_CONFIGURED |
| `src/hosted/components/__tests__/ExpenseDrawer.test.tsx` | Portal | +3 | "Added by Claude" for mcp in en and ar with Claude in <bdi>; nothing for siri or none |
| `server/infrastructure/terraform/tests/mcp_inbox_writes.tftest.hcl` | Terraform | 2 runs | off by default (no env); on sets MCP_INBOX_WRITES=true |
| Flutter `test/data/repositories/inbox_repository_test.dart` | Unit | +2 | reads mcp; an unknown source reads as none instead of failing |
| `qa/specs/portal-selfservice/mcp.spec.ts` | Release-QA (live API) | +2 | add-expense (refused without destination, once, retry replays, drawer chip); receipt-upload (PUT to the local driver, READY, listed in the drawer) |
| Regression | Unit + route | changed | store-guard allow-list (30 methods); read-tools sweep covers the receipt tools and add_expense's destination; write-only grant now gets write tools; routes-m2..m8 API 1.75.0-mut436 |

## MUT-435 — MCP read tools (2026-10-26, ADR-200)

Tests written first (seen failing: no tools registered; `AGENT_STORE_METHODS` missing), then the tools.

| File | Kind | Count | What it proves |
|---|---|---|---|
| `server/src/expenses/__tests__/similarity.test.ts` | Unit | 9 | same currency and amount only; ±3 days inclusive, not 4; across month/year; a missing vendor matches without the vendor reason and ranks lower; spacing/case/suffix vendor match, unrelated vendor no reason; Arabic/Hebrew as typed; ranking order; the date window |
| `server/src/auth/__tests__/store-guard.test.ts` (agent block) | Unit | 4 | the exact allow-list; every classified method allowed iff listed (read class included); listed methods classified and never operator; unclassified still throws |
| `server/src/__tests__/mcp-read-tools.test.ts` | Route (real /mcp + OAuth) | 13 | six tools, each with the show-first sentence and an output schema (AC3); none for a write-only grant; profiles = owned + co-owned, never member-only (AC1); every profile-scoped tool answers "Profile not found" for a member-only, a stranger's and an unknown profile (AC1); categories with/without archived, a read never seeds; clients paged, limit 51 and a bad cursor refused (AC4); Arabic vendor found as typed; inbox newest first, paged, own entries only; look-alikes across profiles and inbox, best first with reasons, a firm's row unseen, profile-scoped search (AC2); JOD 3 digits; the guard refuses a de-listed method inside a tool (OV1); an unexpected failure hides its internals |
| `server/src/__tests__/routes-oauth.test.ts` | Route | changed 1 | sign-in end to end now lists the tools (was: none, D10) |
| Pre-landing review (D1–D7) | Unit + route | +15 | similarity: short vendors only match themselves; pagination: out-of-range cursor time refused; mcp-read-tools: batch refused before any tool runs (D1), per-person limit across two connections (D4), LOCKED refused by name and skipped in the search while READ_ONLY reads (D2), every profile tool swept with a stranger's profile (D3), cursors refused by another tool/profile/filter (D5), truncation + 10 cap, income inbox excluded, offset-cursor walk and forgeries, bad and out-of-range dates name `date`, archived clients left out, guard refusal and output-schema drift reach Sentry, write-only grant refused a call; `index-limiters-pruned` covers `agentPersonLimiter` |
| `qa/specs/portal-selfservice/mcp.spec.ts` | Release-QA (live API) | 1 | a connected agent lists its tools and profiles and finds the person's expense as the look-alike |

## MUT-434 — OAuth 2.1 sign-in for MCP agents (2026-10-25, ADR-197)

Tests written first for the pure rules and the service (seen failing: modules missing), then for routes and portal.

| File | Kind | Count | What it proves |
|---|---|---|---|
| `server/src/oauth/__tests__/protocol.test.ts` | Unit | 46 | PKCE RFC 7636 vector, verifier/challenge syntax; scopes default to read+write (D5) and refuse unknowns; canonical resource (OV4); exact https redirects, any-port loopback and lookalike hosts (D8); DCR validation (redirect limits, public clients only, bidi stripped); discovery documents with CIMD and `iss` flags (D2, D4) |
| `server/src/oauth/__tests__/trust.test.ts` | Unit | 33 | trust by redirect host; CIMD id/URL rules; SSRF address guard (v4, v6, mapped); document validation; cache window; every fetch rejection (private address, redirect, status, content type, size, malformed, network, timeout) via injected DNS/request |
| `server/src/oauth/__tests__/service.test.ts` | Service | 36 | register; authorize page vs redirect errors with state+iss; CIMD row fetched once and refreshed when stale (OV2); decide once (racing) and not after 30 min (OV7); code exchange once, verifier/redirect/client/resource checks, a failed verifier leaves the code usable, replay revokes (D6); idempotent rotation: concurrent and retried refreshes agree, reuse after 30 s revokes + Sentry warning, thief-in-window dies at the next replay (D19); 180-day cap; access tokens expire and are audience-bound (D3); RFC 7009 |
| `server/src/repositories/__tests__/store-contract-oauth.ts` (memory + Postgres) | Contract | 9 each | DCR/CIMD rows; decide once (racing); code exchange once (racing: one exchanged, one reused); refresh rotated once (racing); owner-scoped revoke and revoke-all audit only on change; live listing; `features.revoke` with agentGrants (AC7); cleanup keeps a granted client (OV5) |
| `server/src/__tests__/routes-oauth.test.ts` | Route | 27 | discovery + CORS; 503 when off; end-to-end sign-in and `/mcp initialize` with no tools (AC1, D10); refresh; consent shape; page errors; connect audited; no flag: refusal, 403 approve, deny → access_denied (AC2); flag revoked between calls → 403 with no WWW-Authenticate (AC6, OV8); 401 with the RFC 9728 pointer; GET/DELETE 405 (OV9); agent tokens refused on /v1; closing → 403, disabled → 401 + grant revoked (AC8); revoke from You page, cross-person 404, flag revoke, password change, operator sign-out, disable, refresh reuse, RFC 7009 (AC3, AC4, AC7, D11, D12, D14); register rate limit (AC5); cleanup job |
| Regression (R1, D17) | Route + unit | +7 | `routes-sessions` revoke-sessions body; `user-features` no agent rows when none connected; `middleware` mat_/mrt_ refused, API keys unchanged; `portal` SPA for `/connect/approve`, JSON for `/mcp`, `/oauth/*` and the OAuth documents; `logger` OAuth keys redacted, bare `code`/`state` kept (D16); `route-security` + `store-guard` inventories; `store-contract-features` additive field; `routes-m{2..8}` API version `1.74.0-mut434` |
| `server/infrastructure/terraform/tests/oauth.tftest.hcl` | Terraform | 2 runs | off by default (no env, no job, secret exists); on mounts the key and schedules the cleanup with the job token |
| `src/hosted/pages/connect/__tests__/ConsentPage.test.tsx` | Portal | 13 | who/trust/scopes; Allow and Deny navigate to the agent; buttons lock; unverified warning names the host; refusal + Back (AC2); expired; 409 re-reads (Q2); authorize errors; back from sign-in with `?request=` intact; signed out → sign-in with next |
| `src/hosted/components/__tests__/ConnectClaudeDrawer.test.tsx` | Portal | 7 | row only with the flag; off message; MCP address + copy + how-tos; rows with trust/dates/scope; in-row Disconnect with focus return (AC3); failure banner; empty state |
| `src/hosted/components/__tests__/CopyField.test.tsx` | Portal | 2 | copy announced; failure announced, value stays readonly |
| Review fixes (2026-10-25) | Unit + service + contract + route + guard | +13 | `trust.test` IP-literal CIMD hosts refused (6 cases incl. `2130706433`, `[::ffff:169.254.169.254]`); `service.test` used code with a wrong verifier or redirect revokes nothing; `store-contract-oauth` (memory + Postgres) locking setup link and redeem take grants with audit, cleanup keeps a client with a recent request; `routes-oauth` disabled account's revoke audited, token limit per client+address; `index-limiters-pruned` every limiter `index.ts` builds is in the prune timer and the OAuth ones are handed to `createApp` |
| `qa/specs/portal-selfservice/connect.spec.ts` | Release-QA (live API) | 4 + 1 manual | approve end to end incl. `/mcp`; refused; revoke; row hidden; Claude.ai/Claude Code by hand |

## MUT-347 — Terms guard per environment; a real rollback (2026-10-25, ADR-198)

Tests first for each unit (seen failing: modules missing, or the old script text).

| File | Kind | Count | What it proves |
|---|---|---|---|
| `scripts/__tests__/legal-terms.test.ts` | Structural + spawn | +7 | both npm scripts pass `--env "${MUTABA3A_ENVIRONMENT:-production}"`; production resolves to hosts.json's landing; staging (no entry) stops on the hosts error, never "not set" (runs the real script); deploy.sh, preflight and the rollback pass the environment / `--commit` |
| `server/src/__tests__/check-terms-live.test.ts` | Unit | +10 | `termsAtCommit`: current shape, pre-MUT-324 (null), commit missing (throws), malformed (throws); this checkout's legal.ts parses to CURRENT_TERMS; real git HEAD/missing path/missing commit; the `--commit` CLI passes, refuses pre-terms with SKIP_TERMS_CHECK advice, refuses unreadable |
| `server/src/scripts/__tests__/release-image.test.ts` | Unit (stub fetch) | 22 | image ref parsing; labels: 404 = absent, bearer token, OCI index → linux/amd64, 403 throws; paginated tags; short-sha tag lookup; deploy plan build/reuse/refuse (other commit, dirty image or tree, unlabelled with non-sha tag); rollback check; CLI |
| `server/src/scripts/__tests__/rollback-check.test.ts` | Unit | 11 | ls-tree at the commit (full tree); rolled-past and unapplied diff; hazards named once; the 7 hazards = DEPLOYMENT.md "Roll back past" rows, query text identical; exit 0/2/1 |
| `server/src/scripts/__tests__/rollback.test.ts` | Shell (fake gcloud/terraform/npm, throwaway git repo) | 19 | resolve sha/annotated tag (fetch failure warns), refuse unknown ref; deployed SERVICE_VERSION; drift gate 0/2/1; migration gate 0, typed confirmation right/wrong/none, refusal; MUT-148 smoke expectation; `rollback_main` end to end: gate order, smoke expects `on`/`off` from the real Sentry guard (review: the subshell lost it), pre-MUT-148 skips it, gate refusal stops before apply, already-serving, only-back, HEAD and dirty refused; PORTAL_CONFIG hashes with no MUTABA3A_* under pipefail; deploy.sh refuses ROLLBACK_TO with IMAGE_TAG before any tool |
| `scripts/__tests__/tag-release.test.ts` | Structural | +6 | deploy.sh labels builds and asks the registry before build/push; ROLLBACK_TO branches before the docker checks; rollback runs no docker/npm ci/bundle/Turnstile/bootstrap/prisma/pre-roll/post-roll, and does run its gates; `make rollback-server` skips the HEAD preflight; no doc teaches IMAGE_TAG rollback |
| Manual | Drill | 1 | MUT-327 drill day: roll back to the previous api tag and forward again (Basel) |

Also run by hand, read-only, against the local dev database: `rollback:check` for api-v0.8.0 (0), api-v0.6.0 (2, MUT-333 and MUT-115 counted 0) and HEAD (1, an unapplied migration); every hazard query executes.
And read-only against production's Artifact Registry (gcloud token): `release-image rollback` found api-v0.8.0's (`8acc5022`) and api-v0.6.0's (`d9edb43f`) images, each warning it has no revision label; `deploy-plan` refused `8acc5022` from another HEAD with a dirty tree and said `build` for an unused tag (it also said `reuse` for `8acc5022` at its own commit then; since the pre-landing review an unlabelled image is never reused).

## MUT-445 — the desktop apps and the free web app retired (2026-10-26, ADR-203)

A removal: the deleted code's tests went with it (≈210 files: the local app's components, pages, hooks, Dexie and i18n key tests, the updater and release-files tests, 18 release-QA web areas). What changed in what stays:

| File | Kind | Count | What it proves |
|---|---|---|---|
| `scripts/__tests__/vite-config.test.ts` (+ snapshot) | Config | changed | the website build is snapshotted alone (no desktop mode, no PWA); the apex sends nothing back to the old host (`live`: only the AASA proxy); the old host's assets and `sw.js` are never redirected |
| `scripts/__tests__/check-bundles.test.ts` | Unit | changed | `src/lib/carryOver` passes the portal's rules (it ships in the portal only); the precache helpers are gone with the worker they read |
| `src/lib/__tests__/goHosted.test.ts`, `malafatSuggestions.test.ts` | Unit | trimmed | what the landing and the portal still call |
| `src/lib/i18n/__tests__/{loaderKeys,pluralCountKeys,craftFixKeys,core}.test.*` | Unit | trimmed | the website's surviving keys |
| `src/styles/__tests__/{brand,direction,layering}.test.ts` | Structural | trimmed | the deleted files leave the allowlists |
| `qa/specs/web/landing.spec.ts` `@web.landing.retired-paths` | Release-QA (dev server) | +1 | `/app`, `/app/clients?…` and `/download` land on the home page (`src/main.tsx`; Netlify's 301s in production) |
| `qa/specs/carry-over/carry-over.spec.ts` | Release-QA | rewritten | `records-file`: a records file the free app saved (written by the spec) restores with its counts, totals and Not carried list; `replace-existing` now carries from the old address |

**Not run:** the release-QA specs (no QA env was started for this change: `web.landing.retired-paths` and the carry-over app's two rewritten flows have not passed yet), and `public/sw.js` in a browser that has the old worker installed.

## MUT-437 — One purchase is one expense (2026-10-26, ADR-202)

The store contracts and the rule/read-tool tests were written first and watched failing (6 red before T3). The write-path tests (`mcp-write-tools.test.ts`, +15) were written right after the T4 code, not before it (disclosed). The refactor commit's proof is the existing inbox suites, unchanged.

| File | Kind | Count | What it proves |
|---|---|---|---|
| `server/src/expenses/__tests__/similarity.test.ts` | Unit | +2 | vendorMatch similar/different/unknown; Arabic vs Latin stays a match, marked different |
| `server/src/__tests__/mcp-read-tools.test.ts` | Route (real /mcp) | +4 | hasReceipt/canAttachReceipt/vendorMatch; the amount pre-filter finds one among 250; an inbox capture older than 205 newer ones is found (TD-258); an inbox note's vendor ranks first (D16); sweep covers file_inbox_entry |
| `server/src/__tests__/mcp-write-tools.test.ts` | Route (real /mcp + OAuth) | +15 | matched writes nothing (no vendor), same key then creates with notDuplicateOf, replays never self-match; similar vendor first and excluded ids dropped; 15 look-alikes come 10 then 5 then create (D12); another profile and the inbox block (D4); validation before the check (D17); two parallel calls → one created, one matched (D15); inbox destination checks too; AC2 statement-first then receipt attached, hasReceipt; file_inbox_entry files with the entry's source and grant audit, replays, receipt attaches to the returned id; filing matched then filed with notDuplicateOf (D13); NOT_FOUND / ENTRY_KIND_MISMATCH / lapse; a write-only grant gets no write tools (D14) |
| `server/src/repositories/__tests__/store-contract-inbox.ts` | Contract (memory + Postgres) | +1 | listMatchCandidates window edges, currency, amount, kind, person, cap with truncated |
| `server/src/repositories/__tests__/store-contract-expenses.ts` | Contract (memory + Postgres) | +1 | expenses.list amountMinor |
| `server/src/repositories/__tests__/store-contract-agent-lock.ts` | Contract (memory + Postgres) | 2 | runs for one person never overlap, another person's do; a throwing run releases the lock |
| `qa/specs/portal-selfservice/mcp.spec.ts` | Release-QA (live API) | +2 | statement-match; file-inbox-entry (filed, receipt uploaded, listed in the drawer) |
| Regression | Route + unit | unchanged/changed | inbox-filing, expense-capture-source, routes-vendors, inbox-isolation, route-security unchanged across the refactor; store-guard allow-list (35 methods) and inbox classification; add-expense/receipt specs read the new output |

## MUT-447 — Reports verdict API (2026-10-26, ADR-204)

| Test | Cases | What it proves |
|---|---|---|
| `server/src/summaries/__tests__/verdict.test.ts` | 23 | kept = Σ net; businessNet without a personal profile; two personal profiles and FIRM/shared lines; per-currency totals + one converted figure; no rates → converted null + busiest currency, base-only still filled; `convertToBase` rounding, JOD peg, missing rate; R4 base; usual median odd/even, calendar month only, 3-month floor, 7th-day rule, earlier data (D9), all-profiles-complete (D11), missing rate; `owedOf` open balance, overdue count, future Owed excluded; combined owed converted; review: retired currencies omitted and listed, empty profiles don't block usual, bigint median rounding, partial hides usual, label from held kinds; a retired-currency overdue entry is not counted |
| `server/src/summaries/__tests__/months.test.ts` | 2 | the 7th-day complete-month rule |
| `src/hosted/data/__tests__/reportsMonthParity.test.ts` | 9 | the portal's copy of the rule equals the server's (ADR-097 forbids importing it) |
| `server/src/__tests__/routes-verdict.test.ts` | 16 | no profile header; personal + owned firm; owned business, co-owned shared, another person's profile absent; BOOKKEEPER firm excluded; businessNet; unpaid Owed not in net; due installment posted so owed = organization summary (D3); FX down → 200 (D4); a failing profile named + reported; 422 END_BEFORE_START / RANGE_TOO_LONG (D5); defaults in the base profile's timezone (D12); API key → 403 PRINCIPAL_NOT_ACCEPTED; review: retired AED row → 200 + `omittedCurrencies`, unexpected FX error → 200 converted + reported once, INTERNAL failure → partial + reported (NOT_FOUND not reported), no profiles → 404, SUBMITTER excluded |
| `server/src/__tests__/billing-gate-routes.test.ts` | +2 | a LOCKED profile is left out and listed (`partial`) while a covered firm still counts; nothing is posted into the locked profile; the route is classified `person` |
| `server/src/__tests__/route-security.test.ts`, `writability-routes.test.ts` | pins | session-only surface gains the verdict; `lazyPostingOf` call sites gain one, `unguarded()` stays in middleware.ts; lazy posting on a person-level read is SYSTEM with an identity and refused without one |
| `src/hosted/local/__tests__/createLocalApp.test.ts` | +1 | signed out the verdict answers with the local profile owned; two reads identical (no posting locally, D10) |
| `src/hosted/local/__tests__/fx-outside-lock.test.ts` | +1 | a save never waits for a verdict whose FX fetch is stuck (fails without the fix) |

## MUT-449 — The verdict-glance contract (2026-10-26, ADR-207)

| Test | Cases | What it proves |
|---|---|---|
| `src/hosted/data/__tests__/verdict.test.ts` | +9 | Every file in `docs/contracts/verdict-glance` matches `glanceOf`, `isFirstRun` and `verdictAllLocked`, and there is one file per generator case. Drift was checked on purpose: editing one expected amount fails that case, and `--check` reports the file as stale. |
| `scripts/verdict-glance-fixtures.ts --check` | 8 files | The contract on disk is what `glanceOf` makes now. |

The phone side (`mutaba3a-flutter`) has `glance_test.dart` (the same 8 cases, the sha256 pin, C9 tolerance, outsideProfiles and period maths), plus the verdict model, repository, store, controller and screen tests and the `ios.reports.*` release-QA flows.

## MUT-448 — Reports Glance (2026-10-26, ADR-205)

| Test | Cases | What it proves |
|---|---|---|
| `src/hosted/data/__tests__/verdict.test.ts` | 24 | Two rows plus kept and owed (AC1). Five rows in API order, with the hero = the API's kept (AC2). Income-only (R3-5) and empty rows (R3-4). Came in only when non-zero. ≈ only with another currency, plus the shared tag. Unconverted rows stacked, never summed. Links only for readable profiles. Locked/failed rows named and left out. Hero: negative; ≈ + breakdown only when converted; inCurrencyOnly with no rate date; businessNet. Usual: above/below/about on a finished month, hidden while the month runs, on Week, when null, or when nothing was converted (DD1). Owed none and ≈ mixed. Footnote. First run (DD4). Shell picker (D8). All locked (D7). |
| `src/hosted/data/__tests__/verdictQueries.test.tsx` | 5 | No dates on the default view and a separate key (D4). refetchOnMount always + staleTime 10 s (D9). Not under a profile key. Disabled when all locked. Previous verdict kept, dimmed, while the next period loads. |
| `src/hosted/pages/__tests__/Glance.test.tsx` | 14 | AC1 rows/hero/owed with no profile header. A row links to the profile's Reports for the period, with amounts in `<bdi>`. Usual hidden while running, shown on a finished month. `back` survives stepping. Negative kept. Income-only and quiet rows named. Nothing owed. First run. All locked → LockedScreen with no request. Late 402 → LockedScreen. Refresh failure keeps figures + Retry (DD6). Error card with no data. Skeleton shape (DD5). Arabic RTL. |
| `src/hosted/components/reports/__tests__/reportsComponents.test.tsx` | +6 | The ≈ popover's rules, pinned before BreakdownButton was shared (D6). |
| `src/hosted/format/__tests__/reportFormat.test.ts` | 3 | `formatSigned`: +/− (U+2212), never a sign on zero, Arabic. |
| `src/hosted/shell/__tests__/HostedShell.test.tsx` | +3 | The icon opens `/reports?back=`, is lit on both report routes, and a second press returns. The shell keeps the back profile, and skips a locked one. |
| `src/hosted/shell/__tests__/pageMotion.test.ts` | +3 | A Glance row slides forward, Back slides back, and the icon's second press doesn't move. |
| `src/hosted/data/__tests__/filters.test.ts`, `api/__tests__/client.test.ts`, `analytics/__tests__/reportViewed.test.ts`, `scripts/__tests__/analytics-taxonomy.test.ts` | +5 | `parseGlance` drops an unsafe `back`. The verdict call carries no profile header. `layer` is glance/profile. Taxonomy 2.3.0 is pinned. |
| `qa/specs/portal/reports-glance.spec.ts` | 9 | Release-QA: two-profiles, five-profiles, arabic, local-mode, negative-month, row-drilldown, desktop-layout, first-run, owed-zero. `reports.first-run`, `reports.signed-out` and `shell.island` now reach a profile's Reports through the Glance. |

Review fixes (qa-reconcile, 2026-10-26):
- `verdict.test.ts`: +4 (`outsideProfiles`, `verdictAllLocked`, usual "about" under one unit, ≈ gap).
- `reportFormat.test.ts`: +1 (`formatReportDay` en and Levantine ar).
- `Glance.test.tsx`: +5 (an empty past period keeps the controls; a failed period keeps the controls; a staffed firm listed outside the total; staff-only 404 shows its firms; all counted locked → LockedScreen).
- QA: `portal.reports-glance.staff-firm`.

## MUT-417 follow-ups — in-place delete confirms, shared and kept colours (2026-10-27)

| Test | Cases | What it proves |
|---|---|---|
| `src/hosted/components/__tests__/InPlaceConfirm.test.tsx` | 5 | A group named by its sentence, Cancel focused, danger action. Confirm and Cancel callbacks. Escape cancels and never reaches a document listener. Busy disables the action only. `useConfirmStep` returns focus to the trigger. |
| `src/hosted/components/__tests__/ExpenseDrawer.test.tsx` | +2 | No `window.confirm`: the footer becomes a confirm naming the title and amount, and its Delete removes the expense. No title → the vendor is named; Escape cancels and keeps the drawer open. |
| `src/hosted/components/__tests__/ConversionDrawer.test.tsx` | 3 changed | The confirm names both legs (en and ar); Cancel and Escape send nothing and return focus to Delete. |
| `src/hosted/pages/__tests__/afterSave.test.tsx`, `ConversionsList.test.tsx` | 3 changed | The deletes go through the in-place confirm. |
| `qa/specs/portal/expenses.spec.ts`, `conversions.spec.ts` | 2 changed | Release-QA `@portal.expenses.delete`, `@portal.conversions.delete`: Cancel then Delete in place, and no browser prompt ever appears. |

## MUT-464 — seeded category names follow the viewer's language (2026-10-27, ADR-208)

| Test | Cases | What it proves |
|---|---|---|
| `server/src/expenses/__tests__/presets.test.ts` | +9 | One key per concept in every preset, one name never two keys, both languages and retired names resolve, retired names are never seeded, `presetNameKeys`; `displayCategoryNames` translates seeded names, keeps typed ones, and translates only the oldest of a cross-language pair. |
| `server/src/__tests__/routes-expenses.test.ts` | +5, 1 changed | Accept-Language beats the account locale (by quality, unknown tags ignored), Content-Language and Vary; typed and renamed names show as typed; POST/PATCH answer in the request language; 409 for the other-language twin, while a seeded row may take its own other name. |
| `server/src/repositories/__tests__/store-contract-expenses.ts` | +1 (memory + Postgres) | Both stores refuse a category that is an existing entry in the other language, even archived, and only within the profile. |
| `server/src/__tests__/mcp-read-tools.test.ts` | +1 | `list_categories` names seeded categories in the account language. |
| `server/src/vendors/__tests__/keys.test.ts` | +1 | The automatic Other is the preset key in either language. |
| `src/hosted/api/__tests__/client.test.ts`, `i18n/__tests__/HostedLanguageProvider.test.tsx` | +2 | Every call carries the portal language once set, and it follows a switch and an adopted account locale. |
| `src/hosted/data/__tests__/reportQueries.test.tsx` | +1 | `expenseCategoriesKey` differs by language and archived, and stays under the profile's category prefix. |
| `src/hosted/local/carryOver/__tests__/replay.test.ts` | +1 | A backup category that is the seeded entry in the other language files its expense under the seeded one. |
| `qa/specs/portal/expenses.spec.ts` | +2 | Release-QA `@portal.expenses.categories-follow-language`, `@portal.expenses.renamed-category-keeps-name`. |

## MUT-457 — the phone minimum build from Terraform (2026-10-27)

| Test | Cases | What it proves |
|---|---|---|
| `server/infrastructure/terraform/tests/min_build.tftest.hcl` (new; mocked Google + random) | 7 | Nothing set: none of the five env vars, today's gate unchanged. Set floors reach Cloud Run as exactly those strings. `min_build_check_disabled = true` sends `"true"`; `false` sends nothing. A recommended build below its floor, or without one, fails the plan; a 0 floor fails validation. |
| `server/src/__tests__/config.test.ts` | +5 | `MIN_BUILD_CHECK_DISABLED="false"` keeps the gate on (it used to switch it off); `1`, `yes`, `TRUE` and empty refuse to boot. |

## MUT-463 — the API listens where HOST says (2026-10-27, ADR-210)

| Test | Cases | What it proves |
|---|---|---|
| `server/src/__tests__/config.test.ts` "listen address" | 12 | HOST unset by default; `127.0.0.1`, `::1`, `0.0.0.0`, `::` accepted; `''`, `localhost`, a machine name, `256.1.1.1`, `host:port`, `[::1]`, a leading space each refuse to boot, naming HOST. |
| `server/src/__tests__/listen.test.ts` | 3 | Real sockets through `startServer` (the function `index.ts` uses), port 0. HOST=127.0.0.1: bound to 127.0.0.1, answers 200; a connect to the machine's LAN IPv4 is refused (skipped when there is none). HOST unset: bound exactly where a bare `net` server binds by default (`::` on dual-stack), so a default of `0.0.0.0` fails. Checked by mutation: both regressions turn the suite red. |
| `qa/support/port-check.mjs` | probe | Not in a suite (QA tooling): a scratch probe showed it refuses when a server holds the port on `::`, `::1` or `127.0.0.1`, and passes when the port is free (review D1). |
| Release-QA, `portal-selfservice` | 2 specs run | `@portal-selfservice.passkeys.add` and `.sign-in` pass (2026-10-27, d88a7a14, again at 0872e3d1 with the port check): the harness's API on 127.0.0.1 still serves the `http://localhost:8791` origin to Chromium. While up: `lsof` shows `127.0.0.1:8791`, `curl` 127.0.0.1 and localhost answer 200, the LAN address is refused, and the listening log says `"address":"127.0.0.1"`. No `portal-live` run (review D6). |

## MUT-472 — placeholder secrets refused at boot (2026-10-27, ADR-211)

| Test | Cases | What it proves |
|---|---|---|
| `server/src/__tests__/config.test.ts` | +8 | The `.env.example` placeholder is refused as each of the five secrets, with a `ConfigError` naming the variable; the admin token exactly as `.env.example` ships it (read from the file) is refused; the prefix matches in any case; a real secret with `replace-with-` later in it still boots. |

Manual check: `npx tsx --env-file=.env.example` loading `loadConfig` reports both shipped placeholders (admin token, pepper) and does not boot.

## MUT-471 — the min-build release guard (2026-10-27)

| Test | Cases | What it proves |
|---|---|---|
| `server/src/scripts/__tests__/release-guard.test.ts` "guard_min_build_release" | 17 | Matching values pass. Drop, lower, raise and add of a floor, drop of a recommended build, kill switch off and on: each refused unnamed (the message names the env var and the tfvars variable), passes named. A live `"false"` counts as a value. A partial name list refuses and prints the whole override; a floor and its recommended build need both names; an unknown name refuses; an unused one warns. One console expression on `local.min_build_env` with the release's var files, against a fake console that answers only the last stdin line (like TF 1.15). First deploy passes; unreadable console, wrong word count, `tonumber(null)`, `false`, a non-numeric or secret-backed live floor, a gcloud error: refused. `SKIP_MIN_BUILD_GUARD=1` calls nothing. |
| same file, "deploy.sh wires the min-build guard" | 1 | Runs before `ensure_bootstrap` and inside `guard_release()` (steps 3, 4, rollback). |
| Manual | 2 | The expression in the real module (scratch copy, TF 1.15.4): `"unset unset unset unset unset"` with nothing set, `"unset 12 unset 13 true"` with Android floors and the kill switch. The guard under macOS `/bin/bash` 3.2: refuses unnamed, passes named. |

## MUT-468 — the mail frame (ADR-214)
| Level | Where | What it proves |
|---|---|---|
| Unit | `server/src/email/__tests__/templates.test.ts` | the MUT-359 rules unchanged (regression contract, eng review D3); with an art origin, exactly the header and chip pictures from `/mail/v1/` named in `look.ts`, each with alt and size; links only the passed-in ones, the art and Privacy in the mail's language; hidden preview line before one `<h1>`; recipient in the footer, escaped; 13 × 2 subjects word for word; < 100 KB; 7:1 for every text/background pair; details panel only for passkey and closing, also in the text part; Arabic `-rtl` art; plain digest |
| Unit | `server/src/email/__tests__/look.test.ts` | every customer mail has a look, the digest none; every named PNG ships in `src/hosted/public/mail/v1`, PNG signature, < 40 KB; alt text in both languages |
| Unit | `mailer.test.ts`, `config.test.ts`, `portal.test.ts`, Terraform `domain.tftest.hcl` | the mailer passes recipient and origins; `WEBSITE_ORIGIN` is an https origin only; production mail needs `PORTAL_ORIGIN`; `/mail/` hits immutable, misses fall to the SPA shell; Terraform sets `WEBSITE_ORIGIN` at stage live |
| Browser | `qa/specs/portal-selfservice/mail.spec.ts` (`@portal-selfservice.mail.mail-frame`) | the Arabic signup mail from the live API's outbox: RTL, art loaded from the portal, immutable PNG, images off still reads, the button opens /setup |
| Manual | `npm --prefix server run mail:preview -- --send <inbox>` | Gmail web and app, Apple Mail light and dark, Outlook web and desktop, images on and off |

## MUT-488 — summaries keep a matter's other-currency Owed in its own currency (2026-10-27, ADR-218)

| Test | Cases | What it proves |
|---|---|---|
| `server/src/__tests__/income-routes.test.ts` "MUT-488: an Owed in another currency on a matter…" | 1 | A 500 ILS and an 80 USD Owed on one ILS matter. Customer summary: the ILS block and the matter's row show 500.00; the USD block shows 80.00 with no project row. Project summary: posted and outstanding 500.00. The organization summary agrees per currency. Red before the fix (ILS 580.00). |
| Manual, on a throwaway merge with `feature/mut-478-customer-statement` | 1 | With an 80 USD Owed added to the ILS project of the statement's AC1 ledger, closing balance = summary outstanding − unallocated holds in ILS and in USD. Without the fix ILS fails (566.00 vs 646.00). Not committed: the statement isn't on this branch. When both land, add the case to `customer-statement.test.ts` AC1. |

## MUT-482 — the oldest overdue due date per customer in the summaries (2026-10-27, ADR-219)

| Test | Cases | What it proves |
|---|---|---|
| `server/src/summaries/__tests__/compute.test.ts` "oldest overdue due date (MUT-482)" | 3 | `dayBucketOf` places overdue / due today / not yet due, and none for settled, fully paid+credited and a not-yet-counting Owed; `oldestOverdueDueDate` takes the earliest, keeps a part-paid one, drops paid or credited in full; over every subset of a 6-receivable pool it is null exactly when `bucketize` gives 0 overdue. |
| `server/src/__tests__/routes-m6.test.ts` "oldest overdue since (MUT-482)" | 3 | AC1–AC3 on both summaries at a 27 Oct clock: 1 Jun / 148 days; part paid stays; June paid in full → 1 Sep / 56; all overdue paid → null with overdue 0.00. Per currency: ILS and USD blocks each carry their own date. AC4: the org summary's repository-call count is the same for 1 and 5 overdue customers (test-only counting Proxy). |
| `server/src/__tests__/income-routes.test.ts` "MUT-482: a matter’s Owed in another currency…" | 1 | A USD Owed on an ILS matter dates the USD block (11 days) and the ILS Owed the ILS block (7), and the org rows agree with the customer blocks. |
| `routes-m2..m8` version pins | 6 | AC5: API_VERSION and the OpenAPI `info.version` are 1.82.0-mut482. |
| `qa/specs/portal-selfservice/summaries.spec.ts` `@portal-selfservice.summaries.overdue-since` | 1 | On the live dev API with an API key: 148 days, then 56 after the older one is paid, on both summaries. |

## MUT-484 — transparent mail art (v2)
| Level | Where | What it proves |
|---|---|---|
| Unit | `server/src/email/__tests__/look.test.ts` | every served PNG is 8-bit RGBA non-interlaced, under 40 KB, alpha 0 at its corners (and mid-edges for headers); the PNG reader sees v1's opaque corner as 255 (control); every v1 file matches its pinned SHA-256 and v1 holds exactly those files |
| Browser | `qa/specs/portal-selfservice/mail.spec.ts` | the signup and account-ready mails load their art from `/mail/v2/` on the QA portal |
| Manual | `server/scripts/mail-preview.sh --send <inbox> --yes`, after the release | Gmail, Outlook (Mac, web) and Apple Mail, dark and light: no pale squares; halo and pastel chip circles as designed |

## MUT-478 — the customer statement and receivable numbers (ADR-217)
| Level | Where | What it proves |
|---|---|---|
| Unit | `server/src/statements/__tests__/build.test.ts` | the balance runs oldest first; closing = outstanding − unallocated; for four periods opening + debits − credits = closing with each running balance following; `from` folds into the opening balance; a reversal's two lines net to zero; a capture undo is left out; a split payment shows only its allocation per project and each project closes at its outstanding; a correction moves the balance by the difference; an Owed dated ahead appears on its day; origins (N of M, retainer month, contingency fee), status and days overdue; stable order with a payment before its reversal; 1,000 lines paged with the same opening and totals on every page; foreign cursors refused |
| Unit | `server/src/payments/__tests__/numbering.test.ts` | CHG-YYYY-NNNN; the backfill order (org, posting year, posting date, posted at, id) and where each counter resumes |
| Route | `server/src/__tests__/customer-statement.test.ts` | AC1–AC9 over the in-memory store: summary parity, period identity, correction, reversal, split payment, 422/404s, unique numbers on `GET /v1/receivables`, 1,000 lines across 4 pages twice in the same order, the pinned version |
| Local mode | `src/hosted/local/__tests__/migrations.test.ts`, `format-fingerprint.test.ts` | 8 → 9 numbers a device's receivables in posting order and numbering resumes after them; `recs.number` in the fingerprint |
| Postgres | `server/src/repositories/__tests__/migration-mut478.test.ts` | backfill per organization and posting year in (postingDate, postedAt, id) order with counters resuming; the previous revision's insert (no number) is numbered by the trigger; a sent number is kept; a duplicate is refused; the result matches `schema.prisma` |
| Postgres + memory | `server/src/repositories/__tests__/store-contract-mut478.ts` | numbers at all three posting sites (installment, retainer charge, Owed), a repeated post keeps its number, another organization counts from 1; `statementSources` returns one customer's rows in one currency with reversed payments and every allocation |
| Browser/API | `qa/specs/portal-selfservice/malafat-money-api.spec.ts` (`@portal-selfservice.malafat-money-api.statement`) | the statement over HTTP with an integration key: lines, numbers, balances |

## MUT-441 — our own server reads receipts (ADR-220)
| Level | Where | What it proves |
|---|---|---|
| Unit | `server/src/receipts/extract/__tests__/extract.test.ts` (+ `fixtures.ts`) | table-driven from the MUT-253 fixture manifest plus hand cases: Arabic-Indic and Persian digits, RTL totals, Arabic decimal comma, a lost decimal point never filled, subtotal vs total, the arithmetic cross-check, the JOD three-decimal rule (and a single three-decimal amount not guessed), ח.פ check digit, under-threshold fields omitted (AC2) |
| Unit | `server/src/receipts/extract/__tests__/merge.test.ts` | fill-absent: a present field is never changed (AC3); an all-present suggestion is SKIPPED; `readerVersion` only when the server supplied a field |
| Unit | `server/src/receipts/__tests__/ocr-client.test.ts` | the sidecar contract, terminal vs retryable codes, ID token only on https, a malformed and a truncated body leave as `OcrReadError` with no text for the logger or `report()` (AC5) |
| Unit | `server/src/receipts/__tests__/dispatchers.test.ts` | Cloud Tasks: one named task per attempt with an OIDC token and no `X-Job-Token`, ALREADY_EXISTS is success; inline: after the response, once per attempt while queued, failures swallowed, `QA_READ_DELAY_MS` waits before the read |
| Unit | `server/src/__tests__/config.test.ts` "the server reads receipts (MUT-441)" | `SERVER_OCR` only "true", needs `OCR_URL` (https or local http); production/staging need `READ_QUEUE` + `API_ORIGIN` + `READ_INVOKER_SA`; the audience defaults to `API_ORIGIN`; `QA_READ_DELAY_MS` 0–60000, refused in production and staging |
| Route | `server/src/__tests__/routes-receipt-reading.test.ts` | `complete` sets PENDING in its own UPDATE and reads inline only with the flag, the grant and no full suggestion; null uploader and all-present → SKIPPED; a failed enqueue still answers 200 PENDING and the sweep asks again; OIDC only (missing, wrong audience, unknown email and `X-Job-Token` refused); a retry during a live lease is a no-op 200; deleted → SKIPPED; approved or filed during the read → writes nothing (F8); a person's edit during the read is kept (AC3); vendor from a saved registration no.; unreadable → FAILED, no retry; timeout → 503, 3 attempts or 30 min → FAILED; the sweep re-asks by attempt-named task and never reads; no sidecar or store text in logs or Sentry (AC5); granting `receipt_reading` queues the person's To-review receipts once, nothing with the flag off (R5) |
| Route | `server/src/__tests__/routes-receipts.test.ts`, `user-features.test.ts`, `auth/__tests__/store-guard.test.ts` | approve, file and PATCH …/suggestion keep the server's fields and add only absent ones (R7); `capture` scanned/photo and `reading` null until read; `receipt_reading` is a feature; the read-job store methods stay off the guarded store |
| Store | `server/src/repositories/__tests__/store-contract-receipt-reading.ts` (memory + Prisma) | claim, finish, sweep and backlog on both stores, the partial index's query shape |
| Wire | `server/src/receipts/__tests__/reading-wire.test.ts`; `routes-m2..m8` version pins | `reading` per state, `capture` hint; API 1.84.0-mut441 |
| Python | `server/ocr/tests/` (pytest) | golden reads of 5 fixtures; 40 MP bomb PNG and 300-page PDF refused as `unreadable`; the 30 s deadline; no network (socket blocked; CI also runs under `--network none`, AC4); no receipt text in logs (AC5); bidi and PDF text-layer reordering |
| Licences | `server/ocr/check_licenses.py` (CI) | every package and model listed with a commercial-safe licence; exactly the two accepted LGPL-2.1 components (AC7) |
| Terraform | `server/infrastructure/terraform/tests/receipt_ocr.tftest.hcl`; `server/src/scripts/__tests__/receipt-ocr-egress.test.ts`, `receipt-ocr-release.test.ts`, `rollback.test.ts` | off by default creates nothing; invoker only the API's SA; the OCR SA has no roles; egress locked (ALL_TRAFFIC, no NAT, deny-all); the release builds and the rollback pins `receipt-ocr:<sha>` |
| Portal | `src/hosted/pages/__tests__/Receipts.test.tsx`, `src/hosted/local/__tests__/receipts.test.ts` | polls while pending and stops at 2 minutes; "Reading the receipt…"; untouched fields fill, typed and typed-then-cleared ones stay, nothing fills while Approve is in flight; failed shows nothing; local mode never polls (AC8) |
| Landing | `src/pages/landing/__tests__/PrivacyPolicyPage.test.tsx` "reading receipts" (en, ar) | the draft AC9 copy |
| Benchmark | `server/ocr/bench/run.py` (manual) | AC1 per language on the synthetic set, AC6 warm p95 and cold start; `.claude/designs/mut-441-bench.md` |
| Browser | `qa/specs/portal-selfservice/receipts.spec.ts` `@portal-selfservice.receipts.server-reading` | on the live dev API with the real sidecar: upload a photo, the card says "Reading…", the review page says "Reading the receipt…", then 52.470 JOD and 2026-06-25 fill in, marked from the receipt |

## MUT-540 — sideways photos, card slips under their label, amounts one engine drops (ADR-244)
| Level | Where | What it proves |
|---|---|---|
| Unit (pytest) | `server/ocr/tests/test_orientation.py` | the score and the triggers (few sure characters, tall boxes, specks ignored); the turn undoes OSD's counter-clockwise report (gray and RGB); OSD failure or a non-quarter turn keeps the first read; D9's keep rule (strict gain, 20 characters, sideways-vs-upright 0.8×); one OSD call and one re-read; the deadline reserve with pages still to read; a failing turned read keeps the first; `OCR_ORIENTATION=0` |
| Golden (pytest, engines) | `server/ocr/tests/test_golden.py` | syn-001/009/025 (ar, he, en) turned 90° and 270° with no EXIF read their total and date; an upright photo never calls OSD |
| Unit (pytest) | `server/ocr/tests/test_units.py` "MUT-540" | the frame-slant rule (a receipt torn on a slant and cut by the frame is cut out, not warped; cut at both ends, keystoned, or turned inside the frame: warped); the Arabic dropped amount kept, never twice (also from a row an earlier line claimed); Hebrew lettered boxes: whole-word dates and amounts only, never glued, never claiming a line (p16's date), a sure Tesseract digit word stays; settings defaults and env |
| Unit (vitest) | `server/src/receipts/extract/__tests__/extract.test.ts` "MUT-540" | E1 on labelled and amount-only rows, never litres or price-per-litre rows, thousands kept; E2 the yod fold and its exceptions (loanwords, Arabic names, glued abbreviations); E3 the join and every refusal (own amount whole/decimal/O-garbled, item row, far row, VAT table, riding-high amounts, two pairs in a row, a tall label box); E4 the lone slip and every split sign (cash, change, second slip, voucher, credit note, cheque, Bit, points, another card, Arabic cheque, balance, deposit, refund, cancel), a tender equal to the slip, the switch; `מס' תאגיד` labels and `תאגיד המים` not |
| Unit (vitest) | `reader-buyer-memory.test.ts`, `receipts-reread.test.ts` | the stamp `-3`; `--reader-below 4` refused |
| Licences | `check_licenses.py` (AC7 test) | the osd row |
| Benchmark | `server/ocr/bench/run.py --real-detail --port 8197 --compare <main>` (+ `--rescore … --no-lone-slip`, `--env OCR_ORIENTATION=0`) | the D8 gate on 50 synthetic + 54 real receipts: 0 fields lost vs main; real total 34 (32), date 34 (32), reg. no. 13 (11), wrong and confident 7 (7); synthetic as main, warm p95 1.14 s. |

## MUT-514 — no confidently wrong receipt fields (ADR-241)
| Level | Where | What it proves |
|---|---|---|
| Unit | `server/src/receipts/extract/__tests__/extract.test.ts` "MUT-514: no confidently wrong fields" | V1 the `לפנ'`/`לפנ׳`/`לפנ’` row with the amount glued on is the subtotal and VAT is total − subtotal over a misread VAT row; a fuel receipt without a total fills neither; V2 `Total to VAT`; V3 the total on a `(VAT)` row; over 20% or unconfirmed (USD, no rate) never; the shekel rate confirms a read VAT; V4 one-digit VAT; a service charge stays out of VAT; 16% shekel only when printed; a VAT row joined with the subtotal row; T2 cash/change and `סה"כ שולם`; T3 tips, and labels lost with two loose rules disagreeing; instalments (and a single-payment card slip kept); T1 a confirmed balance over a misread total; agorot rounding; B1/B2 `לכבוד` block, `טל' לקוח` repeated outside, `السيد/ة` and `السيداة`, `buyerIds` seeded, copy labels not blocks; D1 the upload window, D2 the glyph guard (`|` kept), OV-2 an excluded date still disagrees; O1 an address row, O2 Authorized Dealer |
| Unit | `server/src/receipts/extract/__tests__/buyer.test.ts` | block boundaries (money row, table header, total/date label, five rows, never the phone label), non-labels, every label kind; normalisation (+972, 00972, eight-digit pad); the learned set less vendor-read numbers, nothing from frequency |
| Unit (memory store) | `server/src/receipts/__tests__/reader-buyer-memory.test.ts` | the read job saves `readIdentifiers` (also when it adds no field), stamps `-2`, passes `receivedOn`, learns per organization from an earlier block, never a number an earlier read filled as the vendor's |
| Storage contract (memory + `test:db`) | `store-contract-receipt-reading.ts` "MUT-514" | `finishRead` DONE keeps the identifiers with or without a suggestion, FAILED writes none, `list` carries them back |
| Unit | `extract.test.ts` "pre-landing review: never a new wrong field (MUT-514)" | each reproduced review break: total paid beside change, rounding vs exact, a card balance, a tip as VAT, a bare phone after the buyer's, a block heading the receipt, an exempt dealer's ת.ז, customer service / walk-in, a mislearned number unlearned, `Studio 54 Bar`, total before tip, split slips and the VAT share, a page count; plus the Paz replica (265.38 glued, 47.71 misread) |
| Unit (memory store) | `src/scripts/__tests__/receipts-reread.test.ts` | the re-read command: a dry run writes nothing; applied, a receipt first claimed over 30 minutes ago is read again (not FAILED), its QR field kept, audited; approved, filed, current-reader, client-filled and ungranted receipts untouched; an edit in between wins; a vendor-list name dropped with its server-read registration no.; a re-read that adds nothing not picked again; a generation above the current reader refused |
| Storage contract (memory + `test:db`) | `store-contract-receipt-reading.ts` "listServerReadToReview and resetForReread" | listed only when server-stamped, not PENDING; reset guarded on the version; the read state starts over; the sweep finds it |
| Benchmark | `server/ocr/bench/run.py --rescore … --compare <main>` / full run on port 8197 | the D8 gate: no field right on main is lost (synthetic + real); AC1: 0 wrong amount/date/currency except 3-p31 (D7), ≤ 3 TD-294 secondary; AC4: amount ≥ 26/46, date ≥ 29/47, synthetic 0 wrong, warm p95 < 5 s |

## MUT-504 — real Hebrew receipts (ADR-229)
| Level | Where | What it proves |
|---|---|---|
| Unit | `server/src/receipts/extract/__tests__/extract.test.ts` "real receipt patterns (MUT-504)" | a sure date beside a junk box; a labelled amount needs a sure label; a toll bill's issue date over a billing period, a validity date and an older payment, subtotal + VAT with `מצ"מ`; disagreeing dates and a billing period leave the date empty; a till total whose label OCR lost (read three times, or two printed amounts adding up to it); one amount printed many times can't out-vote; the card slip's `סכום עסקה`; the VAT on a joined row; a statement has no total; an unsure strict rule doesn't block a sure loose one; `17-פבר-26`, `5 נוב' 2026`, `17-Feb-26`; the `מצ"מ` fold leaves `בע"מ`; a long top row isn't the vendor |
| Python | `server/ocr/tests/test_units.py` | on a Hebrew page RapidOCR's sure digits replace Tesseract's unsure words, uncovered words stay, sure Tesseract digits stay, unsure RapidOCR digits don't replace; other scripts unchanged; two complete amounts aren't joined |
| Python | `server/ocr/tests/test_caps.py` | a visible text layer is read as text; an invisible one (render mode 3) is rasterised |
| Unit | `extract.test.ts` "pre-landing review: never a wrong total or date" | each reviewer-reproduced input: disagreeing totals, discount, cash tendered, one-row repeats, VAT rate as VAT, price as year, split card slips, due dates, two labelled dates, 0% VAT line, discount total, long top row, 3,000 amounts under a second |
| Python | `test_units.py`, `test_caps.py` (review) | no duplicated digits under a taken box; kept digit words keep their confidence; a visible stamp over hidden OCR, clip-mode text, and a failing check all rasterise |
| Benchmark | `server/ocr/bench/run.py --real-detail` (manual, port 8197) | real set: AC1 fields 0 wrong, Hebrew amount ≥ 6/10 and date ≥ 6/10 (AC2); synthetic not worse (AC3); warm p95 < 5 s (AC5) |

## MUT-491 — receipts on a new expense (ADR-221)
| Level | Where | What it proves |
|---|---|---|
| Unit | `src/hosted/data/__tests__/receiptUpload.test.ts` | an expense upload starts on the expense, PUTs without cookies and completes; a failed PUT deletes the PENDING row; a refused complete deletes it (a failed delete keeps the original error); a lost complete keeps it; a refused start sends nothing else |
| Unit | `src/hosted/data/__tests__/receiptHooks.test.tsx` | `useAddReceipt` refreshes the expense and the Receipts tab's lists and counts, after a failure too |
| Component | `src/hosted/components/__tests__/ReceiptPickButton.test.tsx` | several files per pick; a refused file shows the existing message and the good ones stay; Remove; an 11th file is not queued and is named; a refused file plus one over the cap names both in one toast |
| Component | `src/hosted/components/__tests__/ReceiptUploader.test.tsx` | incoming files upload one at a time and settle once; a failed one stays with Upload again and Remove (no toast) and its PENDING row is deleted; a lost complete shows READY once listed; edit mode takes several files |
| Component | `src/hosted/components/__tests__/ExpenseDrawer.test.tsx` | no receipts: as before; with receipts: one POST, the flip, uploads to the new id, close when all landed; a second Save in flight sends no second POST; a failure keeps the edit drawer open; unmounting mid-upload closes nothing later (fails without the mounted guard); no receipts without `onCreated` |
| Page | `src/hosted/pages/__tests__/ExpensesList.test.tsx` | the real drawer and router: a failed PUT leaves `?expense=e1`, the other receipt READY, one POST |
| Local mode | `src/hosted/local/__tests__/receipts.test.ts` | signed out, a PENDING receipt whose file never arrived deletes (204) and the expense lists none |
| Browser | `qa/specs/portal/expenses.spec.ts` (`@portal.expenses.create-with-receipt`) | a text file refused; PDF + JPEG, JPEG removed, Save: one POST, one start/PUT/complete, the drawer closes, reopening lists the PDF; a failed PUT leaves the new expense open at `?expense=` and Upload again lands it; 11 picked: 10 listed, the 11th named, Add receipt off, Cancel sends nothing |
| Browser | `qa/specs/portal/expenses.spec.ts` (`@portal.expenses.create-with-receipt-arabic`) | in Arabic: right to left, الإيصالات / إضافة إيصال, the Arabic refusal toast, a Latin filename in its own `<bdi>` with إزالة and تُضاف عند الحفظ. |

## MUT-480 — lower a fixed fee (ADR-222)

| Level | Where | What it proves |
|---|---|---|
| Unit | `server/src/agreements/__tests__/reduce.test.ts` | the plan: latest first, boundary voids, partial lowering per VAT treatment, credits latest posting first at each receivable's treatment, refusals (AMOUNT_INVALID, REDUCTION_EXCEEDS_OPEN with maximum, USE_CANCEL), the VAT-exclusive gap as roundedBy; `amountForGrossAtLeast` swept over every gross 1..20000 at 17 % and 18 % |
| Store contract | `server/src/repositories/__tests__/store-contract-mut480.ts` (memory + Prisma) | reduce writes lowered/voided lines, credits with reasonCode, totals, version and a REDUCTION row; stale with nothing written on any moved agreement, installment or receivable (including rollback of an earlier write); E1: a post on the old version posts nothing and the next one bills the lowered amount; concurrent post vs reduce and payment vs reduce never over-bill or over-settle |
| Route | `server/src/__tests__/agreement-reduce.route.test.ts` | AC1–AC5 (AC6: the pinned 1.85.0-mut480 literals in routes-m2..m8), `to` = `by`, E2 reason outside the token, idempotent replay, audit counts, R1 lazy posting first, D5 rounding over HTTP, NOT_FIXED / AGREEMENT_CANCELLED / 404, detail `credited`/`effectiveTotal`, statement `reasonCode`, O4 trigger answers, the credit route's optional reasonCode |
| Local mode | `src/hosted/local/__tests__/migrations.test.ts`, `format-fingerprint.test.ts` (everyRecord lowers a fee) | 9 → 10 fills the new fields; the store restores; the fingerprint sees every new field with a value |
| Release-QA | `qa/specs/portal-selfservice/malafat-money-api.spec.ts` `@portal-selfservice.malafat-money-api.reduce` | Malafat previews and commits a reduction past the unbilled amount on a live API, then reads the agreement and statement |

## MUT-481 — a receipt number on payments (ADR-223)

| Level | Where | What it proves |
|---|---|---|
| Unit | `server/src/payments/__tests__/receipt-number.test.ts` | D3 (trim, 64/65, blank, control characters, Arabic/Hebrew) and D1 (absent/null/value × with/without a replaced payment) |
| Store contract | `server/src/repositories/__tests__/store-contract-mut481.ts` (memory + Prisma) | stored; exact filter, never across organizations; `setReceiptNumber` on the version, stale with the record, REVERSED told apart, not_found for another organization |
| Route | `server/src/__tests__/payment-receipt-number.route.test.ts` | AC1 with/without and 422; AC2 on the payment, the list, the filter and both statement lines; AC3 a correction keeps, changes or clears it (audited as carried); D5 PUT set/clear/no-op repeat/409 VERSION_MISMATCH/422 without If-Match/409 ALREADY_REVERSED/404; D6 a capture reads null. AC4: the pinned 1.86.0-mut481 literals |
| Local mode | `migrations.test.ts` (10 → 11), `format-fingerprint.test.ts` (everyRecord adds a Malafat payment with a number) | |
| Release-QA | `@portal-selfservice.malafat-money-api.receipt-number` | record with 2041, find it, correct it and keep it, set 2050 later, read both statement lines |

## MUT-479 — approve a fee proposal with the full agreement (ADR-224)

| Level | Where | What it proves |
|---|---|---|
| Unit | `server/src/proposals/__tests__/draft.test.ts` | type and agreed amount per kind, the body each kind composes from, the stored draft (schemaVersion, JSON only), draftChanged (order-blind, null without a draft), the token parts |
| Store contract | `server/src/repositories/__tests__/store-contract-mut479.ts` (memory + Prisma) | draft and agreementType through get/list/open lookup; a null draft; the stored draft never handed out; a retainer created with approveProposal approves it; two racing approvals make one agreement |
| Route | `server/src/__tests__/fee-proposals-full-approve.test.ts` | AC1 30/70 with MANUAL; AC2 retainer start month and charges due, audits; AC3 PREVIEW_STALE (edit, midnight) and PROPOSAL_NOT_OPEN at preview and approve; AC4 1.87.0-mut479 and the schemas; create refusals (PERCENTS_DO_NOT_SUM, VAT_RATE_MISSING, DRAFT_CONFLICT, AMOUNT_REQUIRED, FIXED + contingency); contingency approve; edit at approval (draftChanged); legacy proposal; PREVIEW_TOKEN_REQUIRED; idempotent replay; R1 DRAFT_REQUIRED; D3 summaries; review: AGREEMENT_TYPE_MISMATCH / PRICING_BASIS_MISMATCH at preview and approve, DRAFT_REQUIRED for any draft, DRAFT_CONFLICT for a legacy previewToken |
| Retainer extraction | `routes-m3.test.ts`, `routes-m5.test.ts`, `server/src/retainers/__tests__/*` | unchanged behaviour of `POST /v1/retainers` (version literal only) |
| Migration | by hand on `mutaba3a_test_mut479` | backfill CONTINGENCY where terms are set; the CHECK refuses RECURRING with terms |
| Local mode | `migrations.test.ts` (11 → 12), `format-fingerprint.test.ts` (everyRecord: a retainer proposal with a draft) | |
| Release-QA | `@portal-selfservice.malafat-money-api.proposal-any-schedule` | 30/70 proposal, preview, approve; retainer proposal left out of `proposed`, then approved with the previewed charges |

## MUT-483 — firm period totals (ADR-227)

| Level | Where | What it proves |
|---|---|---|
| Equivalence (R1) | `server/src/statements/__tests__/legacy-equivalence.test.ts` + `legacy-build.ts` | the extracted `buildStatement` returns exactly what the frozen pre-extraction copy returns (lines with all fields, ids, atMs, rank; opening, totals, closing; every encoded cursor), over 500 driven organizations, every customer × currency × project view, random periods and page sizes walked to the end; every kind of driver write happened |
| Driver (R2) | `server/src/statements/__tests__/ledger-driver.ts` | organizations from real writes: HTTP routes with a key (fixed DATE/IMMEDIATE/MANUAL, retainer, contingency, outcome and its correction, payments explicit or by strategy, allocate later, reverse, credits with any effectiveDate, reduce, MUT-443, MUT-444, manual trigger) and a person's session-only writes through their store methods (Owed incl. ahead, captures with and without a client, undo, redates, void); seeded mulberry32; clock near local midnight |
| Unit (R10) | `server/src/statements/__tests__/lines.test.ts` | the four predicates (incl. the `updatedAt` fallback and a 22:30 UTC reversal dated next day in Asia/Jerusalem); entry ids, dates, atMs, ranks; `${paymentId}:reversal` and `${allocationId}:reversal`; the cursor's literal base64url |
| Unit (R1) | `server/src/statements/__tests__/build.test.ts` ("line edges (MUT-483)") | reversal near midnight, `reversedAt` null, project reversal ids, a soft-deleted receivable |
| Unit | `server/src/statements/__tests__/period.test.ts` | one row per §3.3 event (unallocated, reversal within and across periods, capture undo and redate, MUT-443, MUT-444, MUT-100 outcome correction, MUT-480 and back-dated credits, credit before its charge, Owed redate/undo/ahead/paid early, IMMEDIATE ahead, DATE and retainer dates, timezone change, clientless) and the block rule; over 500 driven organizations: AC2 with both ends computed from the lines, AC1 against the frozen builder summed over customers plus clientless lines, continuity, the anchor to outstanding − unallocated |
| Store contract | `server/src/repositories/__tests__/store-contract-mut483.ts` (memory + Postgres) | live receivables, their credits, payments of every status incl. clientless and undone; exact narrow field sets; the currency filter; no other organization; lines = statements' + clientless, same in both stores; a MUT-444 released allocation makes no line |
| Route | `server/src/__tests__/period-summary.route.test.ts` | AC1 month by month over a year of real writes against Σ statements (+ the clientless payment); exact November, February, May and the midnight bounce; AC2 + continuity + the anchor; AC3 403 scope, key = session = device session, another organization; AC4 version and security; defaults (to = month end), DATE_INVALID, END_BEFORE_START, RANGE_TOO_LONG, unknown currency, zero block; lazy posting in its own month as API_KEY or SYSTEM; a refused request posts nothing; the log line |
| Pins | `writability-routes.test.ts`, `route-security.test.ts`, version literals | lazyPostingOf call sites, LAZY table, session-read inventory 39, SESSION_OPERATIONS, 1.90.0-mut483 |
| Local mode | `src/hosted/local/__tests__/createLocalApp.test.ts` | the route answers signed out over the memory store |
| Release-QA | `@portal-selfservice.malafat-money-api.period-totals` | the §10 scenario, each AC its own step: this month 600 / 2,680 / 1,050 / 720 / 300 / 420 / 1,210 / 1,810, last month 0 / 1,000 / 400 / 0 / 600; re-run `statement` and `agreement-correct` (refactor and version pin) |

## MUT-444 — correct an agreement's terms after posting (ADR-226)

| Level | Where | What it proves |
|---|---|---|
| Unit | `server/src/agreements/__tests__/correct-terms.test.ts` | AC1 inclusive → exclusive (credit dated the old posting date, repost on it); 50/50 with an unposted line; STANDARD ↔ EXEMPT; a line override; D2 TRIGGER, a DATE on another date, REMOVED, unposted triggers and extra lines, IMMEDIATE posts today, a past DATE on its date; contingency 0 → X and X → 0; D3 remainders and a fully credited charge; payments oldest first, one split across two charges, a lower fee leaves money unallocated, a split payment moves only this agreement's part (R16), same-day order by createdAt; due dates under new terms and an override; NOTHING_TO_CORRECT vs a label change; a seeded 2,000-case sweep over the invariants |
| Unit | `server/src/statements/__tests__/build.test.ts` | two posted lines through two corrections: each generation reads 1/2 and 2/2 (R3); D5 order on the shared date and every period's net; a released row adds no line or matter |
| Unit | `server/src/summaries/__tests__/compute.test.ts` | `posted` after one and two corrections; a MUT-100 corrected commission counts once (R4); an unposted voided line supersedes nothing |
| Unit | `server/src/scripts/__tests__/rollback-check.test.ts` | the MUT-480 and MUT-444 hazards fire on their migrations, count their rows and refuse (R1) |
| Unit | `server/src/repositories/__tests__/prisma-lock-conflict.test.ts` | `agreements.correct` answers stale on P2028 |
| Store contract | `server/src/repositories/__tests__/store-contract-mut444.ts` (memory + Postgres) | one write (voids, credits at `at`, reposts at `at` + 1 ms with the next CHG number, releases and placements, payment total and version, CORRECTION row, `settled`); each stale cause writes nothing (agreement version, installment version, old receivable version, payment reversed, payment total changed, row already released); not_found; sums equal rows after correction → reversal → allocation; every reader live-only (listAllocations, listAllocationsFor, statementSources, listLiveAllocationsOn, list by project); a MUT-443 correction of a moved payment; numbering in the posting year; version-conditional cancel; the records export; races with postInstallment, allocate, payments.correct, reverse, credit, reduce, recordOutcome, cancel and a lazy post on another agreement |
| Route | `server/src/__tests__/agreement-correct.route.test.ts` | AC1 preview and commit, summary and statement balance move by balanceChange; AC2; AC3 replay, a new payment on this agreement's charge is stale, another client's isn't, midnight is stale, a reason added later commits; AC4 cancelled, outcome, retainer; contingency upfront to and from 0; AC5 credits, statement D5 order, audit rows; AC6 version and paths; D2 TRIGGER and REMOVED; NOTHING_TO_CORRECT, REASON_REQUIRED, AMOUNT_INVALID; strict body; archived customer; another firm 404; R7 scopes and sessions; due lines post first; a frozen 0 rate resolves or VAT_RATE_MISSING; after a correction: INSTALLMENT_VOIDED, reversal, MUT-443 correction, a second correction and the matter's posted, cancel refused, a raced cancel is VERSION_MISMATCH |
| Review (P2–P4) | route `agreement-correct.route.test.ts` ("pre-landing review 2026-10-29 (P4)" block, the frozen real 0 % test), planner (`a different frozen rate is a correction`), contract (`P3 (review): a placement for a payment the write does not lock`), `prisma-lock-conflict.test.ts` (P2034, 40P01) | a frozen 0 % stays; the rate in the no-op check; placement guard; AC1 with other activity; AC2 with an earlier credit; AC5 no extra settled event; lock conflicts answer stale |
| Release-QA | `@portal-selfservice.malafat-money-api.agreement-correct` | the QA scenario: preview, confirm, replay, ₪200, EXEMPT, each refusal as its own step, the statement, the matter, the audit and the version |

## MUT-443 — correct a recorded payment in one call (ADR-225)

| Level | Where | What it proves |
|---|---|---|
| Unit | `server/src/payments/__tests__/allocate.test.ts` | `releaseAllocations` reopens a settled receivable, lowers a partly paid one, sums two rows on one receivable, leaves others (and a credited one) alone; `resultingBalances` with `released`: before = now, after = after, a released-only row shows, an unchanged allocation nets to no row (R2) |
| Store contract | `server/src/repositories/__tests__/store-contract-mut443.ts` (memory + Prisma) | one write linked by `replacesPaymentId`, reversal at `at`, replacement at `at` + 1 ms (R8); a capacity failure writes nothing (version, allocations, receivable, no number used); REVERSED → StateConflict PAYMENT_NOT_POSTED, another version → PREVIEW_STALE, another organization → null; two racing corrections make one replacement; re-pay the same amount; re-pay a receivable another payment settled since; a correction and a create on overlapping receivables both succeed (R1) |
| Route | `server/src/__tests__/payments-correct.test.ts` | preview's reversal and balances (R2), released-only row, reason outside the token (R5), allocations-or-strategy (R6); AC1 linked both ways and a store failure leaves the original untouched; AC2 replay; AC3 a credit or a receipt number set since; AC4 with `replacedByPaymentId` (and null after a plain reversal); R3 a stored 409; R4 both StateConflicts; AC5; AC6 unallocated stays, over-allocation names the receivable; AC7 version and paths; re-pay after another payment; strategy (D7); receipt number, reference and notes carried/cleared/replaced (R10); RECEIPT_NUMBER_INVALID; D3 floor; D4 capture; R10 archived and no-op; audit rows (D5, R9); the statement order and reason code (R8); session 403; another firm 404 |
| Export | `store-records-export-parity.test.ts` (a corrected payment, Postgres = memory), `prisma-records-export-columns.test.ts` | `reversalReasonCode` exported |
| Local mode | `migrations.test.ts` (12 → 13), `format-fingerprint.test.ts` (everyRecord: a corrected Malafat payment) | |
| Release-QA | `@portal-selfservice.malafat-money-api.payment-correct` | record with receipt 3001, preview to 600, confirm, replay, the four refusals, the statement |

## MUT-503 — move a To-review receipt to another profile (ADR-228)

| Level | Where | What it proves |
|---|---|---|
| Route | `server/src/__tests__/routes-receipts-move.test.ts` | A→B keeps id, day, suggestion, reading, new key under B, old object gone; leftover approval cleared (D2); audits both sides (D3); replay moves once; filed 409, unfinished 422, same 422, stranger 404, unknown 404; file missing 409; failed copy leaves A untouched and the key free; a refusal under the lock removes only its own copy (D5); two moves at once keep the winner's file; a failed old-object delete still 200 (D8); PENDING moves PENDING; lapsed target 402 (D7) |
| Reader | `server/src/__tests__/routes-receipt-reading.test.ts` (MUT-503 block) | moved before the bytes were read → retry, try given back; moved during the third try → not exhausted; moved during OCR → reading lands on B with B's vendor; a genuinely missing file is still FAILED missing |
| Store (Postgres) | `server/src/repositories/__tests__/store-prisma-receipt-move.test.ts` | re-home under the lock, JSON-null approval; two moves → one wins; move vs approve → one wins; filed/unfinished refused; `releaseMovedRead` only when the key moved |
| Portal | `src/hosted/components/__tests__/MoveReceiptDrawer.test.tsx`, `src/hosted/data/__tests__/receiptHooks.test.tsx` | ⋯ menu items and keys; Filed and solo have no Move (DR2, AC3); radio rows, named primary, Idempotency-Key, both profiles refreshed, toast with Open (DR4); read-only/locked disabled with reasons and the none-open note (AC2); reading note (DR9); 402 banner; D8 recovery; focus to the neighbour; review page button and next receipt (DR1); `moveErrorOf` table |
| Release-QA | `@portal.receipts.move`, `@portal.receipts.move-review`, `@portal.receipts.move-refused`, `@portal.receipts.filed-no-move` | the four portal flows on the FakeApi's per-profile receipts |

## MUT-589 — move a saved expense, with its receipts, to another profile (ADR-255)

| Level | Where | What it proves |
|---|---|---|
| Unit | `server/src/expenses/__tests__/move-plan.test.ts` | category by name, by preset key across ar/en, to Other, to none, never archived; client and matter cleared; vendor link; VAT kept on a firm, cleared (gross kept) otherwise; groups; fixed change order; money, date, title and notes untouched |
| Route | `server/src/__tests__/routes-expenses-move.test.ts` | 0, 1 and 3 receipts: same ids, new keys, old objects gone; totals move; fields mapped and changes answered; vendor found or created on the target; approval category rewritten; group marks dropped; both audits; one move per Idempotency-Key; 422 same, 404 unknown/deleted, 404 stranger, 403 NOT_OWNER, 403 MALAFAT_PROFILE, 409 stale (nothing copied), 409 unfinished upload (copies removed); failed copy leaves A untouched; a filing landed after the copies (R1) → 409, only this move's copies removed; failed post-commit delete still 200; preview equals applied changes and creates nothing; preview runs the gates; lapsed target 402 |
| Store (Postgres) | `server/src/repositories/__tests__/store-prisma-expense-move.test.ts` | re-home under the locks with VAT cleared, marks dropped, audits written; stale, changed set, unfinished refused with nothing written; two moves → one wins |
| Inventories | `route-security`, `writability-routes`, `routes-expenses`, `accountant-route-matrix`, `direction.test.ts` | the two routes are session-only, counted, leak-free; accountants never reach the preview; the drawers' dir sites |
| Portal | `src/hosted/components/__tests__/MoveExpenseDrawer.test.tsx`, `MoveReceiptDrawer.test.tsx`, `src/hosted/data/__tests__/expenseMoveQueries.test.tsx` | Move beside Delete, none with one profile or read-only; preview on choice, changes list and receipt count, Move held until then; move body and key, toast, list refresh; NOT_OWNER and stale banners (stale re-reads the preview); read-only row disabled; Filed card ⋯ offers Move with its expense; both profiles invalidated; D8 recovery; error table |
| Release-QA | `@portal.expenses.move-expense`, `@portal.expenses.move-expense-refused`, `@portal.receipts.move-filed`, `@portal.receipts.filed-no-move` | passed 2026-11-11 on the FakeApi (expenses scoped by profile, `/move-preview` and `/move`) |

## MUT-513 — the portal's first-visit welcome (ADR-230)
- **Unit/integration (Vitest):** `client-mode.test.ts` — an unhinted 401 leaves the browser undecided (nothing stored, no local import, one request), waiting calls share it, no ended session, ALWAYS_REMOTE still goes out, a later Try wins; `mode.test.ts` — undecided is memory-only and never local; `errorReporting.test.ts` — undecided holds nothing for Sentry; `carryOverPages.test.tsx` — a receive on an undecided browser chooses this device, signed in stays remote; `local-mode.test.tsx` — the welcome on `/`, Arabic default, the explainer, Try, Sign in and Back, Create an account, deep links to sign-in, 200 straight in, a saved choice skips it, network failure with Retry and this-visit Try, 5xx keeps the can't-connect screen, `/welcome` reopened and signed in; `WelcomePage.test.tsx` — a browser that blocks storage saves nothing, each door counted once; `portalAnalytics.welcome.test.ts`, `guard.test.ts`, `posthogConfig.test.ts`, `analytics-taxonomy.test.ts` (contract 2.4.0).
- **Release-QA:** `qa/features/portal/welcome.yaml` (first-visit core, try-local, sign-in-door, signup-door, deep-link-skips, offline, reopen, phone-fit, reduced-motion); `@portal.local.first-visit` now passes the welcome; `signedOutServer` seeds `local` unless a spec passes `null`.

## MUT-302 — VAT on expenses (ADR-231)
- **Server (Vitest):** `expenses/__tests__/vat.test.ts` — the shared case table against `computeVat`, a 2000-case property test (net + VAT = gross), non-standard treatments 0/0, rate refusals, the memory mirror of each CHECK; `compose.test.ts` — D4 (absent keeps, re-split on a new amount, null clears, object alone or with amount + currency, no columns for a no-VAT row); `routes-expenses.test.ts` — AC1 (117 @ 17 %, 0.01), JOD digits, other treatments, null, refusals, AC2 (a pre-existing row reads null), review finding 3, D2, D4, OV10, AC4 (summary of gross); `routes-receipts.test.ts` (approve with vat; approved record unchanged); `mcp-write-tools.test.ts` (OV8); `rollback-check.test.ts` (OV2).
- **Postgres (`test:db`):** the expenses store contract on Prisma — a split round-trips, each CHECK refuses its row, an amount change that leaves the split behind is refused. The migration was applied over a database that already held an expense (it read four nulls).
- **Local mode:** `migrations.test.ts` 13 → 14; `format-fingerprint.test.ts` (a VAT split in the fixture); `parity.test.ts` (a VAT create signed in and out).
- **Portal:** `expenseVat.test.ts` (case table, Arabic-Indic digits, percent parsing); `receiptSuggestion.test.ts` (firm rate prefills, D6 hint, OV5, OV1); `ExpenseDrawer.test.tsx` (AC3, preview and body, no-VAT body, rate required, D4 untouched/removed, OV10, Arabic `<bdi>`); `Receipts.test.tsx` (OV1 personal, firm prefill + approve, D6 hint); `expenseApiErrors.test.ts` (VAT_RATE_INVALID).
- **Release-QA:** `@portal.expenses.vat`, `@portal.expenses.vat-none-personal`, `@portal.receipts.vat-from-receipt`. Phone: `ios.capture.vat` with the Flutter half.

## MUT-527 — the operator's account list, own features, Your settings (ADR-234)
- **Server routes (Vitest):** `routes-operator-account-list.test.ts` — the list without a search (newest sign-in first, never-signed-in last, newest created first; the item shape; the operator row), pagination with `limit` and `cursor` (each account once, 3 pages of 2), limit 0/101 and a foreign cursor 422, `q` on part of the email or name ignoring case (blank lists everyone), the `email=` lookup unchanged, non-operator 404 / signed out 401, a self feature switch on and off with the step-up (audited with the operator as actor and entity), refused without it (403 RECENT_SIGN_IN_REQUIRED), self disable / sign out / setup link / billing grant still 409 OWN_ACCOUNT, `operatorSince` and `passkeyLastUsedAt` on the view. `routes-operator-accounts.test.ts` (no email → 200), `routes-operator-billing-firms.test.ts` (own billing grant and revoke still 409; flags moved to the new file), `store-guard.test.ts` (`users.listForOperator` is operator-only).
- **Store contract (memory and Postgres):** `store-contract-operator.ts` account list block — order with nulls last and the same-instant tie, features on only, cursor paging across signed-in and never-signed-in rows, `q` on email and name ignoring case, `%` and `_` plain text and a literal `50%_off\` matching itself. Run against the test database (`store-prisma-operator.test.ts`).
- **Flake fix:** `routes-receipt-reading.test.ts` scrubs UUIDs and pino's `time`, `pid`, `durationMs` before looking for "1540".
- **Portal (Vitest):** `OperatorConsoleMut527.test.tsx` — the list (rows, chips, last sign-in, features on by name), Load more, debounced search ("basel" → one request, `?q=basel`), no match, empty, loading, error, Arabic RTL; Your settings (operator since, 2 passkeys, last used, confirmed until / not confirmed, Manage passkeys → `/you/account?passkeys=true`, own switch through the passkey then confirmed, own turn-off confirm in receipt reading's words, `bank_feeds` humanised, Arabic); the no-passkey note on all four pages once, with the link, and none with a passkey. `OperatorAccountPage.test.tsx` — the list, `?email=` landing as the query, the own-account note once with no Access rows, the own receipt-reading switch through the step-up, no Grant row or drawer on your own account. `featureNames.test.ts`. i18n parity (`parity.test.ts`).
- **Release-QA:** `@portal-selfservice.operator.account-find` (rewritten for the list), `.account-search-arabic`, `.own-feature`, `.feature-name-arabic`, `.you-panel` on the live API (`selfservice-live.mjs`). The no-passkey note isn't reachable live (an operator must hold a passkey); the component tests cover it.

## Release-only telemetry (ADR-236)
- **Web (Vitest):** `src/lib/telemetry/__tests__/telemetryGate.test.ts` — dev server / production build × flag unset/true/false × key present/missing; the host check (apex only: legacy Netlify, deploy previews, localhost, `www.` and `app.` all refused); per-tool independence; forced builds tagged development. `pageTelemetry.test.ts` — no gate sends nothing; a production gate sends on the production host only; the default host in tests is localhost.
- **Build (Vitest):** `vite-config.test.ts` "release-only telemetry" — production-build rule per Netlify context, hosts from config/hosts.json, keys and DSNs compiled out of dev servers, deploy previews and `false` builds, forced on with `true`, off without a key, a bad flag fails the build.
- **Analytics:** `guard.test.ts` stamps `environment`; `posthogConfig.test.ts` takes it from the page; `analytics-taxonomy.test.ts` pins contract 2.5.0.
- **API (Vitest):** `telemetry-gate.test.ts` — NODE_ENV development/test/staging/production × flag × DSN; `sentry-reporter.test.ts` — the script reporter sends nothing outside production or with `false`; `config.test.ts` — `SENTRY_ENABLED` is true/false only.
- **Release-QA:** unchanged specs (`@web.error-reports.*`, `@web.landing-analytics.*`, `@portal.error-reports.*`, `@portal.usage-analytics.*`) keep running because their apps force the tools on with dummy keys and every request is answered locally.

## MUT-525 — the launch offer, 50% off a yearly plan's first year (ADR-237)
- **Sandbox spike (gate, D5):** the mut525-coupon-spike script (removed in MUT-708; the result is kept) on test clocks — `once` and `repeating` 12-month coupons, with and without a carried 10-day trial: first paid invoice ₪145, renewal ₪290, all four pass (`.claude/designs/mut-525-d5-spike-result.md`).
- **Server unit (Vitest):** `billing/__tests__/offer.test.ts` — offers.json shape and fail-fast parser, the QA override; `offerFromCoupon` (valid → offer ending an hour before `redeem_by`; null for missing, invalid, no `redeem_by`, amount off, repeating, forever, unrestricted, empty or extra products, >100% or 0%); the Checkout-hour boundary (R1); `resolveOffer` order and no read for Monthly (R9d); `offerEligible` (yearly with none ever; monthly, canceled, trialing, active refused); `firstYearOf` half-up rounding; `offerView`; `formatMinor`. `checkout.test.ts` — an offer Checkout's `discounts`, `mutaba3a_offer` metadata and kept `trial_end`; no offer → params byte-identical (R3); the ar-then-en pay-page line, bidi isolates, Jerusalem days with Western digits, under 1200 characters. `renewal-mail.test.ts` — once per renewal, en/ar, the 30-day window and mirror filters, Stripe's skips (cancelling, gone, not first year, not a list price), the subscription's own price, suppression, dry run, one failure costs one mail. `trial-mail.test.ts` — the offer line on every mail the run sends; none without it.
- **Server Stripe gateway:** `checkout-gateway.test.ts` — `couponById` (expand, 404/invalid → null, cached answer, failure TTL, `fresh`, TTL 0, permission error), `renewalOf` (own price, first paid year with and without a trial, gone), `PriceFact.productId`. `mirror.test.ts` — `offerId` from `metadata.mutaba3a_offer`, refused when not offer-shaped.
- **Server routes:** `billing-routes.test.ts` — GET `offer` (eligible, not eligible after any subscription, null without coupon / on a read failure / without Stripe, null in the last hour), every existing field unchanged plus `offer: null` (R3), `renewsAtListPrice` and `subscription.offer`; POST yearly carries the coupon (read fresh) and audits `offer`, Monthly reads none, a cancelled subscription only Stripe knows → full price, a deleted coupon with `expectedOffer` → 409 OFFER_ENDED and no session then full price, a coupon read failure → full price 200 + error log, a malformed `expectedOffer` 422. `routes-trial-mail.test.ts` — one cached read per run, a failing read sends the mails without the line. `routes-renewal-mail.test.ts` — job counts only and idempotent, token and Stripe required, operator dry run rows. `config.test.ts` — `BILLING_OFFER_COUPON_ID` refused on live. `users-cli.test.ts` — `billing-renewal-mail --dry-run`.
- **Store contract (memory and Postgres):** `store-contract-billing.ts` — `offerId` kept / absent is null; `offerRenewalCandidates` window, offer, status, cancel and linked-payer filters (`store-prisma-billing.test.ts` under `test:db`).
- **Mail:** `templates.test.ts` — trial mails byte-identical with no offer (R3); with it, the offer as the last intro line and the action "Get 50% off a year", subject and preview unchanged, no amount; `offer-renewing-soon` en/ar with its details panel; the ADR-159 §5 allow-list (amount and day for the renewal notice only).
- **Portal (Vitest):** `billingView.test.ts` — `offerFor`, `eligibleOfferOf`, renewal day with and without a carried trial, "Ends today" in Jerusalem, `renewalPriceOf`. `BillingDrawer.test.tsx` — opens on Yearly with an offer and Monthly without; the pick sticks across a refetch; struck list price, first year, sr-only sentence, aria-live; one first-charge sentence and the VAT sentence; Monthly hint; `expectedOffer` sent; OFFER_ENDED banner then full-price Continue; ended while open; done banner "Launch offer applied"; "Renews at"; no offer → today's drawer (R3). `TrialWelcome.test.tsx` (Home line), `LapseGate.test.tsx` (read-only and locked top line), `portalAnalytics.test.ts`; `analytics-taxonomy.test.ts` pins contract 2.6.0.
- **Release-QA (portal-live, Stripe sandbox, serial, the run's own coupon):** `@portal-live.billing.launch-offer-yearly`, `.launch-offer-monthly`, `.launch-offer-ended`, `.launch-offer-trial-carry`. The other portal-live flows run with no coupon in Stripe and are unchanged.

## MUT-531 — switch from monthly to yearly (ADR-238)
- **Sandbox spike (2026-11-02, the mut531-switch-spike script (removed in MUT-708; the result is kept), `.claude/designs/mut-531-switch-spike-result.md`):** a back-dated test clock gives two paid ₪29 invoices; the switch at the clock's proration date charges exactly the preview (23639), moves to the yearly price with no discount and keeps the billing day (renews on its anniversary); a 3-D Secure card leaves a pending update, the monthly price and a `requires_action` payment with Stripe's invoice page.
- **Server unit:** `billing/__tests__/retention.test.ts` — the monthly list currency, the saving (₪58 / $18, follows the catalog, null when ≤ 0 or unsold), and every refusal (too early at 0/1 paid, yearly/founder/Firm/unknown price, not active, cancelling, paused, discounted, no yearly price).
- **Server Stripe gateway:** `stripe/__tests__/plan-gateway.test.ts` — `planOf` (discount, pause, cancel, test clock), the paid count (₪0 excluded; cached for good at 2, TTL below; failure TTL; `fresh`), the preview's and the switch's bodies (one proration date, `pending_if_incomplete`, no discount, idempotency key), 3-D Secure → invoice page, decline → failed, a refusal is an error.
- **Server routes:** `__tests__/billing-yearly-switch.test.ts` — GET `/v1/billing` `yearlySwitch` (2 paid → saving; 1 → null; yearly/founder/cancelling/trialing → null with no Stripe call; failure → null, 200); GET preview (amounts, renewal, proration date; Stripe's discount/pause/too-early/founder → 409 `why`; no subscription; 503 without Stripe; 401); POST (switch at the preview's date, yearly price, audit; changed amount, stale or future proration date → AMOUNT_CHANGED with no switch; PAYMENT_FAILED; PAYMENT_NEEDS_ACTION with the URL; ineligible since the preview; a test clock's time; strict body). `billing-gate-routes.test.ts` classifies both routes `open`. `mirror.test.ts` — tier and status unchanged through a switch (AC4).
- **Portal:** `billingView.test.ts` — `yearlySwitchLineOf`. `BillingDrawer.test.tsx` — the line (and none before the 2nd payment), preview → confirm body → done banner, declined, approve on Stripe's page, changed amount re-previewed, Arabic.
- **Release-QA (portal-live), both PASSED 2026-11-02:** `@portal-live.billing.yearly-switch` (two paid months on a back-dated clock → line → preview → switch → Stripe yearly, no discount, invoice = preview, /v1/me ACTIVE), `@portal-live.billing.yearly-switch-early`.
## MUT-303 — A known vendor fills its currency and VAT (ADR-239)

- **Server** (`routes-vendors.test.ts`, `store-contract-vendors.ts` on memory and Postgres):
  - learning on create and approve; AC2 (a changed value becomes the default); D1 (a no-VAT save keeps VAT); the guarded clear (R7);
  - R8 (a resent vendor with no currency change keeps it); D2 (a changed currency teaches); AC3 isolation; the typeahead shape;
  - `vendorDefaults` by registration no. (AC1, two approvals then a third read) and by exact name; none; off-firm without VAT (R10);
  - never written into `suggested` (R1).
  - The migration seed was checked by hand over a test DB with expenses, and the CHECK refuses a half write.
- **Local mode:** 14 → 15 migration test, fingerprint, every-record fixture.
- **Portal:**
  - `vendorDefaultFills` table (`lib/__tests__/vendorDefaults.test.ts`).
  - ExpenseDrawer: firm fill and save, R6 typed amount, R5 chosen currency, R10 non-firm, R4 edit never prefills.
  - Receipts review: AC1 vendor-only read, R5/R6 read currency and amount kept, a late rate replacing a vendor VAT, R10.
- **Release-QA:** `portal.expenses.vendor-defaults` and `portal.receipts.vendor-defaults` (passed 2026-11-02, with vendor-typeahead, vat and vat-from-receipt alongside). Phone: `ios.capture.vendor-defaults`, with the Flutter half.

## MUT-775 — a known vendor's registration no. fills its last category (ADR-239 amendment)
- **Server** `routes-vendors.test.ts`: `vendorDefaults.categoryId` by registration no. (AC1, not in `suggested`); null on a name-only match (D2), with no last category, with an archived one (D3); another profile's vendor gives no defaults (AC3).
- **Server** `routes-receipt-reading.test.ts` (through the read job): the vendor's name (confidence 1) and its category (AC1); no match leaves the read vendor and no defaults (AC2); a stored vendor name stays (D4); a receipt moved to a profile without the vendor fills nothing (AC3).
- **Portal / phone / release-QA:** none yet; the category fill on the review is a client follow-up (brief, "Not built here").

## MUT-532 — pause instead of cancel, the stay offer and MTB3A's own cancel (ADR-240)
- **Sandbox spike (2026-11-02, the mut532-pause-spike script (removed in MUT-708; the result is kept), `.claude/designs/mut-532-pause-spike-result.md`):** (a) `pause_collection` void from the period end with `resumes_at` = boundary + 2 months − 1 h: status stays `active`, two invoices voided, the third charged 2900, Stripe clears the pause and leaves the metadata; (b) Resume now with `billing_cycle_anchor[type]=now` alone makes no invoice (any proration behaviour), so the month is its own invoice: paid 2900, the next cycle on the new day; a declined card → `past_due` with retries; (d) the repeating 2-month 50% coupon: 1450, 1450, 2900. A probe: `cancel_at_period_end: false` clears the portal's `cancel_at` too; a founder schedule refuses cancel changes.
- **Server unit:** `retention.test.ts` — `cycleBoundaryAfter` (the spike's dates, Jan 31 → Feb 28 → Mar 31, Feb 29 in a leap year, across a year), `pauseOptionsOf` (1–3 months from the period end, resuming an hour before; trialist, yearly/founder/unknown price, not active, cancelling, paused, once in 12 months at the boundary, a pause undone before it started vs one resumed early, no period), `stayOfferOf` (Stripe's rounding in ILS/USD; once ever; founders/yearly; discount; every wrong coupon shape; no price). `entitlement.test.ts` — a pause to come covers; running → READ_ONLY · STRIPE `paused` until it restarts; exactly at `pausedFrom` and `pauseResumesAt` ± 1 ms; no end; never LOCKED after an ended trial; Malafat and grants win; another covering subscription covers; Stripe's own `paused` status stays unflagged. `gate.test.ts` — the 402's `paused` and its message. `mirror.test.ts` — MTB3A's pause, metadata left after a resume, a pause not ours (`PAUSE_NOT_OURS`, from epoch 0), no `resumes_at`. `offer.test.ts` — `kind`, the stay entry, the QA overrides, a monthly Checkout never takes the stay coupon. `config.test.ts` — `BILLING_STAY_COUPON_ID` refused live.
- **Server Stripe gateway:** `plan-gateway.test.ts` — `planOf`'s new fields (anchor, price, coupons via `source.coupon`, pause, schedule), `schedulePause`'s body and key, `endPause` undo vs Resume now (restart, `price_data` item on the subscription, invoice with automatic tax, finalize, pay; a decline → `payment-failed`), cancel with/without comment, keep, coupon.
- **Store (memory; Postgres in `test:db`):** `store-contract-billing.ts` — the pause mirrored and cleared; claim/list/end early/release; a second stay offer TAKEN even at the same moment; a pause claim refused while one counts, allowed after one undone before it started (R6); FK on an unknown person.
- **Server routes:** `billing-retention.test.ts` (28) — GET retention (both offers; yearly none; trialist no pause; a missing, wrong or unreadable coupon → no stay step, logged; nothing to cancel / cancelling / founder schedule; 503, 401); POST pause (window, Stripe write, event, audit; yearly, trialist, already pausing; once a year after a pause that ran; two tabs → one pause; R3: refusal releases, timeout that applied keeps and succeeds, timeout that didn't releases; validation); DELETE pause (Resume now charges, ends the event early, audits; a decline says so; NOT_PAUSED; open while read-only, the 402 carries `paused`); cancel and Keep my plan (reason, trimmed comment, event, audits; yearly too; founder, second cancel, bad body); stay offer (coupon, fresh coupon read, event window, audit; once ever; double press → one coupon; founders/yearly/discounted; R3 three ways); GET `/v1/billing` `subscription.pause` and `/v1/me` `paused` across the pause start; the switch line hides while the stay offer runs (D13). The gate walk and `route-security` cover the six routes.
- **Portal:** `billingView.test.ts` — the pause panels around their dates, a cancel over a pause, `canCancelOf`, `canKeepOf`, `monthPriceOf`, no switch line during a pause. `BillingDrawer.test.tsx` — Cancel plan → Why? (focus, 8 reasons, Continue waits); pause → status "Your plan pauses on", Pause booked, Don't pause, no Cancel plan; decline pause → stay offer → accept → done banner; decline stay = cancel with the trimmed comment → ending + Keep my plan; no offers → Confirm cancel, Keep my plan goes back; Resume now's confirm with ₪39.00 (the fake catalog) and its DELETE; no Cancel plan on a founder price; the new manage note; Arabic. `LapseGate.test.tsx` — the paused banner (Resume now, Download, no Subscribe, never "ended"), no Resume now on someone else's profile.
- **Release-QA (portal, stubbed), both PASSED 2026-11-02:** `@portal.billing.paused-banner`, `@portal.billing.cancel-rtl-375` (Arabic, 375 px, why → pause → stay → confirm, no sideways scroll; screenshots attached).
- **Release-QA (portal-live, Stripe sandbox):** `@portal-live.billing.pause` (a plan whose paid month ends two minutes out: Cancel → reason → 2 months → booked; the clock and the real time pass the period end → voided invoice, Paused until, the banner, 402 `paused`, the export answers; two months on Stripe charges ₪29.00 and the profile is Active), `.pause-resume-now`, `.pause-once-a-year`, `.stay-offer` (₪14.50 next invoice; no stay step the second time), `.cancel-reason` (Stripe's `cancellation_details`, Keep my plan), `.manage` rewritten (no cancel in Stripe's portal), `.yearly-switch` re-run.

## MUT-533 — our own failed-card mail, ar + en (ADR-242)

- `server/src/billing/__tests__/card-failed-mail.test.ts`: the stage table (first within 72 h; reminder at the window's
  midpoint, never sooner than 3 days, never with no retry booked; settled, not past_due, 3-D Secure, gone → none; days
  left an upper bound, at least 1) and the run (≤ 2 mails per invoice over many runs, only the current stage, a new
  invoice its own keys, gate-off wording, suppressed, dry run, one Stripe failure costs one row, the time budget).
- `plan-gateway.test.ts` `failedPaymentOf`: the oldest open attempted invoice, `finalized_at` as the first failure, the
  4-level expand (R1), 3-D Secure, one read when not past_due, a missing subscription is null.
- `checkout-gateway.test.ts` and `billing-routes.test.ts`: the portal session's `flow: card` (`flow_data` with the
  redirect back), 422 for any other flow. `routes-card-failed-mail.test.ts`: job token, counts only, the configured
  window and gate wording, the admin dry run. Store contract `pastDueCandidates` (memory + Prisma `test:db`).
- Mail: `templates.test.ts` / `mailer.test.ts` render both templates in ar + en with no amount, currency or card digits.
- Portal: `billingView.test.ts` (past_due → `updateCard`), `BillingDrawer.test.tsx` (Update card asks for `flow: card`).
- `plan-gateway.test.ts` `retryPayment` (paid, declined, needs-action, the idempotency key) and `billing-routes.test.ts`
  POST `/v1/billing/card-retry` (pays once, audited; nothing-due cases charge nothing); `BillingDrawer.test.tsx`: back
  from the card form it asks once, back from Manage billing never.
- Release-QA (portal-live, Stripe sandbox): `card-failed-mail` (core, saves a good card on Stripe's page and the invoice
  is paid), `card-failed-reminder`, `card-failed-3ds`.

## MUT-534 — the come-back offer (ADR-243)

- `server/src/billing/__tests__/comeback.test.ts`: the coupon's shape and prices (₪9/$3, ₪270/$84 from ₪20/$6; percent,
  repeating, an amount at or above the month, other products, gone → none); the stages at 29/30/44/89/90/104 days; every
  refusal (running, no lapse, too soon, Firm, already had it, an abandoned Checkout doesn't count, the 12-month stay rule,
  covered, not yet offered).
- `comeback-mail.test.ts`: mails the stage once in the person's language and records it; day 90 in dollars; skips
  never-paid, Firm, stay, granted, between windows, suppressed; no offer mails nobody; dry run records nothing; a failed
  send releases the record and the next run sends.
- `offer.test.ts` (comeback kind, no interval, overrides), `checkout-gateway.test.ts` (amount per currency),
  `mirror.test.ts` and the store contract (`endedAt`, `comebackCandidates`, once per person per stage, memory + Prisma),
  `routes-comeback-mail.test.ts` (doors, prices from the catalog less the coupon), `billing-routes.test.ts` (GET
  `comeback` only once offered; Checkout monthly and yearly; Stripe's own record; stale `expectedOffer` → 409).
- Portal `BillingDrawer.test.tsx`: the welcome-back line per interval and currency, `expectedOffer`, the refusal banner.
- Release-QA (portal-live, Stripe sandbox): `comeback-offer` (core), `comeback-yearly`, `comeback-usd`.

## MUT-559 — accountant grants (ADR-245)

- `server/src/__tests__/accountant-route-matrix.test.ts`: every profile-scoped route from the published contract and
  the route-access index, as an accountant: key-only routes 403; every write 403 ACCOUNTANT_READ_ONLY; every GET outside
  the derived allowlist the same; every allowlisted GET answers 200 on a real seeded record (the 33 it yields today are
  pinned, so a new one fails until reviewed); the retainer charges refused by explicit exclusion (scope still payments:read), and every exclusion names a real route; `routes-m5.test.ts`: an API key with only payments:read and a member's session still read the charges (Malafat's contract); list reads carry only the
  shared profile's rows.
- `routes-accountants.test.ts`: invite (mail ar + en, token in the fragment), duplicate, cap, self, non-owner, rate
  limit; 14-day expiry and re-invite; revoke → next request 404; leave; accept by exact address, same business domain,
  refused on gmail.com / a subdomain / another domain (masked); parallel accepts; already a member; check's single 404 and
  no `{token}` path; signup (ACTIVE, no review, personal profile), existing address, stale terms; isolation (another
  profile, the feed, the verdict, `/v1/profiles/*`); personal profile shareable while the operator's co-owner grant stays
  409 PERSONAL_PROFILE; owner READ_ONLY and LOCKED; closure both ways (a colleague-accepted grant survives the invited
  address's purge); audit rows and the hourly/daily view throttle; the switch off. Review additions: disposable/relay
  invites refused; signup gets no trial; the list shows the accepting address; matching across case, trailing dot and
  IDN/punycode; one person on two profiles; a portal cookie session.
- `auth/__tests__/accountant-store-guard.test.ts`: `accountantScopes`, `accountantMayRead`, the guard over every
  STORE_ACCESS method, and a write refused under an accountant request while the unguarded store writes.
- Store contract `store-contract-accountant-grants.ts` (memory; Prisma under `test:db`): invite/duplicate/cap/expired
  replace, conditional accept race, one ACTIVE per accountant, revoke/leave/re-invite, touch, signup-and-accept, purge.
- Updated: route-security, no-self-registration (reviewed invite exceptions), billing-gate-routes (classification),
  templates/mailer (new mail), store-guard (operator list), API version assertions.

## MUT-561 — the owner's Sharing page, slice A

Detail in `.claude/designs/MUT-561-sharing-page-tests.md`.
- `scripts/__tests__/illustration-set.test.ts` (palette mapping, dialect, drift of the generated scenes),
  `components/__tests__/Scene.test.tsx` (placeholder, reduced motion).
- `pages/sharing/__tests__/sharingRules.test.ts`, `InviteAccountantDrawer.test.tsx`, `SharingPage.test.tsx` (gate, entry
  rows, row states, stop/cancel/invite again, rollback, telemetry, empty, loading, error).
- Contract 2.7.0 pinned (`analytics-taxonomy.test.ts`); new `dir` sites (`direction.test.ts`).
- Release-QA `portal.sharing.{entry,accountants-list,invite,revoke-access,empty,layout}` (stubbed API).

## MUT-560 — share links (ADR-247)

Full map: `.claude/designs/MUT-560-share-links-tests.md` (the plan's 14 groups).
- `server/src/__tests__/routes-share-links.test.ts`: the period end to end (from − 1 / from / to / to + 1 / future,
  backdated in and edited out, the profile's day at 00:30 on the 1st); create (every period × expiry, PIN format,
  Arabic-Indic digits, the 10-link cap, rate limit, owner gate, co-owner, personal profile, LOCKED owner); token and PIN
  at rest and no token in the contract's paths; unlock and the lockout (attemptsLeft, parallel wrong PINs, a lock ends
  viewers already in); viewers (cap, returning viewer, parallel unlocks, 8 h, never past the link); one 404 on every
  visitor route for unknown, expired, revoked, closing owner and the switch off; reads (profile isolation, projection,
  paging, per-currency summary, receipts in and out of range, no bucket); non-POST methods; throttles and audit; rate
  limits; purge; headers; a viewer token is no credential on `/v1`; same origin.
- `server/src/share-links/__tests__/period.test.ts` (calendar months, year boundary, leap February, timezone edge) and
  `access.test.ts` (the one door: a profile gone, an expired viewer, a lock).
- `server/src/auth/__tests__/share-link-store-guard.test.ts`; `server/src/access/__tests__/view-touch.test.ts`.
- Store contract `store-contract-share-links.ts` (memory; Prisma under `test:db`): cap, revoke, the failed-PIN count and
  its race, the viewer cap and its race, returning viewers, unusable links, touches, purge both ways.
- Updated: routes (1.102.0-mut560), route-security, billing-gate-routes, store-guard (operator list), purge catalog
  (`share_link_viewers` outside profiles).
- Review follow-up: `routes-share-links-review.test.ts` (stale re-unlock at 3 viewers, receipt URL clamps and the 5 s
  floor, names not ids with a no-UUID scan, the view per-IP budget, the summary budget, a co-owner closing, a foreign
  cursor); store contract gains the stale case, the parallel re-unlock and the right-PIN-vs-5th-wrong race;
  `routes-share-links-prisma.test.ts` runs the key flows on Postgres under `test:db`.
- OW5 and report rows: the owner's list over a moving clock (active → revoked/locked/expired for 24 h → gone) and the
  visitor's feed and totals without Owed entries or conversions (memory and Postgres).
- Slice B: `data/__tests__/sharingQueries.test.tsx` (two revokes at once, 404 = done, links off, Turn off undo);
  `NewShareLinkDrawer.test.tsx` (months per chip, PIN rules incl. Arabic-Indic, errors, busy, lapse, done pane, Copy
  link, Copy message EN/AR without the PIN, nothing left after Done); `SharingPage.test.tsx` (Links column states, Turn
  off, limit, column error, empty with both ways, review fixes b/c/h); QA `portal.sharing.{create-link,link-rows}`.

## MUT-314 — period download (ADR-248)

Full map: `.claude/designs/MUT-314-period-download-tests.md` (the plan's 15 groups).
- `server/src/__tests__/routes-period-downloads.test.ts`: boundaries end to end, Ref stability across the two downloads
  with a shared `asOf`, money per currency exponent, the report in Arabic and English (RTL, Hebrew, emoji, `=1+1`
  text, both sheets), receipts ↔ report incl. a missing object, `index.csv`, the access matrix (owner, co-owner,
  member, accountant via the derived allowlist, revoked, stranger, no lazy posting), the ticket (tamper, expiry,
  revoke between steps, form post, nothing in URLs), the link (its period only, other viewer, revoke, both flags),
  caps and estimates, slots and the mint budget, cancels (MUT-501) and a storage failure, read-only and audit, the
  1,000-row performance check, headers.
- `server/src/period-pack/__tests__/` (range, csv, xlsx read back with exceljs, ticket) and
  `server/src/http/__tests__/pull-stream.test.ts`.
- Store contract `store-contract-period-pack.ts` (memory; Prisma under `test:db`) and
  `period-downloads-prisma.test.ts` (both downloads on Postgres; 1,000 rows and 600 receipts in < 3 s and ≤ 20 queries).
- `routes-records-export.test.ts`: a cancelled export logs no error (MUT-501).
- Updated: API version assertions (1.107.0-mut314), route-security, writability-routes (41 session reads with MUT-575),
  accountant-route-matrix (the mint is allowlisted), routes-share-links (link paths).

## MUT-575 — client books server (ADR-249)

Full map: `.claude/designs/MUT-575-client-books-server-tests.md` (the plan's 15 tests).
- `server/src/accountants/__tests__/client-rows.test.ts`: the pure rows rule.
- `server/src/__tests__/routes-client-books.test.ts`: `/v1/me.clients`, `GET /v1/clients` (timezone month boundary,
  deleted/undone, ended nulls, one stats call), DELETE leave vs dismiss, closing owner, `/v1/profile-entries` as an
  accountant and as an owner (parity with `/v1/entries`, LOCKED 402, no lazy posting), never mixing, inline receipts.
- `server/src/__tests__/routes-share-links-filters.test.ts`: link feed kinds and clamped dates.
- Store contracts (memory; Prisma under `test:db`): `listForAccountant`, `dismiss`, `clientActivity`;
  `store-prisma-client-activity.test.ts` (2 queries for 10 clients); `migration-mut575.test.ts`.
- Updated: accountant route matrix (`GET /v1/profile-entries` allowlisted by tags), both read-only guard tests
  (`PROFILE_FEED_READS`), `routes-accountants.test.ts` (extended shape; a revoke leaves an ended row),
  `well-known-routes.test.ts`, `route-security.test.ts` (both new routes session-only), `writability-routes.test.ts`
  (40 session reads), `scripts/__tests__/analytics-taxonomy.test.ts` (2.7.0 pin), API 1.104.0-mut575 literals.

## MUT-577 — accountant access per account (ADR-249 addendum)
- `server/src/__tests__/routes-accountant-access-feature.test.ts`: off by default → invite and create-link 404 (the
  switched-off answers), list OK, `/v1/me` without it; on → both work and `/v1/me.user.features` names it; turned off →
  no new invite or link, the existing grant and link keep working, and the owner still revokes both; an accountant
  needs no feature; the env switch still wins. `user-features.test.ts` and `routes-operator-billing-firms.test.ts`
  list the feature.

### MUT-557 — the Israeli allocation number (ADR-246)
- `israel/__tests__/allocation-number.test.ts`: the dated thresholds and their boundaries (₪4,999.99 / ₪5,000 on 2026-06-01, ₪9,000 the day before, 2024-05-04), USD, no VAT, unknown net, Personal, the A4 guard, normalizing.
- `receipts/extract/__tests__/allocation.test.ts` (labels he/en/ar, row under, right to left, ח.פ beside it, bare number, bill-to (read there since the 2026-11-12 amendment; a buyer's ח.פ under a blank label is still refused), the reversed and shortened labels, PDF, unsure row; D3 completeness; fillAbsent) and `qr.test.ts` (the registry).
- `ocr-client.test.ts`: `qr` passed through, absent = [], an unusable list = [] (A3). Sidecar: `server/ocr/tests/test_qr.py`, `test_privacy.py`.
- Routes: `routes-expenses.test.ts` (store, 422, flag, clear, Personal, list/detail/feed), `routes-receipts.test.ts` (approve, `allocationNumberExpected`).
- Store contract: the column and its CHECK (`store-contract-expenses.ts`), the A2 backlog pick (`store-contract-receipt-reading.ts`); Prisma under `test:db`.
- Portal: local migration 15 → 16, `receiptSuggestion.test.ts`, `ExpenseDrawer.test.tsx` (field, dashes, untouched, invalid, clear).

## MUT-565 — Accountant plan, server (ADR-251)

Full map: `.claude/designs/MUT-565-accountant-plan-tests.md` (the plan's 12 groups; 12 is the portal and phone rounds).
- `server/src/billing/__tests__/accountant-plan.test.ts`: the resolver, the profile filter, the cap rule.
- `server/src/__tests__/routes-accountant-plan.test.ts`: accept cap (402, pending kept, ceiling 409, flag off), the
  door (3 oldest 200, every allowlisted GET 402, writes 403, no billing read under rank 3), rows and `/v1/me`,
  the plan never on the personal profile, Checkout `plan: accountant`, person-only grants.
- Store contract (memory; Prisma under `test:db`): `cap_reached` writes nothing, parallel accepts at 2 of 3,
  `countActiveBefore`. `migration-mut565.test.ts`: the CHECK refuses an organization grant.
- Mirror, `sellableFactOf`, Stripe's list tier, card-failed copy, closure ends both plans, come-back skips
  ACCOUNTANT, events 2.8.0 pin; API 1.108.0-mut565 literals.

## MUT-562 — Client books desk, accept-invite and share-link pages (ADR-250)

Full map: `.claude/designs/MUT-562-client-books-desk-tests.md`.
- Unit: `clientBooksRules`, `shareLinkState` + `viewerTokens`, `inviteState`, `PinBoxes`.
- Page: `ClientBooks.test.tsx`, `AcceptInvitePage.test.tsx`, `ShareLinkPage.test.tsx` (real router, stubbed fetch).
- Release-QA (stubbed portal, `qa/support/clientBooksApi.ts`): portal.client-books.{list,empty,client,receipt,revoked}, portal.accountant-invite.{signed-out,signup,accept,refusals}, portal.share-link.{pin,view}.
- Open: downloads (MUT-314), 4th-client card (MUT-565), the live `portal-selfservice.accountant` journeys (after MUT-561/575 merge).

## MUT-590 — vendor-made invoice PDFs, read skip reasons (ADR-252)

- `server/ocr/tests/test_caps.py`: placed runs (label and value apart on one line, page 2 under page 1), the character cap and a pdfium error keep `pdfText` with no lines; `test_units.py`: visual Hebrew repaired, logical Hebrew and Arabic unchanged.
- `server/src/receipts/extract/__tests__/extract.test.ts`: placed text layer → total/currency/date (Hebrew label and amount apart), label over amount in a column, registration label and number in neighbouring runs; `pdfText` without lines → line-by-line (back-compat).
- `server/src/receipts/__tests__/reader-skip-reason.test.ts`: deleted, filed (mid-read), complete and ungranted skips log their `code`; a text-PDF read logs `engine` and `chars`, no text.
- `server/src/scripts/__tests__/receipts-reread.test.ts`: `--mime application/pdf` picks PDFs only; a generation above the current reader is refused.
- `extract.test.ts` also: an ordinal day (`6th May 2026`); a buyer's number first on a row gives way to the vendor's labelled one after it, and with no label after it still ends the search.
- `store-contract-receipt-reading.ts`: F8 pins the skip reason (deleted, filed) for memory and Prisma.
- Release-QA `portal-selfservice.receipts.vendor-pdf` (live API + sidecar). Bench `vendor-pdf` scope on Basel's 17 real invoices: 57/82 (TD-307, MUT-591).

## MUT-587 — Levantine Arabic months everywhere (ADR-253)

- Unit: `src/lib/i18n/__tests__/arabicLocale.test.ts` (getLocale, all 12 months, numeric dates and amounts unchanged), `src/hosted/format/__tests__/levantineDates.test.ts` (close-account day, invite end, client-book labels, operator times, formatDay), `utils.test.ts` (formatDate in Arabic).
- Guard: `src/lib/i18n/__tests__/dateLocaleGuard.test.ts` runs ESLint on probe code for the portal and the website.
- Server: templates, renewal-mail and checkout tests hold the Levantine names.
- Release-QA: `@portal.direction.levantine-months` (client book, trip group, closing page). Manual: Safari, one date, one amount, one country name in Arabic (D4).

## MUT-593 — Malafat's delegated token on /v1 (ADR-254)

| What | Where |
|---|---|
| Assertion verification: ES256/RS256 accepted; wrong key, iss, sub, aud, no jti, expired, too long, replay, HS256, `none`, an org key refused | `server/src/oauth/__tests__/client-assertion.test.ts` |
| AC1: opted-in route reached as the person, audited `via: malafat`; 404 on own and other profiles; 403 on undeclared and cross-profile routes; `/v1/me` filtered; firm role unchanged | `server/src/__tests__/routes-delegated.test.ts` |
| AC2: an org key mints nothing and opens no person route; `/v1` tokens never open `/mcp`, agents' tokens never open `/v1` | same |
| ADR-197 §5: assertion on code and every refresh, rotation, reuse revokes; JWKS rotation keeps connections (R4); public client can't ask for `/v1` | same |
| Consent: tenant must name a firm the person is in with the switch on (R6) | same |
| §4.7, one test per row: Connected apps, membership removal, disconnect (and reconnect revives nothing), password change, operator disable, operator sign-out, per-firm switch (and back on revives nothing), client disable; `agent_access` revoke leaves Malafat | same |
| Global switch off; agents and Connected apps lists kept apart; delegated period download dies with its grant | same |
| Operator per-firm switch: on/off audited ADMIN, NOT_MALAFAT_FED, dark when off | `server/src/__tests__/routes-operator-malafat-delegation.test.ts` |
| Contract: every delegated route also takes a session; none under a never prefix; organization-independent ones only through the tenant allowlist | `server/src/__tests__/route-security.test.ts` |
| Store: confidential client, tenant on grants, `claimAssertion`, `disableClient`, `revokeForUserTenant`, cleanup keeps confidential clients | `server/src/repositories/__tests__/store-contract-oauth.ts` (memory; Prisma in `test:db`) |

## MUT-598 — Malafat's connector on /mcp (ADR-254 D11)

| What | Where |
|---|---|
| The tools list and write the tenant's firm only, audited `via: malafat`; the person's own profile and inbox refused; partner (OWNER) only; `agent_access` still applies; an agent's own token unchanged | `server/src/__tests__/mcp-delegated.test.ts` |
| Each §4.7 revocation ends `/mcp`: Connected apps, disconnect, per-firm switch, client disable, account disable; leaving the firm hides it from the tools | same |

## MUT-594 — Malafat member sync, partners own the firm (ADR-254)

| What | Where |
|---|---|
| Sync adds pending seats; a claim makes the D3 membership; re-role; legacy members untouched; NOT_CONNECTED; duplicate subjects; key only | `server/src/__tests__/routes-member-sync.test.ts` |
| A PARTNER invites an accountant and makes a share link, an ASSOCIATE gets 403; name, type, firm request and members refused `MANAGED_IN_MALAFAT`; a partner's own connector never sees the firm; a role change takes effect | same |
| A removal ends the membership and the delegated token on the next call; listed again comes back | same |
| Seats in both stores: claim once, re-role, removal revokes that tenant's grants only, `memberSyncAt` | `server/src/repositories/__tests__/store-contract-oauth.ts` |
| `ownsProfile` on a Malafat firm | `server/src/__tests__/owns-profile.test.ts` |
| Local snapshot 17 → 18 | `src/hosted/local/__tests__/migrations.test.ts`, `format-fingerprint.test.ts` |

## MUT-596 — The portal's Malafat screens (ADR-254)

| What | Where |
|---|---|
| Office step: slug from any typed form, remembered, checked before leaving, not-found and required | `src/hosted/pages/auth/malafat/__tests__/{malafatSignIn.test.ts,MalafatPages.test.tsx}` |
| Return: one exchange, fragment stripped, declined/expired, consent with currency, link with password (wrong then right), linked elsewhere | `MalafatPages.test.tsx` |
| Connected apps (row only where on, confirm, Keep), members (read-only, nothing when not Malafat's), via Malafat, second way in (first password, Not now, not for others) | `src/hosted/components/__tests__/MalafatAccountScreens.test.tsx` |
| Server: captureSource malafat, `GET /v1/members` (order, stranger 404), ownSignIn/ownPassword and the first password with no current one | `server/src/__tests__/routes-malafat-portal-support.test.ts` |
| QA plumbing: local-http client only with the flag and only on this machine, the admin switch (on, not fed, dark) | `server/src/__tests__/routes-malafat-qa-plumbing.test.ts`, `config.test.ts` |
| Recorded flows (brief §12): first sign-in, link existing, declined, partner invites / associate can't, submitter expense, ledger read-only, Connected apps, members, second way in | `qa/specs/portal-selfservice/malafat-delegation.spec.ts` |

## MUT-595 — Sign in with Malafat (ADR-254)

| What | Where |
|---|---|
| Round trip: PKCE + state to the firm's own origin, token revoked; refusals as `#error=`; a state once; office preflight | `server/src/__tests__/routes-malafat-sign-in.test.ts` |
| The three first sign-ins: new (ACTIVE, trial, no review, seat claimed), existing account (password proof only, never by email), linked (straight in) | same |
| Phone: fixed return, S256 verifier required, code burns on first try, device token | same |
| Switch off for the firm, firm not bound, IDENTITY_LINKED_ELSEWHERE, currency/timezone/terms, Malafat down, MALAFAT_SIGN_IN off | same |
| Sign-in attempt and link in both stores | `server/src/repositories/__tests__/store-contract-oauth.ts` |

## MUT-618 — "Email me a sign-in code" (2026-11-14, ADR-256)

| Layer | Tests | AC |
|---|---|---|
| Pure | `server/src/auth/__tests__/sign-in-code.test.ts` (policy, generator, digest, who gets mail); `src/hosted/pages/auth/__tests__/signInCode.test.ts` (digits, refusal mapping, PostHog reasons) | AC2, AC3 |
| Store | `store-contract-sign-in-codes.ts` on memory and Postgres (single use, expiry, resend cancels, fifth miss kills, prune) | AC3 |
| Routes | `server/src/__tests__/routes-sign-in-code.test.ts`: same answer and floor for real / unknown / disabled / password-less; mail only for real, not for a Malafat-made account; Turnstile and origin on the portal ask only; budgets per address (shared by both asks, not /recover's) and IP; cookie and device sessions audited `email-code`; once, 10 minutes, resend, 4-3-2-1 then too many tries then 429; unknown answers like real; under review 403; no step-up stamp; change password and close account still need the password | AC1–AC5 |
| Portal | `SignInCode.test.tsx`: link beside Forgot, email first, the full step, Arabic-Indic digits, each refusal, under review, resend after 60 s, back to password, RTL | AC1, AC6 |
| Release-QA | `portal.signin.email-code` (stubbed, en + ar), `portal-selfservice.signin.email-code` (live outbox, en + ar) | AC1, AC6, AC7 |

## MUT-535 — the monthly summary mail (ADR-259)

- `routes-verdict.test.ts` (MUT-535 block): `readProfileFigures` gives the verdict's came-in and owed figures; no entries in a month though money is owed.
- `billing/__tests__/monthly-summary.test.ts`: the month in Jerusalem (and across the year), a western profile still in the month, panels per currency without zero rows or retired currencies, no entries → no panel, the D7 default / OFF / ON_ALL and what turning the switch stores.
- `monthly-summary-mail.test.ts` (memory store + memory mailer, people made through the API): one mail per payer with the overview and opt-out links, Arabic, the yearly line after 2 paid invoices and not without Stripe, trialists, AC5, opted-out / nobody paying, an operator-made account with an unconfirmed address is mailed (TD-315), Malafat default and ON_ALL, month-not-over, dry run and duplicates, the send budget and the cap, a read failure waits.
- `routes-monthly-summary-mail.test.ts`: job token and counts, no Stripe, operator dry run, the switch (default, Malafat-only → ON_ALL, session needed), the opt-out door (on/off, other pepper or garbage → 404, another site → 403). `mail-off-token.test.ts`.
- `templates.test.ts` (monthly-summary: panels, Arabic isolation and Levantine months, empty rows, yearly line, opt-out footer, Arabic counts; ADR-159 pin with the allowed amounts), `mailer.test.ts`, route-security and no-self-registration pins.
- Portal: `MonthlySummarySwitchRow.test.tsx`, `MailOffPage.test.tsx`; local `migrations.test.ts` 19 → 20 and the fingerprint; `PrivacyPolicyPage.test.tsx`.
- Terraform: `monthly_summary_mail.tftest.hcl` (off by default, on with mail and the switch, never without mail).
- Release-QA (portal-live): `monthly-summary-mail` (core), `monthly-summary-off-link` (Arabic), `monthly-summary-account-switch`, `monthly-summary-yearly-line` (Stripe sandbox).

## MUT-630/631 — no buyer email, billed line, item line or garbled name as the vendor's (2026-11-21, ADR-241 addendum)

| Layer | File | Covers |
|---|---|---|
| Unit (vitest) | `server/src/receipts/extract/__tests__/buyer.test.ts` "MUT-630" | a customer-number row never ends the block; up to 2 contact rows past the cap (email, phone, labelled), nothing else, not past a non-contact row; block emails learned lower-cased, contact rows past the cap excluded but never learned; digits inside an email are no phone or ID; `startsBody`; `normalizeIdentifier` on emails; `learnedBuyerIds` keeps an email |
| Unit (vitest) | `extract.test.ts` "MUT-630/631" | a mobile bill's text layer gives no email or phone and its total; a billed line under the table header or on a money row (labelled `נייד`) is no phone; header and footer phones still read; a bill-to or learned email is no vendor email, a vendor's is; emails never in `vendorIdentifiers`; a table header or money row first gives no vendor; three garbled names give none (nor the row under them); five real names with Latin in them still read |
| Reader (memory store) | `receipts/__tests__/reader-buyer-memory.test.ts` | generation 5 stamp; a learned bill-to email is never filled on a later receipt; `withVendor` gives a saved vendor's name by registration no. (`source: 'vendor'`) |
| Script (memory store) | `scripts/__tests__/receipts-reread.test.ts` "--buyer-contacts" | lists a vendor (phone + email) and a To-review receipt (email) carrying the buyer's contact by id and field name only, writes nothing, no value in the output; only profiles of a `receipt_reading` holder |
| Bench | `server/ocr/bench/run.py --rescore … --compare` (main's extractor as the baseline) | 78 real receipts incl. `prod-8285ca9d.pdf`: 0 fields lost; wrong vendor 8 → 5, phone 10 → 7, email 6 → 3; the four production receipts give no vendor, phone or email |

Not run: `test:db` (no store change: the report only reads through existing repository methods).

## MUT-568 — the issuing core (2026-11-22, ADR-260)

| Layer | File | Covers |
|---|---|---|
| Unit (vitest) | `server/src/issuing/__tests__/compose.test.ts` | type codes; dated VAT rate; quantity parsing; line math, both discounts, half-up rounding, VAT spread that always adds up; receipts carry no VAT; exempt dealer receipts only; ILS only; line and total refusals; copy labels |
| Store contract (memory + Postgres) | `server/src/repositories/__tests__/store-contract-issuing.ts` | number 1 + lines + Owed; per-type numbering from a starting number; **25 concurrent issues → 1..25, no gaps** (AC2); refusals take no number; same request key → same document; 320 paid in full; 400 pays a 305 up to what's owed; **credit note credits up to what's owed** (AC3); refused originals; **copies 0..3 under concurrency** (AC4); list paging and filters; issuer If-Match; reads are copies |
| Postgres only | `store-prisma-issuing.test.ts` | **UPDATE/DELETE/TRUNCATE refused by the database** on documents, lines, copies, counters (AC1); counter never moves back; documents survive a profile delete (R-D1) |
| Routes (memory store) | `server/src/__tests__/routes-issuing.test.ts` | feature and personal-profile gate; preview writes nothing; issue totals and Owed; idempotent replay; **no PATCH/PUT/DELETE route, the Owed out of the person's routes** (AC1); type-field, future and before-last date refusals; credit note and ORIGINAL_PAID; 320 and exempt-dealer receipts; copies and retried first copy; starting numbers and **gaps** (AC5); co-owner issues on the creator's feature; accountant reads, never writes; session-only audit |
| Matrix / guards | `accountant-route-matrix.test.ts` (5 issuing GETs seeded), `accountant-store-guard.test.ts`, `store-guard.test.ts`, `api-key.test.ts`, `writability-drift.test.ts`, `prisma-account-purge-catalog.test.ts`, `rollback-check.test.ts` | the new domain, scopes, the owner-flag read, purge exemptions, rollback hazard |

No release-qa flow: MUT-568 has no user-visible screen; MUT-570 (portal) and MUT-573 (phone) carry the flows.

## MUT-569 — the uniform file (מבנה אחיד 1.31) (2026-11-22, ADR-272)

| Layer | File | Covers |
|---|---|---|
| Formats | `server/src/issuing/uniform-file/__tests__/format.test.ts` | record widths add up to the spec (466/19/95/444/339/222/110) and the spec's start positions; alpha/numeric padding; signed amounts and quantities; ISO-8859-8 text: Hebrew kept, points and bidi marks dropped, punctuation to ASCII, Arabic in Hebrew letters with final forms, Arabic-Indic digits; `encodeLine` refuses anything else |
| Writer | `…/__tests__/export.test.ts` | AC2 INI summary = BKMVDATA counts, A000 1002 = Z900 1155, running record numbers, one primary id in three places; AC3 no documents → A100 + Z900; CRLF and widths; the A000 header fields; Israel time across DST; a 305 with a document discount adds up (lines → 1219, 1219 + 1220 = 1221, + 1222 = 1223, each line qty × 1265 + 1266 = 1267); 330 names its 305; 400 is C100 + D120 (walk-in key 0); 320 has D110 + D120 (bank 4); customer key, VAT number and an Arabic name |
| Package | `…/__tests__/package.test.ts` | the zip's OPENFRMT folder, inner BKMVDATA.zip and report; the report in ar/en, escaped, empty case |
| Routes | `server/src/__tests__/routes-uniform-file.test.ts` | every type in range with headers and audit; out of range and another profile left out; AC3 empty; reversed, future and malformed ranges 422; accountant 200; personal and feature-off 404 |
| Store | `store-contract-issuing.ts` | `inRange` inclusive bounds, order, lines, per profile (memory locally; Prisma in CI, TD-323) |
| Fixture | `server/src/__tests__/uniform-file-fixture.test.ts` | AC1 ≥ 2,000 records (2,579), < 4 MB, every type (300, 305, 320, 330, 400; 300s added 2026-12-03 for MUT-567), Hebrew and Arabic; writes the simulator files with `UNIFORM_FILE_FIXTURE_OUT` |
| Portal | `src/hosted/pages/invoicing/__tests__/UniformFileExport.test.tsx` | last year by default, download call and counts, empty, reversed dates refused, failure toast and retry, reader copy |
| Release QA | `qa/specs/portal/invoicing.spec.ts` | `@portal.invoicing.uniform-file`, `@portal.invoicing.uniform-file-empty` |

The simulator pass itself (AC1) is Basel's step: `docs/operations/tax-authority/uniform-file/README.md`.

## MUT-1865 — PAdES B-LTA, archive time-stamp (2026-12-13, ADR-545 d7)

| Layer | File | Covers |
|---|---|---|
| Levels and policy | `server/src/issuing/pdf/sign/__tests__/archive-timestamp.test.ts` | AC1 two signatures, DocTimeStamp/ETSI.RFC3161, four revisions, the time-stamp covers the signature and its DSS; AC2 VRI entry for the token; AC3 LTV after the signer's end; a byte changed in the time-stamp revision or the covered DSS is caught; AC7 original refuses, copy B-LT and logs; AC5 short-lived authority warns, a 9-year one doesn't; a time-stamp on a B-T file verifies but is not B-LTA |
| Defaults | `pades.test.ts`, `sign.test.ts`, `signing-check.test.ts`, `routes-issuing-pdf.test.ts` | default level B-LTA (AC4 `signing:check` prints `level B-LTA; LTV: ok`) |

Not yet: AC6 EU DSS validator report (local Docker, heavy queue).

## MUT-855 — PAdES B-LT, DSS with revocation data (2026-12-13, ADR-545)

| Layer | File | Covers |
|---|---|---|
| Incremental writer | `server/src/issuing/pdf/sign/__tests__/incremental.test.ts` | original bytes are the prefix; every xref entry points at its object; `/Prev` chains; pdf-lib re-reads; two revisions chain; junk after %%EOF refused; DSS: each value once, Flate, VRI entry, ESIC extension; a second DSS update keeps and reuses what is there |
| Revocation | `revocation.test.ts` | OCSP good / revoked / unknown; forged response; delegated responder with and without id-kp-OCSPSigning; answer not current at signing time; one retry then CRL fallback; CRL listing the certificate; CRL signed by another key; no URL skipped; issuer fetched from caIssuers; 1-hour cache; oversized reply refused while streaming |
| Levels and policy | `pades.test.ts` | AC1 DSS revision with certs, OCSPs, VRI; AC5 LTV passes after the signer's end with the dev root, fails without anchor, without DSS, after the TSA's end; AC4 original refuses, copy degrades and logs, revoked signer refused (both), boot status error/info; AC8 B-T kill switch makes no revocation call; a later revision changing a page or the catalog is reported, a DSS-only one is not |
| Routes | `server/src/__tests__/routes-issuing-pdf.test.ts` | original, copy and view copy are B-LT; only the kept original is signed with `original: true` |
| Evidence | `server/src/scripts/__tests__/signing-check.test.ts` | `signing:check` prints `level B-LT; LTV: ok` |

Not yet: AC6 EU DSS validator report (local Docker, heavy queue) and AC7 Acrobat "LTV enabled" (waits for the CA chain). No release-qa flow: nothing a person sees changes.

## MUT-641 — signed issued-document PDFs (2026-11-22, ADR-265)

| Layer | File | Covers |
|---|---|---|
| Signer | `server/src/issuing/pdf/sign/__tests__/sign.test.ts` | AC1 intact CAdES-detached signature + time-stamp; AC2 one byte changed anywhere (content, dictionary, CMS, signature, end) fails; bytes appended after signing; AC5 key and TSA outages reject; key/certificate mismatch refused; panel language; KMS request carries only the digest; RFC 3161 client refuses HTTP errors, refusals, another nonce or digest; config → signer |
| Render gate | `server/src/issuing/pdf/__tests__/gate.test.ts` | AC6 the MUT-640 gate on signed output, 3 styles × he/ar/en; signed files in `server/.pdf-e2e/*-signed.pdf` |
| Routes | `server/src/__tests__/routes-issuing-pdf.test.ts` | AC4 POST, GET and the accountant's GET signed, preview unsigned; the original replayed byte-for-byte; no signer → 503, no copy counted; AC5 outage → 503 JSON, retry with the same key is the signed original |
| Interim certificate | `sign.test.ts` | a stand-in KMS (public key + digest-only signing) self-issues the certificate in the business name and it signs PDFs; EC P-256 path; unsupported algorithms and a KMS signing with another key refused; the CSR's subject (C, O, serialNumber, CN), extension request and KMS signature verify. Live check 2026-11-22: `openssl req -verify` OK on an RSA 3072 request. Live check 2026-11-22: DigiCert, Sectigo and FreeTSA tokens verify (and again under the stricter token check; Sectigo and FreeTSA over https) |
| Review fixes | `sign.test.ts`, `routes-issuing-pdf.test.ts`, `tests/issuing_signing*.tftest.hcl` (Terraform 1.9.8 as CI, and 1.15) | the outage then a fresh-key retry is the original (and the failure is logged), and the failed request's own retry is then a copy; KMS 403 is KEY_UNAVAILABLE without a retry; a chunked reply past 256 KB is refused while it streams; setup errors give 503 SIGNING_NOT_CONFIGURED with a reason; the view copy is signed once per 10 minutes; a certificate outside its validity, a chain CA-first or out of order, and an unreadable chain are refused; a time-stamp token with a broken signature, from a non-time-stamping certificate, or 60 minutes off is refused; KMS and the TSA each retry once; padding bytes are flagged; the boot status (info, warn within 30 days, error past the end); Terraform keeps the key (prevent_destroy) and fails a chain without a key |
| Config | `server/src/__tests__/config.test.ts` | AC3 dev refused in production; kms needs key, chain, TSA; a private key in the chain is refused |
| Store | `store-contract-issuing.ts`, `store-prisma-issuing.test.ts` | the first original kept wins; another profile sees none; the trigger refuses UPDATE/DELETE/TRUNCATE |

Independent check: poppler `pdfsig` and `openssl cms -verify` on the generated files (ac-evidence). No release-qa flow: no screen yet (MUT-570/573).

## MUT-640 — issued-document PDF (2026-11-22, ADR-261)

| Layer | File | Covers |
|---|---|---|
| Render gate | `server/src/issuing/pdf/__tests__/gate.test.ts` | AC1/AC5 3 styles × he/ar/en: zero `.notdef`, every word extractable (NFKC), RTL first word rightmost; AC3 black and blue ink only; AC4 logo / no logo; draft mark; unknown style → Professional; PDFs in `server/.pdf-e2e/` (AC2, human look) |
| Routes | `server/src/__tests__/routes-issuing-pdf.test.ts` | produced copies: original then copy, a retried key keeps its copy; view copy counts nothing; preview draft writes nothing; accountant views, can't produce |
| Store contract | `store-contract-issuing.ts` | a copy's request key returns the same copy |

No release-qa flow: no screen yet (MUT-570/573 show and share the PDF).

## MUT-710 — two-step sign-in, portal (2026-11-25)

| Layer | File | Covers |
|---|---|---|
| Unit | `src/hosted/twoFactor/__tests__/twoFactor.test.ts` | answer and failure mapping, challenge and setup-required parsing |
| Component | `src/hosted/twoFactor/__tests__/TwoFactorDrawer.test.tsx`, `src/hosted/pages/auth/__tests__/SignInTwoFactor.test.tsx` | turn on with the app (password, QR, code, ten codes, Done waits for the tick), wrong password, manage and turn off, off refused while issuing, the sign-in second step |
| Release-QA (live API) | `qa/specs/portal-selfservice/two-factor.spec.ts` | enrol-app, sign-in (en + ar), recovery-code, email, reset |
| Release-QA (stubbed) | `qa/specs/portal/two-factor.spec.ts` | issuing-required prompt opens the drawer over the issue drawer |
| Component | `src/hosted/pages/auth/__tests__/SetupPage.test.tsx` "a link for an account with two-step sign-in" | after the link's step, the sign-in's own second step leads on to Home; the used link is asked once |
| Integration | `server/src/__tests__/billing-gate-routes.test.ts` | a read-only or locked person can read two-step sign-in and start an enrolment; every two-step route is classified in the lapse gate |
| Phone (mutaba3a-flutter) | `test/core/api_client_test.dart`, `test/domain/services/auth_service_two_factor_test.dart`, `test/presentation/screens/sign_in_two_factor_test.dart`, `test/presentation/screens/two_factor_screen_test.dart`, `test/presentation/widgets/two_factor_issuing_prompt_test.dart`; QA `ios.auth.two-factor-sign-in`, `ios.issuing.two-factor-required` | error mapping, finish and resend, the second step after password and emailed code, Settings › Two-step sign-in, the issuing prompt |

## MUT-710 — two-step sign-in and the authentication log, server (2026-11-22, ADR-274)

| Layer | File | Covers |
|---|---|---|
| Pure | `server/src/auth/__tests__/totp.test.ts`, `two-factor.test.ts`, `observability/__tests__/auth-log.test.ts` | RFC 6238 vectors, recovery codes, sealing, the log line |
| Store contract | `repositories/__tests__/store-contract-two-factor.ts` (memory + Postgres) | conditional counters; `reserveTry` lets exactly 5 of 12 parallel tries through; single-use challenge, step, recovery code |
| Sign-in | `__tests__/routes-two-factor-sign-in.test.ts` | password, emailed code, cookie and device; wrong/expired/replayed codes; 8 parallel wrong codes (≤4 judged, rest locked, one lockout audit); 5 parallel right codes → one session; one recovery code on two challenges → one session; email method and resend; D6; throttle not cleared; every setup link incl. SETUP after `--lock`; the auth_event lines carry no secret |
| Management | `__tests__/routes-two-factor-enrolment.test.ts` | app and email enrolment, proof, parallel confirm, switching, new codes, off refused while issuing, operator reset |
| Gate | `__tests__/routes-two-factor-gate.test.ts` | the four routes, enrolled false/true, no idempotent replay of the refusal, disconnect open |
| Terraform | `infrastructure/terraform/tests/auth_log.tftest.hcl` | 365-day bucket, location, pinned sink filter |

Release-qa flows (brief §5) wait for the portal and phone screens.

## MUT-660 — documents due, not for invoice, the books split (2026-11-22, ADR-270)

| Layer | File | Covers |
|---|---|---|
| Domain | `server/src/issuing/__tests__/documents-due.test.ts` | every preference × Owed/Received; AC2 3,400 → 1,000 → second receipt; partial payments; no client (N1); exempt; non-₪; mixed splits; receipt number; attached invoices; marks; deleted/credited/reversed; order; older than (month ends) |
| Domain | `server/src/issuing/__tests__/ledger-plan.test.ts` | `fromEntryMode` take vs link vs refuse; `entryAmount` |
| Domain | `server/src/income/__tests__/invoice-class.test.ts` | split order, mixed shares, the reconciliation property (AC9), `invoiceStatusOf` |
| Store contract | `store-contract-issuing.ts` (memory + Prisma) | linked 305 for a credited Owed; linked 320 for a partial payment; linked 400 keeping its invoice; no-client 320; `dueInputs` with documentsDue; `setNotForInvoice` all-or-nothing, idempotent, versions, HAS_TAX_DOCUMENT, credit note lifts it; `incomeContext` |
| Routes | `server/src/__tests__/routes-documents-due.test.ts` | gate (404), AC1 preference, AC2, AC3, N1, Issue all refusals and replay, AC6/AC8 bulk + count, AC5 + If-Match + idempotent single mark, older than, accountant read-only; Reports split and non-invoicing unchanged (AC10); export `invoice_status` |
| Mail | `server/src/billing/__tests__/monthly-summary.test.ts` | two split lines on invoicing profiles; no key elsewhere |
| Local | `src/hosted/local/__tests__/migrations.test.ts`, `format-fingerprint.test.ts` | snapshot 21 → 22 |
| Portal | `src/hosted/pages/__tests__/DocumentsDue.test.tsx` | grouping, reasons, Issue all, bulk + Undo, credit-note refusal, older than (D21), hidden at 404; Home group and its absence; the row mark (If-Match, refusal, marked state); the client field (If-Match, hidden at 404); the Reports card |
| Release-QA | `qa/specs/portal/invoicing.spec.ts`, `reports.spec.ts` | `@portal.invoicing.to-issue-issue-all`, `…to-issue-bulk-not-for-invoice`, `…not-for-invoice-refused`, `…client-documents-preference`, `@portal.reports.invoice-split` |

The phone half (Flutter, `ios.recent.to-issue`) is the MUT-660..665 planning session's.

## MUT-702 Part A — three plans, provider-neutral (2026-11-22, ADR-275)

| Layer | File | Covers |
|---|---|---|
| Pure | `server/src/billing/__tests__/plans.test.ts` | plan names; `TIER_OF` round trip; `RANK` (Solo = Freelancer < Business < Firm); `changeTimingOf` for every current tier × target plan; `nextPlanAbove`; the `PLAN_LIMITS` table and its monotony; `currentPlanOf` (none, read-only/locked/Malafat ignored, GRACE counts, highest rank, Solo over Freelancer on a tie) |
| Pure | `server/src/billing/__tests__/entitlement.test.ts` | a trial is BUSINESS (active, read-only, locked); grants and subscriptions rank Firm > Business > Solo = Freelancer (ties fall to expiry / period end); legacy Freelancer still covers its owner's profiles; ACCOUNTANT neither covers nor outranks |
| Routes | `server/src/__tests__/routes-operator-billing-firms.test.ts` | SOLO and BUSINESS granted and revoked on the console route and the admin route; the profile resolves to the tier; audit carries it |
| Routes | `server/src/__tests__/billing-routes.test.ts` | `currentPlan`: null with nothing, business in a running trial and null after it, solo / business / firm grants, a legacy Freelancer subscription, a lapsed one alone null, best tier across profiles, Malafat names no plan |
| Routes | `server/src/__tests__/billing-core.test.ts` | `/v1/me` reports a trial as BUSINESS |
| Portal | `src/hosted/pages/operator/__tests__/OperatorAccountPage.test.tsx` | Solo, Business, Firm, Freelancer (legacy) in order, Solo chosen; granting Business sends BUSINESS and lists it |
| Release-QA | `qa/specs/portal-selfservice/operator.spec.ts` `@portal-selfservice.operator.billing-grant-business` | the operator grants Business on a 375 px phone; the CLI's list shows it. Written, not yet run (needs the shared local API). |
| CI only | `test:db` | the Prisma enum accepts SOLO and BUSINESS (existing grant round trips run against Postgres in CI) |

### MUT-722 — "Finish setting up invoicing" after a save (2026-11-25)
- Unit: `src/hosted/components/__tests__/setupHint.test.ts` (availability rules incl. personal, Malafat, not owned, no feature, local mode; first missing step; `?step=` parse; once-a-day memory incl. storage that throws; the hook due/not due and never asking where unavailable). `Toast.test.tsx` › detail line.
- Release-QA: `portal.invoicing.setup-hint` (AC1–AC4 and Arabic) passing; neighbours `portal.invoicing.setup`, `issue-gate`, `offer-after-save` re-run and passing.
- Phone (Flutter repo): `test/presentation/screens/invoicing/setup_hint_gate_test.dart`, `invoicing_setup_screen_test.dart` › initial step; flow `ios.invoicing.setup-hint`.

## MUT-643 — a credit note against a paid invoice (2026-11-24, ADR-276)
- Unit: `server/src/issuing/__tests__/credit-split.test.ts` (cap, split, newest-first release); `settlement.test.ts` (a credited 320); `statements/__tests__/period.test.ts` (refunds figure, identity); `summaries/__tests__/activity.test.ts` (refund nets out); `period-pack/__tests__/report-refunds.test.ts`.
- Store contract (memory + Prisma): `store-contract-issuing.ts` "MUT-643" block: AC1 refund on a paid 320 with the statement ending at 0 and the period nets out; AC3 kept credit; split and choice; newest-first across two payments; AC2 cap; a non-owned Owed keeps the old rule; idempotent retry; AC5 reverse refused.
- Routes: `routes-issuing.test.ts` "MUT-643" block (preview facts, ORIGINAL_PAID with paid, refund issue, date and paidPart guards, keep).
- Local: the fingerprint row and fixture for `refunds`.
- Release-QA: `portal.invoicing.credit-note-paid-refund`, `credit-note-paid-keep`, `credit-note-cap`.

## MUT-644 — closed profiles' issued documents: the retention sweep and the owner's archive (2026-11-25, ADR-277)

| Layer | File | Covers |
|---|---|---|
| Pure | `server/src/issuing/__tests__/retention.test.ts` | `retentionEndsOn` (any day of the year → 1 January of year + 8; null), `sweepCutoff` at the UTC year boundary and its agreement with `retentionEndsOn`, a cancellation's Israel date |
| Pure | `server/src/repositories/__tests__/prisma-purge-tables.test.ts` | `RETAINED_ISSUING_TABLES` equals the "kept 7 years" exemptions; none is purged; the retention log is exempt |
| Store contract (memory + Prisma) | `store-contract-issuing-retention.ts` | AC1 with a clock: issue (receipt with a kept original, a cancelled payment request), close and purge → the rows survive and the profile is listed (by name, by VAT prefix, by due date) → not due on 31 Dec 2034 23:59:59 UTC → swept on 1 Jan 2035, every retained table empty, SWEPT logged with counts → `nothing` after; a live profile `not_closed`; a profile with only business details is due at once; `ARCHIVE_EXPORTED` rows in order |
| Runner | `server/src/accounts/__tests__/issuing-retention-sweep.test.ts` | the purge keeps; the sweep waits for the date; dry run deletes nothing; the hourly purge runs it (`issuingProfilesSwept`), never when dry; the cap (`incomplete`); one profile's failure, or the whole sweep failing, never stops the purge |
| Routes | `server/src/__tests__/routes-issuing-retention.test.ts` | find by name and VAT number with `retainedUntil`; the archive's zip (the original byte for byte as sent, a signed copy, the uniform file, README) and its log row; 409 for a live profile, 404, 422, 401; the sweep route before and after the date, dry and real |
| CLI | `server/src/scripts/__tests__/issuing-retained.test.ts`, `users-cli.test.ts` | list, archive written to `--out` with the reference, a refusal, required options, sweep dry run; the purge line names the swept count |
| Portal | `src/hosted/components/__tests__/CloseAccountDrawer.test.tsx` | Kept always shows the issued-documents line, even when every profile is deleted |
| Privacy | `src/pages/landing/__tests__/PrivacyPolicyPage.test.tsx` | the deletion section names the 7 years and the copy on request; the new date (en, ar) |
| Release-QA | `qa/specs/portal/account.spec.ts` `@portal.account.close-keeps-issued` | the line in English, then in Arabic right to left |
| Phone | Flutter `test/presentation/screens/account_close_test.dart`, `integration_test/qa/account_close_scenario.dart` (`ios.account.closing`) | the line in English and Arabic |

**Amended 2026-11-25 (per-document retention, erasure after hand-over; API 1.139.0-mut644):**

| Layer | File | Covers |
|---|---|---|
| Pure | `server/src/issuing/__tests__/retention.test.ts` | `retainedUntil` (the day after the 7th anniversary; 29 Feb → 1 Mar), `sweepCutoff` agrees with it on every day of 9 years, the UTC day is never early in Israel, `retentionDateOf` (the later of the date and a cancellation's Israel date), `handsOverArchive` (notice version, logged no later than the erasure) |
| Pure | `prisma-purge-tables.test.ts` | per-document and per-profile tables partition the retained set; `issued_documents` deleted last |
| Store contract (memory + Prisma) | `store-contract-issuing-retention.ts` | clock: a 2024 receipt (copy + original) and a 2026 payment request cancelled into 2027 → the receipt goes alone on 2031-03-11 (4 rows), the request and profile rows stay; the request goes on 2034-01-02 with the business details, logo and counters; two SWEPT entries with `remaining`/`profileRows`. Erase: `not_closed` when live; refused with no archive, with a pre-notice archive, with one logged after; erased after a notice archive, ERASED with `archiveEventId`; `nothing` after |
| Runner | `issuing-retention-sweep.test.ts` | due the day after the anniversary; two documents years apart: the older on its day, the newer kept, the profile's rows with the last; `deleted`/`remaining`/`documentsDeleted` |
| Routes | `routes-issuing-retention.test.ts` | listing's `nextSweepOn`/`retainedUntil`; README keep notice in en/ar/he and `noticeVersion` logged; per-document sweep through the route; erase 401/422/409 `ARCHIVE_NOT_HANDED_OVER` → archive → 200, ERASED logged, then 404; 409 `PROFILE_NOT_CLOSED`; 404 unknown |
| CLI | `issuing-retained.test.ts` | list line, sweep (dry and real), erase with `--org`, refusal reason, required reference |
| Portal / privacy / QA | `CloseAccountDrawer.test.tsx`, `PrivacyPolicyPage.test.tsx`, `qa/specs/portal/account.spec.ts` | "7 years from the date of each one"; the privacy policy's earlier-deletion clause |

### MUT-661: issue as you record
| Layer | File | Covers |
|---|---|---|
| Routes | `server/src/__tests__/routes-settle-and-issue.test.ts` | AC3 receipt on the tax invoice for 1,000 (2,400 stays owed), AC4 invoice-receipt, next payment its own document, AC5 `issue:false`, AC6 No document / marked, AC7 failed issue keeps the payment (allocation number required) and the document due, setup incomplete, retry with the same key (one payment, one document), 404 without invoicing, 422 over outstanding, payment-only refused on a tax invoice's Owed |
| Portal | `DocumentsPreferenceAsk.test.tsx`, `RecordPaymentDrawerIssue.test.tsx`, `issueOffers.test.ts` | the ask (four choices, saved with the fresh version, Arabic, failure), the control (on by default, off, failed issue message, hidden for No document, locked on a tax invoice's Owed), offers by preference |
| QA | `portal.invoicing.issue-as-you-record`, `ios.invoicing.issue-as-you-record` | see the brief |

---

## MUT-586 — currency named on several rows (2026-11-25)

| Layer | File | Covers |
|---|---|---|
| Unit (vitest) | `server/src/receipts/extract/__tests__/extract.test.ts` "MUT-586" | a single named currency takes its clearest row, not the first; two currencies, or one the API does not take, still give none however clear the rows |
| Bench | `server/ocr/bench/run.py --rescore --compare` | 0 fields lost against main; he currency up (photos 9/12 to 10/12, real 21/53 to 29/53); wrong-and-confident unchanged |

---

## MUT-735 — usage metering and Operator › Usage (2026-11-25)

| Layer | File | Covers |
|---|---|---|
| Unit (vitest) | `server/src/usage/__tests__/pure.test.ts` | Jerusalem month edges (winter 21:59/22:00 UTC, summer 20:59/21:00, another server TZ), reset day, kinds → meters (every doc type), closed detail vocabulary, doors, payer key (creator, personal, owner-less firm), caps per plan and levels 80/90/at cap, buckets and p95, retention cut-offs |
| Unit | `server/src/usage/__tests__/route-meter.test.ts` | aggregate per day/route/plan/class with buckets; due-driven flush (no timer); a failing flush never throws and is dropped; p99 < 1 ms (0.2 ms with `BENCH=1`) |
| Contract (memory + Postgres) | `server/src/repositories/__tests__/store-contract-usage.ts` (+ `store-{memory,prisma}-usage.test.ts`) | idempotent record, unmetered kinds, cap under/at/0, race at cap − 1 ×5 (Postgres), zero rows, rollup, standing, people near/capped/over + keyset paging, byProfile, route adds, prune, purgeSubject; Postgres-only: rolled-back transaction leaves nothing, the rollup is one query |
| Migration | `migration-mut735.test.ts` | this month's DOCUMENTS/SCANS backfilled per payer (creator, personal owner, firm), last month and unfinished uploads not; schema matches |
| Purge | `prisma-account-purge-catalog.test.ts` | the person's usage (payer and actor) leaves no trace |
| Routes | `usage-metering.test.ts`, `route-usage.test.ts`, `billing-routes.test.ts` (usage), `routes-operator-usage.test.ts`, `routes-usage-prune.test.ts` | issue → one event (replay none), every type counts, co-owner counts to the creator, the access log sees the plan; scans count at complete once (abandoned never); route keys (template, UNMATCHED, `app.all`), probes not counted; /v1/billing levels and limits; operator 404 for others, overview/people/account/routes, CSV needs the step-up and has a BOM; the prune job |
| Portal (vitest + RTL) | `OperatorUsagePage.test.tsx` | the tab, by plan, month switch reads that month, empty month, People with meters/levels/links, filter, Routes, CSV through the step-up, refusal, Arabic RTL, query keys, month list; the account section (six months, no cap, per profile) |
| QA | `portal-selfservice.operator.usage-{overview,account,routes,csv}`, `portal-selfservice.usage.billing-usage` | the live API: Usage tab, People, account section, routes after a flush, CSV with the passkey; a finished upload counts one scan in /v1/billing |

## MUT-736 — invoicing for everyone; the Tax Authority connection on paid plans (2026-11-26, ADR-282)

| Layer | File | Covers |
|---|---|---|
| Unit (vitest) | `server/src/issuing/__tests__/invoicing-on.test.ts` | flag on: business profile with no grant on; personal, Malafat firm, no owner off; flag off: the grant decides |
| Unit | `server/src/issuing/__tests__/tax-authority-plan.test.ts`, `billing/__tests__/plans.test.ts` | Starter refused naming Solo; paid plans and Freelancer allowed; `none`/`malafat` keep today's answer; PLAN_FEATURES, cheapestPlanWith, free plan never on sale |
| Config | `config.test.ts` | `INVOICING_FOR_ALL` off unless exactly "true" |
| Routes | `routes-invoicing-for-all.test.ts` | AC8 a new account issues with no grant; `/v1/me` names invoicing once; personal still 404; a revoke changes nothing while on; MUT-710's gate still applies; off = the grant decides |
| Routes | `routes-tax-authority-plan.test.ts` (plan scripted) | AC9 connect PLAN_LIMIT (+ canUpgrade with Checkout), GET plan/none, callback after a downgrade stores nothing (`taxAuthority=plan`, own page names Solo), decisions refused, disconnect works; AC11 suspended / not deleted / setup step / accountant reads it / connected again on a paid plan; AC10 preview MANUAL + automaticOn, issue without a number refused with the hint and no Tax Authority call, held CONTINUE never reported, typed number stored MANUAL and printed, malformed/moved as before, Solo automatic as before; reminders skip Starter |
| Portal (vitest + RTL) | `InvoicingSteps.test.tsx`, `ManualAllocationPanel.test.tsx` | step 5 on Starter (Upgrade opens Billing, no Connect, no explanatory line), suspended + Disconnect, Arabic «مستقل», `taxAuthority=plan`, PLAN_LIMIT on Connect re-reads the status, paid plan: Connect and no upgrade; the panel unchanged with `automaticOn` set |
| Phone (flutter test) | `issued_document_test.dart`, `issue_document_screen_test.dart` | `automaticOn` parsed (unknown = none); the card unchanged on Starter |
| QA | `portal.invoicing.starter-manual-allocation`, `starter-connect-refused`, `solo-automatic-allocation` (FakeApi) | Starter issues ₪6,000 with a typed number; step 5 upgrade / suspended / disconnect / Arabic; Solo connects and gets a number by itself |
### Landing copy, November 2026 (ADR-283)

| Layer | Where | What |
|---|---|---|
| Server | `routes-self-service.test.ts` | the doors say `starterPlan` from STARTER_PLAN, false by default |
| Unit | `signupDoor.test.ts`, `landingCopy.test.ts` | `starterPlan` only on a clear true; Starter only while signup is open; `faqFor` picks the answer per state; every FAQ key in ar + en |
| Page (RTL) | `LandingPage.test.tsx` | 9 questions, 10 with Starter; Starter copy in hero, Get it and FAQ; no price, checkout or trial; nothing names Starter or invoicing while it is off or the server is older |
| QA | `web.landing.starter-free-plan`, `web.landing.faq-month` | the Starter page in ar then en, and back off; the month's answers in en and ar |

## MUT-731 — the free Starter plan, server and portal (2026-11-26, ADR-284, ADR-285)

Written with the build; the full suites, `test:db` and the QA recordings run once at the end with the copy cleanup.

| Layer | File | Covers |
|---|---|---|
| Unit | `server/src/billing/__tests__/entitlement-starter.test.ts` | rows 6–8 on and off: nothing at all, legacy trial ended (day 15, day 31), failed / disputed / unpaid / trial cancelled before paying / 30 s after trial_end / native paused → Starter; deliberate cancel → read-only; null reason → read-only; Starter chosen after vs before the subscription; latest lapse decides (not rank); no owner → NONE; pause and covering subscriptions win |
| Unit | `billing/__tests__/business-cap.test.ts`, `plans.test.ts`, `usage/__tests__/pure.test.ts` | the cap state (no default, choice kept, stale or oversize choice), other coverage not counted, owners independent; Starter rank/limits/next plan/hard-cap sets; `hardCapOf`; small-cap levels 1/2/3 of 3 and 10/11/12 of 12 |
| Unit | `auth/__tests__/self-service.test.ts`, `billing/__tests__/trial-mail.test.ts`, `config.test.ts` | no trial on any sign-up branch; no day-27 stage; `STARTER_PLAN`, `SOLO_TRIAL_OFFER_SINCE` |
| Routes | `server/src/__tests__/starter-caps.test.ts` | 4th document 409 with details; canUpgrade false without Checkout; receipt on an issued invoice at 3/3 → 201 and counted; credit note refused; next Jerusalem month opens; refused → Solo grant → same key → 201; replay at 3/3 → original; co-owner capped by the creator; off → nothing refused; scans 13th start refused, race at 11/12 (second complete refused, receipt unfinished), expense receipt capped; second business refused / carried over created / `maxOwnedProfiles` 2 (6 off); partner refused; Issue all stops with `limit` |
| Routes | `server/src/__tests__/starter-plan.test.ts` | Starter ACTIVE and writable, `/v1/billing` usage limits 3/12; off → NONE; legacy trial → Starter; Continue free (read-only → Starter, idempotent, 409 NOTHING_TO_LEAVE, 404 off); two businesses: all read-only with reason PLAN_LIMIT until picked, PUT keeps one, gate and `/v1/me` agree, switch later, audit; WRONG_COUNT / not theirs / nothing to choose; a paid grant opens both; `billing:uncovered` empty; Solo trial offered once to new accounts, never to older ones, never while unset |
| Portal | `src/hosted/data/__tests__/planUsage.test.ts`, `components/__tests__/StarterPlan.test.tsx` | meters and levels; PLAN_LIMIT parsing; receipt exemption; Home's fuller meter, hide until the limit, per month/meter; Billing on Starter (en, ar), Upgrade from 90%, active business rows; Continue free (POST, toast); planLimit banner; the blocking pick dialog (nothing chosen, button label, PUT); Home 80/90/limit; nothing for a paid plan (no billing read) |
| QA (written, not run) | `qa/specs/portal/starter.spec.ts` (`portal.starter.*`, FakeApi `starter` seed) | Billing month (en/ar, 375 overflow), Issue drawer at 3/3, 13th scan before upload + by hand, second business, Continue free, pick dialog, Home notices; the trial step is declared hidden |
| Postgres (to add with the final run) | `test:db` | the migration round trip (`uuid[]`), the documents cap race in `issueTx` at 2/3 (one 201, one PLAN_LIMIT, no number gap) and the scan complete at 11/12 |

## MUT-740 — the issuer's country, and no issuing where no pack is live (2026-11-26, ADR-287)

| Layer | File | Covers |
|---|---|---|
| Unit (vitest) | `server/src/issuing/__tests__/jurisdictions.test.ts` | default IL; comma list upper-cased, trimmed, de-duplicated; junk is null; `isLive`; `assertLive` names the reason, country and live list |
| Config | `config.test.ts` | `INVOICING_JURISDICTIONS` default IL, a list, junk refuses the boot |
| Routes | `routes-issuing-setup.test.ts` | first save is IL and the setup status says so; AC1 a non-live country 422 and nothing saved; malformed country; a live non-Israeli country saves with no Israeli check digit and keeps its country on replace; AC4 wrong check digit 422, right one kept; AC3 the country changes until the first document then 409 `COUNTRY_LOCKED` (`countryLocked` true); a stored country no longer live can't issue or preview |
| Store contract | `store-contract-issuing.ts` | `country` round trip, IL on create (memory, and Postgres in `test:db`) |
| Portal (vitest + RTL) | `InvoicingSteps.test.tsx` | no default and a required choice; Jordan shows the notice and disables Next; a saved profile shows its country, locked after the first document; Arabic notice; the server's `VAT_ID_INVALID` reads as an invalid number |
| Terraform | `tests/invoicing_jurisdictions.tftest.hcl` | default sets no env; a wider list reaches Cloud Run upper-cased; junk refused at plan |
| QA | `portal.invoicing.setup` (country chosen first), `country-not-live`, `country-locked` (FakeApi) | the three scenarios; "an invalid Israeli number is refused" is route- and unit-tested, not recorded (the FakeApi has no check digit) |
## MUT-702 Part B — buying a plan (2026-11-26, ADR-288)

Written with the build. Full suites, `test:db` and QA recordings wait for Basel's final run.

| Layer | File | Covers |
|---|---|---|
| Unit | `billing/__tests__/plans.test.ts`, `checkout.test.ts` | the twelve list keys and their round trip; per-plan catalogs; plan Checkout metadata (plan, seller), `customer_update.address never`; Israeli VAT rate on the line item with automatic tax off; no rate = PRICES_NOT_SET; USD + Stripe Tax abroad; Solo trial params; Freelancer unchanged; address and Solo-trial rules; `vatRates` parsing |
| Unit | `billing/stripe/__tests__/checkout-gateway.test.ts`, `mirror.test.ts`, `provider.test.ts`, `sync.test.ts` | plan keys on their own products; ≤10 keys a call; `profile` expiry; address save/read; the VAT rate lookup by percent; solo/business/firm mirror; the adapter's order (address, expire, session); the Solo trial marked used once |
| Unit | `scripts/__tests__/stripe-plans.test.ts` | the spec's amounts (year = 10 months); empty → rate + 3 products + 12 prices; complete → nothing; ₪149 Firm → new price, key moved; wrong product/tax → moved; adopt `tier: firm`; Freelancer/Accountant untouched; the rate at the configured percent |
| Routes | `__tests__/billing-plan-checkout.test.ts` | `plans` and `billingAddress` on GET (empty when off); each plan's Checkout, ILS + VAT for Israel, USD abroad; ADDRESS_INVALID; PLAN_CHECKOUT_OFF; ALREADY_SUBSCRIBED; two tabs; Israel without a rate 503; the Solo trial once offered, refused before / for Business / when unset / once used |
| Infra | `server/infrastructure/terraform/tests/plan_checkout.tftest.hcl` | no env by default; `PLAN_CHECKOUT=true` when set |
| Portal | `components/__tests__/BillingDrawer.plans.test.tsx`, `session/__tests__/AuthGate.soloTrial.test.tsx`, `data/__tests__/countries-match.test.ts` | the plan row (both currencies, limits line, current plan hidden), + VAT for Israel, the body sent, No match, prefill, plans off = Freelancer step; the trial step's live price, the address step and the trial Checkout's body; typed-country matching in ar/en |
| Sandbox (by hand) | Stripe test mode | catalog script applied then "nothing to do"; product-tier check OK; a Jerusalem Solo Checkout totals 3900 + 702 ILS; a trial Checkout opens at 0 |
| QA (written, not run) | `qa/specs/portal/plans.spec.ts` (`portal.plans.*`, FakeApi `starter.plans`) | subscribe-plan, typed-country, address-prefilled; the trial step stays hidden (build constant) |

## MUT-741 — Israel as the first jurisdiction pack

| Layer | File | Covers |
|---|---|---|
| Server | `jurisdictions/__tests__/golden.test.ts` | AC1: hashes of composed documents (all types, 17%/18% boundary, exempt dealer, credit at the invoice rate, inclusive) and the uniform file bytes, recorded before the move |
| Server | `jurisdictions/__tests__/il-pack.contract.test.ts` | the Israel pack equals the old hard-coded rules; `DOC_TYPE_RANK` equals the Israeli code order; the registry; the boot check |
| Server | `jurisdictions/__tests__/boundary.test.ts` | AC2/AC3: the import guard, the `defaultPack()` list, no cycle, no `'ILS'` in the core, and the guard's own self-tests |
| Server | `__tests__/routes-uniform-file.test.ts` | AC4: the issue audit entry carries core and pack versions |
| Server | existing suites (compose, documents-due, uniform file, PDF, retention, stores, routes) | unchanged behaviour; fixtures pass `IL_PACK` |
| QA | none re-recorded | no user-visible change: the portal and phone flows read the same API |

## MUT-742 — jurisdiction and pack version on issued documents

| Layer | File | Covers |
|---|---|---|
| Postgres | `repositories/__tests__/migration-mut742.test.ts` | AC1/AC2: old documents, issuer and customers unchanged (md5 of every pre-existing column), old documents read IL and 1.0.0, the INSERT-only triggers (UPDATE, DELETE, TRUNCATE) still refuse, the MUT-644 bypass still deletes, the jurisdiction CHECK, wide tax IDs |
| Store contract | `store-contract-issuing.ts` (memory and Prisma) | a document keeps and reads back its jurisdiction and pack version; the issuer keeps `vatIdScheme` and a wide tax ID |
| Routes | `routes-uniform-file.test.ts` | the issued document's response and its issuer snapshot carry jurisdiction, pack version, country and scheme |
| Pack | `jurisdictions/__tests__/il-pack.contract.test.ts` | `taxId.scheme` is `IL_TAX_ID` |
| Existing | the MUT-741 golden hashes, uniform file, retention sweep and erase tests | unchanged behaviour |
| QA | none re-recorded | no user-visible change (additive API fields) |

## MUT-743 (server piece) — the rules read

| Layer | File | Covers |
|---|---|---|
| Pack | `jurisdictions/__tests__/il-pack.contract.test.ts` | each dealer type's `issues` equals what the dealer rule accepts; the drawer's order, defaults and entry types; the per-type form flags; languages, tax-ID mask, per-line VAT exemption, clearance kind; the pack version is still 1.0.0 |
| Builder | `issuing/__tests__/rules.test.ts` | Israel's rules; not live or no pack gives `live: false` and no rules; a pack with fewer dealer types and no clearance is served as is |
| Route | `__tests__/routes-issuing-rules.test.ts` | the default country, the issuer's country, `?country=`, a malformed country (422), the invoicing gate (404), an accountant's read, `Cache-Control` |
| Route matrices | `route-security.test.ts`, `accountant-route-matrix.test.ts` | the new route is listed and gated |
| QA | none yet | no screen changes in this piece; the portal piece extends `portal.invoicing.country-not-live` and re-runs the setup and issue flows |

## MUT-745 — the pack contract and per-pack fixtures (ADR-287 §8)

| Layer | File | Covers |
|---|---|---|
| Fixtures | `jurisdictions/__tests__/fixtures/{index,il,types}.ts` | each registered pack's rules by hand, golden hashes, route inputs and clearance failure; Israel's are the MUT-741/742/743 assertions, unchanged |
| Pack | `jurisdictions/__tests__/pack.contract.test.ts` + `pack-contract.ts` | every registered pack passes every check (identity, document types, dealers, languages, tax IDs, dated rules, lines add up, hooks, fixture present) and answers its fixture exactly; 28 broken packs each fail their check; every check is proven by one |
| Golden | `jurisdictions/__tests__/golden.test.ts` | per pack: composed-document hashes and statutory-file bytes from the fixture (Israel's 11 hashes and the uniform file, unchanged) |
| Pack (IL only) | `jurisdictions/__tests__/il-pack.contract.test.ts` | the Tax Authority codes, `DOC_TYPE_RANK` = Israeli code order, the registry and boot check |
| Boundary | `jurisdictions/__tests__/boundary.test.ts` | core imports no pack directory (any `<cc>`); Israel's allowlist unchanged; self-test for another pack |
| Routes | `__tests__/routes-pack-contract.test.ts` | per pack: the stamp, numbers 1-2-3 with no gaps, an idempotent retry, lines adding up, no change after issue, a refused clearance leaving no trace |
| QA | none | AC3 (`invoicing-<cc>.yaml`) open: the portal specs run on a stubbed API (brief, "Not done") |

## MUT-737 (server half) — open sign-up (2026-11-27, ADR-289)

| Layer | File | Covers |
|---|---|---|
| Rule | `auth/__tests__/self-service.test.ts` | every domain class opens ACTIVE on Starter with `openSignup`; off keeps the review branch |
| Config | `__tests__/config.test.ts` | `OPEN_SIGNUP` only exactly "true"; refused without `STARTER_PLAN` |
| Route | `__tests__/routes-open-signup.test.ts` | gmail.com sign-up → ACTIVE, Starter, signs in, class on the audit, no review mail or digest; disposable refused; approve/decline 409 `SIGNUP_REVIEW_RETIRED`, list works; release (Starter, audited, mailed once, ALREADY_DECIDED on re-run, `STARTER_PLAN_OFF`) |
| Route | `routes-self-service.test.ts`, `routes-operator-accounts.test.ts` | `openSignup` on the doors; `signupDomain` on the account view |
| CLI | `scripts/__tests__/users-cli.test.ts` | `release-pending-signups` dry run, `--apply`, idempotent re-run, exit 1 on refusal |
| Wiring | `email/__tests__/review-digest.test.ts`, `index-limiters-pruned.test.ts` | the digest sweep is not scheduled with the flag; index passes the flag |
| Terraform | `infrastructure/terraform/tests/starter_plan.tftest.hcl` | `OPEN_SIGNUP` off by default, on with Starter, refused without it |
| QA | with the UI half | `portal-selfservice.signup-webmail-starter`, `first-run-try-solo`, `first-run-stay-starter`, `portal.operator.signups-history` |

## MUT-750 slice A (server half) — Israeli VAT follows the item and the address (2026-11-27, ADR-290)

| Layer | File | Covers |
|---|---|---|
| Rule | `billing/__tests__/checkout.test.ts` | `taxRatesFor` IL / elsewhere / no country / IL with no rate |
| Gateway | `billing/stripe/__tests__/plan-gateway.test.ts` | `planOf` reads item rates; the switch sends them (and nothing when none); `retax` both directions, no proration, its key |
| Sync | `billing/stripe/__tests__/retax.test.ts` | into/out of Israel and no-op; IL→JO and JO→IL re-tax once, same country nothing; Freelancer never; transient 500 and refused code leave the old country |
| Route | `billing-yearly-switch.test.ts`, `billing-plan-checkout.test.ts` | an Israeli item keeps its rate through the switch; `vatRate` on `GET /v1/billing` |
| QA | with the UI half | `portal.billing.vat-lines-israel`, `portal.billing.no-vat-abroad`, `portal-live.billing.address-moves-out` |

## MUT-734 (server half) — plan changes (2026-11-27, ADR-291)

| Layer | File | Covers |
|---|---|---|
| Rule | `billing/__tests__/plan-change.test.ts` | every tier pair, Starter, business counts at cap−1/cap/cap+1, invalid picks, each refusal in order; the options |
| Gateway | `billing/stripe/__tests__/plan-gateway.test.ts` | upgrade payload (proration, pending_if_incomplete, tax rates, metadata, key); two-phase schedule; release |
| Route | `__tests__/billing-plan-change.test.ts` | previews; upgrade applied/pending/failed/AMOUNT_CHANGED/PREVIEW_EXPIRED; downgrade with and without a pick, mail, scheduled line, SCHEDULE_PENDING; undo; to Starter and its undo; the mirror applies a scheduled downgrade; PAID_BUSINESS_CAPS on/off |
| Mail | `email/__tests__/templates.test.ts`, `mailer.test.ts` | `plan-change-scheduled` in both languages |
| Terraform | `starter_plan.tftest.hcl` | `PAID_BUSINESS_CAPS` off by default, on when set |
| test:db | (CI) | the migration; cascade on closure (purge list entry) |
| QA | with the UI half | `portal-live.billing.upgrade-solo-business`, `downgrade-business-solo`, `to-starter`, `undo-downgrade`, `portal.billing.change-plan-pane` |

## MUT-733 (server half) — paid hard caps and the gift (2026-11-27, ADR-293)

| Layer | File | Covers |
|---|---|---|
| Rule | `usage/__tests__/gift.test.ts` | covers/available across meters, months, plans; `giftUntil` in winter and summer; `hardCapOf` with the rule |
| Route | `__tests__/paid-caps-gift.test.ts` | Solo 50/50 refused with `gift: available`, the gift taken, the same invoice and more go through, `graceUntil` and `gift.available` on usage, idempotent retry, GIFT_USED on the other meter; next month hard; GIFT_NOT_AVAILABLE early, on Firm (soft) and flag off; an upgrade lifts the cap |
| Config, Terraform | `config.test.ts`, `starter_plan.tftest.hcl` | `PAID_HARD_CAPS` off by default |
| Route | `__tests__/paid-caps-gift.test.ts` | scans: 100/100 refused with the gift, taken, scans through with `graceUntil`, documents still hard, hard again from `graceUntil`; a partner takes the owner's gift (a stranger 404), the owner then GIFT_USED |
| Not yet | | `test:db` concurrent accept |
| QA | with the UI half | `portal.paid-cap-gift`, `paid-cap-hard-next-month`, `paid-cap-other-meter`, `paid-usage-nudge`, `paid-cap-upgrade-lifts` |

## MUT-752 (server half) — pilot grants, `pilot` on Billing, the Welcome flag (2026-11-27, ADR-296)

| Layer | File | Covers |
|---|---|---|
| Rule | `billing/__tests__/pilot.test.ts` | `pilotOf`: live, expired (at the instant), revoked, ACCOUNTANT, plain grant, two grants (latest expiry), paying subscriber (none), lapsed/never-paid/stale subscription (still a pilot), Accountant-plan subscription, non-OPERATOR sources, another person's or a profile grant, no expiry; 60-day default; cohort slug; prices file parsed, malformed → empty; plans with limits |
| Route | `__tests__/billing-pilot.test.ts` | admin and operator grants with cohort and accountant (60 days, given expiry kept, audit metadata), 422s and 404; `GET /v1/billing` pilot for a pilot grant, null for nothing/plain grant/trial/payer (back after the lapse)/expired/revoked; extension shows the new end and keeps the Welcome closed; `POST /v1/billing/pilot-welcome` idempotent, 401 signed out |
| Route | `__tests__/paid-caps-gift.test.ts` | a Business pilot at 250/250 with PAID_HARD_CAPS on still issues (P6) |
| Store | `repositories/__tests__/store-contract-billing.ts` (memory and Prisma) | cohort and accountant read back by listGrants and factsFor; the two CHECKs and the key; `hasLivePilot`; Welcome once, first instant kept |
| Migration | `repositories/__tests__/migration-mut752.test.ts` (test:db) | old rows null, CHECKs, SET NULL on the accountant's delete, schema matches |
| CLI | `scripts/__tests__/users-cli.test.ts` | `billing-grant --cohort --accountant`; `--accountant` without `--cohort` refused |
| QA | with MUT-759 | the four pilot scenarios in the plan |

## MUT-757 (server half) — the operator's Pilot filter, chip and ticks (2026-11-27, ADR-297)

| Layer | File | Covers |
|---|---|---|
| Rule | `operator/__tests__/pilot-chip.test.ts` | no grant, one running, an extension (new end, first start), revoked before expiry |
| Route | `__tests__/routes-operator-pilot.test.ts` | `pilot=1` keeps testers only with chip, accountant and ticks (first of several scans); without the filter `pilot` on every row and no ticks; ended pilots stay; cursor continues exactly; unknown value 422 |
| Store | `store-contract-operator.ts` (memory and Prisma) | filter keeps running, revoked and ended pilots, not plain or ACCOUNTANT grants; grants with the accountant; cursor paging under the filter |
| Store | `store-contract-usage.ts` (memory and Prisma) | `firstEventsOf`: first per payer and kind, other kinds and quiet payers absent, empty input |
| QA | with the console UI | Pilot filter, chip and ticks on the Accounts rows |

## MUT-758 (server half) — pilot analytics contract (2026-11-27, ADR-298)

| Layer | File | Covers |
|---|---|---|
| Contract | `scripts/__tests__/analytics-taxonomy.test.ts` | 2.13.0 pinned; the six pilot events with their emitters; their properties exactly (no cohort) |
| Rule | `billing/__tests__/pilot.test.ts` | `startedAt` is the first pilot grant's, revoked included, plain grants ignored |
| Route | `__tests__/billing-pilot.test.ts` | `pilot.startedAt`, `firstScanAt` (first of several), `firstInvoiceAt` null until the first document |
| Client | with MUT-753/755/756 | each event fires once in a production-gate test and never in dev or QA |

## MUT-705 — plan picker, plan-aware billing, cap prompts and usage (portal, 2026-11-27)

| Layer | File | Covers |
|---|---|---|
| Pure | `src/hosted/data/__tests__/planUsage.test.ts` | `nextPlanOf` along the ladder and off it; `sellablePlanOf`; `recommendedPlanOf` 0/1/2/4/9 businesses and none on offer; `planUsageOf` on a paid plan (gift, `graceUntil`) and null on Freelancer/Malafat |
| Portal | `src/hosted/components/__tests__/BillingDrawer.mut705.test.tsx` | Subscribe opens on Business for two businesses and on `?billingPlan=firm` (Staff: coming soon); headline "Business, renews"; meters butter at 90% with Upgrade to Firm, none on scans; Firm with the gift (no upgrade, "No limit until"); read-only businesses, checklist 3 of 3 → 2 of 3, disabled past the cap, Save sends the pick; New profile on Solo names Business and its price; Home's line on Solo at 46/50 |
| QA | `qa/specs/portal/plans.spec.ts` | `portal.plans.plan-recommended`, `paid-billing` (en + ar at 375 px), `paid-read-only`, `paid-cap-prompts` |
## MUT-753 — the Pilot panel and its end state (2026-11-27, ADR-330)

| Level | File | What |
|---|---|---|
| Rule | `server/src/billing/__tests__/pilot.test.ts` | `pilotEndedOf`: expired, revoked (ends at the revoke), latest end of several, null while running / plain / ACCOUNTANT / another's / covered by another grant / paying, the 30-day window edge |
| Route | `server/src/__tests__/billing-pilot.test.ts` | `pilotEnded` null while the pilot runs, set after expiry and after a revoke |
| Unit | `src/hosted/data/__tests__/pilot.test.ts` | `pilot` and `pilotEnded` panels (day 1–46, last 14 days, Starter on/off, subscription first, ended onto Starter or read-only, never over a new grant, older server); plans' currency; usage lines butter at 90% and not at 89%, over cap, no caps |
| Drawer | `src/hosted/components/__tests__/BillingDrawer.pilot.test.tsx` | order (status, lines, plans, Write to us), Expected prices from `pilot.plans`, no Subscribe, butter at 90%, last 14 days, Pilot ended with its scene and Starter's lines, Arabic Levantine month |

## MUT-761 — the Pilot panel's final prices (2026-12-02, amends ADR-330)

| Level | File | What |
|---|---|---|
| Rule | `server/src/billing/__tests__/pilot.test.ts` | `pilotPricesFromCatalogs`: monthly list price per currency, a missing currency null, a plan with neither left out; `pilotPricesOf`: catalog final, no catalog or an empty one falls back to the file as Expected |
| Route | `server/src/__tests__/billing-pilot-prices.test.ts` | catalog prices equal `plans[]` and `pricesExpected` false; plans not on sale, catalog failing and catalog empty give the file's prices as Expected; no more provider calls for a pilot than for anyone |
| Drawer | `src/hosted/components/__tests__/BillingDrawer.pilot.test.tsx` | final prices without Expected and with "a month + VAT where it applies", in en and ar |
| QA | `qa/specs/portal/pilot.spec.ts` (`@portal.pilot.pilot-final-prices`) | stubbed API, en and ar at 375 px; not yet run (QA session) |

## MUT-755 — the pilot Welcome (2026-11-27, ADR-331)

| Level | File | What |
|---|---|---|
| Portal | `src/hosted/components/__tests__/PilotWelcome.test.tsx` | opens once on a pilot (URL replaced), the lead with the end, three steps on their scenes; Later, ✕ and Start each call the server once; Start goes to Receipts; closed or no pilot never opens; Arabic -rtl art and Levantine month; `mayBeOnPilot` / `pilotWelcomeDue` |

## Pilot milestones (2026-11-27, ADR-332)

| Level | File | What |
|---|---|---|
| Unit + portal | `src/hosted/shell/__tests__/PilotMilestones.test.tsx` | a first is reached only after a null read, once; not when made before the browser looked; hours since start; per-person memory and a broken store; the card shows on the next read with its scene, closes, never again; Arabic -rtl art |

## MUT-757 (console half) — the Pilot filter, chip, accountant, ticks and the grant form's pilot (2026-11-27)

| Level | File | What |
|---|---|---|
| Unit | `src/hosted/operator/__tests__/pilot.test.ts` | chip: ends / N days left (14) / Ended; no pilot; cohort slug rule |
| Console | `src/hosted/pages/operator/__tests__/OperatorAccountPage.test.tsx` | the filter in the address and the request; chip, accountant, ticks only with the filter; grant with cohort and accountant by email (unknown email refused before sending); slug and accountant-without-cohort errors |

## MUT-777 — the pilot tester's yes to watched sessions (2026-11-27, ADR-333)

| Level | File | What |
|---|---|---|
| Route | `server/src/__tests__/billing-pilot-consent.test.ts` | null until a yes; the tester's yes kept at its first instant; 401 signed out; the operator's grant records and audits it and the Accounts row shows it; 422 without a cohort and nothing granted; `false` records nothing |
| Store contract | `store-contract-billing.ts` (memory and Postgres) | once per person, first instant kept, unknown null, carried on `listForOperator` |
| Migration | `migration-mut777.test.ts` (Postgres) | after the pilot migration; old people null; schema matches |
| Portal | `PilotWelcome.test.tsx`, `OperatorAccountPage.test.tsx` | the tick is off by default and sends nothing unticked; ticked sends once; not asked again once recorded; the Accounts line; the grant drawer sends `watchConsent` |

## MUT-758 (web half) — the pilot events (2026-11-27, ADR-298)

| Level | File | What |
|---|---|---|
| Portal | `src/hosted/components/__tests__/BillingDrawer.pilot.test.tsx` | Billing opened once with `days_left` rounded down, plans viewed, a 90% line's `limit`, Write to us; never the cohort; nothing for a non-pilot |
| Portal | `src/hosted/shell/__tests__/PilotMilestones.test.tsx` | the first scan counted once with `hours_since_start` |
| Gate | existing `portalAnalytics` tests | release-only and opt-in (`trackPortal`), unchanged |

## MUT-759 — pilot release-QA (2026-11-27)

| App | Feature ids | What |
|---|---|---|
| portal-selfservice | `pilot.pilot-panel`, `pilot.pilot-ended`, `pilot.pilot-extension`, `pilot.pilot-first-scan` | the plan's four QA scenarios on the live API, plus the Welcome, the yes to watched sessions and the first-scan milestone |
| portal-selfservice | `operator.pilot-grant` | the console's pilot grant (cohort, accountant, yes) and the Pilot filter |

## MUT-703 (server half) — offers on Solo, Business and Firm (2026-11-27, ADR-340)

| Layer | File | Covers |
|---|---|---|
| Rule | `billing/__tests__/offer.test.ts` | `parseOffers` plans/tier alias, mixed/unknown/repeated/empty plans refused, the percent come-back shape; lookup by (kind, plan, interval) for every plan and legacy; coupon inside the entry's products and covering the plan sold; `resolveOffer` per plan; Q6 eligibility (incomplete, unpaid trial, running trial); 67% rounding |
| Rule | `billing/__tests__/retention.test.ts` | `listPriceOf` for every key family; switch savings per plan; pause and stay on each plan from its own catalog; coupon outside or not covering; one stay per person; `SCHEDULED` |
| Rule | `billing/__tests__/comeback.test.ts` | Firm lapses count; already-had across legacy and plan ids; the percent come-back per plan and currency, monthly only, shapes refused; the plan a come-back names |
| Script | `scripts/__tests__/stripe-plans.test.ts` | `COUPON_SPEC` values (Jerusalem `redeem_by`); offers.json ↔ spec tie; create (with products made in the same run), nothing to do, each differing field refused with the new-id message, missing products, name/metadata update, retired delete, legacy coupons untouched |
| Gateway | `billing/stripe/__tests__/plan-gateway.test.ts` | `discounts: ''` on an upgrade's preview and update; a downgrade's phases carry `di_…`; `discountIds` read |
| Mail | `billing/__tests__/renewal-mail.test.ts`, `comeback-mail.test.ts` | a plan launch subscription is due and the mail names the plan (en, ar); the come-back mail per lapsed plan (Firm; legacy → Solo), no yearly line, one offer read per plan; plans off = legacy |
| Route | `__tests__/billing-plan-offers.test.ts` | GET `plans[].launch`/`.comeback`, `offer` and `comeback` under PLAN_CHECKOUT, `yearlySwitch.plan`, `renewsAtListPrice`; yearly plan Checkout carries the coupon, metadata, pay-page line, audit; monthly none; OFFER_ENDED; Stripe-held paid sub; unpaid trial; come-back monthly on the plan picked, yearly none; already had; stay/pause per plan, legacy stay for ₪29; `SCHEDULED`; plan change `offerEnds`, drop on upgrade, carry on downgrade |
| Route | `__tests__/routes-accountant-activation.test.ts` | an activation carries no offer (no coupon read); the customer's own Checkout later does |
| QA | with the UI half | §10's `portal.billing.plan-launch-yearly`, `plan-launch-monthly-none`, `plan-offer-ended`, `stay-offer-plan`, `switch-yearly-plan`, `comeback-plan`, `change-plan-offer-ends`; live flows after TD-347 |

## The accountant's desk (MUT-768, epic MUT-762, ADR-325)

| Level | Test | Covers |
|---|---|---|
| Unit | `pages/client-books/__tests__/deskRules.test.ts` | the row states, the join by profile, Ended wins, the one next action, filters and counts, search |
| Unit | `components/__tests__/accountantErrors.test.ts` | every refusal as a banner key, the three daily limits, the activation refusals, the generic fallback |
| Integration | `pages/client-books/__tests__/DeskCustomers.test.tsx` | badges and actions, chips, an unapproved accountant, the empty state, Add customer (body, key, code, banners), the Customer drawer (new code, change email, claimed meanwhile), Take card (body, Stripe, marker), Activating and polling to Active |
| Integration | `pages/client-books/__tests__/ClientBooks.test.tsx` (existing) | the plain desk still works with the new columns |
| Parity | `i18n/__tests__/parity.test.ts` | the `hosted.desk.*` keys in both languages |
| release-qa | `qa/features/portal/accountant-desk.yaml`, `qa/specs/portal/accountant-desk.spec.ts` | add (with Arabic at 375 px), code, take-card (with prices), add-card, claimed |
| Unit | `data/__tests__/billingPlans.planPrices.test.ts` (2026-11-30) | `planPriceRowsOf`: both intervals in the country's currency with Israeli VAT, dollars elsewhere, both currencies before a country, none when unsold |

2026-11-30 follow-up: Take card only before the claim (ADR-295 addendum). `deskRules.test.ts` covers the new next action (Take card unclaimed and unpaid, New code on a locked code, nothing once paid or claimed) and Activating before the claim; `DeskCustomers.test.tsx` covers Take card straight after Add (code kept, country preset, Back, Done), no Take card once claimed, and the prices with and without VAT.

## MUT-770 — CodeReveal, the Activating poll and motion (2026-11-27)

| Layer | File | Covers |
|---|---|---|
| Unit | `src/hosted/components/__tests__/CodeReveal.test.tsx` | 3+3 groups, spaced aria-label, LTR in ar and en, stagger order, Copy → Copied → Copy after 2 s, a failed copy, the claim-code spec values and the reduced-motion still in CSS |
| Unit | `src/hosted/components/__tests__/Activating.test.tsx` | `activatingPhase`; the poll every 4 s, late at 2 min, active when paid, late on a late reload; `hopEnd`; loop → finish the hop → resolve; -rtl key frames; reduced motion shows the scene; the activating spec values; the polite live region in ar and en |
| Guard | `src/styles/__tests__/direction.test.ts`, `brand.test.ts` | the two `dir` sites; the Copy pill's contrast |

## MUT-774 (portal half) — client balances (2026-11-27)

| Level | File | What |
|---|---|---|
| Portal | `src/hosted/pages/__tests__/clientBalances.test.tsx` | currencies stacked and never summed, in credit without a minus, settled, "—" without movement, one request; Arabic |
| Component | `src/hosted/components/ledger/__tests__/LedgerCard.test.tsx` | no movements and no currency show the `ledger-empty` scene |

## MUT-769 — /setup for an accountant's customer (2026-11-27, ADR-320)

| Layer | File | Covers |
|---|---|---|
| Unit | `src/hosted/pages/auth/__tests__/claimStep.test.ts` | the context line's four forms, code failures, `claimNext` (card when due, never blocked), motion-handover-claimed's spec values and reduced-motion still in CSS |
| Component | `src/hosted/pages/auth/__tests__/SetupClaim.test.tsx` | context line, step count, six LTR boxes named "Digit n of 6", focus, paste, wrong/required/locked, Arabic RTL; the code sent with the password; the moment then Billing › Subscribe or the business; the moment on the passkey nudge; lock and replaced code at the redeem; dead accountant's link vs operator link |
| Route | `server/src/__tests__/routes-accountant-claim.test.ts` | `provisioned: true` on superseded and expired accountant links, nothing on unknown or operator links |
| Release QA | `qa/specs/portal/setup.spec.ts` | `portal.setup.claim-code` (en + ar, 375 px, axe), `portal.setup.claim-refused` |

## MUT-771 — the accountant channel end to end (2026-11-28)

| Path (plan T9 / test plan) | Where |
|---|---|
| Route pins for every new route | `server/src/__tests__/route-security.test.ts` (accountant, operator, claim-code) |
| Provision store contract, memory and Postgres | `server/src/repositories/__tests__/store-contract-accountant-provision.ts` |
| Mail copy (ADR-159 §5) for customer-setup, its reminder, cancelled, the digest | `server/src/email/__tests__/templates.test.ts` |
| Add → mail → code → claim → password, read access after claim | `routes-accountant-customers.test.ts`, `routes-accountant-claim.test.ts` |
| No link in any response; A can't activate B's customer | `routes-accountant-customers.test.ts`, `routes-accountant-activation.test.ts` |
| Unclaimed unpaid removed at day 60, reminders, clock injected | `routes-accountant-sweep.test.ts` |
| Portal: add, spoken code, change email, take card, claimed meanwhile, a11y | `qa/specs/portal/accountant-desk.spec.ts` (`portal.accountant-desk.*`) |
| Portal: claim with the code, wrong and locked code, dead accountant's link | `qa/specs/portal/setup.spec.ts` (`portal.setup.claim-*`) |
## MUT-750 slice A (UI) — price, VAT and total before Checkout (2026-11-27)

| Layer | File | Covers |
|---|---|---|
| Pure | `src/hosted/data/__tests__/billingPlans.vat.test.ts` | 3900 → 702 / 4602; yearly 39000 → 7020; half-up 8925 → 1607; Jordan, no rate, no country → price alone; `vatRateOf` |
| Portal | `BillingDrawer.plans.test.tsx` | Israel monthly and yearly lines; Jordan price only |
| QA | `qa/specs/portal/plans.spec.ts` | `portal.plans.vat-lines-israel` (en + ar), `portal.plans.no-vat-abroad` |

## MUT-734 (UI) — change plan (2026-11-27)

| Layer | File | Covers |
|---|---|---|
| Portal | `src/hosted/components/__tests__/BillingDrawer.mut734.test.tsx` | Change plan from Billing, Solo current and disabled, Business preview ₪31.40, Pay sends prorationAt + expectedAmountDue, done pane with the plan-upgraded scene; declined card → Pay with another card; 202 pending → Complete payment; downgrade: date as main figure, checklist 0 of 1 → Confirm on, activeBusinessIds sent, scheduled line with the change-scheduled scene and the rising undo toast; Undo on the line (DELETE, collapse, "Business renews"); cancel confirm → Move to Starter → Change plan on Starter |
| Operator | `OperatorAccountPage.test.tsx` | Plan history rows: from → to, kind, date, state, charge |
| QA | `qa/specs/portal/change-plan.spec.ts` | `portal.change-plan.upgrade-now`, `downgrade-scheduled`, `cancel-to-starter`; `operator-plan-history` manual |

## MUT-733 (UI) — the gift and paid hard caps (2026-11-27)

| Layer | File | Covers |
|---|---|---|
| Pure | `data/__tests__/usePlanUsage.test.ts` | `giftBeforeTyping` on Solo/Business at the cap (next plan), none below, used, running, Firm, Starter |
| Pure | `data/__tests__/planUsage.test.ts` | `planLimitOf` with and without `gift`; Firm's null next plan |
| Portal | `BillingDrawer.mut705.test.tsx` | the meters' butter, Upgrade, and the gift's "No limit until" |
| QA | `qa/specs/portal/paid-caps.spec.ts` | `portal.paid-caps.paid-cap-gift`, `paid-cap-hard`, `paid-scan-gift`, `paid-usage-nudge` |

## MUT-737 (UI) — open sign-up (2026-11-27)

| Layer | File | Covers |
|---|---|---|
| Portal | `pages/operator/__tests__/OperatorSignupHistory.test.tsx` | open sign-up: no Signups tab, Accounts › Signups (`?view=signups`) lists the history newest first with class and outcome, no actions; flag off: the tab stays, no filter |
| Portal | `session/__tests__/AuthGate.soloTrial.test.tsx` | `onboarding_plan_shown` once, `onboarding_plan_chosen { choice: starter }` |
| Contract | `scripts/__tests__/analytics-taxonomy.test.ts` | 2.14.0 pinned; the new events' emitters and properties |
| QA | with TD-371 | `portal-selfservice.signup.webmail-starter`, `portal-selfservice.operator.signups-history` |

## MUT-775 (portal) — the vendor's last category on the receipt review (2026-11-28)

| Layer | File | Covers |
|---|---|---|
| Pure | `src/hosted/lib/__tests__/vendorDefaults.test.ts` | fills an empty untouched category; never a chosen or touched one; none without a category |
| Portal | `src/hosted/pages/__tests__/Receipts.test.tsx` | the fill, its hint and the autofill scope; a person's change removes both |
| QA | `qa/specs/portal/receipts.spec.ts` | `portal.receipts.vendor-category` (en, then ar with a hand-picked category) |

## MUT-703 (portal half) — offers on the three plans (2026-11-28)
- `data/__tests__/planOffers.test.ts`: `planLaunchOf`, `planOfferFor`, `planComebackOf`, `eligibleOfferOf` with plans only, `renewalPriceOf` on a plan.
- `components/__tests__/BillingDrawer.mut703.test.tsx`: first-year lines on Yearly, none on Monthly or when ineligible, `expectedOffer` sent, the plan's come-back price.
- QA `portal.plans.plan-launch-yearly` (spec written, not recorded; recording waits for the epics).

## MUT-674 — the guide viewer (2026-11-28)
- `src/content/guides/__tests__/guideSchema.test.ts`: a full guide parses; a missing ar or en line, an empty line, no steps, an unknown key at any level, a non-https source, an unknown surface and an id that is not the file name each reject; every problem is reported.
- `src/content/guides/__tests__/guides.test.ts`: over the real files: each parses, the registry lists exactly the files, every scene is drawn with its `-rtl` twin, the contract's guide enum matches the portal guides (names the line to add), both events are portal-only with one property.
- `src/hosted/data/__tests__/filters.test.ts`: `?guide=` parses a slug and drops the rest; the key is stripped from a page and carried across a filter change.
- `src/hosted/components/__tests__/GuideDrawer.test.tsx` (through the real portal): opens over the page, ar right to left with the `-rtl` art, source link attributes, help link, no note or source when absent, ✕ and Escape close and keep the page and count nothing, Done counts finished, an unknown id closes itself, a load failure shows Retry, one opening under StrictMode. `GuideButton.test.tsx`: opens its guide.
- `src/hosted/analytics/__tests__/portalAnalytics.test.ts`, `src/lib/analytics/__tests__/guard.test.ts`, `scripts/__tests__/analytics-taxonomy.test.ts`: `trackGuide` for opted-in people only, the guard keeps a listed guide and drops an unlisted one, contract 2.15.0 pinned.
- QA `portal.guides.guide-open-read-close` (Arabic then English, the page kept, Done).

## MUT-780: phone push (server)
- `server/src/push/__tests__/push.test.ts`: ar/en copy and the Arabic counted noun; the service sends to every live device, removes tokens the platform refuses, keeps the ones that failed, survives a throwing sender, does nothing for no device; FCM sender: service-account parse, RS256 assertion verifies, access token reused and renewed, error mapping.
- `server/src/__tests__/routes-push-devices.test.ts`: dark 404, 401, register (idempotent, replaces on rotation, two phones, a handed-over token moves), 422, remove, sign-out removes, a revoked session never receives; the sweep pushes once on the digest day with counts only and the customer in the data, ar copy, no push when dark or no device, failure and invalid tokens.
- `server/src/repositories/__tests__/store-contract-push-devices.ts` on memory and Postgres; `config.test.ts` pair rule.
## MUT-679 — the Tax Authority guide (2026-11-28)
- `guideSchema.test.ts`, `GuideDrawer.test.tsx`: `ifStuck` optional, validated, rendered after the note.
- `guides.test.ts`: no `%`, currency symbol or `NIS`/`ILS` in any guide's copy; scenes need an `-rtl` twin unless declared neutral.
- `InvoicingSteps.test.tsx`: the guide button shows when not connected, ended or ending soon, not while connected with time left, not on a plan without the connection, not when the status fails; opens `tax-authority`; named in Arabic.
- `ManualAllocationPanel.test.tsx`: the button only when `automaticOn` is null.
- `GuideButton.router.test.tsx`: through the real shell, `?guide=` is pushed on the page's search, closing and Back keep it, focus returns to the button.
- QA `portal.guides.guide-open-read-close` (step 5, Arabic, Escape and focus, English, Done) and `portal.guides.guide-over-issue-drawer`.

## MUT-785 and MUT-786 — the invoice and accountant guides (2026-11-28)
- `guides.test.ts` over the real files: both parse, scenes drawn with their `-rtl` twin (`guide-invoice-2` declared neutral), both ids in the contract enum, no rate or currency in the copy.
- `SharingPage.test.tsx`: How to invite in the Accountants column and in the empty page, each opening the accountant guide through the real portal.
- `analytics-taxonomy.test.ts`: contract 2.16.0 pinned, the three-value `guide` enum.
- The Issued list and the ready setup are proven by QA `portal.guides.invoice-from-issued-and-setup` (both pages need most of the issuing API stubbed, which the flows already do); `portal.guides.accountant-from-sharing`; `portal.guides.tax-guide-ended-state`.

## MUT-305 — firm roles on every write (2026-11-29, written first, not yet run)
- `server/src/auth/__tests__/firm-roles.test.ts`: the role table equals `firm-books.md` between the `firm-role-matrix` markers, cell by cell; every writability domain has a row; `firmRoleOf` only on firms (flag or Malafat sync); `narrowByRole` never widens; a null role is today's access and scopes; SUBMITTER/BOOKKEEPER scopes (a bookkeeper issues); `/v1/me` access and scopes agree for every role, writer and domain; every `{ write: 'expenses' }` store method is classified for a SUBMITTER; role refusals and `ownRowsView` argument narrowing in the guard; a profile refusal wins.
- `server/src/repositories/__tests__/store-contract-firm-roles.ts` on memory and Postgres: own expenses in list, totals, getById, update and softDelete; own receipts in the library, getById and filing counts; the feed's `ownExpensesOnly`; `memberships.setRole` updated/unchanged/last_owner/not_firm/creator/not_found with one audit row.
- `server/src/__tests__/routes-firm-roles.test.ts`: a SUBMITTER records and sees only their own expenses (404 on another's read, edit, delete), own total only, reads categories but can't add one, gets `ROLE_NOT_PERMITTED` on payments, summaries, conversions, income and members, sees only their own firm expenses in `/v1/entries`, and `/v1/me` publishes the narrowed access; a SUBMITTER's records export is refused; a BOOKKEEPER sees everything, issues and exports; the OWNER exports; firm off ⇒ roles inert; the admin role route (audit, LAST_OWNER, NOT_FIRM, 404, 422, 401).
- QA: scenario 1 of the brief extends MUT-596's `submitter-expense` flow; scenarios 2–3 come with the portal follow-up.

## MUT-675 — the Get started state (2026-11-28)
- `server/src/get-started/__tests__/steps.test.ts` (pure): features gate the steps, a fixed order, any-profile rule for invoicing, the Tax Authority step follows the connection and is absent without the plan or the configuration, scan, accountant and Claude by their own facts, an accountant with a grant gets none.
- `server/src/__tests__/routes-get-started.test.ts` (real app, memory store): 401 without a session, the steps for a fresh account, features, invoicing follows the setup, the Tax Authority step follows the connection and un-completes when the consent ends and is gone on Starter, scan, the accountant invite pending/active/stopped, an accountant with a grant, dismissal per person and on a second device, the first time kept, nothing logged.
- `routes-get-started-agent.test.ts`: the Claude step follows a live grant and `agent_access`; an agent token is refused.
- The store contract (`store-contract-billing.ts`, memory and Prisma, run against Postgres with `test:db`): the dismissal setter.
- `route-security.test.ts`: both routes are identity operations.

## Operator console: accountant approval (2026-11-28)
`OperatorAccountPage.test.tsx` › "accountant customers": approve at once with the stored limits, counts and default limits, withdraw confirms first and keeps limits, Cancel, set and blank a limit (the other kept), invalid limits send nothing, Cancel the editor, lapsed step-up opens the passkey sheet, a failed save keeps the switch off, own account inert, Arabic. QA: `portal-selfservice.operator.accountant-approval`.

## MUT-676 — the portal's Get started card and hub (2026-11-29)
- `src/hosted/data/__tests__/getStarted.test.ts` (pure): progress counts, when the card shows (not dismissed, steps, not all done, not signed out, state known), the guide when its file exists else the feature, the profile chosen for each feature route, null when none qualifies.
- `src/hosted/pages/__tests__/HomeGetStarted.test.tsx`: the card (steps, "2 / 4", progressbar values, above the lanes, no money), Arabic first and right to left, only the steps that apply, a row opens its guide and closing keeps the card, Scan/Claude open their feature, a done row is ticked in words and still opens its guide, the count follows a completed step, Hide removes at once / posts once / returns focus to the heading, a refused Hide brings the card back, no card when hidden / empty / all done / on In & out / unreadable; You › Get started (the fourth part, every step after a Hide, a row opens its guide, not offered with no steps and by address goes to Profiles).
- `src/hosted/shell/__tests__/youRoutes.test.ts`: the new part's path with and without a profile.
- Release-QA `portal.get-started.*` (card-appears, step-opens-guide, completed-step-ticks, dismiss-removes).
## MUT-9 — client statement download (2026-11-29, ADR-355)
- `src/lib/__tests__/csv.test.ts`: the server writer's vectors (BOM, CRLF, quoting, formula guard, negatives raw).
- `src/hosted/format/__tests__/statementCsv.test.ts`: layout, totals reconcile with the rows in BigInt minor units, the server's totals copied as given, two currencies never summed, empty range, escaping (comma, quote, newline), Arabic headers and BOM bytes, Details per line kind, file name (Arabic kept, unsafe characters stripped, 60 cap, all-range).
- `src/hosted/data/__tests__/statementExport.test.ts`: cursor chain, ascending 500 a page with the range, an empty range, the 20,000-line refusal, abort.
- `src/hosted/components/ledger/__tests__/StatementDrawer.test.tsx`: through the real portal: opens from the button and the URL, one CSV per client with matter names, currencies in order, toast and close, the ledger card's balance, Arabic, a failed fetch with retry, too large, quiet cancel.
- `LedgerCard.test.tsx`: the button only where `onExport` is wired; none for a client with no currency. `filters.test.ts`: `?statement=true`.
- QA `portal.client-statement.{export-csv,export-multicurrency,export-empty-range,export-arabic,export-local,export-error}`.
## MUT-309 — vendor bills in the portal (2026-11-29, ADR-361; written first, not yet run)
- `src/hosted/data/__tests__/billRules.test.ts` (pure): visibility and writing by firm, access and device; dates (month and year ends); tone and label for paid, overdue, today, the seven-day edge, partly paid, open; the payment amount check (empty, unreadable, digits, zero, over, exact, grouped, JOD); what is left after; the list query per filter; Home's order and limit; one currency's payables with zeros in that currency's digits; the Owed switch's currencies.
- `src/hosted/pages/__tests__/Bills.test.tsx`: the tab (last, firm only, SUBMITTER none), the list (row content, due soon and partly paid pills), strip and aging per currency never summed, the currency switch and the list following it, filters, empty, read-only access; New bill (due + 30, Idempotency-Key, canonical amount, opens the bill, 60-day chip, due before the bill date and required fields refused at the field, no drawer from a link when read-only); the drawer (amounts, payments, no Delete once paid, Delete confirm, read-only); Record payment (defaults, Left after this, Cash, body, back to details with a status line, over-amount at the field, the server's ALLOCATION_EXCEEDS_OUTSTANDING); Reverse (reason required, body, Idempotency-Key, reversed rows have no action); Edit (locks once paid, only what changed with If-Match, BILL_HAS_PAYMENTS banner).
- `src/hosted/pages/__tests__/BillsElsewhere.test.tsx`: Review receipt › Bill (prefill, one POST with `receiptId`, no approve, toast), no switch without bills, filed on a bill, RECEIPT_ALREADY_FILED; Owed (side by side, one switch over both, We owe with nothing owed to us, non-firm unchanged and never asks); Home (order, days, no amounts, link, query; absent and never asked without bills); posted expense (Bill badge, read-only drawer with From bill and Open bill, the link opens the bill).
- Release-QA `portal.bills.{add-by-hand,from-receipt,pay-in-two-parts,reverse-reopens,posted-expense-read-only,overdue-marked,we-owe,home-due,not-on-personal,arabic-rtl}`.

## MUT-309 art, motion and `bill_payment_recorded` (2026-11-29, written first; affected files run once, full suite left to the test session)
- `src/hosted/components/__tests__/CountingAmount.test.tsx`: first value at once with hidden digits and a spoken final figure, no live region; waits for the pause then lands exactly; a newer value replaces a pending count; a dash at once; reduced motion swaps at once; tabular numerals.
- `src/hosted/components/__tests__/Scene.test.tsx`: `bills-empty` and `bill-paid` drawn with `-rtl` drawings; tokens only (nuqta in peach-strong); bill-paid's parts and motion class; the bills drop-in and bill-paid CSS use the motion tokens and rest on the still under reduced motion.
- `src/hosted/pages/__tests__/Bills.test.tsx`: the empty list's scene with the drop-in (and its `-rtl` art in Arabic; none on a filtered empty); Left after this (spoken final figure, hidden moving digits, no live region, a dash over what's left); the last payment (pill Paid, the spot with its parts, the live region, focus on the drawer title); the spot once (not after Edit and back, not on reopening); none after a part payment; `bill_payment_recorded` with `{ currency, paid_in_full, part_number, place }` once confirmed, false for a part, none on refusal.
- `scripts/__tests__/analytics-taxonomy.test.ts`: contract 2.17.0 pinned; the event's emitters and exact shape.
- Release-QA `portal.bills.{empty-art,paid-moment}` (written, not yet run).

## MUT-305 — portal hiding (2026-11-29, written first, not yet run)
- `src/hosted/data/__tests__/roleAccess.test.ts`: a submitter's destinations (Spent only), the pages they may open (Expenses, its Receipts, You) and where they land; every other role and a null role unchanged; groups, receipt move, members and export.
- `src/hosted/pages/__tests__/firmRoles.test.tsx`: through the real router, a submitter's pill, the redirect from nine pages to Expenses, no summaries read on the way in, no Groups tab; a bookkeeper's whole pill and home.
- `src/hosted/__tests__/queryClient.test.ts` (role refusal re-reads `/v1/me`), `components/__tests__/expenseApiErrors.test.ts` (role refusal toast), `server/src/__tests__/routes-firm-roles.test.ts` (`income` false for a submitter, true for a bookkeeper).
- QA `@portal.firm-roles.submitter-expenses-only`, `@portal.firm-roles.bookkeeper-keeps-everything`.

## MUT-950 — plan limits as data (2026-11-29, ADR-366)
- `server/src/billing/__tests__/plan-limits.test.ts`, `plan-limits-notices.test.ts`, `plan-limits-patch.test.ts`, `plan-limits-cache.test.ts`: AC1 code values with no rows, AC2 an increase effective now, AC3 a decrease on the first instant of next month (December rollover, summer offset), per-field split, a new change cancelling a pending one, AC5 validation on the timeline, the high-water mark, the notices cursor, the patch against the end state, the one-minute cache (AC7).
- `server/src/billing/__tests__/business-cap.test.ts`, `usage/__tests__/pure.test.ts`: the lock and the caps follow a table (AC4).
- `server/src/repositories/__tests__/store-contract-plan-limits.ts` (memory and Prisma): append, cancel only pending, history, the cursor moves forward only.
- `server/src/__tests__/plan-limits-routes.test.ts`: public `GET /v1/plans` (shape, 304), `/admin/v1/plan-limits`, Starter's 409 at a raised and a lowered number (AC6), the notice shows once; `route-security` and `billing-gate-routes` classify the new routes.
- QA: `plan-limits-increase`, `plan-limits-decrease` (`portal-selfservice.usage`).

## MUT-791 — bank statement reading (2026-11-29, ADR-362)
- `server/src/bank-statements/__tests__/read.test.ts`: AC1 a two-page card statement (sections, page break with a repeated header, foreign purchase with its own currency, instalment, refund, continuation line, fee note skipped, section totals checked, a missing row reported); AC2 each unreadable reason; an Arabic dinar bank statement by debit/credit column; an English text-only statement signed by minus and balance; year-less dates; date order; money tokens; row keys.
- `server/src/bank-statements/__tests__/job.test.ts`: AC3 one window per run, a retry resumes at the failed window, exhausted after 3, the sweep's 30-minute give-up and 7-day delete (file and row), the 2,000-row cap, an OCR service without page totals.
- `server/src/__tests__/routes-bank-statements.test.ts`: upload → DONE over 4 pages, progress midway, same file twice is one read, timeout and unreadable, no statement text in logs, file type, another profile's read is 404, DELETE, Starter's scan cap (409, nothing stored) and one scan counted.
- `server/ocr/tests/test_page_window.py`: windows, the last short one, pages out of range, the header, a page per line.
- Not run in the build session (Basel's rule: tests run in a Sonnet session). Typecheck, eslint on the changed files and `openapi:generate` passed.

## MUT-1135 — statement Confirm, Undo, Needs receipt (2026-12-03, ADR-391)
- `server/src/bank-statements/__tests__/confirm.test.ts`: suggestion followed without a choice, choice wins (description, date, category, client), dup counted only when skipped, refund = negative expense, undecided row signed by the choice, original and instalment noted with no conversion, refusals (Malafat income, income on money out, link with no target, unsigned row); statement month.
- `store-contract-statement-confirm.ts` (memory and Postgres): everything at once with the audit row; a forced failure mid-way (an unknown category after two rows) writes nothing; LINK to a deleted expense writes nothing; stale version, other profile, second Confirm and two at once; a key recorded earlier stays its statement's; Undo exact (expenses, income, marks, keys, choices kept, Confirm again); Undo refused after an edit, a delete, No receipt, a receipt, a receipt number on the income; Needs receipt by month and date, paged, attached/uploading/waived/deleted, other profile; the sweep keeps the Confirm, entries and keys, Undo 404.
- `server/src/__tests__/routes-bank-statement-confirm.test.ts`: counts only, file deleted, income CAPTURE `statement`; replay and released-claim retry answer the same counts; another key 409; dup after Confirm; LINK and skip; not ready, 404, key required; category gone 422; Undo exact and again 409, refused after an edit and after No receipt; Needs receipt groups, needsInvoice, waive and clear, bad cursor; bookkeeper confirms (audit actor), submitter 403 on all four, accountant reads and is refused writes; no usage recorded.
- Run in the build session (light lane): the files above, store guard, firm roles, route-security, version pins, against a throwaway Postgres (`mut1135-pg`). The full server suite is QA's.

## MUT-792 — statement suggestions, matches and choices (2026-12-03, ADR-362 amended)
- `server/src/bank-statements/__tests__/suggest.test.ts`: each rule at its boundary: matcher 3 days apart yes and 4 no, one minor unit off, other currency; best-first matches, at most 5; refund (same vendor and amount, earlier date, even on Malafat); dup ahead of every rule and across two statements; card payment vs card statement; own transfer by tail, tail boundary, own tail; undecided rows SKIP `sign` and dup; Income's client by payment reference, by name, none when two payments disagree; Malafat income SKIP.
- `server/src/__tests__/routes-bank-statement-choices.test.ts`: suggestions on a read (LINK with its match, nothing written, dup after a recorded key and on re-upload), a batch stored (DONE to REVIEW, version, choice wins, amount untouched), retry of the same batch 200 and a different one 409, clear with null, every 422 reason, If-Match required, not ready 409, 404, same file again returns the choices, another profile 404, bookkeeper read and write, submitter 403 on both, accountant read-only.
- `store-contract-statement-choices.ts` (memory and Postgres): saveChoices under the version, stale, not ready, other profile, cascade on delete, row keys by hash per profile, account tails.
- `read.test.ts`: the unsigned row is `undecided` with its own stable key.
- Run in the build session (light lane): the files above, store-guard and route-security, purge catalogs against a throwaway Postgres. The full server suite is QA's.

## MUT-704 — partners per plan (2026-12-03, ADR-163 amended)
- `server/src/__tests__/routes-owner-caps.test.ts`: Starter and Solo refuse the first invite (409 OWNER_LIMIT {limit 1, plan, nextPlan}, no mail); Business and Firm take two and refuse the third; flag off and legacy Freelancer keep three; an operator change to Business's partners applies to the next invite; after a cut a pending invite still accepts, the profile keeps its owners, `ownerLimit` reads 1; `ownerCapForPlan` table.
- Run in the build session (light lane): this file and the existing owner-invite, co-owner and profile-owner suites.

## MUT-708 — three plans in the docs and the QA sandbox (2026-12-03)
- `server/src/__tests__/billing-live-catalog.test.ts`: the sandbox catalog has each plan's product and its four list prices at `PLAN_SPEC`'s amounts.
- Portal billing specs (`billing`, `you`, `account`, `expenses`, `receipts`) use `SOLO` and Solo's catalog; `operator.spec.ts` and `portal-live/billing.spec.ts` stay on legacy Freelancer, said in a comment. `release-qa lint` clean. To run by QA: `node qa/support/billing-live.mjs --catalog-only` (sandbox key) twice gives the same result; the portal billing specs.

## Landing refresh (2026-11-29, ADR-365)
- `LandingPage.test.tsx`: the twelve parts in order (Starter off) and the invoices chapter after receipts only while Starter is on; receipts, accountant, Soon and the sign-in line; no bill, statement or live link in the live chapters; FAQ order and counts (8, 9 with Starter); Start free buttons; Arabic reads; no banned claim or price in the new parts.
- `landingCopy.test.ts`: FAQ order with and without Starter; en/ar key parity.
- `qa/features/web/landing.yaml`: `refresh-chapters` (new); `phone`, `signup-open`, `starter-free-plan`, `faq-month`, `malafat` updated. Playwright specs written, run only if the queue allowed (see the build report).

## MUT-596 + MUT-305 — second way in on Spent (2026-11-29)
- `MalafatAccountScreens.test.tsx` › "for a firm submitter, who lands on Spent": the card shows on Spent, Not now hides it, and a person who can see Home does not get it on Spent. QA `first-sign-in` and `second-way-in` (portal-selfservice) cover it live.

## Malafat firm money by role (MUT-712, 2026-11-29)
- Server: role matrix for POST /v1/income (Partner/Bookkeeper/Submitter), /v1/me rules, corrections by role whichever app made the record, `expenses:read` key reads and refused writes, key money writes refused behind the switch, categories editable on a firm (`income-routes.test.ts`, `writability.test.ts`, `store-guard.test.ts`, `compose.test.ts`).
- Portal: affordances by published rules (`incomeAffordances.test.ts`), the form's matter rule (`incomeForm.test.ts`); release-QA `portal.malafat-money.*` (3 flows, passed against the dev server).
- Phone: `auth_test.dart`, `income_corrections_test.dart`.

## MUT-718 follow-up: payments through the person token (2026-11-29)
- `server/src/__tests__/routes-delegated-payments.test.ts`: a Partner previews, records and corrects as themself (audit USER via malafat, payment names them); a Bookkeeper allocates later; a Submitter is 403 with the role; an invoiced payment is 409 HAS_DOCUMENT; the key is unchanged.
- `route-security.test.ts`: the five engine routes are the only delegated routes a session does not reach.

## MUT-718 follow-up: agreements and retainers through the person token (2026-11-30)
- `server/src/__tests__/routes-delegated-agreements.test.ts`: a Partner previews, creates and cancels an agreement and a retainer as themself (audit USER via malafat); a Bookkeeper previews but is refused on create; a portal session of the same Partner still can't; the key is unchanged.
- `route-security.test.ts`: `PERSON_AGREEMENT_OPERATIONS` are the only delegated routes besides the allocation engine that no session reaches.

## Accountant CLI: accountant-create (2026-11-30)
- `server/src/scripts/__tests__/users-cli.test.ts` (`accountant-create`): creates and approves with the default limits and prints one link; forwards both limits and audits ADMIN with no actor id on the personal profile; refuses a limit outside 1 to 1000 before creating anyone; an approval that fails leaves the account, prints the link and says it is not approved.

## Accountant desk v2, server (2026-12-02, MUT-762)
- `server/src/__tests__/routes-desk-v2.test.ts`: the client row's owner email and phone, a nothing-filed row, the counts since the last filed period (receipts, the ones that cannot claim, invoices: owed and direct payments; a filing resets them), a settling payment counted once, null fields on ended rows, one `clientDeskCounts` and one `confirmedOf` call for every client, `/v1/me clients` staying lean; `PUT /v1/me/phone` (set, trim, clear, 12 refusals, needs a session) and `PATCH /v1/clients/{profileId}` (set, clear, owner never sees it, no audit row holds it, validation, 404 for a stranger or an ended client).
- `store-contract-vat-periods.ts` (memory; Postgres in CI): `confirmedOf`, `clientDeskCounts`, `setPhone`, `setContactPhone`.
- Local mode: `migrations.test.ts` 26 → 27, the fingerprint and fixture know `people.phone`.
- Part B stays covered by `accountant-route-matrix.test.ts` (issued-documents reads allowed, every write refused).

## Accountant desk v2, portal (2026-12-02, MUT-762)
- `DeskV2.test.tsx`: urgency order, the six columns, counts with "can't claim", edge classes, the Files and Status chips combine, "No clients match.", the contact cell and drawer (save a note, refuse a bad number, the client's own number read-only), the one-line phone layout.
- `ClientInvoices.test.tsx`: the Invoices part lists, opens a read-only pane (no issue, cancel, credit or edit), hides on 404, says none in the period.
- `YouPhone.test.tsx`: the Phone row, save, inline refusals (client and server), Remove.
- `deskRules.test.ts`, `vatPeriodRules.test.ts`, `phone.test.ts`: pure rules.
- QA (release-qa, `portal`): `accountant-desk` triage, filing-filter, contact; `client-books` invoices; `you` phone; `vat-period` and `client-books` updated for the new words and columns.

## MUT-964: category editor and madeIn (2026-11-30)
- `server/src/__tests__/made-in.test.ts`: `madeInOf` for every receivable origin, payment origin and capture source.
- `routes-expenses.test.ts` (MUT-964): `expenseCount` per category (archived too, deleted expenses left out); expense `madeIn`.
- `routes-firm-roles.test.ts`, `auth/__tests__/firm-roles.test.ts`: Submitter, Bookkeeper and Partner add, rename, archive and restore categories.
- `store-contract-expenses.ts`: `countsByCategory`.
- `src/hosted/components/__tests__/CategoriesDrawer.test.tsx`: list, empty, create, name taken, archive in place.
- QA: `qa/specs/portal/categories.spec.ts` (editor, name-taken, firm-roles, made-in).

## MUT-1010: the AI suggests a category (2026-12-02)
- `server/src/__tests__/routes-receipt-ai-category.test.ts`: text-only pick for a complete OCR read (no image, text in the call, counted as no AI read, never capped, nothing sent when not opted in or no categories); a saved vendor's category (by registration no.) means no call and no stored pick, a name-only match still picks; invented, archived and automatic-other ids dropped; a model failure leaves the read and no receipt word in a log; a stored category never replaced; the fill read's category merged, dropped when not live, dropped when the vendor has one; archived-since and moved-profile ids left out of `GET /v1/receipts/{id}`.
- `receipts/ai/__tests__/schema.test.ts` (`parsePickCategory`), `vertex-claude.test.ts` (`pickCategory`: forced tool, text only, 120 tokens, error codes), `recheck.test.ts` (category fills absent, never replaces).
- QA: `portal.receipts.ai-suggests-category` (manual until MUT-1011's prefill).

## MUT-1011: portal AI reading (2026-12-02)
- `components/__tests__/ReceiptAiSwitchRow.test.tsx`: hidden unless available; on/off saves; the count and at-cap lines; a failed save says so and keeps the state.
- `lib/__tests__/receiptSuggestion.test.ts`: `fromAi`, the AI category, `aiReadGap` (missing field, OCR total under 0.85, QR/AI total not a gap).
- `pages/__tests__/Receipts.test.tsx` "AI reading in the review": offer Read / Not now, no offer (off-flag, no gap, pending read, bill), AI hints and the category underline, a late AI total replaces an untouched OCR amount and not a touched one.
- QA (stubbed API): `portal.receipts.ai-opt-in-fills`, `portal.receipts.ai-switch`. The live-API path stays manual (`ai-fills-missing`, `ai-suggests-category`).
## Lump sum, server (2026-12-02, MUT-85)
- `server/src/__tests__/receivables-settle-batch.test.ts`: one payment with three allocations (two paid, one partial), summary drop, USER audits; the matter rule; 404 for another client's or a missing entry and for a tax invoice's Owed (nothing written); 422 over outstanding (receivableId, outstanding), duplicate, currency, future date; a stale entry; 409 on a lost race (stubbed InsufficientCapacity); same-key replay; a retry after a 5xx returns the recorded payment; a future-dated Owed; the feed's `settlesOwedIds`; `origin` filter. Documents: one invoice-receipt per share (shareReceivableId), replay issues nothing new, `issue: false` then To issue lists each share and Issue all takes them one by one, a refused share waits alone, No document client, unfinished setup, one entry = the whole payment's document, the money-document guard on undo.
- `issuing/__tests__/documents-due.test.ts`: per-share items (invoice-receipt, receipt on a tax invoice, payment request, not for invoice, Tax invoice first, a documented share), and the one-item rule kept for a partly allocated capture and for Malafat's split.
- `store-contract-issuing.ts` (memory; Postgres in CI): a share document's amount, link, uniqueness, `moneyDocumentOn` with and without a share, `dueInputs`/`incomeContext` `documentedShares`. `store-contract-entries.ts`: `settledOwedIds` lists a lump sum's Owed.

## Apply received money, server (2026-12-02, MUT-1015)
- `server/src/__tests__/payments-apply.test.ts`: two entries PAID/PARTIALLY_PAID with the summary's unallocated and outstanding dropping by the sum and one payment only, USER audits; partial use and a second apply; 422 over unallocated and over an entry; 404 for another client's or a missing entry, a missing payment, an integration payment; 422 `CUSTOMER_REQUIRED`; same-key replay; a retry after a 5xx after the write (applied once); 409 on a lost race; an entry settled first (422, the settle won); re-date with the old version 409 and undo 409 `ALREADY_ALLOCATED` after an apply; the feed's `settlesOwedIds`; served signed out. Documents: one per entry and a retry issues none; partly applied money keeps one whole document and a later apply is `not_due` `HAS_DOCUMENT`; documented money on a payment-request entry 409 with nothing written; a refused entry waits in To issue; a tax invoice's Owed 404; `issue: false`.
- `store-contract-capture.ts` (memory; Postgres in CI): `allocate` moves the payment's version, keeps the request key (`allocationsByRequestKey`, per organization), and a re-date with the old version is stale.

## Record payment for several entries, portal (2026-12-02, MUT-1025)
- `src/hosted/data/__tests__/lumpSumAllocation.test.ts`: the golden table (exact, partial last, excess, unselected middle skipped, not reached, future partly reached, remainder allowed vs blocked, single entry, zero); order (due → posting → id, future last, part-paid future counts today, zero dropped); row outcomes. MUT-411 copies the table.
- `src/hosted/components/__tests__/SettleClientDrawer.test.tsx`: prefill and title, untyped vs typed amount, Not reached / Skipped, excess with Select more entries (focus) and Record the extra, nothing selected, future sub-list and its partial line, tax-invoice sub-list without a checkbox, nothing owed, the 200 cap, save body (Bank, issue, split) with per-entry toast lines, flash and analytics, No document client, 5xx retry with the same key, 409 re-read (amount kept, New, paid elsewhere), currency segment, aria-describedby / one live region / Arabic RTL.
- `src/hosted/pages/__tests__/views.test.tsx`: the header button (shown when owed, hidden when nothing owed or for someone who can't settle, deep link ignored), the deep link with nothing owed.
- QA: `portal.income.settle-client-oldest-first`, `portal.income.settle-client-blocked-excess`, `portal.local.settle-client`.

## MUT-754 (one Billing meter row)
- `src/hosted/components/__tests__/BillingDrawer.meters.test.tsx`: Starter (80% butter, "left" line), paid (businesses line, Upgrade under the 90% row only), Pilot (same row, no Upgrade), Arabic.
- Updated: `StarterPlan.test.tsx`, `BillingDrawer.pilot.test.tsx` (name + "N of cap"). QA: `starter-billing`, `pilot-panel`, `paid-billing` assertions (businesses row).

### MUT-412: apply money received earlier (portal)
- `src/hosted/components/__tests__/SettleClientDrawerApply.test.tsx`: fixed amount and date, no date/method, oldest first, partial use ("stays unapplied"), Save posts to `/apply` with a key and counts entries only, nothing selected, tax Owed not offered, `issue` and the per-entry toast, 409 re-read, `HAS_DOCUMENT` drops the entry, retry keeps the key; source switch lists this currency's money oldest first, reports the pick, hides with no money, falls back when the source is gone.
- `src/hosted/pages/__tests__/views.test.tsx`: the pill, "+n", hidden without money or with nothing owed, hidden and the deep link ignored for view-only.
- QA (written, to record): `portal.income.apply-received`, `portal.income.apply-received-partial`, `portal.local.apply-received`.

## Partner attribution, server (2026-12-02, MUT-580)
- Route: `routes-partner-attribution.test.ts` (flag and switch 404s, one link, `/v1/join`, both creating paths, first referrer wins, inherited link, existing account, self/colleague VOID, rotation, operator read/assign/remove/rotate audited, pilot PILOT on/off), `routes-partner-provisioned.test.ts` (PROVISIONED on/off).
- Unit: `partners/__tests__/{codes,attribution,sweep}.test.ts` (fake clock 89/90/91 days), `billing/stripe/__tests__/sync-partner-paying.test.ts` (active → PAYING, trial not).
- Store contract (memory + Postgres): `store-contract-partners.ts` (links, race, rotation, record, override, counts, PAYING, expiry, redeem and provisioning in-transaction, purge both sides). Migration: `migration-mut580.test.ts`. Pins: `route-security.test.ts`.
- QA: `portal-selfservice.partners.partner-attribution` (API-level spec on the self-service stack).

## Paid-invoice mirror and partner report, server (2026-12-02, MUT-581)
- `billing/stripe/__tests__/invoice-mirror.test.ts`: fields, one row per invoice (replay, late event), $0, partial/full refund, refund before invoice, dispute first date, details refused vs transient, PAYING on first paid invoice, backfill dry run/apply/idempotent.
- `partners/__tests__/report.test.ts`: milestones on a fake clock (first, second, 30/60/90 null before due, churn, refund), net revenue, funnel columns, per-partner rows, organic, CSV columns.
- `routes-partner-report.test.ts`: report, referrals (anonymous), CSV (no email, audited, step-up), operators only, dark.
- Store contract (memory + Postgres): `store-contract-billing-invoices.ts` (upsert rules, purge, report facts and the four flags). Migration: `migration-mut581.test.ts`.
- QA: `portal-live.partners.paid-invoice-mirror` (Stripe sandbox).

## 2026-12-02 — Vocabulary change (MUT-1046/1048/1049/1050/1051, ADR-379)
- Updated every test asserting a changed string: `LandingPage.test.tsx`, `landingCopy.test.ts`, `landingRefresh.test.tsx`, `StarterPlan`, `ProfilesManageDrawer`, `DeskCustomers`, `OperatorAccountPage`, `views`, `destinations`, and the server's `push`, `routes-push-devices`, `routes-accountant-sweep`, `templates`, `card-failed-mail`.
- New: `useMetaDescription.test.ts`; landing tests for the bills FAQ, the clients chapter, the meta description and the Malafat mark.
- QA specs and yaml updated (landing, desk, operator, starter, signup, billing, plans, shell, Owed-list flows); `release-qa lint` clean; no recordings run.

## 2026-12-02 — Date fields and dates in the person's language (portal)
- Unit: `src/components/ui/__tests__/DateInput.test.tsx` — face via `formatDay` in ar/he/en, empty day, controlled and uncontrolled values, native `type="date"` + `YYYY-MM-DD` value kept, face `aria-hidden`, `showPicker` on click (not when disabled, survives a refusal), ref forwarding, `<Input type="date">` routes to DateInput with its error wiring.
- Lint: `<input type="date">` outside DateInput fails (`DATE_LOCALE_SYNTAX`); `direction.test.ts` DIR_SITES drop the three date `dir="ltr"` sites.
- QA: `@portal.direction.date-fields` (expense date in Arabic reads 24/11/2026 with the icon on the left; in English Nov 24, 2026 with the icon on the right; native text never visible).

## MUT-578: a refused download form post returns to the page
- Server unit: `period-pack/__tests__/return-to.test.ts` (allow-list, every open-redirect shape, 512 limit, 404/429/other fragments). Route: `routes-period-downloads.test.ts` group "MUT-578" (303 per cause, no slot leak, bad or no `returnTo` and JSON callers unchanged, success unchanged, OpenAPI).
- Portal: `periodDownload.test.ts` (returnTo, `readDownloadError`, `takeRefusedDownload`), ClientBooks / ShareLinkPage / DownloadPeriodRow tests (message in the pressed slot, fragment stripped, never a link token, open link not PIN, locked wins).
- QA: `@portal.client-books.download-refused`, `@portal.share-link.download-refused`.

## MUT-306 — firm invitations, members and roles (2026-12-03, run: memory + Postgres)

| File | Kind | Covers |
|---|---|---|
| `server/src/repositories/__tests__/store-contract-firm-invitations.ts` (+ `store-memory-firm-invitations`, `store-prisma-firm-invitations`) | contract, both stores | pending state (no membership until accept), accept with the invited role, single use, only the invited address decides, revoked/expired states, one PENDING per address (renew, expired replaced), resend, refusals (member, not firm, Malafat), staff seats (owners never count, revoke/expiry free a seat, concurrent invitations never pass the limit), signup only for a new address and never accepting, `removeMember` (records stay, last owner, creator, concurrent owner removals) |
| `server/src/__tests__/routes-firm-members.test.ts` | route | AC1–AC8: identical 202 for known/unknown/member addresses and the link only in the invitee's mail; OWNER-only management (BOOKKEEPER and SUBMITTER 403); NOT_FIRM and MANAGED_IN_MALAFAT; idempotency; the 6th staff seat 409 PLAN_LIMIT members (Firm and Business plans), the race; new-address redeem then sign in then accept; existing account never has its password set; INVITE_EMAIL_MISMATCH; 410 used/revoked/expired/invalid; resend; GET /v1/members invitations; role change, CREATOR, LAST_OWNER; removal ends firm access and keeps records; a SUBMITTER can't export; owner and firm rate limits |
| `server/src/__tests__/no-self-registration.test.ts` | inventory | the firm invitation paths are listed on purpose (ADR-037 decision 1 override) |

## MUT-993 — payroll upload links (2026-12-03)

- `server/src/__tests__/routes-upload-links.test.ts`: create (token once, digest kept, 14 days, audit), a new link revokes the old, revoke, doors; check shows first name and items only; the token opens no payroll GET (401 as a bearer); upload lands on the item, counts, GUEST_LINK audit, metered, scan before download; ITEM_CLOSED; a foreign file 404; unknown/expired/revoked/deleted employee identical 404; cross-site 403; validation; per-address and per-link rate limits; flag off 404; no token, digest or file name in any log line.
- `repositories/__tests__/store-contract-payroll.ts` (memory and Postgres): links revoke on create, count through `completeItemFile`, revoke count, not found, purge. `test:db` covers the partial unique index.

## MUT-992 — payroll server: employees, documents, access (2026-12-03)

- `server/src/__tests__/payroll-access-matrix.test.ts`: owner, co-owner, bookkeeper, submitter, accountant ACTIVE / REVOKED / LEFT, pending invite, stranger, API key, through both doors, on the list, one employee, a file and a write; personal profile 404; a revoke ends access on the next request; payroll's store methods all `sessionOnly`, no payroll scope for accountants.
- `routes-payroll-employees.test.ts`: add (Start items, sealed ID, audit), Leaving items on an end day, ID unique per profile (none repeatable, other profiles free), validation, the accountant's adds, list (last 4) and one (full number), the once-a-day ID view audit, edit/end/reopen/delete, the flag (404 before auth on all 18 routes) and `/v1/me.features.payroll`.
- `routes-payroll-documents.test.ts`: upload start/complete (verify, idempotent, audit, metered), replace, file rules (HEIC allowed), wrong employee, download only when CLEAN, 60 s and pinned, viewed vs downloaded, no bucket 503, item status rules and their audit, payroll files invisible to `/v1/attachments` and its repository.
- `payroll/__tests__/id-number.test.ts`, `no-personal-data-in-logs.test.ts` (redactPaths, a logged body, Sentry scrub), `not-in-local-mode.test.ts`.
- `repositories/__tests__/store-contract-payroll.ts` (memory and Postgres): uniqueness incl. NULLs and delete, Leaving once, file completion and replace, attachments isolation, status rules, ID view once a day, the profile purge.
- Not covered here: QA scenarios (MUT-995/996), the employees plan-limit refusal (every plan is open; covered by the generic stock-limit path).

## MUT-980 — accountant message templates (2026-12-03)

| File | Kind | Covers |
|---|---|---|
| `server/src/accountant-messages/__tests__/{fill,amount-guard,variables}.test.ts` | unit | all present, missing, unknown, Arabic/Latin bidi, punctuation clean-up in ar/en/he, injected tokens; the amount guard on every starter; the VAT period and filing day per kind and locale |
| `server/src/__tests__/routes-accountant-message-templates.test.ts` | route | dark flag 404 on all ten routes; accountant-only; create/read/update/archive with versions and `If-Match`; another accountant's template is 404; empty, unknown variable, amount; starters list and copy; office name; preview equals `fill`, per language, missing list, 404 without an ACTIVE grant; no body in the log |
| `server/src/repositories/__tests__/store-contract-accountant-message-templates.ts` (+ memory, prisma) | contract, both stores | versions, languages, stale version, a race on one version, ownership, archive, order, office name; the account purge (in `store-contract-account-closure.ts`) |

## MUT-981 — sending accountant messages (2026-12-03)

| File | Kind | Covers |
|---|---|---|
| `server/src/accountant-messages/__tests__/rules.test.ts` | unit | quiet hours to 08:30 (incl. both DST nights), schedulable 08:30–20:30, Jerusalem day and Sunday–Saturday week windows, cadence 1/day 3/week, the caps per plan are hard and not gifted |
| `server/src/accountant-messages/__tests__/channels.test.ts` | unit | app+push, no push, unclaimed, muted, mail off, no address, inactive, quiet-hours deferral, retryable reasons |
| `server/src/accountant-messages/__tests__/mute-token.test.ts` | unit | the token names one person and one accountant; tampering, swapping and another pepper fail; the page and one-click links |
| `server/src/repositories/__tests__/store-contract-accountant-messages.ts` (+ memory, prisma) | contract, both stores | idempotent send, daily cap, cadence (cancelled sends free it), monthly cap with scheduled sends, two sends at cap − 1, cancel, lists and pages; claimDue once (two dispatchers), stale SENDING retaken, materialize once with usage per book, cap race at dispatch (one FAILED CAPPED, nothing written), delivery leases (two dispatchers disjoint, stale lease can't finish), notBefore, retry only one message and never SUPPRESSED, reader isolation and read once, mutes, prune keeps messages |
| MUT-1715 (S5a) additions to the same contract and to `routes-accountant-threads.test.ts`, `routes-accountant-messages.test.ts`, portal `AccountantMessages.test.tsx` | contract both stores (legacy hooks: memory seed, Postgres via a raw client), route, portal | materialize writes one thread message per book, co-owners share it, deliveries keyed on it, a re-run writes nothing, a second send uses the same pair thread, a capped send writes no thread; no `accountant_messages` row after send, test or retry; send view reads each owner's thread read; retry by thread message; a pre-S5a PENDING delivery sends its old row's text, id and mail key and closes the send; old id → thread message for that reader only; test = one ACCOUNTANT_MESSAGE_TEST usage event, 20 a day, no meter, mailed/pushed at once, in no list; both owners mailed with distinct keys and the thread's text; moments `accountant.message` from the thread unread; `/messages` and `/messages/<id>` land on the conversation door, no Settings row. Postgres runs only under `test:db` (CI). |
| `server/src/repositories/__tests__/store-contract-account-closure.ts` | contract | sends and mutes go; what the person wrote stays with its reader without them; what they received goes |
| `server/src/__tests__/routes-accountant-messages.test.ts` | route | dark flag 404 (11 routes, 2 public, the job); accountant-only; preview count equals the sent count for all, pick, VAT period, no receipts; RECIPIENTS_CHANGED (list, revoked grant); sendAnyway; cadence; scheduled within a minute; cancelled never goes; QUIET_HOURS/PAST; night send (app now, push/email 08:30); channel matrix with push deck line, email Reply-To and List-Unsubscribe, muted; mute page and one click; retry one only, suppressed not retryable; cap 409 PLAN_LIMIT; privacy (serializer keys pinned, another's message 404), unread on /v1/me; no text, name or address in logs |

## MUT-835 — Malafat link with two-step sign-in on (2026-12-04, run: memory + Postgres)
- `server/src/__tests__/routes-malafat-sign-in.test.ts` (MUT-835 cases), `server/src/repositories/__tests__/store-malafat-link-second-step.test.ts`, `src/hosted/pages/auth/malafat/__tests__/MalafatPages.test.tsx`; release-qa `portal-selfservice.malafat-delegation.link-two-step`.

## MUT-710 gap 3 addendum (2026-12-13)
- `server/src/__tests__/routes-tax-authority-attack.test.ts`: a forged callback state writes one `connect_failed`/`bad_state` line with no person, code or state; a burst from one IP opens one high incident and one `attack_suspected` (`callback:3`); another IP and a bare visit are not counted.
- Store contract: `callback` counter scope is separate from `ip`/`site`.

## MUT-1151 — attack alerts and the incident register (2026-12-04, run: memory + Postgres + terraform test)
- `server/src/__tests__/routes-security-alerts.test.ts`: new device mailed and shown once (first and known quiet), one mail per kind an hour, lockout alert + low incident, 3 wrong second steps + second-step lockout (medium), operator reset in-app only + incident, seen-through never marks the future, IP and site bursts at the threshold (one log line, no raw IP in the record), new window counts again, admin list/close, two-step coverage.
- `server/src/security/__tests__/device.test.ts`: families, labels, digest stability across versions.
- `server/src/jurisdictions/il/tax-authority/__tests__/service-auth-log.test.ts`: one auth_event per refresh / refused refresh / connect / failure / disconnect, no token, audit rows (MUT-858), the refusal told to the owners, outage vs refusal.
- `server/src/repositories/__tests__/store-contract-security.ts` (memory + Postgres): first/new/known, atomic counting under 12 parallel calls, unseen/seen/mailed, incident dedupe and close, coverage, prune.
- `server/infrastructure/terraform/tests/security_alerts.tftest.hcl`, `auth_log.tftest.hcl` (sink enabled).

## MUT-1219 — books check subjects, a chosen candidate, approve with the pair (2026-12-06, run: memory + Postgres)
- `books-check/__tests__/subjects.test.ts`: receipt subject (`approved ?? suggested`, malformed → null, preview), document kind (12 file names / numbers in en/he/ar), expense subject (posted by bill, has receipt), ids once, roles, one batched store read.
- `store-contract-books-check.ts` (memory + Postgres): `subjects` (profile-scoped, deleted absent, columns, accountant narrowing), 500 + 500 rows < 300 ms (AC4), `fileAsExpenseWithPair` (filed + APPLIED + inverse; too many / other already filed / finding not OPEN write nothing; the approved receipt's own refusals first).
- `routes-books-check.test.ts`: report subjects and a deleted expense (AC1–3), counts access carries none, receipt checks in detail and library with roles (R1, R2, R5), apply with a picked candidate + Undo + 422 + idempotency over the body (AC8), approve with `fileWith` + Undo (AC10), NOT_IN_PAIR, STALE (nothing written), PLAN_REQUIRED, off. `routes-books-check-accountant.test.ts`: an accountant's subjects hold only expenses with a receipt.

## MUT-1094 — books check apply, Fix all, Undo (2026-12-03, run: memory + Postgres)
- `server/src/books-check/__tests__/apply.test.ts`: the synthetic batch seeded into a store; Fix all (2 R1, 1 R2, 17 R5, nothing approved), Undo back to the same books; an edit after the check skips exactly that item (STALE); an edit after the fix leaves exactly that item not undone; UNDO_EXPIRED after 30 days; the prune keeps files inside the window, removes them after, and a purged copy can't come back; one finding: apply, re-apply STALE, Undo, dismiss holds on the next run; R6 delete-extra apply and Undo; OPEN_EXPENSE has no fix.
- `store-contract-books-check.ts` (memory + Postgres): versioned delete/restore/unfile of receipts, delete/restore of an extra expense with its receipts relinked, applied findings' undo steps, Fix all rows, dismissal upserts.
- `routes-books-check.test.ts`: apply with Idempotency-Key replay, 409 BOOKS_CHECK_STALE, Undo, Fix all and its Undo, 403 PLAN_REQUIRED with nextPlan, 404 while off. `routes-usage-prune.test.ts`: the new count.

## MUT-1061 — books check after a batch finishes reading (2026-12-03, run: memory + Postgres)
- `server/src/books-check/__tests__/batch.test.ts` (through the real reader): a batch of 3 with a failed read (one run after the last read; redelivered job runs nothing), a batch of 2 (never), two reads ending together (one run), an AI read pending (holds the batch; its end starts the run), the 30-minute give-up (the sweep fails the read and starts the run once), receipts with no batch, a dead queue (checked at once).
- `store-contract-books-check.ts`: batch receipts and pending reads, a batch run beside a running one, settled batches without a run, findings of a run after a later run staled them.
- `routes-books-check.test.ts`: `GET /v1/books-check/batches/{id}` (reading → done, 404), the job's OIDC, redelivery, 404 while off.

## MUT-1306 — books check: sure without a vendor; one document on several payments (2026-12-06, run: unit + routes)
- `server/src/books-check/__tests__/engine.test.ts`: four positive unknown-vendor cases (blank read vendor, expense without vendor, next day, day before) EXACT alone and together; a second receipt wanting the expense → nothing EXACT; six hostile unknown-vendor cases stay SUGGESTED (two same-amount candidates, a filed twin, a notes match, an exact + slip pair, no printed date, a differing vendor); the whole hostile set has no EXACT. R1: one file on three expenses → none; twice on one expense → SUGGESTED; plus a To-review copy → EXACT deleting only it; a bill and an expense → none.
- Real-data check: `books-check-bench.ts run` on the 2026-12-06b pulls (outside the repo).

## MUT-1060 — books check: engine, rules, stored report (2026-12-03, run: memory + Postgres)
- `server/src/books-check/__tests__/engine.test.ts`: the synthetic نال batch (19/19 expenses found: 17 EXACT R5 via notes and a recorded conversion, the 153.03 slip SUGGESTED, the invoice + receipt pair as one EXACT R2; 2 R1 copies; 1 R3; nothing else), determinism under shuffled input, the hostile set (two same-day receipts, a 1% slip, FX-only, blank vendor, bill-posted, two candidates, dismissed then edited: no EXACT), rule cases R1/R2/R4/R6/R7, 5,000 expenses + 500 receipts under 3 s.
- `server/src/books-check/__tests__/match.test.ts`: notes amounts, typing slips, document numbers, fingerprints.
- `server/src/repositories/__tests__/store-contract-books-check.ts` (memory + Postgres): the snapshot window, one RUNNING run per profile and per batch, finish/stale/fail, receipts' open findings from the newest DONE run only. `migration-mut1060.test.ts` (files only).
- `server/src/__tests__/routes-books-check.test.ts`: the switch (404, no Me field, no checks), full report and receipts' checks, 202 while running, month counts, counts-only for no plan and a running trial, SUBMITTER 403, logs without amounts or vendors.

## MUT-994 — payroll payslips and the desk's month status (2026-12-03)

- `server/src/__tests__/routes-payroll-payslips.test.ts` (15): start, PUT, complete (audited with ids and the month, metered once, repeat changes nothing; BULK detail); replace keeps one live, earlier file kept and 404 to the owner; withdraw; month rules (not active, future, bad month); PDF ≤ 5 MB; cross-employee and document-kind files refused; owner and co-owner read and download (60 s, pinned generation, scan first) and every write is 403 NOT_ACCOUNTANT_ACTION; strangers and foreign payslips 404; desk counts across month boundaries (mid-month start, end on the month's first day and the day before, withdrawn ignored), own clients only, default month; match-ids scoping, 500 limit; flag off 404 before auth.
- `repositories/__tests__/store-contract-payroll.ts` (memory and Postgres): supersede and keep, concurrent completes leave one live, month status, withdraw, digest match scoped to the profile, purge. `test:db` covers the partial unique index and the CHECK.

## MUT-834 — Handover, server (2026-12-04, ADR-387 amendment) — run (memory + Postgres :54329)

| Layer | File | Covers |
|---|---|---|
| Pure | `server/src/__tests__/handover-rules.test.ts` | refusal matrix (Malafat, personal, Personal type, operator firm, not main owner, not co-owner, self); PROFILE_LIMIT and PLAN_LIMIT at the boundary; request refusals; audit shape |
| Store contract | `server/src/repositories/__tests__/store-contract-handover.ts` (memory + Postgres) | immediate handover, old main owner stays and may leave, counts move; refusals; caps; request → accept / decline / cancel / expire; only the receiver answers; removal ends the request; operator ends a pending one; purge reuses the writes; race of a handover, an invite accept and a removal (Postgres) |
| Route | `server/src/__tests__/routes-handover.test.ts` | OWNER_INVITES off → 404 ×4; request (mail, row, `handoverOffers`), NOT_CREATOR / NOT_CO_OWNER / HANDOVER_PENDING, Idempotency replay; accept in app and by token (mismatch for others), decline, cancel, expiry, removal; PROFILE_LIMIT, PLAN_LIMIT on Starter; operator route + audit |
| CLI | `server/src/scripts/__tests__/users-cli.test.ts` | `transfer-owner` |

## MUT-1099 — Co-owners on the portal (2026-12-04) — unit run; QA specs written, not run

| Layer | File | Covers |
|---|---|---|
| Rules | `src/hosted/data/__tests__/ownerInvites.test.ts` | ownersView by role and state (seats, closed rows, handover, off), refusal maps, Levantine day |
| Page state | `src/hosted/pages/owner-invite/__tests__/ownerInviteState.test.ts` | every view, accept and signup refusals |
| Page | `src/hosted/pages/owner-invite/__tests__/OwnerInvitePage.test.tsx` | signed out, signup, accept, decline, mismatch, already, ended, gone, handover PLAN_LIMIT |
| Section | `src/hosted/components/__tests__/ProfileOwnersSection.test.tsx` | invite, refusal, seats line, cancel, closed rows, co-owner read-only, hand over (one, two), take-over card, flag off |
| Release QA | `qa/specs/portal/profiles.spec.ts` | `@portal.profiles.co-owner-invite`, `-invite-cancel`, `-invite-accept`, `-invite-signup`, `-invite-wrong-account`, `-invite-ended`, `co-owner-handover` |

## MUT-1033 — the portal in Hebrew (2026-12-03)
- `src/hosted/i18n/__tests__/parity.test.ts`: he/en parity (every key, same `{var}` names, plurals one/two/other, nothing empty) via `parityProblems(en, he, HEBREW)`; no Hebrew string without a Hebrew letter except names, units and codes that stay Latin.
- `npm run i18n:glossary` (+ `i18n:glossary:test`): no ruled-out synonym or gendered pronoun in `he.json` or the Hebrew email copy.
- release-qa `portal.direction.hebrew-signin`, `.hebrew-ledger`, `.hebrew-default` (`qa/specs/portal/direction.spec.ts`) with `VITE_HEBREW_UI=true`.

## MUT-1080 — receipts by email switchable through Terraform (2026-12-03, run: terraform test, read-only production plan)
- `server/infrastructure/terraform/tests/email_receipts.tftest.hcl` (5): off by default (no env, no job, the HMAC secret exists under its production name); on (EMAIL_RECEIPTS once, INBOUND_HMAC_SECRET from Secret Manager once, READ_QUEUE/API_ORIGIN/READ_INVOKER_SA present, the job at 00:10 Jerusalem with the job token); stage 3 and the auto-forward kill switch; `email_receipts` refused without `server_ocr_enabled`; `email_receipts_all_paid` refused without `email_receipts`.
- Read-only `terraform plan` on `mtb3a-production` (no lock): on adds the secret, its version and accessor, the job, and the two env names on the API; off adds only the secret.

- **MUT-1215 (pilot-end follow-ups):** `billing/__tests__/pilot-end-push.test.ts` (push stages, recipients, opt-out, quiet hours, no-device retry, stop rules), shared recap and seen-flag cases in `__tests__/billing-pilot-recap.test.ts` and `billing-pilot-end.test.ts`, the store contract (memory + Prisma) for `markPilotDroppedSeen`, and the contract pin 2.36.0. Server only: no QA flow.
## MUT-1237 — the reminders' notifications ask in the consent catalog (2026-12-04)
- `server/src/consent/__tests__/catalog.test.ts`: `notifications_reminders` v1 is device scope, permission `notifications`, ios/android, `consent_notifications` art, `reminders.*` strings, reask never.
- `server/src/consent/__tests__/view.test.ts`: 422 on the portal surface; taken on android; two operator rows (v1 ios, android).
- `server/src/__tests__/routes-consents.test.ts`: 202 `{id, counted}`, anonymous counts under its own id, nothing stored about the person, 422 on the portal; the operator table has 10 rows.
- `scripts/__tests__/consent-catalog.test.ts`: catalog 1.1.0 pinned (the phone's copy, `assets/consent/catalog.json`, carries the same sha256 in `consent_catalog_test.dart`).
- Phone: `test/presentation/reminders/reminder_ask_test.dart`; release-qa `ios.reminders.permission` (`integration_test/qa/reminders_permission_*`).
## MUT-1251 — the operator's test push (2026-12-04, run: memory store, targeted files only)
- `server/src/push/__tests__/push.test.ts`: kind `test` copy in ar, en, he; `sendTest` answers per phone (sent, failed with FCM's code, `token_gone`, `SEND_ERROR` when the sender throws), deletes only the gone token, never returns a token; no phone = empty list; `DISABLED_PUSH.sendTest` sends nothing. `FcmPushSender` answers `{ outcome, errorCode }`: `UNREGISTERED` from the FcmError detail, `PERMISSION_DENIED` from the Google status, `HTTP_<status>` for a body without one, `ACCESS_TOKEN_UNAVAILABLE` when Google gives no token.
- `server/src/__tests__/routes-push-test-mut1251.test.ts` (5): 401 without the admin token, with a wrong one, and with a person's own session; 404 unknown user; 404 `NO_PUSH_DEVICE`; 409 `PUSH_DISABLED`; an approved accountant's three phones (sent / `PERMISSION_DENIED` / `UNREGISTERED` deleted), localised Arabic copy and `data.kind = test`, no token in the body, one `user.push_tested` audit row {sent, failed, removed}; an owner reached the same way in English.
- `server/src/scripts/__tests__/users-cli.test.ts`: `push-test <email>` prints one line per phone with the code and its meaning and never a token; no email, no phone (404) and push off (409) exit 1; a stray bare argument on any other command exits 2.
- Not run until the release queue frees: server typecheck, lint, the full server suite; the Postgres contract suite is unchanged (no store change).

## MUT-1253 — the AI reading agreement (consent `receipt_ai`) before AI receipt reading turns on (2026-12-04)
- `server/src/consent/__tests__/catalog.test.ts`: `receipt_ai` v1 (person; ios, android, portal; `receiptAi.*` title, three points, accept, decline; no art); plain `points` instead of or beside the lists; `taken`/`notTaken` go together; something to read; 1–4 points; unknown string key; optional art and motif.
- `server/src/consent/__tests__/view.test.ts`: `consentStatesOf` lists `receipt_ai` after `usage_analytics`; three operator rows; `acceptedCurrent` is a yes under the current version only (a no, another consent, an unknown id, an older version's yes are not).
- `server/src/__tests__/routes-consents.test.ts`: `receipt_ai` in GET /v1/me/consents and /v1/me; a yes kept with the account (version, source, surface, time); the operator table has 13 rows.
- `server/src/__tests__/receipt-ai-opt-in.test.ts`: 409 AI_AGREEMENT_REQUIRED without an answer (nothing recorded, no audit) and after a no; from the offer too, with no read and no backfill claimed until the yes, then `readFirst` and the backfill run; turning off never needs it; no plan stays 403 PLAN_REQUIRED. The other opt-in tests agree first.
- `server/src/__tests__/routes-receipt-ai-read.test.ts`: the readFirst/backfill flow agrees first.
- `scripts/__tests__/consent-catalog.test.ts`: catalog 1.2.0 pinned (phone `consent_catalog_test.dart` carries the same sha256); lists 3–4, points ≤ 4, something to read, ids unique.
- `src/hosted/components/__tests__/ReceiptAiSwitchRow.test.tsx`: agreed → on without the sheet; never agreed → the sheet with the three points, Agree records `settings` then turns on and caches the yes; Not now sends nothing; off never asks; a 409 AI_AGREEMENT_REQUIRED reopens the sheet; a failed agreement says so and stays off; Arabic sheet; Hebrew strings verbatim.
- `src/hosted/pages/__tests__/Receipts.test.tsx`: the offer's Read asks first, Agree records `prompt` then reads `readFirst`; the sheet's Not now sends nothing and keeps the offer.
- Release-QA (portal, stubbed API): `portal.receipts.ai-agreement`, `ai-agreement-not-now`, `ai-turn-off` (new); `ai-opt-in-fills` and `ai-switch` seed an agreed person. All five passed once (Playwright, 1 worker, 2026-12-04).
## MUT-1257 (amended) — receipts by email at receipts@mtb3a.cloud (2026-12-04, run: memory store)
- `senders.test.ts`: `RECEIPTS_ADDRESS` is `receipts@mtb3a.cloud`; `isOwnAddress` is true for `mtb3a.cloud`, its subdomains and the `mtb3a.com` ones, false for `x@notmtb3a.cloud` and `x@mtb3a.cloud.evil.example`.
- The synthetic fixtures were regenerated for the new address; `attribute.test.ts`, the route tests, the Worker test and the portal tests use it. Old-address cases (`receipts@mtb3a.com`) still prove mail naming only it is not ours.

## MUT-1257 — receipts by email at receipts@inbox.mtb3a.com (2026-12-04, run: memory store)
- `server/src/receipt-email/__tests__/senders.test.ts`: `RECEIPTS_ADDRESS` is the inbox address; `isOwnAddress` still refuses the apex (`info@mtb3a.com`, the old `receipts@mtb3a.com`) and every subdomain, not a look-alike host.
- `server/src/email/inbound/__tests__/attribute.test.ts` "MUT-1257": every synthetic fixture's envelope is the new address; a direct forward (signed To names it) and a Gmail auto-forward (`+caf_=receipts=inbox.mtb3a.com`) file; an envelope to the old address is REFUSED (`not_our_address`), a signed To naming only the old address is NOT_ADDRESSED (`manual-gmail-old-address`), a Gmail filter to the old address is REFUSED (`caf_target_mismatch`, `gmail-filter-forward-old-address`); Gmail's confirmation is kept only for the new address.
- Route tests (`routes-receipt-email*.test.ts`) deliver to the new address; `GET /v1/receipt-email` answers it; adding the old address or `info@mtb3a.com` as a sender is 422 `SENDER_ADDRESS_REFUSED`.
- Worker `inbound-mail.test.mjs` (node --test) and the portal tests that show and copy the address use the new one.

## MUT-628: portal save confirmation (2026-12-05)
- Unit: `SaveMoment/__tests__/heldCreate.test.ts` (send once, Undo, pagehide keepalive), `saveMomentStore.test.ts` (6 s auto-confirm, Confirm, Undo, refusal, after_save slot timing, tone, one at a time, analytics outcomes), `SaveMoment.test.tsx` (line, firm tone, Arabic, focus, Escape/Enter, Tab trap, reduced-motion countdown number).
- Integration: `components/__tests__/SaveMomentDrawers.test.tsx` (income and expense with the real hold; Undo; Escape/Enter; pagehide keepalive; refusal), `shell/__tests__/PilotMilestones.test.tsx` (milestone waits for the moment), `SavedNotice.test.tsx` (`confirmed` saves).
- QA: `portal.expenses.save-moment` (auto-confirm, Confirm, Undo/Escape/Enter, firm, income, Arabic, reload mid-countdown). Not yet run (QA runs it).

## MUT-1226: portal moments arbiter (2026-12-05)
- Unit: `src/hosted/moments/__tests__/` `portalMoments` (AC5 fixture: nothing answered or hidden re-shows; ids held to catalog.json), `momentLanding` (deep link), `momentSession` (one per tab, storage blocked), `momentLedger` (outbox, not_seen, answer once).
- Integration: `moments.test.tsx` through the portal harness (consent first, one per tab, 1 s shown, deep link, arbiter off = as today). Existing shell, CheckinOfferCard, FeaturePromptBanner, PasskeySuggestion suites unchanged and green.
- Server: `choose.test.ts` and `routes-moments-mut1224.test.ts` (`exclude` writes nothing; a portal answer is none on the phone). Contract: `moments-catalog.test.ts` telemetry block, `analytics-taxonomy.test.ts` 2.38.0.
- QA: `portal.moments.arbiter` (two due asks, phone API none after a portal answer, deep link). Not yet run (QA runs it). Re-record `portal.usage-analytics.*`, `portal.home.checkin-offer`, `portal.guides.prompt-scan-banner`, the passkeys suggestion.

## MUT-1232: moments holdout, goals, operator view (2026-12-05)
- Unit: `server/src/moments/__tests__/holdout.test.ts` (share within one point, stable, salt changes people, row idempotent), `goals.test.ts` (cohorts, window, comparable vs ledger rules, idempotent rerun). Catalog: every moment names a goal and window; sha pinned (1.3.0) in `scripts/__tests__/moments-catalog.test.ts`. Config: `config.test.ts` holdout keys.
- Route: `server/src/__tests__/routes-moments-mut1232.test.ts` (holdout in `next`, one row however often, phone and portal agree, only discovery, no row when budget spent, job token and a goal row from domain data, operator numbers 30/90 and null under 5, push exposure, switch off returns another moment). Store guard list updated.
- Portal: `OperatorMomentsPage.test.tsx` (data, 90 days, under 5, dash, switch PUT and error, locked rows, Arabic RTL, empty, server error, keyboard, words parity).
- Terraform: `tests/moments_goals.tftest.hcl`, `region_me_west1.tftest.hcl` (`terraform test`).
- QA: `portal-selfservice.operator.moments-list`, `moments-switch` (not run). Prisma `aggregatesSince` and `prisma-goal-facts` run only against a database (store contract, not run in the light lane).

## MUT-1230: learned moments rhythm and budget multiplier (2026-12-05)
- Unit: `server/src/moments/__tests__/learn.test.ts` with the 18 vectors in `fixtures/learn-cases.json` (rhythm daily, batcher, unclear; fast, ignored, slow and legacy dismissals; goals, holdout goals, opens; push hour and its tie; entry mix; bounds 0.5..1.5; totals inside floors 1/1 and ceilings 3/4; no analytics input; `rhythmAllows` incl. February and the Jerusalem day; stored profile off/stale/malformed/clamped), `learn-run.test.ts` (batches, idempotent, next night, ceiling, per-person signals, no infinite loop).
- Route: `server/src/__tests__/routes-moments-mut1230.test.ts` (low multiplier holds a tip, high shows one, ceiling holds the fourth, flag off ignores the profile, stale profile ignored, push-plan total, batcher month-end only, service unshaped; the job: token, off, engine off, declined analytics gets the same profile and a second run writes nothing, nobody active; operator person: values, none yet, unknown address, 404/401/422). Store guard list and config default.
- Portal: `OperatorMomentsPage.test.tsx` (person lookup: values, not applied, no account, no read before submit, ar/en words).
- Terraform: `tests/moments_learn.tftest.hcl`, `region_me_west1.tftest.hcl` (`terraform test`, passed).
- QA: `portal-selfservice.operator.moments-person` (not run). Prisma `prisma-moment-profiles` and `rowsOfUsers` run only against a database (store contract, not run in the light lane); typechecked against a client generated from the new schema.

## MUT-1233: the monthly product-news email
- Server: `server/src/__tests__/product-news.test.ts` (draft and previews with the Levantine month, approve gate 422, edit sends back to draft, sent is 409, operator-only, flag off sends nothing, no draft or unapproved sends nothing, reaches everyone not opted out and a second Send is a no-op, headers and sender, ledger row with no budget spend, locale fallback and the Hebrew flag, job token, per-recipient cap, Markdown subset), `routes-news-hold-mut1233.test.ts` (`newsHoldDays` hold and release, catalog rule), `mail-prefs.test.ts` (category round-trip, mail-off page, one-click), `email/__tests__` (templates, Hebrew, mailer samples for `product-news`), `route-security`, `store-guard`, `billing-gate-routes`.
- Portal: `OperatorProductNews.test.tsx` (tab, previews per language, blocked Approve, approve and send in the row, sent has no buttons, flag off, drawer PUT, empty, error, Arabic), `MailPrefsGroup.test.tsx` and `MailOffPage.test.tsx` (the Product news row and category).
- QA (specs written, not run): `portal.you.notifications-product-news`, `portal-selfservice.operator.product-news-approve-send`, `portal-selfservice.mail.mail-frame` (product-news sample). Prisma `prisma-product-news` runs only against a database (store contract, not run in the light lane); typechecked against a client generated from the new schema.

---

## MUT-1248: portal Tips level, Fewer like this and the tip's slot
- Portal: `moments/__tests__/tipCard.test.tsx` (the card after a save: asked at the confirm with `slot=after_save`, region after `main` with art/copy/answers, no dialog, focus not moved, shown after a second, no timer, Esc only from inside with focus returned, ✕, Show me how and Not now, hidden by a drawer and back, nothing when no tip, Arabic RTL art; Fewer like this on the card and on Home's notice with Undo, a failed save keeps the tip; a route change ends it as ignored or not_seen), `PhoneRemindersGroup.test.tsx` (level shown, legacy `tips`, a press saves only `tipsLevel` and counts one `tips_level_changed`, same level sends nothing, failure reverts, offline inert, arrows, Arabic), `momentLedger.test.ts` (fewer_like_this, undo), `portalMoments.test.ts` (afterSave), `Toast.test.tsx` (own duration), `scripts/__tests__/analytics-taxonomy.test.ts` + `moments-catalog.test.ts` (contract 2.39.0).
- QA (specs written, not run): `portal.you.tips-level`, `portal.home.moment-slot`, `portal.home.moment-fewer-like-this`, `portal.home.moment-tips-off`; re-record `portal.reminders.phone-reminders` and `portal.moments.arbiter` (their screens changed).

## MUT-507: the invoice inbox, server (2026-12-05)
- Server: `server/src/income-invoices/**/__tests__`, `routes-income-invoices.test.ts`, `routes-income-invoices-approve.test.ts`, and the store contracts for the inbox, its approvals and its AI read on both stores. Every ticket scenario has a route test; the plan with files and acceptance-criteria mapping is `.claude/designs/mut-507-invoice-inbox-tests.md`.
- Added in slice 7: the job's `phase: 'ai'`, the AI sweep's partial index, and `HAS_DOCUMENT` on attach.
- QA: with MUT-509 (portal) and MUT-510 (phone).
- MUT-509 server additions (API 1.306.0-mut509): store contract (both stores) for a list over a status set, `duplicateOf` stored at completion, and `approvalClients`; route tests in `routes-income-invoices-approve.test.ts` ("what the portal’s and the phone’s lists read": `status=ALL` paging and what it leaves out, `matchedCustomer` by number then name and equal to approve's client, null cases, a correction moving it, one store read per page, `duplicateOf` after a reload) and in `routes-income-invoices.test.ts` (`/v1/me` `invoice_inbox`: owner and co-owner yes; personal-only, bookkeeper, accountant and switch off no).
- The operator's `invoice_inbox` grant (ADR-448 decision 29): `routes-income-invoices.test.ts` "the operator’s invoice_inbox grant" (grant opens routes and revoke closes them, `/v1/me` only for a granted Business owner, for-all without a grant, nothing with `INVOICE_INBOX` off); exact lists in `user-features.test.ts` and `routes-operator-billing-firms.test.ts`; Terraform `tests/invoice_inbox_for_all.tftest.hcl`.
- ADR-466 (MUT-1339): `invoice_inbox_off` deny wins over for-all and the grant: `routes-income-invoices.test.ts` ("invoice_inbox_off deny", 4), `routes-invoice-copies.test.ts` (1), `routes-invoice-copies-inbound.test.ts` (1), operator pins in `user-features.test.ts` and `routes-operator-billing-firms.test.ts`; portal QA `portal.operator.invoice-inbox-off`.

## MUT-509: Income › Invoices in the portal (2026-12-06)
- Unit: `data/__tests__/invoiceInbox.test.ts` (rows, filters, actions, As, defaults, approve items and batches, summary, refusals, outcomes, links), `format/__tests__/minor.test.ts`, `fileHash.test.ts`, `planUsage.test.ts` (`planLimitFromDetails`), `receiptUpload.test.ts` (`putWithProgress`).
- Hooks: `incomeInvoiceQueries.test.tsx` (gate, polling, paging, PATCH If-Match, approve batches and keys), `useInvoiceFiles.test.tsx` (chunks of 50, duplicate, retry, plan limit and gift, 429); `useReceiptFiles.test.tsx` unchanged and green.
- Page: `pages/__tests__/IncomeInvoices.test.tsx` (tab gating and redirect, views, upload rows, sheet, filters, preview, drawer approve/attach/refusal/move/discard/registered, approve checked, leave out, refused rows, cell edit, keys, MUT-647 column); `AttachExternalInvoiceDrawer.test.tsx` (a daily total's originals).
- QA (specs written, not recorded): `portal.invoices.*` in `qa/features/portal/invoices.yaml` / `qa/specs/portal/invoices.spec.ts` on `qa/support/incomeInvoicesApi.ts`.

## MUT-609: invite-your-accountant offer as a moment
- Server: `moments/__tests__/invite-accountant.test.ts` (catalog entry; every eligibility condition: 20 entries, owned Business only, a live grant, the 7-day rule, the last-5-days and first-10-days windows, the download window); `__tests__/routes-moments-invite-accountant.test.ts` (through `moments/next` and `moments/events` over the memory store: offered at a period end with the profile in its payload, not with 19 entries, mid-period, a shared profile, the personal profile, first 7 days, after-download window; Not now hidden until the next period, stop ends it and period-status keeps `lastAnswer`, three offers ever, ignored spends one).
- Portal: `moments/__tests__/inviteOffer.test.tsx` (the card and the idle notice, plain title without a period, Arabic and the RTL art, the three answers and their ledger rows with the profile, ✕), `portalMoments.test.ts` (renderable places, never a candidate), `pages/sharing/__tests__/SharingPage.test.tsx` (the quiet row: after stop only, one row, gone once invited, not on a failed read).
- QA (spec written, not run): `portal.accountant-invite.invite-offer`. Not re-recorded, by analysis: `portal.home.moment-slot` (shared body moved to `TipFrame`, markup and classes unchanged; `tipCard.test.tsx` green) is the one to re-record if QA wants the card checked again; `moment-fewer-like-this` and `moment-tips-off` run the same body and the unchanged tip path.

## Receipts by email: Malafat as Business, signature never the receipt (2026-12-06, run: memory store)
- `usage/__tests__/pure.test.ts`: Malafat's `EMAIL_RECEIPTS` cap and hard cap equal Business's; its other meters stay null; `none` and `freelancer` stay null.
- `__tests__/routes-receipt-email.test.ts`: a Malafat-connected profile with no plan adds a sender (201) and the screen shows `available` and cap 200.
- `__tests__/routes-receipt-email-inbound.test.ts`: a verified sender on a Malafat-connected profile (payer's plan lapsed) files the forward, no no-plan notice.
- `email/inbound/__tests__/parse.test.ts`: a 129 KB cid signature beside a real PDF is skipped; the same under a 500-character body is skipped (body becomes the receipt); under a short note it is kept; an image attached as a file beside a long body is kept.
- Not covered: Postgres path for the Malafat plan (the logic is shared code); QA recording (see changelog).

## MUT-1304 — the account email as a sender at intake (2026-12-06, run: memory store)
- `routes-receipt-email-inbound.test.ts`: a forward from the sign-in email files with no sender row beforehand and leaves one `isAccountEmail` VERIFIED row; an unverified email, a person without the door (stage 2, no grant) and an address that is nobody's sign-in email stay unknown with nothing created; another account's verified sender for the address still wins.
- Existing `routes-receipt-email.test.ts` (the screen's account-email cases) still pass through the shared helper.

## MUT-1062 — Books check on the portal (2026-12-06, run: memory store, jsdom, release-qa on the stubbed portal)
- `data/__tests__/booksCheckRules.test.ts`: grouping, row wording per rule, Fix all counts, MUT-1306 (no exact finding), page state, buckets, banner silence.
- `pages/__tests__/BooksCheck.test.tsx`: tab and route (switch off, submitter, 404), report, apply with an Idempotency-Key and Undo, picked candidate, 409 CHANGED and NOT_OPEN, Fix all and a partial Undo, dismiss and Restore, every state, the free-plan teaser, the batch banner, Home's count.
- Server: `apply.test.ts` (Restore at once and through a new check, CHANGED vs NOT_OPEN), `routes-books-check.test.ts` (dismissed and restore over HTTP), `route-security.test.ts`.
- Recorded flows: `portal.books-check.{report,changed-since,teaser,empty,role}`.
## MUT-1074 — shop order emails (2026-12-06)
`email/inbound/__tests__/shop-orders.test.ts`: classifier on real Amazon and eBay mail; Amazon and eBay readers (total, currency, vendor, order number, date, hashed order ref); spoofed domain, missing total, two totals, refund. `routes-receipt-email-inbound.test.ts`: eBay confirmation files once, eBay shipped files nothing, Amazon confirmation files. Fixtures are anonymised real mail. Plan: `.claude/designs/mut-1074-shop-order-emails-tests.md`.

## MUT-1143 / MUT-1144 — original email viewer, receipts address in the welcome and upgrade mails (2026-12-06)
- `email/inbound/__tests__/original-view.test.ts`: an HTML body becomes text (no tag, script, style, link target or remote image survives), a forward keeps the original sender and date, an enclosed message/rfc822 shows its own body, a PDF is drawn (Arabic included).
- `routes-receipt-email-inbound.test.ts` (MUT-1143): the owner gets a signed PDF URL, drawn once and cached; another person 404 and signed-out 401; an uploaded receipt 404; the .eml gone 404; EMAIL_RECEIPTS off 404.
- `email/__tests__/receipts-address-mail.test.ts`: which change calls for which mail (trial, first purchase, applied upgrade; not a plain change, downgrade, reconcile, lapsed status, other tier); sent once with the payer's language and a stable key; nothing while off; both templates in ar/en/he with the address as ltr text and the D3 band with its dark `<picture>` source. Existing template and look tests cover the four band PNGs (RGBA, under 40 KB, transparent corners).
- Flutter `receipts_tab_test.dart` (MUT-1143): one icon on an emailed receipt (tooltip is the words, words not on screen), tap opens the PDF, Back returns; none on an upload; gone message; Arabic.
- QA: `portal.email-receipts.original-email`. Phone flow not recorded (see handoff).
- Not covered: Postgres path of `keptOriginal` (a one-line `findFirst`), a real browser's PDF in the iframe.

## MUT-1080 (2026-12-06)
ForwardScene/ForwardSection, signupDoor emailReceipts, EmailSourceMark, approvalFacts, privacy section test, analytics 2.40.0 pin, terraform outcome_chart run; QA web.landing.just-forward, web.legal.privacy-receipts-by-email.

## MUT-1307 — more shop order emails (2026-12-06)
`email/inbound/__tests__/shop-orders-more.test.ts`: per shop (Decathlon, Microsoft, Apple, Trezor, government payments) classification, vendor, total, currency, order number, email date, dedupe hash, spoofed domain, missing and conflicting totals, a shipping or cancellation fixture that files nothing, refund keeps no amount; unknown shops and shops with no sample read nothing.

## MUT-1211 — the Israeli backup (2026-12-06)
- `server/infrastructure/terraform/tests/israel_backup.tftest.hcl`: off creates nothing; on, the job and its trigger are in `var.region`, Sundays 03:00 Asia/Jerusalem, the image, Cloud SQL, its exact environment (no AWS key), read-only on the stored files, two alerts; preconditions refuse fewer than two recipients and no `alert_email`; the variable refuses an age private key. `region_me_west1.tftest.hcl` now includes the job, its trigger and the invoker binding.
- `server/infrastructure/israel-backup/tests/israel_backup.tftest.hcl` (AWS mocked): off creates nothing; both buckets il-central-1, versioned, Object Lock (quarter compliance 7 years, weekly 35 days), lifecycle 36 days / 7 years, public access blocked; the role's policy is one statement, `s3:PutObject` on the buckets' objects; trust is web identity from `accounts.google.com` for the service account's unique id with the role ARN as audience. CI runs it in the terraform matrix.
- `server/src/scripts/__tests__/israel-backup.test.ts` (fakes for curl, psql, pg_dump, age, aws): every uploaded object age-encrypted to both recipients, the manifest last; pg_dump reads the snapshot the sums used; Google ID token for the role, no access key, il-central-1; quarter dates → quarter bucket and tag; a failed upload, dump or object read exits non-zero with no manifest; the temp dir empty after success and failure and never holding plaintext during uploads; refuses an AWS key and a non-age recipient.
- `server/src/scripts/__tests__/israel-backup-restore-drill.test.ts`: usage without the identity; dry run calls nothing and creates in me-west1; picks the latest finished export across both buckets (or `--date`); decrypted restore streamed into pg_restore; tables and a sample of objects compared with the manifest; a differing table or a missing object fails and still deletes the scratch instance; nothing left in the temp dir; refuses a world-readable identity.
- Not covered: a real run against AWS and Cloud SQL (Basel's §6j steps 6–7; the drill output goes on MUT-1211), the image build.
## Privacy policy hosting place (MUT-1213, 2026-12-06)
- `src/pages/landing/__tests__/PrivacyPolicyPage.test.tsx`: live text names europe-west1 and the 6 December date; staged text (`VITE_PRIVACY_HOSTING=israel`) names me-west1, the weekly AWS il-central-1 copy and the EU receipt AI that keeps nothing, never europe-west1, en and ar.
- `src/content/legal/__tests__/hostingPlace.test.ts`: the live switch is `europe`; only the exact override `israel` stages the text.
- Release-QA `web.legal.privacy-data-location`, passed on the QA web build (15/15 of `legal.spec.ts`).

## MUT-1064 (2026-12-06)
Server `routes-self-service` (booksCheck door true, false, absent), `books_check.tftest.hcl` (off by default, on for testers keeps the website quiet, public sets the switch, public alone does nothing); landing `signupDoor` (fetchDoors, hook), `LandingPage` Books check block (copy en and ar, art twins, order, hidden when off or older server), guide-drafts parse; QA web.landing.books-check (spec written, not yet recorded). Not covered: a real browser's dark-scheme swap beyond the QA spec.

## MUT-1053 / MUT-1054 — Books check on receipt review and in the library (2026-12-06, run: jsdom, targeted)
- `src/hosted/lib/__tests__/booksCheckView.test.ts` (10): `reviewMatchOf` (none, R3 and expense-side rules, R5 exact and suggested with 3 candidates in server order, R5 without candidates, free plan teaser, R1 copy with original and its expense, kept original, R2 unfiled and filed, order of asking) and `libraryFlagOf`.
- `src/hosted/pages/__tests__/ReviewMatch.test.tsx` (16): the question before the form, Yes (keyed apply, no body for the top one), Undo (undo, new check, back to the receipt), pager and arrow keys with `{expenseId}`, No with recall line and Show match, 409 changed → Check again, offline, copy (Delete copy, Dismiss with restore, kept original), pair (`fileWith` on Approve, apply when one is filed), R3 and free plan teaser, library chips.
- `scripts/__tests__/analytics-taxonomy.test.ts`: contract 2.41.0 pinned. `direction.test.ts`: `ReviewMatch.tsx` dir site.
- Release-QA specs (written, not yet recorded; recording is on hold): `portal.books-check.review-match`, `review-flags`, `review-states` in `qa/specs/portal/books-check.spec.ts`.

## MUT-1296 — "We issue invoices in another system" (2026-12-06, ADR-457)
Plan: `.claude/designs/mut-1296-issue-elsewhere-switch-tests.md` (T, L, P ids).
- Server: `store-contract-profiles.ts` (T4–T9, not_business; both stores), `store-memory-profiles.test.ts` (T11 snapshot round trip, a missing field reads off), `store-prisma-profiles.test.ts` (T10 the CHECK), `documents-due.test.ts` (T1, T2), `routes-documents-due.test.ts` (T22–T26, T30), `routes-settle-and-issue.test.ts` (T28), `receivables-settle-batch.test.ts` (T29), `routes-get-started.test.ts` (T31), `routes-bank-statement-confirm.test.ts` (T32), `routes-external-invoices.test.ts` (T27), `routes-profiles.test.ts` (T12, T16–T21), `routes-profile-owners.test.ts` (T13, T14), `routes-member-sync.test.ts` (T15).
- Signed out: `src/hosted/local/__tests__/issuesElsewhere.test.ts` (L1–L4: route, local /v1/me, snapshot at the same version, records file, documents due 404).
- Portal: `issuesElsewhereHooks.test.ts` (P3, P4), `invoicingWorthAsking.test.ts` (P1), `setupHint.test.ts` (P2), `DocumentsDue.test.tsx` (P5–P10 incl. P6 Home's Invoices to review), `IncomeInvoices.test.tsx` (P11), `shell/__tests__/destinations.test.ts` (P12), `pages/invoicing/__tests__/IssuesElsewhereSection.test.tsx` (P13–P16, P19 Arabic RTL), `SignupPath.test.tsx` (P17), `ProfileCreateDrawer.test.tsx` (P18), i18n parity.
- Release-QA (written, `release-qa lint` clean, not recorded): `portal.invoicing.issues-elsewhere-on`, `-no-offer`, `-off`; `portal.invoices.issues-elsewhere-first-tab`; `portal-selfservice.signup-path.signup-issues-elsewhere` (live local API with this migration).
- Not covered: the phone part (not built); `test:db` beyond `store-prisma-profiles` was run against the epic QA DB only.

## MUT-1319 — receipt AI on Anthropic's own API (2026-12-06, ADR-464)
- `server/src/receipts/ai/__tests__/anthropic-claude.test.ts`: the Haiku request (forced tool, thinking off, 600 tokens, image then instructions); the Sonnet 5.5 escalation (`between_tools`, `auto` with one call, no `disabled`); the text-only category pick; refusal / text answer → null, a non-object tool input → `invalid`; SDK errors (401 quoting the key, 429, 529, timeout) → fixed codes with no key, no receipt text, no cause; the SDK client built with the key, 20 s and one retry, the key unreadable on the model (SDK mocked); `toolCallFields` per model id; `receiptAiModelFrom` both ways, off, and the fake winning. No network anywhere.
- `server/src/receipts/ai/__tests__/vertex-claude.test.ts`: unchanged, green over the shared `ClaudeMessagesModel`.
- `server/src/__tests__/config.test.ts` "receipt AI on Anthropic's own API": provider default and enum; no key → refused start with the named message; a malformed key refused without quoting it; with the key no Vertex project or EU rule; vertex unchanged; off and fake need no key.
- Consent: `catalog.test.ts` (`receipt_ai` v2, history [1]), `view.test.ts` (a v1 yes no longer counts; operator rows for v2 and v1), `routes-consents.test.ts` (16 operator rows), `receipt-ai-opt-in.test.ts` and `routes-receipt-ai-read.test.ts` answer v2; `scripts/__tests__/consent-catalog.test.ts` pins catalog 1.3.0.
- Web: `PrivacyPolicyPage.test.tsx` (en/ar: off by default, Anthropic, its regions, no Vertex; Israel wording), `ReceiptAiSwitchRow.test.tsx` and `Receipts.test.tsx` (agreement v2 and its point 1 in en/he).
- Terraform: `receipt_ai.tftest.hcl` (default anthropic, enum, off keeps the empty secret, anthropic wires the secret env and no Vertex, vertex wires Vertex and no key), `region_me_west1.tftest.hcl` (no Vertex location; the key's secret in me-west1).
- Release-QA: `web.legal.privacy-ai-reading`, `web.legal.privacy-data-location`, `portal.receipts.ai-agreement` (version 2).

## MUT-1297 — invoice copies by email (2026-12-06, ADR-458)
- Server: `routes-invoice-copies.test.ts` (switches, lazy address, Personal and accountant refusals, on/off audits, replace idempotent and 429, Recent emails' outcomes); `routes-invoice-copies-inbound.test.ts` (webhook 410, copies off, receipts refused when only copies is on, filing with audits, signed fixtures and a DMARC-reject spoof, body-only and empty mail, Message-ID and bytes duplicates, door closed and the co-owner fallback, flood, cap hold, notice and release, expiry, stuck refile, the sweep's upkeep, two same-number reads in either order); `income-invoices/__tests__/duplicate-number.test.ts`; the copies store contract on both stores (Prisma over `test:db`); config, mail templates (ar/en/he), route-security, writability and the accountant matrix know the routes. Worker: `inbound-mail.test.mjs` (recipient filter, 410 → 550). Terraform: `tests/invoice_copies.tftest.hcl`.
- Portal: `pages/__tests__/InvoiceCopies.test.tsx` (the row on/off/absent, Copy, the drawer's switch, replace with confirm and 429, Recent emails' titles, chips and +N, a row opening its item, read-only inert, the no-attachment label and the email mark, `?copies=1` parsing, chip tones); `IssuesElsewhereSection.test.tsx` (the copies link under the switch); `format.test.tsx` (`formatInstantTime`); analytics taxonomy 2.42.0.
- QA (not recorded; a QA agent runs them): `portal.invoices.copies-row`, `copies-drawer`, `copies-arrive` over `qa/support/incomeInvoicesApi.ts` (`copies: 'on' | 'emailed'`).

## MUT-1321 — Send the unified files to the Tax Authority (2026-12-06)
- Server: `upload-plan.test.ts` (chunk sizes at 0, 1, 32 MiB ±1, 250 MiB ±1, 1 GiB ±1), `client-upload.test.ts` (links, upload, status answers and errors), `transmit.test.ts` (sent, not connected, unauthorized, too large, no requirement, no permission, refused, unavailable; a failed send records nothing; an item with an errorCode is Rejected), `routes-uniform-file-transmissions.test.ts` (7), reviewed route lists in `route-security`, `accountant-route-matrix`, `writability-routes`.
- Portal: `UniformFileSend.test.tsx` (nothing unless connected and owner, send, refresh to Approved, Rejected reason, one sentence per refusal, retry, Hebrew), `UniformFileExport.test.tsx` wrapped for the query client.
- QA: `portal.invoicing.uniform-file-send`, `portal.invoicing.uniform-file-send-refused`.
- Manual, once: a real sandbox send with test user 199999996 (a PDF pair of 1 MB or less), recorded in the changelog.

## MUT-1329 / MUT-1330 — receipt card menu and Download (2026-12-06)
| Layer | Where | What it guards |
|---|---|---|
| Portal pages | `pages/__tests__/Receipts.test.tsx` | Download asks for an attachment URL only when pressed and saves under the filename; a failure toasts and the button is ready again |
| QA (Playwright) | `qa/specs/portal/receipts.spec.ts` `@portal.receipts.menu-whole`, `@portal.receipts.download` | every menu item hit-tests whole (en desktop, ar 375px), thumbnail corners rounded, no sideways scroll; Download saves `invoice-1182.pdf` and the page stays |

## MUT-1335 — receipts library date filters and invoice-date sort (2026-12-06)

| Layer | Where | What it proves |
|---|---|---|
| Unit | `server/src/receipts/__tests__/facts.test.ts` | the invoice date: bill, expense, the date read, none; a deleted link counts as none; a read value that is no day is left out |
| Unit | `server/src/receipts/__tests__/library-cursor.test.ts` | cursors round-trip each sort; another sort's cursor is refused (`CURSOR_SORT_MISMATCH`); a forged sort or day is refused |
| Migration | `server/src/repositories/__tests__/migration-mut1335.test.ts` | additive; triggers on the three tables; backfill through the trigger; the trigger's day pattern equals `ISO_DAY`; the Prisma model matches |
| Store contract (memory + test:db) | `store-contract-receipts.ts` "invoice date filters and sort (MUT-1335)" | ranges (nulls out), `invoiceNone`, combined with upload day and status; `matchingCount` on the first page only; both invoice orders at page sizes 1–5 with no gaps or repeats; the date follows an expense edit, delete, file-onto, approve and a new read; the submitter scope narrows list and count |
| Route | `server/src/__tests__/routes-receipts.test.ts` (MUT-1335) | the query params end to end, `invoiceOn` and `matchingCount` on the wire, 422s naming `cursor`, `invoice`, `invoiceTo`, `from`, bad enums |

Prisma side checked locally against PGlite (`pglite-server`, `pgbouncer=true`): the receipts contract (38) and nine related Prisma store files pass; CI `test:db` is the real check. No release-qa feature: server-only, user-visible flows record under MUT-1334.
## MUT-1327 / MUT-1328 — Receipt delete guard and refile (2026-12-06, ADR-461)
- Server: `routes-receipts-refile.test.ts` (12: move filed → other expense, unfile, file a To-review one, same place no-op, audit, 404 receipt/foreign/deleted expense, 422 not ready, 409 PERIOD_CLOSED source and target, 409 POSTED_BY_BILL source and target; both DELETE routes refuse closed month and bill payment, To-review and open-month deletes still 204). Store contract `refile` (4) in `store-contract-receipts.ts` on both stores (Prisma over `test:db`, not run locally).
- Portal: `ReceiptRefileMenu.test.tsx` (6: pick an expense, filter, Back to To review sends null, closed-month toast, hidden when read-only or without `canRefile`).
- QA: `portal.expenses.receipt-refile`.

## MUT-1332 — server-made receipt thumbnails (2026-12-06)

| Layer | Where | What it proves |
|---|---|---|
| Unit | `server/src/receipts/thumbnails/__tests__/render.test.ts` | PDF page 1 → WebP 480 px; EXIF upright; PNG; HEIC UNSUPPORTED; >25 MB TOO_LARGE; broken PDF/JPEG FAILED; a PDF in the worker; the 10 s limit → FAILED timeout |
| Unit | `thumbnailer.test.ts` | CLEAN only; scan or switch off → nothing; once; final outcomes; written beside the original; a receipt deleted mid-render keeps no WebP; requested + sweep enqueue phase `thumb` |
| Store contract (memory + test:db) | `store-contract-receipts.ts` "thumbnails (MUT-1332)" | backlog order and scope; an outcome recorded once; never on a deleted receipt |
| Route | `routes-receipt-thumbnails.test.ts`, `routes-receipt-reading.test.ts` | scan CLEAN → thumbnail → `hasThumbnail`, `variant=thumbnail` signed inline WebP; failed → 404 THUMBNAIL_UNAVAILABLE; delete removes it; scan/switch off → none; `thumb` task answers off with no thumbnailer |
| Migration | `migration-mut1332.test.ts` | additive, the partial index, after MUT-1335, model matches |
| Portal | `Receipts.test.tsx` | with `hasThumbnail`, PDF and image cards load only the thumbnail variant |
| Image | `server/scripts/thumbnail-smoke.mjs` (Dockerfile) | the musl native renderers draw a PDF and a PNG in the sandbox |
| QA | `qa/specs/portal/receipts.spec.ts` `@portal.receipts.pdf-thumbnail` | the cards in a browser (written; QA runs it) |

## MUT-1314 / MUT-1299 / MUT-1300 — server and QA small fixes (2026-12-06)
- MUT-1314: `routes-documents-due.test.ts` (with "We issue invoices in another system" on, documents due, its count, Issue all and the client statement never call `store.issuing.dueInputs` (spy); the not-for-invoice view still does), `routes-settle-and-issue.test.ts` (settle and issue answers not_due with no due-input read). T22–T26, T28, T30 unchanged and green.
- MUT-1299: no unit test (QA launcher env); `qa/support/selfservice-live.mjs` and `billing-live.mjs` start their API with `?connection_limit=${QA_DB_POOL_SIZE:-5}`.
- MUT-1300: `@portal-selfservice.operator.product-news-approve-send` expects the Levantine name of the month it wrote (`newsMonthNameAr(month)` in `qa/support/selfService.ts`), so it passes whatever month `newsMonth()` draws.

## MUT-1334 — Receipts page date filters, sort and layout by width (2026-12-06)

| Layer | Where | What it proves |
|---|---|---|
| Unit | `src/hosted/lib/__tests__/receiptDatePresets.test.ts` | presets across year edges and a leap February, bi-monthly and yearly VAT, which presets are offered, range labels (Levantine Arabic) |
| Unit | `src/hosted/data/__tests__/receiptFilters.test.ts` | the URL model (junk dropped, inverted range swaps, preset wins, round trip) and its mapping to the server's params, filter kinds, Clear filters |
| Component | `src/hosted/components/__tests__/ReceiptFilters.test.tsx` | chips and their menus (ranges, No date yet only on Invoice date, VAT hidden on a monthly rhythm, remove, custom range), count line plurals (en, ar), the table (one sortable header with `aria-sort`, 24-hour time, vendor, amount, status, header toggles, row opens) |
| Release-QA (portal) | `qa/specs/portal/receipts.spec.ts` | the seven `@portal.receipts.*` flows above; every receipts, email-receipts and books-check flow re-run on the new layout |

## MUT-1336 — receipts library selection zip (2026-12-06)

| Layer | Where | What it proves |
|---|---|---|
| Unit | `server/src/period-pack/__tests__/selection.test.ts` | path slugs (Arabic, Hebrew, slashes, controls, bidi marks, 60 chars), numbering of equal names, zip order, file name by one range or day and count, caps and `skipped` |
| Unit | `period-pack/__tests__/ticket.test.ts` (selection claims) | ids and filter round-trip; neither, both, duplicate or 201 ids, a stray filter key, a period ticket with ids: refused |
| Store contract | `store-contract-receipts.ts` (`ids`) | the list narrows to the ids, READY and live only, of the profile, with the other filters |
| Route | `server/src/__tests__/routes-receipts-zip.test.ts` | ids and filter zips unzipped (entries, bytes, index.csv, file names), a 200-id form post, caps refused before any `storage.read`, 404/422 contract, unscanned left out and listed missing, accountant allowed and a revoked grant 404 at the stream, submitter own-only at mint and stream, mint budget and stream slots shared, PERIOD_DOWNLOADS off, audit row without content |
| Regression | `routes-period-downloads*.test.ts`, `period-downloads-prisma.test.ts` | the period zip and its writer unchanged |

Release-QA specs (portal): `select-zip`, `select-all-matching`, `zip-over-cap` record under MUT-1333.

## MUT-1333 — receipts selection and zip download (2026-12-06)

| Layer | Where | What it proves |
|---|---|---|
| Unit | `src/hosted/data/__tests__/receiptSelection.test.ts` | toggle, ranges both ways, select loaded, all matching and the fallback on unpick, drop, clear |
| Unit | `src/hosted/data/__tests__/receiptZip.test.ts` | the 200 cap, the filter (no sort), 422 mapping (count, size, error), mint and post, modes counted, size stays until the selection changes, Try again, a redirected failure |
| Component | `src/hosted/components/__tests__/ReceiptSelection.test.tsx` | the bar (counts, Select all, All N, over 200, over 500 MB, preparing, failure, Arabic plurals, hidden when closed), the table's and the card's checkboxes (names, Shift, row click picks in selection mode) |
| Release-QA (portal) | `qa/specs/portal/receipts.spec.ts` | `select-zip`, `select-range`, `select-all-matching`, `download-these`, `zip-over-cap`, `select-read-only`, `select-arabic-phone`; the specs save the download and unzip it |

## MUT-365 — prices on the landing and /signup (2026-12-07)

Plan: `.claude/designs/mut-365-site-prices-tests.md`.

| Layer | Where | What it proves |
|---|---|---|
| Server | `server/src/__tests__/plans-public-prices.test.ts` | prices per plan and currency from the catalog, public whether or not on sale, a changed price shows, a missing currency is null, Stripe failure or no Stripe is 200 with nulls, CORS `*`, the ETag covers prices; the launch offer per plan while the coupon runs and plans are on sale, gone after redeem-by, hidden on a coupon read failure |
| Server | `server/src/__tests__/routes-signup-wanted-plan.test.ts` | a chosen plan and period come back on the link's check; none is null; the newest ask wins; Starter, unknown values and extra keys are 422 |
| Unit | `src/lib/pricing/__tests__/plans.test.ts` | savings rounded down (16, 58), time zone → currency, price format (no .00, Latin digits), fetch: good body, errors, a missing price nulls the list, a half launch is dropped |
| Component | `src/pages/landing/__tests__/PricingSection.test.tsx` | Yearly first, struck monthly × 12, offer band and date, first year, Then … a year; Monthly; currency by zone and switch; Starter free with limits; Solo Recommended; VAT once; Choose → /choose-plan, Start free → signup; no buttons while signup is closed; Arabic RTL, Levantine month, Latin digits |
| Page | `src/pages/landing/__tests__/LandingPage.test.tsx` (MUT-365 block) | the section's place; only served amounts in it and no price word elsewhere (the honesty flip); the FAQ's `aPrices`; no section without prices |
| Contract | `scripts/__tests__/analytics-taxonomy.test.ts` | contract 2.44.0 pinned; the three pricing events with landing and portal emitters |
| Release-QA (web) | `qa/specs/web/landing.spec.ts` | `pricing`, `pricing-currency`, `pricing-hidden`, `pricing-choose`; the `signupDoor` fixture answers `/v1/plans` (no prices by default) and stands in for `/choose-plan` |

## MUT-1352 — accountant-given trials, server (2026-12-07)
| Layer | File | Covers |
|---|---|---|
| Unit | `server/src/billing/__tests__/accountant-trial.test.ts` | window edge in Jerusalem (31 Jan 23:59:59 pilot, 1 Feb 00:00 after, 22:30 UTC = after), caps 60/90/30, day 1 at 23:50 local, 23:59:59 end incl. summer time, every refusal |
| Store contract | `server/src/repositories/__tests__/store-contract-billing.ts` | a trial names its giver and needs an expiry; replaceGrant: same giver only, revoked/expired → gone, a refused new grant writes nothing; grantsOfUsers |
| Route | `server/src/__tests__/routes-accountant-trials.test.ts` | set-up: off → TRIALS_OFF, pilot grant + audit, refusals, after-pilot plan grant, replay grants once; desk: trial + policy, lift to 90, window closed, ended; Change length: from day 1, cap, last day ≥ today, 404/409/403, key + replay, off; GET /v1/billing `accountantTrial` |
| Contract | `server/src/__tests__/route-security.test.ts`, `prisma-purge-tables.test.ts` | the new route's surface; the giver column anonymised |
| Job (MUT-1355) | `server/src/__tests__/routes-accountant-trial-mail.test.ts` | windows on Jerusalem days; off → 404; ending mail + push once; ended (Starter); covered skip; pilot trials never; a lengthened trial's old grant never told |
| Portal (MUT-1353) | `src/hosted/pages/client-books/__tests__/DeskTrial.test.tsx`, `deskRules.test.ts`, `format/__tests__/trialDates.test.ts`, `auth/__tests__/claimStep.test.ts`, `data/__tests__/billingView.test.ts` | Add client trial (pilot default, cap, off, TRIALS_OFF retry, after-pilot plan + prices); desk badge and last week; Change length (cap, first day, min, refusal); card step; Billing panel |
| Operator (MUT-1354) | `src/hosted/pages/operator/__tests__/OperatorAccountPage.test.tsx` | the switch's words |
| Release-QA (portal) | `qa/specs/portal/accountant-desk.spec.ts` | `trial-give`, `trial-change` |
| Navigation, two handles (MUT-1389) | `src/hosted/shell/__tests__/profileSwitch.test.ts`, `ProfileSheet.test.tsx`, `youRoutes.test.ts`, `HostedShell.test.tsx`, `src/hosted/pages/you/__tests__/YouPage.test.tsx`, `src/hosted/data/__tests__/profileRules.test.ts` | switch keeps the section, falls back to the list and to home, Firm and submitter rules; the chip (dialog button, Esc returns focus, arrow keys, Tab trap, All profiles); the marks; the redirects; Help lists guides; no Profiles tab |
| Release-QA (portal, MUT-1389) | `qa/specs/portal/shell.spec.ts`, `you.spec.ts` (+ profiles, sharing, invoicing, malafat, payroll, client-messages, malafat-delegation re-pointed) | `shell.profile-chip`, `shell.profiles-redirect`, `you.help-tab` new; the You and profile flows through `openProfileSheet` |

## MUT-1240 — support desk API and data model, server (2026-12-07)
| Layer | File | Covers |
|---|---|---|
| Unit | `server/src/support/__tests__/clock.test.ts` | P1 inside hours, P1 at 16:30, after and before hours, weekend, holiday, DST spring and autumn, a Sun-Thu week, no working time never loops; working minutes; on time / due soon / late |
| Unit | `server/src/support/__tests__/context-pack.test.ts`, `step-up-prefix.test.ts` | allow-list, caps, server-set plan and locale, null kept; the exemption is the prefix only |
| Store contract | `server/src/repositories/__tests__/store-contract-support.ts` (memory + Postgres) | create with first message, signed-out thread, appendMessage + patch, notes filtered, updateThread, listMine and queue keysets and filters, claimView window, settings round-trip, saved replies, staff names |
| Migration | `server/src/repositories/__tests__/migration-mut1240.test.ts` | additive only, category enum = code, cascades, queue indexes |
| Route | `server/src/__tests__/support.test.ts` | switch off/on, person threads (priority, reply-by, idempotency, body cap, foreign profile 404, IDOR 404, context allow-list, security link), public Ask (Turnstile, origin, 429, cap), operator queue and filters, owner must be an operator, account in brief, reply/note, first reply, close needs outcome, reopen, priority, saved replies, settings, support name, step-up both sides, audit, events carry no text |
| Contract | `route-security.test.ts`, `store-guard.test.ts`, `prisma-account-purge-catalog.test.ts` | the new routes' surface; guard levels; the desk's tables known to the purge |
| Root | `src/hosted/local/__tests__/createLocalApp.test.ts` | local mode registers no support route |

## MUT-1244 — AI drafts of support replies, server (2026-12-07)
| Layer | File | Covers |
|---|---|---|
| Unit | `server/src/support/ai/__tests__/draft.test.ts` | the prompt holds the thread without notes, the allowed context lines and the guides, never amounts, names or ids; only given sources returned; pre-check refusal never calls the model; model refusal and empty text carry no text; tag escape; the Claude adapter's one tool call, token use and no_source fallbacks |
| Unit | `refusals.test.ts`, `guides-corpus.test.ts`, `eval-cases.test.ts` | five reasons in ar/en/he and "how do I" let through; generated guides up to date; pick order, Arabic folding, at most 3; eval set 20 + 10, both languages, no must-answer pre-refused |
| Route | `server/src/__tests__/support-drafts.test.ts` | off 404; draft + sources + staff-only system note, person sees nothing; draftUsed on the reply and the events; refusal; 429 a minute; 502 with nothing written or leaked; person 404, unknown thread 404 |
| Config | `server/src/__tests__/config.test.ts` | off by default; on needs the provider's key or project, independent of RECEIPT_AI |
| Eval (manual) | `npm --prefix server run eval:support` | real model: must-refuse 10/10, must-answer ≥ 16/20 before `support_ai_drafts` goes on |

## MUT-1260 — a bookkeeper issues and cancels (2026-12-07)
- `server/src/__tests__/routes-issuing.test.ts`: a BOOKKEEPER member issues, prints the original and cancels a payment request (CX-0001); a SUBMITTER gets 403 on issue and cancel; a bookkeeper gets 403 NOT_OWNER on PUT /v1/issuer and /v1/issuing/numbering; the MUT-662 accountant 403 stays.
- `src/hosted/data/__tests__/issuingAccess.test.ts`: `canIssueOn` for owner, bookkeeper, submitter, no role.
- QA: `portal.firm-roles.bookkeeper-issues-and-cancels`, `.submitter-no-issuing`.

## MUT-1204 (2026-12-07): business-seat vocabulary, landing and leftovers
- `src/pages/landing/__tests__/vocabulary.test.ts`: landing.json (en, ar) has no paid/payment/دفع words outside an allow-list; pins the chapter title and sample row.
- `src/hosted/i18n/__tests__/vocabulary.test.ts`: nine more portal keys pinned in en, ar, he.
- Mail: `Received in {month}` in the server email and monthly-summary tests.

## MUT-672 — thirteen guides promoted (2026-12-07)
- `guides.test.ts`: neutral scenes carried over (six); the contract check counts portal and phone guides. `analytics-taxonomy.test.ts`: 2.47.0 pinned, the guide enum shape. `phone-guides.test.ts`: ten phone guides, new sha pin. `getStarted.test.ts`: expense and claude open their guides, scan and client do not. `howto.test.mjs`: 16 web guides are how-to pages, each prerendered.
- QA: `portal.guides.promoted-guides-open`, `web-built.help.promoted-guide-pages` (passing); phone `ios.guides.sheet` gained a Scan step (to record).

## MUT-1410 - the accountant's door to a client's tax identity (2026-12-08)
- `routes-client-tax-identity.test.ts`: who may (ACTIVE grant; stranger, owner on this door, revoked grant, personal profile 404; API key 401/403; 402 past the free client books, nothing written); the owner's door refuses the accountant; the owner's rules and If-Match with `fieldChanges` by ACCOUNTANT and the owner's `changedByAccountant`; issuer mirroring; `…/id-number` audited as the accountant without the number; `changedByClient` (owner's registration fields only, not the trade name or the accountant's own edit), `seen` per accountant (a colleague still sees it, the desk row agrees), `seen` creating the record at version 1; one owner mail per changing save (field names, never a value, link, unsubscribe), none for a no-op save or an owner's edit, Arabic, mail-off; audit rows; the flag.
- Mail tables: `templates.test.ts` (sample, en/ar subjects, details panel), `templates-he.test.ts`, `mailer.test.ts`; `route-security.test.ts` lists the four routes.
- Not run by the builder: the full server and root suites (Sonnet pass). QA end to end is MUT-1412's `portal.client-details-edit` and `portal.client-changed-by-client`.

## MUT-1407 - client numbers (2026-12-08)
- `numbering.test.ts` (nextFree, categories, defaults, overlap, out of range), `desk.test.ts` (`changedByClient`), `routes-client-records.test.ts` (who may, proposal, taken number and race, If-Match, no renumber on a type change, ranges, desk row fields, owners never see, audit without values, one read per list, flag off), store contract `store-contract-client-records.ts` (memory; Postgres with `MUTABA3A_TEST_DATABASE_URL`), purge catalogue, route security list.

## MUT-1405: night sends (2026-12-08)
- Server: `routes-accountant-messages.test.ts` "a send held for the morning says so" (22:00: `holdUntil` on Check, create and detail, the client's app list at once, no stale retake at +11 min and +2.5 h, delivery at 08:30; 12:00: null); store contract "a send already written is not taken again by the stale rule" (memory and Postgres).
- Portal: `MessagesSend.test.tsx` hold line on Check and Send, and none when null. release-qa: `portal.accountant-messages.send-night-hold`.

## MUT-1433: Arabic vocabulary (2026-12-08)
- `scripts/i18n/glossary-lint.test.mjs`: wrong word in either direction fails; the portal Arabic dictionary passes. Root suites over `src/hosted`, `src/lib`, `src/content`, `src/pages` and server suites over statements, period-pack, expenses, support, email re-run green; guides:check and help-review clean.

## MUT-1456: projects (server), partial behind PROJECTS_V2 (2026-12-08)
- Flag off: `routes-projects-v2.test.ts` "PROJECTS_V2 off: projects act exactly as before"; the rest of the file runs with it on (memory store). Branch `feature/mut-1456-projects-full` holds the Postgres-dependent tests below (Prisma contract, `migration-mut1456.test.ts`).
- `server/src/__tests__/routes-projects-v2.test.ts` (17): no-customer create, the key still needs customer and currency, fees need a customer and a currency, dates, names per customer, the 200 cap, `byCurrency` (two currencies, income null for a cost-only one, old fields kept), entries add/move/undo and refusals, a SUBMITTER's own expenses onto no-customer projects only, delete when empty, archive and bring back, `kind`, Owed/Received on a no-customer project, `PROJECTS_V2` off/on (410 + `projects_v2`).
- `store-contract-projects-v2.ts` on memory and Prisma (test:db): create, names index, cap and bring back, `kind`, `setEntries` (fill customer, moved, undo, all-or-nothing), entry counts and remove.
- `migration-mut1456.test.ts`: the re-run SQL is the migration's verbatim; test:db scenario (window members, kept, left out, matter wins, two groups → shorter window, open-ended window end, deleted group, name clash, re-run unchanged, index). The same scenario was run on PGlite (Postgres 16) while building.
- Local mode: `src/hosted/local/__tests__/migrations-projects-v2.test.ts` (29 → 30: dates and notes; groups stay), format fingerprint.
- QA (portal/phone tickets): `portal.projects.*`, `ios.projects.*`.

- MUT-1432: `emptyGuide/__tests__` (portal flow over a stubbed API, local storage), server `prompts/__tests__/policy.test.ts` (emptyGuide keys), analytics taxonomy 2.50.0; release-qa `portal.help.*` written, to be recorded.

- MUT-1465: `src/hosted/__tests__/noInlineIcons.test.ts` (no new inline `<svg` under src/hosted; baseline only shrinks).
## MUT-1374 — Support mail, P1 alerts and the reply-clock sweep (2026-12-08)
| Layer | File | Covers |
|---|---|---|
| Unit | `server/src/email/__tests__/support-templates.test.ts` | the four templates in ar, en, he: reply-by day (Levantine) and 24-hour time, no promise sentence, team or staff name, no link for a signed-out person, RTL, HTML escaped, alerts with category, priority, time, console link and the incident path |
| Unit | `server/src/email/__tests__/templates.test.ts`, `templates-he.test.ts`, `mailer.test.ts` | every id has a sample, subject and Hebrew copy; no amount or date outside the allowed list |
| Unit | `server/src/support/__tests__/sweep.test.ts` | `nudgeStageOf` across the due-soon and late boundaries (fake clock, weekend), never twice, waiting and closed left alone; `retentionCutoff`; `localClockOf`; push copy |
| Route | `server/src/__tests__/support-mail.test.ts` | acknowledgement (signed in, signed out, no text, 3 an hour); reply mail (text, link, note and close send nothing, first_name); reply push (MUT-1463: one `support_reply` with category index and threadId, no text; none for note, close, signed-out or desk off; a throwing push leaves the reply and mail intact); desk off sends nothing; P1 fan-out to two operators (mail and push, no text), P2 alerts nobody; sweep 401/404/200, idempotent across runs, owner only, late only, waiting thread, reopen nudges again; retention at exactly 24 months and with a longer setting |
| Guard | `server/src/auth/__tests__/store-guard.test.ts` | the four new repository methods are the operator's |
| QA | `portal-selfservice.support.ack-mail`, `.nudge` | live dev API, dev outbox, the job route (written; recorded in the release QA run) |

## MUT-1246 — Support numbers and the Monday mail (2026-12-08)
- `support/__tests__/metrics.test.ts`: channel and category counts, top ten, within-promise share (boundary minute, unanswered overdue, not-yet-due), P1 median in working minutes (weekend skipped, even count, DST Sunday), outcome mix, customer-month weights across months, cost per customer and the hourly setting, week bounds in the desk zone, the DST week's instants.
- `__tests__/support-metrics.test.ts` (memory store): the endpoint's numbers over seeded threads with no text in the body, default range, hourly cost edited through settings, 422/404/401; the job (401, 404 off, one mail per operator and week, next week sends again, operator's locale), mail rows.
- `__tests__/support.test.ts` › supportUnread (MUT-1464): absent and zero repository calls while off; false with no threads; true after a staff reply; false only after `seen` on every unread thread; exactly one `hasUnreadReply` per /v1/me; a staff note and another person's reply never count.
- `email/__tests__/support-templates.test.ts` and the template suites: `support-weekly` in ar, en, he (dashes, minutes, RTL, no link, Levantine month).
- Store contract `metricRows` (memory and Postgres).
- QA: `portal-selfservice.support.weekly-mail` (spec passes lint; not recorded).

## MUT-1242 — Reply by email (2026-12-08)
- `support/__tests__/reply-parser.test.ts`: Gmail, Outlook, Apple Mail quote and signature cuts in ar, en and he; wrapped headers; history-only mail; length cap.
- `support/__tests__/inbound-address.test.ts`: address recognition, token shape and hash.
- `__tests__/support-inbound.test.ts` (webhook + inline task, memory store): Reply-To token and rotation, token match, sender mismatch (flagged, original untouched), stale token, known and unknown sender at `support@` with acknowledgement, attachment line, duplicate Message-ID, auto-replies and bounces, rate limit, history-only drop, dark (410) and `dev-inbound`.
- `inbound-mail.test.mjs`: the Worker accepts `support@` and `reply+<32 hex>@`.
- QA: `portal-selfservice.support.reply-by-email` (spec passes lint; not recorded).
## MUT-1456: projects (server), partial behind PROJECTS_V2 (2026-12-08)
- Flag off: `routes-projects-v2.test.ts` "PROJECTS_V2 off: projects act exactly as before"; the rest of the file runs with it on (memory store). Branch `feature/mut-1456-projects-full` holds the Postgres-dependent tests below (Prisma contract, `migration-mut1456.test.ts`).
- `server/src/__tests__/routes-projects-v2.test.ts` (17): no-customer create, the key still needs customer and currency, fees need a customer and a currency, dates, names per customer, the 200 cap, `byCurrency` (two currencies, income null for a cost-only one, old fields kept), entries add/move/undo and refusals, a SUBMITTER's own expenses onto no-customer projects only, delete when empty, archive and bring back, `kind`, Owed/Received on a no-customer project, `PROJECTS_V2` off/on (410 + `projects_v2`).
- `store-contract-projects-v2.ts` on memory and Prisma (test:db): create, names index, cap and bring back, `kind`, `setEntries` (fill customer, moved, undo, all-or-nothing), entry counts and remove.
- `migration-mut1456.test.ts`: the re-run SQL is the migration's verbatim; test:db scenario (window members, kept, left out, matter wins, two groups → shorter window, open-ended window end, deleted group, name clash, re-run unchanged, index). The same scenario was run on PGlite (Postgres 16) while building.
- Local mode: `src/hosted/local/__tests__/migrations-projects-v2.test.ts` (29 → 30: dates and notes; groups stay), format fingerprint.
- QA (portal/phone tickets): `portal.projects.*`, `ios.projects.*`.

## MUT-1386 — Operator › Messages, Draft a reply (portal) (2026-12-08)
- Portal (harness): `OperatorSupportPage.test.tsx` › Draft a reply: the draft fills the box (Note → Reply), sources listed, nothing sent; Send carries `draftUsed: true`; a draft goes under typed text; a refusal shows its reason and leaves the box empty; 429 says one a minute, 404 hides the button.
- QA: `portal-selfservice.support.ai-draft` (draft route answered in the page; reply and the person's view live).

## MUT-1385 — Operator › Messages, the console desk (portal) (2026-12-08)
- Unit: `src/hosted/operator/__tests__/supportClock.test.ts` (left rounds down, late rounds up, days as hours), `supportSettings.test.ts` (clock ↔ minutes, invalid times, holidays parsing).
- Portal (harness): `src/hosted/pages/operator/__tests__/OperatorSupportPage.test.tsx`: tab count; queue order, states in words, owner; filters and Closed in the request and the address; empty and error; deep link and close; messages with the note apart, context pack, account in brief; removed context and a signed-out ask; incident link; reply body and kind; note, failure keeps the text, retry; saved reply inserted in the thread's language with no request; take/unassign bodies; priority; close needs an outcome, reopen; settings PUT keeps time zone and retention; saved replies add (only filled languages) and remove.
- Not covered by a harness test: Operator › Your settings' name on replies (covered by the route's server tests; no QA flow).
- QA: `portal-selfservice.support.{operator-reply, operator-close-outcome, due-soon-flag, p1-security-link}`.

## MUT-1384 — Ask for help, Your questions, the thread (portal) (2026-12-08)
- Unit: `src/hosted/support/__tests__/contextPack.test.ts` (route pattern, screen, ring), `when.test.ts` (reply-by today/tomorrow/weekday/date in Asia/Jerusalem, 24-hour, Levantine months; list dates), `draft.test.ts` (blocked storage), `saveFailure.test.ts`; `observability/__tests__/errorReporting.test.ts` (`lastReportedEventId` only while the SDK runs); `scripts/__tests__/analytics-taxonomy.test.ts` (2.48.0).
- Portal (harness): `src/hosted/support/__tests__/support.portal.test.tsx` (desk off, You › Help, Ask flow and context, Remove/Undo, draft, offline/5xx/429 with the same key, error door, thread + seen + staff name + composer + Ask again + 404, `/support/<id>`, reply dot from /v1/me, Arabic).
- Left for the Sonnet pass: the full suite; a harness test of the expense/income save-failure banner; the signed-out drawer (needs the server's `support` door).
- QA: `portal.support.{ask-from-help, ask-from-error, ask-from-guide, remove-context, see-reply, reply-and-reopen, mail-link, signed-out (manual until the door), desk-off, rtl}`.

## MUT-1467 — `support` on /v1/self-service (2026-12-08)
- `server/src/__tests__/routes-self-service.test.ts`: `support` true with the desk on, false with it off and when absent; existing door bodies carry `support: false`.
- `src/hosted/support/__tests__/useSignedOutSupport.test.tsx`: signed-out Ask shown on `support: true`; hidden on false, absent, unreachable, and while disabled.
- QA: `portal.support.signed-out` (manual, covers the entry points).

- MUT-1423: `Bills.test.tsx` (Bills on a non-firm business profile, the four methods, receipt slot: filed / later / wrong type, Supplier and Date filters in the URL, `bill_receipt_*` and `expense_view_opened.filter`), `data/__tests__/billRules.test.ts`, `data/__tests__/supplierDateFilter.test.ts`. QA: `portal.bills.business-profile|pay-card-add-receipt|pay-later`, `portal.expenses.filters-supplier-date`.

## MUT-1018 — server PostHog sink for receipt_ai_read (2026-12-08)
- `server/src/observability/__tests__/posthog-gate.test.ts`: production sends, other environments do not, `false` forces off, `true` forces on, no key is off.
- `server/src/receipts/ai/__tests__/posthog-events.test.ts`: EU endpoint and properties with `environment`, only the allowed properties (no receipt text), a failure never throws.
- MUT-1420: `pages/__tests__/PaidHow.test.tsx` (asked on business/firm, not personal; the four answers and Not paid yet; tap clears; Later saves none; make-bill with the due date; refusal words; `expense_paid_answered`), `components/__tests__/ProfileBillTermDays.test.tsx` (the setting, range, `bill_term_days_changed`), `data/__tests__/paidHow.test.ts`. QA: `portal.expenses.paid-how-review|not-paid-bill|paid-later`, `portal.profiles.bill-due-days`.

- MUT-1473: `pages/__tests__/PaymentAccounts.test.tsx` (default card on the line and in the save, none after Cash, add inline, refused name and digits, duplicate, change with `payment_account_picked`, submitter without Add/Edit, income Into), `pages/__tests__/Statements.test.tsx` (suggestion Add, Which card?), `data/__tests__/paymentAccountRules.test.ts`. QA: `portal.accounts.*`.

- MUT-1482: `records-file/__tests__/{codec,export}.test.ts`, `repositories/__tests__/store-records-export-parity.test.ts` (paymentAccounts, memory = Postgres), `hosted/local/__tests__/recordsFile.test.ts` (older file restores, format 31 without the map refused), `hosted-export-parity.test.ts` (Download and Restore round-trip accounts).
- MUT-1484: `store-records-export-parity.test.ts` (expense with `paidWith` CARD and an account, payment into a BANK account, memory = Postgres), `hosted-export-parity.test.ts` (`paidWith` survives Download and Restore), `prisma-records-export-columns.test.ts`.
- MUT-1487: `data/__tests__/needsReceiptCounts.test.ts`, `pages/expenses/__tests__/expensesViews.test.ts` (chip text), `pages/__tests__/Statements.test.tsx` (Needs receipt per currency: Home, tab badge, one currency).

## MUT-1510 / MUT-1511 — support desk security fixes (2026-12-08)
- `server/src/email/inbound/__tests__/attribute.test.ts`: `verifiedFrom` passes signed aligned mail (a receipts sender or not), refuses every forged fixture, two Froms and mail with no Cloudflare verdict.
- `server/src/__tests__/support-inbound.test.ts`: forged account From → flagged thread, no account, no summary, no ack, not in the victim's list; no Cloudflare verdict → flagged; forged reply+ with the right token → new flagged thread, original untouched; unverified ceiling; verified sender 10 mails/hour; 5 threads/hour by mail; mail and app share the account cap. Test mail carries Cloudflare's Authentication-Results and a stub DMARC resolver.
- `server/src/__tests__/support-mail.test.ts`: 429 + Retry-After at the 6th thread an hour and the 21st a day; per person; P1 alerts once an hour per requester (all threads still P1), another requester still alerts; desk-wide ack ceiling; sweep never purges under 6 months.
- `server/src/__tests__/support.test.ts`: retention 5 → 422, 6 → 200; retention change after the step-up window → 403 RECENT_SIGN_IN_REQUIRED, other settings 200, after step-up 200 and audited from/to; no-profile thread reads and replies audited on the operator's profile; saved replies, settings, name audited without text.
- `server/src/repositories/__tests__/store-contract-support.ts`: account purge deletes own threads and threads asked from the address in any case, keeps other people's (memory and Postgres).
- `src/hosted/pages/operator/__tests__/OperatorSupportPage.test.tsx`: «Sender not verified» on a flagged queue row, none on a verified one.
- MUT-1409: `hosted/data/__tests__/taxIdentityRules.test.ts` (setup answer, track rule, check digit, patch, refusals, Home prompt rule), `hosted/components/__tests__/BusinessType.test.tsx` (type and track at setup, Later, Business details: masked ID and Show, accountant's label and `seen`, conflict), `moments/__tests__/portalMoments.test.ts` (`ask.business_type`), server `books-check/__tests__/r9-tax-identity.test.ts`; QA `qa/features/portal/profiles.yaml` (six features, written not run).
- MUT-1209 / MUT-1220: `server/src/prompts/__tests__/feature-catalog.test.ts` (each trigger, legacy never), `moments/__tests__/{ladder,catalog,goals}.test.ts`, `routes-moments-mut1209.test.ts`; catalog 1.7.0 and contract 2.58.0 pinned in `scripts/__tests__/`.
- MUT-1402 needs-receipt paging: `routes-bills-business.test.ts` (+counts), the expenses store contract (`needsReceiptCounts`, Postgres too), `needsReceiptPages.test.ts`, `needsReceiptCounts.test.ts`, `Statements.test.tsx` (101 over two pages).
- MUT-1408: `lib/text/__tests__/searchFold.test.ts` (shared vectors), `pages/client-books/__tests__/{clientSearch,DeskSearch}.test`, `MessagesSend.test.tsx` (Who search), server `routes-clients-id-lookup.test.ts`; QA four features written, not run.
- MUT-1578: `lib/banking/__tests__/legacyBankText.test.ts`, `hosted/data/__tests__/transferRules.test.ts`, `components/__tests__/{InfoToggleHint,TransferGroup,ProfileCreateTransfer}.test.tsx`, `pages/auth/__tests__/SignupTransfer.test.tsx` (step, validation, one create, Later, failure, skip); contract 2.65.0 pinned; QA ten features written, not run (accountant-reads not written).

## Issue with transfer details and a printed due date (MUT-1607, ADR-488, 2026-12-09)
- `server/src/__tests__/routes-issuing-transfer.test.ts`: omitted/null/id/iban, typed details for another account (never saved, tail match, required, refused for the printed one), card/archived/unknown account, receipt and other types refuse `transfer`, flag off (due date still prints), preview and preview/pdf, immutability after the printed account moves, no number in logs, the due suggestion order.
- `server/src/issuing/pdf/__tests__/gate.test.ts`: the due date and transfer block in he/ar/en across the three styles, missing parts left out, no block without an account, receipt never prints one, one page keeps the block whole.
- `server/src/__tests__/routes-issuing-setup.test.ts`: `bankDetails` is no longer copied onto a document.
- Not covered: the Postgres store (`test:db`, needs the database; `dueHistory` and the `dueDate` insert are exercised through the memory store only).
- MUT-1620: `server/src/__tests__/routes-issuing-transfer.test.ts` (typed-only by code and by name, written nowhere, refusals, bank conflict with an id, flag off, receipt, log capture).
- MUT-1580: `components/__tests__/IssueTransfer.test.tsx` (printed line and preview transfer, No hides it, remove, strict number and tail error, print-next order and event, add with no account, due suggestion), `InvoicingSteps.test.tsx` (defaults without terms and bank, stored values kept); contract 2.67.0 pinned; ten QA features written, not run.


## MUT-732 (2026-12-07): published privacy policy and terms 2026-12-07
- **`scripts/__tests__/legal-terms.test.ts`**: frozen row for 2026-12-07; `CURRENT_TERMS` matches it; no `[TODO` in any published terms file or `landing.json`; no 2026-11-25 draft copies left in `docs/legal/drafts/`.
- **`PrivacyPolicyPage.test.tsx`** (MUT-732 block): Barmajiyat Ltd responsible and owner of the account database, no Narabnd, no `[TODO`; pilot recordings 90 days in Google Cloud in Israel; "Information stored outside Israel" names europe-west1 and the own-risk AI line live, me-west1 once `VITE_PRIVACY_HOSTING=israel` (ar).
- **`TermsPage.test.tsx`**: latest is 2026-12-07; Israeli law and Jerusalem courts (en, ar).
- **QA `web.legal.*`**: reads 2026-12-07 as the latest version; the manifest lists three versions.

## MUT-1627 (2026-12-10): code steps kept for ten minutes after leaving
- **`session/__tests__/keptStep.test.ts`**: ten-minute window, counted from the last keep; own window closes it; drop; malformed or foreign values; blocked storage fails soft.
- **`SignInCode.test.tsx`** (MUT-1627 block): a reload comes back on the code step with no second ask and signs in; nothing typed is stored; gone at ten minutes; a hidden page restarts the window; Use my password instead forgets it.
- **`SignInTwoFactor.test.tsx`**: the second step resumes and finishes with the same challenge; a lapsed challenge is not resumed; Back to sign in forgets it.
- **`TwoFactorDrawer.test.tsx`**: a change resumes after a reload with no second challenge; Cancel forgets it. **`enrolmentResume.test.ts`**: ten minutes.
- **Phone:** `code_step_store_test.dart`, `sign_in_email_code_test.dart` (resume, ten minutes, Use my password instead), `two_factor_screen_test.dart` (change survives a rebuild with no second challenge), `two_factor_enrolment_store_test.dart` (ten minutes).
- **QA (to record at the sprint's QA):** `portal-selfservice.signin.email-code-resume`, `portal-selfservice.two-factor.change-resume`, `portal-selfservice.two-factor.sign-in-resume`.

- MUT-1416: `server/src/__tests__/routes-tax-identity-activity.test.ts` (default Services, owner and accountant writes, absent keeps, 422 on a bad value, setup records no activity change, flag off 404, document set pinned per business type, issuer untouched), the tax-identity store contract (`activity`), `period-pack/__tests__/report-activity.test.ts`, `hosted/components/__tests__/BusinessType.test.tsx` (Line of business select, PUT body, analytics), `taxIdentityRules.test.ts`; QA `portal.profiles.business-details-activity`.
- MUT-1414: `server/src/__tests__/routes-income-both-orders.test.ts` (both orders, no double count, one numbering sequence, Card receipt), `IncomeCaptureDrawer.test.tsx` (method row Cash, Card, Bank transfer; Card sent as CARD; income_recorded.method), `incomeForm.test.ts` (`incomeMethodsFor`); QA `portal.income.issue-document-first`, `record-then-issue`, `received-card`.

## Help drawer (MUT-1243)
`src/content/guides/__tests__/{topics,guideSchema}.test.ts` (features, search folding, reviewedAt), `src/hosted/help/__tests__/HelpDrawer.test.tsx` (page head, guide round trip, Ask door, gap once, search), `scripts/__tests__/phone-guides.test.ts` (format 2, sha), server `context-pack.test.ts` (feature). QA specs `portal.help.*` written, not recorded.

## Issued documents: one status model (MUT-1641)
- Pure: `server/src/issuing/__tests__/{document-states,document-events,delivery}.test.ts` (filters, counts, log order, send count).
- Stores: `store-contract-issued-states.ts` (memory and Prisma: every state × notSent × two todays, paging, counts = list totals, the log); `store-prisma-issued-states.test.ts` (`test:db`: view vs `deriveStates` on every fixture; 5,000 documents under 300 ms, no seq scan on copies, the paging index).
- Routes: `routes-issuing-states.test.ts` (filters, counts, Asia/Jerusalem midnight, sending off, the log, accountant redaction, 429 `retryAt`, replay and missing consent, the SEND-writer source scan); existing `routes-issuing-send`/`-sms`/`-pdf` unchanged; `route-security.test.ts` lists the two routes.
- QA: no screen; recorded by MUT-1594, MUT-1595, MUT-1598.

## Profile settings page (MUT-1657)
- Pure: `src/hosted/pages/profile/__tests__/profileSections.test.ts` (role matrix: business owner, Personal, bookkeeper, submitter, Malafat firm, switches off, signed out, lapsed).
- Updated for the moved addresses: Sharing, Employees, Invoicing, ProfileEditForm, ProfileOwnersSection, Business details suites; `analytics-taxonomy` pins 2.90.0; `destinations.routes` lists `profiles`; server `routes-accountant-accepted-mail`.
- QA: `portal.profile.*` (7) written, not recorded.

## Document-first money pages, server (MUT-1651, ADR-497)
- `server/src/repositories/__tests__/store-contract-document-first.ts` (run by `store-memory-document-first.test.ts` and `store-prisma-document-first.test.ts`): Needs receipt has no start date and skips personal profiles, the month waive marks one month's rows and bumps versions, unwaive clears only marked live rows of the profile, the bucket sums per currency with the category order and range filter.
- `server/src/__tests__/routes-document-first.test.ts` (waive-month, unwaive, bucket, validation, PROFILE_MISMATCH, submitter and accountant 403, desk aggregates), `routes-income-without-document.test.ts` (income bucket, paging, attach clears, To attach), `routes-documents-due.test.ts` (T22 and MUT-1314 now ATTACH), `routes-bills-business.test.ts` and `routes-bank-statement-confirm.test.ts` (no start date).
- `server/src/auth/__tests__/accountant-store-guard.test.ts` (no row without a receipt reaches an accountant), `accountant-route-matrix.test.ts`, `server/src/books-check/__tests__/engine.test.ts` (R4 reads `needsReceiptIds`), `scripts/__tests__/analytics-taxonomy.test.ts` (2.86.0 events, sha pin).
- Not covered: a closed-month waive (it takes the single mark's guard: none), Postgres `FOR UPDATE` contention.

## Issued-document retention by tax year (MUT-1450, ADR-498)
- `server/src/issuing/__tests__/retention.test.ts`: retainedUntil and sweepCutoff agree on every day for 9 years; 2026-01-05 and 2026-12-31 both due 2034-01-01; UTC cutoff never early in Israel.
- `server/src/accounts/__tests__/issuing-retention-sweep.test.ts`: both documents of one year survive the account purge and the sweep through 2033-12-31, then go on 2034-01-01. `store-contract-issuing-retention.ts`, `routes-issuing-retention.test.ts`: the cancelled-request path and the version-2 archive notice.
## Documents list: search, sort, month (MUT-1635)
- `server/src/issuing/__tests__/list-filter.test.ts`: amount parsing (separators, Arabic-Indic digits, refusals), name / number / amount matching, both sorts, cursor round trip.
- `store-contract-issued-states.ts` (memory and Prisma): search by name, number (stored and PR-0007), gross and outstanding amount, with state filters; counts equal the list for each chip with a search; every sort paged at limits 3, 7 and 50 equals the pure ordering.
- `routes-issuing-states.test.ts`: `q` (Arabic-Indic digits, validation 422), each sort paged, another sort's cursor refused, month with search and counts.
## Document-first money pages, portal (MUT-1652, epic MUT-1650)
- `src/hosted/data/__tests__/documentFirst.test.ts`: business vs personal (D5), the bucket's count and hidden-when-empty (D7), the drawer's currency pick and named category rows from the server's shares (D8), `?withoutReceipt=1` / `?withoutDocument=1` parsing.
- `src/hosted/components/__tests__/BucketRow.test.tsx` (one total per currency, never a sum; dashed thumbnail and chevron; ar). `src/hosted/pages/client-books/__tests__/ClientWithoutReceipt.test.tsx` (desk totals, %, Needs receipt count, no rows; hidden when empty).
- `src/hosted/pages/__tests__/ExpensesList.test.tsx` (business lists with `receipt=with` and the row comes last; personal plain; the drawer from the URL with currency tabs and %, Needs a receipt unwaives; empty hides). `Statements.test.tsx` (No receipt for this month + Undo; none read only). `DocumentsDue.test.tsx` (To attach: Attach invoice, ways on the list and the empty state; the No document chip and Needs a document). `incomeViews.test.ts` (To attach chip).
- `server/src/__tests__/routes-document-first.test.ts` D1: `GET /v1/expenses?receipt=with` (only receipted rows; 422 on another value).
- Not covered: the Without document drawer's Attach invoice and Needs a document in a page test (the routes have their own server tests); the 500-id chunking of a big month's Undo.

## Bulk send (MUT-1636 part 1)
- `routes-issuing-states.test.ts`: dry run (toSend, each skip reason, alreadySent, nothing written); send, skip, replay with the same key, send again with a new one; the hourly allowance cutting a batch (dry run `rateLimited`, `RATE_LIMITED` skips, `retryAt`); filter over 50 is 422 TOO_MANY, more than 50 ids refused, key required unless dry, flag off is 404.

## Issued documents zip (MUT-1636 part 2)
- `routes-issued-zip.test.ts`: kept original byte for byte, else a signed copy (העתק) and nothing written; names "{type} {number}.pdf" in the chosen language, by ids and by filter; unknown id 404, nothing matching 422, over 200 ids 422, filter over 200 is 422 TOO_MANY with the count.

## Documents list chips (MUT-1594)
- `src/hosted/pages/views/__tests__/IssuedDocumentsList.test.tsx`: chips and counts, row state and delivery, Not sent only with sending, URL and counts' filters, Show more, empty, no match, error.

## Documents list search, sort, month (MUT-1596)
- `IssuedDocumentsList.test.tsx` (search with the URL and counts, header and menu sort, month and Clear filters) and `data/__tests__/documentsListSearch.test.ts`.

## Documents panel (MUT-1593)
- `IssuedDocumentsList.test.tsx`: opens in a panel with `doc` in the URL, Next moves, Back closes with the filters kept, a pasted `doc` link, the deep-link page's back link returns to the last list URL.
## Chip door and gear (MUT-1658)
- `ProfileSheet.test.tsx`: order (profiles, open profile settings, New), no This profile or Manage profiles, door and gear open the page with `entry` and heading focus, no gear on the open row, `?manageProfiles` opens the sheet.
- `ProfilePageDetails.test.tsx`: the former drawer's edit and type-change suites on the page (MG3-MG7, TC1-TC7), the synced firm, a profile that is not the person's.
- `AccountantMessages.test.tsx`: the row after Notifications in Settings.
- Not run: the 15 skipped ProfilesManageDrawer tests are gone with it; recorded QA for `portal.profile.chip-*` and `settings-person-only` waits for QA.

## Reports in More (MUT-1661)
- `specialItems.test.ts` (Reports first for every role, submitter = Reports only), `SpecialCorner.test.tsx` (row order, Reports opens the Glance with `back`, lit there, second press returns, arrow keys), `HostedShell.test.tsx` and `destinations.test.tsx` (reading order without a Reports corner, lit row), `firmRoles.test.tsx`, `Reports.test.tsx`.
- Not run: recorded QA of `portal.shell.reports-in-more`.


## Documents bulk send and zip (MUT-1595)
- `IssuedBulkSend.test.tsx`: the confirmation (skip line, already-sent line, "Send 2, skip 1"), the dry run without a key and the real send with one, the result and Show them with the reason per row, Download only without `document_send`, the zip ticket by ids and by the filter, over 200 turns Download off; the helpers (reason counts, retryable, analytics props, buckets).
## MUT-1245 — Calls from a support thread (2026-12-10)
- `server/src/__tests__/support-calls.test.ts`: link and number validation, the quarter, suggested Tuesday/Thursday times; offer (callback, online, on-site as a staff note the person never sees), pick (booking, owner alert without the number, refusals, passed time, someone else's thread 404), booked (online only), the 30-minute reminder once, outcome note and 409 on a second outcome, allowance as data (409 `CALL_NOT_IN_PLAN` with a plain reply, Exception, a cancelled call stops counting, settings round trip), events carry no phone or link.
- Existing suites updated: `support.test.ts`, `support-mail.test.ts` (sweep summary `callReminders`), `route-security.test.ts` (the four routes), the store contract (settings `callAllowance`), mail template tests.
- `src/hosted/support/__tests__/support.call.portal.test.tsx` (pick posts time and number, refusals, online button, booked line); `OperatorSupportPage.test.tsx` › calls (allowance line, suggested times, refusal and plain reply, Exception, on-site quote, booked and outcome, settings); `callsNotPromised.test.ts` (AC 5).
- QA: `portal-selfservice.support.call-offer`, `.call-allowance` (manual, specs owed).
## Expense row thumbnails and Bill chip (MUT-1664)
- `store-contract-expenses.ts` (memory and Prisma): `firstReadyByExpenseIds` picks proof of payment over unread over bill, drops deleted receipts, is scoped to the profile, empty input.
- `routes-document-first.test.ts`: list rows carry `firstReceipt`, null without a receipt. `BillChip.test.tsx`: label in ar/en/he, nothing for other kinds.
- Not run: recorded QA; Prisma contract run against Postgres (CI `test:db`).



## Books check period (MUT-1654)
- `books-check/__tests__/window.test.ts`: window starts (month, 3, 12), year edge, first-day inclusion, undated findings in every window, unknown stored value.
- `routes-books-check.test.ts` (MUT-1654): default M3, MONTH and M12 filter every finding by its own day and the counts follow, `PATCH /v1/me/books-check-window` is remembered and an explicit M3 (Home) never moves, counts-only plan gets the window's counts and no finding, 422 for an unknown window.
- `BooksCheck.test.tsx` (picker): remembered period shown, one PATCH on change, report asked again; counts ask for `window=M3`.
- Not run: recorded QA of `portal.books-check.window` (entry and spec `portal.books-check.window` written, not run: builder sprint, recording left to QA); the Postgres store contract (no `booksCheckWindow` case beyond the memory store).
- MUT-1365 (portal R8 and Also in): `BooksCheckR8.test.tsx` (group, pair card, keepIn-driven buttons, one-owner, Keep in both sides with body and events, Undo, Both are right, CHANGED and NOT_OPEN rows, free plan count), `ReviewAlsoIn.test.tsx` (chip, Open vs Confirm, drawer notice and events, Keep here, Remove), `booksCheckRules.test.ts` (R8 pair row, group order). QA: `books-check.r8-pair`, `books-check.r8-both-right`, `review.also-in-profile`. Not run: recorded QA.


## Issued documents direction B (MUT-1614)
| Area | File | Covers |
|---|---|---|
| Look gate | `server/src/issuing/pdf/__tests__/look.test.ts` | 3 styles × he/ar/en, signed and unsigned: one page, no `.notdef`, every word, RTL order, only palette colours; snapshot accent (wine) and BLUE → blue; no logo / logo only / long names and lines; 40 lines: header repeats, closing on the last page, "continued" on 2+; draft and signed marks; payment request notice, cheque receipt, credit note; en dash and Arabic comma positions; contrast ≥ 4.5 for all six accents; flag off prints the first look |
| Colour reader | `server/src/issuing/pdf/__tests__/pdf-inspection.ts` | reads `rg/RG/scn/SCN/sc/SC`, so the MUT-640 ink check in `gate.test.ts` now actually reads colours |
| Visual gate | `server/src/issuing/pdf/__tests__/visual.test.ts` | 17 PNG baselines in `__visual__/` (UPDATE_VISUAL=1 to change), structure, greyscale |
| QA | flow `portal.invoicing.document-look` | spec in `qa/specs/portal/invoicing.spec.ts` (MUT-1616) |
| MUT-1615 | `server/src/__tests__/routes-issuing-letterhead-preview.test.ts` | 404 off, draft sample without a number, unsaved choices, stamp current vs none, neutral sample, 422 |
| MUT-1615 | `src/hosted/pages/invoicing/__tests__/LetterheadDesign.test.tsx`, `InvoicingSteps.test.tsx`, `PdfPages.test.tsx` | debounce, sample switch, phone full screen, retry; style/colour/hand line/images/analytics; defaults carry accent, signLine, signerName; PdfPages thumbnail and signal |
| QA | flow `portal.invoicing.letterhead-style` | spec in `qa/specs/portal/invoicing.spec.ts` |


- MUT-1365 (portal R8 and Also in): `BooksCheckR8.test.tsx` (group, pair card, keepIn-driven buttons, one-owner, Keep in both sides with body and events, Undo, Both are right, CHANGED and NOT_OPEN rows, free plan count), `ReviewAlsoIn.test.tsx` (chip, Open vs Confirm, drawer notice and events, Keep here, Remove), `booksCheckRules.test.ts` (R8 pair row, group order). QA: `books-check.r8-pair`, `books-check.r8-both-right`, `review.also-in-profile`. Not run: recorded QA.

## Pilot recap sheet (MUT-1697 M1)
- `pilotEnd.test.ts` (`pilotRecapSheetOf`: stages, PILOT_END off, empty recap, no pilot, co-owner), `pilotRecapSheet.test.tsx` (candidate named, title and figures, Later/Choose a plan/Esc answers, co-owner Done, not chosen, PILOT_END off), `portalMoments.test.ts` facts.
- QA: `portal.pilot.recap-moment` (spec written, not run: the machine was AMBER, recording left to QA).

## MCP suggest_profiles and how_to (MUT-1390, MUT-1157)
- `profile-suggestion.test.ts` (single profile, mixed, unknown, Arabic and Hebrew spellings as typed, currencies), `mcp-suggest-profiles.test.ts` (scope, writable filter, co-owner own filings only, cap of 50, rate limit, telemetry), `help.test.ts` (published only, locale fallback, empty result), `mcp-help-tools.test.ts` (tool, scope, rate limit), `store-contract-expenses.ts` (`vendorFilingsBy`).
- QA: `portal-selfservice.mcp.suggest-profiles`, `portal-selfservice.mcp.how-to`.

## Statements archive API (MUT-1495, ADR-510)
- `routes-bank-statement-archive.test.ts` (file kept after Confirm, sweep skips confirmed and deletes unconfirmed, 7-day expiry and Undo, same upload reopens a confirmed read, list summary fields, file link 300 s and profile scoping, FILE_GONE, thumbnail drawn once and removed with the file, THUMBNAIL_UNAVAILABLE, nothing sensitive in logs, DELETE keeps entries), `summary.test.ts` (period, currency, signed total, mixed currency, empty). `routes-bank-statement-confirm.test.ts` now expects the file kept.
- Not run here: the Prisma store against Postgres (`test:db`); the migration SQL was run by hand on a scratch database.
- QA: the table and grid flow is added with MUT-1496's build.
## MUT-1697 M2 / MUT-1699 M3 (2026-12-11)
- `moments/__tests__/pilotStarterSheet.test.tsx`: the Starter sheet (named once the grace is over, content, report and `pilot_dropped_to_starter`, Later, Choose a plan, never while the pilot runs or in the grace).
- `components/__tests__/PilotEnd.test.tsx` "the paid moment": playful, restrained for a firm, RTL art, none for a normal Checkout.
- Release-QA: `portal.pilot.starter-moment`, `portal.pilot.pilot-kept` (passed once on a dev server).

## MUT-1829 — AI marks on the statement review (2026-12-12, ADR-536)
- `Statements.test.tsx` › "AI marks": vendor line + Check beside AI vendor, category and linked entry; changing the category removes its mark and keeps the vendor's; a written description removes the vendor's mark; no `ai`/`vendor` = no marks, no vendor line.
- QA: `portal.statements.ai-suggestions` (written, not recorded).

## MUT-1361 — statement AI fallback (2026-12-12, ADR-536)
- `server/src/bank-statements/__tests__/ai.test.ts`: which rows go (open money out only, earliest first, capped), the wider link candidates (late posting, purchase abroad), the prompt (refs not ids, text cleaned), the answer kept field by field (confidence floor, unknown refs, wrong shape), the answer applied (vendor's category, the profile's category, a link, archived or deleted dropped, rules win, another profile gets the name only).
- `server/src/bank-statements/__tests__/ai-model.test.ts`: one forced-tool call on Haiku; null on a refusal or no tool; a failure is `AiReadError` without the request's text.
- `server/src/__tests__/routes-bank-statement-ai.test.ts`: end to end over the memory store: AC1–AC3 (vendor, category, AI mark, one AI read, Confirm writes the clean name, the person's own text wins), AC5 (no opt-in, no plan, receipt AI off: no call, nothing counted), AC6 (a failed call or bad answer: rules-only read, nothing counted), no text in logs, a row moved to another profile keeps the name only.
- `server/src/repositories/__tests__/store-contract-statement-choices.ts` (both stores): `aiSuggestions` round trip. `migration-mut1361.test.ts`: additive.
- Release-QA: none of its own: the server is dark and adds no screen; the marks are QA'd with MUT-1829 (portal) and MUT-1360 (phone).

## MUT-1358 / MUT-1359 — statement rows to profiles (2026-12-11, ADR-504)
- `server/src/bank-statements/__tests__/confirm.test.ts`: the confirm plan per target profile (entries, row keys, LINK marks per target; counts per profile only when a row moved).
- `server/src/repositories/__tests__/store-contract-statement-{choices,confirm}.ts` (both stores): a choice with only a target, confirm across profiles in one transaction, undo all or nothing.
- `server/src/__tests__/routes-bank-statement-split.test.ts`: `targets` and `suggestedProfileId` on the read, 422 `TARGET_NOT_ALLOWED` (a profile they cannot write to, an accountant's read-only book), matches and categories against the target, an old client with no target unchanged, the closed month checked per target, per-profile counts, Undo across profiles, one scan metered to the upload's profile.
- `src/hosted/pages/__tests__/Statements.test.tsx` (MUT-1359): no picker with one target; picker and suggested move send the profile alone; bulk Move to profile; per-profile footer counts and summary; `statement_rows_moved`.
- `scripts/__tests__/analytics-taxonomy.test.ts`: contract 2.102.0 pinned.
- Release-QA: `portal.statements.split-profiles` (qa/specs/portal/statements.spec.ts, fake API `qa/support/statementsApi.ts` with `split`); written, not recorded (builder sprint).

## Statements archive in the portal (MUT-1496)
- `src/hosted/pages/__tests__/StatementsArchive.test.tsx`: no Status column; marks only for reading, failed and review; period and total in the statement's currency, a dash when none; thumbnail drawn or plain tile, none requested without a file; Open file sends the new tab to the signed link; Delete asks in the row, Cancel changes nothing, confirm calls DELETE; read-only role has no Delete; Grid shows a card per statement and is remembered; the thumbnail opens the drawer.
- `scripts/__tests__/analytics-taxonomy.test.ts`: contract 2.104.0 pinned, the four events portal-only.
- Release-QA: `portal.statements.archive` (qa/specs/portal/statements.spec.ts, fake API `archive` option); written, not run (builder sprint, no recordings).

## Support: operator alerts (new-thread push, tab count, morning digest) — 2026-12-11
| File | Covers |
|---|---|
| `server/src/__tests__/support-mail.test.ts` | New non-P1 thread pushes every operator (stage 5, category, thread id, no text, no mail); once an hour per requester; signed-out ask; silent while the desk is off; digest sent once in the first hour, counts only threads waiting for us, nothing outside the window / on a day off / on a holiday / while off |
| `server/src/support/__tests__/digest.test.ts` | `digestDayOf`: window, DST, day off, holiday, changed start hour |
| `server/src/support/__tests__/sweep.test.ts` | push copy for stage 5 in ar, en, he |
| `src/hosted/pages/operator/__tests__/OperatorSupportPage.test.tsx` | Messages tab counts every thread waiting for a reply; leaves waiting-on-person out; no count when none |
| `server/src/email/__tests__/templates*.test.ts`, `mailer.test.ts` | `support-digest` fixture, subject, digits, details panel |

## MUT-1711 — accountant threads, server (2026-12-11)
- `server/src/repositories/__tests__/migration-mut1711.test.ts` (test:db): history before, MUT-977 rows raw (co-owners read/unread, a deleted accountant, a test, deliveries), both files; unread per owner equal before/after, no orphan delivery, second run changes nothing, CHECKs and the one-pair index, ends at the schema.
- `store-contract-accountant-threads.ts` (memory and Prisma): every desk method ignores the three other kinds; one pair thread under a race; kept ids, forward-only reads per person; the inbox order (unread, latest) and its keyset; the cadence log.
- `routes-accountant-threads.test.ts`: the switch (404 before auth, Me feature), open/write/read both ways with co-owners, stranger/other accountant 404, grant ended (accountant 404, client 409 THREAD_ENDED), block (403, grant kept, unblock), client 20/h (429 + Retry-After), cadence of starters, quiet hours both ways (`deferredUntil`), client→accountant APP only, accountant thread message push/mail, **send push and mail equal with the switch off and on** (each owner's own row id), old routes from threads (shape, legacy id, read, Me count, send view read).
- `support.test.ts`: operator routes and the person's Help on a conversation id are 404; the queue lists none.
- Not covered here: release-QA flows (none in S1: no UI; S2/S3 write `qa/features/portal|ios/accountant-threads.yaml`).

## MUT-1732 client start, accountant notices, export (written; only light checks ran: builder sprint)
- Server: `routes-accountant-threads-client.test.ts` (start 201/200/404, ended grant, flag off; one push and one mail per 15 min, 21:05 → 08:30, notice plan pure; inbox equal store calls for limit 1 and 4; records file `conversations` on/off).
- Root: `recordsFile-conversations.test.ts` (server file → local decode, older file, Download zip restores), `conversationRules.test.ts` door `start`.
- Release-QA: `portal.accountant-threads.client-starts-conversation`, `no-grant-no-door` (written, not run).
- Not covered here: Prisma `coveredNotices` and `listForAccountant` SQL (test:db).

## MUT-1712 portal conversations (written, not yet run: builder sprint)
- Unit: `src/hosted/conversations/__tests__/conversationRules.test.ts` (filters, counts, door target). Server: `channels.test.ts` (a mute now skips push and email).
- Release-QA: `qa/features/portal/accountant-threads.yaml` + `qa/specs/portal/accountant-threads.spec.ts` (reply-reaches-accountant, mute-keeps-thread, block-stops-writes, after-21-defers, old-messages-migrated, grant-ends-client-keeps; support-list-clean is manual).
- Owed: component tests for `ConversationDrawer` states (blocked, ended, 429), `routes-accountant-threads.test.ts` cases for `lastFrom`, `blocked`, `youBlocked`, `broadcast`; the existing support thread, You row, and Settings tests must still pass.

## Co-owner coverage ending (MUT-846, 2026-12-11)
- Server: `coverage-ending.test.ts` (closing / cancelling / lapsing / continuing, Accountant plan ignored, one mail per co-owner and day, none to the creator or on profiles they only belong to); mail templates in the three `email/__tests__` suites.
- Portal: `CoverageEndingLine.test.tsx`; QA `portal.coverage-ending.line`.
- Not covered: the closure route and the Stripe-sync hook end to end (both call the tested functions; best effort, never change their answer).
## MUT-1724: the Accountant plan at 0 (epic MUT-1368, ADR-512)
- Server unit: `billing/__tests__/entitlement.test.ts` (ACCOUNTANT covers its subscriber's own Business profiles only: active, grace, operator grant; never personal, never a stranger's; outranks Firm; lapsed/paused/period over fall to Starter; revoked or expired grants), `plans.test.ts` (tier, rank 4, `currentPlanOf`, Firm's features, enforced caps), `accountant-plan.test.ts` (client books never capped), `checkout.test.ts` (pilot keys, `if_required`, metadata, refusals: yearly, already subscribed, covered by grant, prices not set).
- Server routes: `routes-accountant-plan.test.ts` (no cap on accept, a lapsed plan locks nothing, `/v1/me` cap null; the office's GET /v1/billing reads `accountant`; a client's owner is not covered), and the cap tests in `routes-vat-periods`, `routes-client-tax-identity`, `routes-period-downloads` now assert no 402.
- Portal: `BillingDrawer.mut1724.test.tsx` (line while ACTIVE/GRACE, offer to an approved accountant without it, nothing without access; the Checkout return counts `accountant_plan_subscribed` once, a profile plan's return counts nothing).
- Release-QA: `portal-live.billing.accountant-plan-zero` (needs the ₪0 `accountant_pilot_monthly_ils` price in Stripe test).
- Owed: the offer at the end of accountant set-up, when that set-up exists (MUT-1547); phone parsing of `accountant`.
## MUT-1547 — the office key (2026-12-11)
- `server/src/repositories/__tests__/migration-mut1547.test.ts` (test:db, fresh DBs): older of two Business profiles, a new office named from the desk's office name (trimmed, personal currency), pending invite, expired invite skipped, Malafat-only accountant gets a new office, keys filled and old keys unchanged, second run changes nothing, number unique per office, rollback.
- `store-contract-client-records.ts` (memory and Prisma): every call by `DeskKey`; "the office key": adopt, refusal of a second office, dual-key writes, number unique per office.
- `routes-client-records.test.ts` "the office (MUT-1547)": flag on reads by the office, flag off by the person, both keys written.
- Release-QA: `portal.client-books.office-migration` (manual).

## MUT-1548 — office members work the desk (2026-12-11)
- `server/src/__tests__/routes-accountant-office.test.ts`: set-up (new office, pick, repeat 200, 409 OFFICE_EXISTS, 422 NOT_OWNED_BUSINESS, 403, flag off 404 and no `office` in Me); access truth table (partner opens and lists; off = no partner access; co-owner loses it without the owner's team access; BOOKKEEPER and stranger 404; a partner who left 404); Sharing names the office; the view audit names the office on the client and the person on the office.
- `store-contract-accountant-grants.ts` (memory and Prisma): `findActiveViaOffice`, `listForOffice`, `officeMembershipOf` (OWNER seat first, plain Business profiles are not offices).
- `route-security.test.ts`: `PUT /v1/accountant-office` session-only.
- Release-QA: `portal.accountant-desk.office-partner-opens-desk` (manual until the portal's office pages).

## MUT-1549 — account managers (2026-12-11)
- `routes-accountant-office.test.ts` "account managers": staff open and list only managed clients (books, next-number), partners always open; partners-only (staff 403, outsider manager 422, foreign client 404); all clients on and off; reassign in one write; leaving the office unassigns and drops the scope; routes 404 with the flag off.
- `store-contract-client-records.ts` (memory and Prisma): setManager keeps the version; managedBy, reassignManager; allClients; revoke unassigns and drops the scope.
- `route-security.test.ts`, `analytics-taxonomy.test.ts` (2.110.0 pinned).
- Release-QA: `portal.client-books.office-staff-managed-clients` (manual until the portal's manager picker).
## MUT-724 Malafat Bookkeeper role and re-role audit
- Server: `routes-member-sync.test.ts` (BOOKKEEPER accepted; one `membership.role_changed` per sync re-role with `source: malafat_sync`; no row when unchanged), `routes-malafat-sign-in.test.ts` (Bookkeeper sign-in gets the BOOKKEEPER membership). No release-QA flow: server contract only.

## MUT-725 Issuing on Malafat firms (MALAFAT_FIRM_ISSUING)
- Server: `malafat-firm-issuing.test.ts`: switch off = 404; Partner and Bookkeeper issue a tax invoice on an Owed, a receipt (on captured money and on an invoice) and a credit note; Submitter 403 `READ_ONLY_PROFILE` reason ROLE on list, setup, issuer and issue; Bookkeeper refused setup; free-standing needs a matter of the document's client; `TWO_STEP_REQUIRED` reason; `invoicingOn` parity; a Malafat-only account (no password) turns two-step on and passes the gate; `firm_document_issued` and `issuing_refused` lines. Existing issuing suites unchanged (non-Malafat behaviour byte-identical).
- Release-QA: none in this ticket (server only); the recorded flows come with MUT-727/728 (`portal.invoicing-malafat.*`).

## MUT-1738 Malafat step-up assertion
- Server: `malafat-issuing-step-up.test.ts`: key registration (public P-256 only, 422/409, audit, rotation keeps the old key 24 h); delegated Partner and Bookkeeper issue invoice, receipt, credit note; Submitter 403 ROLE; delegated reads need no assertion; switch off 404; refusals for missing header, unknown or foreign key, wrong aud/iss/sub/tid, bad amr, expired, over 300 s, auth_time over 12 h, replayed jti; delegated `PUT /v1/issuer` needs it; the pure verifier. Server contract only, no recorded flow.

## MUT-726 Setup managed in Malafat
- Server: `malafat-setup-managed.test.ts`: `managedBy` on issuer (with sources), setup, settings, tax-authority; every setup write from a Partner session 409 MANAGED_IN_MALAFAT (details, defaults, logo/signature/stamp put+delete, numbering, starting numbers, intro seen, Tax Authority connect/disconnect); delegated Partner saves invoicing items, brand fields changed 422 FROM_BRAND_PACK, defaults letterhead refused, starting numbers saved, logo refused; step-up required; Bookkeeper and Submitter 403 ROLE; `returnTo` allowlist and the callback's redirect; `issuing_setup_changed` lines. Server contract only; the portal's read-only view is recorded with MUT-727.

## MUT-1739 Malafat reads a client's and a matter's documents
- Server: `malafat-documents-read.test.ts`: list by projectId, externalProjectId, externalCustomerId, customerId (a document issued from a session shows, AC4); combined and disagreeing filters; unknown external id is an empty page and zero counts, never 404 (AC1); another tenant's external ids return nothing; Bookkeeper reads, Submitter 403 ROLE (AC2); delegated GET pdf returns a 10-minute link that records no copy and opens a "copy" PDF; expired, tampered, other-document and foreign-pepper links are 404; a session still gets the bytes (AC3). No release-QA flow: server contract only.
## MUT-1740 Brand pack from Malafat
- Server: `malafat-brand-pack.test.ts`: first push fills (GET /v1/issuer shows it; audit; event); a push not newer is ignored; image kept once by sha256; not-an-image and over-256-KB 422 naming the field; a key without `firm:write` 403 and `missingOptionalScopes`; Arabic, Hebrew and English documents print their language's name and address; the registered name wins; an older document keeps its branding after a push; `missingItems` for the missing Hebrew address with the Partner's Malafat link and `returnTo`, the same list on the refused issue, Arabic unaffected; a Bookkeeper's list has no links; a foreign `returnTo` is dropped; a too-long footer named, not blocking; the registered name may be left empty. Server contract only; "Fix in Malafat" in the apps is recorded with MUT-727/728.

## MUT-1739 Malafat reads a client's and a matter's documents
- Server: `malafat-documents-read.test.ts`: list by projectId, externalProjectId, externalCustomerId, customerId (a document issued from a session shows, AC4); combined and disagreeing filters; unknown external id is an empty page and zero counts, never 404 (AC1); another tenant's external ids return nothing; Bookkeeper reads, Submitter 403 ROLE (AC2); delegated GET pdf returns a 10-minute link that records no copy and opens a "copy" PDF; expired, tampered, other-document and foreign-pepper links are 404; a session still gets the bytes (AC3). No release-QA flow: server contract only.

## MUT-727 Portal: issuing on a Malafat firm
- Unit: `data/__tests__/malafatFirm.test.ts` (who asks, https-only links, first fix), `invoicingWorthAsking.test.ts` (Partner and Bookkeeper ask, Submitter never, `issuingEligible`), `components/__tests__/setupHint.test.ts` (Malafat hint names the first missing item).
- Release-QA: `portal.invoicing-malafat.{setup-fix,issue-free-standing,drawer-missing,bookkeeper-missing,submitter-none}` (FakeApi `malafatIssuing`).

## MUT-1725 — the office writes in its clients' books (2026-12-11)
- `server/src/__tests__/routes-accountant-write.test.ts` (10): record and amend an expense with createdBy on detail, list and the entries feed; owner entries carry none; a writing grant sees an expense without a receipt; income received and owed and a customer, each Added by the office; audit `accountant.recorded|amended|deleted` with area and officeId; month close and reopen by the office, the closed month refusing; issuing, conversions and move refused ACCOUNTANT_READ_ONLY; the write switch (default on, invite read-only, owner-only, read-only restores the narrow, desk row); flag off = read-only, no `canWrite`, switch route 404.
- Updated: route-security (new owner route, delegated by its path's profile), store-guard (`officeEntries` classified; `note` operator-only), client-rows (`canWrite`), analytics-taxonomy (2.109.0 + 2.111.0 pins, funnel events).
- Not covered: Prisma `office_entries` contract test against Postgres (CI test:db), createdBy on payments/receivables detail.

## MUT-1730 — Bill clients in the portal (2026-12-12)
- Unit: `feesRules.test.ts` (form, bodies, refusals, customer matching, months). Integration: `Fees.test.tsx` (table per-currency owed, unlinked chip, tab hidden on 404, fee PUT body, VAT-rate and covered-start banners, Save disabled while unlinked, link/unlink, one-off charge, desk owed column, Client book › on the customer page).
- QA: `portal.client-books.customer-link`, `portal.client-books.client-fees` (spec in `qa/specs/portal/client-books.spec.ts`).

## MUT-1727 — client fees and charges on the office's books (2026-12-11)
- `server/src/__tests__/routes-client-fees.test.ts` (8): flags off → 404; a monthly fee posts each due month once to the linked customer, the same fee again and reads change nothing (events counted); every two months and yearly across the year boundary; a new amount refused for a covered month (START_MONTH_COVERED {from}) and owed from the next with earlier months unchanged; null stops the fee and posted months stay; 422 CLIENT_NOT_LINKED and 404 for a client the person does not open; a one-off charge is owed and billing lists fee, next billing and owed; no office → 404.
- `server/src/retainers/__tests__/schedule.test.ts`: interval 2 across a year boundary, yearly on its billing day, cancellation with an interval, only 1/2/12 valid.
- Store contract M5 (memory + Postgres): `intervalMonths` (default 1) and `officeClientId` kept; `agreements.list` filters by `officeClientId`.
- Local mode: migration 37 → 38 (`migrations.test.ts`), fingerprint (`agrs` gained two fields; the fixture fills `officeClientId`); format pins in cheques, paymentAccounts and projects-v2 tests moved to 38.
- Updated: route-security (four session-only routes; harness turns CLIENT_FEES on), terms and summaries fixtures, analytics-taxonomy (2.113.0 pin).

## MUT-1726 — each client book linked to an office customer (2026-12-11)
- `server/src/__tests__/routes-client-customer-link.test.ts` (11): set-up backfill matches by company number (idempotent), by ID number, by exact legal name, else creates a BUSINESS customer from the tax identity; a customer billed for another client is passed over; accept links a client the office takes on, none with the flag off; PUT relink/unlink (customer stays, no relink at set-up), 422 CUSTOMER_NOT_FOUND, 409 CUSTOMER_LINKED, 404 stranger/flag off; desk rows `customerId` + `officeOwed` per currency; office customer reads `clientBook`, none with the flag off; events and audit.
- Store contract (memory + Postgres): `setCustomerLink` unique per office, `customerLinkedAt` kept through an unlink, `clientsOfCustomers`, `customers.findByName`.
- Updated: route-security (new session-only route), routes-client-records (record PUT after accept takes the desk row's If-Match), analytics-taxonomy (2.112.0 pin).

## MUT-1728 — work in a client's book (2026-12-12)
- `clientBookWriteRules.test.ts` (12): canWrite absent = read-only, stepping stops at the ends, the desk order, the pressed arrow's screen side per direction, Added vs Edited.
- `ClientBookWrite.test.tsx` (7): the band, ‹ › and Back; no issue/Sharing/settings in the book; Record posts on the client's profile and the list is read again; a row opens in edit with the mark and Delete; a closed month offers Reopen with a reason; writing off shows the chip and no Record; flag off keeps today's header.
- `OfficeWroteMark.test.tsx` (3), `AccountantWriteSwitch.test.tsx` (3: switch, undo on refusal, hidden without the level).
- Release-QA (stubbed API, specs written, run state in the Jira hand-off): `portal.client-books.office-writes`, `office-write-limits`, `office-write-off`.

## MUT-1777 — income and customers in a client's book (2026-12-12)
- `clientBookProfile.test.ts` (4), `ClientBookIncome.test.tsx` (6: record income on the client's profile, payment drawer with the office line, profile header on PATCH, no new analytics event, Customers add/edit with If-Match, read-only without canWrite), `OfficeMarks.test.tsx` (4: Owed, Owed Edited by, Payments, Customers + page line).
- Server `routes-accountant-write.test.ts` (+2): office `createdBy` on receivables/payments, none on the owner's own.
- Release-QA (stubbed API, both passed once): `portal.client-books.office-income`, `office-customers`.

## MUT-869 — typed vendor search over every vendor (2026-12-12)
- Contract (memory and Prisma): near-miss of a 180-day-old vendor among 100, prefix/contains above fuzzy, Arabic near-miss, injected name cap. Prisma: 3,000-vendor p95 timing. The portal QA feature `portal.expenses.vendor-typeahead` runs against a fake API, so it cannot see this change; no spec step added.

## MUT-1029 — vendor suggestions ranked for the entry (2026-12-12)
- `server/src/__tests__/routes-vendors-ranking.test.ts`: Monday-08:00 vs Sunday-evening (Asia/Jerusalem), profile clock in America/New_York, cold start, amount closeness, recent fill, typed tiebreak, 2-of-3 category, archived category, lastVat off business, 3-of-5 ±5% usual amount, bad params 422, no-params shape, no vendor text in logs.
- `store-contract-vendors.ts` (memory + Prisma): `history` filter/order/cap/vendorIds, `listByIds` scoping, ranked list equals the pure ranker on the synthetic fixture.
- `store-prisma-vendors.test.ts`: ranked list p95 over 5,000 expenses / 120 vendors (asserted < 300 ms; measured 27.8 ms).
- `src/hosted/local/__tests__/vendors-ranking.local.test.ts`: same ranking signed out through `createLocalApp`.
- `scripts/__tests__/analytics-taxonomy.test.ts`: contract 2.115.0 pinned, new events' emitters.

## Vendor chips in the Record expense drawer (MUT-1031, 2026-12-12)
Unit: `vendorPick.test.ts` (fills only empty and untouched, usual amount with its currency, undo exact), `VendorSuggestionChips.test.tsx` (names, roving focus LTR and RTL, frozen order), `vendorSuggestions.test.ts` (events, nothing signed out, payee_source). Integration: `ExpenseDrawerVendorChips.test.tsx` (800 ms cutoff, failure, fill, undo, category chip, payee_source). QA: `portal.expenses.vendor-suggestions`; `vendor-typeahead` stays green.

## Cheque read (MUT-1478, ADR-526, 2026-12-12)
- `routes-cheque-read.test.ts`: fields and confidences, direction, AI fallback only on a missing required field, metering and PLAN_LIMIT, 413, 422, 504, signed out 404, flag off 404, no account number in logs.
- `cheques/read/__tests__/`: CMC-7 extraction on synthetic lines, direction rules, bench scoring.
- Open: accuracy on the accountant's real cheque photos (`scripts/cheque-bench.ts`).

## Supplier credit notes: recognise (MUT-1799, 2026-12-12)
Unit: `document-kind.test.ts` (he/ar/en titles; card refund, voucher, debit note, body-only mentions say nothing), `credit-note.test.ts` (kind, own number, referenced invoice, positive total). Routes: `routes-review-actions.test.ts` (row kind, filter, chip menu, bulk confirm refused, approve 409 RECEIPT_IS_CREDIT_NOTE). Store contract (memory and Postgres): a credit note on an expense stays in Needs receipt. Portal: `reviewRows.test.ts`. QA: `portal.review.credit-note-kind`.

## Cheques received, portal (MUT-1415)
Unit: `chequeForm.test.ts` (read to draft with Check this, next number and month, the server's field rules, bundle request, same-cheque), `toClear.test.ts` (groups, per-currency sums, row actions by state and date, undo only for bounce and return). Components: `ChequeBlock.test.tsx` (drop zone first, read in place, several photos, unreadable photo, wrong file type, Type it, + Next cheque, signed out, own cheque, New customer, duplicate warning), `ToClearList.test.tsx` (order, tags, one-tap actions with If-Match, Undo, read only, empty, stale version). Drawers: `IncomeCaptureDrawer.cheques.test.tsx`, `RecordPaymentDrawer.cheques.test.tsx` (one cheque with its income or settle, two as a bundle, refusals at the field, analytics carry no value). `filters.test.ts` (`toClear`). QA: `qa/features/portal/cheques.yaml`, `qa/specs/portal/cheques.spec.ts` (not yet recorded). `ToConfirm.test.tsx` (the group above everything, Income or expense?, Confirm prefilled with the version and edits, a client needed, Expense, Dismiss, never for an accountant). Open: Issue one receipt (MUT-1481).

## Welcome mail (MUT-469, 2026-12-12)
Unit: `welcome-template.test.ts` (subjects, preview lines, one button, numbered steps, official badges, a store without a link, mirrored art, alt text, nothing about a trial or a price), `templates.test.ts` (every template, welcome included), `look.test.ts` (the badge and chip files ship). Integration: `routes-signup-review.test.ts` W1-W6 (sign-up welcome, off = nothing, desk Reply-To, approval, resend stays `account-ready`, once per account, a failing send log), `routes-password-notice.test.ts` (first password with the flag on and off). Infra: `welcome_mail.tftest.hcl`. QA: `portal-selfservice.mail.welcome` (written, not run), `welcome-approved` manual.

## Card trial mails (MUT-1356, 2026-12-12)
Unit: `card-trial-mail.test.ts` (Jerusalem-day stage math at 09:00 and 23:00 and across the March clock change; the whole trial day by day sends exactly 7-days, 3-days, last-day; a missed day catches up once; Arabic default; yearly; Stripe skips: cancelling, not trialing, no card, gone; mirror-cancelled and unlinked are not candidates; dry run; MUT-865 rejected send final; one Stripe failure; budget; charged: first cycle invoice after the trial, replay answers from the send log without Stripe, later renewal / create / $0 / no subscription / no trial send nothing, no invoice link, unlinked payer). Templates: `templates.test.ts` (subjects, ADR-528 allow-list), `templates-he.test.ts`, `mailer.test.ts`. Routes: `routes-trial-mail.test.ts` (card pass counts, no address in the job answer, operator `cardTrialRows`). Sync: `sync.test.ts` (`onInvoicePaid` after the mirror; its failure never fails the event). Store: `store-contract-billing.ts` (`cardTrialCandidates`). Contract: `analytics-taxonomy.test.ts` 2.121.0. QA: `portal-live.billing.card-trial-mails` (spec written, not yet recorded).

## Supplier credits (MUT-1800, 2026-12-12)
- Unit: `supplier-credits/__tests__/state.test.ts` (outstanding net of credits, settle, aging, allocation pays the net, caps and refusals), `suggest.test.ts` (filed, reference by digits, vendor + amount window, five max), `vat-effect.test.ts` (NONE pinned; VAT summary adds nothing).
- Store contract (memory + Postgres): `store-contract-supplier-credits.ts`: create + apply in one write files the credit note; one credit per receipt; keep open then apply later; refusals write nothing; undo keeps the row and reopens a settled bill; payment after a credit; expense caps, closed month, `expenseCreditsBetween`; two concurrent applications never overshoot; keyset list.
- Routes: `routes-supplier-credits.test.ts` (switch off 404 / on in /v1/me, suggest, apply, keep open, undo, BILL_HAS_CREDITS, expense credits, idempotent create, NOT_A_BUSINESS).
- QA: server only; the recorded flows (`credit-note-apply`, `credit-note-keep-open`) come with MUT-1809.

## Cheques by email (MUT-1483, ADR-530, 2026-12-12)
- `server/src/cheques/__tests__/intake.test.ts`: received, issued (own bank account), unsorted, thresholds as config, one intake per document, not a cheque, CHEQUES off, an upload, no account number in a log or audit row.
- `server/src/__tests__/routes-cheque-intake.test.ts`: list (In side, ISSUED filter, flag off), confirm (one payment and cheque, the Owed paid, the document as photo, edits, once only, a race, stale version, no customer, a missing field, unsorted In/Out, issued refused, another profile, no account in a log), dismiss.
- `store-contract-cheques.ts` (memory and Postgres): one intake per document, newest first, resolved once. `src/hosted/local/__tests__/cheques.test.ts`: signed out, an empty list.

- `store-contract-cheques.ts` (memory and Postgres): one intake per document, newest first, resolved once. `src/hosted/local/__tests__/cheques.test.ts`: signed out, an empty list.
## MUT-617 (2026-12-11): server push for the four events
- `push/__tests__/event-push.test.ts`: the gate (sent, quiet hours, per-day cap, local pushes counted, person's switches, days off and best time with `replaces`, off / operator switch / no phone, idempotent row), `insideBestTime`, who hears it, the four lines in ar/en/he without digits.
- `__tests__/routes-event-push-mut617.test.ts`: accept (both paths' hook) reaches the owner's phone with no name; notices off or no phone sends nothing; Done reaches the accountant; ask reaches the owner once per ask; a push never changes the answer.
- `receipts/__tests__/reader-on-read-mut617.test.ts`: `onRead` once on done, never on skipped.
- Release-QA: the four flows need a real phone and APNs/FCM: `manual: true`.
## Spend nets supplier credits (MUT-1810, 2026-12-12)
- Unit: `summaries/__tests__/spend-credits.test.ts` (negative rows on the credit's date, counts untouched, client/project narrowing, activity month netting, multi-currency), `period-pack/__tests__/report-supplier-credits.test.ts` (gross net, count and VAT unchanged).
- Routes: `routes-supplier-credits.test.ts` MUT-1810 block (activity history and expense summary per month, undo restores, bill credit changes nothing, PERIOD_CLOSED on a closed month for an expense, allowed for a bill).
- QA: `portal.reports.credit-note-lowers-spend` (spec, not yet recorded).

- Release-QA: the four flows need a real phone and APNs/FCM: `manual: true`.

## MUT-1424 — Portal: cheques I pay with (2026-12-12)
- Unit: `components/cheques/__tests__/issuedCheque.test.ts` (payee side of a reading, `toIssuedInput`, `toBillCheques`, next cheque, `amountLeft`, amount and payee differences, `readsAsNoCheque`, `checkExpenseCheque`), `pages/expenses/__tests__/expensesViews.test.ts` (To clear chip: hidden at 0, kept while open).
- Component: `bills/__tests__/BillPayCheques.test.tsx` (block under Cheque, `cheques[]` in one request with the amount the sum, Use amount, payee note, receipt offer, no cheque refused, draft kept on method switch), `cheques/__tests__/ToClearIssued.test.tsx` (Cleared / Cleared? / Returned, bill-open-again and now-a-bill toasts, closed-month notice).
- QA (spec written, not recorded): `portal.cheques.{pay-bill-by-cheque,pay-bill-three-cheques,expense-by-cheque,out-to-clear,issued-returned,not-a-cheque}`; `accountant-to-clear-read-only` is manual (the read-only list is the `writable` prop, unit-covered in ToClearList.test).

## Portal: apply a supplier credit note (MUT-1809, 2026-12-12)
- `src/hosted/data/__tests__/supplierCreditRules.test.ts`: three suggestions, only a reference match chosen, cap = min(credit, target), amount errors, the read a credit needs, the write body, digits-only number match, refusal mapping, age buckets.
- `src/hosted/pages/__tests__/ReviewCreditNote.test.tsx`: drawer lists three and chooses the named bill; Apply in one write, toast, Undo, walk on; nothing chosen without a number match; cap at the field; server refusal at the field and in the banner; Keep as credit; no suggestion; expense with Paid tag; unreadable read falls back to Open; off with the switch off, for a bills reader, without bills.
- `src/hosted/pages/__tests__/BillCredit.test.tsx`: Credit left line only when it applies, Apply credit pane (reference chosen, If-Match, cap), credit lines with Remove, reader sees lines only.
- QA (not yet recorded): `portal.expenses.credit-note-apply`, `portal.expenses.credit-note-keep-open`.

## Credit note apply follow-ups (MUT-1826, 2026-12-12)
- Store contract (memory and Postgres): a credit note applied in part stays in To review carrying its credit; applying the rest files it; `keep` files it (twice changes nothing, unknown credit is null); kept with nothing applied files at once; a note already on an expense stays filed through a partial apply.
- `routes-supplier-credits.test.ts`: the To review row carries `creditLeft`; suggest speaks for the credit (`creditVersion`, `read.amount` = left); the second application, the keep route and its audit.
- `ReviewCreditNote.test.tsx`: ask supplier first; ask amount, currency, day; Other bill… picks and applies (`picked`); partial apply stays and the rest goes through the credit (If-Match); Keep on a partial credit; Credit left on the row and the drawer.
- `supplierCreditRules.test.ts`: `missingOf`, `overridesOf`, `openBillsOf`.
- QA (not yet recorded): `portal.expenses.credit-note-partial-apply`, `portal.expenses.credit-note-ask-supplier`.

## Receipt reader, Cellopark tax invoices (MUT-1792, 2026-12-12)
- `server/src/receipts/extract/__tests__/`: `mut1792-docno`, `mut1792-exempt-vat`, `mut1792-vendor-beside-addressee`, `mut1792-payment`, `cellopark-graded` (four hand-built invoices in `__fixtures__/cellopark.ts`, every truth field must read right). `routes-receipt-payment-account` (the saved card by tail). Portal: `Receipts.test.tsx` «a date the reader did not read».
- Accuracy before a change: `server/ocr/bench/run.py --rescore <earlier out> --server <baseline server dir>`, then again with `--compare <that out>`; the real folder's `reads.json` is rewritten by the run, back it up first.
## Accountant desk: Messages in the pill (MUT-1818, 2026-12-12)
- `src/hosted/pages/client-books/__tests__/DeskPill.test.tsx`: pill order and the unread count with its name, no badge at 0, absent when the switch is off (404) or the person is not an accountant, no count and no inbox read while ACCOUNTANT_THREADS is off, lit entry follows the view, the tap opens Conversations (or Templates) and counts `accountant_messages_pill_tapped`; the page title, Send, subtab counts; no Messages tab or dot on Client books; `?view=messages` with the switch off falls back to Clients.
- `conversations/__tests__/ConversationDeepLink.test.tsx`: `/client-books?talk=` lands on Messages with the conversation; stays over Client books while Messages is off.
- `messages/__tests__/messageRules.test.ts`: `unreadBadge`. `Messages.test.tsx`: reached through the pill.
- QA: `portal.accountant-messages.messages-pill` (recorded, passing); skipped as unaffected: `client-messages` (client side untouched).

## Payment lines on issued documents (MUT-1481, 2026-12-12)
- `server/src/__tests__/routes-issuing-payment-lines.test.ts`: split cash + card 320 with change, a 3-line 320 keeps one VAT, a 6-cheque receipt, the refusals (sum, both shapes, CHEQUE without cheque at `payments[1].cheque`, OTHER without reference, tendered below, card fields off a card, a full card number), a retry returns the same document and Payments, `PAYMENT_LINES` off, the single `payment` unchanged, the cash warning on both sides (preview and issue, walk-in, only cash counts), the bundle receipt (one line per cheque, no new Received, every Payment documented, one receipt only, gross and type and flags), AC11 (3-line receipt pays a tax invoice; a bounced cheque line reopens it, the receipt stays).
- `server/src/issuing/__tests__/payment-lines.test.ts` (lines, legacy line, mirror, change, bucket, cash limits incl. non-IL and another currency), `server/src/issuing/pdf/__tests__/payment-lines.test.ts` (ar/he/en snapshots, render in both looks), uniform-file `export.test.ts` (one D120 per line, card fields, OTHER = 9), the issuing store contract (memory + Postgres: 3-line 320, single line), `server/src/repositories/__tests__/migration-mut1481.test.ts` (test:db: backfill count, every existing row unchanged, idempotent, INSERT-only + retention bypass).

## Won't be paid (MUT-1662, 2026-12-12)
- `server/src/__tests__/receivables-write-off.test.ts`: write-off leaves Owed, overdue and the summary, joins the bucket and the Reports line (not received); only the unpaid rest of a part-paid item; refusals (future date, nothing left, unknown); undo reopens and a second undo is refused; a payment reopens only what it pays, and a full payment reopens all.
- `src/hosted/components/__tests__/WriteOff.test.tsx`: the drawer shows the unpaid rest, sends the date and reason, offers Undo and sends the two events; the issued-invoice line; the Written off row hidden when empty, its drawer lists items with Undo.
- QA: `portal.income.write-off` (written, not recorded). Skipped as unaffected: `portal.reports.*` (the Reports line only shows when the API sends `writtenOff`; the existing stubs send none), `portal.documents-list.*`.

## Statement rows link to a To-review receipt (MUT-1831, 2026-12-12)
- `server/src/bank-statements/__tests__/{suggest,ai,confirm}.test.ts`: a receipt within 3 days links, 4 days doesn't; an expense wins; one row per receipt; never a refund; the AI's receipt candidate (named in the prompt, never its id), only the row's own, once; the plan's expense from the receipt with the bank's amount and the account, counted linked.
- `server/src/repositories/__tests__/store-contract-statement-confirm.ts` (memory and Postgres): AC1 filed and approved; AC2 Undo back To review and Confirm again; a receipt filed since or used twice is `link_gone` with nothing written; Undo too late after another receipt or a moved one.
- `server/src/__tests__/routes-bank-statement-receipt-link.test.ts`: the three ACs over HTTP, a chosen receipt link, LINK_TARGET_NOT_FOUND, no suggestion for a credit note or an unread total.
- `src/hosted/pages/__tests__/Statements.test.tsx`: "Receipt · date" in the Entry list; choosing it sends `kind: receipt`.
- Phone: `test/domain/models/bank_statement_test.dart` (match kind, `linkTo.kind`).
- QA: `portal.statements.receipt-link` passed (preview build). In the same file run `portal.statements.needs-vat-period` failed on its own assertion (From expects `01/11/2026`, To `2026-12-31`); not touched by this change.

## Won't be paid, finished (MUT-1662, 2026-12-12)
- Server: flag off → 404 and no `write_off` feature; lump sum and apply reopen by what each allocation pays; a refused lump sum or past-dated settle restores the write-off; R14 rule, engine counts and dismissal; `taxInvoiceNumber` on the receivable detail; store contracts for the lump sum / apply sequence, the R14 snapshot rows and the desk count (memory and Postgres).
- Portal: owed item drawer footer (both actions, no Won't be paid with the flag off, Save replaces the actions after a date change); Write off screen (To write off, Paid X of Y, tax invoice badge, Write off {amount}, "Written off ·" toast); Written off drawer; R14 row.
- Phone: owed item footer, Write off screen, Written off row and sheet, R14 group, flag off hides all.

## Connect your own AI: on for everyone (MUT-1158, 2026-12-12)
- Server: `routes-agent-access.test.ts` (new account connects with no grant; without the server switch the grant decides; grant holders stay; off disconnects the live agent, refuses the consent and is audited; idempotent; on then a fresh connect, the old token stays dead; one person's off leaves another's; session only; bad body 422); store contract `features.setAgentAccess` (memory and Postgres); `user-features.test.ts` names the new flag.
- Portal: `ConnectClaudeDrawer.test.tsx` (row for everyone with Off/On/On · n, switch off with the in-place confirm, cancel, at-once off with Undo, failure banner, on again), `ConsentPage.test.tsx` (off refusal and Open Account), i18n parity.
- QA (written, not run): `portal-selfservice.connect.switch-off`, `.switch-on`, `.refused`, `.row-hidden`.
## Earlier accounts mail (MUT-1852, 2026-12-12)
`server/src/scripts/__tests__/earlier-accounts-mail.test.ts` over fakes: sign-in split, dry run sends and issues nothing, apply then re-apply, exclusions (opt-out, closing, inactive, unclaimed, later-created, already welcomed), cap stop and resume, draft gate, `--limit`, both templates in three languages, the feature equals its guide file. QA entry `portal-selfservice.mail.earlier-accounts-mail` is manual (a script run).
## Shared rate limits (MUT-872, 2026-12-13)
`server/src/__tests__/rate-limit-shared.test.ts` over a fake store: limit holds across two limiter instances, names and keys stay apart, peek uses nothing, the store only sees a keyed hash (never the raw key), fall back to the in-process window with one warning and a counter when the store throws, recovery, prune. `config.test.ts`: Upstash env both-or-neither, https, required on production and staging. `rate-limit.test.ts` unchanged. Terraform `tests/shared_rate_limit.tftest.hcl`: default 1, secrets and read access, secret env on Cloud Run, 2 accepted, 3 refused by the DB budget, 11 refused. Not covered: a live Upstash (needs the secret; the pen-test setup checks it).

## Detailed VAT report PCN874 (MUT-1323, 2026-12-12)
`server/src/jurisdictions/il/pcn874/__tests__/export.test.ts`: fixture byte for byte, record widths, header totals = lines, sale types (305/320/330 negative; 300/400 absent), inputs (supplier number, allocation, missing number excluded), availability reasons. `server/src/__tests__/routes-period-downloads-vat-detailed.test.ts` through the app: owner file (ASCII, CRLF, O/S/T/X, X-Excluded-Expenses), accountant same bytes and audit rows, bookkeeper yes / submitter and link no, every refusal reason, bimonthly months, flag off at mint and stream, period status and desk offer. QA: `portal.vat-period.vat-detailed-download`, `portal.client-books.accountant-vat-detailed`. Not covered: the Tax Authority checker (AC6, Basel).

## Tax details required, server (MUT-1853, 2026-12-12)
`server/src/tax-identity/__tests__/required.test.ts` (gaps per business type, ID or VAT file for dealers, no income-tax track, save and issue rules, foreign number and country formats); `remind.test.ts` (owners with notices on get one push and one mail keyed on the reminder, no name in the push, never throws); `server/src/__tests__/routes-tax-details-required.test.ts` (the feature both ways; POST/PATCH save rule incl. Q6 and moves home/abroad, co-owner and bookkeeper; tax documents refused with no number used, preview never, receipts print a saved number, abroad never asked and never sent for allocation, printed "FR…"; Issue all per item; TAX_IDENTITY in setup and the 409 for owner and bookkeeper, dealer by VAT file; remind role matrix, 24 h window, NOTHING_MISSING, 404 off); `src/hosted/local/__tests__/taxDetailsRequired.test.ts` (signed out on/off, format 41). Recorded QA lives on MUT-1855..1858 (API only here).
## Issuing in a foreign currency (MUT-667, 2026-12-13)
`server/src/issuing/__tests__/compose-fx.test.ts` (USD, EUR, JOD three decimals, inclusive prices, discount spread, exempt line, credit note VAT rate, half-up edges, own rate validation and the 10% flag, ILS unchanged); `jurisdictions/il/__tests__/representative-rate.test.ts` (CSV by column, unit multiplier, window around the date, Saturday takes Friday, morning then afternoon, back-dated, Bank down within/after a week, one retry, 4xx, oversize, store-only, never overwritten); `__tests__/routes-issuing-foreign-currency.test.ts` (gate off, issue/preview/read USD, every new column at insert, JOD, FX_RATE_UNAVAILABLE numbers nothing, own rate with and without an official one, FX_RATE_INVALID/NOT_APPLICABLE/FIXED_BY_ORIGINAL, credit note keeps its original's rate, allocation threshold in shekels crossed only by the own rate); `repositories/__tests__/migration-mut667.test.ts`; rules and documents-due cases. Owed: `test:db` (migration on Postgres, immutability triggers), the simulator fixture (MUT-1867). QA flows are recorded in MUT-1868/MUT-1869.
## Export at 0% VAT and a client's country (MUT-1866, 2026-12-13)
`server/src/issuing/__tests__/export.test.ts` (who is abroad, default/switch/refusals, credit note keeps it, gate off, zero-rated compose, no allocation number, a free-text number never asks, `customer_country_code`); `__tests__/routes-issuing-export.test.ts` (country stored and read, FOREIGN scheme, COUNTRY_INVALID, TAX_ID_INVALID at home and when moving home, default export with the country on the document, USD export, switch to standard, refusals, credit note, gate off); local format 41 fingerprint. Owed: `test:db` for the migration.
## PDF and uniform file in shekels (MUT-1867, 2026-12-13)
`server/src/issuing/pdf/__tests__/model-fx.test.ts` (money by currency, ILS unchanged, rate to 4 decimals, shekel block en/he/ar, issuer rate, export legend, country in the address); `jurisdictions/il/uniform-file/__tests__/export-fx.test.ts` (C100 shekel fields, 1217/1218, D110 net and unit price, zero-rated 1268 = 0 and 1212/1213, JOD receipt D120 in shekels, ILS byte-identical); `__tests__/uniform-file-fixture-fx.test.ts` writes `fixture-fx/`. Existing golden/look/gate PDF tests unchanged and green. Owed: the Tax Authority simulator on `fixture-fx/` (manual).


## Portal foreign-currency issuing (MUT-1868, 2026-12-13)
`src/hosted/components/__tests__/IssueForeignCurrency.test.tsx` (currency sent, Total (USD), shekel group and rate row from the preview, chip and switch to VAT, no chip for a client in Israel, country asked once, Change/Done/override event, Use the official rate, FX_RATE_UNAVAILABLE banner, document_issued properties, gate off); `src/hosted/data/__tests__/issuingRules.test.ts` (rate display, validity, exact 10% distance, issuable currencies). QA specs `qa/specs/portal/{issuing,documents-due}.spec.ts` written, not run.

## Portal tax details card (MUT-1856, 2026-12-13)
`src/hosted/data/__tests__/taxDetailsGap.test.ts` (number by type, card fields, check digit, PUT body, roles, reminder window, 409 told apart); `src/hosted/components/__tests__/IssueTaxDetails.test.tsx` (owner saves then issues, empty Issue flags and sends nothing, wrong check digit, bookkeeper read-only with Remind once, complete = no card, address missing too = setup list). QA `portal.issuing.issue-profile-tax-identity-missing-owner` and `...-bookkeeper` written, not run.

## Form 101 model, rules engine, carry-over (MUT-1901, 2026-12-13)
`server/src/payroll/form101/__tests__/form101-rules.test.ts` (one case per Appendix A mandatory-when, forbidden-when and attachment rule, table integrity, sealed keys), `form101-carry-over.test.ts` (ב/ג/ו, 18/19 boundary by tax year), `repositories/__tests__/store-contract-form101.ts` (memory + Postgres: version numbers, sealed at rest, locked immutability, attachments per kind/row, purges; Postgres adds the lock trigger), `migration-mut1901.test.ts`, config `FORM_101` guard, /v1/me `form_101` in `routes-payroll-employees.test.ts`, store-guard operator list.

## Form 101 employee door (MUT-1902, 2026-12-13)
`server/src/__tests__/routes-form-101-employee.test.ts` (FORM_101 off → 404; one live invitation per employee/year, token once, contact sealed, audits; hello shows no form; first visit code → passcode, return passcode → code, SMS text with the WebOTP line; 3 wrong codes lock, third lock revokes; full flow to the lock with the declaration hash, two PDFs, later edits refused, and no ID/name/mobile in logs, audits or events; forbidden fields refused; carry-over with confirmations in order), `server/src/payroll/form101/__tests__/form101-employee-units.test.ts` (contacts, link life, session tamper/expiry, declaration, the two PDFs: copy line and the empty /Sig field), store contract additions (invitations, completeFiles, decide; memory + Postgres).

## Form 101 review and signing (MUT-1903, 2026-12-13)
`server/src/__tests__/routes-form-101-review.test.ts` (queue; audited read with masked IDs and reveal; U accepts a signed incremental update, notice SMS, event, archive, employee view, 409 on repeat; U refuses the unsigned to-sign file and a non-PDF; A signs in the app and a down TSA leaves the form waiting; accountant rejects with a reason, audited under their id, employee starts version 2 from the rejected data; Books check R15 before and after acceptance), `server/src/payroll/form101/__tests__/form101-signer.test.ts` (U: accepted; wrong file, re-saved copy, unsigned, modified, unknown CA, expired), `server/src/books-check/__tests__/r15-form101-missing.test.ts`, store contract (queue order and paging, accepted years, purge takes invitations).

## Form 101 system spec (MUT-1906, 2026-12-13)
`scripts/__tests__/form101-spec.test.ts` (the committed generated section equals the render of the field table; every field key and attachment kind appears; the table version is in the document). Manual: `F101-TABLE` (`qa/features/portal/form-101.yaml`), the generated table against the printed Appendix A, result in the register (Q4).
> **2026-12-13 (MUT-1881, MUT-1882):** `routes-mthool-partner.test.ts` (scope set, bind, operator connect, delegation, provisioning), `routes-people-directory.test.ts` (both doors, ID never returned, scopes, tenant isolation, feed, audit without personal data, payroll sees directory employees), `store-contract-people.ts` (memory and Postgres). Migration `20261213170300` checked by hand on Postgres 16 with rows and payslips and `prisma migrate diff`. Release-QA spec for the portal connect screen is owed with that screen. Follow-up: `scripts/__tests__/partner-connect.test.ts` (dry run, apply, idempotent, refusals, delegation, no secrets in output) and `routes-partner-standing.test.ts` (owner-less provisioned profile: read-only entitlement, partner door ungated, 8 employees, no cap).


## Sender names in the accountant push and mail (MUT-1815, 2026-12-13)
- Unit: `server/src/accountant-messages/__tests__/sender-name.test.ts` (office through the grant, own or via the office; office name set for messages; display name; empty; client: business name, then the writer's name; cap at 60 with an ellipsis).
- Copy: `push.test.ts` (both kinds × ar/en/he with a name, bidi-isolated in ar/he; empty or blank name keeps the generic line); `templates.test.ts` (both mails fall back to the generic sender per locale; Hebrew isolates the name).
- Dispatch: `routes-accountant-messages.test.ts` (client push and mail name the accountant; an office name set for messages names both), `routes-accountant-threads*.test.ts` (client's push names the accountant; accountant's push names the business).
- Release-QA: see the CHANGELOG entry (mail on each side through the live API outbox; a push can't be observed in a browser).

## Form 101 employee page (MUT-1904, 2026-12-13)
`src/hosted/pages/form-101/__tests__/form101Rules.test.ts` (steps follow the person: 4 for a single passport holder, 7 married with an ID; forbidden fields not drawn; prune; attachment slots incl. per-row payslips; problems per step; Arabic/English/Hebrew words for every table field, choice and document kind; the declaration text), `Form101Page.test.tsx` (token from the fragment and stripped, dead link one line, first visit code then password, return visit, locked clock time, counters, Continue with gaps saves nothing, carried part has no tick, save on blur, declaration byte-identical in ar/en/he, aid marking, inline form, Send without tick, send, accepted/rejected/download). Release-QA: `portal.form-101.f101-*` (9 flows) on `qa/support/form101GuestApi.ts`.

## Form 101 employer portal (MUT-1905, 2026-12-13)
`pages/employees/__tests__/form101Rules.test.ts` (year state incl. accepted-older-keeps-fine, default tax year, review key, refusal reading, signed-file checks) and `Form101Employer.test.tsx` (waiting group and review open, nothing when FORM_101 is off, U happy path and each refusal, non-PDF refused before sending, A single action, reject needs a reason, invite with the event carrying no contact). Release-QA `portal.form-101.f101-invite|review|review-in-app|reject|versions|defect|accountant|privacy`.
## Internal notes on issued documents (MUT-1599, 2026-12-13)
- Routes: `server/src/__tests__/routes-issued-document-notes.test.ts` (owner add/list/edit/delete/restore, oldest first, author and `mine`; idempotent add; 1-2000 chars; 404 for another profile's or another document's note; audit rows ids only; read-grant accountant reads, adds and changes their own, 403 NOT_NOTE_AUTHOR on the owner's and back; writing office adds and still issues nothing; ended access refused; no note in the original, a copy, the share copy, the view copy, the draft preview, the document JSON, the list, the log or the sent mail).
- Never outward: `server/src/__tests__/document-notes-never-leave.test.ts` (source scan: only the notes routes, stores and store guard name the port).
- Guards: `server/src/auth/__tests__/document-notes-guard.test.ts` (member session, API key, read and write grant, share link, period download, agent); `accountant-store-guard.test.ts`, `accountant-route-matrix.test.ts`, `route-security.test.ts` updated.
- Store contract: `server/src/repositories/__tests__/store-contract-document-notes.ts` on memory and Postgres (`store-prisma-document-notes.test.ts`, test:db); the retention contract sweeps a note with its document and the purge keeps it without its author.
- Release-QA: none in this ticket (server only); recorded with the portal and phone tickets (`portal.income.document-notes`, MUT-1909/1910).

## MUT-875 — the uniform file streamed (2026-12-13, TD-323)

| Layer | File | Covers |
|---|---|---|
| Golden | `server/src/jurisdictions/il/uniform-file/__tests__/stream.golden.test.ts` | the streamed INI and BKMVDATA are byte for byte `reference-export.ts` (the builder as it was) over a generated range (every type, history, expenses, credit notes of open invoices, walk-in and foreign customers): pages of 1, 7, 64, 500 and 10,000; documents only; an exempt dealer; a range from the first day; an empty range; 3,000 documents; BKMVDATA in chunks under 130 KB; a too-wide document named before any byte |
| Route golden | `server/src/__tests__/uniform-file-fixture.test.ts`, `…-fixture-fx.test.ts` | the real route's zip (a year of every type; the foreign-currency fixture) against the frozen builder over the same store, INI and BKMVDATA byte for byte, and a later range whose opening balances come from the history |
| Source | `server/src/__tests__/uniform-file-source.test.ts` | pages of 3 on the memory store and on Postgres (test:db): file order, journal order (a merge of the types by date), whole documents equal to `inRange`, history, a credit note's original; the route's file equals the frozen builder for three ranges |
| Store contract | `store-contract-issuing.ts` (`inRangePage`) | by number and by date, keyset, pages of 1, 2, 6, 100, the range's bounds, one type, another profile's documents left out; memory and Postgres |
| Package | `…/__tests__/package.test.ts` | the zip stream: INI.TXT, BKMVDATA.zip (BKMVDATA.TXT) and report.html |
| Memory | `server/src/__tests__/bench/uniform-file-memory.ts` | peak heap and RSS of the streamed path and of the old in-memory path over 10k, 50k and 100k generated documents in a scratch Postgres database (numbers in the CHANGELOG) |

## Checking a received allocation number (MUT-574, 2026-12-13)
- Client: `server/src/jurisdictions/il/tax-authority/__tests__/client-invoice-information.test.ts` (v1 PascalCase to `/invoice-information/v1/details`, no supplier unless given; the v2 shape on the v2 path; "please send VAT number" is needs_supplier; 400 cannot-retrieve, 404, 422, an empty or plural list are not_found; 401/403 unauthorized; 406, 5xx and a throw unavailable; `/confirmationNumber` found and not found).
- Check: `…/__tests__/invoice-check.test.ts` (9 to 30 digits with separators; issuer, gross, VAT, date mismatches; one agora is rounding; net only without a gross; never against another currency; a long number sent whole and stored as its 9 rightmost digits; unknown, down, reconnect and a throw are couldnt_check; asks again with the supplier number; not connected sends nothing).
- Routes: `server/src/__tests__/routes-allocation-check.test.ts` (More draft checked with the fill and an audit line without the number; the profile's vendor named; mismatch with the reported value; unknown and down are couldnt_check; 409 not connected with no call; 422 invalid number; 404 without the Tax Authority; a saved expense checked and left unchanged; 422 ALLOCATION_NUMBER_MISSING). `route-security.test.ts` lists both routes. Analytics pin 2.148.0 in `scripts/__tests__/analytics-taxonomy.test.ts`.
- Live sandbox: not run (the sign-in's SMS one-time code); script ready, see the brief.
- Phase 2 (ADR-629, 2026-12-15): routes test keeps the outcome on the saved expense (GET and the list read it, same version, never the number or an amount), couldnt_check keeps its reason, the next check replaces it, an amount edit clears it and a notes edit keeps it, a draft check keeps nothing; `migration-mut574.test.ts` (additive, outcomes only, model matches).
- Portal (MUT-1943): `allocationFill.test.ts` (fill empty only, typed fields compared, VAT rate from net and VAT), `allocationAnalytics.test.ts` (closed lists only), `AllocationCheckDrawer.test.tsx`, `ExpenseDrawerAllocationFill.test.tsx`, `specialItems`/`SpecialCorner` (row on business, never submitter, path by connection), `ExpensesList` (kept problem badge).
- Release-QA (written, not run): `@portal.expenses.allocation-check-more`, `-scan`, `-mismatch`, `-not-connected`, `allocation-fill`, `allocation-couldnt-check`, `allocation-list-problem` (FakeApi Tax Authority: 245024664 known, 111111111 unknown). Phone flows: see the Flutter repo (MUT-1940).

## One business identity (MUT-1962, 2026-12-13)
- `server/src/business-identity/__tests__/compose.test.ts`: the printed number by type (company number; VAT file before ID), the copy leaves out what the owners lack, no number outside Israel, `copyChanges`.
- `server/src/business-identity/__tests__/write-through.test.ts`: an old body's number goes where the type keeps it (company, ID, VAT file, the ID typed back clears the VAT file), a partnership saved as LICENSED stays one, refusals renamed to the issuer field, the address keeps stored values for empty fields.
- `server/src/__tests__/routes-one-business-identity.test.ts`: the flag (and CLIENT_IDENTITY) in /v1/me; `PUT /v1/issuer` write-through (full body, contacts-only body from the owners, 409 TAX_IDENTITY, a number into the VAT file, 422 named `vatId`, stale If-Match writes nothing, off = today); every owner write keeps the copy (number, name, type; trade name leaves the version; address PATCH; 409 NOT_BUSINESS, 422 FEATURE_OFF; off = ADR-474 mirror only); the second step on a printed change once set up, not on the trade name; the setup `identity` block (an ID never in the answer) and TAX_IDENTITY without TAX_DETAILS_REQUIRED; the drift count by field and 404 off.
- `server/src/__tests__/routes-one-business-identity-prisma.test.ts` (test:db): write-through, identity PUT and address PATCH keep the copy on Postgres; `identityRows` reads it.
- Not covered: the accountant's door with the copy (the same `writeTaxIdentity` path, no second step).

## MUT-1959: literal i18n keys resolve to strings
- `src/hosted/i18n/__tests__/keyCollisions.test.ts`: every literal `t('hosted.…' | 'common.…')` key in `src/hosted` that exists in ar, en or he holds a string, never an object (catches a key used as text that also became a parent of other keys). Failed before the fix on `hosted.issue.notes`.
- QA: `@portal.issuing.drawer-notes-label` (the drawer's Notes field labelled in Arabic, no console warning).

## MUT-1958: a client's country is asked once
- Server `routes-customer-tax-id.test.ts`: a country-only PATCH audits `country` only and keeps the tax number.
- Portal `customerFormCountry.test.ts`: the details form saves Israel as IL (from Australia, from none), and a client abroad left alone sends no country. `IssueForeignCurrency.test.tsx`: Abroad is a pick then Save; the save is `{ country }` only.
- QA: `@portal.issuing.client-country-set-in-details` and `@portal.issuing.client-country` (written, not run).

## Reconcile before one business identity (MUT-1963, 2026-12-14)
- `server/src/business-identity/__tests__/reconcile.test.ts`: equal → nothing; empty owner filled; with documents the latest printed value wins either way; an accountant's later change → review; without documents the later write wins and the address goes to the issuer; a partnership equals LICENSED; an issuer without an address takes the owner's.
- `server/src/__tests__/routes-one-business-identity.test.ts` (the reconcile): a dry run writes nothing; the run fills the ID and the address, stamps no `fieldChanges`; a second run changes nothing; the issued document reads byte-identical; drift 0 after; a tie goes to the issuer and a newer identity wins; the answer never holds a number; 404 without CLIENT_IDENTITY, 200 with the flag off.
- `server/src/__tests__/routes-one-business-identity-prisma.test.ts` (test:db): the reconcile on Postgres in one transaction; the issued document unchanged; `identityRows` carries the latest document's snapshot.
- **MUT-1948 + MUT-1964 (2026-12-14):** `BusinessDetailsGroups.test.tsx` (read-first groups with no footer; an empty group opens by itself; the setup's gaps open their groups and make one summary that shrinks as fields fill; the type is one menu row and the track's (i) links go to `TRACK_INFO_URL` in a new tab with no explainer line; a type switch keeps the typed ID, sends only what the final type takes and switching back finds it; Cancel redraws; offline keeps Save off; flag off: no address group; flag on: the address group opens by itself, a half address says Required and sends nothing, the PATCH carries If-Match and the country, D5 pre-fills the legal name unsaved, the second-step refusal shows its prompt and keeps the typing), `identityGroups.test.ts` (gap-to-group map, which groups open, fact rows per type, `patchTakenBy`, the Tax Authority links), `InvoicingSteps.test.tsx` (contact step: done rows with the dealer's ID masked, only the contacts saved, Complete and Edit open Business details and count `invoicing_identity_*`, the letterhead shows a company number in full, flag off is as before), `BusinessType.test.tsx` and `direction.test.ts` updated for the read-first form, `analytics-taxonomy.test.ts` pinned at 2.153.0. QA specs written and not run: `business-details.spec.ts`, four in `invoicing.spec.ts`.

## Local flags mirror production (MUT-1950, 2026-12-14)
- `server/src/env/__tests__/prod-flags.test.ts`: variable and tfvars parsing, every env-mapping pattern, requires, the drift test (unmapped Terraform flag, stale table entries, next-release names), the generated file loads through `loadConfig`, telemetry off, stand-ins applied, portal mirror, no secret.
- `server/src/env/__tests__/flag-layers.test.ts`: layer order and precedence, the startup line (match, differences with origin, next release, no file).

## Issue refusals visible (MUT-1952 part 1, 2026-12-14)
- `src/hosted/data/__tests__/issueRefusals.test.ts`: every code the server raises on the issue path (read from its sources) has an entry; keys exist in ar/en/he; reason before code; unknown falls to the general message.
- `src/hosted/components/__tests__/IssueRefusalVisible.test.tsx`: a 422 shows the line, in focus, and keeps the draft; own-message code; tax-details refusal with no card falls back to the line; 502 Tax Authority outage visible.
- `server/src/__tests__/issuing-refusal-log.test.ts`: a 4xx logs code, reason, request id and no personal data; a success logs nothing.
- QA (not run): `@portal.issuing.refusal-visible`.

## One business identity across the suite (MUT-1970, ADR-557, 2026-12-14)
- `server/src/__tests__/routes-partner-business-identity.test.ts`: scopes in the vocabulary and both sets; flag off = 404 on read, write and feed; the read by service token, org key and delegated token (full address, withholding number, a dealer's printed ID whole), a key without the scope 403, another profile / another app's connection 404, bad or missing token 401; the write by the owner's delegated token (marks, audit `via`, version + 1), refused for the service token and org key (OWNER_TOKEN_REQUIRED), a non-owner (NOT_OWNER), a stale version (409, nothing written), a missing If-Match (422), a bad company number (422, nothing written); with invoicing set up the printed fields need the signed step (403 TWO_STEP_REQUIRED, nothing written; with it the issuer copy follows; a non-printed field needs none); the events: one per connected app, at least once until the cursor moves; MTB3A's own doors (owner Business details, address PATCH, PUT /v1/issuer, the accountant's door) each record one; the store records none for a disconnected app; the drift job's `partnersLagging`; provisioning with details (created with them, owner marks, refused body creates nothing, existing tenant keeps its details, off 422 FEATURE_OFF).
- `server/src/__tests__/malafat-brand-pack.test.ts` (MUT-1740, flag on): the pack's address no longer counts (address missing); after the address is written through MTB3A every language prints it, with the pack's contacts, style and footer.
- `server/src/__tests__/routes-partner-business-identity-prisma.test.ts` (test:db): the version and events in the writers' transactions on Postgres; the cursor's delivery stamp; the lag count; a disconnected app gets nothing; provisioning with details. Ran against a scratch DB (migration applied, `prisma migrate diff` clean); also `prisma-account-purge-catalog.test.ts`.
- Updated: `routes-mthool-partner.test.ts`, `routes.test.ts` (optional scopes), `store-guard.test.ts` (operator list), `routes-one-business-identity.test.ts` (drift answer).
- MUT-1952 part 2: `src/hosted/data/__tests__/issueRefusals.test.ts` (every server code has an entry; GENERIC_CODES empty; help routes; manual number on every allocation refusal; held never offers issue without a number; analytics codes), `issueHelp.test.ts` (targets, draft text, approved-hold match), `components/__tests__/IssueRefusalActions.test.tsx` (held choices, cancel, manual number, approved one-tap re-send with held key, Ask to accountant / support / both, retry of the failed side, outage Try again with the same key, closed month, connect link), `IssueRefusalVisible.test.tsx` (lines from the deck), `pages/client-books/__tests__/ClientHolds.test.tsx` (the desk's panel, confirm, disabled without canWrite, Not saved), `server/src/__tests__/routes-client-allocation-holds.test.ts` (the owner's message and push per decision, owner's language, silent while conversations are off). QA specs `qa/specs/portal/issue-refusals.spec.ts` written, not run.

## Next step after money, portal (MUT-1957 T2, ADR-558)
- `src/hosted/data/__tests__/nextStep.test.ts`: card kind per state (NONE and no answer show none), the WAITS lines and MUT-1952 reason keys, the place links, closed-list analytics properties (no amount, name, number or id), the Issue answer.
- `src/hosted/components/__tests__/NextStepResult.test.tsx`: ISSUED, OFFER (Later, Issue through Issue all, Issue opening the issue flow, a refused Issue), WAITS (To issue, tax invoice first, Without document link, a refusal message), NEEDS_CUSTOMER (the seam), NONE, the one-button footer.
- `RecordPaymentDrawer.nextStep.test.tsx`, `SettleClientDrawerApply.test.tsx`, `IncomeCaptureDrawer.test.tsx`, `RecordPaymentDrawer.bundleReceipt.test.tsx`, `DocumentsDue.test.tsx`: each money-in path ends in the card; a dollar owed gets the control; the setting travels as `offerAfterSaving`; the control left on sends no `issue`.
- Release-QA: `portal.income-next-step.*` (8 scenarios, written, not run).

## List search and filters, server (MUT-1988)
- `server/src/repositories/__tests__/store-contract-list-search.ts` (Memory and Postgres): expense search over title, notes, vendor, supplier name key (tashkeel folded), Arabic, Hebrew, Arabic-Indic amounts, literal `%` and `_`; `paidWith`, supplier and amount-range filters combined; stable paging with totals equal to the pages; receivable search, posting-date window, gross range and the bounded count.
- `store-contract-issued-states.ts`: the gross range in the list and in the counts.
- `server/src/__tests__/routes-list-search-filters.test.ts`: every new param on the three routes and combined with the existing filters, the 422s, `count=only` equal to the pages, an accountant (receipted only) and a firm submitter (own rows) searching, `section_tools` in /v1/me.
- `scripts/__tests__/analytics-taxonomy.test.ts`: contract 2.156.0 pinned; the three new phone events.
- No release-qa flow: the phone scenarios (MUT-1989, MUT-1991) cover it.

## Suppliers list, server (MUT-1990)
- `store-contract-list-search.ts` (Memory and Postgres): count and last date per supplier, newest first with id tiebreak, paging without gaps, deleted and typed-only expenses excluded, another profile never leaks, a submitter's own rows, the accountant receipt filter, name-key search (Arabic, Hebrew, legal suffix).
- `routes-suppliers.test.ts`: the route, `q`, cursors (own envelope), 422s, an accountant's counts.
- Route matrices and `firm-roles.test.ts` list the new read.
- No release-qa flow: `ios.expenses.tabs-suppliers` (MUT-1991).

## File on a conversation message, server (MUT-1714)
- `store-contract-thread-files.ts` (Memory and Postgres): start, complete once, attach in the message's transaction (not READY, someone else's, another thread's, unknown, second message: refused and nothing written), files of a thread by message, unsent files before a cut-off and their delete, the scan claim and verdict over the table.
- `routes-accountant-thread-files.test.ts`: both sides start, complete and send; the receipt rules (type, 10 MB, name); stranger and other profile 404; block 403; ended 409; no bucket 503; UPLOAD_INCOMPLETE and UPLOAD_MISMATCH; text or a file; Idempotency-Key replay; scan gate (checking, ready, blocked, quarantine); unsent file visible to its uploader only; daily prune; audit ids only; records file and its bytes route (owner and co-owner, stranger 404); the switch off.
- `routes-usage-prune.test.ts`, `store-guard.test.ts`, `route-security.test.ts`, `analytics-taxonomy.test.ts` (2.157.0 pin) updated.
- No release-qa flow here: `portal.conversations.attach-file-both-ways` (MUT-1999) and `ios.conversations.attach-photo` (MUT-2000).

## form101_sent push, server (MUT-1995)
- `routes-form-101-employee.test.ts`: lock sends one push per owner device (kind and ids in `data`, name only in the line), nothing when the owner's notices are off, nothing while FORM_101 is off.
- `event-push.test.ts`: copy in ar/en/he with and without a name, the gate sends it once.
- Catalog 1.11.0 and analytics 2.158.0 pins. No release-qa flow: no user-visible flow on the server; the phone's tap is checked in MUT-1907's QA run.
- Accountants (2026-12-14): an accountant with an ACTIVE grant gets it, one with a grant elsewhere or an ended grant does not, the accountant's own notices switch is honoured, a co-owner who is also an accountant hears it once.
- **MUT-2004 (ADR-566): a hold knows its entry.** `store-contract-issuing.ts`: entry kept, null for old holds, `openHoldsForEntries` newest first, open only, per profile. `routes-client-allocation-holds.test.ts`: Issue all held → heldKey and entry (owner, desk, list `hold`, `issueAll`); drawer from entry keeps it; second Issue all skips (no Tax Authority call, one hold); approved re-send dated today, CONTINUE once, ISSUED; not approved / other entry / unknown key → 409, nothing issued; manual number cancels first, refusal keeps the hold; settle batch carries heldKey. `issueHelp.test.ts`: `approvedHoldFor` by entry first. Release-QA: none here (the portal ticket MUT-864 records the Issue all flows).
- 2026-12-15 MUT-2001: `store-contract-accountant-requests.ts` (memory; Postgres via test:db), `routes-accountant-requests.test.ts` (404 off, approval, same 202, accept per profile, decline cool-off, cancel/resend, desk invites, keyset, Add client option A, block).
- 2026-12-15 MUT-2002: `invitesRules.test.ts`, `acceptRequestRules.test.ts`, `DeskInvites.test.tsx` (tab, count, filters, row actions, send drawer, 429, gate, `?invite=`), `AcceptRequest.test.tsx` (Home card, drawer, owned profiles, shared and full, accept, decline, analytics, root link), `filters.test.ts` (invites and request keys). Release-QA specs written, not run: `portal.client-books.request-existing-client`, `.invites-list`, `portal.home.accept-request`.


## Income backing, server (MUT-2027)
- **MUT-2027 (ADR-619).** `income/__tests__/amount-backing.test.ts`: the AC2 table (no document TO_ISSUE / WITHOUT_DOCUMENT, 305 taken, partly paid by a 400, settled, 300 BILLS, cancelled 300, credit note and CREDITED, write-off, issued elsewhere, a 320 on the Owed's payment, lump-sum share, overdue either side of midnight Asia/Jerusalem, multi-currency, QUOTE `skipIf` the enum lacks it, Received with 320 / 400 against a 305 / later payment line / reversed). `routes-income-backing.test.ts`: receivables, payments and entries routes; not for invoice; personal profile carries no `backing` on any route; the report counts and writes nothing. `store-contract-issuing.ts`: `linkedDocuments` (memory + Postgres). Release-QA: none here (MUT-2030 records `portal.income.backing-*`).


- **MUT-2035 (ADR-567): business state words.** `BusinessTerms.test.tsx` (business + flag, personal, no flag, ar/he words); `glossary-lint.test.mjs` (overlay holds no replaced word and only dictionary keys); `routes-list-search-filters.test.ts` (`business_terms` in features); qa `portal.business-terms.business-words` (written, not run: sprint mode). Phone: `test/presentation/l10n/business_terms_test.dart`, `test/l10n/glossary_test.dart`.

## Decision Index generator (ADR cleanup, 2026-12-15)
- `scripts/__tests__/decisions-index.test.ts`: number, title, status and date from each heading; a status written after a date on the same line; amendment headings skipped; duplicate numbers and missing Status lines named; pipes escaped; only the marked block replaced; a file without markers refused. No release-qa flow: no user-visible surface.
## Expense backing and deductible VAT, server (MUT-2029)
- **MUT-2029 (ADR-620).** `expenses/__tests__/backing.test.ts`: each kind's proof and deductibility, no receipt / waived / rejected, a tax invoice alone, several kinds, bills TO_PAY/PARTLY_PAID/PAID with credits, the To review suggestion (business only). `summaries/__tests__/vat-summary.test.ts`: the split adds up to input, unrecorded and sales never count. `routes-bills-business.test.ts`: expense backing and Needs receipt agree, bill states, VAT summary split and rows, To-review `suggest`, personal profile has no backing. `store-contract-document-first.ts`: a tax invoice alone stays on Needs receipt; `kindsOf` (memory + Postgres). Release-QA: none here (MUT-2030 records `portal.expenses.backing-*`).
## Owed VAT included / Plus VAT, server (MUT-2028)
- **MUT-2028 (ADR-621).** `income/__tests__/owed-vat.test.ts`: no choice / no rate = today's Owed; included ₪1,180 → 1,000 + 180; plus $4,250 → 4,250 + 765; rounding; the $4,250 plus-VAT Owed composes a $5,015 invoice; ₪1,180 included → VAT 180; partly credited pro rata; every gross 0.01–50.00 lands exactly both ways; the rate per dealer type and date (exempt, personal, none); the D2 default. `routes-owed-vat-mode.test.ts`: plus VAT stored and issued at 1,180, /v1/me remembers the last choice, included, no choice, exempt never asked, personal unchanged, 422 on Received, Owed VAT not output VAT until its tax invoice. `store-contract-capture.ts`: the column and `lastOwedVatModes` (memory + Postgres); `store-contract-mut483.ts`: creditsIn carries the mark. Release-QA: `portal.income.owed-plus-vat`, `owed-vat-included`, `owed-exempt-no-vat` belong to the portal half.
## Decision Index generator (ADR cleanup, 2026-12-15)
- `scripts/__tests__/decisions-index.test.ts`: number, title, status and date from each heading; a status written after a date on the same line; amendment headings skipped; duplicate numbers and missing Status lines named; pipes escaped; only the marked block replaced; a file without markers refused. No release-qa flow: no user-visible surface.
- **MUT-2035 (ADR-567): business state words.** `BusinessTerms.test.tsx` (business + flag, personal, no flag, ar/he words); `glossary-lint.test.mjs` (overlay holds no replaced word and only dictionary keys); `routes-list-search-filters.test.ts` (`business_terms` in features); qa `portal.business-terms.business-words` (written, not run: sprint mode). Phone: `test/presentation/l10n/business_terms_test.dart`, `test/l10n/glossary_test.dart`.
## Income backing, server (MUT-2027)
- **MUT-2027 (ADR-619).** `income/__tests__/amount-backing.test.ts`: the AC2 table (no document TO_ISSUE / WITHOUT_DOCUMENT, 305 taken, partly paid by a 400, settled, 300 BILLS, cancelled 300, credit note and CREDITED, write-off, issued elsewhere, a 320 on the Owed's payment, lump-sum share, overdue either side of midnight Asia/Jerusalem, multi-currency, QUOTE `skipIf` the enum lacks it, Received with 320 / 400 against a 305 / later payment line / reversed). `routes-income-backing.test.ts`: receivables, payments and entries routes; not for invoice; personal profile carries no `backing` on any route; the report counts and writes nothing. `store-contract-issuing.ts`: `linkedDocuments` (memory + Postgres). Release-QA: none here (MUT-2030 records `portal.income.backing-*`).
## Expense backing and deductible VAT, server (MUT-2029)
- **MUT-2029 (ADR-620).** `expenses/__tests__/backing.test.ts`: each kind's proof and deductibility, no receipt / waived / rejected, a tax invoice alone, several kinds, bills TO_PAY/PARTLY_PAID/PAID with credits, the To review suggestion (business only). `summaries/__tests__/vat-summary.test.ts`: the split adds up to input, unrecorded and sales never count. `routes-bills-business.test.ts`: expense backing and Needs receipt agree, bill states, VAT summary split and rows, To-review `suggest`, personal profile has no backing. `store-contract-document-first.ts`: a tax invoice alone stays on Needs receipt; `kindsOf` (memory + Postgres). Release-QA: none here (MUT-2030 records `portal.expenses.backing-*`).
- **MUT-2029 (ADR-620).** `expenses/__tests__/backing.test.ts`: each kind's proof and deductibility, no receipt / waived / rejected, a tax invoice alone, several kinds, bills TO_PAY/PARTLY_PAID/PAID with credits, the To review suggestion (business only). `summaries/__tests__/vat-summary.test.ts`: the split adds up to input, unrecorded and sales never count. `routes-bills-business.test.ts`: expense backing and Needs receipt agree, bill states, VAT summary split and rows, To-review `suggest`, personal profile has no backing. `store-contract-document-first.ts`: a tax invoice alone stays on Needs receipt; `kindsOf` (memory + Postgres). Release-QA: none here (MUT-2030 records `portal.expenses.backing-*`).
## Owed VAT included / Plus VAT, server (MUT-2028)
- **MUT-2028 (ADR-621).** `income/__tests__/owed-vat.test.ts`: no choice / no rate = today's Owed; included ₪1,180 → 1,000 + 180; plus $4,250 → 4,250 + 765; rounding; the $4,250 plus-VAT Owed composes a $5,015 invoice; ₪1,180 included → VAT 180; partly credited pro rata; every gross 0.01–50.00 lands exactly both ways; the rate per dealer type and date (exempt, personal, none); the D2 default. `routes-owed-vat-mode.test.ts`: plus VAT stored and issued at 1,180, /v1/me remembers the last choice, included, no choice, exempt never asked, personal unchanged, 422 on Received, Owed VAT not output VAT until its tax invoice. `store-contract-capture.ts`: the column and `lastOwedVatModes` (memory + Postgres); `store-contract-mut483.ts`: creditsIn carries the mark. Release-QA: `portal.income.owed-plus-vat`, `owed-vat-included`, `owed-exempt-no-vat` belong to the portal half.

## Layout C lists, server (MUT-2069)
- `issuing/__tests__/billing-documents.test.ts`: the rule per type and case (cancelled 300, 320/400 on a bill, paying a billed Owed, credit note, quote), lump-sum share, `paidBy` order.
- `routes-issued-billing.test.ts`: AC1 set and unchanged list without the param, AC2 `paidBy` with display numbers, AC3 state filters and counts over the set, AC4 settlement agrees with the Owed's backing, 422 on `billing=false`.
- `store-contract-issuing.ts` (memory and Postgres): the billing set, counts, state filter, another profile, `paidByOf` incl. a linked receipt and a lump sum over two invoices.
- `store-contract-bills.ts` + `routes-bills-business.test.ts`: a paid bill's expense under `withDocument` / `receipt=with` with the bill's tax invoice, Needs receipt unchanged.


## MUT-2030 (portal Income and client page, layout C)
- `incomeDocumentRows.test.ts`: state word per settlement, Overdue/Due chips, left of a partly collected, receipts in the row, segment to server state, bucket rule.
- `incomeViews.test.ts`: layout C chips, legacy Owed/Received to Documents, segment kept in the address.
- `IncomeDocuments.test.tsx`: To collect / Collected / All from old links, `billing=true` sent, chips instead of words, left line, segment in URL + `money_list_viewed`, buckets on All only + `money_bucket_opened`, empty words, client page, flag off unchanged.
- QA: `qa/specs/portal/income-documents.spec.ts` (5 features), written, not run (sprint mode).
- **MUT-2029 (ADR-620).** `expenses/__tests__/backing.test.ts`: each kind's proof and deductibility, no receipt / waived / rejected, a tax invoice alone, several kinds, bills TO_PAY/PARTLY_PAID/PAID with credits, the To review suggestion (business only). `summaries/__tests__/vat-summary.test.ts`: the split adds up to input, unrecorded and sales never count. `routes-bills-business.test.ts`: expense backing and Needs receipt agree, bill states, VAT summary split and rows, To-review `suggest`, personal profile has no backing. `store-contract-document-first.ts`: a tax invoice alone stays on Needs receipt; `kindsOf` (memory + Postgres). Release-QA: none here (MUT-2030 records `portal.expenses.backing-*`).

- **MUT-2035 (ADR-567): business state words.** `BusinessTerms.test.tsx` (business + flag, personal, no flag, ar/he words); `glossary-lint.test.mjs` (overlay holds no replaced word and only dictionary keys); `routes-list-search-filters.test.ts` (`business_terms` in features); qa `portal.business-terms.business-words` (written, not run: sprint mode). Phone: `test/presentation/l10n/business_terms_test.dart`, `test/l10n/glossary_test.dart`.

## Desk books band (MUT-2071)
- `summaries/__tests__/books-balance.test.ts`: TI only, PR only, PR partly then fully covered, cancelled PR, credits and write-offs, an Owed once, two currencies, VAT blocks.
- `routes-books-balance.test.ts`: TI + PR, 320s on the PR, receipt on the TI, a period before the documents, VAT lines equal `/v1/summaries/vat`, accountant under the grant, personal 409, exempt dealer.
- `ClientBooksBalance.test.tsx`: `booksLines`, the band per currency, exempt, flag off and personal client unchanged with no read, We owe strip overdue-only, error leaves it out.
- Release-QA: `portal.client-books.accountant-terms`, `portal.client-books.receivables-follow-books`.

## MUT-1999 file on a conversation message, from a document in MTB3A and the portal (layout B)
- Server `routes-accountant-thread-file-sources.test.ts` (14): the list for both sides (the thread's profile only, clean only, newest first, kind and cursor, 404 for a stranger or another profile's accountant, 409 once access ended, 403 for a blocked accountant); the copy (READY and clean at once, under the thread-files prefix, sent as `fileId`, opened by the other side with no second scan, audit without the name, 404 for another profile's file, a file still checking, an infected one, a deleted one, a made-up id and an object replaced since its scan, 429 with Retry-After, 503 without a bucket). `store-contract-thread-files.ts`: a copied file starts READY and CLEAN, attaches to a message. `route-security.test.ts` lists the four routes; analytics pin 2.160.0.
- Portal `ConversationFiles.test.tsx` (25): the plus menu (two rows, Escape, absent when ended or blocked); a file from the computer (preview with one line, Send uploads and sends once, a file alone, Back, several files one message each, five at most, over 10 MB, wrong type, a failed send retries without a second upload and with the same key, ended mid-upload); a document in MTB3A (list with type, day and size, pick then Send without upload, empty, paging, a document gone, Back); the bubble (ready opens large with Download, checking, blocked, an image as a picture, no empty text line); the accountant's routes; a text-only message says has_file false. `conversationFiles.test.ts`: the pick plan, sizes, checking.
- Release QA (written, not run): `accountant-threads` features attach-file-from-computer, attach-document-from-mtb3a, attach-several-files, attach-file-refused, accountant-attaches-file.

## Quotes and conversions, server (MUT-1975, ADR-627)
- Pure: `issuing/__tests__/quote.test.ts` (status precedence, valid-until, filters, labels, shareOf N8, convertStartOf N1/N2, amendmentOf, convertRefusal), `compose-fx`, `ledger-plan`, `settlement`, `document-states`, `usage/pure` (never metered or capped), pack contract and fixture (QUOTE, quoteTargets, statutory types), `statements/tags` (N2 quote reference), `issuing/pdf/__tests__/quote.test.ts` (he/ar/en × 3 styles, expired and cancelled marks, the per-quote row).
- Routes (memory): `routes-issuing-quote.test.ts`: issue, own series and starting number, D6, exempt dealer, FEATURE_OFF and the rules read, preview, Starter never capped by quotes and a conversion capped at 3 of 3, cancel (CX, ALREADY_CANCELLED, replay, NOT_CANCELLABLE), list and counts by quote state in the profile's day, uniform file byte-identical, convert FULL as quoted / amended (outcome required), 50% then the rest, share returned by a cancelled request or a full credit (not a partial one), mismatch/target/not-a-quote/cancelled refusals, exempt receipt (N6 default), expired converts, events log, the client statement.
- Stores and Postgres: `store-contract-issued-states.ts` gains quotes (filters, counts); `store-prisma-issued-states.test.ts` checks the view's quote columns; `store-prisma-quotes.test.ts` (memory and Postgres): conversion records, QUOTE_CHANGED, refusals, view parity for partly/converted, two racing 60% and two racing FULL conversions, insert-only triggers, FOR UPDATE allowed, the CHECKs.
- Analytics: `analytics-taxonomy.test.ts` pins 2.161.0.
- Not yet: the phone's release-qa specs; the portal's are written (below), not run.

## Quotes and conversions, portal (MUT-1975, ADR-627)
- Pure: `data/__tests__/quotes.test.ts` (quotesOn, targets and issuability from the rules, shareOf N8, valid-until +30 and the 365-day rule, valid_days / quote_age / quote_delta_pct buckets, conversion event properties never carrying the note or an amount, the start as editable lines, shareText, conversionDelta), `issuedStatus.test.ts` (the five quote states; open is plain words), `issuedActions.test.ts` (Convert main while something remains, Send first while unsent, Cancel quote last, converted/cancelled, issues elsewhere, accountant), `stateLabel.test.ts` (Until <day month>, Levantine months), `issuedListQuery.test.ts` (quotes/quoteState in the URL and the query, counts without any chip), `planUsage.test.ts` (a quote is never capped), `issueRefusals.test.ts` (each quote code its own line), `issuedDocumentAction.test.ts` (convert, cancel_quote, quote states).
- Components: `QuotePortal.test.tsx` (the quote page: open, partly converted with remaining, conversions with outcome/delta/note and a struck-through Returned share, converted, Cancel quote in place; Convert: targets only from the rules, locked client, FULL start lines, 50% share line, Why did it change? only after a change and Issue waiting for it, outcome and note sent, QUOTE_CHANGED reloads the start, SHARE_EXCEEDS_REMAINING under the field; a converted document's From quote; issuing a quote: Valid until +30, Not a tax document, no meter, valid_days), `IssuedDocumentsList.test.tsx` (Quotes chip only while on, its total, docType QUOTE, quote states and quoteState), `LedgerCard.test.tsx` (From quote QT-0007 · 50% on the statement row).
- Release QA (`qa/features/portal/issuing.yaml`, `qa/specs/portal/quotes.spec.ts`, fake API): quote-issue, quote-unlimited-starter, quote-convert-full, quote-convert-partial, quote-convert-negotiated, quote-share-returned, quote-starter-cap-convert. Written, not run yet. quote-expired (the PDF's mark), quote-exempt (N6) and quote-not-in-vat stay with the server's tests.


## Notification bell, portal (MUT-2084)
- Pure: `notifications/__tests__/notificationRules.test.ts` (where each kind leads, no profile leads nowhere, known reminders).
- Component: `shell/__tests__/NotificationBell.test.tsx` (no bell without business_home, dot not count and its name, no dot when read, open and Escape returns focus, row target + read mark + dot clears, empty, Try again, the approved row lines for inquiry, accepted invite and receipts requested with the accountant's name, MUT-2061 copy).
- Server (MUT-2084): `routes-notifications.test.ts` names the accountant on an accepted invite from the grant, leaves out a key with no grant and a revoked grant's row; the store contract returns `eventKey`.
- Release QA: `qa/features/portal/shell.yaml` `bell`, spec `@portal.shell.bell` (passed once on a hosted preview build).

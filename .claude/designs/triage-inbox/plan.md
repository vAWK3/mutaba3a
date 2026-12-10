# MUT-1444 Plan: one To review for everything that arrives untyped

Planner (epic-ops), 2026-12-08. Shape: `shape.md`. Research: `research.md`. UX and wireframes: `ux.md`,
`wireframes.html` (ux-architect). Branch `plan/mut-1444` off mac-main d060b9357. The layout waits for Basel's pick;
the server plan below does not depend on it.

## What exists (mac-main d060b9357)

| Source | Waiting record | Routes | Portal / phone |
|---|---|---|---|
| Scan, upload, share, email-in | `ExpenseReceipt.filingStatus = TO_REVIEW` (`source` UPLOAD/EMAIL, `captureHint`, `suggested`, `readStatus`, `contentSha256`) | `/v1/receipts*` (approve, file, move, refile, delete, counts) | Expenses › To review (`ReceiptsGallery`, `ReceiptReview`) / `receipts_tab`, `receipt_review_sheet` |
| Invoice copies (POS/ERP) | `income_invoices` To review (MUT-507) | `/v1/income-invoices*` incl. `move-to-receipts` (one-way re-route) | Income › Invoices / `RecentInvoicesStrip` |
| Statements | `BankStatementRead.status = REVIEW` (dark, BANK_STATEMENTS) | `/v1/bank-statements/reads*`, `/confirm`, `/confirm/undo` | `/expenses/statements/$readId` / `statement_screen` |
| Typed capture, no profile | `InboxEntry` (user-owned, ADR-048) | `/v1/inbox*`, `file-as-expense`, `file-as-income` | phone only (Recent › To file) |
| Claude (MCP) | none yet: writes straight to a profile or `InboxEntry` (`captureSource = 'mcp'`); MUT-1391 plans a batch review | `mcp/write-tools.ts` | MUT-1392 / 1393 planned |
| Cheques by email | none yet: MUT-1483 plans to-confirm records `classifiedAs` RECEIVED / ISSUED / UNSORTED | planned `/v1/cheques/to-confirm*` | MUT-1415 / 1480 planned |
| Gaps after filing | Books check findings R1–R7 | `/v1/books-check*` | `/p/:id/check` / `books_check/` |

## Technical decisions (planner, RULES §3)

1. **No new waiting table.** Each source keeps its own record, write routes and review drawer. The inbox is a
   **read model**: one adapter per source (`server/src/review/sources/*.ts`, Adapter pattern, same interface:
   `list(scope, cursor, limit)`, `count(scope)`, `toRow(record)`), merged by `arrivedAt desc, id`. A new source
   (MUT-1391 batches, MUT-1483 cheques) registers an adapter in its own ticket; no inbox change needed.
2. **One row shape** (`ReviewItem`, OpenAPI component): `id` (`<source>:<uuid>`), `source` (SCAN | UPLOAD | EMAIL |
   SHARE | POS | STATEMENT | CLAUDE | CAPTURE), `kind` (RECEIPT | BILL | TAX_INVOICE | INVOICE_COPY | CHEQUE |
   STATEMENT | BATCH | ENTRY | UNKNOWN), `direction` (IN | OUT | UNKNOWN), `profileId` (null for person-level
   items), `read` {party, amountMinor, currency, date} (each nullable; money keeps its currency, ADR-004),
   `readState` (READING | READ | FAILED), `missing` (ordered codes: DIRECTION, PROFILE, AMOUNT, DATE, PARTY,
   PAID_HOW; the first is the row's one chip), `alsoIn` {profileName} (MUT-1363, name only), `rows` (statement/batch
   count), `arrivedAt`, `opens` {kind, id} (which existing review the client opens), `version`.
3. **Scope.** `GET /v1/review?profileId=&direction=&kind=&cursor=&limit=`: the profile's items (receipts, invoice
   copies, statement reads, later cheques and batches) plus the caller's own `InboxEntry` rows (profile null, missing
   PROFILE) when the caller can write expenses or payments in that profile. Accountants: 404 (ACCOUNTANT_EXCLUDED;
   they never see items before confirm). Firm SUBMITTER: own uploads only, as receipts today. Co-owners never see
   another owner's InboxEntry (user-owned by construction).
4. **One count.** `GET /v1/review/counts?profileId=` → `{total, unknownDirection, byDirection {IN, OUT}}`, one
   indexed count per source. Home's existing `receiptsToReview` and `unsorted` stay for old clients; new clients read
   this.
5. **Re-route without re-upload.** `POST /v1/review/{itemId}/route {direction?, kind?, profileId?}` (If-Match,
   Idempotency-Key): receipt → invoice copy (new, mirror of the existing `move-to-receipts`), invoice copy → receipt
   (existing), receipt or invoice copy → another profile (existing receipts move; invoice copies get the same), and,
   when MUT-1483 has landed, UNSORTED cheque → RECEIVED / ISSUED. The file is copied once under the target profile's
   prefix (as `move-to-receipts` does), the read and edits travel, the scan is metered once (never again on route),
   the old record is soft-deleted in the same transaction. 409 `REVIEW_ITEM_CHANGED` on a stale version.
6. **Bulk confirm** reuses each source's own approve (`/v1/receipts/{id}/approve`, `/v1/income-invoices/approve`
   already takes many). `POST /v1/review/confirm {items: [{id, version}]}` answers per item (207-style body, as
   income-invoices approve), only for rows with `missing = []`; rows with a gap are refused per item
   (`REVIEW_ITEM_INCOMPLETE`). Statements and batches are never bulk-confirmed from the list (they open their review).
7. **Local mode (signed out).** The route runs in the browser store with the sources that exist there (none of
   receipts/OCR/email; statements are hosted only): it answers an empty list and zero counts, so clients need no
   branch. Store contract test.
8. **Flag** `REVIEW_INBOX` (Terraform `review_inbox`, default false): off → `/v1/review*` 404 before auth and
   clients keep today's views. `/v1/me` `features` names it.
9. **Analytics** (client events; contract entries added in the server ticket, minor bump on the version current at
   build time, 2.56.0 today): `review_opened {surface, count, unknown_count}`, `review_item_opened {source, kind}`,
   `review_item_confirmed {source, kind, direction, changed_kind, changed_direction, bulk}`, `review_item_rerouted
   {from_kind, to_kind, changed_profile}`, `review_item_dismissed {source}`. Never amounts, names or file text.
10. **ADR** (next free number at build; renumber at merge): "To review is one read model over every intake source;
    before the books = To review, in the books = Books check; re-route copies the file once and meters once".
    Amends ADR-048 (Unsorted entries are listed inside a profile's To review for people who can file there; still
    user-owned) and ADR-448 (invoice copies leave Income's own list when the flag is on, pending Basel Q4).

## The line with Books check (decides MUT-1422, MUT-1362, MUT-1421)

- **MUT-1422:** "How was it paid? · Later" (`paidWith` null on a business profile), bill past due, cheque with no
  image, paid with no document, חשבון עסקה with no קבלה: Books check rules R9+ over filed records. Not inbox rows.
- **MUT-1362:** the upload warning (MUT-1363, by `contentSha256` across the person's own profiles) is `alsoIn` on the
  review row; R8 (copies already saved) is Books check (MUT-1364). MUT-1365/1366 show `alsoIn` on the row (chip
  "Also in {profile}") instead of a separate dialog.
- **MUT-1421:** the reader's document kind becomes `ExpenseReceipt.documentKind` (its ticket adds the column) and
  feeds `kind`; correcting it in one tap is the route write (decision 5) when it changes direction, a field edit
  otherwise. A BILL confirms into Bills (existing createBill with receipt).
- **MUT-1483:** AC5's interim ("Income or expense?" inside In › To confirm) is replaced by a cheque adapter here:
  UNSORTED cheques show in To review with missing DIRECTION; RECEIVED ones keep MUT-1415's To confirm under To clear
  **and** appear in To review (pending the pick; under alternative B they stay only in To clear).
- **MUT-432 / MUT-1391-1393:** a "From Claude" batch is one row (`kind = BATCH`, `rows = n`) opening the batch review
  MUT-1392 already designs. MUT-1391 registers the adapter.
- **MUT-1369 / MUT-1358-1360:** a statement read in REVIEW is one row (`kind = STATEMENT`) opening the statement
  review; per-row profile choice stays inside it.

## Tickets

| # | Ticket | Repo | Build | Size | Depends on | Waits for |
|---|---|---|---|---|---|---|
| MUT-1489 | Server: To review read model over every intake source, one count, flag, analytics contract | mini-crm | opus (cross-repo contract, permissions over person- and profile-owned rows) | L | MUT-1418 (Done) | nothing |
| MUT-1490 | Server: re-route an item (direction, kind, profile) and bulk confirm without re-upload | mini-crm | opus (moves money-bearing records between tables; metering) | M | 1 | nothing (cheque branch after MUT-1483) |
| MUT-1491 | Portal: To review for in and out (Basel's pick) | mini-crm | sonnet | L | 1, 2 | Basel's pick; moments assets |
| MUT-1492 | Phone: To review for in and out (Basel's pick) | mutaba3a-flutter | sonnet | L | 1, 2 | Basel's pick; moments assets |

Release-QA: MUT-1491 adds `qa/features/portal/review.yaml` (`portal.review.*`), MUT-1492 `ios.review.*`; MUT-1489/1490
are proven by server tests (adapter contract table test per source, scope/permission matrix, route copy-once and
meter-once, bulk per-item answers, flag off = 404, local mode empty).

## Adversarial review (planner, /plan-eng-review checklist) and fixes

1. *`missing` drifting from what approve refuses.* Fix: each adapter computes `missing` with the same validator its
   approve route uses (exported from `receipts/approve.ts`, `income-invoices/approve.ts`); a table test asserts that
   an item with `missing = []` approves and one with a code is refused with the matching reason.
2. *Keyset across sources.* Each adapter reads `limit + 1` after the cursor `(arrivedAt, id)`; the merge takes `limit`;
   the cursor is opaque base64 of the last pair. Test: interleaved arrivals from three sources page without gaps or
   repeats.
3. *Person-level entries in a profile list.* An `InboxEntry` shows in every profile where the caller can file its
   kind (expenses:write for EXPENSE, payments:write for INCOME), never in an accountant's or submitter's view. Filing
   still uses `file-as-expense` / `file-as-income` (ADR-048 claim-by-delete). The portal has no filing drawer for
   these today: ticket 3 adds one (amount, date, note, profile prefilled).
4. *Re-route gates.* Receipt → invoice copy passes only where the invoice-inbox gate passes (business, owner or
   co-owner); otherwise the route answers the gate's own reason and the client hides that option. Profile moves
   only to profiles the caller writes in (existing receipts move rule).
5. *Statement reads expire after 7 days.* The row carries `expiresOn`; the adapter drops expired reads (they are
   already gone from the statements list).
6. *Counts cost.* One `count(*)` per source on existing indexes (`expense_receipts (organizationId, filingStatus)`,
   `income_invoices (organizationId, status)`, `bank_statement_reads (organizationId, status)`, `inbox_entries
   (userId)`); verify each index exists at build, add a partial index only where missing.
7. *Rollout.* Flag off keeps every old view. Flag on before tickets 3/4 ship changes nothing visible (no client reads
   it). `docs/operations/before-release.md`: switch on after QA of 3 and 4.

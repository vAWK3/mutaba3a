# MUT-1055 Books check — technical plan (epic-ops planner, 2026-12-02)

Inputs: `shape.md`, `research.md`, `ux.md` + `wireframes.html` (ux-architect), code read at mini-crm mac-main 8853d7a79 and mutaba3a-flutter main 52276344.
Every technical choice below is taken (RULES §3). Product shape waits on Basel's pick (one inbox item: alternative A/B/C + the name).

## Decisions (technical)

- **D1 · One engine, pure.** `server/src/books-check/engine.ts` exports `runBooksCheck(snapshot, {now, engineVersion}) → Finding[]`. No I/O inside; each rule in `server/src/books-check/rules/r1-copies.ts … r7-quality.ts`. Deterministic: same snapshot → same findings in the same order (sorted by rule, then subjectKey). No LLM, no third-party call inside a run (FX rates are read from our own table, D6). Reuses `server/src/expenses/similarity.ts` (amount/date look-alikes) and `server/src/vendors/keys.ts` (`vendorNameKey`, `scoreVendorName`, `FUZZY_SUGGESTION_FLOOR`). Rule code never imports Prisma.
- **D2 · Snapshot scope.** Per profile (organization): every live `ExpenseReceipt` with `filingStatus = TO_REVIEW`; every live receipt created in the last 13 months (for copies and pairs); every live expense with `occurredOn` in the last 13 months, with its receipts' ids and `approved`/`suggested` fields; live conversions in the same window; vendors and aliases. Field read order for a receipt: `approved ?? suggested`, any `source` (ocr, ai, pdf, qr) — a blank field is *unknown*, never a mismatch. Loader: `server/src/books-check/snapshot.ts` (`loadSnapshot(store, orgId, now)`), a repository port method `booksCheck.snapshot` in `ports.ts` with Prisma and memory implementations.
- **D3 · Confidence.** Two levels only: `EXACT` and `SUGGESTED`.
  - EXACT requires all of: one candidate only; amount equal in minor units in the same currency, **or** equal to a recorded conversion leg (a `Conversion` row within ±3 days whose leg equals the receipt total, or an original amount written in the expense notes, regex `(USD|EUR|GBP|JOD|\$|€|£)\s?\d+([.,]\d{1,2})?` either order); vendor equal (`vendorId`, `registrationKey`, or `scoreVendorName ≥ 0.9`); date inside the window; no dismissal.
  - Everything else is SUGGESTED: typing slips (transposed adjacent digits, ×10/×100 dropped decimal, |Δ| ≤ 1%), FX-rate matches (±2% at the expense date's rate), blank vendor, blank receipt date (window anchored on `receivedOn`, widened to −30/+3 days), more than one candidate (top 3 kept, ranked by amount distance, then date distance, then vendor score).
  - Only EXACT findings of rules R1, R2 and R5 enter **Fix all**. R3, R4, R6, R7 never do.
- **D4 · Rules** (window for R5/R2: expense date − receipt date ∈ [−3, +10] days; `occurredTime` on both sides narrows to ±90 minutes and breaks ties):
  - **R1 copies** — same `contentSha256` among live receipts of the profile. Keep: the FILED one, else the oldest. Action `DELETE_COPY` on the others. EXACT always.
  - **R2 same payment** — same `documentNumber` (normalised: digits and letters, upper case, prefixes like `INV-`/`Receipt-`/`Invoice-` stripped) + same vendor; or invoice and receipt with same vendor + total + currency + date. Action `FILE_TOGETHER`: if one is filed, file the other onto the same expense; else onto the R5 EXACT expense of either; else SUGGESTED "file both on approve". EXACT only on the document-number path.
  - **R3 unfiled** — a TO_REVIEW receipt that no R1/R2/R5 finding covers. Action `REVIEW` (opens review). Read failures land here too.
  - **R4 no receipt** — Business profiles only, expenses of the last 3 full months plus this month, not bill-posted, no receipt, not covered by an R5 candidate. One finding per expense; the views group them. Action `ADD_RECEIPT` (opens attach). *Pending Basel only through the pick (what the report says).*
  - **R5 receipt ↔ expense** — candidates: live expenses without a receipt (expenses with receipts only for R2). Action `FILE_ONTO`.
  - **R6 duplicate expenses** — `similarity.matchScore` pairs with same currency + amount, dates ≤ 3 days apart, vendor `similar`; never bill-posted. Keep the one with a receipt, else the older. Action `DELETE_EXTRA`. Always SUGGESTED.
  - **R7 quality** — (a) no category: action `SET_FIELD{categoryId}` when `Vendor.lastCategoryId` exists, else `OPEN_EXPENSE`; (b) no vendor but the filed receipt has `vendorName`: `SET_FIELD{vendor}`; (c) receipt shows VAT, expense has `vatTreatment` none/null: `SET_FIELD{vat…}` from the receipt; (d) expense amount ≠ filed receipt total, same currency: `SET_FIELD{amountMinor}` (153.00 → 153.03). Always SUGGESTED. Never on bill-posted expenses.
- **D5 · Storage.**
  - `BooksCheckRun` (id, organizationId, trigger `BATCH|ON_DEMAND|MONTH_CLOSE`, uploadBatchId?, status `RUNNING|DONE|FAILED`, engineVersion, counts Json `{byRule, exact, suggested}`, startedAt, finishedAt, requestedByUserId?). Unique `(organizationId, uploadBatchId)` where uploadBatchId not null → one run per batch.
  - `BooksCheckFinding` (id, runId, organizationId, rule, confidence, subjectKey, dataFingerprint, refs Json `{receiptIds, expenseIds, candidates:[{expenseId, score}]}`, action, actionArgs Json, status `OPEN|APPLIED|DISMISSED|STALE|UNDONE`, appliedAt?, appliedByUserId?, inverse Json?, fixAllId?). Index `(organizationId, runId, status)`.
  - `BooksCheckDismissal` (organizationId, subjectKey, dataFingerprint, dismissedByUserId, dismissedAt), unique `(organizationId, subjectKey)`.
  - `BooksCheckFixAll` (id, runId, organizationId, appliedByUserId, appliedAt, undoneAt?, findingIds Json).
  - `subjectKey` is stable across runs (`R5:r:<receiptId>:e:<expenseId>`, `R1:<sha>`); `dataFingerprint` = sha256 of the involved records' `id:version` list. A dismissal suppresses the same subjectKey while the fingerprint is unchanged.
  - "Latest" = the last DONE run's OPEN findings. A new run marks the previous run's OPEN findings STALE.
  - Retention: runs and findings older than 90 days are pruned by the existing usage-prune job pattern (keep the last run always).
- **D6 · Historical FX.** New `FxDailyRate` (date, base, quote, rate Decimal(18,8), source `ECB`), unique `(date, base, quote)`. `server/src/fx-history.ts` `rateOn(date, from, to)`: table first, else Frankfurter `/{date}?from=…&to=…` (ECB, already the provider of `/v1/fx-rates`), cached forever; JOD via the USD peg (`USD_PEGS`). A run pre-fetches the distinct (date, currency) pairs it needs **before** the pure engine runs and passes them in the snapshot; a fetch failure means FX candidates are skipped (no finding), never a guess.
- **D7 · Actions go through existing invariants.** `server/src/books-check/apply.ts` maps an action to the existing store methods with the same checks as the routes: `fileOntoExpense` (receipts.file), `approve` is never auto-run, expense PATCH with `expectedVersion` (If-Match semantics), receipt delete. Before applying, the finding's `dataFingerprint` is recomputed; a mismatch → 409 `BOOKS_CHECK_STALE` and the finding becomes STALE. Each apply writes `inverse` (the operation and before-values) and an audit event `books_check.applied`.
- **D8 · Undo.** New store methods, used only by books-check undo: `expenseReceipts.unfile(id, expectedVersion)` (FILED → TO_REVIEW, expenseId null, version+1), `expenseReceipts.restore(id)` (clears `deletedAt` while storage still exists), `expenses.restore(id, expectedVersion)` (clears `deletedAt`, relinks the receipts the delete unlinked, recorded in `inverse`). A books-check delete (copy or extra expense) is a soft delete with `purgeAfter = now + 30 days`; the existing route's immediate storage removal is left as it is for person-initiated deletes; a new step in the usage-prune job purges storage after `purgeAfter`. Undo of Fix all is per item: each item whose records changed since (version moved) is reported as `notUndone`, the rest are reversed in one transaction. Undo window: 30 days.
- **D9 · Gating.** `PLAN_FEATURES.booksCheck = ['solo','business','firm']` (legacy freelancer ranks as solo) in `server/src/billing/plans.ts`; a Solo trial is *not* paid (Basel: trial sees counts). Access resolver `booksCheckAccess(store, orgId) → 'full'|'counts'|'none'` on the **payer** of the profile (`payerPlanOf`), so an accountant on a client profile gets what the client's plan gives. Counts mode: `GET /latest` returns `{access:'counts', counts, nextPlan}` and **no findings**; apply/dismiss/fix-all/undo → 403 `PLAN_REQUIRED` with `{feature:'booksCheck', nextPlan}`. Firm SUBMITTER role → `none` (403 `ROLE_NOT_PERMITTED`). Runs on Starter still happen (counts are the teaser); they are cheap.
- **D10 · Switch.** Server env `BOOKS_CHECK` (default off; `config.ts`). Off → routes 404 and `Me.booksCheck` absent; portal and phone hide every entry point when `Me.booksCheck` is absent. `Me.booksCheck = {access}` is the only signal views read.
- **D11 · Batch.** `ExpenseReceipt.uploadBatchId String? @db.Uuid`, set from an optional `batchId` on `POST /v1/receipts/uploads` (portal multi-drop, phone scan batch and multi-share send one uuid per batch); MUT-1067 email intake passes the `InboundEmail.id`. When the reader finishes a receipt (`DONE|FAILED|SKIPPED`, and no AI phase pending), `maybeStartBatchRun(orgId, batchId)` checks under the batch's advisory lock that ≥3 receipts share the batch and none has `readStatus = PENDING` or `aiReadStatus = PENDING`; then it inserts the run row (the unique index makes it once) and enqueues `/jobs/v1/books-check/run` through the existing `ReadDispatcher` pattern (`CloudTasksDispatcher`; `InlineDispatcher` locally). The 30-minute read give-up turns stuck receipts FAILED, so a batch always closes.
- **D12 · Content hash.** `ExpenseReceipt.contentSha256 String? @db.Char(64)`, index `(organizationId, contentSha256)`. Same column MUT-1067 plans (D4 there): whichever ticket lands first adds it, the other reuses it. Computed by the server from the stored bytes in the read job's first step (`reader.ts` already downloads the object; hash before OCR, also when `SERVER_OCR` is off via a hash-only phase) and directly in `intakeDocument()` when MUT-1067 lands. Never trusted from the client. Backfill: `server/src/scripts/receipts-hash-backfill.ts`, batched, idempotent.
- **D13 · Document number and time** (MUT-1059). `ReceiptSuggestionSchema` gains `documentNumber` and `time` (`HH:MM`), fill-absent like every field; extraction labels: חשבונית מס/קבלה מס׳, מספר, Invoice No./#, Receipt No., رقم الفاتورة, رقم الإيصال; time: a clock token next to the printed date, 00:00–23:59, never invented. `Expense.occurredTime String? @db.VarChar(5)`; approve copies `time`; CSV export column; OpenAPI.
- **D14 · API** (zod-openapi routes in `server/src/routes/books-check.ts`; OpenAPI regenerated with `npm --prefix server run openapi:generate`; portal types via `npm run hosted:types`; the phone client is hand-written — repository + freezed models in Flutter, not generated):
  - `POST /v1/books-check/runs` → 201 `{run}` (inline, < 3 s target; 202 with the run when one is already RUNNING for the profile)
  - `GET /v1/books-check/latest` → `{access, run, counts, findings?}` (findings only when `access = full`)
  - `GET /v1/books-check/batches/{batchId}` → `{state: reading|done, total, matched, needYou}` (all plans; counts only)
  - `POST /v1/books-check/findings/{id}/apply` (Idempotency-Key) → `{finding, affected:{receipts, expenses}}`
  - `POST /v1/books-check/findings/{id}/dismiss`
  - `POST /v1/books-check/runs/{id}/fix-all` (Idempotency-Key) → `{fixAll, applied, skipped}`
  - `POST /v1/books-check/fix-alls/{id}/undo` → `{undone, notUndone:[{findingId, reason}]}`
  - `GET /v1/books-check/counts?month=YYYY-MM` → counts per rule (MUT-971)
  - `GET /v1/receipts/{id}` and the library list gain `checks: [{findingId, rule, confidence, action, candidates}]` (only for `access = full`; `{rule}` only otherwise) so MUT-1053/1054 read the brain's findings without another call.
  - New error codes in `server/src/errors.ts` and `src/hosted/api/serverErrorCodes.ts`: `BOOKS_CHECK_STALE` (409), `BOOKS_CHECK_UNDO_EXPIRED` (409). Reuse `PLAN_REQUIRED` (403), `ROLE_NOT_PERMITTED` (403), `VERSION_MISMATCH` (409).
  - `API_VERSION` minor bump per server ticket.
- **D15 · Telemetry.** `docs/analytics/events.json` (closed taxonomy; Flutter `analytics_contract.dart` mirrors it with a parity test): `books_check_run {trigger, surface}` (server-side counts only), `books_check_report_opened {surface, access}`, `books_check_finding_applied {rule, confidence, surface}`, `books_check_fix_all {count_bucket, surface}`, `books_check_fix_all_undone {surface}`, `books_check_finding_dismissed {rule, surface}`, `books_check_teaser_seen {surface}`, `books_check_upgrade_clicked {surface}`, `books_check_returned {days_bucket}`. Never amounts, vendors, document numbers or hashes; logs carry ids and rule codes only. Release builds only (ADR-236; phone through `telemetry_gate`).
- **D16 · Fixtures.** Committed synthetic fixture `server/src/books-check/__fixtures__/batch-2026-12-02.ts` that mirrors the shape of Basel's نال batch (22 receipts, 19 USD invoices vs ILS expenses with recorded conversions in notes, 2 byte-identical copies, Netlify invoice + receipt `UESWCH-00020`, 1 unmatched, 153.00 vs 153.03) plus a hostile set (two same-vendor same-day receipts, a 1% slip, an FX-only match, a blank-vendor receipt, a bill-posted expense, a dismissed-then-edited finding). The real-data check (epic AC) runs from `~/Work/Barmajiyat/Mutaba3a/receipt-bench/books-check/` (never committed), read-only from prod as the MUT-1007 baseline did, as barmajiyatltd.
- **D17 · Performance.** Candidate search buckets expenses by (currency, amount) and by date; target: a run over 5,000 expenses + 500 receipts < 3 s and < 200 MB in the API process; a unit benchmark test asserts the complexity (no O(n·m) over the whole profile).
- **ADR-380** (draft in `adr-draft.md`): Books check is a deterministic server engine with stored findings; views never match; EXACT vs SUGGESTED; undo through inverse records and deferred purge.

## Tickets and order

| # | Key | Ticket | Repo | Size | Build | Depends on |
|---|---|---|---|---|---|---|
| 1 | MUT-1092 | Brain: content hash and upload batch on receipts | mini-crm | M | sonnet | — |
| 2 | MUT-1093 | Brain: historical FX rate for a date | mini-crm | M | sonnet | — |
| 3 | MUT-1059 | Brain: read the printed time and document number | mini-crm | M | sonnet | — |
| 4 | MUT-1060 | Brain: engine, rules, stored report, dismiss, counts, gating | mini-crm | M | opus | 1, 2 |
| 5 | MUT-1094 | Brain: apply, Fix all exact and Undo | mini-crm | M | opus | 4 |
| 6 | MUT-1061 | Brain: run after a batch finishes reading | mini-crm | M | sonnet | 1, 4 |
| 7 | MUT-1056 | Name and copy deck | — | — | sonnet | Basel's pick |
| 8 | MUT-1057 | Wireframes (done here; closes on the pick) | — | — | — | Basel's pick |
| 9 | MUT-1058 | Claude Design assets | — | — | — | brief queued |
| 10 | MUT-1062 | Portal: report, banner, onboarding, empty, teaser | mini-crm | M | sonnet | 4, 5, 6, 7, 8 |
| 11 | MUT-1053 | Portal: review match + one-tap file | mini-crm | S | sonnet | 5, 8 |
| 12 | MUT-1054 | Portal: copy and same-payment flags | mini-crm | S | sonnet | 5, 8 |
| 13 | MUT-1063 | Phone: report, banner, onboarding, teaser | mutaba3a-flutter | M | sonnet | 10 |
| 14 | MUT-1095 | Phone: review match, copy and same-payment flags | mutaba3a-flutter | M | sonnet | 11, 12, 13 |
| 15 | MUT-1064 | Launch: landing, store, help, dashboard, usability test | mini-crm + docs | S | sonnet | 10, 13, 9 |

Build order: 1 ∥ 2 ∥ 3 → 4 → 5 ∥ 6 → (after the pick) 10 → 11 ∥ 12 → 13 → 14 → 15. Server tickets 1–6 don't wait for Basel.

## Adversarial review (plan-eng-review checklist, done by the planner)

1. *A wrong EXACT match files a receipt onto the wrong expense.* EXACT needs one candidate, equal amount in minor units (or a recorded conversion leg), equal vendor and the window. Two same-vendor same-amount expenses in the window → both SUGGESTED. Fixture "two same-vendor same-day receipts" asserts it. Undo exists for 30 days.
2. *Fix all races a person editing on another device.* Every apply re-checks the fingerprint inside the transaction (`SELECT … FOR UPDATE` on the involved rows); stale items are skipped and counted in `skipped`, never forced.
3. *Undo after the receipt was deleted by hand.* Person-initiated deletes purge storage at once (unchanged), so undo of a file whose receipt is gone reports `notUndone: RECEIPT_GONE`. Accepted.
4. *Copies across profiles.* R1 is per profile. A copy in another profile is a different business's document; not flagged (privacy across profiles).
5. *Hash computed only by the reader — reads skipped when SERVER_OCR is off.* A hash-only phase runs regardless of `SERVER_OCR` (D12).
6. *Batch never closes.* The 30-min read give-up → FAILED; FAILED counts as "need you". A batch of < 3 never auto-runs (on-demand run covers it).
7. *Starter learns details from counts.* Counts per rule only; no ids, no amounts. Accepted as the teaser.
8. *Accountant applies on a client's books.* Allowed when the grant has expenses write scope and the client's payer plan is paid; audit carries the accountant's user id.
9. *Cost of FX fetch inside a request.* Pre-fetched with a 2 s budget; on timeout the run proceeds without FX candidates and records `fxSkipped` in the run counts.
10. *Bill-posted expenses (409 POSTED_BY_BILL).* Excluded from R4, R6 and R7 actions; R5 may still *file* a receipt onto a bill's expense? No — a receipt files to the bill, not its expense (MUT-298 D8); bill-posted expenses are excluded from R5 candidates.
11. *Rolling deploy.* All migrations additive (new nullable columns, new tables); old revisions ignore them.
12. *Personal profiles flooded with R4.* R4 is Business-only.

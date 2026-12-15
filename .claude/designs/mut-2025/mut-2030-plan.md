# MUT-2030 plan: layout C on Income, Expenses, the client page and the desk

epic-ops planner (Opus), 2026-12-15. Basel picked **layout C** (document-first list, a state word per row) on 2026-12-15. Wireframes: https://claude.ai/artifact/S8WasUCiGn5xSo53Ku5pe1 (`wireframes.html`, alternative C). IA, flows, state inventory and copy deck: `ux.md` (this folder). Words: `docs/i18n/glossary.md` (approved, branch `feature/mut-2026-glossary`). Release scope (Basel, 2026-12-15): the next release ships with `business_terms` ON and these screens in.

Decided by Basel and not asked again: layout C; the desk counts only tax-invoice-onward money as Receivables, with transaction-invoice-only money apart as "Billed without a tax invoice"; a supplier tax invoice is not proof of payment and with no proof the app offers To pay; Owed VAT mode per profile (MUT-2028/2033, built); English Supplier, never Vendor; no status chip except problem states; no totals on Home.

## 1. The key technical choice: C is a list of documents, and the server already has it

Layout C's rows are documents that stand for an amount, each with its state. The server already derives a document's state from the Owed it stands on (`server/src/issuing/settlement.ts`, SQL view `issued_document_states`, ADR-496): tax invoice = paid + credited on its Owed; transaction invoice = what its 320s/400s cover; tax invoice/receipt and receipt = paid. That is the same money MUT-2027's `backing.state` reads, so the two cannot disagree, and `GET /v1/issued-documents` already pages it with `state=unpaid|overdue|paid`, `customerId`, search and counts.

So the clients compose nothing. One additive filter does it: `billing=true` keeps only the documents that each stand for one amount (tax invoice, transaction invoice, tax invoice/receipt, and a receipt that refers to no billing document) and adds `paidBy` (the receipts that paid it). No union paging of Owed and Received across two cursors, no dedup rule in two clients. MUT-2027's per-amount `backing` is still what the amount drawers, the To issue rows and the Owed item sheet show (the two facts on one line).

Rejected: a new `/v1/income/amounts` union of receivables and payments with a server dedup rule (more server code, a second keyset over two tables, and a document-less "row" model C does not show); composing the list in each client (two copies of the money rule, against "decides no state itself").

Expenses already have their document-first list: `GET /v1/expenses?receipt=with` (MUT-1652). To pay is bills not settled (`GET /v1/bills?status=OPEN`, state from MUT-2029 `backing`). All = To pay rows, then Paid rows (two plain lists, no merged paging). One gap to close on the server: a paid bill's posted expense must carry the bill's documents so a paid bill shows once, as Paid, with its tax invoice.

## 2. Tickets and order

| # | Ticket | Repo | Build | Size | Starts |
|---|---|---|---|---|---|
| 1 | **MUT-2069** server: `billing=true`, `paidBy`, paid bills once, analytics contract | mini-crm server | opus | S | now (branch merges MUT-2027 + MUT-2029) |
| 2 | **MUT-2071** desk: Receivables follow the books | mini-crm server + portal | opus | M | now, parallel to 1 |
| 3 | **MUT-2070** portal Expenses layout C + To pay offer | mini-crm portal | sonnet | M | now (its branch takes MUT-2069 once its contract commit lands) |
| 4 | **MUT-2030** portal Income + client page layout C | mini-crm portal | sonnet | M | once MUT-2069's contract commit is on its branch (about 1 h in) |
| 5 | **MUT-2034** phone Income + client card layout C | flutter | sonnet | M | after MUT-2069's contract commit (builds against its branch; merges after it) |
| 6 | **MUT-2072** phone Expenses layout C + To pay offer | flutter | sonnet | M | now (needs MUT-2069 only for the events at merge) |

Merge order (QA): MUT-2026 → 2035 (+2036) → 2027 → 2029 → 2028 → **2069** → 2071, 2070, 2030 → (mini-crm `mac-main` push) → 2034, 2072. Branches: each mini-crm ticket branches from `origin/mac-main` and merges the In Review branches it stands on (`feature/mut-2027-income-backing`, `feature/mut-2029-expense-backing`, `feature/mut-2035-state-words`; MUT-2030/2070 also `feature/mut-2030-doc-lists` = MUT-2069's branch). Phone branches from `origin/mac-main` + `feature/mut-2036-*` (state words).

Estimated build time: MUT-2069 1.5 h, MUT-2071 2 h (parallel); MUT-2070 2 h, MUT-2030 2.5 h, MUT-2072 2.5 h, MUT-2034 3 h (four Sonnet builders, two per repo). Wall clock about 4 to 5 h from dispatch to all In Review if four builders run at once inside the heavy queue; QA after.

## 3. Refinements of C (applied; shown to Basel once in the inbox)

1. **Expenses › All** lists To pay rows first, then Paid rows (two lists, each newest first), not one mixed date list.
2. **A profile that issues its invoices elsewhere** (ADR-457) keeps today's Income chips with the new words; C needs documents issued here.
3. **Quotes tab** arrives with MUT-1975 behind `quotes`; until then the list has no Quotes tab and never shows a quote.
4. **Credit notes and receipts** are not rows of their own: a receipt shows inside its document's row title («فاتورة ضريبية 0141 · إيصال 0093»), and credit notes stay in the documents library (`/p/$id/documents`) and in the document's panel.
5. The C list replaces Income's Owed and Received chips on business profiles; old links open Documents on To collect / Collected.

## 4. Technical plans

### MUT-2069 server (opus)
- `server/src/schemas.ts`: `ListIssuedDocumentsQuerySchema.billing: z.enum(['true']).optional()` (inherited by `IssuedDocumentCountsQuerySchema`); `IssuedDocumentListItemSchema.paidBy: z.array({ id, docType, number, displayNumber }).optional()` (present only with `billing=true`).
- Rule, one place: `server/src/issuing/billing-documents.ts` (pure): `standsForAmount(doc, facts)`; TAX_INVOICE, PAYMENT_REQUEST, TAX_INVOICE_RECEIPT → true unless cancelled (PR cancelled per MUT-662 D18 → false); TAX_INVOICE_RECEIPT or RECEIPT with `originalId` pointing at a TAX_INVOICE or PAYMENT_REQUEST → false (it shows in that row's `paidBy`); RECEIPT whose payment is allocated to an Owed billed by a live 305/300 → false; other RECEIPT → true; CREDIT_NOTE, QUOTE, anything else → false. Reuse `rolesOf` from `income/amount-backing.ts` (BILLS / PROVES_PAYMENT), do not copy the type list.
- Prisma: add the filter to the `issued_document_states` list query (`repositories/prisma.ts` around the list at ~2808) as a WHERE over doc type, `originalId`, and an EXISTS on `payment_allocations` → receivables → issued_documents (BILLS). No new view column needed; if one is needed, replace the view in a new migration in the same commit (ADR-496 rule) and extend `store-prisma-issued-states.test.ts`.
- Memory store mirrors it (`repositories/memory.ts`), store contract test in `__tests__/store-contract-issuing.ts`.
- `paidBy`: one batched read per page of the documents referring to the page's ids (`originalId in …`) plus receipts of payments allocated to their Owed; ordered by document date, issue time.
- Expenses: `server/src/expenses/backing-load.ts` — for an expense with `billPaymentId`, load its bill's READY receipts as its documents and `vatDeductible`; `receipt=with` SQL (`prisma.ts`, MUT-1652) also matches an expense whose bill has a READY document. Test: a bill with a tax invoice, paid in full, lists once under `receipt=with` with `backing.documents[0].kind = TAX_INVOICE`, `vatDeductible: true`; Needs receipt still follows `NON_PROOF_KINDS` (ADR-570).
- Analytics (`docs/analytics/events.json`, minor bump to the next free version at merge; README table):
  - `money_list_viewed` (portal, ios, android): `page` enum income | expenses; `state` enum all | to_collect | collected | to_pay | paid. Once per page open and per segment change. Never an amount, a name or a count.
  - `money_bucket_opened` (portal, ios, android): `bucket` enum to_issue | without_document | needs_receipt | without_receipt; `page` income | expenses.
  - `bill_suggestion_acted` (portal, ios, android): `action` enum to_pay | keep_expense; `from` enum review | needs_receipt.
  - `income_view_opened.view` description: phone also sends `documents`.
- OpenAPI regen, `npm --prefix server run openapi:check`, `src/hosted/api/schema.d.ts`, API minor bump; ADR (next free number at merge): "Layout C reads issued documents that stand for an amount (`billing=true`)".
- Tests: route tests (billing filter per doc type; receipt with and without a billing original; cancelled PR; counts with billing; state filters), parity, memory/prisma contract, backing parity (AC 4), bill-payment expense.

### MUT-2071 desk (opus)
- New read `GET /v1/summaries/books?asOf=&from=&to=` (profile-scoped, readable by an accountant under the grant like `/v1/summaries/activity`; refused for personal profiles with 409 NOT_A_BUSINESS). Per currency: `receivables`, `billedWithoutTaxInvoice`, `payables`, `outputVat`, `inputVat`, `inputVatWithTaxInvoice`. Pure compute in `server/src/summaries/books-balance.ts`:
  - receivables = Σ `outstandingOf` over Owed (as of `asOf`) billed by a live TAX_INVOICE or TAX_INVOICE_RECEIPT (`rolesOf` BILLS, docType ≠ PAYMENT_REQUEST).
  - billedWithoutTaxInvoice = Σ (gross − covered) over live PAYMENT_REQUEST not covered by a tax invoice (MUT-662 facts, `paymentRequestFacts`), status UNPAID or PARTLY_PAID.
  - payables = Σ bills' left (`billPaymentState`), outputVat/inputVat/inputVatWithTaxInvoice from `summaries/vat-summary.ts` for the period (reuse, no copy).
- Portal: `src/hosted/data/clientBooksQueries.ts` `useClientBooksBalance`; `ClientBookPage.tsx` band adds the lines under the existing Spent / Collected, gated by `useMeOrNull().user.features.includes('business_terms')` and the client being business; exempt client hides VAT lines (`vatType` from the client profile); new keys `hosted.clientBooks.totals.{receivables,payables,billedWithoutTaxInvoice,outputVat,inputVat}` (accountant register, glossary S9). Glossary lint: allow חייבים / זכאים on `hosted.clientBooks.*`.
- Tests: compute unit (TI only, PR only, PR then TIR, partly paid PR, credits, two currencies), route (accountant grant, personal 409), portal component (flag off unchanged, exempt client, two currencies).

### MUT-2070 portal Expenses (sonnet)
- `src/hosted/pages/expenses/expensesViews.ts` + `useExpenseViewFacts.ts`: on business + `business_terms`, the default view is `documents` with `?state=all|to-pay|paid`.
- New `src/hosted/pages/views/ExpenseDocumentsList.tsx` composing existing `BillsList` data hooks (`billQueries`) and `ExpensesList` hooks with `receipt: 'with'`; row component `ExpenseDocumentRow.tsx` (desktop grid + narrow two-line). Bucket rows reuse the MUT-1650 bucket row component (`hosted.documentFirst.*`).
- Needs receipt list: a row with a supplier TAX_INVOICE or BILL in `backing.documents` gets a To pay text button → existing make-bill drawer.
- `ReceiptReview.tsx`: `suggest === 'BILL'` and `offerBill` → initial `as=bill`; send `bill_suggestion_acted` on save (to_pay) or on switching back (keep_expense).
- Words: MUT-2035 overlay (`hosted.bills.state.*`, `hosted.bills.filter.*`); new keys only where missing (Review Desk).
- Tests: list composition (To pay first, Paid second), row variants (overdue chip replaces the word, partly paid, deductible / dash / exempt), personal + flag-off unchanged, review preselect.

### MUT-2030 portal Income + client page (sonnet)
- `src/hosted/pages/views/incomeViews.ts`: `incomeChipsFor` gains a `businessTerms` fact → [documents, invoices?] (keep the pure unit test style); `LEGACY` mapping: `owed` → documents + state to-collect, `received` → documents + state collected, only when the fact is on. Issues-elsewhere keeps today's chips.
- `IncomePage.tsx`: the documents view renders a new `IncomeDocumentsList.tsx` (business + flag) that reuses `IssuedDocuments` data hooks (`issuingQueries` list with `billing: true`, `state`), row `IncomeDocumentRow.tsx`, then `IncomeBuckets.tsx` (To issue via documents-due count, Without document via `/v1/income/without-document`).
- Two facts line: a small pure `backingLine(backing, t)` in `src/hosted/data/backingWords.ts` used by the Owed / Received drawers and To issue rows; maps `state`, `awaiting`, documents to keys; unit-tested per state.
- `ClientDetailPage.tsx`: income tab uses `IncomeDocumentsList` with `customerId`.
- Tests: chips (flag on/off, personal, issues elsewhere), legacy links, row variants, buckets hidden rules, `backingLine` table, personal unchanged.

### MUT-2034 phone Income + client card (sonnet)
- `lib/data/api/issued_documents_api.dart` (or the existing issued documents repository): `billing` and `state` params, `paidBy` on the model (`lib/domain/models`), tolerant of its absence.
- `recent/income_pane.dart`: when business + `business_terms` + `billing` supported → `IncomeDocumentsPane` (new file in `screens/recent/`), segment, rows, bucket rows to `to_issue_screen.dart` / `without_bucket.dart`; else today's pane.
- `owed_item_sheet.dart`: two-facts line from `backing` via a pure `backingLine` in `lib/presentation/l10n/` (unit test per state).
- Client card: `customer_details_tab.dart` income list → same pane with `customerId`.
- Events through the existing analytics service (`money_list_viewed`, `money_bucket_opened`, `income_view_opened` view documents).
- Tests: widget tests (personal unchanged, flag off, segment, overdue chip, partly line, RTL golden-free checks), `flutter test --concurrency=2` through `heavy`.

### MUT-2072 phone Expenses (sonnet)
- Expenses page (`receipts/expenses_places_block.dart` and the Expenses page widget): business + flag → `ExpenseDocumentsPane` (To pay from `bills_providers`, Paid from expenses with `receipt=with`), bucket rows Needs receipt / Without receipt (existing).
- Needs receipt row: To pay → existing `_makeBill` path (refactor it out of `receipt_review_sheet.dart` into a shared helper rather than copying).
- `receipt_review_sheet.dart`: `suggest == 'BILL'` preselects Not paid yet; `bill_suggestion_acted`.
- Tests as MUT-2034.

## 5. Copy

New strings (en/ar/he) are on the Review Desk (`~/Work/tools/epic-ops/state/review/mut-2030-layout-c-copy.md`); everything else comes from the approved glossary and MUT-2035/2036 keys. Arabic passes `arabic-copy-pass` in the build; draft until Basel approves.

## 6. Moments

None: no new moment. Empty states reuse the existing empty scenes; a row that moves keeps the existing flash; phone success haptics stay as they are. No Claude Design brief.

## 7. Review (eng checklist, planner)

- Double counting: a 320 or 400 against a listed 305/300 is folded into `paidBy`, never its own row; a lump-sum receipt over several tax invoices appears in each one's `paidBy` (title only, no amount), never as a row. Covered by route tests.
- State drift: document settlement and `backing.state` both read the Owed's paid + credited; AC 4 of MUT-2069 pins it.
- Older phone vs new API, new phone vs older API: both fields optional; the phone falls back to today's pane.
- Personal profiles: the filter is ignored by clients there (they never send it), the desk read refuses them; component and widget tests pin "unchanged".
- Performance: one EXISTS per list page and one batched `paidBy` read; the view already indexes by organization and document date.
- Analytics: three new events and one enum widening, all in one contract bump in MUT-2069 so the phone never waits on a separate branch.
- Risk: MUT-2027 / 2029 / 2035 are In Review; their QA merge order above must hold. If MUT-2069's SQL needs a view change, it must not conflict with MUT-1975's planned view replacement (MUT-1975 is not built; whichever merges second rebases its migration).

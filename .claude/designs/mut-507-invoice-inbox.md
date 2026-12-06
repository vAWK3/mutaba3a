# MUT-507 — Server: the invoice inbox (invoices issued elsewhere become income)

Epic MUT-1294. Design B picked on MUT-1295 (`.claude/designs/mut-1294/`). Builds on MUT-647 (ADR-267), MUT-441 (ADR-199/220), ADR-371 (AI fallback), MUT-790/1135 (bank statements), MUT-949/733 (limits, gift).
Status: **approved by Basel 2026-12-05** (build it all; hosted only; walk-in daily totals as a paid Owed). Revised after an adversarial review (2026-12-05); the review's 12 findings are folded in below. Server only; the portal is MUT-509, the phone MUT-510, the switch MUT-1296, email copies MUT-1297.

## Problem and acceptance criteria

A business that issues invoices in its own POS/ERP keeps a copy of each in MTB3A. Each copy waits as **To review**, is read in the background, is matched to income already recorded, and becomes income only when a person approves it. The ticket's acceptance criteria are the contract. Where this plan departs from them, it says so under "Changes to the ticket".

## Decisions this plan makes (ADR-448, amends ADR-267 and ADR-371)

1. **A table of its own, `income_invoices`.** MUT-647's `external_invoices` stays what it is, the link between a document and an entry. An inbox item has read state, a lease, edits and an outcome, and none of those belong on a link. When an item is approved, it writes the MUT-647 link, so documents-due, the issue gate (409 `EXTERNAL_INVOICE_ATTACHED`) and the needs-invoice list all keep working through their store queries.
   - **But the MUT-647 routes need opening.** `GET` list, `GET …/file` and `DELETE` sit behind `issuingProfileOf`, which answers 404 unless invoicing is on. Without a change, a business that issues elsewhere couldn't see "Issued elsewhere", open the original, or remove a link. These three routes now pass when invoicing is on **or** the inbox gate passes. This amends ADR-267. Read and attach stay invoicing-only.
2. **Not behind the invoicing gate.** A business that issues elsewhere has no reason to turn MTB3A invoicing on. The gate is the new `invoiceInboxProfileOf`:
   - signed in;
   - `profileTypeOf === 'BUSINESS'`, and not a Malafat firm;
   - the caller owns or co-owns the profile;
   - writes also need `writeRefusal('payments')`. (`incomeCaptureRulesFor(...).owed` is always true outside Malafat, so it adds nothing.)
   - Security `PERSON`, meaning session and device session, because the phone (MUT-510) uses device sessions. Accountants are not offered it in v1: the routes go in `ACCOUNTANT_EXCLUDED_ROUTES`, otherwise `payments:read` would open the GETs to them.
   - A Personal profile gets 403 `PROFILE_KIND_NOT_ALLOWED`. Someone who can't write gets the usual 403 `READ_ONLY_PROFILE`.
3. **Hosted only.** The routes are mounted in `app.ts` outside `PORTAL_ROUTES`, as receipts and bank statements are, behind a server switch `INVOICE_INBOX`. Local storage holds no files and there is no OCR signed out (MUT-647 has the same limit). A `not-in-local-mode` test pins this. **This departs from the ticket.**
4. **The file is stored once.** An `attachmentId` is minted at upload and the bytes go to `storageKey(org, attachmentId)`, which sits under the profile prefix, so the account purge takes it. Nothing appears in the attachments domain until approval, when the `Attachment` row (kind INVOICE) is created with that id inside the approve transaction.
   - **Scanning.** The item carries its own scan fields. `prisma-scans.ts` is generalised to three kinds:
     - its claim and fail SQL hard-codes `status='READY' AND deletedAt IS NULL`;
     - `pinGeneration`, `applyVerdict`, `markFailed` and `rescan` branch attachment/else-receipt;
     - the audit maps and `ScanReport` need the third kind too.
   - Only items scanned CLEAN can be approved (409 `NOT_SCANNED` per item). The Attachment row is created with the item's `scanStatus`, `objectGeneration`, `scannedAt` and `scanEngine`, so it is not scanned again and opens at once.
5. **Real VAT from the document.** An Owed created from a tax invoice takes the net, VAT and rate the document states. The treatment is `STANDARD_RATED` when VAT > 0, otherwise `EXEMPT` (an exempt dealer's receipt) or `OUT_OF_SCOPE`. The server requires net + VAT = gross (422 `AMOUNTS_DONT_ADD_UP`). This is a deliberate departure from `owedVatFields`, which is always out of scope.
6. **Invoice-receipt and receipt.** These create an Owed and a payment that pays it in full, in one transaction (new `createPaidOwedTx` = `createAdjustmentTx` + `createPaymentTx` with one allocation; `applyAllocations` refuses only ISSUED_DOCUMENT; modelled on `fileAsIncome`'s counter retry). Two MUT-647 links point at the same attachment, one OWED and one RECEIVED, so neither entry is ever due a document.
   - **`removeExternal` changes in both stores.** It soft-deletes the attachment only when no other live link points at it. Today it always does, which would leave the other link's file a 404.
   - **`external_invoices.docType`** (nullable) is added. Customer-statement tags (`statements/tags.ts`) use it, falling back to today's mapping (OWED → tax invoice, RECEIVED → invoice-receipt) when it is null. A plain receipt is then labelled a receipt, and a paid Owed shows its number once.
   - **A receipt for an earlier tax invoice settles that Owed; it doesn't add a second one.** Receipts are matched to open Owed entries of the client as well as to payments. A new action, `settle`, writes `createPaymentTx` with an allocation to that Owed, plus a RECEIVED link.
7. **A daily total keeps every original.** `external_invoices` gets a column `part boolean default false`. The one-live-per-entry partial index covers `part = false` only. Existing rows default to false; `attachExternal` already refuses an entry with any live row. A daily total writes one `part = true` row per original. A Z report is a single document, so it is one ordinary link. This amends ADR-267 decision 1 ("one live per entry").
   - **Walk-in VAT, decided by Basel on 2026-12-05: a paid Owed.** (Was an open question.) A bare Received payment never reaches the VAT summary, which reads only receivables and credits. For a shop, walk-in sales are likely most of its output VAT. A daily total becomes a paid Owed with the day's net/VAT/gross, under one per-profile client «زبائن نقديون» / "Walk-in customers", created on first use, so the VAT summary counts it. The ticket says "one Received entry"; this is still received money, recorded with the Owed that carries its VAT.
8. **Matching is computed once and checked again.** When a read finishes, the job stores `suggestion` (the action plus up to 5 candidate ids) on the row. The bulk table then needs no query per row. `GET /{id}` recomputes it, and approval re-validates the chosen match inside the transaction.
   - **Locking.** Attach and settle take the payment or receivable row lock (`FOR UPDATE`, as statement Undo does) and re-check that it is POSTED/OPEN. Without the lock, a race with Undo could link to a reversed payment.
   - **An entry MTB3A already documented is refused** (`invoiceDocumentOn` / `moneyDocumentOn`, 409 `HAS_DOCUMENT`), not only ISSUED_DOCUMENT entries.
9. **Reading never overwrites a person.** The reader writes only `read` (JSON, per-field `{value, source, confidence}`). A person's corrections go to `edited`. The effective value is `edited ?? read`, computed on the server only.
10. **VAT, stated plainly in the ADR.**
   - Attaching to an existing out-of-scope Owed leaves its VAT as it was.
   - A credit note's VAT is recomputed from the Owed's rate by `splitCredit`, not taken from the note.
   - A rate derived from net/VAT that isn't the profile's jurisdiction rate (or 0) is flagged on the item and must be confirmed.
   - The credit reason code is `OTHER`, so the public `CREDIT_REASON_CODES` enum doesn't change.

## Data model (migration `…_mut507_income_invoices`)

`IncomeInvoice` (`income_invoices`):
- **Identity:** id, organizationId, attachmentId (minted), storageKey, filename, mimeType, sizeBytes, contentSha256, uploadBatchId?, source (`UPLOAD`; `EMAIL` comes with MUT-1297).
- **Status:** `PENDING_UPLOAD | TO_REVIEW | APPROVED | DISCARDED | MOVED`.
- **Upload:** uploadedByUserId, createdAt.
- **Scan:** scanStatus, objectGeneration, scanned fields (the receipts' set).
- **Read:** readStatus (`NONE | PENDING | DONE | FAILED`), readAttempts, readLeaseUntil, readRequestedAt, readFirstClaimedAt, readFailReason, readerVersion, `read` Json.
- **AI read:** aiReadStatus, aiReadAttempts, aiReadLeaseUntil, aiReadRequestedAt, aiReadFailReason.
- **Classification:** docType (`TAX_INVOICE | INVOICE_RECEIPT | RECEIPT | CREDIT_NOTE | DAILY_SUMMARY | UNKNOWN`), billToYou boolean.
- **Person and matching:** `edited` Json, `suggestion` Json.
- **Outcome:** outcome Json (`{action, receivableId?, paymentId?, creditId?, customerId?, receiptId?}`), approvedAt, approvedByUserId, discardedAt, purgeAfter.
- version.

Indexes:
- (organizationId, status, createdAt desc)
- (organizationId, contentSha256)
- raw partial `(readStatus, readLeaseUntil) WHERE readStatus = 'PENDING'`

Other changes:
- `external_invoices.part` and the narrowed partial index; a new index `(organizationId, number) WHERE removedAt IS NULL` for the duplicate check.
- `customers (organizationId, taxId)` index, plus a store method `customers.findByTaxId`.
- `PaymentFilter` / `ReceivableFilter` gain `amountMinor` and `currency`.

Catalogs:
- Purge: `income_invoices` in `PURGE_PROFILE_TABLES`, before nothing. uploadedByUserId and approvedByUserId go in `PURGE_USER_COLUMNS`.
- Store guard: reads `{read:'payments'}`, writes `{write:'payments'}`, reader methods `'operator'`.
- Memory store: a Map left out of `snapshot()`, so the local snapshot version is not bumped.

## Reading (`server/src/income-invoices/reading/`)

- **Pure extraction: `readIssuedInvoice(ocr, {readerVersion, own})`.** Built on `readReceipt` (QR wins, MUT-490) and `readInvoiceNumber`/`documentNumber`. It adds:
  - **Document type:** חשבונית מס, חשבונית מס/קבלה, קבלה, חשבונית זיכוי, דוח Z/סיכום יומי; فاتورة ضريبية, فاتورة ضريبية/إيصال, إيصال, إشعار دائن; tax invoice, invoice/receipt, receipt, credit note, Z report/daily summary.
  - **Due date:** לתשלום עד, תאריך פירעון, تاريخ الاستحقاق, due date.
  - **Net and VAT:** net = gross − VAT when only two of the three are printed.
  - **Who was billed:** `customerRows`/`buyerOf` give the name and registration number.
  - **Who issued it:** the vendor fields.
  - **Seller check:** `billToYou` when the issuer's registration is not this profile's (IssuerDetails or the profile's tax id) **and** the billed-to block names this profile. Such an item is never classed as income.
- **Job: `createInvoiceReader`.** Same shape as `createStatementReader`: claim and lease, read, `finishRead`, sweep (90 s lease, 3 attempts, give up after 30 min).
  - Dispatcher: a new `CloudTasksDispatcher` on READ_QUEUE with jobPath `/jobs/v1/income-invoices/read` and idField `invoiceId`. `InlineDispatcher` in dev, tests and QA. OIDC via `receiptReadVerifier`. The Cloud Scheduler sweep reuses the 5-minute job with an empty body.
  - After the read it computes `suggestion` (see Matching).
- **AI fallback (ADR-371).** `createReceiptAiReader` is generalised over a small port (`markAiPending/claimAiRead/finishAiRead` plus the image), so receipts and invoices share it. The gate and the meter are unchanged: opt-in, paid plans, `AI_READS` hard cap, one per item. **This is the biggest slice and the one to cut first if time runs short** (see Changes to the ticket).

## Routes (`server/src/routes/income-invoices.ts`, all session-only, `payments:read` / `payments:write`)

| Route | What it does |
|---|---|
| `POST /v1/income-invoices/uploads` | `{files:[{filename, mimeType, sizeBytes, sha256}] ≤ 50, uploadBatchId?}` → items PENDING_UPLOAD + a signed PUT each. File rules and upload budget as receipts. A new exported helper `assertScanRoomFor(stamp, n)` (the existing two check only `used >= cap`, and one is private) checks the whole set → 409 `PLAN_LIMIT` with the gift detail. |
| `POST /v1/income-invoices/uploads/complete` | `{ids}` → `verifyUploadedObject`, then one transaction per item: TO_REVIEW, read PENDING, `SCAN`/`INVOICE` recorded under the cap (key `income-invoice:${id}`, so a retry never counts twice), then enqueue the read. If the cap is reached partway, the answer lists each id as `ready` or `refused: plan_limit`; refused items stay PENDING_UPLOAD and are cleaned up. A same-sha item already on the profile is kept and flagged `duplicateOf` (never refused at upload). |
| `GET /v1/income-invoices?status&cursor&limit` | Paginated (default 50). Each row carries the effective fields, `reading`, `suggestion`, and the server-computed `dailyGroup` key and group total for walk-ins. |
| `GET /v1/income-invoices/counts` | `{toReview, reading}` for the strips. |
| `GET /v1/income-invoices/{id}` | One item with fresh candidates. |
| `GET /v1/income-invoices/{id}/file` | Signed inline URL once scanned clean. |
| `PATCH /v1/income-invoices/{id}` | A person's corrections (`If-Match` version) → `edited`. |
| `POST /v1/income-invoices/approve` | The batch (below). Idempotency-Key. |
| `POST /v1/income-invoices/{id}/discard` | DISCARDED, and the file is purged after 30 days. The scan stays counted. |
| `POST /v1/income-invoices/{id}/move-to-receipts` | billToYou items only: a TO_REVIEW `ExpenseReceipt` on the same bytes (`storage.copy`), with its suggestion carried over and no second SCAN usage. (The copy is malware-scanned again, per `RESCAN_AFTER_COPY`.) Needs the receipts library; 404 otherwise. |

**Cleanup**, in the invoice reader's sweep:
- remove the files of DISCARDED and MOVED items once `purgeAfter` has passed (30 days);
- remove PENDING_UPLOAD rows and files older than 24 h.

No existing job covers these: the only one is receipts-only.

### Approve: one request, each item on its own

`{items:[{id, action, fields?, customer?, allowDuplicate?}], dailyTotals:[{ids, day, currency}]}`, at most 50 items in all. The answer is 200 with `results:[{id, status:'approved'|'refused', reason?, entry?}]`. This is the shape `POST /v1/documents-due/issue` already uses, with per-item keys derived from the batch key, so no new pattern.

Each item, and each daily total, is its own transaction. Its first step is a conditional `TO_REVIEW → APPROVED` claim (like `claimInboxEntryTx`), so:
- two tabs can't approve the same item;
- a retry after a 5xx (which releases the key) answers items already approved with their stored outcome, as `approved`.

The Tx-level helpers needed are `createCustomerTx` and `creditTx`; today `customers.create` and `receivables.credit` each open their own transaction.

Actions:
- **`attach`** (`{entryKind, entryId}`): re-check same currency, no live link, not ISSUED_DOCUMENT; create the Attachment and the MUT-647 link. The answer carries `differenceMinor` and the entry's `outstandingMinor`.
- **`add`**: by effective docType.
  - Tax invoice → Owed, with dueDate = the document's, otherwise `IssuerDetails.paymentTermsDays` from the document date, otherwise EOM_15.
  - Invoice-receipt or receipt → paid Owed (decision 6).
  - The money date bounds are `incomeMoneyDate`'s.
- **`settle`** (`{receivableId}`): receipts only. A payment allocated to that open Owed of the client, plus a RECEIVED link.
- **`credit`** (`{receivableId}`): MUT-453's rules (`assertNoInvoiceDocument`, `checkCredit`, `creditTx`, reason code `OTHER`), with the outcome stored on the item.
- **`skip`**: leaves the item To review.
- **Daily totals:** walk-in receipts (no named customer) or a DAILY_SUMMARY with one day and one currency → one Received payment (no customer, `captureSource:'invoice'`) plus `part` links. A mixed day or currency → 422 per group.

How the client is found on `add`:
- the request's `customer` (an id, or `{name, taxId}` to create);
- otherwise `findByTaxId` on the read registration number;
- otherwise exactly one customer whose folded name matches;
- otherwise a new customer (`customers.create`, audited `customer.created`).
- The client is required for Owed (`CUSTOMER_REQUIRED_FOR_OWED` stays).

Duplicate guard: a live link with the same document number on the profile, or an earlier item in the same request, refuses that item with reason `DOCUMENT_NUMBER_EXISTS` and the existing entry, unless `allowDuplicate`. A batch of one is how a single approve works, so the person sees the same answer either way.

Audit:
- `income_invoice.uploaded`, `.edited`, `.approved` (with the action), `.discarded`, `.moved`.
- The entries also get the usual `income.owed`, `income.received`, `receivable.credited` and `customer.created`, with `origin:'INVOICE_INBOX'` and the item id.
- `income_invoice.*` is added to Malafat's hidden actions.

### Matching (`server/src/income-invoices/match.ts`, pure, its own ranker)

`rankMatches` can't be reused as it is: it fixes the window at ±3 days and drops anything outside it. `match.ts` has its own ranker, which reuses `foldForMatch` for names.

- **Tax invoice →** open ADJUSTMENT Owed, same currency, gross = the document's, no live link. A read client narrows the set; date distance ranks it.
- **Invoice-receipt or receipt →** POSTED payments, same currency and amount, no live link, received within ±14 days of the document date. Statement-filled payments (MUT-790) are included. Attaching to one clears it from MUT-1135's needs-invoice list, so nothing is counted twice.
- **Receipt (also) →** open ADJUSTMENT Owed of the read client with outstanding ≥ the amount → `settle`.
- **Credit note →** open Owed of the read client with outstanding ≥ the credit.
- The suggested action is one of `attach | settle | add | daily | credit | duplicate | move_to_receipts`.
- Reading the customer's **name** from the bill-to block is new work: `buyerOf` returns identifiers only.
- Queries: one per item, bounded by currency, amount and the date window, using the new filters.

## Tests first (each AC has a red test before code)

- **Unit**
  - `readIssuedInvoice`: Hebrew, Arabic and English fixtures for each document type; QR beats OCR; due date; net/VAT arithmetic; billed-to; the seller check, both ways.
  - `match`: each document type; currency and amount mismatch; a statement payment is offered; an already-linked entry is not.
  - Daily grouping; client resolution order.
- **Store contract** (memory + Prisma): uploads/complete/approve transactions; `createPaidOwedTx`; `part` links and the narrowed index; `findByTaxId`; purge catalog; store guard.
- **Routes** (`routes-income-invoices.test.ts`), one per ticket QA scenario:
  1. Tax invoice → Owed with due date
  2. Invoice-receipt → Received
  3. Attach to the statement payment, not added again
  4. Unknown client created
  5. Three walk-ins → one daily entry
  6. Ten approved, one duplicate refused
  7. Bill to you flagged and moved
  8. Personal profile refused
  - Plus:
    - reading never overwrites `edited`;
    - usage is counted once per item and refused over the cap with the gift (partway through `complete`);
    - a replay after a mid-batch failure, and two concurrent approvals;
    - a receipt settles the earlier tax invoice's Owed and doesn't add a second one;
    - removing one of two links keeps the shared file;
    - an unscanned item can't be approved;
    - attaching to a documented or reversed entry is refused;
    - the MUT-647 list, file and remove routes work with invoicing off and the inbox on;
    - the statement tags use `docType`;
    - cleanup;
    - the hosted-only pin.
  - Scan sweep: the third kind is claimed, gets its verdict and is never written to `expense_receipts`.
- **Security lists:** `route-security.test.ts` (PERSON: both the session and device-session lists), `writability-routes`, `accountant-route-matrix` + `ACCOUNTANT_EXCLUDED_ROUTES`, `routes-firm-roles`.
- **Commands** (heavy queue, Node 22):
  - `npm --prefix server run typecheck && lint && openapi:check && test`
  - root `npm run test:run` (local mode imports server code)
  - `test:db` for the migration and indexes.

## Build order (checkpoint commits)

1. Schema, migration (`income_invoices`, `external_invoices.part/docType`, indexes), ports, memory and Prisma, guard, purge, `removeExternal` change, scan sweep for three kinds.
2. `readIssuedInvoice` (pure).
3. Upload/complete/list/get/patch/discard/file, the job, usage.
4. Matching and suggestion.
5. Approve: attach, settle, add, paid, credit, daily, duplicate; MUT-647 routes opened to the inbox gate; statement tags.
6. Move to receipts; AI fallback generalised.
7. OpenAPI `1.305.0-mut507`, `hosted:types`, docs (CHANGELOG, SYSTEM_OVERVIEW, DECISIONS, TEST_PLAN), Jira.

## Changes to the ticket (to note on MUT-507)

- **Signed-out local mode: not offered.** No files or OCR signed out (as MUT-647). Hosted only, pinned by a test.
- **Not behind invoicing.** A Business profile needs no invoicing setup to use the inbox.
- **"The profile's default" due date.** The server has none today. It uses `IssuerDetails.paymentTermsDays` when set, otherwise EOM_15.
- **Daily totals** need `external_invoices` to hold several originals per entry (`part`). **Walk-in VAT (decided):** a daily total is a paid Owed under a "Walk-in customers" client, so the sales reach the VAT summary.
- **Receipts settle an earlier Owed** (`settle`). Without it, a receipt for an invoice already recorded would count the income twice.
- **MUT-647's list, file and remove routes** open to Business profiles with the inbox, even with invoicing off.
- **Accountants** aren't offered the inbox in v1.
- **The AI fallback** needs the AI reader generalised; it comes last and can move to its own ticket.
- **Real VAT** on Owed created from a document (ADR).
- **Release QA** for these flows is recorded with MUT-509 (portal) and MUT-510 (phone); this ticket proves them with route tests.

## Cost

- One OCR call per item (existing service), plus at most one AI read for opted-in paid plans.
- One candidate query per read, stored. The list page never matches.
- One Cloud Task per item. No new infrastructure: same queue, same scheduler job, one new job path.

## As built (2026-12-05)

Commits on `feature/mut-1294-invoices-elsewhere`:
- `12c260235` slice 1: data layer.
- `99d4c7208` slice 2: `readIssuedInvoice`.
- `37fb6ac68` the reader takes its pack from the caller.
- `152b970b9` the `suggestionFor` seam.
- `5b111f673` slice 4: matching.
- `a7f149a17` slice 3: uploads, read job, routes, Terraform.
- `af29d715c` slice 5: approve and move-to-receipts.
- `d8312d34e` slice 6: the AI fallback on a shared phase.
- `958e80505` slice 7: job `phase: 'ai'`, AI sweep index, API 1.305.0-mut507.
- The docs commit that follows this section.

Deviations from the plan:
- **ADR number.** The ADR is 448 (446 and 447 were taken meanwhile); code comments say ADR-448.
- **Walk-in client.** A marker table `walk_in_customers` records which client is the walk-in client (migration `20261206160000`), so a person may rename it.
- **`RATE_UNCONFIRMED`.** An unusual derived VAT rate is refused until confirmed through an edited rate.
- **Refusal reasons.** The approve answer lists 24 per-item reasons (the `reason` description in `schemas.ts`).
- **`attachExternal` takes a null file** so the link and the Attachment row are written in one transaction.
- **`issuedElsewhereLinks`** is the flag that opens MUT-647's list, file and remove routes to the inbox gate.
- **The AI phase** is a shared core (`receipts/ai/ai-phase.ts`) and the inbox has its own port; the job route takes `phase: 'ai'`.
- **A second index and a second migration** (`20261206170000`) serve the AI sweep.
- **The sweep** has its own Terraform scheduler job `invoice-read-sweep`, variable `invoice_inbox_enabled`.
- **HAS_DOCUMENT** is the second line behind `ISSUED_HERE`: issuing from an entry marks it ISSUED_DOCUMENT, so the first answers for an entry MTB3A issued for.
- **Review fixes (2026-12-05, ADR-448 decisions 18–24):**
  - Usage: each file read is one scan, so a Z report costs one scan and combining walk-ins adds none.
  - `RATE_UNCONFIRMED`: an unusual rate must be set by the person; VAT 0 is always accepted.
  - Fix 2: a tax invoice or invoice-receipt with no VAT read or set is refused `FIELD_MISSING` (`vatMinor`); a stated 0 is `ZERO_RATED`, `EXEMPT` for an exempt dealer.
  - Fix 4: the claim pins `version`, `readStatus` and `aiReadStatus` (`STALE`); reading still never moves the version.
  - Fix 8: a daily total mixing VAT rates is refused `MIXED_VAT_RATES` (credits derive VAT from the Owed's one rate).
  - Also: credit-note numbers are found again by `income_invoices.approvedNumber`; the number and the client are rechecked under the organization's lock; settle takes the payment number before the Owed's lock; a lock conflict is retried once, then `BUSY`; `removeExternal` locks the file row before counting; only To-review items are OCR-read.
- **AI consent, decided:** Basel, 2026-12-06: invoices reuse the receipts AI consent wording, with no new consent version and no new privacy text; the existing `receipt_ai` agreement and its `RECEIPT_AI_CONSENT_VERSION` opt-in cover the AI fallback on invoices.


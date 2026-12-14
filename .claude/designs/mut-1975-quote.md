# MUT-1975: Quote (הצעת מחיר) as an issued non-tax document that converts to an invoice

**Status:** design brief, waiting for Basel's approval (CLAUDE.md Phase 1). Nothing is built.
**Epic:** MUT-1588 (Quotes and more document types). This brief is the deliverable of the spike MUT-1603. It replaces MUT-671's build scope (closed as a duplicate). MUT-2010 (customer accepts from a link) builds on it.
**Wireframes:** `.claude/designs/mut-1975-wireframes/index.html` (three options, portal and phone, Arabic RTL). **Test plan:** `mut-1975-quote-tests.md`.
**Proposed ADR:** ADR-567, "A quote is an issued non-tax document outside every tax file, converted once into a payment request or tax invoice with the same lines". Renumber it at merge if another branch takes 567 first.

---

## 1. Problem

Businesses send a price offer (הצעת מחיר / عرض سعر) before they start the work. MTB3A can't issue one, so the offer goes out from Word or from a competitor (iCount, Morning), and then the invoice has to be typed again in MTB3A. Basel made this the top priority on 2026-12-14.

### Acceptance criteria (ticket, made testable)

1. **Issue.** A quote is issued with a client, lines, totals and a valid-until date (default: 30 days after its date). It takes the next number in its own series (`QT-0007`) and gets a PDF in Hebrew, Arabic or English, in the business's chosen style (MUT-640). The PDF states that it isn't a tax document.
2. **Not a tax document.** A quote never asks for an allocation number. It never appears in VAT totals, PCN874, the uniform file (BKMVDATA), the B100 journal or the period pack. It posts no Owed and no Received.
3. **Convert.** From a quote, the person issues a tax invoice or a payment request with exactly the quote's lines, client, currency, discount and VAT setting. The new document records which quote it came from and prints "Quote QT-0007". The quote then reads "Converted to tax invoice 1042".
4. **Once.** A quote converts once. A second convert is refused while the converted document stands. If the payment request it became is cancelled, or the tax invoice is fully credited, the quote can convert again.
5. **Expired.** After its valid-until date, a quote says Expired on screen (list, detail, phone) and on any PDF copy produced from then on.
6. **Who.** Every dealer type may issue a quote. An exempt dealer (עוסק פטור) converts only into a payment request. Licensed dealers, companies and nonprofits convert into either target.
7. **Cancel.** A quote that hasn't converted can be cancelled by a record (CX series, optional reason, the same mechanism as a payment request). A cancelled quote can't convert.
8. **Phone parity.** The Flutter app issues, lists, shows, converts and cancels quotes the same way.
9. **Analytics** ship with the ticket (section 9). **QA:** release-QA features in `qa/features/portal/issuing.yaml` and the phone's `qa/features/ios/issuing.yaml`, each with a passing spec.

### Out of scope

Customer acceptance by link (MUT-2010, which this design leaves room for, section 12), pipeline, follow-ups and reminders, orders (הזמנה 100), proformas, editing a quote after it's issued, a per-profile setting for the default validity, and a bank-transfer line on the quote.

---

## 2. Evidence: what the code and the specs say

| Question | Evidence | Answer |
|---|---|---|
| Does the uniform file have a quote type? | The registration's documents popup lists every type that spec 1.31 recognises (`docs/operations/tax-authority/registration/online-form-answers.md`; MUT-1325 copies the full list). It has הזמנה (100), delivery and return notes, and the purchase and stock documents. **It has no הצעת מחיר.** | Quotes have **no type code**, so they are **never in the export**. Adding them doesn't change the registration, because there is no row to tick. The note "When MUT-671 (quote, order) ships, update the registration" becomes "an order would; a quote has no row". |
| Is a quote a tax document? | `IL_DOCUMENT_TYPES` already models a non-tax document: PAYMENT_REQUEST is `taxDocument: false` (ADR-271). PCN874 picks its rows from a whitelist (`SALE_SIGN`: 305, 320, 330). | QUOTE is `taxDocument: false`, `vatBearing: true` (it shows VAT so the invoice that follows matches it), and has no code. |
| Numbering | `IssuedDocumentCounter` is keyed `(organizationId, docType)`, and the issue transaction starts with an `INSERT … ON CONFLICT … next = next + 1` (MUT-568 review fix 3). | A new enum value gets **its own gap-free series per profile** with no new table. The starting number comes from the existing `PUT /v1/issuing/starting-numbers/QUOTE` (D3). |
| Immutable? | Triggers `issuing_refuse_change` on every issuing table (MUT-568 review fix 1). | A quote is **immutable like every issued document**. Revising one means Similar (a new quote with the same lines), and cancelling the old one if needed. |
| Owed | `ledger-plan.ts` decides what each type posts. A payment request posts an ADJUSTMENT Owed when it's issued with no entry. | A quote posts **nothing**: `{ receivable: null, payments: [], credit: null }`. The Owed starts when it converts, through the target's own plan (305: ISSUED_DOCUMENT Owed; 300: ADJUSTMENT Owed). |
| Dealer rules | `il/dealers.ts`: `EVERYTHING` for LICENSED, COMPANY and NONPROFIT; EXEMPT issues `['RECEIPT', 'PAYMENT_REQUEST']`. | Add QUOTE to all four. Add `quoteTargets` per dealer: EXEMPT `['PAYMENT_REQUEST']`, the others `['TAX_INVOICE', 'PAYMENT_REQUEST']`. |
| VAT for exempt | `composeDocument` sets the rate to 0 when `pack.dealer.exemptFromVat(dealer)`. | An exempt dealer's quote has no VAT, with no new code. |
| Foreign currency | MUT-667 (ADR-544) freezes the shekel equivalent (`fx`) on issued documents for tax reporting. | A quote is issued in any currency the profile may issue in (the same owner gate), but carries **no fx**: nothing is reported from it. The converted document takes the Bank of Israel rate on its own date, as any document does. |
| Link fields | `originalId` already means two things: a credit note's original, and the payment request that a 320 or 400 refers to (the view's `r."originalId" = d."id"`). | **Don't reuse `originalId`**, which would make credit and settlement logic misread a converted invoice. Add a new `quoteId` column. |
| States | Settlement is derived (`settlement.ts`) and mirrored by the Postgres view `issued_document_states`, with a parity test. | A quote has settlement `null`, like a credit note, so the unpaid/paid chips never count it. Its own status (OPEN · EXPIRED · CONVERTED · CANCELLED) is derived in `issuing/quote.ts` and mirrored in the view for the list filter. |

---

## 3. Solution

### 3.1 Server: the issuing core

- **`issuing/types.ts`.** Add `QUOTE` to `ISSUED_DOC_TYPES`. In `DOC_TYPE_RANK`, `QUOTE: 5` comes last, because it has no code. Update the contract test that ties rank to codes so it skips a type whose `code` is null.
- **`jurisdictions/pack.ts`.**
  - `DocumentTypeFacts.code: number | null`, where null means not in the statutory file.
  - New fact `hasValidUntil: boolean`.
  - `DealerRule.quoteTargets: readonly IssuedDocType[]`.
  - The statutory consumers (`uniform-file/export.ts`, `journal.ts`, `stream.ts`, `report.ts`, `uniform-file-source.ts`'s `TYPES_BY_CODE`) iterate only the types that have a code, through one helper, `statutoryTypes(pack)`, so no caller does `code!`.
- **`il/documents.ts`.** `QUOTE: { code: null, vatBearing: true, taxDocument: false, takesPayment: false, hasDueDate: false, hasValidUntil: true, needsCustomer: true }`. `IL_DOC_TYPE_CODES` becomes `Record<CodedType, number>`.
- **`il/dealers.ts`.** Add QUOTE to `EVERYTHING` and to EXEMPT's `issues`. Add `quoteTargets` as above. Bump the pack version (minor).
- **`issuing/quote.ts`** (new, pure, the counterpart of `payment-request.ts`):
  - `QUOTE_STATUSES = ['OPEN', 'EXPIRED', 'CONVERTED', 'CANCELLED']`.
  - `quoteFacts(quote, converted[], cancellation, today)` returns `{ status, validUntil, convertedTo: { id, docType, number } | null, cancellation }`. CONVERTED wins over EXPIRED, and CANCELLED wins over everything.
  - `liveConversion(converted[])`: a payment request that isn't cancelled, or a tax invoice that credit notes haven't fully covered (reusing `isLive`).
  - `convertRefusal(quote, target, dealer, facts)` returns the refusal codes in section 5.
- **`issuing/labels.ts`.**
  - `DOC_TYPE_TITLES.QUOTE`: he הצעת מחיר · ar عرض سعر · en Quote.
  - `QUOTE_NOTICE`: he «הצעת מחיר · אינה חשבונית מס» · ar «عرض سعر · ليس فاتورة ضريبية» · en "Quote · not a tax invoice".
  - `EXPIRED_MARK`: he פג תוקף · ar منتهي · en Expired.
  - `documentNumberLabel('QUOTE', 7)` returns `QT-0007` in every language, like PR-0007. The stored number stays a plain int.
- **`compose.ts`.** Unchanged math. For QUOTE the route passes `fx: null`.
- **`ledger-plan.ts`.** `case 'QUOTE': return { receivable: null, payments: [], credit: null }`. `postsNewOwed` stays false.
- **Issue route** (`POST /v1/issued-documents` and `/preview`):
  - New body fields. `validUntil` is a QUOTE-only ISO date, defaulting to the document date + 30 days. It must not be before the document date, and at most 365 days after it.
  - `quoteId` names the quote being converted. It's accepted only on TAX_INVOICE and PAYMENT_REQUEST.
- **Convert checks** run in the issue transaction, after the counter lock:
  - `SELECT … FOR UPDATE` on the quote row. That's allowed on an immutable table: the trigger fires on UPDATE and DELETE only.
  - Read its cancellation and converted documents, then apply `convertRefusal`.
  - The request must equal the quote on `customerId`, `currency`, `projectId`, `pricesIncludeVat`, `discount`, `vatTreatment` and every line (description, kind, quantity, unit price, discount, the line's VAT-included and exempt flags). Otherwise 422 `QUOTE_MISMATCH` with `details.field`.
  - The client pre-fills from the quote, so equal is the normal case. The check is what makes "same lines" true on the server.
  - VAT is recomputed at the new document's date. If the national rate changed in between, the totals move and the lines don't. The drawer shows the new totals before issuing.
- **Everything else in the issue path is unchanged for the converted document:**
  - allocation preview, Plan B manual number, holds, `customerTaxIdRequiredFor`, transfer line, matter rule;
  - the quote's `projectId` carries over;
  - the D6 date rule per type: a quote's date may not be before the last quote's date, nor in the future.
- **Cancel** (`POST /v1/issued-documents/{id}/cancel`) also accepts QUOTE:
  - It uses the same insert-only `issued_document_cancellations` record and the same CX series.
  - 409 `QUOTE_CONVERTED` while a live converted document exists.
  - 409 `ALREADY_CANCELLED` as now.
  - `NOT_A_PAYMENT_REQUEST` is renamed in the description only. The code stays for old clients; a new code, `NOT_CANCELLABLE`, covers the other types.
- **Reads** (`withState` / `deriveStates`):
  - Each QUOTE gets `quote: QuoteFacts`, batched per page like `paymentRequestFacts`.
  - A converted 305/300 gets `fromQuote: { id, number }`.
  - `settlement`, `outstanding` and `dueDate` are null on a quote.
- **List filter.** `GET /v1/issued-documents?docType=QUOTE&quoteState=open|expired|converted|cancelled`. The memory store filters through `quoteFacts`. Postgres reads the new view columns (3.3). `counts` gains `quotes: { open, expired, converted, cancelled }`, counts only and never money. The existing chips (unpaid…) don't change.
- **Events log** (`document-events.ts`). A quote's log has ISSUED, SENT, SHARED, DOWNLOADED, CONVERTED (`to: {docType, number}`) and CANCELLED. A converted document's log opens with FROM_QUOTE.
- **Rules read** (`GET /v1/issuing/rules`). `documentTypes[]` carries `hasValidUntil`. `dealerTypes[]` carries `quoteTargets`, so neither client hard-codes it (MUT-743's rule).
- **Exclusions**, each with a test:
  - Uniform file and journal: by `statutoryTypes`.
  - PCN874: already a whitelist; a test pins that.
  - Period pack (`period-downloads.ts`): skip QUOTE.
  - Books check (memory and Prisma): QUOTE has no receivable, so it's already skipped; a test pins that.
  - `prisma-income-invoices.ts`: QUOTE has no receivable.
  - Documents due: a quote is never due.
  - Statement tags: a quote matches no line.
- **Retention archive** (`issuing-retention.ts`). Quotes are kept with the profile's documents (one path, 7 years). The file name uses `documentNumberLabel` when the type has no code: `QT-0007.pdf`.
- **Usage** (`usage/kinds.ts`). `DOCUMENT_ISSUED` gets detail `QUOTE`. Whether it counts toward the plan's monthly documents is Basel's call (D-B3).

### 3.2 Server: the PDF (MUT-640 styles, all three)

- Title: הצעת מחיר / عرض سعر / Quote, with the Hebrew legal title on Arabic and English documents (D-PDF1).
- Number: QT-0007.
- The framed notice under the header (`noticeBox`, both layout families) reads `QUOTE_NOTICE`.
  - It gets `· פג תוקף` when the copy is produced after `validUntil`: the new option `expired: true`, set by the PDF route from `quoteFacts`.
  - It gets `· בוטל · CX-0003` when the quote is cancelled (the existing `cancelledAs`).
- Meta: Date, **Valid until** (new label: he בתוקף עד · ar ساري حتى · en Valid until), and the matter.
- No allocation row. No payment rows. No transfer line in v1.
- Grand total label: the generic total.
- On the converted 305/300, a meta row reads **Quote: QT-0007** (new label `fromQuote`).
- Digital signature, copy marks (MUT-1600), logo, accent and signature image all follow the existing path unchanged.

### 3.3 Data model and migrations

1. `2026121xxxxxx_mut1975_doc_type`: `ALTER TYPE "IssuedDocType" ADD VALUE 'QUOTE';` alone, because Postgres can't use a new enum value in the transaction that adds it (as with MUT-662).
2. `…_mut1975_quote_columns`:
   - `ALTER TABLE issued_documents ADD COLUMN "validUntil" VARCHAR(10), ADD COLUMN "quoteId" UUID;`. Adding a nullable column doesn't fire the row triggers, and no existing row is touched.
   - `CHECK (("docType" = 'QUOTE') = ("validUntil" IS NOT NULL))`.
   - `CHECK ("quoteId" IS NULL OR "docType" IN ('TAX_INVOICE','PAYMENT_REQUEST'))`.
   - `CREATE INDEX ON issued_documents ("organizationId", "quoteId") WHERE "quoteId" IS NOT NULL;`.
   - There's no FK, as with every issuing column (R-D1).
3. Same migration: `CREATE OR REPLACE VIEW issued_document_states`. It keeps every column, adds a QUOTE branch (settlement, outstanding and due date are NULL), and adds `validUntil`, `quoteCancelled` and `quoteConvertedId` (the live converted document, if any). A view has no "today", so the list query compares `validUntil` with the profile's today, as the overdue filter already does with `dueDate`. Change `settlement.ts`/`quote.ts` and the view in the same commit; the parity test (`store-prisma-issued-states.test.ts`) gains quote rows.
4. `schema.prisma`:
   - the enum value, plus the two columns with `///` docs;
   - `@@index([organizationId, quoteId])`;
   - `IssuedDocumentCounter` is unchanged.
5. No backfill: issued rows are immutable and no quote exists yet. Rollback: the columns are nullable and unused by old code. The enum value can't be dropped (the same hazard MUT-662 recorded), so add a DEPLOYMENT note.

### 3.4 Portal (`src/hosted`)

The UI pattern is chosen from the three wireframes (section 13, D-B1). Whatever option wins, these hold:

- **The issue drawer is reused** (`IssueDocumentDrawer`, drawer-first, `?issue=` key). Changes:
  - `TYPES` gains QUOTE. `allowedTypes` reads `rules.dealerTypes[].issues`.
  - `hasValidUntil` shows a **Valid until** date field (default: date + 30) where Due date sits for 305/300.
  - The "not a tax document" note under the type (the `paymentRequestNote` pattern, generalised to `notTaxDocumentNote`).
  - No allocation, transfer or payment sections for a quote.
- **Convert opens the same drawer** with `IssueStart`:
  - `{ docType: <target>, quoteId, customerId, currency, projectId, lines, discount, pricesIncludeVat, vatTreatment }`;
  - lines read-only (the existing `linked` mode that `fromEntry` uses);
  - the type control is limited to `quoteTargets`;
  - the date is today, and the due date is the usual suggestion;
  - every allocation and hold step works as it does today, which is why convert is not a separate pane.
- **Documents list** (`IssuedDocuments.tsx`, `IssuedDocumentsTable`):
  - A quote row shows its number (QT-0007), the client, and its total in its own currency.
  - Its state follows "a status chip only for problem states": open shows "Until 13 Jan" as plain muted text; expired shows a warning `Badge`, منتهي; converted shows a neutral `Badge`, حُوِّل · 1042; cancelled shows a neutral ملغى.
  - The doc-type filter gains Quote. Option B adds a Quotes view (section 13).
- **Document panel** (MUT-1593, `size="document"`):
  - The status strip shows the quote's state.
  - `issuedActions.ts` gains `convert` (the main action while OPEN or EXPIRED and the person may issue) and `cancel_quote` (menu).
  - `similar` stays.
  - A converted quote's main action is `download`, and its strip links to the converted document (opening it in the same panel).
  - `issuedStatus.ts` gains the quote rows. The phone copies the same table (MUT-1590's rule).
- **Icons**, from our set only:
  - `FileIcon` is the quote's type icon in `DocTypeIcon`.
  - `PendingIcon` (the hourglass) sits beside the Expired text.
  - `SwapHorizontalIcon` is on Convert.
  - Asking Claude Design for a dedicated quote icon is an optional follow-up, not a blocker.
- **Home** shows nothing for quotes (no totals on home).

### 3.5 Phone (`mutaba3a-flutter/mutaba3a`, read-only here; the phone session builds it)

Found by reading `lib/`:

- **Issuing lives in:**
  - `lib/domain/models/issued_document.dart`: `IssuedDocType`, `IssueRequest`, `IssueStart`, `PaymentRequestFacts`, `pickableDocTypes`, and the offer helpers at lines 477–575;
  - `presentation/screens/invoicing/issue_document_screen.dart`, with `TypeCard` in `issue_cards.dart`;
  - `data/repositories/invoicing_repository.dart`;
  - Riverpod in `presentation/providers/invoicing_providers.dart`.
- **List and detail:**
  - `issued_documents_list.dart` (`_StatePill`), the pure `issued_status.dart` (`IssuedChip`, `IssuedAction`, `mainActionOf`, `menuOf`), and `issued_document_screen.dart`;
  - a document opens as a 92% sheet from the list (`issued_document_sheet.dart`).
  - The phone already has a "convert-like" flow: Record payment on a payment request opens `IssueStart(docType: taxInvoiceReceipt, appliesToDocumentId)` (`issued_document_screen.dart:483`). Convert follows that pattern with `quoteId`.
- **What the phone needs:**
  - `IssuedDocType.quote('QUOTE')`. Every exhaustive switch (`docTypeLabel`, `docTitle`, `issueButtonLabel`, `issuedTitle` in `issued_pdf.dart`, `analyticsDocTypeOf`) must handle it before it compiles, which is good: nothing is missed.
  - `QuoteFacts` model; `IssueStart.quoteId` with locked lines; a Valid until row on the issue screen.
  - `TypeCard` Quote with "Not a tax document". `IssuedChip.expired | converted` and the quote's cancelled state.
  - `IssuedAction.convert | cancelQuote`; a convert target sheet (only with two targets); `InvoicingRepository` passes `validUntil` and `quoteId`.
  - **Unknown types:** older builds must skip a document whose type they don't know (ADR-271's rule). Verify `fromWire` on the current release before the server ships QUOTE. If it throws, the server ships first only behind the flag (D-B5).
- **Copy:** ARB keys in `app_{en,ar,he}.arb`, camelCase per kind (section 8).
- **Analytics:** `analytics_contract.dart` is pinned to mini-crm's `docs/analytics/events.json` by sha256. The phone syncs to contract 2.160.0.

### 3.6 Gating

QUOTE rides the existing `invoicing` gate (owner feature) and the issuing setup (MUT-646). A release flag `quotes` (operator feature, off by default) hides the type in `rules.dealerTypes[].issues` and refuses QUOTE with 422 `FEATURE_OFF` until the phone that understands it is in the stores. Following "local mirrors prod flags", local and QA turn it on through the next release's tfvars.

---

## 4. API contracts

| Route | Change |
|---|---|
| `POST /v1/issued-documents/preview`, `POST /v1/issued-documents` | `docType: QUOTE`. `validUntil?: IsoDate` (QUOTE only). `quoteId?: uuid` (TAX_INVOICE and PAYMENT_REQUEST only). The response gains `quote` / `fromQuote` (below). |
| `GET /v1/issued-documents` | `docType=QUOTE`; `quoteState=open,expired,converted,cancelled` (only with `docType=QUOTE`, else 422). |
| `GET /v1/issued-documents/counts` | `quotes: { open, expired, converted, cancelled }`. |
| `GET /v1/issued-documents/{id}` | `quote` or `fromQuote`. |
| `POST /v1/issued-documents/{id}/cancel` | Also QUOTE. |
| `GET /v1/issued-documents/{id}/events` | CONVERTED, FROM_QUOTE. |
| `GET /v1/issuing/rules` | `documentTypes[].hasValidUntil`, `dealerTypes[].quoteTargets`. |
| PDF routes | Unchanged signature. A quote's PDF prints the expired or cancelled notice when it applies. |

```jsonc
// IssuedDocument (additive)
"quote": {                       // QUOTE only, else absent
  "status": "OPEN" | "EXPIRED" | "CONVERTED" | "CANCELLED",
  "validUntil": "2027-01-13",
  "convertedTo": { "id": "…", "docType": "TAX_INVOICE", "number": 1042 } | null,
  "cancellation": { "number": 3, "cancelledAt": "…", "reason": null } | null
},
"fromQuote": { "id": "…", "number": 7 } | null   // on a 305/300 converted from a quote
```

`API_VERSION` becomes `1.4xx.0-mut1975` (the next minor at merge). Run `openapi:generate` and regenerate `src/hosted/api/schema.d.ts`.

---

## 5. Error states

| Code (status, `details.reason`) | When | Portal | Phone |
|---|---|---|---|
| 422 `FIELD_NOT_ALLOWED_FOR_TYPE` (field `validUntil` / `quoteId`) | `validUntil` on a non-quote; `quoteId` on a 320, 400 or 330 | never sent by the UI; banner | same |
| 422 `VALID_UNTIL_INVALID` | before the document date, or more than 365 days after it | under the field | under the row |
| 404 `NOT_FOUND` | `quoteId` unknown or from another profile | banner | banner |
| 422 `NOT_A_QUOTE` | `quoteId` names a non-quote | banner | banner |
| 409 `QUOTE_ALREADY_CONVERTED` (`details.document {id, docType, number}`) | a live converted document exists (including a race between two tabs) | banner with "Open 1042" | same |
| 409 `QUOTE_CANCELLED` | the quote is cancelled | banner | banner |
| 422 `QUOTE_TARGET_NOT_ALLOWED` | an exempt dealer converting to a 305, or a target outside `quoteTargets` | not offered | not offered |
| 422 `QUOTE_MISMATCH` (`details.field`) | the request differs from the quote | banner, "Reload the quote" | same |
| 409 `QUOTE_CONVERTED` | cancelling a converted quote | the menu item is hidden; banner | same |
| 422 `FEATURE_OFF` | the `quotes` flag is off | type hidden | type hidden |
| Existing codes | allocation, setup, D6 date rule, plan limit, matter… | unchanged | unchanged |

Every refusal code joins `document_issue_refused.code` (section 9).

---

## 6. Reuse analysis (COMPONENT_REGISTRY, PATTERNS)

| Need | Reused | New |
|---|---|---|
| Numbering | `IssuedDocumentCounter`, starting numbers (D3), gaps report | none |
| Money math | `composeDocument` | none |
| Immutability | `issuing_refuse_change` triggers | none |
| Cancel | `issued_document_cancellations`, the CX series, `/cancel` | `NOT_CANCELLABLE` code |
| Derived state | the `payment-request.ts` pattern, `deriveStates`, the view with parity test | `issuing/quote.ts`, view columns |
| PDF | `buildViewModel`, `noticeBox`, all styles, signing, copies | labels, `expired` option, `fromQuote` meta |
| Issue UI | `IssueDocumentDrawer` (linked lines, allocation steps) | Valid until field, `quoteId` start |
| Lists and panel | `IssuedDocumentsTable`, document panel, `issuedStatus.ts` / `issuedActions.ts` tables (the phone mirrors them) | quote rows in the tables |
| Badges and icons | `Badge` (warning, neutral), `FileIcon`, `PendingIcon`, `SwapHorizontalIcon` | none |
| Phone | `IssueStart`, `TypeCard`, `issued_status.dart`, `_CancelSheet` | `QuoteFacts`, convert target sheet |

No new component library entries are expected. If option B is chosen, its Quotes view reuses `SectionTabs` and the filter chips (`hp-chip`). No new pattern: "a non-tax document with derived status and a cancellation record" is ADR-271's pattern, extended.

---

## 7. Impact analysis

- **Issuing core, the IL pack and every exhaustive switch on `IssuedDocType`.** TypeScript and Dart refuse to compile until each is handled. On the server: `labels.ts`, `pdf/model.ts`, `settlement.ts`, `document-events.ts`, `usage/kinds.ts`, `sample.ts` (no QUOTE sample needed), the serializers and the schemas.
- **Statutory outputs:** the uniform file, the journal and PCN874 must be provably unchanged. The fixture test re-runs, the BKMVDATA bytes are identical for a profile that has quotes, and the simulator run isn't needed again.
- **Postgres view replaced.** The parity test guards it.
- **Old phone builds** must tolerate an unknown `docType`. This is checked before the flag goes on (D-B5).
- **Accountants:** read access as today (they see quotes in the documents list under a grant, and they can't convert or cancel). The desk and VAT period summaries read the ledger, which quotes never touch.
- **Malafat (delegated):** issuing routes accept PERSON_OR_MALAFAT. Quotes come through Malafat with no extra work; MAL may want a ticket to show them. Not in this ticket.
- **Signed-out portal:** issuing isn't offered in local mode. The memory store still implements everything for tests.
- **Registration (MUT-567):** nothing to change. Update the one sentence in `online-form-answers.md`.
- **Performance:** one extra batched read per page (converted documents by `quoteId`, which is indexed). No N+1 queries.

---

## 8. i18n (ar, en, he; Arabic marked DRAFT for the `arabic-copy-pass`, English for `/slopmonster`)

Minimal copy: states, labels and actions only, with no explainer sentences.

| Key (portal `src/hosted/i18n/*.json`; phone ARB in camelCase) | ar (DRAFT) | en | he |
|---|---|---|---|
| `hosted.issue.types.QUOTE` / `issueDocQuote` | عرض سعر | Quote | הצעת מחיר |
| `hosted.invoicing.docTypes.QUOTE` | عرض سعر | Quote | הצעת מחיר |
| `hosted.issue.notTaxDocumentNote` (generalises `paymentRequestNote`) / `quoteNotTax` | ليس مستنداً ضريبياً. | Not a tax document. | אינו מסמך מס. |
| `hosted.issue.validUntil` / `quoteValidUntil` | ساري حتى | Valid until | בתוקף עד |
| `hosted.issue.quote.until` (list meta) | حتى {date} | Until {date} | עד {date} |
| `hosted.issue.quote.status.EXPIRED` / `quoteExpired` | منتهي | Expired | פג תוקף |
| `hosted.issue.quote.status.CONVERTED` / `quoteConverted` | حُوِّل · {number} | Converted · {number} | הומרה · {number} |
| `hosted.issue.quote.status.CANCELLED` | ملغى | Cancelled | בוטלה |
| `hosted.issue.quote.convert` / `quoteConvert` | تحويل | Convert | המרה |
| `hosted.issue.quote.convertTo` / `quoteConvertTo` | تحويل إلى | Convert to | המרה ל |
| `hosted.issue.quote.convertedTo` (strip) | حُوِّل إلى {type} {number} | Converted to {type} {number} | הומרה ל{type} {number} |
| `hosted.issue.quote.fromQuote` (converted doc's fact) | من عرض السعر {number} | From quote {number} | מהצעת מחיר {number} |
| `hosted.issue.quote.expiredOn` | انتهى في {date} | Expired {date} | פג תוקף ב־{date} |
| `hosted.issue.quote.cancel` / `quoteCancel` | إلغاء عرض السعر… | Cancel quote… | ביטול הצעת המחיר… |
| `hosted.issue.quote.cancelConfirm` | يُلغى {number} ولا يمكن تحويله. | {number} will be cancelled and can't be converted. | {number} תבוטל ולא ניתן יהיה להמיר אותה. |
| `hosted.issue.offer.QUOTE` / `issueButtonQuote` | إصدار عرض سعر | Issue quote | הפקת הצעת מחיר |
| `hosted.issue.quote.errors.alreadyConverted` | حُوِّل إلى {type} {number}. | Already converted to {type} {number}. | כבר הומרה ל{type} {number}. |
| `hosted.issue.quote.errors.cancelled` | عرض السعر ملغى. | This quote is cancelled. | הצעת המחיר בוטלה. |
| `hosted.issue.quote.errors.mismatch` | تغيّر عرض السعر. أعد فتحه. | The quote changed. Open it again. | הצעת המחיר השתנתה. פתחו אותה מחדש. |
| `hosted.issue.quote.filter` (option B tab) | عروض الأسعار | Quotes | הצעות מחיר |

- **Dates.** Every date goes through `getLocale(language)`, so Arabic uses Levantine months (13 كانون الثاني 2027). Any time is 24-hour (CLOCK_24H). Every number is wrapped in `<bdi>`, and QT-0007 is LTR.
- **Glossary.** Arabic for a business's customer is زبون and for an accountant's client is عميل. Quotes use the business's customer, so any copy that names them says «الزبون». No new rare words: عرض سعر is the everyday word; avoid «تسعيرة».
- **PDF labels** (`issuing/pdf/labels.ts`): `validUntil`, `fromQuote`, and the `QUOTE_NOTICE` and `EXPIRED_MARK` above, in he, ar and en. The Hebrew legal title is printed on Arabic and English documents.

---

## 9. Analytics (contract 2.159.0 → 2.160.0; never skipped)

- `document_issued`, `document_issue_refused`, `issued_document_action`: `doc_type` gains `quote`.
- `document_issued` gains:
  - `from_quote: boolean` (a 305/300 converted from a quote; absent from older senders);
  - `quote_age: same_day | under_7 | 7_to_30 | over_30` (days from the quote's date to the conversion; only with `from_quote`);
  - `quote_expired: boolean` (converted after its valid-until date; only with `from_quote`);
  - `valid_days: under_15 | 15_to_30 | 31_to_60 | over_60` (on a quote).
- `issued_document_action.action` gains `convert` and `cancel_quote`. `state` gains `open`, `expired` and `converted`.
- `document_issue_refused.code` gains `quote_already_converted`, `quote_cancelled`, `quote_mismatch`, `quote_target_not_allowed`, `valid_until_invalid` and `not_a_quote`.
- Never a number, a client, an amount or a date. Emitters are portal, ios and android. The phone syncs the sha256 pin. The PostHog dashboard row for "quote → invoice conversion" is a follow-up note in `docs/analytics/README.md`, not a new event.

---

## 10. Cost and infra

No new service, queue or third-party call. Two nullable columns, one partial index, one view replaced. PDF rendering cost is the same as any document. INFRA.md is unchanged, apart from the operator flag `quotes` in `production.tfvars` at release.

---

## 11. Tech debt

- None is introduced on purpose.
- Possibly filed (Jira, label `tech-debt`, epic MUT-804) if the build confirms it: making `DocumentTypeFacts.code` nullable leaves `IL_DOC_TYPE_CODES` typed over coded types only, and a future second country's statutory file must use `statutoryTypes(pack)` too. That's a one-line Task, filed only if a caller can't be moved to the helper in this ticket.
- The quote icon reuses `FileIcon` (from our set). A dedicated icon is a design follow-up, not debt.

---

## 12. Room for MUT-2010 (acceptance by link)

- **States.** `QUOTE_STATUSES` leaves a slot for ACCEPTED, derived from a future insert-only `issued_document_acceptances` record (documentId, acceptedName, acceptedAt, via ShareLink). It lives beside cancellations; the quote row is never updated.
- **Expiry.** Acceptance is refused after `validUntil`, so the field this ticket adds is the rule MUT-2010 needs.
- **Convert.** It works the same from an accepted quote. Accepted doesn't block conversion; it informs it.
- **Share.** The quote already goes out through the existing send/share path (MUT-641, DOCUMENT_SEND), so MUT-2010 adds the accept button to the public page, not a new sharing system.

---

## 13. UI options (wireframes)

`.claude/designs/mut-1975-wireframes/`: option A, option B, option C. Each shows the portal and the phone in Arabic RTL, covering issuing, the list with expiry states, the detail with Convert, and the convert step.

- **A · One more type (recommended).** Quote is a type in the existing issue drawer and phone type cards. Quotes sit in Income › Documents with their state, and a type filter chip "عروض الأسعار". Convert opens the same drawer pre-filled with the lines locked. The least new surface, with one home for documents.
- **B · Quotes tab.** Income's tabs gain «عروض الأسعار» (the phone's Documents gains a segment), with its own state chips (سارية · منتهية · محوّلة) and a "عرض سعر جديد" button that opens the drawer locked to Quote. Convert is the same drawer. Best when quotes are a daily pipeline; it adds a tab.
- **C · Convert in place.** Like A for issuing and the list, but Convert happens on the document itself: two target buttons and an in-place confirm with the date and the new totals, then Issue. It's the fastest, but it can't carry the allocation and hold steps a tax invoice may need, so a 305 that needs a number falls back to the drawer.

---

## 14. QA scenarios

### Portal (`qa/features/portal/issuing.yaml`, specs in `qa/specs/portal/issuing.spec.ts`, tags `@portal.issuing.<id>`)

| id | tier | Steps (as the user says them) | Expect |
|---|---|---|---|
| `quote-issue` | secondary | Open Income › Documents, Issue a document, choose Quote, Client 1, two lines (1,000 and 500), keep Valid until, Issue | The drawer shows "Not a tax document" and no allocation. It takes QT-0001; the row reads "Until <date + 30>"; the PDF title is عرض سعر with the notice; nothing appears under Owed |
| `quote-convert-invoice` | secondary | Open QT-0001, Convert, Tax invoice, Issue | The drawer shows the same two lines, read-only. Tax invoice N is issued with "From quote QT-0001"; the quote reads Converted · N; Owed gains N; Convert is gone from the quote |
| `quote-convert-twice` | secondary | In a second tab, convert the same quote again | Refused: "Already converted to tax invoice N", with a link to it |
| `quote-convert-request-exempt` | secondary | On an exempt-dealer profile, issue a quote and convert it | Only Payment request is offered; PR-000x is issued with no VAT |
| `quote-expired` | secondary | Issue a quote dated 40 days ago with a 30-day validity (seeded), open it, download a copy, convert it | The row and the panel show منتهي; the PDF copy's notice adds פג תוקף; convert is still allowed and the drawer shows Expired |
| `quote-cancel-reconvert` | secondary | Convert a quote into a payment request, cancel the request, convert the quote again into a tax invoice | After the cancel the quote is open again; the second convert succeeds |
| `quote-not-in-vat` | secondary | Issue a quote with VAT, open the VAT period and the uniform-file export for the month | The VAT totals and the file's documents count are unchanged |

### Phone (`mutaba3a-flutter/mutaba3a/qa/features/ios/issuing.yaml`)

| id | Steps | Expect |
|---|---|---|
| `quote-issue-phone` | More › Issue document, Quote, client, line, Issue | QT number; the Valid until row; "Not a tax document" |
| `quote-list-phone` | Income › Documents | The quote row with "Until …", an expired quote with منتهي |
| `quote-convert-phone` | Open the quote, Convert, Tax invoice, Issue | Same lines, locked; the new invoice shows "From quote"; the quote reads Converted |

Phone form factors per `qa.config.mjs` (phone; tablet in portrait and landscape), on the shared simulators only.

---

## 15. Build order (slices)

1. **Server, core.**
   - The enum migration; the column, check, index and view migration.
   - `types.ts` / `pack.ts` / `il/documents.ts` / `il/dealers.ts` (`quoteTargets`, `statutoryTypes`).
   - `issuing/quote.ts`; `labels.ts`; the ledger plan.
   - The issue and preview fields (`validUntil`, `quoteId`), with the convert checks under the row lock.
   - Cancel for QUOTE; reads (`quote`, `fromQuote`); the list `quoteState` and counts; the events log.
   - The rules read; the exclusions (uniform file, journal, PCN874, period pack, retention name); usage detail.
   - The `quotes` flag; OpenAPI; `API_VERSION`; the memory store; `test:db` (the view parity, the convert race, the triggers).
   - ADR-567. Check that the uniform file fixture is unchanged.
2. **Server, PDF.** Title, notice, valid until, the expired/cancelled notice, and `fromQuote` on the converted document, in all three styles and three languages, with PDF snapshot tests.
3. **Analytics contract 2.160.0** (`docs/analytics/events.json`, portal guard tests).
4. **Portal.**
   - Regenerate the types; the drawer (Quote type, Valid until, the `quoteId` start with locked lines, the refusal banners).
   - `issuedStatus.ts` / `issuedActions.ts` tables; the list row and chip; the filter (and the option B view if chosen).
   - The document panel's strip and actions; cancel; i18n in ar, en and he (Arabic draft → `arabic-copy-pass`); events.
   - The QA features and specs, run once until they pass.
5. **Phone** (in the Flutter repo, by its session).
   - The model, repository and providers; the issue screen and type card; the list and detail; the convert sheet; cancel.
   - ARB in ar, en and he; the analytics contract sync; the status tables mirrored with the same test cases.
   - The QA features and recorded flows.
6. **QA and knowledge.** Release-QA portal run, phone flows; CHANGELOG, DECISIONS (ADR-567), SYSTEM_OVERVIEW (document types), TEST_PLAN, PATTERNS (none expected); the `online-form-answers.md` sentence.

The flag stays off in production until slice 5 is in the stores (D-B5).

---

## 16. Decisions for Basel

Each item gives the recommended default first.

1. **D-B1 UI option.** **A**, one more type in the existing drawer and documents list: the least new surface, and one home for every document. B if quotes are a daily pipeline for most customers.
2. **D-B2 Default validity.** **30 days** after the quote's date, editable per quote: the common Israeli practice, and long enough that most quotes don't expire before an answer.
3. **D-B3 Plan limits.** **A quote doesn't count** toward the monthly documents limit (usage still records it): otherwise one sale costs two documents (the quote and its invoice).
4. **D-B4 Converting an expired quote.** **Allowed, with the Expired state shown in the drawer**: the owner, not the system, decides whether an old price still stands. Only the customer's acceptance by link (MUT-2010) is refused after expiry.
5. **D-B5 Rollout.** **Behind a `quotes` flag until the phone release that understands QUOTE is in the stores**: older phones must not meet an unknown document type.
6. **D-B6 Editing after issue.** **No: quotes are immutable like every issued document**. Revise with Similar, then cancel the old one. It keeps the number series honest, and MUT-2010 needs the accepted version fixed.
7. **D-B7 Convert targets.** **Tax invoice and payment request only** (the ticket's scope), not tax invoice-receipt: paid on the spot can follow as a one-line `quoteTargets` change once asked for.

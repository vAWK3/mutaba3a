# MUT-1975: Quote (הצעת מחיר) as an issued non-tax document that converts to an invoice

**Status:** Design brief, revised on 2026-12-14 after Basel's answers (section 16; N1-N8 answered in 16.2, N6 and the Starter reading unconfirmed). Option A is chosen; amend at convert and partial conversion are in scope. **Server built** (both slices, 16.3 lists what changed); portal and phone not yet.

**Epic:** MUT-1588 (Quotes and more document types). This brief is the spike MUT-1603's deliverable and replaces MUT-671's build scope (closed as a duplicate). MUT-2010 (the customer accepts from a link) builds on it.

**Related files:**
- Wireframes: `.claude/designs/mut-1975-wireframes/index.html` (option A, portal and phone, Arabic RTL; B and C are kept as files but are no longer offered).
- Test plan: `mut-1975-quote-tests.md`.

**ADR-568** (renumbered: MUT-1647 took 567): "A quote is an issued non-tax document outside every tax file. It converts in shares into payment requests, tax invoices or invoice-receipts until it is covered, and each conversion is an insert-only record of what was quoted, what was issued and why it differed."

---

## 1. Problem

Businesses send a price offer (הצעת מחיר / عرض سعر) before the work. MTB3A can't issue one, so the offer leaves from Word or a competitor (iCount, Morning), and the invoice is typed again in MTB3A. Basel's top priority (2026-12-14). Real jobs are also billed in parts (50% upfront, the rest on delivery), and the final price is often negotiated after the quote.

### Acceptance criteria (ticket, plus Basel's 2026-12-14 answers)

1. **Issue.**
   - A quote is issued with a client, lines, totals and a valid-until date. The date defaults to 30 days after the quote's date and can be edited per quote.
   - It takes the next number in its own series (`QT-0007`).
   - It has a PDF in Hebrew, Arabic or English, in the business's style (MUT-640), stating that it is not a tax document.
2. **Not a tax document.**
   - A quote never asks for an allocation number.
   - It never appears in VAT totals, PCN874, the uniform file (BKMVDATA), the B100 journal or the period pack.
   - It posts no Owed and no Received.
3. **Never capped.**
   - A quote never counts toward any plan's documents cap, on every plan, Starter included.
   - Usage still records it (`DOCUMENT_ISSUED`, detail `QUOTE`).
   - A conversion is an ordinary issue: it counts and is capped like any document (16.1, D-B3).
4. **Convert.**
   - From a quote, the person issues a tax invoice, a payment request or a tax invoice-receipt.
   - An exempt dealer issues a payment request, or a receipt if Basel agrees (N6).
   - The client and currency are the quote's.
   - The drawer starts with the quote's lines (or the share line, see 6), and the person may change lines, prices and discount before issuing.
5. **Amend.**
   - When the issued document differs from what was proposed, the person chooses Negotiated or Counter-offer, with an optional note.
   - Each conversion is recorded:
     - the quote's original totals;
     - the share it covers;
     - the issued document and its total;
     - the outcome (As quoted, Negotiated or Counter-offer) and the note.
   - The quote's detail lists its conversions.
6. **Partial.**
   - A conversion covers the whole remainder, a percent of the quote, or an amount.
   - A quote converts again and again until nothing remains. It is refused only when nothing remains.
   - Converted and remaining are shown in the quote's currency (ADR-004; a quote has one currency).
   - A cancelled payment request, or an invoice fully cancelled by credit notes, gives its share back.
7. **States.** Open, Partly converted, Converted, Expired, Cancelled.
   - Expired is shown on screen and on any PDF copy produced after the valid-until date.
   - Converting an expired quote is allowed.
8. **Cancel.**
   - A quote is cancelled by a record (CX series, optional reason), as a payment request is.
   - A cancelled quote doesn't convert. Its live conversions stay.
9. **Phone parity.** The Flutter app issues, lists, shows, converts (with amend and shares) and cancels.
10. **Analytics** ship with the ticket (section 9).
11. **QA.** Release-QA features with passing specs, in `qa/features/portal/issuing.yaml` and the phone's `qa/features/ios/issuing.yaml`.

### Out of scope

- Customer acceptance by link (MUT-2010; this design leaves room for it, section 12).
- A final invoice that lists the quote's lines and deducts earlier advances (MUT-669, section 6.4).
- Pipeline, follow-ups and reminders; orders (הזמנה 100); proformas.
- Editing a quote after it is issued (D-B6: Similar, then cancel the old one).
- A per-profile default validity.
- A transfer line on the quote.
- Converting into a currency other than the quote's.

---

## 2. Evidence: what the code and the specs say

| Question | Evidence | Answer |
|---|---|---|
| Does the uniform file have a quote type? | The registration's documents popup lists every 1.31 type (`docs/operations/tax-authority/registration/online-form-answers.md`; MUT-1325 copies the full list). It has הזמנה (100), delivery and return notes, purchase and stock documents. **No הצעת מחיר.** | **No type code**, so quotes are never in the export, and the registration doesn't change: there is no row to tick. The note "When MUT-671 (quote, order) ships, update the registration" becomes "an order would; a quote has no row". |
| Tax document? | PAYMENT_REQUEST already models a non-tax document (`taxDocument: false`, ADR-271). PCN874 picks rows by a whitelist (`SALE_SIGN`: 305, 320, 330). | QUOTE: `taxDocument: false`, `vatBearing: true` (it shows VAT, so the invoice matches), `code: null`. |
| Numbering | `IssuedDocumentCounter` is keyed `(organizationId, docType)`, and the counter upsert is the first statement of the issue transaction (MUT-568 fix 3). | Quotes get their own gap-free series per profile with no new table. Starting number: `PUT /v1/issuing/starting-numbers/QUOTE` (D3). |
| Immutable? | `issuing_refuse_change` triggers on every issuing table. | Quotes and conversion records are insert-only. |
| Owed | `ledger-plan.ts`. A payment request posts an ADJUSTMENT Owed when issued with no entry. | A quote posts nothing. Each conversion posts through its target's own plan: 305 an ISSUED_DOCUMENT Owed, 300 an ADJUSTMENT Owed, 320 an Owed paid in full. |
| The caps | `usage/kinds.ts` `meterOf('DOCUMENT_ISSUED')` = `DOCUMENTS` for every type. `documentCapOf` (MUT-731) passes the cap. `recordUsageTx` raises `UsageCapReached`. Starter: `documentsPerMonth: 3` (`billing/plans.ts`). | `meterOf(kind, detail)` returns **null for detail QUOTE**: recorded, never metered, never capped. `documentCapOf` returns null for QUOTE. A conversion keeps the normal meter and cap. |
| Payment request → invoice-receipt in Israel | ADR-271: each payment on a payment request gets its own 320 (or a 400 for an exempt dealer) that refers to it. The request stays non-tax. | A share converted into a payment request is billed and reported exactly as today. The quote counts the request's share. Payments on the request don't change the quote's coverage. A live 320 on the request blocks cancelling the request (D18), so the share can't come back while money stands on it. |
| Final invoice after advances (MUT-669) | Backlog. A 305 for the full job that lists the advances and deducts them; the Tax Authority's reporting is to be confirmed with the accountant. | Out of scope. Partial conversion here bills **each share as its own document**, so VAT is counted once per share and no deduction document is needed. Section 6.4. |
| Link fields | `originalId` already means a credit note's original and a 320/400's payment request. | Not reused. The link lives in a new `quote_conversions` record (3.3). |
| States | Derived (`settlement.ts`), mirrored by the view `issued_document_states` with a parity test. | A quote has settlement null (no unpaid or paid chip). Its own facts (status, converted, remaining) come from `issuing/quote.ts` and are mirrored in the view. |

---

## 3. Solution

### 3.1 Server: the issuing core

**Types and the pack**
- **`issuing/types.ts`.** `QUOTE` joins `ISSUED_DOC_TYPES`. `DOC_TYPE_RANK.QUOTE = 5` (last, since it has no code). The rank-to-code contract test skips null codes.
- **`jurisdictions/pack.ts`.**
  - `DocumentTypeFacts.code` becomes `number | null`.
  - New fact `hasValidUntil`.
  - New `DealerRule.quoteTargets`.
  - The statutory consumers (uniform file export, journal, stream, report, `uniform-file-source.ts`) iterate `statutoryTypes(pack)`, the coded types only.
- **`il/documents.ts`.** `QUOTE: { code: null, vatBearing: true, taxDocument: false, takesPayment: false, hasDueDate: false, hasValidUntil: true, needsCustomer: true }`.
- **`il/dealers.ts`.**
  - QUOTE joins `EVERYTHING` and EXEMPT's `issues`.
  - `quoteTargets`:
    - LICENSED, COMPANY, NONPROFIT: `['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT']` (D-B7);
    - EXEMPT: `['PAYMENT_REQUEST']`, plus `RECEIPT` if Basel agrees (N6).
  - Pack version: minor bump.

**`issuing/quote.ts`** (new, pure)
- `QUOTE_STATUSES = ['OPEN', 'PARTLY_CONVERTED', 'CONVERTED', 'EXPIRED', 'CANCELLED']`.
- `quoteFacts(quote, conversions[], cancellation, today)` returns:
  `{ status, expired, validUntil, quotedGrossMinor, convertedMinor, remainingMinor, conversions[], cancellation }`.
  - `convertedMinor` is the sum of `coversMinor` over the **live** conversions.
  - `remainingMinor` = quoted gross − converted, never below 0.
  - Status precedence: CANCELLED, then CONVERTED (remaining 0), then PARTLY_CONVERTED (converted > 0), then EXPIRED (today > validUntil), then OPEN.
  - `expired` is also true on a partly converted quote past its date, so the screen can say both.
- **Live conversion.**
  - A payment request is live until cancelled.
  - A 305 or 320 is live until credit notes cover its gross.
  - A partial credit keeps the whole share (N4).
- **`shareOf(choice, quote, facts)`** turns Full, Percent or Amount into `coversMinor`:
  - Full: the remainder.
  - Percent: `percent × quotedGross`, half up, to the minor unit.
  - Amount: as typed.
- **`proposalOf(quote, share, facts)`** gives the lines the drawer starts with:
  - **Full on an untouched quote:** the quote's own lines, discount and VAT setting.
  - **Anything else:** one share line, «50% من عرض السعر QT-0007» / "Remaining balance of quote QT-0007", in the quote's language. Its price includes VAT and equals `coversMinor`, so the share's total is exact.
  - If the quote mixes taxable and exempt lines, the share splits into one line per treatment in the quote's proportion (largest remainder).
  - N1 and N2 are the decisions behind this.
- **`amendmentOf(proposal, request)`** returns `{ amended, deltaPercent }`.
  - `amended` is true when any line, price, quantity, discount or VAT flag differs from the proposal.
  - `deltaPercent` = (issued gross − coversMinor) / coversMinor, rounded to one decimal.
- **`convertRefusal(...)`** returns the codes in section 5.

**Labels, compose, ledger**
- **`issuing/labels.ts`.**
  - Titles: הצעת מחיר / عرض سعر / Quote.
  - `QUOTE_NOTICE`: «הצעת מחיר · אינה חשבונית מס» / «عرض سعر · ليس فاتورة ضريبية» / "Quote · not a tax invoice".
  - `EXPIRED_MARK`.
  - The share-line descriptions (percent, amount, remainder) in three languages.
  - `documentNumberLabel('QUOTE', n)` = `QT-0007`.
- **`compose.ts`.** Unchanged math. A QUOTE gets `fx: null`: nothing is reported from it, so there is no frozen shekel figure. A conversion takes the Bank of Israel rate on its own date, as any document does.
- **`ledger-plan.ts`.** QUOTE posts nothing. A conversion is planned as its own type.

**Issue route** (`POST /v1/issued-documents` and `/preview`)
- `validUntil` (QUOTE only).
- `fromQuote: { id, share: { mode: 'FULL' } | { mode: 'PERCENT', percent: '50' } | { mode: 'AMOUNT', amount: '6000.00' }, outcome?: 'NEGOTIATED' | 'COUNTER_OFFER', note?: string ≤ 300 }`, on the quote's targets only.

**Convert inside the issue transaction**
- After the counter lock, `SELECT … FOR UPDATE` on the quote row. Triggers fire only on UPDATE and DELETE, so the lock is allowed.
- Read its cancellation and conversions, then:
  - compute `coversMinor`;
  - refuse what `convertRefusal` refuses;
  - check that the client and currency equal the quote's;
  - compare the request with `proposalOf`.
- If amended without an outcome: 422 `CONVERT_OUTCOME_REQUIRED`. If not amended, the outcome is AS_QUOTED (one sent is ignored).
- Insert the document, then the conversion record, in the same transaction.
- The preview answers `fromQuote: { coversMinor, remainingAfter, amended, deltaPercent }`. The drawer asks the outcome only when `amended`.
- Everything else in the issue path is unchanged for the converted document: allocation, Plan B, holds, the customer-tax-ID rule, the matter (the quote's `projectId` carries over), the D6 date rule, payment lines for a 320.
- VAT is recomputed at the new document's date.

**Caps** (D-B3)
- `meterOf` and `documentCapOf` exempt QUOTE.
- The conversion takes the ordinary cap. On Starter, the fourth document of the month is refused with `PLAN_LIMIT` and the usual cap-reached notice, upgrade and gift path. The quote stays as it was.
- Usage reports (`usage/reports.ts`) leave QUOTE out of "documents".

**Cancel** (`POST /v1/issued-documents/{id}/cancel`)
- Also takes a QUOTE: the same insert-only cancellation record and CX series.
- A partly converted quote may be cancelled. It closes the remainder, and its live conversions stay (N5).
- A fully converted quote: 409 `QUOTE_CONVERTED`.
- `NOT_CANCELLABLE` joins `NOT_A_PAYMENT_REQUEST`, which is kept for old clients.

**Reads** (`deriveStates`)
- Each QUOTE carries `quote: QuoteFacts`, batched per page.
- A converted document carries `fromQuote: { id, number, mode, percent, coversMinor, outcome, note }`.
- A quote's settlement, outstanding and due date are null.

**Lists and log**
- `GET /v1/issued-documents?docType=QUOTE&quoteState=open|partly|converted|expired|cancelled`.
- `counts.quotes`: counts only, never money.
- Events log:
  - a quote: ISSUED, SENT, SHARED, DOWNLOADED, CONVERTED (one per conversion: `to`, `mode`, `outcome`), CANCELLED;
  - a converted document: FROM_QUOTE.

**Rules read**
- `documentTypes[].hasValidUntil`, `dealerTypes[].quoteTargets`.

**Exclusions** (each with a test)
- Uniform file and journal (`statutoryTypes`), PCN874 (whitelist), the period pack, the books check, income invoices, documents due and statement tags.
- The retention archive keeps quotes and names them `QT-0007.pdf`.

**Gate**
- The `quotes` operator flag (D-B5). While it is off, QUOTE is hidden from the rules and refused with 422 `FEATURE_OFF`.

### 3.2 Server: the PDF (MUT-640, all styles)

**A quote's PDF**
- Title and number QT-0007, with the Hebrew legal title on Arabic and English documents.
- The framed notice reads `QUOTE_NOTICE`. It adds `· פג תוקף` on a copy produced after `validUntil` (new option `expired`), and `· בוטל · CX-…` when cancelled.
- Meta: Date, **Valid until**, matter.
- No allocation, payment or transfer rows.
- **The PDF never shows conversions, outcomes or notes.** They are the business's own record (N7).

**A converted document's PDF**
- It gains one meta row: «עפ״י הצעת מחיר QT-0007». A share adds «· 50%».
- Its lines are whatever was issued.

### 3.3 Data model and migrations

1. **`…_mut1975_doc_type`.** `ALTER TYPE "IssuedDocType" ADD VALUE 'QUOTE';`, in a migration of its own, as with MUT-662.
2. **`…_mut1975_quotes`.**
   - `issued_documents ADD COLUMN "validUntil" VARCHAR(10)`, plus `CHECK (("docType" = 'QUOTE') = ("validUntil" IS NOT NULL))`. A nullable column fires no row trigger.
   - **New table `quote_conversions`.** Insert-only, with the `issuing_refuse_change` triggers and no foreign keys (R-D1). It is kept 7 years with the documents, and the purge catalog lists it as retained.

     | column | type | |
     |---|---|---|
     | `id` | uuid PK | |
     | `organizationId` | uuid | |
     | `quoteId` | uuid | |
     | `documentId` | uuid, **unique** | one conversion per issued document |
     | `currency` | varchar(3) | the quote's |
     | `quoteNetMinor`, `quoteVatMinor`, `quoteGrossMinor` | bigint | the quote's original totals, frozen |
     | `mode` | varchar(8) | FULL, PERCENT or AMOUNT |
     | `percentBasisPoints` | int null | PERCENT only (1–10000) |
     | `coversMinor` | bigint | the share of the quote this conversion settles |
     | `issuedGrossMinor` | bigint | the issued document's gross |
     | `amended` | boolean | |
     | `outcome` | varchar(16) | AS_QUOTED, NEGOTIATED or COUNTER_OFFER; CHECK: AS_QUOTED ⇔ not amended |
     | `note` | varchar(300) null | |
     | `createdAt`, `createdByUserId`, `requestKey` | | as on cancellations |

     Indexes: `(organizationId, quoteId)`, `UNIQUE(documentId)`, `UNIQUE(organizationId, requestKey)`.
3. **Same migration: replace the `issued_document_states` view.**
   - A QUOTE has null settlement, outstanding and due date.
   - It gains `validUntil`, `quoteCancelled` and `quoteConvertedMinor` (the sum of `coversMinor` over live conversions, joined the way the request facts are joined).
   - The list query compares `validUntil` with the profile's today, as overdue compares `dueDate`.
   - The parity test gains quote rows.
4. **`schema.prisma`.** The enum value, the column, the model `QuoteConversion` with `///` docs.
5. **No backfill.** Rollback: the column and table are unused by old code. The enum value can't be dropped, so add a DEPLOYMENT note, as MUT-662 did.

### 3.4 Portal (`src/hosted`, option A)

**Issue**
- The existing `IssueDocumentDrawer` (`?issue=`) gains:
  - the Quote type (read from `rules.dealerTypes[].issues`);
  - **Valid until** in place of the due date (default +30);
  - the "Not a tax document." note.
- A quote has no allocation, payment or transfer sections, and no plan-limit notice (quotes are never capped).

**List**
- Income › Documents shows quote rows: QT-0007, the client, and the total in its own currency.
- The state shows a chip only for problem or end states:
  - open: plain muted «حتى 13 كانون الثاني»;
  - partly converted: neutral `Badge` «حُوِّل 50%»;
  - converted: neutral «حُوِّل»;
  - expired: warning «منتهي» with `PendingIcon`;
  - cancelled: neutral «ملغى».
- The type filter chip is «عروض الأسعار».

**Detail** (document panel, MUT-1593)
- The strip shows the state and, for a partly converted quote, **«المتبقي ₪6,195.00»**. The main action is **Convert** while something remains.
- Under the facts, a **Conversions** group (`RowGroup` rows), one per conversion, each opening its document in the panel:
  - the document's type and number;
  - the share (100%, 50%, or the amount) and the issued total;
  - the outcome word with its delta («بعد تفاوض · ‎−3%»);
  - the note on a second muted line.
- A share given back (its document cancelled or credited) shows struck-through with «أُعيد».
- The menu: Cancel quote, Similar, View PDF, Download, Print.

**Convert** (the same drawer, so allocation and holds keep working)
- **How much:** a `SegmentedControl` with Full / Percent / Amount. Percent and Amount show one field. Under it, a line: «المتبقي بعد التحويل ₪6,195.00».
- **Type:** limited to `quoteTargets`.
- **Lines:** editable, starting from `proposalOf`.
- **The outcome:** as soon as the preview answers `amended`, an «ما سبب التغيير؟» choice appears above the totals: Negotiated · Counter-offer (radio, required), and Note (optional, one line). It disappears again if the lines return to the proposal.
- **Footer:** «إصدار <type>».
- A 320 shows its payment section as today.
- At the plan cap: the usual notice, with the same component and copy as any issue.

**Tables**
- `issuedStatus.ts` and `issuedActions.ts` gain the quote rows (`convert`, `cancel_quote`). The phone mirrors them.

**Icons** (our set only)
- `FileIcon` (quote), `PendingIcon` (expired), `SwapHorizontalIcon` (convert), `LockIcon` (the read-only client and currency in the convert drawer), `EditIcon` (an amended line's marker).

**Home:** nothing (no totals on home).

### 3.5 Phone (`mutaba3a-flutter/mutaba3a`, read here, built by the phone session)

**Where it goes**
- Issuing: `lib/domain/models/issued_document.dart` (`IssuedDocType`, `IssueRequest`, `IssueStart`, `pickableDocTypes`), `issue_document_screen.dart`, `issue_cards.dart` (`TypeCard`), `invoicing_repository.dart`, `invoicing_providers.dart`.
- Lists and detail: `issued_documents_list.dart`, `issued_status.dart`, `issued_document_screen.dart` and the 92% sheet.
- Convert copies **Record payment** on a payment request (`issued_document_screen.dart:483`, an `IssueStart` that names its source document).

**What the phone needs**
- **Model:** `IssuedDocType.quote`. Every exhaustive switch (`issued_pdf.dart` labels, `analyticsDocTypeOf`) handles it, and the compiler finds them.
- **Data:** `QuoteFacts` with its conversions; `IssueStart.fromQuote`.
- **Issue screen:** a Valid until row; the Quote `TypeCard` («ليس مستندًا ضريبيًا»).
- **Convert:**
  - a **convert sheet**: target (only if more than one), then How much (Full · Percent · Amount, with the remaining line);
  - then the issue screen with editable lines;
  - the outcome choice appears in the banner slot above the pinned primary when the preview says `amended`.
- **Detail:** a Conversions group and the remaining amount.
- **Status table:** `IssuedChip` gains `partlyConverted`, `converted` and `expired`; `IssuedAction` gains `convert` and `cancelQuote`.
- **Old builds:** they must skip an unknown type (ADR-271). That is why the flag stays off until this phone build is in the stores (D-B5).
- **Copy and analytics:** ARB keys in ar, en and he; the analytics contract pin moves to 2.160.0.

---

## 4. API contracts

| Route | Change |
|---|---|
| `POST /v1/issued-documents/preview`, `POST /v1/issued-documents` | `docType: QUOTE` with `validUntil`. `fromQuote { id, share, outcome?, note? }` on TAX_INVOICE, PAYMENT_REQUEST, TAX_INVOICE_RECEIPT (and RECEIPT for an exempt dealer, N6). The preview answers `fromQuote { covers, remainingAfter, amended, deltaPercent }`. |
| `GET /v1/issued-documents` | `docType=QUOTE`; `quoteState=open,partly,converted,expired,cancelled`. |
| `GET /v1/issued-documents/counts` | `quotes: { open, partly, converted, expired, cancelled }`. |
| `GET /v1/issued-documents/{id}` | `quote` or `fromQuote` (below). |
| `POST /v1/issued-documents/{id}/cancel` | Also QUOTE. |
| `GET /v1/issued-documents/{id}/events` | CONVERTED, FROM_QUOTE. |
| `GET /v1/issuing/rules` | `documentTypes[].hasValidUntil`, `dealerTypes[].quoteTargets`. |
| `GET /v1/usage` (plan usage) | QUOTE is never in `documents.used`. |

```jsonc
"quote": {
  "status": "OPEN" | "PARTLY_CONVERTED" | "CONVERTED" | "EXPIRED" | "CANCELLED",
  "expired": false,
  "validUntil": "2027-01-13",
  "quoted": "12390.00", "converted": "6195.00", "remaining": "6195.00",   // the quote's currency
  "conversions": [{
    "documentId": "…", "docType": "PAYMENT_REQUEST", "number": 13,
    "mode": "PERCENT", "percent": "50", "covers": "6195.00", "issued": "6195.00",
    "outcome": "AS_QUOTED", "note": null, "live": true, "at": "2026-12-14T16:40:00Z"
  }],
  "cancellation": null
},
"fromQuote": { "id": "…", "number": 7, "mode": "PERCENT", "percent": "50", "covers": "6195.00", "outcome": "AS_QUOTED", "note": null }
```

`API_VERSION` becomes `1.4xx.0-mut1975`. Then run `openapi:generate` and regenerate `schema.d.ts`.

---

## 5. Error states

| Code (status, `details.reason`) | When | Portal | Phone |
|---|---|---|---|
| 422 `FIELD_NOT_ALLOWED_FOR_TYPE` (`validUntil` / `fromQuote`) | the wrong type | banner | banner |
| 422 `VALID_UNTIL_INVALID` | before the date, or more than 365 days after it | under the field | under the row |
| 404 `NOT_FOUND` / 422 `NOT_A_QUOTE` | unknown quote, another profile's, or not a quote | banner | banner |
| 409 `QUOTE_FULLY_CONVERTED` (`details.conversions`) | nothing remains (including a race) | banner; Convert is hidden | same |
| 422 `SHARE_EXCEEDS_REMAINING` (`details.remaining`) | the percent or amount covers more than remains | under the field | under the field |
| 422 `SHARE_INVALID` | percent outside 0–100 (at most 2 decimals), or amount ≤ 0 | under the field | under the field |
| 422 `CONVERT_OUTCOME_REQUIRED` | amended without an outcome | the choice is marked | same |
| 409 `QUOTE_CANCELLED` | the quote is cancelled | banner | banner |
| 422 `QUOTE_TARGET_NOT_ALLOWED` | a target outside `quoteTargets` | not offered | not offered |
| 422 `QUOTE_MISMATCH` (`field`: customerId / currency) | the client or currency differs from the quote's | banner, "Open the quote again" | same |
| 409 `QUOTE_CONVERTED` | cancelling a fully converted quote | hidden; banner | same |
| 402/409 `PLAN_LIMIT` (existing) | the conversion hits the documents cap | the usual cap notice, upgrade or gift | the usual limit sheet |
| 422 `FEATURE_OFF` | the `quotes` flag is off | type hidden | type hidden |

Every new code joins `document_issue_refused.code`.

---

## 6. Partial conversion: how it fits

1. **Shares are measured on the quote, not on the invoice.** `coversMinor` is the share the person chose: Full = the remainder, 50% = half the quoted gross, or an amount. The issued total may differ (negotiated); the record keeps both, so `remaining` never drifts with an amendment (N3).
2. **Each share is a complete document.**
   - A payment request for 50% follows ADR-271: each payment gets its own 320 that refers to the request.
   - A tax invoice for 50% carries its own VAT.
   - The rest later is another document.
   - VAT is counted once per share. There is no deduction, and no Tax Authority question beyond today's.
3. **Shares come back.** The share comes back:
   - when its payment request is cancelled (allowed only while no live 320 or 400 refers to it, D18);
   - when its 305 or 320 is fully covered by credit notes.

   A partial credit keeps the whole share (N4).
4. **What stays in MUT-669.**
   - A final 305 for the whole job that **lists** the quote's lines and **deducts** the advances already invoiced.
   - The Tax Authority's reporting of that, to be confirmed with the accountant.
   - Here the remainder converts as a "Remaining balance of quote QT-0007" line (N2). The person may type the quote's lines instead (that is an amendment), but nothing deducts automatically.
5. **Per currency (ADR-004).** A quote has one currency and its conversions must use it (`QUOTE_MISMATCH`). Converted and remaining are shown in that currency and never converted. A foreign-currency conversion carries its own Bank of Israel shekel figures as any document does.

---

## 7. Reuse analysis (COMPONENT_REGISTRY, PATTERNS)

| Need | Reused | New |
|---|---|---|
| Numbering, money math, immutability | counters, `composeDocument`, the triggers | none |
| Cancel | cancellations, the CX series, `/cancel` | `NOT_CANCELLABLE` |
| Derived state | the `payment-request.ts` pattern, `deriveStates`, the view and its parity test | `issuing/quote.ts`, view columns |
| Link record | the insert-only pattern of `issued_document_cancellations` | `quote_conversions` |
| Caps | `meterOf`, `documentCapOf`, the cap notice and gift path | a QUOTE exemption |
| PDF | `buildViewModel`, `noticeBox`, styles, signing | labels, the `expired` option, the From quote row |
| UI | `IssueDocumentDrawer`, `SegmentedControl`, `RowGroup`, `Badge`, the document panel, the status and action tables, InPlaceConfirm for cancel | quote rows in the tables, the How much field, the outcome choice |
| Phone | `IssueStart`, `TypeCard`, `issued_status.dart`, the form sheet, `_CancelSheet` | `QuoteFacts`, the convert sheet |

No new component library entry. The outcome choice is a radio group with a note field in the drawer body, not a component of its own. No new pattern: it is ADR-271's pattern, extended, plus an insert-only link record.

---

## 8. Impact analysis

- **Every exhaustive switch on `IssuedDocType`**, server and phone. The compiler enforces it.
- **Statutory outputs must be byte-identical** for a profile with quotes. The fixture test proves it, so the simulator run isn't repeated.
- **Usage and billing:** the meter exemption, `usage/reports.ts`, plan usage in the portal (`planUsage.ts` never counts QUOTE) and the billing recap. A test checks that Starter issues unlimited quotes.
- **The Postgres view is replaced**, guarded by the parity test.
- **Old phone builds:** the flag stays off until the new build is in the stores.
- **Accountants:** read only. They see quotes, conversions and outcomes under a grant, and can't convert or cancel.
- **Malafat (delegated):** works through the same routes. Showing quotes in Malafat is its own ticket.
- **Purge and retention:** `quote_conversions` is listed as retained.
- **Registration:** nothing to change. One sentence in `online-form-answers.md` changes.
- **Performance:** one batched read of conversions per page (indexed). No N+1.

---

## 9. Analytics (contract 2.159.0 → 2.160.0)

- **`doc_type` gains `quote`** on `document_issued`, `document_issue_refused` and `issued_document_action`.
- **`document_issued`, on a conversion:**
  - `from_quote: true`;
  - `quote_share: full | percent | amount`;
  - `quote_amended: boolean`;
  - `quote_outcome: as_quoted | negotiated | counter_offer`;
  - `quote_delta_pct`: an integer, the change from the proposed share in percent, rounded and clamped to −100…+100, never an amount;
  - `quote_remaining_after: none | some`;
  - `quote_conversion_index: first | later`;
  - `quote_age: same_day | under_7 | 7_to_30 | over_30`;
  - `quote_expired: boolean`.
- **`document_issued`, on a quote:** `valid_days: under_15 | 15_to_30 | 31_to_60 | over_60`.
- **`issued_document_action`:** `action` gains `convert` and `cancel_quote`; `state` gains `open`, `partly_converted`, `converted` and `expired`.
- **`document_issue_refused.code`** gains `quote_fully_converted`, `share_exceeds_remaining`, `share_invalid`, `convert_outcome_required`, `quote_cancelled`, `quote_mismatch`, `quote_target_not_allowed`, `valid_until_invalid` and `not_a_quote`.
- **Never** a number, client, amount, date or the note's text. Emitters: portal, ios and android. The phone moves its sha256 pin.

---

## 10. i18n (ar, en, he; Arabic is DRAFT for the `arabic-copy-pass`, English goes through `/slopmonster`)

Minimal copy: states, labels and actions. Dates use Levantine months via `getLocale`. Times are 24-hour. Numbers sit in `<bdi>`, and QT-0007 is LTR. «الزبون» is the business's customer.

| Key (portal; phone ARB camelCase) | ar (DRAFT) | en | he |
|---|---|---|---|
| `hosted.issue.types.QUOTE` / `issueDocQuote` | عرض سعر | Quote | הצעת מחיר |
| `hosted.issue.notTaxDocumentNote` / `quoteNotTax` | ليس مستندًا ضريبيًا. | Not a tax document. | אינו מסמך מס. |
| `hosted.issue.validUntil` / `quoteValidUntil` | ساري حتى | Valid until | בתוקף עד |
| `hosted.issue.quote.until` | حتى {date} | Until {date} | עד {date} |
| `…status.EXPIRED` | منتهي | Expired | פג תוקף |
| `…status.PARTLY_CONVERTED` | حُوِّل {percent}% | {percent}% converted | הומרו {percent}% |
| `…status.CONVERTED` | حُوِّل | Converted | הומרה |
| `…status.CANCELLED` | ملغى | Cancelled | בוטלה |
| `hosted.issue.quote.convert` / `quoteConvert` | تحويل | Convert | המרה |
| `hosted.issue.quote.howMuch` | كم؟ | How much | כמה |
| `hosted.issue.quote.share.FULL / PERCENT / AMOUNT` | الكل · نسبة · مبلغ | All · Percent · Amount | הכול · אחוז · סכום |
| `hosted.issue.quote.remaining` | المتبقي {amount} | Remaining {amount} | נותר {amount} |
| `hosted.issue.quote.remainingAfter` | المتبقي بعد التحويل {amount} | Remaining after {amount} | נותר אחרי ההמרה {amount} |
| `hosted.issue.quote.why` | ما سبب التغيير؟ | Why did it change? | למה השתנה? |
| `hosted.issue.quote.outcome.NEGOTIATED` | بعد تفاوض | Negotiated | לאחר משא ומתן |
| `hosted.issue.quote.outcome.COUNTER_OFFER` | عرض مقابل من الزبون | Customer's counter-offer | הצעה נגדית של הלקוח |
| `hosted.issue.quote.outcome.AS_QUOTED` | كما في العرض | As quoted | כפי שהוצע |
| `hosted.issue.quote.note` | ملاحظة (اختياري) | Note (optional) | הערה (לא חובה) |
| `hosted.issue.quote.conversions` | التحويلات | Conversions | המרות |
| `hosted.issue.quote.returned` | أُعيد | Returned | הוחזר |
| `hosted.issue.quote.fromQuote` | من عرض السعر {number} | From quote {number} | מהצעת מחיר {number} |
| `hosted.issue.quote.cancel` | إلغاء عرض السعر… | Cancel quote… | ביטול הצעת המחיר… |
| `hosted.issue.quote.cancelConfirm` | يُلغى {number}، ولا يُحوَّل المتبقي. | {number} is cancelled; the rest won't convert. | {number} תבוטל; היתרה לא תומר. |
| errors `fullyConverted`, `shareExceeds`, `outcomeRequired`, `cancelled`, `mismatch` | حُوِّل بالكامل. · أكثر من المتبقي ({amount}). · اختر سبب التغيير. · عرض السعر ملغى. · تغيّر عرض السعر. أعد فتحه. | Fully converted. · More than remains ({amount}). · Choose why it changed. · This quote is cancelled. · The quote changed. Open it again. | הומרה במלואה. · יותר מהיתרה ({amount}). · בחרו למה השתנה. · הצעת המחיר בוטלה. · הצעת המחיר השתנתה. פתחו אותה מחדש. |
| PDF share line (`issuing/labels.ts`) | {percent}% من عرض السعر {number} · رصيد عرض السعر {number} | {percent}% of quote {number} · Remaining balance of quote {number} | {percent}% מהצעת מחיר {number} · יתרת הצעת מחיר {number} |
| PDF `fromQuote` meta | حسب عرض السعر | Per quote | עפ״י הצעת מחיר |

---

## 11. Cost, infra, tech debt

- **Cost and infra:** no new service. One table, one column, one view replaced, and the operator flag `quotes` in `production.tfvars` at release.
- **Tech debt:** none planned.
  - If a statutory caller can't move to `statutoryTypes(pack)` in this ticket, file a Task (label `tech-debt`, epic MUT-804).
  - A dedicated quote icon is a Claude Design follow-up, not debt.

---

## 12. Room for MUT-2010 (acceptance by link)

- **States:** an Accepted fact from a future insert-only `issued_document_acceptances` record (name, time, via ShareLink). It sits beside cancellations and conversions, and the quote row is never touched.
- **Expiry:** the customer is refused after `validUntil`.
- **Converting** an accepted quote is the same path. Acceptance informs it and blocks nothing.
- **The public page** reuses the existing send and share path (MUT-641).
- **Outcome:** MUT-2010 can pre-fill COUNTER_OFFER when the customer replies with a different price. The vocabulary is already here.

---

## 13. UI (option A, chosen 2026-12-14)

Wireframe: `mut-1975-wireframes/option-a.html`, portal and phone, Arabic RTL.
1. **Issue.** Quote is a type in the issue drawer, and «ساري حتى» replaces the due date.
2. **List.** Documents with the quote filter and states (open «حتى …», partly «حُوِّل 50%», expired, converted, cancelled).
3. **Detail.** The strip with the remaining amount and Convert; the Conversions group with outcome and note.
4. **Convert.** The same drawer: How much (All · Percent · Amount) with «المتبقي بعد التحويل»; the type among the targets; editable lines; «ما سبب التغيير؟» (Negotiated · Counter-offer · note) once anything differs. On the phone: the convert sheet (target, how much), then the issue screen.

Options B (a Quotes tab) and C (convert in place) are kept as files for the record but aren't linked from the index any more.

---

## 14. QA scenarios

### Portal (`qa/features/portal/issuing.yaml`, `qa/specs/portal/issuing.spec.ts`, `@portal.issuing.<id>`)

| id | tier | Steps | Expect |
|---|---|---|---|
| `quote-issue` | secondary | Income › Documents, Issue a document, Quote, Client 1, two lines (4,000 and 6,500), keep Valid until, Issue | "Not a tax document", no allocation, QT-0001, «حتى …», the PDF notice, no new Owed |
| `quote-unlimited-starter` | secondary | On a Starter profile with 3 documents this month, issue 2 quotes | Both are issued; the documents meter still reads 3 of 3 |
| `quote-convert-full` | secondary | Open the quote, Convert, All, Tax invoice, Issue | The same lines; tax invoice N with "From quote"; the quote reads Converted, remaining 0, one conversion "As quoted"; Convert is gone |
| `quote-convert-partial` | secondary | Convert 50% as a payment request; then convert the rest as a tax invoice | PR-000x for half, with one share line; the quote reads «حُوِّل 50%», remaining half; then Converted, two conversions listed |
| `quote-convert-negotiated` | secondary | Convert All, lower one line's price, choose Negotiated, note "Discount for early payment", Issue | The why-choice appears only after the change; the conversion shows Negotiated, −x%, the note; the quote reads Converted |
| `quote-share-returned` | secondary | Convert 50% as a payment request, cancel the request | The share is returned (struck-through, «أُعيد»); remaining back to the full amount; the quote is Open |
| `quote-starter-cap-convert` | secondary | On Starter at 3 of 3, convert a quote | The usual cap notice; nothing issued; the quote unchanged |
| `quote-expired` | secondary | A seeded quote past its date: open it, download a copy, convert it | «منتهي»; the copy's notice adds פג תוקף; convert allowed |
| `quote-exempt` | secondary | On an exempt-dealer profile, convert | Only a payment request is offered (and a receipt if N6), with no VAT |
| `quote-not-in-vat` | secondary | After issuing quotes, open the VAT period and the uniform-file export | The totals and the documents count are unchanged |

### Phone (`mutaba3a-flutter/mutaba3a/qa/features/ios/issuing.yaml`)

| id | Steps | Expect |
|---|---|---|
| `quote-issue-phone` | More › Issue document, Quote, Issue | QT number, Valid until, "Not a tax document" |
| `quote-convert-partial-phone` | Open the quote, Convert, Payment request, Percent 50, Issue | Share line, remaining half on the quote |
| `quote-convert-negotiated-phone` | Convert the rest, change a price, Negotiated, Issue | The outcome and delta on the quote's conversions |

These run on the shared simulators (phone, plus tablet in portrait and landscape), with telemetry off.

---

## 15. Build order (slices)

1. **Server core.** In this order:
   - the migrations (the enum, then the `validUntil` column, `quote_conversions` and the view);
   - the pack (`hasValidUntil`, `quoteTargets`, `statutoryTypes`);
   - `issuing/quote.ts` (`quoteFacts`, `shareOf`, `proposalOf`, `amendmentOf`, `convertRefusal`);
   - labels and the ledger plan;
   - the issue and preview fields with the convert transaction;
   - the cap exemption and usage reports;
   - cancel; reads; the list and counts; the events log; the rules read;
   - the exclusions and the retention name; the flag;
   - OpenAPI, `API_VERSION`, the memory store, `test:db` (parity, the race, triggers, the purge catalog);
   - ADR-567; the fixture is unchanged.
2. **Server PDF.** The quote PDF (notice, valid until, expired and cancelled); the From quote row on converted documents. All styles and three languages, with snapshots.
3. **Analytics contract 2.160.0**, with the guard tests.
4. **Portal.**
   - The types; the drawer (the Quote type, Valid until, the convert start with How much, editable lines, the outcome choice, refusal banners, the cap path);
   - the status and action tables; the list; the panel (remaining, Conversions, cancel);
   - plan usage ignores quotes;
   - i18n in ar, en and he (Arabic → `arabic-copy-pass`); events;
   - QA specs, each run once until it passes.
5. **Phone** (the Flutter session).
   - The model, repository and providers; the issue screen; the convert sheet and issue start; the detail's conversions;
   - the status table, mirrored with the same cases; ARB in ar, en and he; the analytics pin;
   - the QA features and recorded flows.
6. **QA and knowledge.**
   - The release-QA portal run and the phone flows.
   - CHANGELOG, DECISIONS (ADR-567), SYSTEM_OVERVIEW, TEST_PLAN; the `online-form-answers.md` sentence.
   - The flag goes on after the phone is in the stores.

---

## 16. Decisions for Basel

### 16.1 Answered (2026-12-14)

1. **D-B1 UI:** option A. Quote is one more type in the existing drawer and documents list.
2. **D-B2 Validity:** 30 days by default, editable per quote.
3. **D-B3 Caps:** a quote never counts toward any cap on any plan, Starter included; usage still records it with detail QUOTE. A conversion is an ordinary document and counts and is capped like any issue.
   - ⚑ **Our reading, to confirm:** "just not convert it to an invoice" means that on Starter a conversion that would be the fourth document of the month is **refused at the cap with the usual cap-reached notice, upgrade and gift path**. Converting itself is never blocked.
4. **D-B4 Expired:** converting an expired quote is allowed. New scope:
   - **(a) Amend at convert.** Lines, prices and discount can be changed. When anything differs, choose Negotiated or Counter-offer, plus an optional note, kept in an insert-only conversion record.
   - **(b) Partial conversion.** By all, percent or amount, until nothing remains. Shares come back when their document is cancelled or fully credited.
5. **D-B5 Rollout:** behind the `quotes` flag until the phone release is in the stores.
6. **D-B6 Editing:** quotes are immutable. To revise, use Similar, then cancel the old one.
7. **D-B7 Targets:** tax invoice, payment request and tax invoice-receipt. An exempt dealer gets a payment request (see N6).

### 16.2 Answered (Basel, 2026-12-14, through the coordinator)

1. **N1 yes.** A partial share is one line («50% من عرض السعر QT-0007»), split only by VAT treatment (one line per treatment, in the quote's proportion, largest remainder).
2. **N2 yes.** The rest after a share is one "Remaining balance of quote QT-0007" line. **Addition from Basel:** the advances and the remainder must read correctly on the client's existing statement (כרטסת). What the statement already showed: each share's document on its own line (a payment request or tax invoice on the Owed line it posts, an invoice-receipt or receipt on its Owed and Received lines), with its type and number. What was missing and is added (server, `statements/tags.ts`): each such document's tag names its quote (`fromQuote: { id, number: "QT-0007", percent }`), so the card reads quote → advances → remainder with no MUT-669 deduction invoice. The quote itself never appears (it posts nothing). The portal's StatementDrawer shows the reference with the portal slice.
3. **N3 yes.** A share counts as the share chosen (All, a percent, an amount), never the issued total.
4. **N4 yes.** A partial credit note keeps the whole share; only a full credit, or a cancelled payment request, returns it.
5. **N5 yes.** Cancelling a partly converted quote closes what is left and keeps the issued shares. A fully converted quote has nothing to cancel (409 QUOTE_CONVERTED).
6. **N6 not answered.** The recommended default is built: an exempt dealer converts to a payment request **or a receipt (400)**. **Default, unconfirmed.**
7. **N7 yes.** Members and the accountant read the outcome and note; never the PDF or the customer.
8. **N8 yes.** Up to 2 decimals; the share rounds half up to the agora; All takes the exact remainder.
9. **Starter cap at convert.** A conversion that would be the fourth document of the month is refused with the usual cap-reached path (409 PLAN_LIMIT, upgrade and gift). **Coordinator's reading, unconfirmed.**

### 16.3 What the build changed from this brief (server, 2026-12-14)

- **Numbering.** MUT-1647 took API 1.439.0, analytics 2.160.0, ADR-567 and migration 20261214200000: this ticket is API **1.440.0-mut1975**, analytics **2.161.0**, **ADR-568**, migrations **20261214210000** (enum), **20261214210100** (validUntil, view), **20261214210200** (quote_conversions, view).
- **A start read.** The drawer needs the lines a conversion starts with before it has any, so the server answers them: `GET /v1/issued-documents/{id}/convert-start?docType&mode&percent&amount` → `{ covers, remainingAfter, start: { lines, discount, pricesIncludeVat } }`. The preview's `fromQuote` answers `{ covers, remainingAfter, amended, deltaPercent }` (deltaPercent is a one-decimal string).
- **A race code.** A FULL conversion is refused with 409 **QUOTE_CHANGED** when another conversion landed between the read and the issue (its starting lines would have been other ones). Percent and amount shares are re-derived under the quote's lock and answer SHARE_EXCEEDS_REMAINING as designed.
- **Refusal order.** A target outside `quoteTargets` is answered before the document is composed, so an exempt dealer's tax invoice from a quote reads QUOTE_TARGET_NOT_ALLOWED, not EXEMPT_DEALER_TAX_INVOICE.
- **Analytics bucket names.** The contract refuses values that start with a digit: `valid_days` is `under_15 | from_15_to_30 | from_31_to_60 | over_60`, `quote_age` is `same_day | under_7 | from_7_to_30 | over_30`.
- **Share line for an amount.** «جزء من عرض السعر QT-0007» / «חלק מהצעת מחיר QT-0007» / "Part of quote QT-0007" (Arabic draft, for the arabic-copy-pass). No share line names the document type it becomes; type names stay in the labels tables (MUT-2025 glossary).
- **Events log.** CONVERTED (on a quote, with the document and the share) and FROM_QUOTE (on the converted document), with two portal history keys so the log reads them.
- **Arabic spelling.** «ليس مستندًا ضريبيًا» (tanween on the letter before the alif, MUT-2026 draft glossary).
- **Words.** Basel may rename "Convert" to issue-from-quote wording (تحويل / המרה mean currency conversion and bank transfer). The server spells no convert word in anything a person reads except English API error messages; code identifiers, routes and analytics keep `convert`.

# MUT-1975: Quote, test plan

TDD: each row is written red before the code it covers. The design is `mut-1975-quote.md`. Run with Node 22. Server tests run under the heavy queue (`--maxWorkers=3`). `test:db` runs against Postgres as server CI does.

## 1. Server unit tests (pure)

| File | Cases |
|---|---|
| `server/src/issuing/__tests__/quote.test.ts` (new) | **Status.** OPEN before `validUntil`, still OPEN on the day itself, EXPIRED the day after. CONVERTED wins over EXPIRED. CANCELLED wins over all. **Live conversion.** A payment request is live until it's cancelled. A tax invoice is live until credit notes cover its gross; a partial credit keeps it live. Two conversions where one is cancelled pick the live one. **`convertRefusal`.** `QUOTE_ALREADY_CONVERTED` with the document; `QUOTE_CANCELLED`; `QUOTE_TARGET_NOT_ALLOWED` for an exempt dealer to TAX_INVOICE and for any target to RECEIPT, TAX_INVOICE_RECEIPT or CREDIT_NOTE; null for an expired, unconverted quote (D-B4). |
| `issuing/__tests__/compose.test.ts` | A QUOTE composes like a 305: inclusive and exclusive lines, exempt lines, document discount. An exempt dealer's quote has no VAT. ZERO_RATED_EXPORT applies. **The QUOTE takes no fx even in USD.** |
| `issuing/__tests__/ledger-plan.test.ts` | QUOTE posts no receivable, no payments and no credit; `postsNewOwed` is false. A 305 with a `quoteId` posts its ordinary ISSUED_DOCUMENT Owed; a 300 with a `quoteId` posts its ADJUSTMENT Owed. |
| `issuing/__tests__/labels.test.ts` | `documentNumberLabel('QUOTE', 7)` is `QT-0007`. Titles, notice and expired mark exist in he, ar and en. |
| `issuing/__tests__/settlement.test.ts` | A QUOTE has null settlement, outstanding and due date, and is never overdue. `matchesState` never keeps a quote under unpaid, overdue, paid or cancelled. |
| `jurisdictions/__tests__/il-pack.contract.test.ts` | QUOTE: code null, `taxDocument` false, `vatBearing` true, `hasValidUntil` true. `DOC_TYPE_RANK` matches the coded types' codes and puts QUOTE last. Every dealer issues QUOTE. `quoteTargets` is EXEMPT `[PAYMENT_REQUEST]` and the others `[TAX_INVOICE, PAYMENT_REQUEST]`. `refusal` is null for QUOTE for every dealer. `statutoryTypes` holds no QUOTE. The pack version is bumped. |
| `issuing/__tests__/rules.test.ts` | `rulesFor` carries `hasValidUntil` and `quoteTargets`. With the `quotes` flag off, QUOTE is absent from `issues`. |
| `issuing/__tests__/document-events.test.ts` | A quote's log has ISSUED, then CONVERTED (`to`), then CANCELLED where it applies. A converted document starts with FROM_QUOTE. |
| `jurisdictions/il/pcn874/__tests__` | A period that has quotes gives the same rows and totals as one without them. |
| `jurisdictions/il/uniform-file/__tests__` | **The fixture plus quotes gives byte-identical INI and BKMVDATA, and the same B100 journal and `report.html`.** The documents report doesn't list quotes. |
| `issuing/pdf/__tests__/model.test.ts` | A QUOTE has its title in each language, the Hebrew legal title on ar and en, QT-0007, the notice, the Valid until row and no allocation row. `expired: true` adds the expired mark. `cancelledAs` adds the CX mark. A 305 with `fromQuote` prints the Quote meta row. Snapshot render per style (PROFESSIONAL, MODERN, MINIMAL) × language. |
| `usage/__tests__/kinds.test.ts` | `DOCUMENT_ISSUED` accepts the `QUOTE` detail. The plan-limit counter follows D-B3 (default: a quote is not counted). |

## 2. Server route tests (memory store)

`server/src/__tests__/routes-issuing-quote.test.ts` (new):

1. **Issue.**
   - 201 QUOTE with `validUntil` defaulting to date + 30.
   - Number 1, then 2. The starting number set via `PUT /v1/issuing/starting-numbers/QUOTE` is honoured.
   - No allocation, even above the threshold for a licensed dealer.
   - No Owed in `/v1/income`. Counts: `quotes.open` is 1.
2. **Validation.**
   - `VALID_UNTIL_INVALID` before the date and at more than 365 days.
   - `FIELD_NOT_ALLOWED_FOR_TYPE` for `validUntil` on a 305 and `quoteId` on a 320.
   - The D6 date rule within the QUOTE series.
   - `FEATURE_OFF` with the flag off.
3. **Preview.** Same totals as the issue, `allocation: null`.
4. **Convert to 305.**
   - The same request as the quote gives 201 with `fromQuote`. The quote reads CONVERTED with `convertedTo`. An Owed is created. An allocation is requested when the amount qualifies (the existing path).
   - A changed line, customer, currency, discount or VAT setting gives `QUOTE_MISMATCH` with the field.
5. **Convert to 300**, licensed and exempt (the exempt one carries no VAT). An exempt dealer converting to a 305 gives `QUOTE_TARGET_NOT_ALLOWED`.
6. **Once.**
   - A second convert gives 409 `QUOTE_ALREADY_CONVERTED`.
   - After the 300 is cancelled, converting again succeeds.
   - After the 305 is fully credited, converting again succeeds. After a partial credit, it gives 409.
7. **Cancel.**
   - QUOTE cancel gives 200, CX number, status CANCELLED. Converting afterwards gives `QUOTE_CANCELLED`.
   - Cancelling a converted quote gives `QUOTE_CONVERTED`. A second cancel gives `ALREADY_CANCELLED`. Idempotency-Key replay returns the same record.
8. **Expired.**
   - With `now` past `validUntil`, the status is EXPIRED, the list filter `quoteState=expired` keeps it, and convert is allowed (D-B4).
   - The PDF copy prints the expired mark. The original produced before expiry doesn't (copy history).
9. **Lists.**
   - `docType=QUOTE`, `quoteState` (422 without `docType=QUOTE`), and the counts' `quotes` block.
   - The unpaid, paid and overdue chips never include quotes.
10. **Access.**
    - An accountant can read and gets 403 on convert and cancel.
    - Malafat delegated read and issue behave as for other types.
    - Another profile's `quoteId` gives 404 `NOT_FOUND`.
    - `route-security.test.ts` lists nothing new (same routes).
11. **Exclusions.**
    - The period pack ZIP of a month with quotes has no quote PDFs.
    - The retention archive names a quote `QT-0007.pdf`.
    - The documents-due list and the statement tags are unchanged.
12. **OpenAPI.** `openapi:check` is clean and `API_VERSION` is pinned in its two tests.

## 3. Store contract and `test:db` (Postgres)

- **`store-contract-issuing.ts`.** Memory and Prisma agree on issue, convert, cancel, the list filters and the counts with quotes.
- **`store-prisma-issued-states.test.ts`** (view parity). Rows for quotes OPEN, EXPIRED (today moved), CONVERTED to 305 and to 300, CONVERTED then the 300 cancelled, partly credited, fully credited, and CANCELLED. The view equals `deriveStates` for each.
- **Race.** Two concurrent converts of one quote: exactly one 201 and one 409 `QUOTE_ALREADY_CONVERTED`, with no extra number consumed in either target series (gap-free, MUT-568).
- **Triggers.** UPDATE and DELETE on a quote row and its lines are refused. `SELECT … FOR UPDATE` on a quote is allowed.
- **CHECK constraints.** `validUntil` on a non-quote is refused. A quote without `validUntil` is refused. `quoteId` on a 320 is refused.
- **Migration.** Applies on a database that holds documents. Existing rows read back unchanged. `migrate diff` finds no drift.

## 4. Portal (Vitest and Testing Library)

| File | Cases |
|---|---|
| `src/hosted/pages/views/__tests__/issuedStatus.test.ts` | Quote rows: OPEN gives no chip and "Until <date>"; EXPIRED gives warning منتهي; CONVERTED gives neutral "Converted · 1042"; CANCELLED gives neutral. The phone mirrors these cases. |
| `…/__tests__/issuedActions.test.ts` | OPEN and EXPIRED: main is `convert` (`send` first while not sent and sending is on). The menu has `cancel_quote`, `similar`, `view_pdf`, `download` and `print`, and no `record_payment` or `credit_note`. CONVERTED: main is `download`, with no convert or cancel. An accountant gets View and Download only. |
| `src/hosted/components/__tests__/IssueDocumentDrawer.quote.test.tsx` | The Quote type shows Valid until (default +30) and "Not a tax document", with no allocation, payment or transfer sections. Starting from a quote: lines read-only, the type is limited to `quoteTargets` (the exempt dealer sees only Payment request), the request carries `quoteId` and the same lines. The banners for `QUOTE_ALREADY_CONVERTED` (with Open N), `QUOTE_CANCELLED`, `QUOTE_MISMATCH` and `VALID_UNTIL_INVALID` under the field. |
| `IssuedDocuments` list test | Quote row with QT-0007, the type filter chip, and the `quoteState` filter (option B: the Quotes view's chips with counts). |
| Document panel test | Strip states; "Converted to tax invoice 1042" opens that document in the panel; a converted document shows "From quote QT-0007". |
| i18n test | Every new key exists in ar, en and he. Arabic dates use Levantine months via `getLocale`. No new key ends in an explainer sentence (copy-length guard). |
| Analytics guard test | `doc_type: quote`, `action: convert`, `from_quote` and the new refusal codes pass `before_send`. An unknown value is dropped. |
| `direction.test.ts` / 375 px | The drawer with locked lines and the list row at 375 px in RTL: no horizontal scroll. |

## 5. Phone (Flutter, in its own repo)

- `test/domain/models/issued_document_test.dart`: `IssuedDocType.quote` round-trips the wire value; `QuoteFacts` parses; an unknown type is skipped by the list parser (the old-build guard, checked on the current release tag too).
- `test/presentation/screens/invoicing/issued_status_test.dart`: the same table cases as the portal's.
- `issue_document_screen_test.dart`: Quote type card, Valid until row, convert start with locked lines and limited targets, refusal banners.
- `issued_document_screen_test.dart`: Convert main action, the convert target sheet, cancel quote.
- `vocabulary_test.dart`, `test/fixtures/analytics/events.json` sha256 pin at 2.160.0.

## 6. Release QA (recorded)

- **Portal:** `quote-issue`, `quote-convert-invoice`, `quote-convert-twice`, `quote-convert-request-exempt`, `quote-expired`, `quote-cancel-reconvert` and `quote-not-in-vat` in `qa/features/portal/issuing.yaml`. Each `paths` covers the new code (`server/src/issuing/quote.ts`, the drawer, the status and action tables, the list). Each spec is tagged and ends on its `expect`, and passes once (`release-qa run --attach --only <id>`). `release-qa lint` is clean.
- **Phone:** `quote-issue-phone`, `quote-list-phone` and `quote-convert-phone` in `qa/features/ios/issuing.yaml`, recorded on the shared QA iPhone (and QA iPad in portrait and landscape), with telemetry off.

## 7. Verification before done

`npm run lint`, `npm run typecheck`, `npm run test:run`, `npm run build`, then `npm --prefix server run typecheck`, `lint`, `openapi:check`, `test`, and `test:db` (each through `~/Work/tools/heavy-gate/heavy`).

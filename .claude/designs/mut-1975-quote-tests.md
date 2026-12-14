# MUT-1975: Quote, test plan

TDD: write each row red, before the code that makes it pass. Design: `mut-1975-quote.md`, revised on 2026-12-14 to add amend at convert, partial conversion and the cap rule.

How to run:
- Node 22.
- Server tests go through the heavy queue with `--maxWorkers=3`.
- `test:db` runs against Postgres, the same way server CI does.

## 1. Server unit tests (pure)

### `server/src/issuing/__tests__/quote.test.ts` (new)

**`quoteFacts`**
- Status:
  - OPEN on the valid-until day itself.
  - EXPIRED from the day after.
  - PARTLY_CONVERTED once a live share exists, with `expired` true once past the date.
  - CONVERTED when nothing remains.
  - CANCELLED wins over everything; its live shares stay listed.
- Live:
  - A payment request is live until it is cancelled.
  - A 305 or 320 is live until credit notes cover its gross.
  - A partial credit keeps the whole share (N4).
  - A returned share leaves the converted total and is listed with `live: false`.

**`shareOf`**
- FULL is the remainder.
- PERCENT 50 of 12,390.00 is 6,195.00. 12.5% rounds half up to the agora (N8).
- AMOUNT is taken as typed.
- More than remains: `SHARE_EXCEEDS_REMAINING`, with the remainder.
- 0%, 100.001%, three decimals and amount ≤ 0: `SHARE_INVALID`.
- After 33.33% three times, FULL takes the exact remainder.

**`proposalOf`**
- FULL on an untouched quote returns the quote's own lines, discount and VAT setting.
- PERCENT returns one VAT-included share line whose gross equals `coversMinor`.
- A quote with taxable and exempt lines gives two share lines in proportion (largest remainder). Their sum is exact.
- FULL after a share gives one "Remaining balance" line (N2).
- The description is in the quote's language.

**`amendmentOf`**
- Identical to the proposal: `amended` false.
- A price, quantity, discount, added line, removed line or VAT flag changes it to true.
- `deltaPercent` is (issued − covers) / covers, rounded to 1 decimal, for both a lower and a higher price.

**`convertRefusal`**
- `QUOTE_FULLY_CONVERTED`, `QUOTE_CANCELLED`, `QUOTE_TARGET_NOT_ALLOWED`.
- Every dealer × target pair is checked against the table, with the exempt receipt following N6.
- An expired quote is not refused (D-B4).

### Other server unit tests

| File | Cases |
|---|---|
| `compose.test.ts` | A QUOTE composes like a 305; an exempt dealer's quote has no VAT. A QUOTE has no fx even in USD. |
| `ledger-plan.test.ts` | QUOTE posts nothing. A 305, 300 or 320 from a quote posts its ordinary plan. |
| `labels.test.ts` | QT-0007; titles, notice, expired mark and share-line texts in he, ar and en. |
| `settlement.test.ts` | A QUOTE: settlement, outstanding and due date are null; it never matches unpaid, overdue, paid or cancelled. |
| `il-pack.contract.test.ts` | QUOTE: code null, `hasValidUntil`. Rank is last. Every dealer issues it. `quoteTargets`: LICENSED, COMPANY and NONPROFIT get [305, 300, 320]; EXEMPT gets [300] (plus 400 per N6). `statutoryTypes` has no QUOTE. Pack version bumped. |
| `usage/__tests__/kinds.test.ts` | `meterOf('DOCUMENT_ISSUED', 'QUOTE')` is null; every other detail is `DOCUMENTS`. `documentCapOf` is null for QUOTE and the plan's cap for a conversion. `assertDetail` takes QUOTE. |
| `usage/__tests__/reports.test.ts` | `documents` excludes QUOTE rows; the CSV rows match. |
| `rules.test.ts` | `hasValidUntil` and `quoteTargets` in the rules read. With the flag off, QUOTE is absent. |
| `document-events.test.ts` | A quote logs CONVERTED once per conversion (with `to`, `mode`, `outcome`) and CANCELLED. A converted document starts with FROM_QUOTE. |
| PCN874 and uniform-file tests | With quotes and conversions, INI and BKMVDATA are byte-identical and the journal and report are unchanged. A converted 305 is written like any 305. |
| `pdf/model.test.ts` | The quote: title, notice, Valid until, no allocation, no conversions or notes printed. `expired` adds the mark, `cancelledAs` the CX number. A converted document shows "Per quote QT-0007" (· 50% on a share). Snapshots per style × language. |

## 2. Server route tests (memory store)

File: `server/src/__tests__/routes-issuing-quote.test.ts`.

1. **Issue.**
   - 201 with `validUntil` = date + 30.
   - Own series; the starting number is honoured.
   - No allocation; no Owed.
   - `quotes.open` = 1.
2. **Caps.**
   - Starter at 3 of 3 documents: quotes issue (201). Plan usage still shows 3. A usage event with detail QUOTE is recorded.
   - Converting at 3 of 3: `PLAN_LIMIT`. No number is taken in either series, and no conversion record is written.
   - At 2 of 3, converting is allowed and the meter reads 3.
3. **Validation.**
   - `VALID_UNTIL_INVALID`.
   - `FIELD_NOT_ALLOWED_FOR_TYPE` for `validUntil` and for `fromQuote` on a 330 or 400 (or 400 when N6 is off).
   - The D6 date rule within the QUOTE series.
   - `FEATURE_OFF`.
4. **Preview.** It answers `fromQuote { covers, remainingAfter, amended, deltaPercent }` and writes nothing.
5. **Full, as quoted.**
   - A 305 is issued. The record holds AS_QUOTED, `amended` false, the quote's totals and `coversMinor` = gross.
   - The quote is CONVERTED, and a second convert returns `QUOTE_FULLY_CONVERTED`.
6. **Full, amended.**
   - Without an outcome: `CONVERT_OUTCOME_REQUIRED`.
   - With NEGOTIATED and a note: the record keeps both, with `issuedGrossMinor` ≠ `coversMinor`.
   - The quote is CONVERTED (N3).
   - AS_QUOTED sent with an amended request: `CONVERT_OUTCOME_REQUIRED`.
7. **Partial.**
   - 50% as a payment request: PR with the share line; PARTLY_CONVERTED, remaining half.
   - A second 50% as a 320 with payment lines: CONVERTED.
   - An AMOUNT above the remainder: `SHARE_EXCEEDS_REMAINING`.
8. **Return.**
   - Cancelling the 50% payment request returns the share: the quote is OPEN again.
   - With a live 320 on that request, cancelling it is refused (D18), so the share stays.
   - Fully crediting a converted 305 returns its share; a partial credit doesn't.
9. **Targets.**
   - An exempt dealer converting to a 305 or 320: `QUOTE_TARGET_NOT_ALLOWED`.
   - Exempt to a payment request: no VAT.
   - Exempt to a receipt: allowed only if N6.
10. **Mismatch.** Another customer or currency: `QUOTE_MISMATCH` with the field.
11. **Cancel.**
    - Cancelling an OPEN or PARTLY_CONVERTED quote returns 200, with a CX number. Its shares stay live, and a further convert returns `QUOTE_CANCELLED`.
    - CONVERTED: `QUOTE_CONVERTED`. A second cancel: `ALREADY_CANCELLED`. An idempotency replay returns the same result.
12. **Expired.** With `now` past the date: EXPIRED, the filter keeps it, convert works, and the PDF copy is marked expired.
13. **Lists.**
    - The `quoteState` filters, including `partly`.
    - The counts' `quotes` block.
    - The unpaid, paid and overdue chips never include quotes.
14. **Access.**
    - An accountant reads quotes, conversions, outcomes and notes, and gets 403 on convert and cancel.
    - Another profile's quote: 404.
    - Malafat delegated access behaves as it does for other types.
15. **Exclusions.**
    - The period pack has no quotes.
    - The retention archive names them `QT-0007.pdf`.
    - Documents due and statement tags are unchanged.
16. **OpenAPI.** `openapi:check` passes, and `API_VERSION` is pinned.

## 3. Store contract and `test:db` (Postgres)

- **Store contract** (`store-contract-issuing.ts`): memory and Prisma agree on issue, convert (full, partial, amended), return, cancel, filters and counts.
- **View parity** (`store-prisma-issued-states.test.ts`): rows for OPEN, EXPIRED, PARTLY_CONVERTED (also when expired), CONVERTED, returned share (cancelled PR, fully credited 305), partial credit, and CANCELLED with live shares.
- **Race:**
  - Two concurrent 60% conversions: one 201, one `SHARE_EXCEEDS_REMAINING`.
  - Two concurrent FULL conversions: one 201, one `QUOTE_FULLY_CONVERTED`.
  - No number is used in either series and no orphan record is written.
- **Triggers:**
  - UPDATE and DELETE are refused on `quote_conversions` and on quote rows.
  - `FOR UPDATE` on a quote row is allowed.
  - The purge catalog lists `quote_conversions` as retained.
- **CHECKs:**
  - `validUntil` is only on QUOTE.
  - The outcome is AS_QUOTED exactly when `amended` is false.
  - `percentBasisPoints` is only on PERCENT, between 1 and 10000.
  - `documentId` is unique.
- **Migration:** applies on a database that already has documents. Existing rows are unchanged, and `migrate diff` shows no drift.
- **Atomic cap:** at the cap, the conversion's document, its usage event and its conversion record are all rolled back together.

## 4. Portal (Vitest and Testing Library)

| File | Cases |
|---|---|
| `issuedStatus.test.ts` | OPEN: «حتى …», no chip. PARTLY_CONVERTED: neutral «حُوِّل 50%» (plus the expired warning when past the date). CONVERTED: neutral. EXPIRED: warning. CANCELLED: neutral. Same cases as the phone's. |
| `issuedActions.test.ts` | While something remains, the main action is `convert` (`send` first while not sent). The menu has `cancel_quote`, `similar`, `view_pdf`, `download` and `print`. CONVERTED: main is `download`, with no convert. CANCELLED: no convert or cancel. An accountant gets View and Download only. |
| `IssueDocumentDrawer.quote.test.tsx` | **Issuing a quote:** Valid until defaults to +30; "Not a tax document" shows; there are no allocation, payment or transfer sections and no plan notice. **Convert start:** How much (All, Percent, Amount) with the "remaining after" line updating; the type is limited to `quoteTargets`. **Lines:** for All on an untouched quote they are the quote's, and they are editable; Percent gives the share line. **Outcome:** «ما سبب التغيير؟» appears only once the preview says amended, and goes when the lines are restored; Issue is blocked until an outcome is chosen; the note is optional and at most 300 characters. **The request** carries `fromQuote { id, share, outcome, note }`. **Banners** for each new code, with the share errors under the field. **Cap:** the plan notice shows when converting at the cap, and never on a quote. |
| `planUsage.test.ts` | QUOTE is never counted in documents used. |
| Documents list test | The quote filter chip; the row states; the `quoteState` filter. |
| Document panel test | The remaining amount in the strip. Conversions rows: type, number, share, issued total, outcome and delta, note; a returned share is struck through with «أُعيد»; a row opens its document. A converted document shows "From quote QT-0007 · 50%". |
| i18n test | Every new key exists in ar, en and he; Levantine months; no explainer sentences. |
| Analytics guard test | `quote_*` properties and the new codes pass; `quote_delta_pct` is an integer clamped to ±100; the note's text never reaches an event. |
| 375 px and RTL tests | The convert drawer (How much, editable lines, the outcome choice) and the Conversions rows don't scroll sideways. |

## 5. Phone (Flutter, in its own repo)

- **Models** (`issued_document_test.dart`): QUOTE round-trips. `QuoteFacts` and its conversions parse. An unknown type is skipped (checked on the store build too).
- **Status** (`issued_status_test.dart`): the same table cases as the portal.
- **Convert sheet:** the target (only when there are two or more); How much with the remaining line; the share errors.
- **Issue screen** (`issue_document_screen_test.dart`):
  - Valid until.
  - Convert start with editable lines.
  - The outcome choice in the banner slot when amended.
  - The cap sheet when converting at the cap, and never for a quote.
- **Detail** (`issued_document_screen_test.dart`): Conversions and the remaining amount; Convert; Cancel quote.
- **Analytics:** `vocabulary_test.dart`, and the analytics fixture pinned at 2.160.0.

## 6. Release QA (recorded)

- **Portal:** the ten features in `qa/features/portal/issuing.yaml` (design section 14).
  - `paths` must cover `issuing/quote.ts`, the drawer, the status and action tables, the panel and `planUsage.ts`.
  - Each spec is tagged and ends on its `expect`, and passes once with `release-qa run --attach --only <id>`.
  - `release-qa lint` is clean.
- **Phone:** the three features in `qa/features/ios/issuing.yaml`. Record them on the shared QA iPhone and QA iPad (portrait and landscape), with telemetry off.

## 7. Verification before done

Run each of these through `~/Work/tools/heavy-gate/heavy`:
- `npm run lint`
- `npm run typecheck`
- `npm run test:run`
- `npm run build`
- `npm --prefix server run typecheck`
- `npm --prefix server run lint`
- `npm --prefix server run openapi:check`
- `npm --prefix server test`
- `test:db`

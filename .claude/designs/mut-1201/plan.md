# MUT-1201 plan: the business-seat vocabulary, what is left

Planner: epic-ops planner, 2026-12-07. Decision: ADR-426. Brief: `.claude/designs/vocabulary-income-money-in.md`.
Shipped: MUT-1202 (portal nav, Money in, Settled/Billed, Currency exchange) and MUT-1205 (Hebrew glossary rows, two-registers note), merge fcf840803, live since web-v0.9.0.

Research was kept lean on purpose: the product shape is decided (ADR-426). The work below is inventory and ticket plans. The one new design question is where Income lives on the phone.

## What the inventory found

### Phone (mutaba3a-flutter)
- No money navigation. Home is Capture (`/capture`, Expense/Income toggle, Received/Owed toggle for income). Recent (`/capture/recent`) has an Entries/Clients segment bar (`RecentSegmentBar`). The Account shell has a floating tab bar: Account, Reports, Client books (accountants only).
- No Owed screen with Open/Settled/All. Owed lives in Capture's toggle, the Clients list (sort by owed), the Reports ledger and Recent rows (Settled badge).
- ARBs: `lib/presentation/l10n/app_{en,ar,he}.arb`, 2,962 keys, parity test `test/presentation/l10n/arb_parity_test.dart`. Strings already on the new words: `income`, `captureIncomeReceived`, `captureIncomeOwed`, `recentSettled` (Hebrew still שולם).
- Strings to change (money arriving, fully collected, currency trade): `issuedPaid`, `paymentRequestStatusPaid`/`PartlyPaid`, `settleClientOutcomeFull`, `recentAlreadyPaidOrCredited`, `correctCancelPaidBody`, `recentSettled` (he), `statementCsvColBilled` (ar المطلوب → المفوتَر), `invoiceInboxReceived` (ar مقبوض → المستلَم), `clientBooksReceived`, `employeeItemReceived` (ar), `recentConversion`, `captureConvertEditTitle`, `fxSurfaceLogConversion`, `saveMomentLineConversion`, `booksCheckCauseR5x`, `captureConvertSheetTitle`. iOS: `ios/CaptureIntents/Localizable.xcstrings` siri income-kind strings. `DESIGN.md:272`.
- Out of scope: bills (the owner pays), billing and plans, the daily check-in "Paid for anything", bank texts, Siri phrases ("I got paid in…": a person's own phrasing, kept for recognition).
- Links: Android manifest handles `/p/*/payments*` (→ Recent). Paths stay (ADR-426 d2).

### Landing, emails, push (mini-crm)
- Landing is ar/en only (Hebrew website waits on MUT-689). Six strings say payment/paid for money arriving: `landing.meta.description`, `landing.hero.subheadline`, `landing.hero.subheadlineStarter`, `landing.chapters.clients.body`, `landing.chapters.payment.title`, `landing.malafat.body`; plus the sample row `landing.sample.work2` ("Final payment"). The privacy policy is legal text and is not rewritten (ADR-426 d7).
- Emails: the monthly summary says "Came in during {month}" in English while ar/he already say المستلَم / התקבל. Other "payment" words in mail are the person paying MTB3A (billing), out of scope.
- Push: no money-arriving word (daily check-in "Paid for anything" is money out).
- Portal leftovers MUT-1202 did not cover: `hosted.status.project.PAID_IN_FULL`, `hosted.status.item.PARTIALLY_PAID` ("Partly paid"), `hosted.client.documentsTab.settlement.PAID`, `hosted.issue.paymentRequest.status.PAID`, `hosted.redate.payments`, `hosted.carryOver.receive.counts.payments`, `hosted.carryOver.changed.paid-before-entry-moved`, `hosted.booksCheck.cause.R5x` ("By recorded conversion"). Bills, operator and plan strings stay.

### Exports (mini-crm)
- No shared label map. Five sources: `server/src/statements/pdf/labels.ts` (ledger card PDF), `server/src/period-pack/columns.ts` (Excel pack, en/ar/he), `server/src/jurisdictions/il/uniform-file/report.ts` (report.html of the uniform file), portal keys `hosted.ledger.statement.csv.*` + `hosted.ledger.kinds.*` (statement CSV), `src/hosted/pages/statement-link/statementLinkCopy.ts` (public statement page).
- No report PDFs exist (Reports and the Glance have no export). "Report PDFs" in ADR-426 maps to the period pack's Summary sheet and the uniform file's report.html.
- Issued documents (invoice, receipt, credit note PDFs) use statutory words; out of scope.
- The server cannot import `src/lib` (tsconfig includes `server/src` only); the root suite can import server code (`src/hosted/local` already does).
- Fixed formats that must not change: uniform file record codes, field numbers, account codes (ADR-422 d3); period pack file names, column keys and order, the `invoice_status` literal (ADR-248); statement CSV column order, BOM, CRLF, ISO dates (ADR-355 d8).

## Tickets

| Key | Repo | What | Size | Build | Waits on |
|---|---|---|---|---|---|
| MUT-1203 | mutaba3a-flutter | Phone vocabulary: rename strings in ar/en/he ARBs, Siri strings, DESIGN.md | S | sonnet | copy deck approval (Review Desk) for the few strings with no portal twin |
| MUT-1388 (new) | mutaba3a-flutter | Phone Income destination with Owed first (Open · Settled · All) | M | sonnet | Basel's pick of A/B/C; MUT-1203 |
| MUT-1204 | mini-crm | Landing, monthly summary, portal leftovers | S | sonnet | copy deck approval |
| MUT-1206 | mini-crm | One export terms map in the server; every export reads it; pinning test | M | sonnet | Arabic and Hebrew accounting words approved |

Build order: MUT-1204 and MUT-1206 in parallel (different files); MUT-1203; then the Income destination after the pick.

## MUT-1203 · Phone vocabulary (technical plan)
- Change only values in `app_en.arb`, `app_ar.arb`, `app_he.arb`; keys stay (no Dart call sites change, so QA finders that read l10n keep working).
- Values follow the portal exactly where a twin exists (vocabulary.test.ts table): Settled مسدّد מסולק; Received المستلَم התקבל; Billed المفوتَر חויב; Currency exchange صرف العملات החלפת מטבע; "Received in full" مستلَم بالكامل התקבל במלואו.
- Add `test/presentation/l10n/vocabulary_test.dart`: a table of key → [en, ar, he] pinned like the portal's, and a negative check that the listed keys do not contain Paid/Conversion (en), مدفوع/تحويل (ar), שולם/המרה (he).
- iOS `Localizable.xcstrings`: income-kind strings say Received/Owed in en/ar/he (check they already do; align ar to المستلَم/المستحق).
- `DESIGN.md:272`: Owed is a view in Income.
- QA (catalog `qa/features/ios/*.yaml`): no finder changes (scenarios use l10n). Re-record only flows whose screens show a changed word: `ios.convert.*` (title), `ios.invoicing.*` that show "Paid in full" (payment-request, credit-paid), `ios.recent.*` that show Settled. Capture and clients flows quote words that already match; not re-recorded (one line each in the QA note). Devices: QA iPhone and QA iPhone Small only.
- Hebrew: update `docs/i18n/he-glossary.json` only if a new term appears (none expected).

## MUT-1388 · Phone Income destination (after the pick)
- Wireframes: `.claude/designs/mut-1201/phone-income-wireframes.html` (A recommended: a third Recent segment, Entries · Income · Clients).
- Data: no new API. The list is the profile's income rows from the existing Recent/entries repository, filtered client-side by state (Owed = not fully received; Settled; All). Reuse the row widget and status tags of Recent.
- Route (A): `/capture/recent?segment=income` (a query on the existing route, so no new deep link; `/p/*/payments*` keeps opening Recent). (B) a fourth `AccountBranch.income`. (C) `/capture/income` pushed from Capture.
- Telemetry: `income_view_opened {view: owed|settled|all}` (contract bump, minor).
- QA: new feature `ios.recent.income` (open Recent → Income → Owed shows open income with Billed/Received; switch to Settled). Light/dark, ar/en, empty state ("No income owed" style empty line from the copy deck).
- Nothing visual waits on Claude Design: no illustration in the empty state (one line of text).

## MUT-1204 · Landing, emails, push, portal leftovers
- Landing: change the six strings and the sample row in `src/lib/i18n/translations/{en,ar}/landing.json` per the copy deck; prerendered pages rebuild from them. Update `src/pages/landing/__tests__/LandingPage.test.tsx` if it quotes them.
- Monthly summary (`server/src/email/templates/copy.ts` ~1456): en label "Received in {month}"; ar/he unchanged. Snapshot tests in `server/src/email/__tests__` updated.
- Portal leftovers in `src/hosted/i18n/{en,ar,he}.json` per the copy deck; add them to `vocabulary.test.ts`.
- Add a guard test `src/pages/landing/__tests__/vocabulary.test.ts`: landing.json (en/ar) has no "Paid?"/"payments you log"/"دفعة" outside an allow-list (billing, bills, privacy policy keys).
- QA: portal flows that show the leftovers: `portal.invoicing.payment-request*` (status), `portal.carry-over.receive` (counts). The landing has no recorded flow quoting these words; the web landing spec `web.landing.*` re-records only if it asserts the hero text.

## MUT-1206 · Exports in accounting language
- New `server/src/export-terms/terms.ts`: `EXPORT_TERMS: Record<'en'|'ar'|'he', ExportTerms>` with keys `revenue`, `accountsReceivable`, `cashReceipts`, `expenses`, `settled`, `billedAmount`, `currencyExchange`, `fxGainLoss`, and the movement kinds `charge`, `receipt`, `receiptReversed`, `refund`, `creditNote`. Pure data, no imports.
- Readers: `statements/pdf/labels.ts` (movement labels, title stays "Client ledger card"), `period-pack/columns.ts` (sheet name Income → Revenue, Summary labels, income column "Amount" → Billed amount where it is the gross), `uniform-file/report.ts` (human labels only). Keys, column order, file names untouched.
- Client side: the statement CSV labels (`hosted.ledger.statement.csv.*`, `hosted.ledger.kinds.*`) and `statementLinkCopy.ts` keep their own copies (the portal may not import server code) and a root test `src/hosted/i18n/__tests__/exportTerms.test.ts` imports `server/src/export-terms/terms.ts` and asserts they are equal per language. This is the "one map": the server file is the source, the test fails on drift.
- `server/src/export-terms/__tests__/terms.test.ts` pins the table in ar, en, he.
- Existing tests to update: `statements/pdf/__tests__/layout.test.ts`, `model.test.ts`, `__tests__/he-locale.test.ts`, `period-pack/__tests__/xlsx.test.ts`, `report-refunds.test.ts`, `uniform-file/__tests__/package.test.ts`, `src/hosted/format/__tests__/statementCsv.test.ts`, statement-link tests.
- FX gain/loss: no export has such a line today; the term is in the map for when one exists. Currency exchange records do not appear in any export now; nothing to rename there.
- ADR: a short amendment to ADR-426 d5 naming the map file and the drift test (new ADR number at build time).
- QA: `portal.client-statement.export-csv`, `export-arabic`, `pdf-client`, `pdf-accountant`; `portal.sharing.download-period`; `portal.invoicing.uniform-file` (report.html only). Other statement flows share the words and are not re-recorded.

## Review (lean /plan-eng-review pass)
- Risk: renaming the period pack sheet "Income" → "Revenue" may break an accountant's import macro. Mitigation: only headers and sheet names change, which already differ per language; keys and order are fixed. Called out in the release note.
- Risk: a client-side copy drifting from the server map. Mitigation: the drift test.
- Risk: phone ARB edits colliding with other phone work. Values-only edits; small diff; builder rebases on mac-main first.
- Risk: Hebrew landing does not exist; nothing to do in Hebrew there until MUT-689.
- Not done: store listings (their own tickets per ADR-426 / MUT-1204 text).

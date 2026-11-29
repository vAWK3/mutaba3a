# MUT-665 test plan

Brief: `.claude/designs/mut-665-statement.md`. Written before implementation (TDD). Run under Node 22.

## Server, unit

- `statements/pdf/__tests__/months.test.ts`: Levantine Arabic for all 12 months; Hebrew; English.
- `statements/pdf/__tests__/model.test.ts`:
  - opening and closing equal `buildStatement`;
  - "Client in credit" when the closing balance is below zero;
  - logo when set, business name as type when not (AC2);
  - note dropped on the accountant layout.
- `statements/pdf/__tests__/layouts.test.ts` (uses MUT-640's `pdf-inspection.ts`):
  - rtl and ltr per language (AC3);
  - header row repeats across three pages, and page x of y (AC4);
  - A4 landscape for the accountant layout;
  - QR present only when a live link exists (AC5); QR block absent otherwise.

## Server, routes

- `__tests__/routes-statements.test.ts` (built as one file for PDF and links):
  - PDF totals equal `GET …/statement` (AC1);
  - accountant can print, gets 403 on link routes;
  - 422 `STATEMENT_TOO_LONG` above 3000 lines.
- `__tests__/statement-links.test.ts`:
  - create returns the existing live link;
  - two concurrent creates leave exactly one live link (partial index);
  - turn off, then public GET → 410; unknown token → 404; deleted client → 404; closed account → 404;
  - restore within 10 minutes succeeds; after 10 minutes fails; restore with a newer live link → 409;
  - `openCount` increments; `X-Robots-Tag: noindex` is sent; IP rate limit applies.

## Portal

- `components/ledger/__tests__/StatementDrawerPdf.test.tsx` (ADR-355 point 9, the one drawer): three formats; language defaults to the UI language; note hidden for the accountant layout; PDF blob is opened; owner-only link section, PDF formats only; signed out CSV only.
- `StatementLinkPage.test.tsx`: table renders; off and unknown show the same page; phone layout; local strings in ar, he and en.

## Phone (Flutter)

- `test/presentation/screens/clients/statement/send_statement_sheet_test.dart`: layout pick; language default; offline disables the button; file name via `RecordingShareOut`.
- Repository test: request body shape.

## Release-QA

- Portal: `portal.client-statement.pdf-client`, `pdf-accountant`, `live-link`; MUT-9's `export-*` re-run (pick Spreadsheet).
- iOS: share the PDF (`ios.clients.statement`).
- Run each once until it passes: `release-qa run --attach --only <id>`.
- Fixture: the P1 dataset (opening 0, billed 9,400, credited 4,900, balance 4,500; invoices 1031 and 1044, receipts 2205 and 2210, credit note 3, and a cheque payment of 1,000 with no receipt yet).

## Commands

- Server: `heavy --light -l "MUT-665 tests" -- npx vitest run server/src/statements server/src/__tests__/statement-*.test.ts --maxWorkers=3`
- Typecheck: `heavy --light -l "MUT-665 tsc" -- npx tsc --noEmit`
- Phone: `heavy --light -l "MUT-665 flutter" -- flutter test test/presentation/screens/clients/statement --concurrency=2`

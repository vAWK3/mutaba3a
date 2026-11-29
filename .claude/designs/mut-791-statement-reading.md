# MUT-791: read a bank or card statement into transactions (server)

**Status:** built on `feature/mut-791-statement-reading` (2026-11-29). Epic MUT-790. Plan and eng review in the planning session; Basel accepted the five recommendations on 2026-11-29 and supplied a real Isracard statement to learn the layout from (not in the repo). ADR-356.

## 1. Problem and acceptance criteria

The statement is the input for the whole epic: its rows have to be read reliably, and a row that can't be read is shown, never dropped.

- **AC1** A multi-page PDF statement reads into rows with date, description, signed amount and currency.
- **AC2** Rows that can't be read are returned separately, with the reason.
- **AC3** Reading runs in the background and reports progress.

Out of scope here: classifying rows as income, expense or ignore and matching existing entries (MUT-792), the review table and Confirm (MUT-793), the "needs receipt / invoice" list (MUT-794), the phone (MUT-795).

## 2. Decisions (Basel, 2026-11-29: the recommendations)

| # | Question | Decision |
|---|---|---|
| D1 | Largest statement | 20 pages (the OCR service's existing refusal), read two pages per run |
| D2 | CSV | Not in 791. The reader takes OCR windows; a CSV reader can produce the same `StatementReading` later (MUT-438) |
| D3 | Plan caps | One read counts as one scan (`SCAN`, detail `STATEMENT`) on the monthly scans meter; Starter's hard cap refuses with 409 `PLAN_LIMIT` before the file is stored |
| D4 | Retention | The read and its file are deleted after 7 days by the sweep, or now by `DELETE` (MUT-793's Confirm calls it) |
| D5 | Statement vs receipt | Owned here: the reader decides a statement's kind (card, bank, unknown); MUT-505 can reuse `readStatement` for vendor statements |

## 3. Design

```
POST /v1/bank-statements/reads (raw file) ─► hash, scan cap, store file, create read, meter one scan, enqueue
      │                                                   (same file on the same profile → that read, 200)
      ▼
Cloud Tasks ─► POST /jobs/v1/bank-statements/read {readId} ─► claim (90 s lease)
      ▲          ├─ OCR service, X-First-Page n: two pages, pageTotal, each line's page
      │          ├─ more pages: save the window, enqueue the next ──┘
      │          └─ last window: readStatement(all windows) → DONE (rows, unreadable rows, checks)
Scheduler (5 min) ─► same route, no body: re-enqueue lapsed leases, fail exhausted windows, delete expired reads + files
GET /v1/bank-statements/reads/{id} ─► status, pagesDone/pagesTotal, and once DONE the reading
```

- **OCR service** (`server/ocr`): `X-First-Page` picks the window; `pageTotal` and a per-line `page` are new, optional fields. Without the header nothing changes for receipts.
- **Reader** (`server/src/bank-statements/`, pure): `layout.ts` groups the OCR runs into lines (cells keep their boxes); `columns.ts` finds a table header (a date column and a money column, wrapped labels merged) and gives each column a role (charged, original, debit, credit, balance, amount, category, description) and the currency its label names; `tokens.ts` reads dates (day first unless the statement proves otherwise; a dotted date needs its year; a year-less date takes the statement's) and signed money with its mark; `read.ts` walks the tables.
- **Signs** (holder's side, negative = money out): a card's charge is out unless printed negative or named a refund; a bank row takes its debit or credit column, else its minus, else the change in its printed balance, else it is `sign_unknown`.
- **Checks:** each card section's printed total is compared with the rows read in it; a mismatch is reported (`checks[].matches`), never hidden.
- **Row key:** sha256 of account tail, date, amount, currency, folded description and the occurrence index, for MUT-792's dedupe.
- **Store:** `bank_statement_reads` (one table, additive migration). Windows kept as JSON until the read ends, then emptied; the result as JSON (≤ 2,000 rows, else `too_many_rows`).

## 4. Eng review, folded in

| Review item | Outcome |
|---|---|
| 1 Re-sending the file per window | Accepted: ≤ 10 calls of ≤ 10 MB on the API↔OCR private path for a 20-page statement; text-layer windows take milliseconds. One-call reads for text PDFs is a follow-up if it shows in cost |
| 2 Resume after a failure | Each window is saved before the next is asked for; a retry starts at the failed window; task names carry the step |
| 3 Rows table vs JSON | JSON with a 2,000-row cap. MUT-792/793 add a decisions table keyed by `rowKey`, which is what per-row state needs |
| 4 Row key per account | The last four digits are in the key; the full number is never stored |
| 5 Access and purge | `{ read/write: 'expenses' }` in the store guard (no API key, accountants read only); purge catalog and the profile prefix cover rows and files |
| 6 Telemetry | Every failure is an `OcrReadError` with a fixed message; logs carry ids, counts, pages and codes (tested) |
| 7 Local mode | Mounted outside PORTAL_ROUTES: the signed-out portal has no statement routes |
| 8 Flag | `BANK_STATEMENTS` (needs `SERVER_OCR`); the routes mount only when it's on |
| 9 Sign ambiguity | `sign_unknown` instead of a guess |
| 10 Statement period | Year-less dates resolve against the statement's own date |

## 5. Error states

`PENDING` → `DONE` | `FAILED` with `failReason`: `unreadable`, `too_large`, `missing`, `extract_failed`, `exhausted`, `too_many_rows`. Upload: 422 `STATEMENT_FILE_TYPE`, 413, 409 `PLAN_LIMIT`, 503 `ATTACHMENTS_NOT_CONFIGURED`.

## 6. i18n, cost, infra

- No user-facing text in this ticket (codes only; MUT-793 words them, Arabic and English).
- Cost: one OCR call per two pages; no third party, no LLM (ADR-220).
- Infra: `bank_statements_enabled` in Terraform (the API env and the 5-minute sweep), dark by default; the OCR image must be redeployed with the page window before turning it on.

## 7. QA scenarios

The user-visible flow is MUT-793's (upload, see rows, confirm). Scenarios this ticket promises, for the release-QA catalog when the portal flow lands:

1. **Upload a three-month card statement** → "Reading…" with pages read, then a list of rows, each with a date, a description and a signed amount in its own currency.
2. **A statement with a smudged row** → that row appears under "Couldn't read" with its text, and the other rows are listed.
3. **Upload the same statement twice** → the second upload opens the first read; no second scan is counted.
4. **On Starter at the month's scans** → the upload is refused with the plan limit; nothing is stored.

## 8. Tests

- `bank-statements/__tests__/read.test.ts`: the card statement (sections, page break, foreign purchase, instalment, refund, continuation line, fee note, checks), unreadable rows with each reason, an Arabic dinar bank statement with debit/credit columns, an English text-only statement with signs from the balance, year-less dates, date order, money tokens, row keys.
- `bank-statements/__tests__/job.test.ts`: one window per run, retry from the failed window, exhausted, the sweep's give-up and 7-day delete, the row cap, an older OCR service.
- `__tests__/routes-bank-statements.test.ts`: upload to DONE over four pages, progress midway, same file again, timeout and unreadable, no statement text in logs, file type, another profile's read, DELETE, Starter's cap and one scan counted.
- `server/ocr/tests/test_page_window.py`: the window, the last short window, out-of-range pages, the header, each line's page.
- Synthetic fixtures only; Basel's Isracard PDF stays out of every repo.

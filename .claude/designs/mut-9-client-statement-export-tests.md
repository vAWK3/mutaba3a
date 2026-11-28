# MUT-9: Client statement export, test plan (Phase 2)

Brief: `mut-9-client-statement-export.md` (approved, D1 to D7 as recommended). ADR-354. Node 22.

## Unit (Vitest, written before the code)

| File | Cases |
|---|---|
| `src/lib/__tests__/csv.test.ts` | The server writer's vectors: BOM first and CRLF, quoting of comma, quote and newline with Arabic, Hebrew and emoji kept, the formula guard on text and never on a raw amount, `guardFormula` with tab and carriage return, an empty document. |
| `src/hosted/format/__tests__/statementCsv.test.ts` | Layout rows exactly; an unbounded range says "All movements"; totals reconcile with the file's own rows in BigInt minor units (opening + billed - received = balance) and equal the server's `closingBalance`; the builder copies server totals as given and never recomputes; two currencies give two blocks and no cross-sum; an empty range (opening, no rows, zero totals); escaping of a comma, quote and newline in client, matter and title; the apostrophe guard on text and a negative amount staying raw; a negative balance writes the signed number and a "Client in credit" cell; Arabic headers, BOM bytes `EF BB BF`, bytes decode to the same string, ASCII digits only; Details per line kind (installment, retainer month, adjustment title, contingency, credit reason, reversal reason, refund method); file name (client and range, Arabic kept, unsafe characters stripped, spaces collapsed, 60-character cap, empty name, all-range with today). |
| `src/hosted/data/__tests__/statementExport.test.ts` | Cursor chain over three pages, ascending, limit 500, `from` and `to` sent; no dates for "all"; an empty range is a statement with no lines; refusal past 20,000 lines with `StatementTooLargeError`; abort stops and asks for no further page. |
| `src/hosted/data/__tests__/filters.test.ts` | `?statement=true` parses beside `period`; `false` and other values drop. |

## Component (through the real portal, `renderPortal`)

`src/hosted/components/ledger/__tests__/StatementDrawer.test.tsx`: the button opens the drawer through the URL and Cancel removes the key; the drawer opens straight from `?period=quarter&statement=true` showing the range; Download fetches ILS then USD oldest first for the period, saves one `text/csv` Blob with the BOM, named `statement-<client>-<from>_<to>.csv`, with the matter's name, the quoted Arabic title, the payment's method and reference and the server's totals, then toasts and closes; the file's balance equals the ledger card's; Arabic headers, toast and title; a failed fetch keeps the drawer open with the banner and Download enabled, the retry saves; too large shows its own banner; closing mid-download aborts the requests and shows nothing.

`LedgerCard.test.tsx`: the button appears only when `onExport` is passed and presses through; a client with no currency has none.

## Release-QA (web, Playwright; Phase 5)

Features in `qa/features/portal/client-statement.yaml`, specs in `qa/specs/portal/client-statement.spec.ts`, tags `@portal.client-statement.<id>`:

| id | Outcome |
|---|---|
| `export-csv` | Last 3 months: a dated CSV with both charges and the payment, totals equal to the ledger card's balance, toast, drawer closes |
| `export-multicurrency` | ILS block and USD block, own totals, no mixed total |
| `export-empty-range` | This month with no movement: opening balance, zero rows, zero totals, no error |
| `export-arabic` | Arabic name in the file name, Arabic headers, quoted matter text round-trips, BOM |
| `export-local` | Signed out: the same file, no request to the server |
| `export-error` | A failed statement shows the banner, saves nothing, the retry saves |

## Not covered, and why

- A multi-page statement end to end in a browser: the pager is proven at the unit level with three pages; the in-memory API answers one page.
- The accountant desk's read-only client page: `LedgerCard` is mounted by `ClientDetailPage` only, and `onExport` is passed there only; the desk page does not mount it.

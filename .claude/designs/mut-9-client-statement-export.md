# MUT-9: Client statement export (CSV) for a date range (design brief, Phase 1)

Status: approved 2026-11-29 (D1 to D7 as recommended) and built on main: code `50360661`, QA flows `2bdb6504`. Release-QA run pending; not released. Jira MUT-9 (In Progress, epic MUT-1). Follow-ups: MUT-802 (phone, D7), MUT-803 (custom range, D2).
Decision: **ADR-355** (commit `50360661` cites ADR-354 by mistake; ADR-354 is portal Hebrew). **No API change** (no contract bump), **no migration**.
Note: the repo has no `docs/` folder (CLAUDE.md names `docs/admin-panel/*` and `docs/roadmap/ROADMAP.md`); nothing there to consult or update. The sources used: `.claude/designs/mut-478-customer-statement.md`, ADR-217, ADR-218, `MUT-314-period-download.md`, `DESIGN.md`.

## 1. Problem and acceptance criteria

A client asks "what am I paying for?" or "what is still outstanding?" and there is nothing to send them. A statement is explicitly **not an invoice**: no numbering, no legal or tax semantics.

Scope in: CSV from the client profile, honouring the active date range; one block per currency, never a mixed total.
Scope out: PDF (follow-up; must reuse the archival path, no second PDF stack), email or share from the app, invoice numbering, any tax document meaning.

Acceptance criteria (ticket, verbatim in substance):
1. The export contains every work item and every payment in the range, plus billed, received and outstanding totals.
2. Totals reconcile exactly with "Owed Now" on the profile for the same range.
3. A multi-currency client gets per-currency sections or files, and no mixed total anywhere.
4. Date-range boundaries are inclusive and match what the profile displays.
5. A client with no activity in the range exports a valid file with zero rows and zero totals, not an error.
6. Arabic client names, titles and notes survive: UTF-8 BOM so Excel does not mangle them.
7. Commas, quotes and newlines are correctly CSV-escaped.
8. The filename includes the client name and the date range.
9. Tests cover: totals reconciliation, multi-currency, empty range, CSV escaping, Arabic text.

Guardrails: amounts leave minor units exactly once with no floating-point drift; column headers in the active language and RTL-safe; all text through i18n keys (the portal is Arabic and English only).

## 2. What already exists (found in the code, changes the shape of the ticket)

- **The client profile already has the data.** `ClientDetailPage` (`src/hosted/pages/views/ClientDetailPage.tsx`) renders `LedgerCard` (MUT-664) on its Ledger tab. It has a currency tab per currency and a **Period** select (`LEDGER_PERIODS = all | month | quarter | year` in `src/hosted/data/filters.ts`, in the URL as `?period=`). Dates come from `periodRange()` in `src/hosted/data/statementQueries.ts` (first day of the month, quarter start or 1 January, to today; `all` sends neither).
- **The statement endpoint is the source of truth:** `GET /v1/customers/{customerId}/statement` (`api.customerStatement` in `src/hosted/api/client.ts`, ADR-217). Query: `currency` (required), `projectId`, `from`, `to`, `limit` (1 to 500), `cursor`, `order`. Response `CustomerStatement`: `openingBalance`, `totals {debit, credit}`, `closingBalance`, `lines[]`, `nextCursor`, all amounts canonical **decimal strings** (no floats on the wire). `openingBalance`, `totals` and `closingBalance` belong to the whole period and are identical on every page (ADR-217 D4).
- **Reconciliation with "Owed now" is built into the endpoint:** with no `from` and no `to`, `closingBalance` equals the customer summary's `outstanding - unallocated` for the currency (the schema's own description of the route; ADR-218 point 3 says the customer summary, the organization summary and the statement give one figure). "Owed now" itself is a label on Home (`hosted.home.inOut.owedNow`, `HomeInOut.tsx`), and the client's figure is `useCustomerSummary(...).currencies[].outstanding`.
- **Signed-out local mode serves the same route** (ADR-217 D9: "a read, so local mode gets it for free"; the portal's Hono routes run over IndexedDB, `src/hosted/local/`). So the same client-side code works signed in and signed out with no branch.
- **A CSV writer exists on the server only:** `server/src/period-pack/csv.ts` (`csvDocument`, `guardFormula`, BOM, RFC 4180 quoting, CRLF, OWASP formula guard). The portal may not import server code (ESLint guard `src/hosted` not from `server/src`), so it cannot be reused directly. See section 4.
- **A browser save helper exists:** `saveBlobAs(blob, filename)` in `src/hosted/data/download.ts` (hidden `<a download>`, object URL released after 60 s).
- **Gaps in the line data the ticket must live with:**
  - A `StatementLine` has no free-text title. Only `ADJUSTMENT` charges carry `origin.title`; installments carry `position`/`of`, retainers `serviceMonth`, contingency nothing. A line has `projectId` (matter) and `number` (receivable or payment number). "Title" in the export is therefore: the movement kind label, the number, the origin detail (for example "2 of 4", "2026-10"), and the matter name from `useProjectDirectory(profileId, customerId)`.
  - "What for" on a payment is its `method`, `reference` and (on reversals) `reason`, not a free note. There are no notes on statement lines.
  - Credits (`CREDIT` lines, with `reason`) and payment reversals (debits) are in the credit and debit columns. "Received" needs a clear rule: see decision D3.

## 3. Proposed solution

**Where the button lives (drawer-first, no new page):** in `LedgerCard`'s controls row (`.hp-ledger-controls`), beside the Period select: a secondary `Button` "Download statement". It opens a **`Drawer`** (`src/hosted/components/Drawer.tsx`, on `DrawerFrame`) mounted from a URL key, `?statement=true`, merged into the URL the way the other drawers do (DESIGN.md, Drawers and their footers). The key lives beside the filters, never in them (as `drawer` in `splitIncomeDrawer`).

**Drawer flow** (one screen, no second step):
1. Opens with the **range** read from the active `period` (a line such as "1 Oct 2026 to 29 Nov 2026", or "All movements"), the client's name, and one row per currency with its outstanding balance (for the preview of what the file holds). No inputs: the range is the page's.
2. Footer: Cancel (secondary), **Download** (primary, `Button`, busy while fetching: `isLoading` with `keepLabelWhileLoading`, as `ChangePasswordDrawer`).
3. Download fetches every page of every currency (below), builds the CSV, calls `saveBlobAs`, closes the drawer, shows the existing success toast pattern ("Statement downloaded.").
4. A failure keeps the drawer open with a `.hp-banner` error at the top of the body and Download enabled again.

Why a drawer rather than a bare button that downloads: it shows the range and currencies being exported (a client's profile can be on `?period=month` while the person thinks they exported everything), and gives the progress and error slot the shared drawers already have. If Basel prefers one tap, the drawer collapses to a button with a toast: see D5.

**One file, sections per currency** (not a zip of files): a client's currencies are usually 1 to 3, and a person attaches one file. Layout (rows; the header and totals labels come from i18n):

```
Statement,<client name>
Period,<from>,<to>                       (or "All movements")
Generated,<today>
<blank>
Currency,ILS
Date,Type,Number,Matter,Details,Billed,Received,Balance
Opening balance,,,,,,,<opening>
2026-10-03,Owed,CHG-2026-0007,Logo,2 of 4,1200.00,,1200.00
2026-10-09,Payment,PAY-2026-0012,Logo,Bank transfer ref 88,,500.00,700.00
Total,,,,,<billed>,<received>,<closing>   (closing labelled "Balance")
<blank>
Currency,USD
... same block ...
```

Per-currency block footer carries: total billed, total received, balance outstanding (the ticket's footer) plus the opening balance row when the range does not start at the beginning, so `opening + billed - received = balance` always holds on the page.

**Component diagram**

```
ClientDetailPage (Ledger tab)
  LedgerCard (period, currency)  --- "Download statement" button --->  ?statement=true
  StatementDrawer (new)         <-- url key, mounted by ClientDetailPage
      |  useCustomerSummary(profileId, customerId)        currencies, names, outstanding (existing)
      |  useProjectDirectory(profileId, customerId)       matter id -> name (existing)
      |  fetchStatementPages(...)  (new, data/statementExport.ts)
      |      api.customerStatement(profileId, customerId, {currency, order:'asc', limit:500, from, to, cursor})  x pages x currencies
      v
  buildStatementCsv(input) -> string        (new, PURE, format/statementCsv.ts)
      v
  saveBlobAs(new Blob([csv], {type:'text/csv;charset=utf-8'}), statementFileName(...))   (existing)
```

**The CSV builder is a pure function** (`src/hosted/format/statementCsv.ts`):
`buildStatementCsv({ client, range: {from, to}, generatedOn, sections: [{ currency, statement }], labels, matterName })` returns the text starting with the BOM. No React, no fetch, no `Date.now()` (the date is passed in), no `Number()` anywhere. Labels are resolved by the caller through `t()` (the builder takes a plain `labels` object), so the builder is testable in both languages without the i18n runtime. `statementFileName(clientName, from, to)` is pure too.

**Date range source:** the page's `period` through the existing `periodRange(period)`: the same function `useCustomerStatement` uses, so "inclusive and matching what the profile displays" holds by construction (AC4). The range echoed in the file is the server's `head.from` and `head.to` (what the server applied), not a second computation.

**Money rules in the export:**
- Cells carry the **canonical decimal string straight from the API** (`"1200.00"`), as a raw numeric cell (a negative stays a number; the formula guard must not turn `-5.00` into text, as `server/src/period-pack/csv.ts` does with `{ raw }`). The currency is in the section header and its own column is not repeated per row. No `formatDecimal`/`Intl` in the CSV: locale grouping and Arabic digits would make Excel read text. This is "converted from minor units exactly once": the server did it, the client never touches a float.
- **Billed** is `totals.debit` and **Received** is `totals.credit` as the server returns them, **not recomputed on the client**; **Balance** is `closingBalance`. Per-line columns are a straight copy of `debit`, `credit`, `runningBalance`. The tests recompute from the lines with `BigInt` minor units and assert equality with the server's totals (the "totals reconcile" test), so a divergence fails in CI rather than in a client's inbox.
- A balance below zero (client in credit, D15 in MUT-664) is written as the signed number, with a "Client in credit" note column text on the Balance total row. The CSV is the one place a minus sign stays: a number must stay a number.

## 4. Data flow, reuse, contracts, error states

**Existing functions reused:** `api.customerStatement` (`src/hosted/api/client.ts:923`), `periodRange` and `LEDGER_PAGE` (`statementQueries.ts`; the new fetch uses limit 500, the endpoint's max), `useCustomerSummary` (currency list, as `ClientDetailPage` already uses), `useProjectDirectory`, `saveBlobAs` (`data/download.ts`), `formatDay`/`formatMonth` are **not** used (the CSV writes ISO dates `YYYY-MM-DD`, sortable and Excel-parsable; the page shows localized dates, the file does not).

**New:**
- `src/hosted/data/statementExport.ts`: `fetchFullStatement(profileId, customerId, currency, range, signal)` loops `nextCursor` until null, ascending, 500 per page, aborts on `signal`, **and refuses past `STATEMENT_EXPORT_MAX_LINES` (20,000, the period pack's own ceiling `PERIOD_PACK_MAX_ROWS`) with a typed error**. Currencies are fetched one after another (not in parallel), so a client with three currencies does not burst the API's rate limit.
- `src/hosted/format/statementCsv.ts`: `buildStatementCsv`, `statementFileName`, and a small `csvField`/`csvDocument` (see below).
- `src/hosted/components/ledger/StatementDrawer.tsx`.

**API contract:** none. No new route, no schema change, no `openapi:check` impact, no server work.

**The CSV writer, and why not import the server's:** `server/src/period-pack/csv.ts` is 25 lines (BOM, RFC 4180 quoting, CRLF, formula guard). The portal cannot import it (`src/hosted` must not import `server/src`). Options: (a) copy it into `src/lib/csv.ts` (shared by portal and website, not server-bound) and log a TECH_DEBT row to make the server import it from there later; (b) move it to a shared location the server also reads, which touches the server build and MUT-314's tests. Recommend (a), with the same test vectors as `server/src/period-pack/__tests__/csv.test.ts` copied so the two cannot drift silently. This duplication is the one thing the brief asks Basel to accept: see D4.

**Filename:** `statement-<client>-<from>_<to>.csv`, for example `statement-نور-2026-10-01_2026-11-29.csv`; "All movements" becomes `statement-<client>-all_<today>.csv`. The client name keeps Unicode letters (Arabic survives), strips `\ / : * ? " < > |` and control characters, collapses spaces to `-`, and is capped at 60 characters. Browsers handle the UTF-8 download attribute; the signed-out and signed-in paths are the same code.

**Error states:**
| State | Behaviour |
|---|---|
| No activity in range | Valid file: header, `Opening balance`, no rows, `Total` row with `0.00` billed, received and the opening as balance, per currency. A client with no currency block at all (no movements ever) is not offered the button (the card already shows the empty state), so no empty-of-everything file. |
| Fetch fails or times out | Drawer stays open, banner "Couldn't prepare the statement. Try again." (same shape as the documents download's error, `hosted.documents` copy), Download re-enabled. |
| Very large range (over 20,000 lines in one currency) | Typed error before building; banner "Too many movements for one file. Choose a shorter period." |
| Person closes the drawer mid-fetch | The `AbortSignal` cancels the loop; nothing is saved; no error toast (the quiet-cancel rule from MUT-501/MUT-314). |
| Read-only profile (lapse) | Still works: it is a read (`LOCKED_OPEN_ENDPOINTS` is not involved; `GET .../statement` is open to every read session). |
| Accountant or share-link visitor | Out of scope: the button shows only where `LedgerCard` shows (the owner's and accountant's client page). Verify at build that the accountant desk's read-only client page, if it mounts `LedgerCard`, may export (it is their own data view). |

## 5. Reuse analysis (COMPONENT_REGISTRY, PATTERNS, 70% rule)

| Need | Reused | New, and why 70% does not fit |
|---|---|---|
| Slide-over | `Drawer` / `DrawerFrame`, URL key, footer pattern (`ChangePasswordDrawer`) | none |
| Button, banner, toast, busy state | `Button` (`isLoading`, `keepLabelWhileLoading`), `.hp-banner`, the toast hook | none |
| Statement data | `api.customerStatement`, `useCustomerSummary`, `useProjectDirectory`, `periodRange` | `fetchFullStatement`: `useCustomerStatement` is a **paged infinite query for display** (50 per page, newest first, keyed in the React Query cache); an export needs every page, ascending, one-shot, abortable. Under 30% overlap, a different consumer. It calls the same `api.customerStatement`. |
| File save | `saveBlobAs` | none |
| CSV writing | server's `csvDocument` as the spec | `src/lib/csv.ts`: the portal cannot import server code (see section 4). |
| Empty state | `Scene name="ledger-empty"` already shown by `LedgerCard` when a period has no lines | none: the **export** of an empty period is a file, not a screen. |
| Locale/money display | not used by the CSV by design | none |

No new pattern: it follows "Drawer-first" (DESIGN.md) and the existing "download the bytes in hand" path (`saveBlobAs`). PATTERNS.md gets one line: a client-side export builds a pure string from API pages and saves it through `saveBlobAs`.

## 6. Impact analysis

Files likely touched:
- `src/hosted/components/ledger/LedgerCard.tsx` (the button; a prop `onExport?: () => void`, hidden when absent so existing tests and the accountant desk are unchanged).
- `src/hosted/pages/views/ClientDetailPage.tsx` (mounts `StatementDrawer` from `?statement=true`).
- `src/hosted/data/filters.ts` (`ClientDetailSearch` gains `statement?: boolean`, parsed beside `period`; update its parser and the URL round-trip test).
- New: `src/hosted/components/ledger/StatementDrawer.tsx`, `src/hosted/data/statementExport.ts`, `src/hosted/format/statementCsv.ts`, `src/lib/csv.ts`.
- `src/hosted/i18n/en.json`, `ar.json`, `hosted.css` (a few lines for the drawer's currency rows, reusing `.hp-ledger-*` and `.hp-chip`).
- Tests: `src/lib/__tests__/csv.test.ts`, `src/hosted/format/__tests__/statementCsv.test.ts`, `src/hosted/data/__tests__/statementExport.test.ts`, `src/hosted/components/ledger/__tests__/StatementDrawer.test.tsx`, a `LedgerCard` test for the button.
- QA: `qa/features/portal/client-statement.yaml`, `qa/specs/portal/client-statement.spec.ts`.
- Docs: CHANGELOG, DECISIONS (ADR-355), COMPONENT_REGISTRY (StatementDrawer), PATTERNS (one line), TECH_DEBT (the duplicated CSV writer), TEST_PLAN, SYSTEM_OVERVIEW (a line under the portal's client page).

Signed in vs signed out: **identical code path.** Signed out, `api.customerStatement` is answered by the local Hono routes over IndexedDB (the lazy `@mut/local-backend` chunk); the file is built and saved in the same tab. A QA scenario covers local mode explicitly (it is the "no data leaves the device" promise made literal for signed-out people).

Must NOT change: the statement endpoint and its contract, `useCustomerStatement`'s cache key (`profileKey(..., 'summary', 'statement', ...)`), the ledger card's rendering and balance rules (D14/D15), the Period presets, the server's `csv.ts` and MUT-314's period downloads, telemetry (the export sends nothing; no PostHog event is added, so nothing to gate through `telemetryGate.ts`).

## 7. i18n keys (new, under `hosted.ledger.statement`)

All keys exist in `en.json` and `ar.json` (Levantine Arabic; the portal is ar and en only). Copy is minimal (rule: only what the person needs to proceed).

| Key | English | Arabic intent |
|---|---|---|
| `hosted.ledger.statement.button` | Download statement | تنزيل كشف الحساب |
| `hosted.ledger.statement.title` | Statement | كشف حساب |
| `hosted.ledger.statement.range` | `{from} to {to}` | من {from} إلى {to} |
| `hosted.ledger.statement.rangeAll` | All movements | (reuse `hosted.ledger.periods.all`) |
| `hosted.ledger.statement.download` | Download | تنزيل |
| `hosted.ledger.statement.done` | Statement downloaded. | تم تنزيل كشف الحساب |
| `hosted.ledger.statement.failed` | Couldn't prepare the statement. Try again. | تعذّر تجهيز كشف الحساب. حاول مرة ثانية |
| `hosted.ledger.statement.tooLarge` | Too many movements for one file. Choose a shorter period. | حركات كثيرة لملف واحد. اختر فترة أقصر |
| `hosted.ledger.statement.csv.title` | Statement | كشف حساب (not "فاتورة": it is not an invoice) |
| `hosted.ledger.statement.csv.period` / `.generated` / `.currency` | Period / Generated / Currency | الفترة / تاريخ الإصدار / العملة |
| `hosted.ledger.statement.csv.cols.*` | Date, Type, Number, Matter, Details, Billed, Received, Balance | التاريخ، النوع، الرقم، الملف، التفاصيل، المطلوب، المستلم، الرصيد |
| `hosted.ledger.statement.csv.opening` / `.total` / `.inCredit` | Opening balance / Total / Client in credit | الرصيد الافتتاحي / المجموع / الزبون دائن |

Reuse existing keys where they fit: `hosted.ledger.kinds.*` (Owed, Credit, Payment, Payment reversed) for the Type column, `hosted.ledger.cols.date`, `hosted.ledger.opening`, `hosted.ledger.periods.*`. The matter label stays «الملف» (not «القضية», memory rule). Months, if the title row shows any, use `getLocale(language)` (Levantine names, كانون الثاني, never يناير).

**BOM and RTL notes:**
- The file starts with U+FEFF so Excel reads UTF-8 (the server writer's `BOM`). Line ends are CRLF (RFC 4180, Excel).
- **Column order follows the language's reading order only by what the sheet does:** the file keeps the same column order in Arabic and English (Date first), because Excel for an RTL locale mirrors the sheet itself and a reordered CSV would break import by position. Headers are translated; the data is not.
- Do not insert U+200F/U+202B marks into cells (they corrupt matching and numbers). Arabic text in a cell renders right-to-left by itself; amounts and ISO dates are plain ASCII digits (Excel then treats them as numbers and dates). Write digits as Western digits in the CSV even in Arabic (machine-readable), unlike the page.
- Formula guard: text cells starting with `= + - @ TAB CR` get a leading apostrophe (OWASP, as the server's writer); amounts are `raw` so negatives stay numbers.

## 8. Cost and infrastructure

None expected. No new route, no storage, no Terraform, no environment variable, no flag, no migration. Network: a client's statement is one request per 500 lines per currency (the portal already pages 50 at a time on screen). The API's existing rate limit applies; the export fetches sequentially. Memory: 20,000 lines is roughly 3 MB of strings. Telemetry: none sent.

## 9. Open decisions for Basel (each with my recommendation)

- **D1: Client-side or server-generated CSV (the main decision).** The ticket says "export runs locally, no data leaves the device", but signed-in data lives on the API.
  - **A (recommended): build the CSV in the browser from the existing statement endpoint.** Pros: no server work, no contract bump, no migration; one code path signed in and signed out (local mode answers the same route); the file is created on the device, so the ticket's guardrail holds in the only sense that can: nothing is sent anywhere new, the data comes from the person's own session; totals are the server's own, so they reconcile with Owed now by construction. Cons: the 25-line CSV writer is duplicated from the server (D4); a very large history pages through many requests.
  - **B: a server-generated CSV download, like MUT-314 period downloads** (mint a ticket, stream a file). Pros: one place for the writer, can be shared by the phone app (Flutter repo) and a future PDF; handles huge ranges. Cons: a new route, a contract bump, a ticket flow and its tests, local mode would need the route in the browser too (the local Hono has to serve it and stream), and "no data leaves the device" is not literally true signed in. MUT-314's design is 384 lines for a similar job.
  - Recommendation: A for this ticket. The PDF follow-up will want a server path anyway (the archival path), and that is the moment to revisit B.
- **D2: Custom date range or the four presets.** The ticket says "a chosen date range" and also "honouring the active date range". The ledger has only All, This month, Last 3 months, This year. Recommend: **export what the Period select shows, no new range picker in this ticket**; a custom From/To (two date fields in the same drawer, passed to the same endpoint) is a small follow-up if Basel wants calendar-month statements ("October") for clients, which the presets cannot give. Worth asking: is "last month" the real use?
- **D3: What "Received" means.** `totals.credit` also includes credits (reductions) and `totals.debit` includes reversed payments. Recommend: show **Billed = totals.debit, Received = totals.credit** exactly as the ledger card does, and label credit lines "Credit" (not "Payment") in the Type column, so every figure matches what the person sees on the card. The alternative (split received money from credits and reversals into extra total rows) adds rows the client will not need.
- **D4: Accept the duplicated CSV writer** (`src/lib/csv.ts`, with a TECH_DEBT row) rather than moving the server's. Recommend yes.
- **D5: A drawer, or one tap.** Recommend the drawer (shows the range and currencies, hosts errors). A one-tap button with a toast is the cheaper variant (about a third less UI to build and test).
- **D6: Details column.** Statement lines carry no free-text titles; "Details" is built from origin (installment "2 of 4", retainer month), payment method and reference, and credit reason. The ticket's "title" and "notes" (Arabic survival AC) would be richer if lines carried the receivable's own title. Recommend: ship with what the statement has; a richer `title` on `StatementLine` is a separate contract change, not this ticket.
- **D7: The phone app.** The Flutter repo is separate. Recommend a sized mock only (section 10) and a note on MUT-9 that the phone export is its own ticket, using the same endpoint and the same file layout.

## 10. QA scenarios (release-QA, web, Playwright)

Feature file `qa/features/portal/client-statement.yaml` (`app: portal`, `area: client-statement`, `tier: secondary`; none is `core`: nobody is stopped by it). Top-level paths: `src/hosted/components/ledger/StatementDrawer.tsx`, `src/hosted/format/statementCsv.ts`, `src/hosted/data/statementExport.ts`, `src/lib/csv.ts`, `src/hosted/components/ledger/LedgerCard.tsx`. Specs in `qa/specs/portal/client-statement.spec.ts`, each `test` tagged `@portal.client-statement.<id>`, steps wrapped in `step(...)`, built on `FakeApi` (`qa/support/portalApi.ts`), reading the download with Playwright's `download` event. Run once with `release-qa run --attach --only <id>` before calling it done; `release-qa lint` clean.

| id | Scenario, as the person says it | Steps | Promised outcome |
|---|---|---|---|
| `export-csv` | "I send my client a statement for this quarter" | Open a client with an owed charge and a payment; choose Last 3 months; press Download statement; press Download | The drawer shows the range and the currency; a `statement-<client>-<from>_<to>.csv` is saved; it holds the charge, the payment, and billed, received and balance totals equal to the ledger card's balance; the toast says "Statement downloaded." |
| `export-multicurrency` | "My client pays in shekels and dollars" | Open a client with ILS and USD movements; open the drawer; download | One file with an ILS block and a USD block, each with its own totals; no row or total adds the two |
| `export-empty-range` | "Nothing happened this month and I still want the file" | Choose This month on a client with no movement this month but an earlier balance; download | A valid file: opening balance, no rows, zero billed and received, balance equals the opening |
| `export-arabic` | "My client's name and matter are in Arabic" | Open a client named in Arabic with a matter titled with a comma, a quote and a line break; download in the Arabic UI | The file name keeps the Arabic name; headers are Arabic; the cell text round-trips (BOM present, quoting correct) |
| `export-local` | "I'm signed out, on my own device" | In local mode (signed out), open a client, download | The same file is saved and no request leaves the device (the network log shows only the local backend) |
| `export-error` | "The download failed" | Make the statement request fail; press Download; then retry | A banner "Couldn't prepare the statement. Try again."; Download is available again; no file saved; the retry succeeds |

Paths per feature: the five top-level paths above, plus `src/hosted/pages/views/ClientDetailPage.tsx` and `src/hosted/data/filters.ts` for `export-csv`; `src/hosted/i18n/ar.json` for `export-arabic`; `src/hosted/local/**` for `export-local` (the lazy backend answering the route).

Unit tests (TDD, written first), mapped to the ticket's list: totals reconciliation (BigInt recompute of the lines equals `totals` and `closingBalance`, and the closing equals the customer summary's `outstanding - unallocated` for an unbounded range); multi-currency (two blocks, no cross-sum); empty range (zero lines, valid text, header and totals present); CSV escaping (comma, quote, CR/LF, leading `=`/`-` text, a negative amount staying raw); Arabic text (BOM first, bytes decode to the same string, a name with a space and a hyphen in the filename); boundaries (the file's `from`/`to` are the server's, inclusive; a line on the `from` day and on the `to` day is present); the pager (3 pages, cursor chain, abort, 20,001-line refusal).

## 11. Claude Design needs

Rule: the portal is Operate-mode (DESIGN.md): scanning before expression, no decoration. Hand this section to Claude Design in the Mutaba3a Brand v2 project.

**(a) Illustrations: none are needed.**
- The empty state of a client with no movements already exists: `Scene name="ledger-empty"` (`LedgerCard`'s `LedgerEmpty`). A period with no lines shows it today; the export of an empty period is a file, so no new art.
- No hero, no onboarding art, no success illustration: the success is a one-line toast, and the project rule is minimal copy and no filler. Do not draw anything for "export done".

**(b) Motion: nothing new is needed.**
- The drawer opens with the existing `DrawerFrame` spring (inline-end slide, drag, reduced-motion handled by the shell). The button's busy state is the existing `Button` `isLoading` spinner (16 px). No new animation; no reduced-motion variant to design.

**(c) Static sample visuals of the statement layout** (a reference of what the person's client sees when they open the CSV in a spreadsheet, plus the drawer). Items:

1. **Statement drawer, desktop portal.**
   - Purpose: show what the drawer looks like (range line, one row per currency, footer with Cancel and Download).
   - Appears: over the client's Ledger tab, 480 px drawer (`--drawer-width`), inline-end.
   - Format: PNG or HTML mock, 1440x900 frame with the page behind at reduced emphasis; light and dark.
   - Variants: Arabic RTL (drawer opens from the left edge) and English LTR, both.
   - Brief: "A 480 px drawer titled 'Statement' over a client's ledger card: a range line, then one row per currency (ILS, USD) with its balance, footer Cancel (secondary) and Download (primary). Mutaba3a Brand v2, Operate mode, no illustration."
2. **Spreadsheet preview of the CSV, desktop.**
   - Purpose: agree the layout of the file (title block, per-currency section, rows, Total row) before building.
   - Appears: not in the app; a reference image for the QA expectations and for D3/D6 review.
   - Format: static PNG of a spreadsheet grid, 1200 px wide; light only (a spreadsheet is light).
   - Variants: Arabic (headers Arabic, sheet mirrored right-to-left as Excel does for an Arabic locale) and English LTR.
   - Brief: "A spreadsheet grid showing a client statement: a title block (Statement, client, period, generated date), then an ILS section with columns Date, Type, Number, Matter, Details, Billed, Received, Balance, an opening balance row, five movement rows, and a bold Total row; a USD section below. Plain grid, no decoration."
3. **Statement layout, phone-size sized mock only.**
   - Purpose: the Flutter phone app is a separate repo (`mutaba3a-flutter`), so this is a sized mock to hand over, not built here.
   - Appears: the phone client page's ledger, with a "Download statement" action and a sheet over it.
   - Format: 390x844 frame, PNG or HTML; light and dark.
   - Variants: Arabic RTL and English.
   - Brief: "A phone bottom sheet 'Statement' over a client's ledger: range line, one row per currency with balance, a full-width Download button. Mark clearly 'mock only, built in the Flutter repo'."
4. **Statement rows and footer totals per currency, component-level close-up (desktop and phone).**
   - Purpose: the in-sheet currency rows and the footer totals presented as billed, received and balance outstanding, so the drawer's per-currency lines read like the ledger card (D15: below zero reads 'Client in credit', no minus sign on screen).
   - Appears: inside the drawer body.
   - Format: SVG or HTML component spec, 480 px and 358 px wide; light and dark.
   - Variants: Arabic RTL (amounts and dates stay left-to-right isolated, `<bdi>`) and English.
   - Brief: "Two currency rows (ILS 1,700.00, USD client in credit 50.00) in the ledger card's type and colour roles: label start-aligned, amount in tabular numerals end-aligned, a credit row using the success role. Shows RTL and LTR."

**(d) The CSV itself is not visual.** It is a plain UTF-8 text file; nothing to design beyond item 2's layout reference.

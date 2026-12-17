# Code survey: server (2026-12-17, read-only)

MUT-2088 survey (read-only, nothing run). Paths are relative to /Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm; `S/` = `server/src/`. No commit message or tracked file mentions MUT-2088. I did not read ADR texts.

## Main points for the plan
- **There is no expected-date or missing-month concept today.** The only related code is books-check coverage.
- **Upload date is `BankStatementRead.createdAt`.** Status and account are on the same row. No index includes `paymentAccountId`.
- **`bankStatementReads.listFor` returns full rows, `result` JSON included.** A narrow query (prisma + memory) would suit Home better.
- **Deleting a read removes its `createdAt` from learning.** `BankStatementConfirm` survives, but has only `confirmedAt`, `statementMonth`, `paymentAccountId`, `undoneAt`.
- **The portal does not call `/home` today.** The statements flag is not in `HomeFlags` or `/v1/me` features.

## 1. Models (server/prisma/schema.prisma)
**PaymentAccount** (5992-6034): `kind CARD|BANK, label, tail, bankCode, currency, isDefault, issuer, bankName, branchCode, accountNumber, holderName, iban, onDocuments, archivedAt, createdByUserId, version, createdAt, updatedAt`. Index `[organizationId, kind, createdAt, id]`.

**BankStatementRead** (4511-4565):
```
uploadedByUserId String?
status  // PENDING|DONE|FAILED|REVIEW|CONFIRMED (string)
createdAt DateTime
periodFrom/periodTo DateTime? @db.Date
confirmId String?   confirmedAt DateTime?
paymentAccountId String?   // onDelete: Restrict
@@index([organizationId, fileSha256]) ([status, leaseUntil]) ([expiresAt])
```
- The same file uploaded again to a profile is the same read.
- Undo sets `status REVIEW, confirmedAt null` (S/repositories/prisma.ts:11180, memory.ts:8807).

**BankStatementConfirm** (4620): no FK to the read; index `[organizationId, readId]`.

**Coverage**: S/books-check/reconcile-load.ts:62-84 takes CONFIRMED reads and emits `{accountId, kind, months: monthsBetween(periodFrom ?? first row, periodTo ?? last row)}`. `coveredMonths` (reconcile.ts:119) groups it by account.

**Migrations**: latest is `20261217140000_mut1164_accounting_card_map`. Closest template: `20261211100000_mut1639_payment_account_issuer` (nullable column + CHECK, `ADD COLUMN IF NOT EXISTS`).

## 2. PaymentAccount API
- Routes: S/routes/payment-accounts.ts: GET list :48, GET one :69, POST :88, PATCH :123, DELETE (archives) :171.
- Reads need `expenses:read`. Writes need `expenses:write`; PATCH adds `ifMatch()`, POST is idempotent. Owners and bookkeepers write; submitters and accountants read.
- Schemas: S/schemas.ts:5055 (response), 5094 (create), 5109 (update, strict, at least one field):
```
{label?, issuer?, bankCode?, currency?, isDefault?, archived?} + TransferDetailsInput
```
- The audit records field names only, never values.
- Port: S/repositories/ports.ts:6939 (record), 7023 (patch), 7035 (repository).
- Twins: prisma.ts:6375 (mapper 9152), memory.ts:7212. Serializer: S/serializers.ts:855.
- The memory store snapshot is versioned: `CURRENT_STORE_SNAPSHOT_VERSION = 41` (memory.ts:477). `issuer` and `bankName` each bumped it, so a new field probably does too.
- Contract tests: S/repositories/__tests__/store-contract-payment-accounts.ts.

## 3. GET /v1/profiles/{id}/home
- Route and schemas: S/routes/profile-home.ts (payload :76-91). Pure parts: S/home/payload.ts (`buildHome`), rank.ts, rules.ts, types.ts; sources in S/home/sources/*.
```
{profileId, generatedAt,
 needsYou:{status ok|partial, cards≤8, overflow},
 documents:{status, items≤5:{id,kind,number,customerName,issuedOn,problem}},
 accountant:{status,state,unreadThreads,openInquiries,pendingRequests,latest}|null}
```
- Each source gets 1.5 s; a failing section reports its own `status`. **The documented rule is "never an amount".**
- Gate: `BUSINESS_HOME` (S/config.ts:534, default false), 404 when off. docs/operations/before-release.md:1119 records it as on in production since 2026-12-16/17.
- Readers: owners, co-owners, staff (bookkeepers included). SUBMITTER and accountant without membership get 403; personal profiles get 409 NOT_BUSINESS_PROFILE. Business and firm profiles only.
- Portal: only the generated types (src/hosted/api/schema.d.ts:10344). The bell shares the flag but uses other routes.

## 4. "Statements on"
- It is deployment-wide. I found no plan or per-profile feature gate; uploads count against monthly scans. Config: `BANK_STATEMENTS` (S/config.ts:370, default false, needs SERVER_OCR).
- The effective test, S/app.ts:1640 and :1409: `deps.bankStatements && deps.receiptReading && deps.attachments`. Home would need this passed in.
- Submitters get 403 on statements.
- The portal infers it from the list call: 404/403/503 means off (`useStatementsAvailability`, src/hosted/data/bankStatementQueries.ts).
- Signed-out local mode: statements routes are not in PORTAL_ROUTES, so off. `paymentAccountRoutes` is (S/routes/portal-routes.ts:112), so accounts exist locally. `/home` is not mounted.

## 5. Dates and learning
- `todayIn(timezone, now)` S/dates.ts:35; `localDateHourIn` :44 (upload instant to local date); `addMonths` :115; `clampDay(month, day)` :125; `daysInMonth` :79. Home already has `ctx.today`.
- Only median util: `medianMinor(bigint[])` S/vendors/ranking.ts:154 (even count averages, rounds half up). No day-of-month median exists.
- Moments learning (S/moments/learn.ts, ADR-445) is per person, daily/batcher/unclear, fixed to Asia/Jerusalem. MUT-603/604 rhythm (S/routes/reporting-rhythm.ts) is set by the owner, not learned. Neither is directly reusable.

## 6. A statement's month
- `periodFrom/periodTo` are stored, but are the first and last **transaction** dates (S/bank-statements/summary.ts), null with no rows.
- `statementMonthOf` (S/bank-statements/confirm.ts:101): printed statement date, else latest row. Confirm falls back to the current month.
- Statements page: a flat table/grid, one row per statement (Issued, Period, Account, Total), no grouping by account or month (src/hosted/pages/statements/StatementsArchive.tsx). List API caps at 50, newest first.

## 7. Review
- S/schemas.ts:7034-7107. Counts: `{total, unknownDirection, byDirection:{IN, OUT}}`. Statements count in `total` only, so the parts need not sum to it.
- `missing`: `DIRECTION, PROFILE, AMOUNT, DATE, NUMBER, PARTY, PAID_HOW`; the first is the row's chip.
- Items: `id, source, kind, direction, profileId, read{party,amountMinor,currency,date}, readState, missing, alsoIn, rows, expiresOn, arrivedAt, opens, documentKind, creditLeft?, version, findings?`.
- Filters: `direction=IN|OUT|UNKNOWN`, `kind`, paging. Any direction filter excludes statements (S/review/sources/bank-statements.ts:56).

## 8. Data for Home sections
| Need | Endpoint | Order |
|---|---|---|
| Issued documents | `GET /v1/issued-documents` (`issuing:read`) | newest first by default |
| Expenses | `GET /v1/expenses` | occurredOn desc |
| Receipts | `GET /v1/receipts` | newest upload first |
| Mixed entries | `GET /v1/profile-entries` | money date desc |
| Clients | `GET /v1/customers` | **createdAt ascending, no sort param** (prisma.ts:4411ff) |

"Latest clients" therefore needs a new sort or query.

**In & out** (src/hosted/pages/home/HomeInOut.tsx:49) uses `/v1/summaries/activity` for the month (received/spent per currency, never summed across them) plus `/v1/summaries/organization` (owed/overdue). Activity needs `summaries:read` + `expenses:read`.

**Roles**: S/auth/firm-roles.ts:32-53. SUBMITTER has none for payments, summaries, capture, issuing, bills; own rows for expenses and receipts. BOOKKEEPER reads income like an owner. Portal src/hosted/data/roleAccess.ts only hides: submitters get Expenses only.

## 9. Analytics
- docs/analytics/events.json, version **2.180.0**. API_VERSION is `1.460.0-mut1164` (S/app.ts:909).
- iOS/Android only: `home_viewed, home_card_shown, home_card_tapped, home_nudge_tapped, home_quick_action_tapped, home_document_opened, home_accountant_opened, home_page_changed` (2625-2695).
- Portal: `home_view_changed` (1943; receipts|in_out). `bell_opened` is on all three.
- Related: `payment_account_added` (479), `payment_account_picked` (487), `statement_confirmed` (1450).

## Questions the plan should settle
1. Which fact marks "added": upload date, confirm date, or period covered? Does an unconfirmed upload count?
2. Learned medians of 29-31 need clamping to 28. Days around month end (30, 1, 2) give a misleading plain median.
3. Is "after 2 CONFIRMED" at least 2, and over what window?
4. Reads with no linked account cannot teach any account.
5. Home excludes personal profiles; do they need this elsewhere?

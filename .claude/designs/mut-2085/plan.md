# MUT-2085 + MUT-2131 technical plan

epic-ops planner, 2026-12-17. Read `shape.md` first. Line numbers are at `d51af7bde`. The tickets are the source of truth; this file is their long form.

## MUT-2088 · Server: each account's expected statement day and its state

**Repo** mini-crm (`server/`). **Size** M. **Build** sonnet. **Flag** none (nothing shows it until MUT-2090). **Depends on** nothing. No screen, no wording.

### Rule (pure, `server/src/bank-statements/statement-schedule.ts`)
Input: `{ today, timezone, account: { id, statementDay, archivedAt }, reads: [{ id, status, createdAt, periodTo }] }`. No store, no clock inside.

Constants in one place, each commented: `DEFAULT_DAY = 1`, `LEARN_FROM = 2`, `LEARN_WINDOW = 6`, `EARLY_DAYS = 7`, `STALE_DAYS = 45`, `LATE_AFTER_DAYS = 0`, `HISTORY_MONTHS = 13`.

1. **uploadedOn** = local date of `createdAt` in the profile's timezone (`localDateHourIn`). **coveredTo** = `periodTo ?? uploadedOn`.
2. **Expected day.** `statementDay` set → that, `CHOSEN`. Else 2 or more CONFIRMED reads → the median day of the newest 6, `LEARNED`. Else 1, `DEFAULT`.
   Median: clamp each day to 28; place the days on a 28-day ring; cut the ring at its largest gap (tie: the order starting at the smallest day); take the middle one, the later of the two when even. So `{30, 1, 2}` → 1, `{3, 5}` → 5, `{28, 1}` → 1, `{1, 15}` → 15.
3. **Cycle.** `lastDue` = the latest expected day on or before today; `prevDue`, `nextDue` = a month either side (`addMonths` + `clampDay`).
4. A read **answers** `lastDue` when `coveredTo ≥ prevDue`, or when `uploadedOn ≥ lastDue − 7` and `uploadedOn − coveredTo ≤ 45` days. It answers `nextDue` early only by the second test (with `nextDue`), so a half-month upload never skips a month.
5. **State**, first that fits:

| State | When | `dueOn` |
|---|---|---|
| `ADDED` | a CONFIRMED read answers `lastDue` | `nextDue`, or the one after when `nextDue` is already answered |
| `TO_CONFIRM` | a DONE or REVIEW read answers `lastDue`; carries its `readId` (newest) | `lastDue` |
| `DUE` | no CONFIRMED read in 13 months | `lastDue` when it is today, else `nextDue` |
| `DUE` | today ≤ `lastDue + LATE_AFTER_DAYS` | `lastDue` |
| `LATE` | otherwise | `lastDue` |

An account that never had a statement is never late, and one left alone for 13 months stops being late.
`lastAddedOn` = the newest CONFIRMED read's uploadedOn, or null.

`LATE_AFTER_DAYS` and how the 2 statements are counted are Basel's D3 as written; an inbox decision may change them (a 5-day grace; two statements from two different months). Keep both a one-line change. **Don't wait for it.**

### Storage
- Migration `<date>_mut2088_statement_day`: `payment_accounts."statementDay" SMALLINT NULL`, CHECK `BETWEEN 1 AND 28`; index `bank_statement_reads ("organizationId", "paymentAccountId", "createdAt")`. Additive, template `20261211100000_mut1639_payment_account_issuer`. Learned days are never stored.
- Follow `issuer` through: `schema.prisma:5992`, `ports.ts:6939/7023`, `prisma.ts:6375` and mapper `:9152`, `memory.ts:7212`, `serializers.ts:855`, `schemas.ts:5055/5109`.
- Device snapshot 41 → 42 (`memory.ts:477` and its comment), step in `src/hosted/local/migrations/index.ts` copying the `issuer: null` one (`:391`), `everyRecord.ts` and the format fingerprint. Take the next free number at merge.
- `BankStatementReadRepository.scheduleReads(organizationId, since)`: `{id, status, createdAt, periodTo, paymentAccountId}` where the account is set and status is DONE, REVIEW or CONFIRMED, newest first, at most 500. Never selects `result`. Prisma, memory, store contract test.

### API (contract minor bump)
- `PATCH /v1/payment-accounts/{id}` accepts `statementDay: integer 1..28 | null`; null goes back to learning. Same scope, If-Match and roles as today; the audit keeps the field name only (already generic). `GET` returns `statementDay`. Not on POST.
- `GET /v1/bank-statements/schedule` (`expenses:read`), in `routes/bank-statements.ts`, so it is 404 when statements are off and 403 for a submitter, like its neighbours:
```
{ accounts: [{ paymentAccountId, kind, label, issuer, tail,
               expectedDay, source: DEFAULT|LEARNED|CHOSEN,
               state: ADDED|TO_CONFIRM|DUE|LATE, dueOn, lastAddedOn|null, readId|null }] }
```
  Live accounts only. Order: LATE, TO_CONFIRM, DUE, ADDED, then `dueOn`, then creation. Personal profiles use this route.
- `GET /v1/profiles/{id}/home` gains `statements: { status: ok|error, accounts: [same item] } | null`: null when statements are off. Own 1.5 s budget through `guarded` (`home/payload.ts`). `HomeFlags.statements` comes from the same test as `app.ts:1409`; lift that test into one constant. No amount anywhere.
- One loader, `bank-statements/schedule-load.ts`, serves both.

### Acceptance criteria
1. An account with 0 or 1 confirmed statements returns day 1, `DEFAULT`; with 2 or more, the learned day, `LEARNED`.
2. A chosen day returns `CHOSEN` and stays after more uploads; `null` goes back to learning; 0, 29 and 1.5 are refused (422 with the field).
3. Archived accounts are absent from both reads.
4. Past the expected day with no statement for that month is `LATE`; an account that never had one is `DUE`; an upload waiting to be confirmed is `TO_CONFIRM`.
5. Undoing or deleting a statement changes the answer on the next read.
6. Statements off: the schedule is 404 and Home's `statements` is null, with no statement query made. Signed out: the route doesn't exist.
7. Another profile's accounts and statements never count. Reads with no linked account teach nothing.
8. A slow or failing schedule leaves Home's other sections intact (`status: error`).
9. `openapi:check` passes; generated portal types are updated; no tail, label or day is logged.

### Tests (red first)
- Pure: each expected-day example above; month ends; 31-day upload; DST and a non-Israeli timezone; due today; the day after; early upload; catch-up of an old statement; half-month upload; no rows (`periodTo` null); changed day mid-cycle; year end.
- Store contract: `statementDay` round trip, CHECK, `scheduleReads` filter and scope.
- Routes: PATCH, schedule, Home section, the roles (owner, co-owner, bookkeeper, submitter 403), flag off, failing source.
- Root: local-mode migration 41 → 42, then the root suite (it imports server code).

**QA.** No user-visible step. `portal.home.statements-due` (MUT-2090) records it end to end.
**Analytics.** None here; MUT-2090 sends the event when a day is chosen.
**Risks.** Migration restarts the shared dev server: warn before merge. `contract version`, snapshot and ADR numbers collide with parallel branches: take the next free at merge.
**Cost.** One indexed query and one account list per read.

## New server ticket · Home read gains recent customers and received documents

**Repo** mini-crm (`server/`). **Parent** MUT-2131. **Size** S. **Build** sonnet. **Flag** `BUSINESS_HOME` (already on). **Depends on** nothing; lands before or after MUT-2088 (both add one section to `home/payload.ts`).

### Contract (additive, minor bump)
`GET /v1/profiles/{id}/home` gains:
```
received:  { status: ok|error, items: [{ id, kind: ReceiptDocumentKind|null, party|null, receivedOn }] }   // ≤ 5
customers: { status: ok|error, items: [{ id, name, lastActivityOn }] }                                        // ≤ 5
```
`documents` (issued) doesn't change: the phone parses it. No amount in either.

### Where
- `home/sources/received.ts`: `store.expenseReceipts.list(org, { filed only }, { limit: 5, cursor: null })`, newest upload first. Party = `approved.vendor`, else the suggested one. **Filed only**: one still to review is already under To review, and would show twice.
- `home/sources/customers.ts`: a customer is recent by its latest of: created, named on a newly issued document, named on a newly recorded income. Candidates, read at once: the newest 5 ACTIVE customers (new `customers.listRecent(org, limit)`, prisma and memory, served backwards by the existing `(organizationId, createdAt, id)` index), and the customers of the newest 50 issued documents and newest 50 income entries (existing lists, newest first; drop voided and deleted). Pure merge: latest date per customer, archived dropped, newest 5. No migration.
- Both through `guarded` in `buildHome`, schemas in `routes/profile-home.ts`.
- Roles as the route has them; issued documents feed `customers` only where `ctx.canIssue`.

### Acceptance criteria
1. The newest 5 filed received documents, newest upload first, with supplier name and kind; one to review never appears.
2. The 5 most recently active customers; issuing to or recording income from an old customer brings it to the top; archived ones are absent.
3. Empty lists, not errors, on a new business.
4. One section failing or running late leaves the rest intact.
5. Personal 409, submitter and accountant 403, flag off 404, as today.
6. No amount, tax number, email or phone in the payload.
7. The phone's existing Home parser still reads the payload (its fixture plus the new keys).
8. `openapi:check` passes; generated types updated.

### Tests
Pure merge (ties, same customer in all three, archived); `listRecent` store contract; route per role; failing source; payload has no `Minor` key.
**QA.** None visible; `portal.home.business` (MUT-2145) records it. **Analytics.** None.

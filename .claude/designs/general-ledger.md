# General ledger: MTB3A keeps the books (design brief, MUT-1279, epic MUT-1277)

**Status:** Draft for build, 2026-12-14, epic-ops planner (plan-mut-1277). Basel's product decisions G1-G5 (2026-12-05) and the cross-reference rulings of 2026-12-10 and 2026-12-12 are settled. Technical choices T1-T20 are the planner's (RULES §3). Questions for the pilot accountant are §12; product questions for Basel are §13. ADRs: **ADR-564** (the ledger) and **ADR-565** (the partner posting contract), both "renumber at merge".

Intake reasoning: `general-ledger-intake-drafts.md`. Research: `mut-1277/research.md`. Accountant views (MUT-1288) IA, flows and wireframes: `mut-1277/ux.md`, `mut-1277/wireframes.html` (published https://claude.ai/artifact/K2Ca6JtY1inu48yctftwsA, Basel picked B on 2026-12-15, settled in `mut-1277/ux-refined.md`). Terms: Confluence 41811969 (housekeeper, 2026-12-14).

---

## 1. Problem

MTB3A has no stored ledger. ADR-099 ID9 rejected one; the uniform file builds a cash-basis journal on export only (ADR-422, `server/src/jurisdictions/il/uniform-file/journal.ts`). The accountant therefore keeps the real books elsewhere (חשבשבת and the like), re-keys or imports what MTB3A holds, and every suite app (Sondok POS first, then HR payroll, later procurement and inventory) has no financial base to post into. The Tax Authority registration (MUT-1886, Done) already declares the double-entry module (1013 = 2, B100/B110).

## 2. Who it is for

- **The accountant** (accountant grant, Accountant plan) and the firm's **Bookkeeper** (MUT-713 role): read the books, post manual entries, map accounts, close months and years, export.
- **Partner apps** (Sondok, HR, later others): send business events; never see or write journal lines.
- **The owner**: nothing changes on screen (G3). The owner's records post into the books silently.

## 3. Jobs

- When I close a client's VAT month, I want a trial balance that already includes every income, expense, bill and payment, so I file without re-keying.
- When a number looks wrong, I want to open the account card, then the entry, then the income or expense behind it, so I find the cause in three clicks.
- When something MTB3A does not know about happened (depreciation, a loan, a salary accrual), I want to post a manual journal entry with its attachment, so the books are complete.
- When a POS closes the day, it wants to send one Z close and be done, so the books carry the day's takings without the owner typing anything.
- At year end I want to close the year so income and expenses open at zero and the retained earnings carry the result.

## 4. Acceptance criteria (epic)

1. Every money write on a business profile with active books posts a balanced entry in the same transaction; an edit or delete posts a reversal and, where the record still exists, a new entry.
2. Replaying an existing profile gives a balanced trial balance; the customers and suppliers control accounts equal open Owed and open bills, per currency.
3. An accountant sees the chart of accounts, journal, trial balance, account card, profit and loss and balance sheet in ar, en and he, and can post and reverse a manual journal entry.
4. The uniform file's B100/B110 come from the stored journal.
5. A partner app posts a business event through `/partner/v1/{provider}/…`, idempotently.
6. Owners and Submitters see no ledger screen, word or route (403).

## 5. Settled decisions

| # | Decision | Source |
|---|---|---|
| G1 | The ledger is the business's books of record. Overrides ADR-099 ID9. | Basel 2026-12-05 |
| G2 | Accrual basis: entries by income, bill and expense dates; cash views derived. Amends ADR-422 d2. | Basel 2026-12-05 |
| G3 | Owners never see debits or credits; accountants and Bookkeepers do. | Basel 2026-12-05 |
| G4 | Home currency = `Organization.defaultCurrency`; every line keeps its original amount and currency (ADR-004); history replayed in. | Basel 2026-12-05 |
| G5′ | Order (2026-12-12): Lane B = L1-L11 now; L12 (MUT-1290) after Lane A (MUT-1750, 1752, 1176). Sondok phase 0 does not wait; HR payroll (MUT-1643) does not wait. | Basel 2026-12-12 |
| P1 | Business profiles only (`profileType = BUSINESS`). | adopted |
| P2 | Signed-in only; local mode posts nothing. | adopted |
| P3 | A closed month locks every posting, income and payments included. Confirmed 2026-12-10; the income lock itself lands in MUT-1452, the ledger builds on it. Owner or an accountant with an active grant may close and reopen. | Basel 2026-12-10 |
| P4 | Nothing is edited or deleted; corrections are reversals plus new entries. | adopted |
| P5 | Entry numbers gap-free per profile per year. | adopted |
| P6 | Phone: no change; phone writes post through the server. Accountants get no phone view (desktop only). | adopted |
| P7 | Modules send business events, never journal lines; MTB3A owns the posting rules; the accountant maps event roles to accounts. | Basel |
| P8 | MUT-1162 / MUT-1629 (not built yet) are built on one journal reader that switches to the ledger in MUT-1289. | adopted |
| — | Long work (replay) runs on the shared job runner MUT-1640. | Basel 2026-12-10 |

## 6. Technical design (planner's choices)

### Naming in code (T1)
`LedgerStore` already names the whole persistence facade and `issuing/ledger-plan.ts` is receivable planning, and `Receivable.postingDate` is not a ledger posting. The new module is **`server/src/general-ledger/`**, its port **`GeneralLedgerRepository`** (`store.generalLedger`), tables prefixed **`gl_`**. Words on screen follow the terms page (§10).

### Activation: books per profile (T2)
`gl_books` (one row per organization): `status` (`REPLAYING`, `ACTIVE`), `homeCurrency` (copied from `defaultCurrency` at activation), `template` (dealer type used), `activatedAt`, `replayRunId`. Posting happens only for organizations whose books row is `ACTIVE` (or `REPLAYING` for the replay job itself). No row = no ledger: personal profiles (P1), and every profile while the server flag `GENERAL_LEDGER` is off. With books active, changing `defaultCurrency` is refused 409 `LEDGER_CURRENCY_LOCKED`. This gives a gradual rollout: the operator (later the accountant) opens books per profile, which runs the replay (MUT-1283).

### Chart of accounts (T3, MUT-1280)
`gl_accounts`: `id`, `organizationId`, `code` (VarChar 12, unique per org), `nameAr`, `nameEn`, `nameHe`, `type` (`ASSET`, `LIABILITY`, `EQUITY`, `INCOME`, `EXPENSE`; normal side derived), `parentId` (grouping only; lines post to leaves), `form6111Code` (nullable), `systemRole` (nullable enum, unique per org when set), `allowManual` (false for control accounts), `archivedAt`, `version`.

System roles: `CUSTOMERS_CONTROL`, `SUPPLIERS_CONTROL`, `VAT_OUTPUT`, `VAT_INPUT`, `CASH`, `BANK_DEFAULT`, `CARD_CLEARING_DEFAULT`, `CHEQUES_IN_HAND`, `CHEQUES_ISSUED`, `WITHHOLDING_RECEIVABLE`, `INCOME_DEFAULT`, `INCOME_EXEMPT`, `EXPENSE_UNCATEGORISED`, `BAD_DEBTS`, `FX_DIFFERENCE`, `ROUNDING`, `RETAINED_EARNINGS`, `OPENING_BALANCES`, `SUSPENSE` (partner events held).

Templates are code data (`server/src/general-ledger/templates/{licensed,exempt,company,nonprofit}.json`, partnership reads as licensed via `dealerTypeOf`), each with codes, three names, type and form 6111 code. Template codes are **provisional until the accountant's answer 1**; a later template version only adds accounts (never renumbers one with lines).

### Mappings: where each record posts (T4, MUT-1280)
`gl_mappings` (`organizationId`, `kind`, `key`, `accountId`, `version`): one table for every "which account" choice, so the posting rules stay code and the accounts stay data.

| kind | key | default when unmapped |
|---|---|---|
| `EXPENSE_CATEGORY` | category id | `EXPENSE_UNCATEGORISED` |
| `PAYMENT_ACCOUNT` | payment account id (bank or card, MUT-1402) | `BANK_DEFAULT` / `CARD_CLEARING_DEFAULT` |
| `INCOME_RATE` | VAT rate basis points, `EXEMPT`, `ZERO` | `INCOME_DEFAULT` / `INCOME_EXEMPT` |
| `PAYMENT_METHOD` | `CASH`, `BANK`, `CARD`, `CHEQUE`, `OTHER` | `CASH`, `BANK_DEFAULT`, `CARD_CLEARING_DEFAULT`, `CHEQUES_IN_HAND`, `BANK_DEFAULT` |
| `PARTNER_EVENT` | `<PROVIDER>:<event type>:<role>` | template default per role, else **held** (ADR-565) |

The accountant or Bookkeeper edits mappings; a mapping change applies to postings from then on and never re-posts history (a correction is a manual reclass entry).

### Journal (T5, MUT-1281)
- `gl_entries`: `id`, `organizationId`, `fiscalYear` (calendar year, Israel), `number` (Int, gap-free per org and year; `gl_entry_counters` row locked `FOR UPDATE` in the posting transaction, the `ReceivableCounter` pattern), `entryDate` (VarChar 10), `kind` (`SOURCE`, `REVERSAL`, `MANUAL`, `OPENING`, `YEAR_CLOSE`, `PARTNER`), `sourceType`, `sourceId`, `sourceVersion`, `sourceKey` (unique per org: `<sourceType>:<sourceId>:<version>[:<part>]`), `reversalOfId` (unique), `documentRef` (issued document id when one backs it, for B100 1357/1358), `memo`, `actorType` (`USER`, `ACCOUNTANT`, `SYSTEM`, `PARTNER`), `actorId`, `partnerEventId`, `postedAt`.
- `gl_lines`: `id`, `entryId`, `organizationId`, `lineNo`, `accountId`, `debitMinor`, `creditMinor` (home currency; CHECK exactly one > 0), `originalMinor`, `originalCurrency`, `rate` (Decimal(18,8), 1 in home currency), `rateSource`, `rateDate`, dimensions `customerId`, `vendorId`, `projectId`, `employeeId`, `paymentAccountId`, `branchKey`, `deviceKey`, `memo`.
- **Database guarantees (raw SQL in the migration):** a `CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED` checks each touched entry balances at commit and has at least two lines; `BEFORE UPDATE OR DELETE` triggers refuse changes to `gl_entries` and `gl_lines` unless the session sets `app.gl_purge = 'on'` (profile purge only, ADR purge catalog); the counter's uniqueness `(organizationId, fiscalYear, number)`.
- **Closed months:** the engine refuses an entry dated in a month at or before `closedThroughMonth` with `PeriodClosed` (→ 409 `PERIOD_CLOSED`), so the whole source write fails (P3). With MUT-1452 merged, the source writes already refuse first.

### The posting engine: desired state per source record (T6, MUT-1281)
One function, `syncSource(tx, ref)`, called inside the same transaction as every money write:
1. Load the source record's current state (or "gone" for a delete) and the last live entry for that source.
2. Run the source type's **rule** (a pure function in `general-ledger/rules/<source>.ts`: `(snapshot, mappings, ctx) → ProposedLine[]`, in original currency).
3. Convert to home currency (T8), add the rounding line, compare with the live entry.
4. Same lines → nothing. Different → post a `REVERSAL` of the live entry (dated the live entry's date if that month is open, otherwise the write's own date, which must be open: a prior-period adjustment) and, if the source still exists and posts, a new `SOURCE` entry with `sourceKey` of the new version.
5. **Dependents.** A source whose lines depend on another re-syncs with it: editing an income re-syncs the payments allocated to it (their realised FX difference uses the income's home rate), editing a bill re-syncs its bill payments. `syncSource` returns the dependents and the engine syncs them in the same transaction. A dependent whose live entry sits in a closed month gets its difference in the write's open month (as in 4).

Why desired state rather than event handlers: one path covers create, edit, delete, approve, reject, release and reversal; idempotency comes from `sourceKey`; the replay (MUT-1283) and the books-check rule "source with no entry" (MUT-1284) call the same rule and compare. The store wires `syncSource` behind the port: `PrismaLedgerStore` calls `generalLedger.syncSource(tx, …)` in each money write; the in-memory twin and **local mode use a no-op port** (P2). Every new store method is classified in `auth/store-guard.ts`.

### Posting rules (T7, MUT-1282)
Home-currency amounts at the line's rate. "Pay acct" = the payment account's mapping, else the payment method's mapping.

| Source (model) | Trigger | Entry date | Lines |
|---|---|---|---|
| Income (`Receivable`, any origin), standard VAT | create, edit, delete (`deletedAt`) | `postingDate` | Dr Customers control (gross) / Cr Income per rate (net) / Cr VAT output (vat) |
| Income, exempt dealer or exempt/zero treatment | same | `postingDate` | Dr Customers / Cr Income exempt or zero-rate (gross) |
| Income written off (`writtenOffMinor`, `writtenOffOn`) | write-off, undo | `writtenOffOn` | Dr Bad debts / Cr Customers (gross written off); VAT relief is accountant question 6 |
| Money in (`Payment` POSTED) with allocations | create, edit, reverse (`REVERSED`) | `receivedOn` | Dr Pay acct (amount) / Cr Customers (allocated, at each receivable's own home rate) / Dr or Cr FX difference (realised difference); unallocated part Cr Customers (advance, customer dimension) |
| Allocation added or released later (`PaymentAllocation`) | create, release | the payment's `receivedOn` (re-synced as part of the payment) | as above; the payment is the source, allocations are its parts |
| Credit (`ReceivableCredit`) | create | `effectiveDate` | Dr Income (net) / Dr VAT output (vat) / Cr Customers (gross) |
| Refund (`Refund`) | create | `refundedOn` | Dr Customers / Cr Pay acct |
| Issued documents (320, 305, 330, 400, 300) | — | — | **post nothing of their own**: the income, payment, credit and refund records they create or settle post. The entry carries `documentRef` for B100 1357-1360. A cancellation (`IssuedDocumentCancellation`) posts through the records it reverses. |
| Withholding on a payment line (when recorded) | with the payment | `receivedOn` | Dr Withholding receivable / Cr Customers (part of the payment entry) |
| Expense, `APPROVED`, not bill-posted | create, edit, delete, approve, reject | `occurredOn` | Dr Expense category (net, or amount when no VAT recorded) / Dr VAT input (vat) / Cr Pay acct (amount) |
| Expense `PENDING` or `REJECTED` | — | — | nothing (a reject after approval reverses) |
| Expense posted by a bill payment (`billPaymentId` set) | — | — | nothing (ADR-099 D7: the bill posted it) |
| Bill (`Bill`) | create, edit, delete | `issueDate` | Dr Expense category (net) / Dr VAT input (vat) / Cr Suppliers control (gross) |
| Bill payment (`BillPayment` POSTED) | create, reverse | `paidOn` | Dr Suppliers (at each bill's own home rate) / Cr Pay acct / FX difference for the gap |
| Supplier credit (`SupplierCredit`) | create, edit | `issueDate` | Dr Suppliers / Cr Expense category (net) / Cr VAT input (vat) |
| Supplier credit applied (`SupplierCreditApplication`) | — | — | nothing (moves within the suppliers subledger) |
| Currency exchange (`Conversion`) | create, edit, delete | `occurredOn` | Dr Pay acct in to-currency (home value of to-amount) / Cr Pay acct in from-currency (home value of from-amount) / FX difference for the gap |
| Cheque received (`Cheque` RECEIVED) | state DEPOSITED or CLEARED | `stateOn` | Dr Bank / Cr Cheques in hand (the payment posted Dr Cheques in hand) |
| Cheque received BOUNCED | state change | `stateOn` | Dr Cheques in hand… reversed: Dr Customers / Cr Bank or Cheques in hand (the bounce's new income record posts as income only if it is a fee) |
| Cheque issued (`Cheque` ISSUED) | state CLEARED | `stateOn` | Dr Cheques issued / Cr Bank (the bill payment or expense posted Cr Cheques issued) |
| What the owner takes (`OwnWithdrawal`, Pay yourself, MUT-2531) | create, edit, undo (the row is deleted) | `occurredOn` | Dr Owner’s drawings 3200 (equity) / Cr Pay acct of a record with no method (the bank). In books opened as a company or a nonprofit: Dr Suspense 2900 |
| Bank statement confirm | — | — | nothing of its own (posts through the expenses and payments it creates) |
| Payslip (MUT-1575) | — | — | nothing of its own; the salary expense it creates posts as an expense |
| Opening balances (replay) | replay | 1 January of the first open year | Balance-sheet accounts from history before that year; P&L before it to Retained earnings |
| Year close (MUT-1285) | close year | 31 December | Every income and expense account to zero against Retained earnings |

**As built (MUT-1282, 2026-12-23; reasons in ADR-564 decision 6):** a Received that never settled an Owed posts to income, not as an advance; VAT follows the VAT report (an Owed with only the person's own VAT split posts none; a tax invoice for money already received posts its VAT on its own date; a supplier credit's VAT waits for MUT-1811; exempt dealers and nonprofits have no input VAT); a supplier credit applied to a paid expense returns to the account that paid; a bounced cheque is the reversal of its deposit and its payment, and its bank fee is an ordinary expense; an agent's expense to review posts nothing.

Card payments post to card clearing (per acquirer, accountant question 3) until a `card.settlement` partner event or a manual entry clears them to the bank; until a POS sends settlements, the template's default maps `CARD` to the bank (today's uniform file behaviour) and the accountant can switch it.

### Currency (T8)
Home currency = `gl_books.homeCurrency`. A line in another currency uses `FxDailyRate` for the entry date (the conversions rule: the latest published rate on or before the date), keeps `originalMinor`, `originalCurrency`, `rate`, `rateSource`, `rateDate`. An issued document's own `fxRate` wins when the entry has a `documentRef` (the document printed it). A missing rate refuses the posting with 503 `FX_RATE_UNAVAILABLE` only during replay; in live writes the engine posts at the latest rate it has and flags the entry (`rateSource = 'stale'`) for books check (a live write never fails for a missing rate). Rounding per entry goes to `ROUNDING`. Unrealised revaluation of open foreign balances is out of v1.

### Replay (T9, MUT-1283)
A job on MUT-1640's runner: dry run (counts and totals by account, no writes) and run. Sets `gl_books` to `REPLAYING`, takes the organization lock per batch, walks sources in date order and calls `syncSource` (so replay = live posting), posts the opening entry, then `ACTIVE`. Resumable by cursor; a second run changes nothing (`sourceKey`). Years before the current fiscal year are summarised into one `OPENING` entry on 1 January (balance-sheet accounts from history, earlier income and expense to retained earnings; accountant question 10). The current year is posted line by line; the replay actor, and only it, posts into months already closed (`closedThroughMonth`), since those records were locked before the books existed. The uniform file for ranges before the opening date keeps the ADR-422 builder (MUT-1289). Operator CLI `npm --prefix server run gl:replay -- --org <id> [--dry-run]` plus audit `general_ledger.replayed`. Runbook: run against a prod-shaped copy first.

### Reports (T10, MUT-1287)
SQL aggregates over `gl_lines` (indexes `(organizationId, accountId, entryDate)`, `(organizationId, entryDate)`; `gl_entries` partial index `(organizationId, sourceType, sourceId)` on live entries, for `syncSource`): trial balance (opening, debit, credit, closing per account), account card with running balance (כרטסת חשבון; never the customer "Ledger card"), profit and loss, balance sheet. Filters: period, dimension (customer, vendor, project, payment account, branch). **Cash view** (G2): the ADR-422 rules, kept as a pure projection (`general-ledger/cash-view.ts`, moved from `uniform-file/journal.ts`) over the same source records; reports offer Accrual (default) and Cash. Outputs: API JSON, CSV, PDF (ar/he RTL, the existing PDF renderer).

### Close (T11, MUT-1285)
Month close stays the `closedThroughMonth` watermark (ADR-099 d6) and its routes; MUT-1452 extends the lock to income, payments, receivables and conversions; the engine refuses dated entries in closed months. Month close by an accountant or Bookkeeper is blocked while MUT-1284 has open ledger findings or partner events are held for that month; an owner's close is never blocked by ledger findings (G3: the owner cannot see them; they stay open for the accountant). Year close: `gl_fiscal_years` (`organizationId`, `year`, `closedAt`, `closingEntryId`) posts the `YEAR_CLOSE` entry; it needs every month of the year closed. Reopen needs a reason, is audited, and reverses the closing entry; reopen and reclose leave the trial balance unchanged.

### Manual entries (T12, MUT-1286)
`POST …/ledger/entries` with lines (account, debit or credit, original amount and currency, dimensions, memo), date, memo, attachment ids; `If-Match` not needed (create only); `Idempotency-Key` required. Refused: unbalanced (422 `ENTRY_UNBALANCED`), a line on an account with `allowManual = false` (422 `CONTROL_ACCOUNT`), archived account, closed month. Reverse: `POST …/ledger/entries/{id}/reversal` (dated today or a given open date). No edit, no delete. Audit `general_ledger.entry_posted` / `general_ledger.entry_reversed` with actor.

### Who may do what (T13)
- **Accountant** (ACTIVE grant, readable under the Accountant plan): read everything under `/v1/clients/{profileId}/ledger/…` (ADR-343 d1 pattern). Write (manual entries, mappings, accounts, year close) needs a writing grant and `ACCOUNTANT_WRITE` (ADR-512 d5); new write domain `ledger` in `ACCOUNTANT_WRITE_DOMAINS`.
- **Firm Bookkeeper**: the same under `/v1/ledger/…` in the profile context; `FIRM_ROLE_MATRIX` gains `ledger: { read, write }` for BOOKKEEPER only.
- **Owner, co-owner, Submitter, org API key, delegated token**: 403 `LEDGER_ACCOUNTANT_ONLY` on every ledger route (G3). Partner credentials reach only ADR-565's event door.
- One service (`general-ledger/service.ts`) behind both route families.

### Exports (T14, MUT-1289)
One journal reader port (`general-ledger/reader.ts`: entries and accounts for a range) used by the uniform file (B100/B110, report.html trial balance) and by MUT-1162/MUT-1629 when they are built. With books active the uniform file reads the stored ledger (basis per accountant answer 2; provisional: accrual); without books it keeps today's ADR-422 builder (so profiles without books keep exporting). A closed period's re-export is then identical.

### Books check (T15, MUT-1284)
New rules on the existing engine (`books-check/rules/r16…r20`, `ENGINE_VERSION` + 1): R16 a control account differs from its subledger (customers vs open Owed less unallocated money in, suppliers vs open bills less unapplied supplier credits, per currency); R17 a source record whose desired lines differ from its live entry; R18 an entry whose source is gone and is not manual or reversed; R19 partner events held (count); R20 an entry posted at a stale FX rate. Counts and ids only (ADR-432).

### Flags (T16)
Server `GENERAL_LEDGER` (zod in `config.ts`, Terraform `general_ledger`, default off, not in `production.tfvars` until release). Off: no posting, ledger routes 404, partner event door 404. `/v1/me` exposes `generalLedger: true` to accountant and Bookkeeper sessions only, for the portal views (MUT-1288).

### Contract and analytics (T17)
Each server ticket bumps the API minor and runs `openapi:check`; the portal regenerates `src/hosted/api/schema.d.ts`. Server events (`docs/analytics/events.json` `serverEvents`): `gl_books_opened`, `gl_entry_posted` (kind, source type, no amounts), `gl_manual_entry_posted`, `gl_period_closed`, `gl_year_closed`, `gl_partner_event_received` (provider, type, status). Portal events in MUT-1288.

### Performance and cost (T18)
One counter row lock, one entry and 2-6 line inserts per money write; reversal + entry on an edit. Replay is batched on the job runner. No new infrastructure, no new paid service. Storage: about 4 rows per money record.

### Purge and data (T19)
All `gl_` tables join the purge catalog with the profile (the purge path sets `app.gl_purge`). The accountant's own data export (Your data) includes the journal as CSV for business profiles with books. No names or amounts are logged.

### Tests (T20)
Rules: one test per row of the table, source write → expected lines (memory store). `test:db`: deferred balance trigger, immutability trigger, counter gap-free under concurrency, `PERIOD_CLOSED` inside the source transaction. Fixture month: trial balance balanced; control accounts = subledgers. Replay idempotent. Reports agree with each other (P&L net = change in retained earnings before close).

## 7. Partner posting contract (MUT-1290, ADR-565)

Built after Lane A (MUT-1750 registry, MUT-1752 `ledger:post`, MUT-1176 device credentials), designed now so Sondok and HR fix their event shapes against it.

- **Door:** `POST /partner/v1/{provider}/profiles/{profileId}/ledger/events`, scope `ledger:post`, `Idempotency-Key` required (the event's own id; the existing `server/src/idempotency.ts` machinery: same key + same body replays the first answer, same key + other body 422 `IDEMPOTENCY_KEY_REUSED`). Credentials: the app's service token, the profile's device credential (MUT-1176) or org API key, each limited by ADR-518's `allowedScopes`; the profile must be CONNECTED to that app (else 404, as ADR-557 d2).
- **Body:** `{ type, schemaVersion, occurredOn, currency, reference: { externalId, label? }, dimensions?: { branchKey, deviceKey }, supersedes?: <eventId>, payload }`. Money in minor units with currency; never accounts, debits or credits.
- **Event types v1:**
  - `pos.daily_close` (Z): sales by VAT rate (net, vat), tenders by method (cash, card per acquirer, other), tips, discounts, `issuedThroughMtb3a: boolean`.
  - `pos.cash_over_short`: amount, sign.
  - `card.settlement`: acquirer, settlement date, gross, fee (net and VAT), net deposited, payment account hint.
  - `payroll.run_summary`: as MUT-1689 defines (gross pay, employer costs, deductions by kind, net paid); no employee personal data (ADR-393).
  - Reserved, refused 422 `EVENT_TYPE_NOT_ENABLED` until their module exists: `goods.received`, `stock.movement`.
- **No double count with issuing:** when the app issues through MTB3A (Sondok phase 0, MUT-1175), the documents and payments already post the sales; the Z close then posts only the tender reconciliation (cash over or short, card amounts moved to clearing) and books check compares the Z total with the day's documents. Pending Basel (contract, §13 Q2) and the accountant (Q7).
- **Answers:** 201 `{ eventId, status: "posted", entryNumber, entryDate }`; 202 `{ status: "held", reason: "UNMAPPED_ROLE", roles: [...] }` when a role has no mapping and no template default (posted later when the accountant maps it); 409 `PERIOD_CLOSED` (the month is closed: the app shows it, the accountant decides); 422 validation (tenders ≠ sales ± over/short); 404 flag off or not connected. `GET …/ledger/events/{eventId}` reads the status.
- **Correction:** a new event with `supersedes` reverses the old event's entry and posts the new one in one transaction.
- **Outbox:** each status change writes a `partner_events` row (`ledger_event.posted`, `ledger_event.held`, `ledger_event.reversed`; event id and status, never amounts) on ADR-557's pull feed `GET /partner/v1/{provider}/events?after=`.
- **Storage:** `gl_partner_events` (`organizationId`, `provider`, `eventId`, `type`, `schemaVersion`, `occurredOn`, `payload` JSON, `status`, `entryId`, `supersedesId`, `receivedAt`); purged with the profile.

## 8. Error states

`PERIOD_CLOSED` (409, the month), `LEDGER_ACCOUNTANT_ONLY` (403), `LEDGER_CURRENCY_LOCKED` (409), `ENTRY_UNBALANCED` (422), `CONTROL_ACCOUNT` (422), `ACCOUNT_ARCHIVED` (422), `SYSTEM_ACCOUNT` (409 on archive or delete), `ACCOUNT_HAS_LINES` (409 on delete; archive instead), `YEAR_OPEN_MONTHS` (409 year close with an open month), `LEDGER_FINDINGS_OPEN` (409 month close blocked), `EVENT_TYPE_NOT_ENABLED` (422), `IDEMPOTENCY_KEY_REUSED` (422), `FX_RATE_UNAVAILABLE` (replay only).

## 9. Reuse analysis

Reused: `closedThroughMonth` and `assertOpenUnderOrgLock` (close), `lockOrganization`, the counter pattern (`ReceivableCounter`), `idempotency.ts`, `FxDailyRate`, `PaymentAccount` (MUT-1402), books-check engine (MUT-1055), the job runner (MUT-1640), the partner door and `partner_events` (ADR-557), ADR-518 scope registry, the PDF renderer, the uniform file writer (`export.ts`). Moved: `uniform-file/journal.ts` cash rules become `general-ledger/cash-view.ts`. New: the `general-ledger` module, eight `gl_` tables, two route families, one partner route.

## 10. i18n and words

Accountant-only screens use the official-document register (G3). From the terms page: General ledger «دفتر الأستاذ العام» / ספר ראשי; Journal entry «قيد يومية» / פקודת יומן; Chart of accounts «دليل الحسابات» / מפתח חשבונות; Trial balance «ميزان المراجعة» / מאזן בוחן; Account card «كشف حساب الأستاذ» / כרטסת חשבון; Debit / Credit «مدين / دائن» / חובה / זכות. Never "Ledger card" (the customer statement), never bare יומן (the audit log), always "Journal entry" in full (Entry = income or expense), زبائن for the customers control account and عميل for the accountant's client. Strings go through `arabic-copy-pass`; Hebrew is draft until MUT-689. The terms marked [kn] go to the accountant with §12.

## 11. QA scenarios

Server tickets add API-level coverage (`qa/features/api/ledger.yaml` is not a release-qa app; they are covered by tests). Portal (MUT-1288), `qa/features/portal/ledger.yaml`, `tier: extended`:
- `ledger.trial-balance`: an accountant opens a client's books, picks a month, sees the trial balance balanced, exports CSV.
- `ledger.drill-down`: from a trial balance line to the account card, to an entry, to the income behind it.
- `ledger.manual-entry`: opens the drawer, adds two lines, sees the balance indicator reach zero, posts, finds it in the journal, reverses it.
- `ledger.manual-entry-refused`: a line on the customers control account is refused with its message.
- `ledger.mapping`: maps an expense category to an account; the next expense posts there.
- `ledger.owner-absent`: an owner sees no ledger entry point anywhere and gets 403 on the route.
- `ledger.year-close`: closes a fully closed year; income and expense accounts open at zero.
- Each in ar (RTL), en and he; light and dark.

## 12. Questions for the pilot accountant (Narabnd's accountant; block nothing)

Provisional defaults stand until answered.
1. The chart of accounts per dealer type (licensed, exempt, company, nonprofit) and its form 6111 codes. *Default: our template, codes provisional.*
2. Should the uniform file's B100 follow the accrual books, or stay cash basis (ADR-422)? *Default: accrual from the stored books.*
3. Card sales: one card-clearing account per acquirer, or one in total? And until settlements arrive, straight to the bank? *Default: one per acquirer when a POS sends settlements; otherwise straight to the bank.*
4. Does payroll arrive as one summary entry per run (from Hilan, Michpal or you)? *Default: one summary entry per run (MUT-1689).*
5. Writing off a customer debt: do you claim the VAT back (bad-debt VAT relief) in the same entry? *Default: no; gross to bad debts, VAT relief as a manual entry.*
6. Realised exchange differences on foreign customers and suppliers: one FX account, or income and expense split? *Default: one FX difference account.*
7. A POS that also issues its documents through MTB3A: should its Z report post only the tender reconciliation, the documents carrying the sales? *Default: yes.*
8. The Arabic and Hebrew terms on the terms page marked [kn] (for example מפתח חשבונות vs אינדקס חשבונות, כרטסת חשבון). *Default: as listed in §10.*
9. Year close: do you want the closing entry posted on 31 December, or kept out of the December trial balance (a separate period 13)? *Default: 31 December, excluded from period reports by `kind = YEAR_CLOSE` filter.*
10. When books open on an existing client, how far back do you need entry-by-entry detail? *Default: the current year in detail; earlier years as one opening entry on 1 January.*
11. (MUT-1282) Money received that no invoice or recorded debt stands behind: income on the day it came in, or a customer advance until a document exists? *Default: income, before VAT is known; its tax invoice then moves the VAT part to output VAT.*
12. (MUT-1282) A debt recorded with VAT but not invoiced yet: should the VAT part wait in income, or stand in an account of its own until the invoice? *Default: income, so the VAT account always equals the VAT report.*
13. (MUT-1282) A supplier's credit note against a purchase already paid: money back to the account that paid, or a balance with the supplier? *Default: money back.*

## 13. Product questions for Basel (put once, block nothing)

- **Q1 (MUT-1288 layout):** which of the three wireframe alternatives for the accountant's ledger views (`pick` item). Unblocks MUT-1288 only.
- **Q2 (partner contract, other apps use it):** the contract choices of §7: (a) an unmapped event is accepted and held (202) rather than refused; (b) a Z close from an app that issues through MTB3A posts only the tender reconciliation; (c) the app's service token may post for any profile connected to it. *Recommended: yes to all three.* Unblocks MUT-1290 and Sondok's and HR's event shapes.
- **Q3 (who opens the books):** books open per profile by the operator during rollout, then by the profile's accountant from the desk ("Open books", which runs the replay). *Recommended.* Owners never open them.

## 14. Infra

Migration per server ticket (`YYYYMMDDHHMMSS_mut<ticket>_gl_*`, additive), raw SQL triggers in MUT-1281's migration. Terraform `general_ledger` variable (off). `before-release.md`: the replay runbook and the prod-copy rehearsal (MUT-1283). No new service, secret or bucket.

## 15. Tickets and build order

| Ticket | What | Depends on | Size | Build |
|---|---|---|---|---|
| MUT-1279 | This brief, ADR-564/564, accountant questions | — | S | (planner) |
| MUT-1280 | Chart of accounts, templates, mappings, `gl_books` | 1279 | M | sonnet |
| MUT-1281 | Journal, DB guarantees, posting engine `syncSource`, activation, currency | 1280 | M | opus: ledger correctness, DB triggers, concurrency |
| MUT-1282 | Posting rules for every money record (table §6 T7) | 1281 | M | opus: money correctness across every write path |
| MUT-1283 | Replay history (job runner) | 1282, MUT-1640 | M | opus: migration on live data |
| MUT-1284 | Books check rules R16-R19 | 1282 | M | sonnet |
| MUT-1285 | Month lock on the ledger, year close, reopen | 1282, MUT-1452 | M | opus: close correctness and locks |
| MUT-1286 | Manual journal entries | 1281 | M | sonnet |
| MUT-1287 | Reports: trial balance, account card, P&L, balance sheet, cash view, CSV/PDF | 1282 | M | sonnet |
| MUT-1288 | Portal: accountant's ledger views (layout B; waits for assets D1, D2) | 1280, 1286, 1287 | S | sonnet |
| MUT-1289 | Uniform file and exports read the ledger | 1287 | M | sonnet |
| MUT-1290 | Partner posting API (ADR-565) | 1282, 1285, MUT-1750, MUT-1752, MUT-1176 | M | opus: cross-repo contract and auth |

Order: 1280 → 1281 → 1282 → (1283, 1284, 1285, 1286, 1287 in parallel) → 1288, 1289 → 1290. Sizes are machine sizes (`bug-ops/SIZING.md`): server tickets need Postgres for `test:db` (M); the portal ticket is S.

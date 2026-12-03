# MUT-790 plan: income and expenses from an uploaded statement

epic-ops planner (plan-billing-790b-mac2), 2026-12-03. Builds on `shape.md`, `research.md`, `ux.md`, `wireframes.html`
(checkpoint 7055056e2 of a stopped planner, reviewed below). Tickets are the source of truth; this file is the plan
branch's copy.

## 1. Review of the checkpoint (what changed)

| # | Finding | Fix in this plan |
|---|---|---|
| R1 | ux.md's *To decide* section edits `sign_unknown` rows, but MUT-791 returns those as `UnreadableRow { page, text, reason }` with no date or amount (`bank-statements/types.ts`). The person can't pick "in or out" for a row with no parsed amount. | MUT-792 adds an additive `undecided` list to the reading: rows whose date and amount were read but whose sign wasn't, with the unsigned amount. `unreadable` keeps the other reasons. ADR amends ADR-362 d5. |
| R2 | Portal "Confirm queues offline". The portal has no write outbox; every choice is a server write anyway. | Offline: Confirm and choice edits disabled with "Offline" (portal and phone). Phone's receipt outbox is still used for photos in Needs receipt. |
| R3 | Epic text: "Arabic and English only. The portal never gets Hebrew." ux.md drafted Hebrew because MUT-686 added portal Hebrew behind `VITE_HEBREW_UI`. A planner doesn't overturn Basel's text. | Product question (decision item). Default until he answers: ar + en; he keys added to the catalog only if he says so. |
| R4 | ux.md refers to `claude-design-brief.md`, which wasn't written. | Written (`claude-design-brief.md`, one asset S1). |
| R5 | Undo window "10 s" after Confirm on the server reverses a transaction while receipts may already be attached. | Undo = delete exactly the entries that Confirm created and restore the read to REVIEW, allowed only while none of them was edited or got a receipt (409 otherwise). Window 30 s on the client; the server checks state, not time. |
| R6 | Read deleted on day 7 even mid-review (ADR-362 d7). Choices are lost silently. | Kept as decided (D4). The list shows "Deleted on {date}" from the start (U9). No reminder (reminder caps). |
| R7 | Copy deck has a few explainer-ish lines ("The statement file is deleted."). Basel's minimal-copy rule. | Kept only as a status line on the summary (a fact the person may need: the file is gone). Dropped hint "PDF, up to 20 pages" → "PDF · 20 pages max" stays as a data label. |

No instruction-like text found in the checkpoint files.

## 2. Tickets and order

| Order | Ticket | Repo | Build | Size | Waits for |
|---|---|---|---|---|---|
| 1 | MUT-792 Server: suggestions, matches, duplicates and per-row choices | mini-crm/server | sonnet | M | – |
| 2 | MUT-1135 Server: Confirm a statement in one transaction, Undo, needs-receipt list | mini-crm/server | opus (ledger writes, money) | M | MUT-792 |
| 3 | MUT-793 Portal: Statements tab, reading, review, Confirm, summary | mini-crm/src | sonnet | L | pick A/B/C, 792, Confirm ticket |
| 4 | MUT-794 Portal: Needs receipt list, Home groups | mini-crm/src | sonnet | M | pick, Confirm ticket |
| 5 | MUT-795 Phone: statement upload, review, Needs receipt, Recent strips | mutaba3a-flutter | sonnet | L | pick, product decision Q3, 793/794 merged |


Flag: `BANK_STATEMENTS` (server, exists) gates every route; `/v1/me` `features.bankStatements` gates portal and phone
entry points. Ships dark until Basel turns it on.

## 3. Server design (MUT-792 + Confirm ticket)

### Data (one migration, additive)

- `bank_statement_choices` (readId FK cascade, rowKey, choice `EXPENSE|INCOME|LINK|SKIP`, categoryId?, customerId?,
  linkedEntryKind/Id?, description?, occurredOn?, sign for undecided rows, updatedAt, updatedBy). PK (readId, rowKey).
  Deleted with the read (cascade), so the 7-day sweep keeps working.
- `bank_statement_reads.status` gains `REVIEW` (after DONE when choices exist) and `CONFIRMED`; `confirmedAt`,
  `confirmId` (uuid). Confirm deletes the file and the OCR windows at once; the parsed rows stay until the read's
  normal 7-day sweep (so Undo and a second Confirm work).
- `bank_statement_row_keys (organizationId, rowKey, statementMonth, entryKind, entryId?, confirmedAt)`: written at
  Confirm for every row (SKIP included) and kept while the profile exists. rowKey is already a hash-like key; store
  its SHA-256, never the description or amount. This is what makes "added from October's statement" work after the
  read is gone.
- `expenses.source` / income `origin`: new value `STATEMENT` (existing enums gain a value, `ADD VALUE` only) plus
  `statementConfirmId` (nullable) for Undo and the needs-receipt query.
- `expenses.receiptWaived` boolean (the "No receipt" mark), default false.

### Suggestions (pure function, `bank-statements/suggest.ts`)

Input: the reading + the profile's candidates (expenses and incomes in the statement's date range ± 3 days, earlier
row keys). Output per row: `{ rowKey, suggestion, reason, matches[] }`.

1. rowKey in `bank_statement_row_keys` → SKIP, reason `dup` (with the month of the earlier statement).
2. Card total line on a bank statement (description matches the card issuer + amount equals a card section total seen
   in an earlier confirmed card statement, or the printed "card charges" pattern) → SKIP, reason `cardTotal`.
3. Transfer between own accounts (description names an account tail the profile has uploaded before, or the bank's
   own-transfer code) → SKIP, reason `own`.
4. `matchScore` from `expenses/similarity.ts` (MUT-437) ≥ its existing "same purchase" threshold → LINK to the best
   candidate; other candidates listed.
5. Negative → EXPENSE with category from vendor defaults/past choices (MUT-775 path); positive → INCOME with a client
   suggested from earlier payments whose folded description matches; none → no client (allowed, pending Basel Q1).
6. Positive row that matches an expense of the same vendor and amount → EXPENSE refund (negative expense), reason
   `refund`.
7. `undecided` rows (R1) → SKIP, reason `sign`, listed first.

Nothing is written by the suggestion step (AC "nothing written"). Choices are written only when the person changes a
row: `PUT /v1/bank-statements/reads/{id}/choices` with a list of `{rowKey, choice, …}` (idempotent, If-Match on the
read's version). `GET …/reads/{id}` returns rows + suggestion + stored choice (choice wins).

### Confirm (Confirm ticket)

`POST /v1/bank-statements/reads/{id}/confirm` (Idempotency-Key). One DB transaction under the read's row lock:
create expenses/incomes (source STATEMENT, statementConfirmId, own currency, original currency noted, no conversion,
ADR-004), link LINK rows (set the entry's statement source; nothing attached), write row keys, status CONFIRMED,
delete the file + windows, meter nothing (the scan was metered at upload, ADR-362 d6). Plan limits: entries created
from a statement don't count as scans or documents. Answer: counts only.

`POST …/confirm/undo` (same confirmId): only while every created entry is unedited and has no receipt; deletes them,
removes the row keys, status back to REVIEW with choices kept; the file is already gone, so the read can still be
confirmed again (rows are kept until the sweep). 409 `UNDO_TOO_LATE` otherwise.

`GET /v1/expenses/needs-receipt` (profile): source STATEMENT, no receipt attached, not waived, newest first.
`POST /v1/expenses/{id}/receipt-waived` {waived}. Attaching uses the existing receipts path with
`target: {kind:'expense', expenseId}` (MUT-436); an attached or matched receipt removes the row by the query itself.
Income: invoicing profiles → existing To issue (MUT-660); others → `needsInvoice` part of the same answer.

Access: store guard — owners/bookkeepers write; accountant read-only (403 READ_ONLY_PROFILE on writes); SUBMITTER no
statements at all (403 ROLE_NOT_PERMITTED). Malafat-fed profile: income rows can't be INCOME (READ_ONLY_PROFILE
rule for income on Malafat profiles, MUT-61 allows capture only for linked clients) → suggestion SKIP with reason
`malafat` and the choice menu offers Expense/Skip only.

Telemetry (server, opt-in, no content): `statement_confirmed {added_expense, added_income, linked, skipped,
duplicates}`, `statement_confirm_undone`. Nothing from the statement reaches Sentry or PostHog (counts only).

## 4. Product questions (one decision item; recommended first)

1. Income rows with no matching client: **A** add with "No client" (existing state, MUT-660 N1) / require a client.
2. Portal language for this epic: **ar + en as the epic says** / add Hebrew keys behind MUT-686's flag.
3. Phone v1: **full review on the phone** / phone uploads and shows Needs receipt; review on the portal only.

Layout pick (A/B/C) goes through the publish queue (wireframes). Recommended **A** (review table in Spent) with B's
"To decide first" ordering.

## 5. QA scenarios (release-qa)

- `qa/features/portal/statements.yaml` (new): upload → reading → review (decide one undecided row, change a category,
  set one LINK) → Confirm → summary counts → Undo → Confirm again; same file again opens the same read; non-PDF
  refused; Starter at scans cap shows PlanLimitNotice; accountant sees review read-only; ar RTL + en, light/dark.
- `qa/features/portal/needs-receipt.yaml` (new): attach a PDF to one row (row leaves), "No receipt" + Undo, empty
  state; Home group count.
- Server: vitest per rule in §3 at the boundaries (dup across two statements, card total, own transfer, refund,
  matcher tie, undecided row), Confirm atomicity (failure mid-way writes nothing), Undo refused after an edit,
  idempotent Confirm replay, sweep deletes choices.
- Phone (`qa.config.mjs` phone + tablet portrait/landscape): `statements.yaml` upload from Files, review in sheets,
  Confirm, Needs receipt camera attach, Recent strips.

## 6. Adversarial pass (plan-eng-review checklist, done by the planner)

- Double counting: three layers (row keys, matcher LINK, Skip reasons). Remaining hole: a receipt scanned *after*
  Confirm for an entry that came from the statement → MUT-437's matcher on receipt upload already proposes linking to
  the existing expense; the needs-receipt list drops it once attached. OK.
- Money correctness: no conversion; amounts are the bank's (not editable); refunds negative; currencies per row.
- Concurrency: two devices editing choices → If-Match on the read version; Confirm under row lock + Idempotency-Key.
- Privacy: rows only in `bank_statement_reads` (deleted at Confirm / day 7); row keys are hashes; no description in
  telemetry or logs; error codes fixed strings.
- Cost: one OCR read per file; suggestions computed on GET (cheap, bounded by 2,000 rows); candidates query bounded by
  date range.
- Scope creep refused: rules learnt from past choices, CSV, multi-month vendor statements (Later in Shape).

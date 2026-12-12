# Design brief: statement-to-books reconciliation

**Status:** Draft, awaiting Basel's approval. No code until approved.
**Ticket:** MUT-1804 (Story), one ticket for both entry points, child of epic MUT-1402 (Basel, 2026-12-12). Backlog.
**Area:** Books check (ADR-432, ADR-489), statements (ADR-362, ADR-391), payment accounts (ADR-482), cheques (ADR-493).
**ADR:** the next free number at the time of writing is 526; confirm at merge.

## 1. Problem

Four records describe the same money from different sides, and nothing checks that they agree:

- **Documents** (receipts, bills, card slips) say what was paid and how much.
- **Expenses and bill payments** record the amount and the answer to "How was it paid?" (`paidWith`, ADR-481) and the card or bank account (`paymentAccountId`, ADR-482).
- **Bank and card statements** (read and confirmed, ADR-362 and ADR-391) show what the bank or card company actually moved.
- **Cheques** (ADR-493) tie one cheque to one payment, bill payment or expense, and carry a state set by hand.

Today:

1. Documents against expenses is checked by the books check (R1–R9): receipt amounts, missing receipts, duplicates, VAT.
2. The payment method is only checked for presence (R10). A card slip on a cash expense raises nothing.
3. A statement row is tied to an expense only once, at Confirm. A link adds a mark and leaves the expense's method and account alone. Nothing re-checks after that.
4. A cheque's amount is copied from its owner at creation. Its cleared state is set by hand. No bank row is ever matched to it.
5. R13 (cheque with no image) is a stub that always returns nothing.

Basel's question: is how it was paid always tied to what was paid, and is the expense's amount recorded? Today the answer is "only when someone enters it correctly." This brief makes the mismatches visible.

## 2. Acceptance criteria

- **AC1.** For every confirmed statement month of an account (card or bank), each row shows as matched, or as an unmatched row with the reason, on the books-check report.
- **AC2.** For every expense whose `paymentAccountId` names a card or bank account, the report shows whether a statement row of that account matches it (amount, currency, date ±3 days, the vendor ranking from `similarity.ts`). If none does, the expense is flagged.
- **AC3.** When an expense is matched to a statement row, the report flags a disagreement between the expense and the statement: the method (`paidWith` against the statement's kind), the account (the expense's against the statement's), and the amount (in the statement's currency).
- **AC4.** A cheque in state CLEARED that has no matching bank-statement row in its window is flagged, as SUGGESTED. The check runs only for months a bank statement covers.
- **AC5.** Nothing is flagged for months without a confirmed statement of that account. No month is treated as reconciled without a statement.
- **AC6.** Fixing a finding goes through an existing path: a LINK, a change of method or account (PATCH, MUT-1468 and MUT-1472 rules), or opening the statement read. No new write path.
- **AC7.** Findings are deterministic for the same snapshot (ADR-432), dismissable, and re-open when a record they name changes (fingerprint, as now).
- **AC8.** No account number, tail or label is ever logged, put in Sentry or PostHog, or put in an error message (ADR-482 rules).
- **AC9 (entry point 1, filing to To review).** When an item is filed to To review (a receipt captured or uploaded, or an expense entered or approved), the reconciliation rules run on the records that item touches. Any suggestion they raise appears on that item in To review. If they raise none, nothing is shown: no empty panel, no "all clear" line.
- **AC10 (entry point 2, manual books check).** Running Books check by hand runs the full rule set, R1–R17, over every record on the profile, the same as the batch run. Its result matches what entry point 1 showed for the same records.
- **AC11.** Both entry points use the same engine, finding keys and dismissals. A finding dismissed from To review is dismissed in Books check, and the reverse. Neither entry point creates a second copy of a finding.

## 3. Proposed solution

Extend the books-check engine (ADR-432). Do not build a second engine.

### 3.1 Rules (new IDs, after R13)

| Rule | Finds | Confidence | Fix action |
|---|---|---|---|
| **R14** statement row with no books record | a confirmed statement row that no expense, bill payment or cleared cheque matches, and that was not skipped | SUGGESTED | `REVIEW_STATEMENT_ROW` (opens the statement read) |
| **R15** card or bank expense not on its statement | an expense with `paymentAccountId` set and a `paidWith` of CARD or BANK, in a month the account's statement covers, with no matching row | SUGGESTED | `REVIEW_EXPENSE_STATEMENT` (opens the expense; the account is picked there) |
| **R16** method or account disagrees with its statement row | a matched pair where `paidWith` or `paymentAccountId` contradicts the row's source (card statement means CARD, bank means BANK, the tail names the account) | SUGGESTED | `SET_FIELD` on `paidWith` or `paymentAccountId`, to the statement's value |
| **R17** cheque cleared with no bank row | a cheque in CLEARED (or DEPOSITED past its window) with no matching bank row | SUGGESTED | `REVIEW_CHEQUE` |
| **R13** (revised) cheque with no image | a cheque with `imageFileId` null | SUGGESTED | `ADD_CHEQUE_IMAGE` (the R13 stub's own comment says it waits for the model; the model exists now, so this brief unblocks it) |

R13 is revised here, not replaced: the stub only needs the cheques list in the snapshot. This changes the stale comment in `rules/r13-cheque-no-image.ts`.

### 3.2 Matching

- Reuse `matchScore` and `MATCH_DATE_WINDOW_DAYS` (`expenses/similarity.ts`). Do not write a new matcher.
- Card rows match on the **charged** amount. A foreign-currency purchase keeps its original amount in notes (ADR-362 rule 4); match on the charged amount and the statement's currency.
- A bank row that pays a card company (`cardTotal`, SKIP in `suggest.ts`) is **not** expected to match any expense. The purchases are reconciled against the card's own statement.
- A bank row skipped as a transfer between own accounts (`own`) is not expected to match either.
- Instalments: each charge row is a separate payment on its statement. Open question 2 below.

### 3.3 Snapshot

- Add to `Snapshot`: the profile's confirmed statement rows (for the covered months and accounts), each with `{ id, accountId, kind, date, amountMinor, currency, reason }`, where reason is the Confirm choice (EXPENSE, LINK, INCOME, SKIP and why).
- Add `cheques` (id, owner, amount, currency, state, maturityOn, handedOn, imageFileId).
- Add to `SnapExpense`: `paymentAccountId` and `statementMonth`-covered flag (computed in `snapshot.ts`).
- Bump `ENGINE_VERSION` (4 → 5). Dismissals hold while the fingerprint does (existing behaviour).

### 3.4 Entry points

The rules run from two places. Both call `runBooksCheck` (ADR-432); neither has its own logic.

1. **On filing to To review (new).** When a receipt or expense is filed to To review (ADR-489's read model), the engine runs on the touched records and their candidates only: the receipt, the expense or expenses it could match, and the statement rows and cheques those expenses could match. The result feeds the To review item:
   - Any finding for that item is shown on the item, as one line per suggestion with its rule name and action (e.g. "On the March card statement: no row for this 120.00 ILS") and a fix button that uses the same action as Books check.
   - No finding: nothing is shown. The item looks exactly as it does today.
   - The run is incremental and bounded (the touched records plus their candidate set), so it does not wait for a full run. It is not a new job; it is the same function called with a scoped snapshot.
2. **Manual Books check run (existing button, extended).** The person runs the books check from Books check as today. It now covers R14–R17 and the revised R13, over the whole profile, using the same findings and dismissals as entry point 1.

Scope rule for entry point 1: it runs only on filing (create or re-file to To review), not on every read. A record that is not re-filed does not trigger it; the next manual run catches it.

### 3.5 Coverage

- A month is covered for an account when a **confirmed** statement read of that account's kind and tail spans it (`BankStatementConfirm`, ADR-391). A read that is still REVIEW does not count.
- Only covered months raise R15 and R17. R14 raises for rows of confirmed reads only.

## 4. API contracts

- No new endpoint. The existing `GET /v1/books-check` report and `POST /v1/books-check/apply` (fix) carry the new rules. New `FindingAction` values, each with the same error shapes as today.
- Fix actions reuse PATCH on the expense (`paidWith`, `paymentAccountId`) and the existing statement read PATCH (ADR-482 decision 6). Nothing bypasses the closed-month rule (ADR-481) or the version check.
- The rule set is returned in the response's `counts.byRule` (already keyed by `RULES`, so it grows with `RULES`).

## 5. Error and empty states

- No confirmed statement for an account: no R14–R17 for it. The report shows "No statement for this account this month" only if the person opens that account. No error.
- A statement row with `sign_unknown` or unreadable: excluded from matching, counted as unreadable (existing ADR-362 rule 5).
- A cheque with no bank window yet (deposited this week): not flagged until its window passes (constant to set with Basel, open question 3).
- Account archived: its statements still reconcile (ADR-482 keeps reads of archived accounts).

## 6. Reuse analysis (COMPONENT_REGISTRY and codebase)

- **Engine, findings, dismissals, fingerprint, apply, undo:** `server/src/books-check/*` (ADR-432). Reuse unchanged.
- **Matcher:** `expenses/similarity.ts` (`matchScore`, `MATCH_DATE_WINDOW_DAYS`, `rankMatches`). Reuse.
- **Statement row model and suggestions:** `bank-statements/suggest.ts`, `confirm.ts`. Reuse the choice enum; add nothing.
- **Payment method and account rules:** `payment-accounts/rules.ts` (`accountKindFor`, `paidWithForAccount`, `assertAccountFits`). Reuse.
- **Cheque states:** `cheques/states.ts`. Reuse.
- **Portal:** `src/hosted/pages/check/BooksCheck.tsx` and `PairCard.tsx` render findings by rule. New rules need only copy and a row layout, not a new page (check COMPONENT_REGISTRY before adding a component). Register any new component.
- **Overlap check:** R4 ("Needs receipt") and R15 both ask for a document or statement behind an expense. R4 is about receipts; R15 is about the account's statement. They stay separate rules, and R4 is not extended.

## 7. Impact

- **Books check counts** rise for profiles with statements and cards. Expect a one-off spike on the first run after release. Mitigation: R14–R17 start from the release date (a `since` gate like `BOOKS_CHECK_PAID_WITH_SINCE`, MUT-1422), with the gate in config.
- **Data model:** no migration. All new data is read from existing tables on each run.
- **Performance:** one extra query per run for the statement rows and cheques of the profile, bounded by the statement window (12 months, as R4 uses). Cheques are small.
- **Phone:** the rules show on the books-check list on the phone (Expenses) once the phone reads the new rule names. Phone copy goes through i18n keys (MUT-1530 nav rules unchanged).
- **Accountants:** they see the same findings in client books (read-only, ADR-474 grant rules). Fix actions stay with owners and bookkeepers.
- **Audit:** every fix goes through the existing PATCH audit trail.

## 8. i18n and copy

- Every finding label and action text goes through i18n keys (Arabic first, Hebrew and English on the portal, ADR-354).
- Copy is minimal (Basel's UI copy rule): a status and a count, no explanation sentence. Arabic copy goes through `docs/i18n/arabic-copy.md` (the `arabic-copy-pass` skill) before it ships.

## 9. Cost and infra

- No new service, queue or third-party call. The run stays deterministic and offline.
- No new infrastructure (INFRA.md unchanged).

## 10. Telemetry

- Counts per rule only (the `RunCounts` shape). No account tails, labels or amounts in analytics or logs (ADR-482).

## 11. Open questions for Basel

1. **Cheque clearing.** A cleared cheque often reaches the bank as part of a bulk deposit, not one row. Should R17 match on the sum of a deposit day, or stay SUGGESTED per cheque with no automatic match?
2. **Instalments.** A card instalment is one payment per charge on the statement. Should the expense be one per charge (as statements read today) or one for the full price with the instalment noted?
3. **Cheque window.** How many days after the handover date is a cheque expected to clear before R17 raises? Proposal: 30 days after `maturityOn` for ISSUED, 10 days after `handedOn` for RECEIVED.
4. **Tolerance.** Keep ±3 days (`MATCH_DATE_WINDOW_DAYS`), or widen card matching to the statement's billing cycle (a purchase in one month can post in the next)?
5. **Release gate.** Start R14–R17 at release, or after one month of dry-run counts that Basel reviews?

## 12. QA scenarios

Each is a user-visible flow for release-QA (portal, web app). Proposed catalog ids in `qa/features/portal/books-check.yaml`, to be confirmed.

1. **portal.books.reconcile-card-expense-missing.** Given a card statement for March confirmed with no row for an expense of 120.00 ILS on 14 March paid by CARD on that card. When the person opens Books check. Then the expense is listed as not on its statement, with the card's last four digits. Expect R15 shown, and the count one.
2. **portal.books.reconcile-statement-row-missing.** Given a confirmed bank statement with a 55.00 ILS debit on 9 March that was skipped with no books record. When the person opens Books check. Then the row is listed as unmatched. Expect R14 shown with the row's date and amount.
3. **portal.books.reconcile-method-mismatch.** Given an expense of 300.00 ILS paid with CASH that matches a card statement row on that card. When the person opens Books check. Then the finding says it was paid by card. When the person applies it. Then `paidWith` becomes CARD and the account is set. Expect R16 gone after the next run.
4. **portal.books.reconcile-cheque-no-image.** Given an issued cheque with no photo. When the person opens Books check. Then R13 lists it. When the person adds a photo, then the next run no longer lists it. Expect R13 cleared.
5. **portal.books.reconcile-uncovered-month.** Given a card with no confirmed statement for April. When the person opens Books check for April. Then no R15 or R16 finding names that card. Expect zero findings for the account.
6. **portal.books.reconcile-dismiss-holds.** Given an R15 finding dismissed by the person. When an unrelated expense on the profile changes. Then the dismissed finding stays hidden. When the expense it names changes its amount. Then it returns. Expect the fingerprint to re-open the finding only for its own records.
7. **portal.books.reconcile-cash-excluded.** Given a cash expense with no statement. When the person opens Books check. Then it is not listed under R15. Expect no reconciliation finding for cash.

8. **portal.books.reconcile-filing-shows-suggestion.** Given a card statement for March confirmed with no row for an expense of 120.00 ILS on 14 March paid by CARD on that card. When the person files a receipt for that expense to To review. Then the To review item shows the one suggestion for that card month, with its fix button. Expect the line on the item.
9. **portal.books.reconcile-filing-shows-nothing.** Given a card expense that matches its statement row. When the person files its receipt to To review. Then the item shows no reconciliation line at all. Expect no panel and no "all clear" text.
10. **portal.books.reconcile-manual-run-matches-filing.** Given the same records as scenario 8. When the person runs Books check by hand. Then the same finding appears with the same key, and the count matches what To review showed. Dismissing it in Books check hides it on the To review item too. Expect one finding, shared.

Each needs a passing spec in `qa/specs/portal/books-check.spec.ts`, tagged per feature, before the work is done (CLAUDE.md, Phase 5).

## 13. Design-phase checklist

- [ ] Basel approves the rules table (3.1) and the open questions (11).
- [ ] Ticket filed under the chosen epic; this file linked from it.
- [ ] Test plan written to `.claude/designs/statement-books-reconciliation-tests.md`, TDD (red first).
- [ ] ADR drafted for the rules (next free number), after approval.

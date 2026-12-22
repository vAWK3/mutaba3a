# MUT-2236: an agent's expenses wait in To review (design brief, build record)

Epic MUT-2232 (pen-test hardening). Decision sheet: `docs/designs/mut-2236-2237-decisions.md` and `docs/designs/wireframes/mut-2236-review-A.html` (plan branch `plan/mut-2236-2237-wireframes`, 3a9d8dbae). ADR-708.

## The pick (provenance)
- **Wireframe A**, D5 option A (To review group «مصاريف من Claude», Confirm / Delete per row, «تأكيد الكل», Home's Needs you count), D5 "if ignored": waits with no end date, D6: refuse past 50 (built, ADR-701), D9: phone parity. Basel typed this in the orchestrator chat on 2026-12-19; relayed to the builder.
- **Amendment (same message):** on the phone, rows do **not** show the «مسجّلة» (recorded) mark: the default, reviewed state is unmarked because a mark clutters the view; only unreviewed or missing items carry a tag. Applied to the portal rows too: they are bare (no per-row «أضافها Claude» chip; the group's title says where they came from). Copy approval pending.

## Problem and acceptance criteria
An MCP agent under a planted instruction must not put expenses in the books. AC: an agent's expense (add_expense to a profile, file_inbox_entry) waits in To review; it counts nowhere (Expenses, totals, Home's This month, reports, VAT, exports, Books check, accountant desk) until confirmed; only the person confirms it, from the portal or the phone, never through MCP; Delete removes it and its receipt; no expiry; a Home count shows how many wait.

## Solution
Server state `ExpenseApproval.TO_REVIEW` (one additive migration); a filter with no state leaves it out; a To review source lists the caller's own; Confirm through `POST /v1/review/confirm` (session only); Delete through `DELETE /v1/expenses/{id}` (receipts removed). Portal and phone render one group. Details: ADR-708.

## Reuse
To review's read model and confirm route (ADR-489, MUT-1489/1490), MUT-307's approval column and `COUNTED`, the expense drawer for edits, `InPlaceConfirm` for Delete, `HomeGroup` on Home.

## QA scenarios (release-QA, `qa/features/portal/review.yaml`)
1. `agent-expenses-confirm`: open To review with three expenses Claude added → group «Expenses from Claude · 3», bare rows; Confirm one → «1 expense confirmed», · 2; Confirm all → «2 expenses confirmed», group gone.
2. `agent-expenses-delete`: Delete asks «Delete this expense?»; nothing deleted until answered; then one DELETE and · 2.
3. `agent-expenses-home`: Home shows «Expenses from Claude» 3 (Expenses to review does not count them); Show all opens To review with the group on top.

## i18n
D8 copy, DRAFT: `docs/i18n/mut-2236-copy-review.md`.

## Cost and infra
One enum value; no new table, index, env or flag. A To review read reads at most 1000 waiting rows per person per profile (bounded by the 50-a-day cap).

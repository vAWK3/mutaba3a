# MUT-1402 remaining backlog: plan (epic-ops planner, 2026-12-17)

Planner: plan-mut-1402-rest (Opus). Basel picked "MUT-1402 remaining backlog" from /epic-builder on 2026-12-17.
Branch `plan/mut-1402-rest` (off origin/mac-main bba34ed7b). Folder `.claude/designs/mut-1402/vat-reconcile/`:
`plan.md` (this), `research.md`, `ux.md`, `wireframes.html` (ux-architect). Tickets carry the source of truth.

Out of this plan: MUT-1811 (VAT effect of supplier credit notes) waits on the pilot accountant, untouched.

## Terms (glossary, settles the housekeeper's three conflicts)

1. The VAT nudge lives on **Needs receipt** (en) / «ينقصها إيصال» / «חסרה קבלה» (`glossary.md` row needs-receipt).
   The ticket text's "No document" is not used: the glossary reserves **Without document / بلا مستند / ללא מסמך** for
   the income bucket nobody issues for (S7). "Without receipt" is the separate, person-marked bucket (MUT-1651) and is
   not counted by the nudge (the person already decided).
2. The VAT line is never on Home (memory feedback-no-totals-on-home; MUT-1796 scope-out). Expenses › Needs receipt and
   Books check only.
3. Phone credit-note labels reuse the portal's keys word for word: إشعار دائن in full (never «إشعار» alone), the
   portal's apply / keep labels, «رصيد دائن» wording as `hosted.*` ar.json has it after MUT-1809/1826. The phone builder
   copies the strings from mini-crm `src/hosted/i18n/{ar,en,he}.json` (credit keys) into the ARB files; no new wording.

## Build order and lanes

| # | Ticket | Repo | What | Build | Size | Status after this plan |
|---|---|---|---|---|---|---|
| 1 | MUT-1795 | mini-crm | VAT at risk: pure calculator, `GET /v1/expenses/vat-at-risk`, Books check R17, flag `VAT_AT_RISK_ENABLED` (dark) | opus (VAT/money correctness, FX) | M | **Planned** |
| 2 | MUT-1804 | mini-crm | Reconciliation engine: R13 revised, R18–R21, scoped run on filing, flag `BOOKS_RECONCILE_ENABLED` (dark) | opus (ledger correctness, matching) | L | **Planned** (constants pending Basel's D-answers, defaults built) |
| 3 | MUT-1812 | mini-crm (events) + flutter | Phone applies a supplier credit note: port of portal pick A | sonnet | M | **Planned** |
| 4 | MUT-1833 | mini-crm (events) + flutter | Keypad cheque block, queued with the expense, `cheque_recorded` on replay | opus (offline outbox, local DB migration) | M | **Planned** |
| 5 | MUT-2116 | flutter | To clear offline (photo, Cleared queue, Returned), own cheque → prefilled Log expense, iPad split, scan icon | sonnet | M | **Planned** |
| 6 | MUT-1796 | mini-crm | Portal VAT line on Needs receipt + Books check R17 row | sonnet | M | Backlog: waits Q1 pick |
| 7 | MUT-1797 | mini-crm (events) + flutter | Phone VAT line on Needs receipt (Out) with scan, email, share | sonnet | M | Backlog: waits Q1 pick |
| 8 | MUT-2117 | mini-crm | Reconciliation findings in Books check and on the To review item | sonnet | M | Backlog: waits Q2 pick + MUT-2091 pick |
| 9 | MUT-2118 | mini-crm (events) + flutter | Phone parity of #8 | sonnet | M | Backlog: waits #8 and MUT-2094 |

1, 2, 3, 4, 5 can start now and in parallel (1 and 2 both touch `server/src/books-check/types.ts` `RULES`/actions: 1
takes R17, 2 takes R18–R21; whoever merges second rebases; the ENGINE_VERSION bump is one line each, 7→8 then 8→9).

## Decisions taken by the planner (technical, RULES §3)

- **T1** VAT at risk counts the expenses on today's **Needs receipt** list (`store.expenses.needsReceiptIds`, the one
  rule body ADR-620 keeps) dated inside the profile's VAT period whose return is next due: the just-ended period from its end until its filing due day (`pack.vat.periods.dueDate`, the 15th for monthly/bimonthly), otherwise the current one (ux-architect's recommendation, matches "the return"). Not the "Without receipt" ones.
- **T2** Per expense: VAT recorded (`vatTreatment = STANDARD_RATED`, `vatMinor > 0`) → that VAT (`recordedMinor`).
  `vatTreatment` ZERO_RATED / EXEMPT / OUT_OF_SCOPE → excluded. No VAT recorded (all four columns null) and currency
  ILS → estimated at the pack's standard rate on that date, VAT inside the gross: `round(amount × r / (10000 + r))`
  with `computeVat` (`server/src/vat.ts`) (`estimatedMinor`). No VAT recorded and foreign currency → not estimated
  (a foreign supplier charges no Israeli VAT); counted in `unknownCount`.
- **T3** Foreign currency with VAT recorded → converted to ILS at the representative rate on the expense's date
  (`pack.currency.foreign.rateOn`, BOI), ADR-004: the response carries `fx: [{currency, rate, source:'BOI', publishedOn}]`.
  A missing rate for a date → that expense goes to `unknownCount`, never 0.
- **T4** States: `NOT_REGISTERED` (personal profile, dealer type EXEMPT or NONPROFIT), `NO_PERIOD` (effective period
  kind NONE), `RATE_MISSING` (no pack / the pack has no standard rate on a date that needs an estimate; count still
  returned, amounts null), `OK`.
- **T5** Books check **R17 VAT at risk**: one finding per profile and current VAT period, `subjectKey R17:p:<periodKey>`,
  refs.expenseIds = the counted ids, SUGGESTED, action `OPEN_NEEDS_RECEIPT` with `{from, to}`. Fingerprint = periodKey +
  sorted ids, so "Later" (dismiss) re-opens when an expense joins. Never on Home: Home's sources do not read R17.
- **T6** Both new server features ship dark: `VAT_AT_RISK_ENABLED`, `BOOKS_RECONCILE_ENABLED` (config.ts pattern
  `z.enum(['true','false']).default('false')`, Terraform var `*_enabled = false` in every tfvars, local mirrors
  production per MUT-1950). The portal/phone tickets turn them on with their release.
- **T7** MUT-1804 rule ids: R14–R16 are taken (written-off, Form 101, payslip). The brief's R14–R17 become
  **R18 statement row with no books record, R19 card/bank expense not on its statement, R20 method or account disagrees,
  R21 cheque cleared with no bank row**; R13 revised. ADR (next free number, 635 at time of writing) records it.
- **T8** MUT-1804 does not wait for MUT-1553 (bank feeds): the engine reads *confirmed* statement rows whatever made
  them. When feeds land (rows into To review, MUT-1557), confirmed feed rows reconcile through the same rules. MUT-1639
  payment accounts (Done) and MUT-1358/1369 statement rows (Done) are the inputs.
- **T9** Phone parity tickets copy the picked portal design into existing phone patterns (sheets, ListDetailSplit on
  iPad). MUT-1812 follows MUT-1809 pick A (Basel, 2026-12-12); MUT-1833 follows MUT-1624/1424's picked design. No new
  pick for them.

## Pending Basel (inbox)

Wireframes: https://claude.ai/artifact/XJLqADZcicAKsyniZobae3 (private; inbox ids mut-1796-1217082033, mut-1804-1217082033; decisions mut-1795-1217081405, mut-1804-1217081405).


- **Q1 pick** (wireframes, Q1): VAT-at-risk line, A/B/C. Unblocks MUT-1796, MUT-1797.
- **Q2 pick** (same page, Q2): reconciliation suggestion on a To review item, A/B/C. Unblocks the 1804 portal ticket MUT-2117.
- **D1 decision** (MUT-1795): estimate VAT on ILS expenses with no VAT recorded (recommended A: yes, show one figure,
  "might" hedges it) vs B: recorded VAT only. Server returns both parts either way; only the shown figure changes.
- **D2 decision** (MUT-1804 brief §11, five constants; recommended defaults built): (1) a cleared cheque matches one
  bank row only, no deposit-day sums; (2) card instalments: one expense per charge, as statements read today; (3) R21
  window: 30 days after `maturityOn` (issued) / 10 days after `handedOn` (received); (4) date tolerance ±3 days for
  bank, card purchases match the statement month or the next one; (5) dark until Basel reads one month of dry-run counts.

## Plans per ticket

Each ticket's "Plan (epic-ops planner)" comment holds the full plan; summaries:

### MUT-1795 (server, opus, M)
- `server/src/expenses/vat-at-risk.ts` (pure): `vatAtRisk({expenses, period, pack, rates})` → `{state, period,
  count, vatMinor, recordedMinor, estimatedMinor, unknownCount, fx[]}`. Uses `computeVat`, `isTaxInvoiceKind` not
  needed (T1 reads Needs receipt).
- Loader `vat-at-risk-load.ts`: org's VAT view (`store.vatPeriods.viewsOf`), `effectiveKind`, `currentPeriod`
  (as `/v1/expenses/vat-period`), `needsReceiptIds(org, {from, to})`, rows by id, FX via `pack.currency.foreign.rateOn`.
- Route `GET /v1/expenses/vat-at-risk` in `routes/needs-receipt.ts` (mounted before `/v1/expenses/{id}`), schema
  `VatAtRisk`, 404 `FEATURE_OFF` when the flag is off, same roles as needs-receipt (accountant reads).
- Books check: `rules/r17-vat-at-risk.ts`, snapshot gains `vatAtRisk` (computed by the loader, flag-gated),
  `RULES` + R17, `FindingAction` + `OPEN_NEEDS_RECEIPT`, `ENGINE_VERSION` +1.
- OpenAPI: `npm --prefix server run openapi:check` + regenerate `src/hosted/api/schema.d.ts`; API version bump.
- Tests (red first): pure calculator (happy, empty, exempt, personal, NONE period, foreign recorded, foreign unrecorded,
  missing FX rate, missing VAT rate, zero-rated excluded, Without receipt excluded, period boundaries bimonthly),
  route (flag off 404, roles), R17 rule (fingerprint re-opens when an id joins; no finding at count 0).
- Events: none server-side (portal/phone send `vat_at_risk_*` with their tickets). Docs: ADR, CHANGELOG, TEST_PLAN.

### MUT-1804 (server, opus, L)
- As brief `.claude/designs/statement-books-reconciliation.md` §3–§4 with T7 ids. Snapshot adds confirmed statement
  rows (per account, covered months), cheques, `paymentAccountId` on `SnapExpense`; matching via
  `expenses/similarity.ts`; R13 reads `cheques` (drop the stale comment). New actions `REVIEW_STATEMENT_ROW`,
  `REVIEW_EXPENSE_STATEMENT`, `REVIEW_CHEQUE`; R20 reuses `SET_FIELD` on `paidWith`/`paymentAccountId` through the
  existing PATCH rules (`payment-accounts/rules.ts assertAccountFits`).
- Entry point 1: `runBooksCheck` with a scoped snapshot (the filed item + candidates) called after a To review filing
  (receipts filing + expense approve paths), findings stored with the same keys; the To review read model
  (ADR-489) gains `findings: [{id, rule, action, actionArgs}]` per item (empty array when none). Flag-gated.
- Constants in `books-check/reconcile-config.ts` (D2 defaults) so Basel's answers are one-line changes.
- Tests: brief §2 AC1–AC11 as unit tests over fixtures (`__fixtures__/build.ts` grows `statementRows`, `cheques`), plus
  route tests for the To review read model. QA scenarios 1–10 are owned by the portal ticket (needs UI).
- Never log account numbers/tails (AC8): unit test on the finding payload and the logger.

### MUT-1812 (flutter + mini-crm events, sonnet, M)
- mini-crm branch first: `docs/analytics/events.json` adds `ios`,`android` emitters to `supplier_credit_suggested`,
  `supplier_credit_applied`, `credit_note_kept`, `supplier_credit_unapplied`, `supplier_credit_refused`; contract bump.
- Flutter: `lib/data/repositories/supplier_credits_repository.dart` (suggest, apply, keep, reverse; hand-written like
  `bills_repository.dart`), models, providers. To review: the credit-note sheet gains the portal-A "Apply to" block
  (suggestions, Other bill…, amount ≤ min(credit left, bill Left), primary Apply ₪X, secondary Keep as credit), partial
  stays in To review with "Credit left". Bill detail (`bills_screen.dart` `_BillTile` sheet and `_BillPane` on iPad):
  "Credit left ₪X · Apply" line and credit lines under payments with Remove (reverse). Online-only (offline: buttons
  disabled with the existing offline banner; no queue: applying money to a bill needs the server's check).
- Strings copied from the portal keys (Terms 3). Analytics fixture refreshed byte for byte from mini-crm.
- QA: `integration_test` flows `phone.review.credit-apply`, `phone.bills.credit-apply`, `phone.bills.credit-undo`.

### MUT-1833 (flutter + mini-crm events, opus, M): keypad cheque block, queued
- Items 1 and 6 of the ticket. `PaidHowRow` → Cheque grows `ChequeBlock` in capture `details_sheet.dart` and
  `receipt_review_sheet.dart`. Local DB: `MoneyEventRow` gains a nullable `chequeJson` column (drift schema version +1,
  migration test). `OutboxUploader` sends it as the expense create's `cheque` body (server already accepts it,
  `routes/expenses.ts attachExpenseCheque`), same idempotency key; a 409 CHEQUE_EXISTS on replay counts as success.
- Cheque photo taken in the keypad goes through `LibraryUploadQueue` and is linked after the expense exists.
- `cheque_recorded` fires once the server confirms, from the uploader (with `queued: true` when it was replayed);
  mini-crm events.json adds optional `queued` boolean first (contract bump).
- Tests: uploader replay (online, offline then online, 409 on replay), migration, widget test of the block in the keypad.

### MUT-2116: MUT-1833 rest (flutter, sonnet, M)
- Own cheque → "An expense" opens `showExpenseFormSheet` prefilled (amount, date, vendor, paidWith CHEQUE, the cheque
  attached on save), matching portal MUT-1827; the sheet gains `initialPaidWith` + `initialCheque`.
- To clear offline: photo kept in `LibraryUploadQueue` when the sheet closes offline; Cleared queued through a small
  `cheque_actions` outbox (same retry/backoff as `outbox_holds.dart`); Returned disabled while offline (real
  connectivity, not "list failed"; rename the flag).
- iPad: To clear in `ListDetailSplit` (list | cheque and its bill) like `bills_screen.dart`.
- Scan cheque: the existing `scan` icon from our generated set beside the label (fits "scan"); if the builder judges it
  doesn't fit, leave the slot and write "needs camera icon" in the handoff (no stand-ins).

### MUT-1796 / MUT-1797 / MUT-2117 / MUT-2118
Planned to the layer below the UI here; each waits for its pick. After the pick the ux-architect refines, the
moments-designer decides on stills/motion/haptics, and these move to Planned.

## After Basel's picks (2026-12-17 08:55): Q1 = A, Q2 = A, D1 = A, D2 = all defaults

- Refined A is in `ux.md` (§2 Q1, §3 Q2, §4 apple-design pass, §5 eight refinements sent back once as inbox
  decision mut-1796-1217084112, §6 copy deck, §7 events, §8 QA ids). Wireframes v2 at the same link.
- MUT-1795 gains the Later preference (`/v1/expenses/vat-at-risk/later`, `VATLINE:p:<periodKey>` in
  BooksCheckDismissal) and the "return next due" period rule; relayed to its builder.
- **Moments pass:** nothing for Claude Design (README in `state/claude-design/MUT-1402-vat-reconcile/`). Motion in
  code: portal `UI_SPRING` (`src/lib/motion/presets.ts`) for the figure morph and line height, 150 ms fades,
  `captureRowExit`; reuse `CountUp`'s morph from `components/reports/HeroFigures.tsx` with no count-up on first paint
  (`countOnMount={false}` or lift to `src/hosted/format/`); new keyframe `hp-field-fixed` (mint → transparent, 600 ms,
  ease-out; static mint under reduced motion). Phone `MMotion.settleSpring` / `settleDuration` (350 ms),
  `MotionAwareSize`, `MMotion.reduceMotionFade`; haptics: existing Attach `lightImpact` only (1797), `lightImpact` on
  a confirmed fix (2118, as `books_check/finding_sheet.dart`). Sound: none. ux.md §2's "150 ms" roll is superseded by
  these springs.
- Icons: portal `UploadIcon`, `EmailInIcon`, `ShareIcon`, `BooksCheckIcon` (line + tile mark), `StatementIcon`
  (R18–R21) and `ChequeIcon` (R13) only if the Books check row uses per-rule icons, `ReceiptIcon` for R17 likewise;
  phone `MScanIcon`, `MUploadIcon`, `MEmailInIcon`, `MShareIcon`, `MBooksCheckIcon`, `MStatementIcon`, `MChequeIcon`,
  `MReceiptIcon`.
- **Books check rows vs MUT-2091/2094:** new rule rows (R17 in 1796, R13/R18–R21 in 2117, phone in 1797/2118) use
  the Books check row that exists when they are built: MUT-2091's (portal) / MUT-2094's (phone) if merged, otherwise
  today's (`pages/check/BooksCheckParts.tsx` / `books_check/finding_sheet.dart`). 2091/2094 restyle every rule row,
  new ones included. So 2117 and 2118 no longer wait on those picks; only the order 1804 → 2117 → 2118 holds.

# MUT-2132 flow-map Q1 and Q2: technical plan (epic-ops planner, 2026-12-17)

Basel, 2026-12-17 ~20:50, on the flow map (`flow-map.md`): "Q1 yes, Q2 yes". MUT-2152 (merged 85b781ffc) left both rows out because each needs an issuing change (ADR-637 item 3). This plan adds them.

| Ticket | What | Build | Size | Depends on |
|---|---|---|---|---|
| MUT-2167 | Server: 305 for a receipt's amount, linked, no second income (Q1, main step) | opus | M | MUT-2152 (Done) |
| MUT-2168 | Server: 305 for a 300's open amount closes the 300, VAT once (Q2, other step) | opus | M | MUT-2167 (same files) |
| MUT-2169 | Portal: both steps open the issue drawer prefilled, `appliesToDocumentId` passed | sonnet | S | MUT-2167, 2168, 2142 |
| MUT-2170 | Phone: the same | sonnet | S | MUT-2167, 2168, 2169, 2156 |

All behind `DOCUMENT_FLOW` (feature `document_flow`, off until the accountant reviews the flow map). No new screen: MUT-2142/2156 (pick A) render whatever step the server sends. mini-crm before phone.

## Shared design (one ADR, planned ADR-642, renumber at merge)

"A tax invoice may document a receipt or close a transaction invoice; it posts no second income and VAT counts once."

1. **One link field, no migration for links.** Both rows reuse `appliesToDocumentId` → stored as `originalId` (today: credit-note original; 400/320 → the 300/305 they pay). A 305 may now carry it when the original is a RECEIPT (MUT-2167) or a PAYMENT_REQUEST (MUT-2168). Every reader of `originalId` that assumes "credit-note original" (uniform-file `base` lookup in `journal.ts:171`, `export.ts:459`; `needs((CREDIT_NOTE)===!!originalId)` at `routes/issuing.ts:1156`) is guarded by the pair (doc type, original type).
2. **No second income.**
   - Q1: `fromEntryMode` returns `'link'` for (305, Received of the receipt): the 305 links `paymentId` to the receipt's Received(s) and posts nothing (`plan` empty when linked).
   - Q2: the 305 bills the 300's Owed for the open amount through the existing share link (`shareReceivableId` + amount); `ledgerPlan` TAX_INVOICE with `appliesToDocumentId` of a 300 posts no Owed, mirroring the TAX_INVOICE_RECEIPT-applies-to-300 branch.
3. **VAT once.**
   - Q1: the receipt (400, `vatBearing: false`) never adds VAT; the 305 does, on its own date (`summaries/output-vat.ts` `hasNoOwed` extended: a 305 linked to a receipt counts once; the receipt's Received doesn't make it skip). *Accountant to confirm the period; default the 305's date.*
   - Q2: `outputVatRowsOf` treats the 305 as the tax event for its amount (`billsOwed`); receipts after it add nothing (ADR-624); an earlier 320 against the 300 keeps its own VAT for its own part.
4. **Settlement.** Q2 adds TAX_INVOICE to `referringToRequest()` (issuing/payment-request.ts:35), counts its gross in `paymentRequestFacts`/`settlementOf` (issuing/settlement.ts:23) and mirrors it in the Postgres view `issued_document_states` (migration: view only). Q1: a receipt documented by a live 305 is no longer "without tax document"; a full credit of the 305 brings the step back.
5. **Cancel.** `blocksCancel` covers a receipt or 300 with a live 305 referring to it.
6. **Flow map (pack 1.6.0).** `NextStepRule.when` gains `WITHOUT_TAX_DOCUMENT` (receipt, registered only, main). The 300 row is `when: OPEN`, other step. `nextStepsOf`'s `openMinorOf` gets a receipt branch (= receipt total when undocumented). Chain relations `DOCUMENTS_RECEIPT` (Q1) and `INVOICES_REQUEST` (Q2) added to `CHAIN_RELATIONS` and OpenAPI; `document-flow-load.ts` walks them. Pack contract: exempt dealers never get either row.
7. **Uniform file.** The 305 is a normal 305 (C100/D110). `journal.ts` `case 'TAX_INVOICE'` posts income once for a 305 that documents a receipt (no Owed to settle) or bills a 300 share. The 300 stays out of statutory files.
8. **Allocation number.** Unchanged (`needsAllocation` already covers any 305 over the threshold).
9. **Analytics.** `document_issued.applies_to_type` (`receipt`, `transaction_invoice`), one contract minor bump; `document_next_step_taken` unchanged.

## Files (server)
- `routes/issuing.ts` `composeFrom` (~1157-1171) gates; schemas.ts `IssueRequest` text; OpenAPI.
- `issuing/ledger-plan.ts` `ledgerPlan`, `postsNewOwed`, `fromEntryMode`, `fromEntryRefusal`.
- Store issue path: `repositories/prisma.ts` `issueTx` (~10555), `lockFromEntryTx` (~10385), original-type set (~10583); memory twin (`memory.ts` ~3397-3624).
- `issuing/payment-request.ts`, `issuing/settlement.ts`, migration for `issued_document_states`.
- `summaries/output-vat.ts`, `vat-load.ts`.
- `jurisdictions/il/uniform-file/journal.ts`, `export.ts`.
- `jurisdictions/pack.ts` (`when`), `jurisdictions/il/dealers.ts` (`REGISTERED_NEXT_STEPS`), `issuing/document-flow.ts`, `issuing/document-flow-load.ts`, `jurisdictions/__tests__/pack-contract.ts`, `fixtures/il.ts`.

## Tests (TDD, both stores)
- Receipt → 305: no new Owed/Received; Income totals equal before/after; one VAT row at the 305's date; second 305 refused; cancel receipt refused while the 305 lives; full credit brings the step back; exempt refused; flag off refused.
- 300 → 305 full; 300 → 320 part → 305 rest → 400s: VAT rows sum to the 300's gross once; 320 after the 305 refused (`REQUEST_SETTLED`); credit reopens; `test:db` for the view.
- `document-flow.test.ts`: one case per new row; chain relations.
- Uniform-file journal: one income line per 305.

## Sprint mode (Basel 2026-12-17)
Builders run targeted checks (server typecheck, lint, openapi:check, the affected test files, `test:db` for MUT-2168's view), merge their own ticket (mini-crm before phone), and write the QA specs without running them. One QA pass before release.

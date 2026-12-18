# MUT-2132 plan: tickets and technical plans (epic-ops planner, 2026-12-17)

Read with `shape.md`, `flow-map.md`, `code-survey-portal.md`, `code-survey-phone.md`, `research.md`, `ux.md` and `wireframes.html` (after Basel's pick).

## Build order
```
W  Words (mini-crm)  ─┐                       Wf Words (phone)
S1 Server: suggested type ──► P1 Portal issue first (MUT-2141) ──┐
                         └──► F1 Phone issue first              │ (waits for the pick)
S2 Server: flow map, next steps, chain ──► P2 Portal next step (MUT-2142)
                                      └──► F2 Phone next step
```
- W, Wf, S1, S2 start now (no UI layout in them). P1, P2, F1, F2 wait for Basel's wireframe pick (MUT-2140) and, where the moments pass orders one, their Claude Design asset.
- Mini-crm branches merge before their phone branch (analytics contract and API fields come from mini-crm).
- Flags: `ISSUE_FIRST` (S1, P1, F1; feature `issue_first`), `DOCUMENT_FLOW` (S2, P2, F2; feature `document_flow`, ON only after the accountant reviews `flow-map.md`).

## Overlaps (settled here, RULES §3)
- **MUT-2131 / MUT-2145 (portal business Home):** this epic gives Home its Issue action and the suggestion (P1's `useIssueStart` hook); MUT-2145 places it. No Home layout here.
- **MUT-1956 (customer step for a customer-less income):** unchanged; its wireframes are Basel's separate pick. P1/F1 keep today's customer step and the MUT-1957 result card. When MUT-1956 lands, the suggestion re-runs after the customer is chosen (the hook takes `customerId`).
- **MUT-2103 (portal `issue_document_started`):** S1 does the contract bump (portal emitter, new `from` values); P1 fires it. MUT-2103 is closed by P1 (link "is part of").
- **MUT-2025 (document-backed states, glossary):** we use its words; Issue from quote settles its Question 2 (W).
- **MUT-1975 (quotes, `QUOTES` flag):** quote steps appear only while quotes are on.
- **MUT-2143 (delivery notes):** adds rows to the flow map later; no redesign.

## ADR
ADR-637 (next free number at merge; renumber if taken): "A document's next step and its chain are derived on the server from the jurisdiction pack's flow map; the issue form's type is suggested from the client's preference, then the last opening document to the client, then the business's, then the pack default (MUT-2132)". Written by S2 (S1 adds the suggestion part if it merges first).

---

## W = MUT-2153: Words: Issue from quote, and the transaction invoice name, everywhere on the portal and server
**Repo** mini-crm. **Surface** portal, server PDFs/mail strings. **Size** S. **Build** sonnet.
- Glossary: answer Question 2 (Basel 2026-12-17: "Issue from quote", "process should be clear"); rows `issue-from-quote` (Issue from quote / إصدار من عرض السعر / הפקה מהצעת המחיר), `partly-issued` (Partly issued / صدر جزئيًا / הופקה חלקית), `issued` state for a quote (Issued / صدر / הופקה); `issued-from-quote` row loses the Question 2 note; lint bans Convert / تحويل / המרה on quote keys.
- Portal strings: every `quote` Convert / Converted / Partly converted key in `src/hosted/i18n` (ar, en, he) → the rows above. Wire values (`CONVERTED`, `convert-start`, event `issued_document_action{action: convert}`) stay: they are not shown.
- Sweep for חשבון עסקה / حساب صفقة in shipped strings and docs (glossary S1); replace with חשבונית עסקה / فاتورة صفقة.
- Arabic through `arabic-copy-pass`; English `/slopmonster`; copy is approved by Basel's decision (wording only).
**AC** 1) `npm run i18n:glossary` passes with the new rows and the ban; 2) no Convert/تحويل/המרה on a quote string in ar/en/he; 3) no חשבון עסקה / حساب صفقة left in `src/`, `server/src/`, `docs/i18n`; 4) the quote page, list filter and issue drawer read Issue from quote / Partly issued / Issued.
**QA** re-record `portal.issuing.quote-convert-*` features in `qa/features/portal/issuing.yaml` (titles and steps say Issue from quote).
**Plan** grep keys `hosted.*quote*convert*`, `QuoteBlock.tsx`, `issuedActions.ts` labels; update `glossary.md` + regenerate `glossary.json` with the repo's generator (`.claude/designs/mut-2025/glossary-gen`); vocabulary test updates; CHANGELOG. No API change.

## Wf = MUT-2154: Words on the phone
**Repo** mutaba3a-flutter. **Surface** phone. **Size** M. **Build** sonnet.
- ARB keys for quote convert → Issue from quote / Partly issued / Issued (ar, en, he), `quote_convert_sheet.dart`, `quote_convert_card.dart`, `quote_conversions.dart`, `issued_status.dart` labels; חשבון עסקה sweep.
**AC** 1) no Convert/تحويل/המרה on a quote string; 2) the same words as the portal for the same state; 3) `flutter analyze` clean, affected widget tests pass.
**QA** re-record `qa/features/ios/convert.yaml` and the quote features in `issuing.yaml`.
**Depends on** W (glossary rows).

---

## S1 = MUT-2151: Server: the suggested document type for a client
**Repo** mini-crm (server). **Size** M. **Build** sonnet. **Flag** `ISSUE_FIRST` (env, default false) → `issue_first` in `/v1/me` features.
**Goal** one server answer for "which type does the issue form open on", so portal and phone agree.

**AC**
1. `GET /v1/issuing/type-suggestion?customerId=<id?>` answers `{ docType, source }`, `source ∈ PREFERENCE | LAST_TO_CLIENT | LAST_BY_BUSINESS | DEFAULT`.
2. Order: the client's documents preference (TAX_INVOICE_FIRST → TAX_INVOICE; PAYMENT_REQUEST_FIRST → PAYMENT_REQUEST; ON_PAYMENT → TAX_INVOICE_RECEIPT; NO_DOCUMENT → skip to the next source); then the last **opening** document issued to that client; then the last opening document this business issued; then the pack's `defaultType`.
3. Opening = not a CREDIT_NOTE, not a document with `originalId` (receipt/320 against an invoice), not issued from a quote (has a `QuoteConversion`), not cancelled. QUOTE counts only while `quotes` is on.
4. Never a type the business may not issue: an exempt dealer's TAX_INVOICE_FIRST maps to PAYMENT_REQUEST, ON_PAYMENT to RECEIPT; anything outside `dealer.issues` falls through to the next source.
5. No `customerId` → business, then default. An unknown or other-profile customer → 404 as other customer routes.
6. Read-only, `issuing:read` scope, accountant read under grant, Malafat firms as `/due-suggestion`. Cacheable `private, max-age=30`.
7. Analytics contract (events.json minor bump): `issue_document_started` gains emitter `portal` and `from` values for the portal places (income_header, client_page, owed_row, received_row, to_issue, corner, home, document_page) and a `suggested_source`; `document_issued` gains `type_source` (preference | last_to_client | last_by_business | default | preset) and `type_kept` (bool). Never amounts, names or ids.
8. OpenAPI regenerated; `openapi:check` passes.
**QA** API-only: covered by route tests; the user-visible flows are in P1/F1.
**Plan**
- `server/src/issuing/type-suggestion.ts` (pure, like `due-suggestion.ts`): `suggestType({ preference, customerRows, businessRows, rule, quotesOn }) → { docType, source }`, `preferenceType(pref, rule)`.
- Store: `store.issuing.openingTypeHistory(orgId, customerId | null, limit = 20)` → `{ docType }[]` newest first, prisma (`issuedDocument.findMany` where organizationId, not CREDIT_NOTE, `originalId: null`, no `QuoteConversion` as document (left join / `NOT EXISTS`), no cancellation; index on `(organizationId, customerId, issuedAt)` — check existing indexes first, add a migration only if `EXPLAIN` shows a seq scan) and the memory twin (`repositories/memory.ts`).
- Route in `routes/issuing.ts` beside `/due-suggestion`; schemas `TypeSuggestionQuerySchema`, `TypeSuggestionSchema` in `schemas.ts`.
- Feature flag: `config.ts` `ISSUE_FIRST`, `features.ts`, `me.ts` buildMe arg (pattern of `businessHome`). The route answers regardless of the flag (read-only, harmless); clients use it only when `issue_first` is on.
- Tests (TDD): `issuing/__tests__/type-suggestion.test.ts` (each source, NO_DOCUMENT falls through, exempt mapping, quotes off, opening rules); route test (404 other profile, accountant read, no customer); contract tests for events.
- Docs: CHANGELOG, SYSTEM_OVERVIEW issuing section, `docs/analytics/events.json` changelog, glossary unchanged.

## S2 = MUT-2152: Server: the flow map, each document's next steps and its chain
**Repo** mini-crm (server). **Size** M. **Build** **opus**: legal correctness of document chains (money and tax documents), a new pack contract both clients read. **Flag** `DOCUMENT_FLOW` → `document_flow`; ON only after the accountant reviews `flow-map.md`.

**AC**
1. The Israel pack carries `DealerRule.nextSteps` = `flow-map.md`; the pack contract test refuses an exempt dealer step to TAX_INVOICE / TAX_INVOICE_RECEIPT / CREDIT_NOTE and any step to a type outside `issues`.
2. `GET /v1/issued-documents/{id}` (and the list items under `?include=flow`, off by default) carries, while `document_flow` is on: `nextSteps: { main: Step | null, others: Step[] }` and `chain: ChainItem[]`. Off: both absent.
3. `Step = { action: ISSUE | RECORD_PAYMENT | ISSUE_FROM_QUOTE, docType, appliesToDocumentId?, quoteId?, fromEntry?: { received: id }, amountMinor, currency }` — enough for each client to open its issue form prefilled (client, lines or share line, open amount) without deciding anything.
4. Next steps follow the table: a document with nothing left to do has `main: null, others: []`; part payment → the amount still to collect; partly issued quote → the remainder; a payment recorded elsewhere without a document → main = ISSUE `fromEntry` that payment (from `documentsDue`, so it never disagrees with To issue); an exempt dealer never gets a tax document step; quote steps only while `quotes` is on; the preferred quote target first (client preference).
5. `ChainItem = { id, docType, number, issuedAt, state (OPEN | PARTLY_COLLECTED | COLLECTED | CANCELLED | CREDITED | PARTLY_ISSUED | ISSUED | EXPIRED), relation: ROOT | ISSUED_FROM_QUOTE | PAYS | CREDITS | SETTLES_REQUEST, current: bool }`, all documents linked through `originalId`, payment-request links and `QuoteConversion`, from the root in issue order, at most 50; cancelled and credited documents appear with their state.
6. `/v1/issuing/rules` exposes `dealerTypes[].nextSteps` (display only; the server still refuses what the pack refuses).
7. Analytics contract: `document_next_step_taken {from_type, to_type, action, main: bool, surface}`, `document_chain_opened {from_type, surface}`. No amounts or ids.
8. OpenAPI regenerated; ADR-637 written; `flow-map.md` linked from MUT-1325.
**QA** API-only here; flows in P2/F2.
**Plan**
- `server/src/jurisdictions/pack.ts`: `NextStepRule { from: IssuedDocType, when: 'OPEN' | 'RECEIPT_WITHOUT_TAX_DOC' | …, to: IssuedDocType, action, main?: 'BY_PREFERENCE' | true }`; `DealerRule.nextSteps: readonly NextStepRule[]`; contract checks in `__tests__/pack-contract.ts`; IL table in `il/dealers.ts` (registered vs exempt), fixtures updated.
- `server/src/issuing/document-flow.ts` (pure): `nextStepsOf({ doc, facts (outstanding, quote facts, cancellation, credits), rule, preference, dueForDoc, quotesOn }) → { main, others }`; `chainOf(graph, docId)` ordering and relations. Reuse `quoteFacts`, `proposalOf` (quote.ts), outstanding from `deriveStates`, `documentsDue` items filtered by `appliesToDocumentId`.
- Store: `store.issuing.linkGraph(orgId, docId)` → nodes and edges from `originalId`, payment-request `linked`, `QuoteConversion`; prisma (two bounded queries walking up to the root then down; max depth 4) and memory twin. No migration (links exist).
- Route: extend the `/{id}` handler and schema; list `?include=flow` batched per page.
- Tests (TDD): `issuing/__tests__/document-flow.test.ts` one case per flow-map row, exempt, part payment, partly issued quote, paid elsewhere, cancelled/credited in chain; pack contract; route tests (flag off → fields absent; accountant read).
- Docs: ADR-637, CHANGELOG, SYSTEM_OVERVIEW, PATTERNS (flow map in the pack), TEST_PLAN.

---

## P1 = MUT-2141: Portal: Issue document leads wherever income is added, on the suggested type
**Repo** mini-crm (portal). **Size** M. **Build** sonnet. **Flag** `issue_first`. **Depends on** S1, W, Basel's pick (MUT-2140). Closes MUT-2103.
**AC**
1. On a business profile that issues here and a role that may issue, Issue document is the primary action and recording without a document secondary, in: Income header, client page header, ✦ corner (already first), Owed rows' next step, To issue. Personal profiles, issues-elsewhere businesses and staff without issuing see today's actions.
2. The drawer opens on `GET /v1/issuing/type-suggestion` for the chosen client (re-asked when the client changes, before the person touches the type); a preset `docType` (a next step, a due item) wins and reports `preset`.
3. The suggested type is visibly selected and can be changed before issuing; the allowed types come from `/v1/issuing/rules` (`issues`, `defaultType`), not the hard-coded `TYPES` (fixes the Owed row's hard-coded TAX_INVOICE for exempt dealers).
4. Issuing creates the income and its document in one request (existing), and a retry never issues twice (existing Idempotency-Key; test kept).
5. Record without a document still works and the income waits in To issue.
6. `issue_document_started` fires once per drawer opening with `surface: portal`, `from`, `suggested_source`; `document_issued` carries `type_source` and `type_kept`.
7. ar, en, he; RTL; light/dark; 375 px; per the chosen wireframe and DESIGN.md; copy from `ux.md`'s deck.
**QA** `qa/features/portal/issuing.yaml`: `issue-first.income-header` (Income › Issue document → returning client with transaction-invoice history → type preselected → issue → one To collect row with its document), `issue-first.preference-wins`, `issue-first.exempt` (exempt dealer, Owed row offers a transaction invoice), `issue-first.record-without-document` (secondary action → To issue), `issue-first.personal-unchanged`. Spec `qa/specs/portal/issue-first.spec.ts` tagged `@portal.issuing.issue-first.*`.
**Plan** hook `src/hosted/data/issuingQueries.ts` `useTypeSuggestion(customerId)`; `IssueDocumentDrawer.tsx` L134/L193/L628 read rules + suggestion (track `typeTouched`); `IncomePage.tsx` L60-85 swap primary; `ClientDetailPage.tsx` header; `ReceivablesList.tsx:150` docType from suggestion; `useIssueStart()` exported for MUT-2145; analytics in `IssueEvents`; component tests + local-mode integration test.

## F1 = MUT-2155: Phone: Issue document leads wherever income is added, on the suggested type
**Repo** mutaba3a-flutter. **Size** M. **Build** sonnet. **Flag** `issue_first`. **Depends on** S1, Wf, P1 merged (contract), Basel's pick.
**AC** as P1 for the phone places: customer page (`customer_actions_bar.dart`: Issue first), Record sheet on Home (Issue before Scan per the pick), capture keypad pill, Income page (already first), More (already first); `IssueDraftController.open()` asks the suggestion when no preset type and on `_pick` of a client until the type is touched; same type as the portal for the same client (parity test against a fixture); events as P1 with `surface: ios|android`. iPad: same as phone layout rules.
**QA** `qa/features/ios/issuing.yaml` `issue-first.customer-page`, `issue-first.preference-wins`, `issue-first.exempt`; `record.yaml` `entries-by-page` re-recorded.
**Plan** `invoicing_providers.dart:493-520` + new `typeSuggestionProvider(customerId)`; `issue_cards.dart:_pick`; `customer_actions_bar.dart:37-41`; `record_entries.dart:36-40`; analytics contract sync (sha fixture).

## P2 = MUT-2142: Portal: every document offers its next legal step and shows its linked documents
**Repo** mini-crm (portal). **Size** M. **Build** sonnet. **Flag** `document_flow`. **Depends on** S2, W, Basel's pick.
**AC**
1. The document page shows `nextSteps.main` as the main action and `others` behind it, per the chosen wireframe; nothing when both are empty.
2. Each step opens the issue drawer (or Record payment) prefilled from the Step (client, lines or share line, open amount, `appliesToDocumentId`/`fromQuote`/`fromEntry`).
3. Linked documents show in order, current one marked, each opening its own page; cancelled and credited ones show their state.
4. An exempt dealer never sees a tax document step (server-driven; test with an exempt fixture).
5. After a payment recorded elsewhere, the page shows the document that payment is due.
6. `document_next_step_taken` and `document_chain_opened` fire.
7. ar, en, he; RTL; light/dark; 375 px.
**QA** `qa/features/portal/document-flow.yaml`: `quote-to-transaction-invoice-to-receipt` (quote → Issue from quote → transaction invoice → Record payment → tax invoice/receipt; chain shows three), `tax-invoice-part-payment` (receipt for part, remainder offered), `paid-nothing-left`, `exempt-chain`. Spec `qa/specs/portal/document-flow.spec.ts`.
**Plan** `pages/views/IssuedDocuments.tsx` new-layout block; `issuedActions.ts` `mainActionOf` reads `nextSteps` when present (send stays first while unsent); new `views/issued/LinkedDocuments.tsx`, `NextStep.tsx` (register in COMPONENT_REGISTRY); Step → `IssueStart` mapper `issued/stepStart.ts` with tests.

## F2 = MUT-2156: Phone: every document offers its next legal step and shows its linked documents
**Repo** mutaba3a-flutter. **Size** M. **Build** sonnet. **Flag** `document_flow`. **Depends on** S2, Wf, P2 merged, Basel's pick.
**AC** as P2 on `issued_document_screen.dart` layout B; replaces the local `_paymentStart`/`_creditStart` decisions with the server's Step; same steps as the portal for the same document (parity fixture); `IssuedDocument` model gains `nextSteps`, `chain` (additive; old server → old behaviour).
**QA** `qa/features/ios/document-flow.yaml` mirroring P2's four features.
**Plan** model + parser in `issued_document.dart`; `issued_status.dart` `mainActionOf` reads the Step; new `linked_documents_group.dart` (generalises `quote_conversions.dart`); Step → `IssueStart` mapper with unit tests.

---

## After the pick (2026-12-17, epic-ops planner)

Basel picked **A** (inbox mut-2140-1217181854, 19:30). The pick also approved Next step / الخطوة التالية / השלב הבא, Linked documents / مستندات مرتبطة / מסמכים קשורים, and four defaults: a tapped type stays when the customer changes; "why suggested" is an icon only; phone customer page = Issue document, Record payment, New Owed in the menu; personal profiles keep money first.

- Refinement: `ux-refined.md` (wins over `ux.md`; §6 holds each UI ticket's acceptance deltas, §5 the MUT-2085 contract). Changes vs the pick (C1-C8 in §4) only remove steps held for the accountant or follow earlier picks; none goes back to Basel.
- Moments: brief folder `~/Work/tools/epic-ops/state/claude-design/MUT-2132-issue-first/` (icons quote, transaction-invoice, issue-document, suggested; no motion). A ticket builds everything else and leaves a missing icon's slot out ("needs <name> icon").
- Since the first plan: MUT-2151 suggestion order has five sources (… → the profile's default documents preference `PROFILE_PREFERENCE` → pack default); the why-icon shows for the first three only. Analytics: `buyer_step` (never `customer_step`), `issue_type_changed`, `record_without_document_tapped`, no `surface` property (the emitter is the surface). MUT-2152 leaves out two flow-map rows (tax invoice after a 300; tax invoice after a registered business's receipt) until the accountant answers Q1/Q2; the clients hold no step logic and render what the server sends.
- **Contract clash (technical):** MUT-2151 and MUT-2152 both bump `docs/analytics/events.json` to 2.181.0. The one merged second moves to 2.182.0 and the phone's sha fixture is re-synced in F1/F2.
- **MUT-2085 (Home Add lane) relies on** `useIssueStart()` from `src/hosted/data/issuingQueries.ts` → `{canIssue, loading, start({from, customerId?, docType?}), recordWithoutDocument({from, customerId?})}`, `from: 'home'`, the keys `hosted.issueFirst.issueDocument` / `recordWithoutDocument`, and the shared `issue-document` icon. MUT-2141 keeps it stable; any change is told to the MUT-2085 planner first.

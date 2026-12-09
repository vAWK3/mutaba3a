# MUT-1580 + MUT-1578 The business's details: the plan

Planner: epic-ops, 2026-12-09 (session mini-crm-83). Source of truth: the tickets (descriptions + "Plan (epic-ops planner)" comments).

## Files here

- `shape.md`: Basel's decision, problem, jobs, events, scope, risks, product questions.
- `research.md`: Morning, Stripe, QuickBooks, Zoho, Xero, Qoyod, Wave, Wrapp (iCount, EZcount, Rivhit, Invoice4U, Sumit, FreshBooks, Daftra, Wafeq not reachable: gap).
- `ux.md`: IA, journey, flows, state inventory, copy deck (drafts), decisions, where each field lives, template cleanup, QA scenarios, questions.
- `wireframes.html`: A/B/C, portal + phone, ar/en/he, light/dark. Published: https://claude.ai/artifact/UfJaXpCNwKBc1ps2FgXXyZ

## Tickets and build order

| Order | Key | What | Repo | Size | Build | Waits for |
|---|---|---|---|---|---|---|
| 1 | MUT-1606 | Server: transfer details on BANK payment accounts, `customersPayByTransfer`, shared IL bank table + validators (`src/lib/banking`), flag | mini-crm | M | opus | nothing (Basel's security call queued; built with A) |
| 2 | MUT-1607 | Server: issue with `transfer`, `IssuedDocument.dueDate`, PDF prints transfer block + due date, due suggestion | mini-crm | M | sonnet | MUT-1606, MUT-1605 (same PDF files) |
| 3 | MUT-1578 | Portal: (i) on issues-elsewhere, transfer step at sign-up and profile create, Payments group in Business details, events | mini-crm | M | sonnet | MUT-1606, Basel's pick |
| 4 | MUT-1580 | Portal: transfer line + due suggestion in the issue drawer; Style and defaults drops payment terms and bank | mini-crm | M | sonnet | MUT-1607, MUT-1578, MUT-1581 (same file), pick |
| 5 | MUT-1608 | Phone: setup side (twin of MUT-1578) | mutaba3a-flutter | M | sonnet | MUT-1606, MUT-1578 (events.json), pick |
| 6 | MUT-1609 | Phone: invoice side (twin of MUT-1580) | mutaba3a-flutter | M | sonnet | MUT-1607, MUT-1580, MUT-1608, pick |

Flag: `BUSINESS_DETAILS` (Terraform `business_details`, default false). The (i) and the label change ship unflagged. The due date on the PDF ships unflagged (a document fact).

## Decided (technical, planner)

- Reuse `PaymentAccount` (MUT-1472) BANK rows for transfer details; no separate bank-details model. One `onDocuments` account per profile.
- Full account details only on BANK rows; owners/co-owners write; never logged; new ADR overrides MUT-1472 AC3 for this case (number at merge, ≥ ADR-488).
- `Organization.customersPayByTransfer` tri-state; `null` = Later/not asked.
- Snapshot `issuer.transfer` on the document; legacy `bankDetails` text never printed, only a parse-prefill source.
- Due date per document; `IssuedDocument.dueDate` stored; suggestion customer → profile → legacy terms → none.
- Old phone builds: omitted `transfer` → the printed account (when the answer is yes); `PUT /v1/issuer/defaults` keeps accepting the old fields.
- Reusable components: `InfoToggleHint`, `TransferDetailsFields`, `TransferLine` (portal), same widgets on the phone.
- Events: `issues_elsewhere_info_opened`, `business_details_answered`, `payment_account_print_mark_moved`, `issue_document_transfer`, `due_changed` property.

## Fit with other plans

- MUT-1584: Basel picked layout B (document first, bottom action bar). No conflict: our ask lives in `IssueDocumentDrawer`, which MUT-1584 leaves untouched (its Jira comment 16617). Under B the PDF is the page, so the printed transfer block and due date show there with no extra fact on the issued page. Its "Issue a similar document" should pass `transfer` + `dueDays` into the drawer's `start` (noted on MUT-1584).
- MUT-1581: untouched; MUT-1580 builds after it (same file).
- MUT-1605: MUT-1607 builds after it (same PDF renderer).
- MUT-1577 can reuse `InfoToggleHint`.

## Open for Basel (Epic Inbox)

- Layout A/B/C (recommended A): `mut-1580-1209193336`.
- Store the full account number of the printed account (security, recommended A = yes): `mut-1580-1209192606`.
- Seven rules Q3–Q9 (recommended: take all): `mut-1578-1209193336`.
- After the pick: ux-architect refinement + apple-design pass, then the moments pass.

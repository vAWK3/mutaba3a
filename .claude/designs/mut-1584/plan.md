# MUT-1584 Issued document: one place for its actions and state — the plan

Planner: epic-ops, 2026-12-09. Source of truth: the tickets (epic Shape, descriptions, "Plan (epic-ops planner)" comments; for MUT-1589/1590/1592 the comments marked "B, supersedes").

## Files here

- `research.md`: how Stripe, QuickBooks, Zoho, FreshBooks, morning, Daftra and Qoyod show an issued invoice's state and actions (iCount, EZcount, Rivhit, Invoice4U not reachable: gap).
- `ux.md`: IA, journey, flows, state inventory, main-button rule, copy deck; §11–§14 the refined B and the /apple-design pass.
- `wireframes.html`: B refined (A and C kept greyed as history; the three-way version is commit aa127b2ae). Published: https://claude.ai/artifact/BNUWdbbruRwJcEPz5vb6aC

## Basel decided (2026-12-09 19:35)

- Layout **B**: document first, the PDF is the page, a bottom action bar.
- Phone share reads "Shared · date"; "Sent" only for what MTB3A emailed.
- Main button when nothing is owed and Send isn't available: Download (portal) / Share (phone). "Record payment". "Paid" everywhere. "Unpaid" replaces "Open". "Download" (not "Download the original"). "Not sent" only while MTB3A can send.
- Six refinements to B after the design pass are in his inbox once (mut-1584-1209195408); builds follow the refined B unless he undoes one.

## Tickets and build order

| Order | Key | What | Repo | Size | Build | Waits for |
|---|---|---|---|---|---|---|
| 1 | MUT-1605 | Server: document state (settlement, outstanding, overdue, delivery) + PRINT copies | mini-crm | M | sonnet | nothing |
| 1 | MUT-1610 | Portal: PDF pages drawn on the page (pdf.js, lazy chunk) | mini-crm | M | sonnet | nothing |
| 2 | MUT-1589 | Portal: document-first page, rail with status line and facts (Delivery row), `DOCUMENT_ACTIONS` switch | mini-crm | M | sonnet | MUT-1605, MUT-1610 |
| 3 | MUT-1590 | Portal: bottom bar, main button, Actions menu, Print, `issued_document_action` | mini-crm | M | sonnet | MUT-1589 |
| 4 | MUT-1591 | Portal: Record payment via RecordPaymentDrawer | mini-crm | S | sonnet | MUT-1590 |
| 5 | MUT-1592 | Phone: strip, facts, inline pdfrx pages, bottom bar | mutaba3a-flutter | L | sonnet | MUT-1605, MUT-1590 (events.json) |
| — | MUT-1411 / MUT-1435 / MUT-1439 | Send by email (portal / server / phone) | | | | planned elsewhere; fill the Send slot behind `DOCUMENT_SEND` |

## Decided (technical, planner)

- One state derivation on the server (`stateOf`, `deliveryOf`) for the document and the list; MUT-1585 reuses it.
- The inline PDF is the uncounted view copy (GET …/pdf, marked העתק): opening the page never counts a copy. Download and Print are counted copies.
- Record payment opens the existing RecordPaymentDrawer (settle-and-issue, ADR-280); no second payment path.
- One analytics event `issued_document_action { action, doc_type, state, surface, main }`.
- Amounts in the document's own currency (ADR-004).
- Issue flow untouched: `IssueDocumentDrawer` is only reused for similar document and credit note (MUT-1578/1580 plan inside it).

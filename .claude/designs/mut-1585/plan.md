# MUT-1585 Documents list: preview, status and bulk actions — the plan

Planner: epic-ops, 2026-12-10. Source of truth: the tickets (epic Shape; each child's description and its "Plan (epic-ops planner)" comment; later comments correct earlier ones).

## Files here
- `research.md`: competitors' document lists and bulk actions (iCount, morning, SUMIT, Stripe, QuickBooks, Zoho, FreshBooks, Xero, Daftra, Gmail) plus our own precedents; usage (none yet).
- `shape.md`: the Shape as first written (the epic holds the current one).
- `code-survey.md`: what exists in code on both repos (the list is Income › Documents, not `/documents`).
- `ux.md`: IA, journey, flows F1–F9, state inventory, copy deck, decisions, alternatives, product questions.
- `wireframes.html`: three alternatives, portal + phone, ar/he/en, light/dark. Published: https://claude.ai/artifact/Bocxf8jJJTpu6SnesTMNVz

## Waiting on Basel
- **Pick** A / B / C (inbox `mut-1585-1210195154`). Recommended A: a panel over the list on desktop, a sheet on the phone.
- **Product rules** (inbox `mut-1585-1210195154-2`), recommended:
  - Not sent is a toggle on any chip.
  - Bulk send skips customers with no email, no consent, or a cancelled document, and sends already-sent documents again.
  - Caps: 50 per send, 200 per zip.
  - File names: "{type} {number}.pdf".
  - Month filter in v1.
  - One email per document.
- After the pick: the UX architect refines the chosen alternative and runs the /apple-design pass, then the moments-designer decides on haptics and motion. The UI tickets then move to Planned.

## Tickets and build order

| Order | Key | What | Repo | Size | Build | Waits for |
|---|---|---|---|---|---|---|
| 1 | MUT-1635 | Server: list filters (state, Not sent), search, sort, counts, index, events.json | mini-crm | M | opus | nothing (Planned) |
| 2 | MUT-1636 | Server: send-batch (+ dryRun), zip-ticket for a selection | mini-crm | M | opus | MUT-1635 (Planned) |
| 3 | MUT-1594 | Portal: chips with counts, state per row, Show more, URL state | mini-crm | M | sonnet | MUT-1635, pick |
| 4 | MUT-1596 | Portal: search, sort, month | mini-crm | S | sonnet | MUT-1594, pick |
| 4 | MUT-1593 | Portal: document beside the list (panel), ↑/↓, back keeps the list | mini-crm | M | sonnet | MUT-1594, pick |
| 5 | MUT-1595 | Portal: select, bulk send, zip | mini-crm | M | sonnet | MUT-1636, MUT-1594, pick |
| 3 | MUT-1597 | Phone: chips, state, search, sort, sheet; currency fix | mutaba3a-flutter | L | sonnet | MUT-1635, pick |
| 6 | MUT-1637 | Phone: select, bulk send, share zip | mutaba3a-flutter | M | sonnet | MUT-1636, MUT-1597, pick |
| — | MUT-1638 | Tech debt: stored state for SQL filtering | mini-crm | — | — | later |

## Decided (technical, planner)
- One state derivation (`stateOf` / `deliveryOf`, MUT-1605) for list, counts and page. v1 filters by state in memory, with a scan cap of 2,000 rows per request and 5,000 for counts. Stored state is tech debt MUT-1638.
- Amount sort groups by currency and never converts (ADR-004). Search covers the customer snapshot name, the number, and the gross or outstanding amount.
- Bulk send reuses the single-send path, extracted as `sendOne`. The recipient is always the customer's email on record. It never records consent. It respects the 60/hour/profile limit. A dry run supplies the confirm counts.
- The zip reuses the period-download rule: the kept original, or else a signed copy. It writes nothing, so it never produces a counted copy. It uses a 120 s ticket plus the stream, like the receipts zip.
- The portal preview is the MUT-1584 document view in a 760 px drawer, one component in two layouts. The open document is the URL key `doc`. The list's filters are URL keys, so Back, reload and a pasted link keep them.
- Selection generalises the receipts library's reducer and bar; nothing is copied.
- Analytics are in `events.json` (MUT-1635): `documents_list_filtered`, `document_preview_opened`, `documents_bulk_sent`, `documents_zip_downloaded`, `documents_zip_refused`. Values are buckets, never raw counts. The server sends no events.

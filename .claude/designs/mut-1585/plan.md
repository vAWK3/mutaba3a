# MUT-1585 Documents list: preview, status and bulk actions — the plan

Planner: epic-ops. First plan on 2026-12-10, then re-planned the same evening after Basel's epic cross-reference (MUT-1641, MUT-1481, MUT-1640) and his answers at 21:30. The source of truth is the tickets: the epic Shape, each child's description, and its plan comments (later comments correct earlier ones).

## Files here
- `research.md`: competitors and our own precedents.
- `shape.md`: the first Shape.
- `code-survey.md`: the code facts. The list is Income › Documents, not `/documents`.
- `ux.md`: IA, flows, states and copy. **§10 holds Basel's answers and wins over the earlier sections.**
- `wireframes.html`: three alternatives; **A was picked**. The send confirmation follows Basel's rules. Published: https://claude.ai/artifact/Bocxf8jJJTpu6SnesTMNVz
- `status-model.md`: MUT-1641 spec and ADR draft. State is derived (one SQL view held to the pure functions by a parity test); the document log is a read over the same rows; one send action.
- `payment-lines.md`: MUT-1481 plan and ADR draft. Payment lines (one Payment each), change on cash, the cash-limit warning, D120 one row per line.
- Moments: `~/Work/tools/epic-ops/state/claude-design/MUT-1585-documents-list/` (one still, D1 empty state). Haptics and motion are in the comments on 1593, 1594, 1595, 1597 and 1637.

## Basel's answers (2026-12-10, applied)
- Layout A: chips and a table; a row opens the document in a panel over the list (phone: a sheet).
- Not sent is a toggle on any chip.
- One confirmation dialog before a bulk send shows:
  - the skip count with reasons;
  - "{document} already sent to {address} on {date}, send again?";
  - the buttons "Send X, skip Y" and "Cancel".
- Caps: 50 per send and 200 per zip. Bigger zips go through MUT-1640 later.
- Zip files are named "{type} {number}.pdf". The month filter is in v1. Each document goes in its own email.
- MUT-1641 goes first. MUT-1635 shrinks to sit on top of it. MUT-1636 sends through 1641's one send action. MUT-1638 is relinked.

## Still waiting on Basel
- `mut-1585-1210201949` (design): the D1 empty-state still. MUT-1594 and MUT-1597 are not done until it is wired; they can be built before then.
- `mut-1585-1210202030` (decision): approve the Arabic copy for the send confirmation (ux.md §10). Hebrew needs native review.

## Tickets and build order (1641 → 1635 → 1636 → UI)

| Order | Key | What | Repo | Size | Build | Status |
|---|---|---|---|---|---|---|
| 1 | MUT-1641 | Status model: SQL view + parity, state/notSent filters, counts, one send action, document events | mini-crm | L | opus | Planned |
| 2 | MUT-1635 | Search, sort, month on 1641's list; the epic's events.json | mini-crm | S | sonnet | Backlog, blocked by 1641 |
| 3 | MUT-1636 | send-batch through 1641's send action, dry run with alreadySent; zip up to 200 | mini-crm | M | opus | Backlog, blocked by 1641, 1635 |
| 4 | MUT-1594 | Portal chips, counts, state per row | mini-crm | M | sonnet | Backlog, blocked by 1641 |
| 5 | MUT-1596 / MUT-1593 | Portal search, sort, month / document panel | mini-crm | S / M | sonnet | Backlog |
| 6 | MUT-1595 | Portal select, confirmation dialog, send, zip | mini-crm | M | sonnet | Backlog |
| 4 | MUT-1597 | Phone list, chips, sheet, currency fix | mutaba3a-flutter | L | sonnet | Backlog, blocked by 1641, 1635 |
| 7 | MUT-1637 | Phone select, confirmation dialog, send, share zip | mutaba3a-flutter | M | sonnet | Backlog |
| — | MUT-1638 | Tech debt: materialise the view only if p95 > 300 ms at 5,000 documents | mini-crm | — | — | Backlog |
| any | MUT-1481 (epic MUT-1401) | Payment lines on a document | mini-crm | L | opus | Planned; cheque builds paused (Basel) |

The UI tickets are planned and their design is decided. They stay in Backlog until their server tickets land, the same way Basel moved MUT-1635 and MUT-1636.

## Gaps flagged
- No client ticket yet for a general split payment in MTB3A's own issue drawer (several lines, tendered cash, the cash warning) outside cheque bundles.
- The single Send on page B (MUT-1584) could show the same "already sent to … on …, send again?" line. It is outside this epic; it is a small follow-up if Basel wants it.
- The `build-cheques-opus` builder holds the MUT-1481 claim. It must re-read the new plan before it resumes.

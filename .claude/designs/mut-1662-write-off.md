# MUT-1662: Won't be paid (write off owed income)

Basel, 2026-12-10, option B (wireframe: https://claude.ai/artifact/JAByF2Q35Bz2BZoiaGmqaK; its source was not readable by the builder, so the layout follows the Jira pick and the Without document pattern).

## Problem and acceptance criteria
Owed income the person knows will not be paid stays in Owed and overdue. Written off money must not count as received, must leave Owed, overdue and the reminders, and show per currency in Reports. See the ticket's six criteria; ADR-537 holds the model.

## Solution
- Server: four columns on `receivables`; `POST /v1/receivables/{id}/write-off`, `…/undo-write-off`, `GET /v1/receivables/written-off`; `Receivable.writtenOff`; `writtenOff` on the activity summary.
- Portal: Won't be paid in the Record payment drawer opens `WriteOffDrawer` (`?writeOff=<id>`); Written off is the last row of Owed (`?writtenOff=1`) with `BucketDrawer`; Reports line; copy `hosted.writeOff.*`.
- Reuse: `BucketRow`/`BucketDrawer`/`BucketItem`, `useReceivable`, `SettleFooter`, `invalidateIncome`, `outstandingMinor`.

## QA scenarios
- `portal.income.write-off`: Record payment > Won't be paid > reason > confirm: the entry leaves Owed, the Written off row lists it with the reason, Undo write-off brings it back.

## Finished 2026-12-12
Wireframe copied to `.claude/designs/mut-1662/wireframes.html` (option B, Basel's pick). Built: the `WRITE_OFF` flag (on), Books check R14 and the desk's `writtenOffInvoiced`, reopen by the lump sum and apply, the owed item's footer (Won't be paid beside Record payment), the Write off screen and Written off row and drawer as drawn, Reports cards, the phone. Icons: the existing set (undo, tax-invoice, calendar, chevron, close).

## QA scenarios
- `portal.income.write-off`: tap the owed item, Won't be paid in the footer, reason, Write off 500.00, toast "Written off ·" with Undo, the Written off row lists it, Undo write-off brings it back.
- Phone `ios.recent.owed-corrections` (the footer and the screen) and `ios.income.written-off` (the row and its sheet).

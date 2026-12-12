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

## Not built here
The Books check rule and accountant-desk flag (needs the rule enum, snapshot and both clients); the phone; an icon for the Written off row.

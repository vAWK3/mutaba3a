# Design brief: the business-seat vocabulary (MUT-1201)

Decision: ADR-426. Tickets: MUT-1202 portal, MUT-1203 phone, MUT-1204 landing/emails/push, MUT-1205 Hebrew glossary and lint, MUT-1206 exports.

## Problem
"Paid", "Payments" and "Conversions" have no direction. Income, the object the app is built around, has no section: the nav is Home, Owed, Paid, Spent, Clients, Firm.

## Acceptance criteria
1. Nav reads Home, Income, Received, Spent, Clients, Firm on the portal and the phone, in ar, en, he.
2. Income lists all income with its state; Owed is the first view (`?view=owed`); a settled income shows Settled.
3. The Money in page (nav label Received) lists money arriving; its columns say Received and Billed where they quote an income row.
4. Currency exchange replaces Conversions on every surface; the base-currency display keeps "converted".
5. Every URL keeps its path (ADR-426 d2, amended): `/owed`, `/receivables`, `/payments`, `/conversions` all keep working and light the new nav destinations.
6. Exports use the accounting terms of ADR-426 d5; in-app text never does.
7. The i18n parity test and the Hebrew lint pass.

## Reuse analysis
No new component. The nav is `destinationsFor` / `destinations.*` in `src/hosted/shell/HostedShell.tsx` and `hosted.destinations`; the Owed page and Receivables list move under Income as a view toggle (the Home `view` toggle is the pattern: `?view=`).

## Impact
- Routes: unchanged (E1). Destination keys `owed`/`paid` become `income`/`received` in `destinations.ts` and `hosted.destinations.*`.
- Analytics: event names that carry "paid" or "payment" stay (contract 2.x); no rename.
- Server: none. API paths and field names keep `payment`, `receivable`; only copy changes.
- i18n: about 21 "Paid", 29 "Payment", 19 "Owed" strings in `src/hosted/i18n/en.json` (4,291 keys); each changed in en, ar and he together.

## Open for Basel
Hebrew words (Arabic confirmed 2026-12-04). Whether `/payments` becomes `/received` (default: keep the path, change the words only).

## QA scenarios
Each becomes a feature in `qa/features/portal/*.yaml` with a tagged spec in `qa/specs/portal/`, only where the words change:
1. **Nav and Income.** Open a profile; the nav shows Income and Received; Income opens on Owed; switching the view shows Settled income. Outcome: nothing says Paid or Receivables.
2. **Money in.** Open Received; the page title is Money in; the columns say Received and Billed. Outcome: a received amount appears against its income.
3. **Old links.** Open `/receivables` and `/owed`; both still open and light Income.
4. **Currency exchange.** Open the exchange page; the title says Currency exchange.

Skipped, with reason: client page, documents, Spent and the desk change no word on their own screens, so they are not re-recorded.

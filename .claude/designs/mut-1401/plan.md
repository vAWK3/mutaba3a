# MUT-1401 Money in: the plan

Planner: epic-ops, 2026-12-08. Earlier pass: nav-shell map (MUT-1413 built and Done), MUT-1417 spike
(`plan/mut-1417`, `.claude/designs/mut-1417/directives.md`). This pass plans what was left.

## Files here

- `research.md`: cheques in the region and in competing apps (morning, iCount, Invoice4U, Daftra, Qoyod, Zoho).
- `cheques.md`: the cheque model (C1–C9), the ADR text for MUT-1443.
- `activity.md`: a profile's line of business (A1–A5), the ADR text for MUT-1416.
- `ux.md`, `wireframes.html`: the cheque flows and three alternatives for Basel's pick (ux-architect).

## Decided (Basel, 2026-12-08; not asked again)

- A post-dated cheque received is Received, marked to clear (inbox mut-1443-1208084921).
- Services first, no goods businesses (inbox mut-1416-1208084921).
- Bounced cheque: an entry, no document, visible; the amount is owed again.
- Scanning reads every field; everything is editable before saving.
- Double entry for everyone (nothing derived from the line of business).
- A bundle of cheques gets one receipt listing every cheque, each with its own date (Basel in chat, 2026-12-08); MUT-1481 adds the multi-line receipt.
- The label is Line of business / مجال العمل / תחום פעילות (Basel in chat, 2026-12-08).

## Tickets and build order

| Order | Key | What | Repo | Size | Build | Waits for |
|---|---|---|---|---|---|---|
| 1 | MUT-1414 | Both orders proven + Card on the income form | mini-crm | M | sonnet | nothing |
| 1 | MUT-1443 | Server: one cheque model | mini-crm | L | opus | nothing |
| 2 | MUT-1478 | Server: read a cheque from a photo | mini-crm | M | sonnet | MUT-1443 (accuracy: the accountant's samples) |
| 2 | MUT-1416 | Server + portal: line of business | mini-crm | S | sonnet | MUT-1409 |
| 2 | MUT-1483 | Server: cheques by email, direction, To confirm | mini-crm | M | sonnet | MUT-1443, MUT-1478 |
| 2 | MUT-1481 | Issuing: one receipt, several payment lines | mini-crm | M | opus | MUT-1443 |
| 3 | MUT-1415 | Portal: cheques received | mini-crm | M | sonnet | MUT-1443, MUT-1478, MUT-1414, Basel's pick |
| 3 | MUT-1480 | Phone: cheques received | mutaba3a-flutter | L | sonnet | MUT-1443, MUT-1478, Basel's pick |
| 3 | MUT-1479 | Phone: line of business | mutaba3a-flutter | S | sonnet | MUT-1416, MUT-1437 |
| — | MUT-1424 | (MUT-1402) cheques I pay with, on MUT-1443's model | both | | | planned by MUT-1402 |

Flag `CHEQUES` for every cheque ticket; `CLIENT_IDENTITY` for the line of business.

## Basel's pick (2026-12-08)

A, with the camera first everywhere, email second, typing last (ux.md §13). Direction is read from the cheque (cheques.md C10); unclear cheques wait in In › To confirm with an In/Out choice until MUT-1444's triage inbox exists. The AI read always runs when OCR misses a required field.

## Open for Basel

- A new drawer: offer "New customer: {name}" (recommended) or create it automatically.
- An emailed cheque's received date: the email's date (recommended) or the confirm day.

## Open for the pilot accountant

- Real cheque samples (reader accuracy, MUT-1478 AC 5; CMC-7 field order).
- A bounced cheque after its receipt: any document expected (MUT-1417 D4).

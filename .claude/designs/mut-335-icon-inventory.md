# MUT-335 — Canonical icon inventory (pointer)

The canonical, cross-platform icon inventory for MUT-335 (Gamification epic,
MUT-334) lives in the mutaba3a-flutter repo:

`mutaba3a-flutter/mutaba3a/.claude/designs/mut-335-icon-inventory.md`

Half of that inventory's input is this repo's web icon audit (the `src/components/icons/*`
shared set, the per-file duplicated inline SVGs, and the hosted-portal/landing
mini-sets), so this pointer exists to make it discoverable from mini-crm
without duplicating — and risking drift from — the full table.

Follows the MUT-103 precedent of keeping a design brief in whichever repo's
`.claude/designs/` a decision most concerns, with a cross-reference where a
change spans both.

## Rows added after the initial set

| Icon | File | Multi-part | RTL-mirrored | Ticket |
|---|---|---|---|---|
| keypad | `assets/icons/source/keypad.svg` (`KeypadIcon`), mirrored byte for byte from Claude Design (framed pad, Basel's pick C, 2026-12-08); the phone wires it in MUT-1441 | yes (`body`, `keys`, `nuqta`) | no | MUT-1465 |
| bell | `assets/icons/source/bell.svg` (`BellIcon`), byte for byte from Claude Design (Basel picked B, Tulip, 2026-12-10) | yes (body + rim + nuqta) | no | Settings home Notifications row (MUT-1577); the phone wires `MBellIcon` on its row |
| scan | `assets/icons/source/scan.svg` (`ScanIcon`), Basel's own, byte for byte from `.claude/designs/mut-1650/icons/` (2026-12-10) | yes (`frame`, `page`, `nuqta`) | no | MUT-1652 (Income › To attach's Scan way); the phone adds it in MUT-1653 |
| statement | `assets/icons/source/statement.svg` (`StatementIcon`), Basel's own, byte for byte from `.claude/designs/mut-1650/icons/` (2026-12-10) | yes (`page`, `header`, `lines`, `nuqta`) | no | MUT-1652 (added to the set; covers MUT-1630's missing statement icon); the phone adds it in MUT-1653 |
| cheque | `assets/icons/source/cheque.svg` (`ChequeIcon`), Basel's own, byte for byte from `.claude/designs/mut-1650/icons/` (2026-12-10) | yes (`body`, `amount`, `signature`, `nuqta`) | no (Basel may say otherwise: the signature could read as writing) | MUT-1652 (added to the set; covers MUT-1630's missing cheque icon); the phone adds it in MUT-1653 |
| employees | `assets/icons/source/employees.svg` (`EmployeesIcon`), byte for byte from Claude Design (Basel's pick, 2026-12-10); its nuqta is a tie shape, not a circle (Basel's pick); the profile page's Employees row (MUT-1404) | yes | no | MUT-1404 |
| sort-up | `assets/icons/source/sort-up.svg` (`SortUpIcon`), byte for byte from Claude Design (2026-12-11); ascending | yes (`arrow`, `nuqta`) | no (symmetric) | MUT-1596 (the sorted header of the documents table); the phone adds `MSortUpIcon` in MUT-1597 |
| sort-down | `assets/icons/source/sort-down.svg` (`SortDownIcon`), byte for byte from Claude Design (2026-12-11); descending, newest/largest first | yes (`arrow`, `nuqta`) | no (symmetric) | MUT-1596; the phone adds `MSortDownIcon` in MUT-1597 |
| missing / missing-rtl | `assets/icons/source/missing.svg` (`MissingIcon`) and `missing-rtl.svg` (`MissingRtlIcon`), from Claude Design (2026-12-13), C2PA block removed, otherwise byte for byte; a card with two rows and a nuqta, the rows lead the other way in Arabic so it has its own drawing | yes (`card`, `rows`, `nuqta`) | no: separate `-rtl` file (not mirrored in CSS) | MUT-1853 (the tax details card's heading, the Business details row while details are missing); the phone adds `MMissingIcon` |
| allocation-check | `assets/icons/source/allocation-check.svg` (`AllocationCheckIcon`), byte for byte from Claude Design (Basel's pick A, 2026-12-15); a page with a number mark, a tick and a nuqta | yes (`page`, `corner`, `number`, `tick`, `nuqta`) | no | MUT-1945 (the phone's More tile for the allocation number check, MUT-1939; no portal row yet) |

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

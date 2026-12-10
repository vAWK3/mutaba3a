# You area: tickets (epic-ops planner, 2026-12-10, after Basel's pick)

Basel picked **B**, then "keep the 'you' only you" and "Reports belongs in More" (inbox mut-1298-1210202434); words and the Owners request route as recommended (mut-1298-1210202440, mut-1298-1210202503). Final design: `ux.md` "Refinement after the pick" (R1–R12), `wireframes.html` (B refined, https://claude.ai/artifact/RbByzEHb8AECjGLr6TQLCw). The A/B/C page he picked from: `wireframes-pick-ABC.html`. Claude Design: `~/Work/tools/epic-ops/state/claude-design/MUT-1404-you-area/` (E1 employees icon, inbox mut-1404-1210210727).

All children of MUT-1404; MUT-1298 is the story closed by MUT-1657 + MUT-1658. The plans are on the tickets (comments "Plan (epic-ops planner)").

| Key | Repo | What | Size | Build | Status | Depends on |
|---|---|---|---|---|---|---|
| MUT-1657 | mini-crm | Portal: one page per profile `/p/:id/profiles/:pid[/:section]`, redirects, events.json (`profile_settings_opened`, `more_item_opened`), ADR | M | sonnet | Planned | none (branch from `plan/you-area`) |
| MUT-1658 | mini-crm | Portal: chip sheet door + gear, Manage profiles removed, «من محاسبك» into Settings | S | sonnet | Planned | MUT-1657 |
| MUT-1659 | mutaba3a-flutter | Phone: profile pages to `/capture/profiles/:id`, chip menus door + gear + new profile, words | L | sonnet | Planned | MUT-1657 (events) |
| MUT-1625 | mutaba3a-flutter | Phone Settings, person only; default capture in Ways to log | M | sonnet | Planned | MUT-1659 |
| MUT-1660 | mutaba3a-flutter | Phone: Reports + Client books into More, Account shell goes | M | sonnet | Backlog until mut-1298-1210210534 | MUT-1657 |
| MUT-1661 | mini-crm | Portal: Reports corner into More | S | sonnet | Backlog until mut-1298-1210210534 | MUT-1657 |

Build order: MUT-1657 → MUT-1658 and MUT-1659 in parallel → MUT-1625 → (after Basel's confirm) MUT-1660, MUT-1661.

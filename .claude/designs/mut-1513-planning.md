# MUT-1513 · Planning family: design brief (approved 2026-12-19)

**Built 2026-12-23:** the month view, building and approving (MUT-1514 to MUT-1520, ADR-748), dark behind `BUDGET`.

Basel approved the design on 2026-12-19 ("A: one place", then "Approve the frames"). The detail lives in `.claude/designs/mut-1513/`:

| File | What |
|---|---|
| `research.md` | 15 apps studied; what to take, what to avoid |
| `plan.md` | Shape, plan-line model, turn-real / not-every-month / what's-included rules, limits proposal, Basel's answers (§6, §7) |
| `ux.md` | IA, flows, states, copy deck (DRAFT), glimpse rules (§3.7), apple-design findings (§9), decisions |
| `wireframes/index.html` | Alternatives A/B/C (A is the pick), ar/en/he, light/dark; also at https://claude.ai/artifact/6cM53SPnQFsSPra6ELurDa |

## The pick
- **A: one Budget page** under ✦ More (`/p/$profileId/budget`), tabs Month · Year · Cash flow · Projects (personal profiles: Month only). The only place a budget is built, edited or approved.
- **Draft → Approved.** Owners and co-owners approve; accountants with write access and bookkeepers prepare drafts (the owner gets one notification). Drafts show nowhere else.
- **Edit in place** after approval, from the current month; earlier months only through "Change earlier months"; every change in the line's History.
- **Read-only glimpses** for an approved budget, only where a line exists: G1 Expenses by category (MUT-1513), G2 Income › Invoices target and G3 customer card (MUT-2293), G4 approved project page (MUT-2294). None on Home, none in the expense drawer, no cash glimpse outside Budget › Cash flow.
- **Words:** Budget / الموازنة / תקציב; line بند / סעיף; Remaining / المتبقي; never "Plan" on screen (subscription plan, G5).

## Tickets
Server: MUT-1515 (model, API, transfers, limits), MUT-1516 (suggestions, question sets), MUT-1517 (budget vs actual, glimpse read). Portal: MUT-1518 (builder, approve, financial year), MUT-1519 (Month tab, G1). MUT-1520 events, metering, QA. Plans are on each ticket ("Plan (epic-ops planner)"). Claude Design brief D1–D5: `~/Work/tools/epic-ops/state/claude-design/MUT-1513-budget/`.

## Still open
Starter line limit (proposal 25); exporting a draft (MUT-2295); Arabic copy DRAFT until each build ticket's arabic-copy-pass. Decision record: ADR-743 (overrides parts of ADR-609).

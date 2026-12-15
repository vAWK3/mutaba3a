# MUT-2025 plan (epic-ops planner, 2026-12-14)

Source of truth: the Jira tickets (descriptions + "Plan (epic-ops planner)" comments). This file is the map.

| Ticket | What | Repo | Size | Build | Waits for |
|---|---|---|---|---|---|
| MUT-2026 | Comprehensive glossary + ar/en/he lint (report mode) | mini-crm | S | sonnet | Basel approves the glossary (Review Desk) |
| MUT-2027 | Income `backing` derived (server, local mode) | mini-crm | M | opus | nothing |
| MUT-2028 | Owed VAT included / plus VAT; issuing follows (server + portal) | mini-crm | M | opus | D2 (default) for the portal default only |
| MUT-2029 | Expense/bill `backing`, deductible VAT split, To review suggest | mini-crm | M | opus | D3 for the suggest only |
| MUT-2030 | Portal lists/drawers/client page in the new words | mini-crm | M | sonnet | wireframe pick D4, 2026, 2027, 2029, 2035 |
| MUT-2031 | Personal boundary ADR, personal glossary, pin tests | mini-crm (+phone test) | S | sonnet | 2026 |
| MUT-2032 | Repo docs: CLAUDE.md, override ADR, DESIGN.md | mini-crm | S | sonnet | 2026 |
| MUT-2033 | Phone Owed VAT choice | flutter | S | sonnet | 2028 |
| MUT-2034 | Phone lists in the new words | flutter | M | sonnet | D4, 2026, 2027, 2029, 2036 |
| MUT-2035 | Sweep: portal strings + lint fail mode | mini-crm | M | sonnet | 2026 |
| MUT-2036 | Sweep: phone ARBs + Dart glossary test | flutter (+mini-crm script) | M | sonnet | 2026 |
| MUT-2037 | Sweep: server labels, PDFs (pack version), mail, push | mini-crm | M | sonnet | 2026 |
| MUT-2038 | Sweep: landing, help pages, in-app guides (page by page) | mini-crm | M | sonnet | 2026 |
| MUT-2039 | Sweep: Confluence glossary, every feature guide page by page, store drafts | housekeeper | S | sonnet | 2026 |

## Build order
1. Now (nothing waits on Basel): MUT-2027, MUT-2029 (server, opus), MUT-2028 server part (opus).
2. After the glossary approval: MUT-2026 → then in parallel MUT-2031 (pins first), MUT-2035 + MUT-2037 + MUT-2038 + MUT-2032 (one release together), MUT-2036 (next phone release), MUT-2039 (housekeeper).
3. After the wireframe pick: moments pass (if any moment needs art), then MUT-2030 and MUT-2034; MUT-2033 after MUT-2028.

## Flags
`business_terms`: the business state words (To collect / Collected / To pay) and the new row layout, on when portal and phone both ship. Document names and generic words change without a flag (they are the same for everyone).

## Adversarial review (planner, plan-eng-review checklist)
- State stored vs derived: derived everywhere (ADR-496 rule) → no backfill risk; cost is one batched query per list page (indexes exist).
- Issued documents are immutable: PDF titles move through a new IL pack version (MUT-2037), so old documents keep their printed title.
- Owed with a VAT split must not count as output VAT (no tax event before a 305): test in MUT-2028.
- Proof kinds differ today between Needs receipt SQL and Books check (TAX_INVOICE): kept as is, flagged as tech debt in MUT-2029.
- Lint false positives (Arabic clitics, homographs like ملف/ملفات): whole-word regexes with the clitic allowance; report mode first, fail mode per surface.
- MUT-1975 (quotes) in flight: no shared migration with MUT-2027; MUT-2028's migration timestamp checked at merge; quote words told to mini-crm-a0.
- Personal profiles: pinned by snapshot tests committed before the server tickets merge (MUT-2031).
- Phone/portal skew: server fields are additive; old phones ignore `backing` and `owedVatDefault`.

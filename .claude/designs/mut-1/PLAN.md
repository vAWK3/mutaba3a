# MUT-1 plan index (epic-ops planner, 2026-12-02)

Source of truth is Jira (epic Shape, ticket descriptions, "Plan (epic-ops planner)" comments). This folder holds the working files.

| Ticket | What | Repo | Status | Build | Waits for |
|---|---|---|---|---|---|
| MUT-85 | Lump sum: server half (route, per-entry documents, `settlesOwedIds`, ADR-372) | mini-crm | In Review, qa-passed, merged | opus | QA close; drawer moved to MUT-1025 |
| MUT-1015 | Server: apply unallocated Received (ADR-373) | mini-crm | In Review, qa-passed, merged | opus | Basel's open question mut-1015-1202072515 (documents for partly applied money) |
| MUT-1025 | Portal: Record payment drawer for several entries (design A), shared allocator | mini-crm | Planned | opus | — |
| MUT-412 | Portal: apply received money as a source in the MUT-1025 drawer + ledger pill | mini-crm | Planned | sonnet | MUT-1025 |
| MUT-411 | Phone: settle sheet for several entries + `settlesOwedIds` in Recent | flutter | Planned | sonnet | — |
| MUT-1016 | Phone: apply received money as a source in MUT-411's sheet | flutter | Planned | sonnet | MUT-411 |
| MUT-802 | Phone: Spreadsheet (CSV) in the send sheet | flutter | Planned | sonnet | MUT-665 |
| MUT-803 | Portal: statement period (month grid + Range + From/To, C + B) | mini-crm | Planned | sonnet | MUT-665 |
| MUT-1026 | Phone: statement period (same control) | flutter | Planned | sonnet | MUT-665, MUT-802 |

Picks (Basel, 2026-12-02, in /epic-builder):
- Q1 settle several entries: **A** (one drawer/sheet from Record payment, amount first, entries selected oldest first, money received earlier a source in the same drawer). https://claude.ai/artifact/VjM6inUFmQm5AGUyruRJwb
- Q2 statement period: **C + B** ("because it could span multiple years"): C's month grid with Levantine names, All / This year / Range, plus B's From/To fields; ranges across years. Portal and phone. https://claude.ai/artifact/HFfFYzpNsiCrNmkZu79Wfp
- Q3 documents on a lump sum: **C**, one document per entry in the same step.

Open, not decided here: MUT-1015 documents when received money is only partly applied (inbox mut-1015-1202072515). The drawer and sheet render the server's `issues[]` as given, so no UI ticket waits on it.

Build order: MUT-1025 ∥ MUT-411 → MUT-412 (after 1025) ∥ MUT-1016 (after 411); MUT-803 after MUT-665; MUT-802 after MUT-665; MUT-1026 after MUT-802. MUT-1025 and MUT-411 share one golden table for the allocator (in MUT-1025's plan).
Files: shape.md, research.md, ux.md, wireframes-*.html, plan-MUT-1015-server-apply.md. No Claude Design assets needed.

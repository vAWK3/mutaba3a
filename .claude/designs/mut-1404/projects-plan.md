# MUT-1431 Projects: technical plan

**Basel, 2026-12-08 09:51:** model **A**, name **مشروع / Project / פרויקט** (replaces «ملف» for matters). Tickets: MUT-1456 server (L, opus) → MUT-1457 portal, MUT-1458 phone (M, sonnet) → MUT-1459 words (S) → MUT-1460 drop group tables (S, one release later). MUT-845, MUT-826 closed as superseded. Still open with Basel (`mut-1431-1208095139`, not blocking): firm submitters on no-customer projects only; Left = billed − expenses; guide row hides on Tips Off.

epic-ops planner, 2026-12-08. UX: `ux.md` Part 1. Wireframes: https://claude.ai/artifact/DUu9nXW85sNf6dHu65tFWs. Inbox: model pick `mut-1431-1208093521` (A recommended), name decision `mut-1431-1208093522` (مشروع / Project / פרויקט recommended).

Nothing here is built until Basel picks. The build tickets below are for **A**; if he picks B or C, §5 says what changes. They are created in Jira after the pick.

## 1. Data (A)

- `Project` stays the table (`projects`). Changes, one migration `mut1431_projects`:
  - `customerId` becomes nullable. A check in the service (not the DB) keeps it required on Malafat-fed profiles (`linked-required` capture rule).
  - `currency` becomes nullable: set only when the project has a customer and fees (Agreement/FeeProposal keep requiring a project with a customer and a currency; the service enforces it).
  - New `startOn String? @db.VarChar(10)`, `endOn String?`, `notes String?` (from groups).
  - Partial unique index on `(organizationId, coalesce(customerId, nil-uuid), lower(name)) WHERE archivedAt IS NULL`: names unique per profile and customer (two customers may each have "Website"); the migration renames only clashes inside that key (" (2)"). The 200 cap counts active no-customer projects only (adversarial review, 2026-12-08).
  - Partial index `(organizationId, createdAt DESC, id DESC) WHERE "archivedAt" IS NULL` for the list (closes MUT-826's intent).
- **Groups migrate in the same migration** (SQL, idempotent, logged counts):
  1. each live `expense_groups` row → `projects` row (no customer, same name, startOn/endOn/notes, `createdByUserId` kept on an audit row);
  2. members = expenses in the window (`startOn..coalesce(endOn, startOn+365)`, approved or not) plus `included` overrides, minus `excluded`;
  3. a member with a `projectId` already keeps it (a matter beats a group);
  4. an expense in two groups goes to the group with the shorter window (ties: the newer group);
  5. `expense_groups` and `expense_group_overrides` stay in place, unread, for one release, then a follow-up drops them (ticket 5).
  - Local mode (IndexedDB) runs the same step in its store upgrade (`src/hosted/local/`), covered by the store-contract tests.
- **ADR (new, number at merge): "Projects replace expense groups and matters"**: overrides ADR-094 (date membership), ADR-095 (group verbs), amends ADR-218 (a project's figures are per currency; its currency is the fee currency only), amends ADR-021/034 (customer optional). Override log per CLAUDE.md.

## 2. API (A)

- `GET/POST /v1/projects`, `GET/PATCH/DELETE /v1/projects/{id}` (exist): `customerId` optional on POST; `startOn`, `endOn`, `notes`; DELETE only when the project has no entries (409 `project_not_empty`).
- `GET /v1/projects/{id}/summary`: **additive** `byCurrency: [{currency, income, expenses, left, owed}]` (TD-273 shape); the old single-currency fields stay for Malafat and old phones (deprecated in OpenAPI, removed in a later contract bump). Contract minor bump; `openapi:check`.
- `POST /v1/projects/{id}/entries` `{expenseIds?, receivableIds?, paymentIds?}` → `{added, moved:[{id, fromProjectId}]}`; `DELETE` same body removes. Used by "Add entries" and Undo (Undo replays the inverse with the `moved` list).
- `GET /v1/expenses|receivables|payments?projectId=` (exists for some; add where missing) for the list filter chip.
- `/v1/expense-groups*`: answer 410 `gone_use_projects` with the new project id map in the body for one release (old phone builds show "Update the app"; the phone's floor is raised in the same release only if Basel agrees — see §6).
- This is an **API contract other apps use** (Malafat reads project summaries; the phone reads groups and projects): bug-fixer list, so it's in Basel's pick item; additive shape keeps Malafat working.

## 3. Build tickets (A)

| # | Ticket | Repo | Size | Build | Depends on |
|---|---|---|---|---|---|
| 1 MUT-1456 | Server: projects without a customer, per-currency summary, entries endpoint, groups → projects migration, ADR | mini-crm (server + local store) | L | **opus** (migration on live data, contract other apps read) | pick A |
| 2 MUT-1457 | Portal: Projects in ✦ Special (replaces Groups row), list, project page, New/Edit drawer, the Project field widened in Income/Expense/Payment/Settle/Redate drawers, "Add entries" select mode, customer page section, archive/bring back, redirects from `/expenses/groups*`, groups pages removed, words (matter → project) | mini-crm | M | sonnet | 1, MUT-1430, name decision |
| 3 MUT-1458 | Phone: ✦ sheet Projects row, list, project screen, Capture project chip + date suggestion, Recent "Add to project", groups screens removed, ARB words | mutaba3a-flutter | M | sonnet | 1, MUT-1441, name decision |
| 4 MUT-1459 | Housekeeper: glossary (ar/en/he), a "Projects" step guide draft, store copy without «مشروع» for a small business | content | S | sonnet | name decision |
| 5 MUT-1460 | Drop `expense_groups` tables and the 410 routes (one release after 1) | mini-crm | S | sonnet | 1 released |

MUT-845 (group survives a type change) and MUT-826 (partial index) close as superseded by ticket 1 (its contract test covers a project across a type change; its list index is partial).

## 4. Tests and QA (A)

- Server: migration test on a seeded DB (group with window members, overrides both ways, expense on a matter, expense in two groups, open-ended group, deleted group ignored); summary per currency; entries endpoint moved/undo; DELETE non-empty 409; Malafat profile still needs a customer; store-contract on memory, Prisma and local stores; `test:db`.
- QA features `qa/features/portal/projects.yaml`: `portal.projects.create-no-customer`, `portal.projects.add-from-drawer`, `portal.projects.add-many-undo`, `portal.projects.page-figures-per-currency`, `portal.projects.customer-section`, `portal.projects.archive-bring-back`, `portal.projects.groups-redirect`. Re-recorded: `expense-groups.*` specs are retired with the pages. Phone: `ios.projects.capture-chip`, `ios.projects.special-row`, `ios.projects.trip-suggestion`.

## 5. If Basel picks B or C

- **B** (projects beside matters): groups widen to income instead (overrides gain `receivableId`/`paymentId`, a many-to-many `project_entries` table replaces date computation with an optional stored rule), matters untouched; tickets 1–3 same sizes, plus a second picker in every drawer; no ADR-218 change; no Malafat contract change.
- **C** (labels): new `labels` + `entry_labels` (many-to-many, any entry kind); groups → labels with their members; tickets 1 (M, sonnet), 2 (M), 3 (M); matters untouched.

## 6. Open (technical, decided by the planner unless noted)

- Old phone builds calling `/v1/expense-groups`: 410 with "Update the app" in the phone's error map; raising the minimum build needs `ALLOW_MIN_BUILD_CHANGE` and Basel's word at release (release decision, not now).
- Firm submitters: may pick only no-customer projects (ux Q6, *pending Basel* through the pick).

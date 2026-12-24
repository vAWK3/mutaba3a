# MUT-2470 Events (formerly Trips): research (epic MUT-1462)

Planner: plan-mut-2470-opus, 2026-12-24. Builds on `.claude/designs/mut-1404/research.md` (projects) and the
groups work of MUT-266/267/268 (`.claude/designs/mut-268-expense-groups-*`). Only what is new is here.

## 1. What exists today [code, origin/mac-main]

- **Server.** Groups are ADR-094: a named date range on one profile (`expense_groups`, `startOn`, `endOn` or open
  up to 365 days, notes), members **computed when read** (dated inside the window, minus "left out", plus "kept"
  marks in `expense_group_overrides`), per currency only, 200 per profile, 366-day max range. Eight routes under
  `/v1/expense-groups*`, plus `groupId`/`groupMembership` on `GET /v1/expenses`. With `PROJECTS_V2` on, they all answer 410
  `GONE_USE_PROJECTS` (ADR-475 d8). `projects:migrate-groups` would turn them into projects. **We don't run it.**
- **Portal.** The Groups pages and components (`src/hosted/components/groups/*`, day bars, category bars, members,
  Add to group drawer, "In groups" line) are all still in the code, shown while `projects_v2` is off (ADR-475 "as built").
- **Phone.** MUT-1458 deleted the groups screens, provider, repository, model, store and tests (31 files, ~12.5k
  lines with tests; `git diff --diff-filter=D v0.14.1+51 origin/mac-main`). They are at tag `v0.14.1+51`: list,
  group screen (headline, day rows, left out), form sheet, Recent's "Add to group" entry, the trip row on Recent, iPad split.
- **Projects** (ADR-475): stored links (`projectId` on an entry), customer optional, `startOn/endOn` informational only,
  "no entry joins by date". Capture's project chip has a date suggestion (MUT-1458 AC3).

## 2. Usage [PostHog 304889, all time, aggregates only]

- `more_item_opened {item: groups}`: 6 opens by 1 person, Dec 11 to 19, phone 0.11.0. No portal group page events found.
- `expense_group_created` is in the contract but has never arrived: group creation isn't measured. PostHog can't
  say how many groups exist. The database wasn't read (production).
- 122 people active in the last 30 days. Memory: Basel is the only paying-equivalent user; testers are friends and family.

## 3. The person's life

A freelancer or small business owner goes to a fair in Amman for four days, or a family goes to Turkey for a
week. Everything paid in those dates (hotel, taxis, meals, the stand fee), often in another currency, on the phone,
one hand, receipt in the other. Afterwards they want one figure per currency: what the trip cost, and which of it
was business. Today: a WhatsApp note, a photo album, or nothing; the accountant asks "what was this ₺1,240?"
months later. The trip is a time box, not a job: entries join because of their **date**, which is why a Project
(joined by hand) didn't replace it.

## 4. Similar apps (patterns; verified from prior research MUT-266 and store pages, not re-fetched tonight)

| App | How a trip works | Take / avoid |
|---|---|---|
| TravelSpend | Trip = name, dates, home currency; every expense in it; per-day budget and per-category bars | Take per-day and per-category; avoid budgets in v1 |
| Trail Wallet | Trip with dates; expenses logged inside the trip; day view | Take the day list |
| Splitwise | Groups are people, not dates; "trip" is a group type | Avoid: people-sharing is not our job |
| Expensify | "Trip" from travel bookings collects receipts into a report | Take: dates infer the set; avoid booking integrations |
| Wallet by BudgetBakers | "Event" label on records, picked by hand | Avoid: hand tagging every entry |
| Revolut | "Trips" detected from card spend abroad | Take: offer the range's expenses, never force them |

## 5. Words

- ar رحلة, en Trip, he נסיעה (working words, ticket). Open: whether "event" is part of the name
  (ar «رحلة أو مناسبة», en "Trip or event", he «נסיעה או אירוע»), asked in the pick item.
  Event alone (مناسبة / Event / אירוע) collides with calendar events and the analytics word.
- Glossary row needed (Confluence MTB3A glossary 33849346).

## 6. Steal / avoid

1. Dates make the trip; entries in the range are offered, not forced (Revolut, Expensify).
2. Per currency, never summed; ≈ in the home currency labelled with the rate date (already ADR-094/095).
3. Per-day list as the trip's body (Trail Wallet), categories second (TravelSpend).
4. Avoid budgets, people-splitting and booking imports in v1.
5. Avoid a new way of joining: keep ADR-094's computed membership, so an expense logged later on a trip day joins by itself.

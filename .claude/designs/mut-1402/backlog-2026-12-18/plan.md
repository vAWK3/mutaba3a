# MUT-1402 backlog wave (2026-12-18): categories that fit the business, supplier-first expenses, one Expenses header

epic-ops planner, 2026-12-18. Basel picked this at `/epic-builder`. Scope: MUT-2136, MUT-2137,
MUT-2138, MUT-2139 (pilot livestock farm, 2026-12-17) and MUT-2150 (Basel's screenshot of the
Expenses header). Not here: MUT-1811 (waits on the pilot accountant), MUT-1833 (being built).

Files: `research.md` (competitors, 6111 wording, farm template proposal), `code-map.md` (where
everything lives today, usage numbers), `ux.md` + `wireframes.html` (ux-architect).

## Shape

**Problem.** A new business gets one office-shaped category list it never sees until it opens the
picker in an expense, can't add a category without leaving the form (portal), finds "Employee
expenses" missing, and meets a form that pushes the client while the expense is paid to a
supplier. On the portal's Expenses page, To review and Needs receipt each appear twice and the
Needs receipt count reads as money.

**Who.** Business owners logging their own spending: first the pilot sheep farm (phone in the
barn, the portal at the end of the week), then every service business. Accountants read the
result (export card map) but don't drive it.

**Jobs.**
- When I set up my business, I want to see the categories I'll use and fix them once, so I don't
  discover gaps in the middle of logging.
- When I log a feed bill, I want to start from who I paid, so the category and how it was paid
  follow from the supplier.
- When the category I need isn't there, I want to add it where I am, without losing what I typed.
- When I open Expenses, I want each place once, so a number means one thing.

**Success (PostHog).** `category_created {place}` share from `expense_form` vs `settings` rises
(today: no event at all); `categories_review_completed` vs `_skipped` at setup; share of
`expense_recorded` with a category ≠ Other; `expense_client_switch_toggled` stays low (the client
is the exception); `expense_view_opened` stops showing `review` (folded into `review_opened
{place: expenses}`).

**v1 scope.** Employee expenses in every business list; groups and icons for categories; templates
added on top of the general list, first Livestock farm; "add what's new" for existing profiles;
inline New category in every category picker (portal and phone); supplier-first form with the
client behind "Assign to a client" (portal and phone, receipt review too); a skippable review step
in business setup plus a Get started row; one-row Expenses header.

**Later.** More templates (shop, workshop, transport) once MUT-2148 settles line of business;
supplier remembers its category beyond MUT-1027's suggestion; a hidden 6111 mapping per category
for the accountant export (research Steal 6); projects in the client slot (MUT-1462).

**Out.** Personal profile categories; changing line of business; Income's header (MUT-2073);
Home (MUT-2135).

**Risks.** Payslip matching and VAT-at-risk read Salaries by name keys: a new sibling must not be
mistaken for it. Templates must never twin a category across languages. A profile-type change
already replaces the list; templates must survive that path predictably. Old phones must keep
working with the new category fields (all additive).

## Decisions

Technical ones are taken here (RULES §3). Product ones are marked *pending Basel* and are in the
Epic Inbox; the plan proceeds on the recommendation.

- **D1 Employee expenses is a preset entry** `employee_expenses` in `GENERAL_PRESET` and
  `LAW_FIRM_PRESET`, after `salaries`. Names *pending Basel* (copy review): en Employee expenses,
  ar مصاريف العمّال, he הוצאות עובדים. Salaries stays the only `salaries` key; payslip matching and
  VAT-at-risk keep `presetNameKeys('salaries')` and a test pins that an Employee expenses row is
  never matched. The Arabic for Salaries (معاشات, flagged by research as doubtful; رواتب وأجور is the
  common business word) goes in the same copy review; the old wording joins `RETIRED_TEMPLATES` so
  existing rows still resolve.
- **D2 Groups and icons are data, resolved on the server.** New nullable columns
  `ExpenseCategory.groupKey` and `ExpenseCategory.iconKey` (additive migration, no backfill).
  Every response carries resolved `group` and `icon`: stored value, else the preset's (from
  `presetKey`), else `other`. Group keys are a closed server enum with ar/en/he names, so all
  clients and local mode show the same groups. A custom category is created in `other` unless the
  request names a group. Groups and their order *pending Basel* (copy review); proposed:
  Workplace, Workers, Tech, Vehicles & transport, Services & fees, Marketing, Other; the farm
  template adds Animals and Farm upkeep.
- **D3 Icons come only from our set.** Each group and preset maps to an icon key from the custom
  icon set; whatever is missing is ordered from Claude Design (moments pass) and the slot stays
  empty until it is picked (RULES §4, Basel 2026-12-04/12-08). Custom categories show their group's icon.
- **D4 Templates are additive lists of preset keys** in `server/src/expenses/templates.ts`:
  `{ key, groups, entries: presetKey[] }`, reusing existing keys where the meaning is the same
  (Utilities, Equipment, Insurance, Bank fees, Professional services, Taxes & licences, Salaries,
  Employee expenses) and adding new preset entries only for what's new (livestock purchases,
  feed, vet & medicine, breeding, barn supplies, trucking, fuel, vehicle upkeep, day labour &
  contractors, repairs & maintenance, land & barn rent, hospitality). The farm list *pending Basel*
  (copy review, research §4 with the owner's four open questions).
- **D5 One "what can be added" read and one "add these" write.**
  `GET /v1/expense-categories/offers` returns, per template (`general` plus every template), the
  entries this profile lacks, compared by `presetNameKeys` in all three languages and including
  archived rows (an archived match is offered as Restore, never a twin).
  `POST /v1/expense-categories/offers/apply { entries: presetKey[] }` (Idempotency-Key) creates or
  restores them in one transaction, names in the viewer's language, skips anything that now
  exists, audits `expense_category.offer_applied`. Existing profiles get Employee expenses through
  `general`'s offer: nothing is added without a tap.
- **D6 The setup review is a stored act, not a derived fact.** `Organization.categoriesReviewedAt`
  (nullable). `POST /v1/expense-categories/review { outcome: done|skipped }` sets it. Get started
  gains a `categories` step on business profiles, ticked when `categoriesReviewedAt` is set with
  outcome done (a skip still leaves the row in Get started). The step list stays fact-driven: the
  fact is "reviewed", read from that column.
- **D7 Remove = archive.** The review step and management drawer archive; no delete endpoint is
  added. A category with expenses keeps them (existing behaviour).
- **D8 Profile type change** keeps replacing the list as today, and resets
  `categoriesReviewedAt` so Get started offers the review again.
- **D9 Inline create** uses the existing `POST /v1/expense-categories` with an optional `groupKey`.
  A 409 `CATEGORY_NAME_TAKEN` or a preset twin answers with the existing row's id
  (`existingId` in the error body, additive) so the client selects it instead of failing (MUT-2138
  AC3). Who sees New category: anyone with `expenses:write` on the profile (owners, co-owners,
  firm submitters per MUT-964); accountants never.
- **D10 Portal picker** is a new `CategoryPicker` on `EntityTypeahead` (as ClientPicker and
  VendorPicker), grouped with icons, search across all three languages' names, "New category
  «typed»" row always present (empty query → "New category" opens a name field). It replaces the
  four native selects (expense form, bill fields, statement row, statement bulk).
- **D11 Phone picker:** "New category" always visible at the bottom of the sheet; empty query opens
  a name field; offline keeps today's `categoriesOfflineSaved` line and hides create (MUT-384 DR4).
- **D12 Assign to a client** is form state only, no new data: the switch is on when the expense has
  a `customerId`, or the form opens with a client preset; turning it off clears `customerId` and
  `projectId` on save, and the form shows the client that will be removed until then (never
  silent). Malafat and firm profiles keep their picker rules (`canAddClient`). The slot is a generic
  "assign" area so a project can join later (MUT-1462). `ExpenseDrawer` gains an `initialClientId`
  prop; no new client-page entry is added in this wave (none exists; the AC applies where a
  client-started expense exists: the phone's customer screen when it adds expenses, and any later entry).
- **D13 Field order** follows the picked wireframe; the plan only fixes that Supplier sits next to
  Amount and before Category, and Category before the client switch, on portal, phone and both
  receipt review forms. `BillFields` already starts with the supplier.
- **D14 Expenses header (MUT-2150):** `ExpensesNav` becomes one row: Documents · Needs receipt ·
  To clear · Statements · Books check · To approve, each under its current visibility. The
  receipts page becomes Documents' grid view (`?view=documents&layout=grid`), without its To review
  filter; `/expenses/receipts` and `?view=review` redirect to it (the latter to `/review?view=expenses`
  when `review_inbox` is on). A `ReviewLine` with `direction: OUT` sits under the row, sends
  `review_opened {place: expenses}`. Needs receipt shows one count summed across currencies.
  Signed-out and no-`review_inbox` keep today's To review chip. One row at 360 px: overflow
  scrolls horizontally inside the row (no wrap), per the picked wireframe.
- **D15 Analytics** (catalog entries land with MUT-2136 so the phone tickets need no extra
  mini-crm branch): `category_created {place: expense_form|receipt_review|statement|setup|settings, surface}`,
  `category_offer_applied {template, count, place, surface}`, `categories_review_shown|completed|skipped {surface, entry: signup|get_started}`
  (`completed` carries `kept, removed, added` counts), `expense_client_switch_toggled {on, place, surface}`;
  `review_opened.place` gains `expenses` from the new line; `expense_view_opened.view` drops
  `review`/`receipts`, gains `documents` with `layout: list|grid`.
- **D16 No flag** for the server (additive) and the header (layout only). Client tickets ship
  behind `CATEGORY_SETUP` (server config → `me.user.features`, phone reads the same) so portal
  and phone can land in either order and turn on together.

## Tickets and order

| # | Ticket | Repo | Size | Build | Waits for |
|---|---|---|---|---|---|
| 1 | MUT-2136 Server: Employee expenses, groups and icons, templates, offers, review state | mini-crm | M | opus (cross-repo contract, migration) | copy approval for names (build can start; names land before merge) |
| 1 | MUT-2150 Portal: Expenses header, one row | mini-crm | S | sonnet | header pick |
| 2 | MUT-2138 Portal: category picker with groups, icons, New category | mini-crm | M | sonnet | #1, form pick, icons |
| 3 | MUT-2137 Portal: supplier first, client behind Assign to a client | mini-crm | M | sonnet | form pick; after MUT-2138 (same files) |
| 3 | MUT-2139 Portal: review categories in setup and Get started | mini-crm | M | sonnet | #1, MUT-2138, setup pick, icons |
| 2 | MUT-2203 Phone: category picker groups, icons, New category always visible | mutaba3a-flutter | M | sonnet | #1, form pick, icons |
| 3 | MUT-2204 Phone: supplier first, Assign to a customer | mutaba3a-flutter | M | sonnet | form pick; after MUT-2203 |
| 3 | MUT-2205 Phone: review categories in business setup and Get started | mutaba3a-flutter | M | sonnet | #1, MUT-2203, setup pick, icons |

Jira "Blocks": MUT-2136 → 2138, 2139, 2203, 2205; MUT-2138 → 2137, 2139; MUT-2203 → 2204, 2205.

## Revision 1 (after the ux-architect, 2026-12-18)

Wireframes: https://claude.ai/artifact/XXEesdVUvxCAJth67BmzBN (A recommended in all three areas).
Epic Inbox: picks `mut-2137-1218100757` (form), `mut-2139-1218100757` (setup), `mut-2150-1218100757`
(header); decision `mut-2136-1218100757` (rules); words `mut-2136-1218100929` (Review Desk item
`text-MUT-2136`, `$OPS/state/review/mut-2136-categories-expense-form-copy.md`).

Accepted from the ux-architect (each *pending Basel* where it changes what people see):
- **X1 → D3:** icons on group headers only; category rows stay bare (Basel's no-clutter rule).
  The server still resolves `icon` per category (= its group's), so clients need no change if he
  wants icons per row later. Icon order shrinks to 7 new: `animals`, `truck`, `tools`, `workplace`,
  `devices`, `services`, `megaphone`; reused: `employees` (Workers), `tag` (Other).
- **X2 → D4/D5:** a template carries `off: presetKey[]` (farm: office_rent, ai_services,
  cloud_hosting). The setup review shows them struck through; nothing is archived until Next.
  The offers read returns `off` entries the profile has and that have no expenses; the review's
  one write is `POST /v1/expense-categories/review { outcome, add: presetKey[], archive: categoryId[], restore: categoryId[] }`
  (replaces D6's separate call; offers/apply stays for the Suggested offer in the drawer).
- **X3 → D9/D10:** no New category row when the typed text matches a category in any language;
  the match shows under Matches. The 409 `existingId` stays as the race fallback.
- **X4 → D1:** Arabic «مصاريف الموظفين», group «الموظفون» (glossary).
- **X5 → D12:** "Assign to a customer" / «ربط بزبون» / «שיוך ללקוח»; the portal drawer's Client and
  «الفئة» labels change to Customer and «التصنيف» in MUT-2137 / MUT-2138.
- The word Group/مجموعة is taken by expense groups (MUT-266): group headers carry no noun; the New
  category field is labelled Under / ضمن / תחת.
- Arabic Next button is «التالي» (glossary), not «متابعة».

## Adversarial pass (plan-eng-review checklist, by the planner)

- *Salaries twin:* `employee_expenses` gets its own name keys; `presetNameKeys('salaries')` is
  unchanged. Test: a profile with only Employee expenses gets no payslip match and no VAT-at-risk
  salary treatment (MUT-2136 AC).
- *Arabic Salaries rename:* معاشات joins `RETIRED_TEMPLATES` so stored rows keep resolving to
  `salaries` and payslip matching keeps working on old profiles. Test with a stored معاشات row.
- *Twins across languages:* offers compare `presetNameKeys` including retired wordings and archived
  rows; an archived match is restored, never recreated. Test per language.
- *Profile type change* still replaces the list (D8) and resets `categoriesReviewedAt`; a test pins
  that the template's added entries are replaced too (no orphan farm rows on a personal profile).
- *Archive from review* on a category with expenses: archived, expenses keep it, the picker hides
  it, reports still show it (existing archive semantics). The review never deletes.
- *Concurrency:* the review write is one transaction with an Idempotency-Key; a second device's
  stale review re-reads offers and skips what now exists (no 409 for the person).
- *Old phones:* `group`, `icon`, `groupKey` are additive response fields; old phones ignore them.
  `existingId` on 409 is additive.
- *Local mode:* same server routes in the browser, so templates and review work signed out; the
  get-started step is hidden there as today.
- *Accountant:* reads groups and icons, never sees New category, never gets the review step;
  card map gains rows for new categories by id with no change (MUT-1164 AC6), test pins it.
- *Analytics privacy:* category names are never sent; only `place`, counts and template keys.
- *Flag:* `CATEGORY_SETUP` hides the client UI until both surfaces are ready; the server ships
  unflagged (additive) so the phone can build against it.

## Revision 2: Basel's answers (2026-12-18)

- Picks: form **A**, setup **A**, header **A**. Words approved (Review Desk `text-MUT-2136`). Rules approved:
  templates switch off what doesn't fit; icons on group headers only; work clothes and worker meals in
  Employee expenses; farm template for sheep.
- **Group order (his words: "general first, and specific (construction/animals/legal/accounting services) later"):**
  Workplace, Workers, Vehicles & transport, Tech, Services & fees, Marketing, then Animals, Farm upkeep,
  Legal & accounting (new specific group for the six law-firm entries; ar/he name on the Review Desk),
  then Other. `CATEGORY_GROUPS` carries `kind: general|specific`.
- Moments pass: brief `$OPS/state/claude-design/MUT-1402-category-groups/` (D1 workplace, D2 truck,
  D3 devices, D4 services, D5 megaphone, D6 animals, D7 tools, D8 scales; reuse `employees`, `tag`),
  inbox `mut-2136-1218125135`. Haptics on MUT-2203 (light impact on create/restore) and MUT-2204
  (selection click on the switch); none on the portal. MUT-2138, MUT-2139, MUT-2203, MUT-2205 build
  only after D1–D8 are picked (group headers never ship with a mix or placeholders).
- All eight tickets Planned.

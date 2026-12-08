# MUT-1404 wave 2: projects (MUT-1431) and one help pattern (MUT-1445, MUT-1432)

epic-ops ux-architect, 2026-12-08. Inputs: `research.md` (this folder), `../nav-shell/plan.md` (Revision 2, §13 Revision 3, D11/D17/D18 fixed), the support desk's help layout C+A (`plan/mut-1238:.claude/designs/mut-1238/ux.md` §4, decided), the code on this branch. Wireframes: `wireframes-projects.html` and `wireframes-help.html` in this folder (switcher A/B/C, ar/en, light/dark; desktop portal beside the Flutter phone).

Fixed and not reopened here: shell B (pill Home · Income · Expenses · Customers; ✦ Special a corner dropdown with Currency exchange and Groups→Projects; phone floating bar Income · Expenses · keypad · Customers · ✦ with ✦ as a sheet), Income views Owed · Received · To issue · Documents, Expenses views To review · Bills · Receipts · Needs receipt, the "?" + Help drawer + You › Help (C+A).

Principle names: the ux-architect's nine (1 Starts where they are … 9 Accessible) and Apple's eight (Purpose, Agency, Responsibility, Familiarity, Flexibility, Simplicity, Craft, Delight).

---

## Part 1. Projects (MUT-1431)

### 1.1 What the code says (read on this branch)

- **The matter is already a project.** `Project` (label ملف / matter / עניין) holds income (`Receivable.projectId`), payments (`Payment.projectId`), expenses (`Expense.projectId`), attachments, and is the required parent of `Agreement` (fees, instalments, retainers) and `FeeProposal`. It has `status` + `archivedAt` (archive exists), a `vatTreatment`, `customerId` **required** and one `currency` (ADR-218: its figures count only receivables in its own currency; Malafat and the phone read that one-currency summary shape; TD-273 records how to add per-currency blocks without a break).
- **Malafat-fed profiles** create matters from Malafat (`linked-required` capture rule: Received needs a Malafat-linked client). Their matters must keep a customer.
- **Expense groups** (`ExpenseGroup`): name, `startOn`/`endOn`, notes, overrides; no `customerId`, no currency, no income; membership is computed from dates. 0 portal pageviews in 90 days.
- **Arabic collision nobody has named yet:** the wave-1 domain map gives «الملف» to **both** the profile (the chip) and the matter. Today's copy already uses it for the profile in every empty state («لا مصاريف مسجّلة على هذا الملف بعد» = "on this profile") and for the matter in every drawer («الملف (اختياري)»). A person reading «الملف» in an expense drawer cannot tell "this business" from "this job". Any alternative that keeps the matter as «ملف» keeps that collision.
- **Group statuses today** are Upcoming / Ongoing / Past (from dates). With dates only informational, a project has two states: Active and Archived.

### 1.2 The three alternatives (whole ideas)

**A. One project** (recommended). Matters and groups become one object, **Project** (مشروع / Project / פרויקט, working word). Customer optional; dates optional and informational (no rule); one project per entry; the existing `ProjectPicker` widens to all projects (customer's first). Figures per currency: Income · Expenses · Left, and Owed. Fees (agreements) stay available only on a project with a customer. Groups migrate into projects. Learns from QuickBooks Projects (one field, tag old entries from the list), FreshBooks (profit summary + entries, archive), Wave/Daftra (internal job with no customer).
- Best at: one place to answer "did this job make money" (Purpose); one field, one word (Simplicity); fixes the «الملف» collision; nothing new to learn for people who use matters today (Familiarity: same picker, same place on the customer page).
- Costs: the matter's word changes from «ملف» to «مشروع» (Basel's copy call, §1.9 Q1); the project summary grows per-currency blocks (API shape Malafat and the phone read: additive, TD-273); the trip loses its automatic date rule (replaced by a suggestion, §1.9 Q3); an entry can't be in two projects.

**B. Projects beside matters.** Groups are renamed Projects and widened to income; they keep an optional date rule ("add what I log between these dates") and many projects per entry. Matters stay as they are (customer work, fees, one currency). Learns from Xero (Projects + tracking categories).
- Best at: no change for matter users; a trip still fills itself by date.
- Costs: two pickers on every Income/Expense/Payment drawer (Matter, Projects), and two answers to "which job was this for?" (research avoid #1, Xero's double-entry complaint); the «الملف» collision stays; a figure on a project and the same entry's matter can disagree with no rule which wins (Responsibility).

**C. Labels.** Light labels (وسم / Label / תווית), many per entry, on any entry; a label page is a filtered list with per-currency totals; groups become labels (their current members tagged). Matters untouched. Learns from Wave tags.
- Best at: flexible, cheap to build, no matter changes, no migration risk.
- Costs: labels have no lifecycle (no customer, no Owed, no archive meaning, no fees), so "did the job make money" is answered by the person's discipline, not the model; a label beside a matter is again two systems; totals of overlapping labels invite double counting (Responsibility); «وسم» reads cosmetic (research §5).

**Recommendation: A.** It is the only alternative where one question has one answer (Purpose, Simplicity), it reuses the picker, archive and customer-page section people already know (Familiarity), and it removes a word collision instead of adding a second system. B's only real advantage (date rule) comes back in A as a one-tap suggestion on the phone (principle 2 Nothing to set up, Agency: the person confirms). C is the smallest build but moves the work of keeping figures right onto the person.

### 1.3 Information architecture (A)

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| Project | مشروع / المشاريع | Project / Projects | פרויקט / פרויקטים | was matter (ملف/matter/עניין) and expense group (مجموعة) |
| Customer of a project | الزبون (اختياري) | Customer (optional) | לקוח (אופציונלי) | required on Malafat-fed profiles |
| No customer (shown on the page and picker) | بلا زبون | No customer | ללא לקוח | not a sub-type: "our website" and the trip are plain projects |
| Dates | من · إلى (اختياري) | From · To (optional) | מ־ · עד (אופציונלי) | shown on the page; drive only the phone suggestion |
| Left | الباقي | Left | נשאר | Income − Expenses, per currency |
| Fees (agreements) | الأتعاب | Fees | שכר טרחה | only on a project with a customer (unchanged model) |
| Archived | مؤرشف | Archived | בארכיון | `status`/`archivedAt` exist |

Where it lives:
- **✦ Special › Projects** (the row now named Groups). Opens `/p/:id/projects` (list). No pill slot.
- **Customer page**: section «المشاريع» / Projects replaces «الملفات» / Matters; same table, same Add.
- **Income and Expenses lists**: a filter chip "Project ▾" beside the view chips (a filter, not a view: the bar names a direction, views name a state, D1). From the project page, "See all" opens Income or Expenses filtered.
- **Drawers**: Income, Expense, Record payment, Settle, Redate keep the one "Project" field (the existing picker). Customer chosen → that customer's projects first, then projects with no customer; no customer chosen → all active projects; picking a project with a customer fills the customer (today's behaviour).
- **Reports**: no change in v1; the project page carries the figures. "By project" in Reports is a later ticket (§1.9 Q5).
- **Phone**: ✦ sheet › Projects → list → project screen; Capture gets a "Project" chip under the amount (beside the profile chip) opening the picker sheet; Recent's select mode gets "Add to project".
- **Paths**: `/p/:id/projects`, `/p/:id/projects/:projectId`; `/expenses/groups*` redirects (ADR-192 E1).

### 1.4 Journey (A)

- **First time, desktop.** Nour (designer) opens ✦ › Projects: empty list, one button "New project". Drawer: name, customer (optional), dates (optional). Saves "Café rebrand" for Lina Café. The page is empty: Add entries · Record income · Log expense. She picks "Add entries": Expenses list in select mode, filtered to Lina Café's and unassigned entries from the last 90 days; ticks three, "Add to Café rebrand", Undo toast.
- **First time, phone, a trip.** Basel opens ✦ › Projects › New: "Jordan trip", 12–19 Oct. On 12 Oct, Capture shows a quiet chip «Jordan trip?» under the amount: one tap attaches it, ignoring it attaches nothing (no auto rule).
- **Hundredth time.** Capture: the project chip remembers the last project for this profile until the entry is saved with a different one or the project's To date passes. Desktop: the customer page shows each project's Left per currency; the accountant at year end filters Expenses by project.
- **The migrated person.** On first visit after release, ✦ shows Projects where Groups was; their group is a project with the same name, dates and members; their matters are projects on the customer page under the new word. No announcement card (Calm; the moments budget is for features, not renames). The release note says it once.

### 1.5 Flows (A)

1. **New project** (list or customer page, drawer): Name (required, 120) · Customer (optional; prefilled from the customer page) · From/To (optional) · Currency for fees (shown only when a customer is chosen and the person adds fees later; not asked at creation). Save → project page. Errors: name empty (inline), name taken in this profile (inline "A project with this name exists"), 200 live projects (the group cap, kept: "200 projects is the limit. Archive one to add another.").
2. **Add an entry to a project** (drawer field): the Project field in the Income/Expense/Payment drawer; search; "New project" at the bottom of the list creates one inline with the typed name (no customer unless the drawer has one). Customer mismatch: picking a project of another customer while a customer is set → the field shows "This project is for Lina Café" with "Use Lina Café" (changes the drawer's customer) — no blocking error.
3. **Add many old entries**: from the project page "Add entries" or from Income/Expenses select mode ("Add to project ▾"). Entries already in another project show it in a column; moving them asks nothing: the toast says "3 added · 1 moved from App icons · Undo" (Undo, no confirm, principle 3).
4. **Remove from project**: row menu "Remove from project" or clear the field; Undo toast.
5. **Project page**: header (name, customer link or none, dates), figures per currency (Income · Expenses · Left; Owed with "See owed"), tabs-as-chips All · Income · Expenses, the entries, Fees section only with a customer. Actions: Record income, Log expense, Add entries, ··· (Edit, Archive).
6. **Archive**: ··· › Archive → the project leaves pickers and the active list, its entries keep their project; toast "Archived · Undo"; list footer "Archived (3)" opens them read-only with "Bring back". Delete only when empty ("Delete" in ···, no confirm, Undo).
7. **Migration (server, at release)**: each expense group → a project with no customer, same name, From/To = startOn/endOn, notes kept; its current members (window ∩ overrides) get `projectId` when they have none; an expense already on a matter keeps its matter; an expense in two groups goes to the group with the shorter window (most specific). Each matter → a project, unchanged. Counts logged; no person-facing step.

Edges: signed-out local mode (same routes over IndexedDB, same migration in the local store); firm submitter (sees Expenses only: the Project field shows only projects with no customer or the ones on entries they can see; no ✦ Projects row → §1.9 Q6); Malafat-fed profile (customer required on new projects, linked customers only; the word follows the same key); offline on phone (picker shows cached projects, "New project" queued with the entry); a project with entries in 3 currencies (three rows of figures, never summed, ADR-004); a currency with only expenses shows Income "—".

### 1.6 Phone (A)

✦ sheet row "Projects" → list (active, with Left per currency for the first currency and "+1" when more) → project screen (same figures, segmented All · Income · Expenses, entries, + button opens Capture with the project set). Capture: chip «Project» under the amount; tap → bottom sheet picker (search, recent 5, "New project"); trip suggestion chip when today is inside a no-customer project's dates. Recent: long-press → select → "Add to project". iPad: list + detail split (MUT-966 pattern).

### 1.7 State inventory (A)

| Screen | States |
|---|---|
| Projects list | loading (3 skeleton rows); empty ("No projects yet" + New project); active list; archived footer (n); load error (Retry); offline (phone: cached + "Offline") |
| Project page | loading; no entries (three actions); entries; one currency; several currencies; with customer (Owed, Fees); no customer (no Owed row, no Fees); archived (read-only banner "Archived" + Bring back); not found (redirect to list + toast) |
| Project field (drawers) | empty; customer's projects first; no projects ("New project" only); mismatch hint; archived project on an old entry (shown, not pickable for new ones) |
| Add entries (select mode) | none selected (button disabled); n selected; some in another project (column); done toast + Undo; error (nothing changed, Retry) |
| Capture chip (phone) | none; set; suggested (dated project today); queued offline |
| New project drawer | empty; name error; duplicate name; cap reached; saving; save error |

### 1.8 Copy deck (projects)

**The name is a separate decision (Basel).** مجموعة and קבוצה read as people (Splitwise), and "shared" wording is reserved for profile and accountant access, so neither is used.

| Candidate | ar | he | en | For | Against |
|---|---|---|---|---|---|
| **1 (recommended)** | مشروع | פרויקט | Project | a job with a client and an end, also an internal job or a trip; everyday word | collides with the store keyword «مشروع صغير» (a small business) on the landing and store pages, not in the app; in-app context (a picker on an entry) disambiguates |
| 2 | ملف | תיק | Project / File | today's matter word | already the profile («على هذا الملف»); תיק reads as a client case |
| 3 | بند عمل | פרויקט | Job | specific to paid work | wrong for a trip or "our website"; unfamiliar as a noun for owners |

Recommendation: **مشروع / פרויקט / Project**, and keep «مشروع» out of store keyword copy for a small business (use «عمل صغير» / «مصلحة» there) — a housekeeper note, not a UI change. The wireframes use مشروع as the working word.

Keys `hosted.projects.*` (portal) and `projects_*` (ARB). Hebrew drafts for a Hebrew speaker's review.

**A (and the shared keys for B)**

| key | ar | en | he |
|---|---|---|---|
| projects.title | المشاريع | Projects | פרויקטים |
| projects.special.row | المشاريع | Projects | פרויקטים |
| projects.new | مشروع جديد | New project | פרויקט חדש |
| projects.empty | لا مشاريع على هذا الملف بعد | No projects on this profile yet | אין פרויקטים בפרופיל הזה עדיין |
| projects.active / archived | نشط · مؤرشف | Active · Archived | פעיל · בארכיון |
| projects.field | المشروع | Project | פרויקט |
| projects.fieldPlaceholder | اختر مشروعاً | Choose a project | בחרו פרויקט |
| projects.name | الاسم | Name | שם |
| projects.customer | الزبون (اختياري) | Customer (optional) | לקוח (אופציונלי) |
| projects.from / to | من · إلى | From · To | מ־ · עד |
| projects.income | الدخل | Income | הכנסות |
| projects.expenses | المصاريف | Expenses | הוצאות |
| projects.left | الباقي | Left | נשאר |
| projects.owed | المستحق | Owed | חוב פתוח |
| projects.fees | الأتعاب | Fees | שכר טרחה |
| projects.addEntries | أضف قيوداً | Add entries | הוספת רשומות |
| projects.addTo | أضف إلى مشروع | Add to project | הוספה לפרויקט |
| projects.added | أُضيف {n} · نُقل {m} من {project} | {n} added · {m} moved from {project} | נוספו {n} · הועברו {m} מ־{project} |
| projects.remove | أزل من المشروع | Remove from project | הסרה מהפרויקט |
| projects.archive | أرشفة | Archive | העברה לארכיון |
| projects.archived | مؤرشف | Archived | בארכיון |
| projects.archivedList | المؤرشفة ({n}) | Archived ({n}) | בארכיון ({n}) |
| projects.bringBack | أعِده | Bring back | החזרה |
| projects.undo | تراجع | Undo | ביטול |
| projects.forCustomer | هذا المشروع لـ{customer} | This project is for {customer} | הפרויקט הזה של {customer} |
| projects.useCustomer | استخدم {customer} | Use {customer} | להשתמש ב־{customer} |
| projects.suggest | {project}؟ | {project}? | {project}? |
| projects.err.nameTaken | يوجد مشروع بهذا الاسم | A project with this name exists | כבר יש פרויקט בשם הזה |
| projects.err.cap | الحد ٢٠٠ مشروع. أرشف واحداً لتضيف آخر. | 200 projects is the limit. Archive one to add another. | המגבלה היא 200 פרויקטים. העבירו אחד לארכיון כדי להוסיף. |
| projects.seeAll | عرض الكل | See all | הצגת הכול |
| projects.noCustomer | بلا زبون | No customer | ללא לקוח |

Renamed by A (the matter keys keep their key names, values change): «ملف/الملفات» → «مشروع/المشاريع», "matter" → "project", «עניין» → «פרויקט»; e.g. `income.matter` «المشروع (اختياري)», `income.errors.matterCurrency` is removed (no currency lock on new income), `client.noMatters` → «لا مشاريع لهذا الزبون بعد» / "No projects for this customer yet".

**B only**

| key | ar | en | he |
|---|---|---|---|
| projects.rule | أضف ما أسجّله بين هذين التاريخين | Add what I log between these dates | להוסיף מה שאני רושם בין התאריכים |
| projects.fieldMany | المشاريع | Projects | פרויקטים |
| (matter keys unchanged) | الملف | Matter | עניין |

**C only**

| key | ar | en | he |
|---|---|---|---|
| labels.title | الوسوم | Labels | תוויות |
| labels.field | وسوم | Labels | תוויות |
| labels.new | وسم جديد | New label | תווית חדשה |
| labels.empty | لا وسوم بعد | No labels yet | אין תוויות עדיין |
| labels.add | أضف وسماً | Add label | הוספת תווית |
| labels.total | المجموع | Total | סה״כ |

### 1.9 Open product questions (each with a recommendation)

1. **Q1 The word.** مشروع / Project / פרויקט everywhere (matters too), or keep «ملف» for everything? → **مشروع**. «ملف» is also the profile (wave-1 map); the memory rule was "not «القضية»", and مشروع honours its intent (not legal-specific). Basel's call (copy that changes UX).
2. **Q2 Left = billed or received?** → **billed income − expenses**, with Owed shown beside it so cash is visible. Matches accrual (MUT-1277 ledger) and what an accountant asks.
3. **Q3 Losing the date rule.** → No automatic membership; a project's dates only drive a one-tap suggestion on Capture (phone) and the default filter in "Add entries". Agency + Calm; avoids entries silently joining.
4. **Q4 Currency lock on matters (ADR-218).** → Drop the lock for new entries; a project's currency becomes the default only for fees. Project summary gains per-currency blocks (TD-273's additive shape) so Malafat and the phone keep reading the old field for the project's currency. Needs an ADR override log (technical, planner).
5. **Q5 Reports by project.** → Not in v1 (the project page is the report). Ticket it behind usage.
6. **Q6 Firm submitters.** → They can attach their expense to a project with no customer that the owner created; they don't see ✦ Projects or figures. Confirm with the firm model (MUT-298).
7. **Q7 Phone "last project" stickiness.** → Remember per profile until a save with another project or the To date passes; never across profiles.
8. **Q8 Delete.** → Only an empty project can be deleted; otherwise Archive.

---

## Part 2. One help pattern (MUT-1445, MUT-1432, with MUT-1419)

### 2.1 Fixed pieces

- "?" in every page and drawer header (desktop) and in the phone app bar opens the **Help drawer** (decided C+A): that page's guides as rows, then "Ask for help". You › Help is the second door. Not re-proposed.
- Empty pages are the only place a guide entry appears: desktop only (≥ 760 px), once per page, dismissible, never on a page with data, never on the same page view as a TipCard (moments budget, MUT-1222).
- Phone empty pages show only the ways to act.

### 2.2 Which guide each page offers (real ids)

| Page | Guide | Why / caveat |
|---|---|---|
| Income | `issue-first-invoice` «إصدار أول فاتورة» when invoicing is on; else `record-income-and-expenses` «تسجيل الدخل والمصروفات» | **Caveat:** record-income-and-expenses' steps start "Open Capture" (phone-shaped); the desktop entry needs portal steps or a portal variant (content ticket) |
| Expenses | `receipts-by-email` «الإيصالات بالبريد» | `scan-a-receipt` is `surfaces: phone, web`, not portal (MUT-1398 debt). Forwarding from Gmail is a desktop act. When the email tile is shown, the guide row still adds value (verify + add address), no duplicate copy |
| Customers | **none** on the empty page (gap): no step guide adds a customer or reads a statement; `owed-and-payments` is about income and stays in the Help drawer | content gap: a "Add your customers" guide (housekeeper) |
| Reports | `see-where-your-money-went` «اعرف أين ذهب مالك ومن دفع» | its ifStuck already describes the empty state |
| Projects (MUT-1431) | **none** (gap): the empty Projects list shows status + one action only | a projects guide after MUT-1431 ships (housekeeper) |
| Bills, Needs receipt views | **none** (gap) | `books-check-after-upload` fits Needs receipt later; no bills guide |

Rule: where a page has no fitting guide, the empty page shows its status line and its actions with no guide entry; the "?" Help drawer still lists any guides near the page plus Ask for help.

Hebrew: guide files carry `he` only for the website (types.ts); the portal is ar/en/he (ADR-354), so the Hebrew portal would show English guide titles in the guide row and the Help drawer → content ticket to add `he` (§2.9 Q3).

### 2.3 The three alternatives

**A. Actions + one quiet guide row** (recommended; the moments-designer's shape on MUT-1432). The empty page shows the ways to act as 2–3 tiles (Expenses = MUT-1419's chooser: Type it · Scan on your phone (QR) · Send by email (address + Copy)); under them one row: [guide icon] guide title · ×. Click opens GuideDrawer (`?guide=`); × hides it for good.
- Best at: Simplicity (the actions are the page; the guide is one line, secondary by order and weight), Calm, and it's the same row in every page (Familiarity). Smallest build: one `EmptyGuideRow` + the prompts key.
- Costs: easy to miss (by design).
- Learns from: Xero/Linear empty states (action first, one doc link).

**B. Guide card.** A card with the guide's hero placeholder, its title and "Start" opening GuideDrawer; the actions below it.
- Best at: discoverability; reuses guide heroes (art exists per guide).
- Costs: the card is the loudest thing on an empty page, ahead of the action the person came to do (Purpose, principle 8); a second card on Home's Get started duplicates it; heavier for a dismissible thing.
- Learns from: Notion/Canva empty-state onboarding cards.

**C. First steps inline.** The guide's first 2–3 steps listed on the empty page, each with its action button (a mini walkthrough, no overlay); collapses after the first entry.
- Best at: does and teaches in one place (principle 1).
- Costs: steps are sentences (Basel's no-explainer rule); duplicates guide content in a second format to maintain in three languages; a checklist feels like work (research: checklists >5 overwhelm; even 3 adds weight).
- Learns from: Appcues-style checklists, Stripe's setup steps.

**Recommendation: A.** The empty page's job is the first entry; A keeps that first (Simplicity, Purpose), the guide one line away for those who want it (Agency), and nothing to read (principle 8). B spends the page on a picture; C writes the guide twice.

### 2.4 Where things sit (A)

- Desktop page head: title · grow · page actions · "?" (icon button, 44 px, label «مساعدة» for screen readers).
- Empty body: tiles (2–3) → guide row. The guide row renders only when: width ≥ 760, page empty, `users.prompts['emptyGuide.<page>']` not stopped, no TipCard shown on this page this session, the guide exists for the profile (invoicing gate), signed in or out (signed-out: localStorage key, try/catch).
- With data: list as today; "?" in the head; no guide row, ever (also not when the person deletes back to empty after dismissing).
- Phone: app bar title · "?"; empty body = ways to act only (Expenses: Scan · Type it · Email address with Copy; Income: Record income; Customers: Add customer; Reports: Log an expense, Record income).
- Help drawer (both): title «مساعدة · ‹page›», guide rows for the page (surface-filtered), then "Ask for help". Phone: sheet from the "?".

### 2.5 Journey

- **First time, desktop, month end.** Empty Expenses: three tiles. She copies the email address, forwards five receipts from Gmail; the row "Receipts by email" sat under the tiles; she never needed it. Next visit: To review has 5; the page has data; no row.
- **First time, phone, shop queue.** Expenses: Scan button; nothing else. "?" in the app bar if stuck.
- **Hundredth time.** No guide rows anywhere (pages have data). "?" is the only door, page-aware.

### 2.6 Flows

1. Guide row click → GuideDrawer opens over the page; closing returns to the empty page; the row stays (opening is not dismissing) until × or the first entry. Analytics: `empty_guide_opened {page, guideId}`, `empty_guide_dismissed`.
2. × → row collapses (height animates to 0, cross-fade under reduced motion), toast "Hidden · Undo" (5 s). Server: `users.prompts['emptyGuide.<page>'] = stop` (ADR-383 policy: once ever).
3. First entry saved on that page → page has data; row gone; no prompts write needed.
4. TipCard shows on the page (MomentsProvider slot) → the row is not rendered that session.
5. "?" → Help drawer; guides rows; "Ask for help" → Ask drawer (MUT-1238).

### 2.7 State inventory

| Surface | States |
|---|---|
| Empty page (desktop) | tiles + guide row; tiles only (dismissed / tip shown / narrow width / guide gated); loading (skeleton, no row); error (page error, no row) |
| Guide row | default; hover/press; opened (stays); dismissed (Undo toast); signed-out (local key) |
| Page with data | list; "?" in head; no row |
| Help drawer | guides for the page + Ask; no guides for the page (Ask only); signed out (Ask with email, per MUT-1238) |
| Phone empty | ways to act only; offline (actions that need the network show "Offline") |
| Phone Help sheet | guides (phone surface) + Ask |

### 2.8 Copy deck (help)

Word rules (housekeeper, Confluence 37715970): people see **Guide** (الدليل / מדריך) for a step guide, **Help** (مساعدة / עזרה) for the "?", **Tips** (نصائح / טיפים) for moments. Never "walkthrough", "tour", "moment" or "budget" in UI. Empty states keep today's shape: one status line + the actions (no explainer sentence).

| key | ar | en | he |
|---|---|---|---|
| help.entry (aria) | مساعدة | Help | עזרה |
| help.drawer.title | مساعدة · {page} | Help · {page} | עזרה · {page} |
| help.ask | اطلب المساعدة | Ask for help | בקשת עזרה |
| emptyGuide.dismiss (aria) | إخفاء | Hide | הסתרה |
| emptyGuide.hidden | أُخفي | Hidden | הוסתר |
| emptyGuide.undo | تراجع | Undo | ביטול |
| guideCard.start (B) | ابدأ | Start | התחלה |
| ways.type | اكتبه | Type it | הקלדה |
| ways.scan | امسح على الهاتف | Scan on your phone | סריקה בטלפון |
| ways.email | أرسل بالبريد | Send by email | שליחה במייל |
| ways.copy | نسخ | Copy | העתקה |
| income.record | سجّل دخلاً | Record income | רישום הכנסה |
| income.issue | أصدر مستنداً | Issue a document | הפקת מסמך |
| customers.add | أضف زبوناً | Add customer | הוספת לקוח |
| reports.log | سجّل مصروفاً | Log an expense | רישום הוצאה |
| income.empty.title (new) | لا دخل مسجّل على هذا الملف بعد | No income recorded on this profile yet | אין הכנסות רשומות בפרופיל הזה עדיין |
| expenses.empty.title (exists) | لا مصاريف مسجّلة على هذا الملف بعد | No expenses recorded on this profile yet | אין הוצאות רשומות בפרופיל הזה עדיין |
| clients.empty.title (exists, MUT-1433 words) | لا زبائن على هذا الملف بعد | No customers on this profile yet | אין לקוחות בפרופיל הזה עדיין |
| reports.empty.period (exists) | لا شيء مسجّل في {period} | Nothing logged in {period} | לא נרשם דבר ב־{period} |

Guide titles come from the guide files (not i18n keys).

### 2.9 Open product questions

1. **Q1 Does the guide row count against the moments budget?** → No: it is passive, not a moment; it only yields to a TipCard on the same page.
2. **Q2 Income guide when invoicing is off.** → `record-income-and-expenses`, after a content ticket adds portal steps (today's steps begin on the phone's Capture).
3. **Q3 Hebrew guide text on the portal.** → Add `he` to the guides shown in the portal (a content ticket); until then show the English title in the Hebrew portal rather than hide the row.
4. **Q4 Guide row when the Get started card on Home offers the same guide.** → Show both; they are different pages and Get started is Home only.
5. **Q5 Portal at phone width (< 760 px).** → Treated as phone: no guide row.

---

## 3. Decisions (principle named)

| # | Decision | Principle / research |
|---|---|---|
| P1 | One object (A) over two systems | Simplicity, Purpose; Xero double-entry complaint |
| P2 | One project per entry; move with Undo, no confirm | Fewest decisions (3), Agency |
| P3 | Dates suggest, never auto-add | Agency, Calm (5); trips still start where they are (1) on Capture |
| P4 | Figures per currency, never summed; "Left" is billed − spent | ADR-004, Responsibility |
| P5 | Projects in ✦ and on the customer page, filter chip on lists (not a view) | Familiarity; D1 bar = direction, views = state |
| P6 | Help = actions first, one quiet guide row | Simplicity, Says only what's needed (8) |
| P7 | Guide row desktop-only, once, server-stored dismiss | Flexibility (desktop = deep work), Calm |
| P8 | Placeholders only for art: `[guide icon]` = the guide's existing hero (`guide-*-hero`) scaled, or a Claude Design icon; `[QR]` = the live QR (MUT-1419) | Craft, never invent art |

## 4. Notes for the planner (framing)

- "Project nearly exists as the matter" is right, but the matter also owns **fees** (Agreement, FeeProposal require `projectId`) and Malafat-fed matters. A must keep fees as a customer-project feature and keep Malafat matters customer-required; that keeps A safe.
- The **«الملف» collision** (profile and matter) is a stronger reason for A than groups' low usage; put it in the Basel item.
- A changes an API shape Malafat and the phone read (project summary currency): additive per-currency blocks, ADR-218 override log, bug-fixer-list item (API contract other apps use).
- Help: Customers has no fitting step guide (owed-and-payments is about income), so its empty page carries none; the gap goes to the housekeeper. Projects also have none.
- Help: two of the four suggested guides don't fit the desktop as written (record-income-and-expenses is phone-shaped; scan-a-receipt isn't a portal guide). Content tickets, not design blockers.

# MUT-1404 wave 2: projects (MUT-1431) and one help pattern (MUT-1445, MUT-1432)

epic-ops ux-architect, 2026-12-08. Inputs: `research.md` (this folder), `../nav-shell/plan.md` (Revision 2, §13 Revision 3, D11/D17/D18 fixed), the support desk's help layout C+A (`plan/mut-1238:.claude/designs/mut-1238/ux.md` §4, decided), the housekeeper's word rules (Confluence 37715970), the code on this branch and the Flutter ARB files. Wireframes: `wireframes-projects.html` and `wireframes-help.html` (A opens by default; B and C stay reachable; ar/en, light/dark; desktop portal beside the Flutter phone).

**Basel's picks (2026-12-08 09:51): projects A (one Project, including the additive project-summary API change); name مشروع / Project / פרויקט everywhere, replacing «ملف» for matters; help A (actions + one quiet guide row).**

**Pending with Basel (not blocking; the design uses the recommendation):**
- **P-a** Firm submitters pick only no-customer projects.
- **P-b** Left = billed income − expenses, per currency, with Owed beside it.
- **P-c** The guide row also hides when the person has switched Tips off.

Fixed and not reopened: shell B (pill Home · Income · Expenses · Customers; ✦ Special corner dropdown; phone floating bar Income · Expenses · keypad · Customers · ✦ as a sheet), Income views Owed · Received · To issue · Documents, Expenses views To review · Bills · Receipts · Needs receipt, the "?" + Help drawer + You › Help (C+A).

Principle names: the ux-architect's nine (1 Starts where they are … 9 Accessible) and Apple's eight (Purpose, Agency, Responsibility, Familiarity, Flexibility, Simplicity, Craft, Delight) plus Apple's tactical rules (feedback, wayfinding, grouping & mapping, spatial consistency, reduced motion).

---

## Part 1. Projects (MUT-1431): A, one project (chosen)

### 1.1 What the code says

- **The matter is already a project.** `Project` holds income (`Receivable.projectId`), payments, expenses, attachments, and is the required parent of `Agreement` (fees, instalments, retainers) and `FeeProposal`. It has `status` + `archivedAt`, a `vatTreatment`, `customerId` **required** and one `currency` (ADR-218; Malafat and the phone read that one-currency summary; TD-273 describes the additive per-currency shape).
- **Malafat-fed profiles** create matters from Malafat (`linked-required`). Their projects keep a required, linked customer.
- **Expense groups**: name, `startOn`/`endOn`, notes, overrides; no customer, currency or income; membership computed from dates; statuses Upcoming/Ongoing/Past. 0 portal pageviews in 90 days. The phone has a trip row, `captureJoinsGroup` ("joins Jordan trip") and Recent's "Add to group…".
- **«الملف» meant two things**: the profile («لا مصاريف مسجّلة على هذا الملف بعد» = "on this profile") and the matter («الملف (اختياري)»). The pick ends that: «الملف» stays the profile only.

### 1.2 The model (A)

One object, **Project** (مشروع / Project / פרויקט). Customer optional (required on Malafat-fed profiles); dates optional and informational; **one project per entry**; two states, **Active** and **Archived**. The existing picker widens to every active project. Figures per currency, never summed: Income (with Owed under it), Expenses, Left. Fees (agreements, fee proposals) only on a project with a customer. Groups and matters migrate into projects.

**Not chosen.** B (groups widened to projects beside matters, date rule, many per entry) cost two pickers on every drawer and two answers to one question. C (labels) had no lifecycle and invited double counting. Both stay reachable in the wireframe page for the record.

### 1.3 Information architecture

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| Project / Projects | مشروع / المشاريع | Project / Projects | פרויקט / פרויקטים | replaces matter (ملف/matter/עניין) and expense group (مجموعة/group/קבוצה) |
| Customer of a project | الزبون (اختياري) | Customer (optional) | לקוח (אופציונלי) | required on Malafat-fed profiles |
| No customer | بلا زبون | No customer | ללא לקוח | "Our website", the trip: plain projects, no sub-type |
| Dates | من · إلى (اختياري) | From · To (optional) | מ־ · עד (אופציונלי) | drive only the phone suggestion and "Add entries" default range |
| Left | الباقي | Left | נשאר | per currency, only where the currency has income (P-b pending) |
| Fees | الأتعاب | Fees | שכר טרחה | only with a customer |
| States | نشط · مؤرشف | Active · Archived | פעיל · בארכיון | |

Where it lives:
- **✦ Special › Projects** (the row that was Groups) → `/p/:id/projects`. No pill slot; the ✦ corner is lit while on a project page reached from it.
- **Customer page**: section «المشاريع» / Projects replaces «الملفات» / Matters; lists all that customer's projects (not only those with fees), Left per currency, "+ New project" prefilled with the customer.
- **Income and Expenses lists**: a "Project ▾" filter chip after the view chips (a filter, not a view; D1).
- **Drawers**: the one "Project" field in Income, Expense, Record payment, Settle, Redate (the existing picker).
- **Reports**: no change in v1 (the project page is the report).
- **Phone**: ✦ sheet › Projects → list → project screen; Capture's "Project" chip beside the profile chip; Recent select mode "Add to project…".
- **Paths**: `/p/:id/projects`, `/p/:id/projects/:projectId`; `/expenses/groups*` redirects to the project made from that group (ADR-192 E1).

### 1.4 Journey

- **First time, desktop.** Nour opens ✦ › Projects: "No projects on this profile yet" + New project. Drawer: Name, Customer (optional), From/To (optional). She saves "Café rebrand" for Lina Café and lands on its page: one primary action (Record income), "Add entries" beside it. "Add entries" opens Expenses in select mode filtered to Lina Café's and unassigned entries of the last 90 days (or the project's dates); she ticks three, "Add to Café rebrand", toast with Undo.
- **First time, phone, a trip.** Basel creates "Jordan trip", 12–19 Oct, from ✦ › Projects › New. On 12 Oct Capture shows a dashed chip «رحلة الأردن؟»; one tap attaches it; ignoring it attaches nothing.
- **Hundredth time.** Capture's chip remembers the last project per profile until a save with another project or the project's To date passes; never across profiles. The customer page shows each project's Left per currency. At year end the accountant filters Expenses by project.
- **Migrated person.** ✦ shows Projects where Groups was; the group is a project with its name, dates and members; matters show under the new word. No announcement card (Calm); the release note says it once.

### 1.5 Flows

1. **New project** (drawer, from the list, the customer page or the picker's "New project"): Name (required, 120) · Customer (optional; prefilled from the customer page or the drawer that opened it) · From/To (optional). Save → project page (from the picker: back to the drawer with the project set). Errors inline: empty name; "A project with this name exists"; cap "200 projects is the limit. Archive one to add another."
2. **Add an entry from its drawer**: Project field. With a customer set: that customer's projects, then projects with no customer, then "New project"; other customers' projects are found only by search, and picking one shows "This project is for Lina Café · Use Lina Café" (no blocking error). With no customer: all active projects, most recent first. Picking a customer project fills the customer.
3. **Add many old entries**: project page "Add entries" or select mode on Income/Expenses → "Add to project ▾" (searchable). The menu says before acting how many of the selected are in another project ("1 is in App icons"); after: toast "3 added · 1 moved from App icons · Undo". No confirm (Undo).
4. **Remove**: row menu "Remove from project" or clear the field; Undo toast.
5. **Project page**: crumb of origin (Projects › or Customers › Orbit Labs ›); name; customer link or "No customer"; dates. Actions: primary "+ Record income" (with a customer) or "+ Log expense" (no customer), secondary "Add entries", ⋯ (Edit, Archive, Delete when empty), "?". Per-currency blocks: Income, Owed · See owed (indented under Income), Expenses, Left; a currency with no income shows Expenses only. Chips All · Income · Expenses over the entries. Fees section only with a customer.
6. **Archive**: ⋯ › Archive → leaves pickers and the active list, entries keep it; toast "Archived · Undo"; "Archived (n)" under the list opens read-only rows with Bring back. Delete only an empty project (no confirm, Undo).
7. **Migration (server, at release)**: group → project with no customer (same name, From/To, notes), members = window ∩ overrides; a member already on a matter keeps its matter; an expense in two groups goes to the shorter window (tie: newer group). Matters → projects unchanged.

Edges: signed-out local mode (same routes and migration over IndexedDB); firm submitter (P-a: picks only no-customer projects, no ✦ Projects row, no figures); Malafat-fed (customer required and linked; "Choose a customer first to add a project"); phone offline (cached projects, "New project" queued with the entry); several currencies (one block each); archived project on an old entry (shown, not offered for new ones); a project with no entries (the three ways to fill it).

### 1.6 Phone

✦ sheet row "Projects" → list (name, customer or "No customer", dates, Left of the first currency + "+n", Owed tag) → project screen (blocks per currency as on desktop, All · Income · Expenses, entries; + button opens Capture with the project set, kind Income on a customer project, Expense otherwise). Capture: "Project" chip → bottom sheet picker rising from the chip (search, this customer's / recent projects, New project). Suggestion chip when exactly one active no-customer project's dates cover today and the chip is empty; two or more → no suggestion. Recent: long-press → select → "Add to project…". iPad: list + detail split (MUT-966).

### 1.7 State inventory

| Screen | States |
|---|---|
| Projects list | loading (3 skeleton rows); empty (status + New project); active; archived footer (n); error (Retry); phone offline (cached + "Offline") |
| Project page | loading; no entries (Add entries + primary); entries; one / several currencies; currency with no income (Expenses only); with customer (Owed, Fees); no customer; archived (read-only banner + Bring back); not found (back to the list + toast) |
| Project field | empty; customer's projects first; no projects (New project only); other customer's project picked (hint + Use customer); archived on an old entry |
| Select mode | none selected (disabled); n selected; some in another project (count in the menu); done toast + Undo; error (nothing changed, Retry) |
| Capture chip (phone) | none; set; suggested (dashed, "?"); queued offline |
| New project drawer | empty; name error; duplicate; cap reached; saving; save error |

### 1.8 Copy deck (final for A)

New keys `hosted.projects.*` (portal) and `projects*` (ARB). Hebrew strings are drafts for a Hebrew speaker's review.

| key | ar | en | he |
|---|---|---|---|
| projects.title / special.row | المشاريع | Projects | פרויקטים |
| projects.new | مشروع جديد | New project | פרויקט חדש |
| projects.empty | لا مشاريع على هذا الملف بعد | No projects on this profile yet | אין פרויקטים בפרופיל הזה עדיין |
| projects.field | المشروع | Project | פרויקט |
| projects.fieldPlaceholder | اختر مشروعاً | Choose a project | בחירת פרויקט |
| projects.name | الاسم | Name | שם |
| projects.customer | الزبون (اختياري) | Customer (optional) | לקוח (אופציונלי) |
| projects.noCustomer | بلا زبون | No customer | ללא לקוח |
| projects.from / to | من · إلى | From · To | מ־ · עד |
| projects.income | الدخل | Income | הכנסות |
| projects.owed | المستحق | Owed | חוב פתוח |
| projects.seeOwed | عرض المستحق | See owed | הצגת החוב |
| projects.expenses | المصاريف | Expenses | הוצאות |
| projects.left | الباقي | Left | נשאר |
| projects.fees | الأتعاب | Fees | שכר טרחה |
| projects.active / archived | نشط · مؤرشف | Active · Archived | פעיל · בארכיון |
| projects.addEntries | أضف قيوداً | Add entries | הוספת רשומות |
| projects.addTo | أضف إلى مشروع | Add to project | הוספה לפרויקט |
| projects.inOther | {n} منها في {project} | {n} is in {project} / {n} are in {project} | {n} מהן ב־{project} |
| projects.added | أُضيف {n} · نُقل {m} من {project} | {n} added · {m} moved from {project} | נוספו {n} · הועברו {m} מ־{project} |
| projects.remove | أزل من المشروع | Remove from project | הסרה מהפרויקט |
| projects.archive | أرشفة | Archive | העברה לארכיון |
| projects.archivedToast | أُرشف {name} | {name} archived | {name} הועבר לארכיון |
| projects.archivedList | المؤرشفة ({n}) | Archived ({n}) | בארכיון ({n}) |
| projects.bringBack | أعِده | Bring back | החזרה |
| projects.delete | حذف | Delete | מחיקה |
| projects.undo | تراجع | Undo | ביטול |
| projects.forCustomer | هذا المشروع لـ{customer} | This project is for {customer} | הפרויקט הזה של {customer} |
| projects.useCustomer | استخدم {customer} | Use {customer} | להשתמש ב־{customer} |
| projects.suggest | {project}؟ | {project}? | {project}? |
| projects.suggestA11y | مشروع مقترح: {project} | Suggested project: {project} | פרויקט מוצע: {project} |
| projects.seeAll | عرض الكل | See all | הצגת הכול |
| projects.err.nameRequired | أعطِ المشروع اسماً | Give the project a name | יש לתת לפרויקט שם |
| projects.err.nameTaken | يوجد مشروع بهذا الاسم | A project with this name exists | כבר יש פרויקט בשם הזה |
| projects.err.endBeforeStart | لا يمكن أن تسبق النهاية البداية | The end can't be before the start | הסיום לא יכול להיות לפני ההתחלה |
| projects.err.cap | الحد ٢٠٠ مشروع. أرشف واحداً لتضيف آخر. | 200 projects is the limit. Archive one to add another. | המגבלה היא 200 פרויקטים. העבירו אחד לארכיון כדי להוסיף. |
| projects.err.loadFailed | تعذّر تحميل مشاريعك. | Couldn't load your projects. | לא ניתן לטעון את הפרויקטים שלכם. |
| projects.err.generic | تعذّر الحفظ. حاول مرة أخرى. | Couldn't save. Try again. | השמירה נכשלה. נסו שוב. |

**Renames, portal (`src/hosted/i18n/{ar,en,he}.json`), key by key** (en "client" → "customer" follows MUT-1433):

| key | ar | en | he |
|---|---|---|---|
| hosted.filters.matter | المشروع | Project | פרויקט |
| hosted.client.matters | المشاريع | Projects | פרויקטים |
| hosted.client.matterColumns.matter | المشروع | Project | פרויקט |
| hosted.client.noMatters | لا مشاريع لهذا الزبون بعد. | No projects for this customer yet. | אין עדיין פרויקטים ללקוח זה. |
| hosted.matters.add | إضافة مشروع | Add project | הוספת פרויקט |
| hosted.matters.addFailed | تعذّرت إضافة المشروع. حاول مجدداً. | Couldn't add the project. Try again. | לא ניתן להוסיף את הפרויקט. נסו שוב. |
| hosted.matters.needsClient (Malafat-fed only) | اختر زبوناً أولاً لإضافة مشروع. | Choose a customer first to add a project. | בחרו לקוח לפני הוספת פרויקט. |
| hosted.receivables.columns.matter | المشروع | Project | פרויקט |
| hosted.payments.allocations.matter | المشروع | Project | פרויקט |
| hosted.expenses.drawer.matter | المشروع | Project | פרויקט |
| hosted.expenses.drawer.matterPlaceholder | ابحث عن مشروع | Search for a project | חיפוש פרויקט |
| hosted.expenses.errors.projectNotFound | هذا المشروع لم يعد متاحاً | This project is no longer available | הפרויקט הזה אינו זמין עוד |
| hosted.expenses.errors.projectCustomerMismatch | هذا المشروع تابع لزبون آخر | This project belongs to another customer | הפרויקט הזה שייך ללקוח אחר |
| hosted.expenses.move.field.matter | المشروع | Project | פרויקט |
| hosted.income.matter | المشروع (اختياري) | Project (optional) | פרויקט (אופציונלי) |
| hosted.income.matterPlaceholder | اختر مشروعاً | Choose a project | בחירת פרויקט |
| hosted.income.errors.matterNotFound | هذا المشروع غير موجود في هذا الحساب | This project isn't on this profile | הפרויקט הזה אינו נמצא בפרופיל זה |
| hosted.income.errors.matterMismatch | هذا المشروع تابع لزبون آخر | This project belongs to another customer | הפרויקט הזה שייך ללקוח אחר |
| hosted.income.errors.matterRequiredOwed (Malafat-fed) | اختر المشروع | Choose the project | בחירת הפרויקט |
| hosted.ledger.statement.csv.cols.matter | المشروع | Project | פרויקט |
| hosted.vatSummary.matter | المشروع | Project | פרויקט |

Removed (portal): `hosted.income.errors.matterCurrency` (no currency lock on income), `hosted.expenses.move.field.groups` (one field), the `hosted.groups.*` page keys (≈150, pages removed) and `hosted.groups.tabGroups` (wave 1 already moved it). Unchanged on purpose: `hosted.client.matterColumns.{agreed,posted,paid,outstanding,status}` (fee columns), `hosted.profiles.typeGroup`, `hosted.you.groups.*`, `hosted.booksCheck.groupsLabel` (unrelated "group").

**Renames, phone (`lib/presentation/l10n/app_{ar,en,he}.arb`)**:

| key | ar | en | he |
|---|---|---|---|
| captureOwedNeedsMatter | المستحق يحتاج إلى مشروع | Owed needs a project | חוב פתוח דורש פרויקט |
| capturePickMatter | اختر المشروع | Choose a project | בחירת פרויקט |
| captureNoMatter | بلا مشروع | No project | ללא פרויקט |
| captureCreateMatterFailed | تعذّر إنشاء هذا المشروع. حاول مرة أخرى. | Couldn't create this project — try again | יצירת הפרויקט נכשלה — נסו שוב |
| detailsClientMatter | الزبون · المشروع | Customer · project | לקוח · פרויקט |
| detailsClientMatterSemantics | الزبون والمشروع، {value} | Customer and project, {value} | לקוח ופרויקט, {value} |
| recentEditMatterNotFound | لم يعد هذا المشروع موجودًا. اختر مشروعًا آخر. | This project no longer exists. Choose another. | הפרויקט הזה כבר לא קיים. בחרו אחר. |
| recentEditMatterOtherClient | هذا المشروع لزبون آخر. اختر من جديد. | This project belongs to another customer. Choose again. | הפרויקט הזה שייך ללקוח אחר. בחרו שוב. |
| expenseMoveFieldMatter | المشروع | Project | פרויקט |
| receiptReviewClientRefused | لا يمكن استخدام ذلك الزبون أو المشروع هنا. اختر غيره. | That customer or project can't be used here. Pick another. | לא ניתן להשתמש בלקוח או בפרויקט הזה כאן. בחרו אחר. |
| statementCsvColMatter | المشروع | Project | פרויקט |
| recentActionAddToGroup → recentActionAddToProject | إضافة إلى مشروع… | Add to project… | הוספה לפרויקט… |
| recentAddedToGroup → recentAddedToProject | أُضيف إلى {name} | Added to {name} | נוספה ל־{name} |
| recentNoGroupsToAdd → recentNoProjectsToAdd | لا مشاريع أخرى على هذا الملف. | No other projects on this profile. | אין פרויקטים אחרים בפרופיל הזה. |
| groupsTitle → projectsTitle | المشاريع | Projects | פרויקטים |
| groupsNew → projectsNew | مشروع جديد | New project | פרויקט חדש |
| groupsLoadFailed → projectsLoadFailed | تعذّر تحميل مشاريعك. | Couldn't load your projects. | לא ניתן לטעון את הפרויקטים שלכם. |
| groupsCreatedSnack → projectsCreatedSnack | أُنشئ المشروع | Project created | הפרויקט נוצר |
| groupFormName / groupFormSave / groupErrorConflict / groupErrorGeneric / groupReload / groupMoreCurrencies | reused as `projectForm…` with the same values | | |
| groupFormNameHint → projectFormNameHint | رحلة عمّان | Amman trip | נסיעה לעמאן |
| groupErrorNameRequired → projectErrorNameRequired | أعطِ المشروع اسمًا | Give the project a name | יש לתת לפרויקט שם |

Removed (phone): `captureMatterCurrencyMismatch`, `captureFailedCurrencyMismatch` (no lock), `captureJoinsGroup` (no auto rule; replaced by the suggestion chip), `expenseMoveFieldGroups`, `groupsPickGroup`, the date-window group strings (`groupsStatus*`, `groupsStillGoing`, `groupsDays`, `groupDayNumber`, `groupOutside`, `groupLeftOut*`, `groupBefore/AfterTrip`, `groupActionLeaveOut/BringBack`, `groupMenuEndToday`, `groupEndedTodaySnack`, `groupErrorRangeTooLong`, `groupFormStillGoing`, `groupFormLastDay`, `tripRow*`, `groupDay*Hint`, `groupDayLabel`). The by-day / by-category summary strings (`groupByDay`, `groupByCategory`, `groupPerDay`, `groupApprox*`) are kept only if the project screen keeps a by-category view (not in v1: removed). Unchanged on purpose: `profileMalafatNote` (describes Malafat's own words), `groupFormProfile` (= profile), the reminders/books-check/account `…Group` keys (unrelated).

**Name, store side (housekeeper note):** «مشروع صغير» means a small business in store and landing copy; use «عمل صغير» / «مصلحة» there so the word stays one thing.

### 1.9 Product questions

Decided in the pick: the name; one project per entry; the additive summary change. Pending with Basel (design uses the recommendation): **P-a**, **P-b** (top of this file). Decided here (technical or within the pick): no automatic date membership (suggestion only); currency lock dropped for new entries, project currency = fee currency only; no Reports breakdown in v1; delete only when empty; migration rules in §1.5.7.

---

## Part 2. One help pattern (MUT-1445, MUT-1432, with MUT-1419): A, actions + one quiet guide row (chosen)

### 2.1 Fixed pieces

- "?" at the **end** of every page header and beside ✕ in every drawer (desktop), in the phone app bar: opens the Help drawer (C+A): this page's guides as rows, then "Ask for help". You › Help is the second door.
- Words people see: **Guide** (الدليل / מדריך), **Help** (مساعدة / עזרה), **Tips** (نصائح / טיפים). Never tour, walkthrough, moment, budget.

### 2.2 The pattern

An empty page shows its status line (today's shape) and the ways to act as tiles; on desktop, under them, one row: [guide icon] + the Guide's title + × (hide). The row shows only when **all** hold: width ≥ 760 px; the page is empty and loaded; the person hasn't hidden it (`users.prompts['emptyGuide.<page>']`, ADR-383, once ever; signed out: a local key in try/catch); no Tips card on this page this session; the guide exists for the profile; (P-c pending) Tips switched on. With data: never (and not again if the page empties later). Phone: ways to act only.

**Not chosen.** B (guide card with hero art and Start) put the loudest thing ahead of the first action. C (first steps inline) wrote each guide twice, as sentences.

### 2.3 Guide per page (real ids)

| Page | Guide on the empty page (desktop) | Help drawer (desktop: portal surface) | Help sheet (phone: phone surface) |
|---|---|---|---|
| Income | `issue-first-invoice` when invoicing is on; else none until `record-income-and-expenses` has portal steps (its steps start "Open Capture") | issue-first-invoice, owed-and-payments, invoices-issued-elsewhere | record-income-and-expenses, owed-and-payments |
| Expenses | `receipts-by-email` (`scan-a-receipt` isn't a portal guide, MUT-1398) | receipts-by-email, books-check-after-upload, record-income-and-expenses | scan-a-receipt, share-a-bank-text |
| Customers | **none** (gap: no step guide adds a customer) | owed-and-payments | owed-and-payments |
| Reports | `see-where-your-money-went` | see-where-your-money-went, see-what-you-kept | see-what-you-kept |
| Projects | **none** (gap until a projects guide exists) | none → Ask only | none → Ask only |

Gaps for the housekeeper: an "Add your customers" guide, a projects guide, portal steps for record-income-and-expenses, `he` text on portal guides (until then the Hebrew portal shows the English title).

### 2.4 Ways to act per page

| Page | Desktop tiles (one primary) | Phone |
|---|---|---|
| Income | Record income (primary) · Issue a document (when invoicing is on) | + Record income (opens the keypad on Income) |
| Expenses (MUT-1419) | Type it (primary) · Scan on your phone (live QR) · Send by email (address + Copy) | Scan a receipt (primary) · Type the amount · the email address with Copy |
| Customers | Add customer | + Add customer |
| Reports | Log an expense (primary) · Record income; the period picker stays in the header | + Log an expense (Account › Reports) |

### 2.5 Journey

- **First time, desktop, month end.** Empty Expenses: status line and three tiles. She copies the address and forwards five receipts from Gmail; the Receipts by email row sat under the tiles. Next visit: To review has 5; no row.
- **First time, phone, a shop queue.** Expenses: Scan a receipt first; nothing to read. "?" if stuck.
- **Hundredth time.** Pages have data; no rows anywhere; "?" is the only door.

### 2.6 Flows

1. Row click → GuideDrawer slides from the end edge over the page; closing returns focus to the row; the row stays (opening isn't hiding) until × or the first entry. Events `empty_guide_opened {page, guideId}`, `empty_guide_hidden`.
2. × → the row collapses in place (height + opacity, critically damped; cross-fade under reduced motion); focus moves to the first tile; toast "Hidden · Undo" (5 s); server write after the toast ends (Undo cancels it).
3. First entry saved → the page has data; no row.
4. A Tips card on the page (MomentsProvider) → no row this session.
5. "?" → Help drawer → a guide row opens the guide; "Ask for help" opens the Ask drawer (MUT-1238).

### 2.7 State inventory

| Surface | States |
|---|---|
| Empty page, desktop | status + tiles + row; tiles only (hidden, Tips card shown, Tips off [P-c], narrow width, no guide for the page, guide gated); loading (skeleton, no row); error (page error, no row) |
| Guide row | default; hover/press; opened (stays); hidden (Undo toast); signed out (local key) |
| Page header | empty: title + "?" (Reports keeps its period picker); with data: title + actions + "?" |
| Page with data | list; no row |
| Help drawer | page guides + Ask; no guides (Ask only); signed out (Ask with email, MUT-1238) |
| Phone empty | ways to act; offline (network actions say "Offline") |
| Phone Help sheet | phone-surface guides + Ask; none (Ask only) |

### 2.8 Copy deck (final for A)

| key | ar | en | he |
|---|---|---|---|
| help.entry (aria) | مساعدة | Help | עזרה |
| help.drawer.title | مساعدة · {page} | Help · {page} | עזרה · {page} |
| help.ask | اطلب المساعدة | Ask for help | בקשת עזרה |
| emptyGuide.hide (aria) | إخفاء الدليل | Hide guide | הסתרת המדריך |
| emptyGuide.open (aria) | افتح الدليل: {title} | Open guide: {title} | פתיחת המדריך: {title} |
| emptyGuide.hidden | أُخفي | Hidden | הוסתר |
| emptyGuide.undo | تراجع | Undo | ביטול |
| ways.type | اكتبه | Type it | הקלדה |
| ways.scan | امسح على الهاتف | Scan on your phone | סריקה בטלפון |
| ways.email | أرسل بالبريد | Send by email | שליחה במייל |
| ways.copy | نسخ | Copy | העתקה |
| ways.scanPhone | امسح إيصالاً | Scan a receipt | סריקת קבלה |
| ways.typePhone | اكتب المبلغ | Type the amount | הקלדת הסכום |
| income.record | سجّل دخلاً | Record income | רישום הכנסה |
| income.issue | أصدر مستنداً | Issue a document | הפקת מסמך |
| customers.add | أضف زبوناً | Add customer | הוספת לקוח |
| reports.log | سجّل مصروفاً | Log an expense | רישום הוצאה |
| income.empty.title (new) | لا دخل مسجّل على هذا الملف بعد | No income recorded on this profile yet | אין הכנסות רשומות בפרופיל הזה עדיין |
| expenses.empty.title (exists) | لا مصاريف مسجّلة على هذا الملف بعد | No expenses recorded on this profile yet | אין הוצאות רשומות בפרופיל הזה עדיין |
| clients.empty.title (exists, MUT-1433 words) | لا زبائن على هذا الملف بعد | No customers on this profile yet | אין לקוחות בפרופיל הזה עדיין |
| reports.empty.period (exists) | لا شيء مسجّل في {period} | Nothing logged in {period} | לא נרשם דבר ב־{period} |

Guide titles come from the guide files, not i18n keys.

---

## 3. Decisions (principle named)

| # | Decision | Principle / research |
|---|---|---|
| D1 | One object for matters and groups | Simplicity, Purpose; Xero double-entry complaint |
| D2 | One project per entry; moves with Undo, no confirm | Fewest decisions (3), Agency |
| D3 | Dates suggest, never auto-add; suggestion only when exactly one project fits | Agency, Calm (5), Starts where they are (1) |
| D4 | Per-currency blocks; Left only where there is income; Owed under Income | ADR-004, Responsibility, grouping & mapping |
| D5 | ✦ + customer page + filter chip, no pill slot | Familiarity; D1 of the shell (bar = direction, views = state) |
| D6 | Empty page = status + actions + one quiet guide row (desktop) | Simplicity, Says only what's needed (8) |
| D7 | Guide row once, server-stored, yields to Tips | Calm, Flexibility (desktop = deep work) |
| D8 | "?" at the end of every header, beside ✕ in drawers | Familiarity (same place everywhere), wayfinding |
| D9 | Art only as labelled placeholders: `[guide icon]` (a small guide glyph: moments-designer brief), `[QR]` (live code, MUT-1419), empty-list art (existing MUT-1430 empty-state art or a Claude Design still) | Craft; never invent art |

---

## 4. Notes for the planner

- Malafat-fed projects keep a required, linked customer; fees stay customer-project only. The Flutter `captureOwedNeedsMatter` rule (Owed needs a project) must be checked: if it applies beyond Malafat-fed profiles, Owed would now accept any project, including one with no customer, which can't carry Owed. Recommendation: Owed needs a customer, not a project; the project stays optional (technical, planner).
- The summary change is additive (`byCurrency`), old single-currency fields kept for Malafat and old phones.
- Help: Customers and Projects carry no guide entry (gaps listed in §2.3).

---

## 5. apple-design pass (after the pick)

Run on both chosen designs. "Applied" = in this document and the wireframes; none of these changes what Basel picked.

### Projects (A)

| # | Finding | Principle | Fix | Status |
|---|---|---|---|---|
| 1 | The project header had three equal buttons (Add entries, Log expense, Record income) | Simplicity (hierarchy: one obvious next step) | one primary (Record income on a customer project, Log expense otherwise), Add entries secondary, the rest in ⋯ | applied |
| 2 | Owed sat in its own card, apart from the currency it belongs to | Grouping & mapping | Owed indented under Income inside its currency block, with See owed | applied |
| 3 | A cost-only currency (our website, the trip) showed a red negative "Left" | Calm, Responsibility | a currency with no income shows Expenses only; the list shows Expenses for it | applied |
| 4 | The picker listed other customers' projects while a customer was set, inviting a mismatch | Simplicity (fewest decisions) | hidden; search still finds them, with the "Use {customer}" hint | applied |
| 5 | "Add to project" moved entries out of another project with no warning before acting | Feedback (status before the action) | the menu says "1 is in App icons"; toast with Undo after | applied |
| 6 | The project page didn't say where the person came from | Wayfinding | crumb of origin (Projects › / Customers › Orbit Labs ›); ✦ lit when reached from ✦; Back returns there | applied (ux); wireframe shows the Projects crumb |
| 7 | The suggested chip said "suggested" only by its dashed border; 34 pt target | Accessible (9), contrast of meaning | "?" in the text, VoiceOver label "Suggested project: …", 44 pt hit area | applied |
| 8 | Two dated no-customer projects could both claim today | Purpose, Calm | suggest only when exactly one fits | applied |
| 9 | Picker and sheets: origin | Spatial consistency | desktop popover anchored under the field; phone sheet rises from the chip and returns to it; archived row collapses in place, Bring back restores in place | applied (spec) |
| 10 | "?" position varied by page | Familiarity | end of every header, beside ✕ in drawers | applied |
| 11 | Select mode, row collapse, sheet | Reduced motion (§14) | cross-fades under reduced motion; critically damped springs otherwise | applied (spec) |
| 12 | Deleting a project with entries | Agency (forgiveness) | Delete only when empty; Archive with Undo; no confirm dialogs | applied |

### Help (A)

| # | Finding | Principle | Fix | Status |
|---|---|---|---|---|
| 1 | The empty page repeated its primary action in the header and in the tile | Simplicity | while empty, the header shows only the title and "?" (Reports keeps its period picker) | applied |
| 2 | × was 32 px with no label | Accessible (44 pt targets, VoiceOver) | 44 px, label "Hide guide" | applied |
| 3 | The row could flash in during the skeleton and push the tiles | Craft, Calm | the row appears with the page content, never during loading | applied (spec) |
| 4 | Hiding: where focus and the row go | Spatial consistency, Feedback | row collapses in place (cross-fade under reduced motion), focus to the first tile, "Hidden · Undo" | applied (spec) |
| 5 | GuideDrawer origin | Spatial consistency | slides from the end edge like every drawer; closing returns focus to the row | applied (spec) |
| 6 | A guide's hero art scaled to 32 px would be illegible | Craft | a small guide glyph is needed: placeholder `[guide icon]` for the moments-designer's brief, never the hero scaled | noted for the brief |
| 7 | One primary per empty page | Simplicity | Expenses: Type it on desktop, Scan a receipt on the phone; others as §2.4 | applied |

### Items that would change what Basel picked

**None.** Every finding above refines A within his pick. P-a, P-b and P-c stay pending as he left them.

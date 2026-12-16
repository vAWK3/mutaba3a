# SYSTEM_OVERVIEW.md — Mutaba3a (متابعة)

> **Last Updated**: 2026-02-09
> **Version**: 0.0.48
> **Status**: Production (Beta)
>
> **2026-10-26 (MUT-445, ADR-203):** MTB3A is iOS, Android and the web portal. The desktop apps and the free local web app at `/app` are retired; the website (`dist-web`) is the landing, privacy and terms only. Sections below that describe the local app (Dexie, the `/app` routes, the drawers, onboarding) are history.

---

## 1. Product Vision

**Mutaba3a** (متابعة, Arabic for "follow-up") is a **privacy-first, offline-only** mini CRM and finance tracker designed for freelancers, consultants, and small service businesses operating in multi-currency environments (USD/ILS/EUR, plus JOD for income/expense entry).

### Core Philosophy
- **Privacy by Design**: the local app has zero telemetry, no cloud dependency, and data never leaves the device. Only the landing page (cookieless) and, after opt-in, the portal and the phone app send anonymous usage counts (ADR-090). The server, portal, landing and phone send content-free error reports to Sentry EU (ADR-091)
- **Offline-First**: Full functionality without internet; moving data to another device is an explicit JSON backup and restore
- **Desktop-First UX**: Feels like a tool/cockpit, not a website; drawer-first interactions
- **Multi-Currency Native**: Track income/expenses in original currencies; FX conversions explicit
- **No Sync**: Device-to-device sync (LAN, `.msync` bundles) was retired in MUT-73 (ADR-053), and local↔hosted sync is off the roadmap. A local profile and a hosted profile never exchange data

### Target Users
- Freelancers managing multiple clients and projects
- Consultants tracking billable work
- Small businesses that bill outside the app and track who owes what here (document generation retired, MUT-145)
- Users in regions with privacy concerns or unreliable internet

---

## 2. Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           Presentation Layer                             │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────────┐   │
│  │   Pages     │ │  Drawers    │ │   Modals    │ │   Components    │   │
│  │ (Routes)    │ │ (Forms)     │ │ (Alerts)    │ │   (UI Kit)      │   │
│  └──────┬──────┘ └──────┬──────┘ └──────┬──────┘ └────────┬────────┘   │
│         └────────────────┴──────────────┴─────────────────┘            │
│                                  │                                      │
├──────────────────────────────────┼──────────────────────────────────────┤
│                           State Layer                                    │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────┐     │
│  │ TanStack Query  │  │    Zustand      │  │   URL State         │     │
│  │ (Server State)  │  │  (UI State)     │  │ (Filters/Drawers)   │     │
│  └────────┬────────┘  └────────┬────────┘  └──────────┬──────────┘     │
│           └────────────────────┴─────────────────────┘                  │
│                                  │                                      │
├──────────────────────────────────┼──────────────────────────────────────┤
│                          Repository Layer                                │
│  ┌─────────────────────────────────────────────────────────────────┐   │
│  │  Storage-Agnostic API (clientRepo, projectRepo, transactionRepo) │   │
│  │  Abstracts Dexie now, designed for SQLite swap in Tauri         │   │
│  └─────────────────────────────────┬───────────────────────────────┘   │
│                                    │                                    │
├────────────────────────────────────┼────────────────────────────────────┤
│                          Storage Layer                                   │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────┐     │
│  │     Dexie       │  │  JSON Backup    │  │   File System       │     │
│  │  (IndexedDB)    │  │ (export/restore)│  │  (Tauri fs plugin)  │     │
│  └─────────────────┘  └─────────────────┘  └─────────────────────┘     │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

The sync layer (HLC, op-log, conflict resolver, bundles, LAN server) that sat
below this diagram was deleted in MUT-73 (ADR-053); Dexie v21 dropped its eight
tables.

The repository layer is one registry, `getRepositories()` (`src/db/provider.ts`,
23 slots including the whole-database `dataset` and the sample `demoData`).
Outside `src/db` nothing touches Dexie except `initDatabase()` at startup;
ESLint enforces it (MUT-47, ADR-071).

### Layer Responsibilities

| Layer | Responsibility | Key Technologies |
|-------|---------------|------------------|
| **Presentation** | UI rendering, user interactions | React 19, CSS Variables |
| **State** | Data fetching, caching, UI state | TanStack Query, Zustand, URL |
| **Repository** | Business logic, data access abstraction | Custom Repo pattern |
| **Storage** | Persistence, indexing | Dexie (IndexedDB) |

---

## 3. Data Model

### Core Entities

```
┌──────────────┐       ┌──────────────┐       ┌──────────────┐
│    Client    │──────<│   Project    │──────<│ Transaction  │
│              │ 1:N   │              │ 1:N   │              │
│ - name       │       │ - name       │       │ - kind       │
│ - email      │       │ - field      │       │ - status     │
│ - phone      │       │ - notes      │       │ - amount     │
│ - notes      │       │              │       │ - currency   │
└──────────────┘       └──────────────┘       │ - dueDate    │
                                              │ - paidAt     │
                                              └──────────────┘
                                                     │
                              ┌─────────────────────┬┴─────────────────────┐
                              │                     │                       │
                       ┌──────▼──────┐                             ┌───────▼──────┐
                       │  Document   │                             │   Expense    │
                       │ (retained)  │                             │              │
                       │ - type      │                             │ - vendor     │
                       │ - number    │                             │ - category   │
                       │ - items[]   │                             │ - receipt    │
                       │ - status    │                             │              │
                       └─────────────┘                             └──────────────┘
```

### Key Relationships

| Entity | Relationships | Notes |
|--------|--------------|-------|
| **Client** | Has many Projects, Transactions | Root entity for billing |
| **Project** | Belongs to Client, has many Transactions | Scopes work |
| **Transaction** | Belongs to Client, Project; links to Document | kind: income/expense, status: paid/unpaid |
| **Document** (retained) | Rows from before MUT-145; nothing renders them | Retained table only (ADR-029/066): backup + profile export/import |
| **BusinessProfile** | Has many Documents, Expenses | Multi-identity support |
| **Expense** | Belongs to BusinessProfile, has Receipts | Profile-scoped costs |

### Currency Model (Non-negotiable)
1. **Always store original amount + currency** (amountMinor in cents)
2. **Reports are per-currency by default** (separate USD/ILS/EUR totals)
3. **"All Converted" is optional** and must show FX source/date

### Receivable Logic
- **Hosted API (MUT-589, ADR-255):** `GET /v1/expenses/{id}/move-preview?profileId=` and `POST /v1/expenses/{id}/move {profileId, expectedVersion}` move a saved expense, with every receipt on it, to another of the person's profiles: same id, fields mapped by name (category by name, then preset, then Other; vendor found or created; client and matter cleared; VAT only on a firm), every change listed first and answered as applied; receipts copied then re-homed in one transaction (ADR-228's pattern). Owner of the source only; never a Malafat-fed profile. Portal: Move in the expense drawer and on a filed receipt card (`MoveExpenseDrawer`).
- **Payment accounts (MUT-1472 ADR-482, MUT-1606 ADR-488, MUT-1639 ADR-501):** `payment_accounts` is the one per-profile entity for cards (last 4, optional issuer) and bank accounts; "how was it paid" names one through `paymentAccountId`. Cheques, cheque books and feeds attach to it in the cheque release (not wired).
- **Hosted API (MUT-483, ADR-227):** `GET /v1/summaries/period?from&to&currency` (API key with `summaries:read`, or a session) gives per currency billed, credited, received (payments − reversals) and the balance at the start and end of the period: the customer statement's lines summed across clients plus clientless payments, so `change = billed − received − credited` and the closing balance meets the organization summary. The statement's line rule lives in `server/src/statements/lines.ts`, read by both. Closed months still move when something is dated into them.
- **Hosted API (MUT-444, ADR-226):** `POST /v1/agreements/{id}/correct` (with a preview) corrects a fixed or contingency agreement's terms after posting in one write: every line replaced, each billed charge credited on its own date and reposted there, payments moved to the new charges oldest first (the rest unallocated), a `CORRECTION` supplement row. Billed lines keep their count and triggers. Allocation rows a correction moves are released (`releasedAt`), never edited; every reader counts live rows. A matter's `posted` leaves out a replaced charge.
- **Hosted API (MUT-443, ADR-225):** `POST /v1/payments/{id}/correct` (with a preview) corrects a recorded payment in one write: the original reversed with a reason code (`reversalReasonCode`) and the corrected payment recorded with `replacesPaymentId`, or nothing; idempotent, token-checked, API key only, only payments the key recorded.
- **Hosted API (MUT-479, ADR-224):** a fee proposal may store a full draft agreement (FIXED with any schedule, CONTINGENCY, RETAINER); `approve/preview` and `approve` take the full body with a preview token, so a retainer or a 30/70 split is approved, not withdrawn and recreated. Retainer proposals stay out of the summary's `proposed` total.
- **Hosted API (MUT-481, ADR-223):** payments carry the legal receipt's `receiptNumber` (set on create or later with `PUT /v1/payments/{id}/receipt-number`, kept through a correction, filterable, shown on statement lines).
- **Hosted API (MUT-480, ADR-222):** `POST /v1/agreements/{id}/reduce` (with a preview) lowers a fixed fee in one write: unbilled installments first, then credits with a reason code on its open receivables; the agreement detail shows `credited` and `effectiveTotal`.
- **Hosted API (MUT-478, ADR-217):** every receivable carries a `CHG-YYYY-NNNN` number, and `GET /v1/customers/{id}/statement` is the customer's ledger card (charges, credits, payments, reversals, running balance), computed per request from the rows.
- **Receivable** = Transaction with `kind='income'` AND `status='unpaid'`
- **Overdue** = Receivable AND `dueDate < today`
- **Mark Paid / Record Payment are the same flow (ADR-038)**: both open
  `PartialPaymentDrawer` (prefilled to the full remaining balance for Mark
  Paid). `IncomeDrawer`'s fast-add-as-Received path writes a `PaymentRecord`
  too (`transactionRepo.createReceivedIncome`, MUT-60) — every Received entry
  is record-backed regardless of which flow created it. `receivedAmountMinor`,
  `status` and `paidAt` are recalculated from the records — `paidAt` is the
  *latest record's* date, defaulting to today but overridable to record a
  payment that happened earlier; `occurredAt` always stays the earned date.
  Future-dated payments are rejected. Reachable from a primary button on every
  unsettled income row (`RecordPaymentButton`) and from the row kebab's "Mark
  Paid" entry — both open the same dated drawer, never a dateless shortcut
- **Record payment leads with what's left (MUT-86 / ADR-047)**: the drawer's
  title names the balance ("Record Payment · ₪3,550 left"), one large amount
  is prefilled with it, and a live line says "Paid in full" or "₪1,775 still
  owed" as the user types (MUT-5 strict parsing, Arabic-Indic digits). Date
  reads "Today ›" and notes sit behind "+ Add note". One primary button
  records and closes, so open → Record Payment settles the entry for today
  ("Paid? Two taps."). The future-date rule is one helper,
  `isFuturePaymentDate` in `lib/dates.ts`, shared with the repository
- **Overpayment is rejected** — the sum of a transaction's payments can never
  exceed its amount (ADR-030). No entry is ever locked: document locks were
  removed with document generation (MUT-145, ADR-067)
- **Owed Now** = remaining balance of unpaid, non-deleted, non-archived income,
  per currency, overdue part split out — one helper, `summarizeOwedByCurrency`
  (ADR-033), for every screen that shows it. Home and the Clients list sum the
  same entries (those recorded in the business), so their figures are equal
  (ADR-049)
- **A client's payment history** = its `PaymentRecord`s plus one derived
  `entry` row per income whose received amount no record covers (ADR-033).
  Since MUT-60 (TD-029, resolved), every new Received create and every
  CSV-imported paid row is record-backed from the start, and a Dexie v23
  upgrade backfilled existing data — the `entry` row now exists only for
  pre-v23 data a fresh install or an already-migrated database never produces

---

### Words (MUT-2025, ADR-567)
Every word a person reads comes from `docs/i18n/glossary.md` / `glossary.json` (ar, en, he). Documents use the Tax Authority's names (Transaction invoice, Tax invoice, Tax invoice/receipt, Credit note; IL pack 1.3.0 prints them, older documents keep theirs). Business profiles read To collect / Collected / To pay; personal profiles keep Owed / Received. `npm run i18n:glossary` (part of `npm run lint`) reports every replaced variant and fails on the swept terms per surface.

## 4. Feature Map

### Implemented (v0.0.48)

- **What's new (MUT-24 / ADR-151)**: after an update the app shows the new versions' notes once, from `release-notes.json` (en + ar), until dismissed. Settings › About reopens them. A fresh install never sees them. `make release-web` refuses a version without notes, commits `release-notes.json` with the version bump, and the web tag carries them.
- **Home (MUT-8 / ADR-036)** — `/` answers how much am I owed, who is late, and what came in. Owed now is the largest figure, per currency, over every receivable in the profile. Needs attention lists overdue items and items due within 7 days, oldest first. Recent payments shows the last 10 across clients, including income saved as received. Every row opens its client. **MUT-82 (ADR-055):** each Needs attention row has an always-visible Record Payment that opens the payment drawer in place (remaining amount, today). A payment that settles the row slides it out while Owed now changes in the same render (both read one receivables query); a partial payment keeps the row with its new amount; a toast offers Undo, which deletes that payment record so the entry is recalculated exactly (one Undo at a time; it outlives the screen). The client cell is a keyboard-reachable link. A new install that skipped onboarding sees one action, Add income. The forecast strip, month actuals and guidance feed are gone, and MUT-58 deleted the money-event read side only they used (`useMoneyEventQueries`, `moneyEventRepository`, and the refresh every write path ran for it). The `moneyEventVersions` sync table stayed then (ADR-029); MUT-73 dropped it with the other sync tables in Dexie v21 (ADR-053).
- **All businesses (MUT-89 / ADR-051)** — a lens on the owed screens only, Home and Clients (routes tagged `staticData.owedLens`). With two or more businesses the switcher lists "All businesses" there.
  - **What it shows:** Owed now per currency across every live business, never summed, and a business tag on each row. Unassigned records and archived businesses stay out.
  - **It sticks:** every other screen keeps working in one concrete business, the *working business* (the last one picked), and coming back to Home shows All again. Picking a business turns it off.
  - **Creating from All asks which business:** the Income drawer and the Add menus do.
  - **State and gating:** `profileStore` (working business + `allBusinesses`, persisted) and an unsaved `useOwedScreenStore` (`onOwedScreen`, synced from the route). Home and Clients read `useOwedLens`. AppShell's `BusinessesGate` mounts pages only once the businesses have loaded, so no page ever reads with a blank business.
- **Clients index (MUT-7 / ADR-035, MUT-83 / ADR-049, MUT-84 / ADR-050)** — `/clients` answers "who owes me, and who is late".
  - **Strip:** the client count and Owed now. Owed now equals Home's for every currency.
  - **Columns:** Client · Owed Now (per currency, or Settled) · Overdue (per currency, with the oldest item's age) · Last Payment (date and amount, or Never paid) · Last Activity.
  - **One business only:** every figure counts only the active business's entries. A client created in another business is listed here when it has an entry here.
  - **All businesses (MUT-89, ADR-051):** with the lens on, the list counts every live business. Each row names the businesses its entries are in (a shared client shows each), and the muted rows come one per business, each opening Income in its own business.
  - **Muted rows:** what belongs to no listed client shows as "No client · N entries" and "Archived clients · N", always last. Each opens `/income` filtered to those unpaid entries.
  - **Order:** owed now descending by default, ranked by today's exchange rate with nothing shown converted. Click a header to sort.
  - **Clicks and search:** a row opens the profile. A search narrows the list and hides the muted rows. The search and sort are one model in the URL (`?q=&sort=&dir=`), kept on `/clients/:id` and by every client link.
  - **Split view (MUT-84):** `/clients` is a layout route (`ClientsLayout`) over the list and `/clients/:id`. From `BREAKPOINTS.clientsSplit` (1280 px) an open client sits beside the list, which narrows to a 360 px column (Client and Owed now); Arabic mirrors the columns. Narrower windows keep the full-page profile. The panes are never remounted by a resize, and the list never by a client switch. On a wide window ↑/↓ walk the clients (the profile follows; muted rows skipped; the walk replaces history, the first open pushes). Enter or → (← in Arabic) enters the profile; Escape or ← (→) returns. The open client's link is `aria-current="page"`, and a status line announces a change. The layout owns the one top bar.
- **Income (`/income`)** — the income list. Its filters (period, status tab, search, and client scope `none` / `archived`) are one model in the URL, so a link can open it filtered (MUT-83).
  - **The What column (MUT-62).** Columns: date · What · client · project · status · amount; the project is hidden on a compact table.
    - What shows each entry's title, the work record (MUT-5), under the client profile's label ("What" / "العمل"). An untitled or blank entry shows a dash.
    - The title is cut to one line. It is a button that opens the entry, and when cut, hover and keyboard focus show the full title (`TruncatedTitle`).
    - Search already matched titles in `transactionRepo.list`, so a title word finds its entry through the URL's `q`.
    - Rows are shaped once per result (`toIncomeRow`), and the columns are one stable list (`incomeColumns`).
    - The project page's Transactions tab has the same column.
    - The client profile still says "Untitled" (TD-076).
- **Adding income (MUT-5 / ADR-039)**: the income drawer is the work record.
  - **Fast path:** "What did you do?" (focused), the amount (currency prefix, LTR in Arabic, Arabic-Indic digits accepted, ambiguous input or a symbol naming another currency refused) and the client. Title, Tab, amount, Tab, client, Enter, Enter saves, even while a new client is still being created.
  - **More details:** status, due date, currency (USD/ILS/EUR/JOD — JOD accepts up to 3 decimal places, the others 2), date, project, notes and the profile. Its summary line names the defaults in use. A new entry starts in its profile's currency.
  - **Typed client:** a client name typed but not picked either matches exactly and is picked, or blocks the save with a message.
  - **Edits never rewrite payment data.** An entry with recorded payments shows status and currency read-only, and the repository enforces the same rules.
  - **Typeahead keyboard contract:** one contract serves every picker.
  - **Offline (ADR-040):** local reads and saves run whether or not the device is online; only the live FX rate waits for the network.
  - **App frame (MUT-79):** nothing floats over content. The live FX rate is a top-bar readout (`$1 = ₪3.06 ▾`) with a popover showing the rates, their source, date and Refresh. The Light/Dark/System toggle sits beside Settings in the sidebar footer. The Mac-app offer (Mac browsers only, until dismissed) and the desktop update bar sit in flow at the bottom of the main area.
- **Client profile (MUT-3 / ADR-033)** — `/clients/:id` (beside the list on a wide window, full page otherwise, MUT-84) is one page with no tabs answering the three questions: the header's **Owed now** (largest figure, per currency, overdue part called out), **Work and billing** (the client's income entries — the entry is the work record — with project as a tag, its own date/status/search filters and the row actions: Record payment, Mark paid, duplicate), and **Payments** (full history, newest first, each labelled with what it paid for; a recorded payment opens the payment drawer, money saved on the entry opens the entry). (The retainers card below Payments left with the local Retainers area, MUT-226.)
- **Drawer motion (MUT-80 / ADR-044)**: every drawer (local and portal) renders the shared `DrawerFrame`. It springs in from its edge, follows a horizontal drag with a rubber band, and dismisses on a release past half (projected momentum); a press catches it mid-motion. Closing is immediate: the exit is an inert snapshot sliding out along the same edge (mirrored in RTL; cross-fades under reduced motion). Focus is trapped while open and returns to the trigger. `motion@13.4.4` is a dependency.
- **Unassigned records (2026-10-11)**: records saved without a `profileId` show in no profile's lists. `OrphanedRecordsBanner` (AppShell) counts them with `runIntegrityCheck`; its **Review now** opens `OrphanedRecordsDrawer` in place, which lists the clients, projects, income and expenses involved and assigns them all to the default profile or one by one, each starting on its linked client's profile. "Unassigned" is defined once (`isOrphaned`, `src/db/orphanedRecords.ts`). Clients and Projects no longer open a modal by themselves. Locked income entries can't be assigned yet (TD-035).
- **Optional areas (Advanced features, MUT-12 / ADR-032)** — expenses, insights, projects and conversions are switches in Settings (invoices retired by MUT-145, ADR-067; planning and the local retainers area retired by MUT-226, ADR-082, whose Dexie v24 drops their tables and `/planning`, `/retainers` redirect home), off by default; `Settings.features` on the settings row; the Dexie v20 upgrade and every bulk data load (restore, import, demo) switch on areas that have data and show a one-time banner. Read through `useFeatureEnabled` / `readFeatureFlags`. **Gated so far (MUT-13):** `/retainers` redirected home while off (since MUT-226 it always does, like `/documents*` since MUT-145); the sidebar "More" section, client-profile invoice actions and retainers card (both gone since), and the income drawer's lock notice follow the switches. **MUT-14:** expenses are one gated ledger (`/expenses`); the seven other expense pages, `/suppliers`, forecasting, receipt matching and month close are gone (tables retained; receipts exportable from Settings › Your data). **MUT-16:** `/insights`, `/planning` (retired by MUT-226) and `/projects*` are gated; they join "More"; `+ Add → Project`, the client profile's Projects tab, the drawers' project field and the onboarding project step follow the projects switch (hidden fields keep their data). **MUT-15 (ADR-034):** the sidebar is a fixed, header-less core of Home, Clients, Income, then "More" (optional areas, only while on), with Settings pinned in the footer; a fresh install shows exactly those four. Both `+ Add` menus offer Income, Client, then Expense/Project while on (`visibleAddMenuActions`), with menu-button keyboard support (`useMenuButton`). Switching an area off while its page is open re-runs the route guards (`useLeaveDisabledArea` → `router.invalidate()`), which send the user home. **MUT-141 (ADR-068):** a 7th area, `conversions` (`/conversions`), logs money moved between currencies as a new Transaction `kind:'conversion'` (two amount/currency legs, read-only implied rate), excluded from every P&L total by construction; its data probe is empty (never auto-enabled) since the kind is new and has nothing pre-existing to detect.
- **Expenses Needs attention (MUT-87, ADR-052)** — one row per recurring rule, not one card per missed month: "Server hosting · $80 monthly · Aug, Sep, Oct not marked · $240", grouped by the pure `groupOccurrencesByRule`; the header totals each currency side by side (`CurrencyAmounts`). **Mark Paid** opens `RecurringMarkPaidDrawer`: the payments, all checked, each with its date and an editable amount; saving writes one expense per checked payment, **dated on its own expected date**, in one all-or-nothing write (`confirmPayments` inside `recurringOccurrences.runAtomically`). Skip and Snooze apply per payment in the drawer, or to all from the row's ⋯ menu (`useMenuButton`); snoozing is a view of the same drawer. The per-month confirm and snooze modals are gone; the forecast keeps a read-only card. Editing a rule now refreshes the rows (`invalidateRecurringRuleQueries`). Still looks back only 90 days (TD-069).
- **Settings in five groups (MUT-88, ADR-072)**: Businesses, General, Features, About, Your data, then Delete all data alone below every card. `.page-content` is the one scroll area.
  - **Your data** offers each action once: Back up (shows `settings.lastBackupAt`), Restore (one picker: a full backup is confirmed then replaces everything; a business export or CSV opens `/settings/import` preloaded), Export a business, Export receipts, Check data.
  - **Delete all data** needs a real backup plus a typed word.
  - **Exactly one default business** is enforced by every profile writer (`enforceSingleDefaultProfile`; real profiles outrank `demo_` ones). Dexie v22 repairs older devices.
- **Import writes real expenses (MUT-138, ADR-069)** — `/settings/import`'s CSV path now creates expense rows via `expenseRepo.create` into `db.expenses` (categories resolved against `db.expenseCategories`), so they appear on `/expenses` immediately; one `profileId` per import run is threaded through every entity it creates (clients, projects, income, expenses), auto-creating a default profile (`WelcomeModal`'s skip shape) only when none exists yet. `ProjectDetailPage`'s transactions tab routes a pre-existing legacy `kind:'expense'` transaction to a new `LegacyExpenseEditDrawer`, not `ExpenseDrawer` (wrong table), now widened to USD/ILS/EUR/JOD. `TransactionsPage.tsx` and `ImportDataModal.tsx` were confirmed dead code before this ticket touched them — `/transactions` redirected to `/income` and the modal was never rendered by any live code path — and MUT-145 (merged the same day) deleted both outright.

| Feature | Status | Notes |
|---------|--------|-------|
| Transaction Ledger | ✅ Complete | Full CRUD, filters, search |
| Client Management | ✅ Complete | Index, detail, archive |
| Project Management | ✅ Complete | Index, detail, linked transactions |
| Document Generation | 🗑️ Retired (MUT-145) | The app records what happened and issues no documents; tables retained (ADR-067) |
| Multi-Currency | ✅ Complete | USD, ILS, EUR, JOD (income/expense entry); per-currency reports |
| Expense Tracking | ✅ Complete | Profile-scoped, receipts, categories |
| Retainer Agreements (local) | 🗑️ Retired (MUT-226) | Page, drawers and matching deleted; Dexie v24 dropped `retainerAgreements`/`projectedIncome` (ADR-082). Server Money v1 retainers (`/v1/retainers*`) are a separate feature and stay |
| Financial Planning | 🗑️ Retired (MUT-226) | Page and projections deleted; Dexie v24 dropped `plans`/`planAssumptions`/`planScenarios` (ADR-082) |
| Business Profiles | ✅ Complete | Multi-identity, branding |
| Data Export/Import | ✅ Complete | ZIP backup/restore |
| Demo Mode | ✅ Complete | Sample data, time-frozen |
| i18n | ✅ Complete | English, Arabic, RTL; locale files per feature (`translations/<lang>/*.json`), en/ar parity and missing/orphaned-key checks in `test:run` (MUT-24) |
| Dark Theme | ✅ Complete | CSS variables theming |
| Brand v2 chrome (MUT-104, ADR-073) | ✅ Complete | Favicon (SVG light/dark + PNG fallbacks), apple-touch icon, theme-color that follows the in-app theme, Brand v2 PWA manifest, full-bleed desktop icons (`npm run icons:desktop`), theme-aware `BrandMark` in the sidebar and portal, Arabic 1200×630 link-preview card (web build, `MUTABA3A_PUBLIC_ORIGIN`) |
| Brand v2 (MUT-102, ADR-058) | ✅ Complete | Two-layer tokens (`--m-*` from the brand JSON → one semantic map in `theme.css`); AAA light text (7:1), dark 4.5:1, checked in Node and by axe; Thmanyah Sans / Serif Display bundled unmodified from `src/assets/fonts` in web, desktop and portal (no preload: it cost ~700 ms of LCP; runtime-cached in the PWA); Plex Mono figures; body 16, brand radii and motion tokens |
| Brand v2 app-wide sweep (MUT-103) | ✅ Complete | Every colour, px radius and px/rem font size outside `src/styles/` comes from a token, enforced by a guard (`brand.test.ts` › `literals`) with one allowlist for user-chosen colours; the 496 legacy `--text-*`/`--radius-*` aliases and the 48-name dead-reference allowlist are gone; every ad-hoc `*-amount`/`*-total` class is on Plex Mono; table rows have a 48px floor. Two items stay open under TD-079 by decision: heading weight/role reconciliation, and luminance-based ink + hex validation for a user-chosen business colour |
| Brand v2 spacing guard (MUT-165, ADR-089) | ✅ Complete | Padding, margin and gap outside `src/styles/` come from `--space-*` (or a named layout token), in CSS and TSX style objects; the guard follows one `var()` hop. One spacing scale, the union, lives in the brand JSON (`space`) and is mirrored as `--m-space-*`, drift-tested both ways |
| Desktop App | ✅ Complete | Tauri macOS/Windows |
| PWA | ✅ Complete | Offline-capable web app |
| Device sync | ❌ Retired (MUT-73, ADR-053) | LAN pairing, `.msync` bundles, op-log and its tables deleted |

### In Progress / Planned

| Feature | Status | Priority |
|---------|--------|----------|
| Reports Presets | 🔄 Routes exist | Medium |
| FX Rate Import | 🔄 Manual only | Low |
| SQLite Migration | 📋 Designed | Future |
| Firm books (epic MUT-298): roles, approval, receipts read on device, vendor bills, VAT summary, month close, accountant pack | 🚧 v1 in progress: the firm switch is built (MUT-300: operator enables in place, owner requests from the portal, `/v1/me` `firm`/`role`); VAT on expenses is built on the web (MUT-302, ADR-231: treatment + rate on the expense, the server splits net and VAT out of the amount, a firm-only VAT row in the portal, a read rate prefills Receipt Review; the phone half is live in 0.1.17); a known vendor fills its last currency and VAT on a new expense and on review (MUT-303, ADR-239: learned in `vendors.touch`, offered by the typeahead and as a receipt's `vendorDefaults`, never stored in `suggested`; web and phone built); an Israeli supplier invoice's allocation number is read beside its label, kept on the expense and flagged when a ₪5,000+ ILS invoice with VAT has none (MUT-557, ADR-246; web and phone built, QR decoded by the sidecar, no QR format parsed yet); firm roles are enforced on the server (MUT-305, ADR-099 amendment: OWNER/BOOKKEEPER/SUBMITTER narrow every session domain, a submitter sees only their own expenses and receipts, `ROLE_NOT_PERMITTED`, the operator's role route with the last-owner rule; the portal and phone hide what a role can't do, a submitter's portal being Expenses only); the rest designed (brief `.claude/designs/firm-books.md`, ADR-099; pilot gate before v3) | High |

---

## 5. Deployment Architecture

### Release entry points (since 2026-10-12, ADR-043)

| Command | Rolls out | How |
|---------|-----------|-----|
| `make release web` | the website (landing, privacy, terms) at mtb3a.com; the free web app at /app is retired (MUT-445) | gates → version prompt → a commit holding only the version files → `git push origin main`; Netlify builds `main` |
| `make release server` | the hosted API + the portal it serves | gates → version prompt → commit + push → `server/scripts/deploy.sh` (image → `prisma migrate deploy` → `terraform apply` → smoke) |

`scripts/preflight.sh` gates the first two and refuses to release from a tree that does not describe itself — wrong branch, uncommitted changes, an unmerged branch, a parked worktree, behind `origin`, the wrong `node` major, stale `node_modules` — then checks that target's tools, credentials and config (`make doctor` runs all of it read-only). Where the server deploy points is derived from `production.tfvars` and the last `terraform init`, and verified rather than trusted; `deploy.env` overrides it.

### Build Targets

| Target | Mode | Output | What |
|--------|------|--------|------|
| Website | `vite --mode web` (the default) | `dist-web/` on Netlify | the landing, `/privacy`, `/terms`; `/app` and `/download` redirect home; `public/sw.js` removes the retired app's service worker (ADR-203); since MUT-691 (ADR-377) `build:web` prerenders every page per language (Arabic at `/`, English at `/en/`), emits `robots.txt`, `sitemap.xml` and `404.html`, and unknown paths answer 404 |
| Hosted portal | `vite --mode hosted` | `dist-hosted/`, served by the API | below |

The desktop builds (Tauri, `dist-desktop`) and the PWA were retired by MUT-445 (ADR-203).

### Hosting & Distribution

| Target | Host | URL/Distribution |
|--------|------|------------------|
| Web (PWA) | retired | The free web app at mutaba3a.netlify.app/app/ was retired by MUT-445 (ADR-203): `/app` redirects home and its service worker removes itself. Its history: MUT-24, MUT-187, MUT-190, MUT-291's carry-over screen (never shipped) |
| Landing | Netlify | mutaba3a.netlify.app/ — since MUT-75 (2026-10-11): "Know who owes you. Keep it to yourself." over a live HTML Clients list with one button matched to the visitor's device (MUT-76), three one-idea chapters with HTML mock-ups, privacy once, Get it (free during early access; downloads gated on the latest release, ADR-041), six-question FAQ. Since MUT-77 (2026-10-14): a slim sticky frosted header (wordmark, language switch, and the hero's button once the hero's has scrolled away; solid under reduced transparency), press feedback on every button from the motion tokens, chapter visuals that rise in once (none under reduced motion), and tab titles that follow the language. `/download` and `/privacy` wear the same header and footer, never the app's top bar (2026-10-14: `/download` had crashed rendering it outside React Query). "Open the web app" lands on a sample business's Clients list with no dialogs and one "Start with your own" line (MUT-78, ADR-042). Since MUT-186 (2026-10-14): `/hosted` makes the case for a paid hosted account (a free-vs-hosted comparison, manual migration of existing records, no price or store links) and takes a request through Netlify Forms, which emails it to Basel, who replies with an offer by hand (epic MUT-185). Since MUT-187 (2026-10-14): the free web app points at it from a dismissible sidebar card (back after 30 days; hidden when collapsed, during the sample, or on short windows) and a "Hosted account" row in Settings › Businesses, which also links hosted users to the portal's sign-in (ADR-076). Since MUT-190 (2026-10-14): the web app also suggests Malafat to law firms and accounting offices: a Settings › Businesses row with an off switch, a one-time note after a second business is added, and one Clients card at ten clients or two businesses; dismissals are permanent, links carry MUT-189's referral tags, and the Go hosted card steps aside while one shows (ADR-078). Since MUT-172 (2026-10-14): Get it ends with the paid half (hosted account + phone app come with a paid plan; "See hosted accounts" → `/hosted`), so the landing is the funnel's third door. Since MUT-173 (2026-10-14): a phone chapter after Get it ("Log it on your phone. See it all in your hosted account.", the laptop-and-phone mock, one link to `/hosted`, and each phone platform's state from `MOBILE_APP_LINKS`: store link, named with "with your hosted account", or coming soon). Since MUT-174 (2026-10-14): a dark Malafat band after it for law firms and accounting offices (Mutaba3a connects to Malafat; with a hosted account a payment logged in the phone app reaches Malafat unallocated for the firm to apply), with one link to malafat.app tagged by `malafatUrl` (MUT-189's referral vocabulary). Since MUT-202 (2026-10-14): every marketing page opens in Arabic unless the visitor chose a language; the default is not stored (ADR-077). Since MUT-209 (2026-10-15) the web app and the hosted portal do too (one `DEFAULT_LANGUAGE`), and new hosted accounts default to Arabic. Web build only (`src/pages/landing/`) |
| **Hosted API** (`server/`, since 2026-10-08) | GCP me-west1 in `malafat-production` until the MUT-487 cutover, then its own project `mtb3a-production` in europe-west1, owned and billed by Barmajiyat Ltd (ADR-232 and its MUT-523 amendment; ZONAL db-f1-micro per ADR-233; the old run.app host becomes a forwarder, `src/forwarder.ts`): Cloud Run service + migration job, Cloud SQL 16, Secret Manager — Terraform in `server/infrastructure/terraform/`, rolled out by `server/scripts/deploy.sh`, CI in `server-ci.yml`. Deployable; not yet deployed by an operator (runbook: `server/DEPLOYMENT.md`) | Consumed by Malafat's Money section with an organization API key. Separate package, separate database, separate deploy. Production only, `live` keys. M1 (integration, keys), M2 (customers, projects, external references, import) and M3 (effective-dated VAT, fixed-fee agreements with installments and supplements, basic retainers with monthly charges, receivables with server-computed statuses) and M4 (payments with previewed allocations and two suggestion strategies, later allocation of unallocated funds, whole-payment reversal, append-only credits against posted receivables, `PAY-YYYY-NNNN` numbering, operations lookup) implemented; M5 (retainer changes with effective-dated versions, proration, cancel preview, reconcile script), M6 (summaries with server-computed statuses, audit listing, attachments through signed URLs) M7 (fee proposals: the negotiation before an agreement; project summaries carry the current proposal) and M8 (approval creates the agreement in one transaction: `PROPOSED → APPROVED | WITHDRAWN`; the organization summary carries each customer's open proposals and their total; archive refused while a proposal is open; lazy posting heals unposted IMMEDIATE installments) implemented. MUT-37 (hosted epic MUT-34, ADR-037): operator-issued portal users and memberships with argon2id passwords, admin routes and `npm run provision:user` & co. MUT-38: browser sessions beside API keys (httpOnly `__Host-` cookie, idle + absolute expiry, lockout that cannot enumerate accounts, per-route principals from the OpenAPI `security`, `X-Mutaba3a-Profile` selection, `GET /v1/me`); the portal's 20 read routes accept sessions. MUT-39: the writability matrix is enforced three times — session scopes, `403 READ_ONLY_PROFILE { domain, writerOfRecord }` for a session on Malafat's write routes, and a store guard below the routes that classifies every repository method (provisioning refused under any guard); lazy posting in a session read runs as SYSTEM on the unguarded store. MUT-42: a hosted profile's expenses (CRUD in the original currency, receipts in the attachments bucket, per-profile categories seeded from the offline presets, a per-currency expense summary) — session-only and invisible to Malafat's key at every door (routes, store guard reads, audit listing, idempotency lookup, a separate receipts table). MUT-64 (epic MUT-63, Mutaba3a Capture): a device session — the same `'session'` principal as a portal session, carried as a bearer token (`mds_<secret>`, distinct from an API key's `mut_` prefix) instead of a cookie, for a native app that can't hold one. `POST`/`DELETE /v1/device-sessions`; one `sessions` table with `kind: 'cookie' | 'device'` so `revokeAllForUser` (password reset, disable, operator revoke-all) covers both for free; no CSRF check (no cookie); reachable on every route a cookie session is (writability/store-guard needed no changes — both are already principal-agnostic); 30-day idle / 180-day absolute lifetime. Blocks MUT-67 (app shell). MUT-65: a personal (non-Malafat) hosted profile can now write its own ledger through its own session — `customers`/`projects`/`payments` become profile-dependent writability rows (`sessionAccessFor`/`sessionScopesFor`/`mayWriteFor`), `POST /v1/customers`/`/v1/projects` accept a session, and two new session-only routes land: `POST /v1/income` (Received, optionally clientless/matter-linked; or Owed, a bare agreement-less `ADJUSTMENT` receivable requiring a customer) with `DELETE /v1/income/{id}` to undo, and `POST /v1/receivables/{id}/settle` (one payment, one allocation, no preview token). `Receivable.projectId` and `Payment.customerId` are now nullable; a Malafat-fed profile is unchanged (still read-only on all of it). MUT-66: the unsorted inbox — capture an amount before deciding which profile it belongs to. `InboxEntry` is the first **user-owned** table (no `organizationId`, no FK to an organization or membership, so an inbox outlives every membership its owner had); `GET/POST /v1/inbox` and `PATCH/DELETE /v1/inbox/{id}` send no profile header and declare no scope, like `GET /v1/me`. `POST /v1/inbox/{id}/file-as-expense` and `…/file-as-income` turn an entry into a real record on one chosen profile in a single cross-repository transaction — the entry is claimed by a delete inside the transaction, so concurrent filings produce exactly one record and a failed write rolls the delete back with it. Filing reuses MUT-42's and MUT-65's own validators unchanged, so it is refused in exactly the places a direct create is (any profile for an expense; `READ_ONLY_PROFILE` on a Malafat-fed one for income). The guard gains a `'sessionOnly'` case; no new scope or matrix domain. `GET /admin/v1/users/{id}` carries `inboxEntryCount`. Blocks MUT-68/MUT-69. MUT-120: every user is created with exactly one **personal profile** (an organization marked by unique `personalOwnerUserId`, `Personal`/`شخصي`), in the same transaction; a firm is optional; `/v1/me` marks it `isPersonalDefault`; it is never shared, keyed or bound (409 `PERSONAL_PROFILE`). MUT-61: on a Malafat-fed profile a person may record **Received** for a Malafat-linked client (matter optional) — a new session-only `capture` matrix row (`capture:write`) admits exactly `payments.capture`/`payments.undoCapture`, so `payments` stays Malafat's (Owed, settle, allocations still `READ_ONLY_PROFILE`). The payment is stored unallocated with `origin: CAPTURE` and its `captureSource`; Malafat finds it with `GET /v1/payments?customerId&origin=capture&allocationState=unallocated` (the view also carries `capturedBy`) and allocates it on the existing key routes. Undo is one conditional write that never unwinds an allocation. `GET /v1/me` publishes each profile's `income` capture rules. MUT-100: **contingency fee agreements** — a third agreement type, `CONTINGENCY`, created through `POST /v1/agreements` with `contingency { commissionRateBasisPoints, upfrontTreatment: SEPARATE | CREDITED }`: an upfront scheduled like a fixed fee (₪0 allowed) plus one commission on the award. `PATCH /v1/agreements/{id}/contingency` changes the terms before the outcome; `POST …/outcome/preview`, `…/outcome` and `…/outcome/correct` record it — AWARDED posts one commission installment dated on the outcome date with VAT at the rate in force then, NO_RECOVERY posts nothing, CREDITED subtracts the counted upfront and never refunds, a correction credits the old commission in full while it is unpaid. `ProjectSummary.contingency`; such a project stays PENDING while the outcome is awaited. MUT-107: `fee_proposals` can carry the same `contingency` terms — `POST /v1/fee-proposals` takes an optional `contingency` (the upfront in `amount`, ₪0 allowed), and approving one creates a CONTINGENCY agreement in the same transaction as any other approval; approve's `schedule` is optional, required only when the agreed amount is `> 0`; the proposal always echoes what was proposed, never an approval's terms override — the created agreement is the record of what was agreed (ADR-060). MUT-131: `POST /v1/inbox` (MUT-66's plain capture route) now requires `Idempotency-Key` too — it was the one create route with none, so a lost response could be replayed into a duplicate Unsorted entry. Partitioned by person, not organization: a new `UserIdempotencyKey` table (`userId`, `key` — `InboxEntry`'s own shape, not a polymorphic column on the organization-scoped `IdempotencyKey`) and a new `identityIdempotent()` middleware beside `idempotent()`, sharing one `resolveClaim()` state machine (ADR-061). MAL-1118: a person's own profile (MUT-120 `personalOwnerUserId`) seeds a server-only **personal** expense-category preset (Transportation … Other, en/ar) on its first category list; Malafat-fed firms keep law-firm and other firms keep general (ADR-066). API 1.19.0-mal1118. MUT-182: a signed-in person creates and manages their own **standalone** profiles — `POST /v1/profiles` (≤ 6 owned, the personal one counted), `PATCH /v1/profiles/{id}` (name, default currency, type PERSONAL | BUSINESS in one If-Match write; a type change replaces the expense categories) and a type-change preview. `Organization.ownerUserId`/`profileType`/`version`; an owned profile is never keyed, bound to Malafat or shared (`ownedProfileConflict`), the built-in personal profile is always PERSONAL; `/v1/me` publishes `owned`, `type`, `version`, `limits`. API 1.22.0-mut182. MUT-161 added `/v1/conversions` (ADR-070); MUT-194 makes them editable (`PATCH` with If-Match on `version`; a currency only with its amount, `AMOUNT_REQUIRED`) and soft-deletable (`DELETE` 204), and `GET /v1/audit` now hides conversion activity from Malafat's key like expense activity (`SESSION_ONLY_ENTITY_TYPES`). API 1.23.0-mut194 (ADR-075). MUT-223: a person re-dates their own Owed entry or captured payment on a profile they own — `PATCH /v1/income/{id}` (`occurredOn`; Owed keeps its `dueDate`) and `PATCH /v1/payments/{id}` (`receivedOn`, settle payments included, allocations untouched), If-Match on `version`; `GET /v1/audit` hides the re-dates by action (`SESSION_ONLY_ACTIONS`). API 1.26.0-mut223 (ADR-083). MUT-227: every money date has a ten-year floor in the organization's timezone (inbox capture: lenient, from UTC's yesterday), and a range `DATE_INVALID` carries `details.bound` past/future. API 1.27.0-mut227 (ADR-086). MUT-235: the operator never handles a password — `provision:user` and `rotate:password` print a one-time **setup link** (`/setup#<token>`, 72 h, stored as its session-pepper HMAC) and the person sets their own password (12–128) through `POST /v1/account-setup` (+ `…/check`), the only public routes besides sign-in; a new account has no password until then (`passwordHash` NULL), a reset keeps the current one working until the link is used, and `--lock` clears it and revokes every session at once. API 1.29.0-mut235 (ADR-088). MUT-237: a signed-in person changes a password they already know — `POST /v1/me/password` (session or device, organization-independent like `GET /v1/me`), the current password checked under the same `SignInThrottle` a wrong sign-in would trip; on success `users.changePassword` sets it, revokes every other session (web and device, the caller's own stays live) and audits `user.password_changed`; a wrong current password or a locked account answers `403 CURRENT_PASSWORD_WRONG`, never `401` (would trip the portal's session-expired handler). API 1.31.0-mut237 (ADR-037 amendment). Review fixes: a change racing another (or an operator lock) is refused under the lock with the same 403, and `currentPassword` is capped at 1024; API 1.31.1-mut237. MUT-262 (ADR-194): the caller's own session is rotated in the same transaction (new row, old one revoked `password_rotated`, same absolute deadline): a cookie session always (new Set-Cookie), a device session when it sends `rotateToken: true` (`200 { token }`, else 204 and kept); API 1.72.0-mut262. MUT-270: `GET /v1/entries` — one newest-first feed (by when logged) of a person's expenses, received payments, Owed (ADJUSTMENT) receivables and conversions across every profile they belong to, or the `profileId`s named; session-only, no profile header, never lazy-posts; one typed query per organization and kind merged by `entries/merge.ts`, new createdAt indexes; `IncomeStatus` gains partial / allocated / reversed; Terraform sets the Prisma pool and Cloud SQL `max_connections`. API 1.32.0-mut270 (ADR-093). MUT-267: **expense groups** — a named date range on one profile whose members are computed when read (in the window `startOn..endOn ?? startOn+365` and not left out, or kept), `GET/POST/PATCH/DELETE /v1/expense-groups`, keep/leave-out marks (`PUT/DELETE …/expenses/{expenseId}`), a per-currency summary with per-day buckets that sum to the total, list totals per currency, `groupId` on `GET /v1/expenses`; expenses domain, session-only, never converted (API 1.33.0-mut267, ADR-094). MUT-453: a person corrects money a person recorded — `POST /v1/payments/{id}/reverse` and `POST /v1/receivables/{id}/credits` also accept a session or device session where `payments` is read-write (CAPTURE payments and ADJUSTMENT receivables only, else 404; audited USER); the feed's `IncomeResponse` adds `reversalReason` and `credited`, and a reversed payment no longer settles its Owed in the feed; the portal's entry drawer offers Reverse payment, Reduce amount owed and Cancel. API 1.77.0-mut453 (ADR-206). MUT-464: a profile's seeded expense categories are named in the viewer's language (Accept-Language ar/en, else the account's) wherever they are listed: REST, MCP and the portal's local mode. Which preset entry a category is (`presetKey`) is worked out from its stored name in either language, never stored, and a profile can't hold the same entry twice (409 `CATEGORY_NAME_TAKEN`). API 1.78.0-mut464 (ADR-208). MUT-482: each customer row of the organization summary and each currency block of the customer summary carry `oldestOverdueDueDate` and `daysOverdue`, read through the same `dayBucketOf` rule as `overdue`, so Malafat sorts its chase list without deriving dates. API 1.82.0-mut482 (ADR-219). MUT-1456 (ADR-475, epic MUT-1404), **partial and dark behind `PROJECTS_V2` (off)**; the nullable-customer and groups → projects migration is on branch `feature/mut-1456-projects-full`, not main: **projects replace expense groups and matters** — a project's customer and currency are optional (fees and Owed still need a customer), dates and notes, names unique per customer and among no-customer projects, 200 no-customer projects per profile, `POST|DELETE /v1/projects/{id}/entries` in one transaction, `byCurrency` on the project summary (old one-currency fields kept for Malafat), `kind` on the list; on main only the additive migration `mut1456_project_fields`; `PROJECTS_V2` switches the clients (410 on `/v1/expense-groups*`); local format 30 (dates, notes). API 1.329.0-mut1456. See ADR-024/025/026/037/038/048/059/060/061/066/075/083/088/093/094 and `.claude/designs/money-v1-*`, `hosted-portal.md`, `mut-64-device-sessions.md`, `mut-65-personal-profile-income.md`, `mut-66-unsorted-inbox.md`, `mut-120-personal-profile.md`, `mut-61-malafat-received-capture.md`, `mut-100-contingency-agreements.md`, `mut-107-contingency-fee-proposals.md` |
| **Hosted portal** (`dist-hosted/`, MUT-43 + expenses MUT-44 + conversions MUT-161 + personal income MUT-133) | MUT-45: served by the API service itself, same origin (`PORTAL_DIST_DIR`, baked into the Cloud Run image by `scripts/deploy.sh`) — `/assets/*` immutable-cached, SPA fallback to `index.html`, CSP on every response. No custom domain (ADR-037 MUT-45 amendment); code-complete, awaiting the next operator deploy | Malafat tenants' partners sign in with operator-issued email + password and read their firm's money: overview, clients, receivables, payments, documents, conversions. Signed in: hosted profiles only, nothing persisted on the device but the language and the mode hint (signed out, records live on the device: MUT-286 below). A separate build target (`vite --mode hosted`), its own TypeScript program and its own dictionaries; `npm run test:bundles` proves the local builds carry none of it. MUT-44: expenses are a portal write — a drawer shared in part with the local app (`ExpenseFormFields`) records/edits an expense with category/client/matter and attaches receipts via a signed-URL PUT, with MUT-42's error vocabulary mapped to field errors or a toast. MUT-161: conversions are the portal's second write — two amount/currency legs, no client/project linking (ADR-070); since MUT-194 a row click (or Enter on the row's `row-link` button) opens `?conversion=<id>` to edit or delete one, with JOD and per-leg decimals (ADR-075). MUT-133: on the signed-in user's own personal profile the portal adds income (Received/Owed) and records payments against open Owed entries, with a polite Saved status; Malafat-fed and other profiles stay read-only; every portal create reuses one Idempotency-Key per save attempt MUT-91: both writes show where a save landed (row tint, or "Expense/Conversion saved · Show" that anchors the list on the record via the API's `anchor` param), and every button presses in on pointer-down like the app's (ADR-074). MUT-182: income writes follow ownership — a business profile the user created gets Add income and Record payment like their personal one. MUT-183: the switcher gets "+ New profile" (disabled at the 6-profile cap, with an explanation) and "Manage profiles"; a user creates, renames, re-currencies and re-types their own owned profiles from the portal itself, with a type change confirmed against a server preview of how many expenses lose their category — no operator needed for any of it (ADR-037 amendment). MUT-224: on an owned profile an Owed entry (`?income=`) and a recorded payment (`?payment=`) open a date-only drawer (If-Match, refill on 409); Receivables shows each entry's own Date (ADR-083). MUT-236: `/setup#<token>` is where an operator-issued setup link lands — the person checks the link, sets their own password (12–128) and is signed in; the token is stripped from the address bar on arrival (ADR-088). MUT-237: the account menu's "Change password" drawer (`?changePassword=true`, `AccountDrawers` beside `ProfileDrawers`) lets a signed-in person set a new password with the current one, no operator or link needed. MUT-268: Expenses › Groups — trip groups on MUT-267's API: list, create/edit/delete drawer, a group page with per-currency headline, ≈ converted line (client-side, today's ECB rate, labelled), currency tab, per-day and category charts, members by day with optimistic Leave out/Undo, Left out, add-from-outside picker, and an "In groups" line on the expense drawer (ADR-095). MUT-286 (epic MUT-284, ADR-097/100): **signed out, the portal is the free app** — a first visit opens on this device in Arabic with no sign-in; the server's own routes (`PORTAL_ROUTES`) run in the page over a `MemoryLedgerStore` persisted to IndexedDB (lazy chunk, 112.7 KB gzip, never loaded signed in); one `GET /v1/me` on a first visit decides local or remote, then nothing is sent; records survive reloads and show across tabs; Your data downloads and restores a versioned file; sign-in offers "Continue on this device"; the client picker adds a client by name ("Add client: «name»", any owned profile, both modes). MUT-318: the matter picker adds a matter for the chosen client the same way ("Add matter: «name»", in the drawer's currency), a picked matter fills its client, and with no client chosen each matter names its client. MUT-287: signed out is the same app — Expenses (with Groups), Conversions, receipts and Documents work on this device: receipt files live in their own IndexedDB `mut-local-blobs`, the expense-group ≈ line reads `GET /v1/public/fx-rates` (the one request after the first-visit check), and Your data downloads a zip with the receipt files. MUT-291 (ADR-185): **the carry-over** — `/carry-over/receive` takes the free web app's backup (from its origin, by a popup the old app opens) or the old address's records file, replays it through a throwaway local app so every server rule checks it, shows counts, per-currency totals, what changed and what didn't come, and lands it with Restore after the person confirms; `/carry-over` on the old address offers the move before stage `redirect` sends anyone on; Your data › Restore also reads the free app's backup file. MUT-425 (ADR-187): **the You page** (`/p/:id/you`, `/you/account`, `/you/app`, and a profile-less `/you`) replaces the profile switcher and the account menu: Profiles · Account · App, every row opening today's drawer by URL key; the You island links into it (MUT-426), carrying `?from=<section>` so a switch keeps the section; a locked profile still reaches it under the locked banner. MUT-175 (ADR-189): **Reports** — `/p/:id/reports` (opened from the chrome's corner icon, MUT-426), both modes: Received, Spent and Kept (≈ at today's ECB rate, exact per currency on tap), Owed to you now, staged insights under "Lately" that unlock with complete months, a received-and-spent chart, Where it went and Who paid, Week/Month/Year with ‹ ›, and an opt-in All profiles switch; one `GET /v1/summaries/activity` per profile. MUT-447 (ADR-204): **the Reports verdict** — `GET /v1/summaries/verdict` answers, in one person-level read, every profile the person owns, co-owns or owns as a firm partner: per profile and per currency what came in, went out and was kept, the same converted to one base at today's ECB rate, the 12-month history, what is owed, and the person's usual (calendar months); locked or failed profiles are named in `unavailable`; both modes. Its screens are MUT-448 (portal) and MUT-449 (phone). MUT-448 (ADR-205): **the Reports Glance**, `/reports`, account-level and both modes, opened from the corner icon (`?back=` returns there). It shows that verdict as sent: what you kept (≈ only when converted; usual on finished months), one row per profile (a row opens that profile's own Reports for the same period), and what you're still owed, in one centred column until Explore (MUT-451). `/p/:id/reports` is now its drill-down. MUT-424 (ADR-192): **four destinations** — Owed (the overview) · Paid · Spent · Clients, with Receivables, Conversions and Documents one level in (a row at the bottom of Owed, Paid and Clients, and a back link from each) and Groups under Spent's tabs; every URL is unchanged, and `destinationOf` lights the tab MUT-260 (ADR-193): **Expenses › Receipts** — where the receipts library is on (`GET /v1/receipts/counts` answers), a third tab with the To-review count: a thumbnail gallery (To review / Filed / All), Upload receipt with no expense, and a review page with the original inline (CSP `img-src`/`frame-src` + the storage origin, `?disposition=inline`) beside the drawer's own expense form prefilled from the phone's suggestion; Approve files it and moves to the next. MUT-1335 (ADR-463): `GET /v1/receipts` also filters by invoice date (`invoiceFrom`/`invoiceTo`, `invoice=none`) and upload day (`uploadedFrom`/`uploadedTo`), sorts by invoice date (`sort=invoice_desc|invoice_asc`), carries `invoiceOn` per row and `matchingCount` on the first page; `expense_receipts.invoiceOn` is kept by database triggers. MUT-1332 (ADR-462): the server makes a 480 px WebP thumbnail of each CLEAN receipt (a PDF's first page, an image upright) in a worker thread, as phase `thumb` of the read job; rows carry `hasThumbnail`, `GET /v1/receipts/{id}/download?variant=thumbnail` signs it, and the card shows it (`RECEIPT_THUMBNAILS`, default on; none while ATTACHMENT_SCAN is off). MUT-426 (ADR-195): **the floating shell** — no sidebar or header bar: a glass pill of the four destinations (top centre; bottom on a phone), the You island (profile name and avatar ringed in a colour hashed from the profile id; ring-only on a phone; a second press returns to the exact page) and a Reports corner icon float over the page; pages slide by depth through TanStack Router view transitions (RTL-mirrored, cross-fade under reduced motion), and the trial notice is one muted line on Owed MUT-491 (ADR-221): a new expense can carry receipts — picked in the create drawer, then uploaded by the new expense's edit drawer after Save (a failed one stays on its file with Upload again) MUT-513 (ADR-230): **the first-visit welcome** — a first visit to `/` with nobody signed in no longer opens on this device: the 401 leaves the browser `undecided` (memory only, no IndexedDB opened) and the welcome asks, with an account door (Sign in, Create an account) and a this-device door (Try it on this device, saving `local`); undecided deep links go to sign-in; a network failure on `/` shows it too, with Retry, and Try then lasts for that visit; You › Account › What is MTB3A? reopens it at `/welcome`; the doors are counted cookieless (`portal_welcome_choice`) |

The hosted API did not change the privacy model of the retired local app:
it stored nothing off-device and never called the hosted API. The
hosted API holds *law-firm* ledgers for firms that connect from Malafat, and
is subject to the encryption, residency and deletion obligations in ADR-024.

### Build Commands

```bash
# Development
npm run dev              # The website on :5173
npm run dev:web          # The same, by name
npm run dev:hosted       # Hosted portal on :5175, /v1 proxied to the API (MUTABA3A_API_ORIGIN, default :8787)

# Production
npm run build:web        # → dist-web/ (the website)
npm run build:hosted     # → dist-hosted/ (the portal; MUT-43)
npm run test:bundles     # build both, then prove they stay apart
npm run hosted:types:check  # the portal's typed client matches server/openapi
```

---

## 6. Security & Privacy Model

### Terms of service (MUT-324, ADR-102)
Hosted accounts are covered by terms of service at `/terms/<version>`. The texts are frozen and versioned, governed by the law of England & Wales, with English prevailing. A person accepts at their setup link, and again in the portal's Updated-terms step after a version bump. Each acceptance records the version, the language, the text's sha256 and the surface. Signed out, no terms apply.

**Billing (MUT-358, MUT-360, MUT-361, ADR-160/162/165/181).**
- The person pays; each hosted profile is entitled. `GET /v1/me` reports `billing: { state, source, tier, until }` on every profile. `server/src/billing/entitlement.ts` resolves it from:
  - a CONNECTED Malafat integration;
  - an operator grant;
  - the owner's (or the profile's own) Stripe subscription mirror; a subscription tied to an organization covers it only when nobody owns it or the payer does (ADR-165);
  - the 14-day trial (read-only until day 30, then locked if never paid).
- Plans (MUT-702 Part A, ADR-275): `BillingTier` is SOLO < BUSINESS < FIRM (plans on sale) plus legacy FREELANCER (ranks with Solo) and ACCOUNTANT (never a profile's). `server/src/billing/plans.ts` is the one source for names, rank, change timing and the code values of `PLAN_LIMITS` (the fallback). MUT-950 (ADR-366): the limits in force are the code values with stored change rows laid over them (`plan_limit_changes`, effective dates; an increase now, a decrease from the first of next month), read through `billing/plan-limits-store.ts`; `GET /v1/plans` publishes them, and `/admin/v1/plan-limits` changes them. A trial is BUSINESS. `GET /v1/billing.currentPlan` names the person's best covering plan. Operators can grant SOLO and BUSINESS; selling them (prices, Checkout per plan, plan change) waits for MUT-700's seller decision.
- Stripe fills the mirror (MUT-360): a signed webhook (`POST /v1/billing/stripe/webhook`) re-reads each subscription an event names, and a nightly Cloud Scheduler job (`/jobs/v1/billing/stripe-reconcile`, 03:30 Israel time) re-reads them all, so a missed or out-of-order event heals by morning. A customer is linked through `mutaba3a_user_id` metadata; an operator's link always wins. Off until `stripe_enabled` is applied (DEPLOYMENT.md §6e).
- Operators grant coverage and link pilot Stripe customers with `npm run billing:*` (admin `/admin/v1/billing/*`), audited.
- Free pilot (epic MUT-751, ADR-296–298, ADR-330): an operator grant with a cohort (Business, 60 days). Billing shows the Pilot panel (status, this month's lines, the plans with Expected prices, Write to us) and for 30 days after the end "Pilot ended" (`GET /v1/billing` `pilot`, `pilotEnded`).
- Guides (epic MUT-672, ADR-341): a guide opens in a drawer over any page by `?guide=<id>`, from one JSON file in `src/content/guides/` (copy in ar and en); Done counts `guide_finished`. One draft guide (`tax-authority`) ships with no button yet; MUT-679 to 681 add the guides and their buttons.
- Get started state (MUT-675, ADR-344): `GET /v1/me/get-started` lists the steps that apply to the person and which are done, derived from facts (invoicing setup, Tax Authority connection, first scan, an accountant invite, a live Claude connection) and never from clicks; `POST /v1/me/get-started/dismiss` stores the person's dismissal in `users.getStartedDismissedAt`. The portal's and the phone's cards read it (MUT-676, MUT-677).
- Get started in the portal (MUT-676, ADR-345): a card above Home's Receipts & to-dos lanes (n / total, a bar, a row per step; a row opens its guide when its file exists, else the feature; Hide is for good) and a fourth You part, Get started, listing every step. Read from `GET /v1/me/get-started` on every Home mount and focus; hidden signed out, on In & out and for an accountant with a grant.
- Per-user feature flags (MUT-433, ADR-196): every flag is off until the operator grants it with `npm --prefix server run feature:grant|feature:revoke|feature:list` (admin `/admin/v1/users/{userId}/features/{feature}`, `/admin/v1/features/{feature}`), audited on every profile the person belongs to. `/v1/me` lists `user.features`. The first flag, `agent_access`, gates the person's own AI agent over MCP (epic MUT-432; enforcement arrives with MUT-434).
- Claude for everyone (MUT-1158, ADR-539): with `AGENT_ACCESS_FOR_ALL` on, everyone may connect their own AI; the gate is the person's own switch (`PUT /v1/me/agent-access`, the deny flag `agent_access_off`, off revokes their agent grants at once). The `agent_access` grant still works. `/v1/me` has `agentAccess: {on}`; Settings › Connect Claude has the "Allow Claude" switch.
- Agents over MCP (MUT-434, ADR-197): MTB3A is its own OAuth 2.1 authorization server on the portal origin (DCR + CIMD, PKCE S256, idempotent refresh rotation, resource-bound tokens, `iss`). `/connect/approve` is the consent page; You › Account › Connect Claude shows the MCP address and Connected apps. `/mcp` (stateless) re-checks the grant, the account and `agent_access` on every call behind a fail-closed agent store guard. Off until Terraform `oauth_enabled` mounts `OAUTH_DERIVE_KEY`. MTB3A itself still sends nothing to an LLM.
- Agent read tools (MUT-435, ADR-200): with the `read` scope, `/mcp` offers `list_profiles`, `list_categories`, `list_clients`, `list_vendors`, `list_inbox` and `find_similar_expenses`, over the profiles the person owns or co-owns only (a firm they merely belong to is invisible). The agent store guard is an explicit allow-list (`AGENT_STORE_METHODS`). `server/src/expenses/similarity.ts` is the one same-purchase rule (same currency and amount, ±3 days, similar vendor first).
- Malafat acting as the person (MUT-593, ADR-254): a third `/v1` principal, `delegated` — an OAuth token issued to Malafat's confidential client (operator-registered, `private_key_jwt`, `npm run oauth:client`) for `<origin>/v1`, bound to one Malafat tenant. It is the person on the session path, on that tenant's profile only (`server/src/auth/delegation.ts`); routes opt in with `PERSON_OR_MALAFAT` (`server/src/routes/security.ts`); writes are audited `via: malafat`; You › Connected apps (`/v1/me/connected-apps`) revokes it. Dark behind `MALAFAT_DELEGATION` and the operator's per-firm switch.
- **Email me a sign-in code** (MUT-618, ADR-256): beside "Forgot your password?" on the portal and the phone. A 6-digit code (10 minutes, single use, 5 tries) is mailed only to an account that could sign in; the session goes through the password's checks, audits `method: 'email-code'` and is never step-up stamped. The phone's ask has no bot check, only budgets (D1).
- The portal's Malafat screens (MUT-596): Sign in with Malafat (`/malafat`, `/malafat/return`: link or consent), You › Account › Connected apps, a Malafat firm's members read-only on You › Profiles, "via Malafat" on what Malafat recorded, and a second way in (passkey or password) for an account Malafat made (`Me.user.ownSignIn`, `ownPassword`).
- Agent suggestions and help (MUT-1390 ADR-503, MUT-1157): `suggest_profiles` (profile per line from the person's own vendor history, one rule shared with the statements) and `how_to` (answers from the published help pages and guides, ar/en/he); every tool emits `mcp_tool_called` to a structured log sink.
- Agent writes (MUT-436, ADR-201): with the `write` scope, `add_expense` (a required `destination`; profile writes run the REST compose path, inbox writes behind `MCP_INBOX_WRITES`) and `start_receipt_upload`/`complete_receipt_upload` (signed PUT through `expenses/receipts-compose.ts`). Expenses keep `captureSource` (`'mcp'` = Claude), shown in the portal drawer as "Added by Claude". Every write tool takes an idempotency key (`a:<user>` namespace, `runIdempotent`).
- One purchase, one expense (MUT-437, ADR-202): `add_expense` and `file_inbox_entry` (inbox entry → profile) check for look-alikes across the person's profiles and inbox before writing, under a per-person Postgres advisory lock, and answer `matched` with the candidates instead of writing; the agent asks, then attaches the receipt, skips, or retries with `notDuplicateOf`. Write tools need both `read` and `write`.
- Self-service (MUT-362, ADR-170): Settings › Billing on the portal's You › Account (MUT-425) shows where the person stands (trial, active, ending, unpaid, read-only, covered) and opens Stripe Checkout (`POST /v1/billing/checkout-session`) or the Customer Portal (`POST /v1/billing/portal-session`) on the person's own Stripe customer. Prices are the Stripe catalog's `freelancer_list_*` lookup keys (legacy Freelancer GA ₪29 / $9 a month, 10× a year, VAT-exclusive; MUT-529, ADR-235); `server/src/billing/billing-countries.json` says where a person may buy without a tax ID (`"*"`, every country, since MUT-418). Inert ("open soon") until the prices exist.
- Trial card prompt (MUT-418, ADR-180): a new trial's first sign-in opens Billing's `?step=welcome` ("Your 14-day free trial has started", Add a card now (recommended) / Not now), and Overview shows "N days left in your free trial · Add a card" until a card is on file (hide 3 days, not in the last 3). The answers live on the person (`users.trialPrompt`, `PATCH /v1/me/trial-prompt`). A card added in the trial keeps it: Stripe's subscription is `trialing` until the trial's end.
- Transactional mail (MUT-359, ADR-174): one `Mailer` port (`server/src/email/`) with en/ar templates, sending through Resend in production. Today it sends "your password is set / was changed" after every setup-link redeem and password change; MUT-366 adds signup and recovery links. Caps (global, with a reserve for recovery mail, and per recipient) and idempotency live in a digest-only send log; Resend's Svix-signed webhook (`POST /v1/email/resend/webhook`) suppresses hard-bouncing and complaining addresses, for our own domain only. Live in production since the 2026-10-25 self-service release (api-v0.7.1). MUT-468 (ADR-214): customer mails are drawn in frame 1b (a mood band with header art, a chip and a headline, a hidden preview line, a footer naming the recipient with a Privacy link); the art is static PNGs served by the portal at `<PORTAL_ORIGIN>/mail/v1/`; the operator digest stays plain. MUT-469 (ADR-527): behind `WELCOME_MAIL`, one `welcome` mail per account (key `welcome:<userId>`) replaces "your password is set" and "your account is ready": three first steps (`/start/<step>?from=welcome`), the official store badges (links from `config/store-links.json`, handed to the API by Terraform), a reply that reaches the support desk; Arabic mail is sent from «متابعة» (MUT-893); a rejected send is final for its key (MUT-865).
- Signup and recovery (MUT-366, ADR-175): `POST /v1/account-recovery` mails a reset link (or a setup link to an account that never set a password); `POST /v1/signups` mails a SIGNUP link whose redeem creates the account, its personal profile and its 14-day trial, and is shut (404) until `SELF_SIGNUP_ENABLED`. Both give every address the same 202 on a time floor, after same-origin, per-client and per-address budgets and a server-verified Cloudflare Turnstile check. Every link ends on `/setup`; nothing here signs anyone in. Live with mail (recovery) and at GA (signup).
- Business email and the signup review queue (MUT-367, ADR-178):
  - **The screen:** every `POST /v1/signups` address is screened first (`server/src/email/domains/`). Disposable and no-mail addresses are refused (400 `EMAIL_NOT_ACCEPTED`). Webmail and relay addresses, and domains failing DNS/RDAP (MX, apex/www, registered ≥ 90 days), wait for the operator.
  - **The redeem:** a waiting signup opens as `PENDING_REVIEW` with no trial and a `signup_reviews` row. Signing in with its password answers 403 `ACCOUNT_UNDER_REVIEW`; recovery works.
  - **The operator:** `npm --prefix server run signups:review` (`/admin/v1/signup-reviews`) approves (ACTIVE, trial starts) or declines (the empty account is deleted). The operator gets an hourly-at-most digest at `OPERATOR_ALERT_EMAIL`.
- Operator accounts (MUT-459, ADR-212; epic MUT-458): the portal's operator console, server half.
  - **Who:** an account marked `users.operatorAt` by the admin token alone (`PUT/DELETE /admin/v1/users/{id}/operator`, `users.ts operator-grant|operator-revoke`); it must be ACTIVE and hold a passkey. `/v1/me` says `user.operator: true` only for them.
  - **Where:** `/v1/operator/*`, behind `authenticate()` and `operatorGate` (`server/src/auth/operator-gate.ts`): 404 to a signed-in non-operator, 401 signed out, cookie only, open under the lapse gate. Today: the signup review queue (list, approve, decline, resend), billing grants, flags and firm requests (MUT-462), and accounts (MUT-461: find by email, the account view, disable/enable, sign out everywhere, a setup link; never your own account).
  - **How:** every write needs a passkey sign-in or a passkey step-up (`/v1/operator/step-up/options` → `/step-up`, `sessions.stepUpAt`) within 10 minutes; a password never counts (`server/src/auth/step-up.ts`). Actions live in `server/src/operator/actions/`, shared with `/admin`, and record the operator as `actorId` / `operator:<id>`.
  - **Portal (MUT-460, ADR-213):** `/operator/signups`, in the shell with no profile, reached from You › Account › Operator and from the digest's "Review signups" link. Approve and Decline confirm in the row; a stale step-up makes the same tap run the passkey sheet. Sign-in on the way to `/operator` offers the passkey first.
  - **MUT-527 (ADR-234):** `/operator/accounts` lists every account (newest sign-in first, 50 at a time, search as you type on any part of the email or name; `GET /v1/operator/accounts?q=&limit=&cursor=`). An operator may switch features on their own account (E10 amended); everything else there stays refused, and their own account page says so once. `/operator/you` (Your settings): operator since, passkeys with a link to You › Account › Passkeys, the step-up's state, and their own features. With no passkey, every operator page says so once.
  - **Accounts (MUT-461, ADR-215):** `/operator/accounts` finds an account by exact email (replaced by the list, MUT-527); `/operator/accounts/$userId` shows its status, last sign-in, passkey, devices, agents and profiles with billing, and acts on it from the Access group (sign out everywhere, disable/enable, a reset link shown once, lock on by default).
  - **Billing, flags and firms (MUT-462, ADR-216):** the account page's Billing group grants coverage for the person's own profiles (tier, reason, expiry; drawer at `?grant=new`) and revokes it; its Features group turns each `FEATURES` flag on or off. `/operator/firms` lists pending firm requests and enables them (owners chosen for an operator firm, kept for an owned profile) or declines them. Never the operator's own account.
- The portal's self-service pages (MUT-368, ADR-179):
  - `/signup` and `/recover`: an email and a Cloudflare Turnstile check, then one "Check your email" for every address.
  - Sign-in's "Forgot your password?" and "Create an account" show only where `GET /v1/self-service` says the server mails links.
  - The landing reads the same endpoint (MUT-369, ADR-186; CORS `*` on that route only): while signup is open its CTAs say "Create an account" and open `<portal>/signup?lang=<page language>`; the portal starts in that language and takes `?lang` off the address. Closed is the pilot page with the request form.
  - `/setup` finishes a SIGNUP with a name, a currency and a time zone, and lands on the personal profile.
  - **Prices on the site (MUT-365, ADR-467):** the landing shows the plans (Starter free, Solo, Business, Firm) from the public `GET /v1/plans` (`prices` from the Stripe catalog before VAT, `launch` while the launch coupon runs and plans are on sale; CORS `*`), between the businesses chapter and the accountant: Yearly first with monthly × 12 struck and the saving (rounded down), the launch offer's first year and the price after, ₪ in `Asia/Jerusalem` and $ elsewhere with a switch, Solo Recommended, one line "These prices do not include VAT" for every country (Stripe adds VAT). "Choose <plan>" opens the portal's `/choose-plan` (signed in: Billing › Subscribe on that plan and period; signed out: `/signup` with the plan kept, carried as `wantedPlan` on the SIGNUP link and returned by its check, so setup ends in Billing › Subscribe). `/signup` has the same plan picker under the form. Shared code: `src/lib/pricing/plans.ts`.
  - A pending signup sees "We're reviewing your account" at setup and at every sign-in until approved.
  - `/setup` for an accountant's customer (MUT-769, ADR-320): who set it up and for which business, the six-digit code the accountant said, the password with the code, the hand-over moment with the passkey nudge, then Billing › Subscribe on the business when no subscription covers it. A locked code or a dead accountant's link (`provisioned` on the check) says to ask the accountant.
  - MUT-737 (ADR-289, server half, dark behind `OPEN_SIGNUP`, which needs `STARTER_PLAN`): every verified sign-up opens at once on Starter; the domain class is kept on the `user.signed_up` audit (shown as `signupDomain` on the operator's account view); approve/decline answer 409 `SIGNUP_REVIEW_RETIRED`, the digest stops, and `signups:release -- --apply` releases anyone still waiting (Starter, the ready mail once). `GET /v1/self-service` says `openSignup`.
  - QA runs them on a live API in the `portal-selfservice` release-QA app.
- Lapse gate (MUT-361, ADR-181): `authenticate()` enforces each profile's state for sessions (cookie and phone): READ_ONLY takes reads only, LOCKED only `GET /v1/records-export*`; the inbox, `GET /v1/entries` and New profile follow the person's best standing (`/v1/me` `billingStanding`); identity, billing and sign-out always answer; API keys are never gated. Refusal: 402 `SUBSCRIPTION_LAPSED`. Kill switch: `BILLING_GATE=false` (Terraform `billing_gate_enabled`); `npm run billing:uncovered` lists who it holds. The portal shows GRACE/read-only banners, view-only drawers and the locked screen (Subscribe, Download my records). Nothing is deleted.
- Trial reminders (MUT-419, ADR-184): a daily Cloud Scheduler job (`POST /jobs/v1/billing/trial-mail`, 10:00 Jerusalem, only with mail, Stripe and the gate on) mails each person in days 11–30 of an unpaid trial their current stage once: "ends within N days" (Add a card), "read-only" (Subscribe, Download my records), "locks within N days". Only people whose profiles are all their own TRIAL ones; operator dry run `npm --prefix server run billing:trial-mail -- --dry-run`.
- Card trial mails (MUT-1356, ADR-528): the same daily job first mails each Stripe card trial (mirror `trialing`, Stripe: still trialing, not cancelling, a card) 7 and 3 days before its last day (the day before `trial_end`'s Jerusalem day) and on it, naming the plan, price before VAT, charge day and card's last 4; `invoice.paid` for the first `subscription_cycle` invoice after the trial sends the charged mail (amount, next payment, invoice link). Keys `card-trial:<sub>:<stage>`; event `card_trial_mail_sent`.
- Launch offer (MUT-525, ADR-237; legacy Freelancer amounts, replaced per plan by MUT-703 below): 50% off the first year of a yearly Freelancer plan (₪145 / $45, then ₪290 / $90), automatic, for anyone who never subscribed. Stripe holds the campaign: a coupon (`once`, Freelancer product only, `redeem_by`) named in `server/src/billing/offers.json`; delete it to end the campaign early. GET `/v1/billing` reports `offer` (first year per currency, `eligible`, `endsAt` an hour before `redeem_by`); a yearly Checkout reads the coupon fresh and attaches it when mirror and Stripe show no subscription ever, with an ar/en pay-page line; any coupon-read failure is full price; `expectedOffer` → 409 OFFER_ENDED. The portal shows it in Subscribe (opens on Yearly), PlanLines, the Home trial line, the read-only and locked notices; the trial mails add a line. `billing_subscriptions.offerId` mirrors `metadata.mutaba3a_offer`; a daily renewal notice (`/jobs/v1/billing/renewal-mail`, 10:15 Jerusalem) tells each campaign payer ~30 days before the first renewal (`npm --prefix server run billing:renewal-mail -- --dry-run`).
- Failed-card mail (MUT-533, ADR-242): an hourly job (`/jobs/v1/billing/card-failed-mail`, minute 7) mails each past_due payer in their language: within 72 h of the first failed attempt (access stays open while Stripe retries, Update card), then one reminder from the retry window's midpoint (`BILLING_RETRY_WINDOW_DAYS`, 7/14/21/28) while a retry is booked. Keyed on the subscription's oldest open failed invoice, at most two mails per invoice; no amount or card details; 3-D Secure is left to Stripe's own mail. Billing's past-due panel opens Stripe's card form directly (portal-session `flow: card`). Operator dry run `npm --prefix server run billing:card-failed-mail -- --dry-run`.
- Come-back offer (MUT-534, ADR-243; per plan since MUT-703): 30 and 90 days after a paid Freelancer plan ended (`billing_subscriptions.endedAt`), a daily job (`/jobs/v1/billing/comeback-mail`, 10:30, behind `comeback_mail_enabled`) mails the price of coming back: the list price less the come-back coupon of that currency (`mtb3a_comeback_first_month_ils` ₪20, `_usd` $6, off once: ₪9 / $3 a first month, ₪270 / $84 a first year). Each stage is a `COMEBACK_OFFERED` retention row, once per person ever, and that row is what opens the offer: GET `/v1/billing` `comeback`, the Subscribe step's welcome-back line, and Checkout's coupon on either interval (`expectedOffer` → 409 OFFER_ENDED). Never to Firm lapsers, people covered by Malafat or a grant, anyone who took the stay offer in 12 months, or anyone who already came back on it. Dry run: `npm --prefix server run billing:comeback-mail -- --dry-run`.
- Monthly summary (MUT-535, ADR-259): on days 1-7 at 14:00 Jerusalem a job (`/jobs/v1/billing/monthly-summary-mail`, behind `monthly_summary_mail_enabled`) mails each person whose own plan, trial, grant or Malafat link covers a profile one summary of last month: per covered profile and per currency, what came in, what is still owed and what is overdue, read through `readProfileFigures` (the Glance's own read), plus MUT-531's yearly line. At most 40 a run, stopping at the mail cap. Off by default for Malafat-covered profiles; off with the mail's `/mail-off` link (signed token, press to confirm) or You › Account's switch (`User.monthlySummaryMail`). Dry run: `npm --prefix server run billing:monthly-summary-mail -- --dry-run`.
- Accountant access (MUT-559, ADR-245; behind `ACCOUNTANT_ACCESS`): an owner invites an accountant to read one profile (`/v1/profiles/{id}/accountants`, at most 5 live, 14-day invites mailed as `accountant-invite`). The accountant accepts with the invited address or a colleague's on the same business domain, or signs up from the invite (ACTIVE, no review). `accountant_grants`, never a membership: `selectProfile` admits an ACTIVE grant after a membership miss, with read scopes only; writes, GETs outside the derived allowlist and store writes answer 403 READ_ONLY_PROFILE (ACCOUNTANT_READ_ONLY). `/v1/me` lists them as `clients`; owners revoke, accountants leave (`DELETE /v1/clients/{id}`).
- Share links (MUT-560, ADR-247; behind `SHARE_LINKS`): an owner makes a one-time link to a period of one profile (`/v1/profiles/{id}/share-links`: the last 1–3 complete calendar months before today in the profile's timezone, or everything to date; 1, 7 or 30 days; a 4–8 digit PIN; at most 10 live). The URL (`{portal}/share#token`) is shown once; only hashes are stored. A visitor with no account checks and unlocks it (`POST /v1/share-links/check|unlock`; 5 wrong PINs lock it for everyone, 3 devices at most, an 8-hour viewer token in the body) and reads the period's entries, totals and expense receipts (`/entries`, `/summary`, `/expense-receipts`) through `shareLinkAccess`, under a read-only store guard. Every unusable link is one 404 (SHARE_LINK_UNAVAILABLE).
- Period downloads (MUT-314, ADR-248; behind `PERIOD_DOWNLOADS`): an owner, member, accountant or share-link visitor downloads whole months (at most 24; a link's own period) as an Excel report (Expenses, Income, per-currency Summary; Arabic headers and RTL for an Arabic download) or a receipts zip (`receipts/E0001-1.pdf`… and `index.csv`). Two steps: a mint (`GET /v1/period-downloads/ticket`, or `POST /v1/share-links/download-ticket`) answers a 120 s HMAC ticket and a size estimate (caps 20,000 rows, 500 MiB, refused up front); `POST /v1/period-downloads/stream` re-checks access and streams the file under a read-only guard. `server/src/period-pack/`; nothing is stored.
- Phone push for the accountant desk (MUT-780, ADR-350..352; dark until `FCM_PROJECT_ID` and `FCM_SERVICE_ACCOUNT_JSON` are set): a signed-in phone registers its FCM token (`POST /v1/push-devices`, one row per session in `push_devices`, removed by `DELETE /v1/push-devices` or by signing out); `server/src/push/` sends through FCM HTTP v1 behind a `PushSender` interface; the unclaimed sweep pushes the accountant once on the digest's days (counts only, the customer a tap opens in `data.customerUserId`). The phone half is in `mutaba3a-flutter`. MUT-1251: the operator checks push end to end with `npm run push:test -- <email>` (`POST /admin/v1/users/{userId}/push-test`): kind `test` to every live phone of the person, answered per phone with FCM's error code, never a token.
- Client books (MUT-575, ADR-249; behind `ACCOUNTANT_ACCESS`): `/v1/me.clients` lists an accountant's active clients and ended ones (revoked, or the owner closing their account, which ends access at once) until removed; `GET /v1/clients` adds this month's entries and last activity; `DELETE /v1/clients/{id}` leaves or removes. A client's feed is `GET /v1/profile-entries` (profile-scoped, through `selectProfile`); `/v1/entries` stays the person's own. The AASA opens `/accountant-invite*` in the app. MUT-762 (desk v2): `/v1/clients` rows also carry the owner's email and phone, the accountant's own phone note (`PATCH /v1/clients/{profileId}`), the last filed VAT period and the invoices and receipts counts since it (null once ended); a person sets their own phone with `PUT /v1/me/phone`.
- Accountant plan (MUT-565, ADR-251; behind `ACCOUNTANT_PLAN`, off = no cap): an accountant reads 3 client books free; more need the plan, a person's plan on the billing tables (`BillingTier` ACCOUNTANT: a Stripe product tagged `accountant`, or a person-only operator grant), which never covers their own profiles. Accept caps under a lock (402 ACCOUNTANT_PLAN_REQUIRED, the invite stays pending; 409 CLIENT_BOOKS_CEILING at 100 with the plan). On lapse the 3 oldest stay readable and the rest answer 402 at the accountant door in `finishSessionAuth`. `/v1/me.clientBooks`, rows `needsPlan`, `GET /v1/billing.accountantPlan`; Checkout `plan: accountant` (monthly).
- VAT period reminders (MUT-782, ADR-343; behind `VAT_PERIOD_REMINDERS`, dark; server only until MUT-783 and MUT-784): each client profile files monthly, every 2 months, yearly or never (the accountant's choice, else the business type's default, from the country pack `pack.vat.periods`). A daily job (`POST /jobs/v1/vat-periods/sweep`) announces a period on the first day after it ends (never one older than 10 days), mails the owners and one digest to each accountant, and follows up once 5 days later. The owner says Done (`POST /v1/profiles/{id}/vat-periods/{periodKey}/done`); the accountant confirms or asks for more under `/v1/clients/{id}/…` (never through the profile, ADR-245), and reads every client at once with `GET /v1/clients/vat-periods`.
- Statement rows to profiles (MUT-1358 server, MUT-1359 portal; epic MUT-1369, ADR-504): one bank or card statement upload (scanned and metered once, in its own profile), and each row may go to another profile the person writes expenses in (`targets` on the read, `targetProfileId` per choice, `suggestedProfileId` from their own vendor history, no AI). Confirm writes every row into its target in one transaction (the closed-month check per target), counts gain `profiles[]`, and Undo is all or nothing. The portal shows a Profile picker per row, Move to profile in the bulk bar and counts per profile only with 2+ targets, behind `BANK_STATEMENTS`; the phone is MUT-1360. Since MUT-1361 (ADR-536, behind `STATEMENT_AI`, off) the read job asks Haiku once per statement about the rows the rules left open (opted-in uploader, paid plan, one AI read on success): a clean vendor name, and a vendor, category or wider link from the profile's own lists, kept on the read, applied under the rules and marked in `suggestion.ai`.
- Statement rows link to To-review receipts (MUT-1831, ADR-538): a row's link is an expense or a To-review receipt; Confirm approves the receipt as the row's expense in its transaction, Undo puts it back To review (`expense_receipts.statementConfirmId`).
- Accountant messages (epic MUT-977; behind `ACCOUNTANT_MESSAGES`, dark; server only until MUT-983/984/985): an accountant writes versioned templates in ar/en/he with six fixed variables (MUT-980) and sends one now or at a time (08:30–20:30) to client books chosen by a filter (MUT-981). One resolver serves Check and Send; the minute job `POST /jobs/v1/accountant-messages/dispatch` writes one message per owner and delivers it: app always, push with a phone (the deck line only), email without one or to an unclaimed account, unless that client muted the accountant (ADR-391..393). Cadence 1 a day and 3 a week per client book, quiet hours defer push and email to 08:30, a monthly cap per plan (`accountantMessagesPerMonth`, meter `ACCT_MESSAGES`). Clients read theirs at `GET /v1/me/accountant-messages`.
- Business Home (MUT-2043, ADR-630, behind `BUSINESS_HOME`): `GET /v1/profiles/{profileId}/home` is the phone's Home for a business or firm profile in one read. It returns Needs you cards ranked on the server (overdue, due within 7 days, open, nudge; at most 3 of a type and 8 in all, the rest counted), the newest 5 documents with one problem chip each, and the Accountant section (owners only). No amounts. Each source runs under a 1.5 s budget, so one that fails leaves the rest (`partial`). `POST …/home/reminded` hides an overdue customer's card for 3 days (`customer_reminders`). Thresholds come from `server/src/home/rules.ts`, which the portal shares through `src/lib/homeRules.ts`.
- Vendor bills and payables (MUT-308, ADR-360; the portal since MUT-309, ADR-361; the phone is MUT-310): a firm profile records bills it owes vendors (`/v1/bills`, VAT split like an expense's, an optional To-review receipt filed to it), pays them in full or in parts (`/v1/bill-payments`, fully allocated to one vendor's bills, oldest due first on request, numbered `BILLPAY-YYYY-NNNN`, reversed never edited) and reads what it owes per currency aged 1–30, 31–60 and 60+ days (`/v1/summaries/payables`). Each payment posts read-only expenses (the spend), so a bill is never counted twice. Every business profile since MUT-1448 (ADR-480; a Personal profile answers 409 `NOT_A_BUSINESS`), session only. Payments may be CASH, BANK, CARD or CHEQUE; recording one answers `receiptAsk` (its posted expenses still missing a receipt), which then list on Needs receipt with every other paid expense lacking proof (a statement's, a bill payment's, a direct one: since MUT-1651, ADR-497, with no start date, and on business profiles only) until a receipt is attached or it is marked No receipt. Since MUT-1651 "No receipt" can be set for a whole month (`POST /v1/expenses/needs-receipt/waive-month`, undone with `/unwaive`), the marked expenses are the Without receipt bucket (`GET /v1/expenses/without-receipt`: per currency the total, count and category shares, then the rows), income marked not for invoice is the Without document bucket (`GET /v1/income/without-document`), a profile that issues invoices elsewhere gets a To attach list (`action: ATTACH` on `/v1/documents-due`), Books check R4 is Needs receipt's own query in its 3-month window, and the accountant desk's client row carries the bucket's totals and the Needs receipt count (no rows, ADR-258). In the portal (MUT-309, not yet run): Spent › Bills (aging per currency, Open · Overdue · Paid), the bill drawer (Record payment, Edit, Reverse with a reason, Delete while unpaid), a receipt saved as a bill from its review page, We owe beside Owed to us on Owed, Bills due on Home (no amounts), and read-only "From bill" expenses. Since MUT-1468 (ADR-481) an expense says how it was paid (`paidWith`: CASH, BANK, CARD, CHEQUE, or null for not answered; a bill payment's expense carries the payment's method), an expense not paid yet becomes a bill in one step (`POST /v1/expenses/{id}/make-bill`: receipts follow, the expense goes, hosted only), and each business profile keeps its default bill due days (`billTermDays`, 30, owner-editable). Since MUT-1472 (ADR-482) a profile keeps its cards and bank accounts by their last 4 digits only (`/v1/payment-accounts`, one default per kind, archived never deleted); expenses, bill payments and income payments name the account that paid (card income names the bank account it settles into), `GET /v1/vendors/{id}/last-payment` answers "As last time", and a bank or card statement links to its account (automatically by kind and last 4 digits, or chosen or added from its suggestion) so Confirm writes its rows paid by CARD or BANK from that account. Since MUT-1606 (ADR-488, behind `BUSINESS_DETAILS`) the one BANK account marked to print on invoices (`onDocuments`) also keeps its full transfer details (bank, branch, account number, holder, IBAN; checked by `server/src/banking/`), and a business profile records whether its customers pay by transfer (`customersPayByTransfer`, null = not asked), both settable at profile creation. Since MUT-1607 a tax invoice or payment request is issued with the transfer chosen for it (`transfer` on the issue request: the printed account, none, or another saved account with details typed for that document only) frozen as `issuer.transfer`, and with its own printed due date (`issued_documents.dueDate`); the PDF prints both, and `GET /v1/issuing/due-suggestion` offers the last offset used. Since MUT-1443 (ADR-493, behind `CHEQUES`) a CHEQUE payment carries its cheque (`cheques`: number, bank, branch, account, the date on it; RECEIVED on income, ISSUED on a bill payment or a direct expense): `/v1/cheques` lists what is to clear by date, deposit and clear move the state, a bounce reverses the payment and makes the money owed again (a same-day undo), a return reopens the bill, `POST /v1/cheque-bundles` records several cheques in one write, a receipt prints the cheque and the uniform file writes it (D120 1307–1311), and the phone plans a deposit reminder from period-status. Since MUT-1481 (ADR-534, behind `PAYMENT_LINES`) a receipt or invoice-receipt is paid in lines (`payments[]`, 1–24: each its own Received with its method — CASH, BANK, CARD with last 4 and issuer, CHEQUE with its cheque, OTHER with a reference; cash may carry what was tendered and the change), a bundle of cheques takes one receipt (`fromEntry {kind: 'bundle'}`, no new Received), the issue warns above the pack's cash limit, and the uniform file writes one D120 per line.
- Document-first money pages (MUT-1651 server, MUT-1652 portal, ADR-497): on a business profile Expenses lists only expenses with their receipt or bill (`receipt=with`); Needs receipt has a month-wide No receipt with Undo; what is marked is the **Without receipt** row and drawer (totals per currency, category %). Income › Documents ends with **Without document**; an issue-elsewhere profile's To issue is **To attach**; a marked Owed/Received shows No document with Needs a document. The accountant desk shows the totals only.
- Switch to yearly (MUT-531, ADR-238): Billing shows "Switch to yearly and save ₪58 a year" (12 × month − year from the catalog) from the 2nd paid invoice of a monthly list price; `?step=switch` shows Stripe's prorated preview and switches at its proration date with no discount (`routes/billing-plan.ts`, `billing/retention.ts`, `billing/stripe/plan-gateway.ts`). Founders don't switch in v1.
- Pause, stay offer, cancel (MUT-532, ADR-240): cancelling is Billing's own flow (`?step=cancel`: Why? → Pause instead? → the stay offer → Confirm cancel; Keep my plan undoes it); Stripe's Customer Portal keeps the card and invoices only. A monthly list payer may pause 1–3 months once in 12 (Stripe `pause_collection` void from the paid period's end, resuming on its own; records READ_ONLY · STRIPE `paused`, never LOCKED; Resume now charges a month today), and take the stay offer once ever (a 50%, 2-month coupon named in `offers.json` `kind: stay`). `billing_subscriptions.pausedFrom/pauseResumesAt` mirror the pause; `billing_retention_events` hold the once-rules and history. Founders (subscription schedules) have no Cancel in MTB3A; the operator cancels by hand.
- Offers per plan (MUT-703, ADR-340; server half): `offers.json` entries name the plans they cover (`plans`; the legacy `tier: "freelancer"` reads as `["freelancer"]`) and offers are looked up by (kind, plan, interval). Solo, Business and Firm share one coupon per kind, made only by `npm --prefix server run billing:plans` (`COUPON_SPEC`: launch 50% once until 21 Feb 2027, stay 50% × 2 months, come-back 67% once, monthly only); a live coupon of another shape stops the script ("use a new id"). Launch at a yearly plan Checkout for someone who never had a subscription that took money (an unpaid trial doesn't count); stay, pause and the yearly switch on any plan's monthly list price, refused `SCHEDULED` while a MUT-734 change waits; come-back mails the lapsed plan (Firm included; Solo for a legacy ₪29 Freelancer lapser) and applies on the plan picked. An upgrade drops a running discount (`offerEnds` on the preview); a downgrade's schedule carries it to its own end. No offer on an accountant's activation. GET `/v1/billing` adds `plans[].launch`/`.comeback`, `comeback.plan`/`percentOff`, `yearlySwitch.plan`. The renewal notice covers plan subscriptions and names the plan. Legacy Freelancer offers unchanged.
- Billing never travels with a profile's data: it isn't in the local snapshot, in a profile export, or rolled back by a restore.

### Receipts are read on our own server (MUT-441, ADR-220)

The server is the receipt reader (Basel, 2026-10-28; amends ADR-199's device-first rule). When a receipt upload completes with no suggestion, and both the deploy's kill switch (`SERVER_OCR`, Terraform `server_ocr_enabled`, off) and the uploader's per-user `receipt_reading` grant (operator console) are on, the `complete` UPDATE marks it `readStatus = PENDING` and a `ReadDispatcher` schedules a read: Cloud Tasks in production (`POST /jobs/v1/receipts/read {receiptId}`, Google OIDC only), in process locally and in release-QA. The read streams the stored original to `receipt-ocr` (`server/ocr`, Python: RapidOCR + Tesseract, decode caps, no roles, egress locked), extracts amount, date, currency, VAT, registration no., phone, email and vendor in TypeScript (`server/src/receipts/extract/**`, a field under 0.6 confidence stays empty), fills only fields the stored suggestion lacks, and ends DONE, FAILED or SKIPPED. Receipt text is never stored or logged; only the suggested fields are kept, and the person reviews them before approving. A 5-minute sweep re-asks for PENDING receipts whose lease is free and gives up after 3 attempts or 30 minutes. Receipts carry `reading: pending | done | failed | null` on the wire; the portal's review page shows "Reading the receipt…", polls every 3 s for up to 2 minutes, and fills only the fields the person hasn't changed; a gallery card says "Reading…". Clients' approve, file and `PATCH …/suggestion` fill only absent fields too (R7). QR reading is deferred (MUT-490). Local mode never reads (no server). API 1.84.0-mut441. Plan and benchmark: `.claude/designs/mut-441-server-ocr.md`, `mut-441-bench.md`.

MUT-540 (ADR-244, reader version `-3`): a page read poorly or in tall boxes is turned by Tesseract OSD and read once more (kept only when clearly better, never past the deadline); a receipt cut by the frame and torn on a slant isn't warped; the OCR merge keeps amounts PP-OCR's Arabic model drops and the sure dates in its lettered Hebrew boxes; the extractor reads a card slip's amount under its label (comma decimals, the thermal yod) and takes a slip printed once as the total when nothing shows a split payment, refund or deposit.

MUT-514 (ADR-241, reader version `-2`): a field is filled only when something independent confirms it. A VAT needs the rate (printed, or ILS 17/18%, JOD 16%) or a labelled total less a labelled subtotal; tips, instalments, cash and change are never the total; dates outside [upload day − 2 years, + 1 day] are dropped. A bill-to block (`לכבוד`, `טל' לקוח`, `السيد/ة`, `Bill to`) is never read as the vendor's, and each read keeps that block's phone and ID numbers and the ones it filled as the vendor's, digits only, in `expense_receipts.readIdentifiers` (never in the API). The next read on the profile skips the numbers those blocks held across its last 200 receipts, less any read as a vendor's.

MUT-630/631 (ADR-241 addendum, reader version `-5`): an empty vendor field beats a wrong one. A bill-to block holds up to 2 contact rows past its cap and never ends at a customer number; its emails are learned too (lower-cased, never unlearned) and never offered as the vendor's. No phone is taken from the item body (a money row, or between the item table's header and the total). The vendor name stops at the body (a money row or table header: a scan whose header was cut off gives none) and at a garbled OCR name. `receipts:reread --buyer-contacts` reports vendors and To-review receipts already carrying a learned buyer phone or email (it clears nothing).

### Moving a receipt to another profile (MUT-503, ADR-228)
A To-review receipt can move to another of the person's profiles (`POST /v1/receipts/{id}/move`), so receipts can be dropped on any profile and sorted later. Its file is copied inside the bucket to a key of its own on the new profile, one transaction re-homes the row (same id, day, suggestion and reading; a leftover approval cleared), then the old file is removed; a read in progress finishes on the new profile. Only a profile the person belongs to and may write now can take it (404 / 402). Portal: ⋯ on a To-review card and a button beside the review page's title open the Move drawer; the phone: a long-press on a To-review row and ⋯ in the receipt viewer (Flutter repo). Filed receipts don't move.

MUT-1328 (ADR-461): a receipt, filed or To review, can be refiled onto another expense of the same profile, or back to To review (`POST /v1/receipts/{id}/refile`); the portal's expense drawer offers Move beside Delete. MUT-1327: deleting a receipt on a locked expense (closed month, bill payment, a submitter's approved row) is refused on both DELETE routes, with an expense edit's codes.

### Taking your records with you (MUT-325, ADR-156)
Signed in, Your data › Download my records writes the chosen profiles to the same records file the signed-out portal restores (`records.json` + receipt files, labelled as an export from the account). The server streams each profile (`GET /v1/records-export`, audited `records.exported`) re-homed to the device's one person: no password, no other person's row or email, no Malafat connection or documents. It's an export, not a backup: nothing restores into an account (MUT-290, the move on sign-in, closed as won't do on 2026-10-27).

### Data Residency
- **All data stored locally** in browser IndexedDB or Tauri app storage
- **No server-side database** — user owns their data completely
- **No telemetry, analytics, or tracking** in the local app (web and desktop). The landing page counts visits without cookies; the portal and the phone app send anonymous usage counts only after opt-in. The contract is `docs/analytics/events.json` (ADR-090, MUT-152)

### No Device Sync
- **No LAN listener and no mDNS advertisement**: the desktop's sync server was deleted (MUT-73, ADR-053). The only listener left is the one-shot OAuth callback on 127.0.0.1, which nothing in the app opens yet (TD-075)
- **Paired-device tokens are removed**: every desktop launch deletes the retired `paired_devices.json` from the app config directory
- **No data transmitted** without explicit user action

### Document Immutability (retired for ledger entries; back for issued documents)
- Retired with document generation (MUT-145, ADR-067, supersedes ADR-014). Stale
  `lockedAt` values on old rows are ignored; every entry is editable.
- MUT-568 (ADR-260): issued invoices, receipts and credit notes are a separate INSERT-only record (database triggers
  refuse UPDATE, DELETE and TRUNCATE), numbered gap-free per type, kept 7 years after an account closes, and corrected
  only by a credit note. Behind the `invoicing` feature on business profiles; server only until MUT-570.
- MUT-569 (ADR-272): the uniform file (מבנה אחיד 1.31) for the Tax Authority and auditors: You › Invoicing downloads
- MUT-1321 (ADR-460): the same card sends the INI and BKM to the Tax Authority through its file-upload API (sandbox until production): the server uploads (links, empty POST for the session URL, chunked PUT), keeps one metadata row per send (`uniform_file_transmissions`), and reads Uploaded, Approved or Rejected on demand. Owner only, only when connected.
  the OPENFRMT zip for a date range (`GET /v1/issuing/uniform-file`; INI.TXT, BKMVDATA, a printable report). Documents
  only (C100/D110/D120), ISO-8859-8 with Arabic in Hebrew letters; the simulator fixture is in
  `docs/operations/tax-authority/uniform-file/`.
- MUT-1323 (ADR-618, behind `VAT_DETAILED_REPORT`): the detailed VAT report (PCN874) of one ended VAT period, as the
  period download `type=vat-detailed` (the months of one VAT period). Israeli licensed dealers and companies issuing in
  MTB3A; owners (Sharing › Download a period), bookkeepers and accountants (a client book's Download). Built by the pack
  (`jurisdictions/il/pcn874/`, spec and fixture in `docs/operations/tax-authority/pcn874/`); `vatDetailed` on period status
  and the desk's VAT periods names the period it is offered for.
- MUT-644 (ADR-277, amended 2026-11-25): a closed profile's issued documents (the purge left them) are deleted by the
  hourly purge job one by one, each the day after its 7th anniversary (`ISSUING_RETENTION_YEARS`, `issuing/retention.ts`),
  with its lines, copies, original and cancellation; the business details, logos and numbering go with the last. One
  transaction per profile under the trigger's bypass, logged in `issuing_retention_events`. A former owner's copy is an
  operator path: `npm run issuing:retained` (list, archive: signed originals + signed copies + the uniform file + a
  7-year keep notice, sweep, erase: only after an archive with the notice was exported). Close my account (portal,
  phone) and the privacy policy say so.
- MUT-1641 (ADR-496): an issued document's state (Unpaid / Partly paid / Paid / Cancelled, Overdue in the profile's
  timezone, Not sent / Sent / Shared, send count) is derived, never stored: `deriveStates` for every read, the
  `issued_document_states` view in Postgres held to it by a parity test. The list filters by `state` and `notSent`,
  `/counts` gives the chip counts (numbers only), `/{id}/events` the document's log; `sendIssuedDocument` is the one
  send action (EMAIL, SMS; bulk send and send-after-issuing call it). Accountants never see recipients.
- MUT-1909 (epic MUT-1586): the issued document's page (behind `document_actions`) carries, in its rail, Internal notes (always open, `…/notes`, MUT-1599) and a History row (`…/events`, MUT-1598) that opens in place; own entries read You. Notes and the log are separate queries under the document's key.
- MUT-640 (ADR-261): issued documents print server-side as PDFs (Hebrew, Arabic, English; Professional, Modern or Minimal; black
  or blue ink), with Malafat's tri-script engine; the first produced copy is the original, later ones copies.
- MUT-641 (ADR-265): every issued-document PDF that leaves is signed (PAdES B-T: CAdES-detached + RFC 3161 time-stamp);
  the original is signed once and kept (`issued_document_originals`). Dev/QA sign with a throwaway authority; production
  signs with a Cloud KMS key and a certifying authority's certificate (`ISSUING_SIGNER=kms`), and answers 503 until then.

---

## 7. Onboarding Flow

### First Launch (New User)

```
1. Welcome Screen
   └─> Language selection (EN/AR)
   └─> Brief value proposition

2. Create Business Profile
   └─> Business name (required)
   └─> Email (required)
   └─> Business type (exempt/authorized/company)
   └─> Default currency (USD/ILS/EUR)
   └─> Optional: logo, tax ID, address

3. Enable Currencies
   └─> Select working currencies
   └─> Set default for new transactions

4. (Optional) Demo Mode
   └─> Try with sample data
   └─> Exit anytime, data isolated

5. Ready to Use
   └─> Overview dashboard
   └─> Guided tips (first transaction, first client)
```

### Moving to Another Device

```
Settings › Your data › Back up  →  move the JSON file  →  Settings › Your data › Restore
```

Device-to-device sync was retired in MUT-73 (ADR-053).

---

## 8. Commercialization Model

*Rewritten 2026-11-25 (MUT-735). The "pay what you want + premium desktop" model this section used to describe is history: the desktop and the free local web app are retired (ADR-203).*

### Plans (ADR-275, MUT-702)
A person's profiles are covered by one plan, read from their own profiles' entitlements (`currentPlanOf`, `server/src/billing/plans.ts`): an operator grant, a Stripe subscription, or the running trial (Business). Malafat-covered profiles carry no plan and are never capped (ADR-160 d4). The Accountant plan (ADR-251) is a person's plan for client books, separate from these.

| Plan | Businesses | Partners | Documents / month | Scans / month |
|---|---|---|---|---|
| Solo | 1 | 0 | 50 | 100 |
| Business | 3 | 2 | 250 | 500 |
| Firm | 6 | 2 | 1000 | 2000 |
| Freelancer (legacy, not sold; list ₪29 / $9 until MUT-707 moves everyone) | today's limits until MUT-707 | | | |

List prices a month (VAT-exclusive; a year is 10×; the only place they are written is `server/src/scripts/stripe-plans.ts`, applied with `npm --prefix server run billing:plans`): Solo ₪39 / $12, Business ₪89 / $27, Firm ₪249 / $75. A founder price stays locked 12 months on the plan held.

| **Starter** (free, MUT-731) | 1 | 0 | 3 | 12 |

### Starter (MUT-731, ADR-284/285; dark behind `STARTER_PLAN` until MUT-702 Part B)
- Anyone with nothing else covering them is ACTIVE on Starter (rank 0, never stored, never sold). Legacy trials and failed cards past grace end on Starter; nothing locks. A deliberate cancel after paying stays read-only and offers "Continue free on Starter" (`POST /v1/billing/starter`). No new no-card trials; the one-time 14-day Solo trial with a card is offered once on the web to new accounts (`SOLO_TRIAL_OFFER_SINCE`, off until Solo can be bought).
- Every Starter limit is a hard cap: 409 `PLAN_LIMIT` at its door (documents in the issue transaction, scans at start and complete, a second business, a new partner); a receipt paying an issued document is never refused; the key is released. More than one business: all read-only until the person picks the active one (`PUT /v1/billing/active-businesses`; the portal's blocking dialog), the rest stay read-only (402 reason PLAN_LIMIT).
- The flag lives on the store (`BillingRepository.starterPlan`), so the gate, `/v1/me`, `/v1/billing`, agents and mail jobs read one answer. Portal: Billing's month and plan lines, `PlanLimitNotice` where a limit is met, Home's 80%/90%/limit notices, the Issue drawer's documents left.

### Buying a plan (MUT-702 Part B, ADR-288; dark behind `PLAN_CHECKOUT`)
- Barmajiyat Ltd sells every subscription on Stripe, Israel included (ADR-286). Checkout goes through a provider-neutral port (`billing/provider.ts`) whose one adapter is Stripe (`billing/stripe/provider.ts`); subscriptions record `provider` and `seller`.
- `POST /v1/billing/checkout-session` takes `plan` solo/business/firm with the billing address, asked only when paying (never at sign-up, never on Starter). The address is saved on the Stripe customer first; its country sets the currency (IL → ILS, else USD). An Israeli address pays VAT on top at `billing-countries.json` `vatRates.IL` (18) through a Stripe tax rate (Stripe Tax has no Israel registration); elsewhere Stripe Tax adds what is owed. `trial: true` buys the one-time 14-day Solo trial with a card.
- Prices live only in Stripe, written by `npm --prefix server run billing:plans` (₪39/89/249, $12/27/75 a month, a year = 10 months, before tax). `GET /v1/billing` lists `plans` (prices and limits) and the saved `billingAddress`.
- Portal: the Subscribe step's plan row and the typed billing address (country matched to our list in ar/en); the onboarding Solo trial asks the address and opens the trial Checkout. Moving between plans is MUT-734; offers per plan MUT-703.

### Usage metering (MUT-735, ADR-281)
- Every issued document (any type) and every finished scan is recorded in a first-party ledger (`usage_events`) and counted on the payer's monthly counter (`usage_counters`), in the action's own transaction, once each. The payer is the profile's creator (a co-owner's act counts to the creator); the month is the Asia/Jerusalem month.
- `GET /v1/billing.usage` reports this month's use against the plan's limits with a level per meter (ok, near 80%, nudge 90%, at_cap). Nothing is refused yet: MUT-731 (Starter) and MUT-733 (paid caps, the one-per-account over-cap gift) enforce caps by passing them to the same conditional upsert.
- Requests per day, route template, plan and status class are aggregated from the access log (`route_usage_daily`, no person).
- Operator › Usage (portal) reads it all: per plan, the people near or at a cap, one account's six months, the busiest routes, and a CSV export behind the passkey step-up. Server-side PostHog stays off (ADR-090); funnel events come from the portal and the phone with MUT-731's UI.
- Retention: events 13 months, counters 25 months, route statistics 90 days (daily `/jobs/v1/usage/prune`).

### Accountant-given trials (MUT-1351, ADR-469; dark behind `ACCOUNTANT_TRIALS`)
- An approved accountant's set-up (`POST /v1/accountant/customers`) may carry `trial { days, plan? }`: until `ACCOUNTANT_TRIAL_PILOT_ENDS_AT` (1 Feb 2027) a Business pilot grant of 1–60 days (cohort `accountant`, the accountant as referrer), after it a plain grant on the chosen plan for 1–30 days. Written in the set-up's transaction; `entitlement_grants.givenByUserId` names the accountant.
- The desk list shows each client's trial and `trialPolicy`; the accountant changes the length (`PUT …/trial`, days from the first day, a revoke + new grant) up to 60, or 90 once the operator gave the client `trial_cap_90`; a pilot trial stops changing when the window closes. The client's Billing shows a pilot trial as `pilot`, an after-pilot one as `accountantTrial`; at the end the client drops to Starter.

### Support desk (MUT-1238, ADR-470; dark behind `SUPPORT_DESK_ENABLED`)
- A person asks for help (`/v1/support/*`, person-scoped, optional profile as context) or, signed out, through `POST /v1/support/public` (Turnstile, ip limit). Each thread gets a priority from its category and a reply-by time in working hours (`support_settings`, default Mon-Fri 09:00-17:00 Asia/Jerusalem). A context pack (allow-listed keys only) tells staff the screen and version.
- Staff work the queue at `/v1/operator/support/*` (no passkey step-up for desk writes): reply or note, assign, status (closing needs an outcome), priority, saved replies, settings. Reads and writes are audited. Mail, alerts and the sweep are MUT-1374 (below); the portal and console screens with S1c/S1d.
- Staff can ask for an AI draft of a reply (MUT-1244, ADR-471; dark behind `SUPPORT_AI_DRAFTS_ENABLED`): grounded only in the thread, its context pack and the published guides; money, tax, refund, account-change and legal questions are refused; a person always sends it.
- The desk tells people by mail and push (MUT-1374, ADR-476; dark with `SUPPORT_DESK_ENABLED`): an acknowledgement with the reply-by time (never their text), the staff's reply as a mail and a `support_reply` push to an account's phone (MUT-1463; `data: {kind, threadId}`, the category label only), an alert to every operator on a P1 thread, and `POST /jobs/v1/support/sweep` every 10 minutes (Cloud Scheduler) that nudges the owner or all operators once at due-soon and once at late and purges threads past the retention setting.
- Reply by email (MUT-1242, ADR-477; dark with `SUPPORT_DESK_ENABLED`): `support-reply` mail carries `Reply-To: reply+<token>@mtb3a.cloud`; mail to that address (matching sender) joins the thread, a different sender opens a thread flagged `unverifiedSender`, `support@mtb3a.cloud` opens a thread by sender. It rides the receipts mail door (Worker `mtb3a-inbound`, webhook, Cloud Task); text only, history and signature cut, Message-ID idempotent, auto-replies ignored.
- Support numbers (MUT-1246, ADR-478): `GET /v1/operator/support/metrics?from&to` (reply times against the promise, P1 median in working minutes, threads per active customer per month, outcome mix, top categories, staff minutes x hourly cost) and Monday 08:00 Jerusalem `support-weekly` mail to every operator (`POST /jobs/v1/support/weekly`, Scheduler job counted by `support_desk`). Counts only, no migration.
- Reply dot source (MUT-1464, ADR-479): `/v1/me.supportUnread` (true while any of the person's threads has a staff reply they have not seen; one `EXISTS`, no migration; absent while the desk is off).
- Calls (MUT-1245, ADR-498; behind `support_desk`): staff offer an online call (a Google appointment, Calendar or Meet link), a callback (1-3 times; the person picks one and confirms a number, the pick is the booking) or an on-site quote (a staff note). The offer is an ordinary staff reply, so every client shows it. `support_calls` holds them; `support_settings.callAllowance` is the plans' calls a quarter (data, never plan limits; past it `409 CALL_NOT_IN_PLAN`, or an audited exception). The sweep reminds the owner 30 minutes before a booked call.
- Portal (MUT-1384, ADR-485): You › Help › «اطلب المساعدة» and «أسئلتك»; Ask (`?ask=`) and a thread (`?thread=`) open as drawers over any page (`src/hosted/support/`); load errors, record save failures and a guide's Need help? open Ask with the request or guide attached; `/support/{id}` → Home with the thread; the reply dot on the You island and the Help tab. Signed-out Ask waits for `support` in `/v1/self-service` (MUT-1467: true only while `SUPPORT_DESK_ENABLED`).
- Security (MUT-1510, MUT-1511, ADR-484): desk mail trusts the From only when it authenticates (`verifiedFrom`, DMARC aligned pass); otherwise a "Sender not verified" thread with no account and no acknowledgement. Intake caps in `support/limits.ts` (`SUPPORT_*` env): 5 threads/hour and 20/day per person (429), 1 P1 alert/hour per requester, 10 mails/hour per verified sender, 30 unverified mails/hour and 100 acknowledgements/hour for the desk. Retention changes need step-up, minimum 6 months, audited; desk changes are audited; account closure also deletes threads asked from the person's address.
- Console desk (MUT-1385): Operator › Messages, `/operator/support` and `/operator/support/{id}`: the queue by reply-by with each thread's state in words, the thread drawer (messages and tinted staff notes, context pack, account in brief, Take, priority, reply or note, saved replies in the thread's language, close with an outcome), Desk settings (hours, holidays, name on replies, hourly cost, saved replies), your name on replies at Operator › Your settings. Draft (MUT-1386) puts an AI draft (MUT-1244) in the reply box with its guides, or says why it refused; the reply is sent with `draftUsed`; hidden while drafts answer 404. Works while `SUPPORT_DESK_ENABLED` is off.

### Accountant partner program: attribution (MUT-580, ADR-374; dark behind `PARTNER_PROGRAM`)
- A partner (per-user feature `partner_program`) has one active `/join/<code>` link (`partner_links`). Every new account created through it gets one `referrals` row (first referrer wins); so do customers a partner creates (PROVISIONED) and pilot testers a pilot grant names him for (PILOT), each behind its own switch. Self and same-business-domain sign-ups are VOID with the reason.
- SIGNED_UP → PAYING on the first paid period (MUT-581's invoice mirror; until then the first active subscription), → EXPIRED after 90 days (daily `/jobs/v1/partners/referral-sweep`). The operator rotates codes and assigns or voids referrals, audited.
- `GET /v1/partner` (counts, no names, no amounts), `GET /v1/join/{code}` (`{valid}` only); `/join/*` is an app-link path.
- MUT-581 (ADR-375): every paid invoice is mirrored in `billing_invoices` (net, tax, currency, refunds, disputes, card fingerprint) from the Stripe webhook; the operator's Partners report (`/v1/operator/partners`, per-partner referrals, CSV) derives the funnel from it at read time: first/second payment, retained 30/60/90, churn, revenue per currency, earned, flags, against an organic baseline.

### Quotes (MUT-1975, ADR-627; server built, behind `QUOTES`)
- A quote (`QUOTE`, הצעת מחיר, QT-0007) is issued like any document but has no Tax Authority code: never allocated, never in the uniform file, journal, PCN874, VAT reports or the period pack; it posts no Owed or Received and is never capped (usage detail QUOTE). It stands until `validUntil` (default +30 days); Open, Partly converted, Converted, Expired, Cancelled are derived (`issuing/quote.ts`, mirrored in `issued_document_states`). It is cancelled by a CX record.
- It converts in shares (All, a percent with 2 decimals, an amount) into the business type's `quoteTargets` (tax invoice, payment request, invoice-receipt; an exempt dealer a payment request or receipt). Each conversion is an ordinary issue plus an insert-only `quote_conversions` row (share chosen, issued total, outcome and note when amended). A cancelled payment request or a fully credited invoice returns its share. `GET /v1/issued-documents/{id}/convert-start` gives the share and the lines to start from; the client statement names each share's quote. Portal and phone screens are still to come.

### Invoicing for everyone; the Tax Authority connection on paid plans (MUT-736, ADR-282)
- **The issuer's country (MUT-740, ADR-287):** `issuer_details.country` (IL by default) decides whose invoicing rules apply; only countries in `INVOICING_JURISDICTIONS` (default `IL`) can save issuer details or issue, the country is locked after the first document, and an Israeli issuer's VAT number must pass its check digit. `GET /v1/issuing/setup` tells the clients `country`, `countryLocked` and `liveJurisdictions`.
- With `INVOICING_FOR_ALL` on, every business profile issues invoices, receipts and credit notes with no operator grant, and `/v1/me` names `invoicing` for everyone (shipped phone builds open issuing). Off, the operator's per-person `invoicing` grant decides (the kill switch). Two-step sign-in is still required to issue where MUT-710's gate is on.
- **Received allocation numbers are checked with the Tax Authority** (MUT-574, ADR-553, ADR-629): over the profile's own connection, `POST /v1/allocation-numbers/check` (a draft) and `POST /v1/expenses/{id}/allocation-check` (keeps the outcome on the expense as `allocationCheck`; an edit of a compared field clears it). Portal: the ✦ Allocation number tool (option C: field, Upload the invoice), Fill in the expense drawer, checks after save / confirm / approve; only problems show. Phone: the More and Expenses + tile and check screen (mutaba3a-flutter, MUT-1940).
- The automatic Tax Authority connection (allocation numbers requested by MTB3A) is on Solo and above (`PLAN_FEATURES`). On Starter (MUT-731) connect refuses with 409 `PLAN_LIMIT`, a kept connection is `suspended` (kept, resumes on upgrade), and invoices at or over the threshold take a number typed by hand (MUT-711's panel, unchanged). The portal's step 5 offers Upgrade to Solo instead of Connect.

### Distribution Channels
- **Direct**: mtb3a.com and app.mtb3a.com; the phone app in the App Store and Google Play.
- **Partners**: Malafat (firms whose Malafat subscription covers their MTB3A profile, ADR-160).

---

## 9. Cost Structure

### Current Monthly Costs: ~$0

| Service | Cost | Notes |
|---------|------|-------|
| Netlify | $0 | Free tier sufficient |
| GitHub | $0 | Free for public repos |
| Domain | ~$12/year | mtb3a.com (Namecheap, DNS on Cloudflare) |
| Code Signing | ~$99/year | Apple Developer (macOS) |

### Scaling Costs (at 10K+ users)
- Still $0/month for hosting (static site)
- No per-user costs (no server, no database)
- Only costs: domain + code signing + development time

---

## 10. Technology Stack Summary

| Layer | Technology | Version | Purpose |
|-------|-----------|---------|---------|
| **UI Framework** | React | 19.2.0 | Component rendering |
| **Build Tool** | Vite | 7.2.4 | Dev server, bundling |
| **Router** | TanStack Router | 1.144.0 | Type-safe routing |
| **Data Fetching** | TanStack Query | 5.90.16 | Cache, mutations |
| **Forms** | React Hook Form | 7.70.0 | Form state |
| **Validation** | Zod | 4.3.5 | Schema validation |
| **State** | Zustand | 5.0.9 | UI state |
| **Database** | Dexie | 4.2.1 | IndexedDB wrapper |
| **Desktop** | Tauri | 2.x | Native shell |
| **Testing** | Vitest | 4.0.16 | Unit/integration tests |
| **Linting** | ESLint | 9.x | Code quality |
| **Types** | TypeScript | 5.9.3 | Type safety |

---

## 11. File Structure

```
mini-crm/
├── .claude/                    # AI assistant context
│   ├── SYSTEM_OVERVIEW.md     # This file
│   ├── DECISIONS.md           # Architectural decisions
│   ├── COMPONENT_REGISTRY.md  # Reusable components
│   ├── PATTERNS.md            # Code patterns
│   └── CHANGELOG.md           # Change history (tech debt: Jira, label tech-debt, epic MUT-804)
│
├── src/
│   ├── components/            # Reusable UI components
│   │   ├── layout/           # AppShell, SidebarNav, TopBar
│   │   ├── drawers/          # Form drawers (Transaction, Client, etc.)
│   │   ├── ui/               # Base UI kit (Button, Input, Card)
│   │   ├── filters/          # Filter controls
│   │   ├── tables/           # Data tables
│   │   └── modals/           # Dialog modals
│   │
│   ├── pages/                 # Route page components
│   │   ├── overview/         # Dashboard
│   │   ├── projects/         # Project CRUD
│   │   ├── clients/          # Client CRUD
│   │   ├── expenses/         # Expense tracking
│   │   └── settings/         # App configuration
│   │
│   ├── db/                    # Data layer
│   │   ├── database.ts       # Dexie schema
│   │   ├── retained/         # Row types for tables whose UI was removed (ADR-029)
│   │   ├── repository.ts     # Main repo exports
│   │   └── aggregations.ts   # Query helpers
│   │
│   ├── hooks/                 # React hooks
│   │   ├── useQueries.ts     # TanStack Query hooks
│   │   └── use*.ts           # Feature-specific hooks
│   │
│   ├── lib/                   # Utilities
│   │   ├── i18n/             # Translations
│   │   ├── theme/            # Theme system
│   │   ├── stores.ts         # Zustand stores
│   │   ├── dates.ts          # Date-only logic: overdue, due-soon (ADR-022)
│   │   └── utils.ts          # Formatting helpers
│   │
│   ├── types/                 # Type definitions
│   ├── demo/                  # Demo mode
│   └── router.tsx             # Route definitions
│
├── src-tauri/                 # Tauri (Rust) shell
├── public/                    # Static assets
├── dist-web/                  # Web build output
├── dist-desktop/              # Desktop build output
└── docs/                      # Documentation
```

---

## 12. Performance Characteristics

### Bundle Sizes (Production)

| Chunk | Size (gzip) | Contents |
|-------|-------------|----------|
| vendor-react | ~45KB | React, ReactDOM |
| vendor-router | ~15KB | TanStack Router |
| vendor-query | ~12KB | TanStack Query |
| vendor-forms | ~20KB | React Hook Form, Zod |
| vendor-db | ~35KB | Dexie |
| app | ~150KB | Application code |

### Runtime Metrics

| Metric | Target | Current |
|--------|--------|---------|
| First Contentful Paint | <1.5s | ~1.2s |
| Time to Interactive | <3s | ~2.5s |
| Ledger render (100 rows) | <50ms | ~30ms |

### Database Scaling

| Records | Query Time | Notes |
|---------|-----------|-------|
| 1,000 transactions | <20ms | Typical freelancer |
| 10,000 transactions | <100ms | Power user |
| 50,000 transactions | <500ms | Pagination recommended |

---

## 13. Revision History

| Date | Version | Changes |
|------|---------|---------|
| 2026-12-13 | 1.417.0-mut667 (API) | MUT-667 (ADR-544): documents in USD, EUR and JOD with their shekel equivalent at the Bank of Israel representative rate on or before their date (or the person's own rate), frozen on the INSERT-only row; `representative_rates` (BOI SDMX, `BOI_RATES_URL`); `legalAmountsOf` is the one reader of legal figures; behind `issuing_foreign_currency`; IL pack 1.1.0 |
| 2026-10-26 | 0.2.2 | MUT-445 (ADR-203): the desktop apps, their release pipeline and update check, and the free web app at /app retired; the website is the landing, privacy and terms |
| 2026-10-20 | 0.3.15 | MUT-327: pilot operator runbook (`docs/operations/pilot-runbook.md`), restore drill script and the one-profile export, restore and purge tool (ADR-157); drill against production pending Basel |
| 2026-10-16 | 0.1.6 | MUT-24: locale files split by feature + key check (121 orphans removed, 2 raw-key bugs fixed); What's new after an update from `release-notes.json`, with a release gate (ADR-151) |
| 2026-10-16 | 0.0.65 | MUT-237: change your own password from the account menu (`POST /v1/me/password`, API 1.31.0-mut237); other sessions revoked, this one stays signed in |
| 2026-10-16 | 0.0.65 | MUT-236: portal `/setup` page for setup links (check, set password, sign in; token stripped from the URL); ships with MUT-235 in one server release |
| 2026-02-09 | 0.0.48 | Initial SYSTEM_OVERVIEW created |
| 2026-10-11 | 0.0.65 | MUT-43: hosted portal build target (sign-in, session states, six read views), bundle-separation check, i18n core split |
| 2026-10-11 | 0.0.65 | MUT-44: hosted expense capture (shared form, drawer, pickers, receipts) — the portal's only write, closing epic MUT-34's build work |
| 2026-10-11 | 0.0.65 | MUT-45: the API serves the hosted portal from its own origin (static assets, SPA fallback, CSP incl. the GCS upload host), `deploy.sh` and CI build it into the image; no custom domain — epic MUT-34's build work now reachable in a browser |
| 2026-10-12 | 0.0.65 | MUT-83: the Clients list's Owed now equals Home's; per-business rows; No client / Archived clients rows; `/income` filters in the URL (ADR-049) |
| 2026-10-12 | 0.0.65 | MUT-62: `/income` and the project Transactions tab show each entry's title (What), cut to one line with the full title on hover and focus (`TruncatedTitle`); untitled shows a dash |
| 2026-10-12 | 0.0.65 | MUT-84: Clients split view on wide windows (layout route, `BREAKPOINTS.clientsSplit`, keyboard walk, list search/sort in the URL) (ADR-050) |
| 2026-10-12 | 0.0.65 | MUT-82: Record Payment from Home's Needs attention with Undo; row slide-out (`rowExit`); toast groups and pause; drawer `onRecorded`; exit snapshots drop ids (ADR-055) |
| 2026-10-12 | 0.0.65 | MUT-81: after-save feedback — a saved row tints if visible, a toast names where it went if not, with Show; one shared `savedFlashStore`/`useSavedFlashRows` claim mechanism across five lists; shared `isolate()` (FSI) replaces two private bidi copies (ADR-057) |
| 2026-10-14 | 0.1.4 | MUT-91: the portal picks up press feedback (app-wide, CSS `scale`), the shared spring drawer (already MUT-80) and after-save feedback for expenses and conversions; API `anchor` on the two list endpoints (1.21.0-mut91); saved-flash backstop waits for fetching lists; RTL tint rail fixed (ADR-074, ADR-057 §8) |
| 2026-10-14 | 0.1.4 | MUT-182: self-service standalone hosted profiles — `/v1/profiles` create/rename/currency/type (cap 6), owned-profile standalone guarantee, type-keyed expense presets, portal income gate on `owned` (API 1.22.0-mut182) |
| 2026-10-13 | 0.0.65 | MUT-141: currency conversion logging — new `kind:'conversion'` Transaction, excluded from P&L totals, on a new dedicated `/conversions` page gated by a 7th feature flag (ADR-068) |
| 2026-10-13 | 0.1.1 | MUT-138: CSV import writes expense rows into `db.expenses` via `expenseRepo` instead of `db.transactions`, with `profileId` threaded through every entity one import run creates; `ProjectDetailPage` routes a legacy `kind:'expense'` row to a new `LegacyExpenseEditDrawer` instead of the wrong-table `ExpenseDrawer`; `TransactionsPage.tsx`/`ImportDataModal.tsx` confirmed dead code before MUT-145 deleted them the same day (ADR-069) |
| 2026-10-14 | 1.23.0-mut194 (API) | MUT-194: conversions are edited (PATCH, If-Match) and soft-deleted (DELETE) on the server and in the portal; Malafat's audit feed hides conversion activity; JOD in the portal's conversion form; keyboard-reachable clickable rows in `HostedTable` (ADR-075, supersedes ADR-070 §2) |
| 2026-10-15 | 1.25.0-mut191 (API) | MUT-191: Malafat suggestions in the hosted portal — account-menu link + switch, one Clients card, a note on a new business profile; stored per user on the server (`User.malafatSuggestions`, `PATCH /v1/me/malafat-suggestions`, unioned dismissals, no audit); nothing for Malafat customers or on personal profiles and firms (ADR-078 amended) |
| 2026-10-15 | 1.26.0-mut223 (API) | MUT-223: change the date of a saved Owed entry or captured payment (`PATCH /v1/income/{id}`, `PATCH /v1/payments/{id}`), date only, owned profiles only, If-Match; `IncomeResponse.version`; Malafat's audit feed hides re-dates (ADR-083) |
| 2026-10-15 | 1.27.0-mut227 (API) | MUT-227: every hosted money date is refused more than ten years before the organization's today, on create and edit; `DATE_INVALID` carries `details.bound`; the portal and the phone say "more than ten years ago" (ADR-086) |
| 2026-10-18 | 1.35.0-mut280 (API) | MUT-280: AED, SAR, QAR (2 dp) and BHD, OMR (3 dp) on every money endpoint; `USD_PEGS` replaces the JOD constant, every pair priced through USD, `derived` = either side pegged; `currencies` on Me and the device session; `docs/fx/pegs.json`; analytics contract 1.2.0. Portal types follow in MUT-281, released together (ADR-098, TD-170) |
| 2026-10-22 | 1.47.0-mut388 (API) | MUT-388: ILS, USD, EUR and JOD only; the Gulf five go from `SUPPORTED_CURRENCIES`, `USD_PEGS` and `docs/fx/pegs.json`; `parseMoney` refuses a currency with no exponent (422 `AMOUNT_INVALID`); analytics contract 2.0.0; `scripts/currency-rows.sh` release gate (ADR-166) |
| 2026-10-16 | 1.28.0-mut228 (API) | MUT-228: `GET /v1/fx-rates?base=` serves ECB reference rates (via Frankfurter) for every supported currency, JOD from the USD peg; sessions and device sessions only, display only; cached per instance with a 7-day age cap, no redirects, https-only provider, filled at startup; new error code `FX_RATES_UNAVAILABLE` (503); config `FX_RATES_URL`, `FX_RATES_TTL_MINUTES`, `FX_RATES_TIMEOUT_MS` (ADR-087) |
| 2026-10-15 | 1.24.0-mut209 (API) | MUT-209: a user created without `locale` is Arabic (`CreateUserRequest.locale` defaults to `ar`), so its personal profile is شخصي and the portal adopts Arabic after sign-in; existing accounts unchanged |
| 2026-10-13 | 1.20.0-mut161 (API) | MUT-161: hosted `/v1/conversions` (create + read only), the server-side counterpart to MUT-141 that unblocks MUT-159 (mobile); new `Conversion` Prisma model (own table, not a kind column), new hosted-only `/conversions` page/drawer, session+device-session only (ADR-070) |
| 2026-10-14 | (portal, no API change) | MUT-183: the portal creates and manages its own owned profiles — ProfileSwitcher gains "+ New profile"/"Manage profiles", a URL-driven drawer tree (create / manage list / edit pane), attempt-scoped Idempotency-Key, and an inline type-change confirm against the server's uncategorized-expense preview; the no-profile empty state no longer says "ask your operator" (ADR-037 amendment, qa-reconcile fixed a page-filter-rewrite bug that could silently close a shell drawer) |

## MUT-373 — Co-owners (2026-10-21, ADR-163)

- **Model**: a co-owner is an OWNER `Membership` on an owned BUSINESS profile; the creator stays `ownerUserId`. Up to 3 owners. One rule, `ownsProfile` (`server/src/personal-profile.ts`), gates every owner write; `SessionAuth.membershipRole` carries the role from `selectProfile`.
- **Paths**: the operator adds (`grant:user --role owner`, `memberships.grantOwner`); a co-owner leaves or the creator removes (`DELETE /v1/profiles/{id}/owners/{userId}`, `memberships.removeOwner`); the creator can't leave (TD-194). `/v1/me` and the profile responses carry `owners` and `firmRequestedBy` (API 1.43.0-mut373).
- **Guards**: a shared profile stays BUSINESS (`CO_OWNED`); firm enable keeps every OWNER; `npm run pre-roll` stops a deploy on a stray membership; `purge-user` refuses a creator with co-owners. Billing still follows the creator (TD-193).
- **Invites (MUT-1098, ADR-387; behind `OWNER_INVITES`)**: the main owner invites partners by email (`/v1/profiles/{id}/owner-invites`, table `owner_invites`); a pending invite holds a seat (owners + pending ≤ 3, under the row lock); the invitee accepts with the exact address, signs up from the link on the portal, or declines without signing in (`/v1/owner-invites/*`, link `/owner-invite#token`, AASA `/owner-invite*`). `/v1/me` and the profile responses carry `ownerInvites` (every owner) and `ownerLimit`. Mails `owner-invite`, `owner-invite-accepted`.
- **Handover (MUT-834, ADR-387 amendment; behind `OWNER_INVITES`)**: the main owner asks a co-owner to take over (`POST|DELETE /v1/profiles/{id}/handover`, a HANDOVER `owner_invites` row, 14 days); the co-owner accepts or declines in the app (`/v1/owner-invites/{inviteId}/accept-handover|decline-handover`, `/v1/me` `handoverOffers`) or from the mailed link. The receiver's PROFILE_LIMIT / PLAN_LIMIT are checked at accept. The old main owner stays a co-owner and may leave. Operator: `npm run transfer:owner` (immediate). Mails `owner-handover`, `owner-handed-over`.
- **Portal (MUT-1099)**: Owners section in place (Invite a partner, pending / declined / ended rows, Hand over, Take over card) and `/owner-invite` (accept, decline, create an account from the invitation, handover Take over). Hidden while `ownerInvites` is null.
- **Portal**: Owners section in the edit pane, shared cue in the switcher and list, cap hint, lost-access banner, leave → personal profile. Hidden in local mode (one person).

## MUT-333 — Close my account (2026-10-24, ADR-188, web half)

- **Close**: You › Account's last row opens the Close my account drawer (`?closeAccount=true`) → `POST /v1/me/closure {password}`: Stripe subscriptions end at the period end (past-due ones now, open checkouts expired), other sessions revoked, an `account-closing` mail (en/ar) names the deletion day. The closure lives on the user row (`deleteAfter` = +30 days).
- **Grace**: a closing session reaches only `GET /v1/me`, `DELETE /v1/me/closure` (Keep my account) and sign-out; anything else is 403 `ACCOUNT_CLOSING`. The portal's AuthGate shows the closing page. Past the deadline the account no longer signs in.
- **Hard delete**: Cloud Scheduler hourly → `POST /jobs/v1/accounts/purge` (operator: `npm run accounts:purge [-- --dry-run]`): claim → delete the Stripe customers → one transaction (own profiles deleted; a shared one passes to a co-owner; records elsewhere anonymized; audit scrubbed to a tombstone; the person's own rows deleted) → empty the deleted profiles' bucket prefixes (`storage_purges` queue). At most 25 a run.
- **Phone**: not built yet (MUT-371/364 phase); the contract is §7 of `.claude/designs/mut-333-close-account.md`.

## MUT-115 — Passkeys (2026-10-25, ADR-190, web half)

- **Sign in:** /sign-in offers "Sign in with a passkey" and passkeys in the email field's autofill, where passkeys work on the host (RP ID `mtb3a.com`). `POST /v1/passkey-challenges` → the platform sheet → `POST /v1/sessions/passkey` (portal cookie) or `/v1/device-sessions/passkey` (phone token). Same throttle, lockout and 401 as the password.
- **Manage:** You › Account › Passkeys: add (a sign-in under 10 minutes old, else the password), rename, remove (signs out the sessions it opened). At most 10. A password change keeps passkeys.
- **Infra:** `WEBAUTHN_RP_ID` from stage live; the apex proxies the portal's AASA for iOS `webcredentials`.
- **Phone:** not built yet (the run's phone phase): it ports Malafat's `WebAuthnService` on the `passkeys` package against the same routes.
- **Suggestion (MUT-370, ADR-191):** after a sign-in, Home shows "Add a passkey: the more secure way to sign in" while `/v1/me` `user.passkeyPrompt.due` (no passkey, fewer than 3 Not nows, not hidden 30 days; stored on `users.passkeyPrompt`, `PATCH /v1/me/passkey-prompt`). It waits for the trial's first-run step. The phone half reads the same field.
- **At setup (MUT-619, ADR-257):** right after `/setup` sets the password and signs in, a device that can make a passkey is offered one before Home ("Create a passkey" / Not now). Same `passkeyPrompt` rules (`passkeyOfferable`): Not now spends one of the three offers, so Home doesn't ask again for 30 days. The password stays required (ADR-159 d9). `/accountant-invite` doesn't offer it yet.
- Account roles (MUT-787, ADR-363): `/v1/me` `user.roles = { business, accountant, choiceMade }` from stored times on the person (`businessAt`, `accountantAt`, `privateChosenAt`). `choiceMade` says the signup choice was made (business or private); the phone records it after a phone-first signup with `POST /v1/me/signup-choice`. `business` is the person's own: the signup choice (MUT-788), creating or retyping a BUSINESS profile, or `POST /v1/me/signup-choice` "business"; it is never turned off. `accountant` is the operator's, set and cleared with desk approval. Only `roles.accountant` shows the Client books corner, the desk's plan prompt and the Accountant plan offer; a client-book grant alone gives neither role. The phone reads the same flags (MUT-789).
- Accountant pages (MUT-562, ADR-250): `/client-books` (the desk of profiles shared with an accountant, outside any profile, with a corner beside Reports) and `/client-books/$profileId` (one client read-only by whole months, totals per currency, receipts); the public `/accountant-invite` (accept, or sign up then sign in) and `/share` (a share link opened with a PIN). Public pages count cookieless only.

## MUT-710 — Two-step sign-in and the 12-month authentication log (2026-11-22, ADR-274, server half)

- A person can turn on a second step: an authenticator app (TOTP) or an emailed code, with 10 recovery codes (`/v1/me/two-factor…`). With it on, every first step (password, passkey, emailed sign-in code, Malafat) and every setup link answers `TWO_FACTOR_REQUIRED` with a challenge; `POST /v1/sessions/two-factor` / `/v1/device-sessions/two-factor` finish it. `auth/sign-in.ts` `beginOrIssue` / `finishTwoFactor` are the only session minters; `auth/two-factor-flow.ts` holds challenges, codes and the atomic counting.
- Issuing and the Tax Authority need it (`requireTwoFactor`, 403 `TWO_FACTOR_SETUP_REQUIRED`); disconnecting doesn't.
- Every authentication event is an `auth_event` line (`observability/auth-log.ts`) kept 365 days in the `auth-events` Cloud Logging bucket (`auth_log.tf`).
- Portal and phone screens follow `.claude/designs/mut-710-wireframes.html` (approved 2026-11-22); not built yet.

## MUT-1151 — Attack alerts and the incident register (2026-12-04, ADR-420, MUT-710 gap 3–4)

- `server/src/security/attack-alerts.ts` (`SecurityAlerts`) acts as each event happens, beneath the guard: a lockout, 3 wrong second steps, a sign-in from a device the account hasn't used (`security/device.ts`: session kind + browser and OS families, keyed digest), two-step sign-in turned off or reset, and a profile's Tax Authority connect, disconnect or refused refresh (every owner). The person gets the `security-alert` mail (ar/en/he, at most one per kind an hour) and Me `securityAlerts` (newest 3 unseen; `POST /v1/me/security-alerts/seen`).
- Failed sign-ins are counted in Postgres per IP digest and site-wide in 10-minute windows (`auth_failure_windows`); at `ATTACK_IP_FAILURES` / `ATTACK_SITE_FAILURES` the API logs `security.attack_suspected` (Cloud Monitoring policy `security`, `monitoring.tf`) and opens a `security_incidents` row. Lockouts, second-step lockouts, operator resets and refused refreshes open rows too. The operator: `npm run security:incidents`, `security:incident-close`, `two-factor:coverage`.
- Procedure: `docs/operations/incident-procedure.md` (MUT-1154).

## MUT-1060 — Books check (2026-12-03, ADR-432, epic MUT-1055)
A deterministic server engine (`server/src/books-check/`) checks one profile and stores a report: copies (R1), one payment's two documents (R2), unfiled receipts (R3), expenses without a receipt (R4, business profiles), receipt ↔ expense matches (R5), duplicate expenses (R6), data quality (R7). EXACT vs SUGGESTED; only EXACT R1/R2/R5 are Fix-all candidates (MUT-1094). Routes `/v1/books-check/{runs,latest,counts}`, `checks` on receipts, `Me.booksCheck`; the report and checks carry `subjects` (record summaries) and the checks a `role` (MUT-1219); apply takes a picked candidate and approve can file an R2 pair (`fileWith`); full access on paid plans, counts on Starter and trial, none for a firm's SUBMITTER. Behind `BOOKS_CHECK`.

- **R8 (MUT-1364, ADR-502, ENGINE_VERSION 4):** the same file (EXACT) or purchase (SUGGESTED) in two of one person's own profiles (`books-check/siblings.ts`: same creator, never an accountant grant, a share or a firm). Shown in both profiles' reports; Keep in {profile} deletes the other copy in whichever profile it is (owner of that profile only, 30-day Undo), Both are right is dismissed in both. Never in Fix all. The portal pair card is MUT-1365, the phone's MUT-1366.

## MUT-660 — Documents due per client (2026-11-22, ADR-270)

- **What is due** is derived on each read from the client's documents preference (else the profile default, On payment) and what is issued or attached: `server/src/issuing/documents-due.ts`. Served by GET /v1/documents-due (grouped by client) and /count; Issue all is POST /v1/documents-due/issue (one client, ≤25, through the single issue).
- **Income backing (MUT-2027, ADR-619):** on a business profile each Owed and Received row carries `backing` (its documents with roles BILLS / PROVES_PAYMENT / CREDITS, a state from its money, `overdue`, and what it awaits), derived on read by `server/src/income/amount-backing.ts`; absent on personal profiles and for Malafat keys. `npm --prefix server run report:income-backing -- --org <uuid>` counts it, read-only.
- **Expense backing (MUT-2029, ADR-620):** business expenses and bills carry `backing` (their supplier documents, proof of payment, deductible VAT, To pay / Partly paid / Paid for bills), derived on read by `server/src/expenses/backing.ts`, which also holds the one proof-of-payment rule Needs receipt reads (`NON_PROOF_KINDS`; a tax invoice alone is not proof while `TAX_INVOICE_PROVES_PAYMENT` is false). The VAT summary splits input VAT by tax invoice.
- **Owed VAT mode (MUT-2028, ADR-621):** an Owed on a business profile that charges VAT may be recorded VAT included or Before VAT (`pricesIncludeVat` on POST /v1/income; `/v1/me` `income.owedVatDefault`, the profile's own setting, Before VAT first, set with PATCH /v1/profiles `owedPricesIncludeVat`; portal drawer checkbox and profile-settings select); it is stored STANDARD_RATED with its split, `receivables.pricesIncludeVat` marks it (null elsewhere, cleared when a tax invoice takes it), issuing a Plus VAT Owed sends its net, and its VAT is no output VAT until the tax invoice.
- **Income backing (MUT-2027, ADR-619):** on a business profile each Owed and Received row carries `backing` (its documents with roles BILLS / PROVES_PAYMENT / CREDITS, a state from its money, `overdue`, and what it awaits), derived on read by `server/src/income/amount-backing.ts`; absent on personal profiles and for Malafat keys. `npm --prefix server run report:income-backing -- --org <uuid>` counts it, read-only.
- **Expense backing (MUT-2029, ADR-620):** business expenses and bills carry `backing` (their supplier documents, proof of payment, deductible VAT, To pay / Partly paid / Paid for bills), derived on read by `server/src/expenses/backing.ts`, which also holds the one proof-of-payment rule Needs receipt reads (`NON_PROOF_KINDS`; a tax invoice alone is not proof while `TAX_INVOICE_PROVES_PAYMENT` is false). The VAT summary splits input VAT by tax invoice.
- **Layout C lists (MUT-2069, ADR-622):** `GET /v1/issued-documents?billing=true` keeps only the documents that stand for an amount (305, live 300, and 320/400 issued against no bill; `server/src/issuing/billing-documents.ts`) and adds `paidBy`; `GET /v1/expenses?receipt=with` also lists a bill payment's expense by its bill's documents. Analytics 2.164.0 holds the epic's events.
- **Income backing (MUT-2027, ADR-619):** on a business profile each Owed and Received row carries `backing` (its documents with roles BILLS / PROVES_PAYMENT / CREDITS, a state from its money, `overdue`, and what it awaits), derived on read by `server/src/income/amount-backing.ts`; absent on personal profiles and for Malafat keys. `npm --prefix server run report:income-backing -- --org <uuid>` counts it, read-only.
- **Expense backing (MUT-2029, ADR-620):** business expenses and bills carry `backing` (their supplier documents, proof of payment, deductible VAT, To pay / Partly paid / Paid for bills), derived on read by `server/src/expenses/backing.ts`, which also holds the one proof-of-payment rule Needs receipt reads (`NON_PROOF_KINDS`; a tax invoice alone is not proof while `TAX_INVOICE_PROVES_PAYMENT` is false). The VAT summary splits input VAT by tax invoice.
- **Owed VAT mode (MUT-2028, ADR-621):** an Owed on a business profile that charges VAT may be recorded VAT included or Before VAT (`pricesIncludeVat` on POST /v1/income; `/v1/me` `income.owedVatDefault`, the profile's own setting, Before VAT first, set with PATCH /v1/profiles `owedPricesIncludeVat`; portal drawer checkbox and profile-settings select); it is stored STANDARD_RATED with its split, `receivables.pricesIncludeVat` marks it (null elsewhere, cleared when a tax invoice takes it), issuing a Plus VAT Owed sends its net, and its VAT is no output VAT until the tax invoice.
- **Layout C lists (MUT-2069, ADR-619):** `GET /v1/issued-documents?billing=true` keeps only the documents that stand for an amount (305, live 300, and 320/400 issued against no bill; `server/src/issuing/billing-documents.ts`) and adds `paidBy`; `GET /v1/expenses?receipt=with` also lists a bill payment's expense by its bill's documents. Analytics 2.163.0 holds the epic's events.
- **Income backing (MUT-2027, ADR-619):** on a business profile each Owed and Received row carries `backing` (its documents with roles BILLS / PROVES_PAYMENT / CREDITS, a state from its money, `overdue`, and what it awaits), derived on read by `server/src/income/amount-backing.ts`; absent on personal profiles and for Malafat keys. `npm --prefix server run report:income-backing -- --org <uuid>` counts it, read-only.
- **Expense backing (MUT-2029, ADR-620):** business expenses and bills carry `backing` (their supplier documents, proof of payment, deductible VAT, To pay / Partly paid / Paid for bills), derived on read by `server/src/expenses/backing.ts`, which also holds the one proof-of-payment rule Needs receipt reads (`NON_PROOF_KINDS`; a tax invoice alone is not proof while `TAX_INVOICE_PROVES_PAYMENT` is false). The VAT summary splits input VAT by tax invoice.
- **Desk books band (MUT-2071, ADR-623):** `GET /v1/summaries/books` gives a business client's Receivables (from the tax invoice onward), Billed without a tax invoice, Payables and the period's VAT per currency; the client's book shows them under `business_terms`.
- **Not for invoice** is a mark on an Owed or a Received (bulk or If-Match on one), refused while a tax document is linked. It takes the entry out of documents due and out of Invoice income; the income stays in All income and every export.
- **Take over or link**: a document takes over an untouched recorded Owed or an unallocated captured Received; anything else is issued linked only (`fromEntryMode`).
- **Books split** on invoicing profiles only: Reports (`invoiceSplit`), the monthly summary, share links, the Excel `invoice_status` column.
- **Portal**: Documents › To issue (Issued · To issue · Files), Home's To issue group, the row mark on Owed and Paid, the client's Documents field, the profile default in the invoicing setup, Reports' income card. Hidden where invoicing is off and on this device.

- **Jurisdiction packs (MUT-741, ADR-287):** `server/src/jurisdictions/` holds a pack per country (`il/` is Israel's: document codes, VAT table, tax-ID check digit, allocation numbers and the Tax Authority client, the uniform file, retention). The issuer's country (`issuer_details.country`, MUT-740) selects the pack (`packFor`, `issuerPackOf`); core code imports `jurisdictions/index.ts` only (`boundary.test.ts`). Code with no issuer in hand uses `defaultPack()` (Israel) and is named in a list that may not grow (TD-349).

- **Document stamp (MUT-742):** every `issued_documents` row carries `jurisdiction` and `jurisdictionPackVersion` (what it was issued under; rows from before read IL and 1.0.0) next to `coreVersion`; the issuer has a `vatIdScheme` and the document's issuer snapshot freezes `country` and `vatIdScheme`. A clearance record per document and a customer's country and tax ID scheme come with MUT-743 and MUT-667 (TD-351).

- **Rules read (MUT-743):** `GET /v1/issuing/rules` serves the clients what to show and ask for from the issuer's jurisdiction pack (business types, document types and what each form asks, currency, languages, tax-ID mask, per-line VAT exemption, clearance kind); `live: false` is "not available yet". The portal and phone read it in follow-up pieces; until then they keep their compiled-in Israeli values.

## MUT-9 — client statement download (2026-11-29, ADR-355)
- The client page's ledger card has **Download statement** (`?statement=true`): a CSV of the card's Period, built in the browser from `GET /v1/customers/{id}/statement` (one block per currency, never summed; billed, received and balance are the server's totals). Signed in and signed out run the same code. No API change.

## MUT-665 — client statement PDFs and the live link (2026-11-29, ADR-364; ADR-355 point 9)
- The ledger card's one **Statement** button opens the drawer with three formats: For the client (A4 portrait, letterhead, balance box, note), For the accountant (A4 landscape, every column, the QR to the live link only while one exists, checked-by line) and Spreadsheet (MUT-9's CSV). PDFs come from `POST /v1/customers/{id}/statement/pdf` in Arabic, Hebrew or English, figures from `buildStatement` so they match the card. Signed out only the spreadsheet shows.
- The owner can publish one **live statement link** per client and currency (`app.mtb3a.com/s#<token>`, the token derived from the link id with the session pepper, never stored). The public page shows the latest 500 movements and a client-layout PDF; turned off it answers 410 and the page says the link is no longer active; Undo within 10 minutes.
- The phone's send sheet is the Flutter repo's.

## MUT-507 — The invoice inbox (2026-12-05, ADR-448, epic MUT-1294, server half)
- **What it is.** Copies of invoices a business issued elsewhere wait as To review (`income_invoices`), are read, matched and approved into income. Hosted only: the routes are mounted outside the portal's local routes, behind the server switch `INVOICE_INBOX` (needs `SERVER_OCR`). Signed out, the portal does not offer it.
- **Who.** Owner or co-owner of a Business profile that is not a Malafat firm, signed in as a person. Others get 403 `PROFILE_KIND_NOT_ALLOWED` or `READ_ONLY_PROFILE`. Accountants are excluded in v1.
- **Routes** (`/v1/income-invoices`): `uploads`, `uploads/complete`, list, `counts`, `{id}`, `{id}/file`, `PATCH {id}`, `approve`, `{id}/discard`, `{id}/move-to-receipts`. Job: `POST /jobs/v1/income-invoices/read` (Google OIDC): `{invoiceId}` reads, `{invoiceId, phase: 'ai'}` runs the AI read, no body sweeps.
- **The job.** Lease 90 s, 3 attempts, give up after 30 minutes. The sweep asks again for lapsed OCR and AI reads, removes the files of discarded and moved items after 30 days and uploads never finished in a day. Cloud Scheduler `invoice-read-sweep` every 5 minutes.
- **AI fallback.** After the OCR read, an item missing its number, date or total is read by the AI for an opted-in uploader on a paid plan with room under the AI-read cap. It fills only empty fields and never a field a person corrected.
- **Approval** writes the MUT-647 link, so documents-due and the issue gate keep working. MUT-647's list, file and remove routes also pass the inbox gate.

## MUT-509 — Income › Invoices in the portal (2026-12-06, epic MUT-1294)
- **Where.** `/p/$profileId/owed/invoices` (`InvoicesPage`), a tab beside Owed shown only where `/v1/me` lists `invoice_inbox` and the profile is an owned Business one (signed in); a 403/404/503 on the counts or list sends a direct link back to Owed.
- **Upload.** `useInvoiceFiles`: hash, start in chunks of 50 under one batch, PUT ×3 with progress, complete per chunk; the scan limit and gift through `useScanAllowance`.
- **Review.** The sheet (`InvoiceSheet`: daily-total rows, filters, cell edits with If-Match, actions, approve checked in batches of 50) and the wide drawer (`?invoice=`). The drawer's corrections travel with the approval; the sheet's cells PATCH.
- **Polling.** The list and an item poll every 3 s while any item is read or checked, every 10 s after 30 s, and stop after 5 minutes.
- **MUT-647.** The Document column on Owed and Received also shows with the inbox on; a daily total's originals are all kept.

## MUT-1296 — "We issue invoices in another system" (2026-12-06, ADR-457, epic MUT-1294)
- **What it is.** A Business profile's switch (`HostedProfile.issuesInvoicesElsewhere`; `organizations.issuesInvoicesElsewhere`, CHECK Business only), set by an owner or co-owner on the invoicing setup page, on signup's business screen or in New profile; written by `PATCH`/`POST /v1/profiles` (409 `NOT_BUSINESS`; a type change away from Business clears it), audited `organization.issues_elsewhere_changed`.
- **While on.** The server's documents due is empty (so To issue, Issue all, settle-and-issue and statement due tags go quiet, old phone builds included); Get started skips the issuing steps. The portal hides every Issue entry point through `issuesElsewhere(profile)`; Attach (MUT-647), issued history, cancel and credit notes stay; issuing through the API is not refused. Nothing stored is changed, so off restores everything.
- **With the inbox.** Income's tabs read Invoices · N, Owed and the pill opens `/owed/invoices`; Home shows «Invoices to review · N» in To issue's place. Without the inbox nothing replaces them. The setup page is reachable with the inbox alone and then holds only the switch.
- **Signed out.** Stored by the memory store (no snapshot bump); no on-screen change (no invoicing or inbox there).

## MUT-1297 — Invoice copies by email (2026-12-06, ADR-458, epic MUT-1294), dark behind `INVOICE_COPIES`
- **What it is.** Each owner's Business profile with the invoice inbox gets an address, `inv-` + 12 characters `@mtb3a.cloud`, made on the first `GET /v1/invoice-copies` by a writer. Mail to it (a POS or ERP's BCC) becomes To-review items of the invoice inbox (`source: 'email'`), read and matched by the existing job. `PUT /v1/invoice-copies/enabled`, `POST /v1/invoice-copies/replace` (5 a day), `GET /v1/invoice-copies/emails` (30 days, 20). `/v1/me` names `invoice_copies`.
- **Intake.** The receipts intake's Worker, webhook, quarantine and task (MUT-1073), routed by RCPT TO: the Worker forwards only `receipts@` and the copies pattern (the catch-all goes to it), the webhook refuses an unknown/off/replaced copies address with 410 (SMTP 550), the job runs `processInvoiceCopy` (`server/src/email/inbound/invoice-copies.ts`): the door, a 500-a-day flood guard, the sender check (DMARC honoured, `copies-sender.ts`), Message-ID and same-bytes duplicates, filing all or nothing under the scan cap (`email-intake.ts`), held up to 31 days at the cap (one notice a month), a body-only email as one unread unmetered item. After a read, a same-number EMAIL item closes as a duplicate (`duplicate-number.ts`). The invoice sweep runs `invoiceCopiesUpkeep` (retry stuck, release held, expire, delete rows past 30 days).
- **Portal.** `InvoiceCopiesRow` at the top of Income › Invoices (address, Copy; off reads Off), `InvoiceCopiesDrawer` (`?copies=1`: Copy, On, Replace address, Recent emails); a link under MUT-1296's switch on the setup page; emailed items carry the email mark; «لا مرفق في الرسالة» for a body-only item.
- **Switches.** `INVOICE_COPIES` (needs `INVOICE_INBOX`), Terraform `invoice_copies` (default false; needs `invoice_inbox_enabled` and `server_ocr_enabled`). Operator steps: `docs/operations/before-release.md` › MUT-1297. Phone: not yet (the API contract is ready).

## MUT-1406 — A business profile's tax identity (2026-12-08, ADR-474, epic MUT-1400), dark behind `CLIENT_IDENTITY`
- `profile_tax_identities`: legal and trade name, business type (incl. PARTNERSHIP), income-tax track, company number, sealed ID number, withholding and VAT file, `fieldChanges` (who last changed each registration field), answered/Later/ownerSeen stamps. The source of truth for business type and legal name; issuer details mirror them in the same transaction, and VAT periods read the identity first.
- Owner routes `GET/PUT /v1/profiles/{id}/tax-identity`, `…/id-number` (audited), `…/later`, `…/seen`; `/v1/me` `profiles[].taxIdentityState` (ANSWERED needs the track for a licensed or exempt dealer); setup's `taxIdentity.businessType` and optional `incomeTaxTrack`. The accountant's door is MUT-1410; client numbers MUT-1407; screens MUT-1409/1412/1437/1438.

## MUT-1407 — Accountant client numbers, notes and ranges (2026-12-08, ADR-474, epic MUT-1400), dark behind `CLIENT_IDENTITY`
- `accountant_client_records` (number unique per accountant, private notes, `identitySeenAt`) and `accountant_numbering_ranges`; pack defaults 100s companies ... 600s other, 700+ free, editable per accountant at profile setup and later (`GET/PUT /v1/clients/numbering`). `GET /v1/clients/{id}/next-number` proposes; `PUT .../record` saves (If-Match, 409 `CLIENT_NUMBER_TAKEN`). Desk rows carry `clientNumber`, `notes`, `numberOutOfRange`, `recordVersion`, `identity` with `changedByClient`. Owners never see them. Screens: MUT-1412, MUT-1438; the seen stamp and the accountant's identity edits: MUT-1410.

## MUT-1410 — The accountant edits a client's tax identity (2026-12-08, ADR-474 amendment, epic MUT-1400), dark behind `CLIENT_IDENTITY`
- `GET/PUT /v1/clients/{profileId}/tax-identity`, `…/id-number` (audited), `POST …/seen`: the owner's write with `by: ACCOUNTANT`, plus `changedByClient` per accountant. No approve step.
- Each accountant save that changed something mails every owner once (`tax-identity-changed`, field names only, accountant-notices); in the app the owner sees «غيّره المحاسب» on those fields until they open Business details. Screens: MUT-1412 (portal), MUT-1438 (phone), MUT-1409/1437 (owner).

## MUT-1962 — One business identity (2026-12-13, ADR-554, MUT-1949, epic MUT-566), dark behind `ONE_BUSINESS_IDENTITY`
- Business details (`profile_tax_identities`) own the legal name, type and printed number; the profile owns its address (`PATCH /v1/profiles` `address`). `issuer_details.legalName/dealerType/vatId/address/city` are a copy every owner write sets in the same transaction (`business-identity/compose.ts`, `applyIssuerCopy`). `PUT /v1/issuer` writes an old client's values through to the owners. The setup read carries `identity` for the Invoicing step's done rows. A change to what prints needs the second step once invoicing is set up. Daily drift count `POST /jobs/v1/business-identity/drift`. Screens: MUT-1964 (portal), MUT-1965 (phone). MUT-1963: `POST /jobs/v1/business-identity/reconcile` settles profiles set up before (dry run by default; Basel's D4 rule; never touches issued documents).

## MUT-1853 — Tax details required (2026-12-12, ADR-617, epic MUT-1401), dark behind `TAX_DETAILS_REQUIRED`
- A business customer at home needs its number to be created (or switched to Business) and to get a tax invoice, invoice-receipt or credit note (409 `CUSTOMER_TAX_ID_REQUIRED`); a client abroad (MUT-1866 `country`) never does. A business profile issues once its tax identity has the type, legal name and the type's number (`TAX_IDENTITY` in setup). A bookkeeper reminds the owners (`POST /v1/profiles/{id}/tax-identity/remind`, once a day, push + mail). Screens: MUT-1855/1856 (portal), MUT-1857/1858 (phone).

## MUT-1657 — One settings page per profile (2026-12-10, ADR-499, epic MUT-1404)
- `/p/<work>/profiles/<id>[/<section>]`: Details, Business details, Owners, Accountant (was You › Sharing, with the books schedule), Invoicing, Employees, Categories, the firm link, Members, by role and switch. Opening another profile's page does not switch the open profile; the page has no chip.
- `/you/sharing|invoicing|employees` and the `?editProfile`/`?schedule`/`?businessDetails` drawers redirect into it. Adding a partner with owner invites off opens Ask with the subject written.

## MUT-1711 — Accountant-client conversations, server (2026-12-11, ADR-508, dark behind `ACCOUNTANT_THREADS`)
Conversations between a client profile and its accountant are `support_threads` of kind `accountant` (one per profile and accountant), with `support_messages` and per-person reads (`support_thread_reads`); the support desk reads `kind = support` only. Owners and co-owners read and write; the accountant while their grant is ACTIVE and the book readable (`accountantSideOf`); after the grant ends the client keeps it read-only. Accountant messages are written in the thread at once, with push and email as accountant sends go (quiet hours 21:00–08:30); a client's message reaches the accountant in the app only until MUT-1712. MUT-977's messages were moved onto the threads by the backfill migration; while the switch is on each send also lands in its thread and the old client routes read the threads. Routes in `server/src/routes/threads.ts`. Portal and phone: MUT-1712, MUT-1713; the contract step dropping `accountant_messages`: MUT-1715.
MUT-1732: a client starts the conversation by grant (`POST /v1/threads`, `startable` on the list; the portal's door opens it empty with the composer); a client's message sends the accountant push (`accountant_thread_reply`) and mail (`client-message`) at most once per 15 minutes per conversation, held in quiet hours; Your data carries the conversations beside the records file's maps.

### 2026-12-13 addendum: partner apps and the people directory (MUT-1881, MUT-1882, ADR-547)
Mthool joins Malafat as an `IntegrationProvider` with its own scope set; an operator connects a profile to a partner tenant, and a partner app provisions or finds its profile through `/partner/v1/{provider}/profiles`. The people directory (`server/src/platform/people`, tables `directory_employees`, `employee_payroll`, `people_events`) holds who works where, reachable by a `people:*` key or by the app's service-token door; payroll keeps its paperwork on the same ids.

### 2026-12-14 addendum: one business identity across the suite (MUT-1970, ADR-557, behind `ONE_BUSINESS_IDENTITY`)
Partner apps read a connected profile's business identity at `GET /partner/v1/{provider}/profiles/{id}/business-identity` (`business:read`; service token, org key or delegated token) and change it only with `PATCH` on the same path (`business:write`, the owner's delegated token, If-Match, the signed second step for printed fields), through Business details' own write path. Every identity change moves `business_identity_versions` and records `business_identity.changed` in `partner_events` for each connected app in the same transaction; apps pull `GET /partner/v1/{provider}/events?after=` (the cursor records delivery). Provisioning takes `businessIdentity` for a new profile. With the flag on, Malafat's brand pack no longer prints a managed firm's address or legal identity (brand assets stay).

## MUT-1904 — The employee's Form 101 page (2026-12-13, ADR-546, epic MUT-1884), behind `FORM_101`
Public portal route `/101#token` (`pages/form-101/`): the employee signs in (first visit: code, then a password; return: password, then code), fills the parts that apply to them in a stepper (ב, ג with an Israeli ID, ו when married, ד·ה, ח with an ID, ט), reads the whole form, ticks the Tax Authority's Hebrew declaration, types the password again and sends. It speaks to the public `/v1/form-101/*` door only, keeps its session in memory, and the screens follow the shared Appendix A table. The employer's side is MUT-1905 (portal) and MUT-1907 (phone). The phone app does not claim `/101`, so the link opens the browser.

- **Income in layout C (MUT-2030):** on a business profile with `business_terms` that issues here, `/owed` shows Documents (`IncomeDocumentsList`, `?view=documents&state=to-collect|collected`) over `GET /v1/issued-documents?billing=true`; Owed and Received are not chips and their old addresses open the matching segment; the client page's Documents tab uses the same list with `customerId`. Bucket rows (To issue, Without document) follow the list on All. Other profiles unchanged.
- 2026-12-15 MUT-2001: accountant client requests (ADR-626): `POST|GET /v1/clients/requests`, desk accept/decline of owner invites, `/v1/me/accountant-requests` accept per profile; flag ACCOUNTANT_REQUESTS (dark).

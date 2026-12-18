# MUT-1402 backlog wave (2026-12-18): code map

Survey at mini-crm b75b7b504 (A) and mutaba3a-flutter 21a722c1 (B). Line numbers are from those
commits; builders re-check them.

## Categories (MUT-2136)

- Presets live only on the server: `server/src/expenses/presets.ts`. `GENERAL_PRESET` :28-45 (16
  entries, `salaries` :43), `LAW_FIRM_PRESET` :54 (general + 6 before Other), `PERSONAL_PRESET` :84,
  `RETIRED_TEMPLATES` :125. Entry = `{ key, name, nameAr, nameHe, color }`; `key` is never stored.
  The header comment at :7 points at `src/db/defaultExpenseCategories.ts`, which no longer exists.
- `presetFor()` :115: Malafat writer → law firm; PERSONAL → personal; else general.
- Seeding is lazy on the first `GET /v1/expense-categories` (`server/src/routes/expense-categories.ts:69-75`),
  skipped for accountants, audited `expense_category.seeded`. Profile type change replaces the list
  (`routes/profiles.ts:211`, preview :263; `personal-profile.ts:205-222`).
- Local (signed-out) mode runs the same server routes in the browser (`src/hosted/local/createLocalApp.ts`),
  so lists and templates are the same there with no extra work.
- Model `ExpenseCategory` (`server/prisma/schema.prisma:2056-2078`): name, nameKey (NFKC lower, unique
  per org), color, archivedAt, version, timestamps. No group, icon, sort or stored preset key.
  `presetKey` is derived per response (`displayCategoryNames` :176, `presetKeyForName` :160,
  `categoryNameIn` :165). B's model: `lib/domain/models/models.dart:60-80` (name, color, archived,
  version, presetKey?).
- Twins across languages refused by `refusePresetTwin` (`server/src/repositories/prisma.ts:8499-8510`)
  on top of the unique nameKey.
- Payslip matching (MUT-1575) by name keys: `prisma-payroll.ts:23-24, :372, :383`; memory twin
  `memory-payroll.ts:424`; VAT at risk `vat-at-risk-load.ts:46`; portal `SalaryStep.tsx:81-82` picks
  `presetKey === 'salaries'`.
- Accounting card map (MUT-1164): `server/src/accounting-export/card-map.ts`, routes
  `routes/accounting-export.ts`; expense accounts keyed by category id (`general-ledger/reader.ts:72-73`),
  so a new category shows as unmapped with no change (MUT-1164 AC6).
- Permissions: `PERSON_OR_MALAFAT` + `requireScope('expenses:write')` (session only, `auth/scopes.ts:48`),
  `auth/store-guard.ts:561-567`; firm SUBMITTERs may create/update (`auth/firm-roles.ts:117-120`);
  accountants read only.
- Endpoints: `GET /v1/expense-categories?includeArchived`, `POST` (Idempotency-Key, 409
  `CATEGORY_NAME_TAKEN`), `PATCH /{id}` (If-Match: name, color, archived). No delete.
- Nothing offers missing defaults to existing profiles today; no category analytics events exist.

## Expense form (MUT-2137)

- Portal shared fields `src/components/expenses/ExpenseFormFields.tsx`: Amount :157, Currency :197,
  Date :219, Title :246, Vendor slot :261, Category `<Select>` :263-292, Client slot :294, Matter slot
  :295, Notes :298. Hosted fill `src/hosted/components/expenseForm/HostedExpenseFields.tsx`: VendorPicker
  :249, ClientPicker :296, ProjectPicker :320 (scoped to customerId), then PaidHow :347, Cheque :369,
  PaymentAccount :392, VAT :405, Allocation :419. Used by `ExpenseDrawer.tsx:559` and
  `pages/views/ReceiptReview.tsx:418`. `bills/ReceiptBillForm.tsx` → `billForm/BillFields.tsx`
  (vendor :66 first, category `<Select>` :181; bills have no client).
- Save: `useHostedExpenseForm.ts:37-38` → :162-163 (`customerId`, `projectId`).
- Malafat/firm: `canAddClient` (`src/hosted/data/incomeAffordances.ts:58`); pickers show, no Add.
- Vendor suggestions: `HostedExpenseFields.tsx:127-208` (`VendorSuggestionChips`, category addon),
  create mode only.
- No portal entry starts an expense from a client (`ExpenseDrawer` props :84-124 have no client preset;
  `ClientDetailPage.tsx` has no expense action). Phone customer screen opens Capture for income only
  (`customer_screen.dart:224-229`).
- Phone details sheet `lib/presentation/screens/capture/details_sheet.dart`: profile, category :513,
  vendor :527, VAT :542, owed VAT :556, client :570 ("+ add client") / chosen :593, paid-how :603, date
  :630, note :643, currency :665, pin :673. Rules :323-342; `HostedProfile.expenseFields`
  (`lib/domain/models/auth.dart:863`). Ghosts :116-229.
- Phone receipt review `receipts/receipt_review_sheet.dart:779-791`: amount, vendor, date, category,
  VAT, allocation, client, note.

## Category picker (MUT-2138)

- Portal: native `<Select>` at `ExpenseFormFields.tsx:271`, `BillFields.tsx:188`,
  `pages/statements/StatementPage.tsx:643` (row) and :535 (bulk). Management `components/CategoriesDrawer.tsx`
  (`?categories=`, `shell/ProfileDrawers.tsx:79`, `ProfilePage.tsx:301`). Hooks `useExpenseCategories`
  / `useCreateExpenseCategory` (`data/expenseQueries.ts:76, :98`), `api.createExpenseCategory`
  (`api/client.ts:1576`).
- Reuse `src/components/ui/EntityTypeahead.tsx` (core of `ClientPicker.tsx`, `VendorPicker.tsx`;
  `NEW_OPTION_ID`, "Add «name»" row, `onCreatingChange`).
- Phone: `capture/category_picker_sheet.dart` (`showCategoryPicker`), `widgets/category_picker_row.dart`,
  `widgets/category_list_view.dart`. Create shows only online + non-empty query + no exact match
  (:112-117), `captureCreateCategory`; 409 → `manageCategoriesNameTaken`; offline → `categoriesOfflineSaved`.
  Callers: receipt_review_sheet :1157, shortcut_edit :250, capture_pickers :25, list_filter :158,
  recent_actions :2124, category_picker_row :49.

## Setup and Get started (MUT-2139)

- Server `server/src/get-started/steps.ts:8` (client, expense, invoicing, tax_authority, scan,
  accountant, claude), derived from facts (`get-started/facts.ts`), never clicks; routes
  `GET /v1/me/get-started`, `POST /v1/me/get-started/dismiss`; stored `getStartedDismissedAt`
  (`schema.prisma:455`). Home nudges `server/src/home/sources/nudges.ts`.
- Portal: `pages/home/GetStartedCard.tsx`, `data/getStarted.ts`, `components/GetStartedRows`; signup
  `pages/auth/SignupPage.tsx`, `signupPath.ts`, `SignupBusinessStep.tsx`; `/start/$step` (`router.tsx:246`).
- Phone: `screens/signup/business_setup_flow.dart` (signup and Add a business),
  `screens/capture/home/get_started_card.dart` (+ `GetStartedHub`), `get_started_repository.dart`,
  `get_started_providers.dart`.

## Expenses header (MUT-2150)

- `src/hosted/pages/expenses/expensesViews.ts` (chips; layout C: review · documents · needs · clear;
  `LEGACY_EXPENSE_PATHS` :56), `ExpensesNav.tsx` (chips + SectionTabs: To review `/p/:id/review` :35,
  Books check, Statements, To approve), `useExpenseViewFacts.ts`.
- Needs receipt text: `src/hosted/data/needsReceiptCounts.ts:34-38` ("3 ₪ · 1 $" for several currencies).
- `ExpenseDocumentsList.tsx:91-95` and `ReceiptsGallery.tsx:72-73` each draw PageHeader + ExpensesNav.
- `pages/review/ReviewLine.tsx` (17 lines) → `/review?view=income` from `byDirection.IN`; only on
  `IncomePage.tsx:102`. `byDirection.OUT` exists (`server/src/schemas.ts:7156`). ReviewLine sends no
  `review_opened` (only `ReviewPage.tsx:66`, place `list`).
- `review_inbox`: `REVIEW_INBOX` (`server/src/config.ts:486`) → `me.user.features` → `useReviewInbox()`
  (`data/reviewQueries.ts:20-24`; off in local mode).
- `/review` `router.tsx:460-468`, `parseReviewPage` (`data/filters.ts:248`, view income|expenses|unknown|statements).
  `/expenses/receipts` → `?view=review` (`router.tsx:450`).
- Events: `expense_view_opened` (`analytics/expenseViewOpened.ts:11`, catalog `docs/analytics/events.json:456`
  views review|bills|receipts|needs), `review_opened` (:2191, place bar|list|expenses|income…).

## QA and repo rules

- A: `qa/features/portal/{expenses,expenses-documents,receipts,review,categories,get-started,setup}.yaml`,
  `qa/features/portal-selfservice/{setup,signup,signup-path,receipts}.yaml`. ADRs `.claude/DECISIONS.md`
  (last ADR-644). Glossary `docs/i18n/glossary.md` (`npm run i18n:glossary`). Analytics catalog
  `docs/analytics/events.json` (2.192.0).
- B: `qa/features/ios/{categories,capture,receipts,expenses,review}.yaml`, `qa/features/android/{capture,categories}.yaml`;
  scenarios `integration_test/qa/<area>_<name>_scenario.dart`.

## Usage (PostHog 304889, 2026-10-19..12-18, pilot-sized)

- `expense_recorded` 159 / 14 users (ios 111, portal 41, android 7). No client property on it.
- No category event of any kind (created, changed, archived): no data on inline creation today.
- `expense_view_opened` 67 / 6 users, portal only: review 29, receipts 21, bills 9, needs 8. The
  receipts-page To review view is the most opened Expenses view, i.e. people use the old page MUT-2150 folds.
- `review_opened` 22 / 7: place bar 15, list 7.
- Setup: `portal_welcome_choice` 16 / 11 (sign_in 14, signup 2); `business_details_answered` 3 / 2. No
  get-started completion event.
- Caveat: anonymous device ids, tiny pilot, internal traffic can't be filtered by email.

# MUT-1951 · Test plan

Tickets: MUT-1966 (server), MUT-1967 (portal), MUT-1968 (phone). Option C picked 2026-12-13.

Brief: `mut-1951-full-client-add-in-issuing.md`. TDD: each block below is written red first. Node 22 for the root suite. Server changes also run the root suite (root imports server code).

## Server (`server/`)

### Unit: `jurisdictions/il/tax-authority/__tests__/service.test.ts`
- `allocationAmountsQualify` is true for 305 and 320 at and above the threshold, false below, false for RECEIPT / CREDIT_NOTE / PAYMENT_REQUEST, false when every line is zero-rated.
- `needsAllocation` keeps every existing case (it now composes the split): 9-digit number required, a foreign free-text number never qualifies, threshold by document date (₪10,000 before 2026-06-01, ₪5,000 from it; MUT-1134 boundary).
- Foreign-currency document measured in shekels (MUT-667) for both functions.

### Routes: `server/src/routes/__tests__/issuing-preview*.test.ts`
- Preview of a 305 ₪10,000 net to a Person with no number → `allocationSkipped: { reason: 'CUSTOMER_NO_NUMBER' }`, `allocation: null`.
- Same to a Business with no number (flag off; with the flag on the preview is still not refused) → `CUSTOMER_NO_NUMBER`.
- A Person with a 9-digit ID number → `allocationSkipped: null`, `allocation` present (D4: allocation for a person with a number is intended).
- 320 with no customer → `NO_CUSTOMER`.
- Same amounts with a valid 9-digit number → `allocationSkipped: null`, `allocation` present (MANUAL or AUTOMATIC as today).
- Under the threshold → both null.
- Customer abroad (country ≠ IL) → `allocationSkipped: null`.
- `vatTreatment: ZERO_RATED_EXPORT` → `allocationSkipped: null`.
- A profile in a jurisdiction pack without `clearance` → `allocationSkipped: null`.
- Issue (POST) behaviour unchanged: same request, same result, no number consumed differently (regression).
- `openapi:check` clean; contract snapshot updated.

### Local mode parity: `src/hosted/local/__tests__/`
- The signed-out preview returns the same `allocationSkipped` for the Person ₪10,000 case.

### Analytics contract
- `docs/analytics/events.json` validates (existing contract test); new events and properties present; version bumped (minor).

## Portal (`src/hosted/**`, Vitest + Testing Library)

### `CustomerForm`
- `initial` from a typed 9-digit text → Business selected, number filled, lookup requested.
- `initial` from a typed name → name filled; kind Business when the document is a tax invoice or invoice-receipt, else Person (D3); switching keeps values.
- `requireTaxId` + Business + empty number → submit shows the required error, `onSubmit` not called.
- `focus: 'taxId'` focuses the number field on mount.
- Existing tests unchanged and green (registry lines, rename, inactive, abroad, 409).

### `AddClientView` (extracted) and `AddClientDrawer`
- Create path: posts the body as today, tracks `customer_saved` with `where`, calls `onSaved(customer)`.
- Update path (fix / add-number): PATCHes with If-Match, `number_added: true`, `opened_from` passed through.
- `AddClientDrawer` on the Clients page behaves exactly as before (existing tests).

### `ClientPicker` in the issue drawer
- «Add client «name»» with `onCreateDeferred` creates nothing (no POST) and hands back the text.
- Other pickers with `canCreate` still create by name (regression until Q5).

### `IssueDocumentDrawer`
- Opening the add surface keeps the draft: lines, dates, doc type, notes survive open → back, and open → save.
- After save, the client field shows «name · number» and `customerId` is the new id; the preview re-runs.
- Allocation line: shows for `allocationSkipped.reason = CUSTOMER_NO_NUMBER`, hides when null; action present only when `canAddClient` and not Malafat-managed; Issue stays enabled.
- «Add number» opens the form in update mode for the current customer, number focused; after save the line goes (mock preview flips to `allocation` present).
- 409 `CUSTOMER_TAX_ID_REQUIRED` on Issue opens fix mode (MUT-1855).
- Malafat-managed profile: no add row, line without the action.
- Offline: save disabled, values kept.
- Events: `issue_client_form_opened` once per open with `opened_from` and `prefill`; `issue_client_form_closed` on back without save; `allocation_skipped_shown` once per draft and reason; `document_issued.allocation_skipped` set.
- Option C (picked): the view swap keeps one `<Drawer>` (no remount: the open animation doesn't replay; assert the drawer element is the same node); back returns focus to the client field.

### Integration (portal local mode, fake IndexedDB)
- Signed out: add a Business with a valid number from the issue drawer, issue a 305 above the threshold → manual allocation panel shows (no clearance connection signed out), no line.

### i18n
- Key parity ar/en/he (existing test); no hard-coded strings (lint).

## Phone (mutaba3a-flutter)

### Widget tests
- Shared client form: fields, registry line, required number for a business (flag on), email/phone/address saved in the request.
- `CustomerCard`: pushing the Add client page (option C) and returning with the saved customer folds the card on «name · number»; back keeps the draft.
- Allocation line under the card for `allocationSkipped`, Add number opens the form in edit mode; line gone after save.
- Analytics: the three new events and `opened_from` on `customer_saved`.
- RTL, largest text size: no overflow (golden or layout test as the repo does today).

## Release-QA (recorded)

Specs from the brief §10: portal `issue-add-client-full-form`, `issue-add-client-from-number`, `issue-add-client-business-needs-number`, `issue-allocation-line-private`, `issue-allocation-line-add-number`, `issue-allocation-line-under-threshold`, `issue-allocation-line-receipt`, `issue-add-client-back-keeps-draft`; manual `issue-allocation-sandbox`. iOS: `issue-add-client-full-form`, `issue-allocation-line`, `issue-add-client-back`. Each tagged `@portal.issuing.<id>` / `@ios.invoicing.<id>`, every user action in `step(...)`, passing once; `release-qa lint` clean with the new files mapped.

## Checks before In Review

Root: `npm run lint`, `npm run typecheck`, `npm run test:run`, `npm run build` (through the heavy queue). Server: `npm --prefix server run typecheck`, `lint`, `openapi:check`, `test`. Phone: `flutter analyze`, `flutter test --concurrency=2` on touched files, then the suite once.

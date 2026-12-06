# MUT-1296 — Test plan: "We issue invoices in another system"

Companion to `mut-1296-issue-elsewhere-switch.md`. Every AC gets a red test before its code (TDD). Test ids (T-n) are referenced by the AC map at the end. Run everything under Node 22 and through the heavy queue (`~/Work/tools/heavy-gate/heavy --light -l "MUT-1296 …" -- …` for affected files; the full suites once at the end), vitest `--maxWorkers=3`, `flutter test --concurrency=2`.

## 1. Server (mini-crm `server/`)

### 1.1 Pure: documents due — `server/src/issuing/__tests__/documents-due.test.ts`

- T1 `issuesElsewhere: true` with an Owed whose client is TAX_INVOICE_FIRST, a posted Received ON_PAYMENT, a payment on a payment request, a lump sum and an exempt dealer → `[]` for each.
- T2 `issuesElsewhere: false` with the same inputs → today's items, unchanged (snapshot of the existing fixtures).
- T3 `notForInvoiceItems` ignores the flag (marked entries still listed; the clients hide the view).

### 1.2 Store contract (memory + Prisma) — `server/src/repositories/__tests__/store-contract-profiles.ts`, `store-contract-issuing.ts`

- T4 `createOwned` with `issuesInvoicesElsewhere: true` on BUSINESS stores it; absent stores false.
- T5 `updateOwned({ issuesInvoicesElsewhere: true })` sets it, bumps `version` once, writes `organization.updated` (fields include it) and `organization.issues_elsewhere_changed {from:false,to:true,reason:'owner'}` in the same transaction.
- T6 The same value again: version bumps (a field write), **no** `issues_elsewhere_changed` row.
- T7 `updateOwned({ profileType: 'PERSONAL' })` while on writes false, audited `reason:'type_changed'`, and the type change's own rows as today.
- T8 Stale `expectedVersion` → `stale`, nothing written.
- T9 `issuing.dueInputs` carries `issuesElsewhere` from the organization; true → empty receivables and payments (Prisma: the due queries are not run; assert with a query spy or the returned shape).
- T10 Prisma only (`store-prisma-profiles.test.ts`, `test:db`): a raw `UPDATE organizations SET "issuesInvoicesElsewhere" = true` on a PERSONAL profile fails the CHECK `organizations_issues_elsewhere_business_check`.
- T11 Memory only (`store-memory-profiles.test.ts`): an organization stored without the field (an older local snapshot) reads as off; `snapshot()`/restore round-trips true.

### 1.3 Routes — `server/src/__tests__/routes-profiles.test.ts`

- T12 PATCH `{ issuesInvoicesElsewhere: true }` by the creator → 200, `profile.issuesInvoicesElsewhere === true`, `version` +1; GET `/v1/me` shows it.
- T13 PATCH by a co-owner (MUT-373 fixture) → 200. (`routes-profile-owners.test.ts` has the fixture; add the case there if simpler.)
- T14 PATCH by a firm member who doesn't own it → 403 `READ_ONLY_PROFILE` / `NOT_OWNER`.
- T15 PATCH on a Malafat-synced firm → the existing managed-in-Malafat refusal.
- T16 PATCH `true` on a PERSONAL profile → 409 `NOT_BUSINESS`; with `{ type: 'PERSONAL', issuesInvoicesElsewhere: true }` → 409 `NOT_BUSINESS`.
- T17 PATCH `{ type: 'PERSONAL' }` while on (sole owner) → 200, the switch now false.
- T18 PATCH without If-Match / stale → the existing answers.
- T19 PATCH `{ issuesInvoicesElsewhere: false }` → 200, off; To issue count back (with T22's fixture).
- T20 POST `/v1/profiles` BUSINESS with `issuesInvoicesElsewhere: true` → 201, on; PERSONAL with true → 422 path `issuesInvoicesElsewhere`.
- T21 `HostedProfile` always carries the boolean (false on PERSONAL, on firms the caller doesn't own, true for a member of a Business profile whose owner turned it on).

### 1.4 Routes — documents due and friends

`server/src/__tests__/routes-documents-due.test.ts` (fixture: invoicing on, setup done, two Owed due, one Received due):
- T22 Switch on → `GET /v1/documents-due` empty groups, `counts.total 0`; `/count` → `{ total: 0 }`.
- T23 Switch on → `POST /v1/documents-due/issue` with yesterday's items → each `refused`, reason `NOT_DUE`; nothing issued.
- T24 Switch on then off → the same three items again, unchanged (marks and preferences untouched).
- T25 Switch on → `view=not-for-invoice` still lists a marked entry (T3 through the route).
- T26 Switch on → `POST /v1/issued-documents` from an Owed still issues (decision 5; issuing is not refused).
- T27 Switch on → MUT-647 attach, list, file and remove still work (AC7).

`server/src/__tests__/routes-settle-and-issue.test.ts`:
- T28 Switch on, settle with `issue: true` → payment recorded, `issue.status: 'not_due'`.
- T29 Switch on, lump sum over two Owed with issue → each `not_due`, money recorded.

Client statement (`server/src/__tests__/` customer statement route test that covers `tagsFor`):
- T30 Switch on → no `due` tags; issued and attached tags still shown.

`server/src/__tests__/routes-get-started.test.ts`:
- T31 A person whose only issuing profile is on → no `invoicing` / `tax_authority` steps; turning it off brings them back.

If Q9 is approved, `server/src/__tests__/` needs-receipt route test:
- T32 Invoicing on and switch on → `needsInvoice` listed; invoicing on and switch off → null (as today).

### 1.5 Contract and lists

- T33 `openapi:check` passes; `HostedProfile.issuesInvoicesElsewhere` required boolean; `UpdateProfileRequest` and `CreateProfileRequest` have the optional field.
- T34 Every API-version pin moves to `1.316.0-mut1296` (re-check the number at merge).
- `route-security`, `writability-routes`, `accountant-route-matrix`: no route added, so they only move their version pins.

## 2. Signed-out local mode (root suite, `src/hosted/local/__tests__/`)

- L1 New `issuesElsewhere.test.ts` over `createLocalApp`: a local Business profile, `PATCH /v1/profiles/{id}` with the switch → 200 and the local `/v1/me` returns it on; PERSONAL → 409 `NOT_BUSINESS`.
- L2 Persistence: save, reload (`persistence.ts` round trip) → still on; a stored snapshot whose `orgs` lack the field loads as off with `formatVersion` 29 (no migration needed). `migrations.test.ts` and `format-fingerprint.test.ts` stay green unchanged; if review asks for a version, a `29 → 30` migration test goes here instead.
- L3 The records file (`recordsFile.test.ts` / `hostedExport.test.ts`): an exported profile carries the field and Restore keeps it.
- L4 Local `GET /v1/documents-due` stays 404 (no invoicing signed out), on or off.

## 3. Portal (vitest + Testing Library, `src/hosted/**/__tests__`)

Rules and hooks:
- P1 `src/hosted/data/__tests__/invoicingWorthAsking.test.ts`: `issuesElsewhere(profile)` true/false/missing.
- P2 `src/hosted/components/__tests__/setupHint.test.ts`: `invoicingAvailable` false while on.
- P3 `src/hosted/components/__tests__/IssueOffer.test.tsx` / `src/hosted/pages/__tests__/afterSave.test.tsx`: with the switch on, saving an ILS Owed shows the toast with no Issue action and no setup hint (AC3, S2); off → the action as today.
- P4 `src/hosted/components/__tests__/RecordPaymentDrawerIssue.test.tsx` and `SettleClientDrawer.test.tsx`: on → no "issue its document" control; the payment still records.

Surfaces:
- P5 `src/hosted/pages/__tests__/Home.test.tsx`: on → no To issue group and no documents-due count request; off → the group with its count (AC5, S1/S3).
- P6 Same file: on + inbox counts 200 with `toReview: 3` → «Invoices to review · 3» group linking to `/owed/invoices`; inbox 404 → no group; `toReview: 0` → no group (Q7).
- P7 `src/hosted/pages/__tests__/views.test.tsx` (ReceivablesList / PaymentsList): on → no `issue-from-*`, no `finish-setup-*`, no Not-for-invoice action; `external-attach-*` still there (AC4, AC7).
- P8 `src/hosted/pages/__tests__/DocumentsDue.test.tsx`: on → `/documents/to-issue` redirects to `/documents/issued`; Documents tabs have no To issue; off → as today.
- P9 Issued documents (in `views.test.tsx` or a new `IssuedDocuments.test.tsx`): on → no New document; the list and opening a document still work (Q5).
- P10 `DocumentsPreferenceField` (client drawer test that renders it): hidden while on.
- P11 `src/hosted/pages/__tests__/IncomeInvoices.test.tsx`: inbox on + switch on → tabs in order Invoices · N, Owed; off → Owed, Invoices; inbox off + switch on → no tabs.
- P12 `src/hosted/pages/__tests__/destinations.test.tsx` + `src/hosted/shell/__tests__/destinations.routes.test.ts`: `destinationPath(id, 'income', { incomeFirst: true })` → `/owed/invoices`; both paths still light Income (Q8).

Invoicing setup:
- P13 New `src/hosted/pages/invoicing/__tests__/IssuesElsewhereSection.test.tsx`: the row shows the profile's value; toggling sends `PATCH` with `{ issuesInvoicesElsewhere: true }` and If-Match = `profile.version`; the answer replaces the profile in `/v1/me`; a failure keeps the old value and shows `hosted.invoicing.elsewhere.failed`; a non-owner sees it inert.
- P14 Same file or a page test: while on, the intro and the letterhead steps are not rendered; the uniform-file export still is when business details exist; off → the workspace again.
- P15 Setup page reached with invoicing off and the inbox on → the section alone (no redirect); with neither → redirect to Profiles (Q1).
- P16 `InvoicingEntryRow` (You test that renders You › Profiles): shown with the inbox only; sub-line «في نظام آخر» while on.

Onboarding:
- P17 `src/hosted/pages/auth/__tests__/SignupPath.test.tsx` / `SignupPage.test.tsx`: the business screen has the switch, off by default; on → the create body has `issuesInvoicesElsewhere: true`; off → the field is absent (AC2, S4).
- P18 `src/hosted/components/__tests__/ProfileCreateDrawer.test.tsx`: the row shows for Business only and is sent (Q2).

i18n:
- P19 The existing i18n parity test (every key in ar, en, he) passes with the new keys; an Arabic render of the setup section is RTL (`dir="rtl"` on the page root).

## 4. Phone (mutaba3a-flutter `test/`)

Model and data:
- F1 New `test/domain/models/hosted_profile_issues_elsewhere_test.dart`: `issuesInvoicesElsewhere` parses true; missing → false (older server).
- F2 `test/data/repositories/profiles_repository_test.dart`: `create(issuesInvoicesElsewhere: true)` sends it; false/null omits it; `update(issuesInvoicesElsewhere: false)` sends it with If-Match.
- F3 `test/domain/models/signup_path_test.dart`: `BusinessDraft.issuesElsewhere` defaults false and survives `copyWith`.

Rules:
- F4 `test/presentation/providers/documents_due_providers_test.dart`: `documentsDueShown` false while on; `toIssueProvider` makes no request then; off → as today.
- F5 Same file (or a new `invoicing_providers_test.dart`): `issuesHere` and `settlesOwedOn` truth table (feature, owned, Business, switch).

Surfaces:
- F6 `test/presentation/screens/recent/recent_documents_test.dart`: on → no "To issue · N" strip, no row tag, no Issue / Not for invoice action; Attach invoice still offered; Record payment still offered on an open Owed (S1).
- F7 `test/presentation/screens/customer/customer_record_payment_test.dart` / `customer_screen_test.dart`: on → no Issue button and no Documents section; Record payment opens the MUT-661 sheet without the "issue its document" control.
- F8 New `test/presentation/screens/invoicing/issue_offer_gate_test.dart`: `issueOffersForSaved` returns null while on, before any network call (S2).
- F9 `test/presentation/screens/invoicing/setup_hint_gate_test.dart`: no hint while on.
- F10 `test/presentation/screens/invoicing/invoicing_menu_test.dart`: on → «الفواتير» first, no "Issue a document", "Issued documents" still there.
- F11 `test/presentation/screens/settings/invoicing/invoicing_setup_screen_test.dart`: the «الفواتير» section's switch shows the profile's value; toggling calls `update` with the version and applies the answer; while on, intro and steps hidden; a failure keeps the old value and says so; inbox-only profile (setup 404, `receivesInvoices` true) shows the section alone.
- F12 A profile detail test (`test/presentation/screens/profile_detail_*`): the Invoicing row shows with invoicing or the inbox; subtitle «في نظام آخر» while on.
- F13 `test/presentation/screens/signup_flow_screen_test.dart`: the last business step has the switch, off by default; on → `create` gets `issuesInvoicesElsewhere: true` (S4); the Add a business route (same flow) too.
- F14 Arabic and Hebrew golden or semantics check of the new row (RTL), and `flutter gen-l10n` has no missing keys.

## 5. Release-QA flows (recorded)

Portal (Playwright, `release-qa run --attach --only <id>` until each passes once):
- `portal.invoicing.issues-elsewhere-on` (S1), `portal.invoicing.issues-elsewhere-no-offer` (S2), `portal.invoicing.issues-elsewhere-off` (S3) in `qa/specs/portal/invoicing.spec.ts`.
- `portal.invoices.issues-elsewhere-first-tab` (S5) in `qa/specs/portal/invoices.spec.ts`.
- `portal-selfservice.signup-path.signup-issues-elsewhere` (S4) in `qa/specs/portal-selfservice/signup-path.spec.ts`.
- `qa/support/portalApi.ts` FakeApi: stores the switch on PATCH/POST, answers documents due empty while on.

iOS ("QA iPhone", `release-qa release --only …`, telemetry off, local API at 1.316.0-mut1296):
- `ios.profiles.invoicing-setup` with `profiles_issues_elsewhere_scenario.dart` (S1 + S3).
- `ios.invoicing.issue-as-you-record` with `invoicing_issues_elsewhere_no_offer_scenario.dart` (S2).
- `ios.auth.welcome` with `auth_welcome_issues_elsewhere_scenario.dart` (S4).

`release-qa lint` clean in both repos, no new unmapped files.

## 6. TDD order

1. T1–T3 (pure) → `documentsDue` early return.
2. T4–T11 (store contract, memory first, then Prisma with `test:db`) → schema, migration, ports, stores.
3. T12–T21 (profile routes) → schemas, serializer, PATCH/POST, audit.
4. T22–T32 (documents due and neighbours) → `dueInputs` flag, get-started, Q9.
5. T33–T34 → OpenAPI, version. Then L1–L4 (root suite).
6. P1–P4 (rules) → helpers and hooks. P5–P12 (surfaces). P13–P16 (setup). P17–P19 (onboarding, i18n).
7. F1–F5 (model, data, rules) → F6–F10 (surfaces) → F11–F14 (setup, onboarding, l10n).
8. Release-QA flows, one at a time: stop at the first failure, fix, resume.

Final checks: `npm run lint`, `npm run typecheck`, `npm run test:run`, `npm run build`; `npm --prefix server run typecheck && lint && openapi:check && test`; `test:db`; `flutter analyze`; `flutter test`.

## 7. AC → tests

| AC | Tests |
|---|---|
| 1 Business profile can say it | T4, T10, T16, T20, T21, F1 |
| 2 Setup and onboarding, owners and co-owners, switch back | T5, T12–T14, T19, T20, P13, P15–P18, F2, F3, F11–F13, S1, S3, S4 |
| 3 No Issue offers after saving | P2, P3, F8, F9, S2 |
| 4 No Issue actions on Owed and Received | P4, P7, F6, F7, S1 |
| 5 To issue and Documents due empty and hidden | T1, T9, T22, T23, T28–T31, P5, P8, F4, F6, S1 |
| 6 The inbox in their place | P6, P11, P12, F10, S5 |
| 7 Attach still works | T27, P7, F6 |
| 8 Off: as today | T2, T19, T24, P5, P7, P8, F4, S3 |
| 9 Stored, returned, audited, OpenAPI | T5–T7, T12, T21, T33, T34 |
| 10 Every entry documented elsewhere | T1, T22–T30 |
| 11 Signed-out local mode | T11, L1–L4 |
| 12 ar, en, he; RTL | P19, F14 |

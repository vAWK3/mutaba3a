# MUT-1296 — "We issue invoices in another system": the profile switch

**Approved (Basel, 2026-12-06): build it, with every open question answered as recommended.**

Epic MUT-1294 (invoices issued elsewhere become income). Design B picked on MUT-1295 (`.claude/designs/mut-1294/ux.md`, `wireframes.html`, screen "Profile switch"). Builds on MUT-660 (documents due, ADR-270), MUT-648/661 (the Issue offers), MUT-647 (attach an invoice issued elsewhere, ADR-267), MUT-507/509/510 (the invoice inbox, ADR-448), MUT-646 (invoicing setup), MUT-788/789 (business onboarding). MUT-1297 (copies address) is separate and only gets a slot here.
Status: **plan, waiting for Basel's approval.** Server, portal and phone. Code read on mini-crm `main` at `8c16cefa0` (API `1.309.0-mut1294`) and mutaba3a-flutter `main` at `456db3bd`.

## 1. Problem

A business that issues its invoices in its own POS or ERP is still offered MTB3A's Issue buttons, an Issue offer after every save, and a To issue list that only grows. It never uses them, and the list nags. The invoice inbox (MUT-509/510) is the part it does use, and today it sits behind Owed.

## 2. Acceptance criteria (the ticket's, with what this plan does)

| # | AC | Plan |
|---|---|---|
| 1 | A Business profile can say "We issue invoices in another system". | A boolean on the profile, `issuesInvoicesElsewhere`, default false, only ever true on a BUSINESS profile (CHECK). |
| 2 | Set in invoicing setup and in onboarding, by owners and co-owners, switchable back any time. | Invoicing setup: an «الفواتير» section at the top with the switch row (design B), the MUT-1297 row slot under it. Onboarding: one switch row on the business screen (portal signup, phone business flow). Written with `PATCH /v1/profiles/{profileId}` (creator and co-owners: `ownsProfile`, as today) and `POST /v1/profiles` at creation. |
| 3 | On: Issue offers after saving income are hidden. | Portal `useIssueAfterSave` and the setup hint; phone `issue_offer_gate.dart` and `setup_hint_gate.dart` answer "no offer". |
| 4 | On: the Issue actions on Owed and Received are hidden. | Portal Receivables/Payments lists and Record payment / Settle client; phone entry actions, record-payment sheet and client screen. |
| 5 | On: the To issue group on home and Documents due are empty and hidden. | Server: documents due is empty for the profile (§4.3). Clients don't ask and hide the group, the strip, the tab and the page. |
| 6 | On: the invoice inbox is shown in their place. | Income's tabs become «الفواتير · N \| المستحق», Income opens on Invoices, Home shows «فواتير للمراجعة · N» in To issue's place (Q7, Q8). Only where the inbox serves the person (§6). |
| 7 | Attaching an invoice to an entry (MUT-647) still works. | Untouched: the Document column, Attach and the external-invoice routes don't read the switch. |
| 8 | Off: everything as today. | Every client check is `… && !issuesInvoicesElsewhere`; the server's documents due is unchanged when false. Stored marks and preferences are never touched, so they come back as they were. |
| 9 | Server: stored on the profile, returned with it, audited, in OpenAPI. | Column on `organizations`; on `HostedProfile` (every profile read, `/v1/me` included); audited in the write's transaction; `UpdateProfileRequest`, `CreateProfileRequest`, `HostedProfile` in OpenAPI. |
| 10 | Server: documents-due reasoning treats every entry as documented elsewhere while on. | `documentsDue` returns no items when the input says so; every caller (list, count, Issue all, settle-and-issue, lump-sum shares, client statement tags) gets it through `store.issuing.dueInputs` (§4.3). |
| 11 | Works in signed-out local mode. | The profile routes already run signed out (`PORTAL_ROUTES`); the memory store keeps the field and the local file carries it (§7). Signed out there is no invoicing and no inbox, so nothing changes on screen there. |
| 12 | Arabic, English, Hebrew; RTL. | Keys in §10; logical CSS; `Switch` rows mirror on their own. |

## 3. Decisions this plan makes (new ADR, next free number: 450 today, re-check at merge; amends ADR-270)

1. **A profile fact, not a person's setting and not an issuer detail.** It lives on `organizations`, not on `issuer_details`, because a business that issues elsewhere may never turn MTB3A invoicing on, and `issuer_details` exists only once the invoicing setup is saved (`PUT /v1/issuer`, behind `issuingProfileOf`).
2. **Written by the existing PATCH.** `PATCH /v1/profiles/{profileId}` gains one optional field. Same If-Match, same owner check (creator or co-owner), same Malafat refusal, one version bump, audited in the same transaction. No new route.
3. **Not behind invoicing or the inbox.** Any owned Business profile may store it. Its effects only show where invoicing or the inbox exist; otherwise it waits.
4. **The server hides To issue; the clients hide the rest.** Documents due is the one derived list every To-issue surface reads, so emptying it on the server also quiets old phone builds (their strip, tags and entry Issue actions come from it). The Issue offers, Record payment's document control and the setup hint are client rules over `/v1/me`, so each client checks the switch.
5. **Issuing is not refused.** `POST /v1/issued-documents` and friends keep working while on: an API key, MCP, or a draft already open still issue, Documents › Issued keeps its history, cancel and credit notes. Only the entry points are hidden (Q5).
6. **Nothing is deleted or rewritten.** Not-for-invoice marks, client documents preferences, `offerAfterSave` and open payment requests stay as stored; turning the switch off brings everything back as it was.
7. **The books split stays.** `invoice-class.ts` / `invoice-split.ts` keep reading real links and marks. Inbox approvals write MUT-647 links, so that income already counts as invoice income.

## 4. Server

### 4.1 Data model and migration (additive)

`server/prisma/schema.prisma`, model `Organization`:

```prisma
/// MUT-1296: the business issues its invoices in another system (POS/ERP): no Issue offers, no To issue, the invoice
/// inbox first. Only ever true on a BUSINESS profile (CHECK). Set by an owner or co-owner.
issuesInvoicesElsewhere Boolean @default(false)
```

Migration `server/prisma/migrations/<ts>_mut1296_issues_invoices_elsewhere/migration.sql`:

```sql
ALTER TABLE "organizations" ADD COLUMN "issuesInvoicesElsewhere" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_issues_elsewhere_business_check"
  CHECK (NOT "issuesInvoicesElsewhere" OR "profileType" = 'BUSINESS');
```

A constant default: metadata-only in Postgres 11+, no table rewrite, no backfill. The timestamp is picked at build time after the newest migration on `main` (now `20261206190000_mut509_income_invoice_duplicate_of`).

Ports and stores:
- `server/src/repositories/ports.ts`: `Organization.issuesInvoicesElsewhere?: boolean` (optional, read `=== true`, the `requireApproval` precedent, so the local snapshot needs no new version, §7); `CreateOwnedOrganizationInput.issuesInvoicesElsewhere?: boolean`; `UpdateOwnedOrganizationPatch.issuesInvoicesElsewhere?: boolean`; `DocumentsDueInput.issuesElsewhere` (in `server/src/issuing/documents-due.ts`).
- `server/src/repositories/prisma.ts` and `memory.ts`:
  - `createOwned` writes it.
  - `updateOwned` writes it, and **a type change to PERSONAL writes false** in the same transaction (the CHECK would refuse otherwise).
  - `issuing.dueInputs` reads the organization's flag (Prisma: one `select` beside the issuer read; when true it returns early with empty receivables and payments, so the heavy due queries don't run).

### 4.2 API contract (`server/src/routes/profiles.ts`, `server/src/schemas.ts`, `server/src/serializers.ts`)

**`PATCH /v1/profiles/{profileId}`** (session or device session, If-Match). `UpdateProfileRequestSchema` gains:

```ts
/** MUT-1296: the business issues its invoices in another system. BUSINESS profiles only. Additive since 1.316.0-mut1296. */
issuesInvoicesElsewhere: z.boolean().optional(),
```

The refine's message becomes "Send at least one of name, defaultCurrency, type, issuesInvoicesElsewhere".

| Case | Answer |
|---|---|
| Owner or co-owner, Business profile, any value | 200 `{ profile, typeChange: null }`, the profile's `version` +1 |
| `true` on a profile typed PERSONAL, or with `type: 'PERSONAL'` in the same body | 409 `CONFLICT`, `details.reason: NOT_BUSINESS` (the firm-request route's reason) |
| `type: 'PERSONAL'` alone while on | 200; the switch is written false (audited, §4.4) |
| Stale If-Match | the existing `versionMismatch` answer |
| A member who doesn't own it | 403 `READ_ONLY_PROFILE`, `NOT_OWNER` (unchanged `ownedBy`) |
| A Malafat-synced firm | the existing `managedInMalafat()` refusal |
| Not a member | 404 |

**`POST /v1/profiles`**: `CreateProfileRequestSchema` gains `issuesInvoicesElsewhere: z.boolean().optional()`, refined like `address`: true only with `type: 'BUSINESS'` (422 `VALIDATION_FAILED`, path `issuesInvoicesElsewhere`).

**`HostedProfile`** (every profile read: `/v1/me`, sign-in answers, POST/PATCH profiles): `issuesInvoicesElsewhere: z.boolean()`. `hostedProfileFor` sends `profileTypeOf(organization) === 'BUSINESS' && organization.issuesInvoicesElsewhere === true`, so a firm member and an accountant's client view read the same fact. Older clients ignore it.

OpenAPI: `npm --prefix server run openapi:generate`, then `npm run hosted:types` (`src/hosted/api/schema.d.ts`).

**API version `1.316.0-mut1296`** in `server/src/app.ts` (`API_VERSION`), `server/openapi/openapi.yaml`, and every test that pins it (`routes-m2…m8`, `routes.test.ts`, `payments-correct`, `period-summary.route`, `agreement-correct.route`, `fee-proposals-full-approve`, `routes-income-invoices*`, `route-security`, `writability-routes`, `accountant-route-matrix`, `user-features`, `routes-operator-billing-firms`; `grep -rl 1.309.0-mut1294 server/src` lists them). `main` is at 1.309.0; other builders hold 1.310 to 1.315, so **re-check the number at merge** and take the next free one.

### 4.3 Documents due (`server/src/issuing/documents-due.ts`)

```ts
export function documentsDue(base: DocumentsDueInput, pack: …): DueItem[] {
  // MUT-1296: the business issues elsewhere, so every entry counts as documented there: nothing is due.
  if (base.issuesElsewhere) return [];
  …
}
```

Callers, all unchanged because they read `store.issuing.dueInputs`:
- `server/src/routes/documents-due.ts`: `GET /v1/documents-due` (empty groups, zero counts), `GET /v1/documents-due/count` (`total: 0`), `POST /v1/documents-due/issue` (each item refused `NOT_DUE`), settle-and-issue (`issue.status: not_due`), lump-sum `issueShares` (`not_due` per entry).
- `server/src/routes/customers.ts` `tagsFor` (the client statement shows no "due" tags; issued and attached tags stay).
- The `not-for-invoice` view still lists marked entries (`notForInvoiceItems` doesn't call `documentsDue`); the clients hide it while on (§5).

Also:
- `server/src/get-started/facts.ts`: a profile that issues elsewhere is not an issuing profile for Get started, so the `invoicing` and `tax_authority` steps don't ask it to set up issuing.
- Q9 (recommended): `server/src/routes/needs-receipt.ts` lists `needsInvoice` where invoicing is off **or** the switch is on.

### 4.4 Audit

In the write's own transaction (qa-reconcile D3, as `updateOwned` does today):
- `organization.updated` with `fields` (now including `issuesInvoicesElsewhere`), as today.
- New `organization.issues_elsewhere_changed`, `{ from, to, reason: 'owner' | 'type_changed' }`, only when the value changes (`ownedProfileUpdatedAudit` in `server/src/personal-profile.ts`).
- On create with true: the creation's audit row carries `issuesInvoicesElsewhere: true` in its metadata.

## 5. Portal (`src/hosted/**`)

One rule, used everywhere (in `src/hosted/data/issuingQueries.ts`):

```ts
/** MUT-1296: the business issues its invoices elsewhere: no Issue offers, no To issue, the inbox first. */
export const issuesElsewhere = (profile: Pick<HostedProfile, 'issuesInvoicesElsewhere'> | null) => profile?.issuesInvoicesElsewhere === true;
```

### 5.1 Surfaces it hides (on → hidden; off → as today)

| Surface | File | Change |
|---|---|---|
| Home › To issue group | `pages/home/HomeTodo.tsx` | `useDocumentsDueCount(profile.id, useInvoicingWorthAsking(profile) && !issuesElsewhere(profile))`; `ToIssueGroup` then never renders. |
| Documents › To issue tab | `pages/views/issuedTabs.ts` | `documentTabs(profileId, t, { toIssue })`; callers `IssuedDocuments.tsx`, `DocumentsList.tsx`, `DocumentsDuePage.tsx` pass `!issuesElsewhere(profile)`. |
| Documents due page | `pages/views/DocumentsDuePage.tsx` | `<Navigate>` to `/documents/issued` while on (a bookmark or old link lands on history). |
| Owed › Issue tax invoice, Finish setup, Not for invoice | `pages/views/ReceivablesList.tsx` | `canIssue` and `finishSetup` are false while on; `issueOffer` then returns nothing. Attach (MUT-647) stays. |
| Received › Not for invoice | `pages/views/PaymentsList.tsx` | `canMark` false while on. Attach stays. |
| After-save Issue offer | `data/issuedQueries.ts` `useIssueAfterSave` | `offer: false` while on (`IncomeCaptureDrawer.tsx` reads it). |
| After-save setup hint | `components/setupHint.ts` `invoicingAvailable` | false while on, so `useSetupHint().due` is false. |
| Record payment / Settle client document control | `data/issuedQueries.ts` `useIssueWithPayment` | `canIssue: false` while on (`RecordPaymentDrawer.tsx`, `SettleClientDrawer.tsx`). |
| Client's documents preference field | `components/DocumentsPreferenceField.tsx` | hidden while on (it only steers To issue); the stored preference stays. |
| New document (Documents › Issued) | `pages/views/IssuedDocuments.tsx` | hidden while on (Q5). History, open, PDF, cancel, credit note stay. |

### 5.2 Invoicing setup: the switch row (`pages/invoicing/InvoicingSetupPage.tsx`)

New `src/hosted/pages/invoicing/IssuesElsewhereSection.tsx`:

```
InvoicingSetupPage
 ├─ back link, title
 ├─ IssuesElsewhereSection          (new; owners and co-owners, writable)
 │    └─ RowGroup label «الفواتير»
 │         ├─ RowSwitch «نُصدر الفواتير في نظام آخر»   → useUpdateProfile(profile.id).mutate({ body: { issuesInvoicesElsewhere }, version: profile.version })
 │         └─ [slot: MUT-1297 «عنوان النسخ» row, renders nothing here]
 ├─ off: Intro / Workspace (letterhead, five steps) / UniformFileExport, as today
 └─ on:  UniformFileExport only, when business details exist (Q10)
```

- Reuses `RowGroup` + `RowSwitch` (`components/YouRows.tsx`, DESIGN.md "Settings-style rows") and `useUpdateProfile` (`data/profileQueries.ts`, which already puts the answer into `/v1/me`, so every surface reacts at once).
- The switch shows the pending value while saving (the `ReceiptAiSwitchRow` pattern). A failure keeps the server's value and says `hosted.invoicing.elsewhere.failed` in place. A stale version refetches `/v1/me` and says the same.
- A reader (not an owner, or `useWritableFor` false) sees the row `inert` with its state.
- **Reaching the page without invoicing (Q1).** Today the page redirects to Profiles on `GET /v1/issuing/setup` 404. New rule: it redirects only when invoicing is off **and** the inbox doesn't serve the profile (`useInvoiceInboxAvailability`). With the inbox but no invoicing, the page shows the section alone.
- `components/InvoicingEntryRow.tsx` (You › Profiles): shown where the setup answers **or** the inbox serves the profile. Sub-line: `hosted.invoicing.entryElsewhere` («في نظام آخر») while on; otherwise as today.

### 5.3 Income: Invoices first (`pages/views/incomeTabs.ts`, `shell/destinations.ts`, `shell/HostedShell.tsx`)

- `useIncomeTabs()`: while on, the tabs are `[Invoices · N, Owed]`; otherwise as today. Still null where the inbox doesn't serve the profile, so Income stays one page then.
- `destinationPath(profileId, destination, { incomeFirst })`: `incomeFirst` sends Income to `/owed/invoices`. `HostedShell.tsx` passes `issuesElsewhere(profile) && inbox on`. `/owed` stays reachable as the Owed tab; `destinationOf` is unchanged (both paths light Income), so the route-walking test holds (Q8).

### 5.4 Home: the inbox in To issue's place (Q7)

New `src/hosted/pages/home/InvoicesToReviewGroup.tsx` on `HomeGroup`: title «فواتير للمراجعة», count N from `useInvoiceInboxAvailability(profile).toReview` (the counts call the tabs already make), See all → `/p/$id/owed/invoices`. `HomeTodo.tsx` renders it in To issue's slot only while on, inbox on, N > 0. No amounts (home shows no totals).

### 5.5 Onboarding (`pages/auth/SignupBusinessStep.tsx`, `signupBusiness.ts`, `components/ProfileCreateDrawer.tsx`)

- `BusinessForm` gains `issuesElsewhere: boolean` (false). One switch row under Country, before Continue, labelled with `hosted.invoicing.elsewhere.toggle`. The body sends `issuesInvoicesElsewhere: true` only when on.
- The same row in `ProfileCreateDrawer` when the type is Business (Q2), so "Add a business" asks what signup asks, as the phone's shared flow does.

## 6. The switch and the inbox gate

The inbox needs: the server's `INVOICE_INBOX` (with OCR and attachments), then the operator's `invoice_inbox` grant for the person or `INVOICE_INBOX_FOR_ALL`, then an owned or co-owned Business profile (`invoiceInboxProfileOf`). `/v1/me` names `invoice_inbox` and the counts call answers 200 only then (ADR-448 decision 29).

| Switch | Inbox serves this person and profile | What they see |
|---|---|---|
| off | either | As today. |
| on | yes | No Issue offers or To issue. Income opens on «الفواتير · N» (first tab); Home shows «فواتير للمراجعة · N»; phone: ⋯ menu's «الفواتير» first, Recent strip as today. |
| on | no | No Issue offers or To issue. Income is one page (Owed), as today without the inbox. No inbox, no upsell line. When the grant arrives, Invoices appears first. |

The switch never opens the inbox and the inbox never sets the switch. The switch row is shown to owners whether or not they have the inbox (Q6).

## 7. Signed-out local mode

- `PATCH` and `POST /v1/profiles` run in the browser (`profileRoutes` is in `server/src/routes/portal-routes.ts` `PORTAL_ROUTES`) over the memory store, so the field is stored, returned in the local `/v1/me` and saved to IndexedDB with `orgs`.
- **No snapshot version bump**: `Organization.issuesInvoicesElsewhere` is optional and read `=== true`, as `requireApproval` (MUT-307) was added, so `CURRENT_STORE_SNAPSHOT_VERSION` (29) and `src/hosted/local/migrations/index.ts` stay. An older local file has no field: off. The records file (Your data › Download / Restore) carries it with the rest of `orgs`. If review prefers a version, add `{ from: 29, to: 30, migrate: addIssuesElsewhere }` (number re-checked at merge).
- Signed out there is no invoicing (`invoicingWorthAsking` is false locally) and no inbox (hosted only), so no surface changes, and the setup page (its only UI) doesn't exist there. A test pins the route and the persistence (tests file, L1–L2).

## 8. Phone (`mutaba3a-flutter/mutaba3a/lib/**`)

### 8.1 Model and data

- `lib/domain/models/auth.dart` `HostedProfile`: `@Default(false) bool issuesInvoicesElsewhere` (false from an older server), then `dart run build_runner build` (`auth.freezed.dart`, `auth.g.dart`).
- `lib/data/repositories/profiles_repository.dart`: `create(..., bool? issuesInvoicesElsewhere)` sends it when true; `update(..., bool? issuesInvoicesElsewhere)` sends it when set.
- `lib/presentation/providers/invoicing_providers.dart`:

```dart
/// MUT-1296: the profile issues documents here: [showsInvoicing] and not
/// "We issue invoices in another system".
bool issuesHere(Me me, HostedProfile profile) =>
    showsInvoicing(me, profile) && !profile.issuesInvoicesElsewhere;
```

### 8.2 Surfaces

| Surface | File | Change |
|---|---|---|
| Recent "To issue · N" strip, row tags, entry Issue / Not for invoice actions, the sheet's Documents | `providers/documents_due_providers.dart` `documentsDueShown` | uses `issuesHere`. Every reader (`recent_screen.dart`, `recent_row.dart`, `recent_actions.dart` `_documentActions` and the documents pane) follows. |
| Record payment on an open Owed (MUT-661) | `screens/recent/recent_actions.dart` `canRecordPayment`; `screens/customer/customer_screen.dart` | **keeps** recording the payment: a new `settlesOwedOn(auth, profileId)` (today's `documentsDueShown` rule, `showsInvoicing`) decides the sheet; `issues` (Issue button, Documents section) uses `documentsDueShown`. |
| "Issue its document with the payment" | `screens/recent/record_payment_sheet.dart` `_offersDocument`, `clientOffersDocument` | already gated on `documentsDueShown`, so off while on. |
| After-save Issue offer | `screens/invoicing/issue_offer_gate.dart` `issueOffersForSaved` | `!issuesHere(...)` → null. |
| After-save setup hint | `screens/invoicing/setup_hint_gate.dart` | `!issuesHere(...)` → null. |
| Capture ⋯ menu | `screens/invoicing/invoicing_menu.dart` | «الفواتير» stays first; "Issue a document" hidden while on; "Issued documents" stays (Q5). |
| Invoicing row | `screens/settings/invoicing/invoicing_row.dart`, `screens/settings/profile_detail_screen.dart` | shown where `showsInvoicing` **or** `receivesInvoicesProvider(profileId)`; subtitle `invoicingRowElsewhere` while on. |
| Invoicing setup | `screens/settings/invoicing/invoicing_setup_screen.dart` + new `screens/settings/invoicing/issues_elsewhere_section.dart` | A «الفواتير» group with a `SwitchListTile` («نُصدر الفواتير في نظام آخر») above the intro/workspace, `profilesRepository.update` with the profile's `version`, then `auth.applyProfile`. While on, the intro and steps are hidden. Without invoicing (inbox only), the screen shows the section alone instead of "couldn't load". The MUT-1297 row goes under it later. |
| Onboarding | `domain/models/signup_path.dart` `BusinessDraft.issuesElsewhere`; `screens/signup/business_setup_flow.dart` | A `SwitchListTile` on the last business step (`SignupStage.businessCountry`, under the address); `_create` sends it. The flow serves signup and Account › Add a business, so both ask. |

The phone has no Income screen (MUT-510 D1); "Invoices first" there is the ⋯ menu's order (already first) and the Recent strip (already shown). No phone change for tab order.

**Older phone builds** (before this release) on a profile with the switch on: their To issue strip, tags and entry Issue actions disappear (server-driven, §4.3); the after-save offer and "Issue a document" still show until they update. Accepted.

## 9. Reuse analysis (COMPONENT_REGISTRY, PATTERNS)

| Need | Reused | Why not new |
|---|---|---|
| Write the switch | `PATCH /v1/profiles/{id}`, `updateOwned`, `useUpdateProfile`, `profiles_repository.update` | The profile's one versioned write; owner checks and audit already there. |
| A switch row | `RowGroup` + `RowSwitch` (portal), `SwitchListTile` in a `ProfileFieldGroup` (phone) | DESIGN "Settings-style rows"; the phone setup's defaults step uses `SwitchListTile`. |
| Hide To issue | `documentsDue` (pure) and the existing 404/empty handling in `documentsDueQueries.ts` / `documents_due_providers.dart` | One derived list feeds every To-issue surface. |
| Home group | `HomeGroup` (`pages/home/HomeGroup.tsx`) | Same shape as To issue, to review, bills due. |
| Inbox availability | `useInvoiceInboxAvailability`, `receivesInvoicesProvider` | ADR-448 decision 29's door, unchanged. |
| Income tabs | `useIncomeTabs` + `SectionTabs` | Order only. |
| Refusal reason | `NOT_BUSINESS` (firm-request's) | Same meaning. |

New components: `IssuesElsewhereSection.tsx`, `InvoicesToReviewGroup.tsx` (portal), `issues_elsewhere_section.dart` (phone). Registered in `.claude/COMPONENT_REGISTRY.md` and the Flutter DESIGN/registry.

## 10. i18n (minimal copy: a label and a state, no explanations)

Portal `src/hosted/i18n/{ar,en,he}.json`:

| Key | ar | en | he |
|---|---|---|---|
| `hosted.invoicing.elsewhere.section` | الفواتير | Invoices | חשבוניות |
| `hosted.invoicing.elsewhere.toggle` | نُصدر الفواتير في نظام آخر | We issue invoices in another system | אנחנו מפיקים חשבוניות במערכת אחרת |
| `hosted.invoicing.elsewhere.failed` | تعذّر الحفظ. حاول مجددًا. | Couldn't save. Try again. | השמירה נכשלה. נסו שוב. |
| `hosted.invoicing.entryElsewhere` | في نظام آخر | In another system | במערכת אחרת |
| `hosted.invoices.home.title` | فواتير للمراجعة | Invoices to review | חשבוניות לבדיקה |
| `hosted.invoices.home.seeAll` | كل الفواتير | All invoices | כל החשבוניות |

The signup row reuses `hosted.invoicing.elsewhere.toggle`. Home's count uses the plural `hosted.invoices.tabs.invoicesCount` form already there, or a new `hosted.invoices.home.count` plural (one/two/few/many/other in Arabic) if the group needs "N invoices".

Phone `lib/presentation/l10n/app_{ar,en,he}.arb` (+ `flutter gen-l10n`): `invoicingElsewhereSection`, `invoicingElsewhereToggle`, `invoicingElsewhereSaveFailed`, `invoicingRowElsewhere`, same words as above. `invoiceInboxStrip` exists.

RTL: switches and rows mirror; nothing is positioned with left/right.

## 11. Cost and infra

- **Cost:** one boolean column, no new queries on reads (the flag rides on the organization row already loaded). Documents due gets cheaper while on (early return skips its two raw queries). No OCR, no jobs.
- **Infra:** none. No server switch (it is additive and dark until a person turns it on), no Terraform, no env, no scheduler. The column ships with the API release's migration; `docs/operations/before-release.md` needs no step.

## 12. QA scenarios (release-QA)

Steps as the person would say them; each ends on its promise.

| # | Scenario | Steps | Expect |
|---|---|---|---|
| S1 | Switch on in invoicing setup | Business owner with invoicing set up and two Owed due a tax invoice. Open You › Profiles › Invoicing; turn on «We issue invoices in another system»; open Home; open Owed | Home has no To issue; Owed rows have no "Issue tax invoice" and no "Not for invoice"; Attach invoice is still there; Documents has no To issue tab |
| S2 | Save income while on | With the switch on, add an Owed of ₪1,000 for a client and save | The save toast has no Issue action and no "Finish setting up invoicing" |
| S3 | Switch off | Turn the switch off; open Home and Owed | To issue · 2 is back on Home; "Issue tax invoice" is back on both rows |
| S4 | Choose it in onboarding | Sign up for a business; on the business screen turn on «We issue invoices in another system»; Continue | The new profile starts with the switch on (setup row on, `/v1/me` `issuesInvoicesElsewhere: true`), and Home has no To issue |
| S5 | Invoices first (inbox on) | With the inbox granted and the switch on, open Income; open Home | Income opens on «Invoices · N», the first tab; Home shows «Invoices to review · N» |

Portal (`qa/features/portal/*.yaml`, specs in `qa/specs/portal/`, the FakeApi in `qa/support/portalApi.ts` learns the field and the empty documents due):
- `invoicing.yaml`, new features `issues-elsewhere-on` (S1), `issues-elsewhere-no-offer` (S2), `issues-elsewhere-off` (S3); specs in `invoicing.spec.ts` tagged `@portal.invoicing.issues-elsewhere-on` etc. Paths: `src/hosted/pages/invoicing/IssuesElsewhereSection.tsx`, `src/hosted/pages/invoicing/InvoicingSetupPage.tsx`, `src/hosted/components/InvoicingEntryRow.tsx`, `src/hosted/data/issuingQueries.ts`, `src/hosted/data/issuedQueries.ts`, `src/hosted/components/setupHint.ts`, `src/hosted/pages/home/HomeTodo.tsx`, `src/hosted/pages/views/issuedTabs.ts`, `src/hosted/pages/views/DocumentsDuePage.tsx`, `src/hosted/pages/views/ReceivablesList.tsx`, `src/hosted/pages/views/PaymentsList.tsx`, `src/hosted/components/DocumentsPreferenceField.tsx`, `server/src/issuing/documents-due.ts`, `server/src/routes/profiles.ts`.
- `invoices.yaml`, new `issues-elsewhere-first-tab` (S5) in `invoices.spec.ts`. Paths: `src/hosted/pages/views/incomeTabs.ts`, `src/hosted/shell/destinations.ts`, `src/hosted/pages/home/InvoicesToReviewGroup.tsx`.
- `qa/features/portal-selfservice/signup-path.yaml`, new `signup-issues-elsewhere` (S4) in `qa/specs/portal-selfservice/signup-path.spec.ts` (live local API). Paths: `src/hosted/pages/auth/SignupBusinessStep.tsx`, `src/hosted/pages/auth/signupBusiness.ts`, `src/hosted/components/ProfileCreateDrawer.tsx`.

iOS (per-screen features, `qa/features/MERGE-MAP.md`; scenarios join existing flows):
- `qa/features/ios/profiles.yaml` `invoicing-setup` (`tickets: [MUT-1296]`, S1 + S3): new `integration_test/qa/profiles_issues_elsewhere_scenario.dart` in `profiles_invoicing_setup_test.dart`'s `qaFlow`. Profile › Invoicing → switch on → Recent: no "To issue" strip; an Owed's sheet: no Issue, Attach invoice there; switch off → strip and action back. Paths: `lib/presentation/screens/settings/invoicing/issues_elsewhere_section.dart`, `…/invoicing_setup_screen.dart`, `…/invoicing_row.dart`, `lib/presentation/providers/invoicing_providers.dart`, `lib/presentation/providers/documents_due_providers.dart`.
- `qa/features/ios/invoicing.yaml` `issue-as-you-record` (S2): new `integration_test/qa/invoicing_issues_elsewhere_no_offer_scenario.dart` in `invoicing_issue_as_you_record_test.dart`. Paths: `lib/presentation/screens/invoicing/issue_offer_gate.dart`, `…/setup_hint_gate.dart`, `…/invoicing_menu.dart`.
- `qa/features/ios/auth.yaml` `welcome` (S4): new `integration_test/qa/auth_welcome_issues_elsewhere_scenario.dart` in `auth_welcome_test.dart`. Paths: `lib/presentation/screens/signup/business_setup_flow.dart`, `lib/domain/models/signup_path.dart`, `lib/data/repositories/profiles_repository.dart`.
- `qa/features/ios/recent.yaml` `to-issue`: add `lib/presentation/providers/documents_due_providers.dart` to its paths if not there, no new scenario (S1 covers the strip).
- Phone runs need the local mini-crm server (`qa/qa.config.mjs` dartDefines) with this API, an account holding `invoicing`, telemetry off.

QA re-runs (indirect): `portal.invoicing.to-issue-issue-all`, `offer-after-save`, `issue-as-you-record`, `ios.recent.to-issue` read the changed hooks; each is re-run once because the switch-off path is the code they prove. `portal.invoices.*` other than S5 are not affected (tabs only reorder while on).

## 13. Build order (checkpoint commits)

**Server (S)**
1. S1: schema, migration, CHECK, ports, memory + Prisma `createOwned` / `updateOwned` (type change clears it) / `dueInputs`; store-contract tests. `test:db` for the CHECK.
2. S2: `documentsDue` early return; documents-due, settle-and-issue, statement tags and get-started route tests.
3. S3: schemas, `hostedProfileFor`, PATCH/POST handling, `NOT_BUSINESS`, audit rows; OpenAPI regenerated, `API_VERSION` 1.316.0-mut1296 (re-check), version pins; Q9 if approved; local-mode tests (root suite: `src/hosted/local` imports server code).

**Portal (P)**
4. P1: `hosted:types`; `issuesElsewhere`; every hidden surface in §5.1 with its component test.
5. P2: `IssuesElsewhereSection`, setup page rule, `InvoicingEntryRow`, signup and `ProfileCreateDrawer` rows, i18n ×3.
6. P3: tab order, Income pill, `InvoicesToReviewGroup`; destinations tests.
7. P4: FakeApi, QA features and specs passing; `release-qa lint`.

**Phone (F)**, after the server is on the local QA server
8. F1: model + repository + `issuesHere` / `settlesOwedOn`; unit tests.
9. F2: every surface in §8.2 with widget tests.
10. F3: setup section + row; onboarding switch; ARB ×3.
11. F4: QA scenarios passing on "QA iPhone" (`release-qa release --only ios.profiles.invoicing-setup`, `ios.invoicing.issue-as-you-record`, `ios.auth.welcome`); `release-qa lint`.

**Docs** (each repo): CHANGELOG, DECISIONS (the new ADR), SYSTEM_OVERVIEW (the switch and where it acts), COMPONENT_REGISTRY, TEST_PLAN; DESIGN.md gets one line under invoicing setup.

## 14. Risks

1. **A missed surface keeps an Issue button.** Mitigated by one helper per client and a test per surface; the server's empty documents due catches every list-driven one.
2. **Version bump collides with an open profile edit form.** PATCH bumps `version`; a form opened before the switch gets the usual version answer and refetches. Same as renaming from two tabs today.
3. **Type change to PERSONAL while on** must clear it or the CHECK refuses the write: covered by a store-contract test.
4. **Old phone builds** still offer Issue after saving (§8). Accepted until they update.

## 15. OPEN QUESTIONS for Basel (each with a recommendation)

1. **Where to set it without MTB3A invoicing.** The invoicing setup page exists only with invoicing on. **Recommend:** the Invoicing row and page also appear where the inbox serves the profile, showing only the «الفواتير» section (switch, later the copies address). With neither invoicing nor the inbox, only onboarding sets it.
2. **Which onboarding step.** **Recommend:** one switch row on the business screen, off by default: portal signup's business step and the portal's New profile drawer (Business); on the phone, the last business step, which serves signup and Add a business. No new screen.
3. **Who sees and sets it.** **Recommend:** the creator and co-owners set it; firm members and any accountant view see its effect, never the row; accountants still get no inbox (ADR-448).
4. **What else it hides.** The AC names Issue offers, Owed/Received Issue actions and To issue. **Recommend:** also hide Not for invoice marks, the client's documents preference field, Record payment's "issue its document" control, the setup hint, and Get started's invoicing and Tax Authority steps. All of them only steer To issue. Keep everything stored.
5. **Issued documents, drafts and open payment requests.** **Recommend:** Documents › Issued stays (open, PDF, cancel, credit note); hide "New document" (portal) and "Issue a document" (phone menu); the server doesn't refuse issuing, so an open draft or an API client still works; open payment requests stay open and leave To issue while on.
6. **The switch without the inbox.** **Recommend:** show it anyway. It still removes what they don't use. No upsell line; Invoices appears first once the inbox is granted.
7. **Home in To issue's place.** **Recommend:** «فواتير للمراجعة · N» on Home while on, with the inbox and N > 0 (the phone already has its Recent strip). Not shown while off (design B kept the inbox off Home).
8. **"Invoices is Income's first tab".** **Recommend:** both the tab order and the Income pill opening Invoices while on and the inbox serves the profile; Owed stays one tap away.
9. **Bank statements' "needs an invoice" list (MUT-1135)** shows only where invoicing is off. **Recommend:** also while the switch is on, since that money needs an invoice from the other system (one server condition).
10. **The setup page while on.** **Recommend:** hide the intro and the letterhead steps; keep the uniform-file export when business details exist. Turning off shows the setup where it was left.
11. **A confirm step when turning on with documents due waiting?** **Recommend:** none. It is reversible and nothing is deleted.
12. **ADR.** **Recommend:** a new ADR (450 today, next free at merge) amending ADR-270, rather than another decision under ADR-448, because it changes documents due for every profile type that issues.

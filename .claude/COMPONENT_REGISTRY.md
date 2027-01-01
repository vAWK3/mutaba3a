## AskedDrawer, YourAccountant (MUT-2690, ADR-826)
- `src/hosted/components/asked/`: `AskedDrawer({ profile, requestId, onClose })`, `useAskedAnswers` (send, retry, decline, resume after the code), `useCodeStep`, `ChooseFile`, `SignAction`.
- `pages/home/YourAccountant.tsx`: Home's section; `data/askedRules.ts`: states, counts, file checks and PNG/HEIC to JPEG.
## Books: month list, month page, close (MUT-2817)
- `src/hosted/data/booksMonths.ts`: `useBooks(profile)` (null = older server, keep today's pages), `useBooksState`, `useCheckOnChange`. `pages/books/booksRules.ts`: step order, month state, listed months.
- `pages/books/`: `BooksPage`, `BooksMonthPage`, `MonthStatements`, `MonthClose` (step, dialog, closed month), `MonthTail`, `BooksStateChip`.
- One list, two places: `ReviewPart({ month?, noStatements? })`, `NeedsMonth({ month })`, `BooksCheck({ month? })`, `ReopenMonthForm` (Firm › Month close too), `DownloadPeriodRow({ month? })`.

## Billing tax layers (MUT-2740, ADR-809)
- `server/src/billing/jurisdictions/index.ts`: `billingTaxes(codes)` (`live(country)`, `list()`, `known(country)`), `NO_BILLING_TAXES`, `BILLING_TAX_LAYERS`, `parseBillingTaxJurisdictions`, `isRateOf`. A country is `<cc>/index.ts`. For our own prices only; a customer's invoice VAT is `server/src/jurisdictions/`.
- `server/src/scripts/billing-tax-check.ts`: `taxCheck(layer, facts)`, the read-only list before a switch.
- `src/hosted/data/billingPlans.ts` `vatRateOf(billing, country)`: the tax added for that country, or null. Ask it, never `country === 'IL'`.

## BillingAddressFields, BillingAddressDrawer, BillingAddressNotice, BillingAddresses, OwnTaxFields, CoreTerms (MUT-2420, ADR-785)
- `src/hosted/components/`: `BillingAddressFields` (country first, what it brings, the address; New profile, signup and the drawer), `BillingAddressDrawer` (`?billingAddress=<id>`), `BillingAddressNotice` (Home), `BillingAddressRow` / `BillingAddresses` (Billing, Business details), `OwnTaxFields` (No tax / Add tax, name, rate, prices include it).
- `src/hosted/i18n/CoreTerms.tsx`: the words of a business outside Israel (`i18n/core/{en,ar,he}.json`) over the usual ones. Add a word there, never a country check in a component.
- `data/jurisdiction.ts`: `offers(profile, capability)` decides whether a screen that only some countries have is shown. `data/ownTax.ts`: rates and totals per rate.

## ConsentBoxes, EmailFirstSignIn (MUT-2319, ADR-724)
`src/hosted/components/ConsentBoxes.tsx`: `ConsentBoxes({ termsVersion, terms, marketing, onTerms, onMarketing, termsMissing, disabled, termsRef })`, the sign-up screen's required terms box (Terms of service and Privacy policy linked to the exact version, `TermsEnglishNote` in Hebrew) and optional marketing box (never pre-ticked); used by `EmailLinkForm` (`consentBoxes`) on `/signup` and `/join/$code`. `src/hosted/pages/auth/EmailFirstSignIn.tsx`: the email-first sign-in card (option C), a presentational body `SignInForm` drives; `SignInCodeStep` takes `otherWayLabel` and `autoSubmit` for it. Tests: `SignupConsent.test.tsx`, `EmailFirstSignIn.test.tsx`.

## PayMethodsPane, PayMethodsDrawer / WaysToPayRow, CustomerPayMethodsRow, RequestPayMethods, PayMethodIcon, PayMethods (statement page) (MUT-2276, MUT-2277)
`src/hosted/components/payMethods/`. `PayMethodsPane({ profile })`: the business's six ways (switch, up/down order, in-place bank consent, https link, payee, hours), saved one change at a time with Undo; used by `PayMethodsDrawer` (Business details' `WaysToPayRow`) and in place inside the Remind drawer. `CustomerPayMethodsRow({ profile, customerId, customerName })`: the customer page's row and drawer (Default or Different). `RequestPayMethods({ profile, ticked, onToggle, onAdd? })`: the chip row of one send (Remind, statement Copy link). `PayMethodIcon({ kind })`: custom-set icons only (phone and office borrow the keypad and the workplace; cash and map-pin have none until Claude Design draws them). Data: `data/payMethodRules.ts` (pure), `data/payMethodQueries.ts`; events `analytics/payMethodsAnalytics.ts`. The public page's section is `pages/statement-link/PayMethods.tsx` (`PayMethodsSection`, `usePayMethods` hook in `usePayMethods.ts`, words in `payCopy.ts`, rules in `payRules.ts`). CSS `.hp-ways-*`, `.hp-way-*`, `.hp-pay-*`. Tests: `components/payMethods/__tests__/`, `pages/__tests__/PayMethodsFlows.test.tsx`, `pages/statement-link/__tests__/StatementPayMethods.test.tsx`.

## RequestsTab, AskDocumentsDrawer, RequestDrawer, LinkAndCode, ReplacePaper, DeskRequestCounts (MUT-1850)
`src/hosted/pages/client-books/requests/`: asking a client for documents. Rules without React in `requestRules.ts`, hooks in `data/requestQueries.ts`. `LinkAndCode` shows a one-time secret: give it props from state, never a query. Not `ClientDocumentsGallery` (the book's receipts and invoices). `MonthLimit.tsx` (MUT-2591): `MonthUsedUp` in place of a form, `MonthBanner` in its footer, `BiggerPlan` the link out; signing (MUT-2396) reuses them with `useRequestUsage`.

## AddPaperType (MUT-2400)
`src/hosted/components/papers/AddPaperType.tsx` — the accountant's "Add document" on a client: `EntityTypeahead` over the office's types, a typed name saved and picked in one step, a link to Makhzan. Renders nothing where the types read is 404. `PapersSection` takes `office={{ canWrite }}` for the accountant's view and `heading`.

## PapersSection, PaperEditDrawer, PaperShareDrawer, BusinessPaperLinkPage (MUT-2224)
- `src/hosted/components/papers/`: the profile's Business papers section (rows, active links), the add/replace/dates/remove drawer and the share drawer (days, WhatsApp / Mail / Copy). Rules in `data/paperRules.ts`, hooks in `data/paperQueries.ts`, events in `analytics/businessPaperAnalytics.ts`. The public page is `pages/business-paper-link/BusinessPaperLinkPage.tsx` (`/bp#token`), built on the statement link page's shell. Reuse for any papers entry; never compose a paper link elsewhere.

# COMPONENT_REGISTRY.md — Reusable Components

> **Purpose**: Document all reusable components to prevent duplication.
> **Rule**: Check this registry before creating any new component.

> **2026-10-26 (MUT-445, ADR-203):** the free web app and the desktop app are retired. Entries below for components under `src/components/{layout,drawers,modals,home,clients,onboarding,csv}`, `src/pages/` outside `landing/`, `src/db/`, `src/hooks/` (bar `useDocumentTitle`, `useInView`, `usePrefersReducedMotion`) and the updater are history: the files are deleted. `src/components/{ui,icons,expenses,filters,brand,malafat}` stay, rendered by the portal or the website.

---

## Quick Lookup

> **Which component for which pattern** (drawer footers, banners, toasts, confirms, rows, icons, RTL and 375 px) is in `DESIGN.md` at the repo root (MUT-417). Since MUT-445 the local app's rows below (`AppShell`, the `src/components/drawers` drawers, `Modal`) are retired history; the portal's parts are under "Hosted portal".

| Category | Components |
|----------|------------|
| **Layout** | AppShell, SidebarNav, BrandMark, BrandLoader (page/section waits), BootSplash (landing Suspense fallback), TopBar, PageHeader, FeatureNoticeBanner, ClientsLayout (Clients split view), ClientWorkSection, ClientPaymentsSection, BREAKPOINTS + useIsSplitView |
| **Drawers** | TransactionDrawer, ClientDrawer, ProjectDrawer, ExpenseDrawer, LegacyExpenseEditDrawer, ConversionDrawer (currency conversion logging), RecurringMarkPaidDrawer, BusinessProfileDrawer, OrphanedRecordsDrawer, PartialPaymentDrawer (Record payment) |
| **Forms** | Input, Select, DatePicker, CurrencyInput, Textarea, Switch |
| **Buttons** | Button (variants primary, secondary, tonal (MUT-2090: the accent-tint weight for a due action beside a filled primary), ghost, danger), IconButton, RowActionsMenu, RecordPaymentButton |
| **Table headers** | SortableHeader, RowActionsHeader |
| **Table cells** | TruncatedTitle (a row's title: one line, opens the record, full text on hover and focus), CompactDate (a compact table's dd/mm/yyyy in the tabular figure face), `EMPTY_CELL` (the dash), `toIncomeRow` / `incomeColumns` (`/income`'s rows and columns) |
| **Display** | Card, Badge, StatusBadge, EmptyState |
| **Home** | HomeNeedsAttention (rows: HomeAttentionRow), HomeRecentPayments (with OwedNowSummary), usePaymentUndo |
| **Expenses** | RecurringAttentionList (+ `recurringAttention` helpers), RecurringOccurrenceCard (read-only, forecast) |
| **Tables** | DataTable, CellAmount, CellStatus, CellDate |
| **Filters** | DateRangeControl, SearchInput, StatusSegment, useIncomeFilters (URL model for /income), useClientsSearch (URL model for the Clients list) |
| **Feedback** | Toast, Modal, RestoreBackupModal, DeleteAllDataModal, WhatsNewModal (+ WhatsNewController) |
| **Money** | OwedNowSummary, partitionOwedNow (helper), clients index muted rows, CurrencyAmounts, AmountWithConversion, CurrencySummaryPopup, FxRateReadout (top bar), CurrencyBadge |
| **Icons** | Custom SVG icons (see Icons section) |

---

## LanguageControl, SettingsPage (MUT-1577)
`LanguageControl` in `components/Brand.tsx`: globe + endonyms radio group (`source` settings | first_run). `pages/settings/SettingsPage.tsx` + `SettingsPanes.tsx`: the Settings list and panes; links to Settings use `settingsPath` / `youPath(profileId, part)`.

## HelpButton, HelpDrawer (MUT-1243)
`src/hosted/help/`. `PageHeader help="<feature>"` / `Drawer help="<feature>"` show the "?"; it opens `?help=<feature>` (guides for the feature from `topicsFor`, search, Ask row with door `page`). Features: `src/content/guides/features.ts`. `DrawerFrame headerExtra` is the shared slot.

## DocumentHistory, DocumentNotes (MUT-1909)
`src/hosted/pages/views/issued/`. `DocumentHistory({ profileId, doc, open, onToggle })`: the closed History row (count, `ErrorIcon` while `lastSendFailed`) and the in-place list; the page owns `open` so the Delivery fact can open it. `DocumentNotes({ profile, doc })`: always-open internal notes with the in-place field, `MoreActionsMenu` on your own notes and the Undo toast. `documentLog.ts` is pure (`historyRows`, `byDay`, `lastSendFailed`, `personOf`, `dayLabelOf`, `clockOf`, `lengthBucket`). Data: `src/hosted/data/documentHistoryQueries.ts`; analytics: `src/hosted/analytics/documentHistory.ts`. CSS `.hp-history-*`, `.hp-note-*`, `.hp-row-flash` in `hosted.css`. Tests: `DocumentHistoryNotes.test.tsx`.

## IssuedActionBar (MUT-1590)
`src/hosted/components/IssuedActionBar.tsx`: the bar at the bottom of the issued document page: compact chip once the watched status line is out of view, `MoreActionsMenu` (now with `placement: 'up'`, `tone: 'danger'`, `disabled`) and one main button. Rules in `pages/views/issuedActions.ts` (`mainActionOf`, `menuOf`). Tests: `IssuedActionBar.test.tsx`, `issuedActions.test.ts`.

## IssuedStatusLine, IssuedDocumentLayout (MUT-1589)
`src/hosted/components/IssuedStatusLine.tsx`: the state chip plus Still owed and Due, `role="status"`, from `statusOf` (`pages/views/issuedStatus.ts`, pure, with `deliveryOf` for the Delivery fact). `pages/views/IssuedDocumentLayout.tsx`: rail and main, rail first in the DOM, PDF first from 760 px. Behind `document_actions` in `/v1/me` features. Tests: `issuedStatus.test.ts`, `IssuedDocumentPage.test.tsx`.

## StateChip, QuoteBlock (MUT-1975)
`src/hosted/components/StateChip.tsx`: an issued document's state as a `Badge` in its tone, or plain muted words for tone `plain` (an open quote's «Until …»: status only when it needs attention). Used by `IssuedStatusLine`, `IssuedActionBar` and the documents table. `src/hosted/pages/views/issued/QuoteBlock.tsx`: `QuoteConversions` (a `RowGroup` of `RowButton`s, one per conversion; a returned share struck through with Returned), `QuoteCancelPanel` (in place under the title, the payment request's cancel mutation and route), `QuoteCancelledLine`, `FromQuoteFact` (a converted document's link to its quote). Pure rules in `src/hosted/data/quotes.ts`. The issue drawer's `QuoteShareField` (How much) and the outcome choice stay inside `IssueDocumentDrawer.tsx` (not reusable). Tests: `QuotePortal.test.tsx`, `quotes.test.ts`.

## PdfPages (MUT-1610)
`src/hosted/components/PdfPages.tsx`: `PdfPages({ queryKey, fetchPdf, label, onOpen })` draws every page of a PDF on the page (pdf.js, lazy chunk via `components/pdf/loadPdfjs.ts`, the only file that may import `pdfjs-dist`). Bytes cached for the session; states loading, failed + Retry, offline title-only. Reusable for bills and receipts. Test: `PdfPages.test.tsx`.
MUT-1615 adds `keepPrevious` (the last page stays, dimmed with `data-stale`, while the next PDF loads), `thumbnail` (aria-hidden, no focus or click) and `fetchPdf(signal)` (aborted when the query is cancelled).

## LetterheadPreview / LetterheadDesign (MUT-1615)
`src/hosted/pages/invoicing/LetterheadPreview.tsx`: the real PDF for the unsaved letterhead choices (sample switch, 300 ms debounce, phone full-screen). `LetterheadDesign.tsx`: style cards, accent swatches, signature card (`ImagePlate` per image). Shared bits (`ACCENT_KEYS`, `previewBodyOf`, `useDebounced`, `documentLookOn`) in `letterheadAccents.ts`. Tests: `LetterheadDesign.test.tsx`.

## Invoice inbox (MUT-507, ADR-448)

| Component | Path | Use |
|---|---|---|
| `readIssuedInvoice` | `server/src/income-invoices/reading/read-issued-invoice.ts` | Pure: document type, due date, net/VAT/gross, who was billed and the seller check from an OCR read. |
| `createInvoiceReader` | `server/src/income-invoices/reading/job.ts` | The read job: OCR read, AI phase, sweep and cleanup. |
| `createAiReadPhase`, `AiReadPort` | `server/src/receipts/ai/ai-phase.ts` | The shared AI read; receipts and the inbox each supply a port. |
| `startThreadFile`, `completeThreadFile`, `downloadThreadFile`, `threadFileView`, `threadFileState`, `threadFileStorageKey` | `server/src/support/thread-files.ts`, `attachments/rules.ts` | MUT-1714: the file on a conversation message (start, complete, scan-gated signed download, the `checking`/`ready`/`blocked` state), over `support_message_files` and the receipts' `checkFile`/`verifyUploadedObject`/`isDownloadable`. Routes in `routes/threads.ts`. |
| `createReceiptThumbnailer`, `createRenderSandbox`, `renderThumbnail`, `thumbnailKeyOf`/`removeThumbnail` | `server/src/receipts/thumbnails/` | MUT-1332: receipt thumbnails: the job (CLEAN only, final outcomes), the worker-thread sandbox (index.ts only), the pure renderer, and the browser-safe key helpers. |
| `matchInvoice`, `suggestionFor` | `server/src/income-invoices/match.ts`, `suggest.ts` | Candidates for an item, pure, and the store-backed suggestion. |
| `invoiceInboxProfileOf` | `server/src/income-invoices/gate.ts` | Who may use the inbox. |
| `approveItem`, `approveDaily` | `server/src/income-invoices/approve.ts` | The per-item approve batch. |
| `incomeInvoices` repository | `server/src/repositories/ports.ts` | The inbox's storage (memory and Prisma). |

## Moments learning (MUT-1230, ADR-445)

| Component | Path | Use |
|---|---|---|
| `learnProfile`, `rhythmAllows`, `usableProfile`, `multiplierOf`, `parseProfile` | `server/src/moments/learn.ts` | Pure: a person's rhythm, budget multiplier and push hour from entries and ledger rows; the batcher's discovery window; the stored profile as the arbiter may use it. |
| `runLearning` | `server/src/moments/learn-run.ts` | The nightly run over `MomentProfileRepository`, 500 per batch, idempotent. |
| `learnedOf` | `server/src/moments/learned.ts` | The multiplier and rhythm the arbiter applies (1 and null while off). |
| `MomentProfileRepository`, `MomentsRepository.rowsOfUsers` | `server/src/repositories/ports.ts` | The stored profile and the job's batch pick. |
| `PersonLookup` | `src/hosted/pages/operator/OperatorMomentsPage.tsx` | Read-only learned values for one address in Operator > Moments. |

## Moments holdout, goals and operator view (MUT-1232, ADR-444)

| Component | Path | Use |
|---|---|---|
| `inHoldout`, `holdoutRow`, `holdoutBucket` | `server/src/moments/holdout.ts` | Who is held out (hash, unstored) and the one `suppressed` row that marks it. |
| `runGoals`, `GOAL_RULES` | `server/src/moments/goals.ts` | Nightly goal rows per cohort from a `GoalFactsRepository`. |
| `momentStats` | `server/src/moments/aggregates.ts` | The 30/90-day numbers of one moment, null rates under `MIN_PEOPLE`. |
| `MomentsRepository.aggregatesSince`, `rowsSince`; `GoalFactsRepository` | `server/src/repositories/ports.ts` | One GROUP BY for the operator view; when people did things. |
| `OperatorMomentsPage`, `useOperatorMoments` | `src/hosted/pages/operator/`, `src/hosted/data/operatorMomentsQueries.ts` | Operator > Moments: `RowGroup` + `RowSwitch` rows, `SegmentedControl` for 30/90 days. |

## Moments arbiter, portal (MUT-1226, ADR-443)

| Component | Path | Use |
|---|---|---|
| `MomentsProvider` | `src/hosted/moments/MomentsProvider.tsx` | Wraps the shell; runs the engine only when `features.moments` is on and the portal is signed in. |
| `useMoment(slot, request)` | `src/hosted/moments/useMoment.ts` | TanStack query of `GET /v1/me/moments/next` for a slot. |
| `useMomentGate(id)` / `useMomentRendered(id, drawn)` | `src/hosted/moments/momentGate.ts` | A moved ask draws only when chosen (always true with the arbiter off); reports it is on screen for the 1 s `shown` rule. |
| `answerMoment(id, answer)` | `src/hosted/moments/momentLedger.ts` | The one way a moved ask answers (events outbox). |
| `PORTAL_MOMENTS` | `src/hosted/moments/portalMoments.ts` | What the portal can draw, its slots and drawer rule; held to the catalog by a test. |

## Save confirmation (MUT-628)

| Component | Path | Use |
|---|---|---|
| `SaveMomentHost` / `presentSaveMoment` | `src/hosted/components/SaveMoment/` | The portal's full-screen save confirmation (art, "[amount] for [profile] as [type]", 6 s Undo, Confirm, Done). A drawer calls `useHeldCreate()(request)` instead of awaiting its create; resolves `saved` or `undone`. Expense and income only; `registerAfterSave` is the `after_save` slot (MUT-1226). |
| `TipNotice` / `TipSaveCardHost` | `src/hosted/moments/TipCard.tsx` | MUT-1248: the arbiter's tip, drawn from one body two ways: Home's grown notice (idle slot) and the card after a save (after_save slot, bottom inline-start, shell, after `main`). Art, title, body, Show me how, Not now, Fewer like this (+ ✕ on the card); settle height motion; never takes focus. |
| `TipFrame` | `src/hosted/moments/TipFrame.tsx` | MUT-609: the body a tip and the invite offer share (container, settle motion, landmark, ✕, Esc, focus rules); the caller passes art, title, optional body and the actions. |
| `InviteAccountantOffer` | `src/hosted/moments/offers/InviteAccountantOffer.tsx` | MUT-609: the `ask.invite_accountant` card/notice: title with the period, Invite (accept, then the invite drawer), Not now (later), I don't have an accountant (stop); D2 art. Drawn by `TipCard`'s hosts. |
| `useTipAnswers` | `src/hosted/moments/useTipAnswers.ts` | MUT-1248: a tip's answers through the moments ledger; Fewer like this closes it and offers a 5 s Undo toast (`undoMoment`). |
| `HeldCreate` | `.../SaveMoment/heldCreate.ts` | A request sent once on Confirm / timeout, never after Undo, by keepalive on `pagehide`. |

## Signup and Home (MUT-788)

- `SignupChoiceStep` (`src/hosted/pages/auth/SignupChoiceStep.tsx`): the two-tile choice on `/setup`. Tiles use the generated `ChoiceBusinessIcon` / `ChoicePrivateIcon`.
- `SignupBusinessStep` (`src/hosted/pages/auth/SignupBusinessStep.tsx`): "Your business", creates the business profile. Rules in `signupBusiness.ts`.
- `SignupScanTour` (`src/hosted/pages/auth/SignupScanTour.tsx`): the three receipt screens; generated `SignupScan1–3` scenes, `-rtl` for scans 2 and 3.
- `AddClientView` (`src/hosted/components/AddClientView.tsx`, MUT-1967): the Add client form and its save without a drawer (create, or update a given client), with `customer_saved` tracking. Used by `AddClientDrawer` and by the issue drawer's second view (MUT-1951 option C: new client, fix a business without its number, Add number from the no-allocation line). Props: `initial`, `customer`, `requireTaxId`, `focusTaxId`, `tracking`, `onSaved`, `onPendingChange`; the host renders the submit button with `form={formId}`.
- `AddClientDrawer` (`src/hosted/components/AddClientDrawer.tsx`): the clients page's add-client drawer (`?newClient=true`), opened by the Get started `client` step. Get started itself is MUT-676's `GetStartedCard` (`src/hosted/pages/home/GetStartedCard.tsx`); MUT-788 adds steps, not a card.

## Layout Components

### AppShell
**Location**: `src/components/layout/AppShell.tsx`
**Purpose**: Root layout wrapper with sidebar, content area, and global overlays.

```tsx
<AppShell>
  <Outlet /> {/* Route content renders here */}
</AppShell>

// Structure:
// ├─ SidebarNav
// ├─ main (content area)
// │   └─ Outlet
// └─ GlobalOverlays
//     ├─ TransactionDrawerController
//     ├─ ClientDrawerController
//     └─ ProjectDrawerController
```

**Props**: None (uses context and routing)

---

### SidebarNav
**Location**: `src/components/layout/SidebarNav.tsx`
**Purpose**: Fixed left navigation with profile switcher.

```tsx
// Auto-rendered by AppShell
// Contains:
// - Profile/business switcher
// - Navigation links
// - Settings link (pinned bottom)
```

**Features**:
- Active state highlighting (prefix match, Home exact; one entry active per route, pinned by tests for every route)
- Keyboard navigation (links in DOM order; the New menu via `useMenuButton`)
- RTL support (logical rail and menu offsets; the collapse chevron points toward the collapsing edge)
- Collapsible to a 64px rail (choice kept in `localStorage.sidebarCollapsed`); toggles in normal flow; a hairline separates core from "More"
- **Shape (MUT-15, ADR-034):** `coreItems` (Home, Clients, Income) render first with no header and never depend on a flag; `optionalItems` render the "More" section with only the enabled areas, in the order Expenses, Conversions, Insights, Projects (Documents retired by MUT-145; Retainers and Planning by MUT-226); `systemItems` (Settings) sit in the footer, never gated.
- New menu: actions and order from `visibleAddMenuActions(flags)`; `newMenuEntries` maps each to its label and icon.
- **Footer (MUT-79):** Settings and `ThemeToggle` share `.sidebar-footer-row` (stacked on the 64px rail).

### BrandMark
**Location**: `src/components/brand/BrandMark.tsx`
**Purpose**: The Brand v2 mark (MUT-104, ADR-073): `mark.svg` on the light canvas, `mark-dark.svg` (butter dot) on the dark one, chosen from `useTheme().resolvedTheme`, so Light, Dark and System (live OS changes included) all follow ThemeToggle. Decorative (`alt=""`): the link or heading around it carries the name. Props: `size` (px), `className`. Used by `SidebarNav`'s brand link and the shared `Wordmark` (`src/components/brand/Wordmark.tsx`), which the portal and the landing header use.

Tests: `src/components/brand/__tests__/BrandMark.test.tsx`, `SidebarNav.brand.test.tsx`, `src/hosted/components/__tests__/Brand.test.tsx`.

### Wordmark
**Location**: `src/components/brand/Wordmark.tsx`
**Purpose**: The Brand v2 lockup: `BrandMark` beside the product name. It was moved from the portal for MUT-77. Props:
- `name` (ReactNode: each surface passes its own copy key, or spans for a responsive name);
- `markSize` (default 30, never under 30: it also sizes the logotype, H = 0.40 M; set as `--wordmark-mark` in px, the only source of M, MUT-402);
- `className` and `markClassName` (added to `wordmark` / `wordmark-mark`).

Used by the portal's `Wordmark` (`src/hosted/components/Brand.tsx`: `BrandName` for the active language, `markSize` default 40, the sidebar passes 32) and the landing header (32). `SidebarNav` keeps its own inline lockup, because it collapses to the mark.

Tests: `src/components/brand/__tests__/Wordmark.test.tsx`, `src/hosted/components/__tests__/Brand.test.tsx`.

### Logotype / BrandName
**Location**: `src/components/brand/Logotype.tsx`, `Logotype.css` (MUT-402, ADR-173)
**Purpose**: The product's name as a language writes it. `Logotype` is the MUT-401 MTB3A logotype: a `<span role="img" aria-label="MTB3A" lang="en">` masked in `currentColor` (forced colours: the system colour its live text gets), sized by H from the surrounding `Wordmark`. `BrandName({ language, className })` renders `Logotype` in English and live متابعة (`lang="ar"`, `.brand-name-ar`) in Arabic. Put it in a `Wordmark`'s `name`; the bilingual lockup adds a `<span className="wordmark-separator" aria-hidden="true" />` between two of them. Never hand-write "MTB3A" or "متابعة" as a brand lockup.

Tests: `src/components/brand/__tests__/Logotype.test.tsx` (component and stylesheet contracts), `src/pages/landing/__tests__/LandingHeader.test.tsx`; QA `web.brand.mtb3a-name`, `portal.shell.mtb3a-name`.

### BrandLoader
**Location**: `src/components/brand/BrandLoader.tsx` (+ `BrandLoader.css`, path data in `bloomLoaderData.ts`)
**Purpose**: The bloom loader (MUT-206, ADR-079): the mark folds into four drops and blooms back over a 4.5 s loop. Inline SMIL, fills from the `--mark-*` tokens (so it follows ThemeToggle), no `style` attribute (portal CSP). The one loader for every page, section and drawer wait in the app and the portal; inline button spinners (`Button`, `.hp-inline-spinner`) and skeletons stay.

```tsx
<div className="loading">
  <BrandLoader size={64} slowCaption={t('common.loadingSlow')} />   {/* full page */}
</div>
<div className="loading loading--section">
  <BrandLoader size={40} />                                          {/* section or drawer body */}
</div>
<BrandLoader size={96} delay={0} label={t('hosted.auth.checking')} />
```

Props: `size` (24 | 40 | 64 | 96), `label` (default `common.loaderLabel`), `delay` (default `LOADER_DELAY_MS` = 400; `0` shows at once, no fade), `slowCaption` (shown and announced from `LOADER_SLOW_MS` = 3000, full-page waits only), `className`. Behaviour: a `role="status"` span from mount, empty during the delay around a same-size blank SVG; then a fresh SVG (keyed) and the label as `.sr-only` text, or as a visible caption under reduced motion (no `<animate>` children, the still mark). A loader mounting within `LOADER_CHAIN_MS` (100) of a shown one unmounting shows at once. Exports `LOADER_DELAY_MS`, `LOADER_SLOW_MS`, `LOADER_CHAIN_MS`, `__resetLoaderChainForTests()` (tests only). Import by direct path in the portal (no barrel).

Tests: `src/components/brand/__tests__/BrandLoader.test.tsx`, `bloomLoaderData.test.ts` (parity with `docs/brand/loader/*.json`), `src/styles/__tests__/brand.test.ts` (fills, fade token, `.loading` boxes).

### BootSplash
**Location**: `src/components/brand/BootSplash.tsx` (+ `bootDelay.ts`; styles in `src/styles/brand/boot-splash.css`, linked from the heads)
**Purpose**: The boot splash in React (MUT-207, ADR-080), the Suspense fallback for the landing, download, privacy and /hosted pages. Its first render is the static splash in `index.html`/`hosted.html` element for element (a hidden `.boot-splash` > `<picture>` with the dark mark for a dark OS > 80 px `img.boot-splash-mark`), so the HTML → React hand-off changes nothing; after `bootDelayMs()` it becomes `BrandLoader size={96} delay={0}` in place (frame 0 is the same mark), with no fade or slow caption. No props. Renders inside `LandingProviders` (the loader's label needs a language).

`bootDelayMs(now = performance.now())`: `max(0, LOADER_DELAY_MS - now)`, the still-mark time counted from page start; the portal's `CheckingSession` uses it too. `CheckingSession({ label? })` (portal, `src/hosted/pages/auth/BootScreens.tsx`): `label` replaces "Checking your session" for another boot-time check, e.g. `/setup`'s "Checking your link" (MUT-236).

**Keep in step**: change `BootSplash`, and the two heads' splash markup, together; `brand-head.test.ts` compares them.

Tests: `scripts/__tests__/brand-head.test.ts` (markup, CSP, BootSplash ≡ HTML, canvas hexes), `src/components/brand/__tests__/BootSplash.test.tsx`, `src/hosted/pages/auth/__tests__/BootScreens.test.tsx`.

### ThemeToggle
**Location**: `src/components/layout/ThemeToggle.tsx`
**Purpose**: The appearance switch beside Settings (MUT-79, A1). Each press moves to `nextThemeMode(theme)`, cycling through `THEME_MODES` (Light → Dark → System), the same list and the same `useTheme()` state as Settings → Theme. Its icon is per mode (sun, moon, monitor), and it is named `nav.theme` ("Theme: Dark").

Tests: `src/components/layout/__tests__/ThemeToggle.test.tsx`, `src/lib/theme/__tests__/themeModes.test.ts`, `SidebarNav.features.test.tsx` (placement).

---

### TopBar
**Location**: `src/components/layout/TopBar.tsx`
**Purpose**: Sticky header with title, breadcrumbs, and primary CTA.

```tsx
<TopBar
  title="Transactions"
  breadcrumbs={[{ label: 'Home', href: '/' }]}
  actions={<Button onClick={openDrawer}>+ Add</Button>}
/>
```

**Props**:
| Prop | Type | Description |
|------|------|-------------|
| `title` | string | Page title |
| `breadcrumbs?` | BreadcrumbItem[] | Navigation trail |
| `actions?` | ReactNode | Right-side action buttons |

The `+ Add` menu renders `visibleAddMenuActions(useFeatureFlags())` (Income, Client, then Expense/Project while on; MUT-15) with `useMenuButton` keyboard behaviour; `addMenuEntries` maps each action to its label and icon, and `useAddMenuActions()` (MUT-57) supplies the click behaviour -- the same hook `SidebarNav`'s New menu calls. The right side starts with `FxRateReadout` on every page (MUT-79), whether or not the Add menu is shown.

### FxRateReadout
**Location**: `src/components/layout/FxRateReadout.tsx` (+ `.css`)
**Purpose**: The top bar's exchange rate (MUT-79, A1), replacing the floating `FxRateBanner`. `$1 = ₪3.06 ▾` (USD→ILS, 2 decimals, locale digits) opens a `useMenuButton({ kind: 'dialog' })` panel labelled "Exchange rate". The panel shows USD and EUR to 4 decimals, each source (Live / Cached / Unavailable), "Rates for <date>" (the date is parsed as local), "Updated: <relative>", and Refresh rates (both refetch; disabled while loading). The formulas are `<bdi dir="ltr" class="fx-formula">`; see TD-048 for why the class is needed. A layout effect applies `nudgeInside` to keep the panel inside `<main>`, which clips it on a narrow window.

Tests: `src/components/layout/__tests__/FxRateReadout.test.tsx`, `popoverPosition.test.ts`.

### nudgeInside
**Location**: `src/components/layout/popoverPosition.ts`
**Purpose**: Pure: how far to shift a panel sideways (px) so it sits inside its bounds with a margin. A panel wider than the bounds is pinned to the left edge. Reuse it for any top-bar popover that `<main>`'s `overflow: hidden` could clip.

---

### addMenuActions
**Location**: `src/components/layout/addMenuActions.ts`
**Purpose**: The single list of `+ Add` actions, their area gates and their order, shared by the sidebar New menu and the top bar Add menu (MUT-15).

```ts
visibleAddMenuActions(flags); // ['income', 'client'] with every area off
```

Core actions first, optional appended, so a switch never moves a core entry. Each menu maps an `AddMenuAction` to its own label and icon only; click behaviour comes from `useAddMenuActions` below. Tests: `layout/__tests__/addMenuActions.test.ts` (all 64 flag combinations keep Income, Client first).

### useAddMenuActions
**Location**: `src/hooks/useAddMenuActions.ts`
**Purpose**: The one set of create handlers behind both `+ Add` menus (MUT-57, TD-032 resolved). Both menus open the drawer **in place** -- neither navigates -- and all four actions are profile-aware.

```ts
const { actions, run, pickers } = useAddMenuActions();
// actions: AddMenuAction[] from visibleAddMenuActions
// run(action, event, returnFocus): triggers that action's useProfileAwareAction
// pickers.income / .expense / .client / .project: each one's pickerProps for ProfileQuickPicker
```

Income and Expense call `setWorkingProfile(profileId)` before opening their drawer (unchanged from pre-MUT-57 sidebar behaviour, now shared); Client and Project don't (neither menu did before). Tests: `hooks/__tests__/useAddMenuActions.test.tsx`.

---

### usePrefersReducedMotion
**Location**: `src/hooks/usePrefersReducedMotion.ts`
**Purpose**: `true` when the OS asks for reduced motion, kept in step via `useSyncExternalStore` over `matchMedia('(prefers-reduced-motion: reduce)')`; `false` where `matchMedia` doesn't exist. Use it in JS-driven motion (springs, count-ups) to skip or cross-fade; CSS should use the media query directly.

```ts
const reduced = usePrefersReducedMotion();
```

Tests: `src/hooks/__tests__/usePrefersReducedMotion.test.ts`.

### useInView
**Location**: `src/hooks/useInView.ts`
**Purpose**: Whether a ref's element is in the viewport, from an IntersectionObserver. Never use scroll listeners for this (MUT-77, L10: nothing scroll-linked).
- `null` means not known yet: before the first report, or for good when there is no IntersectionObserver. The caller picks the safe reading.
- Options: `once` (stop after the first sighting and stay true), `rootMargin`, `threshold`.
- The observer disconnects on unmount.

```ts
const shown = useInView(ref, { once: true, threshold: 0.15 });
```

Tests: `src/hooks/__tests__/useInView.test.ts`. For tests, use `installFakeIntersectionObserver()` / `FakeIntersectionObserver.reportFor(el, bool)` from `src/test/intersectionObserver.ts`.

### useDocumentTitle
**Location**: `src/hooks/useDocumentTitle.ts`
**Purpose**: Keeps `document.title` in step with a translated string, so the tab follows the language (MUT-77: `/`, `/privacy`, `/download`). `index.html`'s `متابعة` stays as the no-JS default.
Tests: `src/hooks/__tests__/useDocumentTitle.test.ts`.

### useMetaDescription
**Location**: `src/hooks/useMetaDescription.ts`
**Purpose**: Keeps `<meta name="description">` in step with a translated string, so the website's description follows the language (MUT-1050: `landing.meta.description`). `index.html` carries the Arabic default for crawlers that run no script.
Tests: `src/hooks/__tests__/useMetaDescription.test.ts`.

### useHeroCta
**Location**: `src/pages/landing/useHeroCta.ts`
**Purpose**: The landing page's one device-matched button (L4): `{ href, Icon, label, hint, shortLabel, alternative }`. Each `shortLabel` must be part of its `label`, because the bar's button uses the label as its accessible name (WCAG 2.5.3, tested). It is shared by `HeroSection` and `LandingHeader`, so both always go to the same place. Both read the release through `useLatestRelease`, which shares one GitHub call.
Tests: `LandingHeader.test.tsx`, `HeroSection.test.tsx`.

### detectDevice / currentDevice
**Location**: `src/lib/platform.ts`
**Purpose**: Pure `detectDevice({ userAgent, platform, maxTouchPoints })` → `'mac' | 'windows' | 'ios' | 'android' | 'linux' | 'unknown'`, telling an iPad from a Mac and Android from Linux; `currentDevice()` reads `navigator`. Used by the landing hero and `DownloadPage` (`MacDownloadBanner` used it until TD-143 deleted it; MUT-79 which removed the substring checks `isMacOS`/`isWindows`/`isLinux`, TD-049). Cannot tell Intel from Apple Silicon.

### UpdateBanner (frame bar)
**Location**: `src/components/ui/UpdateBanner.tsx`
**Purpose**: The app's bottom bar, rendered after the page inside `<main>`. It is in flow (`margin-top: auto`), not fixed, so it never covers content (MUT-79). Desktop only (`role="status"`). Settings' own update card is `.settings-update-card`, not `.update-banner`. The Mac download bar that sat beside it was deleted with the retired desktop (TD-143, 2026-10-15); a stale `localStorage.hideDownloadBanner` is harmless.

Tests: `src/components/__tests__/UpdateBanner.test.tsx`.

### THEME_MODES / nextThemeMode
**Location**: `src/lib/theme/modes.ts` (exported from `lib/theme`)
**Purpose**: The one ordered list of appearance modes (`light`, `dark`, `system`), rendered by Settings and cycled by `ThemeToggle` (MUT-79).

### removeRetiredStorageKeys
**Location**: `src/lib/retiredStorage.ts`, called once in `main.tsx`
**Purpose**: Deletes localStorage keys whose feature is gone (`mutaba3a_fx_banner_state`, MUT-79). Add a key here when you delete a feature that stored one.

### useMenuButton
**Location**: `src/hooks/useMenuButton.ts`
**Purpose**: A button that opens a menu of actions with WAI-ARIA menu-button keyboard behaviour (MUT-15).

```tsx
const menu = useMenuButton();
<button {...menu.buttonProps} type="button">Add</button>
{menu.isOpen && (
  <div {...menu.menuProps}>
    <button role="menuitem" tabIndex={-1} onClick={() => { menu.close(); run(); }}>Income</button>
  </div>
)}
```

Opening (click, ArrowDown, ArrowUp) focuses the first/last `[role="menuitem"]`; arrows wrap; Home/End jump; Escape closes and refocuses the button; Tab and a mousedown outside close. Used by `SidebarNav` and `TopBar`. `RowActionsMenu` still has its own listeners (TD-031). Tests: `hooks/__tests__/useMenuButton.test.tsx`.

**Dialog mode (MUT-79):** `useMenuButton({ kind: 'dialog' })` is for a small non-modal panel of information and controls (`FxRateReadout`). It gives `aria-haspopup="dialog"`, a panel `role="dialog"` with `tabIndex=-1` (the consumer adds `aria-labelledby`), and on open focuses the first enabled control, or the panel itself. There is no arrow movement. Tab closes only when it leaves past the last control (Shift+Tab: past the first). Escape and an outside press work as for a menu. Used by `FxRateReadout`.

---

### PageHeader
**Location**: `src/components/layout/PageHeader.tsx`
**Purpose**: Standardized page header with title and optional actions.

```tsx
<PageHeader
  title={t('transactions.title')}
  subtitle="Manage your income and expenses"
  action={<Button>+ Add</Button>}
/>
```

---

### FeatureNoticeBanner
**Location**: `src/components/layout/FeatureNoticeBanner.tsx`
**Purpose**: One-time, dismissible notice naming the optional areas that were switched on for the user's existing data (v20 upgrade, restore, import, demo; sync-bundle import was deleted with device sync, MUT-73). Mounted once in `AppShell` above the page content; renders nothing when `Settings.featureNotice` is empty; clears the notice on dismiss (MUT-12, ADR-032).

```tsx
<FeatureNoticeBanner />   // no props; reads useFeatureNotice()
```

Tests: `src/components/layout/__tests__/FeatureNoticeBanner.test.tsx`.

---

### AdvancedFeaturesSection
**Location**: `src/pages/settings/AdvancedFeaturesSection.tsx`
**Purpose**: Settings › Advanced features — one `Switch` per `FEATURE_KEYS` entry, labels and descriptions from `settings.features.items.*`. Reads `useFeatureFlags()`, writes `useSetFeatureEnabled()`; never touches the settings row. A small grid-of-squares icon sits beside the title (MUT-139 visual pass) — it signals "this reshapes your nav," not a warning colour, since the toggle isn't destructive.

```tsx
<AdvancedFeaturesSection />   // rendered by SettingsPage between General and AboutSection (titled "Features" since MUT-88)
```

Tests: `src/pages/settings/__tests__/AdvancedFeaturesSection.test.tsx`.

---

### AboutSection
**Location**: `src/pages/settings/AboutSection.tsx`
**Purpose**: Settings › About — merges the former About/Updates/Desktop App sections under one heading (MUT-139: these three had no standalone test, so merging was low-risk; `SettingsPage.a11y.test.tsx` requires zero h3 subheadings, so the merged content is flat `.settings-row` entries, not nested subsections). Owns `useCheckForUpdates()`, app version display (shown once, in the update-status row — not duplicated in the About blurb), support links, a "What's new" row that reopens the running version's notes when `release-notes.json` has any (MUT-24), and the mac/Windows download links. Uses `.settings-section-quiet` (MUT-139 visual pass): no card chrome, smaller title — the least load-bearing content on the page gets the least visual weight.

```tsx
<AboutSection />   // rendered by SettingsPage between AdvancedFeaturesSection and YourDataSection
```

Tests: `src/pages/settings/__tests__/AboutSection.test.tsx`.

---

### YourDataSection
**Location**: `src/pages/settings/YourDataSection.tsx`
**Purpose**: Settings › Your data (MUT-88, ADR-072), the one home for every data action, in this order:
- **Back up**: `useBackUp` → `backUpNow` (`src/utils/backupDownload.ts`); the row shows "Last backed up: <date>" from `settings.lastBackupAt`.
- **Restore**: one picker; `classifyDataFile` routes a full backup to `RestoreBackupModal`, and a business export or CSV to `/settings/import` via `setPendingImport`.
- **Export a business**: `ExportDataModal`.
- **Export receipts**: ZIP.
- **Check data**: `getRepositories().base.dataset.integrityCheck()` (MUT-47 seam); the result is kept as numbers and worded at render, so it follows a language switch.

It replaced `DataToolsSection` and the inline Data block (two exports, two restores). Delete all data is *not* here: `SettingsPage` renders it alone below every card (`.settings-danger-zone`). Reaches storage only through `getRepositories()`, per the MUT-47 seam — never a direct `db/*` import.

```tsx
<YourDataSection />   // last card on SettingsPage, before the Delete zone
```

Tests: `src/pages/settings/__tests__/YourDataSection.test.tsx` (every DataToolsSection case, ported).

---

### RestoreBackupModal
**Location**: `src/components/modals/RestoreBackupModal.tsx`
**Purpose**: Asks before a full backup replaces everything on the device (MUT-88). Names the backup by date (`formatDate` + `getLocale`) and record count (`useTp('settings.restore.records')`, all six Arabic forms). Replace calls `getRepositories().base.dataset.restoreBackup(backupJson)` (MUT-47 seam). A failure shows inline (`role="alert"`, `settings.data.importFailed`) and the dialog stays open. The caller owns the toast and the reload (`onRestored`). Reuses the `DeleteAllDataModal.css` shell.

```tsx
<RestoreBackupModal backupJson={text} summary={kind} onClose={…} onRestored={(r) => { toast; reload(); }} />
```

Tests: `src/components/modals/__tests__/RestoreBackupModal.test.tsx`.

---

### WhatsNewModal / WhatsNewController
**Location**: `src/components/modals/WhatsNewModal.tsx` (+ `.css`); state in `src/lib/whatsNew/` (MUT-24, ADR-151)
**Purpose**: "What's new". `WhatsNewController` (mounted in AppShell) opens it once per start when `pendingNotes(RELEASE_NOTES, APP_VERSION)` is non-empty, and waits while there is no business yet or the sample is being set up. `WhatsNewModal` renders the store's entries newest first: a "Version <bdi dir=ltr>x.y.z</bdi>" heading and the lines in the active language. Got it, Escape or the backdrop call `markWhatsNewSeen(current)`. It uses the `DeleteAllDataModal.css` shell.
- **To reopen it:** call `useWhatsNewStore().openWhatsNew([latestNotesUpTo(RELEASE_NOTES, APP_VERSION)])`, as Settings › About does.
- **`src/lib/whatsNew` exports:**
  - `compareVersions` (the one semver compare; `useCheckForUpdates` uses it), `notesSince`, `latestNotesUpTo`, `releaseNotesProblems`;
  - `seedSeenVersion`, `pendingNotes`, `markWhatsNewSeen`, `WHATS_NEW_SEEN_KEY`;
  - `useWhatsNewStore` and `RELEASE_NOTES`.

```tsx
<WhatsNewController />   // AppShell, next to WelcomeModal
<WhatsNewModal />
```

Tests: `src/components/modals/__tests__/WhatsNewModal.test.tsx`, `src/lib/whatsNew/__tests__/*`.

---

### composeDictionary / parityProblems (i18n)
**Location**: `src/lib/i18n/translations/compose.ts`; `src/test/i18nParity.ts` (tests only)
**Purpose**: `composeDictionary(PARTS)` joins a language's per-feature JSON files into one typed dictionary and throws when two files define one namespace (MUT-24). `parityProblems(en, ar)` lists every shape, `{var}`, empty-string and plural-form difference between two dictionaries. The app (`translations.test.ts`) and the portal (`hosted/i18n/__tests__/parity.test.ts`) both use it. Arabic `…Singular` strings may drop `{count}`.

Tests: `src/lib/i18n/__tests__/translations.test.ts`.

---

### APP_VERSION
**Location**: `src/lib/appVersion.ts`
**Purpose**: The running version (`__APP_VERSION__`, or "0.0.0" where no build defined it). Use it instead of declaring the global again. Its build-time source is `appVersion(process.env.MUTABA3A_APP_VERSION)` in `vite.config.ts`.

---

### dataFiles (classify + hand-off)
**Location**: `src/lib/dataFiles.ts`
**Purpose**: `classifyDataFile(name, text)` → `fullBackup {timestamp, version, records}` | `businessExport` | `csv` | `unknown`. `isFullBackup` and `hasLegacyRows` are shared with `ImportDataPage`. `setPendingImport(file)` / `takePendingImport()` is a one-slot, read-once hand-off from Restore to `/settings/import`.

Tests: `src/lib/__tests__/dataFiles.test.ts`.

---

### profileDefault (one default business)
**Location**: `src/db/profileDefault.ts`
**Purpose**: `pickDefaultProfileId(profiles, preferId?)` and `enforceSingleDefaultProfile(table, preferId?)` (MUT-88, ADR-072). Every profile writer calls `enforce` inside its own transaction. Use it in any new path that writes `businessProfiles`.

Tests: `src/db/__tests__/profileDefault.test.ts`, `migration-v22.test.ts`, `src/demo/__tests__/seedDefault.test.ts`.

---

### ClientWorkSection
**Location**: `src/components/clients/ClientWorkSection.tsx`
**Purpose**: "What have I worked on for this client?" on the client profile (MUT-3): the client's income entries as one table — date, title with project tag, amount, status with due/overdue line, remaining balance on partial rows — with its own filter row (date range, status, search held as one object) and the row actions (Record payment via `RecordPaymentButton`, Mark paid, Duplicate). No work at all → `EmptyState` with one action, Add income, prefilled with the client; filters that hide every row → "No entries match" + Clear filters. Rows are shaped by `toWorkRow` (`clientProfileRows.ts`) in a `useMemo`.

```tsx
<ClientWorkSection clientId={clientId} />
```

Tests: `src/pages/clients/__tests__/ClientDetailPage.test.tsx` ("Work and billing"), `src/components/clients/__tests__/clientProfileRows.test.ts`.

---

### ClientPaymentsSection
**Location**: `src/components/clients/ClientPaymentsSection.tsx`
**Purpose**: "When did they pay, and for what?" on the client profile (MUT-3, the MUT-4 UI): `usePaymentsByClient(clientId)` unfiltered, newest first — date, amount, the entry it paid for, notes. A `record` row opens `editPaymentRecord` (the payment drawer's edit mode, which also deletes); an `entry` row (money saved on the income entry itself, ADR-033) opens the income drawer and reads "Recorded on the entry". Never totals across currencies.

```tsx
<ClientPaymentsSection clientId={clientId} />
```

Tests: `src/pages/clients/__tests__/ClientDetailPage.test.tsx` ("Payments").

---

### ClientsLayout (Clients split view, MUT-84)
**Location**: `src/pages/clients/ClientsLayout.tsx` (+ `.css`, classes prefixed `clients-split-`); rules in `src/components/clients/clientsSplitView.ts`
**Purpose**: The `/clients` layout route (ADR-050). It renders the one top bar, then always the same two panes: the list (`ClientsPage`) and the profile (`<Outlet />`, `ClientDetailPage`). `data-layout` is set by `splitLayout(hasClient, useIsSplitView())`:
- `list`: no client open;
- `split`: a client open on a wide window; the list is a 360 px column at the start edge;
- `profile`: a client open on a narrow window; the list is hidden but stays mounted.

Only attributes change, so a resize never remounts the profile and a client switch never remounts the list. The profile pane is a focusable region named "Client profile". Escape, or the arrow toward the list (by visual direction), returns focus to the open client's row; the list pane handles ↑/↓ and Enter. A polite status line says "Showing {name}" when the open client changes after load.

**`ClientsPage` props** (the list pane): `openClientId` marks the row (`client-index-row-open`, `aria-current="page"` on its link); `onWalk(id)` (wide windows only) is called by ↑/↓ and by ↓ in the search box; `onEnterProfile()` (split only) is called by Enter on the open row or the arrow toward the profile. With no props it is the plain list.

**`clientsSplitView.ts`**: `splitLayout`, `listKeyAction` / `profileKeyAction` (arrows by visual direction), `adjacentClientId` / `firstClientId` (clients only, muted rows skipped), `keyBelongsToControl` (fields, open menus and pickers keep their keys), `hasModifier`, `clientRowLink(container, id)`, and `clientProfileRemountDeps` (the detail route's `remountDeps`).

**Extend, don't copy**: another list/detail pair that should open side by side reuses the same shape: a layout route, a `BREAKPOINTS` token, one tree with a data attribute, and these key helpers. Move the helpers to a shared place only when a second consumer exists.
**Tests** (written, not yet run; TD-067): `src/pages/clients/__tests__/ClientsLayout.test.tsx` (real memory router), `src/components/clients/__tests__/clientsSplitView.test.ts`, `src/pages/clients/__tests__/ClientsPage.test.tsx`.

---

### BREAKPOINTS / useIsSplitView
**Location**: `src/lib/breakpoints.ts`, `src/hooks/useMediaQuery.ts`
**Purpose**: Named window widths that code and styles both depend on (MUT-84). CSS media queries can't read custom properties, so the number lives in JS. `useIsSplitView()` reads `BREAKPOINTS.clientsSplit` (1280) through `useMediaQuery(minWidthQuery(…))`, and the page sets a data attribute for its stylesheet. Add a width here rather than writing it into a media query and a hook separately. (`useIsCompactTable`'s 768 predates this and is not yet a token.)
**Tests**: `src/hooks/__tests__/useMediaQuery.test.ts`.

---

### SampleDataBar
**Location**: `src/components/ui/SampleDataBar.tsx`
**Purpose**: The visitor sample's one line (MUT-78, ADR-042): "You're looking at sample data. · Start with your own ›", shown while `useSampleSessionStore().status === 'active'`. Leaves through `useLeaveSample()`; asks first (with a CLDR plural count) only when `countSessionAdditions()` finds rows the visitor added. Rendered at the top of `<main>` in `AppShell`, in flow, so it can never cover a drawer.

Tests: `src/components/ui/__tests__/SampleDataBar.test.tsx`.

---

### OnboardingOverlay
**Location**: `src/components/onboarding/OnboardingOverlay.tsx`
**Purpose**: First-run guided flow over `onboardingStore` (client → project → income). While the Projects area is off (MUT-16) an effect completes the project step with no entity, so the flow is client → income; the store's order and completion rule are unchanged. The effect waits for `useFeaturesLoaded()` so a loading settings row is not read as "off". The drawers advance the step by calling `completeStep` on the store directly.

```tsx
<OnboardingOverlay onComplete={() => setShowOnboarding(false)} />
```

Tests: `src/components/onboarding/__tests__/OnboardingOverlay.projects.test.tsx`.

---

## Landing Components (web build only)

### ChapterSection
**Location**: `src/pages/landing/components/ChapterSection.tsx`
**Purpose**: One landing chapter — a big line, a short paragraph and one visual, with `flip` to put the visual first. Renders `<section data-part aria-labelledby>`; the page-structure test reads `data-part`. Since MUT-173 an optional `extra` renders under the paragraph, inside the copy column (the phone chapter's platform lines).

```tsx
<ChapterSection part="chapter-clients" title={t('…title')} body={t('…body')} visual={<ClientProfileMock />} />
<ChapterSection part="phone" … visual={<HostedDevicesMock />} flip extra={<PhoneExtra />} />
```

### AccountantSection, SoonSection, LandingScene, PhoneCapture (2026-11 refresh, ADR-365)
**Location**: `src/pages/landing/components/{AccountantSection,SoonSection,LandingScene,PhoneCapture}.tsx`, `src/pages/landing/captures.ts`
**Purpose**: `AccountantSection` (`data-part="chapter-accountant"`): the owner-side share line as one small card. `SoonSection` (`data-part="soon"`): three dashed cards, each tagged Soon, each with a mini mock. `LandingScene`: a chapter scene by name (`receipts | invoices | cheques | accountantShare | soon`), its `-rtl` drawing in Arabic, imported by name so the website bundle skips the portal's scene set. `PhoneCapture`: a real capture beside a chapter's mock when `LANDING_CAPTURES` has one for the language; renders nothing otherwise. `ChapterSection` takes `art`.
**Mocks** (`components/mocks/`): `ReceiptScanMock`, `InvoiceDocMock` (a mock is one `role="img"` with an accessible name), `BillsMock`, `StatementImportMock`, `ClientStatementMock` (`SoonMocks.tsx`). Data in `sampleData.ts` (balances and VAT derived).
Tests: `LandingPage.test.tsx` › refresh chapters; `@web.landing.refresh-chapters`.

### PhoneSection
**Location**: `src/pages/landing/components/PhoneSection.tsx`
**Purpose**: The chapter after Get it (`data-part="phone"`, MUT-173): "Log it on your phone. Follow it in your portal." with "One account for both." as its line (2026-11: no link into Get it any more), `HostedDevicesMock` as the picture, and under the line a `<ul aria-label="Phone apps">` with one line per platform read from `MOBILE_APP_LINKS` (never hardcoded) through `storeLinkUrl` (download-config.ts: available **and** a real `https:` URL, else null): a store link (`.landing-phone-store`, a 44 px pill, new tab, `noopener noreferrer`); `available` with no `url` → the name beside "with your hosted account" as plain text; not `available` → "{platform} coming soon". Only a real store link looks like a control (D9). Names and the coming-soon phrase are `landing.hostedOffer.platform.*`, so `/` and `/hosted` agree; the rest is `landing.phone.*`. Unlike `/hosted` (9A), the landing may link a store: the sentence above has said the app needs a hosted account.
Tests: `LandingPage.test.tsx` › phone and portal; `@web.landing.phone`.

### MalafatSection
**Location**: `src/pages/landing/components/MalafatSection.tsx`
**Purpose**: The band after the phone chapter (`data-part="malafat"`, MUT-174): for law firms and accounting offices on Malafat, in the privacy band's look (`.landing-privacy-band/-title/-body` reused inline, as `/hosted`'s band does; a third user, so a shared `Band` component is the cleanup if a fourth appears). One `.landing-band-link` to `malafatUrl({ locale: language, medium: 'landing', content: 'landing-section' })`, new tab. Copy never claims anything automatic, a sync, reports or MUT-25's spike (tested). Read the locale from `useLanguage().language`, never `getLocale()` (that returns `en-US`).
Tests: `LandingPage.test.tsx` › Malafat; `@web.landing.malafat`.

### malafatUrl (`src/content/malafatLinks.ts`)
**Purpose**: The one builder for every link from Mutaba3a to Malafat: `MalafatMedium`/`MalafatContent` are MUT-189's CTA contract plus the landing's `landing`/`landing-section`; `contact: true` gives `/<locale>/contact?topic=mutaba3a&…` for the in-app moments (MUT-190/191), otherwise `/<locale>?…`. Query order fixed. Any surface that renders it needs `https://malafat.app` in `scripts/bundle-origins.json` for its build (`local` since MUT-174).
Tests: `src/content/__tests__/malafatLinks.test.ts`.

### Landing mock-ups (`ClientProfileMock`, `RecordPaymentMock`, `ProfileSwitcherMock`, `HostedDevicesMock`)
**Location**: `src/pages/landing/components/mocks/`
**Purpose**: Static HTML pictures of the product for the landing page. Data comes from `src/pages/landing/sampleData.ts` (fixed dates, i18n-keyed names, never the visitor's database); labels are the app's own i18n keys; money and dates format through `useMockFormat` (`formatAmount` / `formatDateShort` in the active locale). Keep them in step with the real screens when those change. `HostedDevicesMock` is shared by `/hosted`'s hero and the phone chapter on `/` (MUT-173): its base `.hosted-devices*` rules sit at the **end of `LandingPage.css`** (a width on the root, frames at `(0,2,0)`, so they out-rank `.landing-mock` wherever they are); `/hosted`'s phone-only rule at ≤640 px stays in `HostedOfferPage.css`, while the landing chapter stacks laptop, phone and caption.

### ClientsListMock + CountUpAmount (hero)
**Location**: `src/pages/landing/components/mocks/ClientsListMock.tsx`, `CountUpAmount.tsx`
**Purpose**: The hero's picture of the Clients list (brief L5/L6). Totals come from `sampleOwedTotals(SAMPLE_CLIENTS)` so they always equal the rows. `CountUpAmount` counts an amount up once via `useCountUp` (skipped under reduced motion), lays the final value out invisibly so the width never changes, and gives screen readers the final value only.

### heroCta (`chooseHeroCta`, `secondaryHeroLink`)
**Location**: `src/pages/landing/heroCta.ts`
**Purpose**: Pure rule for the hero's one filled button: mac → Mac download, windows → Windows download only when the release has it, anything else → web app; the text link is the browser for a download and the desktop apps for the web app.

### GetItSection / PrivacyBand / PlatformIcons
**Location**: `src/pages/landing/components/`
**Purpose**: `GetItSection` (hosted-only since the landing rewrite; redesigned 2026-10-25, `.claude/designs/landing-get-it-redesign.md`) is one centred 720px column: the primary action first (signup closed → the request card `data-part="get-it-request"`; open → the Create an account ink tile `.landing-get-it-option--primary` and the note, then the card), then the ways in for existing users as horizontal tiles (`OptionTile`: icon, label, `ChevronIcon` mirrored under `:dir(rtl)`, `a.landing-get-it-option`, brand press scale). DOM order is the visual order. `PrivacyBand` says privacy once; `PlatformIcons` holds the Apple/Windows/browser glyphs, `IosIcon` (an outlined phone), `AndroidIcon` (the robot head, with Google's CC BY 3.0 attribution in its docblock) and `ChevronIcon`. Store links live in `src/content/download-config.ts` (`MOBILE_APP_LINKS`).

### PrivacyPolicyPage
**Location**: `src/pages/landing/PrivacyPolicyPage.tsx` + `PrivacyPolicyPage.css`
**Purpose**: The full privacy policy at `/privacy`, covering the local-only Mac, Windows and browser apps and the account-based iPhone/Android apps (hosted API on Google Cloud), each described separately. Reuses `LandingHeader`/`LandingFooter` and `LandingPage.css`'s container/section tokens; copy is `landing.privacyPolicy.*` in `en.json`/`ar.json`. Routed client-side only (`src/main.tsx`, same pattern as `/download`) — no server/router change.

Tests: `src/pages/landing/__tests__/`.

### HostedOfferPage (`/hosted`) — RETIRED (hosted-only landing; `/hosted` redirects to `/#get-it`)
**Location**: `src/pages/landing/HostedOfferPage.tsx` + `HostedOfferPage.css`
**Purpose**: The case for a hosted account and the request form (MUT-186). Landing chrome only, mounted in `src/main.tsx` at `HOSTED_OFFER_URL`. Sections (`data-part`): `hero` (copy + `HostedDevicesMock`), `compare` (a real `<table>`, Hosted column tinted, rows stacked on phones), `band` (reuses `.landing-privacy-band`), `request` (`HostedRequestForm`). Adds `.landing-section-headline--start` for start-aligned section headings. Never links an app store (9A).

### HostedRequestForm
**Location**: `src/pages/landing/components/HostedRequestForm.tsx`
**Purpose**: The hosted-account request form: `idle → sending → success | error`, posting through `submitHostedRequest`. Uses `Input`/`Select`/`Textarea` (44px on the landing, two a row from 640px via `.hosted-form`'s grid); its styles live in `LandingPage.css` since `HostedOfferPage.css` was retired, and its send button is the landing's ink button (`.hosted-submit`, no Button.css); device choices are 44px pill labels around native checkboxes; the honeypot sits in an `aria-hidden` box. On success it shows the visitor's own name and email (FSI-isolated) with "edit and send again". Props: `titleId` (the heading that names the form).

### hostedRequest.ts (Netlify Forms contract)
**Location**: `src/pages/landing/hostedRequest.ts`
**Purpose**: The one definition of the request form for both the page and the build: `HOSTED_REQUEST_FORM_NAME`, `HOSTED_REQUEST_FIELDS`, `HONEYPOT_FIELD`, `NETLIFY_FORMS_PATH`, `SUBMIT_TIMEOUT_MS`, `PROFESSIONS`, `DEVICES`, plus pure `validateHostedRequest`, `encodeHostedRequest` and `submitHostedRequest(values, fetchImpl?)` (never throws; `'ok' | 'error'`). No React or DOM imports: `vite.config.ts` loads it to emit `__forms.html`.

### marketingPath
**Location**: `src/pages/landing/marketingPath.ts`
**Purpose**: `marketingPath(pathname)` drops one trailing slash (not from `/`). `src/main.tsx` matches the marketing pages against it, so `/hosted/` opens `/hosted`.

### LandingProviders
**Location**: `src/pages/landing/LandingProviders.tsx`
**Purpose**: The one wrapper `src/main.tsx` gives the web build's marketing routes (`/`, `/download`, `/privacy`, `/hosted`): `ThemeProvider` + `LanguageProvider`, nothing of the app's (no React Query, router or database). Tests render those pages through it, so a component that needs app context fails in Vitest as it does in production. Since MUT-202 it opens them in Arabic (`LANDING_DEFAULT_LANGUAGE`, which since MUT-209 is the shared `DEFAULT_LANGUAGE` from `lib/i18n/core` that the app and the portal use too, passed as `LanguageProvider`'s `defaultLanguage`) unless a person chose a language (marked by `mutaba3a-language-chosen`); the default is never stored, and a language the app stored by detection doesn't count (ADR-077). Tests that need English call `chooseLanguage('en')` (`src/test/language.ts`) first.

```tsx
render(<LandingProviders><DownloadPage /></LandingProviders>);
```

### DownloadPage
**Location**: `src/pages/download/DownloadPage.tsx` + `DownloadPage.css`
**Purpose**: `/download` (web build only): one card per desktop platform, the visitor's first, each gated on `useLatestRelease()`. Wears the landing chrome like `PrivacyPolicyPage` (`LandingHeader homeHref="/"` with no device button, `LandingFooter`, `.landing-page`/`.landing-container`), never the app's `TopBar`, which needs React Query and the router.

Tests: `src/pages/download/__tests__/`, `qa/specs/web/landing.spec.ts` `@web.landing.download`.

---

## Drawer Components

### Base Drawer Pattern
Every drawer renders `Drawer` (`src/components/drawers/Drawer.tsx`; the portal's is `src/hosted/components/Drawer.tsx`, which takes `closeLabel`) and is mounted by its owner while its store says open. It is a `role="dialog"` `aria-modal`, named by its title through `aria-labelledby` (a `useId()` id, so two open drawers never collide), and its close button is `common.close` (TD-009). Tests: `drawers/__tests__/Drawer.test.tsx`, `hosted/components/__tests__/Drawer.test.tsx`.

```tsx
interface DrawerProps {
  title: string;          // names the dialog (aria-labelledby)
  onClose: () => void;    // Escape, ✕ and the overlay call it at once
  children: ReactNode;
  footer?: ReactNode;
}

// AppShell
{incomeDrawer.isOpen && <IncomeDrawer />}
// IncomeDrawer
<Drawer title={t('transactions.newIncome')} onClose={closeIncomeDrawer} footer={…}>…</Drawer>
```

Unmount it whenever you like: the exit animation plays after it has gone (ADR-044).

### DrawerFrame (MUT-80, ADR-044)
**Location**: `src/components/ui/drawer/` — `DrawerFrame.tsx` (shell), `useDrawerMotion.ts` (enter, drag, release, interrupt, exit), `useDrawerFocus.ts` (trap and return), `drawerGesture.ts` (pure rules: `classifyDrag`, `closingDelta`, `displayOffset`, `releaseTarget`, `overlayOpacity`, `exitDistance`, `isNoDragTarget`), `drawerMotion.ts` (`DRAWER_SPRING`, `paintDrawer`, `springTo`, `fadeTo`, `playSnapshotExit`), `exitSnapshot.ts` (`captureExitSnapshot`).
**Purpose**: the one slide-over shell for both builds. Both `Drawer`s wrap it; the local one passes `t('common.close')`, the portal its own label.
**Behaviour**: springs in from its edge (response 0.3, damping 1.0). It follows a horizontal drag 1:1, rubber-banding past open. A release past half the width, after projecting momentum, dismisses. A press catches any live motion where it is. Every other close leaves as an inert snapshot along the same edge. In RTL the edge is mirrored. Reduced motion gives 150ms cross-fades.
**Opt-out**: put `data-drawer-no-drag` on a region that needs horizontal pointer gestures of its own. Form fields, editable content and horizontally scrolling regions are already excluded.
**Snapshots carry no ids** (MUT-82): `exitSnapshot` strips every `id` from the clone, so a drawer opened while another is still playing out never resolves an id (the payment drawer's `form=` button, a label) to the clone.
**Width** (MUT-357): `--drawer-width` (480px), capped at the viewport (`max-width: 100%` on `.drawer`), so on a phone it fills the screen in either direction. Motion measures the rendered `offsetWidth`, never the variable.
**Tests**: `src/components/ui/drawer/__tests__/` (`DrawerFrame`, `drawerGesture`, `exitSnapshot`); `qa/specs/web/drawer-motion.spec.ts`; `src/styles/__tests__/drawerFit.test.ts` and `@portal.direction.drawer-phone-*` (width).

### Motion physics and focusables (MUT-80)
- `src/lib/motion/physics.ts`: `springFromResponse(response, dampingRatio)`, `projectMomentum(velocity, rate = 0.998)`, `rubberband` / `rubberbandInverse`, `velocityFromSamples(samples, windowMs = 100)`. Reuse these for anything draggable or flickable.
- `src/lib/motion/presets.ts` (MUT-82): `UI_SPRING` (response 0.3, damping 1) and `REDUCED_MOTION_FADE_SECONDS` (0.15), shared by drawers (`drawerMotion.ts` re-exports them as `DRAWER_SPRING` and `REDUCED_MOTION_FADE_SECONDS`) and list rows.
- `src/lib/motion/rowExit.ts` (MUT-82): `captureRowExit(row, container)` → `{ play({ reducedMotion }) }`, or `null` without layout. Call it from a layout-effect cleanup while the row is still in the document, then `play` after the commit. An inert, hidden copy of the row (its ancestors copied shallowly so cells keep their styles, cells pinned to measured widths, ids stripped) is laid over the container and slides toward the inline end while fading; the rows after it glide up into the gap; reduced motion fades the copy and moves nothing. The container must be `position: relative` and should clip. Tests: `src/lib/motion/__tests__/rowExit.test.ts`.
- `src/lib/dom/focusable.ts`: `FOCUSABLE_SELECTOR`, `focusablesWithin(root)` (skips disabled, `tabindex="-1"`, `[hidden]`, and, where supported, invisible elements). Used by `useMenuButton`'s dialog mode and the drawer trap.

---

### TransactionDrawer
**Location**: `src/components/drawers/TransactionDrawer.tsx`
**Purpose**: Create/edit transactions (income/expense).

```tsx
// Via URL
navigate({ search: { tx: transactionId } });        // Edit
navigate({ search: { newTx: 'income' } });          // Create

// Via controller
<TransactionDrawerController />
```

**Features**:
- Form validation (Zod)
- Client/Project typeahead
- Currency selection
- Due date for unpaid income
- Linked document reference

> Registry drift: income is created and edited through **IncomeDrawer** (below), opened from `useDrawerStore().openIncomeDrawer`. This TransactionDrawer entry describes the legacy URL-driven design.

---

### IncomeDrawer
**Location**: `src/components/drawers/IncomeDrawer.tsx`. Mounted in `AppShell` while `incomeDrawer.isOpen`.
**Purpose**: create and edit income. The entry is the work record (MUT-5).

```tsx
openIncomeDrawer({ mode: 'create', defaultClientId, defaultProfileId, defaultStatus });
openIncomeDrawer({ mode: 'edit', transactionId });
openIncomeDrawer({ mode: 'create', duplicateFromId });
```

**Layout**:
- **Fast path:** title ("What did you do?", focused on create), amount (`.input-with-prefix`, text + decimal keypad, LTR in Arabic) and client (`ClientTypeahead`).
- **More details:** a `.form-disclosure` toggle whose summary line names the defaults. It holds the status switch, due date, currency (USD/ILS/EUR), date, project (only while Projects is on), notes and the profile. The profile moves up front when it can't be resolved.

**Rules**: they live in `src/lib/incomeEntry.ts` and are unit-tested.
- `buildIncomeCreate`, `buildIncomeUpdate` (ADR-039: payment fields are absent unless the status changes; never written for record-backed entries)
- `shouldExpandDetails`
- `isBelowRecordedTotal`
- `resolveDefaultCurrency` (profile → settings → USD)

**Validation**: Zod messages are i18n keys (`validation.amountRequired/amountInvalid/amountPositive/amountBelowRecorded/clientNotPicked/profileRequired/dateRequired`).

**Behaviour**:
- **Lock notice:** a locked entry (MUT-13) shows the notice, and Save is disabled.
- **Queued save:** a save asked for while a new client is still being created is held until the client exists.

**Tests**:
- `src/components/__tests__/IncomeDrawer.test.tsx`
- `src/components/drawers/__tests__/IncomeDrawer.locked.test.tsx`
- `qa/specs/web/income.spec.ts`

---

### PartialPaymentDrawer ("Record payment")
**Location**: `src/components/drawers/PartialPaymentDrawer.tsx` + `PartialPaymentDrawer.css`. It is mounted in `AppShell` while `partialPaymentDrawer.isOpen`.
**Purpose**: record a payment against an income entry, or edit a recorded one. It is the only UI that writes a `PaymentRecord` (ADR-038). Its layout follows P1 (MUT-86, ADR-047): it leads with what's left.

```tsx
openPartialPaymentDrawer({ transactionId });                    // create: remaining amount + today prefilled
openPartialPaymentDrawer({ transactionId, onRecorded });        // also hear the PaymentRecord a save created (MUT-82)
editPaymentRecord({ transactionId, paymentRecordId });          // edit one recorded payment
openPartialPaymentDrawer({ transactionId, intent: 'editPayment' }); // edit a payment: the only one, or pick (MUT-169)
// Row affordance: <RecordPaymentButton transaction={tx} onRecordPayment={() => openPartialPaymentDrawer({ transactionId: tx.id })} />
```

**Layout** (classes prefixed `pay-drawer-`; `index.css` already has global `.payment-row` and `.payment-amount`):
- **Title:** "Record Payment · {amount} left" (`titleLeft`, the amount in bidi isolates). In edit mode it is "Edit Payment".
- **Amount:** one large `.input-with-prefix` field, LTR in Arabic. Its label is visually hidden. It is prefilled with `minorToAmountInput` ("3550", "887.50") and selected on open.
- **Live line** (`aria-live="polite"`, describes the input): "Paid in full", "{amount} still owed", or the overpayment message. Other amount errors show only after Record is pressed.
- **Date:** a "Payment date · Today ›" row that opens the date field in its place. **Notes:** "+ Add note", which opens a focused field. Edit mode opens Notes when the record has one.
- **Footer:** Cancel plus Record Payment (create) or Update Payment (edit). With nothing left to record, the footer is Close and there is no form.
- **Payment history:** below the form, only when the entry has records. Each row has edit and delete.

**Rules** (pure, in `src/lib/paymentEntry.ts`, unit-tested):
- `describePaymentAmount(raw, currency, allowedMinor)`. Allowed is the remaining balance, plus the record's own amount when editing.
- `minorToAmountInput(minor)`
- Dates go through `isFuturePaymentDate` (`lib/dates.ts`), the same helper the repository uses.

**Behaviour**: Record closes the drawer. Update returns to the entry's create view. An edit waits for its record to load before showing the form.

**Edit intent** (MUT-169; opened by the /income row menu and the income drawer's "Edit Payment"): the drawer never offers to record a payment. With one record, it opens on that record's edit, with the date open and focused (`PaymentForm` `focusDate`). With several, the history alone is the picker. With none, it shows "No payments recorded yet". A failed records read shows `drawer.income.paymentsLoadFailed` with Try again. Update or Cancel closes the drawer (one record) or brings the list back (several), all through one `leaveEdit()`. The edit prefill and the history dates use the payment's local day (`paymentLocalDay`, `formatPaymentDate`).

**Props**: `transactionId`, `onClose`, and `onRecorded?: (record: PaymentRecord) => void` (MUT-82, ADR-055). `onRecorded` hears the record a save created, just before the drawer closes; an update or a delete is never reported. The store carries it in `partialPaymentDrawer.onRecorded` and `AppShell` passes it on. Editing a record of the same entry, and returning to the entry, keep it.

**Tests**:
- `src/components/drawers/__tests__/PartialPaymentDrawer.test.tsx`
- `src/lib/__tests__/paymentEntry.test.ts`
- `src/lib/i18n/__tests__/paymentDrawerKeys.test.ts`
- `qa/specs/web/record-payment.spec.ts`

---

### Typeaheads (`EntityTypeahead`, `ClientTypeahead`, `ProjectTypeahead`, `VendorTypeahead`)
**Location**: `src/components/ui/`. The hosted `ClientPicker`/`ProjectPicker` also wrap `EntityTypeahead`.

**Keyboard contract (MUT-5, tightened by the pre-landing review)**:
- **Typing** highlights the first option whose label starts with the text, else the create option, else the only option of a select-only list. A substring match is never highlighted, so a new "Ann" is never filed under "Joanna".
- **Enter:**
  - picks the highlighted option;
  - is held while an async `onSelect` is still saving (`aria-busy`), then submits the form once the pick is saved (unless the user typed in between); is held while typed text is unpicked (the list reopens on the auto highlight);
  - reaches the surrounding form when the field is empty or shows a picked/prefilled value.
- **Other keys:** ArrowDown on a closed list opens it. Tab closes the list without picking. Escape on an open list closes only the list (`stopPropagation`).
- **ARIA:** `aria-expanded` follows what is visible. `aria-controls` and `aria-activedescendant` point at the listbox and highlighted option.
- **Props:** `onSelect` may return a promise; resolving it to `false` marks the pick failed (the held Enter is dropped, the text is unpicked again). `autoHighlight(options, typed)` overrides which option typing highlights; the default is `defaultAutoHighlight` (`typeaheadHighlight.ts`). The optional `onBlur` is called before the list closes.
- **`ProjectTypeahead`:** a failed create empties the box and resolves `false` (no form guards unpicked project text, so a name left in the box would look picked). An empty box never shows a highlight.
- **`VendorTypeahead`:** highlights the vendor matched at 95%+ by name or alias (the one that suppresses "create") ahead of a prefix match; a failed create keeps the raw text as the vendor, as before.

**`ClientTypeahead` extras**:
- Leaving the box with a client's exact name (any case) picks that client.
- `onPendingTextChange(text)` reports text that isn't a picked client ('' when there is none). A client picked from "create" counts as picked at once.
- `onCreatingChange(creating)` brackets the creation of a new client.
- A failed create keeps the typed name in the box, unpicked, so a form refuses to save without it, even when a client was picked before; it resolves `false`.

**Tests**: `src/components/ui/__tests__/{EntityTypeahead,ClientTypeahead,ProjectTypeahead,VendorTypeahead}.test.tsx`.

---

### ClientDrawer
**Location**: `src/components/drawers/ClientDrawer.tsx`
**Purpose**: Create/edit clients.

```tsx
navigate({ search: { client: clientId } });         // Edit
navigate({ search: { newClient: true } });          // Create
```

---

### ProjectDrawer
**Location**: `src/components/drawers/ProjectDrawer.tsx`
**Purpose**: Create/edit projects.

```tsx
navigate({ search: { project: projectId } });       // Edit
navigate({ search: { newProject: true, clientId } }); // Create
```

---

### ExpenseDrawer
**Location**: `src/components/drawers/ExpenseDrawer.tsx`
**Purpose**: Create/edit expenses (profile-scoped).

**Features**:
- Vendor typeahead with normalization
- Category selection
- Receipt attachment
- Recurring rule linking

---

### ConversionDrawer (MUT-141)
**Location**: `src/components/drawers/ConversionDrawer.tsx`. Mounted in `AppShell` while `conversionDrawer.isOpen` (`src/lib/stores.ts`). Opened via `useDrawerStore().openConversionDrawer`.

**Purpose**: Log a currency-conversion event — money moved from one currency to another, excluded from P&L by construction (ADR-067). Writes `kind: 'conversion'` to `db.transactions`, with `currency`/`amountMinor` as the source leg and `toCurrency`/`toAmountMinor` as the destination leg.

```tsx
openConversionDrawer({ mode: 'create', defaultProfileId: profileId });
openConversionDrawer({ mode: 'edit', transactionId });
```

**Features**:
- Two independent amount/currency fields (`conversionFormSchema.ts`), each validated against its own currency's decimal precision (MUT-140's `parseAmountInput`/`CURRENCY_EXPONENT`), not a single shared pair — the one new form shape in the drawers directory.
- Same-currency conversion rejected (`fromCurrency !== toCurrency`).
- Read-only implied exchange rate, recalculated live from the two amounts, never persisted as a separate field.
- Always writes `status: 'paid'` — a conversion has no due/unpaid concept, so `TxStatus` was not widened for this feature.
- No category, client, or project field (out of this ticket's scope).

**Reuse**: data access goes through `useConversionQueries.ts` (below), not a new repository method — `transactionRepo.list`/`create`/`update`/`softDelete` were already generic enough.

**Tests**: `src/components/__tests__/ConversionDrawer.test.tsx`, `src/components/drawers/__tests__/conversionFormSchema.test.ts`.

---

### LegacyExpenseEditDrawer
**Location**: `src/components/drawers/LegacyExpenseEditDrawer.tsx`
**Purpose**: Edits a pre-existing `kind:'expense'` row in `db.transactions` (MUT-138, ADR-069) — not a real `db.expenses` record. Real expenses have lived in `db.expenses` since MUT-14; this covers demo seed data and anything imported before MUT-138's import-path fix. Deliberately separate from `ExpenseDrawer` (wrong table, wrong category namespace) and from `IncomeDrawer` (hardcodes `kind: 'income'` on save). Not a general-purpose component to reuse — the population it edits only shrinks, never grows.

**Features**:
- Amount/currency/date/title/notes via the shared `ExpenseFormFields` (relaxes `categoryId` to allow empty; currency widened to USD/ILS/EUR/JOD with the same amount/currency `superRefine` ExpenseDrawer's own schema uses)
- Client/project `<Select>` pickers (plain, not typeaheads — this is an edit-only surface for a capped population)
- Category picker against the legacy global `db.categories` (`kind: 'expense'`), via `useCategories('expense')`
- Delete (soft delete via `useDeleteTransaction`)

```tsx
useDrawerStore.getState().openLegacyExpenseDrawer({ transactionId: id });
{legacyExpenseDrawer.isOpen && <LegacyExpenseEditDrawer />}
```

Tests: `src/components/drawers/__tests__/LegacyExpenseEditDrawer.test.tsx`.

---

### RecurringMarkPaidDrawer
**Location**: `src/components/drawers/RecurringMarkPaidDrawer.tsx` (+ `.css`)
**Purpose**: The small drawer behind an Expenses Needs attention row (MUT-87, ADR-052). It lists one recurring rule's missed payments, oldest first, all checked, each with its month, its expected date and an amount field prefilled with the rule's amount (`input-with-prefix`, so it stays LTR in Arabic). **Mark N paid** writes one expense per checked payment, dated on its own expected date, in one all-or-nothing write (`useConfirmRecurringPayments`); an amount is sent only when edited. Each payment has its own **Skip** (asks first) and **Snooze**. Snoozing is the drawer's second view: a date (default a week out, must be after today) and quick picks named by `Intl.RelativeTimeFormat`. Opened with `initialView="snooze"` (the row's ⋯ › Snooze all) it snoozes every payment and Cancel closes; from a payment it snoozes that one and Back returns to the list, which keeps its checks and edited amounts. Uses the shared `Drawer` as is: one `<Drawer>` for both views, so switching views doesn't replay the open animation.

```tsx
// Page state: { ruleId, view } | null; the group is looked up live, so a skipped payment drops out
{drawerGroup && (
  <RecurringMarkPaidDrawer key={`${ruleId}:${view}`} group={drawerGroup} initialView={view} onClose={close} />
)}
```

Calls the batch hooks itself (`useConfirmRecurringPayments`, `useSkipRecurringOccurrences`, `useSnoozeRecurringOccurrences`). Closes itself when nothing would be left (all marked, the last skipped, all snoozed).
Tests: `src/components/drawers/__tests__/RecurringMarkPaidDrawer.test.tsx`.

---

### BusinessProfileDrawer
**Location**: `src/components/drawers/BusinessProfileDrawer.tsx`
**Purpose**: Create and edit business profiles. Since MUT-145 this is the only profile editor: Settings opens it in edit mode, and `ProfileDetailPage` is gone.

**Features** (ADR-067, IA review):
- Identity: logo upload (base64), name (Arabic, required), English name, colour
- Money: default currency for new income entries
- Contact (optional): email (validated when given), phone
- Make default toggle; labels wired to inputs (`useId`); `noValidate` so zod owns the messages

**Tests**: `src/components/__tests__/BusinessProfileDrawer.test.tsx`

---

### OrphanedRecordsDrawer
**Location**: `src/components/drawers/OrphanedRecordsDrawer.tsx`
**Purpose**: Lists every record without a business profile (the ones `OrphanedRecordsBanner` counts) grouped Clients / Projects / Income / Expenses, and assigns them. One profile: no pickers, one "Assign all to ‹profile›" action. Several: "Assign all to ‹default›" plus a picker per row and Save. Each row starts on its linked client's profile, then its project's, then the default (`startingProfileId`). A row that fails (TD-035) stays listed with an inline message. Replaced `OrphanedRecordsModal` (deleted 2026-10-11).

```tsx
// Opened from the banner's "Review now"; mounted by AppShell
useDrawerStore.getState().openOrphanedRecordsDrawer();
{orphanedRecordsDrawer.isOpen && <OrphanedRecordsDrawer />}
```

Data: `useOrphanedRecords()` → `findOrphanedRecords()` and `useAssignOrphanedRecords()` (`src/hooks/useOrphanedRecords.ts`); "unassigned" is defined once by `isOrphaned` in `src/db/orphanedRecords.ts`, which `runIntegrityCheck` also uses.

Tests: `src/components/drawers/__tests__/OrphanedRecordsDrawer.test.tsx`, `src/db/__tests__/orphanedRecords.test.ts`.

---

## Form Components

### Input
**Location**: `src/components/ui/Input.tsx`
**Purpose**: Text input with label, error state, and icon support.

```tsx
<Input
  label="Email"
  type="email"
  placeholder="name@example.com"
  error={errors.email?.message}
  icon={<MailIcon />}
  {...register('email')}
/>
```

**Props**:
| Prop | Type | Description |
|------|------|-------------|
| `label?` | string | Input label |
| `error?` | string | Error message |
| `icon?` | ReactNode | Leading icon |
| `...rest` | InputHTMLAttributes | Standard input props |

---

### Select
**Location**: `src/components/ui/Input.tsx` (exported alongside `Input`/`Textarea`)
**Purpose**: Brand-styled native `<select>` wrapper — custom chevron, `--input-*` tokens, 16px body text, error state.

```tsx
<Select label="Currency" {...register('currency')}>
  <option value="USD">US Dollar</option>
  <option value="ILS">Israeli Shekel</option>
</Select>
```

Takes `<option>` children (same as a native select), not an `options` array. Use `invalid` for a style-only error border when the error message is rendered elsewhere (common in `react-hook-form` + `Controller` call sites); use `error` when `Select` should own the message.

**Props**:
| Prop | Type | Description |
|------|------|-------------|
| `label?` | string | Select label |
| `error?` | string | Error message (renders below the select) |
| `invalid?` | boolean | Style-only error border, no message |
| `hint?` | string | Helper text below the select |
| `children` | ReactNode | `<option>` elements |
| `...rest` | SelectHTMLAttributes | Standard select props |

---

### DateField
**Location**: `src/components/ui/DateField.tsx` + `DateField.css`; pure date maths in `src/lib/dateGrid.ts` (UTC, no `Date` timezone drift). MUT-588.
**Purpose**: The portal's one date and month control; no native `<input type="date|month">` is left. A text field (value `YYYY-MM-DD`, or `YYYY-MM` with `mode="month"`) that accepts ISO or day/month/year typing (Latin or Arabic-Indic digits) and shows and edits a day as `dd/MM/yyyy` in every language (`typedDay`, Latin digits; never `YYYY-MM-DD`, MUT-1807), a month as `MM/yyyy` while editing and with its Levantine name otherwise (`getLocale`). Presses in the panel and on the calendar button prevent mousedown so focus stays in the field (Safari and iOS do not focus a pressed button), plus a calendar popover (`role=dialog`, `<table role=grid>`, roving tabindex, arrows/Home/End/PageUp/PageDown, left and right flip in RTL, Esc returns to the field). The Arabic week starts on Saturday, others on Sunday. `min`/`max` disable cells but never block typing (the form's own range error still fires). Touch opens the panel without the keyboard; the panel is capped to the viewport so it fits a 375 px drawer. Behind it a hidden `YYYY-MM-DD` value input owns `name`, the forwarded ref and a real change event (`onChange(event)`; `onValueChange(value)` beside it); `onBlur` fires once when focus leaves the whole widget with that input as target; outside `min`/`max` it sets a translated `setCustomValidity`; Clear shows unless `required`. Props: `value`, `onValueChange`, `onChange`, `mode`, `min`, `max`, plus input attributes. Keeps the `date-input*` class names the QA specs use.

```tsx
<DateField aria-label={t('…')} value={from} onValueChange={setFrom} max={today} clearable />
<DateField mode="month" aria-label={t('…')} value={month} onValueChange={setMonth} max={currentMonth} />
```

**Tests**: `ui/__tests__/DateField.test.tsx`, `lib/__tests__/dateGrid.test.ts`, `ui/__tests__/noNativeDateInputs.test.ts`. ESLint `DATE_LOCALE_SYNTAX` refuses `type="date"`, `"month"` and `"datetime-local"` inputs elsewhere.

---

### DateInput
**Location**: `src/components/ui/DateInput.tsx`. A thin adapter over `DateField` (`value`/`defaultValue`/`onChange(e)` with DateField's real event, `e.target.value` the ISO day, `name`, ref to the value input) so react-hook-form `{...field}` and `<Input type="date">` call sites keep working unchanged. New code that is not form-library shaped uses `DateField`.

```tsx
<DateInput id="hosted-income-date" className="input" max={today} {...field} />
<Input type="date" label={t('hosted.issue.date')} value={day} onChange={…} />   // Input renders a DateInput for type="date"
```

**Tests**: `src/components/ui/__tests__/DateInput.test.tsx`; QA `@portal.direction.date-fields`.

---

### CurrencyInput
**Location**: `src/components/ui/CurrencyInput.tsx`
**Purpose**: Amount input with currency display.

```tsx
<CurrencyInput
  label="Amount"
  currency="USD"
  value={amountMinor}
  onChange={setAmountMinor}
/>
```

**Behavior**: Displays as decimal ($19.99), stores as minor (1999).

---

### Textarea
**Location**: `src/components/ui/Textarea.tsx`
**Purpose**: Multi-line text input.

```tsx
<Textarea
  label="Notes"
  rows={3}
  placeholder="Additional notes..."
  {...register('notes')}
/>
```

---

### Switch
**Location**: `src/components/ui/Switch.tsx` (+ `Switch.css`)
**Purpose**: On/off control. `<button role="switch" aria-checked>`; toggles on click, Space and Enter; `disabled` sets `aria-disabled`; the knob travels in the reading direction (logical properties, mirrored in RTL); focus ring via `--focus-ring`.

```tsx
<span id="lbl">Expenses</span>
<Switch checked={on} onChange={setOn} labelledBy="lbl" />
<Switch checked={on} onChange={setOn} ariaLabel="Dark mode" disabled />
```

Props: `checked`, `onChange(next)`, `labelledBy?`, `ariaLabel?`, `disabled?`, `id?`, `className?`.
Tests: `src/components/ui/__tests__/Switch.test.tsx`. First consumer: `AdvancedFeaturesSection` (MUT-12).

---

### SegmentedControl
**Location**: `src/components/ui/SegmentedControl.tsx` (+ `SegmentedControl.css`)
**Purpose**: Single-select radiogroup for a small fixed set of mutually exclusive choices, with a sliding highlight. `role="radiogroup"` + `role="radio"` per option, roving tabindex, arrow-key navigation (wraps at the ends). The thumb is positioned in `useLayoutEffect` by mutating a ref's inline style directly — never `setState` in the effect (`react-hooks/set-state-in-effect` is a hard lint error; see `TruncatedTitle.tsx` for the same ref-mutation pattern). Animates on `--ease-spring`/`--duration-toggle` (zeroed under `prefers-reduced-motion`), critically damped — no overshoot, since this is a flat state switch, not a flick gesture. For a *multi*-select toggle (more than one option can be on at once), this isn't the right component — it's a radiogroup by design; use independent toggle buttons instead (Settings → Preferences' "Enabled currencies" row).

```tsx
<SegmentedControl
  value={language}
  onChange={setLanguage}
  options={[{ value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }]}
  labelledBy={languageLabelId}
/>
```

Props: `options` (`{value, label}[]`), `value`, `onChange(next)`, `ariaLabel?`, `labelledBy?`, `className?`.
Tests: `src/components/ui/__tests__/SegmentedControl.test.tsx`. First consumer: Settings → Preferences, language and theme (MUT-139).

---

## Button Components

### Button
**Location**: `src/components/ui/Button.tsx`
**Purpose**: Primary action button.

```tsx
<Button variant="primary" size="md" onClick={handleClick}>
  Save
</Button>

<Button variant="secondary" disabled={isLoading}>
  Cancel
</Button>

<Button variant="danger" isLoading>
  Delete
</Button>
```

**Props**:
| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `variant` | 'primary' \| 'secondary' \| 'danger' \| 'ghost' | 'primary' | Button style |
| `size` | 'sm' \| 'md' \| 'lg' | 'md' | Button size |
| `isLoading?` | boolean | false | Show spinner |
| `disabled?` | boolean | false | Disable button |
| `icon?` | ReactNode | - | Leading icon |

---

### IconButton
**Location**: `src/components/ui/IconButton.tsx`
**Purpose**: Icon-only button (e.g., close, menu).

```tsx
<IconButton
  icon={<CloseIcon />}
  label="Close"
  onClick={onClose}
/>
```

---

### RowActionsMenu
**Location**: `src/components/ui/RowActionsMenu.tsx`
**Purpose**: Three-dot menu for table row actions.

```tsx
<RowActionsMenu
  items={[
    { label: 'Edit', onClick: handleEdit },
    { label: 'Delete', onClick: handleDelete, danger: true },
  ]}
/>
```

---

### RecordPaymentButton
**Location**: `src/components/ui/RecordPaymentButton.tsx`
**Purpose**: The primary row affordance for recording a payment against a
receivable, with the remaining balance shown on the button. Owns the single
gate deciding where that affordance appears, so the surfaces cannot drift
(before MUT-6 the same concept had three different inline conditions across
four call sites, and one surface had none).

**Gate**: renders `null` unless `kind === 'income' && paymentStatus !== 'paid'
&& (remainingAmountMinor ?? 0) > 0`. (A stale `lockedAt` on a legacy row is
ignored; document locks are gone since MUT-145, ADR-067.)

**Props-in, no store import**, like the rest of `components/ui`: the caller
passes `onRecordPayment` using the drawer hook it already holds. The click
calls `stopPropagation`, so it is never mistaken for a row click.

Place it inside the existing row actions cell (`.row-actions-cell`), never in a
new column, so it cannot push the amount column off-screen.

```tsx
<td>
  <div className="row-actions-cell">
    <RecordPaymentButton
      transaction={tx}
      onRecordPayment={() => openPartialPaymentDrawer({ transactionId: tx.id })}
    />
    <RowActionsMenu actions={[...]} />
  </div>
</td>
```

**`compact`** (MUT-82): the label alone, for a row whose amount already sits
beside the button (Home's Needs attention). The accessible name keeps the
amount: "Record Payment — Remaining: ₪3,550".

**Used by**: ClientWorkSection (client profile work list, MUT-3), IncomePage,
ProjectDetailPage, HomeAttentionRow (`compact`, MUT-82).
**Tests**: `src/components/ui/__tests__/RecordPaymentButton.test.tsx`

---

### SortableHeader
**Location**: `src/components/ui/SortableHeader.tsx` (+ `.css`)
**Purpose**: A `<th>` whose label is a button that sorts its column (MUT-7). It sets `aria-sort` (`ascending` / `descending` / `none`) and shows an arrow on the active column. It optionally aligns to the end edge for numeric columns, and its `title` can explain the ordering. Props-in: the caller owns the state (usually `useSortState`) and decides what a click does. The clients index toggles the active column, or switches to the clicked one in its natural direction.

```tsx
<SortableHeader field="owed" label={t('clients.columns.owedNow')} align="end"
  title={t('clients.index.owedOrderHint')}
  sortField={sortField} sortDir={sortDir} onSort={handleSort} />
```

**Used by**: ClientsPage, whose sort state is `useClientsSearch` since MUT-84 (not `useSortState`). ProjectsPage still uses a sort dropdown and can adopt this.
**Tests**: `src/components/ui/__tests__/SortableHeader.test.tsx`

---

### RowActionsHeader
**Location**: `src/components/ui/RowActionsHeader.tsx` (+ `.css`)
**Purpose**: The header cell of a table's row-actions column (Record payment and the row kebab). The column has no visible title, so the cell carries a visually hidden "Actions" (`common.actions`) and is never an empty header (axe `empty-table-header`, TD-009). It owns `.row-actions-header`, the shrink-to-fit width rule (`width: 1%; white-space: nowrap`). No props.

```tsx
<tr>
  <th className="text-end">{t('transactions.columns.amount')}</th>
  <RowActionsHeader />
</tr>
```

**Used by**: IncomePage, ClientWorkSection, ClientPaymentsSection, ProjectDetailPage. Use it for any new table with a row-actions column; never write an empty `<th>`.
**Tests**: `src/components/ui/__tests__/RowActionsHeader.test.tsx`

---

### CompactDate
**Location**: `src/components/ui/CompactDate.tsx` (exported from `components/ui`)
**Purpose**: A compact table's date (`dd/mm/yyyy`, `formatDateCompact`) set in the figure face: the `.num` utility, i.e. IBM Plex Mono with tabular digits. Thmanyah's digits are proportional, so a date column set in it changed width with the date: Income at 375px measured 718px on 11/11 and 736px on 08/08 (MUT-250). In the figure face every date is one width. The wide tables' long dates ("Oct 19, 2026") stay in the body face.
**Used by**: Income, the Expenses ledger (flat and grouped), Conversions — wherever `isCompact` switches to the short date.
**Tests**: `src/components/ui/__tests__/CompactDate.test.tsx`; `IncomePage.test.tsx` › compact date; QA `@web.brand.date-width`.

```tsx
<td>{isCompact ? <CompactDate iso={tx.occurredAt} /> : formatDate(tx.occurredAt, locale)}</td>
```

### TruncatedTitle
**Location**: `src/components/ui/TruncatedTitle.tsx` (+ `.css`)
**Purpose**: A record's title in a table row (MUT-62). It sits on one line and is cut with an ellipsis. It is a `<button>` that opens the record, so a keyboard can reach the row; its click stops propagation, so the row's own click doesn't open the record a second time. When the text is cut (`scrollWidth > clientWidth`), hover or keyboard focus shows the whole title in a tooltip. The tooltip:
- is portalled to `<body>`, because `.data-table` scrolls and would clip it;
- opens below the title from its inline start (the left edge, or the right edge when `<html dir="rtl">`), flips above when there's no room below, and is nudged inside the window with `nudgeInside`;
- follows WCAG 1.4.13: the pointer can move onto it (it waits `HIDE_GRACE_MS` before hiding), Escape dismisses it, and blur, scroll and resize hide it;
- is `aria-hidden`, because the button's accessible name is already the full title.

The text takes its direction from its own first letter (`dir="auto"` plus `unicode-bidi: plaintext`, which beats theme.css's `:lang(ar) { direction: rtl }`, TD-048). An English title in the Arabic UI, or an Arabic one in the English UI, therefore starts at its beginning and ends in the ellipsis. A title that fits gets no tooltip.

```tsx
<td className="work-cell">
  {row.title ? (
    <TruncatedTitle title={row.title} onOpen={() => openEntry(row.id)} />
  ) : (
    <span className="text-muted">{EMPTY_CELL}</span>
  )}
</td>
```

Put it in a `td.work-cell` (`index.css`: `width: 40%; max-width: 0`), so the cell takes the spare width and cuts the title instead of widening the table. Give the date cell `date-cell` (`white-space: nowrap`), so the date doesn't wrap to make room for the title.
**Used by**: IncomePage (the What column), ProjectDetailPage (the Transactions tab). The client profile's Work list still truncates with CSS only, with no tooltip (TD-076).
**Tests**: `src/components/ui/__tests__/TruncatedTitle.test.tsx`

### EMPTY_CELL
**Location**: `src/lib/utils.ts`
**Purpose**: The one dash (`—`) a table cell shows when it has nothing to show: an untitled entry's What, a missing project, client or category (MUT-62). The same glyph in every language. Use it in place of a literal `'-'` or `'—'` in new cells.

### toIncomeRow / incomeColumns
**Location**: `src/pages/income/incomeRows.ts`
**Purpose**: `/income`'s pre-shaped rows and stable columns (MUT-62, CLAUDE.md performance guardrails).
- **`toIncomeRow(tx)`** carries what every cell shows:
  - the title, trimmed, with blank becoming undefined;
  - client, project, status and payment status;
  - overdue days, only when above 0;
  - what was received on a part-paid entry;
  - `canMarkPaid`;
  - the entry itself, for `RecordPaymentButton`.
- **The page shapes once per result**, in `useMemo([transactions])`.
- **`incomeColumns(compact)`** returns one of two module-level arrays. The wide array is date · What · client · project · status · amount · actions; the compact one drops project. Each column has an i18n header key (`clients.profile.work.what` for What) and its header and cell classes. The header and every row render from the same array, so they can't drift.
**Tests**: `src/pages/income/__tests__/incomeRows.test.ts`

---

## Display Components

### Card
**Location**: `src/components/ui/Card.tsx`
**Purpose**: Container with consistent padding and styling.

```tsx
<Card>
  <Card.Header>
    <h3>Title</h3>
  </Card.Header>
  <Card.Body>
    Content here
  </Card.Body>
  <Card.Footer>
    Actions
  </Card.Footer>
</Card>
```

---

### Badge
**Location**: `src/components/ui/Badge.tsx`
**Purpose**: Small label for categorization.

```tsx
<Badge variant="success">Paid</Badge>
<Badge variant="warning">Pending</Badge>
<Badge variant="danger">Overdue</Badge>
<Badge variant="info">Draft</Badge>
```

---

### StatusBadge
**Location**: `src/components/ui/StatusBadge.tsx`
**Purpose**: Transaction/document status indicator.

```tsx
<StatusBadge status="paid" />      // Green "Paid"
<StatusBadge status="unpaid" />    // Yellow "Unpaid"
<StatusBadge status="overdue" />   // Red "Overdue"
```

---

### EmptyState
**Location**: `src/components/ui/EmptyState.tsx`
**Purpose**: Placeholder for empty lists.

```tsx
<EmptyState
  icon={<InboxIcon />}
  title="No transactions yet"
  description="Create your first transaction to get started."
  action={<Button onClick={openDrawer}>+ Add Transaction</Button>}
/>
```

---

## Home Components

Home is three blocks since MUT-8 (ADR-036): `OwedNowSummary` (Money Components) over every receivable, then these two sections in `.home-two-column`. The old `PredictiveKpiStrip`, `AttentionFeed`, `MonthActualsRow`, `KpiCard`/`KpiStrip` were deleted by decision. `QuickSummaries` never existed in this tree. A guard test (`src/__tests__/noDeadHomeModules.test.ts`) keeps them gone. MUT-58 then deleted the money-event read side only they used (`useMoneyEventQueries`, `moneyEventRepository`, `lib/monthDetection`, the money-event and guidance types, and the `invalidateMoneyEventQueries` call on every write path); `src/__tests__/noDeadMoneyEventModules.test.ts` keeps that gone too.

### HomeNeedsAttention
**Location**: `src/components/home/HomeNeedsAttention.tsx`
**Purpose**: "Who is late?" (MUT-8), and record a payment in place (MUT-82, ADR-055). It selects its rows with `selectAttentionReceivables` (`src/lib/attention.ts`) from `useReceivables({ profileId })`, **the same query Owed now reads**, so a payment changes both in one render: overdue or due within 7 days (inclusive), every currency, oldest due date first, ties by client name then id. Each row (`HomeAttentionRow`) shows the client (or "No client") and what it was for as a link to the client (a button opening the entry when there is no client), the remaining amount in its own currency with "Nd overdue", "Due in Nd" or "Due today", and a `compact` `RecordPaymentButton` in its own cell. A click anywhere else on the row opens the client, or the entry. The empty state reads "No overdue or upcoming receivables".
- **Record Payment** opens `PartialPaymentDrawer` with an `onRecorded` callback. A payment that settles the row marks it, moves focus to the next row's Record Payment (or the heading), and offers Undo (`usePaymentUndo`). When the row leaves the list, `captureRowExit` plays its slide-out. A partial payment keeps the row.
- **Undo** brings the row back; it takes focus again if focus was lost with the toast.
- The section is the slide-out's containing block and clips it. Below 400 px of card width (a phone, or two columns on a small window) the button moves to its own line under the client and the amount (a container query in `HomeNeedsAttention.css`).

```tsx
<HomeNeedsAttention profileId={profileId} />
```

### HomeRecentPayments
**Location**: `src/components/home/HomeRecentPayments.tsx`
**Purpose**: "What came in?" (MUT-8). It renders `useRecentPayments(profileId)`, the last 10 payments across clients from `paymentRecordRepo.listRecent`. These are the same payment rows as a client's Payments section (ADR-033), so they include income saved as Received. Each row shows the client, what it was for, the date and the amount in its own currency; nothing is totalled. A row opens the client profile, or the entry when there is no client.

```tsx
<HomeRecentPayments profileId={profileId} />
```

Tests: `src/pages/overview/__tests__/OverviewPage.test.tsx`, `src/components/home/__tests__/HomeNeedsAttention.test.tsx` (MUT-82 integration: full, partial, Undo, same render, keyboard, focus), `src/lib/__tests__/attention.test.ts` (the browser spec is to port to `qa/`, TEST_PLAN § MUT-82); data in `transactionRepo.test.ts` ("as Home's Needs attention") and `paymentRecords.test.ts` (`listRecent`).

### HomeAttentionRow
**Location**: `src/components/home/HomeAttentionRow.tsx` (not exported from the home barrel; only `HomeNeedsAttention` renders it)
**Purpose**: one Needs attention row (MUT-82). Hands its `<tr>` to the list on mount (`onArrive`) and, while it is still in the document, on unmount (`onLeave`), which is when a leaving row can be copied for its slide-out. `ATTENTION_PAY_CLASS` marks its Record Payment for focus hand-offs.

### usePaymentUndo
**Location**: `src/hooks/usePaymentUndo.ts`
**Purpose**: Undo for a payment just recorded (MUT-82). `offerUndo(record, message, onUndone?)` shows a toast in the `PAYMENT_UNDO_GROUP` group (one Undo at a time) whose action deletes the record through `useDeletePaymentRecord`, so the entry is recalculated from the records left (ADR-038/039). Works after the screen that offered it has gone. A failed delete shows `overview.undoFailed`. Reusable by MUT-85's lump-sum payment.
**Tests**: `src/hooks/__tests__/usePaymentUndo.test.tsx` (real repository: exact restore of status, remaining and paidAt).

---

### InfoIcon
**Location**: `src/components/icons/InfoIcon.tsx` (or inline in Home components)
**Purpose**: Information tooltip trigger icon.

```tsx
<InfoIcon />
// Renders: (i) info circle icon
```

**Usage**: Typically paired with tooltips to explain projected values or data sources.

---

## Expenses Components

### RecurringAttentionList
**Location**: `src/components/expenses/RecurringAttentionList.tsx` (+ `.css`); shaping in `src/components/expenses/recurringAttention.ts`
**Purpose**: Expenses › Needs attention as **one row per recurring rule** (MUT-87, decision E1, ADR-052): "Server hosting · $80 monthly · Aug, Sep, Oct not marked · $240", the oldest payment's lateness under the amount ("68d overdue", "Due today", as Home says it). One primary **Mark Paid** per row; Skip all, Snooze all… and Edit recurring rule in a ⋯ menu built on `useMenuButton()` (menu opens under its button on the end edge, so it mirrors in RTL; rows are a `<ul>`, not a scrolling table, so nothing clips it). The header carries the number of rules and the total per currency (`CurrencyAmounts`). Presentational: the page passes the groups and the four handlers.

```tsx
const groups = useMemo(() => groupOccurrencesByRule(dueOccurrences), [dueOccurrences]);
<RecurringAttentionList groups={groups} onMarkPaid={open} onSnoozeAll={openSnooze} onSkipAll={skipAll} onEditRule={edit} />
```

`recurringAttention.ts` (pure, tested): `groupOccurrencesByRule` (rule → missed payments oldest first; rows by oldest payment, then title, then id), `currencyTotals`, `formatMonthList` / `formatMonthYear` / `formatDateOnly` (date-only values read as **local** dates, `Intl` month names and `Intl.ListFormat`; the year is added only when the payments span two years), `snoozeDateAfter`, `amountInputValue` and `readPaymentAmount` (the app's one amount parser; a symbol naming another currency is refused).
Tests: `src/components/expenses/__tests__/RecurringAttentionList.test.tsx`, `recurringAttention.test.ts`.

### RecurringOccurrenceCard / RecurringOccurrenceList
**Location**: `src/components/ui/RecurringOccurrenceCard.tsx`
**Purpose**: Read-only since MUT-87: one projected recurring payment with its state, for the Expenses forecast (`compact`). Its Mark Paid / Skip / Snooze / Edit rule buttons were replaced by `RecurringAttentionList` and `RecurringMarkPaidDrawer`; `RecurringConfirmModal` and `RecurringSnoozeModal` were deleted.

---

## Table Components

> **Correction (2026-10-11, found during MUT-36).** `DataTable` and
> `CellAmount` below describe files that do not exist —
> `src/components/tables/` is absent. Tables are page-local `<table>` markup
> styled by `src/components/ui/Table.css`. Before building a table, read an
> existing page (`ClientsPage`, `OverviewPage`) instead of these entries. The
> hosted portal (MUT-43) adds a `DecimalAmount` and a small table wrapper and
> registers them when built.

### DataTable
**Location**: `src/components/tables/DataTable.tsx`
**Purpose**: Generic data table with sorting and row click.

```tsx
<DataTable
  columns={[
    { key: 'name', header: 'Name', sortable: true },
    { key: 'amount', header: 'Amount', render: CellAmount },
    { key: 'status', header: 'Status', render: CellStatus },
  ]}
  rows={transactions}
  rowKey="id"
  onRowClick={(row) => openDrawer(row.id)}
  emptyState={<EmptyState ... />}
/>
```

**Props**:
| Prop | Type | Description |
|------|------|-------------|
| `columns` | ColumnDef[] | Column definitions |
| `rows` | T[] | Data array |
| `rowKey` | keyof T | Unique row identifier |
| `onRowClick?` | (row: T) => void | Row click handler |
| `emptyState?` | ReactNode | Empty state component |

---

### CellAmount
**Location**: `src/components/tables/CellAmount.tsx`
**Purpose**: Formatted currency cell.

```tsx
<CellAmount amountMinor={1999} currency="USD" />
// Renders: $19.99
```

---

### CellStatus
**Location**: `src/components/tables/CellStatus.tsx`
**Purpose**: Status with due date indicator.

```tsx
<CellStatus
  status="unpaid"
  dueDate="2024-01-15"
  paidAt={null}
/>
// Renders: "Unpaid" badge + "Due Jan 15" or "3 days overdue"
```

---

### CellDate
**Location**: `src/components/tables/CellDate.tsx`
**Purpose**: Formatted date cell.

```tsx
<CellDate date="2024-01-15" format="short" />
// Renders: Jan 15, 2024
```

---

## Filter Components

### DateRangeControl
**Location**: `src/components/filters/DateRangeControl.tsx`
**Purpose**: Date range picker with presets.

```tsx
<DateRangeControl
  dateFrom={dateRange.dateFrom}
  dateTo={dateRange.dateTo}
  onChange={(from, to) => setDateRange({ dateFrom: from, dateTo: to })}
/>
```

**Accessible names** (TD-009): the preset select is "Period" (`filters.period`), because it has no visible label beside it in the top bar. With Custom chosen, the date inputs are "From" and "To" (`filters.periodFrom` / `periodTo`).

**Presets**:
- `this-month`: Current calendar month
- `last-month`: Previous calendar month
- `this-year`: Jan 1 to Dec 31 current year
- `custom`: Manual date selection

---

### useIncomeFilters + incomeSearch (URL filters for /income, MUT-83)
**Location**: `src/hooks/useIncomeFilters.ts`, `src/lib/incomeSearch.ts`
**Purpose**: `/income`'s filters as one model in the URL: `dateFrom`/`dateTo` (both or neither), `status` (`unpaid` / `received` / `overdue`), `q` and `client` (`none` / `archived`).
- `useIncomeFilters()` returns `{ search, setSearch(patch) }`. `setSearch` writes with `replace`, and a field set to `undefined` or `''` is removed.
- `parseIncomeSearch` is the route's `validateSearch`. It drops unknown values and reads a numeric `q` as text.
- `resolveIncomeFilters` fills in the defaults: this month, All, no search, every client.
- `owedEntriesSearch(scope)` is the link the Clients list's muted rows open: Unpaid, all time.

```tsx
const { search, setSearch } = useIncomeFilters();
const filters = useMemo(() => resolveIncomeFilters(search), [search]);
<Link to="/income" search={owedEntriesSearch('none')}>…</Link>
```

**Extend, don't copy**: a new `/income` filter is one more field in `IncomeSearch`, `parseIncomeSearch` and `resolveIncomeFilters`.
**Tests**: `src/lib/__tests__/incomeSearch.test.ts`, `src/hooks/__tests__/useIncomeFilters.test.tsx` (real memory router), `src/pages/income/__tests__/IncomePage.test.tsx`.

---

### useClientsSearch + clientsSearch (URL model for the Clients list, MUT-84)
**Location**: `src/components/clients/useClientsSearch.ts`, `src/components/clients/clientsSearch.ts` (beside the sort fields they validate; `src/lib` and `src/hooks` import nothing from `components`)
**Purpose**: The Clients list's search and sort as one model in the URL: `q`, `sort` (a `ClientSortField`) and `dir`. It works on `/clients` and `/clients/:id` alike, so they survive switching clients.
- `parseClientsSearch` is the layout route's `validateSearch`. It drops unknown values and reads a numeric `q` as text.
- `mergeClientsSearch` drops a cleared search and any default (owed, desc).
- `resolveClientsSearch` fills in the defaults.
- `useClientsSearch()` returns `{ search, setSearch(patch) }`, written with `to: '.'` and `replace`, so the open client stays open.

Every client link and walk passes `search: true` to keep them.

```tsx
const { search, setSearch } = useClientsSearch();
const { q, sort, dir } = useMemo(() => resolveClientsSearch(search), [search]);
<Link to="/clients/$clientId" params={{ clientId }} search>…</Link>
```

**Tests** (written, not yet run; TD-067): `src/components/clients/__tests__/clientsSearch.test.ts`, `src/components/clients/__tests__/useClientsSearch.test.tsx` (real memory router). Page tests stand in for the hook with an in-memory model (`ClientsPage.test.tsx`).

---

### SearchInput
**Location**: `src/components/filters/SearchInput.tsx`
**Purpose**: Debounced search input. MUT-895: named by its placeholder text (`aria-label`), so tests and specs find it with `getByLabel`; the clear button is named `common.clearSearch`.

```tsx
<SearchInput
  value={search}
  onChange={setSearch}
  placeholder="Search clients, projects..."
  debounceMs={200}
/>
```

---

### StatusSegment
**Location**: `src/components/filters/StatusSegment.tsx`
**Purpose**: Status filter segment control.

```tsx
<StatusSegment
  value={status}
  onChange={setStatus}
  options={['all', 'paid', 'unpaid', 'overdue']}
/>
```

---

## Feedback Components

### Toast
**Location**: `src/components/ui/Toast.tsx`
**Store**: `src/lib/toastStore.ts`
**Purpose**: Non-blocking notifications.

```tsx
// Usage via store
import { toast } from '@/lib/toastStore';

toast.success('Transaction saved');
toast.error('Failed to delete');
toast.info('Syncing...');

// Rendered globally in AppShell
<ToastContainer />
```

**MUT-82 additions**:
- `showToast(message, { action, group })`: a toast with a `group` replaces the toast showing in that group (one Undo at a time). Toasts with no group stack.
- `ToastContainer` pauses a toast's timer while the pointer is over it or focus is inside it, and resumes with the time that was left (`useDismissTimer`).
- `useToast` selects only the two store actions, so a component that shows toasts doesn't re-render when one comes or goes.
- Tests: `src/components/ui/__tests__/ToastContainer.test.tsx`, `src/lib/__tests__/toastStore.test.ts`.

**MUT-338 addition**: `showToast(message, { icon })` renders `icon` (e.g.
`<SaveFeedbackIcon preset={...} />`) inside `.toast-icon`, ahead of the
message; absent by default, every other caller unaffected. The hosted
`src/hosted/components/Toast.tsx` has the same `icon?: ReactNode` override on
its `ToastOptions`, replacing that tone's default icon (`InfoIcon`/`AlertIcon`)
when supplied.

---

### SavedFlash (store + hook + announcer) — MUT-81, ADR-057
**Store**: `src/lib/savedFlashStore.ts`
**Hook**: `src/lib/useSavedFlash.ts` (moved from `hooks/` by MUT-91 so the portal may import it)
**Announcer**: `src/components/layout/SavedFlashAnnouncer.tsx` (mounted once in `AppShell`)
**Purpose**: After saving income or a payment, tint the row if it is on screen, or say where it went if it is not. One mechanism for every save path and every list, so no list reimplements the claim logic.

```tsx
// A drawer, after a successful create or update
import { useSavedFlashStore } from '@/lib/savedFlashStore';
const markSaved = useSavedFlashStore((s) => s.markSaved);
markSaved({ kind: 'income', ids: [newTx.id], clientId, clientName, profileId });

// A list that renders rows with ids
import { useSavedFlashRows } from '@/lib/useSavedFlash';
const isFlashed = useSavedFlashRows('my-list-id', rows.map((r) => r.id), { isLoading, isFetching });
// <tr className={cn('clickable', isFlashed(row.id) && 'row-flash')}>
```

- `markSaved` is unconditional in both `IncomeDrawer` and `PartialPaymentDrawer`: ClientWorkSection and IncomePage open the payment drawer with no callback, so the drawer is the only place that can know.
- A list's `settled` state is derived inside `useSavedFlashRows` from the query result (`!isLoading && !isFetching`), never passed in loose, so no caller can race a refetch.
- Resolution is list-reported settled (every registered list must report before an unclaimed save raises its message) — never a global `useIsFetching()` count, which races TanStack invalidation (see ADR-057).
- `:is(.data-table, .table) tr.row-flash > td` (`src/index.css`; the app's and the portal's tables, MUT-91): a 1.5s `--accent-subtle` fade plus a 3px leading rail. The rail is an inset box-shadow, which has no logical form, so an explicit `[dir="rtl"]` rule mirrors it. `--accent-subtle` alone is already the app's "selected" look in 15 other places. Reduced motion holds the tint, skips the fade; the selector's specificity keeps that held tint above `.data-table tr:hover td`.
- The announcer renders a visually-hidden `role="status" aria-live="polite"` "Saved" when claimed; otherwise it raises the existing `Toast` with a Show action that switches the active profile (via the raw `profileStore`, never `useActiveProfile`'s wrapper), navigates, and re-arms the flash so the message can't repeat.
- **Not yet built** (see TD-077, TD-078): the design review's anchored-strip presentation, the Owed-now tick, currency-block collapse, pagination for the two unbounded lists, and a dedicated focus chain outside Home.
- Tests: `src/lib/__tests__/savedFlashStore.test.ts`, `src/lib/__tests__/useSavedFlash.test.tsx`, `src/components/layout/__tests__/SavedFlashAnnouncer.test.tsx`, plus integration coverage in `IncomeDrawer.test.tsx`, `PartialPaymentDrawer.test.tsx` and `HomeNeedsAttention.test.tsx`.
- **Portal (MUT-91):**
  - `src/hosted/components/SavedNotice.tsx` is the portal's view of the same store. It shows a page-local "Expense saved · Show" / "Conversion saved · Show" notice (`hp-toast hp-toast-info`, `role="status"`).
    - It lasts `NOTICE_MS` (6s) and holds while hovered or focused.
    - It settles a save when it times out, Show is pressed, or the page is left.
    - It re-arms after Show once `filtersKey` changes.
  - `AnchoredNote` reads "Showing from a saved entry · Show latest" and takes focus after Show.
  - `src/hosted/data/anchoredList.ts` `useAnchoredList(filters, setFilters, listError)` gives both lists `show`, `showLatest`, `focusRequest`, and drops a stale anchor (the server's `ANCHOR_NOT_FOUND` 404, `isStaleAnchor` in `data/filters.ts`).
  - `HostedTable` takes `rowClassName` for the tint.
  - Store actions: `settleMessage(flash)` marks a save shown and resolves it if unresolved; `MAX_WAIT_MS` (10s) caps how long a fetching list can hold a save.
  - Tests: `src/hosted/components/__tests__/SavedNotice.test.tsx`, `src/hosted/pages/__tests__/afterSave.test.tsx`, `src/hosted/session/__tests__/endSession.test.ts`.

### Press feedback (`.press`) — MUT-91, ADR-074
**Location**: `src/index.css` (`:is(.btn, .press):active:not(:disabled)`), `src/components/ui/Button.css` (`.btn` transition)
**Usage**: every `Button` presses already; add `className="… press"` to any other control that acts (the portal's menu, switcher, language, expand and password-toggle buttons, the drawer's close). Not on tabs or text links.
**Tests**: `src/styles/__tests__/pressFeedback.test.ts` (CSS contract, bans `transform: scale(var(--press-scale))`), `src/hosted/pages/__tests__/pressFeedback.test.tsx` (every portal button carries `btn` or `press`).

---

### Modal
**Location**: `src/components/modals/Modal.tsx`
**Purpose**: Generic modal dialog.

```tsx
<Modal
  open={isOpen}
  onClose={handleClose}
  title="Confirm Action"
>
  <p>Are you sure?</p>
  <Button onClick={handleConfirm}>Confirm</Button>
</Modal>
```

---

## Money Components

### OwedNowSummary
**Location**: `src/components/clients/OwedNowSummary.tsx`
**Purpose**: Owed Now as the dominant figure (MUT-3): one large amount per currency — never converted, never combined — with the overdue part beneath it ("$500 overdue" in the error colour, or "Nothing overdue"), and "Nothing owed" when the list is empty. Presentational: compute the input with `summarizeOwedByCurrency(transactions, today)` (`src/db/aggregations.ts`, ADR-033) so every screen that shows Owed Now agrees. Amounts are `<bdi dir="ltr">`; the amount inside the translated overdue sentence is wrapped in U+2066/U+2069.

```tsx
const owed = useMemo(() => summarizeOwedByCurrency(receivables, today), [receivables, today]);
<OwedNowSummary owed={owed} />
```

**Use when**: showing what is owed now.
- The client profile uses it.
- Home (MUT-8) uses it over every receivable in the active profile.
- The clients index strip uses it over `useClientOwedIndex(...).total`. That is the same figure as Home's (MUT-83, ADR-049), or `combineOwed` of the matching rows while a search is active.

Not for period totals (paid income, expenses): those are not "now" figures.
**Not**: `CurrencySummaryPopup` or `KpiCard`, which both convert to ILS.
Tests: `src/components/clients/__tests__/OwedNowSummary.test.tsx`; the helper in `src/db/__tests__/aggregations.test.ts`.

---

### partitionOwedNow / clientScopeOf (helpers, MUT-83)
**Location**: `src/db/aggregations.ts`

**`partitionOwedNow(entries, clients, today)`** splits the entries one Owed now figure is made of into:
- `entriesByClient`: every live entry of each live client, in any state;
- `noClient`: `{ owed, count }`, where count is entries with a balance;
- `archivedClients`: `{ owed, count }`, where count is clients with a balance;
- `total`: `summarizeOwedByCurrency` over all the entries.

The parts always add up to `total`. It takes entries and clients rather than a business, so a lens over several businesses (MUT-89) can reuse it.

**`clientScopeOf(tx, clientsById)`** is the one definition of whose list an entry belongs on: `'none'` (no client, or its row is gone), `'archived'`, or `undefined` (a live client). `transactionRepo.list({ clientScope })` filters with it too.

`owedNowRemaining(tx)` is what one entry adds to Owed now (`summarizeOwedByCurrency` sums it).

**Reads built on them**: `clientSummaryRepo.listOwedIndex({ profileId, search })` → `ClientOwedIndex`, through the `useClientOwedIndex(profileId, search, { enabled })` hook (key `['clientSummaries', 'owedIndex', …]`). `profileId` is a `ProfileScope`: a list (All businesses, MUT-89) adds `profileIds` to each row and `byProfile` (the muted rows per business).
**Tests**: `src/db/__tests__/aggregations.test.ts`, `src/db/__tests__/clientOwedIndex.test.ts` (parity with Home).

---

### Clients index muted rows (`toOwedBucketRows`, `orderClientIndex`, `BUCKET_SCOPE`)
**Location**: `src/components/clients/clientIndexRows.ts`
**Purpose**:
- `toOwedBucketRows(index)` turns an index's `noClient` and `archivedClients` into the muted rows to show, in fixed order, dropping a bucket that owes nothing.
- `orderClientIndex(rows, buckets, field, dir)` returns the display order: clients sorted by the chosen column (ADR-035), then the muted rows, which never take part in the sort.
- `BUCKET_SCOPE` maps a bucket to the `/income` client scope it opens.
- `toBusinessBucketRows(byProfile)` (MUT-89): the muted rows under All businesses, one per business that owes, all No client rows first, each carrying its `profileId`.

**Tests**: `src/components/clients/__tests__/clientIndexRows.test.ts`.

---

### All businesses lens (MUT-89, ADR-051)
**Locations**: `src/hooks/useActiveProfile.ts`, `src/lib/profileStore.ts`, `src/components/layout/AppShell.tsx`, `src/components/ui/ProfileBadge.tsx`, `src/db/baseQuery.ts`

**Hooks:**
- **`useOwedLens()`**: for Home and Clients only. It returns `{ scope, isAll, profilesById }`:
  - the scope is every live business in All, else the working id;
  - it is `''` with no business at all, and `undefined` while the businesses load (read nothing yet);
  - it ignores the route flag.
- **`useActiveProfile()`**: `activeProfileId` is always concrete. `isAllProfiles` and `showAllProfilesOption` (for the chrome) need the lens, an owed screen and 2 or more businesses. `setActiveProfile(id)` is a pick (lens off); `setAllBusinesses(on)` turns the lens on or off.
- **`useOwedScreenSync()`**: called once in AppShell. It reads `useMatches()` for `staticData.owedLens` and writes `onOwedScreen` before paint, into **`useOwedScreenStore`** (`src/lib/profileStore.ts`), an unsaved store kept apart from the persisted profile store so navigation never writes localStorage.
- **`useProfileAwareAction`**: `trigger(event, returnFocus?)` records where the asking menu item was (`anchorRect`) and the button to give focus back to (`returnFocus`). `ProfileQuickPicker` places itself from that rectangle, focuses its first business, and returns focus on Escape. Callers pass `menu.buttonProps.ref.current`.
- **`ClientTypeahead`** `canCreate` (default true): a form still asking which business turns "Create new" off, so a new client is never filed in the default business by accident. The Income drawer also passes `disabled` to `ProjectTypeahead` until then. Picker options are `tabIndex={-1}`: the list is one Tab stop, moved with the arrow keys.
- **`POPOVER_EDGE_MARGIN`** (`src/components/layout/popoverPosition.ts`, beside `nudgeInside`): the one edge gap for TruncatedTitle, FxRateReadout and ProfileQuickPicker.
- **`ClientOwedIndexRow`** (`src/types`): a clients-index row, `ClientSummary` plus the required `profileIds`.

**Components:**
- **`BusinessesGate`** (AppShell.tsx): renders the routed page only once the businesses have loaded.
- **`BusinessTags`** (ProfileBadge.tsx): `profileIds` + `profilesById`, one `ProfileBadgeWithName` per known business, the name in `<bdi>` with a title. Renders nothing when none is known. Rows use the classes `home-row-business` and `client-index-businesses`, for a line of their own.

**Data:**
- **`ProfileScope`** (`src/types`, re-exported by `baseQuery`): `string | readonly string[]`.
- **`scopeToProfile(record, scope)`**: a list never matches a record with no business.

**Tests**: `useActiveProfile.test.tsx`, `allBusinessesLens.test.tsx`, `profileStore.test.ts`, `router.owedLens.test.ts`, `AppShell.gate.test.tsx`, `ProfileBadge.test.tsx`, `baseQuery.test.ts`.

---

### CurrencyAmounts
**Location**: `src/components/ui/CurrencyAmounts.tsx` (+ `.css`); entries from `orderCurrencyAmounts` in `src/lib/currencyAmounts.ts`
**Purpose**: Amounts in several currencies side by side, one `<bdi dir="ltr">` per currency (left to right in Arabic too, kept by MUT-109 D2), never converted or combined (ADR-004), like Owed now but without its label and overdue lines (MUT-87). `orderCurrencyAmounts(totals)` keeps the non-zero currencies in USD → ILS → EUR order; its order is a `Record<Currency, number>`, so a new currency without a place fails to compile.

```tsx
<CurrencyAmounts amounts={orderCurrencyAmounts({ USD: 24000, ILS: 350000 })} />
// $240  ₪3,500
```

**Use when**: a total or a header figure covers several currencies (the Expenses Needs attention total). **Not**: `OwedNowSummary` for Owed now itself; `CurrencySummaryPopup`, which converts. The Expenses page's "Total expenses" strip still uses `CurrencySummaryPopup`, and sums the wrong table (reported with MUT-87, not changed).
Tests: through `RecurringAttentionList.test.tsx`; the helper in `src/lib/__tests__/currencyAmounts.test.ts`.

---

### AmountWithConversion
**Location**: `src/components/ui/AmountWithConversion.tsx`
**Purpose**: Display single-currency amount with hover tooltip showing ILS conversion.

```tsx
<AmountWithConversion
  amountMinor={1999}
  currency="USD"
  type="income"
  showExpenseSign={false}
/>
// Renders: $19.99 with hover tooltip "≈ ₪73.50 ($1 = 3.67 ₪, Live)"
```

**Use when**: Displaying individual transaction amounts in tables/lists.

---

### CurrencySummaryPopup
**Location**: `src/components/ui/CurrencySummaryPopup.tsx`
**Purpose**: Display unified ILS amount with click-to-expand currency breakdown popup.

```tsx
<CurrencySummaryPopup
  usdAmountMinor={1999}
  ilsAmountMinor={5000}
  eurAmountMinor={1500}
  type="income"
/>
// Renders: ₪95.50 with info icon; click shows dropdown with per-currency amounts + FX rates
```

**Use when**: Summary statistics in page headers or table cells where space is limited.

---

### ~~FxRateBanner~~ (removed, MUT-79)
The floating, draggable FX panel; replaced by `FxRateReadout` in the top bar (see Layout).

---

### CurrencyBadge
**Location**: `src/components/money/CurrencyBadge.tsx`
**Purpose**: Small currency indicator.

```tsx
<CurrencyBadge currency="USD" />
// Renders: "$" badge
```

---

## Icon Components

**Location**: `src/components/icons/`

All icons are custom SVG components for consistency:

```tsx
import {
  PlusIcon,
  EditIcon,
  TrashIcon,
  SearchIcon,
  FilterIcon,
  DownloadIcon,
  UploadIcon,
  CheckIcon,
  CloseIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CalendarIcon,
  DollarIcon,
  UserIcon,
  FolderIcon,
  SettingsIcon,
  SyncIcon,
} from '@/components/icons';
```

**Usage**:
```tsx
<Button icon={<PlusIcon />}>Add</Button>
<IconButton icon={<CloseIcon />} label="Close" />
```

### Generated icons (MUT-336)

**Location**: `src/components/icons/generated/` — a second, separate barrel.
Every file in it, including `index.ts` and `types.ts`, is produced by
`npm run icons:generate` from `assets/icons/source/*.svg` (the MUT-335
canonical set) and overwritten on every run — never hand-edit anything here.
`npm run icons:check` fails on missing/stale/orphaned drift between source and
generated output. Full flow: `assets/icons/README.md`. Logic:
`scripts/icon-set.ts` (tested directly, `scripts/__tests__/icon-set.test.ts`).

These are consumed at two call sites: the `LanguageIcon` pilot in
`SettingsPage.tsx`, and `SuccessIcon` via `SaveFeedbackIcon` below. Migrating
the 16 hand-written components above, or the scattered inline SVGs (`XIcon`,
`MoreIcon`, `PlusIcon` duplicates, etc.), to the generated set is still out of
scope — nothing has swept them.

```tsx
import { LanguageIcon } from '../../components/icons/generated';
<LanguageIcon size={16} className="settings-label-icon" />
```

MUT-2132 added `QuoteIcon`, `TransactionInvoiceIcon`, `IssueDocumentIcon` and `SuggestedIcon`, each with a `…RtlIcon` drawing chosen by reading direction (never CSS mirroring). Not wired to any slot yet.

A named sub-part survives codegen as `data-part="<name>"` (never a raw `id` —
collides across repeated instances of the same icon on one page), for
`playIconFeedback` (MUT-337) to target.

### SaveFeedbackIcon (MUT-338)

**Location**: `src/components/icons/SaveFeedbackIcon.tsx`.
**Purpose**: The only call site that plays MUT-337's `playIconFeedback` against a
real icon. Wraps the generated `SuccessIcon` in a plain `<span>` carrying the
ref — the ref belongs on the caller's container, per MUT-337's own contract,
never on the generated icon itself (no codegen/forwardRef change needed).
Resolves `prefers-reduced-motion` itself via `useMediaQuery`, so every call
site gets the fallback for free.

```tsx
import { SaveFeedbackIcon } from '../../components/icons/SaveFeedbackIcon';
import { saveFeedbackPreset } from '../../lib/motion/saveFeedbackPreset';

<SaveFeedbackIcon preset={saveFeedbackPreset(profile)} />
```

`saveFeedbackPreset` (`src/lib/motion/saveFeedbackPreset.ts`) is the one
source of truth for playful-vs-restrained: `profile?.firm === true` (MUT-300's
firm switch on `/v1/me`) → restrained, everything else → playful. That includes
a BUSINESS profile without firm features (Basel, MUT-338 comment 12272) and
`undefined`, which is the legacy app: it has no firm concept (MUT-299 B11). Five call sites wire it today:
`SavedFlashAnnouncer.tsx` and `ExpenseDrawer.tsx` (legacy, always playful),
`IncomeCaptureDrawer.tsx`, `Toast.tsx`'s icon override, and `SavedNotice.tsx`
(portal, resolved by the page via `useProfile()`).

- Tests: `src/components/icons/__tests__/SaveFeedbackIcon.test.tsx`,
  `src/lib/motion/__tests__/saveFeedbackPreset.test.ts`.

---

## Component Ownership

| Component | Owner | Last Updated |
|-----------|-------|--------------|
| AppShell | Core | 2024-03 |
| TransactionDrawer | Transactions | 2024-06 |
| DataTable | Core | 2024-04 |
| All filters | Core | 2024-05 |
| Document components | Documents | 2024-08 |
| Expense components | Expenses | 2024-09 |
| Retainer components | Retainers (retired MUT-226) | 2024-10 |
| Home components | Home | 2026-03 |
| PredictiveKpiStrip | Home | 2026-03 |
| AttentionFeed | Home | 2026-03 |
| MonthActualsRow | Home | 2026-03 |

---

## Creating New Components

Before creating a new component:

1. **Check this registry** for existing similar components
2. **Check `src/components/`** directory structure
3. If 70%+ overlap with existing component, **extend it** instead
4. If new, **document it here** with:
   - Location
   - Purpose
   - Props
   - Usage example

---

## Hosted portal (`src/hosted`) — MUT-43, expenses MUT-44

The portal reuses the app's tokens, `Button`, `Badge`, `Card` CSS, `SegmentedTabs`, `SearchInput`, `Table.css`, `ThemeProvider` and the i18n core. It may not import the local data layer, hooks, shell, drawers or stores (lint-enforced) — the "hooks" ban is on the path segment, not on whose hooks they are, so the portal's own mutation hooks live under `data/`, not a `hooks/` dir (MUT-44). It also reuses the app's `src/index.css` directly (both builds already import it), which is how `components/Drawer.tsx` gets the local drawer's exact chrome without importing the local drawer component.

| Module | Exports | Used by |
|---|---|---|
| `src/lib/i18n/core.tsx` (**shared**, MUT-43) | `I18nProvider` (controlled: `translations`, `language`, `setLanguage`), `createTranslator` (`t` with `.has`), `useLanguage`, `useT`, `useDirection`, `getLocale`, `getDirection`, `detectSystemLanguage` | the app's `LanguageProvider` (context.tsx), `HostedLanguageProvider`, every `useT()` caller |
| `src/lib/i18n/plural.ts` (**shared**) | `tp` via `useTp()`, `createPluralTranslator`, `pluralKey` (CLDR forms through `Intl.PluralRules`) | portal (`hosted.auth.rateLimited`); available to the app |
| `src/components/expenses/` (**shared**, MUT-44; `RecurringAttentionList` and `recurringAttention` there are app-only, MUT-87) | `ExpenseFormFields<T>` (presentational: amount/currency/date/title/category/notes, vendor/client/project as host-supplied slots, `amountInputMode: 'number' \| 'decimalText'`, optional `dateMax` — hosted passes the ten-year ceiling, MUT-392), `expenseFormFieldsSchema`, `DECIMAL_AMOUNT` | local `ExpenseDrawer`, hosted `ExpenseDrawer` |
| `api/client.ts` | `api.*` (one function per operation, now incl. expense CRUD + categories + summary + receipt start/complete/download/delete), `request` (GET/POST/PATCH/DELETE, `idempotencyKey`/`ifMatchVersion` options), `ApiError` (`status`, `code`, `details`, `retryAfterSeconds`), `setUnauthorisedHandler`, schema type aliases | every portal hook and page |
| `format/DecimalAmount.tsx` | `DecimalAmount` (a plain `<bdi>`, MUT-109), `formatDecimal(value, currency, language)`, `isZeroDecimal` | every money cell and strip |
| `format/dates.ts` | `formatDay` (calendar date, never shifted), `formatInstant` (in the organization's zone), `formatSize`, `todayLocalISO` (MUT-44, browser-local calendar date — the expense drawer's default `occurredOn`) | views |
| `components/QueryView.tsx` | `QueryView` (loading / empty / error / populated; a view in error renders no data; a 404 re-checks `/v1/me`), `Unreachable`, `Skeleton`, `Empty` (now takes `action`) | every view |
| `components/HostedTable.tsx` | `HostedTable<Row>` (`columns`, pre-shaped `rows`, `rowKey`, `label`, optional `detail` row, optional `onRowClick` — MUT-44, opt-in, reuses `Table.css`'s `.clickable`). MUT-194 (D8/D11): with `onRowClick` the first cell's content sits in a `<button type="button" class="row-link press">` (Tab, Enter/Space; `stopPropagation` so the row's mouse click never double-fires); the `<tr>` gets no role or tabIndex. `.row-link` in `hosted.css` reads as plain cell text with the `--focus-ring` | every list; clickable in `ExpensesList`, `ConversionsList` |
| `components/FilterControls.tsx` | `ClientFilter`, `MatterFilter`, `CategoryFilter` (MUT-44), `CurrencyFilter`, `SelectFilter`, `DateFilter`, `FilterBar` (labelled) | list views |
| `components/ReadOnlyNotice.tsx` | `ReadOnlyNotice` (reads `profile.access` and `writerOfRecord`, `role="note"`) | income views |
| `components/Toast.tsx` | `ToastProvider`, `useToast` (one `role="alert"` message) | sign-out failure, download failure, expense save conflicts/network errors (MUT-44) |
| `components/Drawer.tsx` (MUT-44) | `Drawer` (title/onClose/children/footer/closeLabel; Escape + overlay-click close) on the app's `.drawer`/`.drawer-overlay` classes from shared `src/index.css` — not an import of `src/components/drawers/Drawer.tsx` | `ExpenseDrawer` |
| `components/ExpenseDrawer.tsx` (MUT-44) | `ExpenseDrawer` (create/edit; since MUT-260 on `useHostedExpenseForm` + `HostedExpenseFields`, i.e. `ExpenseFormFields` + pickers + `VendorPicker` (MUT-254) + `ReceiptUploader`, MUT-42 error-code → field/toast mapping). MUT-491: create offers `QueuedReceipts` when the caller passes `onCreated`; Save creates once (saving ref), seeds the cache and hands the files to the edit drawer (ADR-221) | `ExpensesList` |
| `components/expenseForm/useHostedExpenseForm.ts` (MUT-260) | `useHostedExpenseForm({profileId, timezone, initialValues})` (schema, defaults, labels, error labels, matter cascade, pending picks), `createExpenseBody(values)`, `updateExpenseMoney(existing, values)` (MUT-277: an edit's amount + currency, together or not at all), `hostedExpenseSchema`, `HostedExpenseFormValues` | `ExpenseDrawer`, `ReceiptReview` |
| `components/expenseForm/HostedExpenseFields.tsx` (MUT-260) | `HostedExpenseFields` (`ExpenseFormFields` + `VendorPicker`/`ClientPicker`/`ProjectPicker`; `idPrefix`, optional `hints` incl. vendor). The caller owns the `<form>` | `ExpenseDrawer`, `ReceiptReview` |
| `components/ReceiptPreview.tsx` (MUT-260) | `ReceiptPreview` (a receipt's original from one inline signed URL: image with Fit/Actual size, PDF iframe, Open full size; one refetch on an expired URL) | `ReceiptReview` |
| `components/ReceiptCard.tsx` (MUT-260) | `ReceiptCard` (gallery card: lazy signed thumbnail via IntersectionObserver, PDF tile, status chip, upload day, filed expense's vendor + amount) | `ReceiptsGallery` |
| `data/receiptQueries.ts` (MUT-260) | `useReceipts` (24/page), `useReceiptCounts`/`useReceiptsAvailability` (404/503 = off), `useReceipt`, `useReceiptDownload` (stale until expiry − 60 s), `useUploadReceipts`, `useAddReceipt`/`useDeleteReceipt` (MUT-491: moved from expenseQueries; refresh the expense and the Receipts tab), `useApproveReceipt`, `uploadErrorOf`, `nextReceiptId`, `cachedListItem` | `ReceiptsGallery`, `ReceiptReview`, `useExpensesTabs` |
| `data/receiptFileRules.ts` (MUT-260) | `checkReceiptFile` (type, 10 MB, the server's filename rule), `RECEIPT_MIME_TYPES` | `ReceiptUploader`, `ReceiptsGallery` |
| `lib/receiptSuggestion.ts` (MUT-260) | `suggestionToFormValues(ReceiptSuggestion, {currencies})` (pure; string amounts), `minorDigitsToDecimal`, `isoExponent` | `ReceiptReview` |
| `pages/views/ReceiptsGallery.tsx`, `ReceiptReview.tsx` (MUT-260) | Expenses › Receipts gallery (To review/Filed/All, Upload receipt) and the review page (preview beside the prefilled form, Approve, Next receipt, Filed view) | routes `/expenses/receipts`, `/expenses/receipts/$receiptId` |
| `components/VendorPicker.tsx` (MUT-254) | `VendorPicker` (`EntityTypeahead` on `useVendorSuggestions` — debounced `GET /v1/vendors`; free text, typed text kept on Enter as "New vendor", alias hint; `onPick` gives the drawer `lastCategoryId` to prefill an empty Category) | `ExpenseDrawer` |
| `components/ClientPicker.tsx`, `ProjectPicker.tsx` (MUT-44) | `EntityTypeahead` fed by the read-only `useCustomerDirectory`/`useProjectDirectory`; no create-new branch (MUT-42 D6: existing org records only) | `ExpenseDrawer` |
| `components/ClientBusinessDetails.tsx` (MUT-642) | The client's VAT/company number and address card; `useBusinessLookup` fills the registry name and an empty address, `useUpdateCustomer` saves (If-Match); `completeNumber()` (customerQueries) reads 9 digits | `ClientDetailPage` |
| `pages/invoicing/InvoicingSetupPage.tsx` (MUT-646) | You › Profiles › Invoicing: the intro cards, then `Letterhead` (the numbered regions are the steps) beside the open step's form (`InvoicingSteps.tsx`); progress from `useIssuingSetup` (`data/issuingQueries.ts`) | router `/p/:id/you/invoicing` |
| `components/InvoicingEntryRow.tsx` (MUT-646) | The way into the invoicing setup; shown when `GET /v1/issuing/setup` answers or (MUT-1296) the invoice inbox serves the profile; sub-line «In another system» while the profile issues elsewhere | `ProfileSheet` (was `YouProfiles`) |
| `components/IssueDocumentDrawer.tsx` (MUT-570) | Issue a document: client, type, lines, payment, live preview totals, draft PDF; `IssueStart` prefills (receipt for a tax invoice, credit note, similar, a client) | `IssuedDocumentsPage`, `IssuedDocumentPage` |
| `components/AttachExternalInvoiceDrawer.tsx` (MUT-647) | Attach an invoice issued elsewhere: choose or drop the file, the server reads it, confirm or correct (amount mismatch said, never blocking); an attached one opens its file or is removed | `ExternalInvoiceColumn` |
| `components/ExternalInvoiceColumn.tsx` (MUT-647) | `useExternalInvoiceColumn`: the Document column (Attach / Issued elsewhere), the row file drop, and the drawer, where issuing is on | `ReceivablesList`, `PaymentsList` |
| `pages/views/IssuedDocuments.tsx` (MUT-570) | Documents › Issued list and the document page; `docTypeIcons.tsx` maps each type to its M icon | router `/p/:id/documents/issued[/:documentId]`, `ClientDetailPage` |
| `components/ReceiptUploader.tsx` (MUT-44) | `ReceiptUploader` (start → PUT the signed URL → complete; PDF/JPEG/PNG, 10 MB, 10-receipt cap counting only READY). Signed out (MUT-287) the server signs `local-blob:` and the file goes to this device (`localFiles.put`); download passes the filename. MUT-491: uploads one at a time, each listed until it lands (failed: Upload again, Remove, no toast); `incoming` files from a new expense, `onIncomingSettled(failedNames)` once. MUT-1328: `canRefile` shows `ReceiptRefileMenu` beside Delete | `ExpenseDrawer` (edit mode) |
| `components/ReceiptRefileMenu.tsx` (MUT-1328) | `ReceiptRefileMenu`: Move on a receipt row, a `usePopover` menu with Back to To review, a filter and the profile's other expenses (first page of `useExpenses`); `useRefileReceipt` (receiptQueries) refreshes both expenses, the list and the library | `ReceiptUploader` |
| `components/ReceiptPickButton.tsx` (MUT-491) | `ReceiptPickButton` (hidden multi-file input, `checkReceiptFile` per file, first problem toasted, files past `room` named with FSI isolates), `QueuedReceipts` (a new expense's picks with Remove, controlled; MUT-895: a `role="group"` named by its Receipts heading, as is `ReceiptUploader`'s section), `MAX_RECEIPTS_PER_EXPENSE` | `ReceiptUploader`, `ExpenseDrawer` (create) |
| `data/receiptUpload.ts` (MUT-491) | `uploadReceiptFile({ start, complete, remove }, file)` (one cleanup rule: delete after a failed PUT or a 4xx complete), `uploadExpenseReceipt`, `uploadLibraryReceipt`, `putToSignedUrl` (moved from expenseQueries) | `receiptQueries.ts` |
| `data/download.ts` (MUT-287) | `downloadNavigator.open(url, filename)` (signed URL: top-level navigation; `local-blob:`: object URL + `<a download>`), `localFiles.put`/`read` (the local backend's receipt files) | `ReceiptUploader`, `DocumentsList`, `expenseQueries.putToSignedUrl` |
| `components/expenseApiErrors.ts` (MUT-44) | `applyExpenseApiError` (MUT-42's `VALIDATION_FAILED`/`CONFLICT` reasons → `setError(..., {type:'manual'})` or a toast) | `ExpenseDrawer` |
| `components/Brand.tsx`, `Icons.tsx` | `Wordmark`, `LanguageSwitch` (explicit, persisted), `InfoIcon`, `AlertIcon`, `LockIcon` | sign-in, shell |
| `shell/` | `HostedShell` (MUT-426, ADR-195: the floating chrome, Reports corner icon → the pill of four destinations lit by `destinationOf` → `YouIsland`, over `<main>`), `destinations` (MUT-424, ADR-192: `DESTINATIONS`, `destinationOf`, `destinationPath`, `NO_DESTINATION`; pure), `YouIsland` (MUT-426: the profile name + ringed avatar, a link into You with `from`/`back`, lit on You; `RING_COLORS`, `ringColorOf`), `pageMotion` (MUT-426 D6: `depthOf`, `pageMotionOf`, `viewTransitionOption`, `supportsViewTransitionTypes`; pure), `youRoutes` (`YOU_PARTS`, `youPath`, `isYouPath`, `sectionOf`, `parseYouSearch` with `from` and `back`, `switchTarget`, `islandTarget`), `initialsOf`, `usePopover` (the portal's twin of `useMenuButton`, which it may not import; groups use it) | `ProfileLayout` |
| `pages/you/` (MUT-425, ADR-187; MUT-1389) | `YouPage({ part, profile, search })` with `YouAccount`, `YouNotifications`, `YouApp`, `YouHelp` (Guides; MUT-1384 adds Ask and Your questions): the person's page; every row opens the shell's drawers by URL key. `YouProfiles` is gone: its rows are `ProfileSheet` | router (`/p/:id/you…`, `/you…`) |
| `shell/NotificationBell.tsx`, `notifications/notificationRules.ts`, `notifications/notificationQueries.ts` (MUT-2084) | `NotificationBell()`: the header bell (`hp-bell`, `aria-haspopup=dialog`) with an unread dot from `/v1/me.notificationsUnread` (`useDotPhase`), nothing without `business_home` or signed out; its list (popover, bottom sheet on a phone) from `useNotifications`, rows open `destinationOf(item)` and `useMarkNotificationRead` clears the dot. `bell_opened` / `bell_item_opened` via `analytics/bellAnalytics.ts` | `HostedShell` |
| `shell/places.ts`, `shell/nav/`, `pages/business/` (MUT-2540, ADR-757) | `placesFor(facts)`, `placeOf(pathname)`, `PAGE_BUILT` (one line per page still to come), `deskPlacesFor`; `PortalNav({ profile, add })`; `navSwitchTarget(pathname, target, features)`; `useCameFrom('settings' \| 'profile', fallback)` for a Back that returns; `useBusinessBack(fallback)` for a page opened from Business; `useProfileRows(profile)` (the settings page's rows, shared with Business) | Portal, `portal_nav` on |
| `pages/waiting/`, `data/waitingQueries.ts` (MUT-2542, ADR-758) | `WaitingPage`, `DeskWaitingPage`; `WaitingFilters`, `WaitingSections` (the list beside the open section), `SectionHead` (heading; with `bulk` the marking bar), `PlainSection`, `NextOffer`, `WaitingStates` (shared by both); `MarkSection` (To issue, To attach, Needs receipt: rows ticked and marked, the older group); `sectionRules.ts` (order, open section, what a mark takes), `waitingIcons.tsx`; `useWaitingSection(profileId, source)`; `useWaitingOn()`, `useWaitingList(profileId, enabled)`, `useDeskWaitingList(enabled)` (null where accountant access is off); `useWaitingDoor()` (an old list's address to the page and its filter); `doorOf` / `deskDoorOf` (where a source's row opens). `ExpenseDrawer({ decision })` draws an approver's answer in place of Save | Portal, `portal_nav` on |
| `pages/unassigned/`, `data/unassignedQueries.ts` (MUT-2547, ADR-762) | `UnassignedPage`, `UnassignedDrawer` (one file or the selected ones), `PickParty` (customers and suppliers in one list, best matches first), `NewParty`; `useUnassignedPlace(profile)`, `useUnassignedCount(profileId, enabled)`, `useFileActions(profileId)` (many files, held until Undo goes, what failed on the row), `useMarkUnknown(profileId)` | Portal, `portal_nav` on |
| `pages/quotes/`, `data/quotePlaceQueries.ts` (MUT-2545, ADR-764) | `QuotesPage`, `QuoteRounds` (a quote's rounds on its page), `ReplacedRound`; `quotesRules` (`parseQuotes`, `newRoundStart`, `deliverFirstStart`, `draftStart`); `useQuotesPlace(profile)`, `useQuotes`, `useQuoteRounds`, `useSaveQuoteDraft`, `useDeleteQuoteDraft` | Portal, `portal_nav` on |
| `shell/search/`, `analytics/searchAnalytics.ts` (MUT-2546, ADR-765) | `PortalSearch({ profile, model, icon })` (the top bar's button, `/` and the panel), `FoundHost({ profile })` (`?found=<kind>:<id>`, a record's drawer over any page), `usePortalSearch(typed, scope, kind)`; `searchRules` (`scopesOf`, `targetOf`, `pagesMatching`); `searchReturn` (focus and Escape back) | Portal, `portal_nav` on |
| `pages/income/incomePlace.ts`, `pages/expenses/expensesPlace.ts` (MUT-2539, ADR-763) | `incomeFiltersOf(search)` / `incomeSearchOf(filters)` / `incomeQueryOf(filters)` and `expensesFiltersOf` / `expensesSearchOf` / `expensesReads` / `expensesTotals`: an address, old ones included, to filters and back | `IncomeListPage`, `ExpensesListPage` |
| `components/{MoneyTotals,FilterToggle}.tsx`, `FilterControls` `PickFilter` (MUT-2539) | `MoneyTotals({ lines, testId })`, one line per currency; `FilterToggle({ label, on, onChange, testId })`; `PickFilter({ label, value, options, onChange })`, options a Map by id | Income, Expenses |
| `data/useIssuedBulkSend.ts` (MUT-2539) | `useIssuedBulkSend(profileId, { body, selectedCount, onSent })`: dry run, confirm, send | Income's list, the issued documents table |
| `pages/client-books/deskPlace.ts` (MUT-2543, ADR-761) | `useDeskPlace()` (the desk's filters and order, in the address), `useDeskReturn()` (the search a back link to the desk carries), `useKeptScroll(list, ready)`, `forgetDeskPlace()` | The desk, a client's book and details, Conversations |
| `pages/client-books/{ClientPeriodStrip,ClientBookPanel,DeskRowActions}.tsx`, `messages/NewConversationDrawer.tsx` (MUT-2543) | The VAT period in a client's book with the next client; the desk's drawers over a book; a desk row's actions, wide and narrow; pick a client to write to | Desk and client's book |
| `shell/create/` (MUT-2541) | `PlusMenu({ profile })`, `createGroupsFor(facts)`, `CreateHost({ profile })` (the form named by `?create=`), `CreateLayer({ profile })` (the same on a page outside the profile). A new entry: an id in `createEntries.ts`, its icon, its case in `CreateHost`, its word under `hosted.nav.create` | Portal, `portal_nav` on |
| `shell/SpecialCorner.tsx`, `shell/specialItems.ts`, `shell/quickEntries.ts`, `shell/useQuickEntryFacts.ts` (MUT-1430, ADR-486; MUT-1935) | `SpecialCorner({ profile, first? })`: the ✦ corner (butter, `aria-haspopup=menu`) and its menu (`?special=1`): the Add tiles three across (`quickEntriesFor(facts)`, the phone's rules: hidden, never greyed; `quickEntryTarget` opens each drawer, Issue document over the page by `?issueDocument=1` in `IssueOfferProvider`), then the rows (icon and name; `specialItems(profile)`, `specialPath(profileId, id)`). `quick_entry_completed` via `analytics/quickEntryAnalytics.ts` (`startQuickEntry`, `markQuickEntrySaved` from the drawers, `useQuickEntryCompletion`). Never a page | `HostedShell` |
| `pages/views/incomeTabs.ts` (MUT-1430) | `incomeTabsFor(facts, t)` (pure) and `useIncomeTabs()`: Owed · Invoices · Received · To issue · Documents | `OverviewPage`, `InvoicesPage`, `PaymentsPage` |
| `shell/ProfileChip.tsx`, `shell/ProfileSheet.tsx`, `shell/profileSwitch.ts` (MUT-1389, ADR-472) | `ProfileChip({ profile, glance })` (a dialog button, `●` name `▾`), `ProfileSheet({ active })` (`?profiles=1`: profiles with one mark, This profile, New and Manage profiles), `switchTarget(pathname, targetId, target)` (keeps the section); `profileMarkOf` in `data/profileRules.ts` | `HostedShell`, Sharing/Employees/Invoicing back links (`profileSheetPath`) |
| `components/YouRows.tsx` (MUT-425) | `RowGroup`, `RowButton` (`inert` = focusable but does nothing, `current`, `tone`), `RowLink` (new tab), `RowNavLink` (MUT-424: a router link row with a bidi-mirrored ›; MUT-527: `search` for deep links), `RowSwitch` (`role=switch`; MUT-462: `sub`, `busy`, `inert`), `RowNote` | You page, `MalafatRows`, `UsageSwitchRow`, `AppDownloadRows`, the operator account page (MUT-461/462) |
| `components/ProfileKindLine.tsx` (MUT-425, eng D9) | the kind and shared cue under a profile's name (`useProfileKind`) | You › Profiles, Manage profiles |
| `components/ProfileLogo.tsx` (2026-11-28) | the profile's issuer logo (MUT-646) at 28px before its name; reads `GET /v1/issuing/setup` `hasLogo`; nothing when signed out, personal, or without a logo | You › Profiles, Manage profiles |
| `session/` | `meQuery`, `profileKey(id, …)`, `useMe`, `useProfile`, `AuthGate`, `HomeRedirect`, `CaptureRedirect` (MUT-111, shares `FirstProfileRedirect` with `HomeRedirect`), `ProfileLayout`, `SessionBridge`, `endSession`, `useSignOut`, `safeNext`, `announceSignedOut` / `onSignedOutElsewhere` | router |
| `data/queries.ts` | query hooks (`useOrganizationSummary`, `useCustomerSummary`, `useCustomer`, `useCustomerDirectory`, `useProjectDirectory`, `useReceivables`, `usePayments`, `useAttachments`), `useCursorList` (exported for reuse), filter models and parsers | views, router, `data/expenseQueries.ts` |
| `components/ConversionDrawer.tsx` (MUT-161, edit/delete MUT-194) | `ConversionDrawer` (`mode?: 'create' \| 'edit'`, `conversionId`, `onDeleted`; two legs + implied rate; edit prefills from `useConversion`, PATCHes both legs at the loaded version, on 409 refetches and refills via a reset effect keyed on id + version; Delete confirms with `hosted.conversions.drawer.deleteConfirm` naming both legs via `formatDecimal`; a load error shows `Unreachable`) | `ConversionsList` |
| `components/conversionFormSchema.ts` (MUT-161, JOD MUT-194) | `conversionFormSchema` (USD/ILS/EUR/JOD, per-leg decimals by `currencyExponent`, SAME_CURRENCY), `CURRENCY_OPTIONS`, `impliedRate` | `ConversionDrawer` |
| `data/conversionQueries.ts` (MUT-161, MUT-194) | `useConversions`, `useConversion`, `conversionKey`, `useCreateConversion`, `useUpdateConversion`, `useDeleteConversion` | `ConversionsList`, `ConversionDrawer` |
| `data/expenseQueries.ts` (MUT-44) | `useExpenses`, `useExpense`, `useExpenseCategories`, `useCreateExpense`/`useUpdateExpense`/`useDeleteExpense` (receipt hooks moved to receiptQueries in MUT-491) | `ExpensesList`, `ExpenseDrawer` |
| `pages/views/` | `OverviewPage`, `ClientsPage`, `ClientDetailPage`, `ReceivablesList`/`Page`, `PaymentsList`/`Page`, `DocumentsList`/`Page` (lists take `fixedCustomerId` for client tabs), `ExpensesList`/`Page` (MUT-44), `StatusBadge`, `ShowMore`, `PageHeader` (MUT-424: `back?: { to, label }`), `useBackTo(destination)`, `NoMatch` | router |

### Portal sign-in request link (MUT-188)
**Location**: `src/hosted/pages/auth/SignInPage.tsx` (no new component)
**Purpose**: Under the "Can't sign in?" help line, a second `.hp-help` paragraph: "No account? Request one" → the landing's public `/hosted` page, same tab, the only link on the page, underlined (axe `link-in-text-block`: colour alone doesn't distinguish a link in running text). The address is `__HOSTED_OFFER_URL__` (hosted build only, from `MUTABA3A_PUBLIC_ORIGIN` + `HOSTED_OFFER_URL`), read at render time through a typeof guard (`hostedOfferHref()` in the page), so nothing renders where no build set it (Vitest). `hosted.html`'s `referrer=same-origin` keeps `?next=` paths off the landing host. Strings: `hosted.auth.request.{lead,link}`.
**Tests**: `src/hosted/session/__tests__/auth-states.test.tsx` (S3 zero links without the global; S3b EN/AR with it), `scripts/__tests__/vite-config.test.ts`, `scripts/__tests__/brand-head.test.ts`; QA `@portal.signin.request-link`.

### Portal income writes (MUT-133)

| Unit | Purpose |
|---|---|
| `data/roleAccess.ts` `destinationsFor`, `mayOpenPath`, `roleLandingPath`, `maySeeExpenseGroups`, `mayMoveReceiptsFrom`, `maySeeMembers`, `mayExportRecords` (MUT-305) | What a firm role sees (DR2: a SUBMITTER's portal is Expenses only); reads `/v1/me` `role`, never decides access (the server does). Views never branch on `role` themselves. | `HostedShell`, `ProfileLayout`, Expenses tabs, receipt Move, You › Profiles, Your data |
| `data/incomeAffordances.ts` `incomeAffordancesFor(profile)`, `isSettleable(receivable)` | The one gate for portal income writes (personal profile only; `kinds`, `customer`, `canSettle`) and which rows the settle route accepts. Views never branch on `isPersonalDefault` themselves. |
| `data/attemptKey.ts` `useAttemptKey()` / `createAttemptKey()` | Idempotency-Key per save attempt (see PATTERNS). Used by income, settle, expense and conversion creates. |
| `data/incomeQueries.ts` `useReceivable`, `useCreateIncome`, `useSettleReceivable`, `settleMutationKey` | Fresh receivable read; income/settle writes that invalidate receivables, payments, the receivable and summaries. |
| `data/filters.ts` `parseIncomeDrawer`, `splitIncomeDrawer`, `parseReceivablesPage`, `parsePaymentsPage` | `?newIncome=` / `?settle=` URL state, parsed beside list filters. |
| `components/incomeForm.ts` `parseIncomeAmount`, `minorToDecimal`, `incomeFormSchema`, `toCreateIncomeRequest`, `settleLine`, `INCOME_CURRENCIES`, `PAYMENT_METHODS` | Income form logic; messages are i18n keys. |
| `components/incomeApiErrors.ts` `mapIncomeError`, `mapSettleError` | Server reasons → inline field errors or a toast (+ re-read hint for settle). |
| `components/IncomeCaptureDrawer.tsx` | Add income (fast path + More details, SegmentedControl kinds/method, Saved status). |
| `components/RecordPaymentDrawer.tsx` | Record payment (title with what's left, live line, honest note, skeleton, race handling). |
| `components/MoneyQuestion.tsx` (MUT-2560, MUT-2829) | A question over a form about money that may be the same: a title that takes the focus, rows with an amount and one button each; the drawer's own button means none of them. Used by `LookalikeQuestion` and `RecordedMoneyQuestion`. |
| `components/SettleClientDrawer.tsx` `SettleClientDrawer` (MUT-1025) | Record payment for several of a client's Owed entries in one currency: amount first, oldest first, per-row outcome, excess blocked, 409 re-read, per-entry document toast. Mode `record`; MUT-412 adds `apply`. |
| `SettleClientDrawer` apply mode (MUT-412) | The same drawer with received money as its source (`applyPayment` in the URL, source switch above the amount): fixed amount, no date or method, `allowRemainder`, `POST /v1/payments/{id}/apply`. `LedgerCard` takes `loose` for the "not yet applied · Apply" pill. Hooks `useUnappliedReceived`, `useApplyPayment`. |
| `components/SettleFields.tsx` `SettleFields`, `SettleFooter` (MUT-1025) | Paid on, Method and the one document control, and the Cancel / Save footer, shared by both Record payment drawers. |
| `data/lumpSumAllocation.ts` `orderForSettle`, `allocateLumpSum`, `rowOutcome`, `isFutureEntry` (MUT-1025) | Pure split of one payment across entries, minor units; `allowRemainder` for applying received money. The phone (MUT-411) mirrors its golden table. |
| `data/incomeQueries.ts` `useOpenEntriesFor`, `useSettleBatch`, `SETTLE_CLIENT_LIMIT` (MUT-1025) | A client's open entries in one currency of one origin (200 max), and the lump-sum write. |
| `components/IncomeDrawerHost.tsx` `IncomeDrawerHost`, `focusAfterSettle`, `SETTLE_BUTTON_ATTR` | The drawers a page mounts; focus rule after a full payment. |
| `components/Toast.tsx` `show(message, { tone: 'info' })` | Info tone in a persistent polite live region; message-only calls keep the error alert. MUT-91 extends the same options object. |
| `components/HostedTable.tsx` `Column.stickyEnd` | Pins a column to the inline end (row actions on narrow windows). |
| `components/HostedTable.tsx` `linkColumn`, `canOpen` (MUT-224, eng review R5) | `linkColumn` picks which column's cell hosts the row-link (default: first; Payments uses `received` because its first cell is the expander). `canOpen(row)` false: no row-link, no `clickable`, no click handler. Inner buttons that must not open the row call `stopPropagation`. | `PaymentsList`, `ReceivablesList` |
| `components/RedateDrawer.tsx` (MUT-224) | `RedateDrawer` (`kind: 'owed' \| 'payment'`, `profile`, `id`, `onClose`, `onOpenPayment`, `onSeePayments`): date-only edit at the loaded version; refill on a new version (render-time adjustment); payment lines for a settled entry via `usePaymentsForEntry` | `IncomeDrawerHost` |
| `data/incomeAffordances.ts` `redateAffordancesFor`, `canRedateOwed`, `canRedatePayment` (MUT-224) | Profile-level re-date gate (owned + capture/payments write) and the row checks (ADJUSTMENT not VOID; own POSTED capture) | Receivables, Payments, Client detail, `IncomeDrawerHost` |
| `data/incomeQueries.ts` `usePayment`, `usePaymentsForEntry`, `useRedateOwed`, `useRedatePayment` (MUT-224) | One payment read fresh; a settled entry's payments (first 50 of the client, TD-145); the two date PATCHes, invalidating income lists, records and summaries | `RedateDrawer` |
| `components/CorrectionPane.tsx` `CorrectionPane` (MUT-453) | `mode: 'reverse' \| 'reduce' \| 'cancel'`, `profile`, `record`, `onBack`, `onDone`, `onReread`: a required reason, Reduce's amount with "left after this", danger confirm, attempt Idempotency-Key, `mapCorrectionError` | `RedateDrawer` |
| `data/incomeAffordances.ts` `canReversePayment`, `canCreditOwed`, `canOpenPayment`, `canOpenOwed`, `isCancelledOwed`, `hasCredits` (MUT-453) | Correction gate (owned && writable && payments read-write, person-recorded rows only); which rows open their drawer (date, correction or history; an undone capture never); the Cancelled label; exact minor-unit compares | `RedateDrawer`, `PaymentsList`, `ReceivablesList` |
| `data/incomeQueries.ts` `useReversePayment`, `useCreditReceivable`, `useReceivableCredits` (MUT-453) | Reverse / credit (invalidate every income figure, credits included); an Owed's credits for its drawer | `CorrectionPane`, `RedateDrawer` |
| `components/incomeApiErrors.ts` `mapCorrectionError` (MUT-453) | CREDIT_EXCEEDS_OUTSTANDING → the new maximum under the amount + re-read; ALREADY_REVERSED / changed / gone → toast + re-read | `CorrectionPane` |
| `components/ClientPicker.tsx`, `ProjectPicker.tsx`, `components/ui/EntityTypeahead.tsx` `id` prop | Lets a `<label htmlFor>` name the typeahead input. |
| `format/dates.ts` `todayInZone(timeZone, now?)` | Today's calendar date in an IANA zone; browser-calendar fallback for an unknown zone. |

### Profile management (MUT-183, ADR-037 amendment)

| Unit | Purpose |
|---|---|
| `shell/ProfileDrawers.tsx` | Mounts the create/manage/edit drawers for every page (ADR-008, URL-driven: `?newProfile=`/`?manageProfiles=`/`?editProfile=<id>`). Its `go()` merges the shell's own keys back into the URL rather than replacing it — the pattern `router.tsx`'s `useReplaceSearch` now also follows (qa-reconcile fix, see PATTERNS). |
| `components/ProfileCreateDrawer.tsx` | New profile: name/type (required radio cards, `ProfileTypeCards`)/currency/timezone (browser-prefilled fact row, Change reveals the select); attempt-scoped Idempotency-Key (`data/profileQueries.ts`'s `createAttempt`); disabled + "N of M" explanation at the owned-profile cap. |
| `components/ProfilesManageDrawer.tsx`, `ProfileEditForm.tsx` | One drawer, list → edit pane. The list (`hp-profile-row`) shows every profile in `me` order; owned rows are clickable, Malafat/firm rows show their reason instead. The edit pane snapshots `version` at open (`If-Match`), renames/changes currency directly, and a type change runs an inline confirm step (inline in `ProfileEditForm`, its `step: 'confirm'` — there is no separate `TypeChangeConfirm` component) against the server's uncategorized-expense preview before PATCHing. MUT-373: the pane runs form → `ProfileOwnersSection` → `FirmRequestSection` (DR1); the list closes on a leave (DR4) and ignores close while a leave/removal is pending (DR5). |
| `data/profileKind.ts` `isBusinessProfile(profile)` (MUT-2031, ADR-644) | The portal's one test for a business profile: `type === 'BUSINESS'`, or an owner-less firm (type null) the server calls `business`. The twin of the server's `isBusinessProfile` and the phone's `isBusinessBooks`. Use it, never `type === 'BUSINESS'` alone, in new code | `taxIdentityRules.ts`, `ProfileEditForm`, `ProfilePage` |
| `data/profileRules.ts` `canCreateProfile`, `profileEditability`, `profileKindKey`, `changedFields`, `firmRequestState` | The one source for "can this profile be created/edited here, and why not" and the switcher/Manage-list sub-line text (`profileKindKey`), so the two surfaces can't disagree. `profileEditability`'s non-owned reason is `'OPERATOR'` since MUT-300 D5. `firmRequestState(profile)` → `hidden \| offer \| requested` (MUT-300): only an owned, non-built-in Business profile with firm features off; hidden when an older server sends no `firm`. |
| `components/FirmRequestSection.tsx` `FirmRequestSection({ profileId })` | MUT-300 (DR1): the owner's "Use this profile for a firm" section at the foot of `ProfileEditForm`, outside its form. Reads the profile from `useMe()` (not the pane's opened copy), so Requested shows from the same source a reload would; `useRequestFirm(profileId)` (`data/profileQueries.ts`) sends an attempt-scoped Idempotency-Key and re-reads `ME_KEY`. Errors show an inline `ProfileBanner`. |
| `components/FirmOnBanner.tsx` `FirmOnBanner()`, `data/firmBanner.ts` | MUT-300 (DR5): one dismissible `.hp-banner-info` note on the Overview while `profile.firm`. The dismissal lives in localStorage under `firmBannerKey(userId, profileId)` (`mutaba3a-firm-banner:<user>:<profile>`), read/written in try/catch (the `UsagePrompt` precedent); blocked storage still shows it and Dismiss lasts for the page. Firm tickets that need a "firm on" note reuse it rather than adding another. |
| `components/SecurityAlertNotice.tsx` `SecurityAlertNotice()` | MUT-1152 (MUT-1151, ADR-420): the newest unseen Me `securityAlerts` entry as the first `LandingNotices` notice, `.hp-banner-warning` + `AlertIcon`, `role="alert"`; one line (`hosted.securityAlert.<kind>`), Change password (the account drawer) and It was me (`POST /v1/me/security-alerts/seen` with the newest `at`, then Me refetches; a failure brings it back). Unknown kinds are not shown. |
| `components/ProfileOwnersSection.tsx` `ProfileOwnersSection({ profileId, onLeft, onBusyChange, onLeaveConfirmChange })` | MUT-373 (ADR-163): who owns a Business profile, in its edit pane. Rows reuse `hp-profile-row` (DR9); the creator's Remove per row, a co-owner's Leave at the foot (AD1); in-place `hp-confirm` naming the person/profile (AD2/AD3); `useRemoveProfileOwner` attempt key, pending lock, 404-as-done via `mapOwnerError` (DR5); exit-then-forget with focus handoff (DR6); the add-a-partner mailto (`data/partnerMail.ts` `mailtoFor`, DR14). Reads the profile from `useMe()`; hidden in local mode. |
| `data/profileRules.ts` `sharedWith`, `ownerLabel`, `isShared`, `createdBy`, `ownerActions`, `ownersSectionVisible`, `coOwnsOthersProfiles` | MUT-373: every co-owner rule the portal shows, from `profile.owners` (never a column). `createdBy` treats an older server's owned profile (no `owners`) as the viewer's. |
| `data/useProfileKind.ts` `useProfileKind(profile, viewerId)`, `listOfNames` | MUT-373 (DR12): the switcher/Manage-list sub-line, with "· Shared with …" from `Intl.ListFormat` in the reader's language. Replaces `t(profileKindKey(...))` at both call sites. |
| `data/firmRequestLine.ts` `requestedLine` | MUT-373 (DR13): "Requested by {name}" / "You requested this" / the plain line from an older server. |
| `session/lostAccess.ts` `useLostAccess` | MUT-373 (DR3): remembers the profile open in this tab; `ProfileLayout` redirects to the personal profile with a named banner when it drops out of `/v1/me`. `forget(id)` on a deliberate leave; reset on sign-out. |
| `format/timezones.ts` `browserTimezone`, `timezoneOptions` | Browser-detected IANA zone for the create drawer's prefill; `Intl.supportedValuesOf` with a `[zone]` fallback when unsupported, so an unlisted zone is still offered. |
| `format/currencies.ts` `HOSTED_CURRENCIES`, `HostedCurrency` | The one portal currency list, `satisfies readonly Currency[]` so a server-side addition fails typecheck here instead of silently excluding a currency. Shared by `FilterControls`, `ExpenseDrawer` and the profile forms (not yet `incomeForm.ts` — TD-125). |
| `api/client.ts` `apiErrorReason(error)` | The one `details.reason` string extractor, replacing three near-identical inline reads in the expense/conversion/income error mappers (`fieldOf` is not yet shared the same way — TD-125/TD-136). |

### Account menu (MUT-237, ADR-037 amendment)

| Unit | Purpose |
|---|---|
| `shell/AccountDrawers.tsx` | Mounts account-level drawers (`?changePassword=`), a sibling of `ProfileDrawers` so account concerns don't grow that one's unrelated scope; same `go()`/URL-merge pattern, same `ProfileDrawerSearch` key registry (one shared overlay-key set every page's `useReplaceSearch` already carries forward). |
| `analytics/portalAnalytics.ts` (MUT-155) | `usePortalUsage` (zustand: `choice` `on`/`off`/`null`/`unavailable`, `owner`), `syncPortalUsage(userId)`, `choosePortalUsage(choice, prompt)`, `endPortalUsage()`, `trackPortal(event, props)`. The only portal module that loads posthog-js (lint-enforced); it loads the SDK and `lib/analytics/posthogConfig` together, lazily, after a yes. |
| `consent/ConsentAsk.tsx` `ConsentAsk({ entry, onAnswer, over?, busy?, lead?, inline? })`, `consent/useUsageAsk.ts`, `consent/catalog.ts` (MUT-1115, replaces `UsagePrompt`) | The consent engine's drawer (portal form B): a non-modal `aside` from the inline-end edge (a bottom panel under 600px), art, title, ✓ and ✗ lists from the catalog, two equal buttons; only an answer closes it. Shown by `HostedShell` on Home when the server's `consents` says ask. MUT-1253: plain `points` (an agreement) render as a plain list; art and lists only when the entry has them; `over` lifts it above a drawer (z 220); `busy` disables both buttons. MUT-1647: `lead` is one muted line above the title (the Home ask's count); `inline` draws it as a card in the page's flow (the signup step). |
| `consent/useReceiptAiAgreement.tsx` `useReceiptAiAgreement({ source, onError })` → `{ request, refused, sheet }`, `isAgreementRefusal(error)`; `catalog.ts` `RECEIPT_AI_AGREEMENT`, `acceptedNow(entry, consents)` (MUT-1253) | The AI reading agreement before turning AI reading on: `request(turnOn)` turns on at once when /v1/me `consents` holds a yes to the current `receipt_ai`, otherwise opens `ConsentAsk` (portalled to `body`, `over`); Agree records the yes then calls `turnOn`; Not now sends nothing; `refused` (a 409 AI_AGREEMENT_REQUIRED) asks again. Used by `ReceiptAiSwitchRow` (`settings`) and `ReceiptAiOffer` (`prompt`). |
| `components/UsageSwitchRow.tsx` (MUT-155; was `UsageMenuItem`, MUT-425) | "Share anonymous usage" switch on You › App; absent on a build with no key. |
| `components/ChangePasswordDrawer.tsx` | Current + new password, reusing `setupLink.ts`'s `passwordProblem`/`NEW_PASSWORD_POLICY` and field shape (visible rule hint, inline refusal before any request). A wrong current password is a banner (account doesn't recognise it), not a field error. |

## Hosted API modules (`server/src`) — reusable across milestones

| Module | Purpose | Reuse |
|---|---|---|
| `pagination.ts` | keyset cursor encode/decode, limit parsing, in-memory comparators | every list route and store |
| `if-match.ts` | `ifMatch()` middleware → `c.get('expectedVersion')` | every PATCH on a versioned record |
| `routes/shared.ts` | `errorResponses`, `conflictResponse`, `validationResponse`, `notFoundResponse`, `IdempotencyHeaderSchema`, `requireConnectedIntegration`, `toPageRequest`, `encodeNextCursor`, `referencesByEntity`, `versionMismatch` | all `/v1` routes |
| `import/plan.ts`, `import/preview-token.ts` | pure batch planner + preview proof | M2 import; template for M3 previews |
| `idempotency.ts`, `auth/middleware.ts` (`requireScope`) | M1 | every write / every route |
| `smoke.ts` | post-deploy checks over injected fetch | `deploy.sh`, CI |
| `dates.ts`, `vat.ts`, `preview-token.ts` | organization-timezone calendar math and payment terms; VAT math; generic preview proof | every financial route (M3+) |
| `agreements/schedule.ts`, `agreements/supplement.ts`, `agreements/status.ts`, `agreements/compose.ts`, `agreements/posting.ts`, `agreements/create.ts` | installment split; supplement distribution; item status; context/rate/treatment resolution; lazy posting (incl. healing unposted IMMEDIATE, M8); `composePreview` + `createAgreementFromPreview` + `agreementDetail` (M8: one creation path for the agreement route and the fee-proposal approve route) | agreements, installments, retainers, receivables, fee-proposals routes; M4 payments read statuses (now credit-aware) and posting |
| `retainers/schedule.ts` | chargeable months with end/cancel rules | retainers routes, reconcile |
| `payments/allocate.ts`, `payments/credit.ts`, `payments/numbering.ts`, `payments/preview-token.ts` | allocation validation + strategies + resulting balances; credit VAT split; payment numbers; balance-covering preview token | payments, receivables (credits) routes; M6 summaries will reuse `outstandingOf` and the balance shapes |
| `routes/operations.ts` | `GET /v1/operations/{key}` over `idempotency.get` | any client reconciling a lost response |
| `auth/users.ts` (MUT-37) | `normalizeEmail` (trim + NFKC + lower-case), `generateOneTimePassword` (24 base64url chars), `PasswordHasher` port + `createArgon2Hasher`, `ARGON2_MINIMUMS` (OWASP profile 1, enforced by `config.ts`) | MUT-38 sign-in verifies with the same hasher and normalises emails the same way; `generateOneTimePassword` feeds sign-in's dummy hash and the demo seed's self-set password (no operator sees one since MUT-235) |
| `routes/admin-users.ts` (MUT-37) | operator user/membership routes; `audit()` appends one ADMIN event per member organization; MUT-235: `issueSetupLink()` (create and `/setup-link` issue one-time links; `lock`) | the only way to create or change a portal user |
| `auth/account-setup.ts` (MUT-235, ADR-088) | `SETUP_LINK_POLICY` (72 h, 1–720), `NEW_PASSWORD_POLICY` (12–128, no composition rules), `generateSetupToken` (32 bytes base64url), `setupLinkState(link, person, now)` → valid / expired / used / superseded / invalid, `setupUrl(origin, token)` (token in the fragment), `SETUP_TOKEN_PATTERN` | admin user routes, `routes/account-setup.ts`, `schemas.ts` (`NewPasswordSchema`); MUT-237 reuses `NEW_PASSWORD_POLICY` |
| `routes/account-setup.ts` (MUT-235) | `POST /v1/account-setup/check` + `POST /v1/account-setup`: the only public routes besides sign-in; same-origin, sign-in IP limiter under their own key | the portal's `/setup` page (MUT-236), `seed:demo-account` |
| `AccountSetupRepository` (`repositories/ports.ts`, MUT-235) | `issue` (row-locked; cancels open links; `lock` clears the password + revokes sessions), `findByDigest`, `redeem` (claim inside the password transaction) — memory + Prisma, contract in `store-contract-account-setup.ts`; operator-only in the store guard | admin user routes, `routes/account-setup.ts` |
| `__tests__/helpers/provision.ts` (MUT-235) | `provisionUser(app, body)` (admin create + redeem with a known password), `redeemSetupLink`, `setupTokenOf`, `SETUP_TEST_PASSWORD` | every server route suite that needs a signed-in person |
| `auth/sessions.ts` (MUT-38, MUT-64) | `generateSessionToken`, `sessionDigest` (HMAC under the pepper), `sessionCookieName`, `clientIp` (trusted-hop X-Forwarded-For), `isSameOriginRequest` (CSRF rule), `SignInThrottle` + `SIGN_IN_POLICY`; MUT-64 adds `generateDeviceSessionToken`/`isDeviceSessionToken` (`mds_` prefix), `SessionKind`, `DEFAULT_DEVICE_IDLE_DAYS`/`DEFAULT_DEVICE_ABSOLUTE_DAYS` | sign-in routes, `authenticate()` |
| `auth/sign-in.ts` (MUT-64) | `signIn(c, deps, credentials, sessionKind, lifetime)` — the credential-verification core (dummy-hash timing, throttle/lockout, token generation, audit with `metadata.sessionKind`) shared by both sign-in routes; `warmDummyHash(passwordHasher)` | `routes/sessions.ts`, `routes/device-sessions.ts` |
| `auth/writability.ts` (MUT-38, MUT-39) | `WRITABILITY_MATRIX` (brief §5 as a const, incl. its "Routes covered" cell), `sessionScopes()`, `sessionAccess()`, `matrixRow`, `domainOfScope`, `mayWrite`, `writeRefusal` (READ_ONLY_PROFILE on a Malafat row, else PRINCIPAL_NOT_ACCEPTED), `profileWriterOf(store, orgId)` | session effective scopes, `GET /v1/me`, `authenticate()`, `requireScope`, the store guard |
| `expenses/*` (MUT-42) | `compose.ts` (`resolveLinks`, `requestedLinks`, `assertCategoryChoosable`, `parseExpenseAmount`, `expensePatch`, `EXPENSE_ENTITY_TYPES`, `MAX_RECEIPTS_PER_EXPENSE`), `cursor.ts` (newest-first `(occurredOn, id)` keyset), `summary.ts` (`summarizeExpenses`: per currency, by category / client), `presets.ts` (`GENERAL_PRESET`, `LAW_FIRM_PRESET`, `presetFor({ writerOfRecord, profileType }, locale)` (MUT-182: keyed on the profile type); parity-tested against `src/db/defaultExpenseCategories.ts`), `names.ts` (`categoryNameKey`) | `routes/expenses.ts`, `routes/expense-categories.ts`, both stores; MUT-44's portal form consumes the routes |
| `routes/expenses.ts`, `routes/expense-categories.ts` (MUT-42) | the 13 session-only expense operations (CRUD, receipts on the M6 flow, categories, `GET /v1/summaries/expenses`) | the portal (MUT-44) |
| `auth/store-guard.ts` (MUT-39) | `STORE_ACCESS` (every repository method classified read / control / operator / `{ write: Domain }`; typed over `LedgerStore`), `principalStoreGuard(principal, profileWriter)`, `storeRefusal`, `requestScopedStore(base)` (the store every route factory gets), `unguarded(store)` (only via `lazyPostingOf`); MUT-42 adds `{ read: Domain }` (refused where the column is `none`) and classifies the 17 expense methods | `app.ts`, `authenticate()` |
| `auth/middleware.ts` (MUT-38 rewrite, MUT-39, MUT-64) | `authenticate()` (one principal per request, routes a bearer token to the API-key or device-session verifier by prefix, enforces each route's OpenAPI `security`, sets the request's store guard, maps a session on a key-only Malafat write to READ_ONLY_PROFILE), `buildRouteAccessIndex(definitions, app.routes)` (principals + tagged scopes; `deviceSession` scheme maps to the `'session'` Principal), `requireScope` (tagged; either principal), `requiredScopeOf`, `keyAuth(c)` for key-only handlers, `sessionAuth(c)` for session-only ones (MUT-42), `lazyPostingOf(c, store)` for lazy posting in reads (`postingActorOf(c)` stays for key-only creates), `AuthContext = ApiKeyAuth \| SessionAuth` (session carries `writerOfRecord`), `c.get('identity')`; MUT-64 adds `authenticateDeviceSessionToken`/`validateSessionRecord` (shared digest/expiry/touch core) and `finishSessionAuth` (the tail both the cookie and device-bearer paths call); `SessionSettings.deviceIdleDays`/`deviceAbsoluteDays` (optional) | every /v1 route |
| `routes/sessions.ts` (MUT-38) | `POST /v1/sessions`, `DELETE /v1/sessions/current`, `GET /v1/me` (also accepts `deviceSession`, MUT-64); `ORGANIZATION_INDEPENDENT_ROUTES`; `buildMe(store, user)` exported for `routes/device-sessions.ts` | the portal (MUT-43) |
| `personal-profile.ts` `profileOwnerOf`, `profileTypeOf`, `ownedProfileCreatedAudit`, `ownedProfileUpdatedAudit` (MUT-182 qa-reconcile) | who owns a profile and its type, falling back to `personalOwnerUserId` for a MUT-120 profile the old revision wrote unstamped; the audit rows both stores write inside `createOwned`/`updateOwned` | every owned-profile guard, `hostedProfileFor`, both stores, `expense-categories` seed |
| `routes/profiles.ts` (MUT-182) | `POST /v1/profiles`, `PATCH /v1/profiles/{profileId}`, `GET /v1/profiles/{profileId}/type-change`; `MAX_OWNED_PROFILES` (6, the personal profile counted); `PROFILE_ORGANIZATION_INDEPENDENT_ROUTES` | MUT-183 (portal), MUT-184 (Flutter) |
| `serializers.ts` `hostedProfileFor(organization, writerOfRecord, userId)` (MUT-182) | the one builder for a hosted profile as `/v1/me` lists it and `/v1/profiles` returns it (access map, income rules, `isPersonalDefault`, `owned`, `type`, `version`) | `routes/sessions.ts` `buildMe`, `routes/profiles.ts` |
| `vendors/keys.ts` (MUT-254, ADR-183) | `vendorNameKey`, `registrationKey`, `scoreVendorName`, `isAutomaticOtherCategory`: the one comparison every store, the backfill and the typeahead share | vendor resolve/search (memory, Prisma), `scripts/backfill-vendors.ts` |
| `expenses/compose.ts` `withResolvedVendor(store, org, input, details, at)`, `touchExpenseVendor(store, expense, at)` (MUT-254) | link the typed vendor after every check; stamp last-used and the default category after the write committed | expense create/update, inbox file-as-expense, receipt approve |
| `expenses/compose.ts` `withCategoryForeignKey(write)` (MUT-182) | maps the expense-category FK violation of a write that raced a type change to the validator's 422 `CATEGORY_NOT_FOUND` | expense create/update, inbox file-as-expense |
| `repositories/__tests__/fixtures/raw-rows.ts` (MUT-182) | `insertFirmRow`, `insertUserWithPersonalRow` — organization/user rows for migration tests on an older schema | `migration-mut59/61/100/182.test.ts` |
| `routes/device-sessions.ts` (MUT-64) | `POST /v1/device-sessions` (public, returns a bearer token, no cookie, no CSRF check), `DELETE /v1/device-sessions/current`; `DEVICE_SESSION_ORGANIZATION_INDEPENDENT_ROUTES` | the native app (MUT-67, not yet built) |

| `auth/sessions.ts` (MUT-38) | `generateSessionToken`, `sessionDigest` (HMAC under the pepper), `sessionCookieName`, `clientIp` (trusted-hop X-Forwarded-For), `isSameOriginRequest` (CSRF rule), `SignInThrottle` + `SIGN_IN_POLICY` | sign-in route, `authenticate()` |
| `auth/writability.ts` (MUT-38, MUT-39, MUT-65) | `WRITABILITY_MATRIX` (brief §5 as a const, incl. its "Routes covered" cell), `sessionScopes()`, `sessionAccess()`, `matrixRow`, `domainOfScope`, `mayWrite`, `writeRefusal` (READ_ONLY_PROFILE on a Malafat row, else PRINCIPAL_NOT_ACCEPTED), `profileWriterOf(store, orgId)`; MUT-65 adds `PROFILE_DEPENDENT_DOMAINS` (`customers`/`projects`/`payments`), `sessionAccessFor(domain, profileWriter)`, `sessionScopesFor(profileWriter)`, `mayWriteFor(principal, domain, profileWriter)` — the per-profile layer on top of the three, everything else routes through the unchanged static functions | session effective scopes, `GET /v1/me`, `authenticate()`, `requireScope`, the store guard |
| `expenses/*` (MUT-42) | `compose.ts` (`resolveLinks`, `requestedLinks`, `assertCategoryChoosable`, `parseExpenseAmount`, `expensePatch`, `EXPENSE_ENTITY_TYPES`, `MAX_RECEIPTS_PER_EXPENSE`), `cursor.ts` (newest-first `(occurredOn, id)` keyset), `summary.ts` (`summarizeExpenses`: per currency, by category / client), `presets.ts` (`GENERAL_PRESET`, `LAW_FIRM_PRESET`, `presetFor({ writerOfRecord, profileType }, locale)` (MUT-182: keyed on the profile type); parity-tested against `src/db/defaultExpenseCategories.ts`), `names.ts` (`categoryNameKey`) | `routes/expenses.ts`, `routes/expense-categories.ts`, both stores; MUT-44's portal form consumes the routes |
| `routes/expenses.ts`, `routes/expense-categories.ts` (MUT-42) | the 13 session-only expense operations (CRUD, receipts on the M6 flow, categories, `GET /v1/summaries/expenses`); MUT-65 threads an optional `captureSource` into `expense.created`'s audit metadata | the portal (MUT-44) |
| `income/compose.ts` (MUT-65) | `resolveIncomeLinks(store, organizationId, kind, { customerId, projectId })` (expenses/compose.ts's `resolveLinks` rule, plus "Owed requires a customer"), `dueDateForOwed(occurredOn, explicit)` (EOM_15 via the existing `dueDateFor`), `owedVatFields(amountMinor)` (always `OUT_OF_SCOPE`, zero rate), `assertNotFuture(date, today, field)` (a new, stricter check than `assertNotAbsurdDate` — see ADR-038 addendum) | `routes/income.ts`, `routes/receivables.ts`'s settle route |
| `routes/income.ts` (MUT-65) | `POST /v1/income` (Received, optionally clientless/matter-linked; Owed, a bare `ADJUSTMENT` receivable), `DELETE /v1/income/{id}` (undo: void an unsettled Owed, or reverse an unallocated Received — idempotent, never leaks another user's/profile's row) — session-only, `payments:write` | the phone capture app (MUT-68), MUT-66's inbox filing |
| `inbox/compose.ts`, `inbox/cursor.ts`, `inbox/routes-keys.ts` (MUT-66) | `parseInboxAmount(text, currency)` (positive, currency digits), `inboxDate(value)` (a valid date — deliberately NOT a future-date check: capture has no profile, so no timezone; filing applies it), `assertKind(entry, expected)` (409 `ENTRY_KIND_MISMATCH`, before any store call); `encodeInboxCursor`/`decodeInboxCursor` (keyset on `(createdAt, id)`, its own envelope key so another collection's cursor is refused); `INBOX_ORGANIZATION_INDEPENDENT_ROUTES` (the four CRUD keys, merged in `app.ts` as device-sessions' set is) | `routes/inbox.ts`, `app.ts` |
| `errors.ts` `ownedProfileConflict(organization, message)` (MUT-120 → MUT-182), `routes/admin-users.ts` `resolvePersonalSettings(request, firm)` (MUT-120) | `ownedProfileConflict`: the one way to refuse an operation on a profile a person owns — `409 CONFLICT { reason: 'PERSONAL_PROFILE' }` on the built-in personal profile, `OWNED_PROFILE` on one they created (existing code; no Malafat contract change). Used by API-key issuance, API-key authentication (so `POST /v1/integration/bind` is unreachable), the membership grant and revoke, and user creation inside an owned profile; keyed on `ownerUserId`. `resolvePersonalSettings`: the personal profile's currency/timezone — request first, else the firm's, else `null` (the route answers 422). The personal profile is named `Personal`/`شخصي` by `User.locale` and slugged `personal-<uuid>`. |
| `routes/inbox.ts` (MUT-66) | `GET`/`POST /v1/inbox`, `PATCH`/`DELETE /v1/inbox/{entryId}` (no profile header, no scope — `identity`-shaped, like `GET /v1/me`); `POST /v1/inbox/{entryId}/file-as-expense` (`expenses:write`) and `…/file-as-income` (`payments:write`), both `Idempotency-Key`-required and profile-scoped. Filing reuses `expenses/compose.ts`'s `resolveLinks`/`assertCategoryChoosable` and `income/compose.ts`'s `resolveIncomeLinks`/`dueDateForOwed`/`owedVatFields`/`assertNotFuture` verbatim — no rule is reimplemented | the phone capture app (MUT-68 keypad, MUT-69 recents/undo) |
| `auth/store-guard.ts` (MUT-39, MUT-65, MUT-66) | `STORE_ACCESS` (every repository method classified read / control / operator / `sessionOnly` / `{ write: Domain }`; typed over `LedgerStore`), `principalStoreGuard(principal, profileWriter)`, `storeRefusal` (now calls `mayWriteFor`, MUT-65), `requestScopedStore(base)` (the store every route factory gets), `unguarded(store)` (only via `lazyPostingOf`); MUT-42 adds `{ read: Domain }` (refused where the column is `none`) and classifies the 17 expense methods; MUT-65 classifies `receivables.{createAdjustment,softDeleteAdjustment,getByIdIncludingDeleted}`; MUT-66 adds the `'sessionOnly'` case (a signed-in person's own resource, on no profile and in no matrix domain) and classifies `inboxEntries` — capture `sessionOnly`, `countByUser` `operator`, the two filings keeping the `{ write: Domain }` of the record they create | `app.ts`, `authenticate()` |
| `auth/middleware.ts` (MUT-38 rewrite, MUT-39, MUT-65) | `authenticate()` (one principal per request, enforces each route's OpenAPI `security`, sets the request's store guard, maps a session on a key-only Malafat write to READ_ONLY_PROFILE), `buildRouteAccessIndex(definitions, app.routes)` (principals + tagged scopes), `requireScope` (tagged; either principal), `requiredScopeOf`, `keyAuth(c)` for key-only handlers, `sessionAuth(c)` for session-only ones (MUT-42), `actorOf(c)` for routes that accept either principal and must audit the real caller (MUT-65: `POST /v1/customers`/`/v1/projects`), `lazyPostingOf(c, store)` for lazy posting in reads (`postingActorOf(c)` stays for key-only creates), `AuthContext = ApiKeyAuth \| SessionAuth` (session carries `writerOfRecord`, now from `sessionScopesFor`), `c.get('identity')` | every /v1 route |
| `routes/sessions.ts` (MUT-38, MUT-65) | `POST /v1/sessions`, `DELETE /v1/sessions/current`, `GET /v1/me` (its `access` map now per-organization via `sessionAccessFor`); `ORGANIZATION_INDEPENDENT_ROUTES` | the portal (MUT-43) |
| `income/compose.ts` — MUT-223 additions | `isOwnProfile(organization, userId)` (`profileOwnerOf` equals the user), `isOwnCapture(payment, userId)` (POSTED `CAPTURE` this user created), `redateTo(raw, organization, now, field)` (valid date, not after the org's today) | `routes/income.ts` and `routes/payments.ts` PATCH |
| `routes/payments.ts` — `redateOwnCapture` (MUT-223) | `redateOwnCapture(store, c, payment, receivedOn)`: If-Match check on the read, `payments.redateCapture`, audit `payment.redated {from,to,version}`; the caller checks profile + ownership first | `PATCH /v1/payments/{id}`, `PATCH /v1/income/{id}` on a Received entry |
| `income/compose.ts` — MUT-61 additions | `incomeCaptureRulesFor(writer)` → `{ received, owed, customer: 'optional' \| 'linked-required' }` (the one source for `POST /v1/income` and `GET /v1/me`'s `profiles[].income`); `resolveIncomeLinks(…, rules)` now takes the rules and, under `linked-required`, requires a client with a `MALAFAT`/`CUSTOMER` ExternalReference | `routes/income.ts`, `routes/inbox.ts`, `routes/sessions.ts` |
| `payments/allocation-state.ts` (MUT-61) | `allocationStateOf({ amountMinor, allocatedMinor })` → `'unallocated' \| 'partial' \| 'allocated'` — the one definition the memory filter, the Prisma `allocationStateWhere` and the payment view follow | `serializers.ts`, `repositories/memory.ts` |
| `PaymentRepository.capture` / `.undoCapture` (MUT-61) | a person's own Received (no allocations by type, `origin: CAPTURE`); atomic undo returning `reversed \| already-reversed \| allocated \| not-found` — the `capture` row's whole write surface | `routes/income.ts` |
| `server/scripts/restore-drill.sh` (MUT-327, ADR-157) | `--project <id> [--receipt-id] [--pitr-minutes 60] [--only backup\|pitr] [--keep] [--dry-run]`, `teardown [--name]`; every mutating gcloud call goes through `mutate <scratch>` (refuses non-`mutaba3a-pg-drill-*` names and the source) | the operator, runbook §8 |
| `server/scripts/profile-rows.sh` (MUT-327, ADR-157) | `export --organization-id --out`, `restore --organization-id` (`SOURCE_DATABASE_URL` → `DATABASE_URL`), `purge-user --user-id`; profile tables from the catalog, FK order through `tsort`, `--dry-run` = one transaction rolled back | the operator through `npm run db:run --`, runbook §4.2, §7 |
| `scripts/users.ts` (MUT-37) | `runUsersCommand(argv, { fetch, url, token, out, err })` behind `npm run provision:user` / `grant:user` / `revoke:user` / `rotate:password` / `disable:user` / `enable:user` | operator CLIs; tested against `app.request` as the fetch |
| `billing/stripe/gateway.ts` (MUT-360, ADR-165) | the Stripe port `StripeGateway` (`verifyEvent`, `subscription`, `customer`, `listSubscriptions`, `listProducts`, `livemode`) and `createStripeGateway(options)` over the SDK; `STRIPE_API_VERSION` (pinned, test-tied to `Stripe.API_VERSION`); `WEBHOOK_BUDGET` (4 s, 0 retries) / `RECONCILE_BUDGET` (10 s, 2); `Fetched<T>` (`fetchedAt` = request sent); `InvalidStripeSignature`; `StripeGatewayError { code, type, requestId, transient }` and `toGatewayError` | `billing/stripe/sync.ts`, `index.ts`; MUT-362 checkout/portal sessions extend the port |
| `billing/stripe/mirror.ts` (MUT-360) | pure: `mirrorOf(sub, products)` → the `billing_subscriptions` fields plus notes (`FIRM_WITHOUT_ORG`, `UNKNOWN_ORG`) or an error (`UNKNOWN_TIER`, `UNSUPPORTED_CURRENCY`, `NO_PERIOD`); tier from `product.metadata.tier`, item-level period end; `subscriptionIdOfInvoice` (both invoice shapes), `customerIdOf` | `billing/stripe/sync.ts` |
| `billing/stripe/sync.ts` (MUT-360) | `createStripeSync({ store, webhookGateway, reconcileGateway, logger, now })` → `handleEvent` (event bookkeeping, 200/500), `syncSubscription` (the only creator of billing accounts, D6; shared by webhook and reconcile), `reconcile` (full list, 90-day prune, `ReconcileSummary`); `HANDLED_EVENT_TYPES` (9, the runbook's list); `ReconcileRunning` | `routes/stripe-billing.ts`, `app.ts`; MUT-363 (`founderUntil`) |
| `routes/stripe-billing.ts` (MUT-360, D1) | `stripeBillingRoutes({ stripe, ipLimiter, trustedProxyHops, frontDoorToken })`: `POST /v1/billing/stripe/webhook` (raw body, 256 KB, `STRIPE_WEBHOOK_POLICY` 300/min per IP), `POST /jobs/v1/billing/stripe-reconcile`, `POST /admin/v1/billing/stripe/reconcile`; `STRIPE_WEBHOOK_PATH`, `STRIPE_WEBHOOK_MAX_BYTES` | `app.ts`; the pattern for any public signed webhook |
| `routes/admin.ts` `jobAuth(jobToken)` (MUT-360, D2) | `/jobs/*` middleware: 503 `JOBS_NOT_CONFIGURED` when no token is set (never compares an empty one), else timing-safe `X-Job-Token` → 401 `JOB_UNAUTHORIZED` | `app.ts`; any future Scheduler job under `/jobs/` |
| `repositories/billing-audit.ts` (MUT-360) | `subscriptionChanged(before, after)` (mirrored fields only; `stripeUpdatedAt` is not a change), `subscriptionChangeAudit(before, after, context)` → one `billing.subscription_changed` row per profile id | `billing.saveSubscription` in both stores, inside its transaction |
| `billing/checkout.ts` (MUT-362, ADR-170) | pure: `currentSubscription(subs, now)` (what Billing shows); `planCheckout(input, person, countries, catalog)` → the Checkout Session params (minus the customer) or a refusal; `checkoutRefusalOf` (every refusal that needs no price, checked before Stripe); `catalogFrom(prices)` (a currency only with both prices in that currency and interval); `consumerCountryCheck` (D9 flag); `currencyOf`, `isReturnPath`, `GA_PRICE_LOOKUP_KEYS` / `ALL_GA_LOOKUP_KEYS`, `CHECKOUT_SUBMIT_MESSAGE` (ar + en, ≤ 1200), `CHECKOUT_SESSION_TTL_SECONDS`; `BILLING_COUNTRIES` parsed from `billing-countries.json` at import (fail fast) | `routes/billing.ts`, `routes/admin-billing.ts`, `app.ts` |
| `billing/stripe/checkout-gateway.ts` (MUT-362, ADR-170) | the write door `CheckoutGateway` (`pricesByLookupKey` with a 10-minute cache, `findOrCreateCustomer` = list by email + `metadata.mutaba3a_user_id`, else create with idempotency key `mut362-customer-<userId>-<hash(email, name)>`, `subscriptionsOf`, `expireOpenCheckouts`, `createCheckoutSession`, `createPortalSession`, `businessTaxIdCount`, `setInvoiceTaxNumber`; sells only `sellableFactOf` prices; failures cached `CATALOG_FAILURE_TTL_MS`, one call in flight) and `createCheckoutGateway(options)`; `CHECKOUT_BUDGET` (8 s, 1 retry); reuses `STRIPE_API_VERSION` / `toGatewayError` from `gateway.ts` | `routes/billing.ts`, `routes/admin-billing.ts`, `index.ts`; test fake `FakeCheckoutGateway` in `__tests__/fake.ts`; shared fake fetch `__tests__/fake-http.ts` |
| `routes/billing.ts` (MUT-362, ADR-170) | `billingRoutes(store, { checkout, countries, limiter, portalOrigin, logger })`: `GET /v1/billing`, `POST /v1/billing/checkout-session`, `POST /v1/billing/portal-session`; person-level (`BILLING_ORGANIZATION_INDEPENDENT_ROUTES`), session-only, `BILLING_SESSION_POLICY` 10/min per person; refusals are `CONFLICT`/`VALIDATION_FAILED`/`BILLING_NOT_CONFIGURED` + `details.reason`, Stripe failures `STRIPE_UNAVAILABLE` or `BILLING_ACCOUNT_NEEDS_HELP` | `app.ts` |
| `billing/trial-mail.ts` (MUT-419, ADR-184) | pure `trialMailStageOf(trialStartedAt, now)` → `{stage, daysLeft}` or null; `trialMailLinks(origin)`; `runTrialMail({store, mailer, logger, now, gateOn, links, dryRun, elapsedMs?, budgetMs?})` → `{summary, rows}` (who, why skipped, mailer outcome) | `routes/trial-mail.ts`; any later trial mail |
| `routes/trial-mail.ts` (MUT-419) | `trialMailRoutes({store, mailer, logger, portalOrigin, billingConfigured, gateOn, refuseLoopbackLinks})`: `POST /jobs/v1/billing/trial-mail` (counts), `POST /admin/v1/billing/trial-mail` (`{dryRun}`, rows) | `app.ts`; CLI `billing-trial-mail` |
| `billing/stripe/__tests__/fake.ts` (MUT-360, test helper) | `FakeStripeGateway` (in-memory customers/subscriptions/products, `sign()` with the real SDK so routes verify real signatures, `failNext(count, transient)`, `calls`), `FAKE_WEBHOOK_SECRET`, `stripeObjects.{product,customer,subscription}` builders | `sync.test.ts`, `stripe-billing.test.ts`; MUT-361/362/363 tests |

---

## Visitor sample (`src/demo`) — MUT-78

- `visitorSample.ts`: `enterVisitorSample()` (seed only into a database without the person's own data; reuse a live session), `leaveVisitorSample()` (remove `demo_` rows and rows created during the session; switch the sample's areas back off), `countSessionAdditions()`.
- `sampleSession.ts`: the `localStorage` session record and `SAMPLE_QUERY_PARAM`; no database imports, so UI tests can mock `visitorSample` alone.
- `sampleSessionStore.ts`: `none | preparing | active` for the UI.
- `useVisitorSample.ts`: `useVisitorSampleEntry()` (mounted once in `AppShell`; StrictMode-safe) and `useLeaveSample()`.
- `seedData`: `seedDemoData({ announceFeatures })` returns `featuresEnabled`; `createDemoProfiles({ existingDefault })`; `dates.ts` `notAfter()`.

## Data access (`src/db`) — the seam every consumer goes through

### getRepositories() — `src/db/provider.ts`

**What**: The single entry point to the data layer. Returns a frozen
`{ base }` registry of 18 slots (MUT-47 added `dataset` and `demoData`, and
the plan slots MUT-226 removed with the retainer ones). Re-exported from the `src/db`
barrel. (Until MUT-73 it also had a `synced` family of 8 op-capturing
decorators; they were deleted with device sync, ADR-053.)

**Use it when**: you need to read or write any entity from a hook, service or
component. Do not import a repository singleton — that bypasses the seam and
cannot be swapped or mocked consistently.

```ts
import { getRepositories } from '../db';

// Resolve inside the callback, not at module scope.
queryFn: () => getRepositories().base.transactions.list(filters)
mutationFn: ({ id, paidAt }: { id: string; paidAt?: string }) =>
  getRepositories().base.transactions.markPaid(id, { paidAt })
```

**Swapping**: `setRepositories(next)` for tests and future hosted sources,
`resetRepositories()` in teardown. `setRepositories` throws in production
builds. A swap now redirects every call: the `synced` caveat in TD-013 went
with the decorators.

**Conformance**: `satisfies` in `provider.ts` ties every repository to its
interface in `src/db/interfaces.ts`. Rename or delete a repository method and
`npm run typecheck` fails there.

**Tests**: `src/db/__tests__/provider.test.ts`. To fake the data layer, mock
`'../../db'` and return `getRepositories` — the barrel is the single
interception point. `src/__tests__/noSyncModules.test.ts` asserts the registry
has only `base`.

**Coverage (MUT-47, ADR-071)**: complete. Nothing outside `src/db` imports
`db`, a repository object or a storage helper; ESLint rejects it
(`src/__tests__/seamLint.test.ts`). The one exception is `initDatabase()` in
`main.tsx`. Whole-database work is on `dataset` (`serializeBackup`,
`restoreBackup`, `exportProfile`, `importProfile`, `importLegacyV1`,
`csvValidationContext`, `importCsvRows`, `exportCoreTables`, `wipeAllData`,
`integrityCheck`, `findOrphanedRecords`, `reconcileFeaturesAfterLoad`); sample
data on `demoData`.

### Malafat OAuth client — `src/services/oauth/` and `src-tauri/src/oauth/`

**What**: The desktop's OAuth 2.1 public-client flow for a Malafat workspace (MUT-28, ADR-023):
- `oauth-pkce.ts`: S256 PKCE and state;
- `oauth-client.ts`: discovery, the authorize URL, callback parsing, token exchange and refresh, `CIMD_CLIENT_ID`, `OAUTH_LOOPBACK_PORTS`;
- `oauth-flow.ts`: `connectWorkspace`, `getValidAccessToken`, `disconnectWorkspace`, with platform calls injected.

Tokens go through `TokenStore` (`src/services/tokenStore.ts`, in memory only, TD-015). On the Rust side, `oauth/callback.rs` is the one-shot listener on 127.0.0.1, and `oauth/mod.rs` holds the three commands (`bind_oauth_callback`, `await_oauth_callback`, `cancel_oauth_callback`) and their `OAuthState`.

**Moved** out of `src/sync/transport/` and `src-tauri/src/sync/` by MUT-73 (ADR-053). Nothing changed apart from paths and comments.

**Callers**: none in the app yet (TD-075).

**Tests**:
- `src/services/oauth/__tests__/`: 74 cases, including the CIMD document check against `public/.well-known/oauth-client.json`;
- the 10 Rust tests in `callback.rs`.

---

### downloadBackup (MUT-47)
**Location**: `src/utils/backupDownload.ts`
**Purpose**: The browser half of a backup: saves what `dataset.serializeBackup()` returns as `mutaba3a-backup-v{schema}-{date}.json`. Used by Data Tools and the migration wizard.

```ts
downloadBackup(await getRepositories().base.dataset.serializeBackup());
```

### importProfileFile / findMatchingProfile (MUT-158, inside MUT-145)
**Location**: `src/db/profileImport.ts` (reached as `getRepositories().base.dataset.importProfile`; `findMatchingProfile` and the file types are re-exported from the `src/db` barrel, MUT-47)
**Purpose**: The single importer for v2 per-profile exports (Settings → Import). It creates a new profile or merges into one, re-mints every ID in one Dexie transaction, and remaps every reference: client, project and profile on transactions, plus `businessProfileId`, `clientId` and `linkedTransactionIds` on retained documents. Duplicates are found inside the target profile only. `findMatchingProfile` picks the existing profile a file belongs to (by id, or by a non-empty email on both sides).

```ts
const existing = findMatchingProfile(profiles, file);
await importProfileFile(file, existing ? { mode: 'merge', profileId: existing.id } : { mode: 'create', makeDefault: profiles.length === 0 });
```

**Tests**: `src/db/__tests__/profileImport.test.ts` (unit), `src/pages/settings/__tests__/ImportDataPage.test.tsx` (page + Export → Import round trip)

---

### Retained document schema (MUT-145)
**Location**: `src/db/retained/documentSchema.ts`
**Purpose**: Types the retained `documents`/`documentSequences` tables (ADR-029/066). Only the indexed and linking keys are typed. Nothing renders these rows; the type exists for the Dexie tables, backup and the profile export/import. Same pattern as `engagementSchema.ts` and `monthCloseSchema.ts`.

## Go hosted CTA (`src/components/layout`, `src/pages/settings`, `src/lib`) — MUT-187

### GoHostedCard — `src/components/layout/GoHostedCard.tsx`
**Purpose**: The free web app's dismissible "Go hosted" card in the sidebar footer. Reads its own due state on mount (`isGoHostedCardDue`), hides itself during a visitor sample and while a Malafat suggestion is on screen (MUT-190), fades for `GO_HOSTED_EXIT_MS` (160) on dismiss. Props: `onDismissed?()` (the sidebar moves focus). The sidebar decides where it may render (`goHostedEnabled() && !collapsed`). CSS hides it under `max-height: 640px`.
**Usage**: `{goHostedEnabled() && !collapsed && <GoHostedCard onDismissed={focusSettings} />}`

### HostedAccountEntry — `src/pages/settings/HostedAccountEntry.tsx`
**Purpose**: Settings › Businesses' "Hosted account" row: a sentence, a link to `/hosted`, and (when the build set a portal URL) "Already have an account? Sign in". No props. SettingsPage gates it with `goHostedEnabled()`. Fits any column width: `position: relative` keeps its `.sr-only` spans clipped, and its button (`.hosted-account-entry-cta`) wraps instead of widening the row (TD-141).

### MalafatSuggestionCard — `src/components/malafat/MalafatSuggestionCard.tsx`
**Purpose**: One inline Malafat suggestion (MUT-190): `role="group"` with a label, one line, a "See Malafat" new-tab link and a 44 px "Don't show this again". Holds the one upsell slot while shown (the Go hosted card steps aside); hides itself at once on dismiss or link click, then calls `onRetire()` and `onGone()` (move focus there). Props: `label`, `text`, `href` (a `malafatUrl`), `ctaLabel`, `dismissLabel`, `onRetire`, `onGone`, `variant: 'card' | 'note'`. The portal reuses it as is (MUT-191): it imports `useT` from `lib/i18n/core`, and its slot claim is harmless there.

### Portal Malafat suggestions — `src/hosted/components/MalafatPortal.tsx`
**Purpose**: MUT-191. `MalafatRows({ profile })` (was `MalafatMenuItems`, MUT-425): You › App's link + "Show Malafat suggestions" switch (eligible profile only). `MalafatClientsCard({ customers, query, onGone })`: Clients' C2/C3 card (ten `ACTIVE` customers, else two owned business profiles; hidden while searching or after a retire this visit; C3 quiet for a visit in which a business profile was created). `MalafatCreatedNote()`: C1 on the business profile just created, read once on arrival. Helpers in `src/hosted/data/malafatSuggestions.ts`: `portalMalafatEligible(profile)`, `isMalafatCustomer(me)`, `businessProfileCount(me)`, `retireChange(moment)`, `usePortalMalafat()`, `useChangeMalafatSuggestions()` (PATCH, writes `ME_KEY`). Session store `src/hosted/session/malafatMoments.ts` (`businessCreatedId`, `businessCreatedThisVisit`, `clientsRetiredThisVisit`, reset by `endSession`). QA helper `qa/support/portal.ts` `openSignedInPortal(page, { profiles, clients, language, path })` stubs a signed-in portal.

### MalafatClientsSuggestion — `src/pages/clients/MalafatClientsSuggestion.tsx`
**Purpose**: The Clients page's one Malafat card: `pickClientsMoment` over the working business's live clients (from the cached `useClients(undefined)`) and the live businesses; nothing until every read settles, in sample or demo data, or after a retire on this visit. ClientsPage places it only beside a non-empty list, with no search and no client open; `onGone` focuses the search box.

### MalafatEntry — `src/pages/settings/MalafatEntry.tsx`
**Purpose**: Settings › Businesses' "Mutaba3a + Malafat" row: one sentence, one link (`content: settings`), and the "Show Malafat suggestions" `Switch`. Right after a second business is added (`useMalafatMomentStore.businessAdded`) its line becomes the business-added note (same single link, `content: business-profile`); after the note goes, focus lands on the row's link. SettingsPage gates it with `malafatSuggestionsEnabled()`.

### Malafat suggestion helpers — `src/lib/malafatSuggestions.ts`, `useMalafatSuggestions.ts`, `malafatMomentStore.ts`
`MALAFAT_CLIENT_THRESHOLD`, `resolveMalafatSuggestions`, `dismissMoment` (retires `second-business` with `business-profile`), `toStored`, `pickClientsMoment`, `showBusinessAddedNote`, `shouldMarkBusinessAdded`, `malafatSuggestionsEnabled()` (web build). Hooks: `useMalafatSuggestions()` (null until loaded), `useDismissMalafatMoment()`, `useSetMalafatSuggestionsOn()` (fresh-row merged writes). Store: `businessAdded`, `markBusinessAdded`, `clearBusinessAdded`, `claimSlot`, `suggestionsShown`.

### goHosted helpers — `src/lib/goHosted.ts`
`GO_HOSTED_SNOOZE_DAYS`, `GO_HOSTED_DISMISSED_KEY`, `isGoHostedCardDue(dismissedAt, now)`, `readDismissedAt()`, `writeDismissedAt(at)`, `goHostedEnabled()`, `hostedPortalUrl()`. Reuse `goHostedEnabled()`'s typeof-guard shape for any other web-only UI (MUT-190, MUT-90) rather than a bare `__BUILD_MODE__` read.

## Expense groups (portal) — MUT-268

### DeeperLinks — `src/hosted/components/DeeperLinks.tsx`
**Purpose**: MUT-424's "one level in": a `<nav aria-label="More in <destination>">` box of `RowNavLink` rows (label, one-line description, ›) at the bottom of a destination page, outside its `QueryView`. Props: `destination`, `links: { key: 'receivables' | 'conversions' | 'documents', to }[]` (copy from `hosted.deeper.<key>`). No counts or figures. Used by Owed, Paid and Clients.
Tests: `src/hosted/pages/__tests__/destinations.test.tsx`; QA `portal.shell.one-level-in`.

### Ledger views — `src/hosted/pages/ledger/` (MUT-1288)
`AccountPicker` (an account by code or name in any language; `manual` marks control accounts, `jump` empties itself after a pick), `Balance` / `Side` (a figure in its debit or credit sense, never a minus), `useSaveMapping` (save with Undo). `PeriodFilter` moved out of `ClientBookPage` to `client-books/PeriodFilter.tsx`. `SectionTab.replace`: a tab that replaces the address.

### SectionTabs — `src/hosted/components/SectionTabs.tsx`
**Purpose**: sub-pages of one section as underlined router links in a labelled `<nav>`, `aria-current="page"` on the lit one (17A). Props: `label`, `tabs: { to, label, exact?, search? }[]` (`exact` for the parent route's own tab; `search` carried by the link, MUT-425's `from`), `variant?: 'underline' | 'segmented'` (MUT-425: the You page's Account · Notifications · App · Help pill). Not a tablist: each tab is a route. `useExpensesTabs()` (ExpenseGroupsList.tsx) builds Expenses · Groups.
Tests: `src/hosted/pages/__tests__/ExpenseGroups.test.tsx` (aria-current on both routes).

### DayBars — `src/hosted/components/groups/DayBars.tsx`
**Purpose**: bar chart of `Bar[]` (from `toBars`): one button per bar in a labelled group, roving tab stop, ←/→ mirrored in RTL, Home/End, Enter/click → `onJump(bar)`; ⋯ gap labels between before/in/after; value tooltip on hover/focus flipped inward at the ends; dot for other-currency days. Heights spring via `useSpringScale`. **MUT-175 (opt-in):** `second(bar)` draws a second fill at the same scale (`hp-daybars-pair`); `future(bar)` days are faint `aria-hidden` spans the arrows and End never reach.
Tests: `components/groups/__tests__/DayBars.test.tsx` (incl. the D5 single-series contract).

### CategoryBars — `src/hosted/components/groups/CategoryBars.tsx`
**Purpose**: `CategoryRow[]` as toggle buttons (`aria-pressed`) with amount · share and a width bar; `onSelect(key | undefined)`; Uncategorized muted. **MUT-175:** without `onSelect` the rows are plain `div`s; `meta(row)` adds an end-aligned muted note, `detail(row)` a muted second line.
Tests: `components/groups/__tests__/CategoryBars.test.tsx`.

## Reports (portal) — MUT-175

### HeroFigures / CountUp — `src/hosted/components/reports/HeroFigures.tsx`
**Purpose**: Received (anchor, whole units), Spent and Kept from per-currency `Money` and a `Unit`. ≈ figures open an exact per-currency breakdown (hover, focus-visible or tap; Esc/outside closes) via `usePopover`; a missing rate shows one line per currency. `CountUp` counts up on first paint and morphs after; the digits are `aria-hidden`, an sr-only span carries the final value; reduced motion is instant.

### InsightList / TeaserCard — `src/hosted/components/reports/InsightList.tsx`
**Purpose**: renders `Insight[]` (from `buildInsights`) as plain sentences under "Lately", amounts in LRI isolates and names in FSI isolates; the D3 single-currency label; the dashed teaser with an optional "See insights across all profiles".

### ReportControls — `src/hosted/components/reports/ReportControls.tsx`
**Purpose**: Week | Month | Year radiogroup (arrows follow reading order; Year `aria-disabled` with "Unlocks in …"), the All profiles `role="switch"`, and ‹ › in reading order with bounds. All targets ≥ 44px.

### GlancePage — `src/hosted/pages/views/GlancePage.tsx` (MUT-448, ADR-205)
**Purpose**: account-level Reports at `/reports`. It shows the verdict as sent: the kept hero (≈ only when converted; usual only on finished months), one row per profile (`<ul>` with whole-row links named like a sentence), owed, the footnote and a hint, in one centred 560px column. It also covers first run, skeleton, refresh-failure and all-locked states. Composition only; the in-file `Ledger`, `Row` and `AmountsPanel` aren't shared yet (MUT-451 may lift the ledger into `components/reports/`).
Tests: `pages/__tests__/Glance.test.tsx`.

### Glance data — `src/hosted/data/verdict.ts`, `verdictQueries.ts`
**Purpose**:
- `glanceOf` shapes GET /v1/summaries/verdict into hero, rows, owed and footnote, with no money maths of its own.
- `isFirstRun`, `glanceShellProfile` (the shell's profile on `/reports`) and `allLocked`.
- `useVerdict`: refetch on every visit, staleTime 10 s, no profile header.
- `verdictKey`, `verdictQueryOptions`.
Tests: `data/__tests__/verdict.test.ts`, `verdictQueries.test.tsx`.

### BreakdownButton — `src/hosted/components/reports/HeroFigures.tsx` (exported by MUT-448)
**Purpose**: the ≈ figure as a 44px button that opens a caller-supplied panel (`panel`), with the popover rules pinned in `reportsComponents.test.tsx`. Reports' hero passes `RateBreakdown`; the Glance passes per-currency amounts and the ECB date.

### Reports data — `src/hosted/data/reports.ts`, `reportInsights.ts`, `reportQueries.ts`
**Purpose**: periods and stepping, complete months / stage / unlock month, `combine` (All profiles), `chooseUnit`/`inUnit`/`convertMoney`, `chartBars`/`shareRows`/`monthPoints` (rows arrive shaped); `buildInsights`/`recordViews`; per-profile queries with their own status (`useReportActivity`, `useOwedSummaries`, `useNameDirectories`).
Tests: `data/__tests__/reports.test.ts`, `reportInsights.test.ts`; page: `pages/__tests__/Reports.test.tsx`.

### useSpringScale — `src/hosted/components/groups/useSpringScale.ts`
**Purpose**: paints a scaleX/scaleY before first frame, then springs changes from the presentation value on `UI_SPRING`; reduced motion = value swap + 150 ms opacity dip.

### GroupMembers — `src/hosted/components/groups/GroupMembers.tsx`
**Purpose**: members by day (day headers + rows in one tbody) and Left out (`<details>`), each row's verb from `verbFor`; rows the page removes slide out (`captureRowExit`), rows Undo brings back slide in (`playRowEnter`), focus moves to the neighbouring action. Phone: no Category column, category under the title.

### GroupDrawer / AddToGroupDrawer / InGroupsLine — `src/hosted/components/groups/`
**Purpose**: create/edit/delete a group (422 → fields; GROUP_LIMIT ends the attempt); the add-from-outside picker (pool − members, sequential saves, partial Retry); the expense drawer's "In groups" line (omitted while loading or failing).
Tests: `pages/__tests__/ExpenseGroups.test.tsx`.

### playRowEnter — `src/lib/motion/rowEnter.ts`
**Purpose**: the reverse of `captureRowExit`: a row already in its slot starts 30% toward the inline end, transparent, and settles on `UI_SPRING`; reduced motion fades only; no layout, no motion.
Tests: `src/lib/motion/__tests__/rowEnter.test.ts`.

### useMediaQuery / usePrefersReducedMotion — `src/lib/motion/mediaQuery.ts`
**Purpose**: a media query as state via `useSyncExternalStore` (false without `matchMedia`). Moved from `src/hooks` so the portal can use it; `src/hooks/usePrefersReducedMotion.ts` re-exports.

### InPlaceConfirm / useConfirmStep — `src/hosted/components/InPlaceConfirm.tsx` (new, MUT-417)
DESIGN.md's destructive confirm as one component: `InPlaceConfirm({ message, cancelLabel, confirmLabel, busy, onCancel, onConfirm })` is a `role="group"` named by its sentence, Cancel focused on mount, the action `variant="danger"` (`isLoading` while busy), and Escape cancels without reaching the drawer's document listener. `useConfirmStep()` gives `{ open, ask, cancel, close, triggerRef }`: put `triggerRef` on the Delete that opens it, and `cancel` returns focus there. Used in place of the drawer footer by `ExpenseDrawer` and `ConversionDrawer`. CSS `hp-confirm-inline`, `hp-confirm-actions`. MUT-461 (TD-267): `message` may be a ReactNode; `children` go under it (a refusal, a switch); `variant` `danger` (default) or `primary`; `appearance` `box` (default, the drawers' tinted confirm) or `row` (in a list row, the passkey rows' look, small buttons); `keepLabelWhileLoading`; `cancelWhileBusy={false}` disables Cancel and Escape while busy. `OperatorConfirm` is built on it. Older hand-rolled copies (`GroupDrawer`, `ProfileOwnersSection`, `PasskeyRow`) predate it. Tests: `components/__tests__/InPlaceConfirm.test.tsx`.

### Toast action — `src/hosted/components/Toast.tsx`
`show(message, { tone, action: { label, onAction } })`: a `.press` link-button in either tone; using it closes the toast; hover/focus holds the 6 s timer.
MUT-2206: `onClose?: () => void` runs once when the toast goes without its action (ran out, or another toast replaced it, or the provider unmounts); the held-delete pattern sends its write there.
MUT-722: `detail?: string` adds a quieter second line under the message (`.hp-toast-detail`), read with it in the polite region; used by the save toast's "Finish setting up invoicing" hint.

### useSetupHint — `src/hosted/components/setupHint.ts`
**Purpose** (MUT-722, ADR-278): whether a profile where invoicing is available has a setup that can't issue yet (`due`), the first missing step (`step`), and `takeToday()` (true once a day per person and profile, remembered in `localStorage`). Also `invoicingAvailable`, `firstMissingStep`, `parseSetupStepSearch` (the setup route's `?step=`). Tests: `components/__tests__/setupHint.test.ts`.

## Local mode (portal) — MUT-286

### landingUrl / leaveFor — `src/hosted/session/landingUrl.ts` (new, MUT-2548)
**Purpose**: where a sign-out ends. `landingUrl(language)` is the website's home on `__HOSTED_OFFER_URL__`'s origin (null in a build that names none: sign-in is the fallback); `leaveFor(url)` blanks the page (`useLeaving`, read by the root layout) and replaces it. Tests stub `leaving.replace`. Tests: `session/__tests__/landingUrl.test.ts`, `auth-states.test.tsx`; QA `portal.signin.sign-out`.

### signedIn — `src/hosted/session/signedIn.ts` (new, MUT-2548)
**Purpose**: `unknown` | `in` | `out` for code outside React (the crash-reporting gate), read from the `/v1/me` query (`watchSignedIn`, main.tsx). Tests: `session/__tests__/signedIn.test.ts`.

### HostedYourDataDrawer — `src/hosted/components/HostedYourDataDrawer.tsx` (new, MUT-325)
**Purpose**: Your data signed in, the `?yourData=true` drawer key. Profile checklist (all ticked), the "export, not a backup" note, Download my records with a progress bar (`role=progressbar`) and Cancel (closing the drawer cancels too), and the missing-receipt-files count. Loads the export code lazily from `@mut/records-export` and passes `recordsExportTransport` (`data/recordsExportTransport.ts`). Tests: `components/__tests__/HostedYourDataDrawer.test.tsx`; QA `portal.your-data.*`.

### TrialBanner — `src/hosted/components/TrialBanner.tsx` (new, MUT-418)
**Purpose**: Overview's "N days left in your free trial · Add a card" while the person's own trial (personal profile, TRIAL ACTIVE) runs with no card. "Add a card" (only when `isSellable`) opens `?billing=true&step=subscribe`; "Hide for 3 days" stores `banner-snoozed` on the server, not offered in the last 3 days. View model: `data/trialPrompt.ts` (`trialBannerOf`, `trialWelcomeDue`, `optimisticTrialPrompt`; `TrialNotice` is the union MUT-361 extends); writes: `data/trialPromptQueries.ts` (`useAnswerTrialPrompt`). Tests: `components/__tests__/TrialWelcome.test.tsx`, `data/__tests__/trialPrompt.test.ts`; QA `portal-live.billing.trial-banner`.

### PasskeySuggestion — `src/hosted/components/PasskeySuggestion.tsx` (new, MUT-370)
**Purpose**: Overview's "Add a passkey: the more secure way to sign in. Your password still works." card (under `TrialBanner`) while `/v1/me` `user.passkeyPrompt.due`, `passkeySupport()`, not local, not closing, and MUT-418's first-run step is answered. Add a passkey runs `addPasskeyFlow()` (stepUp → `openPasskeys()`; added → toast + `passkeysChanged`); Not now → `useAnswerPasskeyPrompt` (`data/passkeyPromptQueries.ts`, optimistic). View model `data/passkeyPrompt.ts` (`passkeySuggestionShows`, `optimisticPasskeyPrompt`). `passkeysChanged(queryClient)` (`passkeys/addPasskey.ts`) refreshes the passkey list and Me after any add/remove. Tests: `components/__tests__/PasskeySuggestion.test.tsx`, `data/__tests__/passkeyPrompt.test.ts`; QA `portal-selfservice.passkeys.suggest-*`.

### SetupPasskeyStep — `src/hosted/pages/auth/SetupPasskeyStep.tsx` (new, MUT-619)
**Purpose**: `/setup`'s last step after the password is set and the person signed in: "Create a passkey" / Not now, in the setup card. Props `link` (setup | reset | signup, for analytics), `password` (sent once if the add needs a step-up past 10 minutes), `onDone` (where setup goes next). Create → `addPasskeyFlow()`, marks the cached Me `passkeyPrompt.due=false`, toast, `onDone`; cancelled/failed → a note, both buttons stay; Not now → `useAnswerPasskeyPrompt` (≤ 15 s), `onDone`. Shown by `SetupPage` when `passkeyOfferable(me, …)` (`data/passkeyPrompt.ts`, shared with `PasskeySuggestion`). Tests: `pages/auth/__tests__/SetupPasskeyStep.test.tsx`; QA `portal-selfservice.setup.passkey-*`.

### LapseBanner / LockedScreen — `src/hosted/components/LapseGate.tsx` (new, MUT-361)
**Purpose**: the lapse gate in the portal. `LapseBanner` (in `ProfileLayout`, above every page of the profile): GRACE "We couldn't take your last payment · Update your card", READ_ONLY "This profile is read-only" (trial: the lock date; paid lapse: never locks; NONE: no plan) with Subscribe (only where `GET /v1/billing` `coveredProfileIds` has the profile; otherwise "ask its creator") and Download my records. `LockedScreen` replaces the page on a LOCKED profile (the shell drops its section nav). View model: `data/trialPrompt.ts` (`lapseNoticeOf`, `billingGateOf`, `personStandingOf`; `TrialNotice` union); hooks `useWriteGate`, `useWritableFor`, `usePersonWritable` (`session/me.tsx`). Every write affordance reads the gate: `incomeAffordancesFor/redateAffordancesFor/canAddClient/canRedate*` take `writable`; the portal `Drawer` takes `readOnly` (note, no footer) with `ReadOnlyFields` around its fields. Tests: `components/__tests__/LapseGate.test.tsx`, `data/__tests__/trialPrompt.test.ts`, `__tests__/queryClient.test.ts`; QA `portal.billing.read-only|locked|locked-arabic-phone|grace|paid-lapse`, `portal-live.billing.lapse-gate`.

### TrialWelcomeOpener — `src/hosted/shell/TrialWelcomeOpener.tsx` (new, MUT-418)
**Purpose**: in `HostedShell`, opens the first-run trial step (`?billing=true&step=welcome`, replace) for a first sign-in that didn't pass /setup's `firstRunPath`, once per page (`session/trialWelcomeOffer.ts`, reset by `endSession`; showing the step spends the offer). QA `portal-live.billing.trial-start`, `portal-selfservice.signup.review-webmail`.

### OfferTopLine — `src/hosted/components/OfferTopLine.tsx` (new, MUT-525)
**Purpose**: the launch offer's one line, "Launch offer: 50% off your first year on Yearly, until <date>." (`hosted.billing.offer.topLine`), in plain `--text` with no box, icon or colour (DD9b). Used in BillingDrawer's Subscribe step (with "Ends today" on the last Jerusalem day, DD10d), above Subscribe in its status panels, and in `LapseGate`'s read-only and locked notices (DD13). `place` fires `billing_offer_shown` once per page view. View model: `data/billingView.ts` `eligibleOfferOf`, `offerFor` (the Subscribe step's per-currency offer: list, first year, renewal day, carried first charge), `offerDay`, `offerEndsToday`, `offerAnalyticsName`, `renewalPriceOf` (DD3). The server's twin is `server/src/billing/offer.ts` (decides from the coupon) with `offer-read.ts` (cached / fresh reads, fail open). Tests: `BillingDrawer.test.tsx`, `LapseGate.test.tsx`, `TrialWelcome.test.tsx`, `billingView.test.ts`.

### BillingDrawer — `src/hosted/components/BillingDrawer.tsx` (new, MUT-362)
**Purpose**: Settings › Billing, You › Account's drawer (`?billing=true`, signed in only, `AccountDrawers`). One `Drawer` frame for every state (loading skeleton, load error + Try again, status, Subscribe step). Status first (DR1): chip coloured by meaning (DR8), headline, the one action (Subscribe / Manage billing / Pay in Manage billing / Contact us), then both currencies' prices, the VAT sentence and the cancel rule (DR12); "open soon" without Stripe or prices (DR4/DR5). MUT-418: `?step=welcome` is the first-run trial step (Add a card now (recommended) → Subscribe by replace, Not now/close → `welcome-skipped`), and a `trialing` subscription reads "Card added. Your first charge is on <date>". Subscribe is `?step=subscribe` (DR2): country with no default (DR11, `data/countries.ts`), `RadioCards` buyer, `SegmentedControl` interval with the computed saving (DR7), contact us outside the consumer countries, the English heads-up (DR6), Continue pinned in the footer. `?checkout=success` polls `/v1/billing` and `/v1/me` every 2 s for 30 s (D4). Leaves for Stripe through `stripeNavigation.assign` (`data/billingQueries.ts`). View model: `data/billingView.ts` (`billingViewOf`, `profilesListOf`, `checkoutRouteOf`, `yearlySavingOf`, `daysLeft`). Tests: `components/__tests__/BillingDrawer.test.tsx`, `data/__tests__/billingView.test.ts`, `data/__tests__/countries.test.ts`; QA `portal.billing.open-soon`, `portal-live.billing.*`.

### Button `keepLabelWhileLoading` — `src/components/ui/Button.tsx` (MUT-362 review, DR4)
**Purpose**: opt-in busy state that keeps the label beside the spinner and the focus on the button (`aria-disabled`, clicks ignored) instead of hiding the label and disabling. Use it for a busy button the person is watching (Billing's Continue to payment and Manage billing).

### RadioCards — `src/hosted/components/RadioCards.tsx` (new, MUT-362 DR9)
**Purpose**: native radio cards (label + one-line note, arrow keys, optional disabled-with-reason card) on the `hp-type-card` styles. `ProfileTypeCards` wraps it for Personal | Business; Billing uses it for For yourself | For a business. Use it for any two-to-four-way choice that needs a note per option.
MUT-665: an option may carry `art` (a small drawing at the card's start, decoration only), as the Statement drawer's layout glyphs do.

### StatementLinkSection — `src/hosted/components/ledger/StatementLinkSection.tsx` (new, MUT-665)
**Purpose**: the Statement drawer's live link for one client and currency: No active link + Create link, or On with the open count and date, Copy link and Turn off (an `InPlaceConfirm` row, then an Undo toast that calls restore). Owner only; the drawer shows it on the PDF formats. Data: `src/hosted/data/statementLinks.ts` (`useStatementLinks`, `useStatementLinkActions`, writing the list in place). Tests: `components/ledger/__tests__/StatementDrawerPdf.test.tsx`. Its Undo toast carries the drain bar (`drain: true`).

### Statement drawer, round 2 (MUT-665, 2026-11-29)
- `src/hosted/data/statementFormat.ts`: `STATEMENT_FORMATS`, `statementFormatKey(userId, profileId)` (`mutaba3a-statement-format:<user>:<profile>`), `readStatementFormat`, `rememberStatementFormat` (localStorage in try/catch, the `firmBanner.ts` precedent), `initialStatementFormat({ signedOut, owner, remembered, offered? })`. Any other per-profile "open on the last choice" UI state reuses this shape. Tests: `data/__tests__/statementFormat.test.ts`.
- `src/hosted/components/ledger/useStatementMaking.ts`: `useStatementMaking()` → `{ phase, start, finish, stop }` for a server-made file: nothing for `LOADER_DELAY_MS`, `making`, `slow` at `LOADER_SLOW_MS`, `ready` held `STATEMENT_READY_HOLD_MS`. Rendered by the drawer's `MakingStatus` (`.hp-statement-making*`). Reuse it for any other "the server is making a file" wait in a drawer. Tests: `ledger/__tests__/useStatementMaking.test.ts`.

### exportHostedRecords — `src/hosted/recordsExport/hostedExport.ts` (new, MUT-325)
**Purpose**: builds the records file from the signed-in export routes: per-profile `records.json` merged, receipts fetched 4 at a time (429 waited out, two failed tries or a wrong size → left out and counted), zipped by `zipRecordsArchive`. Typed by `session/recordsExportContract.ts`. Tests: `recordsExport/__tests__/hostedExport.test.ts`, `hosted-export-parity.test.ts`, `hosted-export-large.test.ts`.

### Records-file codec — `server/src/records-file/` (new, MUT-325)
**Purpose**: the one records-file text, for the export route and the portal's Download: `format.ts` (`CURRENT_STORE_SNAPSHOT_VERSION`, with its history), `codec.ts` (`encodeTagged`/`decodeTagged`, `encodeRecordsFileText`, the pulled `recordsFileChunks`, `SNAPSHOT_FIELDS`, `HOSTED_EXPORT_ORIGIN`), `export.ts` (`profileExportPages`, `localPersonOf`, `localProfileOf`, `localMembershipOf`), `local-person.ts` (`LOCAL_PERSON_EMAIL`). The portal's `recordsExport/recordsFile.ts` builds on it. Tests: `server/src/records-file/__tests__/`.

### send — `src/hosted/api/client.ts` (extended, MUT-325)
**Purpose**: `request()`'s routing and error handling without reading the body, for responses read as text or bytes; `request()` is `send()` + JSON.

### ReloadToContinue — `src/hosted/pages/auth/BootScreens.tsx`
**Purpose**: the D1 screen when another tab saved this device's records with a newer build (`ApiError` code `LOCAL_FORMAT_TOO_NEW`), shown by `AuthGate`. MUT-149: `stop="CRASH"` is also the full-page crash screen (the router's `defaultErrorComponent`, and `PortalProviders`' `ErrorBoundary` fallback); each stop names its copy and button key in `STOP_COPY`. The title takes focus on mount. Tests: `observability/__tests__/crashScreens.test.tsx`.

### CrashCard — `src/hosted/components/QueryView.tsx` (new, MUT-149)
**Purpose**: a page inside a profile crashed. The router shows it in place of the page (`errorComponent` on every profile child route), so the shell stays; leaving the page clears it. `Unreachable`'s markup, one Reload, `hosted.crash` copy, never the error's text; the title takes focus. Tests: `observability/__tests__/crashScreens.test.tsx`.

### useFocusOnMount — `src/hosted/components/focusOnMount.ts` (new, MUT-149)
**Purpose**: returns a ref that is focused once on mount, for a screen that replaces the page (give the element `tabIndex={-1}`). Used by `ReloadToContinue` and `CrashCard`.

### LastResortBoundary — `src/hosted/observability/LastResortBoundary.tsx` (new, MUT-149)
**Purpose**: the portal's outermost boundary in `main.tsx`, above every provider: reuses `ErrorBoundary` with a static Arabic-then-English screen read straight from the dictionaries, and reports through the crash gate. Tests: `observability/__tests__/LastResortBoundary.test.tsx`.

### LandingCrashScreen — `src/pages/landing/observability/LandingCrashScreen.tsx` (new, MUT-150)
**Purpose**: what a website page shows when it crashes: `landing.crash` copy in the visitor's language, one Reload, never the error's text and nothing about "your data". Reuses `ErrorBoundary`'s `.error-boundary-*` styles, which `main.tsx` always loads. Rendered as the `fallback` of the landing's `ErrorBoundary` (`LandingShell` in `main.tsx`), whose `onError` reports the crash. Tests: `observability/__tests__/LandingCrashScreen.test.tsx`.

### landingRoute — `src/pages/landing/marketingPath.ts` (new, MUT-150)
**Purpose**: the one list of website pages: `'/' | '/download' | '/privacy' | '/terms' | '/terms/:version' | null`. `main.tsx` renders from it, and the landing's error reports start, send and tag their route from it. Add or retire a website page here.

### afterLoadIdle — `src/pages/landing/afterLoadIdle.ts` (moved, MUT-150)
**Purpose**: runs a callback after the page has loaded, then once the browser is idle (1.5 s fallback); returns the cancel. The first-paint rule for the landing's lazy SDKs: PostHog (`useLandingAnalytics`) and Sentry (the landing gate).

### browserSentryOptions — `src/lib/observability/browserSentry.ts` (new, MUT-149)
**Purpose**: Sentry init options for a browser surface (`portal`, `landing`): the ADR-091 contract's SDK options, `dataCollection` off, and `beforeSend`/`beforeBreadcrumb` through MUT-148's `scrubEvent`; takes the surface's `dropEvent` and lazy `tags`. Types-only SDK import. Tests: `src/lib/observability/__tests__/browserSentry.test.ts`.

### ProjectPicker `canCreate` / `currency` — `src/hosted/components/ProjectPicker.tsx` (extended, MUT-318)
**Purpose**: the portal's matter field offers "Add matter: «name»" when `canCreate` (`canAddClient(profile)`), a client is chosen (`customerId`) and the client has no matter of that name; picking creates it in `currency` through `useCreateProject` (`data/projectQueries.ts`) and picks it. With no client chosen: no Add row, a polite hint (`describedBy`), and each row names its client. Used by IncomeCaptureDrawer and ExpenseDrawer. Tests: `components/__tests__/ProjectPicker.test.tsx`.

### usePendingPicks — `src/hosted/components/usePendingPicks.ts` (new, MUT-318 reconcile)
**Purpose**: holds a hosted drawer's Save while a picker's Add «name» is in flight. Returns `{ pending, track, guard }`: pass `track` as the pickers' `onCreatingChange`, `pending` to Save's disabled/aria-disabled, and wrap the form's submit in `guard(...)`. ClientPicker and ProjectPicker take `onCreatingChange`. Tests: `IncomeCaptureDrawer.test.tsx` › holds Save / Enter held; `ExpenseDrawer.test.tsx` › holds Save.

### useMatterCascade — `src/hosted/components/useMatterCascade.ts` (new, MUT-318)
**Purpose**: the hosted drawers' wiring of `useClientProjectCascade` over every client's matters (`ownerOf: customerId`); returns the client field's `flashSignal`. Tests: drawer tests (`IncomeCaptureDrawer.test.tsx` › matters).

### useClientProjectCascade — `src/lib/forms/useClientProjectCascade.ts` (moved from `src/hooks/`, MUT-318)
**Purpose**: client ↔ project cascade for any react-hook-form form; generic project type, `ownerOf` (default `clientId`), `onAutoFill`. Used by the local Income/Expense drawers and the portal's (via useMatterCascade). Tests: `src/lib/forms/__tests__/useClientProjectCascade.test.tsx`.

### EntityTypeahead `describedBy` / `flashSignal` (extended, MUT-318)
**Purpose**: `describedBy` sets the input's `aria-describedby`; `flashSignal` plays the cascade flash when it changes. Internally: read-only (never disabled) while an async pick saves, and the `create-success` pulse when a create resolves picked. ClientTypeahead (local) and ClientPicker (portal) pass `flashSignal` through. Tests: `EntityTypeahead.test.tsx` › saving and cues.

### ClientPicker `canCreate` — `src/hosted/components/ClientPicker.tsx` (extended, MUT-286)
**Purpose**: the portal's client field now offers "Add client: «name»" when `canCreate` (`canAddClient(profile)`, `data/incomeAffordances.ts`) and no client has the typed name; picking creates it through `useCreateCustomer` (`data/customerQueries.ts`) and picks it. Without `canCreate` it is unchanged. Used by IncomeCaptureDrawer and ExpenseDrawer (`canAddClient` prop). Tests: `components/__tests__/ClientPicker.test.tsx`.

## Terms of service — MUT-324 (ADR-102)

### LegalPage — `src/pages/landing/LegalPage.tsx` (new, extracted from PrivacyPolicyPage)
Landing chrome plus a dated, titled-sections legal document. `sections: { title, paragraphs[] }[]`, optional `updated`/`intro`, `after` slot, `loading` (sets `aria-busy`), and `textLanguage` (sets lang/dir on the text when it differs from the page's, as in /terms?lang; MUT-324 review). Used by `PrivacyPolicyPage` and `TermsPage`. Usage: `<LegalPage title={…} updated={…} intro={…} sections={…} />`. Tests: `PrivacyPolicyPage.test.tsx`, `TermsPage.test.tsx`.

### TermsPage — `src/pages/landing/TermsPage.tsx`
`/terms` (latest) and `/terms/<version>`: loads the frozen text through `src/content/legal/terms.ts` (`loadTerms`, `TERMS_VERSIONS`, `LATEST_TERMS_VERSION`, `termsVersionOf`), in the page language unless a portal link names one (`?lang=en|ar`, read by `legalLanguageOf`). That language applies to the text only (LegalPage `textLanguage`) and is never stored. An unknown version says so and links `/terms`, keeping `?lang`.

### legalLanguageOf — `src/content/legal/language.ts` (MUT-356)
`legalLanguageOf(search)`: the `?lang=en|ar` a link to `/terms` or `/privacy` names, or null (absent or unknown). Shared by `TermsPage` and `PrivacyPolicyPage` (lifted from MUT-324's `termsLanguageOf`). Tests: `src/content/legal/__tests__/language.test.ts`.

### useTIn — `src/lib/i18n/context.tsx` (MUT-356)
`useTIn(language | null)`: `t` over the app dictionaries for a text that names its own language, else the page's `t`. Reads dictionaries only, so the page language and the stored choice stay as they are. App and landing only (the portal has its own dictionaries). Used by `PrivacyPolicyPage` for `/privacy?lang`. Tests: `PrivacyPolicyPage.test.tsx` (`?lang`).

### termsManifest — `src/content/legal/termsManifest.ts` (Node only)
Builds `/legal/terms-versions.json` (version + sha256 per language) for the web build's `legalTermsManifest()` Vite plugin and the pin test. Never import it from page code.

### TermsUpdatePage — `src/hosted/pages/auth/TermsUpdatePage.tsx`
The portal's "We've updated our terms" step, rendered by `AuthGate` (prop `version` only) when `Me.terms.accepted === false`: read the version (new tab, `?lang` = page language), I agree (`api.acceptTerms`), Sign out, and the support line (a mailto link). It keeps the version it showed: a different one from a /v1/me refetch, or named by a 409 `TERMS_VERSION_STALE`, replaces it and shows "the terms changed". A success cancels in-flight /v1/me fetches and writes through an updater.

### termsHref / TERMS_CLIENT_RELEASE / SUPPORT_EMAIL — `src/hosted/terms.ts`
`termsHref(language, version?)` reads the `__TERMS_URL__` build define (ADR-076 typeof guard; '' when unset) and always adds `?lang=<language>`, the language the acceptance records. Used by SetupPage, TermsUpdatePage, YouApp and SignInPage.
`TERMS_CLIENT_RELEASE` (MUT-354) is `web-v<APP_VERSION>`, the `clientRelease` SetupPage and TermsUpdatePage send with each acceptance.

### termsAcceptanceOf / termsAcceptedAudit — `server/src/terms-acceptance.ts`
The acceptance row for the current terms (sha256 by locale, surface from `Session.kind`, MUT-354 the request's `clientRelease` or null), and its `user.terms_accepted` audit on owned profiles only. Shared by the setup redeem and `POST /v1/me/terms-acceptance`.

### scrubEvent / SENTRY_RULES — `server/src/observability/sentry-scrub.ts`, `sentry-rules.ts` (MUT-148)
ADR-091's whole-event scrubber, `scrubEvent(event, surface) → event | null` (null = an ignored error), over the
contract embedded in `SENTRY_RULES`. Pure, no `node:*`: MUT-149 (portal) and MUT-150 (landing) import it as their
`beforeSend` instead of writing a second scrubber. Proven against every surface's fixtures.

### ErrorReporter / NOOP_REPORTER / runScript / shutdownAndFlush — `server/src/observability/reporter.ts` (MUT-148)
The reporting seam (see PATTERNS). `runScript(name, reporter, body)` logs, reports and sets exit code 1 on a crash,
then flushes; `shutdownAndFlush` closes, disconnects, flushes (2 s), exits. `createSentryReporter` /
`createScriptReporter` / `apiRelease` in `sentry-node.ts` build the real one.

### Mailer / createMailer / renderMail / sendPasswordNotice — `server/src/email/` (MUT-359, ADR-174)
MUT-468 (ADR-214): `renderMail(template, locale, vars, frame?)` — `frame = { to, artOrigin, websiteOrigin }` (the mailer passes it from `PORTAL_ORIGIN`/`WEBSITE_ORIGIN`); `templates/look.ts` exports `LOOK`, `artFor(look, locale)`, `ART_FILES`, `MOODS`, `isCustomerTemplate`; `layout.ts` exports `TEXT_PAIRS`, `SECONDARY_INK`. `npm --prefix server run mail:preview` renders every mail.
The one way the server sends mail. `createMailer({ transport, store, logger, now, fromAddress, replyTo, limits })` →
`mailer.send({ to, template, locale, vars, idempotencyKey })` → an outcome, never a throw for an expected case.
Templates: add an id to `TEMPLATE_IDS`, its vars to `TemplateVars` (no money, no dates) and its en + ar copy to
`templates/copy.ts`; mark it in `RECOVERY_TEMPLATES` if it gets someone back into their account (it may then use
the cap's reserve), and in `RECIPIENT_CAP_EXEMPT` only if it is credential-gated. Transports:
`createResendTransport`, `createLogTransport`, `MemoryMailTransport` (also the dev outbox), `NOOP_TRANSPORT`.
`verifySvixSignature` (`svix.ts`) and `suppressionsFrom` (`resend-webhook.ts`) serve the webhook.
`sendPasswordNotice(mailer, logger, person, { first, signInLink, requestId })` is the template for a post-commit
notice. Tests: `server/src/email/__tests__/`.

### findLookAlikes / LOOK_ALIKE_ITEM — `server/src/mcp/read-tools.ts` (MUT-437, ADR-202)
- The look-alikes of one purchase (the `expenses/similarity.ts` rule), best first, ≤10: one profile or every owned/co-owned profile (LOCKED left out) plus the inbox; `exclude` drops ids before the cut; each item has `vendorMatch`, `hasReceipt`, `canAttachReceipt`. Used by `find_similar_expenses` and every agent expense write (`assertNoLookAlikes`). Tests: `mcp-read-tools.test.ts`, `mcp-write-tools.test.ts`.

### prepareInboxExpenseFiling / commitInboxExpenseFiling — `server/src/inbox/file-expense.ts` (MUT-437)
- Filing an inbox entry as an expense: prepare runs every rule (kind, currency, the date bounds in the profile's timezone, links, category) and writes nothing; commit resolves the vendor, creates the expense and removes the entry in one transaction, touches the vendor and audits (`auditMetadata` for extras). Used by POST /v1/inbox/{id}/file-as-expense and `file_inbox_entry`. Tests: `inbox-filing.test.ts`, `mcp-write-tools.test.ts`.

### agentWriteLock — `LedgerStore.agentWriteLock.run(userId, fn)` (MUT-437)
- One agent expense write per person at a time: Postgres `pg_advisory_xact_lock(437, hashtext(userId))` in a 15 s transaction; memory, a promise chain. Agents only (`sessionOnly`). Contract: `store-contract-agent-lock.ts`.

### selfServiceRoutes / SELF_SERVICE_POLICY / createTurnstileVerifier — `server/src/routes/self-service.ts`, `server/src/auth/{self-service,turnstile}.ts` (MUT-366, ADR-175)
`selfServiceRoutes({ store, settings, mailer, logger, options })` mounts `POST /v1/signups` and
`POST /v1/account-recovery`; `defaultSelfServiceOptions()` gives the production budgets with signup off.
`SELF_SERVICE_POLICY` holds the link lives, budgets and floors; `signupLinkState`, `recoveryPurposeOf`,
`signupAccountOutcome` (MUT-367's seam), `defaultDisplayName` and `answerNoEarlierThan` are the pure rules.
`createTurnstileVerifier({ secret, fetch?, timeoutMs?, logger? })` → `verify(token, { ip, action, idempotencyKey })`;
`UNCONFIGURED_TURNSTILE` refuses everything. Reuse the verifier for any other public form (MUT-197's landing form).
Tests: `server/src/auth/__tests__/{self-service,turnstile}.test.ts`, `server/src/__tests__/routes-self-service.test.ts`.

### createDomainScreen / DomainChecker / CachedDomainChecker — `server/src/email/domains/` (MUT-367, ADR-178)
- **`createDomainScreen({ checker, now, logger }).screen(email)`** returns `refused` (`disposable`, `no-mail`) or `classified` (`domain`, `domainClass` BUSINESS | BUSINESS_UNVERIFIED | WEBMAIL, `reasons`).
- **Checkers:**
  - `createDnsDomainChecker({ rdap, resolver?, budgetMs? })`: DNS plus `createRdapClient({ fetch, now })`;
  - `createFixtureDomainChecker(now)`: the `FIXTURE_DOMAINS` table;
  - `new CachedDomainChecker(inner, { now })`: 24 h / 10 min.
- **`classifyDomainFacts(facts, now)`** is the pure rule.
- **Lists:**
  - `loadDomainList('disposable' | 'free-webmail' | 'relay')`;
  - `isListedDomain(domain, list)` (matches parents too);
  - `parseDomainList(text)` (throws on a bad line).
- **Reuse:** reuse the screen for any other place that must judge an address (MUT-306 invites).
- **Tests:** `server/src/email/domains/__tests__/`.

### createReviewDigest / adminSignupReviewRoutes — `server/src/email/review-digest.ts`, `server/src/routes/admin-signup-reviews.ts` (MUT-367)
- **`createReviewDigest({ store, mailer, logger, now, to }).announce()`:** at most one `review-digest` per UTC hour, only for reviews not yet announced, serialised. `msUntilNextSweep(now)` aligns the timer.
- **`adminSignupReviewRoutes({ store, mailer, logger, settings, supportAddress })`** mounts list, approve and decline under `/admin/v1/signup-reviews`.
- **Store:** `store.signupReviews` (list, findByUser, digestFacts, markNotified, approve, decline), operator-only.
- **Tests:** `server/src/email/__tests__/review-digest.test.ts`, `server/src/__tests__/routes-signup-review.test.ts`, `store-contract-signup-reviews.ts`.


### AuthLayout / EmailLinkForm / CheckEmailNotice / UnderReviewNotice / SignedOutOnly — `src/hosted/pages/auth/` (MUT-368, ADR-179)
- **`AuthLayout`:** the frame of every signed-out page (language switch, wordmark, `<main>`). Sign-in, /setup, /signup, /recover and the under-review screen use it; a new signed-out page does too.
- **`EmailLinkForm({ action, title, lead, submitLabel, initialEmail, send, onSent, onClosed?, children? })`:** email + Turnstile + one button. It maps refusals through `selfServiceFailure` (`selfService.ts`, pure) and keeps the email. A press before the token waits for it. Reuse it for any public "mail me a link" form.
- **`SignInCodeStep({ email, onSignedIn, onUnderReview, onUsePassword })`** (MUT-618, ADR-256): the emailed-code step that replaces the sign-in form. It asks for the code as soon as the Turnstile check passes, then takes six digits (`autocomplete="one-time-code"`, `codeDigits` turns Arabic-Indic digits into ASCII). Resend waits 60 s. Refusals are mapped by `codeFailure` (`signInCode.ts`, pure).
- **`CheckEmailNotice({ title, body, sentAt, onSendAgain })`:** the one answer screen, with Send again after `SEND_AGAIN_COOLDOWN_MS`. `SentenceWithEmail` puts an address inside translated text, isolated in `<bdi>`.
- **`UnderReviewNotice({ onLeave })`:** the under-review screen. Its Sign out ends a real session if one exists, else calls `onLeave`.
- **`SignedOutOnly`:** sends a signed-in person Home (asks the server only in remote mode).
- **Tests:** `src/hosted/pages/auth/__tests__/{SignupPage,RecoverPage,SignInPage,SetupPage,selfService}.test.ts(x)`.

### loadTurnstile / useTurnstile / TurnstileWidget — `src/hosted/components/turnstile/` (MUT-368)
- **`loadTurnstile()`:** Cloudflare's script once per page (explicit render, `onload` hook, 15 s give-up, retried after a failure).
- **`useTurnstile({ action, language, load?, onToken? })`** returns `{ containerRef, token, status: 'loading'|'ready'|'failed', reset, retry }`. It renders again on an action or language change, and removes the widget on unmount. Call `reset()` after every answer; tokens are single-use.
- **`TurnstileWidget`:** the reserved box plus the failure line (Try again, support address).
- **Reuse:** the landing's request form (MUT-197) can reuse the loader and hook.
- **Tests:** `components/turnstile/__tests__/`. Page tests use `src/hosted/__tests__/turnstile.ts` (`fakeTurnstile('pass'|'hold'|'fail')`).

### TimezoneChoice / useSelfServiceDoors / firstRunPath (MUT-368)
- **`TimezoneChoice`** (`src/hosted/components/`): a new profile's zone as "<zone> (this browser) · Change", then the full list. Used by New profile and the SIGNUP setup page.
- **`useSelfServiceDoors()` / `selfServiceQuery`** (`src/hosted/session/selfServiceDoors.ts`): `GET /v1/self-service`, once per page; a failure reads as closed.
- **`firstRunPath(me)`** (`src/hosted/session/firstRun.ts`): where a new account lands. MUT-418 adds its trial step here.
- **QA:** `qa/support/{selfservice-live.mjs,selfService.ts,turnstile.ts}` (the `portal-selfservice` app). `stubTurnstile(page, 'pass'|'fail')` answers Cloudflare's script for any spec.


### Close my account — MUT-333 (ADR-188)
- `server/src/accounts/closure.ts`: `GRACE_DAYS`, `closureDeadline`, `CLOSING_OPEN_ENDPOINTS`, `closingRefusal`, `isAccountGone`, `isDueForPurge`, `subscriptionActionsAtClose`, `deletionDayOf`.
- `server/src/accounts/purge-plan.ts`: `decidePurge`, `transferTargetOf`, `purgeAuditRows` (both stores decide alike).
- `server/src/accounts/purge-run.ts`: `runAccountPurge({ store, stripe, storage, logger, now, dryRun })` → `{ summary, rows }`.
- `server/src/auth/current-password.ts`: `verifyCurrentPassword` (change password and close share it).
- `server/src/billing/stripe/account-gateway.ts`: `AccountStripeGateway` (`customersOf`, `liveSubscriptionsOf`, `setCancelAtPeriodEnd`, `cancelNow`, `expireOpenCheckouts`, `deleteCustomer`); `FakeAccountStripeGateway` in `__tests__/fake.ts`.
- `AttachmentStorage.removePrefix(prefix)` and `profileStoragePrefix(organizationId)` (`server/src/attachments/`).
- `server/src/repositories/prisma-purge-tables.ts`: `PURGE_PROFILE_TABLES`, `PURGE_USER_COLUMNS`, `PURGE_UNKEYED_USER_COLUMNS`.
- Portal: `BarmajiyatDoorPage`, `DoorPassword` (`src/hosted/pages/auth/identity/`): the compulsory Barmajiyat step (ADR-810); `useOwesBarmajiyat` for a signed-in page outside `AuthGate`; `identityPageAnswers`; `goToIdentityPage({ door: true })` links the open account.
- Portal: `CloseAccountDrawer` (`src/hosted/components/`), `AccountClosingPage` (`src/hosted/pages/auth/`), `closeAccountImpactOf` / `closingDayLabel` (`src/hosted/data/closeAccount.ts`); `useAccountDrawers().openCloseAccount`.

### Passkeys — MUT-115 (ADR-190)
- `server/src/auth/webauthn.ts`: `webauthnConfigOf`, `creationOptions`, `signInOptions`, `verifyCreation`, `verifyAssertion` (`verified` / `refused` / `counter-regressed`), `CHALLENGE_TTL_MS`, `STEP_UP_WINDOW_MS`, `PASSKEY_LIMIT`.
- `server/src/auth/passkey-names.ts`: `passkeyNameFor`, `providerName`, `deviceLabel` (+ `passkey-providers.json`, refreshed by `passkey-providers:update`).
- `server/src/auth/sign-in.ts`: `signInWithPasskey`, `recordSignInFailure`, `issueSession`, `invalidCredentials`, `isLocked`.
- `PasskeyRepository` (`store.passkeys`, memory + Prisma) with the challenge methods; `server/src/routes/passkeys.ts` (`passkeyRoutes`, `PasskeyEvents` — MUT-414's seam).
- Test helper: `server/src/__tests__/helpers/soft-authenticator.ts` (`SoftAuthenticator`: a real ES256 authenticator on node:crypto).
- Portal: `src/hosted/passkeys/webauthn.ts` (`passkeySupport`, `hostUnderRpId`, `createPasskey`, `assertPasskey`, `cancelPasskeyCeremony`), `usePasskeySignIn` (button + autofill), `addPasskeyFlow` / `PASSKEYS_KEY` (`addPasskey.ts`, MUT-370's seam), `PasskeysDrawer` (`src/hosted/components/`), `PasskeyIcon` (`Icons.tsx`), CSS `hp-divider`, `hp-passkey-*`.
- QA: `qa/support/passkeys.ts` (`addVirtualAuthenticator`: Chromium's CDP WebAuthn authenticator).

### Two-step sign-in — MUT-710 (ADR-274)
- Server: `auth/totp.ts` (RFC 6238), `auth/two-factor.ts` (policy, recovery codes, digests, `requireTwoFactor` gate), `auth/two-factor-flow.ts` (`TwoFactorFlow`: challenge, verify, resend, enrolment, log), `auth/sign-in.ts` (`beginOrIssue`, `finishTwoFactor`), `routes/two-factor.ts` (`twoFactorRoutes`, `TWO_FACTOR_ORGANIZATION_INDEPENDENT_ROUTES`, all `open` in the lapse gate), `observability/auth-log.ts` (`authLog`).
- Portal: `src/hosted/twoFactor/` — `TwoFactorStep` (the second step at sign-in, setup and Malafat return), `TwoFactorFields` (code / recovery code / resend), `TwoFactorDrawer` (You › Account: choose, app QR and key or email, recovery codes, manage), `TwoFactorIssuingPrompt` (on `403 TWO_FACTOR_SETUP_REQUIRED`), `twoFactor.ts` (`twoFactorChallengeOf`, `twoFactorFailure`, `answerOf`, `endsTheTry`).
- QA: `qa/support/selfService.ts` `enableTwoFactor`, `appCode`, `codeFromMail`.
- Phone (mutaba3a-flutter): `TwoFactorStep` (`lib/presentation/screens/auth/two_factor_step.dart`), `TwoFactorScreen` (Settings › Two-step sign-in), `TwoFactorIssuingPrompt` (`lib/presentation/widgets/`), `TwoFactorRepository`, `TwoFactorChallenge` / `ApiErrorKind.twoFactor*` (`core/errors.dart`), `AuthService.finishTwoFactor` / `resendTwoFactorCode`.

### OAuth for MCP agents — MUT-434 (ADR-197)
- `server/src/oauth/protocol.ts`: `OAUTH_SCOPES`, `parseScopeParam`, `verifyS256`, `s256Challenge`, `canonicalResource`, `mcpResourceUrl`, `isAcceptableRedirectUri`, `redirectMatches` (any-port loopback), `validateDcrRequest`, `sanitizeClientName`, `authorizationServerMetadata`, `protectedResourceMetadata`.
- `server/src/oauth/trust.ts`: `clientTrust` (by redirect host), `isCimdClientId`, `parseCimdUrl`, `isPublicUnicastAddress`, `validateClientMetadata`, `cimdCacheUntil`, `fetchClientMetadata` (SSRF-guarded).
- `server/src/oauth/service.ts`: `OAuthService` (`register`, `startAuthorization`, `describeRequest`, `decide`, `token`, `authenticateAccess`, `revokeToken`), `OAUTH_TTL`, `isLive`. `server/src/oauth/tokens.ts`: `OAUTH_TOKEN_PREFIX`, `isAccessToken`, `isOAuthToken` (no imports: bundled into the portal's local mode). `server/src/oauth/audit.ts`: `agentAuditFor`, `AGENT_CONNECTED`, `AGENT_DISCONNECTED`.
- `OAuthRepository` (`store.oauth`, memory + Prisma); `authenticateAgent` (`server/src/auth/agent-auth.ts`); `agentStoreGuard`; `createMcpServer` (`server/src/mcp/server.ts`, MUT-435/436's seam for tools); routes `oauth.ts`, `oauth-consent.ts`, `oauth-cleanup.ts`, `mcp.ts`.
- `ErrorReporter.captureMessage` (`server/src/observability/reporter.ts`) for security events.
- Portal: `CopyField` (`src/hosted/components/CopyField.tsx`: read-only LTR value + Copy, polite status), `ConnectClaudeDrawer`, `ConsentPage` + `consentSearch.ts` (`parseConsentSearch`, `consentNavigation` seam) + `consentRules.ts` (MUT-2237: `needsUnverifiedStep`, `offersAccessChoice`, `defaultAccess`, `decisionBody`; the page's unverified step and `RadioCards` access choice), `useHasFeature` (`src/hosted/session/features.ts`), `OAUTH_GRANTS_KEY`. CSS `hp-copy-*`, `hp-connect-*`, `hp-consent-*`.

### Operator console — MUT-460 (ADR-213)
- `src/hosted/operator/stepUp.ts`: `isStepUpFresh(until, now)` (30 s margin), `stepUpWithPasskey()` (`ok` / `cancelled` / `refused` / `noPasskey` / `failed`), `runOperatorAction(action, { withPasskey, onSteppedUp })` (`done` / `needsPasskey` after a 403 / `stepUpFailed` / `error`). No UI; MUT-461/462 reuse it.
- `src/hosted/operator/OperatorStepUp.tsx`: `OperatorStepUpProvider` (remembers a step-up made on the page), `useOperatorRun(serverUntil)` (`run`, `busy`, `failure`, `label`: plain / passkey / confirm), `OperatorConfirm` (the in-row confirm: Cancel focused, Escape cancels, failures in the row), `StepUpFailureBanner`.
- `src/hosted/pages/operator/OperatorLayout.tsx` (title + `SectionTabs` with counts; the step-up provider), `OperatorSignupsPage.tsx`.
- MUT-461 (ADR-215): `OperatorAccountsPage.tsx` (exact-email search, `?email=`; MUT-527: the list), `OperatorAccountPage.tsx` (header, status banner, Access group with in-row confirms, the once-only reset link, profiles with billing), `AccountStatusBadge.tsx` (status → Badge tone; closing wins). `src/hosted/operator/time.ts`: `agoText`, `instantText`, `dayText` (Western digits). `operatorQueries.ts`: `useOperatorAccountSearch`, `useOperatorAccount`, `patchOperatorAccount`. Router: one `OperatorPage` wrapper (local mode → sign in, non-operator → Home).
- Server (MUT-461): `server/src/operator/actions/accounts.ts` `accountActions({store, logger, sessions, reporter})` → `findByEmail`, `mustGet`, `setStatus`, `revokeSessions`, `issueSetupLink`, `view`; `accountAudit`, `accountNotFound`, `mintSetupLink`, `setupLinkAuditMetadata`. `sessions.countLiveForUser`. Test harness `server/src/__tests__/helpers/operator-harness.ts`.
- `src/hosted/data/signupReviews.ts`: `reviewChips` (signup-screen reason codes → ar/en chip keys and tones; unknown → raw), `waitingOf`, `mailWentOut`. `src/hosted/data/operatorQueries.ts`: `OPERATOR_SIGNUPS_KEY`, `useOperatorSignups`, `dropSignup`.
- `useIsOperator` (`src/hosted/session/features.ts`). CSS `hp-operator*` (rows reuse `hp-passkey-*`).
- Server: `createReviewDigest({ reviewLink })`, `REVIEW_PAGE_PATH`.
- QA: `pendingSignup`, `grantOperator`, `signsIn` (`qa/support/selfService.ts`); `liveState().operatorDigest`. MUT-461: `liveSession` / `sessionWorks` (another device's session), `redeemSetupLink`.
- MUT-527 (ADR-234): `OperatorAccountsPage.tsx` is now the list (search as you type, `?q=`, Load more; replaces the exact-email search and `useOperatorAccountSearch`); `OperatorYouPage.tsx` (Your settings, `/operator/you`); `OperatorLayout` adds the fourth tab and the no-passkey note; `OperatorFeaturesSection({ account, stepUpUntil, label? })` (no `own`; reused by Your settings). `src/hosted/operator/featureNames.ts`: `humanizeFeature(key)`, `useFeatureText()` → `{ named, label, sub, confirmOff(email) }` (use it wherever a flag is named). `OperatorStepUp.tsx`: `useStepUpUntil(serverUntil)`. `time.ts`: `clockText`. `operatorQueries.ts`: `useOperatorAccountList(q)` (infinite), `operatorAccountListKey`. Server: `server/src/operator/account-list.ts` (`compareForOperatorList`, `isAfterOperatorCursor`, `matchesOperatorQuery`, `operatorQueryOf`, `encode/decodeOperatorCursor`, limits); `accountActions().list`; `users.listForOperator`. QA: `operatorAccount(email, locale, password?, displayName?)`.


### Server receipt reading — MUT-441 (ADR-220)
- `server/src/receipts/extract/`: `extractReceipt(input, {readerVersion})` → a `ReceiptSuggestion` with per-field confidence (`MIN_FIELD_CONFIDENCE` 0.6, `isConfident`); `fillAbsent(stored, incoming)` fills only absent fields (the server's read and every client write use it, R7), `isCompleteSuggestion`. Pure, no I/O; `server/src/scripts/receipt-bench-extract.ts` runs it for the benchmark. MUT-504: the threshold lives in `confidence.ts`; `rows.ts` `confOf(row, match)` / `labelConf(row, set)` give a value's or a label's own box confidence (`Row.parts`).
- `server/src/receipts/ocr-client.ts`: `HttpOcrClient({baseUrl, authHeaders?})` (the sidecar's `/v1/read` contract), `OcrReadError(code)` with fixed messages, `OcrResultSchema`. Reuse the error pattern on any path that handles document content.
- `server/src/receipts/reading/`: `ReadDispatcher` with `InlineDispatcher({delayMs?})` and `CloudTasksDispatcher` (named HTTP tasks with an OIDC token); `googleOidcVerifier({audience, allowedEmails})` for a job route that takes only Google-signed tokens; `googleIdTokenHeaders(audience)` for service-to-service calls; `createReceiptReader` (read one, sweep, backlog; `READ_LEASE_MS`, `MAX_READ_ATTEMPTS`, `READ_GIVE_UP_MS`). MUT-56's scanner can reuse the dispatcher, verifier and ID-token helper.
- `server/ocr/`: the `receipt-ocr` sidecar (`app/main.py` `create_app`, `ProcessWorker`), `run_local.sh`, `bench/run.py`, `check_licenses.py`.
- Portal: `useReceipt` returns `readingShown` and polls while `reading === 'pending'` (`READING_POLL_MS`, `READING_POLL_MAX_MS`); `ReceiptReview`'s `useLateSuggestion` fills untouched fields from a suggestion that lands after mount.

### Receipt move — MUT-503 (ADR-228)
- `MoreActionsMenu` — `src/hosted/components/MoreActionsMenu.tsx`: a "⋯" button and its menu on `usePopover` (↑/↓, Home, End; Escape returns focus; choosing closes first). Props `label`, `actions: {label, onSelect}[]`, `buttonClassName`, `panelClassName`, optional `children` for the button's face. Used by `ExpenseGroupDetail` (narrow header) and `ReceiptCard` (glass chip, `.hp-receipt-more`). Reuse it before writing another popover menu. MUT-2073: an action takes `current` (the chosen entry of a filter menu: `aria-current`, `.hp-menu-item-current`); `IncomeStateFilter` (`pages/income/`) is Income's State button on it.
- `MoveToProfileDrawer` — `src/hosted/components/MoveToProfileDrawer.tsx` (MUT-589): the shared move drawer body: `.hp-profile-row` radios with `billingGateOf` reasons, the none-open note, the banner slot, a named primary, optional `notes` and `details` (under the rows once chosen); the caller owns `chosen` and the submit. Used by `MoveReceiptDrawer` and `MoveExpenseDrawer`; reuse it for any later move.
- `MoveExpenseDrawer` / `ExpenseMoveChanges` — `src/hosted/components/MoveExpenseDrawer.tsx` (MUT-589): moving a saved expense; reads `/move-preview` on choice and lists the changes (`.hp-move-changes`). `useExpenseMovedToast` in `useMovedToast.ts`. Offered only where `mayMoveExpensesFrom(profile)` (`data/profileRules.ts`: owned, not Malafat-fed).
- `useMoveExpense` / `useExpenseMovePreview` / `expenseMoveErrorOf` — `src/hosted/data/expenseMoveQueries.ts` (MUT-589): both profiles refreshed, D8 look-up on the target.
- Server (MUT-589): `planExpenseMove` (`server/src/expenses/move-plan.ts`, pure), `previewExpenseMove` / `moveExpense` (`server/src/expenses/expense-move.ts`), `expenses.moveToProfile`, `writableTarget` (exported from receipts-compose), `categoryNameIn` (`presets.ts`).
- `MoveReceiptDrawer` / `MoveReceiptDrawerHost` (a thin wrapper over `MoveToProfileDrawer` since MUT-589) — `src/hosted/components/MoveReceiptDrawer.tsx`, with `useMovedToast` / `hasOtherProfiles` in `useMovedToast.ts`: the Move drawer (radio `.hp-profile-row`s, disabled with a reason when `billingGateOf` isn't open, named primary, banners), its URL host that opens only for a READY To-review receipt, and the "Moved to <name> · Open" toast.
- `useMoveReceipt` / `moveErrorOf` — `src/hosted/data/receiptQueries.ts`: the move with D8's look-up on the target after an ambiguous answer; refreshes both profiles.
- Server: `moveLibraryReceipt` (`server/src/expenses/receipts-compose.ts`), `AttachmentStorage.copy`, `movedReceiptStorageKey` (`attachments/rules.ts`), `expenseReceipts.moveToProfile` / `releaseMovedRead`.


### Switch to yearly — MUT-531 (ADR-238)
- `BillingSwitchBody` / `SwitchFooter` — `src/hosted/components/BillingSwitchBody.tsx`: Billing's `?step=switch` body and pinned footer (Not now, Pay {due} and switch). State in `useSwitchStep` (`src/hosted/components/useSwitchStep.ts`): the preview query, the switch mutation, `failure` (declined, amountChanged, needsAction, notAvailable, failed) and `approveUrl` (stripe.com only).
- `Banner` / `Amount` — `src/hosted/components/billingParts.tsx`; `formatMinor` / `sentence` — `src/hosted/components/billingText.tsx`: the Billing drawer's shared parts (moved out of `BillingDrawer.tsx`).
- `yearlySwitchLineOf` — `src/hosted/data/billingView.ts`: the switch line, only on an active monthly plan the server says may switch.
- Server: `yearlySwitchOf` / `yearlySavingsOf` / `listMonthlyCurrencyOf` (`server/src/billing/retention.ts`); `PlanGateway` (`server/src/billing/stripe/plan-gateway.ts`, fake `FakePlanGateway`); `billingPlanRoutes` (`server/src/routes/billing-plan.ts`).

### Pause, stay offer and cancel — MUT-532 (ADR-240)
- `CancelBody` / `CancelFooter` — `src/hosted/components/BillingCancelFlow.tsx`: Billing's `?step=cancel` body (Why? with `RadioCards` and a comment, Pause instead? with the months as `RadioCards`, the stay offer, Confirm cancel as `InPlaceConfirm`) and its pinned footer per step. State in `useCancelFlow` (`src/hosted/components/useCancelFlow.ts`): the retention query, the phase, reason/comment/months, the pause, stay and cancel mutations, `failure`; `CANCEL_REASONS`, `CANCEL_COMMENT_MAX`.
- `PlanChanges` (inside `BillingDrawer.tsx`): Don't pause, Resume now (an `InPlaceConfirm` with today's charge), Keep my plan and the Cancel plan link under Manage billing.
- `pauseOf` / `canCancelOf` / `canKeepOf` / `monthPriceOf` — `src/hosted/data/billingView.ts`; panels `pauseScheduled` and `paused`. `lapseNoticeOf` gives `{ kind: 'paused', until }` (`src/hosted/data/trialPrompt.ts`); `PausedNote` in `LapseGate.tsx`.
- `billingRetentionQuery`, `usePausePlan`, `useEndPause`, `useCancelPlan`, `useKeepPlan`, `useTakeStayOffer` — `src/hosted/data/billingQueries.ts`.
- Server: `cycleBoundaryAfter` / `pauseOptionsOf` / `stayOfferOf` / `pauseCounts` / `CANCELLATION_REASONS` (`server/src/billing/retention.ts`); `pauseOf` (`server/src/billing/stripe/mirror.ts`); `pausedNow` (`server/src/billing/entitlement.ts`); `PlanGateway.schedulePause/endPause/cancelAtPeriodEnd/keepPlan/applyCoupon` (fake: `FakePlanGateway.failNextWrite/failNextAfterApplying`); `stayEntryOf` (`offer.ts`); store `billing.retentionEventsOf/claimRetentionEvent/releaseRetentionEvent/endRetentionEventEarly`.

### Client books and the public sharing pages — MUT-562 (ADR-250)
- `PinBoxes` — `src/hosted/components/PinBoxes.tsx`: a 4–8 digit PIN, one box per digit (4 growing to 8), paste, Arabic-Indic digits (`pinDigits`), one `role="group"` label, LTR in both languages. Props `value`, `onChange`, `label`, `onSubmit`, `invalid`, `disabled`, `describedBy`, `autoFocus`.
- `TwoPanelLayout` — `src/hosted/components/TwoPanelLayout.tsx`: layout B for public pages: wordmark + language switch, a lavender context panel and the action panel; stacked on a phone. Used by `/accountant-invite` and `/share`.
- `EntriesTable` + `deskRow` / `linkRow` — `src/hosted/components/EntriesTable.tsx`: one read-only table (Date, What, Category, Receipt, Amount signed) for a client's feed and a share link's; a row with receipts opens them.
- `clientBooksRules` — `src/hosted/pages/client-books/clientBooksRules.ts`: whole-month periods (presets, ≤12 months), the desk's search, feed bounds/kinds, totals per currency, `showsClientBooks` (the corner rule).
- `clientBooksQueries` — `src/hosted/data/clientBooksQueries.ts`: `useClientBooks`, `useRemoveClientBook`, `useClientEntries`, `useClientTotals`, `useClientCategories`, `useClientExpense`, `useClientReceiptUrl`, `isClientGone`, `useForgetClient`.
- `shareLinkState` / `viewerTokens` (share-link page only) and `inviteState` (accept-invite page only): pure reducers and tab/viewer storage.
- `HostedShell` `pill` slot (a page outside a profile brings its own pill: `DeskPill`), the Client books corner; `countPublicPage` (cookieless counts) in `portalAnalytics.ts`; `useSignOut({ next })`.

### Expense VAT — MUT-302 (ADR-231)
- `ExpenseVatRow` — `src/hosted/components/expenseForm/ExpenseVatRow.tsx`: the firm-only collapsed VAT row (`.form-disclosure`) on the shared expense fields: "No VAT recorded" or the VAT inside the amount; open, treatment `Select`, Standard rate, net and VAT preview (`<bdi>`). Props `form`, `idPrefix`, `readOnly`, `hint`. Rendered by `HostedExpenseFields` when `firm`.
- `vatPreview` / `percentToBasisPoints` / `basisPointsToPercent` / `VAT_TREATMENTS` — `src/hosted/lib/expenseVat.ts`: display-only port of the server split, held by the shared case table.
- `vatInputOf` / `vatValuesOf` / `updateExpenseVat` — `useHostedExpenseForm.ts`: the form's VAT to and from the API; `createExpenseBody(values, { firm })`.
- Server: `expenseVat` / `storedExpenseVat` / `assertExpenseVatColumns` / `NO_EXPENSE_VAT` (`server/src/expenses/vat.ts`).

### Sharing page — MUT-561 (slice A)
- `SharingPage` — `src/hosted/pages/sharing/SharingPage.tsx`: `/p/$profileId/you/sharing`; `profile`, `search` (`SharingSearch`, `?invite=true`). Owner + signed in + `/v1/me.clients` (`sharingOpen`) or it navigates to You › Profiles. `LINKS_ON` is false until MUT-560 (slice B adds `LinksColumn`). The bottom is reserved for MUT-314's "Download a period".
- `AccountantsColumn` — `src/hosted/pages/sharing/AccountantsColumn.tsx`: rows on the `.hp-profile-row` recipe with one action each (Stop / Cancel → `InPlaceConfirm appearance="row"`, Invite again), its own `QueryView`, the limit foot.
- `InviteAccountantDrawer` — `src/hosted/pages/sharing/InviteAccountantDrawer.tsx`: `profile`, `onClose`, `onInvited(grant)`. Read-only under the lapse gate.
- `sharingRules.ts`: `sharingOpen`, `parseSharingSearch`, `grantRow`, `shortDay`, `relativeDay`, `inviteErrorOf`, `revokeErrorOf`. `data/sharingQueries.ts`: `useAccountants`, `useInviteAccountant`, `useRevokeAccountant`, `withGrant`, `accountantsKey`.
- `SharingEntryRow` — `src/hosted/components/SharingEntryRow.tsx`: `profile`, `place: 'you' | 'manage'`; renders only where the page would open.
- `AccessScopeList` — `src/hosted/components/AccessScopeList.tsx`: the four "sees / can download / can't change / doesn't see" points (`hosted.accessScope.*`). Reuse it for any accountant-facing promise (MUT-562).
- `Scene` — `src/hosted/components/Scene.tsx`: `name` (`SceneName`: drawn or on order; `SCENE_NAMES` lists the drawn ones, never an `-rtl` drawing), `size` (width in px, height keeps the aspect ratio; default the drawn size, 160×160 or 120×96), `motion: 'drop-in' | 'none'`. In an RTL document (`useOptionalDirection`, else `<html dir>`) it shows `<name>-rtl` when that art exists (2026-11-27), never a CSS mirror; `sceneArtFor(name, direction)` is the pure choice. A scene not drawn yet shows `empty-state` (`data-placeholder`). Art from `npm run illustrations:generate` (`scripts/illustration-set.ts`, `scripts/generate-illustrations.ts` → `src/components/illustrations/generated/`, `SCENE_ART`); never hand-edit the generated folder.
- `CodeReveal` — `src/hosted/components/CodeReveal.tsx` (MUT-770): `code` (six digits; spaces ignored), `labelledBy?` (the id of the heading that names it, e.g. "Code"). Shown once, Plex Mono at `--text-figure-fluid`, `dir="ltr"`, 3 and 3, `role="img"` named by the spaced digits, Copy → Copied (polite) for `COPIED_HOLD_MS`. `motion-claim-code` in `hosted.css`. Rules in `claimCode.ts`. Use it for any code a person reads out to another (the accountant desk's Add customer and New code panes).
- `HandoverClaimedMotion` — `src/hosted/components/HandoverClaimedMotion.tsx` (MUT-769): `size?` (default 160). `motion-handover-claimed` on the `handover-claimed` scene with the `handover-welcome` scene stacked above for the trail and label; reduced motion shows the claimed scene.
- `ClaimCodeStep` / `ClaimContextLine` / `ClaimStepCount` / `ClaimDeadEnd` — `src/hosted/pages/auth/ClaimCodeStep.tsx` (MUT-769): the accountant's-customer branch of `/setup`. Rules in `claimStep.ts`. `PinBoxes` gained `length` and `boxLabel` for a fixed-length code.
- `ActivatingMotion` — `src/hosted/components/ActivatingMotion.tsx` (MUT-770): `done`, `size?` (default 120). `motion-activating`: the loop while waiting, then the resolve onto the `activating` scene; under reduced motion the scene itself. Timing in `activatingHop.ts` (`hopEnd`).
- `ActivatingStatus` — `src/hosted/components/ActivatingStatus.tsx` (MUT-770): `name`, `phase` (`ActivatingPhase`), `onClose?`. The motion with one line and a polite live region. Pair with `useActivatingPoll({ startedAt, paid, poll })` (`src/hosted/data/activatingPoll.ts`, 4 s for at most 2 min).
- `LinksColumn` — `src/hosted/pages/sharing/LinksColumn.tsx`: `profile`, `query` (`useShareLinks`), `onCreate`. `HostedTable` with a sticky action; Turn off confirms in the row's detail row.
- `NewShareLinkDrawer` — `src/hosted/pages/sharing/NewShareLinkDrawer.tsx`: `profile`, `listLimit`, `onClose`. Form pane, then the done pane (URL once, Copy link, Copy message). The URL and PIN never leave its state.
- `sharingRules.ts` (slice B): `isolate`, `periodRange`, `monthsLabel`, `rangeLine`, `foldDigits`, `pinOf`, `linkRow`, `liveLinks`, `linkErrorOf`, `periodEvent`. `sharingQueries.ts`: `useShareLinks` (404 → `{ off: true }`), `useCreateShareLink`, `useRevokeShareLink`, `refetchAfterRefusal`; revokes share `useOptimisticItem` (per-item undo, one read after the last).
- `DownloadPeriodRow` — `src/hosted/pages/sharing/DownloadPeriodRow.tsx`: `profile`. The owner's Download a period (MUT-314). `data/periodDownload.ts`: `postDownload(ticket)` (hidden form POST to the stream), `periodDownloadsOn`, `usePeriodDownloadsOn`; rules `monthOptions`, `monthSpan`, `monthName`, `downloadErrorOf`. MUT-562's desk download can reuse `postDownload`.

### Portal home — MUT-657 (ADR-269)
- `HomePage` — `src/hosted/pages/views/HomePage.tsx`: the bare `/p/$profileId`; `search` (`HomeSearch`: `view?: 'in-out'` plus the income drawer keys), `setSearch`. Header with `HomeViewSwitch`, `LandingNotices`, then `HomeTodo` or `HomeInOut`; mounts `IncomeDrawerHost` for Add income.
- `HomeViewSwitch` — `src/hosted/pages/home/HomeViewSwitch.tsx`: `view: 'todo' | 'in-out'`, `onChange`. A `role="group"` of `aria-pressed` buttons; full width at 760 px.
- `HomeTodo` — `src/hosted/pages/home/HomeTodo.tsx`: `profile`, `onAddIncome`. The Add lane and the Waiting lane (`.hp-home-lanes`), the calm line, the library-off copy (`ReceiptsUnavailable`, plus Sign in signed out).
- `HomeGroup` — `src/hosted/pages/home/HomeGroup.tsx`: `title`, `count`, `countLabel` (screen-reader sentence), `seeAll` (`to`, `label`, `name`, optional `search`, `onClick`), `headingLevel` (2 default, 3 inside a shared box, MUT-2135), `bare` (no border of its own), `children`. One `<section>` named by its heading. Reuse it for the To invoice group (MUT-648) and MUT-604's cards.
- `BusinessHome` — `src/hosted/pages/home/business/BusinessHome.tsx` (MUT-2145): `{ profile, onAddIncome, heading }`. The business Home: `HomeNotices`, a sticky lane (`AddLane` with the `LeadCard`; its height goes to `--hp-lane-height` through a ResizeObserver) and a page (`NeedsYou`, `RecentLists`, `FiguresReveal` in the `data-slot="figures"` space on a desktop and the `figures-phone` one in a phone browser, one instance chosen by `useMediaQuery`). `HomePage` picks it through `useBusinessHome(profile)` (signed in, `business_home`, business profile, not a submitter); everyone else keeps `HomeTodo`.
- `FiguresReveal` / `figuresRules` — `src/hosted/pages/home/business/` (MUT-2146, ADR-641): `{ profile, home }`. This month's income and expenses behind a reveal: own read of `GET /v1/summaries/activity` on Show only (key `['p', id, 'summary', 'home-figures', from, to]`, `gcTime: 0`, no placeholder, removed on hide, a reply after hiding is thrown away in the query function), per currency through `figureLines`, absent for staff without income/expense access (`canReadReports`) and a new business (`isNewBusiness`: the Home read's three lists answered and empty). Covers/figures animate by CSS transition from `data-lifted` (stagger `--stagger-step`, hide 150 ms together, own 150 ms fade under reduced motion). Hides on button, Escape (not over a dialog), leaving, `visibilitychange`, `pagehide`, `pageshow` from the page cache. Events `home_figures_revealed`, `home_figures_hidden {how}`.
- `NeedsYou` / `LeadCard` / `RecentLists` — `src/hosted/pages/home/business/` (MUT-2145): Needs you from `useWaiting` (box 1 the review groups, `ReviewGroup` bare h3; box 2 one `NeedsLine` per other kind, VAT, period and rhythm cards as they are), the lead card (`IssueFirstActions` `from: home`, purpose line `hosted.home.issue.why`), Recent documents (`mergeRecentDocuments`) and Recent customers from `useProfileHome`, each section on its own `status`. `useHomeViewed` sends `home_viewed` once per read.
- `useWaiting` — `src/hosted/pages/home/useWaiting.ts` (MUT-2145): every read behind Home's waiting groups, moved out of `WaitingLane` with its conditions unchanged; `{ …values, state: error | pending | calm | groups }`. Used by `WaitingLane` and `NeedsYou`. `otherLines(w)` counts the second box.
- `useProfileHome` / `useBusinessHome` — `src/hosted/data/profileHomeQueries.ts` (MUT-2145): the Home read (`api.profileHome`, key `homeReadKey`, under the profile's key so every write refreshes it) and the gate. `mergeRecentDocuments` — `src/hosted/data/homeRecent.ts`: issued and supplier documents by day, five, issued first on a tie.
- `AddLane` / `HomeNotices` — exported from `HomeTodo.tsx` (MUT-2145); `AddLane` takes `lead` (drawn above the card; Add income then isn't drawn).
- `ReviewGroup` — `src/hosted/pages/home/ReviewGroup.tsx` (MUT-2135): `{ profileId, counts, headingLevel?, bare? }`, up to four `HomeGroup`s (expenses, income, income or expense?, statements) from `groupCounts`, each with its newest two rows (`useReviewNewest`), no amounts.
- `ToReviewGroup` / `OverdueGroup` — `src/hosted/pages/home/`: the strip of To review cards (`useReceipts(…, 'to_review', 8)`, `ReceiptCard showAmount={false}`) and up to three overdue clients (no amounts).
- `ReceiptDropZone` — `src/hosted/pages/home/ReceiptDropZone.tsx`: `profileId`. Drop zone (hidden at 760 px), Add receipt, Take a photo (`capture="environment"`, shown under `(pointer: coarse)`).
- `HomeInOut` — `src/hosted/pages/home/HomeInOut.tsx`: `profile`. This month's money in and out per currency (component-state currency), from the org summary and `useReportActivity`.
- `LandingNotices` — `src/hosted/components/LandingNotices.tsx`: `heading` ref. Trial, Passkey, Second way in, Malafat created, Firm on, in that order.
- `useReceiptFiles` — `src/hosted/data/useReceiptFiles.ts`: `(profileId, { onLanded? })` → `{ onFiles, uploading, pending }`. The library upload with the gallery's rules, toasts and "added to To review"; the gallery and home share it.
- `overdueClientCount` / `overdueClients` — `src/hosted/data/homeTodo.ts`: pure, from an `OrganizationSummary`.
- `ReceiptCard` gained `showAmount` (default true). `useReceipts(profileId, status, limit = 24)` keys by limit. `parseHome` / `legacyOwedSearch` in `data/filters.ts`. `sectionPath` in `shell/youRoutes.ts`.

### Documents due — MUT-660 (ADR-270)
- `DocumentsDuePage` — `src/hosted/pages/views/DocumentsDuePage.tsx`: `profile`. Documents › To issue: segmented To issue / Not for invoice, Older than (`OLDER_THAN_MONTHS` 0/1/3/6/12), groups by client (No client last) with Issue all (in-place confirm), rows with Issue (the issue drawer, filled in) or Attach + Not for invoice with the reason, the bulk bar (in-place confirm with the count, Undo).
- `ToIssueGroup` — `src/hosted/pages/home/ToIssueGroup.tsx`: `profileId`, `count`, `names`. Home's Waiting-lane group: the count and up to three clients (`TO_ISSUE_CLIENTS_SHOWN`).
- `NotForInvoiceAction` — `src/hosted/components/NotForInvoiceAction.tsx`: `kind`, `id`, `version`, `marked`, `client`. A row's Not for invoice / Back to invoice (If-Match), with a neutral badge when marked; Undo; the credit-note message on 409.
- `DocumentsPreferenceField` — `src/hosted/components/DocumentsPreferenceField.tsx`: `profileId`, `client`, `writable`, `profileDefault`. A self-saving select (If-Match) with what is due; invoicing profiles only.
- `InvoiceSplitCard` — `src/hosted/pages/views/InvoiceSplitCard.tsx`: `rows` (InvoiceSplitRow[]). Reports' Invoice income / Not for invoice / All income per currency.
- `documentsDueQueries` — `src/hosted/data/documentsDueQueries.ts`: `useDocumentsDue`, `useDocumentsDueCount` (null on 404), `useIssueDue` (chunks of 25), `useMarkNotForInvoice`, `useSetEntryNotForInvoice`, `refreshAfterDue`, `markRefusal`.
- Server: `documentsDue`/`olderThan`/`preferenceOf` (`issuing/documents-due.ts`), `splitPayment`/`splitIncome`/`invoiceStatusOf` (`income/invoice-class.ts`), `invoiceSplitOf`/`serializeInvoiceSplit` (`income/invoice-split.ts`), `invoicingOn` (`issuing/invoicing-on.ts`), `fromEntryMode`/`entryAmount` (`issuing/ledger-plan.ts`), `issuingProfileOf` (`routes/issuing.ts`), `registerDocumentsDueRoutes` (`routes/documents-due.ts`).

- `DocumentsPreferenceAsk` — `src/hosted/components/DocumentsPreferenceAsk.tsx` (MUT-661): `profile`, `ask` ({customerId, customerName, onAnswered}). The ask-once drawer; opened through `useAskDocumentsPreference()` from `IssueOfferProvider`.
- `useSettleAndIssue`, `useIssueWithPayment` — `data/incomeQueries.ts`, `data/issuedQueries.ts` (MUT-661): Record payment's one-step write and its control's conditions.
- Server: `settleOwed` (`routes/receivables.ts`), the settle-and-issue route (`routes/documents-due.ts`).


---

## MUT-735 — usage metering (ADR-281)

| Module | Exports | Used by |
|---|---|---|
| `server/src/usage/kinds.ts` | `USAGE_KINDS`, `USAGE_METERS`, `USAGE_DOORS`, `USAGE_PLANS`, `DETAIL_VOCABULARY`, `assertDetail`, `meterOf`, `doorOf` | every usage writer |
| `server/src/usage/month.ts` | `usageMonthOf` (Asia/Jerusalem), `resetsOn`, `lastMonths`, `monthPlus` | ledger, billing, reports, retention |
| `server/src/usage/subject.ts` | `subjectKeyOf(org)`, `userSubjectKey`, `userIdOfSubject` | stamps, billing, reports, purge |
| `server/src/billing/plan-limits.ts`, `plan-limits-cache.ts`, `plan-limits-store.ts` | `limitsAt`, `highWaterOf`, `endStateAt`, `applyPatch`, `planLimitChange`, `validateTable`, `noticesOf`, `cachedRows`, `limitsOf`, `planNoticesOf` (MUT-950) | caps, billing, `/v1/plans`, the operator action |
| `server/src/operator/actions/planLimits.ts` | `planLimitActions({ store, logger })`: `view`, `apply` (MUT-950) | `/admin/v1/plan-limits`; MUT-951's console |
| `server/src/routes/plans.ts`, `admin-plan-limits.ts` | `plansRoutes` (`GET /v1/plans`, `POST /v1/billing/plan-limits-seen`), `adminPlanLimitsRoutes` | `app.ts` |
| `server/src/usage/caps.ts` | `capOf(plan, meter, table?)` (MUT-950: the table in force; default `PLAN_LIMITS`), then as below: `capOf(plan, meter)` (from `PLAN_LIMITS`), `levelOf` (ok/near/nudge/at_cap), `meterView`, `stockLimitOf`, `usageView` | `/v1/billing`, reports; MUT-731 passes `capOf` to the record |
| `server/src/usage/plan-of.ts` | `payerPlanOf`, `usageStampFor` | `usage/request.ts`, MCP receipt tools |
| `server/src/usage/request.ts` | `requestUsage(store, c, org)` (lazy stamp; sets `meterPlan`) | issuing, receipts and expense routes |
| `server/src/usage/{event,issue-events}.ts` | `usageEvent`, `issueUsageEvents` | both stores |
| `server/src/usage/route-{buckets,meter,key}.ts` | `bucketOf`, `p95Of`, `statusClassOf`; `RouteMeter`; `routeKeyOf`, `UNMATCHED_ROUTE` | `app.ts` access log, `index.ts` |
| `server/src/usage/reports.ts` | `usageOverview`, `usagePeople`, `accountUsage`, `routeReport`, `toCsv` + `overviewCsv`/`peopleCsv`/`routesCsv` | `routes/operator-usage.ts` |
| `server/src/usage/retention.ts` | `USAGE_RETENTION`, `pruneCutoffs` | `routes/usage-prune.ts` |
| `UsageRepository` (`repositories/ports.ts`; `prisma-usage.ts` with `recordUsageTx`, `memory-usage.ts` with `recordNow`) | `record`, `countersFor`, `rollup`, `standing`, `people`, `byProfile`, `addRouteUsage`, `routeTotals`, `prune`, `purgeSubject` | stores, reports, billing |
| `src/hosted/pages/operator/OperatorUsagePage.tsx` | `OperatorUsagePage`, `MeterLine` | `/operator/usage` |
| `src/hosted/pages/operator/OperatorUsageSection.tsx` | `OperatorUsageSection` | `OperatorAccountPage` |
| `src/hosted/data/operatorUsageQueries.ts` | `useOperatorUsageOverview`, `useOperatorUsagePeople`, `useOperatorUsageRoutes`, `useOperatorAccountUsage` + keys | the two above |
| `src/hosted/operator/usageMonths.ts` | `usageMonths(now)` | the month Select |

## MUT-736 — plan features and the Tax Authority plan rule (ADR-282)

| Module | Exports | Used by |
|---|---|---|
| `server/src/billing/plans.ts` | `FREE_PLAN`, `PLAN_FEATURES`, `cheapestPlanWith(feature)` | `issuing/tax-authority-plan.ts`; MUT-731 adds Starter's tier |
| `server/src/issuing/tax-authority-plan.ts` | `taxAuthorityPlanFor(plan)`, `taxAuthorityPlanOf(store, org, now)`, `planLimitError(details)` | `routes/issuing.ts`, `routes/tax-authority.ts`, `israel/tax-authority/reconnect-reminder.ts`; MUT-731 reuses `PLAN_LIMIT` |
| `server/src/issuing/invoicing-on.ts` | `invoicingOn(store, org, forAll)` (the one issuing rule) | `issuingProfileOf`, books split, profile figures, period pack, statement tags |
| `server/src/routes/me.ts` | `withInvoicingForAll(features, on)` | `buildMe` |
| `src/hosted` i18n | `hosted.plan.name.{solo,business,firm}` | step 5's Upgrade button; MUT-731's plan copy |

## MUT-731 — the free Starter plan (ADR-284, ADR-285)

| Module | Exports | Used by |
|---|---|---|
| `server/src/billing/plans.ts` | `starter` tier, `RANK.STARTER`, `PLAN_LIMITS.starter`, `HARD_CAP_PLANS`, `ENFORCED_BUSINESS_CAPS` | caps, entitlement, business cap |
| `server/src/billing/entitlement.ts` | `resolveEntitlement(…, { starter })`, `STARTER_ENTITLEMENT`, `Entitlement.planLimit` | `billing/coverage.ts` |
| `server/src/billing/business-cap.ts` | `applyBusinessCap`, `businessCapStateOf`, `enforcedBusinessCapOf`, `businessCapView` | `coverage.ts` (post-pass), `/v1/billing`, `/v1/me`, `routes/billing-starter.ts` |
| `server/src/billing/plan-limit.ts` | `planLimitError(details)`, `nextPlanFor(plan)`, `isPlanLimitBody` | issuing, receipts, profiles, tax authority, `idempotency.ts` |
| `server/src/usage/caps.ts` | `hardCapOf(plan, meter)`; `levelOf` small-cap rule | `issueTx`, receipt completes, `receipts-compose.ts` |
| `server/src/usage/issue-events.ts` | `documentCapOf(stamp, input)` (receipt-on-issued exemption) | both stores' issue |
| `server/src/usage/plan-of.ts` | `personPlanOf(store, userId, now)` | `POST /v1/profiles`, admin grant-owner |
| `server/src/usage/cap-reached.ts` | `UsageCapReached` | both stores, `receipts-compose.ts` |
| `server/src/routes/billing-starter.ts` | `billingStarterRoutes`, `BILLING_STARTER_ORGANIZATION_INDEPENDENT_ROUTES` | `app.ts` |
| `src/hosted/data/planUsage.ts` | `starterUsageOf`, `planLimitOf`, `documentRefusedNow`, `limitFromUsage`, `homeNoticeOf`, `billingStarterOf`, `activeBusinessesOf`, nudge hide helpers | the components below |
| `src/hosted/data/useStarterUsage.ts` | `useStarterUsage()` (Billing's query only for Starter people) | Issue drawer, receipts, New profile |
| `src/hosted/components/PlanLimitNotice.tsx` | `PlanLimitNotice`, `UpgradeToSolo` | Issue drawer, receipts gallery, Home drop zone, expense receipts, New profile, Home notices, Billing |
| `src/hosted/components/StarterPlan.tsx` | `UsageMeter`, `LeftLine`, `StarterBilling`, `PickActiveBusiness`, `ContinueFreeOnStarter` (with `data/starterQueries.ts` `useChooseActiveBusiness`) | Billing drawer, the pick dialog, `LapseGate` |
| `src/hosted/components/PickActiveBusinessDialog.tsx` | `PickActiveBusinessDialog` (BlockingDialog) | `AuthGate` |
| `src/hosted/components/WhereLoggingStartsDialog.tsx` (MUT-2134) | `WhereLoggingStartsDialog({ profile })` (BlockingDialog + RadioCards): the one-time "Logging starts in" question over an open new-expense or new-income drawer; Not now; saves `defaultProfileId`, event `default_profile_chosen` `first_entry` | `ProfileLayout` (`AuthGate`) |
| `src/hosted/components/UsageNotice.tsx` | `UsageNotice` (Home's 80/90/limit) | `LandingNotices` |
| `src/hosted/pages/onboarding/SoloTrialStep.tsx` | `SoloTrialStep`, `SOLO_TRIAL_CHECKOUT` (dark) | `AuthGate` |

## MUT-702 Part B — buying a plan (ADR-288)

| Module | Exports | Used by |
|---|---|---|
| `server/src/billing/plans.ts` | `listLookupKey`, `ALL_PLAN_LOOKUP_KEYS`, `planOfLookupKey` | catalogs, mirror, the catalog script |
| `server/src/billing/checkout.ts` | `planCatalogsFrom`, `PlanCatalogs`, `BillingAddress`, `addressRefusalOf`, `soloTrialOpen`, `SELLER`, `SOLO_TRIAL_DAYS`; `planCheckout` takes `plan`, `address`, `soloTrial`, `tax` (MUT-2740) | `routes/billing.ts`, the provider |
| `server/src/billing/provider.ts` | `BillingProvider`, `ProviderId`, `Seller`, `ProviderCheckout` | `routes/billing.ts` |
| `server/src/billing/stripe/provider.ts` | `stripeProvider(checkoutGateway)` | `routes/billing.ts` |
| `server/src/billing/stripe/checkout-gateway.ts` | `setCustomerAddress`, `customerAddress`, `taxRateId(layer)`; `expireOpenCheckouts(customer, 'profile')` | the Stripe adapter |
| `server/src/scripts/stripe-plans.ts` | `PLAN_SPEC`, `planActions`, `describeAction` (`npm run billing:plans`) | operator, QA sandbox |
| `src/hosted/data/billingPlans.ts` | `plansOnOffer`, `AddressDraft`, `draftOf`, `addressOf`, `savedAddressOf`, `monthlyPriceOf`, `usePlanPrice`, `useLimitsLine` | Billing drawer, Solo trial step |
| `src/hosted/data/countries.ts` | `matchCountry`, `countrySuggestions`, `foldCountryText` | `BillingAddressFields` |
| `src/hosted/components/BillingPlanPicker.tsx` | `PlanRow` (RadioCards), `BillingAddressFields` (EntityTypeahead for the country, Inputs for the rest) | Subscribe step, `SoloTrialStep` |

## MUT-741 — jurisdiction packs (ADR-287)

| Module | Exports | Used by |
|---|---|---|
| `server/src/jurisdictions/index.ts` | the door: `rulesOf`, `organizationRules`, `coreRules`, `issuedUnderCore`, `packFor`, `hasPack`, `assertPacksFor`, `registeredCountries`, `registerPackForTests`, `HttpTaxAuthorityClient`, `TokenBox`, `RegistryLookup`, types `JurisdictionPack`, `ComposePack`, `TaxAuthorityDeps`, `UniformFile`, `UniformFileHouse` | every route, store and the boot (core code imports nothing deeper) |
| `server/src/jurisdictions/offered.ts` | `hasClearance`, `assertClearance`, `taxAuthorityOff`, `offersWithholding`, `assertWithholdingOn`, `hasRegistrationNumbers` | routes and jobs that exist only where the business's country brings them (MUT-2754) |
| `server/src/jurisdictions/pack.ts` | `JurisdictionPack`, `ComposePack` | the registry, `il/`, `compose.ts` |
| `server/src/jurisdictions/il/index.ts` | `IL_PACK` | the registry |
| `server/src/jurisdictions/il/documents.ts` | `IL_DOCUMENT_TYPES`, `IL_DOC_TYPE_CODES` | the uniform file, tests |
| `server/src/issuing/issuer-pack.ts` | `issuerPackOf(store, organizationId)` | documents-due and customers routes, cancel |

## MUT-705 — the three-plan picker and plan-aware billing (portal)

| Module | Exports | Used by |
|---|---|---|
| `src/hosted/data/planUsage.ts` | `planUsageOf`, `PlanUsage`, `LIMITED_PLANS`, `nextPlanOf`, `sellablePlanOf`, `recommendedPlanOf`, `meterWarns` | Billing drawer, `PlanMeters`, `UsageNotice`, `PlanLimitNotice`, New profile |
| `src/hosted/components/MeterRow.tsx` | MUT-754: the one Billing usage row (name, "N of cap", bar, usage-meter motion); the caller passes tone, status and what sits under it | `<MeterRow testId name used cap tone status>children</MeterRow>`; `PlanMeters`, `StarterPlan`, `PilotBilling` |
| `src/hosted/components/PlanMeters.tsx` | `PlanMeters` (a paid plan's meter rows: documents, scans, businesses; partners line) | Billing drawer, built on `MeterRow` |
| `src/hosted/components/BusinessChecklist.tsx` | `BusinessChecklist` (checkboxes + N of N), `PickActiveBusinesses` (save pane), `ReadOnlyBusinesses` (Billing section) | Billing drawer; MUT-734's downgrade preview |
| `src/hosted/data/planMove.ts`, `data/useIncludedAccount.ts` | `planMoveOf` (change / subscribe / included / none), `billingProfilesOf`, `useIncludedAccount` (MUT-2607) | Billing drawer, `UpgradeTo`, `PlanLimitNotice`, `UsageNotice`, New profile row |
| `src/hosted/components/AskUsForBusiness.tsx` | `AskUsForBusiness` (who to ask for one more business) | New profile row, `PlanLimitNotice` |
| `src/hosted/components/PlanLimitNotice.tsx` | `PlanLimitNotice` (any plan, next plan + price), `UpgradeTo({ plan })`, `UpgradeToSolo` | as MUT-731, plus `PlanMeters`, Home's paid line |
| `src/hosted/shell/AccountDrawers.tsx` | `openUpgrade(plan)` (`?billing=true&step=subscribe&billingPlan=`) | `UpgradeTo` |
## MUT-753 — the Pilot panel (ADR-330)

- `PlanUsageLines` (`src/hosted/components/PilotBilling.tsx`): a paid plan's usage lines from `usageLinesOf(billing)` (`src/hosted/data/usageLines.ts`): "12 of 250 documents" with a bar, the number and bar butter from 90% (`data-attention`), partners per business, the reset day. Shared: use it for any paid plan's meters (MUT-754, MUT-733) instead of a second meter row. Starter keeps `UsageMeter` (its "left" line and 80% rule).
- `PilotBilling`: the Pilot panel's body (lines, plans with Expected prices, Write to us). Usage: `<PilotBilling billing={billing} pilot={billingPilotOf(billing)!} usage={usageLinesOf(billing)} />`.
- `billingPilotOf`, `billingPilotEndedOf`, `pilotCurrencyOf`, `PILOT_LAST_DAYS` (`src/hosted/data/pilot.ts`).
- `PilotWelcomeDrawer` (`src/hosted/components/PilotWelcomeDrawer.tsx`, MUT-755, ADR-331): the once-per-account Welcome, by URL key `pilotWelcome`; opened by `PilotWelcomeOpener` (`src/hosted/shell/`).
- `PilotRecapMoment` (`src/hosted/shell/PilotRecapMoment.tsx`, MUT-1697, moments `notice.pilot_recap`): the recap sheet at 7 days, a drawer drawn only when the arbiter chose it; title from `usePilotNoticeText` (`components/usePilotNoticeText.ts`, the Home line's sentence), numbers in `--text-figure`; the detector is `pilotRecapSheetOf` (`data/pilotEnd.ts`). M2 (`notice.pilot_starter`) is not built.
- `GuideDrawer` (`src/hosted/components/GuideDrawer.tsx`, MUT-674, ADR-341): a guide in a drawer by URL key `guide`, mounted by `AccountDrawers` on every page, both modes; loads `src/content/guides/<id>.json` through `loadGuide`. `GuideButton` (same folder) is the button a feature's screen carries: `<GuideButton guide="tax-authority" label="…" />`, it calls `useAccountDrawers().openGuide`. Placed (MUT-679, ADR-342) beside Connect in `TaxAuthorityStep` and in `ManualAllocationPanel` (label `hosted.invoicing.taxAuthority.guide`). Also placed (MUT-785, MUT-786): under the empty Issued list and in the invoicing setup's ready block (`hosted.issue.guide`), in the Sharing page's empty state and the Accountants column (`hosted.sharing.guide`).
- `GetStartedCard` (`src/hosted/pages/home/GetStartedCard.tsx`, MUT-676, ADR-345): Home's progress card (title, `n / total`, bar, Hide, rows). `GetStartedRows` (`src/hosted/components/GetStartedRows.tsx`) is the row list the card and You › Get started (`pages/you/YouGetStarted.tsx`) share, on `RowButton`; `data/getStarted.ts` holds the pure rules (`progressOf`, `cardVisible`, `targetOf`, `GET_STARTED_GUIDES`), `data/getStartedQueries.ts` the read and the optimistic Hide.
- `src/content/guides/` (MUT-674): the guide format (`types.ts`, `parseGuide` in `guideSchema.ts`), the lazy registry (`index.ts`: `GUIDE_IDS`, `isGuideId`, `loadGuide`) and the guide files. Shared by the portal now, the website and the phone later; it imports no portal code.
- `usePilot()` (`src/hosted/data/pilotQueries.ts`): the pilot for shell-level features (Welcome, milestones); reads billing only when `mayBeOnPilot(me)`.
- `PilotMilestones` (`src/hosted/shell/PilotMilestones.tsx`, ADR-332): the first-scan / first-invoice celebration card; `usePilotMilestones` is its queue (zustand, ephemeral).

---

## MUT-774 — client balances on the clients list

- `ClientBalance` (`src/hosted/components/ledger/ClientBalance.tsx`): one client balance in one currency (owes / "Client in credit · …" / "Settled"), the ledger card's words. `useCustomerBalances(profileId)` (`src/hosted/data/statementQueries.ts`) groups `GET /v1/customer-balances` by client.

## MUT-9 — client statement download (ADR-355)

- `StatementDrawer` (`src/hosted/components/ledger/StatementDrawer.tsx`): the drawer over the client's ledger card (`?statement=true`): the period, one row per currency, Download (busy while fetching, a banner on failure, quiet cancel on close). Opened by `LedgerCard`'s optional `onExport` ("Download statement"; absent, no button).
- `buildStatementCsv`, `statementFileName`, `FullStatement` (`src/hosted/format/statementCsv.ts`): pure; the caller passes resolved labels, today's date and a matter-name lookup.
- `fetchFullStatement`, `StatementTooLargeError` (`src/hosted/data/statementExport.ts`): every page of one currency, oldest first, abortable, capped at 20,000 lines.
- `csvDocument`, `guardFormula` (`src/lib/csv.ts`): the CSV writer (a copy of the server's, TD-381).

## MUT-768 — the accountant's desk (ADR-325)

| Where | Exports | Used by |
|---|---|---|
| `src/hosted/pages/client-books/deskRules.ts` | `buildDeskRows`, `nextActionOf`, `matchesDeskFilter`, `filterCounts`, `matchesDeskRow`, `DeskState`, `sortByUrgency`, `urgencyOf`, `pillOf`, `edgeOf`, `dueInDays` | `ClientBooksPage` |
| `src/hosted/pages/client-books/DeskBadge.tsx` | `DeskBadge({ state })`: the word on a colour, never colour alone | the desk table, the Customer drawer |
| `src/hosted/pages/client-books/AddCustomerDrawer.tsx` | `AddCustomerDrawer({ onClose })` on `?newCustomer=true` | `ClientBooksPage` |
| `src/hosted/pages/client-books/CustomerDrawer.tsx` | `CustomerDrawer({ row, pane, onClose, onPane })` on `?customer=` | `ClientBooksPage` |
| `src/hosted/pages/client-books/TakeCardPane.tsx` | `TakeCardPane({ userId, onBack })`: plan, payment, customer type, country, address, then Stripe | `CustomerDrawer` |
| `src/hosted/components/accountantErrors.ts` | `mapDeskError(error)` → `{ banner, refetchDesk? }` | the three desk panes |
| `src/hosted/data/accountantCustomersQueries.ts` | `useAccountantCustomers`, `useCreateCustomer`, `useReissueLink`, `useChangeCustomerEmail`, `useCustomerCheckout` | the desk |
| `src/hosted/pages/client-books/DeskCells.tsx` | `DeskPill({ pill })`, `CountCell({ value })` (and `useCountsLine(client)` in `useCountsLine.ts`): the words the desk's table and phone list share | `ClientBooksPage`, `DeskList` |
| `src/hosted/pages/client-books/DeskList.tsx` | `DeskList({ rows, vatBy, now, label, onContact })`: the desk at phone width, one line per client | `ClientBooksPage` |
| `src/hosted/pages/client-books/ClientContactDrawer.tsx` | `ClientContactDrawer({ row, onClose })` on `?contact=`: email, the client's number or the accountant's note | `ClientBooksPage` |
| `src/hosted/pages/client-books/ClientInvoices.tsx` | `ClientInvoices({ profileId, period, openId, onOpen })`: a client's issued invoices and a read-only pane | `ClientBookPage` |
| `src/hosted/components/PhoneForm.tsx` | `PhoneForm({ initial, onSave })`: one phone field, saved or cleared, inline refusals | `PhoneDrawer`, `ClientContactDrawer` |
| `src/hosted/components/PhoneDrawer.tsx` | `PhoneDrawer({ onClose })` on `?phone=true`: the person's own number | `AccountDrawers` |
| `src/hosted/data/activating.ts` | `markActivating`, `activatingIds`, `lapsedActivationIds`, `clearActivating` (sessionStorage) | `TakeCardPane`, `ClientBooksPage` |
| `src/hosted/pages/client-books/DeskActivating.tsx` | `DeskActivating({ rows, marks, poll, onClose })`: MUT-770's `useActivatingPoll` and `ActivatingStatus` per customer sent to Stripe | `ClientBooksPage` |
| `src/hosted/data/claimedSeen.ts` | `hasSeenClaimed`, `markClaimedSeen` (localStorage): the `claimed-spot` Scene once per client | `CustomerDrawer` |
| `CodeReveal` (MUT-770) | `<CodeReveal code labelledBy />`, used by the two drawers | `AddCustomerDrawer`, `CustomerDrawer` |

## MUT-791 — bank statement reading (server)

| Module | Exports | Used by |
|---|---|---|
| `server/src/bank-statements/read.ts` | `readStatement(windows)`, `rowKeyOf`, `MIN_CONFIDENCE` | the statement job; MUT-792 (classify, match), MUT-505 (vendor statements) may reuse |
| `server/src/bank-statements/tokens.ts` | `datesIn`, `dateOrderOf`, `resolveDate`, `moneyIn`, `toMinor`, `currenciesNamed` | the reader and its column roles |
| `server/src/bank-statements/columns.ts` | `isHeader`, `columnsOf`, `columnOf` | the reader |
| `server/src/payment-accounts/rules.ts` | `looksLikeAccountNumber`, `checkedTail`, `checkedLabel`, `checkedBankCode`, `accountKindFor`, `assertAccountFits`, `statementAccountKind` (MUT-1472, ADR-482) | payment-account routes, statement PATCH, Confirm; MUT-1421 (card slip digits), MUT-1424 (a cheque's bank) may reuse |
| `server/src/cheques/intake.ts` | `fileEmailedCheque`, `intakeFieldsOf` (MUT-1483, ADR-530): an emailed document that reads as a cheque becomes a `ChequeIntake` by direction | the receipts' reader (`chequeIntake` option), `routes/cheque-intake.ts`; MUT-1444's review adapter may list it |
| `server/src/banking/transfer-details.ts`, `server/src/banking/israeli-banks.ts` | `validateTransferDetails`, `ibanValid`, `ilIbanParts`, `printable`, `tailOf`, `ISRAELI_BANKS`, `israeliBankByCode` (MUT-1606, ADR-488; pure, no imports) | the payment-account and profile routes, local mode; the portal (ESLint allowance, MUT-1578/1580) and the PDF (MUT-1607) |
| `server/src/payment-accounts/transfer.ts` | `checkedNewTransfer`, `checkedTransferPatch`, `assertTransferWriter`, `accountViewFor`, `assertBusinessDetailsOn` (MUT-1606) | `/v1/payment-accounts`, `POST /v1/profiles` |
| `server/src/payment-accounts/compose.ts` | `resolvePaymentAccount`, `resolveAccountOnChange`, `accountSummaries` (MUT-1472) | every write that takes `paymentAccountId` (expenses, bill payments, income, payments) and the reads that show the summary |
| `server/src/bank-statements/layout.ts` | `statementLines`, `linesFromBoxes`, `linesFromText` | the reader |
| `server/src/bank-statements/job.ts` | `createStatementReader`, `statementStorageKey`, `STATEMENT_RETENTION_MS`, `MAX_STATEMENT_ROWS` | `app.ts`, `routes/bank-statements.ts` |
| `server/src/routes/bank-statements.ts` | `bankStatementRoutes`, `serializeStatementRead`, `STATEMENT_READ_JOB_PATH` | `app.ts`, `index.ts` (task path) |
| `server/src/receipts/reading/cloud-tasks.ts` | `CloudTasksDispatcher` now takes `jobPath`, `idField` | receipt and statement reads on one queue |

## MUT-750 slice A — price lines before Checkout (portal)

| Module | Exports | Used by |
|---|---|---|
| `src/hosted/data/billingPlans.ts` | `priceLinesOf`, `vatRateOf`, `PriceLines`, `VatRate` | Subscribe step |
| `src/hosted/components/PriceLinesCard.tsx` | `PriceLinesCard` | Subscribe step (plan mode) |

## MUT-734 — change plan (portal)

| Module | Exports | Used by |
|---|---|---|
| `src/hosted/data/planChangeQueries.ts` | `useChangePlan`, `useUndoPlanChange`, `useScheduledToast`, `changeTargetsOf`, `scheduledChangeOf`, `pendingChangeOf`, `planChangePreviewQuery`, `changeFailureOf` | Billing drawer, `ChangePlan` |
| `src/hosted/components/ChangePlan.tsx` | `ChangePlanBody`, `ChangePlanFooter`, `ChangeDoneBody`, `ScheduledChangeLine` | Billing drawer |
| `src/hosted/components/InPlaceConfirm.tsx` | `extraAction` (a third button) | cancel flow's Move to Starter |
| `src/hosted/components/Toast.tsx` | option `motion: 'undo'` (undo-toast spec); MUT-665 option `drain` (the 6 s drain bar; a held toast resumes with the time it had left) | scheduled plan change; statement link Turn off |
| `src/hosted/components/Scene.tsx` | motions `plan-upgraded`, `gift-month` | done pane, MUT-733's gift notice |
| `src/hosted/pages/operator/OperatorPlanHistory.tsx` | `OperatorPlanHistory` | operator account page |

## MUT-733 — the gift and paid hard caps (portal)

| Module | Exports | Used by |
|---|---|---|
| `src/hosted/data/usePlanUsage.ts` | `usePlanUsage`, `giftBeforeTyping`, `useAcceptGift` | Issue drawer, `useReceiptFiles` |
| `src/hosted/components/PlanLimitNotice.tsx` | `GiftNotice`; `PlanLimitNotice` `onContinue` / `continuing` (the gift), the `gift-used` still on a paid hard cap | Issue drawer, receipts gallery, Home drop zone |

## MUT-737 — open sign-up in the operator console (portal)

| Module | Exports | Used by |
|---|---|---|
| `src/hosted/pages/operator/SignupHistory.tsx` | `SignupHistory` | Accounts' Signups filter, `/operator/signups` with open sign-up |
| `src/hosted/pages/operator/OperatorSignupsPage.tsx` | `ChipBadge` (now exported) | history rows, the account page's domain chip |
| `src/hosted/data/billingPlans.ts` | `useOfferLine` (MUT-703) | Subscribe step's `PlanRow` `offerNote` |
| `src/hosted/data/billingView.ts` | `planLaunchOf`, `planOfferFor`, `planComebackOf` (MUT-703) | Subscribe step, opening interval |
| `server/src/push/service.ts` | `createPushService().notifyUser` (MUT-780) | the unclaimed sweep; MUT-782's VAT reminders may add a kind |
| `src/hosted/pages/client-books/VatBadge.tsx` | `VatBadge({ state })` (MUT-783): the word, its glyph and colour | the desk's VAT column, the VAT drawer |
| `src/hosted/pages/client-books/VatPeriodDrawer.tsx` | `VatPeriodDrawer` (MUT-783) | the desk, on `?vat=<profileId>` |
| `src/hosted/pages/home/VatPeriodGroup.tsx` | `VatPeriodGroup` (MUT-783) | home's Waiting lane |
| `src/hosted/pages/client-books/vatPeriodRules.ts` | `vatPeriodWords`, `vatDueWords`, `clientVatVisible`, `canSayDone`, `canReview`, `vatFilterCounts` (MUT-783) | the desk and home |
| `src/hosted/components/VatIcons.tsx` | `VatPeriodIcon`, `State*Icon`, `AskMoreIcon` (MUT-783; the pointing ones mirror for Arabic) | the badge, the drawer |
| `src/hosted/data/vatPeriodQueries.ts` | `useCurrentVatPeriod`, `useClientVatPeriods`, `useMarkVatPeriodDone`, `useReviewVatPeriod`, `useSetClientVatPeriod` (MUT-783) | home and the desk |
| `server/src/vat-periods/run.ts` | `runVatPeriodSweep`, `VAT_PERIOD_POLICY` (MUT-782) | the daily VAT period job (`routes/vat-period-sweep.ts`) |
| `server/src/vat-periods/pack.ts` | `vatPackFor(country)` (MUT-782) | the sweep and the VAT period routes: the pack by the profile's country |
| `server/src/routes/vat-periods.ts` | `periodView`, `effectiveKind` (MUT-782) | the client's Done and read, the accountant's period, review and desk read |
| `server/src/jurisdictions/il/vat-periods.ts` | `latestEndedVatPeriod`, `vatFilingDueDate`, `defaultVatPeriodKind` (MUT-782) | `pack.vat.periods`: what a country's clients file and when |
| `server/src/bills/vat-share.ts` | `billVatShare` (MUT-308, D9) | a bill payment's posting: each allocation's share of the bill's VAT |
| `server/src/bills/allocate.ts` | `planBillPayment` (MUT-308): `payments/allocate.ts` adapted to bills | both stores' `bills.recordPayment`, under the profile lock |
| `server/src/bills/posting.ts` | `postingFor` (MUT-308, B5) | the expense one allocation posts |
| `server/src/bills/state.ts` | `billPaymentState`, `billOutstanding`, `daysOverdue`, `changesPaidMoney` (MUT-308) | serializers, aging, both stores' money lock |
| `server/src/bills/aging.ts` | `payablesSummary` (MUT-308) | `GET /v1/summaries/payables`; MUT-309's "We owe" |
| `server/src/bills/posted.ts` | `assertNotPostedByBill` (MUT-308, D7) | expense PATCH, DELETE and move |
| `server/src/routes/bills.ts` | `billRoutes` (MUT-308) | `/v1/bills*`, `/v1/bill-payments*`, `/v1/summaries/payables` |

- Operator console, accountant approval (2026-11-28): `OperatorProvisioningSection.tsx` is a `RowGroup` of `RowSwitch` + `RowButton` rows and an in-row limit editor, built from `useOperatorRun` / `OperatorConfirm`; reads `useOperatorProvisioning(userId)`; no new shared component.

## MUT-309 — vendor bills in the portal (ADR-361)

| Where | Exports | Used by |
|---|---|---|
| `src/hosted/data/billRules.ts` | `billsVisible`, `billsWritable`, `billTone`, `billDueLabel`, `addDays`, `daysBetween`, `defaultDueDate`, `payAmountError`, `canonicalAmount`, `leftAfter`, `billPaymentBody`, `billListQuery`, `homeBillsDue`, `payablesBlock`, `owedCurrencies`, `DUE_SOON_DAYS`, `TERM_CHIPS` (pure) | every bills surface |
| `src/hosted/data/billQueries.ts` | `useBills`, `useBill`, `useBillsDue`, `usePayablesSummary`, `useCreateBill`, `useUpdateBill`, `useDeleteBill`, `useRecordBillPayment`, `useReverseBillPayment`, `invalidateBills` | the pages and panes below |
| `src/hosted/components/MoneyStrip.tsx` | `MoneyStrip({ label, currency, stats, title?, action? })`, `MoneyStatCell`: one currency's figures in `.hp-strip` (lifted from OverviewPage) | Owed, Bills, the bill drawer |
| `src/hosted/components/BillStatusBadge.tsx` | `BillStatusBadge({ bill, today, always? })`: DR7's pill for bills (D3: butter for due soon) | Bills list, bill drawer |
| `src/hosted/components/billForm/` | `BillFields`, `useBillForm`, `billFormSchema`, `emptyBillValues`, `billValuesOf`, `createBillBody`, `updateBillBody` | New bill, Edit, Review receipt › Bill |
| `src/hosted/components/bills/BillDrawer.tsx` | `BillDrawer({ profile, billId, pane, canWrite, readOnly, onPane, onClose, onDeleted })`: details, `BillPayPane`, `BillEditPane` swapped in one drawer | `BillsList` |
| `src/hosted/components/bills/` | `NewBillDrawer`, `BillPayPane`, `BillEditPane`, `BillPaymentRow` (Reverse in the row), `BillAmounts`, `ReceiptBillForm`, `PostedByBillNote`, `billRefusal`/`endsAttempt` (`billApiErrors.ts`) | the bill drawer, Review receipt, ExpenseDrawer |
| `src/hosted/pages/views/BillsList.tsx` | `BillsPage` (route `/expenses/bills`) | `router.tsx` |
| `src/hosted/pages/home/BillsDueGroup.tsx` | `BillsDueGroup({ profileId, bills, today })` on `HomeGroup` | `HomeTodo` |
| `src/components/filters/SegmentedTabs.tsx` | gains `label` (the tab list's name) | Review receipt's Save as |
| `src/components/filters/SegmentedTabs.tsx`, `src/hosted/pages/home/HomeGroup.tsx` | the count may be text ("3 ₪ · 1 $", MUT-1487); `data/needsReceiptCounts.ts` counts per currency | Expenses view chip, Home Needs receipt, Statements link |
| `qa/support/billsApi.ts` | `FakeBills`, `stubBill`, `StubBill` (the bills routes in the QA fake) | `FakeApi`, `qa/specs/portal/bills.spec.ts` |
| `src/hosted/components/CountingAmount.tsx` | `CountingAmount({ value, currency, delayMs? })`: a money figure that counts on the spring (minor units), a dash for null, a 150 ms fade under reduced motion; digits aria-hidden, the final figure in `.sr-only`, no live region (2026-11-29 art) | Record payment's Left after this, the bill drawer's Left |
| `src/hosted/components/bills/BillStatePill.tsx` | `BillStatePill({ bill, today, swap? })`: the drawer's pill that turns to Paid in place after a payment (`.hp-bill-pill`) | `BillDrawer` |
| `src/hosted/components/BillStatusBadge.tsx` | also `useBillBadge(bill, today, always?)`: variant, tone and words | `BillStatusBadge`, `BillStatePill` |
| `src/hosted/components/QueryView.tsx` | `Empty` gains `art?` (a scene above the title) and `className?` | Bills' No bills yet |
| `src/hosted/components/MoneyStrip.tsx` | `MoneyStat` gains `figure?` (drawn instead of the plain amount) | `BillAmounts({ countLeft })` |
| `src/hosted/components/Scene.tsx` | `SceneMotion` gains `bill-paid`; the drop-in reads `--scene-drop-distance`, `--scene-drop-duration`, `--scene-drop-ease` | the bill drawer's spot, `.hp-bills-empty` |

| `src/hosted/components/CategoriesDrawer.tsx` | MUT-964: expense category editor (list, New, Edit panes; archive in place); mounted from `?categories=` in `shell/ProfileDrawers.tsx` | `<CategoriesDrawer profileId pane onPane onList onNew onClose />` |
| `src/hosted/components/MadeInCaption.tsx` | MUT-964: plain "From Malafat" second line on a Malafat-made row | `<MadeInCaption madeIn={row.madeIn} />` |
| `src/hosted/components/ReceiptAiSwitchRow.tsx` | MUT-1011: You › App switch "Read receipts with AI" with the month's count; renders nothing unless `me.receiptAi.available`. MUT-1253: turning on goes through `useReceiptAiAgreement` (the one-line consent line went to the agreement) | `<ReceiptAiSwitchRow />` in `pages/you/YouApp.tsx` |
| `src/hosted/components/ReceiptAiOffer.tsx` | MUT-1011: the review's one-line "Fill the gaps with AI" (Read / Not now) for a receipt with a gap. MUT-1647: approach (b) of the AI reading ask, shown while `receiptAi.ask === 'review'`; `ReceiptAiReviewLine({ onRead, label })` is the line itself (agreement if needed, on with `at: prompt, approach: review`, then the document's own read), shared with `ChequeBlock` | `<ReceiptAiOffer profileId receipt />` in `pages/views/ReceiptReview.tsx`; `<ReceiptAiReviewLine />` in `cheques/ChequeBlock.tsx` |
| `src/hosted/components/ReceiptAiLimitLine.tsx` | MUT-1647 (option A): one muted line when the AI was not asked because the reads ran out (`aiSkipped: 'limit'`): the week's or month's reset day (`receiptAiLimitLineOf`, `formatWeekdayDay`) and See plans for a Starter owner | `<ReceiptAiLimitLine profile />` under the receipt review's fields and under a cheque line |
| `src/hosted/pages/auth/SignupAiStep.tsx` | MUT-1647 approach (a): the `receipt_ai` agreement inline as the last signup step (`PathStage 'ai'`, `aiStepDue`) | `SetupPage` `SignupPath` |
| `src/hosted/moments/ReceiptAiAskMoment.tsx` | MUT-1647: the AI reading ask over Home when the arbiter chose `ask.receipt_ai_start` (approach a, people who signed up before) or `ask.receipt_ai_home` (approach c, with the `missedCount` lead line) | `<ReceiptAiAskMoment approach="start" | "home" />` in `HostedShell` |
| `src/hosted/consent/useReceiptAiAsk.ts` `useReceiptAiAnswers({ approach, at })` → `{ yes, later, busy }` | MUT-1647: the answers to an ask whose drawer is the agreement itself: yes (agreement unless given, then on with at and approach), later (the answer route); both clear the ask in the cache and send `ai_consent_answered` | `SignupAiStep`, `ReceiptAiAskMoment` |
| `src/hosted/pages/members/MemberRow.tsx` | `MemberRow` (a member or a pending invitation: role select, Remove / Revoke / Leave in place, Resend) | Firm › Members (MUT-1130) |

### PilotEndLine, PilotRecapCard — `src/hosted/components/PilotEndLine.tsx`, `PilotRecapCard.tsx` (new, MUT-1106)
**Purpose**: a pilot's last month (epic MUT-1101, ADR-388, PILOT_END on). `PilotEndLine` is Home's quiet line (the `TrialBanner` rule: hide 3 days on this device, not in the last 3 days or the grace; butter from 7 days; co-owner: date and "Managed by", no action). `PilotRecapCard` is Billing's "Your pilot": the server's `pilotRecap` (never counted in the portal), plus Starter's drops and "Nothing is deleted." after the end. View model `data/pilotEnd.ts` (`pilotEndNoticeOf`, `coOwnedPilotOf`, `recapTimeOf`, `pilotEventContext`). Tests: `data/__tests__/pilotEnd.test.ts`, `components/__tests__/PilotEnd.test.tsx`; QA `portal.pilot.pilot-*`.
| `src/hosted/pages/operator/OperatorMail.tsx` | MUT-2052: Operator › Mail: one row per campaign mail and issue with its counts; the partners report's table (`hp-partners-table`) |
| `src/hosted/pages/mail-link/MailLinkPage.tsx` | MUT-2052: `/go/<token>`: asks where a campaign mail's link leads and replaces itself with that page |
| `src/hosted/pages/operator/OperatorProductNews.tsx` | MUT-1233: Operator › Product news (issue rows, preview per language, Approve and Send through `OperatorConfirm`, a `Drawer` to write); reuses `RowGroup`, `RowButton`, `RowSwitch`, `SegmentedControl`, `useOperatorRun` | route `/operator/product-news` |
| `src/hosted/components/invoices/InvoiceSheet.tsx` | MUT-509: Income › Invoices' sheet (rows, daily-total rows, filter chips with counts, checks, action choice, J/K keys, the approve bar) on `HostedTable` | `<InvoiceSheet profileId view items dailyGroups filter onFilter onOpen receiptsLibrary writable online />` in `InvoicesPage` |
| `src/hosted/components/invoices/InvoiceCell.tsx` | MUT-509: a sheet cell corrected in place (text button → input; Enter/blur saves with If-Match; Escape keeps) | `<InvoiceCell profileId item field="number" label>{shown}</InvoiceCell>` |
| `src/hosted/components/invoices/InvoiceReviewDrawer.tsx` | MUT-509: one invoice beside its original in a wide drawer (fields as read, Owed/Received, matches, client, Approve/Attach and next, Discard, Move to Receipts) | `?invoice=<id>` on `InvoicesPage`; `AddInvoicesDrawer` (MUT-1941, `batch`: a fixed queue that ends at the last) |
| `src/hosted/components/invoices/AddInvoicesDrawer.tsx` | MUT-1941: the ✦ Invoice tile's drawer: `InvoiceDropStrip` + `InvoiceUploadList` + `PlanLimitNotice` over `useInvoiceFiles`; Review (enabled once every file is read) hands the batch to `InvoiceReviewDrawer`; nothing where the inbox is off or the profile read-only | `ProfileDrawers` (`?addInvoices=1`, a shell overlay) |
| `src/hosted/components/invoices/InvoicePreviewPopover.tsx` | MUT-509: `InvoicePreviewTrigger`, the original on hover (300 ms) or focus, asked for only then | the sheet's Document cell |
| `src/hosted/components/invoices/InvoiceDropStrip.tsx`, `InvoiceUploadList.tsx` | MUT-509: drop or choose invoices; one row per file (Waiting, Uploading %, Checking, Reading, Read, Failed + Try again), folding to «N invoices added» | `InvoicesPage` with `useInvoiceFiles` |
| `src/hosted/components/invoices/InvoiceCopiesRow.tsx` | MUT-1297: the copies address's one row at the top of Income › Invoices (address LTR + Copy; off reads Off) and the host of its drawer (`?copies=1`) | `<InvoiceCopiesRow search setSearch />` as `InvoicesPage`'s `top`, from the router |
| `src/hosted/components/invoices/InvoiceCopiesDrawer.tsx` | MUT-1297: the copies drawer (`CopyField`, On, Replace address with `InPlaceConfirm`, Recent emails with outcome chips; a row opens its first item) | `<InvoiceCopiesDrawer profileId onClose onOpenItem />` |
| `src/hosted/data/invoiceCopiesQueries.ts` | MUT-1297: `useCopiesMayShow`, `useInvoiceCopies`, `useInvoiceCopyEmails`, `useSetInvoiceCopiesEnabled`, `useReplaceInvoiceCopiesAddress`, `copyEmailToneOf` (keys under the inbox's) | the row, the drawer, `IssuesElsewhereSection` |
| `src/hosted/format/dates.ts` `formatInstantTime` | MUT-1297: an instant's day and time in the viewer's zone | Recent emails |
| `src/hosted/data/useScanAllowance.ts` | MUT-509: the scan limit and gift rules for any upload (extracted from `useReceiptFiles`) | `useReceiptFiles`, `useInvoiceFiles` |
| `src/hosted/data/signedFile.ts` | MUT-509: `useSignedFile` — a signed URL cached until a minute before it expires | `useReceiptDownload`, `useIncomeInvoiceFile` |
| `Drawer size="wide"`, `ReceiptPreview source="invoice"`, `ClientPicker onCreateDeferred` | MUT-509 extensions: a wide review drawer; the original of an inbox item; "Add client «name»" handed back to be created with the caller's save | the review drawer |

| `src/hosted/pages/check/BooksCheck.tsx` | `BooksCheck` (the books-check report: groups, detail pane, Fix all, Undo toasts, Dismissed list, first/running/empty/error/offline/teaser states; `readOnly` and `accountant` modes), `BooksCheckParts` (`ReportGroup`, `ReportRow`, `SideCard`, `CandidateList`, `StateScene`), `BooksCheckPage` (`BooksCheckPage`, `ClientBooksCheckPage`) | Spent › Books check, Client books › Books check (MUT-1062) |
| `src/hosted/pages/check/PairCard.tsx` | `PairCard` (an R8 pair: this profile's panel and the other's by name and kind, Keep in under each panel from the server's `keepIn`, Both are right, stale and changed states, collapse) | Books check (MUT-1365) |
| `src/hosted/pages/check/BooksCheckParts.tsx` › `RecordLine`, `GroupTitle` | `RecordLine` (a record a Books check row names: one button that opens its drawer, Deleted when gone, R2's Remove); `GroupTitle` (group name, count and its ask) | Books check (MUT-2091) |
| `src/hosted/pages/views/ReceiptReview.tsx` › `ReceiptReviewDrawer` | The receipt review's body in a wide drawer over another page, with Delete behind a confirm; read-only shows the original. `receiptReviewHost.ts` (`ReceiptReviewHost`, `useReviewOnward`) makes Approve / Move / Link / bill close the drawer instead of moving on | Books check (MUT-2091); reuse for any page that opens a receipt in place |
| `src/hosted/components/BooksCheckBatchBanner.tsx` | `BooksCheckBatchBanner` («{m} matched · {n} need you», View) over `data/booksCheckBatch.ts` | Receipts (MUT-1062) |
| `src/hosted/pages/check/ReviewMatch.tsx` | `ReviewMatchGate` (the receipt review's one question: match with pager, copy, pair, free-plan line, recall line after No; children get `pair` for `fileWith`) over `lib/booksCheckView.ts` (`reviewMatchOf`, `libraryFlagOf`) | Receipt review (MUT-1053/1054) |
| `src/hosted/components/ReceiptCard.tsx` | the books-check chip (`libraryFlagOf`) | Receipts library (MUT-1054) |
| `src/hosted/pages/home/BooksCheckGroup.tsx` | `BooksCheckGroup` (a count on Home's Waiting lane) | Home (MUT-1062) |
| `src/hosted/components/SectionTabs.tsx` | `SectionTab.icon` (a mark before the label) | Expenses tabs: Books check (MUT-1062) |
| `src/hosted/components/SectionTabs.tsx` | `SectionTab.current` (the page says which tab is lit; tabs of one route told apart by search) | Branding tabs (MUT-1883) |
## shops/index.ts — readShopOrder (MUT-1074)
Server, `receipts/extract/shops/index.ts`: per-shop order-email rules (Amazon, eBay): total, currency, vendor, order number. Used by `readBody` after schema.org markup. Reuse for any new shop (add a table row); do not write a second order reader.

- `EmailSourceMark` (src/hosted/components): email icon, words on hover/focus/tap; `interactive` = button, else labelled image for use inside links. `ForwardScene` (landing): the D4/D5 art.

Server, `receipts/extract/shops/index.ts`: per-shop order-email rules (Amazon, eBay, MUT-1307: Decathlon, Microsoft, Apple, Trezor, government payments): total, currency, vendor, order number. Used by `readBody` after schema.org markup. Reuse for any new shop (add a table row); do not write a second order reader.

- `BooksCheckSection` (src/pages/landing/components, MUT-1064): the website's Books check block; shows only while `useLandingDoors().booksCheck`; plain-file hero art with light, dark and rtl twins chosen by CSS (`prefers-color-scheme`).

## MUT-1296 — "We issue invoices in another system" (ADR-457)
| Where | What | Used by |
|---|---|---|
| `src/hosted/data/issuingQueries.ts` | `issuesElsewhere(profile)`: the one client rule (`profile?.issuesInvoicesElsewhere === true`); every Issue entry point checks it | issuedQueries, setupHint, HomeTodo, ReceivablesList, PaymentsList, DocumentsDuePage, IssuedDocuments, DocumentsPreferenceField, incomeTabs, the setup page |
| `src/hosted/pages/invoicing/IssuesElsewhereSection.tsx` | `IssuesElsewhereSection({ profile })`: RowGroup «Invoices» + RowSwitch over `useUpdateProfile`; pending value while saving, failure line and `/v1/me` re-read, inert for non-owners; the MUT-1297 row joins this group | `InvoicingSetupPage` |
| `src/hosted/pages/home/InvoicesToReviewGroup.tsx` | `InvoicesToReviewGroup({ profileId, count })`: Home's «Invoices to review · N» on `HomeGroup`, See all → `/owed/invoices`, no amounts | `HomeTodo` (in To issue's place) |
| `src/hosted/data/incomeInvoiceQueries.ts` | `useInboxWhileElsewhere(profile \| null)`: the inbox state asked only while the switch is on (no extra counts call otherwise) | `HostedShell` (incomeFirst), `HomeTodo` |
| `src/hosted/shell/destinations.ts` | `destinationPath(id, destination, { incomeFirst })`: Income → `/owed/invoices` | `HostedShell` |

| `components/ReceiptDateChip.tsx` (MUT-1334) | `ReceiptDateChip`: one date filter as a chip with its remove button; a popover from the chip (>= 1024 px) or a bottom sheet; presets with real ranges, custom From/To (`DateInput`), No date yet (kind `inv`). Panel is a group of menu items, never `role="dialog"` | `ReceiptFilterBar` |
| `components/ReceiptFilterBar.tsx` (MUT-1334) | `ReceiptFilterBar` (the two chips and, below 1024 px, a Sort menu on `MoreActionsMenu`), `ReceiptCountLine` ("N receipts", Clear filters, a `trailing` slot for MUT-1333's Download these N) | `ReceiptsGallery` |
| `components/ReceiptsTable.tsx` (MUT-1334) | `ReceiptsTable`: the wide receipts list on `HostedTable` (sortable Invoice date header with `aria-sort`, vendor link, amount in its own currency, status, row ⋯) | `ReceiptsGallery` |
| `data/receiptFilters.ts`, `lib/receiptDatePresets.ts` (MUT-1334) | the URL model's helpers (`receiptListFilters`, `withInvoice`, `withAdded`, `withoutFilters`, `filterKinds`) and the presets (`resolvePreset`, `rangeOf`, `rangeLabel`); `HostedTable` gained `Column.ariaSort`, node headers and `rowAttrs` | the Receipts page |

| `components/ReceiptSelectionBar.tsx` (MUT-1333) | `ReceiptSelectionBar`: the floating bar at the bottom while receipts are picked (count live region, Select all N, Clear, Download zip, over-200 notice, over-500 MB notice, failure with Try again); stays mounted and slides away | `ReceiptsGallery` |
| `data/receiptSelection.ts`, `data/receiptZip.ts` (MUT-1333) | `useReceiptSelection(key, loaded)` (pure `selectionReducer`), `useReceiptsZip(profileId, signature)`, `zipFilterOf`, `zipProblemOf`; `ReceiptCard` gained `select`, `ReceiptsTable` gained `select` (checkbox column) | the Receipts page |

## PricingSection (website) and `src/lib/pricing/plans.ts` (shared) — MUT-365
**Purpose**: the plans and their prices on the landing (`src/pages/landing/components/PricingSection.tsx`, data from `usePlans()`), and the helpers the portal's /signup picker shares: `fetchPlans` (GET /v1/plans, CORS-simple, null on any doubt), `yearlySaving` / `launchSaving` (against monthly × 12, rounded down), `firstCurrency` (₪ only in Asia/Jerusalem), `formatPlanPrice` (no .00), `RECOMMENDED_PLAN` (Solo). Never adds VAT (ADR-467). Imports neither portal nor server code.
Tests: `src/lib/pricing/__tests__/plans.test.ts`, `src/pages/landing/__tests__/PricingSection.test.tsx`; QA `web.landing.pricing*`.


### useCanIssue / canIssueOn (MUT-1260)
`src/hosted/data/issuingAccess.ts`: whether the member issues documents and cancels a payment request on a profile (owned, or role BOOKKEEPER) and the plan is writable. Used by IssuedDocuments and DocumentsDuePage; settings screens keep `profile.owned`. Server twin: `canIssueOn` in `personal-profile.ts` and `issuingProfileOf(…, 'read'|'issue'|'settings')`. Test: `data/__tests__/issuingAccess.test.ts`.

| `EmptyGuide` + `useEmptyGuide` + `pageGuides` (`src/hosted/components/emptyGuide/`) | MUT-1432: the empty page's one quiet guide row (guide icon, title, 44 px Hide with Undo). Render after a list with its state; one table maps pages to guides. |
### Support desk notifier and sweep (MUT-1374, server)
`server/src/support/notify.ts` (`createSupportNotifier`, `SILENT_SUPPORT_NOTIFIER`): acknowledgement, staff reply mail, P1 alert and nudge, over `Mailer` and `PushService`. `server/src/support/sweep.ts` (`runSupportSweep`, `nudgeStageOf`, `retentionCutoff`) behind `routes/support-sweep.ts`. Templates `support-received`, `support-reply`, `support-alert-p1`, `support-nudge` in `email/templates/support-copy.ts`; `SUPPORT_CATEGORY_LABEL` is the one category wording (mail and push).


### Support desk in the operator console (MUT-1385)
`src/hosted/pages/operator/`: `OperatorSupportPage({ filter, status, threadId, settingsOpen, on… })` (queue + filters, mounts the drawers), `OperatorSupportThread({ id, onClose })` (wide drawer: facts, messages, composer, close/reopen, context pack, account), `OperatorSupportSettings({ onClose })` (desk settings + saved replies). Data: `src/hosted/data/operatorSupportQueries.ts` (`supportDeskApi`, `useSupportQueue`, `useSupportAttention` for the tab count, `useSupportThread`, `useSupportThreadWrite(id, write)` which replaces the cached thread with the server's answer and refreshes the queue, saved replies, settings, name). Helpers: `operator/supportClock.ts` `timeLeft(replyBy, now)`, `operator/useSupportClockText.ts` (`replyBy`, `state`, `closedText`), `operator/supportSettings.ts` (`minuteToClock`, `clockToMinute`, `holidaysOf`). MUT-1386: `DraftButton` (in `OperatorSupportThread.tsx`) in the composer toolbar beside Saved replies; `supportDeskApi.draft`, `useDraftsOff()` (a 404 hides it for the session); `supportDeskApi.write(id, kind, body, draftUsed)`.

### Support desk in the portal (MUT-1384)
`src/hosted/support/`: `AskDrawer` (topics, message, context line, Received; `signedOut` adds email + Turnstile), `ThreadDrawer` (bubbles, composer, Ask again), `SupportDrawers` (mounts both from the URL keys), `YourQuestions` + `AskForHelpRow` (You › Help), `AskHelpAction` (an error banner's «اطلب المساعدة»), `SaveFailedBanner` + `saveFailure.ts` (`useSaveFailure`, `isUnexplainedSaveFailure`), `SignInAskDoor`, `SupportLinkRedirect`; hooks `useSupportDrawers` (`openAsk`, `openThread`, `close`), `useSupport` (`useSupportEnabled`, `useSupportUnread`, `useSupportThreads`, `useDotPhase`), `useSignedOutSupport`, `useWhenText`; pure `contextPack.ts`, `when.ts`, `draft.ts`, `requestIds.ts`. Also: `SectionTabs` tab `dot`, `RowButton` `className`, `Unreachable` `ask`/`askRequestId`, `Scene` motion `support-sent`, `lastReportedEventId()` (observability gate).

### Business type and Business details (MUT-1409)
`BusinessTypeChoice` / `IncomeTaxTrackChoice` (`components/BusinessTypeChoice.tsx`): the five types and the two tracks as one-column `RadioCards` (MUT-1948: each track carries an `OfficialInfoLink` to the Tax Authority's page, no explainer line; Business details itself takes the type as one `Select`). `TaxIdentityForm`: the registration fields, shared by the owner's `BusinessDetailsDrawer` (`?businessDetails=<id>`) and the accountant's Full details (MUT-1412), with the masked ID, inline check digit and a «changed by the other party» label. `BusinessTypePrompt`: the Home card. `BusinessDetailsEntryRow`: the profile sheet's row. Rules in `data/taxIdentityRules.ts`, queries in `data/taxIdentityQueries.ts`.

MUT-1948 + MUT-1964 (option B): `TaxIdentityForm` reads first and edits one group at a time (`data/identityGroups.ts`: groups Name, Business type, Numbers, Address; which open by themselves; one summary; props `gaps`, `address`, `prefillName`, `editAll`, `onEditingChange`; `onSubmit(patch, address?)`, the address saved by the caller with `PATCH /v1/profiles/{id}`). `IdentityFacts` (`components/IdentityFacts.tsx`, rows from `data/identityFactRows.ts` `factRowsOf`): the one fact-row list (label, value, numbers LTR, a changed-by mark, an extra such as Show) for Business details' read state, the accountant's Full details and Invoicing step 1's done rows. `OfficialInfoLink` (`components/OfficialInfoLink.tsx`): an (i) link that opens an official page in a new tab; `RadioCards` options take an `aside`. `data/taxAuthorityLinks.ts` `TRACK_INFO_URL`: the two Tax Authority pages. `ContactsStep` (in `InvoicingSteps.tsx`): Invoicing step 1 with the identity as done rows (flag `one_business_identity` and `setup.identity`), `stepTitleKey` (`setupSteps.ts`) names it Contact details.

### Business details: transfer (MUT-1578)
`Unfold` (height + opacity in place, inert closed, reduced motion = cross-fade); `InfoToggleHint` (an (i) button laid just before a row's switch, so the switches in a box line up, and its one `role="note"` line; a row with a wider control takes the (i) as a function child; MUT-1577 reuses it); `.hp-you-row--control` (a static row holding a select, day toggles or a segmented control: the control sits at the row's end and wraps under the label when narrow); `ElsewhereSwitchRow` (the issues-elsewhere switch with its (i), three places); `TransferDetailsFields` (bank list + Other bank, branch, account, holder, "+ IBAN"; checks as the server via `server/src/banking`; `fixedBank` + `tail` for a saved account; MUT-1580's issue drawer reuses it); `TransferQuestion` (Yes/No, fields under Yes) with `useTransferDraft`; `TransferGroup` (Business details › Bank transfer). Pure: `data/transferRules.ts`, `lib/banking/legacyBankText.ts`.
`TransferLine` (MUT-1580): the issue drawer's transfer line (closed line, Change list, number fields for another account, the print-next switch); `data/transferLineRules.ts` holds the choice, the `transfer` request, the event state. Embeds `TransferDetailsFields`.

- **SendDocumentDrawer** (MUT-1411, `src/hosted/components/SendDocumentDrawer.tsx`): send an issued document to a customer's email with the consent box and `saveToCustomer`; the iPhone and Android sheet is MUT-1439. Props: profile, document, customerEmail, online, onClose, onSent.

### Profile settings page (MUT-1657)
`pages/profile/ProfilePage.tsx` (one page per profile; Gone state), `pages/profile/profileSections.ts` (`profilePageRows`, `sectionIdsOf`, `markRepeatsName`, `parseProfilePageSearch`); `shell/youRoutes.ts` `PROFILE_SECTIONS`, `profilePagePath`, `isProfilePagePath`; `analytics/profileSettingsAnalytics.ts` (`trackProfileSettingsOpened`, `trackMoreItemOpened`). Reuse props: `ProfileEditForm place`, `BusinessDetailsPane`, `ScheduleBody`, `embedded` on `SharingPage`/`EmployeesPage`/`InvoicingSetupPage`; `useSupportDrawers().openAsk({ subject: 'owners' })`.

### Bucket row and drawer (MUT-1652, MUT-1650 option A)
- **BucketRow** (`src/hosted/components/documentFirst/BucketRow.tsx`): the last row of a document-first list. Dashed empty thumbnail (receipt or tax invoice icon), name, count, totals stacked per currency (never summed), mirrored ›. Props: kind, label, countText, currencies, onOpen. The caller hides it when empty and opens the drawer through a URL key.
- **BucketDrawer** / **BucketItem** (`BucketDrawer.tsx`): currency switch only with more than one currency, big total and count, `CategoryBars` with % (null for income), then the rows with their own text buttons. Reuses `Drawer`, `SegmentedTabs`, `CategoryBars`, `ShowMore`; no new chart.
- **WithoutReceipt** (Expenses, `?withoutReceipt=1`) and **WithoutDocument** (Income › Documents, `?withoutDocument=1`) wire the two buckets; **WaysToAttach** lists To attach's ways (scan, photo, file or PDF, email + the invoice-copies address); **ClientWithoutReceipt** (`pages/client-books/`) is the desk's totals-only view. Pure rules in `data/documentFirst.ts`, hooks in `data/documentFirstQueries.ts`, events in `analytics/documentFirst.ts`.

## IssuedDocumentChips and IssuedDocumentsTable (MUT-1594, epic MUT-1585)
- `src/hosted/components/IssuedDocumentChips.tsx`: the state chips with counts and the Not sent toggle. `src/hosted/pages/views/IssuedDocumentsTable.tsx`: the list (chips, rows, states, Show more) for Income > Documents and a client's Documents tab; its filters come from `DocumentsListSearch` (URL) through `data/issuedListQuery.ts`. Later tickets add search, sort, month, the panel and selection here.
### Chip sheet door and gear (MUT-1658)
`shell/ProfileSheet.tsx` lists the profiles, a `.hp-profile-gear` button (`SettingsIcon`, label «<name> settings») on each other profile and, last, the open profile's settings row and New profile. Removed: `ProfilesManageDrawer`, `BusinessDetailsEntryRow`, `SharingEntryRow`, `ScheduleEntryRow`, `InvoicingEntryRow`, `EmployeesEntryRow`, and the drawer mode of `ProfileEditForm` (it is the page's Details form only). `YouAccountantMessagesRow` was a row of Settings until MUT-1715 removed it (with the old "From your accountant" page; its addresses redirect to the conversations).

## IssuedSelectionBar and BulkSendDrawer (MUT-1595, epic MUT-1585)
- `IssuedSelectionBar`: the documents list's floating bar (count, Select all, Clear, Download, Send). `BulkSendDrawer`: the confirmation, progress and result of a bulk send. State in `IssuedDocumentsTable`; pure parts in `data/issuedBulkSend.ts` and `data/issuedZip.ts`. The selection is `useReceiptSelection`.

## Issued-document look kit (MUT-1614, epic MUT-1611)
`server/src/issuing/pdf/look.ts`: `palette`, `mixWithWhite`, `isolateNeutrals`, `lookKit` (text/head/num/label/row), `heading`, `businessBlock`, `customerBlock`, `fromBlock`, `metaTable`, `figuresStrip`, `linesTable`, `totalsPanel`, `labelledGrid`, `transferPanel`, `paymentPanel`, `notesBlock`, `noticeBox`, `signatureArea`, `background`, `footerOverBand`, `runningHeader`, `lookFrame`. Used by `styles.ts` when `DOCUMENT_LOOK_V2` is on; the letterhead preview (MUT-1615) renders through the same path. Tests: `pdf/__tests__/look.test.ts`.
- `PilotStarterMoment` (`src/hosted/shell/PilotStarterMoment.tsx`, MUT-1697 M2, moment `notice.pilot_starter`): the "You're now on Starter" drawer after the grace; reuses `Figures` (PilotRecapMoment), `StarterDrops` (PilotRecapCard) and `Scene motion="pilot-ended-settle"`. `usePilotStarter` (pilotQueries) is its data hook.
- `PilotKeptScene` (`src/hosted/components/PilotKeptScene.tsx`, MUT-1699): the paid moment's 160 px scene in Billing's done phase; `Scene motion="pilot-kept"`, `hp-scene--restrained` for a firm.

## StatementsArchive, StatementThumb, StatementMark (MUT-1496, epic MUT-1493)
- `src/hosted/pages/statements/StatementsArchive.tsx`: the Statements list as a table (`HostedTable`) or a grid, with a preview `Drawer`, row actions and `InPlaceConfirm` delete. `StatementThumb` (first page, in-view lazy, plain tile fallback) and `StatementMark` (reading / failed / rows to review; nothing when confirmed) are exported for the phone-parity and the statement page to reuse. View choice: `statementList.ts` (`mtb3a.statements.view`, per device).

### MUT-1712 conversations (portal)
`src/hosted/conversations/`: `ConversationDrawer` (client by `?thread=`, accountant by `?talk=`; bubbles, ⋯ mute and Block, quiet-hours line), `ConversationListDrawer` (`?talks=`), `ConversationsTab` (the desk's first Messages subtab), `ProfileConversationRow`, `ClientConversationRow`, `ConversationsRedirect`; hooks `useConversationsOn`, `useUnreadByProfile`, `useProfileConversations`, `useConversationInbox`, `useBlockAccountant`, `useConversationDrawers`; pure `conversationRules.ts`. Shared: `support/ReplyComposer` (the one composer, support and conversations; MUT-1999: optional `attach` slot and `notice`). MUT-1999 (layout B): `AttachMenu` (the plus: this computer / a document in MTB3A; `ATTACH_SOURCES` is the seam for the Docs add-on), `DocumentPicker` (the profile's clean documents, paged), `FilePreviewStep` (`PreviewBody` the file large and the strip of several, `PreviewFooter` the one line and Send), `ThreadFileView` (`MessageFile` the bubble's row, `ThreadFileViewer` the file large with Download, `PendingPreview`), hooks `useAttachFlow` (the step state for both sides), `useSendFiles` (upload, then one message per file), `useConversationFiles` (`useFileSources`, `useThreadFileUrl`); pure `conversationFiles.ts` (`planPick`, five at most, `sizeParts`). QA stub: `qa/support/conversationsStub.ts` (files, file sources).

## MalafatFixLink, MalafatMissing, MalafatInvoicing (MUT-727, epic MUT-713)
`src/hosted/components/MalafatFix.tsx` (`MalafatFixLink`: Fix in Malafat in a new tab, counts `malafat_fix_opened`; `useMalafatReturn`: re-read the setup when the tab regains focus), `MalafatMissing.tsx` (the banner of what a Malafat firm lacks; links for a Partner, who completes it for a Bookkeeper), `src/hosted/pages/invoicing/MalafatInvoicing.tsx` (the read-only setup of a managed firm), `src/hosted/data/malafatFirm.ts` (roles and link rules).
MUT-1883: an item with `fixIn: 'MTB3A'` (branding, Business details) renders as Complete and opens its portal page in this tab with the router, for every role (`appFixOf`, `hrefOfAppFix`, `fixable` in `malafatFirm.ts`; `fixUrlOf` is Malafat's links only); both components take `profileId`.

## BrandSection, BrandPanels (MUT-1883, layout B)
`src/hosted/pages/brand/BrandSection.tsx`: the business's Branding section of the profile's settings page (`?tab=identity|documents|mail|invoicing` as `SectionTabs` links with `current`; missing dot; the one `next`). `BrandPanels.tsx`: the Identity, Documents and Mail forms (one fieldset each, so `locked` disables everything; only what changed is sent). Pure rules in `brandRules.ts`; data in `src/hosted/data/businessBrandQueries.ts` (`useBusinessBrand`, `useSaveBusinessBrand`, `brandSaveErrorKey`). Reuses `LogoPicker` (extracted from the setup's `LogoStep` in `InvoicingSteps.tsx`), `LetterheadDesign`, `LetterheadPreview`, `InvoicingSetupPage embedded`. Tests: `pages/brand/__tests__/`.

## ClientBookBand, OfficeWroteMark, OfficeReopenNotice (MUT-1728, epic MUT-1368)
`pages/client-books/ClientBookBand.tsx` (the acting-for band: Back, ‹ › with position, name, read-only chip; Alt+arrow), `components/OfficeWroteMark.tsx` + `officeWriterText.ts` (the `office-wrote` icon with «Added by / Edited by ‹office›» as its label; `officeWroteWhen` for the long line), `components/OfficeReopenNotice.tsx` (a closed month refused for the office, Reopen with a reason). Rules in `pages/client-books/clientBookWriteRules.ts` (`canWriteClient`, `stepOf`, `travelSide`, `writerOf`, the desk order) and `travel.ts` (D2 direction). `EntriesTable` takes `canOpenRow` and `flashed`; `ExpenseDrawer` takes `officeReopen`. Styles: `components/officeBook.css`.

## OfficeWriterLine, clientBookProfile, ClientBookCustomers, EditCustomerDrawer (MUT-1777, epic MUT-1368)
`components/OfficeWriterLine.tsx` (the «Added by / Edited by ‹office› · date» line in drawers and the customer page; `officeView` reads every office row as Added), `pages/client-books/clientBookProfile.ts` (a synthetic `HostedProfile` for a client's book so the normal drawers run on it), `ClientBookCustomers.tsx` + `EditCustomerDrawer.tsx` (the client's customers in the book). Reuse them for any office-writes surface.

## VendorSuggestionChips, vendorPick, useVendorChips (MUT-1031, epic MUT-1027)
`hosted/components/expenseForm/VendorSuggestionChips.tsx` (up to three vendor chips under the empty Vendor input: roving tabindex, `aria-pressed` lit chip, order frozen under pointer or focus, 180 px names), `hosted/lib/vendorPick.ts` (pure fills and undo of one vendor pick), `hosted/data/expenseQueries.ts` `useVendorChips` (800 ms cutoff) and `useVendorSuggestions(…, context)`, `hosted/analytics/vendorSuggestions.ts`. `EntityTypeahead` options take `trailing`, the input an `onFocus`; `ExpenseFormFields` takes `categoryAddon`. Turned on by `HostedExpenseFields vendorSuggestions` (the drawer's new expense only).

## ChequeBlock, ChequeLine, ChequeDropZone, ToClearList (MUT-1415, epic MUT-1401; shared with MUT-1424)
`src/hosted/components/cheques/`. `ChequeBlock` is controlled (`drafts`, `onChange` takes a state updater so a late reading never overwrites a later edit; `direction`, `currency`, `reader` false signed out, `errors` per draft key, `onMatch`, `onNewCustomer`, `onRecordAsPayment`, `max`): drop zone then lines then + Next cheque. `ChequeLine` (one cheque, Check this, From the photo, Details, duplicate warning via `useSameCheques`), `ChequeDropZone` (JPEG or PNG, 10 MB, several at once, "Reading n cheques" in place, the receipts address, Type it as a quiet link). `ToClearList` (`direction` RECEIVED or ISSUED, `today`, `writable`, `from`, `onOpen`, `onOpenAfter`): groups, per-currency sum, row actions from `toClear.ts` (`rowActions`, `groupToClear`, `undoOf`), toasts with Undo. Pure: `chequeForm.ts` (`draftFromRead`, `nextDraft`, `draftErrors`, `toChequeInput`, `toBundleRequest`, `chequesTotal`), `chequeAnalytics.ts`. Data: `data/chequeQueries.ts` (`useChequesOn`, `useToClear`, `useSameCheques`, `useReadCheque`, `useChequeChange`, `useCreateChequeBundle`). `ToConfirmGroup` + `ConfirmChequeDrawer` (emailed cheques, MUT-1483's routes; Received only, never for an accountant). Hosts: `IncomeCaptureDrawer`, `RecordPaymentDrawer`, `PaymentsList` (Received › To clear). MUT-1424 mounts the same block with `direction="ISSUED"` (props `compare` = what is being paid and the supplier, `nextAmount`, `onNotCheque`; the payee rides in `drafts[].drawerName` and is sent as `payeeName` by `toIssuedInput`) in `BillPayPane` (`cheques[]`, `toBillCheques`), `HostedExpenseFields` (one cheque, `checkExpenseCheque`) and `BillPaymentRow` (Add cheque details), and the same list with `direction="ISSUED"` in `pages/expenses/ToClearPage` (Expenses › To clear). Data: `useBillPaymentCheques`, `useAttachBillPaymentCheque`.

## EventPush (MUT-617, ADR-531)
`server/src/push/event-push.ts`: `createEventPush` (the gate in front of `PushService.notifyUser` for the four events the phone can't know offline: switches, quiet hours, days off, best time, the per-day push budget), `pushOwnersOf`, `pushAccountantsOf`, `insideBestTime`, `NO_EVENT_PUSH`. A new server push for a person's own phone goes through it with a catalog moment, not straight to `notifyUser`. Tests: `push/__tests__/event-push.test.ts`, `__tests__/routes-event-push-mut617.test.ts`.
## CreditNotePanel, useCreditNoteReview, BillCreditPane, CreditLineRow (MUT-1809, epic MUT-1402)
`pages/review/CreditNotePanel.tsx` + `useCreditNoteReview.ts` («Apply to» in the To review drawer of a supplier's credit note: radio group of up to three suggestions, amount capped, Apply / Keep as credit through `onCreditDone`), `components/bills/BillCreditPane.tsx` (the bill drawer's `billPane=credit`, like BillPayPane), `components/credits/CreditLineRow.tsx` (an applied credit with Remove, on a bill and on an expense), `data/supplierCreditRules.ts` (pure rules) and `data/supplierCreditQueries.ts` (`useSupplierCreditsOn`, suggestions, open credits, create, apply, reverse). Reuse these for the phone's follow-up wire shapes; no second suggestion or cap rule.

### Accountant desk's Messages page (MUT-1818, 2026-12-12)
- `src/hosted/pages/client-books/DeskPill.tsx`: Client books | Messages [n] | My books; Messages (`desk-pill-messages`) only for an accountant with ACCOUNTANT_MESSAGES on; the lit entry follows `?view=messages`.
- `messages/MessagesPage.tsx`: the page (PageHeader, Send a message, `MessagesTab`, send/detail/template drawers); mounted by `ClientBooksPage` when `?view=messages`.
- `messages/useUnreadConversations.ts`: unread conversations from the shared inbox query (pill and Conversations subtab); `unreadBadge(n)` in `messageRules.ts`; `.hp-count-badge` (hosted.css) is the count chip for pills and subtabs.
- `openedInPortal(key)` (`conversations/useConversationDrawers.ts`): whether a conversation was opened from inside the portal (a mail link was not).

## WhatPaysSheet, ChequeDetailsAdder, ChequeThumb, useChequeAccount, useRecordAsPayment, chequeHandOver (MUT-1827, epic MUT-1402)
`src/hosted/components/cheques/`. `useRecordAsPayment(profile, currency, writable)` returns the props for a received-cheque `ChequeBlock` (`onRecordAsPayment`, only where bills are writable) and the `WhatPaysSheet` to render beside the drawer; the sheet hands the issued draft over through `chequeHandOver` (in memory) and navigates to the bill's pay pane or a new expense, which read it with `peekHandOver`. `ChequeDetailsAdder` is "Add cheque details" for a CHEQUE payment or expense (`save` writes). `ChequeThumb` is a payment row's photo (`useChequePhoto`). `useChequeAccount(profile)` resolves the bank account a cheque is drawn on (match, else add for people who may). Pure helpers in `chequeForm.ts`: `matchOwnAccount`, `newAccountBody`, `accountTail`, `billsForCheque`.
- MUT-1158: `useAgentAccess` (`src/hosted/session/features.ts`: the person's own Claude switch from `me.agentAccess`, falling back to the `agent_access` feature on an older API), `setAgentAccessInMe` (`src/hosted/data/agentAccess.ts`), `ConnectClaudeRowSub` (Settings row sub-line: Off, On, On · n connected), the drawer's `RowSwitch` + `InPlaceConfirm`. `useHasFeature` no longer takes `agent_access`.

### PAdES long-term signing — `server/src/issuing/pdf/sign/` (MUT-855)
`appendRevision` / `catalogOf` (`incremental.ts`): incremental updates to a signed PDF. `appendDss` / `vriKeyOf` (`dss.ts`): a DSS revision. `revocationSource` / `revocationHttp` / `verifyOcspResponse` / `verifyCrl` (`revocation.ts`): CA-agnostic OCSP/CRL with verification and caching. `answerOcspRequest` / `issueCrl` (`revocation-authority.ts`): in-process responder and CRL for dev and tests. `ObjectReader` / `revisionsOf` (`revisions.ts`): sync reader by revision. `signDocument` / `addLongTermValidation` / `signerRevocationStatus` (`pades.ts`). `checkLongTermValidation` (`verify.ts`). Reusable by signature requests (no issued-document types inside).

### Foreign-currency issuing — `src/hosted/components/issuing/` (MUT-1868)
`ShekelEquivalent` (the group under a foreign document's totals: net, VAT, total in shekels from the preview's `fx`, the rate row with Change), `RateOverridePopover` (the person's own rate: LTR field, live draft, reference tinted past 10%, Done, Use the official rate), `ClientCountryAsk` and `VatTreatmentChip` (`ClientCountry.tsx`: the one-time country question and the 0%-export chip). `useIssuingRules` / `issuableCurrency` / `rateDistance` (`data/issuingRules.ts`): the gate is `/v1/issuing/rules` listing foreign currencies. MUT-1955 (ADR-706): `CurrencyPill` (`components/issuing/CurrencyPill.tsx`: the document's currency as a pill, a native select; locked shows a lock, the source's label and one line on tap) and `data/documentCurrency.ts` (`currencyLockOf`, `offeredCurrency`, `currencyControlShown`, `issuingCurrenciesOf`, `currencyKind`, `entryCurrencyRefused`).
### Server: people directory (MUT-1882)
`server/src/platform/people` (`PeopleService`, `peopleRoutes({door})`, `peopleEventOfChange`) with `store.directory` (memory and Prisma). Reuse it for anything that needs who works where; payroll's repository composes the same rows. `recordPeopleEvent` writes the feed row and the apps' notices together (MUT-1822); `eventAudience` says which apps an outbox type is for; `idNumberTaken` is the one answer for a taken ID number. `partnerServiceAuth` and `partnerTenant` (`server/src/routes/partner-provisioning.ts`, `auth/middleware.ts`) are the app door's guards.

### MissingMark (MUT-1853)
**Location**: `src/hosted/components/MissingMark.tsx`
**Purpose**: the `missing` icon for tax details still owed before a business profile can issue; picks `MissingRtlIcon` in right-to-left reading. Decoration, or an image named by `label`. Used by `MissingTaxDetailsCard` and the profile page's Business details row.

### Stepper (MUT-1904)
**Location**: `src/components/ui/Stepper.tsx` (+ `.css`)
**Purpose**: a step rail with progress: at 760 px and wider a rail at the inline start (finished steps carry a check and can be clicked to go back, later ones are muted), on a phone a 4 px segmented bar and "3 of 5". `aria-current="step"` on the current one. Words come from the caller. Not `StatusSegment` (a segment control). Used by the employee's Form 101 page (`pages/form-101/FormFlow.tsx`).
**Usage**: `<Stepper steps={[{id,label,reference}]} current done={Set} onSelect railLabel counter doneLabel />`.
### Form 101 page parts (MUT-1904)
`pages/form-101/form101Rules.ts` (adapter over the shared Appendix A table: `stepsFor`, `isDrawn`, `prune`, `attachmentSlots`, `problemsOf`), `form101Labels.ts` (field, choice and document words, the declaration aids), `steps/FieldControls.tsx` (one control per table field type, `RowsEditor`), `steps/AttachmentRows.tsx` (camera first, Unchanged), `ResultScreen.tsx`. Reuse them for the employer's review (MUT-1905) rather than redrawing the form.

### Form 101 employer parts (MUT-1905)
`pages/employees/Form101Part.tsx` (the employee drawer's part: invite pane, versions), `Form101Waiting.tsx` (the group at the top of Employees), `Form101ReviewDrawer.tsx` (wide review: U/A, reject, read-only), `useForm101Chips.tsx` (problem chips), `form101Rules.ts`, `data/form101Queries.ts`. The phone (MUT-1907) mirrors them natively over the same API.

## MUT-875 — the uniform file streamed
| Where | Exports | Used by |
|---|---|---|
| `server/src/issuing/uniform-file-source.ts` | `storeUniformFileSource(store, orgId, range, pageSize?)`, `EARLIEST_ISSUING_DATE` | `routes/issuing.ts` (`uniformFileOf`: the download, the Tax Authority send, the closed profile's archive) |
| `server/src/jurisdictions/il/uniform-file/stream.ts` | `prepareUniformFile`, `memoryUniformFileSource`, types `UniformFileSource`, `UniformFilePage`, `UniformFileStreamBooks`, `PreparedUniformFile` | `il/uniform-file/statutory-file.ts` (`build`), tests |
| `server/src/jurisdictions/il/uniform-file/zip.ts` | `uniformFileZipStream` (the zip as chunks) | `statutory-file.ts` |
| `server/src/http/collect-bytes.ts` | `collectBytes` (chunks to one array) | the Tax Authority send (BKMVDATA whole), the archive |
| `IssuingRepository.inRangePage` | one page of one type, by number or by date, keyset | `storeUniformFileSource` |

## IssueRefusalBanner, IssueHelpPane, ClientHolds, issueRefusals, issueHelp, allocationHolds (MUT-1952 part 2)
| File | Exports | Used by |
|---|---|---|
| `src/hosted/components/issuing/IssueRefusalBanner.tsx` | `IssueRefusalBanner`, `BannerAction` (a refusal's line, actions with an optional confirm, Ask, collapsed original error, reference with Copy) | `IssueDocumentDrawer` |
| `src/hosted/components/issuing/IssueHelpPane.tsx` | `IssueHelpPane` (Ask for help: accountant, support or both; editable draft text) | `IssueDocumentDrawer` |
| `src/hosted/pages/client-books/ClientHolds.tsx` | `ClientHolds` (the accountant's held issues with the three choices) | `ClientBookPage` |
| `src/hosted/data/issueRefusals.ts` | `ISSUE_REFUSALS` (code to group, key, actions, help route), `issueRefusalEntry`, `issueRefusalCodeOf`, `isHeldRefusal` | the drawer, the map test; the phone must match it |
| `src/hosted/data/issueHelp.ts` | `helpTargets`, `helpDraftText`, `accountantOptions`, `supportCategoryOf` | `IssueHelpPane` |
| `src/hosted/data/allocationHolds.ts` | `holdsApi`, `useOwnHolds`, `useCancelHold`, `useClientHolds`, `useDecideHold`, `approvedHoldFor` | the drawer, `ClientHolds` |
| `server/src/support/hold-decision-notice.ts` | `notifyOwnerOfHoldDecision`, `HOLD_DECISION_TEXT` | `routes/client-allocation-holds.ts` |
| `src/hosted/components/nextStep/NextStepCard.tsx`, `NextStepResult.tsx` (`NextStepResult`, `NextStepFooter`, `NextStepOutcome`) | The result card a money-in drawer becomes after saving (MUT-1957, ADR-558): renders the server's `next` (ISSUED, OFFER, WAITS, NEEDS_CUSTOMER); `onCustomerChosen` is the seam for MUT-1956 | `RecordPaymentDrawer`, `SettleClientDrawer`, `IncomeCaptureDrawer` |
| `src/hosted/data/nextStep.ts` | `nextStepCardKind`, `waitsLineKey`, `waitsReasonKey`, `placeLocation`, `shownProps`, `actedProps`, `nextStateOf`, `nextOfIssueResult` | the card, the drawers, Issue all's toast |
| `src/hosted/components/issueOffers.ts` `issueStartForNext`, `cheques/bundleReceipt.ts` `bundleOfferStart` | the issue drawer's start for the offer `next` made, for a Received and for a bundle | `IncomeCaptureDrawer`, `RecordPaymentDrawer` |

## Allocation number check (MUT-574, MUT-1943, ADR-553, ADR-629)
- `src/hosted/components/AllocationCheckDrawer.tsx`: the ✦ tool (`?allocationCheck=1` on Expenses). Field + Check, Upload the invoice (receipts-library upload, the reader's number), compact answer card, Which amount?, Add as expense (hand-over).
- `src/hosted/components/expenseForm/expensePrefill.ts`: peek/clear hand-over of create values, supplier registration number, uploaded receipt id and entry into the create `ExpenseDrawer` (same shape as `cheques/chequeHandOver.ts`).
- `src/hosted/components/expenseForm/useAllocationFill.tsx`: Fill beside the allocation number, per-field "Doesn't match" lines with Use it, one "Couldn't check" line.
- `src/hosted/data/allocationCheckQueries.ts`: `useTaxAuthorityConnected` (the one connection hook for new code), `useAllocationCheck`, `useCheckSavedExpense`, `useCheckAfterApprove`, `needsAllocationCheck`, `allocationRefusalOf`.
- `src/hosted/lib/allocationFill.ts` (pure: `expectedFromValues`, `fillFromCheck`, `applyReported`, `rateOfInvoice`), `src/hosted/lib/allocationProblem.ts` (the kept problem line), `src/hosted/analytics/allocationAnalytics.ts`.

| `src/lib/i18n/core.tsx` `I18nOverlay`, `overlayTranslator`; `src/hosted/i18n/BusinessTerms.tsx` (`BusinessTermsOverlay`, `useBusinessTerms`); `src/hosted/i18n/business/*.json` | A profile kind's words over the dictionary (MUT-2035, ADR-567) | `session/AuthGate.tsx` `ProfileLayout`; MUT-2030 reuses the keys |
| `src/hosted/pages/views/ExpenseDocumentsList.tsx`, `ExpenseDocumentRow.tsx`; `src/hosted/pages/expenses/expenseDocumentRows.ts` (`composeDocumentRows`, `billRow`, `expenseRow`, `needsBucketCurrencies`, `offersToPay`) | Layout C's supplier-document list on Expenses (MUT-2070) | Expenses on a business profile with `business_terms` |
| `src/hosted/pages/views/IncomeDocumentsList.tsx`, `IncomeDocumentRow.tsx`, `incomeDocumentRows.ts` (`incomeRow`, `serverStateOf`, `incomeBucketsShown`); `incomeViews.ts` (`incomeDocumentState`, `incomeViewForDocuments`) | Layout C's document list on Income and the client page (MUT-2030) | Income on a business profile with `business_terms`; the client page's Documents tab |
| `src/hosted/pages/client-books/ClientBooksBalance.tsx` (`ClientBooksBalance`), `clientBooksBalanceRules.ts` (`booksLines`); `src/hosted/data/clientBooksQueries.ts` `useClientBooksBalance` | MUT-2071: the desk band's Receivables, Billed without a tax invoice (when not zero), Payables, Output / Input VAT (not for an exempt dealer), per currency, under `business_terms` | `ClientBookPage` |
| `server/src/summaries/books-balance.ts` (`booksBalance`, `billsAsTaxDocument`, `requestLeftMinor`), `books-balance-load.ts` (`booksBalanceOf`), `vat-load.ts` (`vatSourcesOf`) | MUT-2071: a business profile's balances as the books read them; `vatSourcesOf` is the one VAT period loader the VAT summary and the books band share | `routes/vat-summary.ts` |
| `src/hosted/pages/client-books/InvitesTab.tsx`, `SendInviteDrawer.tsx`, `invitesRules.ts` | The desk's Invites tab (both directions, filters, the row's one action) and Invite a client (MUT-2002, ADR-626); `actionOf`, `sortInvites`, `filterInvites`, `waitingCount`, `sendRefusalOf` | `ClientBooksPage` |
| `src/hosted/pages/home/AccountantRequestCards.tsx`, `AcceptRequestDrawer.tsx`, `acceptRequestRules.ts` | A client's card per connection request on Home and the accept drawer (`?request=`, a shell overlay key); `pickableProfiles`, `pickState`, `preticked` | `HomeTodo`, `AccountDrawers` |
| `src/hosted/data/accountantRequestQueries.ts` | `useAccountantRequestsOn`, `useDeskInvites`, `useSendRequest`, `useCancelRequest`, `useResendRequest`, `useAnswerOwnerInvite`, `useReceivedRequests`, `useAcceptRequest`, `useDeclineRequest` | the tab, the drawers, the card |
| `src/hosted/pages/statements/VatAtRiskLine.tsx`, `useVatLineText.ts`, `src/hosted/data/vatAtRiskRules.ts`, `vatAtRiskQueries.ts` | The VAT line on Needs receipt (MUT-1796); `vatLineOf`, `periodLabel`, `shareTextOf`, `useVatAtRisk`, `useVatAtRiskLater`, `useVatLineText` (shared with the R17 row, `pages/check/useR17Text.ts`) | Needs receipt, Books check R17 |
| `src/hosted/pages/review/ReviewFindings.tsx`, `useReviewFindings.tsx`, `src/hosted/data/reconcileFindings.ts`, `useAccountWord.ts` | Books check findings on a To review item (MUT-2117): `useReviewFindings` (`render(slot)`), `FindingLine`, `FindingsMark`; `linesOf`, `slotOf`, `fixOf`, `accountWordOf` ("Card ··4821"), `useAccountWord` |

`data/taxIdentityRules.ts` `isBusinessProfile(profile)`: a business as the server counts it, a profile typed Business or an owner-less firm Malafat syncs (type null, `business: true`). The Business details gates (`businessDetailsOpen`, `businessAddressOpen`, `taxIdentityApplies`) and the profile page's kind label read it; never test `type === 'BUSINESS'` alone for a business gate.

- **Shared document matcher (MUT-2177, ADR-640)**: `server/src/matching/document-match.ts` (`sameNumber`, `sameParty`, `matchedBy`, `rankMatches`): supplier credits and the paper pickers rank through it. Papers list: `server/src/linked/linked-papers.ts` (`linkedOfBill`, `linkedOfExpense`).
Server (MUT-2088, ADR-641): `server/src/bank-statements/statement-schedule.ts` `statementScheduleOf` (pure expected day and state of one account; constants `DEFAULT_DAY`, `LEARN_FROM_MONTHS`, `LATE_AFTER_DAYS`) and `schedule-load.ts` `loadStatementSchedule` (the one loader for `GET /v1/bank-statements/schedule` and Home `statements`). Reuse them for reminders; never recompute the day elsewhere.

Server (MUT-2163): `server/src/home/sources/customers.ts` (`homeCustomers`, pure `mergeRecentCustomers`, `HOME_CUSTOMERS`) and `received.ts` (`homeReceived`, `HOME_RECEIVED`) feed the Home read's `customers` and `received` sections; `CustomerRepository.listRecent(org, limit)` is the newest ACTIVE customers.
Server (MUT-2088, ADR-640): `server/src/bank-statements/statement-schedule.ts` `statementScheduleOf` (pure expected day and state of one account; constants `DEFAULT_DAY`, `LEARN_FROM_MONTHS`, `LATE_AFTER_DAYS`) and `schedule-load.ts` `loadStatementSchedule` (the one loader for `GET /v1/bank-statements/schedule` and Home `statements`). Reuse them for reminders; never recompute the day elsewhere.
## Profile visibility helpers (MUT-2121, MUT-2122, ADR-638)
| Where | What |
|---|---|
| `server/src/profile-visibility.ts` | `isVisibleProfile`, `visibleOnly(user, items, organizationOf)`, `visibleProfileIds(store, user, ids)` (reads profiles only while Personal is hidden), `visibilityUserOf(store, userId)`, `visibleVerdictProfilesOf(store, user)`. A hidden Personal that is all that is left stays in the set. Every aggregate asks these; nobody tests `personalHidden` by hand. |
| `src/hosted/data/visibleProfiles.ts` | `isVisibleProfile(me, profile)`, `visibleProfiles(me, me.profiles)`: the portal's twin, for every list, pick and cross-profile read except the chip sheet and landing (MUT-2124, MUT-2125). Usage: `visibleProfiles(me, me.profiles).filter(...)`. Test: `data/__tests__/visibleProfiles.test.ts`. |
| `src/hosted/components/IssueFirstActions.tsx`, `src/hosted/data/useIssueFirstLead.ts`, `issueFirst.ts`, `SegmentedControl layout="chips"` | Issue document leads (MUT-2141): the header pair `IssueFirstActions` (+ skeleton), `useIssueFirstLead`, `useIssueStart` (issuingQueries), `useTypeSuggestion`; wrapping type chips are `SegmentedControl layout="chips"`, not a new component |
| `src/hosted/components/LoggingStartsInRows.tsx`, `src/hosted/session/landingProfile.ts` | `LoggingStartsInRows`: Settings › Ways to log's Logging starts in (`RadioCards` over `visibleProfiles`, saves through `api.updateProfilePreferences`, emits `default_profile_chosen`). `resolveLandingProfileId(me, lastUsedId)`, `readLastProfile` / `rememberLastProfile(userId, profileId)` (MUT-2124): the one place the portal decides which profile `/`, `/capture` and `/start/*` open (`AuthGate.landingProfileOf`); never pick `profiles[0]` by hand. Tests: `landingProfile.test.ts`, `LoggingStartsIn.test.tsx`. |
| `src/hosted/pages/views/issued/LinkedDocuments.tsx`, `NextStep.tsx`, `documentFlow.ts`, `useWideRail.ts`; `MoreActionsMenu` `detail`/`dividerAfter` | The document page's server-driven steps (MUT-2142): `LinkedDocuments`, `NextStep`, `stepText`, `stepStart` (Step to `IssueStart`), `useWideRail` |

| Where | What |
|---|---|
| `src/hosted/components/HidePersonalRow.tsx`, `src/hosted/session/personalVisibility.ts` | MUT-2125: `HidePersonalRow` (the Hide Personal `RowSwitch` at the end of Personal's Details pane) and `usePersonalVisibility()` (`canHide`, `hidden`, `hide`, `show` mutations over `api.updateProfilePreferences`; toast with Undo; events `personal_hidden` / `personal_shown`). `canHidePersonal(me, local)` and `firstOwnedBusiness(profiles)` are the pure rules. `ProfileSheet` uses the same hook for its Show Personal row. |
| `src/hosted/components/issuing/DeliveryNoteFields.tsx`, `src/hosted/data/{deliveryNote,documentTypes}.ts`, `pages/invoicing/DocumentTypesSection.tsx`, `pages/views/issued/{DeliveryNoteBlock,DeliveryNoteMonthLine}.tsx` | The delivery note (MUT-2171): `DeliveryNoteFields` (the drawer's body), `quantitiesByUnit` / `quantitySummary` / `unitKind` / `monthOf` / `clockIn`, `offerOf` / `splitByOffer` / `typeOffered` (the server's `offer`, no inference), `useSetDocumentType`, `DocumentTypesSection` (Profile settings › Invoicing), `DeliveryNoteStatusLine`, `DeliveryNoteQuantities`, `DeliveryNoteCancelPanel`, `DeliveryNoteMonthLine`. `DeliveryNoteGlyph` in `DirectionalIcons.tsx`. |
| `src/hosted/components/linked/{LinkedPapers,LinkPane,PaperViewer,LinkToDrawer,PaperTitle}.tsx`, `data/linkedPapers.ts`, `linkedPapersQueries.ts` | Linked papers (MUT-2178): the list with the Link row and drop target, the two-step link pane, the paper viewer with Unlink and Undo, the Link to… drawer; `resolveOutcome` is the one table for the primary's label and what it does (the phone mirrors it). |
## Category groups and templates (MUT-2136, ADR-648)
| Where | What |
|---|---|
| `server/src/expenses/category-groups.ts` | `CATEGORY_GROUP_KEYS`, `CATEGORY_GROUPS` (key, kind general/specific, order, ar/en/he name, header icon), `resolveGroupAndIcon(category, lang)`: stored `groupKey`, else the preset entry's, else Other |
| `server/src/expenses/templates.ts` | `TEMPLATES` (general, wholesale, services, farm_livestock), `templateEntries`, `OFFERABLE_KEYS`, pure `offersFor(categories, expenseCounts)` → add / restore / off per template |
| `server/src/expenses/presets.ts` | `WHOLESALE_ENTRIES`, `SERVICES_ENTRIES`, `FARM_ENTRIES` (offered, never seeded), `presetEntry`, `presetInput` |
| `ExpenseCategoryRepository.applyChanges` | one transaction for an offer or the review: add (skip twins, restore archived), archive, restore, stamp `categoriesReviewedAt` |

## Home Add lane (MUT-2090)
`src/hosted/pages/home/add/`: `AddLane` (three cards under an sr-only "Add" heading), `ReceiptsAction`, `IncomeAction`, `StatementsAction` (the statements card and its `StatementRow`s), `StatementDay` (Automatic + 1-28 grid, `aria-pressed`, arrows). `src/hosted/components/paymentAccounts/AccountName.tsx` (`<AccountName>`: "Isracard •••• 4821", the name in a `<bdi>`, the digits an LTR run that never shrinks) with `accountNaming.ts` (`useKindWord`, `accountText`). Pure rules in `src/hosted/data/statementRows.ts`; data in `statementScheduleQueries.ts` (`useStatementSchedule`, `useSetStatementDay`). Tests: `StatementsLane.test.tsx`, `statementRows.test.ts`.


## RemindDrawer, RemindButton, RemindedMark, CustomerReminders, LateToPayCard (MUT-2212)
- `src/hosted/components/reminders/`: the one Remind drawer (every entry point), the text button that opens it, the «ذُكّر قبل ٣ أيام» mark, the customer page's late block with collapsed history; `pages/home/LateToPayCard.tsx` is Home's weekly card. Rules and message deck in `data/reminderRules.ts`; Owed grouping in `data/owedGroups.ts`. Reuse these for any reminder entry; never compose a reminder message elsewhere.
## QuoteLinkPage, QuoteAcceptBlock (MUT-2214)
- `src/hosted/pages/quote-link/`: the public `/q` page and its own three-language deck (the quote's language, as the statement page). `pages/views/issued/QuoteAcceptBlock.tsx`: the owner's Share link, Mark as accepted, Accepted chip and Undo on a quote's page. Helpers in `data/quoteAccept.ts`.
## LineDescription, PriceListPage, PriceItemDrawer (MUT-2217)
- `components/issuing/LineDescription.tsx`: a line's description as a combobox over the price list, with Add to price list. `pages/price-list/`: the Price list page and its item drawer. Rules in `data/priceList.ts`, queries in `data/savedItemQueries.ts`.
## RepeatBlock, RepeatDrawer, RepeatSummary, RepeatDueRow (MUT-2219)
- `src/hosted/components/repeat/`: the document page's Repeat block and its schedule rail, the set/edit drawer, the one-line summary, and a repeat date's To issue row. Rules in `data/repeatRules.ts`, queries in `data/repeatQueries.ts`.
## VendorPage, PaymentAccountsSection, ClientMatters, MatterDrawer (MUT-2251, MUT-2252, MUT-2253)
- Entity homes. `pages/expenses/VendorPage.tsx`: a supplier's page (Ledger, Documents, Details). `components/paymentAccounts/PaymentAccountsSection.tsx`: the Payment accounts settings section and one account's page (reuses `AccountPane` from `PaymentAccountLine.tsx`). `pages/views/ClientMatters.tsx`: the client's Matters tab and its read-only matter drawer. Pure parts in `data/entityHomes.ts`; `useEntityExpenses` in `data/expenseQueries.ts`.

## Review desk service (server, MUT-2257)
`server/src/reviews/`: `rules.ts` (pure rules returning a plan or a refusal), `service.ts` (createReview, addVersion, sendDraft, decideAsReviewer, recordMeetingAnswer, withdrawDecision, closeReview, addNote, markSeen, setReviewerRole, putReviewerProfile), `personal-data.ts` (`personalDataIn`, `findPersonalData`: e-mail, phone, Israeli ID, IBAN, card; reusable for any text that must carry no customer data), `hash.ts` (`contentHash`), `status.ts` (`statusOf`). Store: `reviewDesk.transact(itemId, rule)` runs a pure rule under the item's row lock.
## Customer step (MUT-1956, ADR-705)
- No new component: the step is `IssueDocumentDrawer`'s client field (Skip, folded «Private sale», Add the client to the income row). Rules and analytics values in `src/hosted/data/customerStep.ts` (`customerSkipAllowed`, `customerStepDocType`, `buyerStepOf`). `ClientPicker` gains `onTyped(hasText)` (analytics only, never the text). `api.linkPaymentClient` writes the chosen client to a no-client Received.
## WithholdingField, WithholdingCard (MUT-1322)
- `src/hosted/components/WithholdingField.tsx`: Withholding tax on a payment (None, 5%, 10%, Other %) with the Collected line; rules in `components/withholding.ts`. `pages/views/WithholdingCard.tsx`: Reports' withholding per client (`data/withholdingQueries.ts`).
- MUT-2763: `components/ShortfallQuestion.tsx` (withheld or still owed, nothing preselected), `components/WithholdingPane.tsx` (set it on a recorded payment, from `RedateDrawer`), `pages/statements/ShortInvoice.tsx` (the same question on a statement row). `SegmentedControl` takes `value: null` for a choice not made yet.


- **AgentExpenses** (`src/hosted/pages/review/AgentExpenses.tsx`, MUT-2236, ADR-708): To review's «Expenses from {app}» group: title · count with Confirm all, bare rows (name opens the expense drawer, date · category, amount) with Confirm and Delete (InPlaceConfirm row). Page-specific; reuse only for another before-the-books group with its own actions.

## SignupMarketingStep (MUT-2378)
`src/hosted/pages/auth/SignupMarketingStep.tsx` + `marketingAsk.ts`. The sign-up's one marketing ask: `{ email, onDone }`; CSS `.hp-signup-ask*`.

## ClientMarketingRow (MUT-2337)
`src/hosted/pages/client-books/ClientMarketingRow.tsx`. The "Client agreed to marketing emails" label and `Switch` (`.hp-desk-marketing`), used by `AddCustomerDrawer` and the unclaimed client's `CustomerDrawer`.

## Collections (MUT-2324)
- `src/hosted/components/collections/`: `ChaseCard` (one customer, one currency), `ChaseDrawer` (card and its panes in one drawer), `ChasePanes`, `PaneFooter` (a pane's buttons in the drawer footer), `CollectionTrack` (mini and full), `CollectionsNeeds` (Home item), `CollectionRowActions` (To collect rows), `CustomerCollectionsSection`, `useStartSteps`. Rules in `data/collectionRules.ts`, hooks in `data/collectionQueries.ts`.
- `RemindPane` (in `reminders/RemindDrawer.tsx`): the Remind drawer's content, framed by the drawer or by a pane.

## Show without document (MUT-2387, portal)
- `useShowUndocumented(page, profileId, offered)` (`src/hosted/data/showUndocumented.ts`): the remembered switch and its event.
- `ShowUndocumentedSwitch` (`components/documentFirst/`): the labelled switch beside a list's own control, inside `.hp-undoc-bar`.
- `EntryDocumentAction` (`components/documentFirst/`): Issue document or Attach invoice for an undocumented Owed or Received, passed to `RedateDrawer` as `documentAction`.

## Undocumented amounts (MUT-2386, server)
- `income/undocumented-amounts.ts` `undocumentedAmounts` (pure) and `income/undocumented-load.ts` `undocumentedAmountsOf`: the money no document covers, each amount once.
- `routes/issued-list-items.ts` `issuedListItems` / `documentsWithState`: the one serialization of an issued-document list row; use it for any route that returns document rows.

## Collections follow-up (MUT-2389)
- `idempotentWhenKeyed(store, operation)` (`server/src/idempotency.ts`): `idempotent` for a route whose clients may send no key.
- `captureRowExit` (`src/lib/motion/rowExit.ts`) takes a list row as well as a table row. Read the container ref inside the effect's cleanup, not on mount.

## Portal Projects (MUT-1457, ADR-475)
- `data/projects.ts` (`pickerRows`, `figureRows`, `checkProject`, `undoPlan`, `customerProjectRows`): the pure rules; `data/projectQueries.ts` (`useProjectList`, `useProject`, `useProjectFigures`, `useSaveProject`, `useProjectLifecycle`, `useAddProjectEntries`, `useRemoveProjectEntries`, `useDrawerEntrySaved`): the hooks.
- `ProjectDrawer` (new or edit), `AddEntriesDrawer` (several entries onto a project, Undo), `useProjectActions` (archive, bring back, delete with Undo), `ProjectPicker` (v2 mode: the Project field), `ClientProjects` (a customer's Projects tab), `GroupsGone` (old Groups addresses).
- `i18n/ProjectsTerms.tsx`: an I18nOverlay like BusinessTerms; `projects/{en,ar,he}.json` hold the matter→project words, active only with `projects_v2`. Add a matter string there, never rename it in the base dictionary (the switch-off state reads it).
## Review notices (server, MUT-2259)
`server/src/reviews/notify.ts`: `planNotice` (pure: window, Saturday, once a day, fresh vs reminder) and `runReviewNotices` (per reviewer, template `review-open`, idempotent per day). Reuse the plan shape for any once-a-morning digest.

## Review desk scripts (MUT-2272)
`scripts/reviews/lib.mjs`: `parseBatch` (markdown batch → items), `mergeApproved` (append-only help review entries from approvals), `slugOf`, `formatAnswers`, `api` (admin token client). `src/content/help/reviewRules.ts` `bylineOf` and `REVIEW_DECISION_CUTOFF`.

## Reviews, reviewer (portal, MUT-2270)
`src/hosted/reviews/`: `reviewsApi.ts` (typed client for `/v1/reviews` and the operator routes), `useReviews.ts` (queries, `useIsReviewer`, `reviewerOf`), `reviewRules.ts` (grouping, next item, drafts on the device, byline preview, status labels). `src/hosted/pages/client-books/reviews/`: `ReviewsPage` (layout B on the `.hp-settings` grid), `ReviewItemPane` (`NameStep` reusable for the name and title).

## Reviews, operator (portal, MUT-2271)
`src/hosted/pages/operator/OperatorReviewsPage.tsx` and `OperatorReviewDrawers.tsx` (item drawer with panes, New review); `src/hosted/reviews/useOperatorReviews.ts`.

## Budget (portal, MUT-1513)
`src/hosted/pages/budget/`: `BudgetPage` (also drawn inside a client's books), `BudgetMonthView`, `BudgetBuilderDrawer`, `BudgetLineDrawer`, `BudgetApprove`, `BudgetAmount` (an amount with its currency), `budgetRules.ts` (pure page rules), `useBudgetNames.ts` (a line's name from its category, customer or project). `src/hosted/data/budgetQueries.ts` holds every read and write. `src/hosted/components/FiscalYearRow.tsx` is the financial-year row of Profile › Details. Server: `server/src/budgets/` (`months`, `amounts`, `vs-actual`, `suggest` are pure) and `server/src/expenses/seed.ts` `seedCategoriesIfEmpty`.

## StatementsPlacePage, StatementDrop, StatementRows, ConversionsPlacePage, useHeldDelete (MUT-2550)
`src/hosted/pages/statements/` and `pages/conversions/`. The two places behind `portal_nav`. `StatementDrop` is the drop zone both Statements pages use; `StatementRows({ readId })` a confirmed statement's rows with their records; `useHeldDelete(profileId)` delete with Undo as a held write.

## Business page and top-bar Conversation (MUT-2617)
- `src/hosted/pages/business/cardStates.ts` `cardStates`: the line under each Business card (need / gap / plain), pure; `FROM_SUMMARY` names the cards that wait.
- `src/hosted/conversations/useConversationDoor.ts`: the one way into a profile's conversations (one thread, start, or the list), used by the Accountant section's row and `ConversationButton`.
- `src/hosted/session/useLeftProfile.ts`: where the portal goes after Leave.

## Money in on You (portal, MUT-2622)
- `pages/income/MoneyInPage` (You's `/owed` with `money_in`), `components/moneyIn/`: `MoneyQuestions` (also on Waiting for you and You's Home), `MoneyInDrawer`, `RegularItemDrawer`, `MoneyKindSection` (entry drawer), `KindChips`. Data: `data/moneyIn.ts`, `data/moneyInQueries.ts` (`useReceivedFeed`: received money from `/v1/profile-entries`, newest first, MUT-2782).

## Payroll hours (MUT-2576)
- `pages/employees/hoursRules.ts`: the month of hours as pure rules (columns, formats, sick days, the calendar, shift times as sent).
- `EmployeeHours` (drawer part), `HoursFigure` / `FigureValue` (a figure with "Not known" and "was"), `useFigureLabel`.
- `PayslipUploadButton` (`PayslipUpload.tsx`): choose and file one month's payslip; used by the Payroll row and the Hours part.

## Held contacts (MUT-2791, ADR-813)

| Component | What it does |
|---|---|
| `server/src/issuing/held-contacts.ts` | The contacts before the invoicing details exist: `patchContacts`, `firstContacts` (both stores) |
| `src/hosted/pages/invoicing/useHeldContacts.ts` | An invoicing details form starts from the held contacts, once, on the form and the letterhead |

## Allocation numbers and the copy choice (MUT-2799, MUT-2800)
- `data/useDownloadFlow`: what stands between Download or Send and the thing itself (the choice, then the documents without a number). `CopyChoiceMenu` draws the choice; `allocation/AllocationNoticeDrawer`, `allocation/AllocationDrawer` and `allocation/AllocationNumberForm` draw the rest. Used by Income, the documents table and the document page.
## MUT-2809: bank details in the invoicing setup
- `pages/invoicing/BankDetailsSwitch`: the switch and the bank accounts under it.
- `components/TransferAccountForm` (`AccountForm`, `prefillOf`): add, mark as printed or edit the printed account. Replaces `TransferGroup`.


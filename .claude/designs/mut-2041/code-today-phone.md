# MUT-2041: the phone code today (mutaba3a-flutter, origin/mac-main 68f69de1; lib/ identical to local main)

## Shell
- No tab shell. Router `initialLocation` is `/splash` (`lib/presentation/routes/app_router.dart`). Capture (`/capture`) is the whole app; the bar is a floating glass `CaptureNavBar` built inside `CaptureScreen` (`screens/capture/capture_screen.dart`) and again on the feed sheet (`capture/bar/feed_sheet.dart`, `onSheet: true`). Income, Expenses, Messages, Clients are routes pushed over Capture; Back returns to Capture.
- `screens/capture/home/capture_bar_items.dart`: `enum BarItem {clientBooks, income, expenses, keypad, messages, more}`, `barItemsFor(kind, isSubmitter, receivedAllowed, accountant)`, `barItemsInMore()`, `barWeightsFor()`, `barProfileOf()`. `domain/services/profile_kind.dart`: `ProfileKind {personal, business, firm}`, `kindOf`.
- Bar today: personal/signed-out and business/firm: Income · Expenses · keypad · Messages · More; submitter: Expenses · keypad · Messages · More; accountant: Clients · Expenses · keypad · Messages · More.
- `capture_nav_bar.dart`: `captureBarProvider`, 62pt, labels drop under 360pt / large text, slides away while typing, grabber/swipe-up feed sheet, badges (`messagesBadgeProvider`, `receiptsToReviewTotalProvider`, `moreDotProvider`).
- Profile chip `widgets/profile_chip.dart` (`ProfileScope.capture()` vs page scope; `page_profile_providers.dart`).
- iPad: `capture_layout.dart` `HomeLayout {phone, row, column}`; `capture_home_split.dart` puts Capture in a 430×640 box beside `RecentScreen(presentation: card)`. Specs `docs/spikes/mut-966-owner-ipad/`.

## Capture / keypad
- `CaptureController.save({hold})` in `providers/capture_providers.dart` → Drift outbox → `outboxUploaderProvider`. Save opens a confirm sheet (MUT-629); save moment MUT-627.
- Ways to log: `screens/account/account_ways_screen.dart` (`/capture/account/ways`): default capture profile radios, Shortcuts, Receipts by email. Default profile stored per user on device (`defaultCaptureProfileStoreProvider`, `domain/services/default_capture_profile.dart`). A "Home page: Home / Keypad" preference goes beside it, same storage pattern.

## Add sheet (MUT-1987, flag `section_tools`)
- `screens/shell/section_add.dart` (`AddSection {expenses, income}`, `SectionAddTile {scan, choosePhoto, chequeOut, statement, issueDocument, invoice, chequeIn, allocationCheck}`, `sectionAddTiles()`), `section_add_sheet.dart` (`showSectionAddSheet`, `runSectionAddTile`, `SectionAddTileLook`), `widgets/section_add_row.dart`.
- More Add block: `shell/quick_entries.dart` (`QuickEntry`, `quickEntriesFor`), `quick_entry_registry.dart` (`runQuickEntry`), `quick_entry_launchers.dart`.

## More
- `shell/special_sheet.dart` (`showSpecialSheet`): Add block → `OpenBlock` (`shell/open_queues.dart`, `openQueuesProvider`: Books check, Needs receipt, To clear, Bills, each when >0) → rows `specialItemsFor` (`SpecialItem {income, customers, reports, exchange, groups}`).

## Quick actions and widgets
- `domain/services/quick_actions_sync.dart` (`capture.expense`, `capture.income`, `preset.<id>`), handler `providers/home_surfaces_providers.dart` `QuickActionsSync.initialize`, wired in `lib/app.dart`. One-tap presets (MUT-398/399).
- iOS `ios/CaptureWidgets/` (Home, Lock, Control, FX) open `mutaba3a://capture?type=expense&source=widget&via=…`; Android `android/.../widgets/`.

## Flags
- Server features in `/v1/me` `user.features`; `domain/models/auth.dart` holds `xxxFeature` constants + `hasX` getters; a provider wraps each. `business_home` follows: `businessHomeFeature`, `hasBusinessHome`, `businessHomeProvider` (flag ∧ kind ∈ {business, firm} ∧ not submitter ∧ not accountant bar ∧ preference ≠ keypad).

## Data sources (lib/data/repositories, providers)
Documents (`invoicing_repository`, `documents_list_providers`, `documents_due_providers` → `toIssueProvider`), Needs receipt / To review (`bills_providers`, `receipts_providers`), owed overdue (`owed_reader.dart`, `reminder_providers`), Books check (`books_check_providers`), cheques (`cheque_providers`), VAT (`vat_period_providers`, `reminders_repository`), accountant (`conversation_providers`, `messages_providers`, `accountant_request_providers`), invite (`accountant_invites_repository`, `profile_sharing_repository`), business details (`invoicing_providers.taxDetailsRequiredProvider`).

## Analytics
`trackPhoneEvent(ref.read, PhoneEvent.x, props)`; `PhoneEvent` in `domain/services/analytics/analytics_contract.dart`, parity test against `test/fixtures/analytics/events.json`, a byte copy of mini-crm `docs/analytics/events.json` (contract 2.171.0). New events land in mini-crm first.

## i18n, QA, icons
- ARB `lib/presentation/l10n/app_{en,ar,he}.arb`.
- QA `qa/qa.config.mjs` (`mutaba3a-mobile`), `qa/features/ios/{shell,capture,quick-actions,widgets,income}.yaml`; `shell.bar` asserts the current order and must be rewritten.
- Icons exist: `MHomeIcon`, `MBellIcon`, `MScanIcon`, `MChequeIcon`, `MKeypadIcon`, `MMessagesIcon`, `MSpecialIcon`, `MAddIcon`, `MBooksCheckIcon`, `MFileIcon`, `MReceiptIcon`, `MTaxInvoiceIcon`, `MInboxIcon`. No dedicated "documents" icon (use `MFileIcon`/`MTaxInvoiceIcon` if it fits the slot, else order one).

## Earlier decisions this epic overrides for business/firm only
MUT-263 (keypad with doors, 2026-10-18), MUT-122 (no tab bar / no dashboard), fx-rates home rethink (capture-first). Basel's 2026-12-15 intake + ADR-601 replace them for business and firm profiles; personal keeps them.

# Code survey: phone (2026-12-17, read-only)

Read at HEAD 6caf62f3 (main, level with origin/mac-main). Nothing was run. Paths are relative to /Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/lib/ unless noted. P = presentation, S = P/screens.

## 1. Business Home
**Files:**
- S/home/home_screen.dart, and S/home/sections/{needs_you,quick_actions,documents,accountant}_section.dart
- home_card_tile, home_card_look, home_actions, home_section_parts and show_all_sheet, in the same sections folder
- S/home/bell_button.dart

**Order on phone** (home_screen.dart:417): header (avatar, title, bell, profile chip), offline chip, Needs you, Quick actions, Documents, Accountant, with the floating bar over it. iPad uses two columns (`_HomeColumns`).

**Data:**
- `GET /v1/profiles/{id}/home` -> data/repositories/home_repository.dart:35 -> `HomePayload` (domain/models/home_payload.dart) -> `homeControllerProvider(profileId)` (P/providers/home_providers.dart:177).
- It shows the cache first (encrypted secure storage), then the server. It re-reads on resume, on return to Home, on pull and after actions.
- **By design the payload carries no amounts** (home_payload.dart:3). "Home never shows a money total" (MUT-968, S/recent/recent_feed.dart, comment above `RecentSummaryCard`, ~:428). A totals block on Home would reverse that decision.

**Flag:** `/v1/me` features `business_home` (domain/models/auth.dart:356), AND "Opens on" = Home, AND business/firm profile, AND not a submitter, AND not the accountant bar (P/providers/business_home_providers.dart:65; S/capture/home/capture_bar_items.dart, `opensOnHome`).

**Needs-you kinds** (home_payload.dart:6-19):
- vat_period_due, accountant_request, business_details_missing, to_issue, overdue_owed, needs_receipt, cheque_to_clear, cheque_received_to_clear, bill_due, books_check
- nudges, shown only when there are no real cards: nudge_business_details, nudge_first_document, nudge_first_receipt
- Unknown types are dropped silently (`tryFromJson`), so older builds would ignore a new kind.
- There is no statement kind and no to-review kind.

Limits are 4 cards on phone and 6 on iPad, then a Show all sheet (home_screen.dart:392).

**Probable bug:** the VAT card renders, but its icon is `SizedBox.shrink()` ("Never drawn", home_card_look.dart:52-53). `renders()` returns true for every type, and `MVatPeriodIcon` exists but is used nowhere.

**Quick actions:** issueDocument, expense (scan), chequeIn, chequeOut (quick_actions_section.dart:34), drawn by `QuickEntryBlock`. They are local, so they show before the payload.

**States:**

| State | What shows |
|---|---|
| Loading | `HomeSkeleton` |
| Failed, no cache | `HomeSectionErrorRow` with retry, per section |
| Offline with cache | `HomeOfflineChip`; server actions dimmed |
| Needs you empty | one quiet "all clear" line |
| Documents empty | section hidden |
| Accountant null (staff) | section hidden |
| Accountant not connected | invite row |

## 2. Statement due / next-due / late per payment account: NO
No such field, model or copy exists. `PaymentAccount` (domain/models/payment_account.dart:22) has no closing day, last statement or due date. `StatementListItem` (domain/models/bank_statement.dart:643) has only id, status, pages, kind, accountTail, rows and expiresAt. My searches for nextDue, lastStatement, missingMonth and closing/statement/billing day found nothing relevant.

What the phone does show for statements:
- "Statement" tile in the Add sheet / More (S/shell/section_add.dart:56; label S/shell/quick_entry_block.dart:274). Without section_tools, an "Add statement" icon on Expenses (S/receipts/receipts_tab.dart:998).
- **The Record sheet has no statement tile** (S/record/record_entries.dart:38: scan, issue, cheques only).
- Recent feed strip "Statement · N rows to review" (recent_feed.dart:469).
- A Statement item in To review (S/review/to_review_screen.dart:186).
- The single statement screen: "Deleted on {date}" is file expiry, not a due date (S/statements/statement_screen.dart:668). It also links the statement to an account (statement_account_line.dart).
- No screen lists statements; `statementListProvider` only feeds the gate and the counts.
- The accounts sheet shows name, last 4 and "default" only (P/widgets/payment_accounts_sheet.dart:298).

## 3. Bare "To review" / «للمراجعة» / «לבדיקה» outside the To review screen
Texts are identical unless noted. **None of these says what it is.**

| Place | ARB key | Real meaning |
|---|---|---|
| S/capture/home/review_button.dart:41, Capture top bar (+ count badge) | reviewTitle (a11yReviewButton for VoiceOver) | mixed inbox |
| S/receipts/expenses_places_block.dart:157, row on Expenses (receipt icon, count) | expensesViewToReview | receipts |
| S/receipts/receipts_tab.dart:987, page title | expensesViewToReview | receipts |
| S/receipts/receipt_row.dart:121, :400, chip/status | receiptsStatusToReview | this receipt |
| S/invoices/invoices_screen.dart:429-430, segment | invoiceInboxSegmentToReviewBare / invoiceInboxSegmentToReview (+ " · {count}") | income invoices |
| S/invoices/invoice_copies_screen.dart:299, chip | invoiceCopiesOutcomeToReview | invoice copy |
| S/receipts/email/receipt_email_sheet.dart:637, outcome | emailInOutcomeToReview | emailed receipt |

- **Sentences naming it:** receipt_email_strip.dart:135, :172; receipt_viewer_screen.dart:568, :631 ("Back to To review" / «إرجاعه للمراجعة» / «החזרה לבדיקה»).
- **Hebrew-only collision:** `receiptReviewCheck` is "Check" / «تحقّق» but also «לבדיקה» in Hebrew, as a field mark (review_rows.dart:90; statement_screen.dart:974, :1074).
- **Already specific:** invoiceInboxStrip ("Invoices to review · N" / «فواتير للمراجعة» / «חשבוניות לבדיקה»), statementStripToReview, and a11yReceiptsButton (VoiceOver only; visually the Expenses bar item has just a number badge, capture_nav_bar.dart:280-290).
- **Unused in code:** `receiptsToReviewCount`.

## 4. Privacy, motion, haptics
- **Hide/reveal amounts:** none; no setting and no blur/reveal widget for figures. Eye icons (`MVisibilityIcon` / `MVisibilityOffIcon`) are used for passwords and PINs.
- **App-switcher protection exists:** an iOS native blur on scene deactivate (ios/Runner/AppDelegate.swift:38-80) and Android FLAG_SECURE always on (MainActivity.kt, `onCreate`). App Lock is separate.
- **Local-setting pattern to copy:** `HomePagePreferenceStore`, per user and device in secure storage (domain/services/home_page_preference.dart:19).
- **Blur uses:** P/widgets/translucent_surface.dart:42, row_lift.dart:191, S/capture/bar/saved_chip.dart:463.
- **Reusable animation:** `Unfold`, `MotionAwareSize`, `Expandable` (grouped_list.dart:64), `AnimatedSwitcher`.
- **Haptics:** no helper; direct `HapticFeedback.*` calls throughout.
- **Reduced motion:** no shared helper; the convention is `MediaQuery.disableAnimationsOf(context)` plus `MMotion.reduceMotionFade`. Reduce Transparency: core/reduce_transparency.dart.

## 5. Month figures
- **Expenses:** `GET /v1/summaries/expenses` (no dates sent; the server picks the month in the org timezone) -> `MonthSummaryRepository` -> `monthSummaryControllerProvider(profileId)` (P/providers/month_summary_providers.dart:171; 5-minute freshness, cached). Rendered by `RecentSummaryCard` (S/recent/summary_card.dart), **only on the Recent page**. The Expenses tab embeds the feed as `.list`, so it has no month total.
- **Income:** **no month total exists.** The Income page says "No totals" on purpose (ADR-004, S/recent/income_pane.dart:80).
- **Nearest income sources:**
  - `/summaries/period` `received`, used only for accountant client books (data/repositories/client_books_repository.dart:93)
  - `/summaries/verdict`, received/spent/net per profile and currency, used by Reports (verdict_repository.dart:34)
- **Multi-currency:** `recentSpendProvider` (recent_feed_providers.dart:754) gives one ≈ figure in the base currency, exact when there is only one currency. With no rate it lists exact amounts joined by " · ". Tapping expands to per-currency. Formatter: `Currency.formatAmount` (domain/models/currency.dart:101), wrapped in `ltr()`.
- **Staff rule:** there is no "can see income" helper.
  - `HostedProfile.isSubmitter` (firm SUBMITTER) removes Income from the bar and blocks Home.
  - Otherwise Income shows when `incomeRules.received` is true.
  - Generic `canRead(domain)` / `canWrite(domain)` read `/me` access, but **an unlisted domain defaults to read-write**. I found no `canRead('income')` call.

## 6. Tokens (P/theme/mutaba3a_theme.dart)
Light / dark:

| Token | Light | Dark |
|---|---|---|
| canvas (bg) | FCF6ED | 221B2D |
| surface | FFFCF7 | 2E273C |
| line | E6E2ED | 4B435A |
| fieldBg | F4F2FB | 3B334C |
| ink | 392F4B | F4EEE4 |
| ink2 (muted) | 564E68 | BAB3C8 |
| ink3 (MInk) | 746C86 | 9A92A8 |
| primary (accent) | 795DBA | BCA9F7 |
| primaryHover (accent for text/buttons in light) | 5E439E | C8B7FF |
| onPrimary | FDF8F0 | 2B1F3F |
| focus | 866EC5 | B39EF2 |
| lavender (selected) | E0D7FF | 453A64 |
| lavenderInk | 4D387E | DBCEFF |
| mint / mintInk / mintStrong | BAEBD4 / 00513E / 51B48D | 134E39 / A5E9CA / 62C49D |
| rose / roseInk / roseStrong (danger) | FFCED5 / 742B35 / D16B7A | 62313A / FFC2CB / E58491 |
| peach / peachInk / peachStrong | FED4B9 / 723300 / E89960 | 5F371B / FFCAA5 / EEA471 |
| butter / butterInk (attention/warning) | F6E8B3 / 67450A | 57451E / F0DE99 |

Role rule (DESIGN.md): peach = Malafat, mint = Business or money received. Use butter for warnings and rose for errors.

**Fonts:** ThmanyahSans (body), ThmanyahSerifDisplay (headings), IBMPlexMono (figures). Hebrew: IBMPlexSansHebrew and FrankRuhlLibre.

**Type (size/weight):** display 56/700, title 32/700, headline 20/500, body 16/400 (line height 1.6), figure 40/500 mono tabular (summary card uses 24), label 13 mono, caption 13.

**Radii:** sm 12, md 14, lg 18, card 24, hero 28.

**Spacing:** no tokens (known gap, MUT-165); literals 8/16/24. Home card: radius md, min height 56, gap 8, side margin 16.

**Motion:** press 120 ms (scale .96), toggle 350, nav 420, settle 350, reduce-motion fade 200; spring curve (.32,.72,0,1).

**Icons:** not an enum; one widget class each, `M<Name>Icon`, in P/theme/icons/generated:
account, accountant, add, allocation_check, attach, back, backspace, badge, bell, bill, books_check, bug, calendar, check, cheque, chevron, choice_business, client_books, client, close, collapse, convert, copy, credit_note, delete, download, edit, email, email_in, employees, error, expand, expense, external_link, file, filter, forward, grid, guide, help_ar, help, home, inbox, income, info, insights, keypad, language, link, lock, logout, matter, messages, missing, missing_rtl, move, needs_review, office_wrote, office_wrote_rtl, offline, overflow, password, pending, people, person, pin, print, priority, privacy, receipt, refresh, scan, schedule, search, settings, share, signature, signature_rtl, sort_down, sort_up, special, statement, streak, success, swap_horizontal, swap_vertical, tag, tax_invoice, terms, theme_dark, theme_light, theme_system, tip, trip, trophy, undo, unfold, update, upload, vat_period, visibility, visibility_off.

There is no card/credit-card or bank icon.

## 7. Lifecycle
- **Best hook for "hide on leave":** app.dart:425. On `hidden` or `paused` it locks App Lock and closes the save moment. `inactive` is ignored on purpose (notification shade, calls).
- Home already observes lifecycle, but only refreshes on resume (home_screen.dart:152).
- **Other observers:** invoices_screen.dart:94 (`AppLifecycleListener`), two_factor_screen:98, reports_screen:66, billing_screen:222, issue_document_screen:302, streak_badge:36, milestone_celebration:41, recheck_on_resume:20, reminders_settings_screen:52, firm_invoicing_screen:47, desk_customers:86, daily_checkin_settings:34.

# MUT-1530 plan: phone and iPad navigation per profile kind

epic-ops planner (plan-mut-1530), 2026-12-09. This round covers MUT-1531, MUT-1532, MUT-1533 and
MUT-1536, plus two tickets split out or added by the planner (MUT-1537 events, MUT-1538 Last
saved). MUT-1535 (rename to "More") is planned already. MUT-1534 (audit)
is not in this round. Research: `research.md`. UX: `ux.md`. Wireframes: `wireframes.html`.

Repos: `mutaba3a-flutter` (all UI) and `mini-crm` (`docs/analytics/events.json` only).
No API or schema change. No portal change.

## 1. Basel's decisions (2026-12-09), fixed

1. The bar follows Capture's profile. Personal (and signed out) is record-only: no Customers, no
   issuing, no official income. Business and firm keep Income · Expenses · [keypad] · Customers · More.
2. There is no single global profile. Capture's profile is the recording profile. Each browsing page
   (Income, Expenses, Customers, the entries sheet) has its own switcher built from one shared pill,
   and starts on Capture's profile when opened from the bar. Reports, Unsorted, reminders and the
   accountant desk stay cross-profile.
3. The top-bar 3-dots menu goes. Issue document is Income's primary action (business only). Issued
   documents is Income's Documents chip. Invoice inbox goes to Income. Bills goes to Expenses. From
   email goes to Account › Ways to log.
4. "Special features" is renamed "More" (MUT-1535).
5. Icons come from `assets/icons/source` only; a slot with no fitting icon is left out and marked
   "needs <name> icon".

**Open, in the pick item:** (a) alternative A/B/C; (b) a page resets to Capture's profile on open
(R, recommended) or remembers its last pick (M); (c) the Expenses badge counts all profiles (All,
recommended, keeps D3 of 2026-11-20) or only the bar's profile (Shown).

## 2. Code facts (read from mac-main 188f5707)

- `CaptureNavBar` (`screens/capture/home/capture_nav_bar.dart`) builds five fixed `_BarItem`s and
  never reads the profile. Its ✦ already passes Capture's target to `showSpecialSheet`.
- Three "current profile" ideas: Capture's `captureControllerProvider.target.profileId`;
  `activeProfileIdProvider` (`providers/active_profile_providers.dart`: picked, then the stored
  default) used by Recent and **by `InvoicingMenuButton`** (so the 3-dots menu follows Recent's
  profile, not Capture's); `receiptsProfileIdProvider` (`providers/receipts_providers.dart:144`).
- `receiptsToReviewTotalProvider` sums To review across every profile (D3).
- Personal is defined three ways: `HostedProfile.isPersonalBooks` (the right one: built-in personal,
  or owned and typed Personal), `clientsSegmentShown` (`type != personal`) and `profileRoleOf`. The
  plan settles on `isPersonalBooks`; signed out counts as personal.
- Personal income: `profile.incomeRules.received` decides whether income can be captured. Owed and
  issuing are never on personal books.
- Invoice inbox (`InvoicesScreen`, MUT-510): copies of invoices the business itself issued in its
  POS/ERP, which become income on approval. `receivesInvoices` = owned, Business, not a firm, not
  Malafat-managed. **It belongs in Income.** `InvoicesOpenedFrom {strip, menu, share}` exists, but no
  `invoice_inbox_opened` event is sent or listed in events.json (PostHog has none).
- Ways to log (`account_ways_screen.dart`) already lists `ReceiptEmailTile`. The menu row is a
  second door, and today's busiest one (`receipt_email_sheet_opened from=menu`: 6 of 13).
- Bills: `profile.canSeeBills` (business with `access.bills` read or read-write, never personal).
- iPad: `ListDetailSplit` splits at 700 pt (`LayoutBreakpoints.tablet`); sheets ~540 pt.

## 3. Build order

```
MUT-1537 events.json (mini-crm)  ─┐
MUT-1535 rename to More            ─┼─> MUT-1531 personal bar
                                    └─> MUT-1532 shared pill + page profiles
                                          └─> MUT-1536 Income / Expenses / Customers pages
                                                ├─> MUT-1538 Last saved strip + entries sheet
                                                └─> MUT-1533 remove 3-dots, rehome items
```
MUT-1531 and MUT-1532 can be built in parallel once MUT-1535 is merged (both touch
`capture_nav_bar.dart`; 1531 rebases on 1535). None of this builds before Basel's pick.

## 4. Per-ticket plans

### MUT-1537: events.json for the navigation round (mini-crm)
- **Build:** sonnet. **Size:** S. **Repo:** mini-crm, `docs/analytics/events.json` plus its
  schema check (`npm run analytics:check` or what the repo's events test runs).
- Add a `profile_kind` property (enum personal | business | firm | signed_out) to `nav_bar_opened`.
  It is additive; `destination` keeps its values.
- New: `page_profile_switched {page: income|expenses|customers|entries, profile_kind}` is sent when
  a page's pill changes profile. It is not sent on the automatic start.
- New: `entries_sheet_opened {from: strip_tap|strip_drag|deep_link}`.
- New: `business_profile_prompt_action {action: switch|create}` (Customers on personal via a deep link).
- New: `invoice_inbox_opened {from: strip|chip|share}`. The `menu` value is gone with the 3-dots menu.
- `receipt_email_sheet_opened.from`: keep `menu` for history, mark it retired in its description,
  and add `ways` if Ways to log's tile does not already send `settings` (the builder checks
  `ReceiptEmailTile`).
- New: `issue_document_started {from: income_page}`, unless an issuing start event already exists
  (grep `issue` in events.json and `PhoneEvent`; reuse it with a `from` value if so).
- Merges before any phone branch that sends them.

### MUT-1535: rename to More
Already planned in its description; untouched by this round.

### MUT-1531: personal-profile bar
- **Build:** sonnet. **Size:** M (one iOS simulator flow). **Depends on:** MUT-1535, MUT-1537.
- `domain/services/profile_kind.dart` (new, pure): `enum ProfileKind {personal, business, firm}`
  and `ProfileKind kindOf(Me? me, HostedProfile? p)`. Signed out or no profile = personal;
  `isPersonalBooks` = personal; firm per `profileRoleOf`'s firm rule; else business. Make
  `profileRoleOf` and `clientsSegmentShown` delegate to it (one definition, DRY).
- `barItemsFor(ProfileKind kind, IncomeCaptureRules rules)` (pure, in `capture_nav_bar.dart` or a
  sibling): business/firm = [income, expenses, keypad, customers, more]; personal = [income,
  expenses, keypad, more]. Keep Income on personal when `rules.received` (the income page then
  shows Received only).
- `CaptureNavBar` watches `captureControllerProvider.select((d) => d.target.profileId)` and auth,
  maps the result to items, and lays them out per the picked alternative. The relayout animates
  with the bar's existing 200 ms ease-out (a fade under Reduce Motion), and the keypad and Save never
  move vertically.
- `nav_bar_opened` gains `profile_kind`.
- **Tests:** unit tests for `kindOf` (built-in personal, owned Personal, co-owned Business, firm,
  Malafat-linked, signed out) and `barItemsFor`. Widget tests: switching Capture's profile changes
  the bar in the same frame; personal shows no `customersKey`; signed out shows no Customers; labels
  drop to icons under 360 pt and at large text; semantics labels.
- **QA:** re-record `ios.shell.bar`. New `ios.shell.bar-personal`: on Capture, switch the profile to
  Personal, see four items and no Customers, switch back to the business and see Customers again.
  Also on `QA iPhone Small` (the bar at 375 pt).
- **AC:** as in the ticket, plus: signed out = personal set; RTL order mirrors; largest Dynamic Type
  keeps 44 pt targets.

### MUT-1532: shared profile pill and page profiles
- **Build:** sonnet. **Size:** M. **Depends on:** MUT-1537. **ADR:** new ADR in mini-crm
  `.claude/DECISIONS.md` on the plan branch after the pick ("Phone page profiles: Capture records,
  pages browse, R or M, badge All or Shown"). It overrides the implicit "Recent active profile" of
  MUT-263 and keeps D3 or replaces it, whichever Basel picks.
- `presentation/providers/page_profile_providers.dart` (new):
  `enum ProfilePage {income, expenses, customers, entries}`;
  `pagePickProvider = StateProvider.family<String?, ProfilePage>`;
  `pageProfileIdProvider = Provider.family<String?, ProfilePage>`, which resolves the pick if it is
  still one of `me.profiles`, else Capture's target profile, else the stored default (today's
  `activeProfileIdProvider` fallback chain). `openPage(ref, page, {String? profileId})`: under R it
  sets the pick to `profileId ?? Capture's target`; under M it does so only when there is no valid
  pick. Deep links and notifications pass the profile they name.
- `presentation/widgets/profile_switch_pill.dart` (new): `ProfileSwitchPill({required ProfilePage
  page, bool Function(HostedProfile)? eligible, Widget Function(HostedProfile)? trailing})`. It is a
  generalised `ActiveProfilePill` (role dot, name, chevron, anchored menu, Personal first). It
  replaces `ActiveProfilePill` everywhere and the old class is deleted. `eligible` hides profiles a page
  can't show (Customers: business and firm only). `trailing` carries the To review count per
  profile in Expenses (badge option All). It sends `page_profile_switched`.
- Retire `activeProfileIdProvider` and `receiptsProfileIdProvider`: every reader moves to
  `pageProfileIdProvider(<its page>)`. Grep both names; the 3-dots menu reader goes away in MUT-1533.
  `pickedActiveProfileIdProvider` and `storedDefaultProfileIdProvider` stay as the default source.
- Badge: All keeps `receiptsToReviewTotalProvider` and adds `receiptsToReviewByProfileProvider`
  (a map; the total sums it, so there is one fetch). Shown makes the badge read
  `receiptsToReviewByProfileProvider[Capture's profile]`.
- **Tests:** provider unit tests: R resets on open and keeps the pick within a visit; M keeps it; a
  pick for a removed profile falls back; a deep link's profile wins. Widget tests for the pill:
  menu order, eligibility, trailing counts, RTL, semantics ("Profile: Sami Studio, button").
- **QA:** `ios.shell.page-profile`: from Capture on Business open Income and see Business; switch to
  Personal in the pill; go back and switch Capture to Personal; open Income again and see the profile
  per R or M. iPad: the pill in the list pane header.

### MUT-1536: Income, Expenses and Customers pages
- **Build:** sonnet. **Size:** M (iPhone + iPad flows on one simulator build each).
  **Depends on:** MUT-1532. The Last saved strip and the entries sheet moved to MUT-1538 so this
  stays reviewable. **Amended (Basel 2026-12-09):** Customers is not on the personal bar; the
  personal Customers state (Switch / Create a business profile) is reached only by deep links and
  old routes.
- New screens under `presentation/screens/pages/`: `income_page.dart` (reuses `IncomePane`'s body;
  the chips come from `IncomePane`, with Owed hidden and To issue and Documents hidden when the page's
  profile does not issue), `expenses_page.dart` (reuses the Receipts list as the Receipts chip; the
  To review chip lists what Receipts' To review lists today until MUT-1492 fills it; Bills chip when
  `canSeeBills`; Needs receipt from the existing missing-receipt filter), `customers_page.dart`
  (reuses `CustomersPane`; on a personal page profile it shows the business-profile state). Each has
  a large title and the `ProfileSwitchPill`, and on iPad sits in `ListDetailSplit`.
- Routes: add `/capture/income`, `/capture/expenses`, `/capture/customers` (+ `/:customerId`).
  Redirects in `app_router.dart`: `/capture/recent?segment=income` goes to Income,
  `?segment=clients` to Customers, and `/capture/receipts` to Expenses. Old customer routes map to
  the new ones. `/capture/recent` keeps the entries feed as a standalone screen until MUT-1538
  turns it into Capture with the sheet open.
- Remove `RecentSegmentBar` and `RecentSegment` (keep the feed); delete `recentSegmentsOffered`.
- The bar's Income, Expenses and Customers buttons call `openPage(...)` and then `context.go` to the
  new routes.
- **Tests:** widget tests per page (title, pill, chip gating for personal, business, firm and a
  submitter, empty, loading, offline line); a redirect table test for every old route; the
  business-profile state with Switch (has a business) and Create (has none) and their event.
- **QA:** the re-records and new flows listed in the ticket, minus `ios.capture.last-saved-feed`,
  which moves to MUT-1538.

### MUT-1538: Last saved strip and entries sheet on Capture (new)
- **Build:** sonnet. **Size:** M. **Depends on:** MUT-1536.
- A strip above the bar (or fused to it, per the pick) that shows the last saved entry: amount, what,
  profile dot, 24 h time. It never moves the keypad or Save: it takes space already reserved
  (`CaptureNavBar.reserved` grows by the strip's height only if the layout pass proves Save stays
  still on the SE at the largest text; otherwise the strip hides at large text and the sheet stays
  reachable from the drag handle).
- Tap or drag up opens the entries sheet (`DraggableScrollableSheet` with medium and large detents;
  a ~540 pt form sheet on iPad) holding today's Recent feed body (`RecentSplit` slivers) with its own
  `ProfileSwitchPill(page: entries)`. Corrections (row actions, move, edit, redate) work as they do
  in Recent today.
- `/capture/recent` and `mutaba3a://recent` go to `/capture?sheet=entries`. The Recent screen class
  is removed once nothing routes to it.
- Sends `entries_sheet_opened {from}`. Haptics come from the moments pass.
- **Tests:** widget tests: the strip appears after a save and Save's rect is unchanged (golden of
  the positions at SE size and the largest text); the sheet opens on tap and on drag; deep link;
  Reduce Motion.
- **QA:** new `ios.capture.last-saved-feed`; re-record `ios.recent.feed`, `ios.recent.recent-ipad`
  and `ios.capture.keypad-save`.

### MUT-1533: remove the 3-dots menu
- **Build:** sonnet. **Size:** M. **Depends on:** MUT-1536 (the new homes), MUT-1537.
- Delete `InvoicingMenuButton` and its keys, and remove it from `CaptureTopBar`.
- Income page: Issue document as the primary action where `issuesHere(me, profile)` (business only;
  personal never); Documents chip where `showsInvoicing`; the invoice inbox where
  `receivesInvoicesProvider(profile)` as a To review strip at the top of Income (reuse
  `RecentInvoicesStrip`), opening `InvoicesScreen` with `from: strip`, plus a chip when it is 0 so
  it stays reachable (`from: chip`, replacing `menu`).
- Expenses page: Bills chip where `canSeeBills` (this replaces the menu's firm-only rule; matches
  MUT-1469).
- Account › Ways to log: `ReceiptEmailTile` is already there. Remove the menu row only.
- Send `invoice_inbox_opened` (new) at every door; `issue_document_started` from Income.
- **Tests:** the Capture top bar has no `capture-more-button` for any profile kind; each former item
  is reachable in its new home for exactly the profiles that had it (a table test over personal,
  business, business with an inbox, firm with bills read and read-write, and a Malafat-managed
  profile); events.
- **QA:** re-record `ios.invoicing.*` flows that started from the menu (`grep capture-more` in
  qa/specs), `ios.invoice-inbox.*` and `ios.bills.*`. New `ios.shell.no-overflow`: personal and
  business Capture show no 3-dots, and Income shows Issue only on the business.

## 5. Risks

- **Spec churn:** many existing QA specs tap `capture-more-*` and `recent-segment-*` keys. The
  builders grep `qa/specs` and update them in the same branch.
- **Save must not move** (MUT-1536 AC5): the strip is the riskiest layout change, so it has its own
  ticket and a position golden.
- **Personal income rules:** a personal profile whose `incomeRules.received` is false loses the
  Income item. `barItemsFor` covers that case, and the wireframes show the four-item bar only.
- **Firm submitter:** sees no Bills and no Issue; the table tests cover it.

## 6. Adversarial review (planner, /plan-eng-review checklist)

- *One definition of personal:* settled on `isPersonalBooks` via `kindOf`; the two other helpers
  delegate to it.
- *Two providers deleted, not wrapped:* this avoids a fourth "current profile".
- *The Last saved split* keeps MUT-1536 to the pages and redirects, so each change can be reviewed.
- *Events before phone:* MUT-1537 is first, per the rule.
- *Hidden coupling found:* the 3-dots menu followed Recent's profile; the new homes follow each
  page's own profile.
- *No API change:* confirmed. Everything reads `/v1/me` fields already on the phone.

# MUT-1986 UX: add, find and organise from Expenses and Income (phone, iPad)

ux-architect (epic-ops), 2026-12-14. **Layout B is picked** (Basel, 2026-12-14; source
`wireframes-approved/`). This file refines B; it adds no alternatives. Refined page:
`wireframes-refined.html` (phone + iPad 560pt column, ar/en/he, light/dark, roles, states).
Research: `research.md`. Children: MUT-1987 (Add row), 1988 (server search), 1989 (search +
filter), 1990 (server suppliers), 1991 (tabs), 1992 (copy).

## 1. Information architecture

| Object | ar | en | he | Where it lives |
|---|---|---|---|---|
| Expenses page | المصاريف | Expenses | הוצאות | Bar item and page title (ReceiptsTab) |
| Income page | الدخل | Income | הכנסות | Bar item and page title (RecentScreen + IncomePane) |
| Add sheet | إضافة | Add | הוספה | Opens from the square **+** on each page's pinned row |
| Supplier | المورّد / المورّدون | Supplier / Suppliers | ספק / ספקים | Expenses › Suppliers tab (read-only) |
| Category | التصنيف / التصنيفات | Category / Categories | קטגוריה / קטגוריות | Expenses › Categories tab (moved from the profile's settings page) |
| Filter | تصفية | Filter | סינון | One sheet per page, opened from the icon beside the search field |

**Expenses page, top to bottom:** top bar (account avatar · profile chip trailing, ADR-487) →
title «المصاريف» → tabs **المصاريف | المورّدون | التصنيفات** → (Expenses tab) search field +
filter icon → view chips (للمراجعة · n, الكل, فواتير, ينقصها إيصال) → the feed → pinned row
**[امسح إيصالًا] [+]** as the page's own bottom row (replaces today's ScanBar; Choose photo moves
into the + sheet).

**Income page:** title «الدخل» → existing segment **المستندات | الدخل** → one search field +
filter icon that drive whichever segment shows → the segment's own chips (Income: المستحق,
المستلَم, الكل; Documents: its existing DocumentsChips incl. للإصدار) → list → pinned row
**[إصدار مستند] [+]**.

**Decision (Income vs. the Documents toolbar):** one search field per page, never two. The page's
search row replaces the search box inside DocumentsToolbar; the toolbar keeps sort only; its
month picker becomes the sheet's Period (the same period chips as everywhere). The filter
sheet's content follows the segment. *Familiarity* (one search place per page, same as Expenses)
and *Fewest decisions*.

**Entry points:** bar → page; Capture's keypad stays the place for a plain amount (no new tile,
see gap 2); ✦ More keeps its Add block unchanged (two ways in, same launchers, same refusals).
Supplier row → Expenses tab filtered to that supplier. Category row → Expenses tab filtered to that
category; ⋯ on the row → rename / archive (see Changes).

**Categories move:** the «التصنيفات» row on the profile's settings page
(`profile_detail_screen.dart`, `profile-row-categories`, route `accountProfileCategories`) is
removed; the route redirects to Expenses › Categories for that profile (keeps deep links and QA
specs alive). Tab shown when `managesCategories` (user-written or Malafat-linked, not submitter).

## 2. Journey

- **First time:** Basel opens Expenses from the bar and sees the same feed plus a search field,
  tabs, and Scan with a + beside it. Nothing to learn: Scan is where it was; Choose photo is one tap
  further (in +). No tooltip, no coach mark.
- **Daily (receipt in hand):** bar → Expenses → Scan (one tap, as today). Paper cheque out: + →
  Cheque out.
- **"What did Cohen pay?"** Income → type «كوهين» → results across full history, grouped by date.
- **"Where did fuel go in October?"** Expenses → Suppliers → محطة الوقود → Expenses filtered
  (Filtered · 1 ✕), then filter › Period › Last month.
- **Monthly tidy:** Expenses → Categories → rename «ضيافة», archive an old one.
- **iPad:** same page in the 560pt column; on the split (≥700pt, ListDetailSplit) the pinned row
  sits under the list pane only, the detail pane is untouched.

## 3. Flows

### F1 Add row + section Add sheet (MUT-1987)
1. Pinned row above the home indicator (no Capture bar on pushed pages): primary (52pt, flex) +
   square + (52×52, lavender). Press highlights on touch-down.
2. Primary: Expenses = Scan a receipt (opens the scanner, unchanged ScanBar logic incl. camera-off
   and scanner-unavailable sheets, busy state, billing notice and usage line above the row).
   Income = first available of [Issue a document → Invoice → Cheque in] (`quickEntryRefusal`).
3. + opens the Add sheet from the bottom (spring, damping 1.0); title «إضافة», caption = the
   profile it saves to (profile name). Tiles = the section's entries from `quickEntriesFor` for the
   page's profile, in More's order and icons. Expenses: Scan, Choose photo, Cheque out, Statement.
   Income: Issue a document, Invoice, Cheque in.
4. Tile → the same launcher More uses (`quick_entry_launchers.dart`); the sheet closes into it.
5. Hidden tiles: per `hidesTile` refusals (submitter, cannot issue, no Received), cheque tiles
   without `hasCheques`, Statement without `statementsOn`. The app-bar Statement icon on Expenses
   goes (it is the Statement tile now).
6. If the section has one entry left, there is no + (the primary is the whole row). None left or
   the role can't write the section → no row at all.
7. Undo: entries keep their own undo/snackbars; the sheet adds none.

### F2 Search + one filter sheet (MUT-1988/1989)
1. Search field «ابحث في المصاريف» / «ابحث في الدخل»; filter icon (44pt) beside it.
2. Typing: 300 ms after the last key the page swaps the 7-day feed for **results**: the full
   history from `GET /v1/expenses` (or `/v1/receivables`, `/issued-documents` on Documents), paged,
   grouped under date headers (Levantine months, Latin digits), rows as bare as the feed.
   Clear (×) in the field returns to the feed with scroll restored.
3. Filter icon → sheet (detents: medium, large; large at big text). Expenses: Period chips (هذا
   الشهر, الشهر الماضي, هذا الربع, هذه السنة, تواريخ…), How paid (نقدًا, بطاقة, شيك, تحويل
   بنكي) multi, Category row (picker, «كل التصنيفات»), Supplier row (picker, «كل الموردين»),
   Amount من / إلى. Income segment: Period, Customer row («كل الزبائن»), Amount. Documents
   segment: Period, Customer, Amount (kind/status stay on its chips).
4. **Status is not a second control.** The page's view chips are the status filter; the sheet does
   not repeat them (Basel saw Status chips in the sheet that duplicated the page chips, see Changes).
5. Reset and Show pinned at the sheet foot. Show reads the live count: «عرض 12 قيدًا» (reuse
   `clientFilterShowCount`). Zero → «لا توجد قيود», Show stays enabled (it shows the empty result).
6. Applied: filter icon shows a count badge (number of groups, not values); a chip «مُصفّاة · 2 ✕»
   leads the chips row. ✕ clears every filter (not the search text) and returns to the feed when
   no search is left. Amount applies per currency: the field carries the profile's main currency;
   a currency chip shows only when the profile has entries in more than one.
7. Profile chip switch → filters and search reset (no global profile, ADR-487).

### F3 Expenses tabs (MUT-1990/1991)
1. Tabs under the title, underline style, scroll horizontally at large text. Tab state survives
   pushing a receipt and coming back; resets to المصاريف when the page opens from the bar.
2. **Suppliers:** search «ابحث عن مورّد»; rows: name · expense count · chevron; ordered by last
   used. Tap → المصاريف tab with supplier filter (chip «مُصفّاة · 1 ✕»), scroll top; the
   المورّدون tab keeps its scroll for return. Read-only: no rename, merge, add.
3. **Categories:** first row «إضافة تصنيف» (inline name field, Save); rows: name · count · ⋯
   (Rename, Archive); the last row «مؤرشفة · 2» expands archived rows with Restore. Tap a row →
   المصاريف filtered to that category. Name taken → existing inline error.
4. The pinned Scan + row stays on all three tabs.
5. Fewer than two tabs → no tab strip at all.

## 4. State inventory

| Surface | State | Shows |
|---|---|---|
| Expenses feed | Loading | Skeleton rows in two day cards; `loadingSlow` after 4 s |
| | Empty (no expenses) | `receiptsEmpty` one line; pinned row stays |
| | Empty view chip | `receiptsEmptyToReview` etc. (existing) |
| | Offline | Existing banner `recentOffline` «دون اتصال · يعرض 14:32»; search field and filter icon disabled (stale results never pose as current, MUT-1989 AC) |
| | Error | `receiptsFailed` + Retry (existing) |
| | Searching / filtered | Results list, date headers, «مُصفّاة · n ✕»; paging spinner at the foot |
| | No results | One line «لا نتائج» + «مسح الفلاتر» if a filter is on (else Clear in field) |
| | Plan refuses writes | ScanBar's billing notice above the row; Scan off; + still opens, Scan/Choose photo tiles off, Cheque out/Statement live |
| | Scan cap reached | Scan and Choose photo off (MUT-731); + live |
| Add sheet | Normal | Profile caption + 2-col tiles |
| | Offline | Opens; each launcher keeps its own offline behaviour (scans queue, issue keeps draft) |
| Filter sheet | Offline | Banner «أنت غير متصل.» at top, Show disabled |
| | Count loading | Show reads «عرض» until the count returns |
| Suppliers | Empty (business) | «لا مورّدين بعد» one line |
| | Loading / error / offline | Same patterns as the feed |
| | No search match | «لا نتائج» |
| Categories | Empty | `manageCategoriesEmpty` + Add row |
| | Read-only role | No Add row, no ⋯; rows still filter |
| Large text (AX5) | | Pinned row grows to 64pt, label wraps to two lines, + stays square; list bottom inset = row height + 16; tabs scroll; filter sheet opens large, chips wrap |
| iPad | | Everything in the 560pt column; sheets 560pt wide; on split the row sits under the list pane |
| RTL / LTR | | Designed RTL first; chevrons mirror; amounts LTR-isolated; + stays at the trailing end of the row |
| Dark | | MColorsDark tokens; lavender + becomes `#453A64` on `#DBCEFF` |

**Roles and profile kinds**

| Who | Expenses | Income |
|---|---|---|
| Owner, business | All tabs, full row, full sheet | Issue a document + + (Invoice, Cheque in) |
| View-only | Search, filter, tabs; **no pinned row**; Categories read-only | Search, filter; no row |
| Firm submitter (bar: Expenses · keypad · More) | Own expenses only; **no tabs**; Scan + + with Scan, Choose photo, Cheque out | No Income page (not in bar) |
| Personal, no suppliers | Tabs = المصاريف, التصنيفات | Row per refusals (usually Cheque in or none) |
| Can't issue | n/a | Primary = Invoice; + holds Cheque in |
| Can't write income | n/a | No row; search and filter stay |

## 5. Copy deck (DRAFT, Review Desk via MUT-1992)

Reuse (no new key): `navExpenses` page title and tab, `navIncome`, `receiptsScan`,
`receiptsChoosePhoto`, `quickEntryChequeOut`, `quickEntryStatement`, `quickEntryIssueDocument`,
`quickEntryInvoice`, `quickEntryChequeIn`, `clientBooksFilter` (تصفية), `clientFilterThisMonth`
/ `LastMonth` / `ThisQuarter` / `ThisYear`, `clientFilterFrom`/`To`, `clientFilterShowCount`,
`listFilterSupplier`, `listFilterAllSuppliers`, `category`, `manageCategoriesTitle` (tab),
`manageCategoriesAdd`/`Rename`/`Archive`/`Restore`/`ArchivedSection`/`Empty`/`NameTaken`,
`amount`, `client` (الزبون), `reviewChipPaidHow`, `paymentMethodCard`, `paymentMethodCheque`,
`issuePaymentCash`, `documentsClearFilters`, `clientDeskSearchClear`, `expensesViewToReview`,
`expensesViewBills`, `expensesViewNeedsReceipt`, `incomeViewOwed`/`Received`/`All`/`ToIssue`,
`incomeViewDocuments`, `receiptsOffline`, `recentOffline`, `retry`, `loadingSlow`.

New keys:

| Key | ar | en | he |
|---|---|---|---|
| sectionAddTitle | إضافة | Add | הוספה |
| expensesSearchHint | ابحث في المصاريف | Search expenses | חיפוש בהוצאות |
| incomeSearchHint | ابحث في الدخل | Search income | חיפוש בהכנסות |
| listFilteredN | مُصفّاة · {n} | Filtered · {n} | מסונן · {n} |
| listFilterBadgeA11y | {n, plural, =1{تصفية واحدة} =2{تصفيتان} few{{n} تصفيات} other{{n} تصفية}} | {n, plural, =1{1 filter} other{{n} filters}} | {n, plural, =1{מסנן אחד} other{{n} מסננים}} |
| listFilterPeriod | الفترة | Period | תקופה |
| listFilterDates | تواريخ… | Dates… | תאריכים… |
| listFilterTransfer | تحويل بنكي | Bank transfer | העברה בנקאית |
| listFilterAllCategories | كل التصنيفات | All categories | כל הקטגוריות |
| listFilterAllCustomers | كل الزبائن | All customers | כל הלקוחות |
| listFilterReset | إعادة ضبط | Reset | איפוס |
| listNoMatches | لا نتائج | No matches | אין תוצאות |
| expensesTabSuppliers | المورّدون | Suppliers | ספקים |
| suppliersSearchHint | ابحث عن مورّد | Search suppliers | חיפוש ספק |
| suppliersEmpty | لا مورّدين بعد | No suppliers yet | אין ספקים עדיין |
| supplierRowA11y | {name}، {count, plural, =1{مصروف واحد} =2{مصروفان} few{{count} مصاريف} other{{count} مصروفًا}} | {name}, {count, plural, =1{1 expense} other{{count} expenses}} | {name}, {count, plural, =1{הוצאה אחת} other{{count} הוצאות}} |
| categoryRowA11y | same plural as supplierRowA11y | same | same |
| categoryArchivedN | مؤرشفة · {n} | Archived · {n} | בארכיון · {n} |

Housekeeper gaps, resolved:
1. **Bar «المصاريف» vs. title «الإيصالات».** Recommend the page title is always `navExpenses`
   (المصاريف / Expenses / הוצאות), as Basel saw in B; «الإيصالات» names receipts only. The
   phone's ReceiptsTab already titles `navExpenses`; any surface still showing `receiptsTitle` as
   the page title switches. No UX change; not pending.
2. **No "Add income" tile in More.** Recommend no new tile in this epic: the Income + sheet holds
   exactly the ticket's Issue a document, Invoice, Cheque in; a plain amount stays on Capture's
   keypad, the same as a plain expense. Not pending (matches the ticket). A plain-income tile, if
   wanted later, is a new QuickEntry and its own ticket.
3. **Glossary فئة vs. phone التصنيف.** Recommend التصنيف everywhere (14+ phone keys, tabs, filter,
   Hebrew קטגוריה, English Category); the glossary changes to التصنيف and `bucketByCategory`
   «حسب الفئة» → «حسب التصنيف». **Pending Basel** (glossary term; no layout change).
4. (Found here) **English Vendor vs. Supplier.** New strings say Supplier (matches ar المورّد,
   he ספק, the filter keys). Existing `vendor*` picker keys stay for now; a copy follow-up aligns them.

## 6. Analytics (ship with each ticket; mini-crm `docs/analytics/events.json` first)

| Event | Properties | Ticket |
|---|---|---|
| `section_add_opened` (new) | `page`: expenses \| income, `tiles`: int | 1987 |
| `more_item_opened`, `quick_entry_completed` (extend) | add `entry_point`: more \| section_sheet \| section_row (not `surface`: the shared platform property; MUT-1988) | 1987 |
| `list_filtered` (new; Expenses and Income segment; shipped as `has_period`, `has_paid_with`, `has_category`, `has_supplier`, `has_range`, `has_payer` booleans, `segment` income \| documents \| none, `results` zero \| one_to_nine \| ten_plus: MUT-1988) | `page`, `segment`: income \| null, `kinds[]`: period, paid_with, category, supplier, amount, customer, `search`: bool, `from`: sheet \| search \| supplier_tap \| category_tap \| reset, `results`: 0 \| 1-9 \| 10+ (never values or query text) | 1989, 1991 |
| `documents_list_filtered` (extend) | add `kinds[]`, `from` | 1989 |
| `expenses_tab_opened` (new) | `tab`: expenses \| suppliers \| categories | 1991 |

Search fires `list_filtered` once per settled query (after results land), not per keystroke.

## 7. Decisions

| # | Choice | Principle | Example |
|---|---|---|---|
| D1 | Scan stays the one-tap primary; Choose photo goes into + | Starts where they are; Fewest decisions | Expensify scan-first |
| D2 | One search field per page, sheet content per segment | Familiarity; Simplicity | Morning one search |
| D3 | Results replace the 7-day feed, full history, date headers | Says only what's needed (rows stay bare; the header gives the date) | QuickBooks |
| D4 | View chips are the status filter; sheet has no Status | Fewest decisions; No clutter | — |
| D5 | Supplier/Category tap → filtered Expenses tab | Familiarity (same gesture, same result) | iCount |
| D6 | No tabs for submitters; one-tab strips hidden | Simplicity | — |
| D7 | Offline disables search/filter, never stale results | Responsibility; Survives interruptions | MUT-1989 AC |
| D8 | Old categories route redirects to the tab | Survives interruptions (deep links) | — |

## 8. /apple-design pass

1. **Response:** the + and Scan highlight on touch-down; the filter count on Show updates as chips
   toggle (no Apply-to-see). Search swaps to results on a 300 ms settle, but the field shows a
   thin progress line at once so typing never feels unheard.
2. **Spatial consistency:** the Add sheet rises from the row and returns to it; the filter sheet
   rises from the bottom and dismisses down; a supplier tap slides the tab indicator to المصاريف
   (tab motion, not a push), so Back is not needed and not expected.
3. **Interruptibility / behaviour over animation:** sheets are springs (damping 1.0, response
   ~0.35), grabbable mid-flight; drag-down dismisses with velocity handoff. No bounce: nothing here
   was flicked.
4. **Multimodal feedback (utility):** a light haptic only when a filter is applied (sheet closes on
   Show) and on Scan; none for chip toggles. Harmony: haptic on the frame the sheet starts closing.
5. **Materials & depth:** the pinned row sits on the page's canvas with a scroll-edge fade, not a
   hard divider; the floating bar is absent on pushed pages, so no translucent-on-translucent stack.
   Modal sheets dim the page (scrim 42%).
6. **Wayfinding:** «مُصفّاة · n ✕» answers "why is my list short?" and is the way out in one tap.
7. **Grouping & mapping:** search and filter share one row; Reset/Show sit together at the foot;
   the + sits next to the action it extends.
8. **Flexibility (Dynamic Type):** AX sizes stack the row label, keep the + square, open the
   filter sheet at the large detent, and wrap chips instead of clipping.
9. **Reduced motion:** sheets cross-fade; the tab indicator jumps instead of sliding.
10. **Purpose:** no totals on the list header, no status per row, no empty-state illustration in
    v1 (Morning's illustrated empty states stay out of scope).
11. **Craft:** amounts stay LTR-isolated in RTL rows; the + uses `add.svg` at 26pt to match
    Scan's 22pt icon optically.

Icons used (all in `assets/icons/source`): add, scan, upload, file, tax-invoice, cheque,
statement, search, filter, close, chevron, check, overflow, offline, person, unfold, income, expense,
keypad, special, messages. **Builders: reuse ScanBar's existing icons for Scan and Choose photo**
so the row and the sheet match today's bar. No icon is missing.

## 9. Changes from what Basel picked

1. **Status chips removed from the Expenses filter sheet:** they duplicated the page's view chips
   (للمراجعة, ينقصها إيصال, فواتير). The chips are the one status control.
2. **Income keeps its Documents | Income segment** (the wireframe showed one flat chip row). The
   page's one search field drives whichever segment shows; Documents' own search box goes, its
   month picker becomes the sheet's Period.
3. **Results grouped by date, not under one «النتائج» header**, because results span the full
   history and rows carry no date.
4. **Category row tap filters Expenses; rename/archive move to a ⋯ on the row** (the wireframe
   left the tap undefined).
5. **No tabs for a firm submitter**, and no tab strip when only one tab is left.
6. **No floating bar under the row.** The wireframe drew the five-item bar below Scan + ; in the
   app Expenses and Income are pages pushed from Capture's bar and carry none, so the row is the
   page's own bottom row (as ScanBar is today).

## 10. Needs Basel's approval

- All new strings in §5 (Review Desk, MUT-1992), Arabic first via `arabic-copy-pass`.
- The glossary term التصنيف over فئة (gap 3).
- Changes 1–5 above, sent once together via the Epic Inbox (the planner's call).

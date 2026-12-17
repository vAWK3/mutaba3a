# Code survey: portal (2026-12-17, read-only)

Portal Home survey. Paths are relative to /Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm/; `H` = src/hosted. Read-only; nothing was run. Texts are en / ar / he, from H/i18n/{en,ar,he}.json, all under `hosted.`

## Read first
- **A server Home already exists, built for the phone.** `GET /v1/profiles/{id}/home` (server/src/routes/profile-home.ts) returns:
  - `needsYou.cards`: max 8, ranked, max 3 per type, plus `overflow`
  - `documents.items`: max 5 newest
  - `accountant`: null for staff
  - There is also `POST …/home/reminded`, which hides that customer's overdue card for 3 days.
  - It never carries amounts. It is gated by `BUSINESS_HOME`; docs/operations/before-release.md:1119 says the flag is on in production. 409 on personal profiles, 403 for submitters and accountants.
  - The types are in H/api/schema.d.ts:67786, but H/api/client.ts has no function for it. Shared thresholds: src/lib/homeRules.ts.
  - Card types: vat_period_due, accountant_request, business_details_missing, to_issue, overdue_owed, needs_receipt, cheque_to_clear, cheque_received_to_clear, bill_due, books_check, and nudge_business_details / nudge_first_document / nudge_first_receipt.
- **Phone designs and approved copy:** .claude/designs/mut-2041/{ux,copy,plan,shape}.md. shape.md:38 put portal Home, and any amounts on Home, out of scope.
- **"No totals on Home" is a written rule** (HomeTodo comments, home.yaml `waiting`, DESIGN.md:141 "Home never shows a bucket's money"). Today amounts appear only in In & out. Showing them on the new Home changes that rule and its spec.

## 1. Host and shell
- **Route:** H/router.tsx:278 `homeRoute`, path `/` under `/p/$profileId`. Search = `?view=in-out` plus the income drawer keys (H/data/filters.ts:812). A bare `?currency=` redirects to `/owed`.
- **HomePage** (H/pages/views/HomePage.tsx), in order: PageHeader (title `destinations.home`, "?" help, HomeViewSwitch), LandingNotices (11 one-time notices), then HomeTodo or HomeInOut, then IncomeDrawerHost.
- **HomeViewSwitch:** "Documents & to-dos / المستندات والمهام / מסמכים ומשימות" and "In & out / الداخل والخارج / הכנסות והוצאות".
- **HomeInOut** (H/pages/home/HomeInOut.tsx:48), this month, one currency at a time (SegmentedTabs if there is more than one):
  - Money in: received, Owed now, Overdue now, link to /owed
  - Money out: spent, top 3 categories as bars, link to /expenses
  - Link to /reports
  - Queries: `useReportActivity([profile], monthRange, 'day')` (:53) for received, spent and byCategory; `useOrganizationSummary` (:54) for outstanding and overdue.
- **HomeTodo** (H/pages/home/HomeTodo.tsx): AccountantRequestCards, GetStartedCard, CheckinOfferCard, then two lanes: AddLane (:72; drop zone, Add statement, Add income) and WaitingLane (:114).
- **Shell** (H/shell/HostedShell.tsx): no sidebar and no top bar. Floating glass objects:
  - ✦ corner (:117)
  - Client books corner (accountants)
  - profile chip (:137) and the pill Home · Income · Expenses · Customers (destinations.ts)
  - bell (:167)
  - You island
  - At 760px and below, the pill, bell and island sit at the bottom, the chip above them, and ✦ at the top end.
- **Bell** (H/shell/NotificationBell.tsx): only with feature `business_home`; a dot, never a count.
- **✦ menu** (H/shell/SpecialCorner.tsx). The Add tiles are in H/shell/quickEntries.ts, not specialItems.ts. Keys `special.<x>.name`, in order:

| Tile | en / ar / he | Opens |
|---|---|---|
| issue_document | Issue a document / إصدار مستند / הפקת מסמך | `?issueDocument` over the page |
| invoice | Invoice / فاتورة / חשבונית | `?addInvoices` |
| cheque_in | Cheque in / شيك وارد / שיק נכנס | /owed drawer |
| cheque_out | Cheque out / شيك صادر / שיק יוצא | /expenses drawer |
| expense | Expense / مصروف / הוצאה | /expenses?newExpense |
| statement | Statement / كشف حساب / דף חשבון | /expenses/statements |
| allocation_check | Allocation number / رقم التخصيص / מספר הקצאה | /expenses or the Tax Authority step |

  Tiles the profile can't use are hidden (facts: shell/useQuickEntryFacts.ts). The rows under them are in specialItems.ts: Reports, Currency exchange (صرف العملات / החלפת מטבע), Groups (المجموعات / קבוצות).
- **Width:** `.hp-page` has no max-width (H/hosted.css:342). Padding is `--hp-chrome-top` (84px) / 32px / 48px. At 760px: 68px top, 16px sides.
- **Home CSS:** H/hosted.css:2465–2539.
  - Lanes: `280px minmax(0,1fr)`, gap 20px
  - Cards: 1px `--border`, `--radius-lg`, `--surface`, 16px padding, no shadow
  - In & out: two equal columns, 12px gap
  - At 760px: one column, drop zone hidden, switch full width with 44px buttons
  - Receipt strip: 112px columns (96px on a phone)
  - Group rows: 44px minimum height

## 2. Groups
**Waiting order** (HomeTodo.tsx:164–177): ToApprove → NotClosed → ReviewGroup → ToReviewGroup → StatementToReview → BooksCheck → NeedsReceipt → Overdue → BillsDue → ToIssue → InvoicesToReview → VatPeriod or PeriodCard → RhythmCard. If none: `home.clear.title` "Nothing needs you right now. / لا شيء بانتظارك الآن. / אין כרגע דבר הדורש טיפול."

When the server feature `review_inbox` is on, ReviewGroup replaces ToReview, StatementToReview and InvoicesToReview.

**HomeGroup:** h2, mono count, "See all / عرض الكل / הצגת הכול" (`home.seeAll`), children.

| Group | Title (key) | Rows | See all |
|---|---|---|---|
| ReviewGroup | To review / للمراجعة / לבדיקה (`review.title`) | none | /review |
| ToReviewGroup | same words (`home.toReview.title`) | strip of up to 8 ReceiptCards, no amount | /expenses/receipts |
| OverdueGroup | Clients overdue / زبائن متأخرون في الدفع / לקוחות באיחור (`home.overdue.title`) | top 3, name + "{n} days late / متأخر {n} يوم / {n} ימים באיחור" | /owed |
| ToIssueGroup | To issue / للإصدار / להפקה (`documentsDue.title`) | 3 clients + count; names aren't links | /documents/to-issue |
| StatementToReview | Statement · {n} rows to review / كشف للمراجعة · {n} سطر / דף לבדיקה · {n} שורות (`statements.homeToReview`) | none | the statement, or the list |
| NeedsReceipt | Needs receipt / ينقصها إيصال / חסרה קבלה (`statements.needs.title`) | 3 newest: title + date | /expenses/needs-receipt |
| BooksCheck | Books check / فحص الدفاتر / בדיקת הספרים (`booksCheck.title`); sr label "{n} to fix / {n} للتصحيح / {n} לתיקון" | none | /check |
| ToApprove | Expenses to approve / مصاريف بانتظار الموافقة / הוצאות לאישור (`approval.home.title`) | not read | /expenses/approve |
| BillsDue | Bills due / فواتير مستحقة / חשבוניות ספקים לתשלום (`bills.home.title`) | vendor + due day | /expenses/bills |
| InvoicesToReview | Invoices to review / فواتير للمراجعة / חשבוניות לבדיקה (`invoices.home.title`) | not read | /owed/invoices |

- **NotClosed:** one link, "{month} not closed / لم يُقفل {month} / {month} לא נסגר", to /firm/close.
- **PeriodCard** (keys `period.*`): 56px scene or icon, title, one line, up to 3 buttons; no count badge and no See all. Titles by state:
  - closing: "{period} ends {day} / {period} تنتهي {day} / התקופה {period} מסתיימת {day}"
  - ended: "{period} is over / انتهت {period} / התקופה {period} הסתיימה"
  - complete: "{period} is complete / {period} مكتملة / התקופה {period} הושלמה"
  - sent: "Waiting for your accountant / بانتظار المحاسب / ממתין לרואה החשבון"
  - confirmed: "{period} is confirmed / {period} مؤكَّدة / התקופה {period} אושרה"
  - asks: "Your accountant needs more / يطلب المحاسب المزيد / רואה החשבון מבקש עוד" (`vat.client.more`)
  - Body when ended: "{n} receipts to file · due {date} / {n} إيصال للترتيب · الموعد {date} / {n} קבלות לסידור · עד {date}"
  - Actions: File what's left / رتّب ما بقي / סידור מה שנשאר; Send to my accountant / أرسلها إلى محاسبك / שליחה לרואה החשבון; Send as it is / أرسلها كما هي / שליחה כמו שהיא
- **ReceiptDropZone** (`home.add.*`):
  - Drop documents here / أفلت المستندات هنا / גררו מסמכים לכאן
  - PDF, JPEG or PNG, up to 10 MB / PDF أو JPEG أو PNG، حتى 10 ميغابايت / PDF, JPEG או PNG, עד 10 MB
  - Primary: Add document / إضافة مستند / הוספת מסמך
  - Touch only: Take a photo / التقاط صورة / צילום תמונה
  - AddLane also has Add income / إضافة دخل / הוספת הכנסה
- **GetStartedCard:** icon, "Get started / ابدأ / התחלה", "n / total", Hide (إخفاء / הסתרה), 4px bar, one row per step with a check dot and ›.

## 3. To review
- **Route:** `/p/:id/review` (router.tsx:458); sends the person Home if `review_inbox` is off.
- **Search:** `?view=income|expenses` (no key = All) and `?item=`. **There is no filter by what is missing**; a "No amount · 3" link needs a new param.
- **Counts:** `useReviewCounts` gives `total`, `byDirection.IN/OUT`, `unknownDirection`. I saw no count per missing field used.
- **Missing words** (`review.chip.*`, a row shows only the first):

| Key | en / ar / he |
|---|---|
| DIRECTION | Income or expense? / دخل أم مصروف؟ / הכנסה או הוצאה? |
| AMOUNT | No amount / بلا مبلغ / אין סכום |
| DATE | No date / بلا تاريخ / אין תאריך |
| PARTY | No name / بلا اسم / אין שם |
| NUMBER | No number / بلا رقم / אין מספר |
| PROFILE | Which profile? / أي ملف؟ / לאיזה פרופיל? |
| PAID_HOW | How was it paid? / كيف دُفع؟ / איך שולם? |
| reading | Reading… / قيد القراءة… / קורא… |
| failed | Couldn't read / تعذّرت القراءة / לא ניתן לקרוא |

## 4. DESIGN.md rules for Home
- **Mode:** Operate. Scan first, one accent, no decoration without meaning.
- **Colour roles:** `--accent` for fills only; text uses `--accent-text` / `--link`. Mint = money in / paid. Butter = attention. Rose = error / overdue. Lavender = selected. No peach in UI. No hex in hosted.css.
- **Status:** chips (`Badge`) only for problem states; a healthy row uses plain words.
- **Type:** h1/h2 headline 20/700, h3 and below 16/700. Mono for figures only. Nothing between the steps.
- **Rows:** grouped in one bordered box with dividers, 44px minimum, no per-row cards or shadows. Amounts in `<bdi>` (`DecimalAmount`), never `dir="ltr"`. Never sum or convert currencies.
- **Layout:** logical properties; breakpoints 760 / 480 / 400 only. Create and edit open in a drawer from a URL key.
- **Buttons:** primary, secondary, ghost, danger. sm 32px (radius 12), md 40, lg 44 (radius 14).
- **Motion:** every animation needs a reduced form (150ms fade or none). Add `press` to non-Button controls.

**Token files:** src/styles/brand/mutaba3a.tokens.json (canonical), brand/mutaba3a-theme.css (`--m-*`), src/styles/theme.css (semantic).

| Semantic | Light | Dark |
|---|---|---|
| --bg | #FCF6ED | #221B2D |
| --surface | #FFFCF7 | #2E273C |
| --surface-2 / --input-bg | #F4F2FB | #3B334C |
| --border | #E6E2ED | #4B435A |
| --text | #392F4B | #F4EEE4 |
| --muted / --text-secondary | #564E68 | #BAB3C8 |
| --accent | #795DBA | #BCA9F7 |
| --accent-solid / --accent-text / --link | #5E439E | #C8B7FF |
| --on-accent | #FDF8F0 | #2B1F3F |
| --focus | #866EC5 | #B39EF2 |
| --accent-subtle / info ground | #E0D7FF | #453A64 |
| --on-accent-subtle / --info | #4D387E | #DBCEFF |
| --success-subtle | #BAEBD4 | #134E39 |
| --success | #00513E | #A5E9CA |
| --warning-subtle | #F6E8B3 | #57451E |
| --warning | #67450A | #F0DE99 |
| --error-subtle | #FFCED5 | #62313A |
| --error | #742B35 | #FFC2CB |
| peach (art only) | #FED4B9, strong #E89960 | #5F371B, strong #EEA471 |

- **Mixes (oklab):** `--surface-hover` 60% field-bg in surface; `--border-strong` 70% line + ink2; `--border-control` 40% line + ink2; `--divider` line at 80%; glass = surface at 74% with blur 20px, saturate 180%.
- **Fonts:** body Thmanyah Sans; headings Thmanyah Serif Display 700; figures IBM Plex Mono 400/500. Hebrew: IBM Plex Sans Hebrew body, Frank Ruhl Libre headings. Page h1 is the exception: `.hp-page-header h1` uses the body face (hosted.css:628).
- **Sizes:** micro 11, label 13, body 16, headline 20, title 32, figure 40 (fluid: clamp 28px, 8vw, 40px), display 56. Weights 400/500/600/700.
- **Radius:** xs 4, sm 12, md 14, lg 18, card 24, hero 28, pill 999.
- **Space (px):** 0-5=2, 1=4, 1-5=6, 2=8, 2-5=10, 3=12, 4=16, 5=20, 6=24, 8=32, 10=40, 12=48, 16=64.
- **Shadows** (tint: light oklch(.45 .08 300), dark oklch(.15 .03 300)):
  - shadow-1: 0 1px 2px 6%, 0 1px 3px 8% (dark 40%, 30%)
  - shadow-2: 0 1px 2px 6%, 0 12px 40px 7% (dark 40%, 35%)
  - shadow-3: 0 4px 12px 8%, 0 20px 48px 12% (dark 40%, 45%)
- **Chrome objects:** 44px (52px on touch), 16px from the edge.

## 5. Icons
src/components/icons/generated/ (made by `npm run icons:generate`; don't hand-edit). All end in `Icon`: Accountant, Add, AllocationBadge, AllocationCheck, Attach, Back, Backspace, Badge, Bell, BooksCheck, Calendar, CarriedOver, CarriedOverRtl, Check, Cheque, Chevron, ChoiceBusiness, ChoicePrivate, ClientBooks, Client, Close, Collapse, Convert, Copy, CreditNote, Delete, Download, Edit, Email, EmailIn, Employees, Error, Expand, Expense, ExternalLink, File, Filter, Forward, GetStarted, Grid, Guide, HelpAr, Help, Home, Inbox, Income, Info, Insights, IssuedReceipt, Keypad, Language, Link, Lock, Logout, Matter, Missing, MissingRtl, Move, NeedsReview, OfficeWrote, Offline, Overflow, Password, Pending, People, Person, Photo, Pin, Print, Privacy, Receipt, Refresh, Scan, Schedule, Search, Settings, Share, Signature, SignatureRtl, SortDown, SortUp, Special, Statement, Success, Support, SwapHorizontal, SwapVertical, Table, Tag, TaxInvoice, TaxInvoiceReceipt, ThemeDark, ThemeLight, ThemeSystem, Tip, Trip, Undo, Update, Upload, VatPeriod, Visibility, VisibilityOff.

Older inline ones: H/components/Icons.tsx and VatIcons.tsx. `noInlineIcons.test.ts` exists in H/__tests__.

## 6. Hide amounts and motion
- **No hide/reveal-amounts component or setting found** (searched src and server/src). `VisibilityIcon` / `VisibilityOffIcon` exist; only form-101/SignIn.tsx uses one.
- **Show / Hide wording in use:** `auth.show` / `auth.hide` = Show / إظهار / הצגה, Hide / إخفاء / הסתרה.
- **Figures:** `CountingAmount` (H/components) springs to a new value; reduced motion cross-fades in 150ms.
- **Tokens:** press 120ms, fade 150, toggle 350, nav 420, stagger 50ms / 14px, press scale .96, spring cubic-bezier(.32,.72,0,1), overshoot cubic-bezier(.34,1.56,.64,1).
- **Reduced motion:** theme.css zeroes the tokens (easing spring aside) and has a global rule. JS: `usePrefersReducedMotion` (src/lib/motion/mediaQuery.ts:42). Springs: src/lib/motion/physics.ts, presets.ts.

## 7. Latest documents and clients
- **Issued documents:** `useIssuedDocumentList(profileId, query)` (H/data/issuedQueries.ts:33). Sort `date_desc` (default), `date_asc`, `amount_desc`, `amount_asc`.
- **Document rows:** `IncomeDocumentRow` (H/pages/views) is the standalone one: document, client, date, state, amount. `IssuedDocumentsTable` draws its row inline, so it isn't reusable as is. `ExpenseDocumentRow` is the supplier version.
- **Clients:** no standalone row. ClientsPage.tsx builds HostedTable columns from `useCustomerDirectory` (loads all pages), `useOrganizationSummary` and `useCustomerBalances`, sorted by name in the browser. `/v1/customers` has **no sort param**. `Customer.createdAt` / `updatedAt` exist, so "latest" can be sorted client-side.
- **Inbox rows:** `ReviewRow` (H/pages/review), needs many handlers; server order newest first, "Income or expense?" first. `ReceiptCard` has `showAmount={false}`.

## 8. Glossary (docs/i18n/glossary.md)

| Row | en / ar / he |
|---|---|
| home :130 | Home / الرئيسية / ראשי |
| needs-you :131 (draft) | Needs you / يحتاجك / לטיפולך; not "Waiting", not "To-dos" |
| quick-actions :132 | Quick actions / إجراءات سريعة / פעולות מהירות |
| income :133 | Income / الدخل / הכנסות |
| expenses :134 | Expenses / المصاريف / הוצאות |
| customers-nav :135 | Customers / الزبائن / לקוחות |
| recent :138 | Recent / الأخيرة / אחרונים; **replaces "Latest"** |
| to-review :142 | To review / للمراجعة / לבדיקה |
| customer :155 | Customer / زبون / לקוח |
| client :156 | Client / عميل / לקוח (accountant side only) |
| overdue :203 | Overdue / متأخر / באיחור |
| to-collect :211 | To collect / للتحصيل / לגבייה; replaces Owed |
| collected :212 | Collected / محصَّل / התקבל; replaces Received, Money in |
| document :234 | Document / مستند / מסמך |
| statement :321 | Statement / كشف حساب / דף חשבון |
| bank-statement :322 | Bank statement / كشف حساب بنكي / דף חשבון בנק |
| issue :420 | Issue / إصدار / הפקה |
| show-all :441 | Show all / عرض الكل / הצגת הכל |

- **No row found** for "issue document" (the tile text is the precedent), "this month", or show / hide / hidden. Shipped "This month": هذا الشهر / החודש הזה (`common.dateField.thisMonth`; elsewhere Hebrew is החודש). New strings need a row first.
- **Current Home text breaks the glossary:** "Clients overdue", "Money in", "Received", "Owed now", "See all".

## 9. QA
qa/features/portal/home.yaml; specs in qa/specs/portal/home.spec.ts, tag `@portal.home.<id>`:
- waiting: opens on home, Add lane beside Waiting, no totals (core)
- clear: one calm sentence; old `?currency=` opens Owed
- upload: drop or pick receipts
- in-out: this month per currency
- checkin-offer, checkin-not-now: daily check-in card
- moment-slot, moment-fewer-like-this, moment-catalog-tip, moment-tips-off: tips
- accept-request: accountant's connection request
- no-vat-at-risk: never shows the VAT at risk figure

The `waiting` and `upload` text in the yaml still says "Drop receipts here" / "Add receipt"; the app says documents. Related specs: get-started, review (`home-dot`), shell-quick-entries, reminders, vat-period. Unit tests: H/pages/__tests__/Home*.test.tsx.

## 10. Analytics on Home now
- **No Home view, group-click or view-switch event fires.** `home_view_changed` is in docs/analytics/events.json for the portal, but nothing in src sends it.
- **Fired by Home's own parts:** `daily_checkin_prompt_shown` / `_answered`, `daily_checkin_setting_changed`, `accountant_request_answered`, `reporting_rhythm_set`.
- **Notices:** `prompt_shown` / `prompt_answered`, `trial_card_prompt_*`, `coverage_ending_viewed`, `tax_identity_answered` / `_later`, `plan_cap_reached` and other plan events, guide events.
- **Shell:** `more_item_opened`, `quick_entry_completed`, `bell_opened`, `bell_item_opened`; `portal_opened` once per visit.
- **Phone-only in the contract** (emitters ios/android; the portal must be added to reuse them): `home_viewed`, `home_card_shown`, `home_card_tapped`, `home_nudge_tapped`, `home_quick_action_tapped`, `home_document_opened`, `home_accountant_opened`.

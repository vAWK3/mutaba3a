# MUT-2085 + MUT-2131 One business Home: UX, IA and build spec

ux-architect (epic-ops), ticket MUT-2144. Inputs: `shape.md`, `research.md`, `code-survey-*.md`, `plan.md`, `../mut-2041/ux.md`, `plan/mut-2132:.claude/designs/mut-2132/ux.md`, `DESIGN.md`, `docs/i18n/glossary.md`.
Wireframes: `wireframes.html`. A opens first, on desktop, phone browser, phone app, iPad portrait and landscape; ar/en/he; light/dark; 23 states; largest text; figures hidden, opening, shown. B and C are still in the page, marked Not picked.

**Picked: A · Lane and page (Basel, 2026-12-17).** Settled with it:
- the copy deck (§7), with Add receipt;
- the In & out switch leaves the business Home, its link keeps working;
- Income this month is money received, the number In & out and Reports show;
- the figures hide on leaving, with no timer;
- a statement is late from the 6th day after its day (Basel: still due through day 5; expected on the 10th, late from the 16th). Days 1 to 5 print the plain Due line with no mark.

**Not picked.** B (cards and tabs): an overdue customer could sit unseen behind a tab. C (one list): daily and monthly looked alike again, and there was no standing drop zone.

Still with Basel: §11.

---

## 1. Information architecture

| Object | en | ar | he | Note |
|---|---|---|---|---|
| Main action | Issue document | إصدار مستند | הפקת מסמך | MUT-2140 |
| Beside it | Record without document | تسجيل بلا مستند | רישום ללא מסמך | replaces Add income where the business issues here |
| Receipt | Add receipt | إضافة إيصال | הוספת קבלה | replaces today's Add document |
| Statement | Add statement | إضافة كشف حساب | הוספת דף חשבון | one row per live account |
| What waits | Needs you | يحتاجك | לטיפולך | replaces Waiting for you |
| Review groups | Expenses to review · Income to review · Income or expense? · Statements to review | مصاريف للمراجعة · دخل للمراجعة · دخل أم مصروف؟ · كشوف للمراجعة | הוצאות לבדיקה · הכנסות לבדיקה · הכנסה או הוצאה? · דפי חשבון לבדיקה | never a bare "To review" |
| Recent lists | Recent documents · Recent customers | آخر المستندات · آخر الزبائن | מסמכים אחרונים · לקוחות אחרונים | |
| Figures | This month: Income, Expenses | هذا الشهر: الدخل، المصاريف | החודש הזה: הכנסות, הוצאות | |

| From Home | To |
|---|---|
| Issue document | the MUT-2132 issue drawer, `from: home` |
| Record without document / Add income | the Add income drawer |
| Receipt: drop, choose, photo | today's upload; the file shows first under Expenses to review as Reading… |
| Add on an account | the statement upload with that account chosen |
| Account row | the day opens in the row |
| Account waiting for confirm, or its Needs you row | that statement's review |
| Show all on statements | a `Drawer` with every account, same rows |
| Review group: Show all / a row | `/review?view=expenses`, `income`, `unknown`, `statements` / the item |
| Other groups | their pages, as today |
| Recent document | issued: the document. From a supplier: the expense |
| Recent customer | the customer's page |
| A figure, once shown | Income or Expenses, this month |

Personal profiles keep today's Home and its switch. The ✦ corner stays exactly as it is: it is closed by default, so nothing shows twice, and it is the same menu on every page. One-time notices, accountant requests, the check-in offer and Get started stay above the page.

---

## 2. Journey

| Moment | Surface | What happens |
|---|---|---|
| A butcher orders | portal | Home → Issue document → the butcher → lines. In the first frame, no scrolling |
| A feed invoice arrives | desktop / phone | drop it, or Take a photo. It lands under Expenses to review with what is missing |
| The card's day has passed | portal, evening | Mastercard 7730 says Late · Due 10 December → Add → account already chosen → file → Statements to review |
| "How is the month going?" | alone | Show → the figures → Hide, or just leave |
| A butcher sits down beside him | portal | nothing to hide: the page opened covered |
| First day | portal | Issue, Receipt, Statement and Get started. No empty boxes |

---

## 3. Build spec: order on each surface

Document order is the order on screen, on every surface. Never reorder with CSS `order`: reading and Tab follow the eye.

### 3.1 Portal, over 760 px (MUT-2145, MUT-2090, MUT-2146)

| # | Part | Component | Ticket |
|---|---|---|---|
| 0 | Page title Home (`h1`), no switch on business | `PageHeader` | 2145 |
| 1 | Notices, Get started, full width above both columns | as shipped, `GetStartedCard` | none |
| 2 | **Lane** (`section`, `h2` sr-only) | `.hp-home-lanes > .hp-home-add` | 2090 |
| 2a | Lead: purpose line, then Issue document and Record without document | `Button` primary md + `.hp-link-button`; `IncomeAction.tsx` | 2145 (issuing), 2090 (Add income) |
| 2b | Add receipt: icon, title, purpose, drop zone with Choose file | `ReceiptsAction.tsx` on `ReceiptDropZone`, `Button` secondary | 2090 |
| 2c | Add statement: icon, title, Show all when there are four or more, purpose, rows | `StatementsAction.tsx` | 2090 |
| 2d | Reserved for MUT-2147, not rendered | | |
| 3 | **This month** band | `FiguresReveal.tsx`, `DecimalAmount` | 2146 |
| 4 | **Needs you** (`h2`): box 1 review groups (`h3` each), box 2 one-line groups | `HomeGroup`, `ReviewGroup`, `RowGroup` + `RowNavLink` | 2135, 2145 |
| 5 | **Recent documents** and **Recent customers** side by side | `RowGroup` + `RowNavLink` | 2145 |

Two changes to shared parts: `HomeGroup` takes a heading level and can sit inside a shared box without its own border; `Button` gains a `tonal` variant (`--accent-subtle`, `--on-accent-subtle`) for Add on an account that is due, passed or late. The phone already has it (`FilledButton.tonal`). Register both in `COMPONENT_REGISTRY.md` and `DESIGN.md`.

**Sizes and tokens** (a token wins wherever the drawing is a pixel or two off)

| What | Value |
|---|---|
| Columns | 348 px lane, `minmax(0, 1fr)` page, gap `--space-6` (today 280 and `--space-5`) |
| Between lane cards | `--space-3` |
| Between page sections | `--space-5`; between the two Needs you boxes `--space-3` |
| Cards | `--surface`, 1 px `--border`, `--radius-lg`, padding `--space-4`, no shadow |
| Lead card | `--accent-subtle` ground, `--on-accent-subtle` ink, no border |
| Drop zone | 1.5 px dashed `--border-strong`, `--radius-md`; file over it: `--accent` edge, `--accent-subtle` ground |
| Card and section titles | `--text-body` 700, sans. Purpose and date lines `--text-label` `--muted` |
| Rows | min 52 px with two lines, 44 px with one; `--divider` between; inline padding `--space-3` |
| Late | `Badge` overdue, sm |
| Missing word | `--text-label` `--warning`; Reading… `--muted` |
| Covers | 132 × 22 and 92 × 14 px, `--radius-sm` capped at half the height, `--accent-subtle` mixed 70% into `--surface-2` |
| Figures | `--font-mono` 500, first currency `--text-headline`, second `--text-body` `--muted`; line boxes 34 and 24 px, reserved while hidden |
| Show / Hide | pill on `--surface-2`, 44 px, `VisibilityIcon` / `VisibilityOffIcon` |
| Targets | 44 px on a coarse pointer, day grid included; account Add is `Button` md on a mouse |

**The lane while scrolling.** It stays in view, always. `position: sticky` with
`top: min(var(--hp-chrome-top), 100dvh - <lane height> - var(--space-6))`, the height from a `ResizeObserver` (written to a CSS variable on the lane, no React state).
- It fits: it rests under the top bar. With three accounts the lane is 596 px, so it fits any window from about 704 px up.
- It is taller (a day open, several late accounts, a low window): it moves with the page until its foot shows, then stays. Statements are last in the lane, so an opened day is never cut off.
- It never gets its own scrollbar and never jumps when a day opens while it is held.
- Not sticky: at 760 px and below, and on a page shorter than the lane.

**Between 761 px and a full desktop** (an iPad browser is 820): no new viewport breakpoint. The band uses the phone arrangement when its own width is under 560 px (container query). The two recent lists sit in a wrapping flex row (`1.35 1 320px` and `1 1 240px`) and stack by themselves. This range is specified, not drawn.

### 3.2 Phone browser, 760 px and below

One column, gap `--space-5`, side padding `--space-4`:
1. Lead card. In English the text button drops to its own line.
2. Add receipt as one row: icon, title, purpose, Take a photo.
3. Add statement: only accounts that need something (late, to confirm, passed, due today), else the nearest next day. Show all when there is more than one account.
4. This month: title and Show on one line, figures under them in two columns.
5. Needs you, both boxes. 6. Recent documents. 7. Recent customers.

Not sticky; nothing is dragged.

### 3.3 Phone app (MUT-2164, MUT-2166)

Needs you (4 cards) → Quick actions → **Statements** → **This month** → Documents → Accountant.

| Part | Widget |
|---|---|
| Statements section | new `home/sections/statements_section.dart`: `HomeSectionHeader` with Show all, one bordered box (`MRadius.md`, `outlineVariant`), rows; Add is the same `FilledButton.tonal` as `home_card_tile.dart` |
| This month | new `home/sections/month_section.dart`, its own provider |
| Everything else | shipped, unchanged: header, cards, quick action tiles two by two, document rows with type first |

Statement joins the Record sheet after Scan, and names the late account when there is one. Personal keeps its keypad.

### 3.4 iPad (phone app, from 700 pt wide; `_HomeColumns`)

| | Start column | End column |
|---|---|---|
| Portrait | Needs you (6 cards) | Quick actions, Statements, This month, Documents, Accountant |
| Landscape | Needs you, Quick actions | Statements, This month, Documents, Accountant |

Read start column then end column, and the order is the phone's in both. Statements shows the same rows as the phone: a column is phone-wide, and Show all is one tap. Turning the device keeps the figures as they are. The accounts list opens as a bottom sheet capped at 540 pt, the upload form as a centred sheet (`formSheetWidth`).

---

## 4. Parts

### 4.1 Who gets which lane

| Profile / person | Leads (the one filled button) | Then | Figures | Recent |
|---|---|---|---|---|
| Business that issues here | Issue document + Record without document | Receipt, Statements | yes | documents, customers |
| Issues in another system | Add income | Receipt, Statements; To attach under Needs you | yes | supplier documents, customers |
| Staff without issuing rights | Add income | Receipt, Statements | with `summaries:read` and `expenses:read` | both |
| Submitter (can't read income) | Receipt | nothing more | none, not even covered | none: the Home read refuses a submitter |
| Signed out | Receipt | Add income | none | none: today's page under the new lane |
| Personal | Receipt | Statements, Add income | none | none |

The lane is for everyone. The rest of the page (the band, the Needs you boxes, the recent lists) is for a signed-in member of a business where `business_home` is on; everyone else keeps today's page beside the lane. The wireframe's signed-out and submitter states show more than is built.

### 4.2 Statements

| Server state, day | Line | Button | Order |
|---|---|---|---|
| LATE (from the 6th day after) | Due 10 December, with **Late** | Add, tonal | 1 |
| TO_CONFIRM | To review | none; the row opens the statement | 2 |
| DUE, 1 to 5 days past | Due 14 December, no mark | Add, tonal | 3 |
| DUE, today | Due today | Add, tonal | 4 |
| DUE, later | Next 1 January | Add, outlined | 5 |
| ADDED | Added 3 December · Next 3 January | none | 6 |

- This is the server's order; the client never re-sorts. Only the server says Late. "Today" is the profile's own date.
- **Four or more accounts:** the desktop lane shows the first three. If more than three are late, it shows every late one. A late account is never folded away.
- **Names:** one line. The name shortens with an ellipsis, the last four digits never do (`accountName()` in a shrinking span, `.hp-account-tail` beside it). Two accounts at one bank stay apart. Two lines for the date line if it needs them.
- **No account:** Choose file, no date. An account that never had a statement is DUE, never Late.
- **The day:** press the row; Automatic · 10, then 1 to 28, open under it. One press saves, the row closes, the line changes, focus returns to the row. The same control sits in the account's own drawer.
- Schedule fails: one Add statement without dates. Statements off: no section.

### 4.3 Receipts
The zone stands in the lane on desktop and the whole page takes a file too. The format line shows only while a file is over the page or when one is refused. On touch: Take a photo, with the file picker in the same sheet.

### 4.4 Needs you
1. **To review**, by what it is. Each: name · count, Show all, the newest two with the first missing word (`review.chip.*`) and the date. No amounts. Statements to review shows the account and its rows.
2. **The rest**, one line each: Customers overdue, To issue (or To attach), Bills due, Needs receipt, Books check, the VAT period; approvals, month close and invoices to review under their existing conditions. These lines wrap, because the VAT line ends with its date.

Empty groups are not drawn. Nothing at all: "Nothing needs you right now".

### 4.5 Names in recent rows
The party's name is one line with an ellipsis, `dir="auto"`. A document number never breaks or shortens; the type line wraps instead. Not sent stays beside the date.

### 4.6 Figures
1. Home opens covered. No digits in the page, the cache or a screen reader's text.
2. Show, or a press on a cover, fetches the month, then lifts the covers in reading order: income, expenses; main currency, then the next. Never summed.
3. Each figure is then a link.
4. Hides on: Hide, Escape, leaving Home, changing profile, the window or app going to the background, lock. A drawer opened over Home doesn't hide them.

| Edge | What shows |
|---|---|
| Fetch over 400 ms | covers stay still; the existing loading mark shows in the Show button |
| Fails | "Couldn't load · Try again" in the covers' place |
| Nothing this month | ₪0.00, after Show |
| New business: no documents, supplier documents or customers yet | no section |
| One currency | one line per side |
| Offline (app) | what is in memory, else "Offline" |
| Pressed again halfway | turns back from where it is |

### 4.7 Motion (existing tokens only)

| | Full | Reduced |
|---|---|---|
| Press | scale .96, `--duration-press`, on press | opacity |
| Show | each cover fades 150; its figure rises 14 px on `--ease-spring`, 350; 50 ms apart; icon and privacy line fade 150. 500 in all | one cross-fade, 150 |
| Hide by hand | all together, 150, then the digits leave the page | same |
| Hide by leaving | 0 | 0 |
| Day opens | no animation in the held lane: it moves once, to its new place | same |

Figures don't count up: a number on its way is a wrong number. Under reduced motion `--duration-fade` is 0, so the cross-fade sets its own 150 ms, as `CountingAmount` does. Phone: `MMotion.reduceMotionFade`; one light haptic as the first cover lifts, none on hide.

### 4.8 Largest text (phone app)
Same switch as the shipped cards, from 1.35:
- Statement row: name whole, date line, then Late and Add under it, aligned with the name. The four digits stay together.
- This month: title, privacy line, Show, then Income and Expenses one under the other. A figure shrinks to fit one line and never wraps; covers grow with the text, one size for every amount.
- Cards stack and quick actions become rows (shipped). Document rows put the mark and the date under the type.
- Icons don't grow.

---

## 5. Keyboard and screen reader

**Tab order, portal:** skip link → top bar → notices → Issue document → Record without document → Choose file → (Show all) → each account: row, Add → Show → Needs you, group by group: Show all, then its rows → the one-line groups → Show all and rows of documents → of customers. On a phone browser it is the same.

| Part | Says / does |
|---|---|
| Sections | each is a `section` named by its heading; `h1` Home, `h2` sections and lane cards, `h3` review groups. Phone: `Semantics(header: true)` |
| Account row | button, `aria-expanded`: "Mastercard 7730, Late, Due 10 December". Late is inside the name, not only beside it |
| Add | "Add statement, Mastercard 7730" |
| Show all | names its list |
| Day grid | `group` named Statement day of the month; `aria-pressed` on the chosen day; arrows move, Tab leaves; Escape closes and returns to the row |
| Covers | one button with Show, `aria-expanded`; the covers are `aria-hidden` and out of the Tab order while hidden (a press still works) |
| Shown | button says Hide; focus stays; figures are **not** announced, someone may be listening. Next Tab reaches Income, then Expenses |
| Failure | "Couldn't load" in `role="status"` |
| Added statement | the upload's own toast; the row's new line is not announced twice |
| Escape | closes the top thing only: drawer, then day, then figures |

Phone app: while hidden the figures are not in the tree at all. iPad: start column, then end column.

---

## 6. States

| Part | States (wireframe) |
|---|---|
| Lead | issue · add income (`elsewhere`, `norights`) · receipt (`personal`, `signedout`, `staff`) |
| Receipt | idle · file over the page (`drag`) · refused (existing words) · Reading… |
| Statements | none (`nostmt`) · due today (`due`) · day passed (`past`) · late · six accounts (`many`) · to confirm · added · off · loading · day open · all accounts drawer |
| Needs you | `busy` · few (`receipts`) · `clear` · absent (`new`) · loading |
| Recent | filled · supplier only · absent · loading · failed (`error`) |
| Figures | hidden · opening · shown · failed (`figerr`) · absent |
| Page | new + Get started · signed out · staff · personal · offline (app) · Record sheet (app) · largest text (app) |

Loading: actions are real from the first frame; lists are `Skeleton` rows of their final size after 400 ms. A failed section is one row with Try again. Nothing here asks "are you sure?"; undo stays where it is today.

**Analytics:** `plan.md`, "Analytics, one contract", is the source. When they fire: `home_add_action` when an action starts; `statement_day_set` when a day or Automatic is saved; `home_figures_revealed` on Show, not on a retry; `home_figures_hidden` once per hide, with how.

---

## 7. Copy deck (approved with the pick, 2026-12-17)

Checked with `arabic_deslop.py`: two prompts, both kept (the date range dash and the shadda in «يُرسَل»). Second-model pass and Hebrew native read: not done.

| Key | en | ar | he | |
|---|---|---|---|---|
| issue.title | Issue document | إصدار مستند | הפקת מסמך | exists |
| issue.why | A quote, invoice or receipt for a customer | عرض سعر أو فاتورة أو إيصال لزبون | הצעת מחיר, חשבונית או קבלה ללקוח | new |
| record.noDocument | Record without document | تسجيل بلا مستند | רישום ללא מסמך | MUT-2132 |
| receipt.title | Add receipt | إضافة إيصال | הוספת קבלה | exists |
| receipt.why | A receipt or invoice from a supplier | إيصال أو فاتورة من مورّد | קבלה או חשבונית מספק | new |
| receipt.drop | Drop documents here | أفلت المستندات هنا | גררו מסמכים לכאן | exists |
| receipt.choose / photo | Choose file / Take a photo | اختيار ملف / التقاط صورة | בחירת קובץ / צילום תמונה | exists |
| statement.title | Add statement | إضافة كشف حساب | הוספת דף חשבון | ar changed |
| statement.why | From your bank or card company | من البنك أو شركة البطاقة | מהבנק או מחברת האשראי | new |
| statement.next | Next {d} | التالي {d} | הבא: {d} | new |
| statement.added | Added {a} · Next {d} | أُضيف {a} · التالي {d} | נוסף ב-{a} · הבא: {d} | new |
| statement.due / dueToday | Due {d} / Due today | موعده {d} / موعده اليوم | מועד: {d} / מועד: היום | new |
| statement.late | Late | متأخر | באיחור | exists |
| statement.day | Statement day of the month | يوم الكشف في الشهر | יום דף החשבון בחודש | new |
| statement.auto | Automatic · {n} | تلقائي · {n} | אוטומטי · {n} | new |
| income.title | Add income | إضافة دخل | הוספת הכנסה | exists |
| income.why | Cash or a transfer you received | نقد أو تحويل استلمته | מזומן או העברה שקיבלתם | new |
| needs.title | Needs you | يحتاجك | לטיפולך | glossary |
| needs.clear | Nothing needs you right now | لا شيء بانتظارك الآن | אין כרגע דבר הדורש טיפול | exists |
| review.expenses | Expenses to review | مصاريف للمراجعة | הוצאות לבדיקה | new |
| review.income | Income to review | دخل للمراجعة | הכנסות לבדיקה | new |
| review.unknown | Income or expense? | دخل أم مصروف؟ | הכנסה או הוצאה? | exists |
| review.statements | Statements to review | كشوف للمراجعة | דפי חשבון לבדיקה | new |
| rows | {n} rows | {n} سطر | {n} שורות | plural forms at the copy ticket |
| overdue.title | Customers overdue | زبائن متأخرون في الدفع | לקוחות באיחור | en changed |
| recent.documents / customers | Recent documents / Recent customers | آخر المستندات / آخر الزبائن | מסמכים אחרונים / לקוחות אחרונים | new |
| recent.fromSupplier | From a supplier | من مورّد | מספק | new |
| month.title | This month | هذا الشهر | החודש הזה | exists |
| month.private | Hidden so people near you don't see it | مخفي كي لا يراه من بجانبك | מוסתר כדי שאנשים לידכם לא יראו | new; he is Basel's |
| month.show / hide | Show / Hide | إظهار / إخفاء | הצגה / הסתרה | exists |
| showAll | Show all | عرض الكل | הצגת הכל | glossary; replaces See all |
| failed / retry | Couldn't load / Try again | تعذّر التحميل / حاول مجددًا | לא ניתן לטעון / נסו שוב | exists |

Issued / To issue / Bills due / Needs receipt / Books check and the missing-field words are the existing strings. Glossary rows to add: this-month, show / hide, statement-day, recent-documents, recent-customers, the four review names. "From a supplier" and not "Received": Received means money in this product.

---

## 8. Decisions

| # | Decision | Principle | Research |
|---|---|---|---|
| 1 | Actions lead, what waits is beside them, recent things below | Starts where they are; Wayfinding | QuickBooks: actions first |
| 2 | The button is the Issue section's title; its purpose line sits above | Simplicity | MUT-2140 A |
| 3 | Statements are rows in one section, the date as plain text | No clutter | Dext opens with the account chosen |
| 4 | A passed day looks like a due day; only Late gets a mark | Status only when wrong | Basel, 2026-12-17 |
| 5 | The day opens in the row | Proximity | Point: each card has its own day |
| 6 | Four named review groups, the rest as bare lines | Grouping; direct labels | pilot comment |
| 7 | Covers have one size and no digits behind them | Responsibility (privacy) | Revolut's blur shows the number's length |
| 8 | Space for the figures is reserved | Spatial consistency | |
| 9 | Hiding is faster than showing; leaving is instant | Purpose | |
| 10 | The lane stays in view, and moves only to show its foot | Spatial consistency; Agency | `.hp-client-book-side` |
| 11 | The name shortens, the digits don't | Direct labels | |
| 12 | Empty sections are not drawn | Calm | Xero's crowded dashboard |

## 9. /apple-design pass on A

| Finding | Principle | Result |
|---|---|---|
| With the lane held, an opened day ran below the window and couldn't be reached | Agency; Spatial consistency | the foot rule in §3.1 |
| A shortened account name hid the four digits, the only thing that tells two accounts apart | Wayfinding | digits never shorten |
| The VAT line lost its date on a phone | Says what's needed | those lines wrap |
| At the largest text a figure is wider than the phone | Typography, Dynamic Type | shrinks to one line, never wraps |
| At the largest text the four digits split over two lines | Typography | kept together |
| Three late accounts and a fourth behind Show all | Responsibility | every late one shows |
| Escape closed the figures behind an open drawer | Familiarity | top thing first |
| Late sat beside the row's button, so a screen reader met it after the fact | Accessibility | part of the row's name |
| Portal has no tonal button; outlined everywhere would make a late row look like a later one | Hierarchy | `tonal` variant |
| Show must be reversible halfway; no bounce | Interruptibility; overshoot only after a flick | kept |
| One filled button on the page in every state | Simplicity | kept |
| On a phone browser what waits starts below the first screen | Starts where they are | not applied, §11 |

Not checked: VoiceOver or TalkBack, a real iPad, a real device at the largest text.

## 10. Rules this design touches
- **No totals on Home:** holds in every first frame; the reveal is the exception (ADR-641). `DESIGN.md:141` and `home.yaml` `waiting` need it written in.
- **No explainer hints:** the privacy line is the approved exception and leaves once the figures show.
- **One space and one purpose line per action:** Record without document has neither, because MUT-2140 makes it text beside Issue.
- **Breakpoints:** none added.

## 11. For Basel, once (not applied)
1. **Phone browser: put This month after Needs you?** *Recommended yes.* With one late account, Needs you starts 658 to 749 px down a 760 px screen, under the bottom bar; with three it starts lower still. Swapped, it starts near 480 and shows in the first screen. The phone app already puts Needs you first. Costs: the figures are one scroll away in a phone browser.
2. **Account numbers: "Visa 4821" as drawn, or "Visa •••• 4821" as everywhere else in the product?** *Recommended as everywhere else.* Costs: about 40 px of name on a narrow row.

For his information: in the picture he picked from, the phone app's quick actions sat four in a row and document rows led with the customer. The shipped app has them two by two, and leads with the document type. The build leaves both as shipped.

## 12. For the moments-designer

| Asset | Where | Ticket | Blocks? |
|---|---|---|---|
| `[D? icon: card]` | account rows | MUT-2090 (portal), MUT-2164 (phone) | **yes**, as drawn |
| `[D? icon: bank]` | account rows | MUT-2090, MUT-2164 | **yes**, as drawn |
| `[D? motion: how the cover lifts]` | This month | MUT-2146, MUT-2166 | optional; §4.7 stands alone |
| `[D? still: cover pattern]` | This month | MUT-2146, MUT-2166 | optional; plain bars stand alone |

- One pair of icons serves both, 24 px grid, the set's 2 px stroke; symbols, so they never mirror.
- The two tickets wait for the picked icons. Only if Basel answers "Not needed" do the rows lose the slot, and the name starts at the row's edge.
- Moments pass (2026-12-17): `card` and `bank` ordered (`state/claude-design/MUT-2131-business-home/`). The optional motion and pattern are **not** ordered: §4.7 is complete, and a texture would look like a number behind glass.
- MUT-2135, MUT-2145, MUT-2165, MUT-2088, MUT-2163, MUT-2092: nothing needed.
- Already in both sets: receipt, statement, visibility, visibility-off.
- No asset: haptic (one light tap on Show, MUT-2166), no sound, no art for "Nothing needs you".
- Not ours: quote, transaction invoice, issue document, suggested (MUT-2132).

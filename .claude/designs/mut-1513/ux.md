# MUT-1513 planning family: UX, IA and flows (MUT-1514)

**Epics:** MUT-1513 (base + monthly budget), MUT-2292 (cash flow), MUT-2293 (year plan), MUT-2294 (project budgets), MUT-2295 (export), MUT-2296 (phone, later).
**Author:** epic-ops ux-architect, 2026-12-19. **Status:** Basel picked **A** on 2026-12-19, adding: *"A for one place for editing/creating/managing, and could think about woven in for read-only after a budget is APPROVED or expense is set"*. This document is now the refinement of A. Items marked *decided by Basel 2026-12-19* need his eye; nothing UI is coded before he approves the refined page.

## What changed since the pick

1. **A is the default** on the wireframe page; B and C stay behind the switch for the record. A's card reads "Basel's pick".
2. **Budget status Draft → Approved (new).** A budget is built and edited only on the Budget page. It starts as a **Draft** (a butter chip beside the year, an **Approve** button as the page's primary action). Approve makes it the profile's live budget, with an Undo toast. Drafts show nowhere else (no glimpses, no Moments, no mail, no Reports). New frame **1b** with four states: owner's draft, draft prepared by the accountant, approved, editing after approval.
3. **Who approves** (*decided by Basel 2026-12-19*): anyone who can edit (owner, co-owner, accountant with a write grant). A draft prepared by an accountant says so in one line ("Prepared by accountant Samer · 18 Dec"); the owner gets one notification that it is ready.
4. **Editing an approved budget** edits it in place, applied from the current month, with no re-approval. Earlier months keep what was approved (plan vs actual history doesn't move); "Change earlier months" is one level deeper in the line drawer, and every change lands in the line's History. Reason this over re-approval: the budget is a working tool edited mid-month (an ad push, a new hire); a re-approval gate for each line change is a confirm-in-disguise (Agency: undo over confirm) and would leave the live budget stale. The one case that does make a new draft: building next year, or "Start over", while the approved one stays live until the new one is approved.
5. **Draft months show the budget only.** A draft built in December for next year had empty Spent and Remaining columns and ₪0 cards; they're gone (apple-design pass, Simplicity). The month view shows Spent/Remaining once a month has started.
6. **Read-only glimpses woven in (from B), approved budgets only, only where a line exists.** Three glimpse frames (6, 7, 8): Expenses by category, Income › Invoices plus a customer page, the project page. Each is a quiet figure, red only when over, with one link to the right tab in A. List per epic in §3.7.
7. **Project budgets keep their own Study → Approved**; a Study shows only in Budget › Projects, never on the project page.
8. **Arabic «موازنة المشروع»** replaces the one «ميزانية مشروع» that was on the page, so one word runs through (still pending the word decision).
9. The `/apple-design` pass over A + glimpses is §9 (13 findings, each naming its principle; two changed the page).
**Wireframes:** `wireframes/index.html` (one page: alternatives A/B/C, ar/en/he, light/dark, five frames, states per frame). Desktop portal only: the phone is MUT-2296 (Basel, 2026-12-19).
**Inputs:** `plan.md` (shape, plan-line model, limits, question sets; Basel's decisions are settled and not reopened here), `research.md`, the six Jira epics, `DESIGN.md`, `docs/i18n/glossary.md`, memory rules listed at the end.

All copy below is **DRAFT** until it goes through `arabic-copy-pass` (ar) and `/slopmonster` (en), and Basel or a native reviewer approves it.

---

## 0. Word problems found before drawing (read first)

These come from the glossary and change what plan.md and the epics call things.

| Problem | Source | What the wireframes do |
|---|---|---|
| **"Plan" is taken.** In English "Plan" is the subscription plan (glossary `plan`, G5); in Arabic «خطة» is a *replaced* word the i18n lint flags. A screen called "Plan" next to "Change plan" reads as billing. | glossary G5, rule 13 | The place and the object are called **Budget / الموازنة / תקציב**. "Plan line" stays a code word; on screen a line is **بند / Line / סעיף**. The year view is **السنة / Year / שנה**. |
| **Arabic word for budget.** «الميزانية» is also the balance sheet (الميزانية العمومية) to accountants. | plan.md open question 4, research §4 | **«الموازنة»**, marked *decided by Basel 2026-12-19* in the wireframe legend. Personal profiles use the same word (one wording per term, ADR-567). Fallback if Basel prefers it for personal: «الميزانية الشهرية» on personal only. |
| **✦ is "More", not "Special features".** Basel renamed it 2026-12-10 (epic cross-ref D5); the glossary lists «ميزات خاصة» / "Special features" as replaced words. The shipped i18n (`hosted.special.label`) still says «ميزات خاصة», so the rename itself is pending a sweep. | glossary row `more` | Entry is **✦ المزيد › الموازنة / ✦ More › Budget / ✦ עוד › תקציב**. plan.md and MUT-1513 still say "✦ Special"; fix them on the next edit. |
| **"Left" is a replaced word.** MUT-1513 says "budgeted vs spent vs left", "left over this month". | glossary `remaining` | Column is **المتبقي / Remaining / נותר**. |
| **Transfers.** «تحويل» already means currency conversion and bank transfer (glossary). | glossary `base-currency-amount`, `bank-transfer` | No verb at all: the group is **بين ملفاتك / Between your profiles / בין הפרופילים שלך**, a row reads «إلى: شخصي / To: Personal / אל: אישי». |
| **Advances and Bituah Leumi** have no glossary rows. | glossary | Draft «مقدّمات ضريبة الدخل / Income-tax advances / מקדמות מס הכנסה», «التأمين الوطني / Bituah Leumi / ביטוח לאומי». Need rows. |
| **Customer side.** Business customers are «زبون», never «عميل». | memory `feedback-arabic-zabon-vs-ameel` | Used throughout («زبائن جدد»). |

New glossary rows this family needs (same change as the first string, ADR-567): budget, line (budget line), target, billed-vs-target, cash flow, lowest balance, floor, what if, included, study, approved, phase, hours × rate, profit, most cash needed, between your profiles, income-tax advances, Bituah Leumi, not every month, every month, new customers (estimate).

---

## 1. Information architecture

### 1.1 Objects and their names

| Object | ar | en | he | Home (where it is seen and edited whole) |
|---|---|---|---|---|
| Budget (the plan for one profile, one financial year) | الموازنة | Budget | תקציב | The Budget page (`/p/$id/budget`), the only place it is built, edited or approved |
| Budget status | مسودة · معتمدة | Draft · Approved | טיוטה · מאושר | The Budget page header (Draft chip + Approve; nothing when approved) |
| Glimpse (read-only budget figure on another page) | — (no name on screen) | — | — | Not an entity: it has no home of its own; its link opens the line's tab in Budget |
| Line (plan line) | بند | Line | סעיף | The line drawer (`?budgetLine=<id>`), opened from any row that shows it |
| Monthly view | الشهر | Month | חודש | Budget › Month |
| Year view (targets and costs) | السنة | Year | שנה | Budget › Year |
| Cash flow | التدفق النقدي | Cash flow | תזרים מזומנים | Budget › Cash flow |
| Project budget | موازنة المشروع | Project budget | תקציב פרויקט | Budget › Projects + the project's own page (after MUT-1462) |
| Target (sales per month) | الهدف | Target | יעד | Year view |
| Opening balance of an account | الرصيد (+ date) | Balance | יתרה | Profile settings › Payment accounts (the account's home); editable from Cash flow › Balances |
| What-if | ماذا لو | What if | מה אם | Cash flow, never saved |
| Question set | أسئلة (set names below) | Questions | שאלות | Builder; later Budget › ⋯ › Questions |
| Financial-year start | بداية السنة المالية | Financial year starts | תחילת שנת הכספים | Profile settings › Business details |

Note: "project budget" in Arabic follows the same word: **«موازنة المشروع»** (button «+ موازنة مشروع»). If Basel picks «الميزانية» instead, every string here switches with it.

**Required vs optional on each entity** (memory `feedback-entity-home-nudge-rule`):
- Line: name, direction, amount, currency, months are required (the drawer can't save without them). Category, customer, cash terms, note are optional and never asked mid-flow.
- Account balance: amount and date required; nothing pops up when missing. A missing or stale balance shows only on Cash flow (one chip on that row, one banner line) and, at most, as one Home to-do count ("1 balance to update") if Basel wants it: *not drawn, pending*, since the warnings decision said no Home count for warnings. Recommendation: no Home count.
- Project budget: contract value and one phase required; hours, rates and other costs optional.

### 1.2 Where it lives

**Picked: A.** Everything below for B and C is kept for the record. Glimpses (from B) are read-only and appear only for an approved budget; see §3.7.

#### Per alternative (as shown before the pick)

| | A · One place (recommended) | B · Woven in | C · Money ahead |
|---|---|---|---|
| Entry | ✦ More › Budget (a new row under Reports) | Expenses › Budget tab; Income › Targets tab; Reports › Cash ahead tab; project page › Budget tab | ✦ More › Budget |
| Route | `/p/$id/budget` with `?view=month|year|cash|projects` | `/p/$id/expenses?tab=budget`, `/p/$id/receivables?tab=targets`, `/p/$id/reports?tab=cash`, `/p/$id/projects/$pid?tab=budget` | `/p/$id/budget?layers=out,in,cash,proj&month=3` |
| The budget's own home | the page | profile settings › Budget section (year, start month, question sets, all lines) | the page |
| Personal profile | same page, Month only, no tabs | Expenses with bars | strip with the Expenses layer only |
| Pill | unchanged (Home · Income · Expenses · Customers) | unchanged, Income gets a 6th tab | unchanged |

### 1.3 Entry points (all alternatives)
- ✦ More › Budget (A, C) or the tabs (B). Hidden when the switch is off or the person has no right (Starter taste counts as a right).
- **Moment / push** (MUT-2292): "Cash below 0 on 13 June" opens Cash flow scrolled to that date. One per shortfall, inside the moments budget.
- **Monthly summary mail** (MUT-535): one section "Next 3 months" with the lowest balance and the over-budget lines; links to Month and Cash flow.
- **Accountant desk**: Client books › client › Budget (same page, write grant = full edit, read grant = read only).
- **Quote accepted** (MUT-1975): on a Study project, the accept moment offers "Approve the project budget" (a line in the existing success toast, not a new dialog).
- Never Home: no totals, no count, no strip (memory `feedback-no-totals-on-home`, Basel's warnings decision).

### 1.4 What links to what
Every amount on a budget page is a door to its records: a line opens its drawer; a "Spent" cell opens the expenses behind it (Expenses filtered by category and month); a cash-flow source row in "Included" opens that list (To collect, Bills, Cheques…); a point on the chart opens the day's items. A project row opens the project budget; its quote opens the quote.

---

## 2. Journeys

**First time (December, building next year).** Rana opens ✦ More › Budget on 19 December. The page is never a blank grid: the builder drawer is already open over it, with 13 lines suggested from her last 12 months (rent, payroll from employees, software in USD, VAT from her VAT periods, insurance in January, the Al-Diwan retainer from its agreement). Question sets sit closed under them. She unticks one, edits one amount, presses Add 13 lines. The Month tab appears filled. (Principle 2, nothing to set up; research: Float and YNAB start from data, Agicap's mapping is the trap.)

**Month 2 (mid-March).** The monthly summary mail says Ads are over by ₪320 and cash is lowest on 13 June. She opens Month: one red chip on Ads, nothing on the lines that are fine (status only when wrong). The thin pace tick on each bar shows where she would be at an even pace. She moves on. (Principle 5, calm.)

**A shortfall appears (April).** A new ₪18,000 supplier bill due 13 June pushes cash below zero. A Moment arrives once: "Cash below 0 on 13 June". She opens Cash flow, turns on "Open quotes" in What if to see if the two quotes would save it, then calls the supplier. Nothing she toggled is saved. (Float's breach date as the headline; what-ifs never write.)

**Year end (December again).** Budget › 2028 offers "From 2027": every line copied with actuals as the suggestion, targets from 2027 billed per month (+/- % on the whole). (Rivhit's "from past average", Xero's copy actuals.)

**Before a bank meeting.** Her accountant (write grant) opens the client book › Budget, adjusts two lines (each edit carries a small accountant icon on the line, the text behind it), and exports a PDF and Excel (MUT-2295). Share link with PIN for the bank.

**Bidding on a project.** A co-op asks for a rebrand. She creates a project (MUT-1462), opens its budget, enters ₪86,000, three dated phases and hours × rate. The study shows 63% profit but cash ₪13,100 below zero on 13 June because the co-op pays שוטף+60. She drafts the quote with a 30% advance instead. The quote is accepted; the accept toast offers Approve; the project's lines start counting.

---

## 3. Flows and edges

### 3.0 Draft → Approved (MUT-1513)
1. The builder's "Add N lines" writes a **Draft** budget for the chosen financial year. The page shows the Draft chip and **Approve** (primary) in the header; Export stays a text link.
2. While Draft: every Budget tab works as a preview (Month shows budget only until a month has actuals; Year, Cash flow, Projects work). Nothing outside the Budget page reads a draft.
3. **Approve** (owner, co-owner, or accountant with a write grant; *decided by Basel 2026-12-19*) → the chip leaves, toast "2027 budget approved" with Undo (10 s). From then: glimpses appear, the monthly mail and Moments use it, cash-flow warnings include its lines.
4. **Accountant-prepared draft:** a one-line info banner "Prepared by accountant Samer · 18 Dec" on the owner's Budget page; the owner gets one notification ("Samer prepared the 2027 budget") through the existing notification channel. No Home count, no badge on ✦ More.
5. **Edit after approval:** a line's drawer has **Applies from** (default: the current month), **Earlier months** (read only, with "Change earlier months" one level in), and **History** (approved by, changed by, with dates). Saving changes the live budget at once. Delete confirms in place.
6. **Next year:** building 2028 creates a 2028 Draft; 2027 stays live. Two budgets of different years can coexist (one draft, one approved); a year has at most one budget.
Edges: Starter's line cap counts draft lines; Undo after Approve returns it to Draft; a read-only accountant sees the Draft chip but no Approve; export of a draft is allowed and the file says Draft (MUT-2295, *decided by Basel 2026-12-19*); switching the financial-year start with a draft open re-maps its months (with Undo).

### 3.1 Builder (MUT-1513)
1. Open Budget for a profile with no budget for the current or next financial year → the builder drawer opens over the page (A, B) or the side panel beside the live strip (C). Year defaults: the current financial year if more than 3 months remain, else the next.
2. Sections: **From the last N months** (expense categories with a monthly average), **Not every month** (inferred repeats: VAT by period, insurance, Arnona), **Income** (agreements and retainers; repeat documents), **Questions** (sets, closed unless history is thin).
3. Each suggestion: a checkbox (on), the name, the amount field, the source behind a small icon (memory: source notes behind an icon).
4. Add N lines → toast "13 lines added" with Undo → the Month view.

Edges:
| Case | Behaviour |
|---|---|
| Rich history (≥ 3 full months) | Suggestions on; question sets closed (the switch is visible). |
| Thin history (1–2 months) | Heading says "From the last 2 months"; fewer suggestions; the first two business sets (Team and payroll, Taxes and fees) open. Known answers arrive pre-filled with the "known" icon. |
| No history | No suggestion sections; sets open; every answer field empty with the placeholder "About how much a month?"; a `[D? still]` slot for an empty-state illustration if the moments pass wants one. |
| Personal profile | Personal sets only (Home and living, Transport, Family and kids, Expected income); no VAT, no payroll. |
| Several currencies | Each suggestion keeps the currency it was spent in (software in $). The answer field's currency picker defaults to the profile's. |
| Starter at the cap | Counter "15/15 lines · Starter" in the footer with Change plan; suggestions past 15 are dimmed and can't be ticked. Existing lines can still be edited. |
| Accountant, write grant | Same builder. Lines carry the accountant icon. |
| Accountant, read grant | No builder; the page says Read only. |
| Switch off | No ✦ row, no tabs, deep links go to Home. |
| Leaves mid-way | The drawer is a draft: closing keeps the ticks for this session (URL key `?budgetBuilder=1`). Nothing is written until Add. |
| Undo | Toast Undo removes the added lines in one go. |

### 3.2 Monthly budget (MUT-1513)
Rows grouped **Income · Every month · Not every month · Between your profiles**. Columns: Budget, Spent (or Collected / Received), Remaining. A bar per row with a pace tick on every-month rows. Month switcher ‹ ›. Currency switch only with more than one currency: **All in ₪ · ₪ · $**; All in ₪ shows each line converted with the rate line "$1 = ₪3.65 · Bank of Israel · 13 Mar 2027" (ADR-004).
Edges: over budget → one red chip on that row ("Over by ₪320"), nothing elsewhere; a yearly line outside its month doesn't show; a transfer is never in the totals; a line removed → toast with Undo; read-only → lock note, no actions; a month with no expenses yet → bars empty, no message.

### 3.3 Year (MUT-2293)
KPIs: target for the year (per currency), billed to date vs target (%), known customers vs new customers share. A 12-month bar chart (target dashed, billed filled, current month solid). A grid: Sales (by input, each with its method under the name) and Expenses, months as columns, year total.
Add sales drawer: five ways as a segmented control (Per month · Per customer · Units × price · From last year · New customers); each shows a mini preview of the 12 months. Per customer pre-fills from the agreement; New customers suggests the average first sale from last year (behind an icon).
Edges: a planned sale becomes real when an invoice matching it (customer or category, month, currency) is issued: the target stays, "billed" fills (Float's placeholder replaced). Financial year not starting in January → months start at the profile's start month.

### 3.4 Cash flow (MUT-2292)
Headline: **Lowest balance ₪9,400 · 13 Jun**, per-currency lows beside it; if any point goes below the floor, a red chip first: **Below 0 on 13 Jun**. Chart: weekly balance for 12 months from today, floor line, today line, lowest point marked; time runs in the reading direction (right to left in Arabic and Hebrew). Currency switch All in ₪ · ₪ · $. Side: **What if** (customers pay late N days, prefilled from their real average days late behind (i); sales −%; expenses +%; one big purchase; open quotes), **Included** (each source with a count, opens its list; quotes "Not counted"), **Balances** (each account with amount, as-of date, Update, counted switch).
Edges:
| Case | Behaviour |
|---|---|
| No balance typed | Headline replaced by "Add balances" with the accounts listed; the chart starts at 0 with known items only. |
| Stale balance (> 30 days) | Chip on that account row ("70 days ago") + one banner line "1 balance older than 30 days" that jumps to it. |
| Account excluded | Its line leaves the total; the row stays with the switch off. |
| What-if on | The base curve turns grey, the what-if curve dashed; Reset appears; leaving the page drops it. |
| Starter | 3 months drawn, the rest hatched; "3 months · Starter · Solo 12" with Change plan. |
| Card | Shows the next statement's amount due on its date (outflow), not a balance. |
| Several currencies | Each currency has its own curve (switch); All in ₪ adds them at today's rate with source and date. A currency can go below zero while the total doesn't: the per-currency lows next to the headline make that visible. |
| Read-only accountant | What-ifs still work (they save nothing); Update and switches are hidden. |

### 3.5 Project budget (MUT-2294, after MUT-1462)
KPIs: contract value, costs, profit (%), most cash needed (and when). Phases as dated bars with the payment each releases. Hours × rate per person (plan only), other costs. In Study: **With this project** switch shows the profile's cash curve with and without it, the lowest balance with it and without it. Approve opens a drawer with the four ways (accepted quote preselected when one exists, signed agreement, upload a signed file, approve manually). Approved: the banner says how ("Quote 0142 accepted · 2 Apr"), an Actual column appears for money (never for hours until Mthool).
Edges: a study never changes totals outside its profile (Reports' Glance, the monthly mail, export unless chosen); two studies preview one at a time; approving by quote seeds the income lines from the quote; un-approving (manual only) returns it to Study with Undo.

---

### 3.7 Read-only glimpses (approved budgets only)

Rules for every glimpse: it exists only when the profile has an **approved** budget for the month shown and a **line** for that thing; it is read only; it is a quiet figure ("of ₪1,100") next to the number the page already shows, red only when over (status only when wrong); one link per page section to the exact Budget tab and month, never a link or chip per row; no explainer text; never on Home; nothing for drafts or Study projects.

| # | Where | What it shows | Ships in | Notes |
|---|---|---|---|---|
| G1 | Expenses › By category (business and personal) | On a category row with a line: muted "of ₪1,100" before the spent amount; over → red chip "Over by ₪320" instead. Header link **Budget ›** → Budget › Month, same month. | **MUT-1513** | Rows with no line are unchanged. Yearly lines show only in their months. |
| G2 | Income › Invoices | One line above the list: "Target · March ₪22,600 of ₪47,900" + **Year ›**. No emphasis (being under target mid-month isn't wrong; the monthly mail reports a missed month). | **MUT-2293** | Billed is what the target is compared with, so only the Invoices tab carries it. |
| G3 | Customer page (only with a CUSTOMER line) | One card next to To collect: "Expected 2027 ₪42,000 · Billed ₪10,500 · Year ›". | **MUT-2293** | |
| G4 | Project page (Approved projects only) | One card: Costs ₪6,300 of ₪31,700 · Expected profit ₪54,300 (63%) · **Edit in Budget ›**. Red chip only when costs pass the budget. | **MUT-2294** | A Study never shows here. |

**Left out, and why:**
- **Home** (no totals rule; the warnings decision said no Home count).
- **Cash anywhere outside Budget › Cash flow** (Reports, the Glance, payment accounts): a forecast is a whole picture with its "Included" list; a lone number elsewhere would be the silently wrong forecast research warns about. Moments and the monthly mail carry the warnings.
- **The expense drawer while logging** ("₪460 left in Fuel"): it would interrupt the logging flow (entity-home rule: flows stay lean). Basel's "or expense is set" may have meant this; *decided by Basel 2026-12-19*, easy to add to MUT-1513 later as a muted line under the category field.
- **Supplier pages:** plan lines have no supplier, so there is nothing to show.
- **Income › To collect / Collected:** one income glimpse is enough (G2).
- **Personal profile's planned transfer** ("From Rana Studio ₪9,000"): the person moves it themselves; no page needs it.
- **Payment accounts:** the account's balance and as-of date are the account's own data, so they are editable on its home (profile settings › Payment accounts) as well as in Cash flow › Balances (MUT-2292). That's an entity home, not a glimpse; *decided by Basel 2026-12-19* because it is the one budget-related edit outside the Budget page.

## 4. State inventory (per screen)

| Screen | States |
|---|---|
| Budget page (A) | Draft (chip + Approve) · Draft prepared by accountant (banner) · Approved (no chip) · Approved, Undo toast · next year's draft beside a live year · switch off (absent) · no budget yet (builder open) · normal · read only · Starter near cap (counter) · Starter at cap · loading (skeleton rows) · error (one banner, Retry) · offline/signed out (local mode: works over IndexedDB like the rest of the portal) |
| Builder | rich · thin · none · personal · Starter at cap · saving (primary busy) · added (toast + Undo) |
| Month | normal · over on some rows · several currencies (All in ₪ / ₪ / $) · personal · read only · empty month · line removed (toast) |
| Year | target vs billed · no targets yet (Add sales) · add sales drawer × 5 ways · financial year ≠ January |
| Cash flow | no balances · normal · below floor · stale balance · what-if on · per currency · Starter 3 months · read only |
| Project budget | Study (preview on/off) · approve drawer · Approved (actual column) · over budget on a cost (one chip) |
| Line drawer | new · edit · transfer (both profiles named) · read only · delete (in-place confirm) |

---

| Line drawer (approved) | Applies from · Earlier months (read only) · Change earlier months · History |
| Glimpse G1 | none (no approved budget or no line) · quiet "of …" · over (red chip) · personal |
| Glimpse G2 / G3 | none · quiet line or card |
| Glimpse G4 | none (Study, or no budget) · quiet card · costs over (red chip) |

## 5. Copy deck (DRAFT, needs arabic-copy-pass and /slopmonster)

| Key | ar | en | he |
|---|---|---|---|
| budget | الموازنة *(Basel 2026-12-19)* | Budget | תקציב |
| view.month | الشهر | Month | חודש |
| view.year | السنة | Year | שנה |
| view.cash | التدفق النقدي | Cash flow | תזרים מזומנים |
| view.projects | المشاريع | Projects | פרויקטים |
| col.budget | الموازنة | Budget | תקציב |
| col.spent | المصروف | Spent | הוצא |
| col.collected (business) | محصَّل | Collected | התקבל |
| col.received (personal) | المستلَم | Received | התקבל |
| col.remaining | المتبقي | Remaining | נותר |
| group.every | كل شهر | Every month | כל חודש |
| group.some | ليس كل شهر | Not every month | לא כל חודש |
| group.between | بين ملفاتك | Between your profiles | בין הפרופילים שלך |
| line.to | إلى: {profile} | To: {profile} | אל: {profile} |
| line.from | من: {profile} | From: {profile} | מ: {profile} |
| over | تجاوز {amount} | Over by {amount} | חריגה {amount} |
| allBase | الكل بالشيكل | All in ₪ | הכול בש״ח |
| rate | {rate} · {source} · {date} | same | same |
| addLine | + بند | + Line | + סעיף |
| lineRemoved | حُذف بند «{name}» | Line “{name}” removed | הסעיף „{name}” נמחק |
| undo | تراجع | Undo | ביטול |
| builder.title | الموازنة {year} | {year} budget | תקציב {year} |
| builder.fromMonths | من آخر {n} شهرًا | From the last {n} months | מ-{n} החודשים האחרונים |
| builder.add | إضافة {n} بندًا | Add {n} lines | הוספת {n} סעיפים |
| builder.perMonth | شهريًا | / month | לחודש |
| builder.questions | أسئلة | Questions | שאלות |
| builder.questionsHelp (i) | شغّل مجموعة لتجيب عن أسئلتها. الجواب يصبح بندًا شهريًا. | Turn a set on to answer its questions. Each answer becomes a monthly line. | הפעל קבוצה כדי לענות על השאלות שלה. כל תשובה הופכת לסעיף חודשי. |
| builder.howMuch | كم شهريًا؟ | About how much a month? | כמה בערך בחודש? |
| source.employees (icon) | من الموظفين | From employees | מהעובדים |
| source.vatPeriod (icon) | من فترة التقرير | From the VAT period | מתקופת המע״מ |
| source.agreement (icon) | من الاتفاق | From the agreement | מההסכם |
| source.known (icon) | معروف من سجلاتك | Known from your records | ידוע מהרשומות שלך |
| source.accountant (icon) | عدّله المحاسب {name} · {date} | Changed by accountant {name} · {date} | שונה ע״י רו״ח {name} · {date} |
| starter.lines | {used}/{cap} بندًا · البداية | {used}/{cap} lines · Starter | {used}/{cap} סעיפים · Starter |
| starter.cashMonths | {n} أشهر · البداية · Solo {m} | {n} months · Starter · Solo {m} | {n} חודשים · Starter · Solo {m} |
| changePlan | تغيير برنامج الاشتراك | Change plan | שינוי מסלול |
| readOnly | للقراءة فقط | Read only | לקריאה בלבד |
| sets (8) | السكن والبيت · المواصلات · أدوات العمل والبرامج · الفريق والرواتب · الضرائب والرسوم · التسويق · العائلة والأولاد · الدخل المتوقع | Home and living · Transport · Work tools and software · Team and payroll · Taxes and fees · Marketing · Family and kids · Expected income | בית ומגורים · תחבורה · כלי עבודה ותוכנות · צוות ושכר · מסים ועמלות · שיווק · משפחה וילדים · הכנסה צפויה |
| year.target | الهدف {year} | Target {year} | יעד {year} |
| year.billedToDate | المفوتَر · حتى اليوم | Billed · To date | חויב · עד היום |
| year.of | من {amount} | of {amount} | מתוך {amount} |
| year.known / year.new | زبائن معروفون / زبائن جدد | Known customers / New customers | לקוחות קיימים / לקוחות חדשים |
| sales.add | + مبيعات | + Sales | + מכירות |
| sales.title | مبيعات متوقعة | Expected sales | מכירות צפויות |
| sales.ways | مبلغ شهري · لكل زبون · وحدات × سعر · من السنة الماضية · زبائن جدد | Per month · Per customer · Units × price · From last year · New customers | סכום חודשי · לפי לקוח · יחידות × מחיר · מהשנה שעברה · לקוחות חדשים |
| sales.fields | كل شهر · نمو شهري · مواسم · وحدات شهريًا · السعر · تعديل · زبائن جدد شهريًا · متوسط أول بيع · شروط الدفع | Each month · Monthly growth · Seasons · Units a month · Price · Adjust · New customers a month · Average first sale · Payment terms | כל חודש · צמיחה חודשית · עונות · יחידות בחודש · מחיר · התאמה · לקוחות חדשים בחודש · ממוצע מכירה ראשונה · תנאי תשלום |
| terms.eom30 | جاري + 30 | EOM + 30 | שוטף + 30 |
| cash.lowest | أدنى رصيد | Lowest balance | היתרה הנמוכה ביותר |
| cash.below0 | تحت الصفر في {date} | Below 0 on {date} | מתחת ל-0 ב-{date} |
| cash.whatIf | ماذا لو | What if | מה אם |
| cash.reset | إعادة | Reset | איפוס |
| wi.late | الزبائن يدفعون متأخرين | Customers pay late | לקוחות משלמים באיחור |
| wi.lateHelp (i) | متوسط تأخيرهم اليوم: {n} يومًا | Their average today: {n} days late | הממוצע שלהם היום: {n} ימי איחור |
| wi.sales / wi.cost / wi.buy / wi.quotes | المبيعات · المصاريف · شراء كبير · عروض الأسعار المفتوحة | Sales · Expenses · Big purchase · Open quotes | מכירות · הוצאות · רכישה גדולה · הצעות מחיר פתוחות |
| cash.included | ما المحسوب | Included | מה נכלל |
| inc.* | للتحصيل · اتفاقات ودفعات متكررة · فواتير المورّدين · شيكات مؤجّلة · الرواتب · الضريبة والمقدّمات · بنود الموازنة · بين ملفاتك · المشاريع · عروض الأسعار | To collect · Retainers and repeat documents · Supplier bills · Post-dated cheques · Payroll · VAT and advances · Budget lines · Between your profiles · Projects · Quotes | לגבייה · ריטיינרים ומסמכים חוזרים · חשבוניות ספקים · שיקים דחויים · שכר · מע״מ ומקדמות · סעיפי תקציב · בין הפרופילים שלך · פרויקטים · הצעות מחיר |
| inc.notCounted | غير محسوبة | Not counted | לא נספרות |
| cash.balances | الأرصدة | Balances | יתרות |
| balances.help (i) | اكتب رصيد كل حساب في يوم معيّن. نكمل من دفعاتك ومصاريفك. | Type each account’s balance on a date. Your payments and expenses carry it forward. | הזן את היתרה של כל חשבון בתאריך מסוים. התשלומים וההוצאות שלך ממשיכים אותה. |
| balances.update | تحديث | Update | עדכון |
| balances.stale (chip) | قبل {n} يومًا | {n} days ago | לפני {n} יום |
| balances.staleBanner | رصيد واحد أقدم من 30 يومًا | 1 balance older than 30 days | יתרה אחת ישנה מ-30 יום |
| balances.nextStatement | الكشف القادم {date} | Next statement {date} | החיוב הבא {date} |
| project.study / approved / approve | دراسة · معتمد · اعتماد | Study · Approved · Approve | בחינה · מאושר · אישור |
| project.kpis | قيمة العقد · التكاليف · الربح · أقصى نقد مطلوب | Contract value · Costs · Profit · Most cash needed | שווי החוזה · עלויות · רווח · מקסימום מזומן נדרש |
| project.phases / hours | المراحل · الساعات × السعر · ساعات · السعر · التكلفة · الفعلي · تكاليف أخرى | Phases · Hours × rate · Hours · Rate · Cost · Actual · Other costs | שלבים · שעות × תעריף · שעות · תעריף · עלות · בפועל · עלויות נוספות |
| project.with | مع هذا المشروع | With this project | עם הפרויקט |
| project.without | دونه: {amount} · {date} | Without: {amount} · {date} | בלעדיו: {amount} · {date} |
| approve.ways | عرض سعر مقبول · اتفاق موقَّع · رفع ملف موقَّع · اعتماد يدوي | Accepted quote · Signed agreement · Upload a signed file · Approve manually | הצעת מחיר שהתקבלה · הסכם חתום · העלאת קובץ חתום · אישור ידני |
| approve.banner | عرض سعر {n} مقبول · {date} | Quote {n} accepted · {date} | הצעת מחיר {n} התקבלה · {date} |
| project.draftQuote | اقتراح عرض سعر | Draft a quote | טיוטת הצעת מחיר |
| push.shortfall | النقد تحت الصفر في {date} | Cash below 0 on {date} | המזומן מתחת ל-0 ב-{date} |
| mail.section | الأشهر الثلاثة القادمة | Next 3 months | שלושת החודשים הבאים |
| export | تصدير | Export | ייצוא |
| **New since the pick** | | | |
| status.draft | مسودة | Draft | טיוטה |
| budget.approve | اعتماد | Approve | אישור |
| budget.approvedToast | الموازنة {year} معتمدة | {year} budget approved | תקציב {year} אושר |
| budget.preparedBy | أعدّها المحاسب {name} · {date} | Prepared by accountant {name} · {date} | הוכן ע״י רו״ח {name} · {date} |
| source.accountantAdded (icon) | أضافه المحاسب {name} | Added by accountant {name} | נוסף ע״י רו״ח {name} |
| notify.draftReady | {name} أعدّ موازنة {year} | {name} prepared the {year} budget | {name} הכין/ה את תקציב {year} |
| line.appliesFrom | يُطبَّق من | Applies from | חל מ- |
| line.earlier | الأشهر السابقة | Earlier months | חודשים קודמים |
| line.changeEarlier | تعديل الأشهر السابقة | Change earlier months | שינוי חודשים קודמים |
| line.history | السجل | History | היסטוריה |
| line.approvedBy | اعتمدها {name} (gender agreement: copy pass) | Approved by {name} | אושר ע״י {name} |
| glimpse.of | من {amount} | of {amount} | מתוך {amount} |
| glimpse.budgetLink | الموازنة › | Budget › | תקציב › |
| glimpse.target | الهدف · {month} | Target · {month} | יעד · {month} |
| glimpse.yearLink | السنة › | Year › | שנה › |
| glimpse.expected | متوقع {year} | Expected {year} | צפוי {year} |
| glimpse.expectedProfit | الربح المتوقع | Expected profit | רווח צפוי |
| glimpse.editInBudget | تعديل في الموازنة › | Edit in Budget › | עריכה בתקציב › |

Dates: Levantine months with Western digits («13 حزيران»), Hebrew «13 ביוני», 24-hour times wherever a time appears (none on these screens today).

---

## 6. Decisions (each with its principle and its research example)

| # | Decision | Principle | Research |
|---|---|---|---|
| D1 | The builder opens over the page with suggestions already filled; never a blank grid. | 2 Nothing to set up | Float/Xero/QuickBooks start from data; Agicap's mapping is the top complaint; our ADR-082 trap. |
| D2 | Question sets are whole-set switches, closed when history is rich, open when thin; answers already known arrive pre-filled. | 2, 3 Fewest decisions | YNAB pre-creates from history; memory no-self-declaration. |
| D3 | Status only when wrong: one red chip on an over-budget row; nothing on fine rows; no status column. | 5 Calm | Basel's MUT-1496 rule; Israeli "תקציב מול ביצוע" shows variance only where it matters. |
| D4 | A pace tick on every-month bars instead of a sentence about the day of the month. | 8 Says only what's needed | RiseUp's month-at-a-glance. |
| D5 | "Not every month" is its own group so a yearly bill doesn't make a month look over. | 3 | Monarch's non-monthly bucket. |
| D6 | The cash headline is one number and one date (lowest balance; first date below floor). | 5, 8 | Float's first-breach date; floor editable. |
| D7 | What-ifs are switches on the page, never saved, with Reset; the base curve stays visible in grey. | 3, Agency (undo over confirm) | Float/Xero/QuickBooks what-ifs never write. |
| D8 | "Included" lists every source with a count; quotes listed but "Not counted"; stale balances flagged on their row. | Responsibility (no silent wrongness) | Research avoid #6 (QuickBooks/Monarch accuracy caveats; iCount leaves payroll out). |
| D9 | Each currency keeps its own curve and low; "All in ₪" shows the rate, source and date. | ADR-004 | QuickBooks breaks with multicurrency (avoid #5). |
| D10 | Transfers sit in their own group with no verb, never in totals. | 8, glossary | — |
| D11 | Sources (from employees, from VAT period, changed by accountant) are icons with the text behind them. | Memory: source notes behind an icon | — |
| D12 | Study projects preview with a "With this project" switch inside the profile only; approval via four ways in one drawer. | 3, Responsibility | Novel (research §6.4); Float's "growth contract: cash out before cash in". |
| D13 | Time runs in the reading direction on every chart and strip (right to left in ar/he). | 7 Arabic first | — |
| D14 | Starter's limits are shown as data at the point they bite (15/15 lines, 3 months hatched), with Change plan. | 8 (limits are data) | MUT-949. |
| D15 | Undo toasts for adding and removing lines; delete of a line confirms in place. | Agency | DESIGN.md toast + InPlaceConfirm. |
| D16 | Every chart has its numbers in text (headline + grid / day list) so screen readers and printouts lose nothing. | 9 Accessible | — |
| D17 | One place edits; everywhere else only reads (Basel's pick). | Familiarity (one home, predictable) | Xero/Rivhit: one budget place |
| D18 | Draft → Approved with Approve as the page's primary action and an Undo toast, not a confirm dialog. | Agency (forgiveness over confirmation) | — |
| D19 | Edits after approval apply from the current month; earlier months stay as approved; History on the line. | Agency + Responsibility | Israeli "תקציב מול ביצוע": the approved figure is what actuals are judged against |
| D20 | Glimpses only for approved budgets and only where a line exists; read only; one link per section. | Purpose (decide what not to build), no-clutter | B's strength without its cost (no second edit surface) |
| D21 | Glimpse figures are quiet ("of ₪1,100"); red chip only when over; income glimpses never turn red. | 5 Calm, status only when wrong | — |
| D22 | No cash glimpse outside Budget › Cash flow. | Responsibility (no silently wrong forecast) | research avoid #6 |

---

## 7. The three alternatives

**A · One place (recommended).** Budget is one page under ✦ More; Month, Year, Cash flow and Projects are tabs of the same budget. Best at: one home for the plan (entity-home rule), organised and uncluttered (Basel's MUT-1360 pick), one place for accountants and export, matches "one plan, four views" literally. Costs: one more place to remember; the budget isn't in view while logging an expense (the monthly mail and Moments carry it out instead). Learns from Xero Budget Manager and Rivhit (one budget place scoped by year and project) and Float (cash tab with the breach date).

**B · Woven in.** No new place: monthly budget as bars on Expenses › By category (plus a Budget tab), targets as Income › Targets, cash as Reports › Cash ahead, project budget on the project page; the budget's settings live in profile settings. Best at: seen while working. Costs: the plan has no single home, four entry points, Income gets a sixth tab, cash flow is buried under ✦ More › Reports, export has no natural home, personal and business diverge. Learns from Monarch/Copilot (budget inside spending) and QuickBooks' Cash Flow Planner.

**C · Money ahead.** One 12-month strip; Expenses, Sales, Cash and Project are layers on it; pick a month to see its lines or days below. Best at: showing how the year connects (a March sale landing as May cash; a project's phases against the June dip); what-ifs feel direct. Costs: dense, needs chart reading, hard with several currencies, a mostly empty strip for personal profiles, the biggest build. Learns from Float (one chart + table), RiseUp and Pulse.

**Basel picked A (2026-12-19).** My recommendation before the pick was the same: It is the only one that gives the budget one home, keeps each screen to one job, and lets the accountant and export point at one place. Two things from C are worth keeping inside A after the pick, if Basel agrees: the Year tab's month bars already behave like C's strip, and the cash chart's lowest-point marker. Neither changes A's structure.

---

## 8. Placeholders for the moments-designer (after the pick)

- `[D? still: empty budget, profile with no history]` (builder, no-history state; may be cut if Basel wants no art there).
- `[D? motion: Study → Approved, the preview line becomes the plan line]` (approve drawer).
- Icons needed from our set (none exist yet, checked against `SpecialIcon`, `InsightsIcon`… in `SpecialCorner.tsx`): **budget** (✦ More row), **source/known** (small, behind-icon text), **accountant-edited** (small), **lock** (read only; check whether the existing readOnly lock icon fits), **close** (drawer ✕, exists). Each missing one is a Claude Design order; builders leave the slot out until then.
- Haptics/sound: none on the portal.

## 9. apple-design pass over A + glimpses (after the pick)

| # | Finding | Principle | Change |
|---|---|---|---|
| 1 | A draft built in December showed Spent ₪0 and Remaining columns for months that hadn't started. | Simplicity (hierarchy: every element earns its place) | **Changed:** draft months show Budget only; two cards (income, expenses). |
| 2 | Glimpses first sketched as bars on each category row (B) add a visual weight to a page whose job is logging. | Simplicity, no-clutter | **Changed:** a muted "of ₪1,100" text, no bar; red chip only when over. |
| 3 | Every glimpse uses one grammar: muted "of {budget}", the same "Over by" chip, a section-level "Budget ›" / "Year ›" link. | Familiarity (look the same, behave the same) | Kept across G1–G4. |
| 4 | One link per page section, placed in the header next to the page's own actions, not a link per row. | Grouping & mapping | Kept. |
| 5 | Approve uses Undo, not "Are you sure?". | Agency (forgiveness) | Kept; a confirm only for deleting a line (in place). |
| 6 | The Draft chip is the only status on the page; Approved shows nothing. | Feedback (status) + status only when wrong | Kept. |
| 7 | A glimpse link lands on the exact tab and month (`?view=month&month=2027-03`); Back returns to the Expenses page at its scroll position. | Wayfinding ("how do I get out?") | Specified for the build. |
| 8 | The line drawer comes from the inline end and returns there; the chip leaves from where it sits on approval. | Spatial consistency | `[D? motion: Draft → Approved]` for the moments pass. |
| 9 | Approve reacts on press and stays busy with its label while saving. | Response | DESIGN.md button rules. |
| 10 | Accountant drafts name the preparer; approvals and edits go to History; drafts never reach mail, push or glimpses. | Responsibility | Kept. |
| 11 | Amounts are end-aligned tabular figures; the muted "of" text sits before the figure and never wraps under it at 1024 px. | Craft | Kept. |
| 12 | The over chip carries words, not only colour; glimpse link names include the month ("Budget, March"). | Accessibility | Specified for the build. |
| 13 | The approval moment cross-fades under reduced motion; no morph. | Reduced motion | For the moments pass. |

Still true from before the pick: tabs and switches respond on press; what-if redraws on the same frame; no new translucent layers; body text ≥ 16 px in the build.

### Earlier notes (pre-pick)
- Response: tabs and segmented controls change on press; what-if switches redraw the curve on the same frame (no debounce).
- Spatial consistency: drawers spring in from the inline end and leave the same way (DESIGN.md); C's side panel is non-modal (no scrim) because it is a parallel task, not a modal one.
- Materials: chrome stays the existing glass; no new translucent layers on charts.
- Reduced motion: the curve redraw cross-fades instead of morphing.
- Typography: amounts in IBM Plex Mono tabular figures; headline number at `--text-title`-ish 26px with tight tracking; body never below 16px in the build (wireframe text is smaller to fit the frames).

## 10. Things in plan.md (and the epics) that break a rule

0. **New since the pick:** plan.md's model has `status DRAFT|ACTIVE` on Plan. Name it **DRAFT | APPROVED** to match the screen word and the project budget's Approved, and add `approvedBy`, `approvedAt`, plus `effectiveFrom` per line change (History) for the edit-in-place rule.

1. **"✦ Special" / "✦ Special features › Budget"** (plan.md §1 v1 and Risks, MUT-1513 scope and AC): the corner is **More** (glossary `more`, Basel 2026-12-10 D5); «ميزات خاصة» / "Special features" are listed as replaced words.
2. **"Plan" as the user-facing name** (plan.md throughout, "Which plans get what", "Plans per profile"): collides with the subscription **Plan** (glossary G5) and Arabic «خطة» is a replaced word. Keep "plan" internal; on screen it is Budget / الموازنة.
3. **"left" / "left over this month"** (MUT-1513 scope): glossary says **Remaining**.
4. **Entity homes not named** (plan.md §2): memory `feedback-entity-home-nudge-rule` asks every plan to name each entity's home and required vs optional fields. Named here in §1.1; the build tickets should copy it.
5. **New words with no glossary row** (budget, target, cash flow, advances, Bituah Leumi, study/approved…): ADR-567 requires the row in the same change as the first string.
6. **Home count for balances**: plan.md doesn't add one and the warnings decision says no Home count; keep it that way (flagged because the entity-home rule otherwise allows one calm Home count).
7. Not a breach but worth a line: plan.md's limits table has Starter at **15 lines**; a rich-history builder already suggests 13+ lines, so Starter people hit the cap on their first build. Fine as a taste, but Basel should see that it bites at once.

---

Memory rules applied: feedback-no-totals-on-home, feedback-no-clutter, feedback-minimal-ui-copy (incl. source notes behind an icon and (i) help on switches), feedback-no-explainer-hints-in-ui, feedback-status-only-when-wrong, feedback-entity-home-nudge-rule, feedback-icons-only-from-custom-set, levantine-arabic-dates-everywhere, feedback-times-always-24h, feedback-arabic-common-words-only, feedback-arabic-zabon-vs-ameel, feedback-arabic-plan-word-barnamej, account-vs-profile-navigation, budget-builder-epic-mut-1513, feedback-ui-approval-before-code.


## Basel's answers, 2026-12-19
Owners (and co-owners) approve; accountants prepare drafts. Approved budgets are edited in place with history. No expense-drawer glimpse. الموازنة is the word.

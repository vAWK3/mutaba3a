# MUT-1513 planning family: shape, plan-line model, decisions

**Epics:** MUT-1513 (base + monthly budget), MUT-2292 (cash flow 365), MUT-2293 (year plan + targets), MUT-2294 (project budgets), MUT-2295 (export + share), MUT-2296 (phone).
**Design task:** MUT-1514. **Branch:** `plan/mut-1513`. **Date:** 2026-12-19.
**Decisions source:** Basel's planning answers, 2026-12-19 (memory `budget-builder-epic-mut-1513`). Companion docs: `research.md`, `ux.md`, `wireframes/`.

---

## 1. Shape

### Problem
A freelancer or small business in MTB3A sees what came in, what went out and who owes them. But they have nothing to measure a month, a year or a project against, and they can't see the day their cash runs low. Accountants build budgets and cash-flow forecasts for clients by hand in Excel, often for a bank.

### Who
- **Business owner** (sole trader, company, firm): yearly targets, cash ahead, project feasibility. Mostly at a desk, on the portal.
- **Freelancer / personal profile**: "what does a normal month cost me?". Monthly budget only.
- **Accountant** with write access to a client book: prepares the plan and the cash forecast with or for the client.

### Jobs
- When a month starts, I want to know what it should cost and bring in, so I can spot what's off before it's too late.
- When I plan next year, I want targets built from my real customers and last year, so I can see whether the year works.
- When a big cheque, a VAT payment or a slow-paying customer is coming, I want to see my cash day by day for the next year, so I can act before I hit zero.
- When I'm asked to bid on a project, I want to cost it (team hours, materials, phases), so I can decide whether and how much to bid, and see what it would do to my cash.
- When I'm going to the bank, I want to hand over a plan and forecast that look professional.

### Success
- People who start a plan finish it (builder done in one sitting).
- People come back to the plan pages in later months (plan vs actual is read, not built and forgotten).
- Cash-flow views opened in the days before a shortfall.
- Project budgets that move from Study to Approved.

PostHog events are defined in MUT-1520 and in each epic's events ticket (events.json first).

### Usage today
There is no planning surface to measure. Basel is the only paying user (memory `project-no-payers-yet-2026-11-29`), so we have no real usage numbers and none are invented here. Proxy signals to read once built: how many active profiles have ≥3 full months of categorised expenses (suggestions only work for them); how many have payment accounts; Owed with due dates; cheques; bills.

### v1 (MUT-1513)
Financial-year setting; plan lines; builder (suggestions from history + guided question sets); monthly budget vs actual per currency + base total; planned transfers; roles; plan limits and Starter taste; portal under ✦ More (المزيد; the glossary replaced "Special features", D5).

### Later (filed)
Cash flow (2292) → year plan (2293) → export/share (2295) → project budgets (2294, after Projects MUT-1462) → phone (2296).

### Out
Saved scenarios; rollover of unspent amounts; time tracking (Mthool, later); bank feeds as the balance source (MUT-1553).

### Risks
- **The old Planning trap** (ADR-082): a plan built from typed guesses and never fed by real data is abandoned. Mitigation: every view starts from data MTB3A already has; typing fills gaps only.
- **Clutter:** four views can become a dashboard nobody reads. Mitigation: one entry under ✦, one view at a time, minimal copy (memory `feedback-no-clutter`).
- **Money correctness:** plan vs actual must match the ledgers to the agora, per currency. Mitigation: actuals come from the same reads the ledgers use; property tests on totals.
- **Totals on Home:** forbidden except behind a reveal (memory `feedback-no-totals-on-home`). The plan never puts totals on Home.

### Open product questions (recommended answer, *pending Basel*)
1. Where the plan lives in navigation: ✦ Special › Plan (one entry, views inside), or each view in its natural home (budget on Expenses, targets on Income, cash on Reports)? → **the wireframe alternatives answer this.**
2. Open quotes in the cash flow (2292): full value, weighted, or only once accepted? → *recommend: shown but not counted, a toggle in what-ifs to include them.*
4. **The Arabic word for "budget":** accountants read الميزانية as "balance sheet". → *recommend: **الموازنة** for the plan and the budget, added to `docs/i18n/glossary.md` (he תקציב, en Budget); cash flow **التدفق النقدي** (he תזרים מזומנים); forecast **التوقعات**; target **الهدف**.* A copy decision for Basel and the glossary.
3. Tax and Bituah Leumi advances (2292): from a per-profile rate, or typed as plan lines? → *recommend: typed plan lines (monthly) with a suggestion from the last advance payments seen in expenses; a rate setting later.*

---

## 2. Plan-line model (the one thing every view shares)

```
Plan (one per profile per financial year)
 ├─ profileId, fiscalYear (e.g. 2027 = the year starting in the profile's start month), baseCurrency (profile's main), status DRAFT|APPROVED, approvedBy, approvedAt, preparedBy
 └─ PlanLine *
     ├─ direction        IN | OUT | TRANSFER
     ├─ kind             CATEGORY (default) | CUSTOMER | UNITS | NEW_CUSTOMERS | ADVANCE   (inputs for later kinds arrive with 2293/2292)
     ├─ currency         ISO 4217, the line's own (ADR-004: never stored converted)
     ├─ amounts          per month of the fiscal year, minor units: { "2027-01": 350000, … }
     │                    (timing presets write this map: every month / chosen months / once / growth % / season)
     ├─ categoryId?      expense category (OUT) or income kind (IN)
     ├─ customerId?      kind CUSTOMER
     ├─ units?, unitPriceMinor?   kind UNITS (amount = units × price, kept in sync)
     ├─ newCount?, avgFirstSaleMinor?   kind NEW_CUSTOMERS
     ├─ projectId?       a line that belongs to a project budget (2294)
     ├─ transferProfileId?   TRANSFER: the person's other profile; the mirror line lives there (linked by pairId)
     ├─ cashTerms?       override of the payment terms that move earned → cash (null = customer's, else profile default)
     ├─ source           SUGGESTED | QUESTION_SET:<set>:<q> | TYPED | FROM_QUOTE | FROM_AGREEMENT
     └─ note?, version, timestamps
```

**Why one map of monthly amounts instead of "frequency + amount":** the monthly budget, year plan and project phases all reduce to "how much in which month". Presets are UI sugar that write the map. The server checks the map, not the preset, so a new preset needs no migration.

**Earned vs cash.** Lines are earned-dated (the month the sale or cost happens). The cash view (2292) shifts each IN line by the customer's terms (`Agreement.paymentTerms`), or else the profile's `IssuerDetails.paymentTermsDays`, or else EOM. OUT lines are shifted by supplier terms where known, otherwise the same month. Known items (owed, bills, cheques…) are already cash-dated and are never shifted.

**Plan lines turn real (research: Float).** A planned IN line for a customer, category or the new-customers estimate is *consumed* by real documents: in the cash and year views, an issued invoice or Owed that matches the line (same customer, or same income kind/category, same month, same currency) reduces what is left of the plan line for that month, never below zero. The plan figure stays for plan vs actual; the forecast only counts what's left (planned − real). So a sale is never counted twice. OUT lines are consumed by bills and expenses the same way.

**Non-monthly lines (research: Monarch, Xero).** Yearly or quarterly costs (insurance, licences, annual software, Arnona per payment) are lines with amounts only in their months, and the builder offers the ones it sees in history as one-tap confirmations. The monthly budget shows them under their own "not every month" heading, so a month doesn't look over budget because the yearly insurance fell in it.

**What's included (research trap: silently wrong forecasts).** Every cash view lists its sources (accounts with their as-of dates, owed, bills, cheques, payroll, VAT, plan lines) with a count each, and flags an opening balance older than 30 days. Any account can be left out (e.g. petty cash).

**Floor.** The cash view's headline is the lowest balance and the first date it falls below the floor. The floor defaults to 0 per currency and can be set (an overdraft limit).

**Actuals.** Monthly budget vs actual (1517) reads expenses by category and month (`Expense.occurredOn`) and money received (payments) per month, each in its own currency, and never Owed (decided 2026-12-08). The year plan (2293) compares IN lines with issued income documents (business) per month.

**Projects (2294).** A Study project's lines live on the plan with `projectId` and a project status of STUDY. Every profile total excludes them; the profile's views show them only in a "with this project" preview. Approval flips the project, and its lines start counting. No copying.

**Transfers.** A TRANSFER line writes a mirror line on the target profile's plan for the same fiscal months (the target's fiscal year may differ: months map by calendar month). Neither line counts as income or cost. Each shows as "to/from <profile>". Editing either side edits both. Only profiles the same person owns (not a co-owner's); otherwise the line is refused.

**Opening balances (2292).** A new `AccountBalance` (paymentAccountId, asOf date, amountMinor, currency). Cash on hand needs a CASH kind on `PaymentAccountKind` (today: CARD, BANK). For BANK it's the bank balance; for CARD it's the amount due on the next statement. Rolled forward by payments and expenses linked to that account since `asOf`.

**Financial year.** `Organization.fiscalYearStartMonth` (1–12, default 1). The plan's months follow it. Reports and the general ledger may read it later; this epic doesn't change them.

**Roles.** Owners, co-owners, and accountants with a write grant write. Read grants read. Firm members follow their role's money-write right.

**Limits (as data, MUT-949; proposal, numbers editable by the operator):**

| Plan | Plans per profile | Lines per plan | Cash-flow months | Project budgets open | Exports / month |
|---|---|---|---|---|---|
| Starter (taste) | 1, current fiscal year only | 15 | 3 | 0 | 0 |
| Solo | current + next year | 100 | 12 | 2 | 5 |
| Business | current + next year | unlimited | 12 | 10 | 30 |
| Firm | current + next year | unlimited | 12 | unlimited | unlimited |

Metering events: plan built, line added, cash-flow opened, export made. At the cap, the upgrade state follows the existing usage levels (`server/src/usage/caps.ts`: ok / near / nudge / at_cap).

---

## 3. Guided question sets (draft, copy goes through `arabic-copy-pass`)

Business sets are the MUT-2136 category groups (`workplace`, `workers`, `vehicles`, `tech`, `fees`, `marketing`, plus the template's specific groups such as `wholesale`, `services`, `animals`), and each question is a preset entry of that group (`server/src/expenses/presets.ts`), so answers land on the person's own categories (created from the preset if missing). Personal sets have no group today (personal entries read as Other). They need a small personal question list keyed to the personal presets; the server ships it as data like `CATEGORY_GROUPS`. A set is on or off as a whole. Questions ask "about how much a month" with a currency picker defaulting to the profile's.

| Set | Profiles | Questions (en draft) |
|---|---|---|
| Home & living | personal | Rent or mortgage · Electricity, water, gas · Groceries · Phone and internet · Arnona |
| Transport | both | Fuel · Car insurance and licence · Public transport · Parking |
| Work tools & software | business, freelancer | Software subscriptions · Equipment · Workspace rent |
| Team & payroll | business | Salaries (from employees when known) · Freelancers |
| Taxes & fees | business | VAT payments (from VAT periods when known) · Income-tax advances · Bituah Leumi · Accountant fee · Bank fees |
| Marketing | business | Ads · Printing |
| Family & kids | personal | Kindergarten / school · Activities · Health |
| Expected income | both | Regular monthly income (salary or retainer) · Other income |

Where MTB3A knows the answer (payroll, VAT periods, recurring expenses), the question arrives pre-filled and marked as suggested, so nothing is asked twice (memory `feedback-no-self-declaration-forms`: infer first).

---

## 4. Decision log draft (goes to `.claude/DECISIONS.md` on the first build branch)

**ADR-NNN: One plan, four views (overrides parts of ADR-609)**, 2026-12-19, Basel.
- Overrides ADR-609 *one currency per budget*: each plan line keeps its currency; views total per currency plus base currency with the rate's source and date. ADR-004 stands (nothing is stored converted).
- Overrides ADR-609 *accountants read only*: accountants with a write grant build and edit.
- Overrides ADR-609 *monthly only*: the plan is per financial year (new profile setting); the monthly budget is one view of it.
- Overrides ADR-609 *paid plans only*: Starter gets one limited, metered taste.
- Overrides ADR-036 decision 3 only in spirit: a forecast returns, but as its own page (MUT-2292), never on Home.
- Learns from ADR-082: planning must read real data.
- Why: Basel needs business, cash-flow and project budgeting on one model; separate tools would duplicate lines and drift.

---

## 5. Wording rules found by the UX pass (2026-12-19)
- The ✦ corner is **More** / المزيد / עוד (glossary D5); "Special features" is a replaced word.
- On screen the object is **Budget** / الموازنة (pending Basel) / תקציב, and a line is **Line** / بند / סעיף. "Plan" is never shown (it is the subscription plan, glossary G5). Code may still say `Plan`/`PlanLine`.
- "Left" as a label is **Remaining** / المتبقي / נותר.
- Every new term gets its glossary row in the same change as its first string (ADR-567); the list is in `ux.md` §5.
- Starter's 15-line taste is reached by the first rich-history build (13+ suggestions): raise it to 25, or let the builder save all suggestions and cap only typed lines. *Recommend 25.*

## 6. After Basel's pick (A + read-only glimpses, 2026-12-19)
- Building, editing and approving happen only on the Budget page (A). A budget is DRAFT until Approve; drafts show nowhere else.
- Editing an approved budget applies in place from the current month. Earlier months keep what was approved; changing them is an explicit action one level in, and every change is kept as a line-history row (`budget_line_changes`: line, months, before, after, by, at). This replaces the "past months refused" line in the MUT-1515 plan.
- Read-only glimpses, approved budgets only, only where a line exists: G1 Expenses by category (MUT-1513), G2 Income › Invoices target line and G3 customer page card (MUT-2293), G4 Approved project page card (MUT-2294). No cash-flow glimpse, none on Home, none in the expense drawer (pending Basel). Detail in `ux.md` §3.7.

## 7. Basel's answers on the refinement (2026-12-19)
- **Owners approve** (owners and co-owners). An accountant with write access prepares and edits a draft ("prepared by"); the owner gets one notification to approve. Warnings never go out on a budget the owner hasn't approved.
- **Edit in place** after approval, from the current month, with line history; earlier months only through "Change earlier months".
- **No glimpse in the expense drawer.**
- **الموازنة** is the Arabic word for budget (he תקציב, en Budget): a glossary row in the first build change.

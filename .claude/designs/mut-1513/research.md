# MUT-1513 research: budgets, cash-flow forecasts, plan vs actual (2026-12-19)

Method: WebSearch (extended) plus WebFetch of vendor pages. Patterns only; no text or art copied.
Verification legend: **[LIVE]** = vendor page fetched and read this session; **[SNIPPET]** = a search result summarising a vendor page, page body not read by me; **[ARTICLE]** = third-party review/blog (often affiliate-style, treat as weak); **[NOT VERIFIED]** = could not confirm.
Honest limits: Several vendor help centres blocked or did not surface (Monarch help returned 403; iCount forum unreachable; Hashavshevet, Green Invoice, Daftra, Pulse, Dryrun, Fathom had no official step-by-step page found). Those entries say so. Nothing below was seen inside a logged-in product.

---------------------------------------------------------------------
## 1. App by app

### 1.1 Float (cash-flow forecasting, Xero / QuickBooks / FreeAgent)
Links: https://www.floatapp.com/blog/float-video-demo [LIVE], https://floatapp.com/blog/cash-flow-scenarios-big-decisions [LIVE], https://www.floatapp.com/xero-cash-flow-forecast [SNIPPET], https://www.floatapp.com/blog/built-in-vs-dedicated-cash-flow-forecasting [SNIPPET]

Flow, step by step:
1. Connect the accounting system. One-way, read-only; edits in Float change the forecast only, never the books.
2. Float imports invoices, bills and bank transactions about every 24 h and reconciled bank balances. Opening position therefore comes from data, not typing.
3. Result is one cash line on a graph plus a table grouped like the chart of accounts.
4. Per-item timing edits: move the expected date of an unpaid invoice or bill; split an invoice by amount or percent (instalments). "Smart Expected Dates" (Xero) shifts each customer's expected date by their average days late.
5. Budgets = placeholders for money not yet invoiced, assigned to a category, stackable. When the real invoice syncs it replaces the budget (no double count). This is the key "plan becomes actual" mechanic.
6. Views: monthly up to 3 years, and a 13-week weekly view; a breakdown to explain a peak or dip.
7. Cash threshold (default zero; set to overdraft/credit line). Warns ahead of crossing.
8. Scenarios: copy of base with only the tested assumptions changed; compared to base against the floor; the headline output is the first week each version breaches the floor; merge into base in one click or retire. Include/exclude toggles for quick what-ifs. Example scenarios: hire at two dates, big purchase (pay outright vs staged vs financed, with VAT timing), largest customers pay N weeks late, growth contract (cash out before cash in), standing "downside" case.
9. Multi-entity consolidation with own banks and currencies.
Empty state: not described [NOT VERIFIED]. Currency: only the consolidation note [NOT VERIFIED].
Praise (vendor/ARTICLE): clear picture, scenarios. Complaints: forecasts cash only (no P&L/balance sheet); paid; QuickBooks side needs manual expected dates.
Note: one Float page contradicts another on whether scenarios exist; treat marketing as unreliable.

### 1.2 Agicap
Links: https://agicap.com/en-us/article/cash-flow-forecasting-software/ [SNIPPET], https://www.g2.com/products/agicap/reviews [SNIPPET]
- Bank connection via open banking (300+ banks claimed), then map P&L/accounting categories to Agicap categories, then forecast rules. Planned: 8 scenarios and a new-hire cost model on the top tier [ARTICLE].
- Praise: clear tracking, multi-entity consolidation, scenarios "lifesaver" for delayed-client-payment tests (G2 reviewer, ~4.4 rating, snapshot).
- Complaint, repeated: setup is heavy (category mapping, aligning accounts/entities). Lesson: every mapping step before first value costs users.

### 1.3 Cash Flow Frog, Dryrun, Pulse, Fathom (grouped; no official step pages read)
Links: https://cashflowfrog.com/compare/dryrun/ [SNIPPET, vendor-biased], https://danielsonservices.com/guide/best-cash-flow-forecasting-tools/ [ARTICLE]
- Cash Flow Frog: rolling 36-month forecast, scenarios, accounting sync. Dryrun: daily/weekly/monthly, AR/AP management, scenarios, multi-entity and currency, premium. Pulse: cheapest; view yearly/monthly/weekly/daily; report by customer or project; simple scenarios. Fathom: reporting plus forecast (P&L, balance sheet, cash) usually run with an accountant; no daily cash calendar.
- Takeaway: market splits into "cheap cash calendar" (Pulse), "scenario-heavy" (Dryrun), "advisor-built" (Fathom). MTB3A's accountant-with-write-access decision resembles Fathom's advisor use.

### 1.4 YNAB (envelope / zero-based)
Links: https://support.ynab.com/en_us/getting-started-with-targets-ryAEP08xC [SNIPPET], https://www.ynab.com/the-ynab-dictionary-for-budgeting [SNIPPET], reviews https://pocketclear.app/blog/ynab-complaints-problems.html [ARTICLE]
- Setup: if accounts linked, categories and targets can be pre-created from spending history; person edits. Mid-month start is explicitly supported: assign what you see to zero.
- Method: money to assign ("Ready to Assign") must reach zero; targets per category (e.g. "Needed for Spending": fund to an amount, spend along the way; weekly/monthly repeating; due-date targets). Auto-Assign previews, then accept, with undo.
- Praise: behaviour change. Complaints: price (~$109/yr, sources differ), weeks of learning, credit-card handling, overkill for simple tracking; "age of money" confusing.
- Relevance: strongest model for personal monthly view; too heavy (and concept-laden) for a freelancer who just wants a ceiling per category.

### 1.5 Monarch Money
Links: https://help.monarch.com/hc/en-us/articles/360048883631-Creating-Your-Budget-in-Monarch [403, not read], https://www.monarch.com/blog/flex-budgeting-simplify-your-spending-with-just-one-number [SNIPPET], reviews [ARTICLE]
- Two modes switchable in settings: **Flex** (default: Fixed + Non-monthly + one Flex number) and **Category** (line by line). In flex you move money only in/out of the Flex bucket as a whole.
- Recurring items marked as recurring appear in a calendar; separate cash-flow projection forecasts account balance weeks/months ahead from upcoming income and recurring bills; accuracy depends on how many accounts are linked.
- Non-monthly (annual/semi-annual bills) as its own bucket is a good pattern for Israeli annual costs (insurance, licences, bituach leumi advances).

### 1.6 Copilot Money
Links: https://thesunrisedigest.com/daily/copilot-money-review-2026/ [ARTICLE]
- Category budgets with rollover (underspend carries, overspend reduces next month). Not zero-based. Auto-categorisation ~80% at start, high 90s after corrections. Complaints: price, US-only, couples. Pattern: rollover as a per-category toggle; categorisation improves from corrections.

### 1.7 Xero (Budget Manager + Cash Flow Manager)
Links: https://www.xero.com/au/accounting-software/financial-budgeting/ [SNIPPET], https://www.xero.com/us/guides/cash-flow-forecasting/ [SNIPPET], https://floatapp.com/blog/cash-flow-forecasting-tool-with-xero [ARTICLE]
- Budget Manager: Add New Budget; name; start/end dates; how many months of prior actuals to show; amount per account with a formula to fill across months; copy from prior-year actuals; Budget Variance and Budget Summary reports; one overall budget per organisation plus extras [ARTICLE how-tos].
- Cash Flow Manager (up to 180 days by plan): built from bank balances, open invoices, bills, quotes, plus predicted recurring items from the previous ~3 months; expected payment dates suggested per customer history; views 7/30/60/90/180 days and a day-by-day calendar; add one-off money in/out to test; choose which bank accounts count (exclude petty cash); changes never touch the books. Plan tiers and horizon conflict between sources [NOT VERIFIED].
- Pattern: forecast = open documents + predicted repeats + typed one-offs, with account include/exclude.

### 1.8 QuickBooks Online (Cash Flow Planner)
Links: https://quickbooks.intuit.com/global/cash-flow/ [SNIPPET], https://www.floatapp.com/blog/built-in-vs-dedicated-cash-flow-forecasting [SNIPPET]
- Forecast from bank history; interactive; add future events (one-off or repeating); QuickBooks suggests projections from past transactions; stays separate from the books. Horizon claims differ (90 days Intuit vs ~14 months in Float's review).
- Trap: turning on multicurrency inactivates the planner [SNIPPET]. A reminder that currency is a structural decision, not a late add-on. Manually entered transactions not included: user must add as events.

### 1.9 Zoho Books (project budgets)
Links: https://www.zoho.com/us/books/kb/time-tracking/budgets.html [LIVE]
- Project budget types: Cost budget, Revenue budget, Hours budget (total, per task, or per staff member). Set when creating the project (customer + billing method required). Compared in a project summary report against logged hours and cost. The page mentions no alerts. Billing method (fixed, project hours, task hours, staff hours, daily rate) cannot always be changed after creation [SNIPPET].
- Pattern match to MTB3A project budget: total income and costs + hours x rate. Zoho needs time tracking for "actual"; MTB3A has none, so hours stay plan only.

### 1.10 Rivhit (Israel) budget module
Links: https://www.rivhit.co.il/knowledgebase/%D7%9E%D7%95%D7%93%D7%95%D7%9C-%D7%A0%D7%99%D7%94%D7%95%D7%9C-%D7%AA%D7%A7%D7%A6%D7%99%D7%91/ [LIVE]
Flow: Reports > "Budget Entry" (קליטת תקציב); pick the year (and a project, so each project has its own budget); "Add Budget" is active only when none exists for that year/project; start empty OR from the average of N previous years' actuals (only items that have transactions); each line takes a monthly amount or an annual amount split evenly; income lines are entered as negative numbers (a bookkeeping-ism to avoid); add lines via a search with a "Not budgeted" filter (accounts with transactions but no budget); "Open New Item" inline; save; Budget Report compares budget to ledger actuals for the chosen period/project; extras: unbudgeted lines, charts, this-year vs last-year budget, month-by-month report.
Good: year + project scoping, "start from past average", "not budgeted yet" list. Bad: negative-income convention, accountant vocabulary. Israeli accountants think of this shape, so it sets expectations.

### 1.11 iCount (Israel)
Links: https://www.icount.co.il/cashflow/ [LIVE: marketing article only, no product steps], forum thread on cash-flow entry [SNIPPET: forum.icount.co.il, could not open], https://help.icount.co.il/creating-documents/automatic-invoices/ [SNIPPET]
- Per an iCount staff forum answer (secondhand): cash-flow report includes future automatic tax invoices from card or post-dated-cheque receipts, standing orders (הוראות קבע), VAT calculations, retainers and recurring-expense automations. Items outside those automations (salaries, fixed costs) are not in it by default. Cheques given to suppliers are entered in a "cheque registration" module with due date. Third-party guidance: book each post-dated cheque at its maturity date, not its receipt date, and forecast weekly.
- Page confirms: standing orders, future payments, alerts about overruns [LIVE marketing].
- Pattern: Israeli tools build the forecast out of documents they already own (receipts with future dates). That is MTB3A's data too. The gap (payroll, VAT, fixed costs excluded) is exactly what the user listed as auto-included.

### 1.12 Green Invoice / Morning (חשבונית ירוקה)
Links: https://www.greeninvoice.co.il/magazine/ניהול-תזרים-מזומנים/ [SNIPPET, a magazine article]
- Only marketing and an educational guide found (recommends a monthly forecast of expected income and expenses; defines budget vs cash flow). No official step-by-step for a forecast feature [NOT VERIFIED]. Do not assume Morning has a built-in forecast; likely a connected add-on (e.g. cash-flow partners).
- Useful framing from the guide/articles: "budget says how much you will earn; cash flow says whether money will be in the bank each month."

### 1.13 Hashavshevet (חשבשבת), Israeli bank apps
- Hashavshevet: no official page found for budget features [NOT VERIFIED]. Generic Israeli "budget vs actual" (תקציב מול ביצוע) guidance: same breakdown for plan and actuals, variance in amount and %. https://horizon.org.il/kpi/business-budget-financial-control/ [SNIPPET]
- Banks (Hapoalim/Leumi/Discount): search found NO built-in cash-flow forecast for the current account [SNIPPET]. Relevant fact: Bank of Israel is phasing in depositing post-dated cheques in bank apps from Sept 2026, up to 100k ILS and 13 months out [SNIPPET, bizportal]. So post-dated cheques are increasingly digital and datable.
- Third-party Israeli cash-flow tools: Smartbill / "Tazrim" (tazrimoney.co.il) guides [SNIPPET].

### 1.14 RiseUp (Israel, personal)
Links: https://apps.apple.com/il/app/riseup-%D7%A8%D7%99%D7%99%D7%96%D7%90%D7%A4/id6739494831 [SNIPPET: ~4.3, 138 ratings], review sites [ARTICLE]
- Connects to bank and cards, builds a monthly cash flow at the start of the month (month start default the 1st; configurable e.g. the 10th), tells fixed from variable by repeating patterns, updates as the month runs, forecast and WhatsApp alerts.
- Complaints: ~55 ILS/month after a 35-day trial; needs full bank connection (privacy worry); weak manual entry of cash/income; weak shared budget.
- Directly relevant: month start day configurable (many Israelis are paid on the 10th), fixed vs variable, trial length. MTB3A has no bank feed, so "typed per account" balance replaces it.

### 1.15 Arabic-market tools (Qoyod, Wafeq, Daftra)
Links: https://www.qoyod.com/en/fields/financial-management-software-for-companies/ [SNIPPET], https://www.wafeq.com/en/learn-accounting/managerial-accounting/financial-forecasting-report [SNIPPET], https://www.daftra.com/hub/الموازنة-التقديرية [SNIPPET, education page], https://lkwjd.com/wafeq-review [ARTICLE]
- Qoyod: vendor says a live 13-week cash forecast from open AR, open AP, recurring bills and confirmed payroll [vendor marketing, unverified]. Wafeq: a "Cash Forecast" report under Reports; reviews say budgeting/forecasting is thin on lower tiers. Daftra: a hub article on budgets and a downloadable template, no product feature found.
- Arabic-market reality: budgets are mostly Excel templates and educational pages ("الموازنة التقديرية"). Opportunity: first Arabic-native, document-fed plan for small businesses. Educational pages use three scenarios (متفائل / أساسي أو واقعي / متحفظ).

---------------------------------------------------------------------
## 2. Cross-cutting findings (what real tools do)
1. **Start from data.** Float, Xero, QuickBooks, Monarch, RiseUp all open with a forecast already filled from real transactions. The one tool that needs mapping first (Agicap) gets "setup is hard" reviews. Our prior failed tool was hand-typed only.
2. **Known items first, assumptions second, and assumptions are replaced by actuals.** Float's budget-placeholder that disappears when the real invoice arrives is the cleanest rule; QuickBooks and Xero do it implicitly.
3. **Expected date, not due date.** Float/Xero shift per customer by average days late. For MTB3A: plan sales by payment terms (שוטף+N), and an optional "pays N days late" what-if.
4. **One number on the screen: lowest balance and the day it falls below the floor.** Float's key scenario output is the first breach date. Floor defaults to zero and is editable (overdraft).
5. **What-ifs never touch the base**; compare breach date; merge or drop. Our decision "unsaved" is simpler than Float's saved scenarios, and fits.
6. **Account include/exclude** (Xero) matters: petty cash, a savings account, a personal account must be omittable.
7. **Non-monthly bills are their own bucket** (Monarch) and recurrences are inferred from history (Xero, RiseUp).
8. **Budget and actuals must have the same breakdown** (Israeli guidance, Rivhit), else variance is meaningless. Plan lines must use the same categories invoices/expenses use.
9. **Start-from-last-year** exists in Xero (copy from actuals) and Rivhit (average of N years).
10. **Complaint patterns:** price; long setup; categorisation errors; forecasts wrong when documents are missing or unreconciled; needing full bank access (RiseUp); heavy method vocabulary (YNAB).

---------------------------------------------------------------------
## 3. Empty states and first run (what exists, what we infer)
- Rivhit: "Add Budget" with two doors: empty or from past years' average. Good, explicit.
- Xero: budget screen starts with date range and optional prior actuals columns.
- YNAB: starts with linked-account suggestions, "assign until zero".
- Float: first screen is already a populated forecast after connect.
- Pattern for MTB3A (inference): first open should show a prefilled plan from last 12 months of invoices/expenses and known future items, with one action ("Review"), never a blank grid. If under N months of history, show only the known-items forecast and say how much is missing in a number, not a sentence.

---------------------------------------------------------------------
## 4. Content: words and labels

Observed in apps (English): Budget, Forecast, Cash flow, Scenario, Target, Threshold/floor, Variance, Actual vs Budget, Ready to Assign, Fixed/Flex/Non-monthly, Cost budget/Revenue budget/Hours budget. Typical expense categories seen: groceries, rent, insurance, subscriptions, fuel, utilities, taxes, payroll, rent, marketing, software, professional fees (accounting lines seed these in Xero/Rivhit from the chart of accounts).

Suggested wording (draft for native review; verify against `docs/i18n/glossary.md` before use; glossary wins on conflict):

| Concept | Arabic (MSA, plain) | Hebrew | English |
|---|---|---|---|
| budget (monthly spending limit) | ميزانية شهرية / الميزانية | תקציב | Budget |
| plan (year plan) | خطة السنة | תוכנית שנתית | Year plan |
| target (sales) | هدف المبيعات | יעד מכירות | Sales target |
| forecast | توقّع / التوقعات | תחזית | Forecast |
| cash flow | التدفق النقدي | תזרים מזומנים (colloq. תזרים) | Cash flow |
| opening balance | الرصيد الافتتاحي (or الرصيد في البداية) | יתרת פתיחה | Opening balance |
| lowest point | أدنى رصيد | נקודת השפל / היתרה הנמוכה ביותר | Lowest balance |
| what-if | ماذا لو | מה אם | What if |
| feasibility | دراسة الجدوى / الجدوى (user already uses جدوى) | היתכנות / בחינת כדאיות | Feasibility |
| phase | مرحلة | שלב | Phase |
| actual | الفعلي | בפועל | Actual |
| over budget | تجاوز الميزانية | חריגה מהתקציב | Over budget |

Notes:
- "Budget" vs "plan": Arabic educational pages use الموازنة التقديرية (formal accounting) and also الميزانية; but الميزانية also means balance sheet in accounting (الميزانية العمومية), a collision accountants will notice. Consider «الموازنة» for the business year plan and «الميزانية الشهرية» only for personal spending, OR decide once in the glossary. Flag for Basel and the Arabic reviewer. Hebrew has no such collision (תקציב vs מאזן).
- Scenario names used in Arabic education: متفائل / أساسي (واقعي) / متحفظ. Our what-ifs are not those three; keep «ماذا لو» with plain switches.
- Hebrew cash flow: "תזרים" is the everyday word; terms שוטף+30 / שוטף+60, שיק דחוי / שיקים דחויים, הוראת קבע, מקדמות מס, מע"מ are everyday and match the user's data.
- Rivhit uses "קליטת תקציב" (budget entry) and "תקציב מול ביצוע" (budget vs actual): that phrase is the Hebrew accountant standard.
- Avoid: "burn rate", "runway", "treasury", "liquidity", «سيولة» in the main flow (formal); use "money in / money out", «الداخل والخارج» is plain but verify.

---------------------------------------------------------------------
## 5. Steal / avoid

### Steal (6)
1. **Plan line replaced by the real document** (Float budgets). A planned sale for March disappears when the invoice is issued; plan vs actual is the same row turning real. Prevents double counting in the forecast.
2. **Start from last year or a past average** (Rivhit: average of N years; Xero: copy actuals) and a "not budgeted yet" list showing categories with spending but no line (Rivhit).
3. **First breach date as the headline** (Float): lowest balance, the date it drops below a floor, floor editable for overdraft.
4. **Expected date per customer from payment behaviour** (Float Smart Expected Dates, Xero): prefill the "late" what-if from real average days late; keep terms-based timing as default.
5. **Non-monthly bucket and inferred repeats** (Monarch, Xero, RiseUp): annual insurance, tax advances, subscriptions surfaced from history, confirmed by the person with one tap.
6. **What-if layers that never write** (Float, Xero, QuickBooks): include/exclude toggles and one-off events on top of base; compare breach dates; one-click keep only if we later allow saving. Also account include/exclude (Xero).

### Avoid (6)
1. **Heavy setup before first value** (Agicap mapping): no category mapping step; use the profile's existing categories.
2. **Hand-typed-only grids** (our removed tool; Wafeq/Daftra templates): a blank year grid is the trap.
3. **Method vocabulary and zero-sum rules** (YNAB: Ready to Assign, age of money): too heavy for freelancers; no "assign every shekel".
4. **Negative numbers for income and accountant conventions** (Rivhit): signs and ledger terms hidden from the person.
5. **Planner that breaks with multicurrency** (QuickBooks): currency per line from day one, balances per currency with a base total; do not gate a view on a setting.
6. **Forecast silently wrong when data is missing** (QuickBooks/Monarch accuracy caveats; iCount leaves salaries/VAT out by default): show what is and is not included and how complete the opening balances are, so a stale or missing account is visible; do not claim certainty. Also avoid requiring full bank access to be useful (RiseUp privacy complaint).

---------------------------------------------------------------------
## 6. Implications for the four views

**1. Monthly spending budget.** Per-category ceiling, rollover as a per-category switch (Copilot), non-monthly bucket for annuals (Monarch), month start day configurable (RiseUp), prefilled from last 3 to 12 months. Personal profiles get only this. Compare to actual expenses live; show over-budget only when over (status only when wrong). Avoid zero-based assignment.

**2. Year plan with sales targets.** Financial-year aware (user decision). Year + profile scope like Rivhit; start from last year (Rivhit/Xero). Five entry methods map to Float "budget placeholders" per customer/category; each planned sale becomes real when the invoice is issued. Show plan vs invoices issued by month, not only totals. Same categories as actuals (Israeli guidance). "New customers estimate" is an aggregate placeholder that should shrink as real first-time customers appear.

**3. Cash-flow forecast, 365 days.** Opening balance typed per account (our decision) with a visible "as of" date and a prompt when stale; account include/exclude (Xero). Auto items from our own documents (the iCount/Qoyod approach, plus payroll, VAT, tax advances that iCount leaves out), post-dated cheques at maturity, planned sales shifted by terms. Daily series with weekly/monthly rollups (Float 13-week vs monthly; Xero day calendar). Headline = lowest balance and first below-floor date, per currency plus base total. What-ifs unsaved. Warnings on the plan pages only (decision). A "what is included" line to guard trap 6.

**4. Project budgets.** Study stage previews impact on the profile only; Approved counts. No tool found does "preview inside the profile but not outside" (Zoho and Rivhit tie projects to customers/ledger), so this is novel: treat as a flag on each plan line (counts / previews), not a separate engine. Totals, dated phases, hours x rate plan-only (Zoho shows hours need time tracking for actuals). Feasibility readout: margin and cash needed before cash arrives, using the same cash engine (Float's "growth contract: cash out before cash in" example).

## 7. Open points for the planner
- Arabic term collision الميزانية vs balance sheet: needs glossary decision.
- Month start day and financial year start: both configurable (RiseUp, user's choice).
- Check Float/Xero/QuickBooks live trials if wireframe-level fidelity is needed; this research is mostly documentation-level.
- Israeli bank apps appear to offer no cash forecast, supporting the opening-balance-typed approach; bank feeds stay MUT-1553.

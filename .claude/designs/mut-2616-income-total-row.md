# MUT-2616: Income's total is the table's first row

**Problem.** The line above the Income table ignored most filters. **Acceptance criteria:** on the ticket.

**Solution (ADR-789).** `rowTotals=true` on `GET /v1/income/amounts` (`server/src/income/income-row-totals.ts`); `IncomeTotalRow` as the first, sticky item of the list. `MoneyTotals` stays for Expenses.

**API.** First page only: `rowTotals: [{ currency, amount }]`; empty with no amounts; 422 without `list=full`.

**Surfaces (ADR-744).** A display, not an action: nothing to add to `docs/surface-parity.md`. The phone's client page keeps its own per-filter figure.

**i18n.** `hosted.moneyPages.total`: the glossary's Total (المجموع / Total / סה״כ).

**QA scenarios** (`portal.income-documents.income-page`): open Income, see the total as the first row; To collect, then Late: the total is what is left of the rows shown; search a customer: the total follows.

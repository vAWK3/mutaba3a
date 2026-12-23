import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { addMonthsToMonth } from '../../../lib/dateGrid';
import { useLanguage } from '../../../lib/i18n/core';
import { trackBudget } from '../../analytics/budgetAnalytics';
import { api, type Currency } from '../../api/client';
import { QueryView } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { useBudgetGlimpse } from '../../data/budgetQueries';
import { useAllExpenseCategories } from '../../data/expenseQueries';
import { todayInZone } from '../../format/dates';
import { profileKey, useProfile } from '../../session/me';
import { BudgetAmount } from '../budget/BudgetAmount';
import { amountText, monthName } from '../budget/budgetFormat';
import { monthLastDay, overBy } from '../budget/budgetRules';
import { PageHeader } from '../views/shared';
import { ExpensesNav } from './ExpensesNav';
import '../budget/budget.css';

/**
 * MUT-1519 (ADR-743, G1, wireframe 6): a month's spending by category, with the approved budget beside each category that has
 * a line: a quiet "of ₪1,100", red only when over. Read only; one link to the budget. Offered only while a budget is approved.
 */
export function ExpenseCategoriesPage({ month: asked, setMonth }: { month: string | undefined; setMonth: (month: string) => void }) {
  const { t, language } = useLanguage();
  const profile = useProfile();
  const now = todayInZone(profile.timezone).slice(0, 7);
  const month = asked ?? now;
  const from = `${month}-01`;
  const to = monthLastDay(month);
  const summary = useQuery({ queryKey: profileKey(profile.id, 'expenses', 'by-category', month), queryFn: () => api.expenseSummary(profile.id, { from, to }) });
  const categories = useAllExpenseCategories(profile.id);
  const glimpse = useBudgetGlimpse(profile.id, month, true);
  const names = new Map((categories.data ?? []).map((c) => [c.id, c.name]));
  const planned = new Map((glimpse.data?.categories ?? []).map((g) => [`${g.categoryId}|${g.currency}`, g]));
  const rows = (summary.data?.currencies ?? []).flatMap((block) => block.byCategory.map((c) => ({ ...c, currency: block.currency as Currency })));
  return (
    <>
      <PageHeader title={t('hosted.destinations.expenses')}>
        <div className="hp-budget-stepper" role="group" aria-label={t('hosted.budget.month')}>
          <button type="button" className="hp-budget-step press" aria-label={t('hosted.budget.previousMonth')} onClick={() => setMonth(addMonthsToMonth(month, -1))}>
            <span className="hp-budget-chevron hp-budget-chevron--back" aria-hidden="true">›</span>
          </button>
          <span className="hp-budget-month" aria-live="polite">{monthName(month, language)}</span>
          <button type="button" className="hp-budget-step press" aria-label={t('hosted.budget.nextMonth')} disabled={month >= now} onClick={() => setMonth(addMonthsToMonth(month, 1))}>
            <span className="hp-budget-chevron" aria-hidden="true">›</span>
          </button>
        </div>
        {glimpse.data?.budgetId && (
          <Link to={`/p/${profile.id}/budget`} search={{ month } as never} className="hp-link-button" aria-label={t('hosted.budget.linkFor', { month: monthName(month, language) })} onClick={() => trackBudget('budget_glimpse_opened', { place: 'expenses' })} data-testid="budget-glimpse-link">
            {t('hosted.budget.link')} ›
          </Link>
        )}
      </PageHeader>
      <ExpensesNav active="categories" />
      <ReadOnlyNotice profile={profile} />
      <QueryView queries={[summary, categories]} data={rows} isEmpty={(r) => r.length === 0} empty={<p className="hp-muted">{t('hosted.budget.byCategoryEmpty')}</p>}>
        {(shown) => (
          <ul className="hp-budget-cats" data-testid="expense-categories">
            {shown.map((r) => {
              const g = planned.get(`${r.categoryId}|${r.currency}`);
              const name = r.categoryId ? (names.get(r.categoryId) ?? '—') : t('hosted.budget.uncategorized');
              const body = (
                <>
                  <span className="hp-budget-cat-name" dir="auto">{name}</span>
                  {g && (g.over ? <span className="hp-budget-over" data-testid="budget-over">{t('hosted.budget.over', { amount: amountText(overBy(g.remaining), r.currency, language) })}</span> : <span className="hp-muted" data-testid="budget-of"><bdi>{t('hosted.budget.of', { amount: amountText(g.budgeted, r.currency, language) })}</bdi></span>)}
                  <BudgetAmount value={r.total} currency={r.currency} />
                </>
              );
              return (
                <li key={`${r.categoryId}|${r.currency}`}>
                  {r.categoryId ? (
                    <Link to={`/p/${profile.id}/expenses`} search={{ view: 'receipts', categoryId: r.categoryId, currency: r.currency, from, to } as never} className="hp-budget-cat press">
                      {body}
                      <span className="hp-you-row-tail" aria-hidden="true">›</span>
                    </Link>
                  ) : (
                    <span className="hp-budget-cat">{body}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </QueryView>
    </>
  );
}

import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import { trackBudget } from '../../analytics/budgetAnalytics';
import type { Currency, HostedProfile } from '../../api/client';
import { OfficeWroteMark } from '../../components/OfficeWroteMark';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { useBudgetMonth } from '../../data/budgetQueries';
import { formatDay } from '../../format/dates';
import { BudgetAmount } from './BudgetAmount';
import { amountText, lineName, monthName, type Names } from './budgetFormat';
import type { LineDraft } from './BudgetLineDrawer';
import { groupRows, monthLastDay, overBy, paceOf, remainingShown, shareOf, type Budget, type BudgetLine, type BudgetMonth, type Group, type MonthRow } from './budgetRules';
import { useBudgetNames } from './useBudgetNames';

const ALL = 'all';

/** MUT-1519: one month of the budget: what was planned, spent and received, and what is left. Red only where it is over. */
export function BudgetMonthView({ profile, office, budget, lines, month, today, onMonth, onLine, onAdd }: { profile: HostedProfile; office: boolean; budget: Budget; lines: readonly BudgetLine[]; month: string; today: string; onMonth: (month: string) => void; onLine: (lineId: string) => void; onAdd: ((draft: LineDraft) => void) | null }) {
  const { t, language } = useLanguage();
  const view = useBudgetMonth(profile.id, budget.id, month);
  const names = useBudgetNames(profile.id);
  const [picked, setPicked] = useState<Currency | typeof ALL>(ALL);
  const at = budget.months.indexOf(month);
  const status = budget.status;
  useEffect(() => trackBudget('budget_month_viewed', { status: status === 'APPROVED' ? 'approved' : 'draft', place: office ? 'client_books' : 'profile' }), [status, office]);

  // A currency with spending and no line still gets its place: what was spent in it is under Not budgeted.
  const currencies = view.data ? [...new Set([...view.data.totals.map((total) => total.currency), ...view.data.notBudgeted.map((r) => r.currency)])] : [];
  const chosen = picked !== ALL && currencies.includes(picked) ? picked : null;
  const only = view.data?.totals.length === 1 ? view.data.totals[0]!.currency : null;
  return (
    <section aria-label={monthName(month, language)}>
      <div className="hp-budget-bar">
        <div className="hp-budget-stepper" role="group" aria-label={t('hosted.budget.month')}>
          <button type="button" className="hp-budget-step press" aria-label={t('hosted.budget.previousMonth')} disabled={at <= 0} onClick={() => onMonth(budget.months[at - 1]!)}>
            <span className="hp-budget-chevron hp-budget-chevron--back" aria-hidden="true">›</span>
          </button>
          <h3 className="hp-budget-month" aria-live="polite" data-testid="budget-month">{monthName(month, language)}</h3>
          <button type="button" className="hp-budget-step press" aria-label={t('hosted.budget.nextMonth')} disabled={at >= budget.months.length - 1} onClick={() => onMonth(budget.months[at + 1]!)}>
            <span className="hp-budget-chevron" aria-hidden="true">›</span>
          </button>
        </div>
        {currencies.length > 1 && (
          <SegmentedTabs<Currency | typeof ALL>
            label={t('hosted.budget.currency')}
            value={chosen ?? ALL}
            onChange={setPicked}
            options={[{ value: ALL, label: t('hosted.budget.allIn', { currency: view.data?.base?.currency ?? profile.defaultCurrency }) }, ...currencies.map((c) => ({ value: c, label: c }))]}
          />
        )}
      </div>
      {view.isPending || !names.ready ? (
        <Skeleton rows={6} />
      ) : view.isError ? (
        <Unreachable onRetry={() => void view.refetch()} />
      ) : (
        <>
          <Figures month={view.data} currency={chosen ?? only} business={profile.business === true} />
          <Groups profile={profile} office={office} month={view.data} lines={lines} currency={chosen} names={names} today={today} onLine={onLine} />
          <NotBudgeted month={view.data} currency={chosen} names={names} onAdd={onAdd} />
        </>
      )}
    </section>
  );
}

/** The month's totals: in one currency, or all of them in the profile's with each one's own under it and the rate named. */
function Figures({ month, currency, business }: { month: BudgetMonth; currency: Currency | null; business: boolean }) {
  const { t, language } = useLanguage();
  const totals = currency === null ? month.base : month.totals.find((total) => total.currency === currency);
  const parts = (pick: (total: BudgetMonth['totals'][number]) => string) => (currency === null && month.totals.length > 1 ? month.totals.map((total) => amountText(pick(total), total.currency, language)).join(' + ') : null);
  // No rate for a currency: nothing is added up, each currency has its own tab.
  if (!totals) return month.totals.length > 1 ? <p className="hp-muted" data-testid="budget-no-rate">{t('hosted.budget.noRate')}</p> : null;
  type Stat = { key: string; label: string; value: string; parts: string | null; over?: boolean };
  const stats: Stat[] = month.started
    ? [
        { key: 'budgeted', label: t('hosted.budget.figures.expenses'), value: totals.expenseBudgeted, parts: parts((x) => x.expenseBudgeted) },
        { key: 'spent', label: t('hosted.budget.columns.spent'), value: totals.expenseActual, parts: parts((x) => x.expenseActual) },
        { key: 'remaining', label: t('hosted.budget.columns.remaining'), value: totals.expenseRemaining, parts: null, over: totals.expenseRemaining.startsWith('-') },
      ]
    : [
        { key: 'income', label: t('hosted.budget.figures.income'), value: totals.incomeBudgeted, parts: parts((x) => x.incomeBudgeted) },
        { key: 'budgeted', label: t('hosted.budget.figures.expenses'), value: totals.expenseBudgeted, parts: parts((x) => x.expenseBudgeted) },
      ];
  const { rates } = month;
  return (
    <dl className="hp-budget-figures" data-business={business} data-testid="budget-figures">
      {stats.map((s) => (
        <div key={s.key} className="hp-budget-figure" data-figure={s.key}>
          <dt>{s.label}</dt>
          <dd>
            <BudgetAmount value={s.value} currency={totals.currency} className={s.over ? 'hp-danger' : undefined} />
            {s.parts && <small><bdi>{s.parts}</bdi></small>}
          </dd>
        </div>
      ))}
      {currency === null && rates && (
        <div className="hp-budget-rates" data-testid="budget-rates">
          <dt className="sr-only">{t('hosted.budget.rate')}</dt>
          <dd>
            {rates.rates.map((r) => (
              <bdi key={r.currency}>{`${amountText('1', r.currency, language)} = ${amountText((1 / r.rate).toFixed(2), totals.currency, language)}`}</bdi>
            ))}
            {/* MUT-2421: the line names the ECB, so it is left out when a rate shown isn't the ECB's. */}
            {!rates.rates.some((r) => r.source === 'BLEND') && <span>{t('hosted.budget.rateSource', { date: formatDay(rates.date, language) })}</span>}
          </dd>
        </div>
      )}
    </dl>
  );
}

function Groups({ profile, office, month, lines, currency, names, today, onLine }: { profile: HostedProfile; office: boolean; month: BudgetMonth; lines: readonly BudgetLine[]; currency: Currency | null; names: Names; today: string; onLine: (lineId: string) => void }) {
  const { t, language } = useLanguage();
  const groups = groupRows(month, lines, currency);
  if (groups.length === 0) return <p className="hp-muted" data-testid="budget-month-empty">{t('hosted.budget.monthEmpty')}</p>;
  const pace = paceOf(month.month, today);
  return (
    <div className="hp-budget-table-wrap">
      {groups.map(({ group, rows }) => {
        const actuals = month.started && group !== 'transfers';
        return (
          <table key={group} className="hp-budget-table" data-group={group} data-testid={`budget-group-${group}`}>
            <caption>{t(`hosted.budget.groups.${group}`)}</caption>
            <thead>
              <tr>
                <th scope="col"><span className="sr-only">{t('hosted.budget.columns.line')}</span></th>
                <th scope="col">{t('hosted.budget.columns.budget')}</th>
                {actuals && <th scope="col">{t(group === 'income' ? (profile.business ? 'hosted.budget.columns.collected' : 'hosted.budget.columns.received') : 'hosted.budget.columns.spent')}</th>}
                {actuals && <th scope="col">{t('hosted.budget.columns.remaining')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ row, line }) => {
                const name = lineName(line, names, t);
                return (
                  <tr key={line.id} data-testid="budget-row" data-over={row.over || undefined}>
                    <th scope="row">
                      <span className="hp-budget-name">
                        <button type="button" className="hp-budget-open press" dir="auto" onClick={() => onLine(line.id)}>{name}</button>
                        {line.office && <OfficeWroteMark writer={{ kind: line.office.action === 'added' ? 'added' : 'edited', office: line.office.name }} />}
                        {row.over && <span className="hp-budget-over" data-testid="budget-over">{t('hosted.budget.over', { amount: amountText(overBy(row.remaining!), line.currency, language) })}</span>}
                      </span>
                      {actuals && <Bar group={group} row={row} currency={line.currency} pace={group === 'someMonths' ? null : pace} />}
                    </th>
                    <td><BudgetAmount value={row.budgeted} currency={line.currency} /></td>
                    {actuals && <td><Actual profile={profile} office={office} line={line} row={row} month={month.month} name={name} /></td>}
                    {actuals && <td><BudgetAmount value={remainingShown(row.remaining!)} currency={line.currency} /></td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        );
      })}
    </div>
  );
}

function Bar({ group, row, currency, pace }: { group: Group; row: MonthRow; currency: Currency; pace: number | null }) {
  return (
    <span className="hp-budget-track" aria-hidden="true" data-tone={row.over ? 'over' : group === 'income' ? 'income' : 'expense'}>
      <span style={{ inlineSize: `${shareOf(row.actual ?? '0', row.budgeted, currency)}%` }} />
      {pace !== null && <i style={{ insetInlineStart: `${pace}%` }} />}
    </span>
  );
}

/** What was spent opens the expenses behind it: the category's, in that month and currency. */
function Actual({ profile, office, line, row, month, name }: { profile: HostedProfile; office: boolean; line: BudgetLine; row: MonthRow; month: string; name: string }) {
  const { t } = useLanguage();
  const amount = <BudgetAmount value={row.actual!} currency={line.currency} />;
  if (office || line.direction !== 'OUT' || !line.categoryId || /^-?[0.]+$/.test(row.actual!)) return amount;
  return (
    <Link to={`/p/${profile.id}/expenses`} search={{ view: 'receipts', categoryId: line.categoryId, currency: line.currency, from: `${month}-01`, to: monthLastDay(month) } as never} className="hp-budget-door" aria-label={t('hosted.budget.openSpent', { name })}>
      {amount}
    </Link>
  );
}

/** What has no line this month, each a tap from becoming one. */
function NotBudgeted({ month, currency, names, onAdd }: { month: BudgetMonth; currency: Currency | null; names: Names; onAdd: ((draft: LineDraft) => void) | null }) {
  const { t } = useLanguage();
  const rows = month.notBudgeted.filter((r) => currency === null || r.currency === currency);
  if (rows.length === 0) return null;
  return (
    <section className="hp-budget-loose" aria-labelledby="hp-budget-loose" data-testid="budget-loose">
      <h3 id="hp-budget-loose">{t('hosted.budget.notBudgeted')}</h3>
      <ul>
        {rows.map((r) => {
          const name = lineName({ direction: r.direction, name: null, categoryId: r.categoryId, customerId: r.customerId, transfer: null }, names, t);
          return (
            <li key={`${r.direction}|${r.categoryId}|${r.customerId}|${r.currency}`}>
              <span dir="auto">{name}</span>
              <BudgetAmount value={r.total} currency={r.currency} />
              {onAdd && (
                <button type="button" className="hp-link-button press" aria-label={t('hosted.budget.addLineFor', { name })} onClick={() => onAdd({ direction: r.direction, categoryId: r.categoryId, customerId: r.customerId, currency: r.currency })}>
                  {t('hosted.budget.addLine')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

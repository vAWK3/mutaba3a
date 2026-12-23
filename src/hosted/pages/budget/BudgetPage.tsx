import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { LockIcon, InfoIcon } from '../../../components/icons/generated';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage } from '../../../lib/i18n/core';
import { trackBudget } from '../../analytics/budgetAnalytics';
import type { HostedProfile } from '../../api/client';
import { Empty, Skeleton, Unreachable } from '../../components/QueryView';
import { Scene } from '../../components/Scene';
import { useBudget, useBudgets } from '../../data/budgetQueries';
import { nextPlanOf } from '../../data/planUsage';
import { formatInstant, todayLocalISO } from '../../format/dates';
import { useMeOrNull } from '../../session/me';
import { BudgetApprove } from './BudgetApprove';
import { BudgetBuilderDrawer } from './BudgetBuilderDrawer';
import { yearName } from './budgetFormat';
import { BudgetLimitNotice } from './BudgetLimitNotice';
import { BudgetLineDrawer, type LineDraft } from './BudgetLineDrawer';
import { BudgetMonthView } from './BudgetMonthView';
import { monthShown, yearShown, yearsOf, type BudgetSearch } from './budgetRules';
import './budget.css';

/**
 * MUT-1518, 1519 (epic MUT-1513, ADR-743): the one place a budget is built, edited and approved, at `/p/:id/budget` (✦ More)
 * and in a client's book (`office`). A draft shows its chip and, to an owner, Approve; an approved one shows neither. Month
 * is the only view until the year (MUT-2293) and cash flow (MUT-2292) ship, so there is no tab row yet.
 */
export function BudgetPage({ profile, search, setSearch, office = false }: { profile: HostedProfile; search: BudgetSearch; setSearch: (next: BudgetSearch) => void; office?: boolean }) {
  const { t, language } = useLanguage();
  const today = todayLocalISO();
  const list = useBudgets(profile.id);
  const me = useMeOrNull();
  const [adding, setAdding] = useState<LineDraft | null>(null);
  const years = list.data ? yearsOf(list.data) : [];
  const year = list.data ? yearShown(years, search.year, list.data.currentYear, today) : null;
  const detail = useBudget(profile.id, year?.budget?.id ?? null);
  const Heading = office ? 'h2' : 'h1';
  const go = (patch: Partial<BudgetSearch>) => setSearch({ ...search, ...patch });

  if (list.isPending) return <Skeleton rows={6} />;
  if (list.isError || !year) return <Unreachable onRetry={() => void list.refetch()} />;

  const { budget } = year;
  const { canEdit, canApprove } = list.data;
  const opened = detail.data?.lines.find((l) => l.id === search.budgetLine) ?? null;
  const month = monthShown(year.months, search.month, today);
  // The first visit opens the builder by itself: never an empty page to fill (ux.md D1).
  const building = canEdit && !budget && year.allowed && (search.budgetBuilder === '1' || (search.budgetBuilder === undefined && list.data.budgets.length === 0));

  return (
    <div className="hp-budget" data-testid="budget-page">
      <header className="hp-budget-head">
        <Heading className="hp-budget-title">{t('hosted.budget.title')}</Heading>
        {years.length > 1 && (
          <SegmentedControl<string>
            ariaLabel={t('hosted.budget.year')}
            value={String(year.fiscalYear)}
            onChange={(value) => setSearch({ year: years.find((y) => String(y.fiscalYear) === value)!.fiscalYear, ...(search.budgetBuilder ? { budgetBuilder: '0' } : {}) })}
            options={years.map((y) => ({ value: String(y.fiscalYear), label: yearName(y.months) }))}
          />
        )}
        {budget && <BudgetApprove key={budget.id} profileId={profile.id} budget={budget} canApprove={canApprove} name={yearName(year.months)} />}
        <span className="hp-budget-head-end">
          {budget && canEdit && (
            <Button variant="secondary" size="sm" onClick={() => setAdding({ direction: 'OUT' })} data-testid="budget-add-line">
              {t('hosted.budget.addLine')}
            </Button>
          )}
        </span>
      </header>
      {!canEdit && (
        <p className="hp-readonly" role="note">
          <LockIcon className="hp-banner-icon" />
          <span>{t('hosted.budget.readOnly')}</span>
        </p>
      )}
      {budget?.status === 'DRAFT' && budget.prepared && canApprove && (
        <p className="hp-banner hp-banner-info" role="note" data-testid="budget-prepared">
          <InfoIcon className="hp-banner-icon" />
          <span>{t(budget.prepared.accountant ? (budget.prepared.name ? 'hosted.budget.preparedByAccountant' : 'hosted.budget.preparedByAccountantPlain') : 'hosted.budget.preparedBy', { name: budget.prepared.name ?? '—', date: formatInstant(budget.prepared.at, language) })}</span>
        </p>
      )}
      {!year.allowed ? (
        <BudgetLimitNotice limit="budgetYears" cap={1} nextPlan={nextPlanOf(me?.plan?.current ?? 'starter')} canUpgrade={!office} />
      ) : !budget ? (
        <Empty
          title={t('hosted.budget.empty', { year: yearName(year.months) })}
          art={<Scene name="budget-empty" motion="drop-in" />}
          action={canEdit ? <Button onClick={() => go({ budgetBuilder: '1' })} data-testid="budget-build">{t('hosted.budget.build')}</Button> : undefined}
        />
      ) : detail.isPending ? (
        <Skeleton rows={6} />
      ) : detail.isError ? (
        <Unreachable onRetry={() => void detail.refetch()} />
      ) : (
        <BudgetMonthView
          profile={profile}
          office={office}
          budget={budget}
          lines={detail.data.lines}
          month={month}
          today={today}
          onMonth={(next) => go({ month: next })}
          onLine={(id) => go({ budgetLine: id })}
          onAdd={canEdit ? setAdding : null}
        />
      )}
      {building && (
        <BudgetBuilderDrawer
          profile={profile}
          year={year}
          cap={list.data.lineCap}
          onClose={() => setSearch({ ...search, year: year.fiscalYear, budgetBuilder: '0' })}
          onBuilt={(lines, history) => {
            trackBudget('budget_built', { lines, history });
            setSearch({ year: year.fiscalYear });
          }}
        />
      )}
      {adding && budget && <BudgetLineDrawer profile={profile} budget={budget} baseCurrency={list.data.baseCurrency} today={today} draft={adding} line={null} office={office} onClose={() => setAdding(null)} />}
      {opened && budget && <BudgetLineDrawer key={`${opened.id}:${opened.version}`} profile={profile} budget={budget} baseCurrency={list.data.baseCurrency} today={today} line={opened} office={office} onClose={() => go({ budgetLine: undefined })} />}
    </div>
  );
}

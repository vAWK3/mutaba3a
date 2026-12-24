import { MoreActionsMenu, type MoreAction } from '../../components/MoreActionsMenu';
import { useLanguage } from '../../../lib/i18n/core';
import { trackIncomeBucketOpened } from '../../analytics/moneyLists';
import { useWaitingOn } from '../../data/waitingQueries';
import type { IncomePageSearch } from '../../data/filters';
import { incomeStatesFor, useIncomeViewFacts, type IncomeStateValue } from '../views/incomeViews';

/**
 * MUT-2073 (ADR-603, wireframe B): Income's one State filter, the single control over Documents. All · To collect · Collected,
 * To issue (To attach while the profile issues elsewhere) and To review (the invoice inbox, or To review's income view, shown in place, MUT-2227) are its entries; a dot
 * on the button says invoices wait. It replaces Income's row of view tabs on a business profile.
 */
export function IncomeStateFilter({ active, setSearch, children }: { active: IncomeStateValue; setSearch: (next: IncomePageSearch) => void; /** MUT-2387: what stands beside the control. */ children?: React.ReactNode }) {
  const { t } = useLanguage();
  const facts = useIncomeViewFacts();
  // MUT-2542: with Waiting for you, what waits is there and To review leaves this filter
  const waitingOn = useWaitingOn();
  const options = incomeStatesFor({ ...facts, review: facts.review && !waitingOn });
  const labelOf = (option: ReturnType<typeof incomeStatesFor>[number]) =>
    option.key === 'all'
      ? t('hosted.incomeDocuments.filter.all')
      : option.key === 'toReview'
        ? option.count !== undefined
          ? t('hosted.incomeDocuments.state.toReviewCount', { count: option.count })
          : t('hosted.incomeDocuments.state.toReview')
        : t(`hosted.invoices.tabs.${option.key}`);

  const choose = (value: IncomeStateValue) => {
    if (value === 'to-review') {
      setSearch({ view: 'documents', state: 'to-review' } as IncomePageSearch);
    } else if (value === 'to-issue') {
      trackIncomeBucketOpened('to_issue');
      setSearch({ view: 'to-issue' } as IncomePageSearch);
    } else {
      setSearch({ view: 'documents', ...(value === 'all' ? {} : { state: value }) } as IncomePageSearch);
    }
  };

  const actions: MoreAction[] = options.map((option) => ({ label: labelOf(option), current: option.value === active, onSelect: () => choose(option.value) }));
  const current = options.find((option) => option.value === active) ?? options[0]!;
  const waiting = (facts.invoices?.toReview ?? 0) > 0;
  return (
    <div className="hp-undoc-bar">
      <div className="hp-income-state">
      <MoreActionsMenu label={t('hosted.incomeDocuments.filter.label')} actions={actions} buttonClassName="btn btn-secondary btn-sm">
        <span data-testid="income-state-button">{current.value === 'all' ? t('hosted.incomeDocuments.state.label') : labelOf(current)} ▾</span>
        {waiting && <span className="hp-income-state-dot" data-testid="income-state-dot" aria-hidden="true" />}
      </MoreActionsMenu>
      </div>
      {children}
    </div>
  );
}

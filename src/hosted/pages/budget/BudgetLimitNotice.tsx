import { useEffect } from 'react';
import { ErrorIcon } from '../../../components/icons/generated';
import { useT } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackBudget } from '../../analytics/budgetAnalytics';
import { UpgradeTo } from '../../components/PlanLimitNotice';
import type { SellablePlan } from '../../data/planUsage';

/** MUT-1518: a budget's plan limit: what the plan includes, and Upgrade where a plan can be bought here. */
export function BudgetLimitNotice({ limit, cap, nextPlan, canUpgrade }: { limit: 'budgetLines' | 'budgetYears'; cap: number; nextPlan: SellablePlan | null; canUpgrade: boolean }) {
  const t = useT();
  const tp = useTp();
  useEffect(() => trackBudget('budget_limit_reached', { limit: limit === 'budgetLines' ? 'lines' : 'years' }), [limit]);
  return (
    <section className="hp-banner hp-banner-warning hp-lapse-banner" role="alert" data-testid="budget-limit" data-limit={limit}>
      <ErrorIcon className="hp-banner-icon" />
      <div className="hp-lapse-banner-body">
        <p className="hp-lapse-banner-title">{limit === 'budgetLines' ? tp('hosted.budget.limit.lines', cap) : t('hosted.budget.limit.years')}</p>
        {canUpgrade && nextPlan && (
          <div className="hp-lapse-banner-actions">
            <UpgradeTo plan={nextPlan} size="sm" />
          </div>
        )}
      </div>
    </section>
  );
}

import { useId } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import { trackBudget } from '../analytics/budgetAnalytics';
import type { HostedProfile } from '../api/client';
import { useBudgetOn, useFiscalYear, useSetFiscalYear } from '../data/budgetQueries';
import { monthName } from '../pages/budget/budgetFormat';
import { RowGroup } from './YouRows';

/** MUT-1518 (ADR-743): the month the profile's financial year starts in, on its settings page. Owners only; saved on change. */
export function FiscalYearRow({ profile }: { profile: HostedProfile }) {
  const { t, language } = useLanguage();
  const id = useId();
  const shown = useBudgetOn() && profile.owned === true;
  const setting = useFiscalYear(profile.id, shown);
  const save = useSetFiscalYear(profile.id);
  if (!shown || !setting.data) return null;
  const month = save.isPending ? save.variables : setting.data.startMonth;
  return (
    <>
      <RowGroup>
        <div className="hp-you-row hp-you-row--control">
          <label className="hp-you-row-text" htmlFor={id}>{t('hosted.budget.fiscalYear')}</label>
          <select
            className="input"
            id={id}
            value={String(month)}
            disabled={save.isPending}
            onChange={(e) => save.mutate(e.target.selectedIndex + 1, { onSuccess: ({ startMonth }) => trackBudget('fiscal_year_set', { start_month: startMonth }) })}
          >
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>{monthName(`2027-${String(i + 1).padStart(2, '0')}`, language, 'long', false)}</option>
            ))}
          </select>
        </div>
      </RowGroup>
      {save.isError && <p role="alert" className="hp-you-row-note">{t('hosted.budget.errors.failed')}</p>}
    </>
  );
}

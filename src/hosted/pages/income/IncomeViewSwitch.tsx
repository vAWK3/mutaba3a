import { useNavigate } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import { pickShellOverlay } from '../../data/filters';
import { useProfile } from '../../session/me';
import { incomeChipTarget, incomeChipsFor, useIncomeViewFacts, type IncomeChip } from '../views/incomeViews';

/**
 * MUT-1413: Income's view chips, Owed · Invoices · Received · To issue · Documents. A chip is a view of the one page
 * (`?view=`), except Invoices, the inbox's own page. Switching keeps the shell's keys and drops the filters, because each
 * view has its own.
 */
export function IncomeViewSwitch({ active }: { active: IncomeChip }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const facts = useIncomeViewFacts();
  const options = incomeChipsFor(facts).map((option) => ({
    value: option.value,
    label: option.count !== undefined ? t(`hosted.invoices.tabs.${option.key}`, { count: option.count }) : t(`hosted.invoices.tabs.${option.key}`),
  }));
  return (
    <SegmentedTabs<IncomeChip>
      label={t('hosted.invoices.tabs.label')}
      className="hp-income-views"
      options={options}
      value={active}
      onChange={(next) => {
        const target = incomeChipTarget(profile.id, next);
        void navigate({ to: target.to, search: (prev: Record<string, unknown>) => ({ ...pickShellOverlay(prev), ...target.search }) } as never);
      }}
    />
  );
}

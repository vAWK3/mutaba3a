import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import { api } from '../../api/client';
import { pickShellOverlay } from '../../data/filters';
import { profileKey, useProfile } from '../../session/me';

/** MUT-2622: You's Money in, and what is owed to the person, only for someone who has any. */
export function MoneyInTabs({ active }: { active: 'in' | 'owed' }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const owed = useQuery({ queryKey: profileKey(profile.id, 'receivables', 'any'), queryFn: () => api.receivables(profile.id, { limit: 1 }) });
  if (active === 'in' && !(owed.data && owed.data.items.length > 0)) return null;
  return (
    <SegmentedTabs<'in' | 'owed'>
      className="hp-tabs"
      label={t('hosted.moneyIn.title')}
      options={[
        { value: 'in', label: t('hosted.moneyIn.title') },
        { value: 'owed', label: t('hosted.income.kindOwed') },
      ]}
      value={active}
      onChange={(next) => void navigate({ to: `/p/${profile.id}/owed`, search: (prev: Record<string, unknown>) => ({ ...pickShellOverlay(prev), ...(next === 'owed' ? { view: 'owed' } : {}) }) } as never)}
    />
  );
}

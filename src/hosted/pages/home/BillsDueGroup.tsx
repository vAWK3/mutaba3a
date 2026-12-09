import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { Bill } from '../../api/client';
import { billDueLabel, homeBillsDue, HOME_BILLS_SHOWN } from '../../data/billRules';
import { HomeGroup } from './HomeGroup';

/**
 * Bills due (MUT-309, S9, AC9; DR3): bills overdue, then due within seven days, by vendor and how late or how soon;
 * each opens its bill. No amounts (home shows no totals). The caller passes the open bills due on or before a week from
 * today and hides the group when none are left.
 */
export function BillsDueGroup({ profileId, bills, today }: { profileId: string; bills: readonly Bill[]; today: string }) {
  const { t } = useLanguage();
  const tp = useTp();
  const due = homeBillsDue(bills, today, bills.length);
  if (due.length === 0) return null;
  const shown = due.slice(0, HOME_BILLS_SHOWN);
  return (
    <HomeGroup
      title={t('hosted.bills.home.title')}
      count={due.length}
      countLabel={tp('hosted.bills.home.count', due.length)}
      seeAll={{ to: `/p/${profileId}/expenses/bills`, label: t('hosted.home.seeAll'), name: t('hosted.bills.home.seeAll') }}
    >
      <ul className="hp-home-people">
        {shown.map((bill) => {
          const label = billDueLabel(bill, today);
          const late = label?.key === 'hosted.bills.due.late';
          return (
            <li key={bill.id}>
              <Link to={`/p/${profileId}/expenses`} search={{ view: 'bills', bill: bill.id }} dir="auto">
                {bill.vendor}
              </Link>
              <span className={late ? 'hp-home-late' : 'hp-home-late-neutral'}>
                {label === null ? null : 'count' in label ? tp(label.key, label.count) : label.key === 'hosted.bills.due.today' ? t(label.key) : null}
              </span>
            </li>
          );
        })}
      </ul>
    </HomeGroup>
  );
}

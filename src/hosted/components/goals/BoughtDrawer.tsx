import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { useExpenses } from '../../data/expenseQueries';
import type { GoalActions } from '../../data/goalQueries';
import type { Goal } from '../../data/goalRules';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { ShowMore } from '../../pages/views/shared';
import { Drawer } from '../Drawer';
import { ExpenseDrawer } from '../ExpenseDrawer';
import { Empty, QueryView, Skeleton } from '../QueryView';

/** Bought it: the real expense, so the purchase counts once. Record it now makes it first; it is then the first of the list. */
export function BoughtDrawer({ profile, goal, actions, onClose }: { profile: HostedProfile; goal: Goal; actions: GoalActions; onClose: () => void }) {
  const { t, language } = useLanguage();
  const [recording, setRecording] = useState(false);
  const list = useExpenses(profile.id, {});
  if (recording)
    return <ExpenseDrawer profileId={profile.id} timezone={profile.timezone} mode="create" onCreated={() => setRecording(false)} onClose={() => setRecording(false)} firm={false} defaultCurrency={profile.defaultCurrency} />;
  return (
    <Drawer
      title={t('hosted.goals.chooseExpense')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={() => setRecording(true)}>
            {t('hosted.goals.recordNow')}
          </Button>
        </div>
      }
    >
      <QueryView queries={[list]} data={list.data} loading={<Skeleton rows={4} />} isEmpty={(items) => items.length === 0} empty={<Empty title={t('hosted.moneyPages.noExpenses')} />}>
        {(items) => (
          <ul className="hp-goal-ways">
            {items.map((expense) => (
              <li key={expense.id}>
                <button type="button" className="hp-goal-way hp-goal-expense press" disabled={actions.busy} onClick={() => void actions.buy(goal, expense.id).then((done) => done && onClose())}>
                  <b>
                    <bdi dir="auto">{expense.title ?? expense.vendor ?? '—'}</bdi>
                  </b>
                  <DecimalAmount value={expense.amount} currency={expense.currency} />
                  <span>{formatDay(expense.occurredOn, language)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
      <ShowMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
    </Drawer>
  );
}

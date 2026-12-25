import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import type { GoalActions } from '../../data/goalQueries';
import { asksThisMonth, minorOf, type Goal } from '../../data/goalRules';
import { GoalAmountDrawer } from './GoalAmountDrawer';
import { GoalBehindDrawer } from './GoalBehindDrawer';
import { useGoalText } from './goalText';

/**
 * This month's amount for one goal: set it aside, change it, or what was answered with its Undo. Nothing is counted
 * without a press. Nothing shows when the month asks for nothing. Also on You's Home.
 */
export function GoalMonth({ goal, today, actions }: { goal: Goal; today: string; actions: GoalActions }) {
  const { t, money, thisMonth } = useGoalText(today);
  const [open, setOpen] = useState<'change' | 'behind' | null>(null);
  const { done, skipped } = goal.thisMonth;
  const asks = asksThisMonth(goal);
  const suggested = minorOf(goal.thisMonth.suggested ?? '0', goal.currency);
  const behind = minorOf(goal.plan?.behind ?? '0', goal.currency);
  if (!asks && !done && !skipped && behind === 0) return null;
  return (
    <div className="hp-goal-month" data-testid="goal-month">
      {behind > 0 && (
        <button type="button" className="hp-goal-behind press" onClick={() => setOpen('behind')}>
          {t('hosted.goals.needsChange', { name: goal.name })}
        </button>
      )}
      {(done || skipped) && (
        <p className="hp-goal-answered">
          <span role="status">{t(done ? 'hosted.goals.doneFor' : 'hosted.goals.skippedFor', { month: thisMonth })}</span>
          <Button variant="secondary" size="sm" disabled={actions.busy} onClick={() => void actions.undoMonth(goal)}>
            {t('hosted.moneyPages.undo')}
          </Button>
        </p>
      )}
      {asks && (
        <div className="hp-goal-ask">
          {suggested > 0 && (
            <Button variant="primary" disabled={actions.busy} onClick={() => void actions.setMonth(goal, suggested)}>
              {t('hosted.goals.setAsideFor', { amount: money(suggested, goal.currency), month: thisMonth })}
            </Button>
          )}
          <Button variant="secondary" disabled={actions.busy} onClick={() => setOpen('change')}>
            {t(suggested > 0 ? 'hosted.goals.change' : 'hosted.goals.setAsideMonth')}
          </Button>
        </div>
      )}
      {open === 'change' && (
        <GoalAmountDrawer
          title={t('hosted.goals.setAsideMonth')}
          goalName={goal.name}
          currency={goal.currency}
          minor={suggested > 0 ? suggested : null}
          busy={actions.busy}
          onSave={(minor) => actions.setMonth(goal, minor)}
          onClose={() => setOpen(null)}
          extra={
            <Button type="button" variant="secondary" disabled={actions.busy} onClick={() => void actions.skipMonth(goal).then((ok) => ok && setOpen(null))}>
              {t('hosted.goals.skip')}
            </Button>
          }
        />
      )}
      {open === 'behind' && <GoalBehindDrawer goal={goal} today={today} actions={actions} onClose={() => setOpen(null)} />}
    </div>
  );
}

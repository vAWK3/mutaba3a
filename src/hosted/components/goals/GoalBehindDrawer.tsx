import { Button } from '../../../components/ui/Button';
import type { GoalActions } from '../../data/goalQueries';
import { minorOf, monthNumber, waysOn, type Goal, type WayOn } from '../../data/goalRules';
import { useT } from '../../../lib/i18n/core';
import { Drawer } from '../Drawer';
import { useGoalText } from './goalText';

/** After a month that closed with nothing set aside: up to three ways on, or leaving the goal as it is. */
export function GoalBehindDrawer({ goal, today, actions, onClose }: { goal: Goal; today: string; actions: GoalActions; onClose: () => void }) {
  const t = useT();
  const text = useGoalText(today);
  const now = monthNumber(today);
  const ways = waysOn(goal, now);
  const before = ways.find((w) => w.key !== 'later');
  const take = async (way: WayOn | null) => {
    const done = way && Object.keys(way.patch).length > 0 ? await actions.patch(goal, way.patch) : await actions.passClosedMonth(goal, way === null);
    if (done) onClose();
  };
  const words = (way: WayOn): [string, string] => {
    const amount = text.money(way.key === 'smaller' ? way.amountMinor : way.plan.monthlyMinor, goal.currency);
    const month = text.month(way.plan.finishMonth);
    if (way.key === 'more') return [t('hosted.goals.more'), t('hosted.goals.stillBy', { amount, month })];
    if (way.key === 'later') return [text.tp('hosted.goals.later', Math.max(1, way.plan.finishMonth - (before?.plan.finishMonth ?? way.plan.finishMonth))), t('hosted.goals.inMonth', { amount, month })];
    return [t(goal.kind === 'TRIP' ? 'hosted.goals.smallerTrip' : 'hosted.goals.smaller'), t('hosted.goals.smallerStill', { amount, month })];
  };
  return (
    <Drawer
      title={t('hosted.goals.needsChange', { name: goal.name })}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" disabled={actions.busy} onClick={() => void take(null)}>
            {t('hosted.goals.leaveIt')}
          </Button>
        </div>
      }
    >
      <p>{t('hosted.goals.behind', { amount: text.money(minorOf(goal.plan?.behind ?? '0', goal.currency), goal.currency) })}</p>
      <ul className="hp-goal-ways">
        {ways.map((way) => {
          const [title, detail] = words(way);
          return (
            <li key={way.key}>
              <button type="button" className="hp-goal-way press" disabled={actions.busy} onClick={() => void take(way)}>
                <b>{title}</b>
                <span>{detail}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Drawer>
  );
}

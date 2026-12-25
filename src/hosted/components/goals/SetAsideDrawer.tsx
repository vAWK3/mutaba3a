import { useId, useState } from 'react';
import type { HostedProfile } from '../../api/client';
import { useGoalActions, useGoals } from '../../data/goalQueries';
import { asksThisMonth, minorOf, savingGoals, type Goal } from '../../data/goalRules';
import { todayInZone } from '../../format/dates';
import { useT } from '../../../lib/i18n/core';
import { Drawer } from '../Drawer';
import { QueryView, Skeleton } from '../QueryView';
import { GoalAmountDrawer } from './GoalAmountDrawer';
import { NewGoalDrawer } from './GoalFormDrawer';

/** + › Set aside for a goal: which goal and how much. It is the month's amount while the month asks for one, else money added besides. With no goal yet, a new one. */
export function SetAsideDrawer({ profile, onClose, onSaved }: { profile: HostedProfile; onClose: () => void; onSaved: (goalId: string) => void }) {
  const t = useT();
  const goals = useGoals(profile.id);
  // Kept once read, so saving doesn't take the form away under the person
  const [shown, setShown] = useState<Goal[] | null>(null);
  if (!shown && goals.data && !goals.isError) setShown(savingGoals(goals.data.goals));
  if (!shown)
    return (
      <Drawer title={t('hosted.nav.create.set_aside')} onClose={onClose} closeLabel={t('common.close')}>
        <QueryView queries={[goals]} data={goals.data} loading={<Skeleton rows={2} />}>
          {() => null}
        </QueryView>
      </Drawer>
    );
  return shown.length === 0 ? <NewGoalDrawer profile={profile} onClose={onClose} onSaved={onSaved} /> : <Amount profile={profile} goals={shown} onClose={onClose} onSaved={onSaved} />;
}

function Amount({ profile, goals, onClose, onSaved }: { profile: HostedProfile; goals: Goal[]; onClose: () => void; onSaved: (goalId: string) => void }) {
  const t = useT();
  const id = useId();
  const actions = useGoalActions(profile.id, todayInZone(profile.timezone));
  const [goal, setGoal] = useState(goals[0]!);
  const suggested = asksThisMonth(goal) ? minorOf(goal.thisMonth.suggested ?? '0', goal.currency) : 0;
  return (
    <GoalAmountDrawer
      key={goal.id}
      title={t('hosted.nav.create.set_aside')}
      {...(goals.length === 1 ? { goalName: goal.name } : {})}
      currency={goal.currency}
      minor={suggested > 0 ? suggested : null}
      busy={actions.busy}
      onSave={async (minor) => {
        const done = await (asksThisMonth(goal) ? actions.setMonth(goal, minor) : actions.addMoney(goal, minor));
        if (done) onSaved(goal.id);
        return false;
      }}
      onClose={onClose}
    >
      {goals.length > 1 && (
        <div className="form-group">
          <label className="form-label" htmlFor={`${id}-goal`}>
            {t('hosted.goals.goal')}
          </label>
          <select id={`${id}-goal`} className="input" value={goal.id} onChange={(e) => setGoal(goals.find((g) => g.id === e.target.value)!)}>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </GoalAmountDrawer>
  );
}

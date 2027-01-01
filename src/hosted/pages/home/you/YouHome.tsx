import { useId, useState, type RefObject } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../../components/ui/Button';
import { useLanguage } from '../../../../lib/i18n/core';
import { api, type HostedProfile } from '../../../api/client';
import { NewGoalDrawer } from '../../../components/goals/GoalFormDrawer';
import { GoalMonth } from '../../../components/goals/GoalMonth';
import { GoalPicture } from '../../../components/goals/GoalPicture';
import { MoneyQuestions } from '../../../components/moneyIn/Questions';
import { useMoneyQuestions } from '../../../data/moneyInQueries';
import { useGoalText } from '../../../components/goals/goalText';
import { QueryView, Skeleton } from '../../../components/QueryView';
import { trackWaitingItemOpened } from '../../../analytics/waitingAnalytics';
import { monthFiguresKey, useGoalActions, useGoals } from '../../../data/goalQueries';
import { openGoals, type Goal } from '../../../data/goalRules';
import { useWaitingList } from '../../../data/waitingQueries';
import { todayInZone } from '../../../format/dates';
import { Reveal } from '../business/FiguresReveal';
import { CalmLine, HomeNotices } from '../HomeTodo';
import { WaitingRow, WaitingStates } from '../../waiting/WaitingParts';
import { homeRows, monthSlots } from './youHomeRules';
import { YourAccountant } from '../YourAccountant';

/**
 * MUT-2455 (epic MUT-2445, ADR-775; Home A "The goal", Basel 2026-12-24): You's Home. The main goal's picture with this
 * month's one press, and the other goals; beside them what waits and this month's figures, which are read only on Show.
 * Your year joins the second column when it is built.
 */
export function YouHome({ profile, heading }: { profile: HostedProfile; heading?: RefObject<HTMLHeadingElement | null> }) {
  return (
    <>
      <HomeNotices heading={heading} />
      <div className="hp-home-you hp-home-page">
        <div className="hp-home-you-col">
          <GoalArea profile={profile} />
        </div>
        <div className="hp-home-you-col">
          <WaitingArea profile={profile} />
          <YourAccountant profile={profile} />
          <MonthArea profile={profile} />
        </div>
      </div>
    </>
  );
}

function GoalArea({ profile }: { profile: HostedProfile }) {
  const { t } = useLanguage();
  const goals = useGoals(profile.id);
  const [creating, setCreating] = useState(false);
  return (
    <section aria-label={t('hosted.nav.places.goals')} data-testid="you-goal">
      <QueryView queries={[goals]} data={goals.data} loading={<Skeleton rows={4} />}>
        {(d) => {
          const [main, ...others] = openGoals(d.goals);
          if (!main)
            return (
              <div className="hp-home-you-first">
                <GoalPicture kind="TRIP" percent={50} />
                <p>{t('hosted.goals.first')}</p>
                <Button variant="primary" onClick={() => setCreating(true)}>
                  {t('hosted.goals.new')}
                </Button>
              </div>
            );
          return (
            <>
              <MainGoal key={main.id} profile={profile} goal={main} />
              {others.length > 0 && <OtherGoals profileId={profile.id} goals={others} />}
            </>
          );
        }}
      </QueryView>
      {creating && <NewGoalDrawer profile={profile} onClose={() => setCreating(false)} onSaved={() => setCreating(false)} />}
    </section>
  );
}

function MainGoal({ profile, goal }: { profile: HostedProfile; goal: Goal }) {
  const today = todayInZone(profile.timezone);
  const { t, tp } = useGoalText(today);
  const actions = useGoalActions(profile.id, today);
  const state = goal.state === 'REACHED' ? t('hosted.goals.reached') : goal.state === 'PAUSED' ? t('hosted.goals.paused') : goal.plan ? tp('hosted.goals.monthsToGo', goal.plan.monthsLeft) : null;
  return (
    <>
      <Link to={`/p/${profile.id}/goals`} search={{ goal: goal.id } as never} className="hp-home-you-goal press">
        <GoalPicture kind={goal.kind} percent={goal.percent} reached={goal.state === 'REACHED'} />
        <span className="hp-home-you-name">
          <bdi dir="auto">{goal.name}</bdi> <span>{goal.percent}%</span>
        </span>
        {state && <span className="hp-home-you-state">{state}</span>}
      </Link>
      {goal.state === 'ACTIVE' && <GoalMonth goal={goal} today={today} actions={actions} />}
    </>
  );
}

function OtherGoals({ profileId, goals }: { profileId: string; goals: Goal[] }) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <section className="hp-home-you-others" aria-labelledby={id}>
      <h2 id={id} className="hp-home-section-title">
        {t('hosted.home.you.otherGoals')}
      </h2>
      <ul className="hp-home-box">
        {goals.map((goal) => (
          <li key={goal.id}>
            <Link to={`/p/${profileId}/goals`} search={{ goal: goal.id } as never} className="hp-home-you-other press">
              <GoalPicture kind={goal.kind} percent={goal.percent} />
              <bdi dir="auto">{goal.name}</bdi>
              <span>{goal.percent}%</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WaitingArea({ profile }: { profile: HostedProfile }) {
  const profileId = profile.id;
  const money = useMoneyQuestions(profile);
  const { t } = useLanguage();
  const id = useId();
  const list = useWaitingList(profileId);
  return (
    <section aria-labelledby={id} data-testid="you-waiting">
      <h2 id={id} className="hp-home-section-title">
        {t('hosted.nav.places.waiting')}
      </h2>
      <MoneyQuestions profile={profile} />
      <WaitingStates list={list} failed={(list.data?.failed.length ?? 0) > 0}>
        {(data) => {
          const rows = homeRows(data, profileId);
          if (rows.length === 0) return data.failed.length > 0 || money.questions.length > 0 ? null : <CalmLine />;
          return (
            <>
              <ul className="hp-wait-list">
                {rows.map(({ source, item, door }) => (
                  <WaitingRow key={item.id} source={source} item={item} door={door} onOpen={() => trackWaitingItemOpened('profile', source)} />
                ))}
              </ul>
              {data.total > rows.length && (
                <Link to={`/p/${profileId}/waiting`} className="hp-wait-more">
                  {t('hosted.home.showAll')} {data.total}
                </Link>
              )}
            </>
          );
        }}
      </WaitingStates>
    </section>
  );
}

function MonthArea({ profile }: { profile: HostedProfile }) {
  const { t } = useLanguage();
  const month = todayInZone(profile.timezone).slice(0, 7);
  return <Reveal key={`${profile.id} ${month}`} queryKey={monthFiguresKey(profile.id, month)} read={() => api.savingsMonthSoFar(profile.id)} slots={(data) => monthSlots(data?.soFar ?? null, (key) => t(`hosted.home.you.${key}`))} />;
}

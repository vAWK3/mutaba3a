import { useId, useState, type ReactNode } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { BoughtDrawer } from '../../components/goals/BoughtDrawer';
import { GoalAmountDrawer } from '../../components/goals/GoalAmountDrawer';
import { EditGoalDrawer, NewGoalDrawer } from '../../components/goals/GoalFormDrawer';
import { GoalMonth } from '../../components/goals/GoalMonth';
import { GoalPicture } from '../../components/goals/GoalPicture';
import { useGoalText } from '../../components/goals/goalText';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useGoal, useGoalActions, useGoals, type GoalActions } from '../../data/goalQueries';
import { aimOf, asksStillSetAside, minorOf, monthNumber, monthsTaken, openGoals, percentOf, scheduleOf, stepOf, type Goal, type GoalEntry } from '../../data/goalRules';
import { formatDay, todayInZone } from '../../format/dates';
import { PageHeader } from '../views/shared';
import type { GoalsSearch } from './goalsSearch';

type Open = 'edit' | 'add' | 'takeOut' | 'still' | 'bought' | null;

/**
 * MUT-2461 (epic MUT-2445, ADR-776): You's goals, as drawn with Home A: the open goal's picture filling up, this month's
 * amount, every other goal under it, and its figures, What if and what was set aside beside it. Opened on purpose, so the
 * amounts show. Money set aside is a record: nothing moves in the bank and nothing here is spending.
 */
export function GoalsPage({ profile, search, setSearch }: { profile: HostedProfile; search: GoalsSearch; setSearch: (next: GoalsSearch) => void }) {
  const { t } = useLanguage();
  const goals = useGoals(profile.id);
  const [creating, setCreating] = useState(false);
  const add = (
    <Button variant="primary" onClick={() => setCreating(true)} data-testid="goals-new">
      {t('hosted.goals.new')}
    </Button>
  );
  return (
    <>
      <PageHeader title={t('hosted.nav.places.goals')}>{(goals.data?.goals.length ?? 0) > 0 && add}</PageHeader>
      <QueryView queries={[goals]} data={goals.data} loading={<Skeleton rows={6} />} isEmpty={(d) => d.goals.length === 0} empty={<Empty title={t('hosted.goals.first')} art={<GoalPicture kind="TRIP" percent={50} />} action={add} />}>
        {(d) => {
          const goal = d.goals.find((g) => g.id === search.goal) ?? d.goals[0]!;
          return <GoalView key={goal.id} profile={profile} goal={goal} goals={d.goals} pick={(id) => setSearch({ goal: id })} />;
        }}
      </QueryView>
      {creating && (
        <NewGoalDrawer
          profile={profile}
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false);
            setSearch({ goal: id });
          }}
        />
      )}
    </>
  );
}

function GoalView({ profile, goal, goals, pick }: { profile: HostedProfile; goal: Goal; goals: Goal[]; pick: (id: string) => void }) {
  const today = todayInZone(profile.timezone);
  const { t, tp, money, month } = useGoalText(today);
  const actions = useGoalActions(profile.id, today);
  const detail = useGoal(profile.id, goal.id);
  const entries = detail.data?.entries;
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const { currency } = goal;
  const saved = minorOf(goal.saved, currency);
  const target = minorOf(goal.amount, currency);
  const reached = goal.state === 'REACHED';
  const closed = goal.state === 'CLOSED';
  const others = openGoals(goals);
  const finished = goals.filter((g) => g.state === 'CLOSED');
  const finish = goal.plan ? monthNumber(goal.plan.finishMonth) : goal.targetDate ? monthNumber(goal.targetDate) : null;
  const facts: Array<[string, string]> = [
    [t('hosted.goals.saved'), money(saved, currency)],
    ...(closed ? [] : ([[t('hosted.goals.remaining'), money(minorOf(goal.remaining, currency), currency)]] as Array<[string, string]>)),
    [t('hosted.goals.goal'), money(target, currency)],
    ...(goal.plan
      ? ([
          [t('hosted.goals.expected'), money(minorOf(goal.plan.expected, currency), currency)],
          [t('hosted.goals.aMonth'), money(minorOf(goal.plan.monthly, currency), currency)],
        ] as Array<[string, string]>)
      : []),
    ...(finish !== null && !closed ? ([[t('hosted.goals.by'), month(finish)]] as Array<[string, string]>) : []),
  ];

  return (
    <div className="hp-goals">
      <section className="hp-goals-main" aria-label={goal.name}>
        <GoalPicture kind={goal.kind} percent={goal.percent} name={goal.name} reached={reached || goal.bought !== null} expected={goal.plan ? percentOf(minorOf(goal.plan.expected, currency), target) : null} />
        {goal.state === 'ACTIVE' && <GoalMonth goal={goal} today={today} actions={actions} />}
        {reached && (
          <div className="hp-goal-reached" data-testid="goal-reached">
            <h2>{t('hosted.goals.reached')}</h2>
            {entries && <p>{tp('hosted.goals.reachedIn', monthsTaken(goal, entries, monthNumber(today)), { name: goal.name, amount: money(target, currency) })}</p>}
            <div className="hp-goal-ask">
              <Button variant="primary" disabled={actions.busy} onClick={() => setOpen('bought')}>
                {t('hosted.goals.bought')}
              </Button>
              <Button variant="secondary" disabled={actions.busy} onClick={() => void actions.patch(goal, { state: 'CLOSED' })}>
                {t('hosted.goals.close')}
              </Button>
            </div>
          </div>
        )}
        {closed && (
          <p className="hp-goal-answered">
            <span>{t(goal.bought ? 'hosted.goals.bought' : 'hosted.goals.closed')}</span>
            <Button variant="secondary" size="sm" disabled={actions.busy} onClick={() => void actions.reopen(goal)}>
              {t(goal.bought ? 'hosted.moneyPages.undo' : 'hosted.goals.resume')}
            </Button>
          </p>
        )}
        {asksStillSetAside(goal, today) && (
          <div className="hp-goal-still" data-testid="goal-still">
            <p>{t('hosted.goals.stillThere', { amount: money(saved, currency) })}</p>
            <div className="hp-goal-ask">
              <Button variant="primary" size="sm" disabled={actions.busy} onClick={() => void actions.patch(goal, { stillSetAsideOn: today })}>
                {t('hosted.goals.stillYes')}
              </Button>
              <Button variant="secondary" size="sm" disabled={actions.busy} onClick={() => setOpen('still')}>
                {t('hosted.goals.another')}
              </Button>
            </div>
          </div>
        )}
      </section>

      <section className="hp-goals-facts" aria-labelledby="hp-goal-name">
        <div className="hp-goal-head">
          <h2 id="hp-goal-name">
            <bdi dir="auto">{goal.name}</bdi>
          </h2>
          {!closed && (
            <Button variant="secondary" size="sm" onClick={() => setOpen('edit')}>
              {t('hosted.goals.edit')}
            </Button>
          )}
        </div>
        {(goal.state === 'PAUSED' || goal.plan) && <p className="hp-goal-state">{goal.state === 'PAUSED' ? t('hosted.goals.paused') : tp('hosted.goals.monthsToGo', goal.plan!.monthsLeft)}</p>}
        <dl className="hp-goal-kv">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <bdi>{value}</bdi>
              </dd>
            </div>
          ))}
        </dl>
        {goal.plan && <WhatIf key={goal.version} goal={goal} today={today} />}
        <History goal={goal} entries={entries} actions={actions} today={today} />
        {!closed && (
          <div className="hp-goal-ask">
            <Button variant="secondary" disabled={actions.busy} onClick={() => setOpen('add')}>
              {t('hosted.goals.addMoney')}
            </Button>
            <Button variant="secondary" disabled={actions.busy || saved <= 0} onClick={() => setOpen('takeOut')}>
              {t('hosted.goals.takeOut')}
            </Button>
            {!reached && (
              <Button variant="secondary" disabled={actions.busy} onClick={() => setOpen('bought')}>
                {t('hosted.goals.bought')}
              </Button>
            )}
          </div>
        )}
      </section>

      <div className="hp-goals-all">
        <Tiles title={t('hosted.goals.all')} goals={others} open={goal.id} pick={pick} />
        <Tiles title={t('hosted.goals.finished')} goals={finished} open={goal.id} pick={pick} />
      </div>

      {open === 'edit' && <EditGoalDrawer profile={profile} goal={goal} onClose={close} onDeleted={close} />}
      {open === 'add' && <GoalAmountDrawer title={t('hosted.goals.addMoney')} goalName={goal.name} currency={currency} busy={actions.busy} onSave={(minor) => actions.addMoney(goal, minor)} onClose={close} />}
      {open === 'takeOut' && <GoalAmountDrawer title={t('hosted.goals.takeOut')} goalName={goal.name} currency={currency} most={{ minor: saved, text: t('hosted.goals.upTo', { amount: money(saved, currency) }) }} busy={actions.busy} onSave={(minor) => actions.takeOut(goal, minor)} onClose={close} />}
      {open === 'still' && <GoalAmountDrawer title={t('hosted.goals.another')} goalName={goal.name} currency={currency} minor={saved} zero busy={actions.busy} onSave={(minor) => stillAnother(actions, goal, saved, minor, today)} onClose={close} />}
      {open === 'bought' && <BoughtDrawer profile={profile} goal={goal} actions={actions} onClose={close} />}
    </div>
  );
}

/** What is really there: the difference is written as money added or taken out, then the question is answered for today. */
async function stillAnother(actions: GoalActions, goal: Goal, saved: number, real: number, today: string) {
  let version = goal.version;
  if (real !== saved) {
    const written = await (real > saved ? actions.addMoney(goal, real - saved) : actions.takeOut(goal, saved - real));
    if (!written) return null;
    version = written.goal.version;
  }
  return actions.patch({ ...goal, version }, { stillSetAsideOn: today });
}

/** Another monthly amount, and when it would end. It changes nothing. */
function WhatIf({ goal, today }: { goal: Goal; today: string }) {
  const { t, tp, money } = useGoalText(today);
  const id = useId();
  const monthly = minorOf(goal.plan!.monthly, goal.currency);
  const aim = aimOf(goal);
  const step = stepOf(goal.currency);
  const most = Math.min(Math.max(monthly * 3, step * 10), Math.max(aim.targetMinor - aim.savedMinor, step));
  const max = Math.ceil(most / step) * step;
  const [value, setValue] = useState(Math.min(Math.max(Math.round(monthly / step) * step, step), max));
  const plan = scheduleOf({ ...aim, targetDate: null, monthlyMinor: value }, monthNumber(today));
  if (!plan || max <= step) return null;
  const answer = `${money(value, goal.currency)} · ${tp('hosted.goals.monthsToGo', plan.months)}`;
  return (
    <div className="hp-goal-whatif">
      <h3 id={`${id}-title`}>{t('hosted.goals.whatIf')}</h3>
      <label htmlFor={id}>{t('hosted.goals.aMonth')}</label>
      <input id={id} type="range" min={step} max={max} step={step} value={value} aria-valuetext={answer} aria-describedby={`${id}-title`} onChange={(e) => setValue(e.target.valueAsNumber)} />
      <output htmlFor={id}>{answer}</output>
    </div>
  );
}

function History({ goal, entries, actions, today }: { goal: Goal; entries: GoalEntry[] | undefined; actions: GoalActions; today: string }) {
  const { t, language } = useLanguage();
  const { money } = useGoalText(today);
  const opening = minorOf(goal.opening, goal.currency);
  if (!entries || (entries.length === 0 && opening === 0)) return null;
  const label = (e: GoalEntry): ReactNode => (e.kind === 'SKIP' ? t('hosted.goals.skipped') : money(minorOf(e.amount, goal.currency), goal.currency));
  return (
    <div className="hp-goal-history">
      <h3>{t('hosted.goals.soFar')}</h3>
      <ul>
        {entries.map((e) => (
          <li key={e.id}>
            <span>{formatDay(e.occurredOn, language)}</span>
            <bdi>{label(e)}</bdi>
            {goal.state !== 'CLOSED' && (
              <Button variant="secondary" size="sm" disabled={actions.busy} aria-label={`${t('hosted.moneyPages.undo')}, ${formatDay(e.occurredOn, language)}`} onClick={() => void actions.undoEntry(goal, e.id)}>
                {t('hosted.moneyPages.undo')}
              </Button>
            )}
          </li>
        ))}
        {opening > 0 && (
          <li>
            <span>{t('hosted.goals.savedBefore')}</span>
            <bdi>{money(opening, goal.currency)}</bdi>
          </li>
        )}
      </ul>
    </div>
  );
}

function Tiles({ title, goals, open, pick }: { title: string; goals: Goal[]; open: string; pick: (id: string) => void }) {
  if (goals.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2>{title}</h2>
      <ul className="hp-goal-kinds">
        {goals.map((g) => (
          <li key={g.id}>
            <button type="button" className="hp-goal-tile press" aria-current={g.id === open || undefined} onClick={() => pick(g.id)}>
              <GoalPicture kind={g.kind} percent={g.percent} />
              <span>
                <bdi dir="auto">{g.name}</bdi>
              </span>
              <small>{g.percent}%</small>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

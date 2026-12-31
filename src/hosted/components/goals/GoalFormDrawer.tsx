import { offeredCurrencies } from '../../data/currencyChoice';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { DateField } from '../../../components/ui/DateField';
import { trackGoal } from '../../analytics/goalAnalytics';
import type { Currency, HostedProfile, Schemas } from '../../api/client';
import { GOAL_KINDS, GOAL_NAME_MAX, aimFits, kindKey, minorOf, monthNumber, percentOf, scheduleOf, typedMinor, type Goal, type GoalAim, type GoalKind } from '../../data/goalRules';
import { useDeleteGoal, useGoalActions } from '../../data/goalQueries';
import { minorToDecimal } from '../../format/currencies';
import { todayInZone } from '../../format/dates';
import { Drawer } from '../Drawer';
import { GoalPicture } from './GoalPicture';
import { useGoalText } from './goalText';

const plain = (amount: string | null) => (amount === null ? '' : amount.replace(/\.0+$/, ''));

/** New goal: what for, then the name, how much, by when or how much a month, and what is saved already. The server keeps the plan; the line under the fields says what it comes to. */
export function NewGoalDrawer({ profile, onClose, onSaved }: { profile: HostedProfile; onClose: () => void; onSaved: (goalId: string) => void }) {
  const { t } = useGoalText(todayInZone(profile.timezone));
  const [kind, setKind] = useState<GoalKind | null>(null);
  const saved = useRef(false);
  const left = useRef<GoalKind | null>(null);
  useEffect(() => {
    left.current = kind;
  }, [kind]);
  const close = () => {
    if (left.current && !saved.current) trackGoal('goal_abandoned', left.current);
    onClose();
  };
  if (kind)
    return (
      <GoalForm
        key={kind}
        profile={profile}
        kind={kind}
        onClose={close}
        onSaved={(id) => {
          saved.current = true;
          trackGoal('goal_saved', kind);
          onSaved(id);
        }}
      />
    );
  return (
    <Drawer title={t('hosted.goals.whatFor')} onClose={close} closeLabel={t('common.close')}>
      <ul className="hp-goal-kinds">
        {GOAL_KINDS.map((k) => (
          <li key={k}>
            <button
              type="button"
              className="hp-goal-tile press"
              onClick={() => {
                trackGoal('goal_started', k);
                setKind(k);
              }}
            >
              <GoalPicture kind={k} percent={100} />
              <span>{t(`hosted.goals.kind.${kindKey(k)}`)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Drawer>
  );
}

/** Edit goal: the same fields, which goal is the main one, Pause or Resume, and Delete with its Undo. */
export const EditGoalDrawer = ({ profile, goal, onClose, onDeleted }: { profile: HostedProfile; goal: Goal; onClose: () => void; onDeleted: () => void }) => (
  <GoalForm key={goal.version} profile={profile} kind={goal.kind} goal={goal} onClose={onClose} onSaved={onClose} onDeleted={onDeleted} />
);

function GoalForm({ profile, kind, goal, onClose, onSaved, onDeleted }: { profile: HostedProfile; kind: GoalKind; goal?: Goal; onClose: () => void; onSaved: (goalId: string) => void; onDeleted?: () => void }) {
  const id = useId();
  const today = todayInZone(profile.timezone);
  const { t, tp, money, month } = useGoalText(today);
  const actions = useGoalActions(profile.id, today);
  const remove = useDeleteGoal(profile.id);
  const [name, setName] = useState(goal?.name ?? (kind === 'OTHER' ? '' : t(`hosted.goals.kind.${kindKey(kind)}`)));
  const [currency, setCurrency] = useState<Currency>(goal?.currency ?? profile.defaultCurrency);
  const [amount, setAmount] = useState(plain(goal?.amount ?? null));
  const [opening, setOpening] = useState(goal && minorOf(goal.opening, goal.currency) === 0 ? '' : plain(goal?.opening ?? null));
  const [date, setDate] = useState(goal?.targetDate ?? '');
  const [monthly, setMonthly] = useState(plain(goal?.monthly ?? null));
  const [main, setMain] = useState(goal?.main ?? false);
  const [tried, setTried] = useState(false);

  const targetMinor = typedMinor(amount, currency);
  const openingMinor = opening.trim() === '' ? 0 : typedMinor(opening, currency, true);
  const monthlyMinor = monthly.trim() === '' ? null : typedMinor(monthly, currency);
  // What the entries hold besides the opening amount, all of it and this month's part
  const entered = goal ? minorOf(goal.saved, currency) - minorOf(goal.opening, currency) : 0;
  const thisMonth = goal ? minorOf(goal.thisMonth.setAside, currency) : 0;
  const aim: GoalAim | null = targetMinor === null || openingMinor === null ? null : { currency, targetMinor, savedMinor: openingMinor + entered - thisMonth, targetDate: date || null, monthlyMinor };
  const plan = aim && scheduleOf(aim, monthNumber(today));
  const errors = {
    name: name.trim() === '' ? t('hosted.goals.errors.name') : null,
    amount: targetMinor === null ? t('hosted.conversions.errors.amountInvalid') : null,
    opening: openingMinor === null ? t('hosted.conversions.errors.amountInvalid') : null,
    date: date && date !== goal?.targetDate && date < today ? t('hosted.goals.errors.datePast') : null,
    monthly: monthly.trim() !== '' && monthlyMinor === null ? t('hosted.conversions.errors.amountInvalid') : aim && !aimFits(aim) ? t('hosted.goals.errors.tooLong') : null,
  };
  const wrong = (field: keyof typeof errors) =>
    tried && errors[field] ? (
      <p className="form-error" id={`${id}-${field}-error`} role="alert">
        {errors[field]}
      </p>
    ) : null;
  const invalid = (field: keyof typeof errors) => (tried && errors[field] ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-${field}-error` } : {});

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (Object.values(errors).some(Boolean) || targetMinor === null || openingMinor === null) return;
    const text = (minor: number) => minorToDecimal(minor, currency);
    if (!goal) {
      const done = await actions.create({ name: name.trim(), kind, currency, amount: text(targetMinor), ...(openingMinor > 0 ? { opening: text(openingMinor) } : {}), ...(date ? { targetDate: date } : monthlyMinor ? { monthly: text(monthlyMinor) } : {}) });
      if (done) onSaved(done.goal.id);
      return;
    }
    // Only what changed: a new amount or date starts the plan again
    const body: Schemas['SavingsGoalPatch'] = {};
    if (name.trim() !== goal.name) body.name = name.trim();
    if (targetMinor !== minorOf(goal.amount, currency)) body.amount = text(targetMinor);
    if (openingMinor !== minorOf(goal.opening, currency)) body.opening = text(openingMinor);
    const nextDate = date || null;
    if (nextDate !== goal.targetDate) body.targetDate = nextDate;
    const nextMonthly = nextDate ? null : monthlyMinor;
    if (nextMonthly !== (goal.monthly === null ? null : minorOf(goal.monthly, currency))) body.monthly = nextMonthly === null ? null : text(nextMonthly);
    if (body.targetDate && body.monthly === null) delete body.monthly;
    if (body.monthly && body.targetDate === null) delete body.targetDate;
    if (main && !goal.main) body.position = 0;
    if (Object.keys(body).length === 0 || (await actions.patch(goal, body))) onSaved(goal.id);
  };

  return (
    <Drawer
      title={t(goal ? 'hosted.goals.edit' : 'hosted.goals.new')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <>
          <div className="drawer-footer-left">
            {goal && (
              <>
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => {
                    remove(goal);
                    onDeleted?.();
                  }}
                >
                  {t('hosted.goals.delete')}
                </Button>
                {(goal.state === 'ACTIVE' || goal.state === 'PAUSED') && (
                  <Button type="button" variant="secondary" disabled={actions.busy} onClick={() => void actions.patch(goal, { state: goal.state === 'PAUSED' ? 'ACTIVE' : 'PAUSED' }).then((done) => done && onClose())}>
                    {t(goal.state === 'PAUSED' ? 'hosted.goals.resume' : 'hosted.goals.pause')}
                  </Button>
                )}
              </>
            )}
          </div>
          <div className="drawer-footer-right">
            <Button type="submit" form={id} disabled={actions.busy}>
              {actions.busy ? t('common.saving') : t(goal ? 'common.save' : 'hosted.goals.save')}
            </Button>
          </div>
        </>
      }
    >
      <form id={id} onSubmit={(event) => void submit(event)} noValidate>
        <GoalPicture kind={kind} percent={aim ? percentOf(aim.savedMinor + thisMonth, aim.targetMinor) : 0} />
        <div className="form-group">
          <label className="form-label" htmlFor={`${id}-name`}>
            {t('hosted.goals.name')}
          </label>
          <input id={`${id}-name`} className="input" dir="auto" maxLength={GOAL_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} {...invalid('name')} />
          {wrong('name')}
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor={`${id}-amount`}>
              {t('hosted.goals.howMuch')}
            </label>
            <input id={`${id}-amount`} className="input" type="text" inputMode="decimal" dir="ltr" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} {...invalid('amount')} />
            {wrong('amount')}
          </div>
          {!goal && (
            <div className="form-group">
              <label className="form-label" htmlFor={`${id}-currency`}>
                {t('hosted.goals.currency')}
              </label>
              <select id={`${id}-currency`} className="input" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
                {offeredCurrencies(profile, currency).map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={`${id}-opening`}>
            {t('hosted.goals.already')}
          </label>
          <input id={`${id}-opening`} className="input" type="text" inputMode="decimal" dir="ltr" autoComplete="off" value={opening} onChange={(e) => setOpening(e.target.value)} {...invalid('opening')} />
          {wrong('opening')}
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor={`${id}-date`}>
              {t('hosted.goals.when')}
            </label>
            <DateField
              id={`${id}-date`}
              value={date}
              min={today}
              onValueChange={(value) => {
                setDate(value);
                if (value) setMonthly('');
              }}
              {...invalid('date')}
            />
            {wrong('date')}
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor={`${id}-monthly`}>
              {t('hosted.goals.aMonth')}
            </label>
            <input
              id={`${id}-monthly`}
              className="input"
              type="text"
              inputMode="decimal"
              dir="ltr"
              autoComplete="off"
              value={monthly}
              onChange={(e) => {
                setMonthly(e.target.value);
                if (e.target.value.trim()) setDate('');
              }}
              {...invalid('monthly')}
            />
            {wrong('monthly')}
          </div>
        </div>
        {plan && (
          <p className="hp-goal-takes" role="status">
            {t('hosted.goals.monthly', { amount: money(plan.monthlyMinor, currency) })} · {t('hosted.goals.byMonth', { month: month(plan.finishMonth) })} · {tp('hosted.goals.monthsToGo', plan.months)}
          </p>
        )}
        {goal && !goal.main && goal.state !== 'CLOSED' && (
          <label className="hp-check-row">
            <input type="checkbox" checked={main} onChange={(e) => setMain(e.target.checked)} />
            <span>{t('hosted.goals.main')}</span>
          </label>
        )}
      </form>
    </Drawer>
  );
}

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { Currency, Customer, HostedProfile, OrganizationSummary } from '../../api/client';
import { ChaseDrawer } from '../../components/collections/ChaseDrawer';
import { useStartSteps } from '../../components/collections/useStartSteps';
import { useRuns } from '../../data/collectionQueries';
import { canChase, collectionsFor } from '../../data/collectionRules';
import { useWritableFor } from '../../session/me';
import { RemindDrawer } from '../../components/reminders/RemindDrawer';
import { RemindedMark } from '../../components/reminders/RemindedMark';
import { useToast } from '../../components/Toast';
import { overdueClients } from '../../data/homeTodo';
import { hideRemindCard, readRemindCard, remindCardKey, remindCardState, unhideRemindCard, writeRemindCard } from '../../data/reminderRules';
import { todayLocalISO } from '../../format/dates';
import { useMe } from '../../session/me';
import '../../components/reminders/remind.css';

/**
 * MUT-2212 (W1 final): Home's weekly "Late to pay" card. It shows from the first open each Sunday through the week, names
 * and how late and when each was last reminded (never an amount: Home carries no totals), with "Remind them one by one"
 * (the queue, one drawer per customer) and a ✕ that hides it until next week (Undo in the toast). Where it was hidden is
 * kept on this device per person and profile; nothing else on Home changes.
 */
const MAX_QUEUE = 100;
const SHOWN = 5;
const NONE: ReadonlySet<string> = new Set();

export function LateToPayCard({
  profile,
  summary,
  customers,
  rest,
}: {
  profile: HostedProfile;
  summary: OrganizationSummary;
  customers: ReadonlyMap<string, Customer> | undefined;
  /** MUT-2405: drawn under the card with the customers it names, so Home lists nobody twice. */
  rest?: (listed: ReadonlySet<string>) => ReactNode;
}) {
  const { t } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const { user } = useMe();
  const userId = user.id;
  // MUT-2324: with Collections on, this card lists only the late customers with no steps running, each with Remind in steps.
  const collections = collectionsFor(profile, user.features);
  const runs = useRuns(profile.id, collections);
  const writable = useWritableFor(profile);
  const starter = useStartSteps(profile);
  const [chasing, setChasing] = useState<{ customerId: string; currency: Currency } | null>(null);
  const [one, setOne] = useState<string | null>(null);
  const key = remindCardKey(profile.id, userId);
  const today = todayLocalISO();
  const [record, setRecord] = useState(() => readRemindCard(key));
  const state = useMemo(() => remindCardState(today, record), [today, record]);
  const [queue, setQueue] = useState<number | null>(null);
  const late = useMemo(() => {
    const all = overdueClients(summary, MAX_QUEUE);
    if (!collections) return all;
    if (!runs.data) return [];
    const running = new Set([...runs.data.runs.keys()].map((key) => key.split(':')[0]));
    return all.filter((c) => !running.has(c.customerId));
  }, [summary, collections, runs.data]);
  /** The currency a customer is latest in. */
  const lateCurrencyOf = (customerId: string): Currency | undefined =>
    summary.currencies
      .flatMap((block) => block.customers.filter((r) => r.customerId === customerId && r.status === 'OVERDUE').map((r) => ({ currency: block.currency as Currency, days: r.daysOverdue ?? 0 })))
      .sort((a, b) => b.days - a.days)[0]?.currency;

  // The Sunday open that starts the week is remembered, so the card stays through the week.
  useEffect(() => {
    if (state.record !== record) writeRemindCard(key, state.record);
  }, [state.record, record, key]);

  // The drawer a row opened outlives the row (starting the steps takes the customer off this list).
  const drawer = chasing && <ChaseDrawer profile={profile} customerId={chasing.customerId} currency={chasing.currency} pane={{ kind: 'step' }} place="home_card" onClose={() => setChasing(null)} />;
  if (!state.visible || late.length === 0)
    return (
      <>
        {drawer}
        {rest?.(NONE)}
      </>
    );

  const hide = () => {
    const hidden = hideRemindCard(today, state.record);
    writeRemindCard(key, hidden);
    setRecord(hidden);
    showToast(t('hosted.remind.hiddenToast'), {
      tone: 'info',
      motion: 'undo',
      action: {
        label: t('hosted.remind.undo'),
        onAction: () => {
          const back = unhideRemindCard(hidden);
          writeRemindCard(key, back);
          setRecord(back);
        },
      },
    });
  };
  const next = (from: number) => (from + 1 < late.length ? setQueue(from + 1) : (setQueue(null), showToast(t('hosted.remind.queueDone'), { tone: 'info' })));
  const current = queue !== null ? late[queue] : undefined;

  return (
    <>
    <section className="hp-remind-card" aria-label={t('hosted.remind.lateGroup')} data-testid="late-to-pay-card">
      <div className="hp-remind-card-head">
        <h3>{t('hosted.remind.lateGroup')}</h3>
        <Button type="button" variant="ghost" size="sm" aria-label={t('hosted.remind.hideWeek')} onClick={hide} data-testid="late-card-hide">
          ✕
        </Button>
      </div>
      <ul>
        {late.slice(0, SHOWN).map(({ customerId, daysOverdue }) => (
          <li key={customerId}>
            <span dir="auto">{customers?.get(customerId)?.name ?? '—'}</span>
            <span>
              {daysOverdue === null ? t('hosted.home.overdue.late') : tp('hosted.remind.lateBy', daysOverdue)} <RemindedMark at={customers?.get(customerId)?.lastRemindedAt} />
            </span>
            {collections && canChase(profile, writable) && (
              <span className="hp-coll-actions">
                <Button type="button" variant="secondary" size="sm" onClick={() => setOne(customerId)}>
                  {t('hosted.collections.remind')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={starter.busy}
                  data-testid="late-start-steps"
                  onClick={() => {
                    const currency = lateCurrencyOf(customerId);
                    if (currency) void starter.start({ customerId, customerName: customers?.get(customerId)?.name ?? '—', currency, from: 'late_row', openStep: () => setChasing({ customerId, currency }) });
                  }}
                >
                  {t('hosted.collections.startSteps')}
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
      <Button type="button" variant="secondary" size="sm" onClick={() => setQueue(0)} data-testid="late-card-queue">
        {t('hosted.remind.oneByOne')}
      </Button>
      {current && queue !== null && (
        <RemindDrawer
          key={current.customerId}
          profile={profile}
          customerId={current.customerId}
          customerName={customers?.get(current.customerId)?.name ?? '—'}
          place="home_card"
          onClose={() => setQueue(null)}
          queue={{ index: queue, total: late.length, onNext: () => next(queue), onSkip: () => next(queue) }}
        />
      )}
      {one && <RemindDrawer key={one} profile={profile} customerId={one} customerName={customers?.get(one)?.name ?? '—'} place="home_card" onClose={() => setOne(null)} />}
    </section>
    {drawer}
    {rest?.(new Set(late.slice(0, SHOWN).map((c) => c.customerId)))}
    </>
  );
}

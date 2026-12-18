import { useEffect, useMemo, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { Customer, HostedProfile, OrganizationSummary } from '../../api/client';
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

export function LateToPayCard({ profile, summary, customers }: { profile: HostedProfile; summary: OrganizationSummary; customers: ReadonlyMap<string, Customer> | undefined }) {
  const { t } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const userId = useMe().user.id;
  const key = remindCardKey(profile.id, userId);
  const today = todayLocalISO();
  const [record, setRecord] = useState(() => readRemindCard(key));
  const state = useMemo(() => remindCardState(today, record), [today, record]);
  const [queue, setQueue] = useState<number | null>(null);
  const late = useMemo(() => overdueClients(summary, MAX_QUEUE), [summary]);

  // The Sunday open that starts the week is remembered, so the card stays through the week.
  useEffect(() => {
    if (state.record !== record) writeRemindCard(key, state.record);
  }, [state.record, record, key]);

  if (!state.visible || late.length === 0) return null;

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
    <section className="hp-remind-card" aria-label={t('hosted.remind.lateGroup')} data-testid="late-to-pay-card">
      <div className="hp-remind-card-head">
        <h3>{t('hosted.remind.lateGroup')}</h3>
        <Button type="button" variant="ghost" size="sm" aria-label={t('hosted.remind.hideWeek')} onClick={hide} data-testid="late-card-hide">
          ✕
        </Button>
      </div>
      <ul>
        {late.slice(0, 5).map(({ customerId, daysOverdue }) => (
          <li key={customerId}>
            <span dir="auto">{customers?.get(customerId)?.name ?? '—'}</span>
            <span>
              {daysOverdue === null ? t('hosted.home.overdue.late') : tp('hosted.remind.lateBy', daysOverdue)} <RemindedMark at={customers?.get(customerId)?.lastRemindedAt} />
            </span>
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
    </section>
  );
}

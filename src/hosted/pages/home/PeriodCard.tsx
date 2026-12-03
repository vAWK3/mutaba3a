import { useId } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { Scene, type SceneName } from '../../components/Scene';
import { VatPeriodIcon } from '../../components/VatIcons';
import { useSendPeriod, type PeriodStatus } from '../../data/periodStatusQueries';
import { vatDueWords } from '../client-books/vatPeriodRules';
import type { PeriodCardState, PeriodCardView } from './periodCardRules';

const SCENE: Partial<Record<PeriodCardState, SceneName>> = { sent: 'receipts-sent', confirmed: 'period-confirmed', asks: 'more-needed' };

/** The weekday a period closes on, in the person's language. */
const weekday = (date: string, language: string) => new Intl.DateTimeFormat(language, { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/**
 * MUT-604 (MUT-601, ux.md §4, option A): the period card in the Waiting lane, the VAT group grown. Counts and a due date, never
 * an amount: "4 receipts to file · due 15 Nov". File what's left opens Receipts; Send to my accountant is the existing Done
 * (Send as it is while receipts are still missing); without an accountant on MTB3A Send opens Sharing's invite. Sent and
 * confirmed are quiet lines. A firm profile reads the same facts in the restrained register.
 */
export function PeriodCard({ profileId, view, accountant, firm }: { profileId: string; view: PeriodCardView; accountant: PeriodStatus['accountant']['state']; firm: boolean }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const headingId = useId();
  const send = useSendPeriod(profileId);
  const due = vatDueWords(view.dueDate, language);
  const dueVars = { date: due ?? '' };
  const sendable = view.canSend;

  let title: string;
  let body: string | null = null;
  if (view.stale && (view.state === 'ended' || view.state === 'closing') && due) {
    title = t('hosted.period.stale.title', { date: due });
    body = t('hosted.period.stale.body', { period: view.words });
  } else if (firm && (view.state === 'ended' || view.state === 'closing')) {
    title = t('hosted.period.firm.title', { period: view.words });
    body = due ? tp('hosted.period.firm.body', view.toFile, dueVars) : null;
  } else {
    switch (view.state) {
      case 'closing':
        title = t('hosted.period.closing.title', { period: view.words, day: weekday(view.end, language) });
        body = tp('hosted.period.closing.body', view.toFile);
        break;
      case 'ended':
        title = t('hosted.period.ended.title', { period: view.words });
        body = due ? tp('hosted.period.ended.body', view.toFile, dueVars) : tp('hosted.period.closing.body', view.toFile);
        break;
      case 'complete':
        title = t('hosted.period.complete.title', { period: view.words });
        body = tp('hosted.period.complete.body', view.expenses, { withReceipt: String(view.withReceipt) });
        break;
      case 'sent':
        title = t('hosted.period.sent.body');
        break;
      case 'confirmed':
        title = t('hosted.period.confirmed.title', { period: view.words });
        break;
      case 'asks':
        title = t('hosted.vat.client.more');
        body = view.askedCount > 0 ? tp('hosted.period.asks.body', view.askedCount, { period: view.words }) : null;
        break;
    }
  }
  const scene = SCENE[view.state];
  const toFile = view.toFile > 0 && !firm && (view.state === 'ended' || view.state === 'closing' || view.state === 'asks');
  const sendLabel = view.state === 'asks' ? t('hosted.period.action.sendAgain') : view.toFile > 0 ? t('hosted.period.action.sendAsIs') : t('hosted.period.action.send');
  const noAccountant = accountant !== 'active';

  return (
    <section className="hp-home-group hp-vat hp-period-card" aria-labelledby={headingId} data-state={view.state}>
      <div className="hp-vat-row">
        <span className="hp-vat-art" aria-hidden="true">
          {scene ? <Scene name={scene} size={56} /> : <VatPeriodIcon width={28} height={28} />}
        </span>
        <div className="hp-vat-text">
          <h2 id={headingId} className="hp-period-title">
            {title}
          </h2>
          {body && <p className="hp-vat-line">{body}</p>}
          {view.state === 'asks' && view.note && (
            <p className="hp-muted" dir="auto">
              {t('hosted.period.asks.note', { note: view.note })}
            </p>
          )}
        </div>
      </div>
      {(toFile || sendable) && (
        <div className="hp-period-actions">
          {toFile && (
            <Link className="btn btn-secondary btn-sm" to={`/p/${profileId}/expenses/receipts`}>
              {t('hosted.period.action.file')}
            </Link>
          )}
          {sendable &&
            (noAccountant ? (
              <Link className="btn btn-primary btn-sm" to={`/p/${profileId}/you/sharing`} search={{ invite: true } as never}>
                {sendLabel}
              </Link>
            ) : (
              <Button type="button" size="sm" variant={view.toFile > 0 ? 'secondary' : 'primary'} onClick={() => send.mutate(view.key)} isLoading={send.isPending} keepLabelWhileLoading>
                {sendLabel}
              </Button>
            ))}
          {sendable && !noAccountant && view.state === 'asks' && (
            <Button type="button" size="sm" variant="ghost" onClick={() => send.mutate(view.key)} disabled={send.isPending}>
              {t('hosted.period.action.dontHave')}
            </Button>
          )}
        </div>
      )}
      {send.isError && (
        <p className="hp-field-error" role="alert">
          {t('hosted.period.failed')}
        </p>
      )}
    </section>
  );
}

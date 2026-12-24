import { useState } from 'react';
import '../../components/officeBook.css';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPeriodReviewed } from '../../analytics/clientBookAnalytics';
import { useToast } from '../../components/Toast';
import { useMissingReceipts, useReviewVatPeriod } from '../../data/vatPeriodQueries';
import { VatBadge } from './VatBadge';
import { canReview, MAX_ASKS, vatDueWords, vatPeriodWords, type ClientVat } from './vatPeriodRules';

export interface ClientPeriodStripProps {
  profileId: string;
  name: string;
  item: ClientVat;
  /** Who comes after this client in the desk's list, or null when no one else waits. */
  next: { profileId: string; name: string } | null;
  onNext: (profileId: string) => void;
  onAsk: () => void;
  /** How often the client files, and the period's note: the drawer the desk has. */
  onPeriod: () => void;
}

/**
 * MUT-2543 (ADR-761): the client's VAT period above their entries: where it stands, what is missing, and one press that
 * confirms it and opens the next client waiting. The writes are the desk's own (`/v1/clients/:id/vat-periods/:key/review`);
 * nothing here adds a permission.
 */
export function ClientPeriodStrip({ profileId, name, item, next, onNext, onAsk, onPeriod }: ClientPeriodStripProps) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const review = useReviewVatPeriod();
  // Held from the press until the page moves: the period turns Filed in between, and the button must not change under the hand
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  const period = item.period;
  const reviewable = confirming || (period !== null && canReview(period.state));
  const receipts = useMissingReceipts(profileId, period?.periodKey ?? null, reviewable);
  const missing = receipts.data?.count;
  // Confirm brings the next client under the same button: it waits for what is missing there, so a second press can't pass a client unseen
  const unread = reviewable && receipts.isLoading;

  if (!period) {
    return (
      <section className="hp-period-strip" aria-label={t('hosted.vat.col')}>
        <Button type="button" variant="secondary" size="sm" onClick={onPeriod}>
          {t('hosted.vat.unset')}
        </Button>
      </section>
    );
  }

  const confirm = async () => {
    setFailed(false);
    setConfirming(true);
    try {
      await review.mutateAsync({ profileId, periodKey: period.periodKey, decision: 'CONFIRMED' });
      trackPeriodReviewed('book', 'confirmed', next !== null);
      showToast(next ? `${name}: ${t('hosted.vat.states.CONFIRMED')}` : t('hosted.waiting.allDone'), { tone: 'info' });
      if (next) return onNext(next.profileId);
    } catch {
      setFailed(true);
    }
    setConfirming(false);
  };

  const due = vatDueWords(period.due, language);
  const asksLeft = (period.askedCount ?? 0) < MAX_ASKS;
  // Receipts are missing and the client hasn't said they are done: asking is what helps
  const askFirst = asksLeft && (missing ?? 0) > 0 && period.state !== 'CLIENT_DONE';
  return (
    <section className="hp-period-strip" aria-label={t('hosted.vat.col')} data-testid="client-period-strip">
      <div className="hp-period-strip-what">
        <button type="button" className="hp-link-button press hp-period-strip-title" onClick={onPeriod} aria-label={t('hosted.vat.openAria', { profile: name })}>
          {t('hosted.vat.title', { period: vatPeriodWords(period, language) })}
        </button>
        <VatBadge state={period.state} />
        {(due || missing !== undefined) && (
          <span className="hp-muted">
            {due}
            {due && reviewable && missing !== undefined && ' · '}
            {reviewable && missing !== undefined && t('hosted.waiting.missing', { count: missing })}
          </span>
        )}
      </div>
      {failed && (
        <p className="hp-field-error" role="alert">
          {t('hosted.vat.failed')}
        </p>
      )}
      <div className="hp-period-strip-actions">
        {reviewable ? (
          <>
            <Button type="button" variant={askFirst ? 'primary' : 'secondary'} onClick={onAsk} disabled={!asksLeft || confirming} title={asksLeft ? undefined : t('hosted.vat.askLimit')}>
              {t('hosted.vat.askMissing')}
            </Button>
            <Button type="button" variant={askFirst ? 'secondary' : 'primary'} onClick={() => void confirm()} disabled={unread} isLoading={confirming} keepLabelWhileLoading>
              {t(next ? 'hosted.vat.confirmNext' : 'hosted.vat.confirm')}
            </Button>
          </>
        ) : null}
        {next && (!reviewable || period.state === 'MORE_NEEDED') && !confirming && (
          <Button type="button" variant="secondary" onClick={() => onNext(next.profileId)} title={next.name}>
            {t('hosted.vat.nextClient')}
          </Button>
        )}
      </div>
    </section>
  );
}

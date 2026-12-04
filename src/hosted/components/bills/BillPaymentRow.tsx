import { useId, useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import type { BillDetail, Currency, HostedProfile } from '../../api/client';
import { useAttemptKey } from '../../data/attemptKey';
import { useReverseBillPayment } from '../../data/billQueries';
import { DecimalAmount, formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { InPlaceConfirm } from '../InPlaceConfirm';
import { useToast } from '../Toast';
import { billRefusal, endsAttempt } from './billApiErrors';
import { closedMonthOf } from '../../data/closeRules';
import { ClosedMonthNotice } from '../ClosedMonthNotice';

/**
 * One payment on a bill (MUT-309, S3/S6): its number, date, method and the amount it paid on this bill. A posted
 * payment offers Reverse payment, which confirms in place in the row with a required reason (CorrectionPane's rule);
 * the bill owes that money again and its expense goes (B308-10). A reversed one says so, with no action.
 */
const REASON_MAX = 500;

export function BillPaymentRow({ profile, payment, currency, canWrite, onReversed, onReread }: { profile: HostedProfile; payment: BillDetail['payments'][number]; currency: Currency; canWrite: boolean; onReversed: () => void; onReread: () => void }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const attempt = useAttemptKey();
  const reverse = useReverseBillPayment(profile.id);
  const reasonId = useId();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);
  const reversed = payment.status === 'REVERSED';
  const amount = formatDecimal(payment.amount, currency, language);

  const cancel = () => {
    setConfirming(false);
    setReason('');
    setError(null);
    setClosedMonth(null);
  };

  const submit = async () => {
    const text = reason.trim();
    if (!text) {
      setError(t('hosted.bills.reverse.reasonRequired'));
      return;
    }
    setError(null);
    setClosedMonth(null);
    const body = { billPaymentId: payment.billPaymentId, reason: text };
    try {
      await reverse.mutateAsync({ ...body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      showToast(t('hosted.correct.reversed', { amount }), { tone: 'info' });
      cancel();
      onReversed();
    } catch (failure) {
      if (endsAttempt(failure)) attempt.succeeded();
      const closed = closedMonthOf(failure);
      if (closed) {
        setClosedMonth(closed);
        return;
      }
      const refusal = billRefusal(failure, 'payment');
      setError(t(refusal.key));
      if (refusal.at === 'banner' && refusal.reread) onReread();
    }
  };

  if (confirming) {
    return (
      <li className="hp-bill-payment">
        <InPlaceConfirm
          appearance="row"
          message={t('hosted.bills.reverse.confirm', { number: payment.number, amount })}
          cancelLabel={t('common.cancel')}
          confirmLabel={t('hosted.bills.reverse.action')}
          busy={reverse.isPending}
          onCancel={cancel}
          onConfirm={() => void submit()}
        >
          {closedMonth && <ClosedMonthNotice month={closedMonth} profile={profile} />}
          <div className="form-group">
            <label className="form-label" htmlFor={reasonId}>
              {t('hosted.bills.reverse.reason')}
            </label>
            <textarea
              id={reasonId}
              className={`textarea ${error ? 'input-error' : ''}`}
              dir="auto"
              maxLength={REASON_MAX}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${reasonId}-error` : undefined}
            />
            {error && (
              <p className="form-error" id={`${reasonId}-error`} role="alert">
                {error}
              </p>
            )}
          </div>
        </InPlaceConfirm>
      </li>
    );
  }

  return (
    <li className={`hp-bill-payment ${reversed ? 'hp-bill-payment--reversed' : ''}`}>
      <span className="hp-bill-payment-main">
        <bdi dir="ltr">{payment.number}</bdi>
        <span className="hp-bill-payment-meta">
          {formatDay(payment.paidOn, language)} · {t(`hosted.payments.method.${payment.method}`)}
          {reversed && <> · {t('hosted.status.payment.REVERSED')}</>}
        </span>
      </span>
      <DecimalAmount value={payment.amount} currency={currency} />
      {canWrite && !reversed && (
        <button type="button" className="hp-link-button hp-danger press" onClick={() => setConfirming(true)}>
          {t('hosted.bills.reverse.action')}
        </button>
      )}
    </li>
  );
}

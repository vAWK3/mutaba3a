import { useId, useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import type { BillDetail, BillPayment, Currency, HostedProfile } from '../../api/client';
import { Badge } from '../../../components/ui/Badge';
import { ChequeDetailsAdder } from '../cheques/ChequeDetailsAdder';
import { ChequeThumb } from '../cheques/ChequeThumb';
import { ChequeLink } from '../../pages/cheques/ChequeLink';
import { useAttachBillPaymentCheque } from '../../data/chequeQueries';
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

/** MUT-1424: what is known of a CHEQUE payment's cheque; absent while CHEQUES is off or the payments are still loading. */
export type PaymentCheques = { ready: false } | { ready: true; cheque: BillPayment['cheque'] | null; version: number };

export function BillPaymentRow({ profile, payment, currency, canWrite, onReversed, onReread, cheques }: { profile: HostedProfile; payment: BillDetail['payments'][number]; currency: Currency; canWrite: boolean; onReversed: () => void; onReread: () => void; cheques?: PaymentCheques }) {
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
  const attach = useAttachBillPaymentCheque(profile.id);
  const cheque = cheques?.ready ? cheques.cheque : null;
  const canAddCheque = cheques?.ready === true && !cheque && payment.method === 'CHEQUE' && !reversed && canWrite;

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
    <li className={`hp-bill-payment ${reversed ? 'hp-bill-payment--reversed' : ''}`} data-testid={cheque ? `bill-payment-cheque-${cheque.state}` : undefined}>
      <span className="hp-bill-payment-main">
        <bdi dir="ltr">{payment.number}</bdi>
        <span className="hp-bill-payment-meta">
          {formatDay(payment.paidOn, language)} · {t(`hosted.payments.method.${payment.method}`)}
          {reversed && <> · {t('hosted.status.payment.REVERSED')}</>}
        </span>
      </span>
      <DecimalAmount value={payment.amount} currency={currency} />
      {cheque && (
        <span className="hp-bill-payment-cheque" data-testid="bill-payment-cheque">
          {t('hosted.cheques.cheque')} <bdi dir="ltr">{cheque.number}</bdi> · {t('hosted.cheques.dueOn', { date: formatDay(cheque.maturityOn, language) })}{' '}
          {cheque.state === 'RETURNED' ? (
            <Badge variant="error" size="sm">
              {t('hosted.cheques.returnedTag', { date: formatDay(cheque.stateOn, language) })}
            </Badge>
          ) : (
            <Badge variant={cheque.state === 'CLEARED' ? 'success' : 'neutral'} size="sm">
              {cheque.state === 'ISSUED' ? t('hosted.cheques.toClear') : t(`hosted.cheques.state.${cheque.state}`)}
            </Badge>
          )}
          <ChequeThumb profileId={profile.id} imageFileId={cheque.imageFileId} />
          <ChequeLink profile={profile} cheque={cheque} />
        </span>
      )}
      {canAddCheque && cheques?.ready && (
        <ChequeDetailsAdder profileId={profile.id} currency={currency} on="bill_payment" handedOn={payment.paidOn} busy={attach.isPending} save={(input) => attach.mutateAsync({ billPaymentId: payment.billPaymentId, cheque: input, version: cheques.version })} />
      )}
      {canWrite && !reversed && (
        <button type="button" className="hp-link-button hp-danger press" onClick={() => setConfirming(true)}>
          {t('hosted.bills.reverse.action')}
        </button>
      )}
    </li>
  );
}

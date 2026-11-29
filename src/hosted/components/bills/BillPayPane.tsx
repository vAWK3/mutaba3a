import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { BillDetail, HostedProfile } from '../../api/client';
import { useAttemptKey } from '../../data/attemptKey';
import { useRecordBillPayment } from '../../data/billQueries';
import { billPaymentBody, leftAfter, payAmountError } from '../../data/billRules';
import { DecimalAmount, formatDecimal } from '../../format/DecimalAmount';
import { moneyDateFloor, todayInZone } from '../../format/dates';
import { Drawer } from '../Drawer';
import { AlertIcon } from '../Icons';
import { billRefusal, endsAttempt } from './billApiErrors';
import { BillAmounts } from './BillAmounts';

/**
 * Record payment (MUT-309, S4), the bill drawer's pane `?billPane=pay`. One bill per payment (D4): the amount defaults
 * to what is left, the date to the profile's today, the method to Bank transfer; "Left after this" follows the typed
 * amount. More than what is left is refused at the field, by the rule and by the server (another payment may have
 * landed). Done returns to the details with what is left said (`onDone`).
 */
const FORM_ID = 'hosted-bill-pay-form';
const METHODS = ['BANK', 'CASH'] as const;
type Method = (typeof METHODS)[number];

export function BillPayPane({ profile, bill, onBack, onDone, onClose, onReread }: { profile: HostedProfile; bill: BillDetail; onBack: () => void; onDone: (left: string) => void; onClose: () => void; onReread: () => void }) {
  const { t, language } = useLanguage();
  const attempt = useAttemptKey();
  const record = useRecordBillPayment(profile.id);
  const ids = { amount: useId(), date: useId(), reference: useId(), method: useId() };
  const today = todayInZone(profile.timezone);
  const [amount, setAmount] = useState(bill.outstanding);
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState<Method>('BANK');
  const [reference, setReference] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [serverField, setServerField] = useState<{ field: 'payAmount' | 'paidOn'; message: string } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const money = (value: string) => formatDecimal(value, bill.currency, language);

  const ruleError = submitted ? payAmountError(amount, bill.outstanding, bill.currency) : null;
  const amountMessage =
    serverField?.field === 'payAmount'
      ? serverField.message
      : ruleError === 'over'
        ? t('hosted.bills.errors.overLeft', { amount: money(bill.outstanding) })
        : ruleError === 'required'
          ? t('hosted.bills.errors.amountRequired')
          : ruleError
            ? t('hosted.bills.errors.amountInvalid')
            : null;
  const dateMessage = serverField?.field === 'paidOn' ? serverField.message : submitted && !paidOn ? t('hosted.bills.errors.dateRequired') : null;
  const after = leftAfter(bill.outstanding, amount, bill.currency);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    setServerField(null);
    setBanner(null);
    if (payAmountError(amount, bill.outstanding, bill.currency) || !paidOn) return;
    const body = billPaymentBody(bill, { amount, paidOn, method, reference });
    try {
      await record.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      onDone(after ?? '0');
    } catch (error) {
      if (endsAttempt(error)) attempt.succeeded();
      const refusal = billRefusal(error, 'payment', money);
      if (refusal.at === 'field' && (refusal.field === 'payAmount' || refusal.field === 'paidOn')) setServerField({ field: refusal.field, message: t(refusal.key, refusal.vars) });
      else {
        setBanner(refusal.key);
        if (refusal.at === 'banner' && refusal.reread) onReread();
      }
    }
  };

  return (
    <Drawer
      title={t('hosted.bills.drawer.payTitle', { vendor: bill.vendor })}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onBack}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} isLoading={record.isPending} keepLabelWhileLoading>
            {t('hosted.bills.pay.submit')}
          </Button>
        </div>
      }
    >
      {banner && (
        <div className="hp-banner hp-banner-error" role="alert">
          <AlertIcon />
          <span>{t(banner)}</span>
        </div>
      )}
      <BillAmounts bill={bill} />
      <form id={FORM_ID} onSubmit={(event) => void submit(event)} noValidate>
        <div className="form-group">
          <label className="form-label" htmlFor={ids.amount}>
            {t('hosted.bills.pay.amount')} *
          </label>
          <input
            id={ids.amount}
            type="text"
            inputMode="decimal"
            dir="ltr"
            className={`input ${amountMessage ? 'input-error' : ''}`}
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
              setServerField(null);
            }}
            aria-invalid={Boolean(amountMessage)}
            aria-describedby={amountMessage ? `${ids.amount}-error` : undefined}
          />
          {amountMessage && (
            <p className="form-error" id={`${ids.amount}-error`}>
              {amountMessage}
            </p>
          )}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={ids.date}>
            {t('hosted.bills.pay.date')} *
          </label>
          <input
            id={ids.date}
            type="date"
            className={`input ${dateMessage ? 'input-error' : ''}`}
            value={paidOn}
            max={today}
            min={moneyDateFloor(today)}
            onChange={(event) => setPaidOn(event.target.value)}
            aria-invalid={Boolean(dateMessage)}
            aria-describedby={dateMessage ? `${ids.date}-error` : undefined}
          />
          {dateMessage && (
            <p className="form-error" id={`${ids.date}-error`}>
              {dateMessage}
            </p>
          )}
        </div>
        <fieldset className="form-group hp-bill-method">
          <legend className="form-label">{t('hosted.bills.pay.method')}</legend>
          <div className="hp-bill-method-options">
            {METHODS.map((value) => (
              <label key={value} className="hp-bill-method-option">
                <input type="radio" name={ids.method} value={value} checked={method === value} onChange={() => setMethod(value)} />
                <span>{t(`hosted.payments.method.${value}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="form-group">
          <label className="form-label" htmlFor={ids.reference}>
            {t('hosted.bills.pay.reference')}
          </label>
          <input id={ids.reference} type="text" className="input" dir="ltr" value={reference} onChange={(event) => setReference(event.target.value)} />
        </div>
        <p className="hp-bill-after">
          <span>{t('hosted.bills.pay.leftAfter')}</span> {after === null ? <span aria-hidden="true">—</span> : <DecimalAmount value={after} currency={bill.currency} />}
        </p>
      </form>
    </Drawer>
  );
}

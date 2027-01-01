import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import { trackPortal } from '../analytics/portalAnalytics';
import { ApiError, apiErrorReason, type HostedProfile, type Payment } from '../api/client';
import { useAttemptKey, wasRefused } from '../data/attemptKey';
import { closedMonthOf } from '../data/closeRules';
import { useSetPaymentWithholding } from '../data/incomeQueries';
import { ClosedMonthNotice } from './ClosedMonthNotice';
import { Drawer } from './Drawer';
import { mapCorrectionError } from './incomeApiErrors';
import { amountError, parseIncomeAmount } from './incomeForm';
import { useRefusalText } from './pausedRefusal';
import { useToast } from './Toast';
import { WITHHOLDING_OPTIONS_WITH_AMOUNT, withholdingChoice, withholdingFieldOf, type WithholdingChoice, type WithholdingOption } from './withholding';
import { WithholdingField } from './WithholdingField';

/**
 * MUT-2763 (wireframe C): what the client withheld at source, on a payment already recorded, opened from the payment's
 * drawer (RedateDrawer). The full amount is the payment with the withheld part in it, so a payment recorded at what
 * reached the bank is raised to what was owed here.
 *
 *   save ─▶ PUT /v1/payments/{id}/withholding at the version the drawer loaded (the original is reversed and the same
 *           payment recorded again, so its id changes) ─▶ income and the report refetch ─▶ the drawer closes
 */
const FORM_ID = 'hosted-withholding-form';

export interface WithholdingPaneProps {
  profile: HostedProfile;
  payment: Payment;
  onBack: () => void;
  onDone: () => void;
  onReread: () => void;
}

/** The same withholding as the payment has, however it was typed ("194.7", 5% under Other). */
function sameAsRecorded(choice: WithholdingChoice, payment: Payment): boolean {
  const recorded = parseIncomeAmount(payment.withheld ?? '', payment.currency);
  const minor = recorded.kind === 'ok' ? recorded.minor : 0;
  if (choice.kind === 'percent') return choice.percent === payment.withholdingPercent;
  if (choice.kind === 'amount') return payment.withholdingPercent === null && choice.withheldMinor === minor;
  return choice.kind === 'none' && minor === 0;
}

export function WithholdingPane({ profile, payment, onBack, onDone, onReread }: WithholdingPaneProps) {
  const { t } = useLanguage();
  const showToast = useToast();
  const refusalText = useRefusalText();
  const attempt = useAttemptKey();
  const save = useSetPaymentWithholding(profile.id);
  const currency = payment.currency;
  const loaded = withholdingFieldOf(payment);
  const [amount, setAmount] = useState(payment.amount);
  const [option, setOption] = useState<WithholdingOption>(loaded.option);
  const [typed, setTyped] = useState(loaded.typed);
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);

  // A save that answers after the drawer closed must not toast over whatever is open by then.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const parsed = parseIncomeAmount(amount, currency);
  const invalid = amountError(parsed, currency);
  const amountMessage = serverError ?? (submitted && invalid ? t(invalid.key, invalid.params) : null);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (save.isPending) return;
    setSubmitted(true);
    setServerError(null);
    setClosedMonth(null);
    if (parsed.kind !== 'ok') return;
    const choice = withholdingChoice(option, typed, parsed.minor, currency);
    if (choice.kind === 'invalid') return;
    if (parsed.canonical === payment.amount && sameAsRecorded(choice, payment)) return onBack();
    const body = {
      ...(parsed.canonical === payment.amount ? {} : { amount: parsed.canonical }),
      withholding: choice.kind === 'percent' ? { percent: choice.percent } : choice.kind === 'amount' ? { amount: choice.amount } : null,
    };
    try {
      await save.mutateAsync({ paymentId: payment.id, body, version: payment.version, idempotencyKey: attempt.keyFor({ paymentId: payment.id, version: payment.version, ...body }) });
      attempt.succeeded();
      const had = loaded.option !== 'NONE';
      void trackPortal('payment_withholding_saved', { change: choice.kind === 'none' ? 'removed' : had ? 'changed' : 'added', surface: 'portal' });
      if (mounted.current) onDone();
    } catch (error) {
      if (!mounted.current) return;
      // A stored refusal replays for the same key and body (a month reopened since, say): a retry after one starts a new attempt.
      if (wasRefused(error)) attempt.succeeded();
      const closed = closedMonthOf(error);
      if (closed) return setClosedMonth(closed);
      if (error instanceof ApiError && apiErrorReason(error) === 'NOTHING_TO_CORRECT') return onBack();
      const mapped = mapCorrectionError(error);
      const field = mapped.fields.find((f) => f.field === 'amount');
      if (field) setServerError(t(field.key, field.params));
      if (mapped.toast) showToast(refusalText(mapped.toast));
      if (mapped.reread) onReread();
    }
  };

  return (
    <Drawer
      title={t('hosted.withholding.label')}
      onClose={onBack}
      closeLabel={t('hosted.correct.back')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onBack} disabled={save.isPending}>
            {t('hosted.correct.back')}
          </Button>
          <Button type="submit" form={FORM_ID} disabled={save.isPending}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate>
        {closedMonth && <ClosedMonthNotice month={closedMonth} profile={profile} />}
        <div className="form-group">
          <label className="form-label" htmlFor="hosted-withholding-full">
            {t('hosted.withholding.full', { currency })}
          </label>
          <input
            id="hosted-withholding-full"
            type="text"
            inputMode="decimal"
            dir="ltr"
            className="input"
            autoComplete="off"
            value={amount}
            aria-invalid={Boolean(amountMessage)}
            onChange={(event) => {
              setAmount(event.target.value);
              setServerError(null);
            }}
          />
          {amountMessage && <p className="form-error">{amountMessage}</p>}
        </div>
        <WithholdingField
          idPrefix="hosted-correct"
          currency={currency}
          amountMinor={parsed.kind === 'ok' ? parsed.minor : null}
          option={option}
          onOptionChange={(next) => {
            setOption(next);
            // A percent never carries over as an amount, nor the reverse.
            setTyped(next === loaded.option ? loaded.typed : '');
          }}
          typed={typed}
          onTypedChange={setTyped}
          submitted={submitted}
          options={WITHHOLDING_OPTIONS_WITH_AMOUNT}
        />
      </form>
    </Drawer>
  );
}

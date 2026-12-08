import { useId, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { BillDetail, HostedProfile } from '../../api/client';
import { invalidateExpenses } from '../../data/expenseQueries';
import { profileKey } from '../../session/me';
import { useAttemptKey } from '../../data/attemptKey';
import { useRecordBillPayment } from '../../data/billQueries';
import { BILL_PAY_METHODS, billPaymentBody, leftAfter, payAmountError, type BillPayMethod } from '../../data/billRules';
import { RECEIPT_MIME_TYPES, checkReceiptFile } from '../../data/receiptFileRules';
import { uploadExpenseReceipt } from '../../data/receiptUpload';
import { useToast } from '../Toast';
import { formatDecimal, isZeroDecimal } from '../../format/DecimalAmount';
import { moneyDateFloor, todayInZone } from '../../format/dates';
import { accountKindOf, mayManageAccounts } from '../../data/paymentAccountRules';
import { useVendorLastPayment } from '../../data/paymentAccountQueries';
import { PaymentAccountLine } from '../paymentAccounts/PaymentAccountLine';
import { Drawer } from '../Drawer';
import { CountingAmount } from '../CountingAmount';
import { ErrorIcon, UploadIcon } from '../../../components/icons/generated';
import { billRefusal, endsAttempt } from './billApiErrors';
import { closedMonthOf } from '../../data/closeRules';
import { ClosedMonthNotice } from '../ClosedMonthNotice';
import { BillAmounts } from './BillAmounts';
import { DateInput } from '../../../components/ui/DateInput';

/**
 * Record payment (MUT-309, S4), the bill drawer's pane `?billPane=pay`. One bill per payment (D4): the amount defaults
 * to what is left, the date to the profile's today, the method to Bank transfer; "Left after this" follows the typed
 * amount. More than what is left is refused at the field, by the rule and by the server (another payment may have
 * landed). Done returns to the details with what is left said (`onDone`).
 *
 * "Left after this" counts to its new value once typing pauses for 120 ms (Claude Design motion note 1, 2026-11-29),
 * and a confirmed payment is counted as `bill_payment_recorded` (contract 2.17.0): the currency, whether it paid the
 * bill in full, which payment it is on the bill and where; never the amount or the vendor.
 */
/** How long typing must pause before "Left after this" counts (motion note 1). */
const COUNT_AFTER_TYPING_MS = 120;
const FORM_ID = 'hosted-bill-pay-form';

export function BillPayPane({ profile, bill, onBack, onDone, onClose, onReread }: { profile: HostedProfile; bill: BillDetail; onBack: () => void; onDone: (left: string) => void; onClose: () => void; onReread: () => void }) {
  const { t, language } = useLanguage();
  const attempt = useAttemptKey();
  const record = useRecordBillPayment(profile.id);
  const queryClient = useQueryClient();
  const ids = { amount: useId(), date: useId(), reference: useId(), method: useId() };
  const showToast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const today = todayInZone(profile.timezone);
  const [amount, setAmount] = useState(bill.outstanding);
  const [paidOn, setPaidOn] = useState(today);
  const [pickedMethod, setPickedMethod] = useState<BillPayMethod | null>(null);
  const [reference, setReference] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const lastPayment = useVendorLastPayment(profile.id, bill.vendorId ?? null).data;
  // The vendor's last way of paying is the default, until the person chooses (ux F5); else Bank transfer.
  const lastMethod = BILL_PAY_METHODS.find((m) => m === lastPayment?.paidWith);
  const method: BillPayMethod = pickedMethod ?? lastMethod ?? 'BANK';
  const [submitted, setSubmitted] = useState(false);
  const [serverField, setServerField] = useState<{ field: 'payAmount' | 'paidOn'; message: string } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);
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

  /** MUT-1423 (pick A): a chosen file goes onto the expense the payment posted; none chosen leaves it on Needs receipt. */
  const fileReceipt = async (expenseId: string | undefined) => {
    if (!expenseId) return;
    void trackPortal('bill_receipt_asked', {});
    if (!receipt) {
      void trackPortal('bill_receipt_later', {});
      return;
    }
    try {
      await uploadExpenseReceipt(profile.id, expenseId, receipt);
      void trackPortal('bill_receipt_added', { how: 'upload' });
      showToast(t('hosted.statements.needs.attached'), { tone: 'info' });
    } catch {
      showToast(t('hosted.statements.needs.attachFailed', { name: receipt.name }));
    }
    void queryClient.invalidateQueries({ queryKey: profileKey(profile.id, 'needs-receipt') });
    invalidateExpenses(queryClient, profile.id);
  };

  const pickReceipt = (file: File | undefined) => {
    if (!file) return;
    const problem = checkReceiptFile(file);
    setReceiptError(problem ? t(`hosted.receipts.errors.${problem}`, { name: file.name }) : null);
    setReceipt(problem ? null : file);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    setServerField(null);
    setBanner(null);
    setClosedMonth(null);
    if (payAmountError(amount, bill.outstanding, bill.currency) || !paidOn) return;
    const body = billPaymentBody(bill, { amount, paidOn, method, reference, paymentAccountId: accountId });
    try {
      const payment = await record.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      await fileReceipt(payment.receiptAsk?.expenseIds[0]);
      const left = after ?? '0';
      void trackPortal('bill_payment_recorded', { currency: bill.currency, paid_in_full: isZeroDecimal(left), part_number: partNumber(bill), place: 'drawer' });
      onDone(left);
    } catch (error) {
      if (endsAttempt(error)) attempt.succeeded();
      const closed = closedMonthOf(error);
      if (closed) {
        setClosedMonth(closed);
        return;
      }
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
      {closedMonth && <ClosedMonthNotice month={closedMonth} profile={profile} />}
      {banner && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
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
          <DateInput
            id={ids.date}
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
            {BILL_PAY_METHODS.map((value) => (
              <label key={value} className="hp-bill-method-option">
                <input type="radio" name={ids.method} value={value} checked={method === value} onChange={() => setPickedMethod(value)} />
                <span>{t(`hosted.payments.method.${value}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {accountKindOf(method) && (
          <PaymentAccountLine
            key={method}
            profileId={profile.id}
            kind={accountKindOf(method)!}
            value={accountId}
            onChange={setAccountId}
            canManage={mayManageAccounts(profile)}
            surface="bill"
            lastAccountId={lastPayment && lastPayment.paidWith === method ? lastPayment.paymentAccountId : null}
          />
        )}
        <div className="form-group">
          <label className="form-label" htmlFor={ids.reference}>
            {t('hosted.bills.pay.reference')}
          </label>
          <input id={ids.reference} type="text" className="input" dir="ltr" value={reference} onChange={(event) => setReference(event.target.value)} />
        </div>
        <div className="form-group hp-bill-receipt">
          <span className="form-label">{t('hosted.bills.pay.receipt')}</span>
          {receipt ? (
            <div className="hp-bill-receipt-chip">
              <bdi dir="auto">{receipt.name}</bdi>
              <Button type="button" variant="secondary" size="sm" onClick={() => setReceipt(null)}>
                {t('hosted.bills.pay.receiptRemove')}
              </Button>
            </div>
          ) : (
            <Button type="button" variant="secondary" size="sm" onClick={() => fileInput.current?.click()}>
              <UploadIcon size={16} />
              {t('hosted.bills.pay.receiptChoose')}
            </Button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept={RECEIPT_MIME_TYPES.join(',')}
            hidden
            data-testid="bill-receipt-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              pickReceipt(file);
            }}
          />
          {receiptError && (
            <p className="form-error" role="alert">
              {receiptError}
            </p>
          )}
        </div>
        <p className="hp-bill-after">
          <span>{t('hosted.bills.pay.leftAfter')}</span> <CountingAmount value={after} currency={bill.currency} delayMs={COUNT_AFTER_TYPING_MS} />
        </p>
      </form>
    </Drawer>
  );
}

/** Which payment this is on the bill: the ones not reversed, plus this one. */
function partNumber(bill: BillDetail): number {
  return bill.payments.filter((payment) => payment.status !== 'REVERSED').length + 1;
}

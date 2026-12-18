import { useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, apiErrorReason, type HostedProfile, type ReceiptDetail } from '../../api/client';
import { useAttemptKey } from '../../data/attemptKey';
import { useCreateBill } from '../../data/billQueries';
import { defaultDueDate, termDaysOf } from '../../data/billRules';
import { invalidateReceipts, nextReceiptId, useReceipts } from '../../data/receiptQueries';
import { HOSTED_CURRENCIES } from '../../format/currencies';
import { todayInZone } from '../../format/dates';
import { LOW_CONFIDENCE, suggestionToFormValues } from '../../lib/receiptSuggestion';
import { ErrorIcon } from '../../../components/icons/generated';
import { useToast } from '../Toast';
import { BillFields, type BillHintField } from '../billForm/BillFields';
import { createBillBody, emptyBillValues, useBillForm, type BillFormValues } from '../billForm/billForm';
import { billRefusal, endsAttempt } from './billApiErrors';
import { closedMonthOf } from '../../data/closeRules';
import { ClosedMonthNotice } from '../ClosedMonthNotice';
import { useReviewOnward } from '../../pages/views/receiptReviewHost';

/**
 * A To-review receipt as a bill (MUT-309, S7, D1 A, AC1): the review page's Bill choice. The receipt's reading fills
 * vendor, amount, currency, VAT and its date as the bill date (each marked "From the receipt"); the due date follows
 * at +30 days (D5). Save bill creates the bill and files the receipt to it in one call (B308-13), then moves on to the
 * next receipt to review, as Approve does.
 */
const FORM_ID = 'hosted-receipt-bill-form';

export function ReceiptBillForm({ profile, receipt, onBilled }: { profile: HostedProfile; receipt: ReceiptDetail; onBilled?: () => void }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const navigate = useNavigate();
  const onward = useReviewOnward();
  const queryClient = useQueryClient();
  const queue = useReceipts(profile.id, 'to_review');
  const create = useCreateBill(profile.id);
  const attempt = useAttemptKey();
  const [banner, setBanner] = useState<string | null>(null);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);

  const [prefill] = useState(() => suggestionToFormValues(receipt.suggested, { currencies: HOSTED_CURRENCIES, firm: true }));
  const [initial] = useState<BillFormValues>(() => {
    const base = emptyBillValues(todayInZone(profile.timezone), profile.defaultCurrency, termDaysOf(profile));
    const issueDate = prefill.values.occurredAt ?? base.issueDate;
    return {
      ...base,
      vendor: prefill.values.vendor ?? '',
      currency: prefill.values.currency ?? base.currency,
      amount: prefill.values.amount ?? '',
      vatTreatment: prefill.values.vatTreatment ?? '',
      vatRate: prefill.values.vatRate ?? '',
      issueDate,
      dueDate: defaultDueDate(issueDate, termDaysOf(profile)),
    };
  });
  const form = useBillForm(initial);

  const hints = useMemo(() => {
    // MUT-1011: a field the AI read always says to check it.
    const said = (confidence: number, ai?: true) => t(confidence < LOW_CONFIDENCE || ai ? 'hosted.receipts.review.fromReceiptUnsure' : 'hosted.receipts.review.fromReceipt');
    const out: Partial<Record<BillHintField, string>> = {};
    const p = prefill.prefilled;
    const ai = prefill.fromAi;
    if (p.vendor !== undefined) out.vendor = said(p.vendor, ai.vendor);
    if (p.amount !== undefined) out.amount = said(p.amount, ai.amount);
    if (p.currency !== undefined) out.currency = said(p.currency, ai.currency);
    if (p.date !== undefined) out.issueDate = said(p.date, ai.date);
    if (p.vat !== undefined) out.vat = said(p.vat, ai.vat);
    if (prefill.unsupported) out.amount = t('hosted.receipts.review.receiptSaysCurrency', { currency: prefill.unsupported.currency });
    return out;
  }, [prefill, t]);

  const onSubmit = async (values: BillFormValues) => {
    setBanner(null);
    setClosedMonth(null);
    const body = createBillBody(values, receipt.id);
    const next = nextReceiptId(queue.data, receipt.id);
    try {
      const bill = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      onBilled?.();
      showToast(t('hosted.bills.receipt.saved'), {
        tone: 'info',
        action: { label: t('hosted.bills.posted.open'), onAction: () => void navigate({ to: `/p/${profile.id}/expenses`, search: { view: 'bills', bill: bill.id } }) },
      });
      onward(next ? `/p/${profile.id}/expenses/receipts/${next}` : `/p/${profile.id}/expenses/receipts`);
    } catch (error) {
      if (endsAttempt(error)) attempt.succeeded();
      if (error instanceof ApiError && apiErrorReason(error) === 'RECEIPT_ALREADY_FILED') {
        showToast(t('hosted.receipts.review.alreadyFiled'));
        // The receipt refetches into its Filed view.
        invalidateReceipts(queryClient, profile.id);
        return;
      }
      const closed = closedMonthOf(error);
      if (closed) {
        setClosedMonth(closed);
        return;
      }
      const refusal = billRefusal(error, 'bill');
      if (refusal.at === 'field' && refusal.field !== 'payAmount' && refusal.field !== 'paidOn') form.setError(refusal.field, { type: 'server', message: refusal.key });
      else setBanner(refusal.key);
    }
  };

  const next = nextReceiptId(queue.data, receipt.id);
  return (
    <>
      {closedMonth && <ClosedMonthNotice month={closedMonth} profile={profile} />}
      {banner && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(banner)}</span>
        </div>
      )}
      <form id={FORM_ID} onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <BillFields form={form} profileId={profile.id} idPrefix="hosted-receipt-bill" showTerms hints={hints} />
      </form>
      <div className="hp-receipt-actions">
        <Button type="submit" form={FORM_ID} isLoading={create.isPending} keepLabelWhileLoading>
          {t('hosted.bills.save')}
        </Button>
        {next && (
          <Link to={`/p/${profile.id}/expenses/receipts/${next}`} className="hp-link hp-receipt-next">
            {t('hosted.receipts.review.next')} <span aria-hidden="true" className="hp-receipt-next-arrow">→</span>
          </Link>
        )}
      </div>
    </>
  );
}

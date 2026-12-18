import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { ErrorIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { BillDetail, ExpenseDetail, HostedProfile, SupplierCredit } from '../../api/client';
import { useAttemptKey } from '../../data/attemptKey';
import { canonicalAmount, leftAfter } from '../../data/billRules';
import { creditSubjectOf } from '../../data/supplierCreditRules';
import { MoneyStrip } from '../MoneyStrip';
import { useApplySupplierCredit, useOpenCredits, useReverseSupplierCredit } from '../../data/supplierCreditQueries';
import { ageBucket, applyAmountError, applyCap, creditRefusal, namesBill } from '../../data/supplierCreditRules';
import { formatDay } from '../../format/dates';
import { formatDecimal, isZeroDecimal } from '../../format/DecimalAmount';
import { Drawer } from '../Drawer';
import { useToast } from '../Toast';
import { endsAttempt } from './billApiErrors';
import { BillAmounts } from './BillAmounts';

/**
 * Apply credit (MUT-1809, epic MUT-1402, pick A), the bill drawer's pane `?billPane=credit`, built like Record payment: the
 * supplier's open credits in the bill's currency as one radio group (the one whose note names this bill's number is chosen
 * already), the amount defaulting to what both can take and only able to go down. Done returns to the details with what is
 * left said; the toast's Undo takes the application back.
 */
const FORM_ID = 'hosted-bill-credit-form';

/**
 * MUT-2200 (R6 of MUT-2175): the same pane for an expense. Pass `bill` or `expense`; the subject (supplier, currency, what is left to
 * set a credit against) is read once and the rest is unchanged. An expense has no number to match a credit note's reference.
 */
export function BillCreditPane({ profile, bill: billProp, expense, onBack, onDone, onClose, onReread }: { profile: HostedProfile; bill?: BillDetail; expense?: ExpenseDetail; onBack: () => void; onDone: (left: string) => void; onClose: () => void; onReread: () => void }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const attempt = useAttemptKey();
  const apply = useApplySupplierCredit(profile.id);
  const reverse = useReverseSupplierCredit(profile.id);
  const ids = { amount: useId(), group: useId() };
  const subject = creditSubjectOf(billProp ? { kind: 'bill', bill: billProp } : { kind: 'expense', expense: expense as ExpenseDetail });
  // Only the fields the pane reads; an expense answers with the same names as a bill.
  const bill = { id: subject.id, vendorId: subject.vendorId, vendor: subject.vendor, currency: subject.currency, outstanding: subject.left, reference: subject.reference };
  const credits = useOpenCredits(profile.id, bill.vendorId, bill.currency, true);
  const list = credits.data ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [field, setField] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const money = (value: string) => formatDecimal(value, bill.currency, language);

  const byNumber = list.find((c) => namesBill(c.referencedNumber, bill.reference));
  const chosen = list.find((c) => c.id === (picked ?? byNumber?.id)) ?? null;
  const cap = chosen ? applyCap(chosen.left, bill.outstanding, bill.currency) : null;
  const amount = typed ?? cap ?? '';
  const rule = chosen && cap && typed !== null ? applyAmountError(amount, cap, bill.currency) : null;
  const message = field ?? (rule === 'over' && cap ? t('hosted.credits.max', { amount: money(cap) }) : rule ? t('hosted.bills.errors.amountInvalid') : null);
  const canonical = canonicalAmount(amount, bill.currency);
  const ready = chosen !== null && cap !== null && canonical !== null && applyAmountError(amount, cap, bill.currency) === null;

  const told = useRef(false);
  useEffect(() => {
    if (!credits.data || told.current) return;
    told.current = true;
    void trackPortal('supplier_credit_suggested', { match: credits.data.length === 0 ? 'none' : credits.data.some((c) => namesBill(c.referencedNumber, bill.reference)) ? 'reference' : 'supplier_amount', candidates: credits.data.length, place: subject.kind });
  }, [credits.data, bill.reference, subject.kind]);

  const undo = (credit: SupplierCredit, applicationId: string, createdAt: string) => async () => {
    try {
      await reverse.mutateAsync({ creditId: credit.id, applicationId });
      void trackPortal('supplier_credit_unapplied', { via: 'toast', target: subject.kind, age_days_bucket: ageBucket(createdAt, new Date()) });
      showToast(t('hosted.credits.undone'), { tone: 'info' });
    } catch {
      showToast(t('hosted.bills.errors.generic'));
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setField(null);
    setBanner(null);
    if (!chosen || !ready || !canonical) {
      setTyped(amount);
      return;
    }
    const body = subject.kind === 'bill' ? { billId: bill.id, amount: canonical } : { expenseId: bill.id, amount: canonical };
    try {
      const credit = await apply.mutateAsync({ creditId: chosen.id, body, version: chosen.version, idempotencyKey: attempt.keyFor({ creditId: chosen.id, ...body }) });
      attempt.succeeded();
      const made = [...credit.applications].reverse().find((a) => !a.reversedAt);
      const left = leftAfter(bill.outstanding, canonical, bill.currency) ?? '0';
      void trackPortal('supplier_credit_applied', {
        match: namesBill(chosen.referencedNumber, bill.reference) ? 'reference' : 'picked',
        target: subject.kind,
        place: subject.kind,
        currency: bill.currency,
        partial: !isZeroDecimal(credit.left),
        settled: isZeroDecimal(left),
      });
      showToast(bill.reference ? t('hosted.credits.applied', { n: bill.reference }) : t('hosted.credits.appliedPlain'), {
        tone: 'info',
        motion: 'undo',
        ...(made ? { action: { label: t('hosted.credits.undo'), onAction: () => void undo(credit, made.id, made.createdAt)() } } : {}),
      });
      onDone(left);
    } catch (error) {
      if (endsAttempt(error)) attempt.succeeded();
      const refusal = creditRefusal(error);
      if (refusal.reason) void trackPortal('supplier_credit_refused', { reason: refusal.reason, place: subject.kind });
      if (refusal.reason === 'over_outstanding' && refusal.left) setField(t('hosted.credits.max', { amount: money(refusal.left) }));
      else setBanner(refusal.key);
      if (refusal.reread) {
        void credits.refetch();
        onReread();
      }
    }
  };

  return (
    <Drawer
      title={t('hosted.credits.paneTitle', { vendor: bill.vendor })}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onBack}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} disabled={!ready} isLoading={apply.isPending} keepLabelWhileLoading>
            {canonical ? t('hosted.credits.apply', { amount: money(canonical) }) : t('hosted.credits.applyPlain')}
          </Button>
        </div>
      }
    >
      {banner && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(banner)}</span>
        </div>
      )}
      {billProp ? (
        <BillAmounts bill={billProp} />
      ) : (
        <MoneyStrip
          className="hp-bill-amounts"
          label={t('hosted.bills.detail.amounts')}
          currency={subject.currency}
          stats={[
            { label: t('hosted.bills.detail.total'), value: subject.total },
            { label: t('hosted.bills.detail.left'), value: subject.left },
          ]}
        />
      )}
      <form id={FORM_ID} onSubmit={(event) => void submit(event)} noValidate>
        {credits.isError ? (
          <p className="form-error" role="alert">
            {t('hosted.bills.errors.unreachable')}
          </p>
        ) : list.length === 0 && !credits.isPending ? (
          <p className="hp-credit-none">{t('hosted.credits.noCredit')}</p>
        ) : (
          <div role="radiogroup" aria-label={t('hosted.credits.paneChoose')} className="hp-credit-options">
            {list.map((credit) => {
              const on = chosen?.id === credit.id;
              return (
                <label key={credit.id} className={`hp-credit-option ${on ? 'hp-credit-option--on' : ''}`}>
                  <input type="radio" name={ids.group} checked={on} onChange={() => { setPicked(credit.id); setTyped(null); setField(null); }} />
                  <span className="hp-credit-option-main">
                    <span dir="auto">{credit.reference ? t('hosted.credits.line', { n: credit.reference }) : t('hosted.credits.linePlain')}</span>
                    <span className="hp-credit-option-meta">
                      {formatDay(credit.issueDate, language)} · {t('hosted.credits.creditLeft', { amount: money(credit.left) })}
                    </span>
                  </span>
                  {namesBill(credit.referencedNumber, bill.reference) && bill.reference && <span className="hp-review-chip">{t('hosted.credits.ref', { n: bill.reference })}</span>}
                </label>
              );
            })}
          </div>
        )}
        {chosen && (
          <div className="form-group">
            <label className="form-label" htmlFor={ids.amount}>
              {t('hosted.credits.amount')}
            </label>
            <input
              id={ids.amount}
              type="text"
              inputMode="decimal"
              dir="ltr"
              className={`input ${message ? 'input-error' : ''}`}
              value={amount}
              onChange={(event) => {
                setTyped(event.target.value);
                setField(null);
              }}
              aria-invalid={Boolean(message)}
              aria-describedby={message ? `${ids.amount}-error` : undefined}
            />
            {message && (
              <p className="form-error" id={`${ids.amount}-error`}>
                {message}
              </p>
            )}
          </div>
        )}
      </form>
    </Drawer>
  );
}

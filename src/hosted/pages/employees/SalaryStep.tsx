import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency } from '../../../lib/utils';
import { api, type CreateExpenseRequest, type Employee, type PayrollDoor, type Payslip } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { PaidHowRow } from '../../components/expenseForm/PaidHowRow';
import { PaymentAccountLine } from '../../components/paymentAccounts/PaymentAccountLine';
import { Skeleton } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { useExpenseCategories } from '../../data/expenseQueries';
import { paidAnswerEvent, type PaidAnswerEvent, type PaidFormValue } from '../../data/paidHow';
import { accountKindOf } from '../../data/paymentAccountRules';
import { useLinkPayslipExpense, usePayslipReading } from '../../data/payrollQueries';
import { formatDay, todayInZone } from '../../format/dates';
import { candidatesFor, normalizeAmountText, salaryExpenseDate, salaryStart } from './employeeRules';

/**
 * MUT-1575 (epic MUT-989, ADR-559): after a payslip is filed, one step: the net pay the server read from the PDF (a
 * proposal, in the profile's currency), the existing Salaries expense it matches or a new one, how it was paid, and
 * Confirm. A read that found nothing leaves the amount empty to type; the payslip is filed either way. A new expense is
 * made through the ordinary expense route under the key `payslip:{id}`, so a retry returns the same expense, and then the
 * payslip is linked to it: never a second expense. Nothing here reaches a log, a toast or an analytics event with an
 * amount, a month or a name.
 */
export function SalaryStep({ door, employee, payslip, onDone }: { door: PayrollDoor; employee: Employee; payslip: Payslip; onDone: () => void }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const ids = useId();
  const reading = usePayslipReading(door, employee.id, payslip.id);
  const categories = useExpenseCategories(door.profileId);
  const link = useLinkPayslipExpense(door, employee.id);
  const settled = reading.isSuccess || reading.isError;
  const data = reading.data ?? null;
  const currency = (data?.currency ?? 'ILS') as Currency;

  const [amount, setAmount] = useState('');
  const [attachTo, setAttachTo] = useState<string | 'new'>('new');
  const [paid, setPaid] = useState<PaidFormValue>('');
  const [unpaid, setUnpaid] = useState(false);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [problem, setProblem] = useState<'amount' | 'unreachable' | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const start = salaryStart(data);

  // Once the read has settled, and only once: the proposal fills the form, and the person's edits are never overwritten.
  useEffect(() => {
    if (!settled || started.current) return;
    started.current = true;
    setAmount(start.amount);
    setAttachTo(start.attachTo ?? 'new');
    void trackPortal('payroll_payslip_read', { status: (data?.status ?? 'NONE').toLowerCase() });
  }, [settled, start.amount, start.attachTo, data?.status]);

  const candidates = candidatesFor(data, amount);
  const attaching = attachTo !== 'new' && candidates.some((c) => c.expenseId === attachTo);
  const typed = normalizeAmountText(amount, currency);
  const asking = !attaching;

  async function confirm() {
    if (!attaching && (!typed || Number(typed) <= 0)) {
      setProblem('amount');
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      let expenseId = attaching ? attachTo : '';
      let how: PaidAnswerEvent = 'none';
      if (!attaching) {
        const salaries = categories.data?.find((c) => c.presetKey === 'salaries');
        const categoryId = salaries?.id ?? (await api.createExpenseCategory(door.profileId, { name: 'Salaries' }, `payslip-category:${payslip.id}`)).id;
        const answered = paid !== '' && !unpaid;
        const body: CreateExpenseRequest = {
          occurredOn: salaryExpenseDate(payslip.month, todayInZone('Asia/Jerusalem')),
          amount: typed,
          currency,
          categoryId,
          ...(answered ? { paidWith: paid } : {}),
          ...(answered && accountId && accountKindOf(paid) ? { paymentAccountId: accountId } : {}),
        };
        expenseId = (await api.createExpense(door.profileId, body, `payslip:${payslip.id}`)).id;
        how = unpaid ? 'unpaid' : paidAnswerEvent(paid);
      }
      await link.mutateAsync({ payslipId: payslip.id, expenseId });
      void trackPortal('payroll_salary_expense_confirmed', { mode: attaching ? 'attached' : 'created', how_paid: how });
      onDone();
    } catch {
      setProblem('unreachable');
      showToast(t('hosted.employees.errors.unreachable'), { tone: 'error' });
      setBusy(false);
    }
  }

  if (!settled) {
    return (
      <section className="hp-emp-link" aria-busy="true" aria-label={t('hosted.employees.salary.reading')}>
        <Skeleton />
      </section>
    );
  }

  return (
    <section className="hp-emp-link" data-testid="salary-step">
      {start.check && (
        <p className="form-hint" role="status">
          {t('hosted.employees.salary.check')}
        </p>
      )}
      {candidates.length > 0 && (
        <div className="hp-bill-terms" role="group" aria-label={t('hosted.employees.salary.match')}>
          {candidates.map((c) => (
            <button key={c.expenseId} type="button" className="hp-bill-term press" aria-pressed={attachTo === c.expenseId} disabled={busy} onClick={() => setAttachTo(c.expenseId)}>
              {t('hosted.employees.salary.attach', { date: formatDay(c.occurredOn, language) })}
            </button>
          ))}
          <button type="button" className="hp-bill-term press" aria-pressed={attachTo === 'new'} disabled={busy} onClick={() => setAttachTo('new')}>
            {t('hosted.employees.salary.create')}
          </button>
        </div>
      )}
      <div className="hp-field">
        <label htmlFor={`${ids}-amount`}>{t('hosted.employees.salary.amount')}</label>
        <input id={`${ids}-amount`} className="input" inputMode="decimal" dir="ltr" autoComplete="off" value={amount} disabled={busy} onChange={(event) => setAmount(event.target.value)} />
        {problem === 'amount' && (
          <p className="hp-field-error" role="alert">
            {t('hosted.employees.salary.amountMissing')}
          </p>
        )}
      </div>
      {asking && (
        <>
          <PaidHowRow
            idPrefix={ids}
            value={paid}
            unpaid={unpaid}
            unpaidOffered
            disabled={busy}
            onPaid={(next) => {
              setUnpaid(false);
              setPaid(next);
              setAccountId(null);
            }}
            onUnpaid={(on) => {
              setUnpaid(on);
              if (on) setPaid('');
            }}
            occurredOn=""
            dueOn=""
            onDue={() => {}}
            showDue={false}
          />
          {!unpaid && accountKindOf(paid) && <PaymentAccountLine key={accountKindOf(paid)} profileId={door.profileId} kind={accountKindOf(paid)!} value={accountId} onChange={setAccountId} canManage={door.kind === 'profile'} surface="expense" disabled={busy} />}
        </>
      )}
      {problem === 'unreachable' && (
        <p className="hp-field-error" role="alert">
          {t('hosted.employees.errors.unreachable')}
        </p>
      )}
      <div className="hp-emp-actions">
        <Button type="button" size="sm" isLoading={busy} onClick={() => void confirm()}>
          {t('hosted.employees.salary.confirm')}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onDone}>
          {t('hosted.employees.salary.later')}
        </Button>
      </div>
    </section>
  );
}

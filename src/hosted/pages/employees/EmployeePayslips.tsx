import { useId, useRef, useState } from 'react';
import { DateField } from '../../../components/ui/DateField';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, api, type Employee, type PayrollDoor, type Payslip } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { openPayrollDownload, usePayslips, useUploadPayslip, useWithdrawPayslip } from '../../data/payrollQueries';
import { SalaryStep } from './SalaryStep';
import type { AfterHours } from './hoursRules';
import { todayInZone } from '../../format/dates';
import { PAYSLIP_FILE_MAX_BYTES, fileProblem, isPayrollMonth, monthLabel, payrollMonthOf } from './employeeRules';

/**
 * MUT-995 / MUT-996: the Payslips part, newest month first. The owner and the accountant file alike (MUT-1575, `canFile`): a month and a PDF (at most 5 MB), a second file for the same month replaces the first (the earlier one
 * stays in the audit trail), and Withdraw takes one back. A file still being scanned (MUT-56) says "Checking file".
 */
export function EmployeePayslips({
  door,
  employee,
  canFile,
  period,
}: {
  door: PayrollDoor;
  employee: Employee;
  canFile: boolean;
  /** MUT-2576: the Payroll month the drawer was opened from: the file is for it unless another is chosen. */
  period?: { month: string; afterHours: AfterHours | undefined };
}) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const query = usePayslips(door, employee.id);
  const withdraw = useWithdrawPayslip(door, employee.id);
  // MUT-1575: the payslip whose salary step is open (just filed, or Add salary on a row).
  const [stepFor, setStepFor] = useState<Payslip | null>(null);
  if (query.isError) return <Unreachable onRetry={() => void query.refetch()} />;
  if (!query.data) return <Skeleton />;
  const rows = [...query.data.items].sort((a, b) => b.month.localeCompare(a.month));

  async function download(payslipId: string) {
    try {
      await openPayrollDownload(() => api.payrollPayslipDownload(door, employee.id, payslipId));
    } catch {
      showToast(t('hosted.employees.errors.unreachable'), { tone: 'error' });
    }
  }

  async function take(payslipId: string) {
    try {
      await withdraw.mutateAsync(payslipId);
    } catch {
      showToast(t('hosted.employees.errors.unreachable'), { tone: 'error' });
    }
  }

  return (
    <>
      {canFile && !stepFor && <FilePayslip door={door} employee={employee} period={period} onFiled={setStepFor} />}
      {canFile && stepFor && <SalaryStep key={stepFor.id} door={door} employee={employee} payslip={stepFor} onDone={() => setStepFor(null)} />}
      {rows.length === 0 ? (
        <p className="hp-emp-empty">{t('hosted.employees.payslips.empty')}</p>
      ) : (
        <ul className="hp-emp-items" aria-label={t('hosted.employees.parts.payslips')}>
          {rows.map((payslip) => (
            <li key={payslip.id} className="hp-emp-item" data-testid={`payslip-${payslip.month}`}>
              <div className="hp-emp-item-head">
                <span className="hp-emp-item-name">{monthLabel(payslip.month, language)}</span>
                {payslip.salary && <span className={`hp-emp-chip hp-emp-chip--${payslip.salary.paid ? 'paid' : 'unpaid'}`}>{t(payslip.salary.paid ? 'hosted.employees.payslips.paid' : 'hosted.employees.payslips.unpaid')}</span>}
                {payslip.scanStatus === 'CLEAN' ? (
                  <Button type="button" variant="secondary" size="sm" onClick={() => void download(payslip.id)}>
                    {t('hosted.employees.payslips.download')}
                  </Button>
                ) : (
                  <span className="hp-emp-chip hp-emp-chip--checking">{t(payslip.scanStatus === 'PENDING' ? 'hosted.employees.payslips.checking' : 'hosted.employees.item.refused')}</span>
                )}
              </div>
              {canFile && (
                <div className="hp-emp-actions">
                  {!payslip.salary && payslip.scanStatus === 'CLEAN' && (
                    <Button type="button" variant="secondary" size="sm" onClick={() => setStepFor(payslip)}>
                      {t('hosted.employees.payslips.addSalary')}
                    </Button>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={() => void take(payslip.id)}>
                    {t('hosted.employees.payslips.withdraw')}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** One month and one PDF for this employee (the accountant's single upload; MUT-997 adds the bulk one). */
function FilePayslip({ door, employee, period, onFiled }: { door: PayrollDoor; employee: Employee; period?: { month: string; afterHours: AfterHours | undefined }; onFiled: (payslip: Payslip) => void }) {
  const { t } = useLanguage();
  const ids = useId();
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadPayslip(door, employee.id);
  const [month, setMonth] = useState(() => period?.month ?? payrollMonthOf(todayInZone('Asia/Jerusalem')));
  const [problem, setProblem] = useState<'type' | 'size' | 'month' | 'unreachable' | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    if (!isPayrollMonth(month)) {
      setProblem('month');
      return;
    }
    const early = fileProblem(file, { types: ['application/pdf'], maxBytes: PAYSLIP_FILE_MAX_BYTES });
    if (early) {
      setProblem(early);
      return;
    }
    setProblem(null);
    try {
      const filed = await upload.mutateAsync({ month, file });
      // What it answers is known for the month the hours were read for, not another one picked here
      const afterHours = period && month === period.month ? period.afterHours : undefined;
      void trackPortal('payroll_payslip_uploaded', { mode: 'single', ...(afterHours ? { after_hours: afterHours } : {}) });
      onFiled(filed);
    } catch (failure) {
      setProblem(failure instanceof ApiError && failure.status >= 400 && failure.status < 500 ? 'month' : 'unreachable');
    }
  }

  return (
    <section className="hp-emp-link">
      <div className="hp-field">
        <label htmlFor={`${ids}-month`}>{t('hosted.employees.payslips.month')}</label>
        <DateField id={`${ids}-month`} mode="month" value={month} onValueChange={setMonth} />
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept=".pdf,application/pdf"
        aria-label={t('hosted.employees.payslips.upload')}
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {problem && (
        <p className="hp-field-error" role="alert">
          {t(`hosted.employees.errors.${problem === 'type' ? 'payslipType' : problem === 'size' ? 'payslipSize' : problem === 'month' ? 'payslipMonth' : 'unreachable'}`)}
        </p>
      )}
      <div className="hp-emp-actions">
        <Button type="button" size="sm" isLoading={upload.isPending} onClick={() => input.current?.click()}>
          {t('hosted.employees.payslips.upload')}
        </Button>
      </div>
    </section>
  );
}

import { useMemo, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { EmployeeSummary, PayrollDoor, Payslip } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { HostedTable, type Column } from '../../components/HostedTable';
import { Empty, Skeleton, Unreachable } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { useEmployees, useEmployeesPayslips, useUploadPayslip } from '../../data/payrollQueries';
import { todayInZone } from '../../format/dates';
import { useMe } from '../../session/me';
import { EmployeeDrawer } from './EmployeeDrawer';
import { Form101ReviewDrawer } from './Form101ReviewDrawer';
import { Form101Waiting } from './Form101Waiting';
import { FORM_101_FEATURE } from './form101Rules';
import { PAYSLIP_FILE_MAX_BYTES, activeInMonth, fileProblem, fullName, isPayrollMonth, monthLabel, payrollMonthOf, payslipOfMonth, progressOf, shiftMonth, sortEmployees } from './employeeRules';

/**
 * MUT-996 (epic MUT-989, pick A): the accountant's Payroll, a part of one client's book. A month header ("3 of 5" with a
 * payslip for the month) over the employees, each with its documents progress and a payslip cell for the month: Upload,
 * or Filed. A row opens the same drawer the owner has, with payslip filing on. The accountant's door is the client
 * route (ADR-395): an ended or revoked grant never reaches this part, and the server refuses it regardless.
 */
export interface ClientPayrollProps {
  profileId: string;
  ownerName: string | null;
  month: string | undefined;
  employee: string | undefined;
  setMonth: (month: string) => void;
  setEmployee: (employee: string | undefined, replace?: boolean) => void;
}

export function ClientPayroll({ profileId, ownerName, month: monthParam, employee, setMonth, setEmployee }: ClientPayrollProps) {
  const { t, language } = useLanguage();
  const me = useMe();
  const door = useMemo<PayrollDoor>(() => ({ kind: 'client', profileId }), [profileId]);
  const employees = useEmployees(door);
  const form101On = Boolean(me.user.features?.includes(FORM_101_FEATURE));
  const [review, setReview] = useState<{ employeeId: string; versionId: string } | null>(null);
  const month = monthParam && isPayrollMonth(monthParam) ? monthParam : payrollMonthOf(todayInZone('Asia/Jerusalem'));
  const rows = useMemo(() => sortEmployees(employees.data?.items ?? [], language), [employees.data, language]);
  const slips = useEmployeesPayslips(door, rows);
  const slipOf = (index: number): Payslip | undefined => payslipOfMonth(slips[index]?.data?.items, month);
  const active = rows.map((row, index) => ({ row, index })).filter(({ row }) => activeInMonth(row, month));
  const filed = active.filter(({ index }) => slipOf(index)).length;
  const loaded = slips.every((q) => !q.isPending);
  const authorOf = (userId: string | null) => (!userId || userId === me.user.id || !ownerName ? null : t('hosted.employees.by', { name: ownerName }));

  const columns: Column<EmployeeSummary>[] = [
    { key: 'name', phone: 'title', header: t('hosted.employees.columns.name'), cell: (row) => <span dir="auto">{fullName(row)}</span> },
    {
      key: 'documents', phone: (row) => (progressOf(row).done < progressOf(row).total ? 'detail' : 'hide'),
      header: t('hosted.employees.columns.documents'),
      cell: (row) => {
        const { done, total } = progressOf(row);
        return total === 0 ? '—' : t('hosted.employees.progress', { n: String(done), total: String(total) });
      },
    },
    {
      key: 'payslip',
      header: monthLabel(month, language),
      stickyEnd: true,
      cell: (row) => <PayslipCell door={door} employee={row} month={month} payslip={slipOf(rows.indexOf(row))} />,
    },
  ];

  return (
    <section className="hp-emp-payroll" aria-label={t('hosted.employees.payroll.tab')}>
      <div className="hp-emp-month">
        <Button type="button" variant="ghost" size="sm" aria-label={t('hosted.employees.payroll.monthPrev')} onClick={() => setMonth(shiftMonth(month, -1))}>
          ‹
        </Button>
        <strong>{monthLabel(month, language)}</strong>
        <Button type="button" variant="ghost" size="sm" aria-label={t('hosted.employees.payroll.monthNext')} onClick={() => setMonth(shiftMonth(month, 1))}>
          ›
        </Button>
        {loaded && active.length > 0 && (
          <span className="hp-emp-chip" data-testid="payroll-count">
            {t('hosted.employees.payroll.count', { n: String(filed), total: String(active.length) })}
          </span>
        )}
        <Button type="button" size="sm" onClick={() => setEmployee('new')}>
          {t('hosted.employees.add')}
        </Button>
      </div>
      {form101On && <Form101Waiting door={door} onReview={(employeeId, versionId) => setReview({ employeeId, versionId })} />}
      {employees.isError ? (
        <Unreachable onRetry={() => void employees.refetch()} />
      ) : !employees.data ? (
        <Skeleton rows={4} />
      ) : rows.length === 0 ? (
        <Empty title={t('hosted.employees.payroll.empty')} />
      ) : (
        <HostedTable label={t('hosted.employees.title')} columns={columns} rows={rows} rowKey={(row) => row.id} onRowClick={(row) => setEmployee(row.id)} />
      )}
      {employee && <EmployeeDrawer key={employee} door={door} employeeId={employee} actor="accountant" canFile authorOf={authorOf} onReview={(employeeId, versionId) => setReview({ employeeId, versionId })} onClose={() => setEmployee(undefined)} onOpen={(id) => setEmployee(id, true)} />}
      {review && <Form101ReviewDrawer door={door} employeeId={review.employeeId} versionId={review.versionId} writable onClose={() => setReview(null)} />}
    </section>
  );
}

/** The month's payslip for one employee: Filed, or Upload where the employee was on the books that month. */
function PayslipCell({ door, employee, month, payslip }: { door: PayrollDoor; employee: EmployeeSummary; month: string; payslip: Payslip | undefined }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadPayslip(door, employee.id);
  const [problem, setProblem] = useState(false);
  if (!activeInMonth(employee, month)) return <span className="hp-muted">{t('hosted.employees.payroll.notActive')}</span>;

  async function pick(file: File | undefined) {
    if (!file) return;
    if (fileProblem(file, { types: ['application/pdf'], maxBytes: PAYSLIP_FILE_MAX_BYTES })) {
      setProblem(true);
      showToast(t('hosted.employees.errors.payslipType'), { tone: 'error' });
      return;
    }
    setProblem(false);
    try {
      await upload.mutateAsync({ month, file });
      void trackPortal('payroll_payslip_uploaded', { mode: 'single' });
    } catch {
      setProblem(true);
      showToast(t('hosted.employees.errors.unreachable'), { tone: 'error' });
    }
  }

  return (
    <span className="hp-emp-cell" data-testid={`payslip-cell-${employee.id}`} data-problem={problem || undefined}>
      {payslip ? <span className={`hp-emp-chip hp-emp-chip--${payslip.salary ? (payslip.salary.paid ? 'paid' : 'unpaid') : 'confirmed'}`}>{t(payslip.salary ? (payslip.salary.paid ? 'hosted.employees.payslips.paid' : 'hosted.employees.payslips.unpaid') : 'hosted.employees.payroll.filed')}</span> : <span className="hp-emp-chip hp-emp-chip--pending">{t('hosted.employees.payroll.missing')}</span>}
      <input
        ref={input}
        type="file"
        hidden
        accept=".pdf,application/pdf"
        aria-label={`${t('hosted.employees.payslips.upload')} ${employee.firstName} ${employee.lastName}`}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Button type="button" variant="ghost" size="sm" isLoading={upload.isPending} onClick={(e) => {
        e.stopPropagation();
        input.current?.click();
      }}>
        {t('hosted.employees.payslips.upload')}
      </Button>
    </span>
  );
}

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { EmployeeSummary, PayrollDoor, Payslip } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { HostedTable, type Column } from '../../components/HostedTable';
import { Empty, Skeleton, Unreachable } from '../../components/QueryView';
import { useForgetClient } from '../../data/clientBooksQueries';
import { useEmployees, useEmployeesPayslips, usePayrollHours } from '../../data/payrollQueries';
import { todayInZone } from '../../format/dates';
import { useMe } from '../../session/me';
import { EmployeeDrawer } from './EmployeeDrawer';
import { Form101ReviewDrawer } from './Form101ReviewDrawer';
import { Form101Waiting } from './Form101Waiting';
import { FORM_101_FEATURE } from './form101Rules';
import { HoursFigure } from './HoursFigure';
import { PAYROLL_HOURS_FEATURE, afterHoursOf, employeesBand, figureColumns, figureOf, type AfterHours, type FigureKey, type HoursItem } from './hoursRules';
import { PayslipUploadButton } from './PayslipUpload';
import { useFigureLabel } from './useFigureLabel';
import { activeInMonth, fullName, isPayrollMonth, monthLabel, payrollMonthOf, payslipOfMonth, progressOf, shiftMonth, sortEmployees } from './employeeRules';

/**
 * MUT-996 (epic MUT-989, pick A): the accountant's Payroll, a part of one client's book. A month header ("3 of 5" with a
 * payslip for the month) over the employees, each with its documents progress and a payslip cell for the month: Upload,
 * or Filed. A row opens the same drawer the owner has, with payslip filing on. The accountant's door is the client
 * route (ADR-395): an ended or revoked grant never reaches this part, and the server refuses it regardless.
 *
 * MUT-2576 (ADR-780, Basel's pick A of 2026-12-25): where an HR app filed the month's hours to this accountant, each
 * figure is a column, a person can copy the table into a spreadsheet, and a payslip older than the hours is asked to be
 * replaced. The figures are health data: on the page only, never in the URL, storage, a log or analytics.
 */
export interface ClientPayrollProps {
  profileId: string;
  ownerName: string | null;
  month: string | undefined;
  employee: string | undefined;
  setMonth: (month: string) => void;
  setEmployee: (employee: string | undefined, replace?: boolean) => void;
}

/** How far a pointer moves before its release is a selection, not a click. */
const DRAG_PIXELS = 4;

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
  const loaded = slips.every((q) => !q.isPending);
  // MUT-2576: the month's hours, where the server names them to this accountant.
  const hoursOn = Boolean(me.user.features?.includes(PAYROLL_HOURS_FEATURE));
  const hours = usePayrollHours(profileId, month, hoursOn);
  // A read that failed shows no figure (hosted-portal.md §7.5): Retry, and Payroll as it is without them
  const answer = hours.isError ? undefined : hours.data;
  const items = useMemo(() => (answer?.access === 'full' ? answer.items : []), [answer]);
  const byEmployee = useMemo(() => new Map(items.map((item) => [item.employeeId, item])), [items]);
  const hidden = answer?.access === 'hidden';
  const afterHours = (employeeId: string): AfterHours | undefined => (answer?.access === 'full' ? afterHoursOf(byEmployee.get(employeeId)) : undefined);
  const figureLabel = useFigureLabel();
  // A drag that selects figures to copy is not a click on the row; a keyboard's click (detail 0) always opens it
  const press = useRef({ x: 0, y: 0 });
  // A payslip older than the hours doesn't count as filed
  const filed = active.filter(({ row, index }) => slipOf(index) && !byEmployee.get(row.id)?.payslipOutdated).length;
  const authorOf = (userId: string | null) => (!userId || userId === me.user.id || !ownerName ? null : t('hosted.employees.by', { name: ownerName }));

  // Access ended (or the hours were turned off): what the book held of this client is dropped and its list asked again
  const forget = useForgetClient();
  const gone = answer?.access === 'gone';
  useEffect(() => {
    if (gone) forget(profileId);
  }, [gone, forget, profileId]);

  const viewed = useRef<string | null>(null);
  useEffect(() => {
    if (items.length === 0 || viewed.current === month) return;
    viewed.current = month;
    void trackPortal('payroll_hours_viewed', { employees: employeesBand(items.length) });
  }, [items, month]);

  const columns: Column<EmployeeSummary>[] = [
    { key: 'name', phone: 'title', className: 'hp-payroll-name', header: t('hosted.employees.columns.name'), cell: (row) => <span dir="auto">{fullName(row)}</span> },
    ...hoursColumns(),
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
      cell: (row) => <PayslipCell door={door} employee={row} month={month} payslip={slipOf(rows.indexOf(row))} outdated={byEmployee.get(row.id)?.payslipOutdated ?? false} afterHours={afterHours(row.id)} />,
    },
  ];

  /** The month's figures, between the name and the payslip; with nothing filed the table is as it was. */
  function hoursColumns(): Column<EmployeeSummary>[] {
    const labelled = (label: string, value: ReactNode) => (
      <>
        <span className="hp-hours-label">{label} </span>
        {value}
      </>
    );
    if (hidden) {
      const label = t('hosted.employees.hours.figure.hours');
      return [{ key: 'hours', phone: 'detail', header: label, cell: (row) => (activeInMonth(row, month) ? labelled(label, <span className="hp-muted">{t('hosted.employees.hours.hidden')}</span>) : null) }];
    }
    if (!rows.some((row) => byEmployee.has(row.id))) return [];
    const onPhone: ReadonlySet<FigureKey> = new Set(['days', 'hours', 'sick']);
    return figureColumns(items).map((key) => {
      const label = figureLabel(key, rows[0]!.jurisdiction);
      const cell = (row: EmployeeSummary) => {
        const item = byEmployee.get(row.id);
        if (item) return labelled(label, <HoursFigure item={item} figure={key} />);
        // One line says it for the row
        return key === 'days' && activeInMonth(row, month) ? <span className="hp-muted hp-hours-none">{t('hosted.employees.hours.none')}</span> : null;
      };
      const phone = (row: EmployeeSummary) => {
        const item: HoursItem | undefined = byEmployee.get(row.id);
        return onPhone.has(key) && !(key === 'sick' && item && !figureOf(item, key)) ? 'detail' : 'hide';
      };
      return { key, phone, numeric: true, header: label, cell };
    });
  }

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
      {hours.isError && <Unreachable onRetry={() => void hours.refetch()} />}
      {employees.isError ? (
        <Unreachable onRetry={() => void employees.refetch()} />
      ) : !employees.data || (hoursOn && hours.isPending) ? (
        <Skeleton rows={4} />
      ) : rows.length === 0 ? (
        <Empty title={t('hosted.employees.payroll.empty')} />
      ) : (
        <div
          className={columns.some((c) => c.key === 'hours') && !hidden ? 'hp-payroll-hours' : undefined}
          onPointerDown={(e) => {
            press.current = { x: e.clientX, y: e.clientY };
          }}
          onClickCapture={(e) => {
            if (e.detail > 0 && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > DRAG_PIXELS) e.stopPropagation();
          }}
        >
          <HostedTable label={t('hosted.employees.title')} columns={columns} rows={rows} rowKey={(row) => row.id} onRowClick={(row) => setEmployee(row.id)} />
        </div>
      )}
      {employee && <EmployeeDrawer key={employee} door={door} employeeId={employee} actor="accountant" canFile authorOf={authorOf} onReview={(employeeId, versionId) => setReview({ employeeId, versionId })} onClose={() => setEmployee(undefined)} onOpen={(id) => setEmployee(id, true)} period={hoursOn ? { month, item: byEmployee.get(employee), pending: hours.isPending, afterHours: afterHours(employee) } : undefined} />}
      {review && <Form101ReviewDrawer door={door} employeeId={review.employeeId} versionId={review.versionId} writable onClose={() => setReview(null)} />}
    </section>
  );
}

/** The month's payslip for one employee: Filed, or Upload where the employee was on the books that month. */
function PayslipCell({ door, employee, month, payslip, outdated, afterHours }: { door: PayrollDoor; employee: EmployeeSummary; month: string; payslip: Payslip | undefined; outdated: boolean; afterHours: AfterHours | undefined }) {
  const { t } = useLanguage();
  const [problem, setProblem] = useState(false);
  if (!activeInMonth(employee, month)) return <span className="hp-muted">{t('hosted.employees.payroll.notActive')}</span>;

  const chip = () => {
    if (!payslip) return <span className="hp-emp-chip hp-emp-chip--pending">{t('hosted.employees.payroll.missing')}</span>;
    if (outdated) return <span className="hp-emp-chip hp-emp-chip--unpaid">{t('hosted.employees.hours.changed')}</span>;
    const state = payslip.salary ? (payslip.salary.paid ? 'paid' : 'unpaid') : 'confirmed';
    return <span className={`hp-emp-chip hp-emp-chip--${state}`}>{t(payslip.salary ? (payslip.salary.paid ? 'hosted.employees.payslips.paid' : 'hosted.employees.payslips.unpaid') : 'hosted.employees.payroll.filed')}</span>;
  };

  return (
    <span className="hp-emp-cell" data-testid={`payslip-cell-${employee.id}`} data-problem={problem || undefined}>
      {chip()}
      <PayslipUploadButton door={door} employee={employee} month={month} replace={Boolean(payslip) && outdated} afterHours={afterHours} onProblem={setProblem} />
    </span>
  );
}
